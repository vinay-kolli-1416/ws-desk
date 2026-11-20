/**
 * OdooAdapter — Phase 1 demo reads from local snapshots.
 * Write methods are stubbed and hard-disabled while ODOO_WRITE_ENABLED=false.
 * Phase 2 can swap SnapshotOdooAdapter for XmlRpcOdooAdapter with caching/rate-limits.
 */

import fs from "fs";
import path from "path";
import {
  normalizeHelpdeskSnapshot,
  normalizeWhatsAppSnapshot,
} from "./normalize-snapshots";
import type {
  Agent,
  HelpdeskSnapshot,
  Ticket,
  TicketPatch,
  WhatsAppConversation,
  WhatsAppSnapshot,
} from "./types";

const WRITE_ENABLED = process.env.ODOO_WRITE_ENABLED === "true";

export class OdooWriteDisabledError extends Error {
  constructor(method: string) {
    super(
      `Odoo write '${method}' blocked (ODOO_WRITE_ENABLED=false). Demo mode only.`
    );
    this.name = "OdooWriteDisabledError";
  }
}

type CacheEntry<T> = { at: number; value: T };

/** Simple in-process cache + token-bucket rate limit for live Odoo reads (phase 2). */
export class RateLimitedCache {
  private cache = new Map<string, CacheEntry<unknown>>();
  private tokens: number;
  private lastRefill: number;

  constructor(
    private ttlMs = 30_000,
    private maxTokens = 20,
    private refillPerSec = 5
  ) {
    this.tokens = maxTokens;
    this.lastRefill = Date.now();
  }

  private refill() {
    const now = Date.now();
    const elapsed = (now - this.lastRefill) / 1000;
    this.tokens = Math.min(this.maxTokens, this.tokens + elapsed * this.refillPerSec);
    this.lastRefill = now;
  }

  async getOrFetch<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < this.ttlMs) return hit.value as T;
    this.refill();
    if (this.tokens < 1) {
      throw new Error("Odoo read rate limit exceeded — try again shortly");
    }
    this.tokens -= 1;
    const value = await fetcher();
    this.cache.set(key, { at: Date.now(), value });
    return value;
  }

  invalidate(prefix?: string) {
    if (!prefix) {
      this.cache.clear();
      return;
    }
    for (const k of this.cache.keys()) {
      if (k.startsWith(prefix)) this.cache.delete(k);
    }
  }
}

export interface OdooAdapter {
  listTickets(): Promise<Ticket[]>;
  getTicket(id: number): Promise<Ticket | null>;
  listWhatsApp(): Promise<WhatsAppConversation[]>;
  getWhatsApp(id: number): Promise<WhatsAppConversation | null>;
  listAgents(): Promise<Agent[]>;
  getMeta(): Promise<{
    teams: HelpdeskSnapshot["teams"];
    tags: HelpdeskSnapshot["tags"];
    agents: Agent[];
    stage_counts: HelpdeskSnapshot["stage_counts"];
    exported_at: string;
    writeEnabled: boolean;
  }>;
  /** Writes — stubbed / disabled in phase 1 */
  updateTicket(id: number, patch: TicketPatch): Promise<Ticket>;
  postMessage(
    ticketId: number,
    body: string,
    opts: { internal: boolean; author: string }
  ): Promise<void>;
}

function dataPath(file: string) {
  return path.join(process.cwd(), "data", file);
}

let helpdeskMem: HelpdeskSnapshot | null = null;
let whatsappMem: WhatsAppSnapshot | null = null;
let helpdeskMtime = 0;
let whatsappMtime = 0;

function loadHelpdesk(): HelpdeskSnapshot {
  const p = dataPath("helpdesk_snapshot.json");
  const mtime = fs.statSync(p).mtimeMs;
  if (!helpdeskMem || mtime !== helpdeskMtime) {
    const raw = JSON.parse(fs.readFileSync(p, "utf8"));
    // Real Odoo export uses team_id/stage_id tuples; normalize to internal shape.
    helpdeskMem = Array.isArray(raw?.tickets) && raw.tickets[0]?.team_id
      ? normalizeHelpdeskSnapshot(raw)
      : (raw as HelpdeskSnapshot);
    helpdeskMtime = mtime;
    whatsappMem = null; // force WA re-link against fresh tickets
  }
  return helpdeskMem;
}

function loadWhatsapp(): WhatsAppSnapshot {
  const p = dataPath("whatsapp_snapshot.json");
  const mtime = fs.statSync(p).mtimeMs;
  if (!whatsappMem || mtime !== whatsappMtime) {
    const raw = JSON.parse(fs.readFileSync(p, "utf8"));
    const tickets = loadHelpdesk().tickets;
    const needsNormalize =
      Array.isArray(raw) ||
      Boolean(raw?.chats) ||
      (Array.isArray(raw?.conversations) &&
        raw.conversations[0] &&
        "customer" in raw.conversations[0]);
    whatsappMem = needsNormalize
      ? normalizeWhatsAppSnapshot(raw, tickets)
      : (raw as WhatsAppSnapshot);
    whatsappMtime = mtime;
  }
  return whatsappMem;
}

/** Local demo mutations (never touch Odoo). Persisted to data/demo-overrides.json */
type Overrides = {
  tickets: Record<string, Partial<Ticket> & { messages?: Ticket["messages"] }>;
  nextMessageId: number;
};

function overridesPath() {
  return dataPath("demo-overrides.json");
}

function readOverrides(): Overrides {
  try {
    return JSON.parse(fs.readFileSync(overridesPath(), "utf8")) as Overrides;
  } catch {
    return { tickets: {}, nextMessageId: 1_000_000 };
  }
}

function writeOverrides(o: Overrides) {
  fs.writeFileSync(overridesPath(), JSON.stringify(o, null, 2));
}

function mergeTicket(base: Ticket, o?: Overrides["tickets"][string]): Ticket {
  if (!o) return base;
  return {
    ...base,
    ...o,
    messages: o.messages ?? base.messages,
    tag_ids: o.tag_ids ?? base.tag_ids,
  };
}

export class SnapshotOdooAdapter implements OdooAdapter {
  readonly cache = new RateLimitedCache();

  async listTickets(): Promise<Ticket[]> {
    const snap = loadHelpdesk();
    const o = readOverrides();
    return snap.tickets.map((t) => mergeTicket(t, o.tickets[String(t.id)]));
  }

  async getTicket(id: number): Promise<Ticket | null> {
    const all = await this.listTickets();
    return all.find((t) => t.id === id) ?? null;
  }

  async listWhatsApp(): Promise<WhatsAppConversation[]> {
    return loadWhatsapp().conversations;
  }

  async getWhatsApp(id: number): Promise<WhatsAppConversation | null> {
    const all = await this.listWhatsApp();
    return all.find((c) => c.id === id) ?? null;
  }

  async listAgents(): Promise<Agent[]> {
    return loadHelpdesk().agents;
  }

  async getMeta() {
    const s = loadHelpdesk();
    return {
      teams: s.teams,
      tags: s.tags,
      agents: s.agents,
      stage_counts: s.stage_counts,
      exported_at: s.exported_at,
      writeEnabled: WRITE_ENABLED,
    };
  }

  async updateTicket(id: number, patch: TicketPatch): Promise<Ticket> {
    if (WRITE_ENABLED) {
      throw new Error("Live Odoo XML-RPC writes not implemented in phase 1");
    }
    // Demo local store only
    const base = await this.getTicket(id);
    if (!base) throw new Error(`Ticket ${id} not found`);
    const o = readOverrides();
    const prev = o.tickets[String(id)] || {};
    const next = {
      ...prev,
      ...patch,
      write_date: new Date().toISOString(),
    };
    if (patch.stage) {
      const closedStages = new Set([
        "Solved",
        "Closed",
        "Cancelled",
        "Converted",
        "Done",
        "Merged",
        "Unqualify",
        "Enrolled",
      ]);
      next.closed = closedStages.has(patch.stage);
    }
    o.tickets[String(id)] = next;
    writeOverrides(o);
    return mergeTicket(base, next);
  }

  async postMessage(
    ticketId: number,
    body: string,
    opts: { internal: boolean; author: string }
  ): Promise<void> {
    if (WRITE_ENABLED) {
      throw new OdooWriteDisabledError("message_post");
    }
    const base = await this.getTicket(ticketId);
    if (!base) throw new Error(`Ticket ${ticketId} not found`);
    const o = readOverrides();
    const prev = o.tickets[String(ticketId)] || {};
    const messages = [...(prev.messages ?? base.messages)];
    o.nextMessageId += 1;
    messages.push({
      id: o.nextMessageId,
      date: new Date().toISOString(),
      author: opts.author,
      author_type: "agent",
      body,
      is_internal: opts.internal,
      channel: opts.internal ? "note" : base.channel,
    });
    o.tickets[String(ticketId)] = {
      ...prev,
      messages,
      write_date: new Date().toISOString(),
    };
    writeOverrides(o);
  }
}

/** Stub for phase 2 live connection */
export class XmlRpcOdooAdapter implements OdooAdapter {
  readonly cache = new RateLimitedCache(60_000, 10, 2);

  async listTickets(): Promise<Ticket[]> {
    throw new Error("XmlRpcOdooAdapter not configured — use SnapshotOdooAdapter in demo");
  }
  async getTicket(): Promise<Ticket | null> {
    throw new Error("XmlRpcOdooAdapter not configured");
  }
  async listWhatsApp(): Promise<WhatsAppConversation[]> {
    throw new Error("XmlRpcOdooAdapter not configured");
  }
  async getWhatsApp(): Promise<WhatsAppConversation | null> {
    throw new Error("XmlRpcOdooAdapter not configured");
  }
  async listAgents(): Promise<Agent[]> {
    throw new Error("XmlRpcOdooAdapter not configured");
  }
  async getMeta(): Promise<{
    teams: HelpdeskSnapshot["teams"];
    tags: HelpdeskSnapshot["tags"];
    agents: Agent[];
    stage_counts: HelpdeskSnapshot["stage_counts"];
    exported_at: string;
    writeEnabled: boolean;
  }> {
    throw new Error("XmlRpcOdooAdapter not configured");
  }
  async updateTicket(): Promise<Ticket> {
    throw new OdooWriteDisabledError("updateTicket");
  }
  async postMessage(): Promise<void> {
    throw new OdooWriteDisabledError("postMessage");
  }
}

const globalForAdapter = globalThis as unknown as {
  __wsAdapter?: SnapshotOdooAdapter;
};

export function getAdapter(): SnapshotOdooAdapter {
  if (!globalForAdapter.__wsAdapter) {
    globalForAdapter.__wsAdapter = new SnapshotOdooAdapter();
  }
  return globalForAdapter.__wsAdapter;
}

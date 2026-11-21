import type { Ticket, TicketMessage, WhatsAppChat } from "./types";
import { formatIst, priorityLabel } from "./utils";
import { AGENT_ROSTER, LEAD_ACCOUNT, MANAGER_ACCOUNT } from "./users";

export type ChatterKind =
  | "created"
  | "email_in"
  | "email_out"
  | "note"
  | "stage"
  | "assignee"
  | "mention"
  | "priority"
  | "tag_add"
  | "tag_remove"
  | "sla"
  | "merge"
  | "whatsapp"
  | "system"
  | "subject";

export interface ChatterEvent {
  id: string;
  date: string;
  author: string;
  kind: ChatterKind;
  summary: string;
  body?: string;
  /** True when sourced from Odoo mail.tracking.value export */
  source?: "odoo" | "app" | "derived";
  meta?: {
    field?: string;
    old?: string;
    new?: string;
  };
}

export interface OdooTrackingChange {
  field: string;
  field_desc: string;
  old: string | false | null;
  new: string | false | null;
  old_id?: number | false | null;
  new_id?: number | false | null;
}

export interface OdooTrackingMessage {
  message_id: number;
  date: string;
  author: string;
  message_type?: string;
  subtype?: string;
  changes: OdooTrackingChange[];
}

function stripHtml(s: string) {
  return s
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function displayVal(v: string | false | null | undefined) {
  if (v === false || v == null || v === "") return "None";
  return String(v);
}

function mentionSuffix(body: string) {
  const names = [...body.matchAll(/@([A-Za-z][A-Za-z .'-]{1,40})/g)].map(
    (m) => m[1].trim()
  );
  if (!names.length) return "";
  return ` · mentioned ${[...new Set(names)].join(", ")}`;
}

function fieldKind(field: string): ChatterKind {
  if (field === "stage_id") return "stage";
  if (field === "user_id") return "assignee";
  if (field === "priority") return "priority";
  if (field === "name") return "subject";
  if (field === "tag_ids") return "tag_add";
  return "system";
}

/** Odoo-style one-liner: Author · Field: Old → New · 21 Nov 10:12 IST */
export function odooTrackingLine(ev: ChatterEvent) {
  const when = formatIst(ev.date);
  if (ev.meta?.old != null && ev.meta?.new != null && ev.meta.field) {
    const label =
      ev.meta.field === "stage_id"
        ? "Stage"
        : ev.meta.field === "user_id"
          ? "Assigned to"
          : ev.meta.field === "priority"
            ? "Priority"
            : ev.meta.field === "name"
              ? "Subject"
              : ev.summary.split(":")[0] || "Changed";
    return `${ev.author} · ${label}: ${ev.meta.old} → ${ev.meta.new} · ${when}`;
  }
  return `${ev.author} · ${ev.summary} · ${when}`;
}

export function fromOdooTracking(
  ticketId: number,
  messages: OdooTrackingMessage[]
): ChatterEvent[] {
  const out: ChatterEvent[] = [];
  for (const msg of messages || []) {
    for (const ch of msg.changes || []) {
      const kind = fieldKind(ch.field);
      const oldV = displayVal(ch.old);
      const newV = displayVal(ch.new);
      const label = ch.field_desc || ch.field;
      out.push({
        id: `odoo-${ticketId}-${msg.message_id}-${ch.field}`,
        date: msg.date,
        author: msg.author || "System",
        kind,
        summary: `${label}: ${oldV} → ${newV}`,
        source: "odoo",
        meta: {
          field: ch.field,
          old: oldV,
          new: newV,
        },
      });
    }
  }
  return out;
}

function fromTicketMessage(ticket: Ticket, m: TicketMessage): ChatterEvent {
  const body = stripHtml(m.body || "");
  const date = m.date;
  const author = m.author || "System";
  const id = `msg-${ticket.id}-${m.id}`;

  if (m.is_system_notice || m.author_role === "system") {
    if (/merged ticket/i.test(body)) {
      return {
        id,
        date,
        author,
        kind: "merge",
        summary: body,
        body,
        source: "derived",
      };
    }
    if (/SLA/i.test(body)) {
      return {
        id,
        date,
        author: author === "System" ? "OdooBot" : author,
        kind: "sla",
        summary: body,
        body,
        source: "derived",
      };
    }
    // Skip synthetic stage/assignee system notices that duplicate Odoo tracking
    if (
      /^Stage:/i.test(body) ||
      /^Assignee:/i.test(body) ||
      /^Assigned to:/i.test(body) ||
      /^Priority:/i.test(body)
    ) {
      return {
        id,
        date,
        author,
        kind: "system",
        summary: body,
        body,
        source: "app",
        meta: { field: "_skip_if_odoo_" },
      };
    }
    return {
      id,
      date,
      author,
      kind: "system",
      summary: body,
      body,
      source: "derived",
    };
  }

  if (m.internal) {
    return {
      id,
      date,
      author,
      kind: "note",
      summary: `Log note${mentionSuffix(body)}`,
      body,
      source: "derived",
    };
  }

  if (m.author_role === "customer") {
    return {
      id,
      date,
      author,
      kind: "email_in",
      summary: "Email received from customer",
      body,
      source: "derived",
    };
  }

  return {
    id,
    date,
    author,
    kind: "email_out",
    summary: "Email sent to customer",
    body,
    source: "derived",
  };
}

/** One collapsed History entry per linked WhatsApp chat session (not every message). */
function fromWhatsApp(ticket: Ticket, chat: WhatsAppChat): ChatterEvent[] {
  const msgs = chat.messages || [];
  if (!msgs.length && !chat.last_message_at) return [];
  const last = msgs[msgs.length - 1];
  const preview = stripHtml(last?.body || chat.display_name || "");
  const date = last?.date || chat.last_message_at || ticket.write_date;
  return [
    {
      id: `wa-session-${chat.id}`,
      date,
      author: chat.display_name || ticket.partner_name || "Customer",
      kind: "whatsapp" as const,
      summary: `WhatsApp chat · ${chat.account_label || "Main"} · ${msgs.length} message${msgs.length === 1 ? "" : "s"}`,
      body: preview ? preview.slice(0, 280) : undefined,
      source: "derived" as const,
    },
  ];
}

function fromSlaPolicies(ticket: Ticket): ChatterEvent[] {
  const out: ChatterEvent[] = [];
  for (const p of ticket.sla_policies || []) {
    const status = String(p.status || "").toUpperCase();
    if (status !== "REACHED" && status !== "FAILED" && status !== "BREACHED")
      continue;
    const date = p.deadline || ticket.close_date || ticket.write_date;
    if (!date) continue;
    out.push({
      id: `sla-pol-${ticket.id}-${p.name}`,
      date: String(date),
      author: "OdooBot",
      kind: "sla",
      summary:
        status === "REACHED"
          ? `SLA reached: ${p.name}`
          : `SLA failed: ${p.name}`,
      source: "derived",
      meta: { field: "sla", new: status, old: p.name },
    });
  }
  return out;
}

function resolveAgentName(id: number): string {
  const roster = [
    ...AGENT_ROSTER,
    LEAD_ACCOUNT,
    MANAGER_ACCOUNT,
  ];
  const found = roster.find((a) => a.agentId === id);
  return found ? found.displayName : `Agent #${id}`;
}

/** Any @Name tokens already visible in a real note's text, so we don't double-report them. */
function mentionedNamesInMessages(ticket: Ticket): Set<string> {
  const names = new Set<string>();
  for (const m of ticket.messages || []) {
    if (!m.internal) continue;
    const body = stripHtml(m.body || "");
    for (const match of body.matchAll(/@([A-Za-z][A-Za-z .'-]{1,40})/g)) {
      names.add(firstName(match[1]));
    }
  }
  return names;
}

/**
 * The app always writes a visible History row when a mention or an
 * assignment happens live. Some seed/demo data carries a final
 * `mentioned_user_ids` or assignee that isn't backed by any such row
 * (e.g. baked straight into the snapshot). Surface those as explicit,
 * clearly-labeled events instead of leaving them invisible.
 */
function backfillUnexplainedEvents(
  ticket: Ticket,
  explainedEvents: ChatterEvent[]
): ChatterEvent[] {
  const out: ChatterEvent[] = [];
  const when = ticket.write_date || ticket.create_date || "";
  if (!when) return out;

  const explainedMentionNames = mentionedNamesInMessages(ticket);
  const alreadyLoggedMention = (name: string) =>
    explainedEvents.some(
      (e) => e.kind === "mention" && firstName(e.meta?.new) === firstName(name)
    );

  for (const id of ticket.mentioned_user_ids || []) {
    const name = resolveAgentName(id);
    if (explainedMentionNames.has(firstName(name))) continue;
    if (alreadyLoggedMention(name)) continue;
    out.push({
      id: `mention-backfill-${ticket.id}-${id}`,
      date: when,
      author: "System",
      kind: "mention",
      summary: `${name} added to Support Tickets (no note found — demo data)`,
      source: "derived",
      meta: { field: "mentioned_user_ids", new: name },
    });
  }

  const lastAssigneeEvent = [...explainedEvents]
    .filter((e) => e.kind === "assignee")
    .sort((a, b) => tsMs(a.date) - tsMs(b.date))
    .pop();
  const currentAssignee =
    typeof ticket.user_name === "string" ? ticket.user_name : "";
  const trackedAssignee = lastAssigneeEvent?.meta?.new || "";
  if (
    currentAssignee &&
    firstName(currentAssignee) !== firstName(trackedAssignee)
  ) {
    out.push({
      id: `assignee-backfill-${ticket.id}`,
      date: when,
      author: "System",
      kind: "assignee",
      summary: trackedAssignee
        ? `Reassigned: ${trackedAssignee} → ${currentAssignee} (exact time not recorded — demo data)`
        : `Assigned to: ${currentAssignee} (not recorded — demo data)`,
      source: "derived",
      meta: { field: "user_id", old: trackedAssignee || undefined, new: currentAssignee },
    });
  }

  return out;
}

function norm(s?: string) {
  return String(s || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function firstName(s?: string) {
  return norm(s).split(/\s+/)[0] || "";
}

function tsMs(iso: string) {
  try {
    const raw = iso.includes("T") ? iso : iso.replace(" ", "T");
    const withTz = /[zZ]|[+-]\d{2}:?\d{2}$/.test(raw) ? raw : `${raw}+05:30`;
    return new Date(withTz).getTime();
  } catch {
    return 0;
  }
}

/**
 * Drop in-app / derived field-change events that duplicate an Odoo tracking
 * row (same field + old/new, within a few minutes).
 */
function dedupeAgainstOdoo(
  events: ChatterEvent[],
  odoo: ChatterEvent[]
): ChatterEvent[] {
  if (!odoo.length) return events;
  return events.filter((e) => {
    if (e.source === "odoo") return true;
    if (e.meta?.field === "_skip_if_odoo_") return false;
    const field = e.meta?.field;
    if (
      !field ||
      !["stage_id", "user_id", "priority", "name", "tag_ids"].includes(field)
    ) {
      // Also dedupe stage/assignee kinds without meta against odoo
      if (!["stage", "assignee", "priority", "subject"].includes(e.kind)) {
        return true;
      }
    }
    const eField =
      field ||
      (e.kind === "stage"
        ? "stage_id"
        : e.kind === "assignee"
          ? "user_id"
          : e.kind === "priority"
            ? "priority"
            : e.kind === "subject"
              ? "name"
              : "");
    const eOld = firstName(e.meta?.old) || norm(e.meta?.old);
    const eNew = firstName(e.meta?.new) || norm(e.meta?.new);
    const eTs = tsMs(e.date);
    const dup = odoo.some((o) => {
      if (o.meta?.field !== eField && o.kind !== e.kind) return false;
      const oOld = firstName(o.meta?.old) || norm(o.meta?.old);
      const oNew = firstName(o.meta?.new) || norm(o.meta?.new);
      if (eOld && oOld && eOld !== oOld) return false;
      if (eNew && oNew && eNew !== oNew) return false;
      return Math.abs(tsMs(o.date) - eTs) < 5 * 60 * 1000;
    });
    return !dup;
  });
}

/** Build Odoo-style chatter from snapshot + Odoo tracking + demo events. */
export function buildTicketHistory(
  ticket: Ticket,
  chats: WhatsAppChat[],
  opts: {
    appEvents?: ChatterEvent[];
    odooEvents?: ChatterEvent[];
  } = {}
): ChatterEvent[] {
  const odoo = opts.odooEvents || [];
  const app = opts.appEvents || [];

  const derived: ChatterEvent[] = [];

  if (ticket.create_date) {
    derived.push({
      id: `created-${ticket.id}`,
      date: ticket.create_date,
      author: "System",
      kind: "created",
      summary: `Ticket created · ${ticket.stage_name || "New"}`,
      source: "derived",
    });
  }

  for (const m of ticket.messages || []) {
    derived.push(fromTicketMessage(ticket, m));
  }

  for (const c of chats) {
    derived.push(...fromWhatsApp(ticket, c));
  }

  derived.push(...fromSlaPolicies(ticket));

  const merged = [
    ...odoo,
    ...dedupeAgainstOdoo(derived, odoo),
    ...dedupeAgainstOdoo(app, odoo),
  ];

  const seen = new Set<string>();
  const unique = merged.filter((e) => {
    if (!e.date || !e.summary) return false;
    if (seen.has(e.id)) return false;
    seen.add(e.id);
    return true;
  });

  const backfilled = backfillUnexplainedEvents(ticket, unique);

  return [...unique, ...backfilled].sort(
    (a, b) => tsMs(a.date) - tsMs(b.date)
  );
}

export function trackingEvent(opts: {
  ticketId: number;
  author: string;
  kind: ChatterKind;
  summary: string;
  old?: string;
  new?: string;
  field?: string;
  date?: string;
}): ChatterEvent {
  const date =
    opts.date || new Date().toISOString().replace("T", " ").slice(0, 19);
  return {
    id: `trk-${opts.ticketId}-${Date.now()}-${Math.floor(Math.random() * 1e4)}`,
    date,
    author: opts.author,
    kind: opts.kind,
    summary: opts.summary,
    source: "app",
    meta: {
      field: opts.field,
      old: opts.old,
      new: opts.new,
    },
  };
}

export function diffTicketTracking(
  before: Ticket,
  after: Ticket,
  author: string
): ChatterEvent[] {
  const events: ChatterEvent[] = [];
  const date =
    after.write_date || new Date().toISOString().replace("T", " ").slice(0, 19);
  const who = author.split(/\s+/)[0] || author;

  if (before.stage_name !== after.stage_name) {
    events.push(
      trackingEvent({
        ticketId: after.id,
        author: who,
        kind: "stage",
        field: "stage_id",
        old: before.stage_name,
        new: after.stage_name,
        summary: `Stage: ${before.stage_name} → ${after.stage_name}`,
        date,
      })
    );
  }

  const beforeAssignee =
    typeof before.user_name === "string" ? before.user_name : "Unassigned";
  const afterAssignee =
    typeof after.user_name === "string" ? after.user_name : "Unassigned";
  if (before.user_id !== after.user_id || beforeAssignee !== afterAssignee) {
    const oldN = beforeAssignee.split(/\s+/)[0] || beforeAssignee;
    const newN = afterAssignee.split(/\s+/)[0] || afterAssignee;
    events.push(
      trackingEvent({
        ticketId: after.id,
        author: who,
        kind: "assignee",
        field: "user_id",
        old: oldN,
        new: newN,
        summary: `Assigned to: ${oldN} → ${newN}`,
        date,
      })
    );
  }

  if (before.priority !== after.priority) {
    events.push(
      trackingEvent({
        ticketId: after.id,
        author: who,
        kind: "priority",
        field: "priority",
        old: priorityLabel(before.priority),
        new: priorityLabel(after.priority),
        summary: `Priority: ${priorityLabel(before.priority)} → ${priorityLabel(after.priority)}`,
        date,
      })
    );
  }

  const beforeTags = new Set(before.tags || []);
  const afterTags = new Set(after.tags || []);
  for (const t of afterTags) {
    if (!beforeTags.has(t)) {
      events.push(
        trackingEvent({
          ticketId: after.id,
          author: who,
          kind: "tag_add",
          field: "tag_ids",
          new: t,
          summary: `Tag added: ${t}`,
          date,
        })
      );
    }
  }
  for (const t of beforeTags) {
    if (!afterTags.has(t)) {
      events.push(
        trackingEvent({
          ticketId: after.id,
          author: who,
          kind: "tag_remove",
          field: "tag_ids",
          old: t,
          summary: `Tag removed: ${t}`,
          date,
        })
      );
    }
  }

  return events;
}

/**
 * Conversation model — collapses Odoo duplication into one customer thread.
 * Clean titles, simple status buckets, channel icons, system-noise filtering.
 */

import { previewText } from "./utils";
import type {
  Message,
  Priority,
  Ticket,
  WhatsAppConversation,
} from "./types";

export type StatusBucket = "open" | "waiting_customer" | "waiting_us" | "done";

export type ChannelKind = "email" | "whatsapp" | "phone" | "web" | "note" | "system";

export interface TimelineMessage {
  id: string;
  date: string;
  author: string;
  author_type: "customer" | "agent" | "system";
  body: string;
  is_internal: boolean;
  channel: ChannelKind;
  is_system: boolean;
  sourceTicketId?: number;
  sourceWhatsappId?: number;
}

export interface Conversation {
  id: string;
  customerKey: string;
  customerName: string;
  displayName: string;
  subject: string;
  phone: string;
  email: string;
  /** Primary open ticket preferred, else most recent */
  primaryTicketId: number | null;
  ticketIds: number[];
  whatsappIds: number[];
  status: StatusBucket;
  odooStage: string;
  team_name: string;
  tags: string[];
  priority: Priority;
  assignee: string | false;
  sla_deadline?: string;
  sla_fail?: boolean;
  channels: ChannelKind[];
  updated_at: string;
  preview: string;
  unread: number;
  timeline: TimelineMessage[];
  tickets: Ticket[];
}

const DONE_STAGES = new Set([
  "Solved",
  "Closed",
  "Cancelled",
  "Converted",
  "Done",
  "Merged",
  "Unqualify",
  "Enrolled",
]);

const WAITING_CUSTOMER = new Set([
  "Follow-Up Pending Customer",
  "Waiting",
  "On Hold",
  "RNR",
]);

const WAITING_US = new Set([
  "Follow-Up Pending Internal",
  "Return & Refund",
  "Assigned",
]);

/** Map messy Odoo stages → 4 agent-friendly buckets */
export function statusBucket(stage: string, closed?: boolean): StatusBucket {
  if (closed || DONE_STAGES.has(stage)) return "done";
  if (WAITING_CUSTOMER.has(stage)) return "waiting_customer";
  if (WAITING_US.has(stage)) return "waiting_us";
  // New, In Progress, etc.
  return "open";
}

export function statusLabel(bucket: StatusBucket): string {
  switch (bucket) {
    case "open":
      return "Open";
    case "waiting_customer":
      return "Waiting on customer";
    case "waiting_us":
      return "Waiting on us";
    case "done":
      return "Done";
  }
}

export function statusTone(bucket: StatusBucket): string {
  switch (bucket) {
    case "open":
      return "bg-sky-50 text-sky-800 border-sky-200";
    case "waiting_customer":
      return "bg-amber-50 text-amber-800 border-amber-200";
    case "waiting_us":
      return "bg-violet-50 text-violet-800 border-violet-200";
    case "done":
      return "bg-emerald-50 text-emerald-800 border-emerald-200";
  }
}

export function statusDot(bucket: StatusBucket): string {
  switch (bucket) {
    case "open":
      return "bg-sky-500";
    case "waiting_customer":
      return "bg-amber-500";
    case "waiting_us":
      return "bg-violet-500";
    case "done":
      return "bg-emerald-500";
  }
}

/** Last 4 visible digits from masked phone / WhatsApp title */
export function phoneLast4(phoneOrTitle: string): string {
  const m = phoneOrTitle.match(/(\d{2,}X+\d{2,}|\d{8,}|\*{3,}\d{2,4}|\d{4})\s*$/i);
  if (m) {
    const digits = m[1].replace(/X/gi, "").replace(/\*/g, "");
    if (digits.length >= 2) return digits.slice(-4).padStart(Math.min(4, digits.length), "•");
  }
  const digits = phoneOrTitle.replace(/\D/g, "");
  return digits.slice(-4) || "????";
}

const EMOJI_ONLY = /^[\p{Emoji}\p{Emoji_Presentation}\p{Extended_Pictographic}\s]+$/u;

/** Strip decorative emoji, keep readable letters (🤗Paizzz🤗 → Paizzz) */
export function extractReadableName(name: string): string {
  const stripped = name
    .replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}]/gu, "")
    .replace(/[_\W]+/g, " ")
    .trim();
  return stripped;
}

export function isMessyCustomerName(name: string): boolean {
  const n = name.trim();
  if (!n) return true;
  if (EMOJI_ONLY.test(n)) return true;
  if (/^whatsapp[:\s]/i.test(n)) return true;
  if (/^shopify\b/i.test(n)) return true;
  if (/^\d{6,}$/.test(n)) return true;
  if (/^[+\d\s*#X-]+$/i.test(n)) return true;
  // Pure symbols / no letters
  if (!/[A-Za-z\u00C0-\u024F]/.test(n) && !extractReadableName(n)) return true;
  return false;
}

export function cleanCustomerName(
  partnerName: string,
  phone: string,
  rawTitle?: string
): string {
  const name = (partnerName || "").trim();
  if (name && !isMessyCustomerName(name)) {
    const readable = extractReadableName(name) || name;
    return readable.split(/\s+/)[0];
  }
  if (name) {
    const readable = extractReadableName(name);
    if (readable && /[A-Za-z]/.test(readable)) {
      return readable.split(/\s+/)[0];
    }
  }
  if (rawTitle) {
    const m = rawTitle.match(/WhatsApp:\s*([A-Za-z][A-Za-z.'-]{1,30})/i);
    if (m && !isMessyCustomerName(m[1])) return m[1];
  }
  const last4 = phoneLast4(phone || rawTitle || "");
  return `WhatsApp customer · ${last4}`;
}

const MESSY_TITLE =
  /^(whatsapp\s*:|shopify\s+\d+|new\s+message|ticket\s*#?\d+$|re:\s*$)/i;

export function isMessyTitle(title: string): boolean {
  const t = title.trim();
  if (!t) return true;
  if (MESSY_TITLE.test(t)) return true;
  if (/^WhatsApp:\s*[+\dX*\s]+$/i.test(t)) return true;
  if (/^Shopify\s+\d+/i.test(t)) return true;
  if (EMOJI_ONLY.test(t)) return true;
  if (/^\d{8,}$/.test(t)) return true;
  // Auto order-update templates
  if (/^Update on Your\b/i.test(t)) return true;
  return false;
}

function scrubCustomerText(text: string): string {
  return text
    .replace(/<[^>]+>/g, " ")
    .replace(/\bwhatsapp\s*:\s*[+\dX*\s]+/gi, "")
    .replace(/\bshopify\s+\d+/gi, "")
    .replace(/\bmy number is\s*[+\d*\s]+/gi, "")
    .replace(/\+91\s*[\dX*\s]+/gi, "")
    .replace(/\b91\d{0,2}X{2,}\d+/gi, "")
    .replace(/\b\d{8,}\b/g, "")
    .replace(/^(hi|hello|hey|hii)[,!.]?\s*/i, "")
    .replace(/\bi need help\.?\s*/gi, "")
    .replace(/\bplease help\.?\s*/gi, "")
    .replace(/\s*[.]\s*[.]/g, ".")
    .replace(/\s*,\s*,/g, ",")
    .replace(/\s+/g, " ")
    .replace(/^[,.\-·\s]+/, "")
    .replace(/[,.\-·\s]+$/, "")
    .trim();
}

const WEAK_SNIPPET =
  /^(sure|ok|okay|thanks|thank you|please update me|any update|i am available|yes|no)\b/i;

function firstCustomerLine(messages: { body: string; author_type?: string; from?: string }[]): string {
  let fallback = "";
  for (const m of messages) {
    const fromCustomer =
      m.author_type === "customer" || m.from === "customer";
    if (!fromCustomer) continue;
    if (isSystemNoiseBody(m.body)) continue;
    const line = scrubCustomerText(m.body);
    if (!line || isMessyTitle(line)) continue;
    if (WEAK_SNIPPET.test(line)) {
      if (!fallback) fallback = line;
      continue;
    }
    return line;
  }
  return fallback;
}

function shortenSnippet(text: string, max = 42): string {
  const clean = scrubCustomerText(text);
  if (!clean || isMessyTitle(clean)) return "";
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const sp = cut.lastIndexOf(" ");
  return (sp > 20 ? cut.slice(0, sp) : cut).trim() + "…";
}

/** Human subject: Tag · short phrase from first customer message */
export function cleanSubject(input: {
  tags: string[];
  rawName: string;
  description?: string;
  messages?: { body: string; author_type?: string; from?: string }[];
}): string {
  const tag =
    input.tags.find((t) => t && t.toLowerCase() !== "whatsapp") || "";
  const first = input.messages?.length
    ? firstCustomerLine(input.messages)
    : "";
  const fromDesc = scrubCustomerText(input.description || "");

  let snippet = shortenSnippet(first || fromDesc);
  const rawOk =
    Boolean(input.rawName) &&
    !isMessyTitle(input.rawName) &&
    input.rawName.trim().length >= 6;

  // Prefer human Odoo subjects (e.g. "Regarding my order") over thin openers
  if (rawOk) {
    const rawSnippet = shortenSnippet(input.rawName) || input.rawName.trim();
    if (
      !snippet ||
      snippet.length < 18 ||
      WEAK_SNIPPET.test(snippet) ||
      rawSnippet.toLowerCase().includes("order") ||
      rawSnippet.toLowerCase().includes("return") ||
      rawSnippet.toLowerCase().includes("refund")
    ) {
      snippet = rawSnippet;
    }
  }

  const generic =
    !snippet ||
    snippet.length < 3 ||
    WEAK_SNIPPET.test(snippet) ||
    /^(i|hi|hii|hello|ok|yes|yess)$/i.test(snippet);

  if (tag && snippet && !generic) {
    const snipLower = snippet.toLowerCase();
    if (snipLower.startsWith(tag.toLowerCase())) return snippet;
    return `${tag} · ${snippet}`;
  }
  if (tag) return `${tag} · customer request`;
  if (snippet && !generic) return snippet;
  return "Customer conversation";
}

const SYSTEM_PATTERNS = [
  /^stage (changed|set|updated)/i,
  /^ticket (created|assigned|reassigned|closed|moved)/i,
  /^sla (status|breached|reached)/i,
  /^automatic(ally)?\s/i,
  /^system:\s/i,
  /^\[system\]/i,
  /^odoobot/i,
  /^notification:/i,
  /^this ticket has been/i,
  /^assigned to\b/i,
  /^moved to stage\b/i,
  /^follow-up reminder/i,
  /^email delivery (failed|succeeded)/i,
  /support team is currently offline/i,
  /working hours,\s*9:30/i,
  /^hey there!\s*👋/i,
];

export function isSystemNoiseBody(body: string): boolean {
  const t = body.trim();
  if (!t) return true;
  return SYSTEM_PATTERNS.some((re) => re.test(t));
}

export function isSystemMessage(m: {
  author_type?: string;
  body: string;
  is_internal?: boolean;
  channel?: string;
}): boolean {
  if (m.author_type === "system") return true;
  if (m.channel === "system") return true;
  return isSystemNoiseBody(m.body);
}

function normalizePhoneKey(phone: string): string {
  // Keep X-masked patterns like 9188XXXXX12 as stable keys
  const compact = phone.replace(/[^\dX]/gi, "").toUpperCase();
  if (compact.length >= 8) return compact.slice(-12);
  const digits = phone.replace(/\D/g, "");
  if (digits.length >= 10) return digits.slice(-10);
  if (digits.length >= 4) return `****${digits.slice(-4)}`;
  return "";
}

export function customerKey(phone: string, name: string): string {
  const readable = extractReadableName(name || "").toLowerCase();
  // Prefer readable name when present — real WA chats lack phones
  if (readable && readable.length >= 2 && /[a-z]/.test(readable)) {
    return `n:${readable}`;
  }
  const p = normalizePhoneKey(phone);
  if (p) return `p:${p}`;
  const n = (name || "").trim().toLowerCase();
  if (n) return `n:${n}`;
  return `u:${phone || "unknown"}`;
}

function channelOf(raw: string): ChannelKind {
  const c = (raw || "").toLowerCase();
  if (c.includes("whatsapp") || c === "wa") return "whatsapp";
  if (c === "note" || c === "internal") return "note";
  if (c === "phone" || c === "call") return "phone";
  if (c === "web" || c === "portal") return "web";
  if (c === "system") return "system";
  return "email";
}

function ticketMessages(t: Ticket): TimelineMessage[] {
  return t.messages.map((m) => {
    const system = isSystemMessage(m);
    return {
      id: `t${t.id}-m${m.id}`,
      date: m.date,
      author: m.author,
      author_type: system ? "system" : m.author_type,
      body: m.body,
      is_internal: m.is_internal,
      channel: m.is_internal ? "note" : channelOf(m.channel || t.channel),
      is_system: system,
      sourceTicketId: t.id,
    };
  });
}

function waMessages(c: WhatsAppConversation): TimelineMessage[] {
  return c.messages.map((m) => {
    const system =
      m.author === "WaterScience" || isSystemNoiseBody(m.body);
    return {
      id: `w${c.id}-m${m.id}`,
      date: m.timestamp,
      author: m.author,
      author_type: system
        ? "system"
        : m.from === "customer"
          ? "customer"
          : "agent",
      body: m.body,
      is_internal: false,
      channel: system ? ("system" as const) : ("whatsapp" as const),
      is_system: system,
      sourceWhatsappId: c.id,
    };
  });
}

function pickPrimaryTicket(tickets: Ticket[]): Ticket {
  const open = tickets.filter((t) => statusBucket(t.stage, t.closed) !== "done");
  const pool = open.length ? open : tickets;
  return [...pool].sort(
    (a, b) =>
      new Date(b.write_date).getTime() - new Date(a.write_date).getTime()
  )[0];
}

function mergeStatus(tickets: Ticket[]): { bucket: StatusBucket; stage: string } {
  const open = tickets.filter((t) => statusBucket(t.stage, t.closed) !== "done");
  if (!open.length) {
    const t = pickPrimaryTicket(tickets);
    return { bucket: "done", stage: t.stage };
  }
  // Prefer waiting_us > waiting_customer > open for urgency of agent action
  const ranked: StatusBucket[] = ["waiting_us", "waiting_customer", "open"];
  for (const b of ranked) {
    const hit = open.find((t) => statusBucket(t.stage, t.closed) === b);
    if (hit) return { bucket: b, stage: hit.stage };
  }
  const t = open[0];
  return { bucket: statusBucket(t.stage, t.closed), stage: t.stage };
}

export function buildConversations(
  tickets: Ticket[],
  whatsapp: WhatsAppConversation[]
): Conversation[] {
  type Acc = {
    tickets: Ticket[];
    chats: WhatsAppConversation[];
    phone: string;
    name: string;
    email: string;
  };
  const map = new Map<string, Acc>();

  function ensure(key: string, phone: string, name: string, email = ""): Acc {
    let a = map.get(key);
    if (!a) {
      a = { tickets: [], chats: [], phone, name, email };
      map.set(key, a);
    }
    if (phone && (!a.phone || a.phone.includes("****") === false)) a.phone = phone;
    if (name && !isMessyCustomerName(name)) a.name = name;
    if (email) a.email = email;
    return a;
  }

  for (const t of tickets) {
    const key = customerKey(t.partner_phone, t.partner_name);
    const a = ensure(key, t.partner_phone, t.partner_name, t.partner_email);
    a.tickets.push(t);
  }

  for (const c of whatsapp) {
    // Prefer the customer key of the linked ticket when present
    let key = customerKey(c.phone, c.partner_name);
    if (c.ticket_id) {
      for (const [k, acc] of map) {
        if (acc.tickets.some((t) => t.id === c.ticket_id)) {
          key = k;
          break;
        }
      }
    }
    const a = ensure(key, c.phone, c.partner_name);
    if (!a.chats.some((x) => x.id === c.id)) a.chats.push(c);
  }

  const conversations: Conversation[] = [];

  for (const [key, acc] of map) {
    if (!acc.tickets.length && !acc.chats.length) continue;

    const timeline = [
      ...acc.tickets.flatMap(ticketMessages),
      ...acc.chats.flatMap(waMessages),
    ].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    // Deduplicate near-identical messages (same body+minute from merge)
    const deduped: TimelineMessage[] = [];
    const seen = new Set<string>();
    for (const m of timeline) {
      const sig = `${m.date.slice(0, 16)}|${m.body.slice(0, 80)}|${m.author}`;
      if (seen.has(sig)) continue;
      seen.add(sig);
      deduped.push(m);
    }

    const primary = acc.tickets.length
      ? pickPrimaryTicket(acc.tickets)
      : null;
    const { bucket, stage } = acc.tickets.length
      ? mergeStatus(acc.tickets)
      : { bucket: "open" as const, stage: "WhatsApp" };

    const tags = Array.from(
      new Set([
        ...acc.tickets.flatMap((t) => t.tag_ids),
        ...(acc.chats.length ? ["WhatsApp"] : []),
      ])
    ).filter((t) => t !== "WhatsApp" || acc.tickets.every((tk) => tk.channel === "whatsapp"));

    const displayTags = tags.filter((t) => t !== "WhatsApp");
    const rawName =
      primary?.name ||
      acc.chats[0]?.ticket_name ||
      `WhatsApp: ${acc.phone}`;

    const displayName = cleanCustomerName(
      primary?.partner_name || acc.name,
      acc.phone || primary?.partner_phone || "",
      rawName
    );

    const subject = cleanSubject({
      tags: displayTags.length ? displayTags : tags,
      rawName,
      description: primary?.description,
      messages: deduped.map((m) => ({
        body: m.body,
        author_type: m.author_type,
      })),
    });

    const lastHuman = [...deduped].reverse().find((m) => !m.is_system);
    const channels = Array.from(
      new Set(
        deduped
          .filter((m) => !m.is_system && m.channel !== "note")
          .map((m) => m.channel)
      )
    ) as ChannelKind[];

    const unread = acc.chats.reduce((n, c) => n + (c.unread || 0), 0);
    const updated_at =
      lastHuman?.date ||
      primary?.write_date ||
      acc.chats[0]?.last_message_at ||
      new Date().toISOString();

    const priorities = acc.tickets.map((t) => t.priority);
    const priority = (priorities.length
      ? Math.max(...priorities)
      : 1) as Priority;

    const slaFail = acc.tickets.some((t) => t.sla_fail);
    const slaTicket = [...acc.tickets]
      .filter((t) => statusBucket(t.stage, t.closed) !== "done")
      .sort(
        (a, b) =>
          new Date(a.sla_deadline).getTime() - new Date(b.sla_deadline).getTime()
      )[0];

    conversations.push({
      id: `c-${key.replace(/[^a-z0-9]/gi, "")}`,
      customerKey: key,
      customerName: primary?.partner_name || acc.name,
      displayName,
      subject,
      phone: acc.phone || primary?.partner_phone || "",
      email: acc.email || primary?.partner_email || "",
      primaryTicketId: primary?.id ?? null,
      ticketIds: acc.tickets.map((t) => t.id),
      whatsappIds: acc.chats.map((c) => c.id),
      status: bucket,
      odooStage: stage,
      team_name: primary?.team_name || "Customer Care",
      tags: displayTags.length ? displayTags : tags.slice(0, 3),
      priority,
      assignee: primary?.user_name ?? acc.chats[0]?.agent_name ?? false,
      sla_deadline: slaTicket?.sla_deadline || primary?.sla_deadline,
      sla_fail: slaFail || slaTicket?.sla_fail,
      channels,
      updated_at,
      preview: previewText(lastHuman?.body || subject),
      unread,
      timeline: deduped,
      tickets: acc.tickets,
    });
  }

  return conversations.sort(
    (a, b) =>
      new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
  );
}

export function filterConversations(
  conversations: Conversation[],
  view: string,
  agentName: string,
  opts: {
    q?: string;
    team?: string;
    stage?: string;
    tag?: string;
    priority?: string;
    assignee?: string;
  } = {}
): Conversation[] {
  let list = [...conversations];

  switch (view) {
    case "my_open":
      list = list.filter(
        (c) => c.status !== "done" && c.assignee === agentName
      );
      break;
    case "team_open":
      // Lead default: all open conversations across the team
      list = list.filter((c) => c.status !== "done");
      break;
    case "unassigned":
      list = list.filter((c) => c.status !== "done" && !c.assignee);
      break;
    case "sla":
      list = list.filter((c) => {
        if (c.status === "done") return false;
        if (c.sla_fail) return true;
        if (!c.sla_deadline) return false;
        const end = new Date(c.sla_deadline);
        const dayEnd = new Date();
        dayEnd.setHours(23, 59, 59, 999);
        return end <= dayEnd;
      });
      break;
    case "waiting_customer":
      list = list.filter((c) => c.status === "waiting_customer");
      break;
    case "waiting_internal":
      list = list.filter((c) => c.status === "waiting_us");
      break;
    case "return_refund":
      list = list.filter(
        (c) =>
          c.odooStage === "Return & Refund" ||
          c.tags.includes("Return & Refund")
      );
      break;
    case "whatsapp":
      list = list.filter(
        (c) =>
          c.status !== "done" &&
          (c.channels.includes("whatsapp") || c.whatsappIds.length > 0)
      );
      break;
    case "all":
    default:
      break;
  }

  if (opts.team) list = list.filter((c) => c.team_name === opts.team);
  if (opts.stage) {
    // Accept either bucket or raw Odoo stage
    list = list.filter(
      (c) =>
        c.odooStage === opts.stage ||
        statusLabel(c.status) === opts.stage ||
        c.status === opts.stage
    );
  }
  if (opts.tag) list = list.filter((c) => c.tags.includes(opts.tag!));
  if (opts.priority !== undefined && opts.priority !== "")
    list = list.filter((c) => String(c.priority) === opts.priority);
  if (opts.assignee === "unassigned") list = list.filter((c) => !c.assignee);
  else if (opts.assignee) list = list.filter((c) => c.assignee === opts.assignee);

  if (opts.q) {
    const q = opts.q.toLowerCase();
    list = list.filter(
      (c) =>
        c.displayName.toLowerCase().includes(q) ||
        c.subject.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.preview.toLowerCase().includes(q) ||
        c.tags.some((t) => t.toLowerCase().includes(q)) ||
        c.customerName.toLowerCase().includes(q)
    );
  }

  return list;
}

/** Before/after examples for the report */
export const TITLE_BEFORE_AFTER = [
  {
    before: "WhatsApp: 9188XXXXX12",
    afterCustomer: "Ragini",
    afterSubject: "Installation · customer request",
  },
  {
    before: "Regarding my order",
    afterCustomer: "Nova",
    afterSubject: "Order status · hasn't shipped yet",
  },
  {
    before: "WhatsApp: 9197XXXXX77 (partner 🤗Paizzz🤗)",
    afterCustomer: "Paizzz",
    afterSubject: "Reduced Flow · customer request",
  },
  {
    before: "WhatsApp: 9189XXXXX36 (partner 🕉️)",
    afterCustomer: "WhatsApp customer · 8936",
    afterSubject: "Customer Unresponsive · customer request",
  },
];

// Keep Message import used for type docs
export type { Message };

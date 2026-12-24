import fs from "fs";
import path from "path";
import { cleanCustomerName } from "./names";
import { extractMentionedUserIds } from "./mentions";
import type {
  AgentAvailability,
  AgentRosterEntry,
  CannedResponse,
  ChatPatch,
  ConsoleConfig,
  MailTemplate,
  MetaUser,
  StageDef,
  TagTaxonomyEntry,
  TeamDef,
  Ticket,
  TicketMessage,
  TicketPatch,
  WaAccount,
  WaTemplate,
  WhatsAppChat,
  WhatsAppMessage,
} from "./types";
import {
  diffTicketTracking,
  fromOdooTracking,
  trackingEvent,
  type ChatterEvent,
  type OdooTrackingMessage,
} from "./chatter";

interface DemoOverrides {
  tickets: Record<string, Partial<Ticket>>;
  chats: Record<string, Partial<WhatsAppChat>>;
  ticketMessages: Record<string, TicketMessage[]>;
  chatMessages: Record<string, WhatsAppMessage[]>;
  ticketHistory: Record<string, ChatterEvent[]>;
  createdTickets: Ticket[];
  createdChats: WhatsAppChat[];
  deletedTicketIds: number[];
  agentAvailability?: AgentAvailability[];
  cannedResponses?: CannedResponse[];
  deletedCannedIds?: number[];
  agentNotes?: Record<string, AgentNote[]>;
}

export interface AgentNote {
  id: number;
  text: string;
  done: boolean;
  created_at: string;
}

function dataPath(...parts: string[]) {
  return path.join(process.cwd(), "data", ...parts);
}

/**
 * The raw Odoo export sometimes leaves HTML line breaks and Markdown
 * link syntax inside canned-response text, which would otherwise be
 * sent to a customer as literal "<br/>" and "[text](mailto:...)".
 */
function cleanCannedText(s: string): string {
  return s
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/\[([^\]]+)\]\((?:mailto:)?[^)]+\)/gi, "$1")
    .replace(/<\/?[a-z][^>]*>/gi, "");
}

function cleanCannedResponses(list: CannedResponse[]): CannedResponse[] {
  return list.map((c) => ({
    ...c,
    substitution: cleanCannedText(c.substitution),
  }));
}

function overridesPath() {
  // Vercel's deployed bundle (process.cwd()) is read-only outside /tmp —
  // "demo mode — changes stay local" still needs somewhere writable to
  // actually persist those in-memory-for-this-instance changes.
  if (process.env.VERCEL) {
    return path.join("/tmp", "demo-overrides.json");
  }
  return dataPath("demo-overrides.json");
}

function emptyOverrides(): DemoOverrides {
  return {
    tickets: {},
    chats: {},
    ticketMessages: {},
    chatMessages: {},
    ticketHistory: {},
    createdTickets: [],
    createdChats: [],
    deletedTicketIds: [],
    cannedResponses: [],
    deletedCannedIds: [],
    agentNotes: {},
  };
}

export function getAgentNotes(agentId: number): AgentNote[] {
  return readOverrides().agentNotes?.[String(agentId)] || [];
}

export function addAgentNote(agentId: number, text: string): AgentNote[] {
  const o = readOverrides();
  if (!o.agentNotes) o.agentNotes = {};
  const key = String(agentId);
  const note: AgentNote = {
    id: Date.now(),
    text,
    done: false,
    created_at: new Date().toISOString().replace("T", " ").slice(0, 19),
  };
  o.agentNotes[key] = [...(o.agentNotes[key] || []), note];
  writeOverrides(o);
  return o.agentNotes[key];
}

export function updateAgentNote(
  agentId: number,
  noteId: number,
  patch: { text?: string; done?: boolean }
): AgentNote[] {
  const o = readOverrides();
  const key = String(agentId);
  o.agentNotes = o.agentNotes || {};
  o.agentNotes[key] = (o.agentNotes[key] || []).map((n) =>
    n.id === noteId ? { ...n, ...patch } : n
  );
  writeOverrides(o);
  return o.agentNotes[key];
}

export function deleteAgentNote(agentId: number, noteId: number): AgentNote[] {
  const o = readOverrides();
  const key = String(agentId);
  o.agentNotes = o.agentNotes || {};
  o.agentNotes[key] = (o.agentNotes[key] || []).filter((n) => n.id !== noteId);
  writeOverrides(o);
  return o.agentNotes[key];
}

function appendHistory(o: DemoOverrides, ticketId: number, events: ChatterEvent[]) {
  if (!events.length) return;
  const key = String(ticketId);
  o.ticketHistory[key] = [...(o.ticketHistory[key] || []), ...events];
}

export function getTicketHistoryEvents(ticketId: number): ChatterEvent[] {
  return readOverrides().ticketHistory[String(ticketId)] || [];
}

let odooTrackingCache: Record<string, OdooTrackingMessage[]> | null = null;

function loadOdooTrackingMap(): Record<string, OdooTrackingMessage[]> {
  if (odooTrackingCache) return odooTrackingCache;
  try {
    const raw = JSON.parse(
      fs.readFileSync(dataPath("ticket_tracking_snapshot.json"), "utf8")
    );
    odooTrackingCache = (raw.ticket_tracking || {}) as Record<
      string,
      OdooTrackingMessage[]
    >;
  } catch {
    odooTrackingCache = {};
  }
  return odooTrackingCache;
}

/** Odoo mail.tracking.value export for a ticket, as chatter events. */
export function getOdooTrackingEvents(ticketId: number): ChatterEvent[] {
  const msgs = loadOdooTrackingMap()[String(ticketId)] || [];
  return fromOdooTracking(ticketId, msgs);
}

function readOverrides(): DemoOverrides {
  try {
    const raw = fs.readFileSync(overridesPath(), "utf8");
    return { ...emptyOverrides(), ...JSON.parse(raw) };
  } catch {
    return emptyOverrides();
  }
}

function writeOverrides(o: DemoOverrides) {
  fs.writeFileSync(overridesPath(), JSON.stringify(o, null, 2));
}

function tupleId(v: unknown): number | false {
  if (Array.isArray(v)) return Number(v[0]) || false;
  if (typeof v === "number") return v;
  return false;
}

function tupleName(v: unknown): string {
  if (Array.isArray(v)) return String(v[1] || "");
  if (typeof v === "string") return v;
  return "";
}

function normalizeTicket(raw: Record<string, unknown>): Ticket {
  const stageId = tupleId(raw.stage_id);
  const teamId = tupleId(raw.team_id);
  const userId = tupleId(raw.user_id);
  const partner = String(raw.partner_name || "");
  const cleanSubject =
    String(raw.clean_subject || raw.name || "").trim() || "Support request";
  return {
    id: Number(raw.id),
    ticket_ref: String(raw.ticket_ref || raw.id),
    name: String(raw.name || cleanSubject),
    clean_subject: cleanSubject,
    description: String(raw.description || ""),
    partner_name: partner,
    display_name: cleanCustomerName(partner),
    masked_phone: String(raw.masked_phone || ""),
    masked_email: String(raw.masked_email || ""),
    team_id: Number(teamId) || 1,
    team_name: tupleName(raw.team_id) || "Customer Care",
    stage_id: Number(stageId) || 1,
    stage_name:
      String(raw.stage_name || "") || tupleName(raw.stage_id) || "New",
    stage_fold: Boolean(raw.stage_fold),
    tags: Array.isArray(raw.tags) ? (raw.tags as string[]) : [],
    tag_groups: Array.isArray(raw.tag_groups)
      ? (raw.tag_groups as Ticket["tag_groups"])
      : [],
    priority: Number(raw.priority || 0) as Ticket["priority"],
    user_id: userId,
    user_name: userId ? tupleName(raw.user_id) : false,
    create_date: String(raw.create_date || ""),
    write_date: String(raw.write_date || ""),
    close_date: (raw.close_date as string) || false,
    sla_deadline: raw.sla_deadline ? String(raw.sla_deadline) : undefined,
    sla_fail: Boolean(raw.sla_fail),
    sla_status: String(raw.sla_status || ""),
    sla_policies: Array.isArray(raw.sla_policies)
      ? (raw.sla_policies as Ticket["sla_policies"])
      : [],
    channel: String(raw.channel || "email"),
    ws_manual_ticket: Boolean(raw.ws_manual_ticket),
    ws_whatsapp_channel_id: tupleId(raw.ws_whatsapp_channel_id) || false,
    ws_needs_agent_reply: Boolean(raw.ws_needs_agent_reply),
    ws_is_merged: Boolean(raw.ws_is_merged),
    ws_zoho_ticket_number: raw.ws_zoho_ticket_number
      ? String(raw.ws_zoho_ticket_number)
      : false,
    customer_key: String(raw.customer_key || ""),
    extracted_order_ids: Array.isArray(raw.extracted_order_ids)
      ? (raw.extracted_order_ids as string[])
      : [],
    extracted_awbs: Array.isArray(raw.extracted_awbs)
      ? (raw.extracted_awbs as string[])
      : [],
    linked_chat_ids: Array.isArray(raw.linked_chat_ids)
      ? (raw.linked_chat_ids as number[])
      : [],
    linked_orders: Array.isArray(raw.linked_orders)
      ? (raw.linked_orders as Ticket["linked_orders"])
      : [],
    messages: Array.isArray(raw.messages)
      ? (raw.messages as TicketMessage[])
      : [],
    first_response_hours:
      typeof raw.first_response_hours === "number"
        ? raw.first_response_hours
        : false,
    avg_response_hours:
      typeof raw.avg_response_hours === "number"
        ? raw.avg_response_hours
        : false,
    snooze_until: raw.snooze_until ? String(raw.snooze_until) : false,
    mentioned_user_ids: Array.isArray(raw.mentioned_user_ids)
      ? (raw.mentioned_user_ids as unknown[])
          .map((x) => Number(x))
          .filter((n) => Number.isFinite(n) && n > 0)
      : [],
  };
}

function normalizeChat(raw: Record<string, unknown>): WhatsAppChat {
  const name = String(raw.customer_name || "Customer");
  const consoleTab = raw.console_tab ? String(raw.console_tab) : undefined;
  let status = String(raw.chat_status || "closed");
  if (
    status === "bot" ||
    status === "bot_handling" ||
    raw.session_state === "ai_chat" ||
    raw.session_state === "new" ||
    consoleTab === "bot"
  ) {
    if (!raw.is_closed && status !== "missed" && status !== "closed" && consoleTab !== "missed") {
      status = "bot_handling";
    }
  }
  const chatStatus = ([
    "needs_reply",
    "waiting_on_customer",
    "missed",
    "bot_handling",
    "closed",
  ].includes(status)
    ? status
    : consoleTab === "open"
      ? "needs_reply"
      : "closed") as WhatsAppChat["chat_status"];
  const assignedId =
    tupleId(raw.assigned_user_id) ||
    (typeof raw.assigned_user_id === "number" ? raw.assigned_user_id : false);
  const handledId =
    tupleId(raw.handled_by_id) ||
    (typeof raw.handled_by_id === "number" ? raw.handled_by_id : false);
  return {
    id: Number(raw.id),
    channel_id: Number(raw.channel_id || raw.id),
    account_id: Number(raw.account_id || 4),
    account_label: String(raw.account_label || "Main"),
    customer_name: name,
    display_name: cleanCustomerName(name),
    masked_phone: String(raw.masked_phone || ""),
    customer_key: String(raw.customer_key || ""),
    chat_status: chatStatus,
    window_status: raw.window_status === "expired" ? "expired" : "active",
    window_valid_until: raw.window_valid_until
      ? String(raw.window_valid_until)
      : undefined,
    pending_count: Number(raw.pending_count || 0),
    needs_reply: Boolean(raw.needs_reply),
    assigned_user_id: assignedId,
    assigned_user_name: raw.assigned_user_name
      ? String(raw.assigned_user_name)
      : false,
    handled_by_id: handledId || false,
    handled_by_name: raw.handled_by_name ? String(raw.handled_by_name) : undefined,
    ticket_id:
      tupleId(raw.ticket_id) ||
      (typeof raw.ticket_id === "number" ? raw.ticket_id : false),
    is_closed: Boolean(raw.is_closed) || consoleTab === "closed",
    ws_missed_chat: Boolean(raw.ws_missed_chat) || consoleTab === "missed",
    ws_tag_exempt: Boolean(raw.ws_tag_exempt),
    console_tab: consoleTab,
    session_state: raw.session_state ? String(raw.session_state) : undefined,
    started: raw.started ? String(raw.started) : undefined,
    queued_at: raw.queued_at ? String(raw.queued_at) : undefined,
    closed_at: raw.closed_at ? String(raw.closed_at) : undefined,
    last_message_at: String(raw.last_message_at || raw.started || ""),
    tags: Array.isArray(raw.tags) ? (raw.tags as string[]) : [],
    priority: Number(raw.priority || 0),
    ws_known_order: raw.ws_known_order ? String(raw.ws_known_order) : "",
    ws_known_product: raw.ws_known_product ? String(raw.ws_known_product) : "",
    ws_topic_family: raw.ws_topic_family ? String(raw.ws_topic_family) : "",
    ws_feedback_rating: raw.ws_feedback_rating
      ? String(raw.ws_feedback_rating)
      : false,
    ws_manager_feedback_rating: raw.ws_manager_feedback_rating
      ? String(raw.ws_manager_feedback_rating)
      : false,
    ws_manager_feedback_notes: raw.ws_manager_feedback_notes
      ? String(raw.ws_manager_feedback_notes)
      : "",
    ws_agent_goal: raw.ws_agent_goal ? String(raw.ws_agent_goal) : undefined,
    ws_avoid_user_id:
      tupleId(raw.ws_avoid_user_id) ||
      (typeof raw.ws_avoid_user_id === "number" ? raw.ws_avoid_user_id : false),
    ws_bot_on_queue_full_idle: Boolean(raw.ws_bot_on_queue_full_idle),
    link_candidates: Array.isArray(raw.link_candidates)
      ? (raw.link_candidates as WhatsAppChat["link_candidates"])
      : [],
    messages: Array.isArray(raw.messages)
      ? (raw.messages as WhatsAppMessage[])
      : [],
  };
}

const DEFAULT_CONSOLE_CONFIG: ConsoleConfig = {
  max_open_chats: 7,
  business_hours: {
    start: "09:30",
    end: "18:30",
    timezone: "Asia/Kolkata",
    days: "Mon-Sun",
  },
  tag_required_since: "2026-10-30 05:32:56",
  manager_user_ids: [2, 127, 805],
  csat_totals: { great: 855, okay: 321, not_good: 311 },
};

let cache: {
  tickets: Ticket[];
  chats: WhatsAppChat[];
  stages: StageDef[];
  teams: TeamDef[];
  tags: { id: number; name: string }[];
  tag_taxonomy: TagTaxonomyEntry[];
  sla_policies: unknown[];
  canned: CannedResponse[];
  mail_templates: MailTemplate[];
  wa_templates: WaTemplate[];
  accounts: WaAccount[];
  roster: AgentRosterEntry[];
  users: MetaUser[];
  consoleConfig: ConsoleConfig;
  agentAvailability: AgentAvailability[];
  tabCountsLive: Record<string, number>;
  loadedAt: number;
} | null = null;

/**
 * Demo enrichment: fold a few closed sessions into active customers so the
 * UI can show one conversation with chronological session dividers.
 * Also seed a couple of open Bot sessions (snapshot has 0 live ai_chat).
 */
function mergeDemoSessions(chats: WhatsAppChat[]): WhatsAppChat[] {
  const byAccount = new Map<number, WhatsAppChat[]>();
  for (const c of chats) {
    if (!byAccount.has(c.account_id)) byAccount.set(c.account_id, []);
    byAccount.get(c.account_id)!.push(c);
  }
  const out = chats.map((c) => ({ ...c }));
  const byId = new Map(out.map((c) => [c.id, c]));

  for (const [, list] of byAccount) {
    const primaries = list
      .filter((c) => c.chat_status !== "closed" || c.ws_missed_chat)
      .sort(
        (a, b) =>
          new Date(b.last_message_at).getTime() -
          new Date(a.last_message_at).getTime()
      )
      .slice(0, 6);
    const closedPool = list
      .filter((c) => c.chat_status === "closed" && !c.ws_missed_chat)
      .sort(
        (a, b) =>
          new Date(a.last_message_at).getTime() -
          new Date(b.last_message_at).getTime()
      );

    let poolIdx = 0;
    for (const primary of primaries) {
      const take = Math.min(3, closedPool.length - poolIdx);
      for (let i = 0; i < take; i++) {
        const donor = closedPool[poolIdx++];
        const target = byId.get(donor.id);
        if (!target) continue;
        target.customer_key = primary.customer_key;
        target.customer_name = primary.customer_name;
        target.display_name = primary.display_name;
        target.masked_phone = primary.masked_phone;
      }
    }
  }

  // Seed Bot tab when snapshot has 0 live bot sessions
  const liveBot = out.filter(
    (c) =>
      !c.is_closed &&
      (c.console_tab === "bot" ||
        c.chat_status === "bot_handling" ||
        c.session_state === "ai_chat" ||
        c.session_state === "new")
  ).length;
  if (liveBot === 0) {
    const botSeeds = out
      .filter(
        (c) =>
          c.console_tab === "open" &&
          !c.is_closed &&
          !c.ws_missed_chat &&
          c.assigned_user_id
      )
      .slice(0, 3);
    for (const c of botSeeds) {
      c.session_state = "ai_chat";
      c.chat_status = "bot_handling";
      c.console_tab = "bot";
      c.assigned_user_id = false;
      c.assigned_user_name = false;
    }
  }

  // Seed Unassigned queue (live often 0) from overloaded agents
  const unassignedLive = out.filter(
    (c) => c.console_tab === "open" && !c.is_closed && !c.assigned_user_id
  ).length;
  if (unassignedLive === 0) {
    const candidates = out
      .filter(
        (c) =>
          c.console_tab === "open" &&
          !c.is_closed &&
          typeof c.assigned_user_id === "number" &&
          (c.assigned_user_id === 166 || c.assigned_user_id === 1056)
      )
      .sort(
        (a, b) =>
          new Date(a.last_message_at).getTime() -
          new Date(b.last_message_at).getTime()
      )
      .slice(0, 5);
    const now = new Date().toISOString().replace("T", " ").slice(0, 19);
    for (const c of candidates) {
      c.assigned_user_id = false;
      c.assigned_user_name = false;
      c.queued_at = c.queued_at || now;
      c.console_tab = "open";
      c.session_state = "routed";
    }
  }

  // Keep Satya visually over cap for Agents board demo (~9/7)
  const satyaOpen = out.filter(
    (c) => c.console_tab === "open" && !c.is_closed && c.assigned_user_id === 166
  );
  if (satyaOpen.length < 9) {
    const borrow = out
      .filter(
        (c) =>
          c.console_tab === "open" &&
          !c.is_closed &&
          typeof c.assigned_user_id === "number" &&
          c.assigned_user_id !== 166
      )
      .slice(0, 9 - satyaOpen.length);
    for (const c of borrow) {
      c.assigned_user_id = 166;
      c.assigned_user_name = "Satya Jayanth Chilla";
    }
  }

  return out;
}

/**
 * Support Tickets membership must only ever come from a real "@Name" typed
 * in an internal note — never an automatic system action (SLA escalation,
 * auto-assignment, etc). So mentioned_user_ids is derived purely by scanning
 * each ticket's actual note text, the same way a live note does it.
 */
function applyMentionsToTickets(
  tickets: Ticket[],
  users: MetaUser[]
): Ticket[] {
  return tickets.map((t) => {
    const ids = new Set<number>();
    for (const m of t.messages || []) {
      if (!m.internal) continue;
      for (const id of extractMentionedUserIds(m.body || "", users)) {
        ids.add(id);
      }
    }
    return { ...t, mentioned_user_ids: [...ids] };
  });
}

function loadBase() {
  const hd = JSON.parse(fs.readFileSync(dataPath("helpdesk_snapshot.json"), "utf8"));
  const wa = JSON.parse(fs.readFileSync(dataPath("whatsapp_snapshot.json"), "utf8"));
  const chats = mergeDemoSessions(
    (wa.chats as Record<string, unknown>[]).map(normalizeChat)
  );
  const tickets = applyMentionsToTickets(
    (hd.tickets as Record<string, unknown>[]).map(normalizeTicket),
    hd.users as MetaUser[]
  );
  const consoleConfig: ConsoleConfig = {
    ...DEFAULT_CONSOLE_CONFIG,
    ...(wa.console_config || {}),
    csat_totals: {
      ...DEFAULT_CONSOLE_CONFIG.csat_totals,
      ...((wa.console_config && wa.console_config.csat_totals) || {}),
    },
  };
  let agentAvailability: AgentAvailability[] = Array.isArray(
    wa.agent_availability
  )
    ? (wa.agent_availability as AgentAvailability[]).map((a) => ({
        ...a,
        max_open_chats: a.max_open_chats || consoleConfig.max_open_chats,
      }))
    : [];
  // Ensure console managers appear on Agents board (Administrator / lead)
  if (!agentAvailability.some((a) => a.user_id === 2)) {
    agentAvailability = [
      {
        user_id: 2,
        name: "Team Lead",
        first_name: "Lead",
        role: "manager",
        is_active: true,
        open_chats: 0,
        max_open_chats: consoleConfig.max_open_chats,
      },
      ...agentAvailability,
    ];
  }

  return {
    tickets,
    chats,
    stages: hd.stages as StageDef[],
    teams: hd.teams as TeamDef[],
    tags: hd.tags as { id: number; name: string }[],
    tag_taxonomy: hd.tag_taxonomy as TagTaxonomyEntry[],
    sla_policies: hd.sla_policies || [],
    canned: cleanCannedResponses(hd.canned_responses as CannedResponse[]),
    mail_templates: (hd.mail_templates as MailTemplate[]).filter(
      (t) => !/^test$/i.test(t.name)
    ),
    wa_templates: wa.templates as WaTemplate[],
    accounts: wa.accounts as WaAccount[],
    roster: hd.agent_roster as AgentRosterEntry[],
    users: hd.users as MetaUser[],
    consoleConfig,
    agentAvailability,
    tabCountsLive: (wa.tab_counts_live || {}) as Record<string, number>,
  };
}

function applyOverrides(): typeof cache {
  const base = loadBase();
  const o = readOverrides();
  const ticketMap = new Map<number, Ticket>();
  for (const t of base.tickets) {
    if (o.deletedTicketIds.includes(t.id)) continue;
    const patch = o.tickets[String(t.id)];
    const extraMsgs = o.ticketMessages[String(t.id)] || [];
    ticketMap.set(t.id, {
      ...t,
      ...patch,
      messages: [...t.messages, ...extraMsgs],
    });
  }
  for (const t of o.createdTickets) {
    const extraMsgs = o.ticketMessages[String(t.id)] || [];
    ticketMap.set(t.id, { ...t, messages: [...t.messages, ...extraMsgs] });
  }

  const chatMap = new Map<number, WhatsAppChat>();
  for (const c of base.chats) {
    const patch = o.chats[String(c.id)];
    const extraMsgs = o.chatMessages[String(c.id)] || [];
    chatMap.set(c.id, {
      ...c,
      ...patch,
      messages: [...c.messages, ...extraMsgs],
    });
  }
  for (const c of o.createdChats) {
    const extraMsgs = o.chatMessages[String(c.id)] || [];
    chatMap.set(c.id, { ...c, messages: [...c.messages, ...extraMsgs] });
  }

  const oAvail = o.agentAvailability;
  const deletedCanned = new Set(o.deletedCannedIds || []);
  const cannedBase = base.canned.filter((c) => !deletedCanned.has(c.id));
  const cannedExtra = o.cannedResponses || [];
  const cannedMap = new Map<number, CannedResponse>();
  for (const c of cannedBase) cannedMap.set(c.id, c);
  for (const c of cannedExtra) cannedMap.set(c.id, c);

  return {
    ...base,
    tickets: [...ticketMap.values()].sort(
      (a, b) =>
        new Date(b.write_date).getTime() - new Date(a.write_date).getTime()
    ),
    chats: [...chatMap.values()].sort(
      (a, b) =>
        new Date(b.last_message_at).getTime() -
        new Date(a.last_message_at).getTime()
    ),
    canned: [...cannedMap.values()].sort((a, b) => a.source.localeCompare(b.source)),
    agentAvailability: oAvail?.length ? oAvail : base.agentAvailability,
    loadedAt: Date.now(),
  };
}

export function getStore() {
  if (!cache) cache = applyOverrides();
  return cache!;
}

export function invalidateStore() {
  cache = null;
}

export function listTickets(): Ticket[] {
  return getStore().tickets;
}

export function getTicket(id: number): Ticket | null {
  return getStore().tickets.find((t) => t.id === id) || null;
}

export function listChats(): WhatsAppChat[] {
  return getStore().chats;
}

export function getChat(id: number): WhatsAppChat | null {
  return getStore().chats.find((c) => c.id === id || c.channel_id === id) || null;
}

export function getMeta() {
  const s = getStore();
  const today = new Date().toISOString().slice(0, 10);
  const onlineIds = new Set(
    s.roster
      .filter((r) => r.is_active && String(r.roster_date) === today)
      .map((r) => (Array.isArray(r.user_id) ? r.user_id[0] : r.user_id))
  );
  // Also treat today's roster entries even if date format differs — include all active
  for (const r of s.roster) {
    if (r.is_active) {
      onlineIds.add(Array.isArray(r.user_id) ? r.user_id[0] : Number(r.user_id));
    }
  }
  return {
    stages: s.stages,
    teams: s.teams,
    tags: s.tags,
    tag_taxonomy: s.tag_taxonomy,
    sla_policies: s.sla_policies,
    canned_responses: s.canned,
    mail_templates: s.mail_templates,
    wa_templates: s.wa_templates,
    accounts: s.accounts,
    roster: s.roster,
    users: s.users,
    agents: s.users
      .filter((u) => u.active && u.role !== "admin")
      .map((u) => ({
        id: u.id,
        name: u.name,
        first_name: u.first_name || cleanCustomerName(u.name),
        role: u.role,
        online: onlineIds.has(u.id),
      })),
    demoMode: true,
  };
}

export function patchTicket(
  id: number,
  patch: TicketPatch,
  opts?: { author?: string }
): Ticket {
  const existing = getTicket(id);
  if (!existing) throw new Error("Ticket not found");
  const o = readOverrides();
  const stages = getStore().stages;
  let next: Partial<Ticket> = {
    ...patch,
    write_date: new Date().toISOString().replace("T", " ").slice(0, 19),
  };
  if (patch.stage_name || patch.stage_id) {
    const teamId = (patch.team_id ?? existing.team_id) as number;
    const stage =
      stages.find(
        (s) => s.id === patch.stage_id && s.team_ids.includes(teamId)
      ) ||
      stages.find(
        (s) => s.name === patch.stage_name && s.team_ids.includes(teamId)
      );
    if (stage) {
      next.stage_id = stage.id;
      next.stage_name = stage.name;
      next.stage_fold = stage.fold;
      if (stage.fold) next.close_date = next.write_date;
    }
  }
  o.tickets[String(id)] = { ...(o.tickets[String(id)] || {}), ...next };
  const after = { ...existing, ...o.tickets[String(id)] } as Ticket;
  appendHistory(
    o,
    id,
    diffTicketTracking(existing, after, opts?.author || "Agent")
  );
  writeOverrides(o);
  invalidateStore();
  return getTicket(id)!;
}

export function postTicketMessage(
  id: number,
  body: string,
  opts: {
    internal?: boolean;
    author: string;
    channel?: string;
    attachments?: { name: string; size: number; mime?: string }[];
    mentionedUserIds?: number[];
  }
): Ticket {
  const o = readOverrides();
  const msg: TicketMessage = {
    id: Date.now(),
    date: new Date().toISOString().replace("T", " ").slice(0, 19),
    author: opts.author,
    author_role: opts.internal ? "agent" : "agent",
    type: opts.internal ? "comment" : "email",
    internal: Boolean(opts.internal),
    is_system_notice: false,
    body,
    channel: opts.channel || "email",
    attachments: opts.attachments || [],
  };
  o.ticketMessages[String(id)] = [
    ...(o.ticketMessages[String(id)] || []),
    msg,
  ];
  const existing = getTicket(id);
  const mentionPatch: Partial<Ticket> = {
    write_date: msg.date,
  };
  if (opts.internal && opts.mentionedUserIds?.length) {
    const merged = [
      ...new Set([
        ...(existing?.mentioned_user_ids || []),
        ...opts.mentionedUserIds,
      ]),
    ];
    mentionPatch.mentioned_user_ids = merged;
  }
  o.tickets[String(id)] = {
    ...(o.tickets[String(id)] || {}),
    ...mentionPatch,
  };
  writeOverrides(o);
  invalidateStore();
  return getTicket(id)!;
}

export function patchChat(id: number, patch: ChatPatch): WhatsAppChat {
  const existing = getChat(id);
  if (!existing) throw new Error("Chat not found");
  const o = readOverrides();
  const key = String(existing.id);
  const normalized: Partial<WhatsAppChat> = { ...(patch as Partial<WhatsAppChat>) };
  if (patch.queued_at === false) normalized.queued_at = undefined;
  if (patch.closed_at === false) normalized.closed_at = undefined;
  o.chats[key] = {
    ...(o.chats[key] || {}),
    ...normalized,
    last_message_at: new Date().toISOString().replace("T", " ").slice(0, 19),
  };
  writeOverrides(o);
  invalidateStore();
  return getChat(existing.id)!;
}

export function postChatMessage(
  id: number,
  body: string,
  opts: {
    internal?: boolean;
    author: string;
    from?: "agent" | "bot" | "system";
    template?: boolean;
    allowExpired?: boolean;
    attachments?: { name: string; size: number; mime?: string }[];
  }
): WhatsAppChat {
  const existing = getChat(id);
  if (!existing) throw new Error("Chat not found");
  if (
    !opts.internal &&
    !opts.template &&
    !opts.allowExpired &&
    existing.window_status === "expired"
  ) {
    throw new Error(
      "24-hour Meta WhatsApp window closed. Send an approved utility template."
    );
  }
  const o = readOverrides();
  const msg: WhatsAppMessage = {
    id: Date.now(),
    date: new Date().toISOString().replace("T", " ").slice(0, 19),
    from: opts.internal ? "agent" : opts.from || "agent",
    sender_role: opts.internal ? "agent" : opts.from || "agent",
    type: opts.template ? "whatsapp_template" : "whatsapp_message",
    internal: Boolean(opts.internal),
    wa_delivery_state: opts.internal ? undefined : "sent",
    body,
    author: opts.author,
    attachments: opts.attachments || [],
  };
  const key = String(existing.id);
  o.chatMessages[key] = [...(o.chatMessages[key] || []), msg];
  const chatPatch: Partial<WhatsAppChat> = {
    last_message_at: msg.date,
  };
  if (!opts.internal) {
    chatPatch.pending_count = 0;
    if (existing.chat_status === "needs_reply" || existing.chat_status === "missed") {
      chatPatch.chat_status = "waiting_on_customer";
    }
    if (opts.template && existing.window_status === "expired") {
      chatPatch.window_status = "active";
      chatPatch.is_closed = false;
      if (existing.chat_status === "closed" || existing.chat_status === "missed") {
        chatPatch.chat_status = "waiting_on_customer";
      }
    }
  }
  o.chats[key] = { ...(o.chats[key] || {}), ...chatPatch };
  writeOverrides(o);
  invalidateStore();
  return getChat(existing.id)!;
}

export function createTicket(input: {
  partner_name: string;
  clean_subject: string;
  description?: string;
  team_id?: number;
  stage_name?: string;
  user_id?: number | false;
  user_name?: string | false;
  channel?: string;
  tags?: string[];
  linked_chat_ids?: number[];
  customer_key?: string;
  ws_whatsapp_channel_id?: number | false;
}): Ticket {
  const o = readOverrides();
  const stages = getStore().stages;
  const stage =
    stages.find((s) => s.name === (input.stage_name || "New") && s.team_ids.includes(input.team_id || 1)) ||
    stages.find((s) => s.name === "New");
  const id = 900000 + Math.floor(Math.random() * 90000);
  const now = new Date().toISOString().replace("T", " ").slice(0, 19);
  const ticket: Ticket = {
    id,
    ticket_ref: String(id),
    name: input.clean_subject,
    clean_subject: input.clean_subject,
    description: input.description || "",
    partner_name: input.partner_name,
    display_name: cleanCustomerName(input.partner_name),
    masked_phone: "",
    masked_email: "",
    team_id: input.team_id || 1,
    team_name:
      getStore().teams.find((t) => t.id === (input.team_id || 1))?.name ||
      "Customer Care",
    stage_id: stage?.id || 1,
    stage_name: stage?.name || "New",
    stage_fold: stage?.fold || false,
    tags: input.tags || [],
    tag_groups: [],
    priority: 0,
    user_id: input.user_id ?? false,
    user_name: input.user_name ?? false,
    create_date: now,
    write_date: now,
    sla_fail: false,
    sla_status: "ongoing",
    sla_policies: [],
    channel: input.channel || "manual",
    ws_manual_ticket: true,
    ws_whatsapp_channel_id: input.ws_whatsapp_channel_id ?? false,
    ws_needs_agent_reply: false,
    ws_is_merged: false,
    customer_key: input.customer_key || `cust_demo_${id}`,
    extracted_order_ids: [],
    extracted_awbs: [],
    linked_chat_ids: input.linked_chat_ids || [],
    linked_orders: [],
    mentioned_user_ids: [],
    messages: [
      {
        id: Date.now(),
        date: now,
        author: "System",
        author_role: "system",
        internal: true,
        is_system_notice: true,
        body: "Ticket created in demo mode (local only).",
      },
    ],
  };
  o.createdTickets.push(ticket);
  writeOverrides(o);
  invalidateStore();
  return ticket;
}

export function mergeTickets(
  sourceId: number,
  targetId: number,
  opts?: { author?: string }
): Ticket {
  const source = getTicket(sourceId);
  const target = getTicket(targetId);
  if (!source || !target) throw new Error("Ticket not found");
  if (source.id === target.id) throw new Error("Cannot merge into itself");
  const o = readOverrides();
  const now = new Date().toISOString().replace("T", " ").slice(0, 19);
  const author = opts?.author || "System";
  const notice: TicketMessage = {
    id: Date.now(),
    date: now,
    author,
    author_role: "system",
    internal: true,
    is_system_notice: true,
    body: `Merged ticket #${source.ticket_ref} into #${target.ticket_ref} (demo).`,
  };
  o.ticketMessages[String(targetId)] = [
    ...(o.ticketMessages[String(targetId)] || []),
    ...source.messages.filter((m) => !m.is_system_notice),
    notice,
  ];
  o.tickets[String(targetId)] = {
    ...(o.tickets[String(targetId)] || {}),
    write_date: now,
    linked_chat_ids: [
      ...new Set([
        ...(target.linked_chat_ids || []),
        ...(source.linked_chat_ids || []),
      ]),
    ],
  };
  const mergedStage = getStore().stages.find((s) => s.name === "Merged");
  o.tickets[String(sourceId)] = {
    ...(o.tickets[String(sourceId)] || {}),
    stage_name: "Merged",
    stage_id: mergedStage?.id || 26,
    stage_fold: true,
    ws_is_merged: true,
    ws_merged_into_id: target.id,
    ws_merged_into_ref: target.ticket_ref,
    write_date: now,
    close_date: now,
  };
  appendHistory(o, targetId, [
    trackingEvent({
      ticketId: targetId,
      author,
      kind: "merge",
      summary: `Merged ticket #${source.ticket_ref} into #${target.ticket_ref}`,
      old: String(source.ticket_ref),
      new: String(target.ticket_ref),
      field: "merge",
      date: now,
    }),
  ]);
  appendHistory(o, sourceId, [
    trackingEvent({
      ticketId: sourceId,
      author,
      kind: "merge",
      summary: `Merged into #${target.ticket_ref}`,
      old: source.stage_name,
      new: "Merged",
      field: "stage_id",
      date: now,
    }),
  ]);
  writeOverrides(o);
  invalidateStore();
  return getTicket(targetId)!;
}

export function linkChatToTicket(chatId: number, ticketId: number) {
  const chat = getChat(chatId);
  const ticket = getTicket(ticketId);
  if (!chat || !ticket) throw new Error("Not found");
  const o = readOverrides();
  o.chats[String(chat.id)] = {
    ...(o.chats[String(chat.id)] || {}),
    ticket_id: ticketId,
  };
  const links = new Set([...(ticket.linked_chat_ids || []), chat.id]);
  o.tickets[String(ticketId)] = {
    ...(o.tickets[String(ticketId)] || {}),
    linked_chat_ids: [...links],
    ws_whatsapp_channel_id: ticket.ws_whatsapp_channel_id || chat.channel_id,
  };
  writeOverrides(o);
  invalidateStore();
  return { chat: getChat(chat.id)!, ticket: getTicket(ticketId)! };
}

export function fillCanned(
  text: string,
  opts: {
    agentName?: string;
    customerName?: string;
    ticketNumber?: string | number;
  } = {}
) {
  const agent = (opts.agentName || "").split(/\s+/)[0] || opts.agentName || "";
  const customer =
    (opts.customerName || "").split(/\s+/)[0] || opts.customerName || "";
  const ticket = opts.ticketNumber != null ? String(opts.ticketNumber) : "";
  return text
    .replace(/%attender\.name%/gi, agent)
    .replace(/%partner\.name%/gi, customer)
    .replace(/%customer\.name%/gi, customer)
    .replace(/%ticket\.number%/gi, ticket)
    .replace(/%ticket\.id%/gi, ticket)
    .replace(/\{\{agent\}\}/gi, agent)
    .replace(/\{\{customer\}\}/gi, customer)
    .replace(/\{\{ticket\}\}/gi, ticket)
    .replace(/\{\{1\}\}/g, customer || agent)
    .replace(/\{\{2\}\}/g, ticket || agent);
}

export function listCanned(): CannedResponse[] {
  return getStore().canned;
}

export function upsertCanned(
  input: Partial<CannedResponse> & { source: string; substitution: string }
): CannedResponse {
  const o = readOverrides();
  const existing = listCanned().find(
    (c) => c.id === input.id || c.source === input.source
  );
  const id = existing?.id || input.id || 800000 + Math.floor(Math.random() * 90000);
  const row: CannedResponse = {
    id,
    source: input.source.replace(/^\//, "").trim(),
    substitution: input.substitution,
    description: input.description ?? existing?.description ?? false,
    is_shared: input.is_shared ?? existing?.is_shared ?? true,
  };
  const others = (o.cannedResponses || []).filter((c) => c.id !== id);
  o.cannedResponses = [...others, row];
  if (o.deletedCannedIds) {
    o.deletedCannedIds = o.deletedCannedIds.filter((x) => x !== id);
  }
  writeOverrides(o);
  invalidateStore();
  return row;
}

export function deleteCanned(id: number) {
  const o = readOverrides();
  o.cannedResponses = (o.cannedResponses || []).filter((c) => c.id !== id);
  o.deletedCannedIds = [...new Set([...(o.deletedCannedIds || []), id])];
  writeOverrides(o);
  invalidateStore();
}

export function getConsoleConfig(): ConsoleConfig {
  return getStore().consoleConfig;
}

export function getAgentAvailability(): AgentAvailability[] {
  return getStore().agentAvailability;
}

export function setAgentAvailability(list: AgentAvailability[]) {
  const o = readOverrides();
  o.agentAvailability = list;
  writeOverrides(o);
  invalidateStore();
  return getAgentAvailability();
}

export function getTabCountsLive() {
  return getStore().tabCountsLive;
}

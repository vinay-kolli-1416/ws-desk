import { computeChatTicketLinks } from "./linking";
import { cleanCustomerName } from "./names";
import type { SessionUser, Ticket, WhatsAppChat } from "./types";
import { isLead } from "./roles";
import { isOpenTicket, meaningfulPreview, relativeTime } from "./utils";

export type SimpleStatus = "needs_reply" | "waiting" | "done";

export interface InboxRow {
  id: string;
  customer_key: string;
  display_name: string;
  subject: string;
  preview: string;
  channel: "email" | "whatsapp" | "both";
  status: SimpleStatus;
  updated_at: string;
  alert: boolean; // SLA breached or WA needs reply / missed
  primary_ticket_id: number | null;
  primary_chat_id: number | null;
  ticket_ids: number[];
  chat_ids: number[];
  assignee: string | null;
  team_name: string | null;
  priority: number;
  stage_name: string | null;
  chat_status: string | null;
  window_status: string | null;
  tags: string[];
}

function keyForTicket(t: Ticket): string {
  if (t.customer_key) return t.customer_key;
  if (t.masked_phone) return `phone:${t.masked_phone.replace(/\D/g, "").slice(-10)}`;
  return `name:${t.display_name.toLowerCase()}`;
}

function keyForChat(c: WhatsAppChat): string {
  if (c.customer_key) return c.customer_key;
  if (c.masked_phone) return `phone:${c.masked_phone.replace(/\D/g, "").slice(-10)}`;
  return `name:${c.display_name.toLowerCase()}`;
}

function ticketSimpleStatus(t: Ticket): SimpleStatus {
  if (t.stage_fold) return "done";
  if (
    t.ws_needs_agent_reply ||
    t.stage_name === "New" ||
    t.stage_name === "In Progress" ||
    t.stage_name === "Follow-Up Pending Internal" ||
    t.stage_name === "Return & Refund"
  )
    return "needs_reply";
  if (
    t.stage_name === "Follow-Up Pending Customer" ||
    t.stage_name === "On Hold"
  )
    return "waiting";
  return isOpenTicket(t) ? "needs_reply" : "done";
}

function chatSimpleStatus(c: WhatsAppChat): SimpleStatus {
  if (c.chat_status === "closed") return "done";
  if (c.chat_status === "needs_reply" || c.chat_status === "missed")
    return "needs_reply";
  if (c.chat_status === "waiting_on_customer" || c.chat_status === "bot_handling")
    return "waiting";
  return "waiting";
}

function ownsTicket(t: Ticket, s: SessionUser) {
  return t.user_id === s.agentId;
}
function ownsChat(c: WhatsAppChat, s: SessionUser) {
  if (c.assigned_user_id === s.agentId) return true;
  if (
    c.assigned_user_name &&
    String(c.assigned_user_name)
      .toLowerCase()
      .startsWith(s.displayName.toLowerCase())
  )
    return true;
  return false;
}

export function buildUnifiedInbox(
  tickets: Ticket[],
  chats: WhatsAppChat[],
  session: SessionUser
): InboxRow[] {
  let tix = tickets;
  let wa = chats;
  if (!isLead(session)) {
    tix = tickets.filter(
      (t) => ownsTicket(t, session) || (!t.user_id && !t.stage_fold)
    );
    wa = chats.filter(
      (c) =>
        ownsChat(c, session) ||
        c.chat_status === "missed" ||
        (!c.assigned_user_id && c.chat_status !== "closed")
    );
  }

  type Bucket = {
    key: string;
    tickets: Ticket[];
    chats: WhatsAppChat[];
  };
  const map = new Map<string, Bucket>();

  function bucket(key: string): Bucket {
    let b = map.get(key);
    if (!b) {
      b = { key, tickets: [], chats: [] };
      map.set(key, b);
    }
    return b;
  }

  for (const t of tix) bucket(keyForTicket(t)).tickets.push(t);
  for (const c of wa) {
    const k = keyForChat(c);
    // Also merge via link candidates into existing ticket buckets
    const links = computeChatTicketLinks(c, tickets);
    const openLink = links.find((l) => !l.stage_fold);
    const linkedTicket = openLink
      ? tickets.find((t) => t.id === openLink.ticket_id)
      : null;
    if (linkedTicket && map.has(keyForTicket(linkedTicket))) {
      bucket(keyForTicket(linkedTicket)).chats.push(c);
    } else {
      bucket(k).chats.push(c);
    }
  }

  const rows: InboxRow[] = [];
  for (const b of map.values()) {
    if (!b.tickets.length && !b.chats.length) continue;
    const primaryTicket =
      b.tickets.find((t) => !t.stage_fold) ||
      [...b.tickets].sort(
        (a, c) =>
          new Date(c.write_date).getTime() - new Date(a.write_date).getTime()
      )[0] ||
      null;
    const primaryChat =
      b.chats.find((c) => c.chat_status !== "closed") ||
      [...b.chats].sort(
        (a, c) =>
          new Date(c.last_message_at).getTime() -
          new Date(a.last_message_at).getTime()
      )[0] ||
      null;

    const display_name = cleanCustomerName(
      primaryTicket?.display_name ||
        primaryChat?.display_name ||
        primaryTicket?.partner_name ||
        "Customer"
    );
    const subject =
      primaryTicket?.clean_subject ||
      primaryChat?.ws_topic_family ||
      primaryChat?.tags?.[0] ||
      (primaryChat ? "WhatsApp conversation" : "Support request");

    const ticketPreview = primaryTicket
      ? meaningfulPreview(primaryTicket.messages, subject)
      : "";
    const chatPreview = primaryChat
      ? meaningfulPreview(primaryChat.messages)
      : "";
    const tTime = primaryTicket
      ? new Date(primaryTicket.write_date).getTime()
      : 0;
    const cTime = primaryChat
      ? new Date(primaryChat.last_message_at).getTime()
      : 0;
    const preview = cTime >= tTime ? chatPreview || ticketPreview : ticketPreview || chatPreview;

    const statuses = [
      ...b.tickets.map(ticketSimpleStatus),
      ...b.chats.map(chatSimpleStatus),
    ];
    let status: SimpleStatus = "done";
    if (statuses.includes("needs_reply")) status = "needs_reply";
    else if (statuses.includes("waiting")) status = "waiting";

    const updated_at =
      cTime >= tTime
        ? primaryChat!.last_message_at
        : primaryTicket?.write_date || primaryChat?.last_message_at || "";

    const alert =
      b.tickets.some((t) => !t.stage_fold && (t.sla_fail || t.sla_status === "failed")) ||
      b.chats.some(
        (c) => c.chat_status === "needs_reply" || c.chat_status === "missed"
      );

    const channel: InboxRow["channel"] =
      b.tickets.length && b.chats.length
        ? "both"
        : b.chats.length
          ? "whatsapp"
          : "email";

    const tags = [
      ...new Set([
        ...b.tickets.flatMap((t) => t.tags),
        ...b.chats.flatMap((c) => c.tags),
      ]),
    ];

    rows.push({
      id: `c-${b.key.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48)}`,
      customer_key: b.key,
      display_name,
      subject,
      preview,
      channel,
      status,
      updated_at,
      alert,
      primary_ticket_id: primaryTicket?.id ?? null,
      primary_chat_id: primaryChat?.id ?? null,
      ticket_ids: b.tickets.map((t) => t.id),
      chat_ids: b.chats.map((c) => c.id),
      assignee:
        (typeof primaryTicket?.user_name === "string" && primaryTicket.user_name) ||
        (typeof primaryChat?.assigned_user_name === "string" &&
          primaryChat.assigned_user_name) ||
        null,
      team_name: primaryTicket?.team_name || null,
      priority: primaryTicket?.priority ?? primaryChat?.priority ?? 0,
      stage_name: primaryTicket?.stage_name || null,
      chat_status: primaryChat?.chat_status || null,
      window_status: primaryChat?.window_status || null,
      tags,
    });
  }

  return rows.sort(
    (a, b) =>
      new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
  );
}

export function filterInboxRows(
  rows: InboxRow[],
  tab: string,
  opts: {
    q?: string;
    team?: string;
    tag?: string;
    priority?: string;
    assignee?: string;
    stage?: string;
    channel?: string;
  } = {}
) {
  let list = [...rows];
  if (tab === "needs_reply") list = list.filter((r) => r.status === "needs_reply");
  else if (tab === "waiting") list = list.filter((r) => r.status === "waiting");
  else if (tab === "done") list = list.filter((r) => r.status === "done");
  // "all" keeps everything

  if (opts.team) list = list.filter((r) => r.team_name === opts.team);
  if (opts.tag) list = list.filter((r) => r.tags.includes(opts.tag!));
  if (opts.priority !== undefined && opts.priority !== "")
    list = list.filter((r) => String(r.priority) === opts.priority);
  if (opts.assignee === "unassigned")
    list = list.filter((r) => !r.assignee);
  else if (opts.assignee)
    list = list.filter(
      (r) =>
        r.assignee === opts.assignee ||
        (r.assignee &&
          r.assignee.toLowerCase().startsWith(opts.assignee!.toLowerCase()))
    );
  if (opts.stage) list = list.filter((r) => r.stage_name === opts.stage);
  if (opts.channel === "email")
    list = list.filter((r) => r.channel === "email" || r.channel === "both");
  if (opts.channel === "whatsapp")
    list = list.filter((r) => r.channel === "whatsapp" || r.channel === "both");

  if (opts.q) {
    const q = opts.q.toLowerCase();
    list = list.filter(
      (r) =>
        r.display_name.toLowerCase().includes(q) ||
        r.subject.toLowerCase().includes(q) ||
        r.preview.toLowerCase().includes(q) ||
        r.tags.some((t) => t.toLowerCase().includes(q)) ||
        String(r.primary_ticket_id || "").includes(q)
    );
  }
  return list;
}

export function statusLabel(s: SimpleStatus) {
  if (s === "needs_reply") return "Needs reply";
  if (s === "waiting") return "Waiting";
  return "Done";
}

export { relativeTime };

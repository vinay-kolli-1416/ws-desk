import type { WhatsAppChat, WhatsAppMessage } from "./types";
import { meaningfulPreview } from "./utils";

function statusLabel(s: string) {
  switch (s) {
    case "needs_reply":
      return "Needs Reply";
    case "waiting_on_customer":
      return "Waiting on Customer";
    case "missed":
      return "Missed";
    case "bot_handling":
      return "Bot Handling";
    case "closed":
      return "Closed";
    default:
      return String(s).replace(/_/g, " ");
  }
}

/** Group key: one conversation per customer per WhatsApp number (Main/APS). */
export function conversationKey(c: WhatsAppChat): string {
  const identity =
    c.customer_key ||
    c.masked_phone ||
    `chat:${c.id}`;
  return `${identity}::${c.account_id || c.account_label}`;
}

export interface WaConversation {
  id: string;
  primary_chat_id: number;
  session_ids: number[];
  session_count: number;
  display_name: string;
  masked_phone: string;
  account_label: string;
  account_id: number;
  customer_key: string;
  chat_status: WhatsAppChat["chat_status"];
  window_status: WhatsAppChat["window_status"];
  pending_count: number;
  assignee: string | null;
  ticket_id: number | null;
  last_message_at: string;
  preview: string;
  sessions: WhatsAppChat[];
  messages: (WhatsAppMessage & { session_id: number; session_started?: string })[];
}

function defaultRank(c: WhatsAppChat): number {
  switch (c.chat_status) {
    case "needs_reply":
      return 0;
    case "waiting_on_customer":
      return 1;
    case "missed":
      return 2;
    case "bot_handling":
      return 3;
    default:
      return 4;
  }
}

/** Pick the live-most-relevant session as primary for a group. */
function pickPrimary(
  sessions: WhatsAppChat[],
  rank: (c: WhatsAppChat) => number = defaultRank
): WhatsAppChat {
  return [...sessions].sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    return (
      new Date(b.last_message_at).getTime() -
      new Date(a.last_message_at).getTime()
    );
  })[0];
}

export function buildConversations(
  chats: WhatsAppChat[],
  opts: { rank?: (c: WhatsAppChat) => number } = {}
): WaConversation[] {
  const map = new Map<string, WhatsAppChat[]>();
  for (const c of chats) {
    const key = conversationKey(c);
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(c);
  }

  const out: WaConversation[] = [];
  for (const [id, sessions] of map) {
    sessions.sort(
      (a, b) =>
        new Date(a.started || a.last_message_at).getTime() -
        new Date(b.started || b.last_message_at).getTime()
    );
    const primary = pickPrimary(sessions, opts.rank);
    const messages = sessions.flatMap((s) =>
      (s.messages || []).map((m) => ({
        ...m,
        session_id: s.id,
        session_started: s.started || s.last_message_at,
      }))
    );
    messages.sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    );

    out.push({
      id,
      primary_chat_id: primary.id,
      session_ids: sessions.map((s) => s.id),
      session_count: sessions.length,
      display_name: primary.display_name,
      masked_phone: primary.masked_phone,
      account_label: primary.account_label,
      account_id: primary.account_id,
      customer_key: primary.customer_key,
      chat_status: primary.chat_status,
      window_status: primary.window_status,
      pending_count: sessions.reduce((n, s) => n + (s.pending_count || 0), 0),
      assignee:
        typeof primary.assigned_user_name === "string"
          ? primary.assigned_user_name
          : null,
      ticket_id: primary.ticket_id || null,
      last_message_at: primary.last_message_at,
      preview: meaningfulPreview(primary.messages),
      sessions,
      messages,
    });
  }

  out.sort(
    (a, b) =>
      new Date(b.last_message_at).getTime() -
      new Date(a.last_message_at).getTime()
  );
  return out;
}

export function conversationListItem(c: WaConversation) {
  return {
    id: c.primary_chat_id,
    conversation_id: c.id,
    session_ids: c.session_ids,
    session_count: c.session_count,
    display_name: c.display_name,
    masked_phone: c.masked_phone,
    account_label: c.account_label,
    chat_status: c.chat_status,
    window_status: c.window_status,
    pending_count: c.pending_count,
    assignee: c.assignee,
    ticket_id: c.ticket_id,
    last_message_at: c.last_message_at,
    preview: c.preview,
  };
}

export function linkedChatLabel(c: WhatsAppChat | WaConversation) {
  const account = c.account_label;
  const status = statusLabel(c.chat_status);
  const preview =
    "preview" in c && c.preview
      ? c.preview
      : "messages" in c
        ? meaningfulPreview(
            (c as WhatsAppChat).messages ||
              (c as WaConversation).messages ||
              []
          )
        : "";
  const when = c.last_message_at
    ? new Date(c.last_message_at).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
      })
    : "";
  const sessions =
    "session_count" in c && c.session_count > 1
      ? ` · ${c.session_count} sessions`
      : "";
  return `${account} · ${status} · ${preview || "—"}${when ? ` · ${when}` : ""}${sessions}`;
}

/** Group raw chats for a ticket's related list into one row per customer/number. */
export function groupLinkedChats(chats: WhatsAppChat[]): WaConversation[] {
  return buildConversations(chats);
}

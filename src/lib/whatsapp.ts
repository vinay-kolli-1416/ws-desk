import type { ChatStatus, WhatsAppChat } from "./types";
import { meaningfulPreview } from "./utils";
import {
  buildConversations,
  conversationListItem,
  type WaConversation,
} from "./wa-conversations";

/** Odoo console display states (ANALYSIS.md §3.2). */
export type WaQueue =
  | "needs_reply"
  | "waiting_on_customer"
  | "missed"
  | "bot_handling"
  | "closed";

export const WA_QUEUES: { id: WaQueue; label: string }[] = [
  { id: "needs_reply", label: "Needs Reply" },
  { id: "waiting_on_customer", label: "Waiting on Customer" },
  { id: "missed", label: "Missed" },
  { id: "bot_handling", label: "Bot Handling" },
  { id: "closed", label: "Closed" },
];

export function filterChats(
  chats: WhatsAppChat[],
  queue: WaQueue | string,
  opts: { account?: string; q?: string } = {}
): WhatsAppChat[] {
  let list = [...chats];

  switch (queue) {
    case "needs_reply":
      list = list.filter((c) => c.chat_status === "needs_reply");
      break;
    case "waiting":
    case "waiting_on_customer":
      list = list.filter((c) => c.chat_status === "waiting_on_customer");
      break;
    case "missed":
      list = list.filter((c) => c.chat_status === "missed");
      break;
    case "bot":
    case "bot_handling":
      list = list.filter((c) => c.chat_status === "bot_handling");
      break;
    case "closed":
      list = list.filter((c) => c.chat_status === "closed");
      break;
  }

  if (opts.account && opts.account !== "all") {
    list = list.filter(
      (c) => c.account_label.toLowerCase() === opts.account!.toLowerCase()
    );
  }

  if (opts.q) {
    const q = opts.q.toLowerCase();
    list = list.filter(
      (c) =>
        c.display_name.toLowerCase().includes(q) ||
        c.customer_name.toLowerCase().includes(q) ||
        c.masked_phone.toLowerCase().includes(q) ||
        c.messages.some((m) => m.body.toLowerCase().includes(q))
    );
  }

  if (queue === "needs_reply") {
    list.sort((a, b) => {
      if (b.pending_count !== a.pending_count)
        return b.pending_count - a.pending_count;
      return (
        new Date(a.last_message_at).getTime() -
        new Date(b.last_message_at).getTime()
      );
    });
  } else {
    list.sort(
      (a, b) =>
        new Date(b.last_message_at).getTime() -
        new Date(a.last_message_at).getTime()
    );
  }

  return list;
}

/** Filter + group into one row per customer per number. */
export function filterConversations(
  chats: WhatsAppChat[],
  queue: WaQueue | string,
  opts: { account?: string; q?: string } = {}
): WaConversation[] {
  // Filter sessions first, then group — a conversation appears in a tab if
  // its primary (most relevant) session matches after regrouping all chats
  // that belong to the same customer in that account.
  const allGrouped = buildConversations(chats);
  let groups = allGrouped;

  if (opts.account && opts.account !== "all") {
    groups = groups.filter(
      (g) => g.account_label.toLowerCase() === opts.account!.toLowerCase()
    );
  }

  const qNorm = queue === "waiting" ? "waiting_on_customer" : queue === "bot" ? "bot_handling" : queue;
  groups = groups.filter((g) => g.chat_status === qNorm);

  if (opts.q) {
    const q = opts.q.toLowerCase();
    groups = groups.filter(
      (g) =>
        g.display_name.toLowerCase().includes(q) ||
        g.masked_phone.toLowerCase().includes(q) ||
        g.preview.toLowerCase().includes(q) ||
        g.messages.some((m) => m.body.toLowerCase().includes(q))
    );
  }

  groups.sort((a, b) => {
    if (qNorm === "needs_reply") {
      if (b.pending_count !== a.pending_count)
        return b.pending_count - a.pending_count;
      return (
        new Date(a.last_message_at).getTime() -
        new Date(b.last_message_at).getTime()
      );
    }
    return (
      new Date(b.last_message_at).getTime() -
      new Date(a.last_message_at).getTime()
    );
  });

  return groups;
}

export function chatStatusLabel(s: ChatStatus | string) {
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
    case "new":
      return "New";
    case "ai_chat":
      return "AI Chat";
    case "routed":
      return "Routed";
    default:
      return String(s).replace(/_/g, " ");
  }
}

export function chatListItem(c: WhatsAppChat) {
  return {
    id: c.id,
    channel_id: c.channel_id,
    display_name: c.display_name,
    masked_phone: c.masked_phone,
    account_label: c.account_label,
    chat_status: c.chat_status,
    window_status: c.window_status,
    pending_count: c.pending_count,
    assignee: c.assigned_user_name || null,
    ticket_id: c.ticket_id || null,
    last_message_at: c.last_message_at,
    preview: meaningfulPreview(c.messages),
    has_open_ticket_link: (c.link_candidates || []).some((l) => !l.stage_fold),
    session_count: 1,
  };
}

export { conversationListItem };

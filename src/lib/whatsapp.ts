import type { ChatStatus, WhatsAppChat } from "./types";
import { previewText } from "./utils";

export type WaQueue =
  | "needs_reply"
  | "waiting"
  | "missed"
  | "bot"
  | "closed";

export function filterChats(
  chats: WhatsAppChat[],
  queue: WaQueue,
  opts: { account?: string; q?: string } = {}
): WhatsAppChat[] {
  let list = [...chats];

  switch (queue) {
    case "needs_reply":
      list = list.filter((c) => c.chat_status === "needs_reply");
      break;
    case "waiting":
      list = list.filter((c) => c.chat_status === "waiting_on_customer");
      break;
    case "missed":
      list = list.filter((c) => c.chat_status === "missed");
      break;
    case "bot":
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
    default:
      return s;
  }
}

export function chatListItem(c: WhatsAppChat) {
  const last = c.messages.filter((m) => !m.internal).slice(-1)[0];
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
    preview: previewText(last?.body || ""),
    has_open_ticket_link: (c.link_candidates || []).some((l) => !l.stage_fold),
  };
}

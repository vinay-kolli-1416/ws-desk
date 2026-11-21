import type { SessionUser, WhatsAppChat } from "./types";
import { meaningfulPreview } from "./utils";
import { isLead } from "./roles";
import {
  buildConversations,
  type WaConversation,
} from "./wa-conversations";

/** Odoo `ws_whatsapp_helpdesk_console` tabs. */
export type WaQueue = "open" | "mine" | "closed" | "bot" | "missed";

export const WA_QUEUES: { id: WaQueue; label: string }[] = [
  { id: "open", label: "Open" },
  { id: "mine", label: "Mine" },
  { id: "closed", label: "Closed" },
  { id: "bot", label: "Bot" },
  { id: "missed", label: "Missed" },
];

function agentOwnsChat(c: WhatsAppChat, session: SessionUser) {
  if (c.assigned_user_id === session.agentId) return true;
  if (
    c.assigned_user_name &&
    String(c.assigned_user_name)
      .toLowerCase()
      .startsWith(session.displayName.toLowerCase())
  )
    return true;
  return false;
}

/**
 * Derive console tab for a session (mutually exclusive).
 * Missed > Bot > Closed > Open (routed & not closed).
 */
export function consoleQueue(c: WhatsAppChat): Exclude<WaQueue, "mine"> {
  if (c.ws_missed_chat || c.chat_status === "missed") return "missed";
  const state = (c.session_state || "").toLowerCase();
  const isBot =
    c.chat_status === "bot_handling" ||
    state === "new" ||
    state === "ai_chat";
  if (isBot && !c.is_closed) return "bot";
  if (c.is_closed || c.chat_status === "closed") return "closed";
  return "open";
}

export function customerSpokeLast(c: WhatsAppChat): boolean {
  const visible = [...(c.messages || [])]
    .reverse()
    .find((m) => !m.internal && m.from !== "system");
  if (!visible) return (c.pending_count || 0) > 0;
  return visible.from === "customer" || visible.sender_role === "customer";
}

/** Scope chats for console: lead sees all; agents see pickable + own. */
export function scopeForConsole(
  chats: WhatsAppChat[],
  session: SessionUser,
  queue: WaQueue | string
): WhatsAppChat[] {
  if (isLead(session)) return chats;

  if (queue === "open") {
    // Shared open queue agents can pick up (unassigned routed)
    return chats.filter(
      (c) => consoleQueue(c) === "open" && !c.assigned_user_id
    );
  }
  if (queue === "mine") {
    return chats.filter(
      (c) => consoleQueue(c) === "open" && agentOwnsChat(c, session)
    );
  }
  if (queue === "missed") {
    return chats.filter((c) => consoleQueue(c) === "missed");
  }
  if (queue === "bot") {
    return chats.filter((c) => consoleQueue(c) === "bot");
  }
  if (queue === "closed") {
    return chats.filter(
      (c) => consoleQueue(c) === "closed" && agentOwnsChat(c, session)
    );
  }
  return chats.filter(
    (c) =>
      agentOwnsChat(c, session) ||
      (!c.assigned_user_id && consoleQueue(c) === "open") ||
      consoleQueue(c) === "missed"
  );
}

export function filterChats(
  chats: WhatsAppChat[],
  queue: WaQueue | string,
  opts: { account?: string; q?: string; session?: SessionUser } = {}
): WhatsAppChat[] {
  let list = [...chats];
  const qid = queue as WaQueue;

  if (qid === "mine" && opts.session) {
    list = list.filter(
      (c) => consoleQueue(c) === "open" && agentOwnsChat(c, opts.session!)
    );
  } else if (qid === "open") {
    list = list.filter((c) => consoleQueue(c) === "open");
  } else if (qid === "closed") {
    list = list.filter((c) => consoleQueue(c) === "closed");
  } else if (qid === "bot") {
    list = list.filter((c) => consoleQueue(c) === "bot");
  } else if (qid === "missed") {
    list = list.filter((c) => consoleQueue(c) === "missed");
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

  list.sort(
    (a, b) =>
      new Date(b.last_message_at).getTime() -
      new Date(a.last_message_at).getTime()
  );
  return list;
}

function consoleRank(c: WhatsAppChat): number {
  switch (consoleQueue(c)) {
    case "open":
      return customerSpokeLast(c) ? 0 : 1;
    case "bot":
      return 2;
    case "missed":
      return 3;
    default:
      return 4;
  }
}

/** Filter + group into one row per customer per number. */
export function filterConversations(
  chats: WhatsAppChat[],
  queue: WaQueue | string,
  opts: { account?: string; q?: string; session?: SessionUser } = {}
): WaConversation[] {
  // Group all, pick primary by console relevance, then filter by tab
  const allGrouped = buildConversations(chats, { rank: consoleRank });
  let groups = allGrouped;

  if (opts.account && opts.account !== "all") {
    groups = groups.filter(
      (g) => g.account_label.toLowerCase() === opts.account!.toLowerCase()
    );
  }

  const qid = queue as WaQueue;
  if (qid === "mine" && opts.session) {
    groups = groups.filter((g) => {
      const primary =
        g.sessions.find((s) => s.id === g.primary_chat_id) || g.sessions[0];
      return (
        primary &&
        consoleQueue(primary) === "open" &&
        agentOwnsChat(primary, opts.session!)
      );
    });
  } else if (qid === "open") {
    groups = groups.filter((g) => {
      const primary =
        g.sessions.find((s) => s.id === g.primary_chat_id) || g.sessions[0];
      return primary && consoleQueue(primary) === "open";
    });
  } else if (qid === "closed" || qid === "bot" || qid === "missed") {
    groups = groups.filter((g) => {
      const primary =
        g.sessions.find((s) => s.id === g.primary_chat_id) || g.sessions[0];
      return primary && consoleQueue(primary) === qid;
    });
  }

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

  groups.sort(
    (a, b) =>
      new Date(b.last_message_at).getTime() -
      new Date(a.last_message_at).getTime()
  );
  return groups;
}

export function conversationCounts(
  chats: WhatsAppChat[],
  session: SessionUser
): Record<string, number> {
  const all = buildConversations(chats, { rank: consoleRank });
  const openAll = all.filter((g) => {
    const p = g.sessions.find((s) => s.id === g.primary_chat_id) || g.sessions[0];
    return p && consoleQueue(p) === "open";
  });

  const open =
    isLead(session)
      ? openAll
      : openAll.filter((g) => {
          const p =
            g.sessions.find((s) => s.id === g.primary_chat_id) || g.sessions[0];
          return p && !p.assigned_user_id;
        });

  const mine = openAll.filter((g) => {
    const p = g.sessions.find((s) => s.id === g.primary_chat_id) || g.sessions[0];
    return p && agentOwnsChat(p, session);
  });

  const closed = all.filter((g) => {
    const p = g.sessions.find((s) => s.id === g.primary_chat_id) || g.sessions[0];
    if (!p || consoleQueue(p) !== "closed") return false;
    return isLead(session) || agentOwnsChat(p, session);
  });

  const bot = all.filter((g) => {
    const p = g.sessions.find((s) => s.id === g.primary_chat_id) || g.sessions[0];
    return p && consoleQueue(p) === "bot";
  });

  const missed = all.filter((g) => {
    const p = g.sessions.find((s) => s.id === g.primary_chat_id) || g.sessions[0];
    return p && consoleQueue(p) === "missed";
  });

  const openSessions = chats.filter((c) => consoleQueue(c) === "open");

  return {
    open: open.length,
    mine: mine.length,
    closed: closed.length,
    bot: bot.length,
    missed: missed.length,
    main: openSessions.filter((c) => c.account_label === "Main").length,
    aps: openSessions.filter((c) => c.account_label === "APS").length,
  };
}

export function chatStatusLabel(s: string) {
  switch (s) {
    case "open":
      return "Open";
    case "mine":
      return "Mine";
    case "needs_reply":
      return "Needs Reply";
    case "waiting_on_customer":
      return "Waiting on Customer";
    case "missed":
      return "Missed";
    case "bot_handling":
    case "bot":
      return "Bot";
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

export function conversationListItem(c: WaConversation) {
  const primary =
    c.sessions.find((s) => s.id === c.primary_chat_id) || c.sessions[0];
  const unread = primary ? customerSpokeLast(primary) : c.pending_count > 0;
  const assignee =
    c.assignee ||
    (typeof primary?.assigned_user_name === "string"
      ? primary.assigned_user_name
      : null);
  const shortAssignee = assignee ? assignee.split(/\s+/)[0] : null;

  return {
    id: c.primary_chat_id,
    conversation_id: c.id,
    session_ids: c.session_ids,
    session_count: c.session_count,
    display_name: c.display_name,
    masked_phone: c.masked_phone,
    account_label: c.account_label,
    chat_status: primary ? consoleQueue(primary) : c.chat_status,
    window_status: c.window_status,
    pending_count: c.pending_count,
    assignee: shortAssignee,
    assignee_full: assignee,
    ticket_id: c.ticket_id,
    last_message_at: c.last_message_at,
    preview: c.preview,
    unread,
    console_queue: primary ? consoleQueue(primary) : "closed",
  };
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
    unread: customerSpokeLast(c),
    console_queue: consoleQueue(c),
  };
}

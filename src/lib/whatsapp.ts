import type { SessionUser, WhatsAppChat } from "./types";
import { meaningfulPreview } from "./utils";
import { isManager } from "./roles";
import {
  buildConversations,
  type WaConversation,
} from "./wa-conversations";
import { consoleTabOf, isUnassigned } from "./console-tab";

/** Odoo `ws_whatsapp_helpdesk_console` tabs (+ manager extras). */
export type WaQueue =
  | "open"
  | "mine"
  | "unassigned"
  | "closed"
  | "bot"
  | "missed"
  | "agents";

export const WA_QUEUES: { id: WaQueue; label: string }[] = [
  { id: "open", label: "Open" },
  { id: "mine", label: "Mine" },
  { id: "closed", label: "Closed" },
  { id: "bot", label: "Bot" },
  { id: "missed", label: "Missed" },
];

export const WA_MANAGER_QUEUES: { id: WaQueue; label: string }[] = [
  { id: "open", label: "Open" },
  { id: "mine", label: "Mine" },
  { id: "unassigned", label: "Unassigned" },
  { id: "closed", label: "Closed" },
  { id: "bot", label: "Bot" },
  { id: "missed", label: "Missed" },
  { id: "agents", label: "Agents" },
];

export function queuesForSession(session: SessionUser) {
  return isManager(session) ? WA_MANAGER_QUEUES : WA_QUEUES;
}

export function agentOwnsChat(c: WhatsAppChat, session: SessionUser) {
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
 * Prefer snapshot console_tab; Missed > Bot > Closed > Open.
 */
export function consoleQueue(c: WhatsAppChat): Exclude<WaQueue, "mine" | "unassigned" | "agents"> {
  const tab = consoleTabOf(c);
  if (tab === "missed" || tab === "bot" || tab === "closed" || tab === "open") {
    return tab;
  }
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
  if (!visible) return (c.pending_count || 0) > 0 || Boolean(c.needs_reply);
  return visible.from === "customer" || visible.sender_role === "customer";
}

/** Scope chats for console: managers see all; agents don't get Unassigned tab. */
export function scopeForConsole(
  chats: WhatsAppChat[],
  session: SessionUser,
  queue: WaQueue | string
): WhatsAppChat[] {
  if (queue === "agents") return [];

  if (isManager(session)) {
    if (queue === "unassigned") return chats.filter(isUnassigned);
    return chats;
  }

  // Agents: no Unassigned tab — Open shows team open (Odoo shared visibility)
  if (queue === "unassigned") return [];
  if (queue === "open") {
    return chats.filter((c) => consoleQueue(c) === "open");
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
      (c) =>
        consoleQueue(c) === "closed" &&
        (agentOwnsChat(c, session) ||
          c.handled_by_id === session.agentId ||
          (c.handled_by_name &&
            String(c.handled_by_name)
              .toLowerCase()
              .startsWith(session.displayName.toLowerCase())))
    );
  }
  return chats.filter(
    (c) =>
      agentOwnsChat(c, session) ||
      consoleQueue(c) === "open" ||
      consoleQueue(c) === "missed" ||
      consoleQueue(c) === "bot"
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
  } else if (qid === "unassigned") {
    list = list.filter(isUnassigned);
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
  } else if (qid === "unassigned") {
    groups = groups.filter((g) => {
      const primary =
        g.sessions.find((s) => s.id === g.primary_chat_id) || g.sessions[0];
      return primary && isUnassigned(primary);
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

  const open = openAll;

  const mine = openAll.filter((g) => {
    const p = g.sessions.find((s) => s.id === g.primary_chat_id) || g.sessions[0];
    return p && agentOwnsChat(p, session);
  });

  const unassigned = openAll.filter((g) => {
    const p = g.sessions.find((s) => s.id === g.primary_chat_id) || g.sessions[0];
    return p && isUnassigned(p);
  });

  const closed = all.filter((g) => {
    const p = g.sessions.find((s) => s.id === g.primary_chat_id) || g.sessions[0];
    if (!p || consoleQueue(p) !== "closed") return false;
    if (isManager(session)) return true;
    return (
      agentOwnsChat(p, session) ||
      p.handled_by_id === session.agentId
    );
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
    unassigned: unassigned.length,
    closed: closed.length,
    bot: bot.length,
    missed: missed.length,
    agents: 0,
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
    case "unassigned":
      return "Unassigned";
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
  const unread =
    (primary ? customerSpokeLast(primary) : c.pending_count > 0) ||
    Boolean(primary?.needs_reply);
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
    needs_reply: Boolean(primary?.needs_reply) || unread,
    console_queue: primary ? consoleQueue(primary) : "closed",
    tags: primary?.tags || [],
    ws_tag_exempt: Boolean(primary?.ws_tag_exempt),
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

import type { SessionUser, WhatsAppChat } from "./types";
import { meaningfulPreview } from "./utils";
import { isManager } from "./roles";
import {
  buildConversations,
  type WaConversation,
} from "./wa-conversations";
import { consoleTabOf, isUnassigned } from "./console-tab";

/**
 * Real prod's `whatsapp-console-app` tabs (confirmed from its own source,
 * not guessed): Open, Queue, Bot Handoff, Mine, Bot, Missed — there is no
 * separate "Unassigned" tab; that pool was merged into "Queue". Closed is
 * its own button with 3 slices (see CLOSED_KINDS below), kept out of the
 * main tab bar "to keep the filter bar tidy".
 */
export type WaQueue =
  | "open"
  | "queue"
  | "bot_handoff"
  | "mine"
  | "closed"
  | "bot"
  | "missed"
  | "agents";

/** Shared Queue holds only this many waiting chats at once — matches real
 * prod's WS_QUEUE_BUCKET_SIZE. Overflow (bot still on) shows in Bot Handoff
 * until a slot frees up; overflow (bot off) closes instead. */
export const WS_QUEUE_BUCKET_SIZE = 10;

export type ClosedKind = "closed_outside" | "closed_inside_unassigned" | "closed_assigned";

export const CLOSED_KINDS: { id: ClosedKind; label: string }[] = [
  { id: "closed_outside", label: "Outside office hours" },
  { id: "closed_inside_unassigned", label: "Unassigned closed" },
  { id: "closed_assigned", label: "Assigned closed" },
];

export const WA_QUEUES: { id: WaQueue; label: string }[] = [
  { id: "open", label: "Open" },
  { id: "queue", label: "Queue" },
  { id: "bot_handoff", label: "Bot Handoff" },
  { id: "mine", label: "Mine" },
  { id: "bot", label: "Bot" },
  { id: "missed", label: "Missed" },
  { id: "closed", label: "Closed" },
];

export const WA_MANAGER_QUEUES: { id: WaQueue; label: string }[] = [
  { id: "open", label: "Open" },
  { id: "queue", label: "Queue" },
  { id: "bot_handoff", label: "Bot Handoff" },
  { id: "mine", label: "Mine" },
  { id: "bot", label: "Bot" },
  { id: "missed", label: "Missed" },
  { id: "closed", label: "Closed" },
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
 * Derive console tab for a session (mutually exclusive): closed > missed >
 * bot > open/queue. "Open" vs "Queue" split matches real prod — Open means
 * routed AND assigned to an agent; Queue means routed but still waiting
 * for anyone to pick it up (the pool that absorbed the old "Unassigned").
 */
export function consoleQueue(c: WhatsAppChat): Exclude<WaQueue, "mine" | "agents"> {
  const tab = consoleTabOf(c);
  if (tab === "missed" || tab === "bot" || tab === "bot_handoff" || tab === "closed") {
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
  return isUnassigned(c) ? "queue" : "open";
}

/**
 * Which of the 3 real "Closed" slices a closed chat falls into, matching
 * prod's ws_close_kind: assigned (someone handled & closed it), or
 * unassigned — split further by whether it closed during business hours.
 */
export function closedKind(
  c: WhatsAppChat,
  businessHours: { start: string; end: string }
): ClosedKind {
  const wasAssigned = Boolean(c.handled_by_id) || Boolean(c.handled_by_name);
  if (wasAssigned) return "closed_assigned";
  const closedAt = c.closed_at || c.last_message_at;
  if (closedAt && businessHours?.start && businessHours?.end) {
    const d = new Date(closedAt.includes("T") ? closedAt : closedAt.replace(" ", "T") + "Z");
    const istOffsetMs = 5.5 * 60 * 60 * 1000;
    const ist = new Date(d.getTime() + istOffsetMs);
    const minutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();
    const [sh, sm] = businessHours.start.split(":").map(Number);
    const [eh, em] = businessHours.end.split(":").map(Number);
    const startMin = sh * 60 + sm;
    const endMin = eh * 60 + em;
    if (minutes >= startMin && minutes < endMin) return "closed_inside_unassigned";
  }
  return "closed_outside";
}

export function customerSpokeLast(c: WhatsAppChat): boolean {
  const visible = [...(c.messages || [])]
    .reverse()
    .find((m) => !m.internal && m.from !== "system");
  if (!visible) return (c.pending_count || 0) > 0 || Boolean(c.needs_reply);
  return visible.from === "customer" || visible.sender_role === "customer";
}

/**
 * Scope chats for console. Queue, Bot Handoff, Bot and Missed are shared,
 * team-wide visibility for every agent (not just managers) — matching
 * prod's own comment: "Visible to every agent, not just managers, so
 * anyone can see and help clear the queue." Only Mine and Closed are
 * personal.
 */
export function scopeForConsole(
  chats: WhatsAppChat[],
  session: SessionUser,
  queue: WaQueue | string
): WhatsAppChat[] {
  if (queue === "agents") return [];
  if (isManager(session)) return chats;

  if (queue === "open") {
    return chats.filter((c) => consoleQueue(c) === "open");
  }
  if (queue === "queue") {
    return capQueueBucket(chats.filter((c) => consoleQueue(c) === "queue"));
  }
  if (queue === "bot_handoff") {
    return chats.filter((c) => consoleQueue(c) === "bot_handoff");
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
      consoleQueue(c) === "queue" ||
      consoleQueue(c) === "missed" ||
      consoleQueue(c) === "bot" ||
      consoleQueue(c) === "bot_handoff"
  );
}

/** Oldest WS_QUEUE_BUCKET_SIZE waiting chats, by queued_at (fallback:
 * last_message_at) — matches real prod's queue domain/order. */
function capQueueBucket(waiting: WhatsAppChat[]): WhatsAppChat[] {
  const ts = (c: WhatsAppChat) =>
    new Date(c.queued_at || c.last_message_at).getTime();
  return [...waiting].sort((a, b) => ts(a) - ts(b)).slice(0, WS_QUEUE_BUCKET_SIZE);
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
  } else if (qid === "queue") {
    list = capQueueBucket(list.filter((c) => consoleQueue(c) === "queue"));
  } else if (qid === "bot_handoff") {
    list = list.filter((c) => consoleQueue(c) === "bot_handoff");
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
  } else if (
    qid === "open" ||
    qid === "queue" ||
    qid === "bot_handoff" ||
    qid === "closed" ||
    qid === "bot" ||
    qid === "missed"
  ) {
    groups = groups.filter((g) => {
      const primary =
        g.sessions.find((s) => s.id === g.primary_chat_id) || g.sessions[0];
      return primary && consoleQueue(primary) === qid;
    });
    if (qid === "queue") {
      const ts = (g: (typeof groups)[number]) => {
        const primary =
          g.sessions.find((s) => s.id === g.primary_chat_id) || g.sessions[0];
        return new Date(primary?.queued_at || g.last_message_at).getTime();
      };
      groups = [...groups].sort((a, b) => ts(a) - ts(b)).slice(0, WS_QUEUE_BUCKET_SIZE);
    }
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

  const queue = all.filter((g) => {
    const p = g.sessions.find((s) => s.id === g.primary_chat_id) || g.sessions[0];
    return p && consoleQueue(p) === "queue";
  }).slice(0, WS_QUEUE_BUCKET_SIZE);

  const botHandoff = all.filter((g) => {
    const p = g.sessions.find((s) => s.id === g.primary_chat_id) || g.sessions[0];
    return p && consoleQueue(p) === "bot_handoff";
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
    queue: queue.length,
    bot_handoff: botHandoff.length,
    unassigned: queue.length,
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
  // Only fall back to who last handled this chat (handled_by_name) once it's
  // actually closed — real bug found live: showing that fallback on a chat
  // that's simply back with the bot (no live assignee) made it look like
  // the earlier agent still owned it, agent-side, when the bot was the one
  // actually answering.
  const closedNow = primary ? consoleQueue(primary) === "closed" : false;
  const assignee =
    c.assignee ||
    (typeof primary?.assigned_user_name === "string"
      ? primary.assigned_user_name
      : null) ||
    (closedNow ? primary?.handled_by_name || null : null);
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

/** Stable order + labels for "Never assigned to an agent" breakdown —
 * matches real prod's _ws_dashboard_unassigned_bucket_defs. */
export const UNASSIGNED_BUCKET_DEFS: { key: string; label: string; detail: string }[] = [
  {
    key: "outside_working_hours",
    label: "Outside of office hours — closed",
    detail: "Came in after close / before open; closed with no agent assigned",
  },
  {
    key: "during_working_hours",
    label: "Open hours — never assigned (closed)",
    detail: "Came in during open hours but no agent was assigned; closed unassigned",
  },
  {
    key: "public_holiday",
    label: "Public holiday — closed",
    detail: "Holiday auto-reply (team non-operational that day)",
  },
  {
    key: "end_of_day_missed",
    label: "Missed at end of day — never assigned",
    detail: "Still waiting at close sweep — never assigned to an agent",
  },
  {
    key: "agents_inactive",
    label: "Open hours — no agent Active",
    detail: "Open hours, but nobody had Active on — stayed unassigned",
  },
  {
    key: "bot_only",
    label: "AI Bot only — closed independently",
    detail: "Bot greeted / replied and closed; never handed to an agent",
  },
];

/** Classify from the actual first/last staff WhatsApp body text — message
 * text wins over create_date clock math, matching real prod's
 * _ws_dashboard_classify_unassigned_text. */
export function classifyUnassignedText(text: string): string | false {
  const low = (text || "").toLowerCase();
  if (!low.trim()) return false;
  if (
    low.includes("due to a public holiday") ||
    low.includes("non-operational") ||
    low.includes("on account of") ||
    low.includes("deepawali") ||
    low.includes("merry christmas") ||
    low.includes("warm christmas")
  )
    return "public_holiday";
  if (low.includes("closed for the day") || low.includes("unable to attend"))
    return "end_of_day_missed";
  if (low.includes("busy/inactive") || low.includes("pick this up shortly"))
    return "agents_inactive";
  if (low.includes("currently offline") || low.includes("6:30 pm to 9:30 am"))
    return "outside_working_hours";
  if (
    low.includes("i'm waterscience's support assistant") ||
    low.includes("i am waterscience's support assistant")
  )
    return "bot_only";
  return false;
}

/** Clock + business-hours fallback when message text doesn't match any
 * known phrase — matches real prod's _ws_dashboard_create_date_bucket. */
function createDateBucket(
  created: string | undefined,
  businessHours: { start: string; end: string }
): string {
  if (!created) return "during_working_hours";
  const d = new Date(created.includes("T") ? created : created.replace(" ", "T") + "Z");
  if (Number.isNaN(d.getTime())) return "during_working_hours";
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const ist = new Date(d.getTime() + istOffsetMs);
  const minutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const [sh, sm] = (businessHours?.start || "09:30").split(":").map(Number);
  const [eh, em] = (businessHours?.end || "18:30").split(":").map(Number);
  const startMin = sh * 60 + sm;
  const endMin = eh * 60 + em;
  return minutes >= startMin && minutes < endMin ? "during_working_hours" : "outside_working_hours";
}

/** Split never-assigned (closed, no agent ever handled) chats into the
 * buckets above — priority: missed flag → message text keywords →
 * create_date vs business hours. Matches real prod's
 * _ws_dashboard_unassigned_breakdown. */
export function unassignedBreakdown(
  chats: WhatsAppChat[],
  businessHours: { start: string; end: string }
): { key: string; label: string; detail: string; count: number }[] {
  const neverAssigned = chats.filter((c) => {
    if (c.handled_by_id || c.handled_by_name) return false;
    return c.is_closed || consoleQueue(c) === "closed" || c.ws_missed_chat;
  });
  const counts: Record<string, number> = {};
  for (const def of UNASSIGNED_BUCKET_DEFS) counts[def.key] = 0;
  for (const c of neverAssigned) {
    let key: string | false = false;
    if (c.ws_missed_chat) key = "end_of_day_missed";
    if (!key) {
      const text = c.messages
        .map((m) => m.body)
        .filter(Boolean)
        .join(" \n ");
      key = classifyUnassignedText(text);
    }
    if (!key) key = createDateBucket(c.started || c.last_message_at, businessHours);
    counts[key] = (counts[key] || 0) + 1;
  }
  return UNASSIGNED_BUCKET_DEFS.map((def) => ({ ...def, count: counts[def.key] || 0 }));
}

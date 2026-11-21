import { isLead, isManager } from "./roles";
import type { SessionUser, Ticket, TicketScope, WhatsAppChat } from "./types";

function agentOwnsTicket(t: Ticket, session: SessionUser) {
  return t.user_id === session.agentId;
}

function agentMentionedOnTicket(t: Ticket, session: SessionUser) {
  const ids = t.mentioned_user_ids || [];
  return ids.includes(session.agentId);
}

function agentOwnsChat(c: WhatsAppChat, session: SessionUser) {
  if (c.assigned_user_id === session.agentId) return true;
  if (c.handled_by_id === session.agentId) return true;
  if (
    c.assigned_user_name &&
    String(c.assigned_user_name)
      .toLowerCase()
      .startsWith(session.displayName.toLowerCase())
  )
    return true;
  return false;
}

/** Managers keep full edit on every ticket. Agents edit own + mentioned. */
export function canEditTicket(t: Ticket, session: SessionUser) {
  if (isManager(session)) return true;
  if (agentOwnsTicket(t, session)) return true;
  if (agentMentionedOnTicket(t, session)) return true;
  return false;
}

/** Everyone may view any ticket (All Tickets is visible to agents). */
export function canAccessTicket(_t: Ticket, _session: SessionUser) {
  return true;
}

export function isMentionedOnTicket(t: Ticket, session: SessionUser) {
  return agentMentionedOnTicket(t, session);
}

export function scopeTicketsByView(
  tickets: Ticket[],
  session: SessionUser,
  scope: TicketScope | string
): Ticket[] {
  if (scope === "mine") {
    return tickets.filter((t) => agentOwnsTicket(t, session));
  }
  if (scope === "support") {
    return tickets.filter((t) => agentMentionedOnTicket(t, session));
  }
  // all
  return tickets;
}

/**
 * Tab badge counts match each scope's default stage filter:
 * My / All → Open (!stage_fold); Support → all mentioned (open + closed).
 */
export function ticketScopeCounts(tickets: Ticket[], session: SessionUser) {
  return {
    mine: tickets.filter((t) => agentOwnsTicket(t, session) && !t.stage_fold)
      .length,
    support: tickets.filter((t) => agentMentionedOnTicket(t, session)).length,
    all: tickets.filter((t) => !t.stage_fold).length,
  };
}

/** @deprecated prefer scopeTicketsByView — kept for older ticket list routes */
export function scopeTickets(
  tickets: Ticket[],
  session: SessionUser,
  view: string
) {
  if (view === "unassigned") {
    return tickets.filter((t) => !t.user_id && !t.stage_fold);
  }
  if (view === "all_open" || view === "all") {
    if (isLead(session) || isManager(session)) return tickets;
    return tickets;
  }
  return scopeTicketsByView(tickets, session, "mine");
}

export function scopeChats(
  chats: WhatsAppChat[],
  session: SessionUser,
  queue: string
) {
  if (isManager(session)) return chats;
  if (
    queue === "missed" ||
    queue === "unassigned" ||
    queue === "bot" ||
    queue === "open"
  ) {
    return chats.filter(
      (c) =>
        agentOwnsChat(c, session) ||
        !c.assigned_user_id ||
        c.ws_missed_chat ||
        c.chat_status === "bot_handling" ||
        c.console_tab === "bot" ||
        c.console_tab === "open"
    );
  }
  return chats.filter(
    (c) =>
      agentOwnsChat(c, session) ||
      (c.chat_status === "missed" && !c.assigned_user_id)
  );
}

export function canAccessChat(c: WhatsAppChat, session: SessionUser) {
  if (isManager(session)) return true;
  if (!c.assigned_user_id || c.ws_missed_chat || c.chat_status === "missed")
    return true;
  if (c.console_tab === "bot" || c.chat_status === "bot_handling") return true;
  if (c.console_tab === "open") return true;
  return agentOwnsChat(c, session);
}

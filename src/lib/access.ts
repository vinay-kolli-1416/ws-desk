import { isLead, isManager } from "./roles";
import type { SessionUser, Ticket, WhatsAppChat } from "./types";

function agentOwnsTicket(t: Ticket, session: SessionUser) {
  return t.user_id === session.agentId;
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

export function scopeTickets(tickets: Ticket[], session: SessionUser, view: string) {
  if (isLead(session)) return tickets;
  if (view === "unassigned") {
    return tickets.filter((t) => !t.user_id && !t.stage_fold);
  }
  return tickets.filter((t) => agentOwnsTicket(t, session));
}

export function canAccessTicket(t: Ticket, session: SessionUser) {
  if (isLead(session)) return true;
  if (!t.user_id) return true;
  return agentOwnsTicket(t, session);
}

export function scopeChats(chats: WhatsAppChat[], session: SessionUser, queue: string) {
  if (isManager(session)) return chats;
  if (queue === "missed" || queue === "unassigned" || queue === "bot" || queue === "open") {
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
  if (c.console_tab === "open") return true; // shared open visibility
  return agentOwnsChat(c, session);
}

import { isLead } from "./roles";
import type { SessionUser, Ticket, WhatsAppChat } from "./types";

function agentOwnsTicket(t: Ticket, session: SessionUser) {
  return t.user_id === session.agentId;
}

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
  if (isLead(session)) return chats;
  if (queue === "missed" || queue === "unassigned") {
    return chats.filter(
      (c) =>
        c.chat_status === "missed" ||
        (!c.assigned_user_id && c.chat_status !== "closed")
    );
  }
  return chats.filter(
    (c) =>
      agentOwnsChat(c, session) ||
      (c.chat_status === "missed" && !c.assigned_user_id)
  );
}

export function canAccessChat(c: WhatsAppChat, session: SessionUser) {
  if (isLead(session)) return true;
  if (!c.assigned_user_id || c.chat_status === "missed") return true;
  return agentOwnsChat(c, session);
}

import type { Conversation } from "./conversation";
import type { SessionUser } from "./types";
import type { Ticket, WhatsAppConversation } from "./types";
import { isLead } from "./roles";

/** Server-side conversation visibility for the logged-in user. */
export function scopeConversations(
  conversations: Conversation[],
  session: SessionUser,
  view: string
): Conversation[] {
  if (isLead(session)) return conversations;

  if (view === "unassigned") {
    return conversations.filter((c) => c.status !== "done" && !c.assignee);
  }

  // Agents: only their assigned work (all other views)
  return conversations.filter((c) => c.assignee === session.displayName);
}

export function canAccessConversation(
  c: Conversation,
  session: SessionUser
): boolean {
  if (isLead(session)) return true;
  if (!c.assignee) return true; // unassigned queue pickup
  return c.assignee === session.displayName;
}

export function scopeTickets(tickets: Ticket[], session: SessionUser): Ticket[] {
  if (isLead(session)) return tickets;
  return tickets.filter(
    (t) => !t.user_id || t.user_name === session.displayName
  );
}

export function canAccessTicket(t: Ticket, session: SessionUser): boolean {
  if (isLead(session)) return true;
  if (!t.user_id) return true;
  return t.user_name === session.displayName;
}

export function scopeWhatsApp(
  chats: WhatsAppConversation[],
  session: SessionUser
): WhatsAppConversation[] {
  if (isLead(session)) return chats;
  return chats.filter(
    (c) =>
      !c.agent_name ||
      c.agent_name === session.displayName ||
      c.agent_id === session.agentId
  );
}

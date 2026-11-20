export type Priority = 0 | 1 | 2 | 3;

export interface Agent {
  id: number;
  name: string;
  email: string;
  role: string;
}

export interface Team {
  id: number;
  name: string;
  stages: string[];
}

export interface Tag {
  id: number;
  name: string;
}

export interface Message {
  id: number;
  date: string;
  author: string;
  author_type: "customer" | "agent" | "system";
  body: string;
  is_internal: boolean;
  channel: string;
}

export interface Ticket {
  id: number;
  name: string;
  description: string;
  team_id: number;
  team_name: string;
  stage: string;
  stage_id: number;
  tag_ids: string[];
  priority: Priority;
  user_id: number | false;
  user_name: string | false;
  partner_name: string;
  partner_email: string;
  partner_phone: string;
  create_date: string;
  write_date: string;
  sla_deadline: string;
  sla_fail: boolean;
  channel: "whatsapp" | "email" | "phone" | "web" | string;
  closed: boolean;
  messages: Message[];
}

export interface WhatsAppMessage {
  id: number;
  timestamp: string;
  from: "customer" | "agent";
  author: string;
  body: string;
}

export interface WhatsAppConversation {
  id: number;
  phone: string;
  partner_name: string;
  agent_name: string;
  agent_id: number;
  last_message_at: string;
  unread: number;
  ticket_id: number | false;
  ticket_name: string;
  messages: WhatsAppMessage[];
}

export interface HelpdeskSnapshot {
  exported_at: string;
  source: string;
  note?: string;
  teams: Team[];
  tags: Tag[];
  agents: Agent[];
  stage_counts: Record<string, Record<string, number>>;
  tickets: Ticket[];
}

export interface WhatsAppSnapshot {
  exported_at: string;
  source: string;
  monthly_volume_note?: string;
  conversations: WhatsAppConversation[];
}

export type InboxView =
  | "my_open"
  | "unassigned"
  | "sla"
  | "waiting_customer"
  | "waiting_internal"
  | "return_refund"
  | "all"
  | "whatsapp";

export interface InboxItem {
  kind: "ticket" | "whatsapp";
  id: string;
  ticketId?: number;
  whatsappId?: number;
  title: string;
  preview: string;
  partner_name: string;
  partner_phone: string;
  stage?: string;
  team_name?: string;
  tags: string[];
  priority: Priority;
  assignee?: string | false;
  sla_deadline?: string;
  sla_fail?: boolean;
  channel: string;
  updated_at: string;
  unread?: number;
}

export interface TicketPatch {
  stage?: string;
  user_id?: number | false;
  user_name?: string | false;
  priority?: Priority;
  tag_ids?: string[];
  closed?: boolean;
}

export type UserRole = "lead" | "agent";

export interface SessionUser {
  username: string;
  displayName: string;
  agentId: number;
  role: UserRole;
}

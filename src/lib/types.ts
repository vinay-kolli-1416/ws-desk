export type UserRole = "lead" | "agent";
export type Priority = 0 | 1 | 2 | 3;
export type SlaLineStatus = "ongoing" | "reached" | "failed" | "breached";
export type ChatStatus =
  | "needs_reply"
  | "waiting_on_customer"
  | "missed"
  | "bot_handling"
  | "closed";
export type WindowStatus = "active" | "expired";

export interface SessionUser {
  username: string;
  displayName: string;
  agentId: number;
  role: UserRole;
}

export interface StageDef {
  id: number;
  name: string;
  sequence: number;
  fold: boolean;
  team_ids: number[];
  ticket_count?: number;
}

export interface TeamDef {
  id: number;
  name: string;
  member_ids: number[];
  stage_ids: number[];
  use_sla: boolean;
  use_rating: boolean;
  alias_email?: string;
  open_ticket_count?: number;
  sla_failed?: number;
}

export interface TagTaxonomyEntry {
  id: number;
  name: string;
  group: string;
  canonical: string;
}

export interface TagGroupRef {
  tag: string;
  group: string;
  canonical: string;
}

export interface SlaPolicyDef {
  id: number;
  name: string;
  team_id: [number, string] | number;
  stage_id?: [number, string] | number;
  priority?: string;
  time?: number;
  active?: boolean;
}

export interface SlaPolicyLine {
  name: string;
  target: string;
  status: SlaLineStatus | string;
  deadline?: string;
}

export interface LinkedOrder {
  id?: number;
  name: string;
  date?: string;
  state?: string;
  amount_total?: number;
  awb?: string;
}

export interface TicketMessage {
  id: number;
  date: string;
  author: string;
  author_role: "customer" | "agent" | "system" | "bot" | string;
  type?: string;
  internal: boolean;
  is_system_notice: boolean;
  body: string;
  channel?: string;
}

export interface Ticket {
  id: number;
  ticket_ref: string;
  name: string;
  clean_subject: string;
  description: string;
  partner_name: string;
  display_name: string;
  masked_phone: string;
  masked_email: string;
  team_id: number;
  team_name: string;
  stage_id: number;
  stage_name: string;
  stage_fold: boolean;
  tags: string[];
  tag_groups: TagGroupRef[];
  priority: Priority;
  user_id: number | false;
  user_name: string | false;
  create_date: string;
  write_date: string;
  close_date?: string | false;
  sla_deadline?: string;
  sla_fail: boolean;
  sla_status: string;
  sla_policies: SlaPolicyLine[];
  channel: string;
  ws_manual_ticket: boolean;
  ws_whatsapp_channel_id: number | false;
  ws_needs_agent_reply: boolean;
  ws_is_merged: boolean;
  customer_key: string;
  extracted_order_ids: string[];
  extracted_awbs: string[];
  linked_chat_ids: number[];
  linked_orders: LinkedOrder[];
  messages: TicketMessage[];
  first_response_hours?: number | false;
  avg_response_hours?: number | false;
}

export interface LinkCandidate {
  ticket_id: number;
  ticket_ref: string;
  clean_subject: string;
  stage_name: string;
  stage_fold: boolean;
  reasons: string[];
  confidence: "high" | "medium" | "low" | string;
}

export interface WhatsAppMessage {
  id: number;
  date: string;
  from: "customer" | "agent" | "bot" | "system" | string;
  sender_role?: string;
  type?: string;
  internal: boolean;
  wa_delivery_state?: string;
  body: string;
  author?: string;
}

export interface WhatsAppChat {
  id: number;
  channel_id: number;
  account_id: number;
  account_label: "Main" | "APS" | string;
  customer_name: string;
  display_name: string;
  masked_phone: string;
  customer_key: string;
  chat_status: ChatStatus;
  window_status: WindowStatus;
  window_valid_until?: string;
  pending_count: number;
  assigned_user_id: number | false;
  assigned_user_name: string | false;
  handled_by_name?: string;
  ticket_id: number | false;
  is_closed: boolean;
  ws_missed_chat: boolean;
  session_state?: string;
  started?: string;
  queued_at?: string;
  closed_at?: string;
  last_message_at: string;
  tags: string[];
  priority?: number;
  ws_known_order?: string;
  ws_known_product?: string;
  ws_topic_family?: string;
  ws_feedback_rating?: string | false;
  ws_agent_goal?: string;
  link_candidates: LinkCandidate[];
  messages: WhatsAppMessage[];
}

export interface CannedResponse {
  id: number;
  source: string;
  substitution: string;
  description?: string | false;
  is_shared?: boolean;
}

export interface MailTemplate {
  id: number;
  name: string;
  subject: string;
  body_text: string;
}

export interface WaTemplate {
  id: number;
  name: string;
  template_name: string;
  account_id: number;
  category: string;
  lang: string;
  body: string;
  footer?: string;
  messages_count?: number;
}

export interface AgentRosterEntry {
  id: number;
  team_id: [number, string] | number;
  user_id: [number, string] | number;
  roster_date: string;
  is_active: boolean;
}

export interface MetaUser {
  id: number;
  name: string;
  first_name: string;
  role: string;
  active: boolean;
}

export interface WaAccount {
  id: number;
  name: string;
  ws_console_channel: string;
  ws_bot_enabled: boolean;
  templates_count?: number;
}

export interface TicketPatch {
  stage_name?: string;
  stage_id?: number;
  stage_fold?: boolean;
  user_id?: number | false;
  user_name?: string | false;
  priority?: Priority;
  tags?: string[];
  name?: string;
  clean_subject?: string;
  team_id?: number;
  team_name?: string;
}

export interface ChatPatch {
  chat_status?: ChatStatus;
  assigned_user_id?: number | false;
  assigned_user_name?: string | false;
  is_closed?: boolean;
  window_status?: WindowStatus;
  pending_count?: number;
  ticket_id?: number | false;
  tags?: string[];
}

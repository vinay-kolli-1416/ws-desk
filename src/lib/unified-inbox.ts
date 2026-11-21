import type { SessionUser, Ticket, TicketMessage } from "./types";
import { isLead } from "./roles";
import { isOpenTicket, meaningfulPreview } from "./utils";
import { cleanCustomerName } from "./names";

export type SimpleStatus = "needs_reply" | "waiting" | "done";

export interface InboxRow {
  id: string;
  customer_key: string;
  display_name: string;
  subject: string;
  preview: string;
  channel: "email" | "whatsapp";
  status: SimpleStatus;
  updated_at: string;
  alert: boolean;
  primary_ticket_id: number;
  ticket_ids: number[];
  chat_ids: number[];
  assignee: string | null;
  team_name: string | null;
  priority: number;
  stage_name: string;
  tags: string[];
}

function ownsTicket(t: Ticket, s: SessionUser) {
  return t.user_id === s.agentId;
}

function lastCustomerSpoke(messages: TicketMessage[]): boolean {
  const visible = [...messages]
    .reverse()
    .find((m) => !m.is_system_notice && !m.internal);
  if (!visible) return false;
  return visible.author_role === "customer";
}

/** Strict: Needs reply = New / In Progress, or customer last spoke / Odoo flag. */
export function ticketSimpleStatus(t: Ticket): SimpleStatus {
  if (t.stage_fold) return "done";
  if (t.stage_name === "New" || t.stage_name === "In Progress") {
    return "needs_reply";
  }
  if (t.ws_needs_agent_reply || lastCustomerSpoke(t.messages)) {
    return "needs_reply";
  }
  // Waiting on customer / internal / R&R / hold
  if (
    t.stage_name === "Follow-Up Pending Customer" ||
    t.stage_name === "Follow-Up Pending Internal" ||
    t.stage_name === "On Hold" ||
    t.stage_name === "Return & Refund"
  ) {
    return "waiting";
  }
  return isOpenTicket(t) ? "waiting" : "done";
}

/** Inbox = tickets only (email + WhatsApp-originated tickets). */
export function buildTicketInbox(
  tickets: Ticket[],
  session: SessionUser
): InboxRow[] {
  let list = tickets;
  if (!isLead(session)) {
    list = tickets.filter(
      (t) => ownsTicket(t, session) || (!t.user_id && !t.stage_fold)
    );
  }

  return list
    .map((t) => {
      const status = ticketSimpleStatus(t);
      const channel: "email" | "whatsapp" =
        t.channel === "whatsapp" || Boolean(t.ws_whatsapp_channel_id)
          ? "whatsapp"
          : "email";
      return {
        id: `t-${t.id}`,
        customer_key: t.customer_key || `ticket:${t.id}`,
        display_name: cleanCustomerName(t.display_name || t.partner_name),
        subject: t.clean_subject,
        preview: meaningfulPreview(t.messages, t.clean_subject),
        channel,
        status,
        updated_at: t.write_date,
        alert:
          (!t.stage_fold && (t.sla_fail || t.sla_status === "failed")) ||
          status === "needs_reply",
        primary_ticket_id: t.id,
        ticket_ids: [t.id],
        chat_ids: t.linked_chat_ids || [],
        assignee: typeof t.user_name === "string" ? t.user_name : null,
        team_name: t.team_name,
        priority: t.priority,
        stage_name: t.stage_name,
        tags: t.tags,
      } satisfies InboxRow;
    })
    .sort(
      (a, b) =>
        new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
    );
}

export function filterInboxRows(
  rows: InboxRow[],
  tab: string,
  opts: {
    q?: string;
    team?: string;
    tag?: string;
    priority?: string;
    assignee?: string;
    stage?: string;
    channel?: string;
  } = {}
) {
  let list = [...rows];
  if (tab === "needs_reply") list = list.filter((r) => r.status === "needs_reply");
  else if (tab === "waiting") list = list.filter((r) => r.status === "waiting");
  else if (tab === "done") list = list.filter((r) => r.status === "done");

  if (opts.team) list = list.filter((r) => r.team_name === opts.team);
  if (opts.tag) list = list.filter((r) => r.tags.includes(opts.tag!));
  if (opts.priority !== undefined && opts.priority !== "")
    list = list.filter((r) => String(r.priority) === opts.priority);
  if (opts.assignee === "unassigned") list = list.filter((r) => !r.assignee);
  else if (opts.assignee)
    list = list.filter(
      (r) =>
        r.assignee === opts.assignee ||
        (r.assignee &&
          r.assignee.toLowerCase().startsWith(opts.assignee!.toLowerCase()))
    );
  if (opts.stage) list = list.filter((r) => r.stage_name === opts.stage);
  if (opts.channel === "email" || opts.channel === "whatsapp")
    list = list.filter((r) => r.channel === opts.channel);

  if (opts.q) {
    const q = opts.q.toLowerCase();
    list = list.filter(
      (r) =>
        r.display_name.toLowerCase().includes(q) ||
        r.subject.toLowerCase().includes(q) ||
        r.preview.toLowerCase().includes(q) ||
        r.tags.some((t) => t.toLowerCase().includes(q)) ||
        String(r.primary_ticket_id).includes(q)
    );
  }
  return list;
}

export function statusLabel(s: SimpleStatus) {
  if (s === "needs_reply") return "Needs reply";
  if (s === "waiting") return "Waiting";
  return "Done";
}

// Back-compat alias used by older imports
export const buildUnifiedInbox = (
  tickets: Ticket[],
  _chats: unknown,
  session: SessionUser
) => buildTicketInbox(tickets, session);

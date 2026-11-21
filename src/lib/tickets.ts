import type { Ticket } from "./types";
import { isOpenTicket } from "./utils";

export type TicketView =
  | "my_open"
  | "all_open"
  | "unassigned"
  | "pending_us"
  | "pending_customer"
  | "return_refund"
  | "sla_breached"
  | "closed";

const PENDING_US = new Set([
  "New",
  "In Progress",
  "Follow-Up Pending Internal",
]);
const PENDING_CUSTOMER = new Set([
  "Follow-Up Pending Customer",
  "On Hold",
]);
const CLOSED = new Set([
  "Solved",
  "Closed",
  "Converted",
  "Cancelled",
  "Merged",
]);

export function filterTickets(
  tickets: Ticket[],
  view: TicketView,
  agentId: number,
  opts: {
    q?: string;
    team?: string;
    tag?: string;
    tagGroup?: string;
    priority?: string;
    assignee?: string;
  } = {}
): Ticket[] {
  let list = [...tickets];

  switch (view) {
    case "my_open":
      list = list.filter((t) => isOpenTicket(t) && t.user_id === agentId);
      break;
    case "all_open":
      list = list.filter((t) => isOpenTicket(t));
      break;
    case "unassigned":
      list = list.filter((t) => isOpenTicket(t) && !t.user_id);
      break;
    case "pending_us":
      list = list.filter(
        (t) => isOpenTicket(t) && PENDING_US.has(t.stage_name)
      );
      break;
    case "pending_customer":
      list = list.filter(
        (t) => isOpenTicket(t) && PENDING_CUSTOMER.has(t.stage_name)
      );
      break;
    case "return_refund":
      list = list.filter(
        (t) => isOpenTicket(t) && t.stage_name === "Return & Refund"
      );
      break;
    case "sla_breached":
      list = list.filter(
        (t) =>
          isOpenTicket(t) &&
          (t.sla_fail || t.sla_status === "failed")
      );
      break;
    case "closed":
      list = list.filter(
        (t) => t.stage_fold || CLOSED.has(t.stage_name)
      );
      break;
    default:
      break;
  }

  if (opts.team) list = list.filter((t) => t.team_name === opts.team);
  if (opts.tag) list = list.filter((t) => t.tags.includes(opts.tag!));
  if (opts.tagGroup)
    list = list.filter((t) =>
      t.tag_groups.some((g) => g.group === opts.tagGroup)
    );
  if (opts.priority !== undefined && opts.priority !== "")
    list = list.filter((t) => String(t.priority) === opts.priority);
  if (opts.assignee === "unassigned")
    list = list.filter((t) => !t.user_id);
  else if (opts.assignee)
    list = list.filter(
      (t) =>
        t.user_name === opts.assignee ||
        (typeof t.user_name === "string" &&
          t.user_name.toLowerCase().startsWith(opts.assignee!.toLowerCase()))
    );

  if (opts.q) {
    const q = opts.q.toLowerCase();
    list = list.filter(
      (t) =>
        t.clean_subject.toLowerCase().includes(q) ||
        t.display_name.toLowerCase().includes(q) ||
        t.partner_name.toLowerCase().includes(q) ||
        t.ticket_ref.includes(q) ||
        t.masked_phone.toLowerCase().includes(q) ||
        t.tags.some((tag) => tag.toLowerCase().includes(q))
    );
  }

  return list.sort(
    (a, b) =>
      new Date(b.write_date).getTime() - new Date(a.write_date).getTime()
  );
}

export function ticketListItem(t: Ticket) {
  return {
    id: t.id,
    ticket_ref: t.ticket_ref,
    display_name: t.display_name,
    clean_subject: t.clean_subject,
    stage_name: t.stage_name,
    stage_fold: t.stage_fold,
    priority: t.priority,
    tags: t.tags.slice(0, 2),
    assignee: t.user_name || null,
    user_id: t.user_id || null,
    team_name: t.team_name,
    sla_fail: t.sla_fail || t.sla_status === "failed",
    sla_deadline: t.sla_deadline,
    channel: t.channel,
    write_date: t.write_date,
    preview: (t.messages.filter((m) => !m.is_system_notice).slice(-1)[0]?.body ||
      t.clean_subject
    ).replace(/\s+/g, " ").slice(0, 100),
  };
}

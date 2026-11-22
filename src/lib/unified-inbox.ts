import type { SessionUser, Ticket, TicketMessage, TagGroupRef } from "./types";
import { meaningfulPreview } from "./utils";
import { cleanCustomerName } from "./names";
import { canEditTicket } from "./access";

export interface InboxRow {
  id: string;
  customer_key: string;
  display_name: string;
  subject: string;
  preview: string;
  channel: "email" | "whatsapp";
  updated_at: string;
  alert: boolean;
  primary_ticket_id: number;
  ticket_ids: number[];
  chat_ids: number[];
  assignee: string | null;
  team_name: string | null;
  team_id: number;
  priority: number;
  stage_name: string;
  stage_fold: boolean;
  tags: string[];
  tag_groups: TagGroupRef[];
  mentioned_user_ids: number[];
  can_edit: boolean;
  sla_breached: boolean;
}

function lastCustomerSpoke(messages: TicketMessage[]): boolean {
  const visible = [...messages]
    .reverse()
    .find((m) => !m.is_system_notice && !m.internal);
  if (!visible) return false;
  return visible.author_role === "customer";
}

/** Inbox = all tickets; scope filtering happens in the API. */
export function buildTicketInbox(
  tickets: Ticket[],
  session: SessionUser
): InboxRow[] {
  return tickets
    .map((t) => {
      const channel: "email" | "whatsapp" =
        t.channel === "whatsapp" || Boolean(t.ws_whatsapp_channel_id)
          ? "whatsapp"
          : "email";
      const needsAttention =
        !t.stage_fold &&
        (t.ws_needs_agent_reply ||
          lastCustomerSpoke(t.messages) ||
          t.stage_name === "New" ||
          t.stage_name === "In Progress");
      const slaBreached =
        !t.stage_fold && (t.sla_fail || t.sla_status === "failed");
      return {
        id: `t-${t.id}`,
        customer_key: t.customer_key || `ticket:${t.id}`,
        display_name: cleanCustomerName(t.display_name || t.partner_name),
        subject: t.clean_subject,
        preview: meaningfulPreview(t.messages, t.clean_subject),
        channel,
        updated_at: t.write_date,
        alert: slaBreached || needsAttention,
        sla_breached: slaBreached,
        primary_ticket_id: t.id,
        ticket_ids: [t.id],
        chat_ids: t.linked_chat_ids || [],
        assignee: typeof t.user_name === "string" ? t.user_name : null,
        team_name: t.team_name,
        team_id: t.team_id,
        priority: t.priority,
        stage_name: t.stage_name,
        stage_fold: t.stage_fold,
        tags: t.tags,
        tag_groups: t.tag_groups || [],
        mentioned_user_ids: t.mentioned_user_ids || [],
        can_edit: canEditTicket(t, session),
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

  // tab: "open" (all non-fold), "closed", "all", or a stage name
  if (tab === "open") list = list.filter((r) => !r.stage_fold);
  else if (tab === "closed") list = list.filter((r) => r.stage_fold);
  else if (tab && tab !== "all")
    list = list.filter((r) => r.stage_name === tab);

  if (opts.team) list = list.filter((r) => r.team_name === opts.team);
  if (opts.tag)
    list = list.filter(
      (r) =>
        r.tags.includes(opts.tag!) ||
        r.tag_groups.some((g) => g.canonical === opts.tag)
    );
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

/** Stage tab counts for the active team (open stages + closed bucket). */
export function stageCounts(
  rows: InboxRow[],
  openStageNames: string[]
): Record<string, number> {
  const counts: Record<string, number> = {
    open: 0,
    closed: 0,
    all: rows.length,
  };
  for (const name of openStageNames) counts[name] = 0;
  for (const r of rows) {
    if (r.stage_fold) counts.closed += 1;
    else {
      counts.open += 1;
      if (counts[r.stage_name] != null) counts[r.stage_name] += 1;
    }
  }
  return counts;
}

// Back-compat
export type SimpleStatus = "needs_reply" | "waiting" | "done";
export function statusLabel(s: SimpleStatus | string) {
  if (s === "needs_reply") return "Needs reply";
  if (s === "waiting") return "Waiting";
  if (s === "done") return "Done";
  return String(s);
}

export const buildUnifiedInbox = (
  tickets: Ticket[],
  _chats: unknown,
  session: SessionUser
) => buildTicketInbox(tickets, session);

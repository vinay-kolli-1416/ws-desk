import { isOpenTicket, previewText } from "./utils";
import type {
  InboxItem,
  InboxView,
  Ticket,
  WhatsAppConversation,
} from "./types";

export function ticketToItem(t: Ticket): InboxItem {
  const last = t.messages[t.messages.length - 1];
  return {
    kind: "ticket",
    id: `t-${t.id}`,
    ticketId: t.id,
    title: t.name,
    preview: previewText(last?.body || t.description),
    partner_name: t.partner_name,
    partner_phone: t.partner_phone,
    stage: t.stage,
    team_name: t.team_name,
    tags: t.tag_ids,
    priority: t.priority,
    assignee: t.user_name,
    sla_deadline: t.sla_deadline,
    sla_fail: t.sla_fail,
    channel: t.channel,
    updated_at: t.write_date,
  };
}

export function waToItem(c: WhatsAppConversation): InboxItem {
  const last = c.messages[c.messages.length - 1];
  return {
    kind: "whatsapp",
    id: `w-${c.id}`,
    whatsappId: c.id,
    ticketId: c.ticket_id || undefined,
    title: c.ticket_name || `WhatsApp: ${c.phone}`,
    preview: previewText(last?.body || ""),
    partner_name: c.partner_name,
    partner_phone: c.phone,
    tags: ["WhatsApp"],
    priority: 1,
    assignee: c.agent_name,
    channel: "whatsapp",
    updated_at: c.last_message_at,
    unread: c.unread,
  };
}

export function filterTickets(
  tickets: Ticket[],
  view: InboxView,
  agentId: number,
  opts: {
    q?: string;
    team?: string;
    stage?: string;
    tag?: string;
    priority?: string;
    assignee?: string;
  } = {}
): Ticket[] {
  let list = [...tickets];

  switch (view) {
    case "my_open":
      list = list.filter((t) => isOpenTicket(t) && t.user_id === agentId);
      break;
    case "unassigned":
      list = list.filter((t) => isOpenTicket(t) && !t.user_id);
      break;
    case "sla":
      list = list.filter((t) => {
        if (!isOpenTicket(t)) return false;
        if (t.sla_fail) return true;
        const end = new Date(t.sla_deadline);
        const start = new Date();
        start.setHours(0, 0, 0, 0);
        const dayEnd = new Date();
        dayEnd.setHours(23, 59, 59, 999);
        return end <= dayEnd;
      });
      break;
    case "waiting_customer":
      list = list.filter(
        (t) => isOpenTicket(t) && t.stage === "Follow-Up Pending Customer"
      );
      break;
    case "waiting_internal":
      list = list.filter(
        (t) => isOpenTicket(t) && t.stage === "Follow-Up Pending Internal"
      );
      break;
    case "return_refund":
      list = list.filter(
        (t) => isOpenTicket(t) && t.stage === "Return & Refund"
      );
      break;
    case "whatsapp":
      list = list.filter((t) => t.channel === "whatsapp" && isOpenTicket(t));
      break;
    case "all":
    default:
      break;
  }

  if (opts.team) list = list.filter((t) => t.team_name === opts.team);
  if (opts.stage) list = list.filter((t) => t.stage === opts.stage);
  if (opts.tag) list = list.filter((t) => t.tag_ids.includes(opts.tag!));
  if (opts.priority !== undefined && opts.priority !== "")
    list = list.filter((t) => String(t.priority) === opts.priority);
  if (opts.assignee === "unassigned")
    list = list.filter((t) => !t.user_id);
  else if (opts.assignee)
    list = list.filter((t) => t.user_name === opts.assignee);

  if (opts.q) {
    const q = opts.q.toLowerCase();
    list = list.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.partner_name.toLowerCase().includes(q) ||
        t.partner_phone.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.tag_ids.some((tag) => tag.toLowerCase().includes(q))
    );
  }

  return list.sort(
    (a, b) =>
      new Date(b.write_date).getTime() - new Date(a.write_date).getTime()
  );
}

export function computeDashboard(
  tickets: Ticket[],
  opts: { scopeAgentName?: string; includePerAgent?: boolean } = {}
) {
  const scoped = opts.scopeAgentName
    ? tickets.filter((t) => t.user_name === opts.scopeAgentName)
    : tickets;
  const open = scoped.filter(isOpenTicket);
  const byStage: Record<string, number> = {};
  for (const t of open) {
    byStage[t.stage] = (byStage[t.stage] || 0) + 1;
  }
  const slaAtRisk = open.filter((t) => {
    if (t.sla_fail) return true;
    return new Date(t.sla_deadline).getTime() - Date.now() < 4 * 3600 * 1000;
  }).length;

  const perAgent: Record<string, number> = {};
  if (opts.includePerAgent !== false && !opts.scopeAgentName) {
    for (const t of open) {
      const name = t.user_name || "Unassigned";
      perAgent[name] = (perAgent[name] || 0) + 1;
    }
  }

  // Avg first-response: first agent message after create
  const frts: number[] = [];
  for (const t of scoped) {
    const firstAgent = t.messages.find(
      (m) => m.author_type === "agent" && !m.is_internal
    );
    if (!firstAgent) continue;
    const mins =
      (new Date(firstAgent.date).getTime() - new Date(t.create_date).getTime()) /
      60000;
    if (mins >= 0 && mins < 60 * 72) frts.push(mins);
  }
  const avgFirstResponseMins =
    frts.length === 0
      ? 0
      : Math.round(frts.reduce((a, b) => a + b, 0) / frts.length);

  const weekAgo = Date.now() - 7 * 24 * 3600 * 1000;
  const tagCounts: Record<string, number> = {};
  for (const t of scoped) {
    if (new Date(t.create_date).getTime() < weekAgo) continue;
    for (const tag of t.tag_ids) {
      tagCounts[tag] = (tagCounts[tag] || 0) + 1;
    }
  }
  const topTags = Object.entries(tagCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name, count]) => ({ name, count }));

  const byStatus: Record<string, number> = {
    Open: 0,
    "Waiting on customer": 0,
    "Waiting on us": 0,
  };
  for (const t of open) {
    const stage = t.stage;
    if (
      stage === "Follow-Up Pending Customer" ||
      stage === "Waiting" ||
      stage === "On Hold"
    ) {
      byStatus["Waiting on customer"] += 1;
    } else if (
      stage === "Follow-Up Pending Internal" ||
      stage === "Return & Refund" ||
      stage === "Assigned"
    ) {
      byStatus["Waiting on us"] += 1;
    } else {
      byStatus.Open += 1;
    }
  }

  return {
    openCount: open.length,
    byStage,
    byStatus,
    slaAtRisk,
    perAgent,
    avgFirstResponseMins,
    topTags,
    personal: Boolean(opts.scopeAgentName),
  };
}

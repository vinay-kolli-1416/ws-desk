import type {
  Ticket,
  WhatsAppChat,
  AgentRosterEntry,
  MetaUser,
  SessionUser,
} from "./types";
import { isOpenTicket, formatDurationMins } from "./utils";
import { firstName } from "./names";
import { consoleQueue, conversationCounts } from "./whatsapp";
import { buildConversations } from "./wa-conversations";

/** Team “Mine” KPI: open conversations that already have an assignee. */
function buildConversationsOpenAssigned(chats: WhatsAppChat[]): number {
  return buildConversations(chats).filter((g) => {
    const p = g.sessions.find((s) => s.id === g.primary_chat_id) || g.sessions[0];
    return p && consoleQueue(p) === "open" && Boolean(p.assigned_user_id);
  }).length;
}

export function computeDashboard(
  tickets: Ticket[],
  chats: WhatsAppChat[],
  opts: {
    scopeAgentId?: number;
    scopeAgentName?: string;
    roster?: AgentRosterEntry[];
    users?: MetaUser[];
  } = {}
) {
  const personal = Boolean(opts.scopeAgentId);
  let tix = tickets;
  let wa = chats;
  if (opts.scopeAgentId) {
    tix = tickets.filter((t) => t.user_id === opts.scopeAgentId);
    wa = chats.filter(
      (c) =>
        c.assigned_user_id === opts.scopeAgentId ||
        (opts.scopeAgentName &&
          typeof c.assigned_user_name === "string" &&
          c.assigned_user_name
            .toLowerCase()
            .startsWith(opts.scopeAgentName.toLowerCase()))
    );
  }

  const open = tix.filter(isOpenTicket);
  const byStage: Record<string, number> = {};
  for (const t of open) {
    byStage[t.stage_name] = (byStage[t.stage_name] || 0) + 1;
  }

  const slaBreached = open.filter(
    (t) => t.sla_fail || t.sla_status === "failed"
  ).length;

  // Same five Odoo console states as WhatsApp workspace (conversation-grouped)
  const fakeSession: SessionUser = opts.scopeAgentId
    ? {
        username: "agent",
        displayName: opts.scopeAgentName || "Agent",
        agentId: opts.scopeAgentId,
        role: "agent",
      }
    : {
        username: "lead",
        displayName: "Lead",
        agentId: 0,
        role: "lead",
      };
  const waConsoleCounts = conversationCounts(wa, fakeSession);
  // Team overview Mine = assigned open conversations (agents working them)
  const waOpen = waConsoleCounts.open;
  const waMine = opts.scopeAgentId
    ? waConsoleCounts.mine
    : buildConversationsOpenAssigned(wa);
  const waClosed = waConsoleCounts.closed;
  const waBot = waConsoleCounts.bot;
  const waMissed = waConsoleCounts.missed;
  const waNeedsReply = waOpen; // back-compat alias

  // Bot CSAT from chats with ratings
  const ratings = chats
    .map((c) => c.ws_feedback_rating)
    .filter((r): r is string => Boolean(r) && r !== "false");
  const csat = { Great: 0, Okay: 0, "Not Good": 0, total: ratings.length };
  for (const r of ratings) {
    const key = String(r);
    if (/great/i.test(key)) csat.Great += 1;
    else if (/okay|ok/i.test(key)) csat.Okay += 1;
    else if (/not/i.test(key)) csat["Not Good"] += 1;
  }

  const frHours: number[] = [];
  for (const t of tix) {
    if (typeof t.first_response_hours === "number" && t.first_response_hours >= 0) {
      frHours.push(t.first_response_hours);
    }
  }
  const avgFirstResponseMins =
    frHours.length === 0
      ? 0
      : Math.round((frHours.reduce((a, b) => a + b, 0) / frHours.length) * 60);

  // Top tags by taxonomy group
  const tagCounts: Record<string, { count: number; group: string }> = {};
  for (const t of open) {
    for (const g of t.tag_groups) {
      const key = g.canonical || g.tag;
      if (!tagCounts[key]) tagCounts[key] = { count: 0, group: g.group };
      tagCounts[key].count += 1;
    }
    for (const tag of t.tags) {
      if (!tagCounts[tag]) tagCounts[tag] = { count: 0, group: "Other" };
      tagCounts[tag].count += 1;
    }
  }
  const topTags = Object.entries(tagCounts)
    .map(([name, v]) => ({ name, count: v.count, group: v.group }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 12);

  let agentWorkload: {
    id: number;
    name: string;
    first_name: string;
    open: number;
    sla: number;
    wa: number;
    online: boolean;
  }[] = [];

  if (!personal) {
    const online = new Set(
      (opts.roster || [])
        .filter((r) => r.is_active)
        .map((r) => (Array.isArray(r.user_id) ? r.user_id[0] : Number(r.user_id)))
    );
    const agents = (opts.users || []).filter(
      (u) => u.active && (u.role === "agent" || u.role === "lead") && u.id !== 2
    );
    agentWorkload = agents.map((u) => {
      const mine = open.filter((t) => t.user_id === u.id);
      const myWa = chats.filter(
        (c) =>
          c.assigned_user_id === u.id && c.chat_status !== "closed"
      );
      return {
        id: u.id,
        name: u.name,
        first_name: u.first_name || firstName(u.name),
        open: mine.length,
        sla: mine.filter((t) => t.sla_fail || t.sla_status === "failed").length,
        wa: myWa.length,
        online: online.has(u.id),
      };
    }).sort((a, b) => b.open - a.open);
  }

  return {
    personal,
    openCount: open.length,
    slaBreached,
    slaBreachedPct: open.length
      ? Math.round((slaBreached / open.length) * 1000) / 10
      : 0,
    byStage,
    waNeedsReply,
    waOpen,
    waMine,
    waClosed,
    waBot,
    waMissed,
    waConsole: {
      open: waOpen,
      mine: waMine,
      closed: waClosed,
      bot: waBot,
      missed: waMissed,
    },
    csat,
    avgFirstResponseMins,
    avgFirstResponseLabel: formatDurationMins(avgFirstResponseMins),
    topTags,
    agentWorkload,
  };
}

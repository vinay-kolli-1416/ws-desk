import type {
  Ticket,
  WhatsAppChat,
  AgentRosterEntry,
  MetaUser,
  SessionUser,
  AgentAvailability,
  ConsoleConfig,
} from "./types";
import { isOpenTicket, formatDurationMins } from "./utils";
import { firstName } from "./names";
import { consoleQueue, conversationCounts, customerSpokeLast } from "./whatsapp";
import { buildConversations } from "./wa-conversations";
import { getAgentAvailability, getConsoleConfig } from "./store";

function startOfTodayIst() {
  // Approximate IST day boundary in UTC
  const now = new Date();
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const ist = new Date(now.getTime() + istOffsetMs);
  const y = ist.getUTCFullYear();
  const m = ist.getUTCMonth();
  const d = ist.getUTCDate();
  return new Date(Date.UTC(y, m, d) - istOffsetMs);
}

/** [start, end) of the IST day `dayOffset` days back (0 = today, -1 = yesterday). */
function dayWindowIst(dayOffset: number) {
  const dayMs = 24 * 60 * 60 * 1000;
  const start = new Date(startOfTodayIst().getTime() + dayOffset * dayMs);
  const end = new Date(start.getTime() + dayMs);
  return { start, end };
}

function inWindow(iso: string | false | undefined, start: Date, end: Date) {
  if (!iso) return false;
  const t = new Date(iso.includes("T") ? iso : iso.replace(" ", "T") + "Z");
  if (Number.isNaN(t.getTime())) return false;
  return t.getTime() >= start.getTime() && t.getTime() < end.getTime();
}

export function computeDashboard(
  tickets: Ticket[],
  chats: WhatsAppChat[],
  opts: {
    scopeAgentId?: number;
    scopeAgentName?: string;
    roster?: AgentRosterEntry[];
    users?: MetaUser[];
    availability?: AgentAvailability[];
    consoleConfig?: ConsoleConfig;
    /** 0 = today, -1 = yesterday, etc. Only affects the "today" metrics. */
    dayOffset?: number;
  } = {}
) {
  const personal = Boolean(opts.scopeAgentId);
  const { start: dayStart, end: dayEnd } = dayWindowIst(opts.dayOffset || 0);
  let tix = tickets;
  let wa = chats;
  if (opts.scopeAgentId) {
    tix = tickets.filter((t) => t.user_id === opts.scopeAgentId);
    wa = chats.filter(
      (c) =>
        c.assigned_user_id === opts.scopeAgentId ||
        c.handled_by_id === opts.scopeAgentId ||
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
  const slaAtRisk = open.filter((t) => {
    if (t.sla_fail || t.sla_status === "failed") return false;
    return (t.sla_policies || []).some(
      (p) => /ongoing/i.test(String(p.status)) && p.deadline
    );
  }).length;

  const newToday = tix.filter(
    (t) => inWindow(t.create_date, dayStart, dayEnd)
  ).length;
  const solvedToday = tix.filter(
    (t) =>
      t.stage_fold &&
      /solved|closed/i.test(t.stage_name) &&
      inWindow(t.close_date || t.write_date, dayStart, dayEnd)
  ).length;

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

  const openWa = wa.filter((c) => consoleQueue(c) === "open");
  const waitingOnCustomer = openWa.filter((c) => !customerSpokeLast(c)).length;
  const needsReply = openWa.filter(
    (c) => customerSpokeLast(c) || c.needs_reply
  ).length;
  const closedToday = wa.filter(
    (c) =>
      consoleQueue(c) === "closed" &&
      inWindow(c.closed_at || c.last_message_at, dayStart, dayEnd)
  ).length;

  const config = opts.consoleConfig || getConsoleConfig();
  const csat = config.csat_totals || { great: 855, okay: 321, not_good: 311 };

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

  const availability = opts.availability || getAgentAvailability();
  const activeAgents = availability.filter((a) => a.is_active && a.role !== "bot").length;

  let agentWorkload: {
    id: number;
    name: string;
    first_name: string;
    email_open: number;
    email_sla: number;
    wa_open: number;
    online: boolean;
    is_active: boolean;
  }[] = [];

  if (!personal) {
    const online = new Set(
      (opts.roster || [])
        .filter((r) => r.is_active)
        .map((r) => (Array.isArray(r.user_id) ? r.user_id[0] : Number(r.user_id)))
    );
    const agents = (opts.users || []).filter(
      (u) => u.active && (u.role === "agent" || u.role === "lead" || u.role === "manager") && u.id !== 2
    );
    agentWorkload = agents
      .map((u) => {
        const mine = open.filter((t) => t.user_id === u.id);
        const myWa = chats.filter(
          (c) => consoleQueue(c) === "open" && c.assigned_user_id === u.id
        );
        const avail = availability.find((a) => a.user_id === u.id);
        return {
          id: u.id,
          name: u.name,
          first_name: u.first_name || firstName(u.name),
          email_open: mine.length,
          email_sla: mine.filter((t) => t.sla_fail || t.sla_status === "failed").length,
          wa_open: myWa.length,
          online: online.has(u.id) || Boolean(avail?.is_active),
          is_active: Boolean(avail?.is_active),
        };
      })
      .sort((a, b) => b.email_open + b.wa_open - (a.email_open + a.wa_open));
  }

  return {
    personal,
    email: {
      openByStage: byStage,
      openCount: open.length,
      newToday,
      slaAtRisk,
      slaBreached,
      solvedToday,
      avgFirstResponseLabel: formatDurationMins(avgFirstResponseMins),
      avgFirstResponseMins,
    },
    whatsapp: {
      open: waConsoleCounts.open,
      mine: waConsoleCounts.mine,
      waitingOnCustomer,
      needsReply,
      missed: waConsoleCounts.missed,
      closedToday,
      bot: waConsoleCounts.bot,
      activeAgents,
      csat,
      unassigned: waConsoleCounts.unassigned || 0,
    },
    // back-compat fields used by older UI
    openCount: open.length,
    slaBreached,
    slaBreachedPct: open.length
      ? Math.round((slaBreached / open.length) * 1000) / 10
      : 0,
    byStage,
    waNeedsReply: needsReply,
    waOpen: waConsoleCounts.open,
    waMine: waConsoleCounts.mine,
    waClosed: waConsoleCounts.closed,
    waBot: waConsoleCounts.bot,
    waMissed: waConsoleCounts.missed,
    waConsole: {
      open: waConsoleCounts.open,
      mine: waConsoleCounts.mine,
      closed: waConsoleCounts.closed,
      bot: waConsoleCounts.bot,
      missed: waConsoleCounts.missed,
    },
    csat: {
      Great: csat.great,
      Okay: csat.okay,
      "Not Good": csat.not_good,
      total: csat.great + csat.okay + csat.not_good,
    },
    avgFirstResponseMins,
    avgFirstResponseLabel: formatDurationMins(avgFirstResponseMins),
    topTags: [],
    agentWorkload,
    config: {
      max_open_chats: config.max_open_chats,
      business_hours: config.business_hours,
    },
  };
}

// keep import used
void buildConversations;

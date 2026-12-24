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
import {
  consoleQueue,
  conversationCounts,
  customerSpokeLast,
  unassignedBreakdown,
} from "./whatsapp";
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

const DAY_MS = 24 * 60 * 60 * 1000;

/** [start, end) of the IST day `dayOffset` days back (0 = today, -1 = yesterday). */
function dayWindowIst(dayOffset: number) {
  const start = new Date(startOfTodayIst().getTime() + dayOffset * DAY_MS);
  const end = new Date(start.getTime() + DAY_MS);
  return { start, end };
}

/** [start, end) of the IST calendar day for an explicit "YYYY-MM-DD" date. */
function dayWindowForDate(dateStr: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!m) return dayWindowIst(0);
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const start = new Date(
    Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - istOffsetMs
  );
  return { start, end: new Date(start.getTime() + DAY_MS) };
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
    /** 0 = today, -1 = yesterday, etc. Ignored when `date` is set. */
    dayOffset?: number;
    /** Explicit IST calendar date "YYYY-MM-DD" — takes priority over dayOffset. */
    date?: string;
  } = {}
) {
  const personal = Boolean(opts.scopeAgentId);
  const { start: dayStart, end: dayEnd } = opts.date
    ? dayWindowForDate(opts.date)
    : dayWindowIst(opts.dayOffset || 0);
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
  // Open/Bot/Missed are shared, team-wide visibility for agents too (same as
  // the live WhatsApp console's tabs) — only Mine/Closed are truly personal,
  // and conversationCounts() already applies that scoping internally. Pass
  // the full chat list here, not the pre-filtered `wa`, so these numbers
  // match what the agent actually sees in their own console.
  const waConsoleCounts = conversationCounts(chats, fakeSession);
  const byWaQueue: Record<string, number> = {
    Open: waConsoleCounts.open,
    Queue: waConsoleCounts.queue || 0,
    Bot: waConsoleCounts.bot,
    Missed: waConsoleCounts.missed,
    Closed: waConsoleCounts.closed,
  };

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
  // Manager-only, like agentWorkload below — "why" chats never got an
  // agent, for the CS dashboard (matches real prod's
  // _ws_dashboard_unassigned_breakdown).
  const unassignedWaBreakdown = personal
    ? []
    : unassignedBreakdown(chats, config.business_hours || { start: "09:30", end: "18:30" });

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
      byQueue: byWaQueue,
      unassignedBreakdown: unassignedWaBreakdown,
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

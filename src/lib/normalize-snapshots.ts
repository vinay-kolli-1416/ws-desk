/**
 * Map real Odoo snapshot field shapes → internal Ticket / WhatsAppConversation.
 */

import type {
  Agent,
  HelpdeskSnapshot,
  Message,
  Priority,
  Tag,
  Team,
  Ticket,
  WhatsAppConversation,
  WhatsAppSnapshot,
} from "./types";

type OdooRel = [number, string] | false | null | undefined;

function relId(v: OdooRel): number | false {
  return Array.isArray(v) ? v[0] : false;
}

function relName(v: OdooRel): string | false {
  return Array.isArray(v) ? v[1] : false;
}

function toIso(raw: string | false | null | undefined): string {
  if (raw === false || raw === null || raw === undefined || raw === "") {
    return new Date(0).toISOString();
  }
  // Odoo: "2026-11-20 13:14:46" → ISO
  const s = String(raw).trim().replace(" ", "T");
  if (/Z$|[+-]\d{2}:\d{2}$/.test(s)) return new Date(s).toISOString();
  return new Date(s + "Z").toISOString();
}

function stripHtml(html: string): string {
  if (!html) return "";
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function parsePriority(p: unknown): Priority {
  const n = Number(p);
  if (n === 1) return 1;
  if (n === 2) return 2;
  if (n === 3) return 3;
  return 0;
}

function agentFirstName(full: string): string {
  const parts = full.trim().split(/\s+/);
  // "G.Koushik" → Koushik-ish; "Satya Jayanth Chilla" → Satya
  if (parts[0].includes(".")) {
    const after = parts[0].split(".").filter(Boolean).pop() || parts[0];
    return after;
  }
  return parts[0];
}

type RawTicket = {
  id: number;
  name: string;
  team_id: OdooRel;
  stage_id: OdooRel;
  user_id: OdooRel;
  priority: string | number;
  create_date: string;
  write_date: string;
  partner_name: string;
  sla_deadline: string | false;
  sla_fail: boolean;
  description: string | false;
  close_date: string | false;
  messages?: {
    date: string;
    author: string;
    type: string;
    internal: boolean;
    body: string;
  }[];
  tags?: string[];
};

type RawTeam = {
  id: number;
  name: string;
  stage_ids?: number[];
};

type RawStage = { id: number; name: string; sequence?: number };

type RawHelpdesk = {
  as_of?: string;
  teams: RawTeam[];
  stages: RawStage[];
  tags: string[] | { id: number; name: string }[];
  tickets: RawTicket[];
  note?: string;
};

type RawWaChat = {
  id: number;
  customer: string;
  started: string;
  messages: { date: string; from: string; body: string }[];
};

function mapMessage(
  m: NonNullable<RawTicket["messages"]>[number],
  ticketChannel: string,
  idx: number,
  ticketId: number
): Message {
  const internal = Boolean(m.internal);
  const body = stripHtml(m.body || "");
  const isSystem =
    !m.author &&
    (m.type === "notification" ||
      /stage (changed|set)|ticket (created|assigned)|sla |odoo/i.test(body));

  let author_type: Message["author_type"] = "customer";
  if (isSystem) author_type = "system";
  else if (internal || m.type === "comment") {
    // Internal notes and agent comments
    author_type = m.author ? "agent" : "system";
  } else if (m.type === "email") {
    // Incoming customer email usually has empty author in this export
    author_type = m.author ? "agent" : "customer";
  }

  // Heuristic: known agent first names on non-internal email → agent
  if (
    m.author &&
    /^(Satya|Sairam|Pavithra|John|Koushik|Fritz|Prasad|WaterScience)/i.test(
      m.author
    )
  ) {
    author_type = "agent";
  }

  let channel = ticketChannel;
  if (internal) channel = "note";
  else if (m.type === "email") channel = ticketChannel === "whatsapp" ? "whatsapp" : "email";
  else if (isSystem) channel = "system";

  return {
    id: ticketId * 1000 + idx + 1,
    date: toIso(m.date),
    author: m.author || (author_type === "customer" ? "Customer" : "System"),
    author_type,
    body,
    is_internal: internal,
    channel,
  };
}

function ticketChannel(name: string): string {
  if (/^whatsapp\s*:/i.test(name)) return "whatsapp";
  return "email";
}

function mapTicket(raw: RawTicket): Ticket {
  const channel = ticketChannel(raw.name || "");
  const closed = Boolean(raw.close_date);
  const stage = String(relName(raw.stage_id) || "New");
  const userName = relName(raw.user_id);
  const messages = (raw.messages || []).map((m, i) =>
    mapMessage(m, channel, i, raw.id)
  );

  // Ensure at least a description bubble if no messages
  if (!messages.length && raw.description) {
    messages.push({
      id: raw.id * 1000 + 1,
      date: toIso(raw.create_date),
      author: raw.partner_name || "Customer",
      author_type: "customer",
      body: stripHtml(String(raw.description)),
      is_internal: false,
      channel,
    });
  }

  return {
    id: raw.id,
    name: raw.name || "Untitled",
    description: stripHtml(String(raw.description || raw.name || "")),
    team_id: Number(relId(raw.team_id) || 0),
    team_name: String(relName(raw.team_id) || "Customer Care"),
    stage,
    stage_id: Number(relId(raw.stage_id) || 0),
    tag_ids: Array.isArray(raw.tags) ? raw.tags.map(String) : [],
    priority: parsePriority(raw.priority),
    user_id: relId(raw.user_id),
    user_name: userName ? agentFirstName(String(userName)) : false,
    partner_name: String(raw.partner_name || ""),
    partner_email: "",
    partner_phone: phoneFromTitle(raw.name || ""),
    create_date: toIso(raw.create_date),
    write_date: toIso(raw.write_date || raw.create_date),
    sla_deadline: raw.sla_deadline ? toIso(raw.sla_deadline) : toIso(raw.create_date),
    sla_fail: Boolean(raw.sla_fail),
    channel,
    closed,
    messages,
  };
}

/** Extract masked phone from titles like WhatsApp: 9188XXXXX12 */
export function phoneFromTitle(name: string): string {
  const m = name.match(/WhatsApp:\s*(\d[\dX]+)/i);
  if (!m) return "";
  const digits = m[1];
  const last4 = digits.replace(/X/gi, "").slice(-4) || digits.slice(-4);
  return `+${digits.slice(0, 2)} ******${last4}`;
}

function mapAgents(tickets: Ticket[]): Agent[] {
  const map = new Map<number, Agent>();
  // Prefer known CSA roster order
  const preferred = [
    "Satya",
    "Sairam",
    "Pavithra",
    "John",
    "Koushik",
    "Fritz",
    "Prasad",
  ];
  for (const t of tickets) {
    if (!t.user_id || !t.user_name) continue;
    if (!map.has(t.user_id)) {
      map.set(t.user_id, {
        id: t.user_id,
        name: String(t.user_name),
        email: "",
        role: "CSA",
      });
    }
  }
  const agents = [...map.values()];
  agents.sort((a, b) => {
    const ai = preferred.indexOf(a.name);
    const bi = preferred.indexOf(b.name);
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });
  return agents;
}

function mapWhatsApp(raw: RawWaChat[]): WhatsAppConversation[] {
  return raw.map((c) => {
    const messages = (c.messages || []).map((m, i) => {
      const fromCustomer = m.from === "customer";
      const isBot = m.from === "WaterScience";
      return {
        id: c.id * 100 + i + 1,
        timestamp: toIso(m.date),
        from: (fromCustomer ? "customer" : "agent") as "customer" | "agent",
        author: fromCustomer ? c.customer || "Customer" : m.from || "Agent",
        body: stripHtml(m.body || ""),
        // mark bot offline notices as system-like via body patterns later
        ...(isBot ? {} : {}),
      };
    });
    const last = messages[messages.length - 1];
    return {
      id: c.id,
      phone: "",
      partner_name: c.customer || "",
      agent_name:
        messages.map((m) => m.author).find((a) => a !== c.customer && a !== "Customer") ||
        "",
      agent_id: 0,
      last_message_at: last?.timestamp || toIso(c.started),
      unread: 0,
      ticket_id: false,
      ticket_name: `WhatsApp: ${c.customer || "customer"}`,
      messages,
    };
  });
}

/** Link WA chats to tickets when partner names match (and prefer open WA tickets). */
function linkWhatsAppToTickets(
  chats: WhatsAppConversation[],
  tickets: Ticket[]
): WhatsAppConversation[] {
  const byName = new Map<string, Ticket[]>();
  for (const t of tickets) {
    const key = (t.partner_name || "").trim().toLowerCase();
    if (!key) continue;
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key)!.push(t);
  }

  return chats.map((c) => {
    const key = (c.partner_name || "").trim().toLowerCase();
    const candidates = byName.get(key) || [];
    const waTickets = candidates.filter((t) => t.channel === "whatsapp");
    const pool = waTickets.length ? waTickets : candidates;
    const open = pool.filter((t) => !t.closed);
    const pick = (open.length ? open : pool).sort(
      (a, b) =>
        new Date(b.write_date).getTime() - new Date(a.write_date).getTime()
    )[0];
    if (!pick) return c;
    return {
      ...c,
      ticket_id: pick.id,
      ticket_name: pick.name,
      phone: pick.partner_phone || c.phone,
      agent_id: pick.user_id || 0,
      agent_name: pick.user_name || c.agent_name,
    };
  });
}

export function normalizeHelpdeskSnapshot(raw: unknown): HelpdeskSnapshot {
  const data = raw as RawHelpdesk;
  const stageByTeam = new Map<number, string[]>();
  for (const team of data.teams || []) {
    const names = (team.stage_ids || [])
      .map((id) => data.stages.find((s) => s.id === id)?.name)
      .filter(Boolean) as string[];
    // fallback: all stages if empty
    stageByTeam.set(
      team.id,
      names.length ? names : (data.stages || []).map((s) => s.name)
    );
  }

  const teams: Team[] = (data.teams || []).map((t) => ({
    id: t.id,
    name: t.name,
    stages: stageByTeam.get(t.id) || [],
  }));

  const tags: Tag[] = (data.tags || []).map((t, i) =>
    typeof t === "string" ? { id: i + 1, name: t } : { id: t.id, name: t.name }
  );

  const tickets = (data.tickets || []).map(mapTicket);
  const agents = mapAgents(tickets);

  const stage_counts: Record<string, Record<string, number>> = {};
  for (const team of teams) {
    stage_counts[team.name] = {};
    for (const s of team.stages) stage_counts[team.name][s] = 0;
  }
  for (const t of tickets) {
    if (!stage_counts[t.team_name]) stage_counts[t.team_name] = {};
    stage_counts[t.team_name][t.stage] =
      (stage_counts[t.team_name][t.stage] || 0) + 1;
  }

  return {
    exported_at: data.as_of || new Date().toISOString(),
    source: "odoo-helpdesk-snapshot",
    note: data.note,
    teams,
    tags,
    agents,
    stage_counts,
    tickets,
  };
}

export function normalizeWhatsAppSnapshot(
  raw: unknown,
  tickets: Ticket[] = []
): WhatsAppSnapshot {
  const list: RawWaChat[] = Array.isArray(raw)
    ? raw
    : ((raw as { chats?: RawWaChat[]; conversations?: RawWaChat[] }).chats ||
        (raw as { conversations?: RawWaChat[] }).conversations ||
        []);
  let conversations = mapWhatsApp(list);
  if (tickets.length) conversations = linkWhatsAppToTickets(conversations, tickets);
  return {
    exported_at: new Date().toISOString(),
    source: "odoo-whatsapp-snapshot",
    monthly_volume_note: "~7,800 WhatsApp chats/month in production",
    conversations,
  };
}

import type { Ticket, TicketMessage, WhatsAppChat } from "./types";
import { priorityLabel } from "./utils";

export type ChatterKind =
  | "created"
  | "email_in"
  | "email_out"
  | "note"
  | "stage"
  | "assignee"
  | "priority"
  | "tag_add"
  | "tag_remove"
  | "sla"
  | "merge"
  | "whatsapp"
  | "system";

export interface ChatterEvent {
  id: string;
  date: string;
  author: string;
  kind: ChatterKind;
  summary: string;
  body?: string;
  meta?: {
    field?: string;
    old?: string;
    new?: string;
  };
}

function stripHtml(s: string) {
  return s
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function mentionSuffix(body: string) {
  const names = [...body.matchAll(/@([A-Za-z][A-Za-z .'-]{1,40})/g)].map(
    (m) => m[1].trim()
  );
  if (!names.length) return "";
  return ` · mentioned ${[...new Set(names)].join(", ")}`;
}

function fromTicketMessage(ticket: Ticket, m: TicketMessage): ChatterEvent {
  const body = stripHtml(m.body || "");
  const date = m.date;
  const author = m.author || "System";
  const id = `msg-${ticket.id}-${m.id}`;

  if (m.is_system_notice || m.author_role === "system") {
    if (/merged ticket/i.test(body)) {
      return {
        id,
        date,
        author,
        kind: "merge",
        summary: body,
        body,
      };
    }
    if (/SLA/i.test(body)) {
      return {
        id,
        date,
        author: author === "System" ? "OdooBot" : author,
        kind: "sla",
        summary: body,
        body,
      };
    }
    if (/^Stage:/i.test(body) || /stage (changed|set)/i.test(body)) {
      return { id, date, author, kind: "stage", summary: body, body };
    }
    if (/^Assignee:/i.test(body) || /assigned/i.test(body)) {
      return { id, date, author, kind: "assignee", summary: body, body };
    }
    if (/^Priority:/i.test(body)) {
      return { id, date, author, kind: "priority", summary: body, body };
    }
    if (/^Tag (added|removed):/i.test(body)) {
      return {
        id,
        date,
        author,
        kind: /^Tag removed/i.test(body) ? "tag_remove" : "tag_add",
        summary: body,
        body,
      };
    }
    return { id, date, author, kind: "system", summary: body, body };
  }

  if (m.internal) {
    return {
      id,
      date,
      author,
      kind: "note",
      summary: `Log note${mentionSuffix(body)}`,
      body,
    };
  }

  if (m.author_role === "customer") {
    return {
      id,
      date,
      author,
      kind: "email_in",
      summary: "Email received from customer",
      body,
    };
  }

  return {
    id,
    date,
    author,
    kind: "email_out",
    summary: "Email sent to customer",
    body,
  };
}

function fromWhatsApp(ticket: Ticket, chat: WhatsAppChat): ChatterEvent[] {
  return (chat.messages || []).map((m) => {
    const from = String(m.from || m.sender_role || "");
    const isCustomer = /customer|partner/i.test(from);
    const isBot = /bot/i.test(from);
    const author =
      m.author ||
      (isCustomer
        ? ticket.partner_name || chat.display_name || "Customer"
        : isBot
          ? "Bot"
          : from || "Agent");
    const body = stripHtml(m.body || "");
    return {
      id: `wa-${chat.id}-${m.id}`,
      date: m.date,
      author,
      kind: "whatsapp" as const,
      summary: m.internal
        ? `WhatsApp note · ${chat.account_label}`
        : isCustomer
          ? `WhatsApp message from customer · ${chat.account_label}`
          : isBot
            ? `WhatsApp bot · ${chat.account_label}`
            : `WhatsApp message from agent · ${chat.account_label}`,
      body,
    };
  });
}

function fromSlaPolicies(ticket: Ticket): ChatterEvent[] {
  const out: ChatterEvent[] = [];
  for (const p of ticket.sla_policies || []) {
    const status = String(p.status || "").toUpperCase();
    if (status !== "REACHED" && status !== "FAILED" && status !== "BREACHED")
      continue;
    const date = p.deadline || ticket.close_date || ticket.write_date;
    if (!date) continue;
    out.push({
      id: `sla-pol-${ticket.id}-${p.name}`,
      date: String(date),
      author: "OdooBot",
      kind: "sla",
      summary:
        status === "REACHED"
          ? `SLA reached: ${p.name}`
          : `SLA failed: ${p.name}`,
      meta: { field: "sla", new: status, old: p.name },
    });
  }
  return out;
}

/** Build Odoo-style chatter from snapshot data + demo tracking events. */
export function buildTicketHistory(
  ticket: Ticket,
  chats: WhatsAppChat[],
  trackingEvents: ChatterEvent[] = []
): ChatterEvent[] {
  const events: ChatterEvent[] = [];

  if (ticket.create_date) {
    events.push({
      id: `created-${ticket.id}`,
      date: ticket.create_date,
      author: "System",
      kind: "created",
      summary: `Ticket created · ${ticket.stage_name || "New"}`,
    });
  }

  for (const m of ticket.messages || []) {
    events.push(fromTicketMessage(ticket, m));
  }

  for (const c of chats) {
    events.push(...fromWhatsApp(ticket, c));
  }

  events.push(...fromSlaPolicies(ticket));
  events.push(...trackingEvents);

  // Dedupe by id (tracking may overlap system notices)
  const seen = new Set<string>();
  const unique = events.filter((e) => {
    if (seen.has(e.id)) return false;
    seen.add(e.id);
    return Boolean(e.date && e.summary);
  });

  return unique.sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );
}

export function trackingEvent(opts: {
  ticketId: number;
  author: string;
  kind: ChatterKind;
  summary: string;
  old?: string;
  new?: string;
  field?: string;
  date?: string;
}): ChatterEvent {
  const date =
    opts.date || new Date().toISOString().replace("T", " ").slice(0, 19);
  return {
    id: `trk-${opts.ticketId}-${Date.now()}-${Math.floor(Math.random() * 1e4)}`,
    date,
    author: opts.author,
    kind: opts.kind,
    summary: opts.summary,
    meta: {
      field: opts.field,
      old: opts.old,
      new: opts.new,
    },
  };
}

export function diffTicketTracking(
  before: Ticket,
  after: Ticket,
  author: string
): ChatterEvent[] {
  const events: ChatterEvent[] = [];
  const date = after.write_date || new Date().toISOString().replace("T", " ").slice(0, 19);

  if (before.stage_name !== after.stage_name) {
    events.push(
      trackingEvent({
        ticketId: after.id,
        author,
        kind: "stage",
        field: "stage_id",
        old: before.stage_name,
        new: after.stage_name,
        summary: `Stage: ${before.stage_name} → ${after.stage_name}`,
        date,
      })
    );
  }

  const beforeAssignee =
    typeof before.user_name === "string" ? before.user_name : "Unassigned";
  const afterAssignee =
    typeof after.user_name === "string" ? after.user_name : "Unassigned";
  if (before.user_id !== after.user_id || beforeAssignee !== afterAssignee) {
    events.push(
      trackingEvent({
        ticketId: after.id,
        author,
        kind: "assignee",
        field: "user_id",
        old: beforeAssignee,
        new: afterAssignee,
        summary: `Assignee: ${beforeAssignee} → ${afterAssignee}`,
        date,
      })
    );
  }

  if (before.priority !== after.priority) {
    events.push(
      trackingEvent({
        ticketId: after.id,
        author,
        kind: "priority",
        field: "priority",
        old: priorityLabel(before.priority),
        new: priorityLabel(after.priority),
        summary: `Priority: ${priorityLabel(before.priority)} → ${priorityLabel(after.priority)}`,
        date,
      })
    );
  }

  const beforeTags = new Set(before.tags || []);
  const afterTags = new Set(after.tags || []);
  for (const t of afterTags) {
    if (!beforeTags.has(t)) {
      events.push(
        trackingEvent({
          ticketId: after.id,
          author,
          kind: "tag_add",
          field: "tag_ids",
          new: t,
          summary: `Tag added: ${t}`,
          date,
        })
      );
    }
  }
  for (const t of beforeTags) {
    if (!afterTags.has(t)) {
      events.push(
        trackingEvent({
          ticketId: after.id,
          author,
          kind: "tag_remove",
          field: "tag_ids",
          old: t,
          summary: `Tag removed: ${t}`,
          date,
        })
      );
    }
  }

  return events;
}

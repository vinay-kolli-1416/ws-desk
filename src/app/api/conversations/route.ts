import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getAdapter } from "@/lib/odoo-adapter";
import {
  buildConversations,
  filterConversations,
} from "@/lib/conversation";
import { scopeConversations } from "@/lib/access";
import { isLead } from "@/lib/roles";

export async function GET(req: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(req.url);
  const view = url.searchParams.get("view") || "my_open";
  const q = url.searchParams.get("q") || undefined;
  const team = url.searchParams.get("team") || undefined;
  const stage = url.searchParams.get("stage") || undefined;
  const tag = url.searchParams.get("tag") || undefined;
  const priority = url.searchParams.get("priority") || undefined;
  const assignee = url.searchParams.get("assignee") || undefined;

  const adapter = getAdapter();
  const [tickets, whatsapp] = await Promise.all([
    adapter.listTickets(),
    adapter.listWhatsApp(),
  ]);

  const all = buildConversations(tickets, whatsapp);
  // Agents: only own assignments (+ unassigned when that view is selected)
  const scoped = scopeConversations(all, session, view);

  // Leads: "My open" means team open (all non-done); agents keep personal my_open
  let viewForFilter = view;
  let agentName = session.displayName;
  if (isLead(session)) {
    if (view === "my_open") viewForFilter = "team_open";
    // Optional agent switch via assignee filter
    if (assignee && assignee !== "unassigned") agentName = assignee;
  }

  const filtered = filterConversations(scoped, viewForFilter, agentName, {
    q,
    team,
    stage,
    tag,
    priority,
    // Agents cannot widen scope via assignee; leads can switch agent
    assignee: isLead(session) ? assignee : undefined,
  });

  return NextResponse.json({
    items: filtered.map((c) => ({
      id: c.id,
      displayName: c.displayName,
      subject: c.subject,
      preview: c.preview,
      phone: c.phone,
      status: c.status,
      odooStage: c.odooStage,
      tags: c.tags,
      priority: c.priority,
      assignee: c.assignee,
      sla_deadline: c.sla_deadline,
      sla_fail: c.sla_fail,
      channels: c.channels,
      updated_at: c.updated_at,
      unread: c.unread,
      primaryTicketId: c.primaryTicketId,
      ticketIds: c.ticketIds,
      whatsappIds: c.whatsappIds,
    })),
    count: filtered.length,
    role: session.role,
  });
}

import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { listTickets, createTicket } from "@/lib/store";
import { filterTickets, ticketListItem, type TicketView } from "@/lib/tickets";
import { scopeTickets } from "@/lib/access";
import { isLead } from "@/lib/roles";

export async function GET(req: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const url = new URL(req.url);
  const defaultView = isLead(session) ? "all_open" : "my_open";
  const view = (url.searchParams.get("view") || defaultView) as TicketView;
  const scoped = scopeTickets(listTickets(), session, view);
  const filtered = filterTickets(scoped, view, session.agentId, {
    q: url.searchParams.get("q") || undefined,
    team: url.searchParams.get("team") || undefined,
    tag: url.searchParams.get("tag") || undefined,
    tagGroup: url.searchParams.get("tagGroup") || undefined,
    priority: url.searchParams.get("priority") || undefined,
    assignee: isLead(session)
      ? url.searchParams.get("assignee") || undefined
      : undefined,
  });
  return NextResponse.json({
    items: filtered.map(ticketListItem),
    count: filtered.length,
    role: session.role,
    demoMode: true,
  });
}

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = await req.json();
  const ticket = createTicket({
    partner_name: String(body.partner_name || "Customer"),
    clean_subject: String(body.clean_subject || body.subject || "New ticket"),
    description: body.description ? String(body.description) : "",
    team_id: body.team_id ? Number(body.team_id) : 1,
    stage_name: body.stage_name || "New",
    user_id: body.assign_to_me ? session.agentId : body.user_id ?? session.agentId,
    user_name: body.assign_to_me
      ? session.displayName
      : body.user_name || session.displayName,
    channel: body.channel || "manual",
    tags: body.tags || [],
    linked_chat_ids: body.linked_chat_ids || [],
    customer_key: body.customer_key,
    ws_whatsapp_channel_id: body.ws_whatsapp_channel_id,
  });
  return NextResponse.json({
    ticket,
    demoMode: true,
    notice: "Demo mode — ticket saved locally only.",
  });
}

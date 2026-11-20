import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getAdapter } from "@/lib/odoo-adapter";
import { filterTickets, ticketToItem } from "@/lib/inbox";
import type { InboxView } from "@/lib/types";

export async function GET(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const url = new URL(req.url);
  const view = (url.searchParams.get("view") || "my_open") as InboxView;
  const q = url.searchParams.get("q") || undefined;
  const team = url.searchParams.get("team") || undefined;
  const stage = url.searchParams.get("stage") || undefined;
  const tag = url.searchParams.get("tag") || undefined;
  const priority = url.searchParams.get("priority") || undefined;
  const assignee = url.searchParams.get("assignee") || undefined;

  const tickets = await getAdapter().listTickets();
  const filtered = filterTickets(tickets, view, session.agentId, {
    q,
    team,
    stage,
    tag,
    priority,
    assignee,
  });

  return NextResponse.json({
    items: filtered.map(ticketToItem),
    count: filtered.length,
  });
}

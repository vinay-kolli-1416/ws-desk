import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getAdapter } from "@/lib/odoo-adapter";
import { filterTickets, ticketToItem } from "@/lib/inbox";
import type { InboxView } from "@/lib/types";
import { isLead } from "@/lib/roles";

export async function GET(req: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(req.url);
  const view = (url.searchParams.get("view") || "my_open") as InboxView;
  const q = url.searchParams.get("q") || undefined;
  const team = url.searchParams.get("team") || undefined;
  const stage = url.searchParams.get("stage") || undefined;
  const tag = url.searchParams.get("tag") || undefined;
  const priority = url.searchParams.get("priority") || undefined;
  const assignee = url.searchParams.get("assignee") || undefined;

  const tickets = await getAdapter().listTickets();

  // Agents: force scope to self unless viewing unassigned queue
  let list = tickets;
  if (!isLead(session)) {
    if (view === "unassigned") {
      list = tickets.filter((t) => !t.user_id);
    } else {
      list = tickets.filter((t) => t.user_id === session.agentId);
    }
  }

  const filtered = filterTickets(
    list,
    isLead(session) && view === "my_open" ? "all" : view,
    session.agentId,
    {
      q,
      team,
      stage,
      tag,
      priority,
      assignee: isLead(session) ? assignee : undefined,
    }
  );

  // Lead my_open → open tickets only
  const items =
    isLead(session) && view === "my_open"
      ? filtered.filter((t) => {
          const closed = new Set([
            "Solved",
            "Closed",
            "Cancelled",
            "Converted",
            "Done",
            "Merged",
            "Unqualify",
            "Enrolled",
          ]);
          return !t.closed && !closed.has(t.stage);
        })
      : filtered;

  return NextResponse.json({
    items: items.map(ticketToItem),
    count: items.length,
    role: session.role,
  });
}

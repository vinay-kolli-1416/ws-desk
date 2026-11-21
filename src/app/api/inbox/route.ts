import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { listTickets, getMeta } from "@/lib/store";
import {
  buildTicketInbox,
  filterInboxRows,
  stageCounts,
} from "@/lib/unified-inbox";
import {
  scopeTicketsByView,
  ticketScopeCounts,
} from "@/lib/access";
import type { TicketScope } from "@/lib/types";

export async function GET(req: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const url = new URL(req.url);
  const scope = (url.searchParams.get("scope") || "mine") as TicketScope;
  const tab = url.searchParams.get("tab") || "New";
  const meta = getMeta();
  const team =
    meta.teams.find((t) => t.name === url.searchParams.get("team")) ||
    meta.teams.find((t) => t.name === "Customer Care") ||
    meta.teams[0];
  const teamName = team?.name;

  const allTickets = listTickets();
  // Scope badges use the same Customer Care team filter as the list defaults
  const teamTickets = allTickets.filter(
    (t) => !team || t.team_id === team.id || t.team_name === team?.name
  );
  const scopeCounts = ticketScopeCounts(teamTickets, session);
  const scopedTickets = scopeTicketsByView(allTickets, session, scope);
  const all = buildTicketInbox(scopedTickets, session);
  const items = filterInboxRows(all, tab, {
    q: url.searchParams.get("q") || undefined,
    team: teamName,
    tag: url.searchParams.get("tag") || undefined,
    priority: url.searchParams.get("priority") || undefined,
    assignee: url.searchParams.get("assignee") || undefined,
    stage: url.searchParams.get("stage") || undefined,
    channel: url.searchParams.get("channel") || undefined,
  });

  const openStages = meta.stages
    .filter((s) => !s.fold && (!team || s.team_ids.includes(team.id)))
    .sort((a, b) => a.sequence - b.sequence)
    .map((s) => s.name);
  const scoped = all.filter(
    (r) => !team || r.team_id === team.id || r.team_name === team.name
  );
  const closedStages = meta.stages
    .filter((s) => s.fold && (!team || s.team_ids.includes(team.id)))
    .sort((a, b) => a.sequence - b.sequence)
    .map((s) => ({
      name: s.name,
      count: scoped.filter((r) => r.stage_name === s.name).length,
    }));

  const counts = stageCounts(scoped, openStages);

  return NextResponse.json({
    items,
    count: items.length,
    counts,
    scope,
    scopeCounts,
    openStages,
    closedStages,
    team: team?.name || null,
    role: session.role,
    demoMode: true,
  });
}

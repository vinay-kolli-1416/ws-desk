import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { listTickets, listChats, getMeta } from "@/lib/store";
import { computeDashboard } from "@/lib/dashboard";
import { isLead } from "@/lib/roles";

export async function GET(req: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const url = new URL(req.url);
  const agentFilter = url.searchParams.get("agent");
  const dayOffset = Math.min(0, Number(url.searchParams.get("day")) || 0);
  const date = url.searchParams.get("date") || undefined;
  const meta = getMeta();

  if (isLead(session)) {
    const agent = agentFilter
      ? meta.agents.find(
          (a) =>
            a.first_name === agentFilter ||
            a.name === agentFilter ||
            String(a.id) === agentFilter
        )
      : null;
    const data = computeDashboard(listTickets(), listChats(), {
      scopeAgentId: agent?.id,
      scopeAgentName: agent?.first_name,
      roster: meta.roster,
      users: meta.users,
      dayOffset,
      date,
    });
    return NextResponse.json({ ...data, role: session.role, demoMode: true });
  }

  const data = computeDashboard(listTickets(), listChats(), {
    scopeAgentId: session.agentId,
    scopeAgentName: session.displayName,
    roster: meta.roster,
    users: meta.users,
    dayOffset,
    date,
  });
  return NextResponse.json({ ...data, role: session.role, demoMode: true });
}

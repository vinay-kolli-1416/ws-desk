import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getAdapter } from "@/lib/odoo-adapter";
import { computeDashboard } from "@/lib/inbox";
import { isLead } from "@/lib/roles";

export async function GET(req: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const url = new URL(req.url);
  const agentFilter = url.searchParams.get("agent") || undefined;

  const tickets = await getAdapter().listTickets();

  if (isLead(session)) {
    const data = computeDashboard(tickets, {
      scopeAgentName: agentFilter || undefined,
      includePerAgent: !agentFilter,
    });
    return NextResponse.json({
      ...data,
      role: session.role,
      demoMode: true,
    });
  }

  // Agents: personal stats only — no team-wide numbers or per-agent list
  const data = computeDashboard(tickets, {
    scopeAgentName: session.displayName,
    includePerAgent: false,
  });
  return NextResponse.json({
    ...data,
    role: session.role,
    demoMode: true,
  });
}

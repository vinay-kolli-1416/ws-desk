import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getAdapter } from "@/lib/odoo-adapter";
import { computeDashboard } from "@/lib/inbox";

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const tickets = await getAdapter().listTickets();
  return NextResponse.json({ ...computeDashboard(tickets), demoMode: true });
}

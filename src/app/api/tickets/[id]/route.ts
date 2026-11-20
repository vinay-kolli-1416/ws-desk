import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getAdapter } from "@/lib/odoo-adapter";
import { isOpenTicket } from "@/lib/utils";
import type { TicketPatch } from "@/lib/types";
import { canAccessTicket } from "@/lib/access";

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await ctx.params;
  const adapter = getAdapter();
  const ticket = await adapter.getTicket(Number(id));
  if (!ticket) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (!canAccessTicket(ticket, session)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const all = await adapter.listTickets();
  const previous = all
    .filter(
      (t) =>
        t.id !== ticket.id &&
        (t.partner_phone === ticket.partner_phone ||
          t.partner_name === ticket.partner_name) &&
        canAccessTicket(t, session)
    )
    .sort(
      (a, b) =>
        new Date(b.create_date).getTime() - new Date(a.create_date).getTime()
    )
    .slice(0, 8)
    .map((t) => ({
      id: t.id,
      name: t.name,
      stage: t.stage,
      create_date: t.create_date,
      open: isOpenTicket(t),
    }));

  return NextResponse.json({ ticket, previous, demoMode: true });
}

export async function PATCH(
  req: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await ctx.params;
  const adapter = getAdapter();
  const existing = await adapter.getTicket(Number(id));
  if (!existing) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (!canAccessTicket(existing, session)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const patch = (await req.json()) as TicketPatch;
  try {
    const ticket = await adapter.updateTicket(Number(id), patch);
    return NextResponse.json({
      ticket,
      demoMode: true,
      notice:
        "Demo mode — saved locally only. Nothing sent to customers or Odoo.",
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Update failed" },
      { status: 400 }
    );
  }
}

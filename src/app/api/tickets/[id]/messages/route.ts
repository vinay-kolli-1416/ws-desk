import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getAdapter } from "@/lib/odoo-adapter";
import { canAccessTicket } from "@/lib/access";

export async function POST(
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

  const body = await req.json();
  const text = String(body.body || "").trim();
  const internal = Boolean(body.internal);
  if (!text) {
    return NextResponse.json({ error: "Empty message" }, { status: 400 });
  }

  await adapter.postMessage(Number(id), text, {
    internal,
    author: session.displayName,
  });
  const ticket = await adapter.getTicket(Number(id));
  return NextResponse.json({
    ticket,
    demoMode: true,
    notice:
      "Demo mode — message stored locally only. Nothing sent to customers or Odoo.",
  });
}

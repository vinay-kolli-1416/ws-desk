import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getAdapter } from "@/lib/odoo-adapter";

export async function POST(
  req: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const body = await req.json();
  const text = String(body.body || "").trim();
  const internal = Boolean(body.internal);
  if (!text) return NextResponse.json({ error: "Empty message" }, { status: 400 });

  await getAdapter().postMessage(Number(id), text, {
    internal,
    author: session.displayName,
  });
  const ticket = await getAdapter().getTicket(Number(id));
  return NextResponse.json({
    ticket,
    demoMode: true,
    notice: "Demo mode — message stored locally only. Nothing sent to customers or Odoo.",
  });
}

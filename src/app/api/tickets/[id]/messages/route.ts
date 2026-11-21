import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getTicket, postTicketMessage, fillCanned } from "@/lib/store";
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
  const existing = getTicket(Number(id));
  if (!existing) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (!canAccessTicket(existing, session)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const body = await req.json();
  let text = String(body.body || "").trim();
  if (!text) {
    return NextResponse.json({ error: "Empty message" }, { status: 400 });
  }
  text = fillCanned(text, session.displayName);
  const ticket = postTicketMessage(Number(id), text, {
    internal: Boolean(body.internal),
    author: session.displayName,
    channel: body.channel || "email",
  });
  return NextResponse.json({
    ticket,
    demoMode: true,
    notice: "Demo mode — message stored locally only.",
  });
}

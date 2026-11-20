import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getAdapter } from "@/lib/odoo-adapter";

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const adapter = getAdapter();
  const chat = await adapter.getWhatsApp(Number(id));
  if (!chat) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const ticket = chat.ticket_id
    ? await adapter.getTicket(Number(chat.ticket_id))
    : null;
  return NextResponse.json({ chat, ticket, demoMode: true });
}

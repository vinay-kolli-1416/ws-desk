import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getAdapter } from "@/lib/odoo-adapter";
import { buildConversations } from "@/lib/conversation";
import { canAccessConversation } from "@/lib/access";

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
  const [tickets, whatsapp] = await Promise.all([
    adapter.listTickets(),
    adapter.listWhatsApp(),
  ]);
  const all = buildConversations(tickets, whatsapp);
  const conversation = all.find((c) => c.id === id);
  if (!conversation) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (!canAccessConversation(conversation, session)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // Strip heavy ticket message arrays from payload (timeline already merged)
  const lightTickets = conversation.tickets.map((t) => ({
    id: t.id,
    name: t.name,
    stage: t.stage,
    channel: t.channel,
    create_date: t.create_date,
    closed: t.closed,
  }));

  return NextResponse.json({
    conversation: {
      ...conversation,
      tickets: lightTickets,
    },
    demoMode: true,
  });
}

import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import {
  getTicket,
  listChats,
  patchTicket,
  mergeTickets,
} from "@/lib/store";
import { canAccessTicket, canEditTicket } from "@/lib/access";
import { chatsForTicket } from "@/lib/linking";
import { meaningfulPreview } from "@/lib/utils";
import type { TicketPatch } from "@/lib/types";

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await ctx.params;
  const ticket = getTicket(Number(id));
  if (!ticket) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (!canAccessTicket(ticket, session)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const chats = chatsForTicket(ticket, listChats()).map((c) => ({
    id: c.id,
    channel_id: c.channel_id,
    display_name: c.display_name,
    chat_status: c.chat_status,
    window_status: c.window_status,
    pending_count: c.pending_count,
    last_message_at: c.last_message_at,
    preview: meaningfulPreview(c.messages),
    account_label: c.account_label,
  }));

  return NextResponse.json({
    ticket,
    linked_chats: chats,
    can_edit: canEditTicket(ticket, session),
    demoMode: true,
  });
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
  const existing = getTicket(Number(id));
  if (!existing) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (!canAccessTicket(existing, session)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!canEditTicket(existing, session)) {
    return NextResponse.json(
      {
        error:
          "Forbidden — read-only: not assigned to you or mentioned on this ticket.",
      },
      { status: 403 }
    );
  }
  const body = await req.json();
  const actor = session.displayName || session.username || "Agent";
  if (body.merge_into) {
    const merged = mergeTickets(Number(id), Number(body.merge_into), {
      author: actor,
    });
    return NextResponse.json({
      ticket: merged,
      demoMode: true,
      notice: `Merged #${existing.ticket_ref} into #${merged.ticket_ref} (local only).`,
    });
  }
  const patch = body as TicketPatch;
  const ticket = patchTicket(Number(id), patch, { author: actor });
  return NextResponse.json({
    ticket,
    demoMode: true,
    notice: "Demo mode — saved locally only.",
  });
}

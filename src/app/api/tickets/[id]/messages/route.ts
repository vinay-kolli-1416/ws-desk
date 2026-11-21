import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getTicket, postTicketMessage, fillCanned, getMeta } from "@/lib/store";
import { canEditTicket } from "@/lib/access";
import { extractMentionedUserIds } from "@/lib/mentions";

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
  let text = String(body.body || "").trim();
  if (!text && !(body.attachments || []).length) {
    return NextResponse.json({ error: "Empty message" }, { status: 400 });
  }
  text = fillCanned(text, {
    agentName: session.displayName,
    customerName: existing.display_name || existing.partner_name,
    ticketNumber: existing.ticket_ref || existing.id,
  });
  if ((body.attachments || []).length && !text) {
    text = `Attached: ${(body.attachments as { name: string }[])
      .map((a) => a.name)
      .join(", ")}`;
  }

  const mentionedUserIds = body.internal
    ? extractMentionedUserIds(text, getMeta().users)
    : [];

  const ticket = postTicketMessage(Number(id), text, {
    internal: Boolean(body.internal),
    author: session.displayName,
    channel: body.channel || "email",
    attachments: Array.isArray(body.attachments) ? body.attachments : [],
    mentionedUserIds,
  });
  return NextResponse.json({
    ticket,
    mentioned_user_ids: ticket.mentioned_user_ids,
    demoMode: true,
    notice: mentionedUserIds.length
      ? `Note saved — mentioned ${mentionedUserIds.length} agent(s).`
      : "Demo mode — message stored locally only.",
  });
}

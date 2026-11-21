import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { listTickets, listChats, getTicket } from "@/lib/store";
import { buildTicketInbox } from "@/lib/unified-inbox";
import { canAccessTicket, canAccessChat } from "@/lib/access";
import { computeChatTicketLinks, chatsForTicket } from "@/lib/linking";
import { meaningfulPreview } from "@/lib/utils";

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await ctx.params;
  const rows = buildTicketInbox(listTickets(), session);
  const ticketId = id.startsWith("t-") ? Number(id.slice(2)) : Number(id);
  const row =
    rows.find((r) => r.id === id) ||
    rows.find((r) => r.primary_ticket_id === ticketId);

  if (!row) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const ticket = getTicket(row.primary_ticket_id);
  if (!ticket || !canAccessTicket(ticket, session)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const linkedChats = chatsForTicket(ticket, listChats())
    .filter((c) => canAccessChat(c, session))
    .map((c) => ({
      ...c,
      link_candidates: computeChatTicketLinks(c, listTickets()),
      preview: meaningfulPreview(c.messages),
    }));

  const timeline = ticket.messages.map((m) => ({
    id: `t-${ticket.id}-${m.id}`,
    date: m.date,
    author: m.author,
    role: m.author_role,
    body: m.body,
    channel: m.internal
      ? "note"
      : m.is_system_notice
        ? "system"
        : ticket.channel === "whatsapp"
          ? "whatsapp"
          : "email",
    internal: m.internal,
    is_system: m.is_system_notice,
  }));

  return NextResponse.json({
    conversation: {
      ...row,
      tickets: [
        {
          id: ticket.id,
          ticket_ref: ticket.ticket_ref,
          clean_subject: ticket.clean_subject,
          stage_name: ticket.stage_name,
          stage_id: ticket.stage_id,
          stage_fold: ticket.stage_fold,
          priority: ticket.priority,
          tags: ticket.tags,
          tag_groups: ticket.tag_groups,
          user_id: ticket.user_id,
          user_name: ticket.user_name,
          team_id: ticket.team_id,
          team_name: ticket.team_name,
          sla_fail: ticket.sla_fail,
          sla_status: ticket.sla_status,
          sla_deadline: ticket.sla_deadline,
          sla_policies: ticket.sla_policies,
          masked_phone: ticket.masked_phone,
          masked_email: ticket.masked_email,
          linked_orders: ticket.linked_orders,
          channel: ticket.channel,
        },
      ],
      chats: linkedChats.map((c) => ({
        id: c.id,
        display_name: c.display_name,
        masked_phone: c.masked_phone,
        account_label: c.account_label,
        chat_status: c.chat_status,
        window_status: c.window_status,
        assigned_user_id: c.assigned_user_id,
        assigned_user_name: c.assigned_user_name,
        tags: c.tags,
        ws_known_order: c.ws_known_order,
        ws_known_product: c.ws_known_product,
        link_candidates: c.link_candidates,
        preview: c.preview,
      })),
      timeline,
      primaryTicket: ticket,
      primaryChat: linkedChats[0] || null,
    },
    demoMode: true,
  });
}

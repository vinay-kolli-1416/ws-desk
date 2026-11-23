import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import {
  listTickets,
  listChats,
  getTicket,
  getTicketHistoryEvents,
  getOdooTrackingEvents,
} from "@/lib/store";
import { buildTicketInbox } from "@/lib/unified-inbox";
import {
  canAccessTicket,
  canAccessChat,
  canEditTicket,
} from "@/lib/access";
import {
  computeChatTicketLinks,
  chatsForTicket,
  ticketsForCustomer,
} from "@/lib/linking";
import { meaningfulPreview } from "@/lib/utils";
import { groupLinkedChats, linkedChatLabel } from "@/lib/wa-conversations";
import { buildTicketHistory } from "@/lib/chatter";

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

  const ticket = row
    ? getTicket(row.primary_ticket_id)
    : getTicket(ticketId);
  if (!ticket || !canAccessTicket(ticket, session)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const displayRow =
    row ||
    buildTicketInbox([ticket], session)[0];
  if (!displayRow) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const canEdit = canEditTicket(ticket, session);

  const rawChats = chatsForTicket(ticket, listChats()).filter((c) =>
    canAccessChat(c, session)
  );
  const groupedChats = groupLinkedChats(rawChats);

  const relatedTickets = ticketsForCustomer(ticket, listTickets()).filter((t) =>
    canAccessTicket(t, session)
  );

  // Conversation tab is email-only — never merge WhatsApp bubbles into the thread.
  const timeline = ticket.messages
    .map((m) => ({
      id: `t-${ticket.id}-${m.id}`,
      date: m.date,
      author: m.author,
      role: m.author_role,
      body: m.body,
      channel: m.internal
        ? ("note" as const)
        : m.is_system_notice
          ? ("system" as const)
          : ("email" as const),
      internal: m.internal,
      is_system: Boolean(m.is_system_notice),
      email: ticket.masked_email || undefined,
      subject: ticket.clean_subject || ticket.name || undefined,
      attachments: m.attachments || [],
    }))
    .sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    );

  const history = buildTicketHistory(ticket, rawChats, {
    odooEvents: getOdooTrackingEvents(ticket.id),
    appEvents: getTicketHistoryEvents(ticket.id),
  });

  return NextResponse.json({
    conversation: {
      ...displayRow,
      can_edit: canEdit,
      history,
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
          create_date: ticket.create_date,
          close_date: ticket.close_date || null,
          first_response_hours:
            typeof ticket.first_response_hours === "number"
              ? ticket.first_response_hours
              : null,
          masked_phone: ticket.masked_phone,
          masked_email: ticket.masked_email,
          linked_orders: ticket.linked_orders,
          channel: ticket.channel,
          mentioned_user_ids: ticket.mentioned_user_ids || [],
          ws_zoho_ticket_number: ticket.ws_zoho_ticket_number || null,
          ws_is_merged: ticket.ws_is_merged || false,
          ws_merged_into_id: ticket.ws_merged_into_id || null,
          ws_merged_into_ref: ticket.ws_merged_into_ref || null,
          can_edit: canEdit,
        },
        ...relatedTickets.map((t) => ({
          id: t.id,
          ticket_ref: t.ticket_ref,
          clean_subject: t.clean_subject,
          stage_name: t.stage_name,
          stage_id: t.stage_id,
          stage_fold: t.stage_fold,
          priority: t.priority,
          tags: t.tags,
          tag_groups: t.tag_groups,
          user_id: t.user_id,
          user_name: t.user_name,
          team_id: t.team_id,
          team_name: t.team_name,
          sla_fail: t.sla_fail,
          sla_status: t.sla_status,
          sla_deadline: t.sla_deadline,
          sla_policies: t.sla_policies,
          masked_phone: t.masked_phone,
          masked_email: t.masked_email,
          linked_orders: t.linked_orders,
          channel: t.channel,
          related: true,
        })),
      ],
      chats: groupedChats.map((c) => {
        const msgCount = c.sessions.reduce(
          (n, s) => n + (s.messages?.length || 0),
          0
        );
        return {
          id: c.primary_chat_id,
          conversation_id: c.id,
          session_ids: c.session_ids,
          session_count: c.session_count,
          message_count: msgCount,
          display_name: c.display_name,
          masked_phone: c.masked_phone,
          account_label: c.account_label,
          chat_status: c.chat_status,
          window_status: c.window_status,
          assigned_user_id:
            c.sessions[0]?.assigned_user_id ?? (false as number | false),
          assigned_user_name: c.assignee || false,
          tags: c.sessions[0]?.tags || [],
          ws_known_order: c.sessions.find((s) => s.ws_known_order)
            ?.ws_known_order,
          ws_known_product: c.sessions.find((s) => s.ws_known_product)
            ?.ws_known_product,
          last_message_at: c.last_message_at,
          preview: c.preview,
          label: linkedChatLabel(c),
          link_candidates: computeChatTicketLinks(
            c.sessions.find((s) => s.id === c.primary_chat_id) || c.sessions[0],
            listTickets()
          ),
        };
      }),
      timeline,
      primaryTicket: ticket,
      primaryChat: groupedChats[0]
        ? {
            ...groupedChats[0].sessions.find(
              (s) => s.id === groupedChats[0].primary_chat_id
            ),
            preview: meaningfulPreview(
              groupedChats[0].sessions.find(
                (s) => s.id === groupedChats[0].primary_chat_id
              )?.messages || []
            ),
          }
        : null,
    },
    demoMode: true,
  });
}

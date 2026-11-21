import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { listTickets, listChats, getTicket, getChat } from "@/lib/store";
import { buildUnifiedInbox } from "@/lib/unified-inbox";
import { canAccessTicket, canAccessChat } from "@/lib/access";
import { computeChatTicketLinks } from "@/lib/linking";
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
  const rows = buildUnifiedInbox(listTickets(), listChats(), session);
  const row =
    rows.find((r) => r.id === id) ||
    rows.find(
      (r) =>
        String(r.primary_ticket_id) === id ||
        String(r.primary_chat_id) === id ||
        r.ticket_ids.includes(Number(id)) ||
        r.chat_ids.includes(Number(id))
    );

  if (!row) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const tickets = row.ticket_ids
    .map((tid) => getTicket(tid))
    .filter((t): t is NonNullable<typeof t> => Boolean(t))
    .filter((t) => canAccessTicket(t, session));

  const chats = row.chat_ids
    .map((cid) => getChat(cid))
    .filter((c): c is NonNullable<typeof c> => Boolean(c))
    .filter((c) => canAccessChat(c, session))
    .map((c) => ({
      ...c,
      link_candidates: computeChatTicketLinks(c, listTickets()),
    }));

  type TimelineItem = {
    id: string;
    date: string;
    author: string;
    role: string;
    body: string;
    channel: "email" | "whatsapp" | "system" | "note";
    internal: boolean;
    is_system: boolean;
    delivery?: string;
  };

  const timeline: TimelineItem[] = [];
  for (const t of tickets) {
    for (const m of t.messages) {
      timeline.push({
        id: `t-${t.id}-${m.id}`,
        date: m.date,
        author: m.author,
        role: m.author_role,
        body: m.body,
        channel: m.internal
          ? "note"
          : m.is_system_notice
            ? "system"
            : "email",
        internal: m.internal,
        is_system: m.is_system_notice,
      });
    }
  }
  for (const c of chats) {
    for (const m of c.messages) {
      timeline.push({
        id: `w-${c.id}-${m.id}`,
        date: m.date,
        author: m.author || (m.from === "customer" ? c.display_name : "Agent"),
        role: m.from,
        body: m.body,
        channel: m.internal ? "note" : "whatsapp",
        internal: m.internal,
        is_system: false,
        delivery: m.wa_delivery_state,
      });
    }
  }
  timeline.sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );

  const primaryTicket = tickets.find((t) => t.id === row.primary_ticket_id) || tickets[0] || null;
  const primaryChat = chats.find((c) => c.id === row.primary_chat_id) || chats[0] || null;

  return NextResponse.json({
    conversation: {
      ...row,
      tickets: tickets.map((t) => ({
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
      })),
      chats: chats.map((c) => ({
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
        ws_topic_family: c.ws_topic_family,
        ws_feedback_rating: c.ws_feedback_rating,
        link_candidates: c.link_candidates,
        preview: meaningfulPreview(c.messages),
      })),
      timeline,
      primaryTicket,
      primaryChat,
    },
    demoMode: true,
  });
}

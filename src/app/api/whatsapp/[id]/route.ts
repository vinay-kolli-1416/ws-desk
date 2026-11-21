import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import {
  getChat,
  listChats,
  listTickets,
  patchChat,
  createTicket,
  linkChatToTicket,
  postChatMessage,
  fillCanned,
  getMeta,
} from "@/lib/store";
import { canAccessChat } from "@/lib/access";
import { computeChatTicketLinks } from "@/lib/linking";
import {
  buildConversations,
  conversationKey,
} from "@/lib/wa-conversations";
import type { ChatPatch } from "@/lib/types";

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await ctx.params;
  const chat = getChat(Number(id));
  if (!chat) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (!canAccessChat(chat, session)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const links = computeChatTicketLinks(chat, listTickets());
  const key = conversationKey(chat);
  const convo = buildConversations(listChats()).find((c) => c.id === key);
  const mergedMessages =
    convo?.messages ||
    chat.messages.map((m) => ({
      ...m,
      session_id: chat.id,
      session_started: chat.started || chat.last_message_at,
    }));

  return NextResponse.json({
    chat: {
      ...chat,
      link_candidates: links,
      messages: mergedMessages,
      session_ids: convo?.session_ids || [chat.id],
      session_count: convo?.session_count || 1,
      conversation_id: key,
    },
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
  const existing = getChat(Number(id));
  if (!existing) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (!canAccessChat(existing, session)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const body = await req.json();

  if (body.action === "create_ticket") {
    const ticket = createTicket({
      partner_name: existing.customer_name,
      clean_subject:
        body.clean_subject ||
        existing.ws_topic_family ||
        existing.tags[0] ||
        `WhatsApp · ${existing.display_name}`,
      description: existing.messages
        .slice(-8)
        .map((m) => `${m.from}: ${m.body}`)
        .join("\n"),
      channel: "whatsapp",
      user_id: session.agentId || false,
      user_name: session.displayName,
      linked_chat_ids: [existing.id],
      customer_key: existing.customer_key,
      ws_whatsapp_channel_id: existing.channel_id,
      tags: existing.tags,
    });
    linkChatToTicket(existing.id, ticket.id);
    return NextResponse.json({
      chat: getChat(existing.id),
      ticket,
      demoMode: true,
      notice: "Ticket created and linked (local only).",
    });
  }

  if (body.action === "append_to_ticket" && body.ticket_id) {
    const result = linkChatToTicket(existing.id, Number(body.ticket_id));
    return NextResponse.json({
      ...result,
      demoMode: true,
      notice: "Chat linked to ticket (local only).",
    });
  }

  if (body.action === "send_template") {
    const tpl = getMeta().wa_templates.find(
      (t) => t.id === Number(body.template_id)
    );
    if (!tpl) {
      return NextResponse.json({ error: "Template not found" }, { status: 404 });
    }
    let text = tpl.body.replace(/\{\{1\}\}/g, existing.display_name);
    text = fillCanned(text, session.displayName);
    const chat = postChatMessage(existing.id, text, {
      author: session.displayName,
      template: true,
      from: "agent",
    });
    return NextResponse.json({
      chat,
      demoMode: true,
      notice: `Template “${tpl.name}” sent (local only). Window reopened.`,
    });
  }

  if (body.action === "close") {
    const chat = patchChat(existing.id, {
      is_closed: true,
      chat_status: "closed",
    });
    return NextResponse.json({
      chat,
      demoMode: true,
      notice: "Chat closed (local only).",
    });
  }

  if (body.action === "reopen") {
    const chat = patchChat(existing.id, {
      is_closed: false,
      chat_status: "needs_reply",
    });
    return NextResponse.json({
      chat,
      demoMode: true,
      notice: "Chat reopened (local only).",
    });
  }

  if (body.action === "assign_me") {
    const chat = patchChat(existing.id, {
      assigned_user_id: session.agentId,
      assigned_user_name: session.displayName,
      chat_status:
        existing.chat_status === "missed" ? "needs_reply" : existing.chat_status,
    });
    return NextResponse.json({
      chat,
      demoMode: true,
      notice: "Assigned to you (local only).",
    });
  }

  if (body.body) {
    const text = fillCanned(String(body.body), session.displayName);
    try {
      const chat = postChatMessage(existing.id, text, {
        author: session.displayName,
        internal: Boolean(body.internal),
      });
      return NextResponse.json({
        chat,
        demoMode: true,
        notice: "Demo mode — message stored locally only.",
      });
    } catch (e) {
      return NextResponse.json(
        { error: e instanceof Error ? e.message : "Send failed" },
        { status: 400 }
      );
    }
  }

  const patch = body as ChatPatch;
  const chat = patchChat(existing.id, patch);
  return NextResponse.json({
    chat,
    demoMode: true,
    notice: "Demo mode — saved locally only.",
  });
}

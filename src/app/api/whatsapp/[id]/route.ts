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
import type { ChatPatch, FeedbackRating } from "@/lib/types";
import {
  closeChatConsole,
  reopenChat,
  sendApologyAndReopen,
  takeOverBot,
  transferChat,
  setManagerFeedback,
  tagRequiredToClose,
} from "@/lib/console";
import { isManager } from "@/lib/roles";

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
      tag_required: tagRequiredToClose(chat),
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

  try {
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
        return NextResponse.json(
          { error: "Template not found" },
          { status: 404 }
        );
      }
      let text = tpl.body.replace(/\{\{1\}\}/g, existing.display_name);
      text = fillCanned(text, {
        agentName: session.displayName,
        customerName: existing.display_name,
        ticketNumber: existing.ticket_id || "",
      });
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
      const result = closeChatConsole(existing.id, session, {
        forceTags: Array.isArray(body.tags) ? body.tags : undefined,
      });
      return NextResponse.json({
        chat: result.chat,
        blocked: result.blocked || false,
        demoMode: true,
        notice: result.notice,
      });
    }

    if (body.action === "reopen") {
      const mode = body.mode === "template" ? "template" : "message";
      const chat = reopenChat(
        existing.id,
        session,
        mode,
        body.body ? String(body.body) : undefined,
        body.template_id ? Number(body.template_id) : undefined
      );
      return NextResponse.json({
        chat,
        demoMode: true,
        notice:
          mode === "template"
            ? "Reopened with template (demo)."
            : "Chat reopened (demo).",
      });
    }

    if (body.action === "apology") {
      const chat = sendApologyAndReopen(existing.id, session);
      return NextResponse.json({
        chat,
        demoMode: true,
        notice: "Apology / callback template sent — chat reopened (demo).",
      });
    }

    if (body.action === "take_over") {
      const chat = takeOverBot(existing.id, session);
      return NextResponse.json({
        chat,
        demoMode: true,
        notice: "Took over from bot (demo).",
      });
    }

    if (body.action === "transfer") {
      const toUserId = Number(body.to_user_id);
      if (!toUserId) {
        return NextResponse.json(
          { error: "Select an agent to transfer to." },
          { status: 400 }
        );
      }
      const chat = transferChat(
        existing.id,
        toUserId,
        session,
        body.note ? String(body.note) : undefined
      );
      return NextResponse.json({
        chat,
        demoMode: true,
        notice: "Chat transferred (demo).",
      });
    }

    if (body.action === "manager_feedback") {
      if (!isManager(session)) {
        return NextResponse.json({ error: "Managers only" }, { status: 403 });
      }
      const rating = String(body.rating || "") as FeedbackRating;
      if (!["great", "okay", "not_good"].includes(rating)) {
        return NextResponse.json({ error: "Invalid rating" }, { status: 400 });
      }
      const chat = setManagerFeedback(
        existing.id,
        session,
        rating,
        String(body.notes || "")
      );
      return NextResponse.json({
        chat,
        demoMode: true,
        notice: "Manager feedback saved (demo).",
      });
    }

    if (body.action === "assign_me") {
      const chat = patchChat(existing.id, {
        assigned_user_id: session.agentId,
        assigned_user_name: session.displayName,
        console_tab: "open",
        queued_at: false,
        chat_status:
          existing.chat_status === "missed" || existing.chat_status === "closed"
            ? "needs_reply"
            : existing.chat_status,
        is_closed: false,
        ws_missed_chat: false,
      });
      postChatMessage(
        existing.id,
        `Assigned to ${session.displayName}.`,
        { author: "System", internal: true, from: "system" }
      );
      return NextResponse.json({
        chat: getChat(existing.id) || chat,
        demoMode: true,
        notice: "Assigned to you (local only).",
      });
    }

    if (body.body || (body.attachments || []).length) {
      if (
        !body.internal &&
        existing.window_status === "expired"
      ) {
        return NextResponse.json(
          {
            error:
              "24-hour window closed — send a template to message the customer.",
          },
          { status: 400 }
        );
      }
      let text = fillCanned(String(body.body || ""), {
        agentName: session.displayName,
        customerName: existing.display_name,
        ticketNumber: existing.ticket_id || "",
      });
      if ((body.attachments || []).length && !text.trim()) {
        text = `Attached: ${(body.attachments as { name: string }[])
          .map((a) => a.name)
          .join(", ")}`;
      }
      const chat = postChatMessage(existing.id, text, {
        author: session.displayName,
        internal: Boolean(body.internal),
        attachments: Array.isArray(body.attachments) ? body.attachments : [],
      });
      return NextResponse.json({
        chat,
        demoMode: true,
        notice: "Demo mode — message stored locally only.",
      });
    }

    const patch = body as ChatPatch;
    // Managers transferring via assignee dropdown
    if (
      patch.assigned_user_id &&
      patch.assigned_user_id !== existing.assigned_user_id
    ) {
      const chat = transferChat(
        existing.id,
        Number(patch.assigned_user_id),
        session
      );
      return NextResponse.json({
        chat,
        demoMode: true,
        notice: "Chat transferred (demo).",
      });
    }
    const chat = patchChat(existing.id, patch);
    return NextResponse.json({
      chat,
      demoMode: true,
      notice: "Demo mode — saved locally only.",
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Request failed" },
      { status: 400 }
    );
  }
}

import type {
  AgentAvailability,
  ConsoleConfig,
  FeedbackRating,
  SessionUser,
  WhatsAppChat,
} from "./types";
import { isManager } from "./roles";
import {
  getAgentAvailability,
  getConsoleConfig as storeConsoleConfig,
  getChat,
  getMeta,
  listChats,
  patchChat,
  postChatMessage,
  createTicket,
  linkChatToTicket,
  setAgentAvailability,
} from "./store";
import { consoleTabOf, isUnassigned } from "./console-tab";

export { consoleTabOf, isUnassigned };

export function getConsoleConfig(): ConsoleConfig {
  return storeConsoleConfig();
}

export function openLoadForAgent(agentId: number): number {
  return listChats().filter(
    (c) => consoleTabOf(c) === "open" && c.assigned_user_id === agentId
  ).length;
}

export function tagRequiredToClose(c: WhatsAppChat): boolean {
  if (c.ws_tag_exempt) return false;
  const since = getConsoleConfig().tag_required_since;
  const started = c.started || c.last_message_at;
  if (!started) return (c.tags || []).length === 0;
  try {
    const a = new Date(
      started.includes("T") ? started : started.replace(" ", "T") + "Z"
    );
    const b = new Date(
      since.includes("T") ? since : since.replace(" ", "T") + "Z"
    );
    if (a < b) return false;
  } catch {
    /* ignore */
  }
  return (c.tags || []).length === 0;
}

function nowStamp() {
  return new Date().toISOString().replace("T", " ").slice(0, 19);
}

function firstName(name: string) {
  return (name || "").split(/\s+/)[0] || name;
}

export function refreshAvailabilityLoads() {
  const cap = getConsoleConfig().max_open_chats;
  const list = getAgentAvailability().map((a) => ({
    ...a,
    open_chats: openLoadForAgent(a.user_id),
    max_open_chats: cap,
  }));
  setAgentAvailability(list);
}

export function setAvailability(
  userId: number,
  isActive: boolean,
  actor: SessionUser
): { availability: AgentAvailability[]; pulled: number; notice: string } {
  if (!isManager(actor) && actor.agentId !== userId) {
    throw new Error("You can only change your own availability.");
  }
  const list = [...getAgentAvailability()];
  const idx = list.findIndex((a) => a.user_id === userId);
  if (idx < 0) {
    list.push({
      user_id: userId,
      name: actor.displayName,
      first_name: actor.displayName.split(/\s+/)[0] || actor.displayName,
      role: isManager(actor) ? "manager" : "agent",
      is_active: isActive,
      open_chats: openLoadForAgent(userId),
      max_open_chats: getConsoleConfig().max_open_chats,
    });
  } else {
    list[idx] = { ...list[idx], is_active: isActive };
  }
  setAgentAvailability(list);

  let pulled = 0;
  let notice = isActive ? "You are Active." : "You are Away.";
  if (isActive && actor.agentId === userId) {
    const result = pullQueuedChats(actor);
    pulled = result.pulled;
    if (pulled)
      notice = `Active — pulled ${pulled} queued chat${pulled === 1 ? "" : "s"}.`;
  } else {
    refreshAvailabilityLoads();
  }
  return { availability: getAgentAvailability(), pulled, notice };
}

export function pullQueuedChats(session: SessionUser): {
  pulled: number;
  chatIds: number[];
} {
  const cap = getConsoleConfig().max_open_chats;
  const load = openLoadForAgent(session.agentId);
  const slots = Math.max(0, cap - load);
  if (slots <= 0) return { pulled: 0, chatIds: [] };

  const agent = getAgentAvailability().find(
    (a) => a.user_id === session.agentId
  );
  const name = agent?.name || session.displayName;

  const queued = listChats()
    .filter((c) => isUnassigned(c))
    .filter((c) => !c.ws_avoid_user_id || c.ws_avoid_user_id !== session.agentId)
    .sort((a, b) => {
      const qa = a.queued_at || a.last_message_at;
      const qb = b.queued_at || b.last_message_at;
      return new Date(qa).getTime() - new Date(qb).getTime();
    })
    .slice(0, slots);

  for (const c of queued) {
    patchChat(c.id, {
      assigned_user_id: session.agentId,
      assigned_user_name: name,
      queued_at: false,
      console_tab: "open",
      chat_status:
        c.chat_status === "missed" || c.needs_reply
          ? "needs_reply"
          : c.chat_status === "closed"
            ? "needs_reply"
            : c.chat_status,
      is_closed: false,
      ws_missed_chat: false,
    });
    postChatMessage(c.id, `Assigned to ${firstName(name)} from queue (demo).`, {
      author: "System",
      internal: true,
      from: "system",
    });
  }
  refreshAvailabilityLoads();
  return { pulled: queued.length, chatIds: queued.map((c) => c.id) };
}

export function pickLeastLoadedAssignee(
  avoidUserId?: number | false
): AgentAvailability | null {
  const cap = getConsoleConfig().max_open_chats;
  const active = getAgentAvailability()
    .filter((a) => a.is_active && a.role !== "bot")
    .map((a) => ({ ...a, open_chats: openLoadForAgent(a.user_id) }))
    .filter(
      (a) =>
        a.open_chats < cap &&
        (!avoidUserId || a.user_id !== Number(avoidUserId))
    )
    .sort((a, b) => a.open_chats - b.open_chats || a.user_id - b.user_id);
  return active[0] || null;
}

/** Simulate auto-assign for a new/unassigned chat (demo). */
export function autoAssignChat(chatId: number): WhatsAppChat | null {
  const chat = getChat(chatId);
  if (!chat || chat.assigned_user_id) return chat;
  const pick = pickLeastLoadedAssignee(chat.ws_avoid_user_id || false);
  if (!pick) {
    patchChat(chatId, {
      queued_at: chat.queued_at || nowStamp(),
      console_tab: "open",
    });
    return getChat(chatId);
  }
  patchChat(chatId, {
    assigned_user_id: pick.user_id,
    assigned_user_name: pick.name,
    queued_at: false,
    console_tab: "open",
    session_state: "routed",
  });
  postChatMessage(
    chatId,
    `Auto-assigned to ${firstName(pick.name)} (least load).`,
    { author: "System", internal: true, from: "system" }
  );
  refreshAvailabilityLoads();
  return getChat(chatId);
}

export function transferChat(
  chatId: number,
  toUserId: number,
  actor: SessionUser,
  note?: string
): WhatsAppChat {
  const chat = getChat(chatId);
  if (!chat) throw new Error("Chat not found");
  if (!isManager(actor) && chat.assigned_user_id !== actor.agentId) {
    throw new Error("Only managers can transfer others' chats.");
  }
  const to = getAgentAvailability().find((a) => a.user_id === toUserId);
  if (!to) throw new Error("Target agent not found");
  if (chat.assigned_user_id === toUserId) return chat;

  const fromName =
    (typeof chat.assigned_user_name === "string" && chat.assigned_user_name) ||
    "Unassigned";
  const avoid =
    typeof chat.assigned_user_id === "number" ? chat.assigned_user_id : false;

  patchChat(chatId, {
    assigned_user_id: toUserId,
    assigned_user_name: to.name,
    ws_avoid_user_id: avoid || false,
    console_tab: "open",
    is_closed: false,
    ws_missed_chat: false,
    queued_at: false,
  });
  postChatMessage(
    chatId,
    `Transferred from ${firstName(fromName)} to ${firstName(to.name)}.`,
    { author: actor.displayName, internal: true, from: "system" }
  );
  if (note?.trim()) {
    postChatMessage(chatId, note.trim(), {
      author: actor.displayName,
      internal: true,
      from: "system",
    });
  }
  refreshAvailabilityLoads();
  return getChat(chatId)!;
}

export function closeChatConsole(
  chatId: number,
  actor: SessionUser,
  opts: { forceTags?: string[] } = {}
): { chat: WhatsAppChat; notice: string; blocked?: boolean } {
  let chat = getChat(chatId);
  if (!chat) throw new Error("Chat not found");
  if (!isManager(actor) && chat.assigned_user_id !== actor.agentId) {
    throw new Error("You can only close chats assigned to you.");
  }

  if (opts.forceTags?.length) {
    patchChat(chatId, {
      tags: [...new Set([...(chat.tags || []), ...opts.forceTags])],
    });
    chat = getChat(chatId)!;
  }

  if (tagRequiredToClose(chat)) {
    return {
      chat,
      blocked: true,
      notice: "Select at least 1 tag to close this chat.",
    };
  }

  const handledId =
    (typeof chat.assigned_user_id === "number" && chat.assigned_user_id) ||
    actor.agentId;
  const handledName =
    (typeof chat.assigned_user_name === "string" && chat.assigned_user_name) ||
    actor.displayName;

  patchChat(chatId, {
    is_closed: true,
    chat_status: "closed",
    console_tab: "closed",
    closed_at: nowStamp(),
    handled_by_id: handledId,
    handled_by_name: handledName,
    assigned_user_id: false,
    assigned_user_name: false,
    needs_reply: false,
  });

  postChatMessage(
    chatId,
    "Feedback template sent (demo): How was your experience with WaterScience support? Great / Okay / Not good",
    { author: "System", internal: false, from: "bot", template: true }
  );

  if (!chat.ticket_id) {
    const ticket = createTicket({
      partner_name: chat.customer_name,
      clean_subject: `WhatsApp: ${chat.display_name} (${chat.masked_phone})`,
      description: chat.messages
        .slice(-12)
        .map((m) => `${m.from}: ${m.body}`)
        .join("\n"),
      channel: "whatsapp",
      stage_name: "Closed",
      user_id: handledId,
      user_name: handledName,
      linked_chat_ids: [chat.id],
      customer_key: chat.customer_key,
      ws_whatsapp_channel_id: chat.channel_id,
      tags: chat.tags,
    });
    linkChatToTicket(chat.id, ticket.id);
  }

  refreshAvailabilityLoads();
  return {
    chat: getChat(chatId)!,
    notice: "Chat closed — CSAT template sent and ticket updated (demo).",
  };
}

export function reopenChat(
  chatId: number,
  actor: SessionUser,
  mode: "message" | "template",
  body?: string,
  templateId?: number
): WhatsAppChat {
  const chat = getChat(chatId);
  if (!chat) throw new Error("Chat not found");

  patchChat(chatId, {
    is_closed: false,
    ws_missed_chat: false,
    console_tab: "open",
    chat_status: "needs_reply",
    assigned_user_id: actor.agentId,
    assigned_user_name:
      getAgentAvailability().find((a) => a.user_id === actor.agentId)?.name ||
      actor.displayName,
    closed_at: false,
  });

  if (mode === "template" && templateId) {
    const tpl = getMeta().wa_templates.find((t) => t.id === templateId);
    if (tpl) {
      const text = tpl.body.replace(/\{\{1\}\}/g, chat.display_name);
      postChatMessage(chatId, text, {
        author: actor.displayName,
        from: "agent",
        template: true,
      });
      patchChat(chatId, { window_status: "active" });
    }
  } else if (mode === "message" && body) {
    postChatMessage(chatId, body, {
      author: actor.displayName,
      from: "agent",
      allowExpired: true,
    });
    patchChat(chatId, { window_status: "active" });
  } else {
    postChatMessage(chatId, "Chat reopened.", {
      author: actor.displayName,
      internal: true,
      from: "system",
    });
  }
  refreshAvailabilityLoads();
  return getChat(chatId)!;
}

export function sendApologyAndReopen(
  chatId: number,
  actor: SessionUser
): WhatsAppChat {
  const tpls = getMeta().wa_templates;
  const apology =
    tpls.find((t) => /157637|apolog/i.test(t.name + (t.body || ""))) ||
    tpls[0];
  return reopenChat(chatId, actor, "template", undefined, apology?.id);
}

export function takeOverBot(chatId: number, actor: SessionUser): WhatsAppChat {
  const chat = getChat(chatId);
  if (!chat) throw new Error("Chat not found");
  const name =
    getAgentAvailability().find((a) => a.user_id === actor.agentId)?.name ||
    actor.displayName;
  patchChat(chatId, {
    session_state: "routed",
    console_tab: "open",
    chat_status: "needs_reply",
    assigned_user_id: actor.agentId,
    assigned_user_name: name,
    is_closed: false,
    queued_at: false,
  });
  postChatMessage(chatId, `Bot handed over to ${firstName(name)}.`, {
    author: "System",
    internal: true,
    from: "system",
  });
  refreshAvailabilityLoads();
  return getChat(chatId)!;
}

export function setManagerFeedback(
  chatId: number,
  actor: SessionUser,
  rating: FeedbackRating,
  notes: string
): WhatsAppChat {
  if (!isManager(actor)) throw new Error("Managers only.");
  patchChat(chatId, {
    ws_manager_feedback_rating: rating,
    ws_manager_feedback_notes: notes || "",
  });
  postChatMessage(
    chatId,
    `Manager feedback: ${rating}${notes ? ` — ${notes}` : ""}`,
    { author: actor.displayName, internal: true, from: "system" }
  );
  return getChat(chatId)!;
}

export function agentsBoard(session: SessionUser) {
  const cap = getConsoleConfig().max_open_chats;
  const rows = getAgentAvailability().map((a) => {
    const open = openLoadForAgent(a.user_id);
    return {
      ...a,
      open_chats: open,
      max_open_chats: cap,
      over_cap: open > cap,
      label: `${a.first_name} ${open}/${cap}`,
    };
  });
  return {
    agents: rows,
    config: getConsoleConfig(),
    unassigned: listChats().filter(isUnassigned).length,
    csat: getConsoleConfig().csat_totals,
    canManage: isManager(session),
    myAvailability:
      getAgentAvailability().find((a) => a.user_id === session.agentId) || null,
  };
}

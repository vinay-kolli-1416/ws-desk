import type { WhatsAppChat } from "./types";

/** Derive console tab for a session (mutually exclusive). */
export function consoleTabOf(c: WhatsAppChat): string {
  if (c.console_tab) return String(c.console_tab);
  if (c.ws_missed_chat || c.chat_status === "missed") return "missed";
  const state = (c.session_state || "").toLowerCase();
  const isBot =
    !c.is_closed &&
    (c.chat_status === "bot_handling" || state === "new" || state === "ai_chat");
  if (isBot) {
    // Shared Queue (10 slots) was full when this chat tried to escalate —
    // stays with the bot, shown in "Bot Handoff" instead of "Bot", until a
    // Queue slot frees up (matches real prod's ws_bot_on_queue_full_idle).
    if (c.ws_bot_on_queue_full_idle) return "bot_handoff";
    return "bot";
  }
  if (c.is_closed || c.chat_status === "closed") return "closed";
  return "open";
}

export function isUnassigned(c: WhatsAppChat): boolean {
  return consoleTabOf(c) === "open" && !c.assigned_user_id;
}

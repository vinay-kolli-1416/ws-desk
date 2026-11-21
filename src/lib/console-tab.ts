import type { WhatsAppChat } from "./types";

/** Derive console tab for a session (mutually exclusive). */
export function consoleTabOf(c: WhatsAppChat): string {
  if (c.console_tab) return String(c.console_tab);
  if (c.ws_missed_chat || c.chat_status === "missed") return "missed";
  const state = (c.session_state || "").toLowerCase();
  if (
    !c.is_closed &&
    (c.chat_status === "bot_handling" ||
      state === "new" ||
      state === "ai_chat")
  )
    return "bot";
  if (c.is_closed || c.chat_status === "closed") return "closed";
  return "open";
}

export function isUnassigned(c: WhatsAppChat): boolean {
  return consoleTabOf(c) === "open" && !c.assigned_user_id;
}

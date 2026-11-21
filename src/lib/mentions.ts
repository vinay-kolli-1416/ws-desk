import type { MetaUser } from "./types";
import { AGENT_ROSTER, LEAD_ACCOUNT, MANAGER_ACCOUNT } from "./users";

/** Resolve @mentions in note text to Odoo user ids. */
export function extractMentionedUserIds(
  text: string,
  users: MetaUser[] = []
): number[] {
  const tokens = text.match(/@([A-Za-z][A-Za-z0-9._-]*)/g) || [];
  if (!tokens.length) return [];

  const directory: { id: number; aliases: string[] }[] = [];

  for (const u of users) {
    if (!u?.id) continue;
    const aliases = [
      u.first_name,
      u.name,
      ...(u.name || "").split(/\s+/),
    ]
      .filter(Boolean)
      .map((s) => String(s).toLowerCase().replace(/[^a-z0-9._-]/g, ""));
    directory.push({ id: u.id, aliases: [...new Set(aliases)] });
  }

  // Demo accounts (usernames + display names)
  for (const a of [...AGENT_ROSTER, LEAD_ACCOUNT, MANAGER_ACCOUNT]) {
    const aliases = [
      a.username,
      a.displayName,
      ...a.displayName.split(/\s+/),
    ].map((s) => s.toLowerCase().replace(/[^a-z0-9._-]/g, ""));
    const existing = directory.find((d) => d.id === a.agentId);
    if (existing) {
      existing.aliases = [...new Set([...existing.aliases, ...aliases])];
    } else {
      directory.push({ id: a.agentId, aliases: [...new Set(aliases)] });
    }
  }

  const found = new Set<number>();
  for (const raw of tokens) {
    const key = raw.slice(1).toLowerCase();
    for (const entry of directory) {
      if (entry.aliases.some((a) => a === key || a.startsWith(key))) {
        found.add(entry.id);
      }
    }
  }
  return [...found];
}

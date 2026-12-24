import fs from "fs";
import path from "path";
import type { SessionUser, UserRole } from "./types";
import { isLead, isManager, roleLabel } from "./roles";

export type { UserRole };
export { isLead, isManager, roleLabel };

export interface DemoAccount {
  username: string;
  password: string;
  displayName: string;
  role: UserRole;
  agentId: number;
}

/** Customer Care agents from the real snapshot (first names). */
export const AGENT_ROSTER: Omit<DemoAccount, "password">[] = [
  { username: "satya", displayName: "Satya", role: "agent", agentId: 166 },
  { username: "sairam", displayName: "Sairam", role: "agent", agentId: 773 },
  { username: "pavithra", displayName: "Pavithra", role: "agent", agentId: 1067 },
  { username: "john", displayName: "John", role: "agent", agentId: 157 },
  { username: "koushik", displayName: "Koushik", role: "agent", agentId: 1056 },
];

export const LEAD_ACCOUNT: Omit<DemoAccount, "password"> = {
  username: "helpdesk",
  displayName: "Team Lead",
  role: "lead",
  agentId: 2, // Administrator — console manager_user_ids
};

export const MANAGER_ACCOUNT: Omit<DemoAccount, "password"> = {
  username: "prasad",
  displayName: "Prasad",
  role: "manager",
  agentId: 127,
};

function secretsPath() {
  return path.join(process.cwd(), ".secrets", "demo-accounts.env");
}

function parseEnvFile(contents: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of contents.split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i < 0) continue;
    out[t.slice(0, i)] = t.slice(i + 1);
  }
  return out;
}

/** Load passwords from .secrets/demo-accounts.env (generated at setup). */
export function loadDemoAccounts(): DemoAccount[] {
  const file = secretsPath();
  let passwords: Record<string, string> = {};
  try {
    passwords = parseEnvFile(fs.readFileSync(file, "utf8"));
  } catch {
    passwords = {
      helpdesk: process.env.HELPDESK_PASSWORD || "",
    };
  }

  const lead: DemoAccount = {
    ...LEAD_ACCOUNT,
    password:
      passwords.helpdesk ||
      passwords.HELPDESK_PASSWORD ||
      process.env.HELPDESK_PASSWORD ||
      "",
  };

  // Hosted deploys (e.g. Vercel) have no .secrets/ file — fall back to a
  // per-account env var (DEMO_PASSWORD_<USERNAME>) set in the deploy
  // environment instead.
  const envPassword = (username: string) =>
    process.env[`DEMO_PASSWORD_${username.toUpperCase()}`] || "";

  const manager: DemoAccount = {
    ...MANAGER_ACCOUNT,
    password: passwords.prasad || envPassword("prasad"),
  };

  const agents: DemoAccount[] = AGENT_ROSTER.map((a) => ({
    ...a,
    password: passwords[a.username] || envPassword(a.username),
  }));

  return [lead, manager, ...agents];
}

export function authenticate(
  username: string,
  password: string
): SessionUser | null {
  const u = username.trim().toLowerCase();
  const account = loadDemoAccounts().find((a) => a.username === u);
  if (!account || !password || account.password !== password) return null;
  return {
    username: account.username,
    displayName: account.displayName,
    agentId: account.agentId,
    role: account.role,
  };
}

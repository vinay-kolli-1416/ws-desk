import type { SessionUser, UserRole } from "./types";

export type { UserRole };

export function roleLabel(role: UserRole): string {
  return role === "lead" ? "Team Lead" : "CSA · Bengaluru";
}

export function isLead(user: SessionUser | null | undefined): boolean {
  return user?.role === "lead";
}

import type { SessionUser, UserRole } from "./types";

export type { UserRole };

export function roleLabel(role: UserRole): string {
  if (role === "lead" || role === "manager") return "Manager";
  return "CSA · Bengaluru";
}

export function isLead(user: SessionUser | null | undefined): boolean {
  return user?.role === "lead" || user?.role === "manager";
}

/** Console manager: lead/helpdesk, prasad, or manager role / manager_user_ids. */
export function isManager(user: SessionUser | null | undefined): boolean {
  if (!user) return false;
  if (user.role === "lead" || user.role === "manager") return true;
  if (user.username === "helpdesk" || user.username === "prasad") return true;
  return false;
}

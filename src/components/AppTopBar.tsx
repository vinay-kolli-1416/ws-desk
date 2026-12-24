"use client";

import { AvailabilityToggle } from "./AvailabilityToggle";
import { roleLabel, type UserRole } from "@/lib/roles";
import { cn } from "@/lib/utils";

export function AppTopBar({
  displayName,
  role,
}: {
  displayName: string;
  role: UserRole;
}) {
  const initials = (displayName || "?").slice(0, 1).toUpperCase();
  return (
    <header
      className="flex h-[52px] shrink-0 items-center justify-between gap-3 border-b border-slate-100 bg-white px-4 shadow-[0_1px_2px_rgba(15,28,46,0.04)]"
      data-testid="app-topbar"
    >
      <div className="min-w-0">
        <p className="truncate text-[13px] font-medium text-[#0f1c2e]">
          WaterScience Helpdesk
        </p>
        <p className="truncate text-[11px] text-slate-400">Demo · local only</p>
      </div>
      <div className="flex items-center gap-3">
        <AvailabilityToggle compact />
        <div
          className="flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 py-1 pl-1 pr-3"
          data-testid="user-avatar"
        >
          <span
            className={cn(
              "flex h-7 w-7 items-center justify-center rounded-full bg-[#004E91] text-[12px] font-semibold text-white"
            )}
          >
            {initials}
          </span>
          <div className="hidden min-w-0 sm:block">
            <p className="truncate text-[12px] font-medium text-[#0f1c2e]">
              {displayName}
            </p>
            <p className="truncate text-[10px] text-slate-400">
              {roleLabel(role)}
            </p>
          </div>
        </div>
      </div>
    </header>
  );
}

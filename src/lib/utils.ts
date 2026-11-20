import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { differenceInMinutes, formatDistanceToNowStrict, format } from "date-fns";
import type { Priority, Ticket } from "./types";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function priorityLabel(p: Priority): string {
  return ["Low", "Normal", "High", "Urgent"][p] ?? "Normal";
}

export function slaInfo(deadline?: string, failed?: boolean) {
  if (!deadline) return { label: "No SLA", tone: "muted" as const, breached: false };
  const mins = differenceInMinutes(new Date(deadline), new Date());
  if (failed || mins < 0) {
    return {
      label: `Breached ${formatDistanceToNowStrict(new Date(deadline))} ago`,
      tone: "danger" as const,
      breached: true,
    };
  }
  if (mins < 60 * 4) {
    return {
      label: `Due in ${formatDistanceToNowStrict(new Date(deadline))}`,
      tone: "warn" as const,
      breached: false,
    };
  }
  return {
    label: `Due ${format(new Date(deadline), "dd MMM HH:mm")}`,
    tone: "ok" as const,
    breached: false,
  };
}

export function relativeTime(iso: string) {
  try {
    return formatDistanceToNowStrict(new Date(iso), { addSuffix: true });
  } catch {
    return iso;
  }
}

export function isOpenTicket(t: Ticket) {
  if (t.closed) return false;
  const closed = new Set([
    "Solved",
    "Closed",
    "Cancelled",
    "Converted",
    "Done",
    "Merged",
    "Unqualify",
    "Enrolled",
  ]);
  return !closed.has(t.stage);
}

export function previewText(body: string, n = 90) {
  const clean = body.replace(/\s+/g, " ").trim();
  return clean.length > n ? clean.slice(0, n - 1) + "…" : clean;
}

/** Format minute counts as readable duration, e.g. 973 → "16h 13m". */
export function formatDurationMins(mins: number): string {
  const total = Math.max(0, Math.round(mins));
  if (total < 60) return `${total}m`;
  const days = Math.floor(total / (60 * 24));
  const hours = Math.floor((total % (60 * 24)) / 60);
  const minutes = total % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0 && days === 0) parts.push(`${minutes}m`);
  else if (minutes > 0 && hours === 0) parts.push(`${minutes}m`);
  return parts.join(" ") || "0m";
}

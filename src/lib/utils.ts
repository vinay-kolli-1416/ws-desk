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

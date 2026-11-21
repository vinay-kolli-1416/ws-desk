import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import {
  differenceInMinutes,
  formatDistanceToNowStrict,
  format,
  parseISO,
} from "date-fns";
import type { Priority, Ticket } from "./types";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function priorityLabel(p: Priority | number): string {
  return ["Low", "Medium", "High", "Urgent"][p] ?? "Low";
}

export function formatIst(iso?: string | null) {
  if (!iso) return "—";
  try {
    const d = parseISO(iso.includes("T") ? iso : iso.replace(" ", "T") + "Z");
    return format(d, "dd MMM HH:mm") + " IST";
  } catch {
    return iso;
  }
}

export function relativeTime(iso: string) {
  try {
    const d = parseISO(iso.includes("T") ? iso : iso.replace(" ", "T") + "Z");
    return formatDistanceToNowStrict(d, { addSuffix: true });
  } catch {
    return iso;
  }
}

export function slaInfo(deadline?: string, failed?: boolean) {
  if (!deadline && !failed)
    return { label: "No SLA", tone: "muted" as const, breached: false };
  if (failed || (deadline && differenceInMinutes(new Date(deadline.includes("T") ? deadline : deadline.replace(" ", "T") + "Z"), new Date()) < 0)) {
    return {
      label: deadline
        ? `Breached ${formatDistanceToNowStrict(new Date(deadline.includes("T") ? deadline : deadline.replace(" ", "T") + "Z"))} ago`
        : "Breached",
      tone: "danger" as const,
      breached: true,
    };
  }
  if (!deadline) return { label: "Ongoing", tone: "ok" as const, breached: false };
  const end = new Date(deadline.includes("T") ? deadline : deadline.replace(" ", "T") + "Z");
  const mins = differenceInMinutes(end, new Date());
  if (mins < 60 * 4) {
    return {
      label: `Due in ${formatDistanceToNowStrict(end)}`,
      tone: "warn" as const,
      breached: false,
    };
  }
  return {
    label: `Due ${format(end, "dd MMM HH:mm")}`,
    tone: "ok" as const,
    breached: false,
  };
}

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

export function formatDurationHours(hours: number | false | null | undefined): string {
  if (hours === false || hours == null || Number.isNaN(Number(hours))) return "—";
  return formatDurationMins(Number(hours) * 60);
}

export function isOpenTicket(t: Ticket) {
  return !t.stage_fold;
}

export function previewText(body: string, n = 90) {
  const clean = (body || "").replace(/\s+/g, " ").trim();
  return clean.length > n ? clean.slice(0, n - 1) + "…" : clean;
}

export function deliveryTicks(state?: string) {
  if (!state) return "";
  if (state === "read") return "✓✓";
  if (state === "delivered") return "✓✓";
  if (state === "sent") return "✓";
  if (state === "error" || state === "bounced" || state === "failed") return "!";
  return "";
}

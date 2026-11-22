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

export function avatarInitial(name?: string) {
  const s = String(name || "").trim();
  return s ? s[0].toUpperCase() : "?";
}

/** Format a timestamp in Asia/Kolkata (IST). Accepts Odoo IST offsets. */
export function formatIst(iso?: string | null) {
  if (!iso) return "—";
  try {
    const raw = iso.includes("T") ? iso : iso.replace(" ", "T");
    const withTz = /[zZ]|[+-]\d{2}:?\d{2}$/.test(raw) ? raw : `${raw}+05:30`;
    const d = parseISO(withTz);
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(d);
    const get = (t: string) => parts.find((p) => p.type === t)?.value || "";
    return `${get("day")} ${get("month")} ${get("hour")}:${get("minute")} IST`;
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

/** Odoo-console style: now, 1m, 6m, 2h, 3d */
export function consoleRelativeTime(iso: string) {
  try {
    const d = parseISO(iso.includes("T") ? iso : iso.replace(" ", "T") + "Z");
    const secs = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
    if (secs < 45) return "now";
    const mins = Math.floor(secs / 60);
    if (mins < 60) return `${mins}m`;
    const hours = Math.floor(mins / 60);
    if (hours < 48) return `${hours}h`;
    const days = Math.floor(hours / 24);
    if (days < 14) return `${days}d`;
    return formatDistanceToNowStrict(d, { addSuffix: false });
  } catch {
    return iso;
  }
}

export function avatarColor(seed: string) {
  const palette = [
    { bg: "bg-[#E8F1FB]", fg: "text-[#004E91]" },
    { bg: "bg-[#E8F7EF]", fg: "text-[#1B7A4E]" },
    { bg: "bg-[#FDF0E8]", fg: "text-[#C45C26]" },
    { bg: "bg-[#F3EAF8]", fg: "text-[#7A3FA0]" },
    { bg: "bg-[#FDECEE]", fg: "text-[#C0394A]" },
    { bg: "bg-[#EEF3F8]", fg: "text-[#3D5A73]" },
  ];
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return palette[h % palette.length];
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

/**
 * Split an email body into visible content vs quoted reply / signature.
 * Looks for classic "On … wrote:", forwarded headers, and `>` quote blocks.
 */
export function splitEmailBody(body: string): { main: string; quoted: string } {
  const text = String(body || "")
    .replace(/\r\n/g, "\n")
    // Collapse HTML-to-text export noise: runs of 3+ blank lines down to one.
    .replace(/\n[ \t]*(?:\n[ \t]*){2,}/g, "\n\n");
  if (!text.trim()) return { main: "", quoted: "" };

  const patterns = [
    // "On <date>, <name> wrote:" — tolerate it being wrapped across lines
    // (common when the original HTML laid the date/name out in table cells).
    /\n\s*On[ \t]*\n?[\s\S]{3,200}?\bwrote:[ \t]*\n/i,
    /\nOn .{10,120} wrote:\s*\n/i,
    /\n-{2,}\s*Forwarded message\s*-{2,}/i,
    /\nFrom:\s+.+\nSent:\s+/i,
    /\n_{5,}\n/,
    /\nBest Regards,\nTeam WaterScience\./i,
  ];

  let cut = -1;
  for (const re of patterns) {
    const m = text.match(re);
    if (m && m.index != null) {
      // Keep "Best Regards" in main for agent emails — only cut after first reply marker
      if (/Best Regards/i.test(m[0]) && !/wrote:|Forwarded|From:/i.test(text.slice(0, m.index))) {
        continue;
      }
      if (cut < 0 || m.index < cut) cut = m.index;
    }
  }

  // Leading quote-block: keep first non-quoted paragraph as main
  if (cut < 0) {
    const lines = text.split("\n");
    const firstQuote = lines.findIndex((l) => /^>/.test(l.trim()));
    if (firstQuote > 2) {
      cut = lines.slice(0, firstQuote).join("\n").length;
    }
  }

  if (cut > 40 && cut < text.length - 20) {
    return {
      main: text.slice(0, cut).trim(),
      quoted: text.slice(cut).trim(),
    };
  }
  return { main: text.trim(), quoted: "" };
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

/** Mask phones, emails, and long digit runs that may leak PII in UI previews. */
export function maskPii(text: string): string {
  if (!text) return "";
  let s = text;
  // Emails
  s = s.replace(
    /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,
    (m) => {
      const [user, domain] = m.split("@");
      return `${user.slice(0, 2)}XXXXX@${domain}`;
    }
  );
  // Already-partial masks like 88XXXXXX63 stay; mask raw digit runs (phones, etc.)
  s = s.replace(/\+?\d[\d\s\-()]{6,}\d/g, (m) => {
    if (/X/i.test(m)) return m;
    const digits = m.replace(/\D/g, "");
    if (digits.length < 8) return m;
    const keepStart = digits.slice(0, 2);
    const keepEnd = digits.slice(-2);
    return `${keepStart}${"X".repeat(Math.min(5, Math.max(0, digits.length - 4)))}${keepEnd}`;
  });
  return s;
}

/** True if a message line looks like a postal address / PII dump, not chat content. */
export function isAddressLike(text: string): boolean {
  const raw = (text || "").trim();
  if (!raw) return true;
  const lines = raw.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const joined = lines.join(" ");
  const lower = joined.toLowerCase();

  const addressHints =
    /\b(flat|floor|apartment|apt\.?|road|rd\.?|street|st\.?|nagar|layout|colony|sector|block|opposite|opp\.?|beside|near|pin\s*code|pincode|dist\.?|taluk|tehsil|landmark|house\s*no|h\.?\s*no)\b/i;
  const hasPin = /\b\d{6}\b/.test(joined);
  const commaHeavy = (joined.match(/,/g) || []).length >= 2;
  const multiLineAddress = lines.length >= 3 && addressHints.test(joined);

  if (multiLineAddress) return true;
  if (addressHints.test(lower) && (commaHeavy || hasPin || lines.length >= 2))
    return true;
  // "Name\nCompany\n12th Floor, …" style dumps
  if (lines.length >= 3 && commaHeavy) return true;
  return false;
}

export function previewText(body: string, n = 90) {
  const clean = maskPii((body || "").replace(/\s+/g, " ").trim());
  return clean.length > n ? clean.slice(0, n - 1) + "…" : clean;
}

/**
 * Last meaningful message for list previews: skip system/internal noise and
 * address/PII-like blobs; always return masked text.
 */
export function meaningfulPreview(
  messages: { body?: string; internal?: boolean; is_system_notice?: boolean }[],
  fallback = "",
  n = 90
): string {
  const candidates = [...messages].reverse();
  for (const m of candidates) {
    if (m.internal || m.is_system_notice) continue;
    const body = (m.body || "").trim();
    if (!body) continue;
    if (isAddressLike(body)) continue;
    // Skip ultra-short acknowledgements only when a better later (earlier in reverse) exists —
    // still allow "sure"/"ok" if nothing else
    const preview = previewText(body, n);
    if (preview) return preview;
  }
  // Fall back: first non-empty masked line that isn't address-like from fallback
  if (fallback && !isAddressLike(fallback)) return previewText(fallback, n);
  if (fallback) {
    // Address fallback → take first short line only if it looks like a name/topic
    const first = fallback.split(/\n+/).map((l) => l.trim()).find(Boolean) || "";
    if (first && first.length <= 40 && !isAddressLike(first)) {
      return previewText(first, n);
    }
    return "Message unavailable";
  }
  return "";
}

export function deliveryTicks(state?: string) {
  if (!state) return "";
  if (state === "read") return "✓✓";
  if (state === "delivered") return "✓✓";
  if (state === "sent") return "✓";
  if (state === "error" || state === "bounced" || state === "failed") return "!";
  return "";
}

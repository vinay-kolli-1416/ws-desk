/** Strip honorifics / single-letter initials and return a clean first name. */
export function cleanCustomerName(raw: string | false | null | undefined): string {
  if (!raw || typeof raw !== "string") return "Customer";
  let s = raw.trim();
  if (!s) return "Customer";

  // Collapse "Dr.Abhishek" / "Dr. Abhishek"
  s = s.replace(/\./g, " ").replace(/\s+/g, " ").trim();

  const honorifics = new Set([
    "dr",
    "mr",
    "mrs",
    "ms",
    "miss",
    "sri",
    "shri",
    "smt",
    "prof",
    "adv",
  ]);

  const parts = s.split(" ").filter(Boolean);
  while (parts.length > 1 && honorifics.has(parts[0].toLowerCase())) {
    parts.shift();
  }
  // Drop 1-letter initials ("S Chauhan" → "Chauhan")
  while (parts.length > 1 && parts[0].length === 1) {
    parts.shift();
  }

  const first = parts[0] || "Customer";
  // Avoid phone-looking or ultra-short junk as the display name
  if (/^\d+$/.test(first) || first.length < 2) {
    return parts[1] || "Customer";
  }
  return first.charAt(0).toUpperCase() + first.slice(1);
}

export function firstName(full: string | false | null | undefined): string {
  if (!full || typeof full !== "string") return "";
  return cleanCustomerName(full);
}

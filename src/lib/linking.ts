import type { LinkCandidate, Ticket, WhatsAppChat } from "./types";

function normPhone(p: string | false | null | undefined): string {
  if (!p || typeof p !== "string") return "";
  const digits = p.replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function collectRefs(text: string): Set<string> {
  const out = new Set<string>();
  if (!text) return out;
  const re =
    /(?:#?\d{5,}|OD\d+|AWB[:\s-]?\w+|\d{3}-\d{7}-\d{7}|\b\d{6,}\b)/gi;
  for (const m of text.match(re) || []) {
    out.add(m.replace(/^AWB[:\s-]*/i, "").toUpperCase());
  }
  return out;
}

function ticketPhone(t: Ticket): string {
  // Never fall back to description digits — masked demo phones are short and
  // description bodies contain order IDs that collide across customers.
  const p = normPhone(t.masked_phone);
  return p.length >= 10 ? p : "";
}

function chatPhone(c: WhatsAppChat): string {
  const p = normPhone(c.masked_phone);
  return p.length >= 10 ? p : "";
}

function reasonLabel(r: string): string {
  if (r === "channel_id" || r === "ticket_id" || r === "direct") return "Direct link";
  if (r.includes("phone") || r.includes("partner") || r === "customer_key")
    return "Same phone";
  if (r.includes("order") || r.includes("awb")) return "Order ID";
  return r;
}

/** Compute chat↔ticket links (seeded from snapshot, recomputed after demo mutations). */
export function computeChatTicketLinks(
  chat: WhatsAppChat,
  tickets: Ticket[]
): LinkCandidate[] {
  const seeded = chat.link_candidates || [];
  const byId = new Map<number, LinkCandidate>();
  for (const c of seeded) byId.set(c.ticket_id, { ...c });

  const chatPh = chatPhone(chat);
  const chatRefs = new Set<string>();
  if (chat.ws_known_order) chatRefs.add(String(chat.ws_known_order).toUpperCase());
  for (const m of chat.messages || []) {
    for (const r of collectRefs(m.body || "")) chatRefs.add(r);
  }

  for (const t of tickets) {
    const reasons: string[] = [];
    let confidence: "high" | "medium" | "low" = "low";

    // Tier 1
    if (chat.ticket_id && chat.ticket_id === t.id) {
      reasons.push("ticket_id");
      confidence = "high";
    }
    if (
      t.ws_whatsapp_channel_id &&
      Number(t.ws_whatsapp_channel_id) === Number(chat.channel_id)
    ) {
      reasons.push("channel_id");
      confidence = "high";
    }

    // Tier 2
    if (
      chat.customer_key &&
      t.customer_key &&
      chat.customer_key === t.customer_key
    ) {
      reasons.push("customer_key");
      confidence = confidence === "high" ? "high" : "high";
    }
    const tPh = ticketPhone(t);
    if (chatPh && tPh && chatPh === tPh) {
      reasons.push("customer_phone_or_partner");
      confidence = "high";
    }

    // Tier 3
    const ticketRefs = new Set<string>([
      ...t.extracted_order_ids.map((x) => String(x).toUpperCase()),
      ...t.extracted_awbs.map((x) => String(x).toUpperCase()),
      ...collectRefs(t.description || ""),
      ...collectRefs(t.name || ""),
    ]);
    const overlap = [...chatRefs].filter((r) => ticketRefs.has(r));
    if (overlap.length) {
      reasons.push("order_or_awb");
      if (confidence !== "high") confidence = "medium";
    }

    if (!reasons.length) continue;

    const existing = byId.get(t.id);
    if (existing) {
      const merged = new Set([...(existing.reasons || []), ...reasons]);
      byId.set(t.id, {
        ...existing,
        reasons: [...merged],
        confidence:
          existing.confidence === "high" || confidence === "high"
            ? "high"
            : confidence,
        stage_name: t.stage_name,
        stage_fold: t.stage_fold,
        clean_subject: t.clean_subject,
        ticket_ref: t.ticket_ref,
      });
    } else {
      byId.set(t.id, {
        ticket_id: t.id,
        ticket_ref: t.ticket_ref,
        clean_subject: t.clean_subject,
        stage_name: t.stage_name,
        stage_fold: t.stage_fold,
        reasons,
        confidence,
      });
    }
  }

  const allowed = new Set(tickets.map((t) => t.id));
  // Drop seeded candidates that aren't in the tickets we were asked about
  const list = [...byId.values()].filter((c) => allowed.has(c.ticket_id));
  const tier = (c: LinkCandidate) => {
    const r = c.reasons || [];
    if (r.some((x) => ["ticket_id", "channel_id", "direct"].includes(x))) return 1;
    if (r.some((x) => x.includes("phone") || x.includes("partner") || x === "customer_key"))
      return 2;
    return 3;
  };
  list.sort((a, b) => {
    if (a.stage_fold !== b.stage_fold) return a.stage_fold ? 1 : -1;
    const ta = tier(a);
    const tb = tier(b);
    if (ta !== tb) return ta - tb;
    return Number(b.ticket_ref) - Number(a.ticket_ref);
  });
  return list.map((c) => {
    const labeled = (c.reasons || []).map(reasonLabel);
    // Dedupe display labels (e.g. customer_key + phone → one "Same phone")
    const reasons = [...new Set(labeled)];
    return { ...c, reasons };
  });
}

export function chatsForTicket(
  ticket: Ticket,
  chats: WhatsAppChat[]
): WhatsAppChat[] {
  const linked = new Set<number>(ticket.linked_chat_ids || []);
  return chats.filter((c) => {
    if (linked.has(c.id) || linked.has(c.channel_id)) return true;
    if (
      ticket.ws_whatsapp_channel_id &&
      c.channel_id === ticket.ws_whatsapp_channel_id
    )
      return true;
    if (c.ticket_id && c.ticket_id === ticket.id) return true;
    if (
      ticket.customer_key &&
      c.customer_key &&
      ticket.customer_key === c.customer_key
    )
      return true;
    // Direct link to THIS ticket only (ignore seeded candidates for other tickets)
    const links = computeChatTicketLinks(c, [ticket]);
    return links.some(
      (l) =>
        l.ticket_id === ticket.id &&
        (l.reasons || []).some((r) => /Direct link/i.test(r))
    );
  });
}

/** Related tickets for the same customer (excluding current). */
export function ticketsForCustomer(
  ticket: Ticket,
  tickets: Ticket[]
): Ticket[] {
  return tickets
    .filter((t) => {
      if (t.id === ticket.id) return false;
      if (
        ticket.customer_key &&
        t.customer_key &&
        ticket.customer_key === t.customer_key
      )
        return true;
      const a = ticketPhone(ticket);
      const b = ticketPhone(t);
      // Only match when we have a full-looking phone (avoid XX mask collisions)
      if (a && b && a.length >= 10 && a === b) return true;
      return false;
    })
    .sort((a, b) => {
      if (a.stage_fold !== b.stage_fold) return a.stage_fold ? 1 : -1;
      return (
        new Date(b.write_date).getTime() - new Date(a.write_date).getTime()
      );
    });
}

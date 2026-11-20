import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getAdapter } from "@/lib/odoo-adapter";
import { suggestFromTicket, CANNED_REPLIES } from "@/lib/templates";

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const ticketId = Number(body.ticketId);
  const ticket = await getAdapter().getTicket(ticketId);
  if (!ticket) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const deterministic = suggestFromTicket({
    tags: ticket.tag_ids,
    name: ticket.name,
    partnerName: ticket.partner_name,
    agentName: session.displayName,
    description: ticket.description,
  });

  const geminiKey = process.env.GEMINI_API_KEY;
  if (geminiKey) {
    try {
      const prompt = `You are a WaterScience (Bengaluru water purifiers/softeners) customer care agent named ${session.displayName}.
Write a short, professional WhatsApp/email reply to the customer. Keep phones/emails masked if present. No markdown.
Customer: ${ticket.partner_name}
Ticket: ${ticket.name}
Tags: ${ticket.tag_ids.join(", ")}
Description: ${ticket.description}
Last messages:
${ticket.messages
  .slice(-4)
  .map((m) => `${m.is_internal ? "[internal] " : ""}${m.author}: ${m.body}`)
  .join("\n")}`;

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${geminiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
          }),
        }
      );
      if (res.ok) {
        const data = await res.json();
        const text =
          data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text).join("") ||
          "";
        if (text.trim()) {
          return NextResponse.json({
            body: text.trim(),
            title: "AI suggestion (Gemini)",
            source: "gemini",
            templates: CANNED_REPLIES.map((t) => ({ id: t.id, title: t.title })),
          });
        }
      }
    } catch {
      // fall through to template
    }
  }

  return NextResponse.json({
    ...deterministic,
    templates: CANNED_REPLIES.map((t) => ({ id: t.id, title: t.title })),
  });
}

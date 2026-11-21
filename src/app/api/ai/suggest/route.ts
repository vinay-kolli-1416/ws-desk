import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getTicket, getMeta, fillCanned } from "@/lib/store";

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const ticketId = Number(body.ticketId);
  const ticket = getTicket(ticketId);
  const subject = String(body.subject || ticket?.clean_subject || "");
  const tags = ticket?.tags || [];

  const canned = getMeta().canned_responses;
  let pick =
    canned.find((c) =>
      tags.some((t) => c.source.toLowerCase().includes(t.toLowerCase().slice(0, 5)))
    ) ||
    canned.find((c) => /refund|return/i.test(subject) && /refund|return/i.test(c.source)) ||
    canned.find((c) => c.source === "wsresolved") ||
    canned[0];

  const suggestion = fillCanned(
    pick?.substitution ||
      `Hi ${ticket?.display_name || "there"}, thanks for reaching out to WaterScience. We're looking into this and will update you shortly.\n\n— ${session.displayName}`,
    {
      agentName: session.displayName,
      customerName: ticket?.display_name || ticket?.partner_name,
      ticketNumber: ticket?.ticket_ref || ticket?.id,
    }
  );

  return NextResponse.json({
    suggestion,
    body: suggestion,
    title: pick ? `/${pick.source}` : "Suggested reply",
    source: "canned",
  });
}

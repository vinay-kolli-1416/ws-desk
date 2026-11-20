import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getAdapter } from "@/lib/odoo-adapter";
import { waToItem } from "@/lib/inbox";
import { scopeWhatsApp } from "@/lib/access";
import { isLead } from "@/lib/roles";

export async function GET(req: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.toLowerCase() || "";
  const queue = url.searchParams.get("queue") || "mine"; // mine | unassigned | all

  let list = await getAdapter().listWhatsApp();

  if (!isLead(session)) {
    if (queue === "unassigned") {
      list = list.filter((c) => !c.agent_id && !c.agent_name);
    } else {
      // Assigned to this agent only (not the full unscoped list)
      list = list.filter(
        (c) =>
          c.agent_name === session.displayName || c.agent_id === session.agentId
      );
    }
  } else {
    list = scopeWhatsApp(list, session);
  }

  if (q) {
    list = list.filter(
      (c) =>
        c.partner_name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.ticket_name.toLowerCase().includes(q) ||
        c.messages.some((m) => m.body.toLowerCase().includes(q))
    );
  }
  list = [...list].sort(
    (a, b) =>
      new Date(b.last_message_at).getTime() -
      new Date(a.last_message_at).getTime()
  );
  return NextResponse.json({
    items: list.map(waToItem),
    count: list.length,
    role: session.role,
  });
}

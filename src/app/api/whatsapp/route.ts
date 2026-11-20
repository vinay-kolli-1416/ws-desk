import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getAdapter } from "@/lib/odoo-adapter";
import { waToItem } from "@/lib/inbox";

export async function GET(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const q = new URL(req.url).searchParams.get("q")?.toLowerCase() || "";
  let list = await getAdapter().listWhatsApp();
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
  return NextResponse.json({ items: list.map(waToItem), count: list.length });
}

import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { listChats } from "@/lib/store";
import {
  filterConversations,
  conversationListItem,
  conversationCounts,
  scopeForConsole,
  WA_QUEUES,
  type WaQueue,
} from "@/lib/whatsapp";

export async function GET(req: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const url = new URL(req.url);
  const queue = (url.searchParams.get("queue") || "open") as WaQueue;
  const account = url.searchParams.get("account") || "all";
  const q = url.searchParams.get("q") || undefined;

  const scoped = scopeForConsole(listChats(), session, queue);
  // Include sibling sessions for grouping (same customer)
  const forGrouping = (() => {
    if (queue === "closed" || queue === "missed") return scoped;
    const closed = scopeForConsole(listChats(), session, "closed");
    return [...scoped, ...closed].filter(
      (c, i, arr) => arr.findIndex((x) => x.id === c.id) === i
    );
  })();

  const filtered = filterConversations(forGrouping, queue, {
    account,
    q,
    session,
  });

  const counts = conversationCounts(listChats(), session);

  return NextResponse.json({
    items: filtered.map(conversationListItem),
    count: filtered.length,
    counts,
    queues: WA_QUEUES,
    role: session.role,
    demoMode: true,
  });
}

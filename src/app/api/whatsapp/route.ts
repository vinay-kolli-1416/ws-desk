import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { listChats } from "@/lib/store";
import {
  filterConversations,
  conversationListItem,
  conversationCounts,
  scopeForConsole,
  queuesForSession,
  type WaQueue,
} from "@/lib/whatsapp";
import { agentsBoard } from "@/lib/console";
import { isManager } from "@/lib/roles";

export async function GET(req: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const url = new URL(req.url);
  const queue = (url.searchParams.get("queue") || "open") as WaQueue;
  const account = url.searchParams.get("account") || "all";
  const q = url.searchParams.get("q") || undefined;

  const queues = queuesForSession(session);
  const counts = conversationCounts(listChats(), session);

  if (queue === "agents") {
    if (!isManager(session)) {
      return NextResponse.json({ error: "Managers only" }, { status: 403 });
    }
    const board = agentsBoard(session);
    return NextResponse.json({
      items: [],
      count: 0,
      counts,
      queues,
      board,
      role: session.role,
      isManager: true,
      demoMode: true,
    });
  }

  const scoped = scopeForConsole(listChats(), session, queue);
  const forGrouping = (() => {
    if (
      queue === "closed" ||
      queue === "missed" ||
      queue === "queue" ||
      queue === "bot_handoff"
    )
      return scoped;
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

  return NextResponse.json({
    items: filtered.map(conversationListItem),
    count: filtered.length,
    counts,
    queues,
    board: isManager(session) ? agentsBoard(session) : undefined,
    role: session.role,
    isManager: isManager(session),
    demoMode: true,
  });
}

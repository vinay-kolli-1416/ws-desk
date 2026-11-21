import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { listTickets, listChats } from "@/lib/store";
import { buildUnifiedInbox, filterInboxRows } from "@/lib/unified-inbox";

export async function GET(req: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const url = new URL(req.url);
  const tab = url.searchParams.get("tab") || "needs_reply";
  const all = buildUnifiedInbox(listTickets(), listChats(), session);
  const items = filterInboxRows(all, tab, {
    q: url.searchParams.get("q") || undefined,
    team: url.searchParams.get("team") || undefined,
    tag: url.searchParams.get("tag") || undefined,
    priority: url.searchParams.get("priority") || undefined,
    assignee: url.searchParams.get("assignee") || undefined,
    stage: url.searchParams.get("stage") || undefined,
    channel: url.searchParams.get("channel") || undefined,
  });

  const counts = {
    needs_reply: all.filter((r) => r.status === "needs_reply").length,
    waiting: all.filter((r) => r.status === "waiting").length,
    done: all.filter((r) => r.status === "done").length,
    all: all.length,
  };

  return NextResponse.json({
    items,
    count: items.length,
    counts,
    role: session.role,
    demoMode: true,
  });
}

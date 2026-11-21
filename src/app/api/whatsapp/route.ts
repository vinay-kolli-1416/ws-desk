import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { listChats } from "@/lib/store";
import { filterChats, chatListItem, type WaQueue } from "@/lib/whatsapp";
import { scopeChats } from "@/lib/access";

export async function GET(req: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const url = new URL(req.url);
  const queue = (url.searchParams.get("queue") || "needs_reply") as WaQueue;
  const account = url.searchParams.get("account") || "all";
  const q = url.searchParams.get("q") || undefined;
  const scoped = scopeChats(listChats(), session, queue);
  const filtered = filterChats(scoped, queue, { account, q });

  const all = scopeChats(listChats(), session, "needs_reply");
  const counts = {
    needs_reply: all.filter((c) => c.chat_status === "needs_reply").length,
    waiting: all.filter((c) => c.chat_status === "waiting_on_customer").length,
    missed: scopeChats(listChats(), session, "missed").filter(
      (c) => c.chat_status === "missed"
    ).length,
    bot: all.filter((c) => c.chat_status === "bot_handling").length,
    closed: listChats().filter((c) => {
      const scopedClosed = scopeChats([c], session, "closed");
      return scopedClosed.length && c.chat_status === "closed";
    }).length,
    main: listChats().filter((c) => c.account_label === "Main" && c.chat_status !== "closed").length,
    aps: listChats().filter((c) => c.account_label === "APS" && c.chat_status !== "closed").length,
  };

  return NextResponse.json({
    items: filtered.map(chatListItem),
    count: filtered.length,
    counts,
    role: session.role,
    demoMode: true,
  });
}

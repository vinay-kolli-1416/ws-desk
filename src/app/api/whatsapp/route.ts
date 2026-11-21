import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { listChats } from "@/lib/store";
import {
  filterConversations,
  conversationListItem,
  WA_QUEUES,
  type WaQueue,
} from "@/lib/whatsapp";
import { scopeChats } from "@/lib/access";
import { buildConversations } from "@/lib/wa-conversations";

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
  // Use all scoped chats for grouping so sibling sessions merge in
  const allScoped = scopeChats(listChats(), session, "needs_reply");
  const forGrouping =
    queue === "closed" || queue === "missed"
      ? scopeChats(listChats(), session, queue)
      : [...allScoped, ...scopeChats(listChats(), session, "closed")].filter(
          (c, i, arr) => arr.findIndex((x) => x.id === c.id) === i
        );

  const filtered = filterConversations(
    queue === "closed" || queue === "missed" ? scoped : forGrouping,
    queue,
    { account, q }
  );

  const allConvos = buildConversations(
    [...allScoped, ...scopeChats(listChats(), session, "closed")].filter(
      (c, i, arr) => arr.findIndex((x) => x.id === c.id) === i
    )
  );
  const openConvos = allConvos.filter((c) => c.chat_status !== "closed");
  const counts: Record<string, number> = {
    needs_reply: allConvos.filter((c) => c.chat_status === "needs_reply").length,
    waiting_on_customer: allConvos.filter(
      (c) => c.chat_status === "waiting_on_customer"
    ).length,
    waiting: allConvos.filter((c) => c.chat_status === "waiting_on_customer")
      .length,
    missed: allConvos.filter((c) => c.chat_status === "missed").length,
    bot_handling: allConvos.filter((c) => c.chat_status === "bot_handling")
      .length,
    bot: allConvos.filter((c) => c.chat_status === "bot_handling").length,
    closed: allConvos.filter((c) => c.chat_status === "closed").length,
    main: openConvos.filter((c) => c.account_label === "Main").length,
    aps: openConvos.filter((c) => c.account_label === "APS").length,
  };

  return NextResponse.json({
    items: filtered.map(conversationListItem),
    count: filtered.length,
    counts,
    queues: WA_QUEUES,
    role: session.role,
    demoMode: true,
  });
}

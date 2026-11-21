"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Search,
  Send,
  X,
  PanelRight,
  Lock,
  FileText,
  Mail,
} from "lucide-react";
import {
  cn,
  relativeTime,
  consoleRelativeTime,
  deliveryTicks,
  avatarColor,
} from "@/lib/utils";
import { chatStatusLabel, WA_QUEUES } from "@/lib/whatsapp";

type Meta = {
  wa_templates: {
    id: number;
    name: string;
    body: string;
    category: string;
  }[];
  canned_responses: { id: number; source: string; substitution: string }[];
  agents: { id: number; name: string; first_name: string; online: boolean }[];
  session: { displayName: string; agentId: number; role: "lead" | "agent" };
};

type Row = {
  id: number;
  display_name: string;
  masked_phone: string;
  account_label: string;
  chat_status: string;
  window_status: string;
  pending_count: number;
  assignee: string | null;
  ticket_id: number | null;
  last_message_at: string;
  preview: string;
  session_count?: number;
  unread?: boolean;
  console_queue?: string;
};

type ChatMessage = {
  id: number;
  date: string;
  from: string;
  internal: boolean;
  wa_delivery_state?: string;
  body: string;
  author?: string;
  session_id?: number;
  session_started?: string;
};

type Chat = {
  id: number;
  display_name: string;
  customer_name: string;
  masked_phone: string;
  account_label: string;
  chat_status: string;
  window_status: string;
  assigned_user_id: number | false;
  assigned_user_name: string | false;
  tags: string[];
  ws_known_order?: string;
  ws_known_product?: string;
  ws_topic_family?: string;
  ws_feedback_rating?: string | false;
  session_count?: number;
  link_candidates: {
    ticket_id: number;
    ticket_ref: string;
    clean_subject: string;
    stage_name: string;
    stage_fold: boolean;
    reasons: string[];
  }[];
  messages: ChatMessage[];
};

type QueueTab = { id: string; label: string };

function formatSessionDivider(started?: string) {
  if (!started) return "Earlier session";
  const d = new Date(started);
  if (Number.isNaN(d.getTime())) return "Earlier session";
  return d.toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function WhatsAppApp() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialId = searchParams.get("id");
  const initialQueue = searchParams.get("queue") || "open";

  const [meta, setMeta] = useState<Meta | null>(null);
  const [queue, setQueue] = useState<string>(initialQueue);
  const [account, setAccount] = useState("all");
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Row[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [queueTabs, setQueueTabs] = useState<QueueTab[]>([...WA_QUEUES]);
  const [selectedId, setSelectedId] = useState<number | null>(
    initialId ? Number(initialId) : null
  );
  const [chat, setChat] = useState<Chat | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [composerMode, setComposerMode] = useState<"reply" | "note">("reply");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [tplPreview, setTplPreview] = useState<number | null>(null);
  const [availability, setAvailability] = useState<"active" | "away">("active");
  const timelineRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch("/api/meta")
      .then((r) => r.json())
      .then(setMeta)
      .catch(() => {});
    try {
      const saved = localStorage.getItem("ws-wa-availability");
      if (saved === "away" || saved === "active") setAvailability(saved);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || (e.target as HTMLElement)?.isContentEditable)
          return;
        e.preventDefault();
        searchRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const loadList = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({ queue, account });
    if (q) params.set("q", q);
    const res = await fetch(`/api/whatsapp?${params}`);
    const data = await res.json();
    setItems(data.items || []);
    setCounts(data.counts || {});
    if (Array.isArray(data.queues) && data.queues.length) {
      setQueueTabs(data.queues);
    }
    setLoading(false);
  }, [queue, account, q]);

  useEffect(() => {
    const t = setTimeout(loadList, 100);
    return () => clearTimeout(t);
  }, [loadList]);

  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth < 768) return;
    if (!selectedId && items.length) setSelectedId(items[0].id);
  }, [items, selectedId]);

  const loadDetail = useCallback(async () => {
    if (!selectedId) {
      setChat(null);
      return;
    }
    const res = await fetch(`/api/whatsapp/${selectedId}`);
    const data = await res.json();
    if (res.ok) {
      setChat(data.chat);
      setNotice("");
      setTplPreview(null);
    }
  }, [selectedId]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    if (timelineRef.current) {
      timelineRef.current.scrollTop = timelineRef.current.scrollHeight;
    }
  }, [chat?.id, chat?.messages?.length]);

  const windowClosed = chat?.window_status === "expired";

  const openLink = useMemo(() => {
    const links = chat?.link_candidates || [];
    return links.find((l) => !l.stage_fold) || links[0] || null;
  }, [chat]);

  const templates = useMemo(() => {
    return (meta?.wa_templates || []).filter(
      (t) =>
        t.category === "utility" ||
        /utility|refund|feedback|apolog|order|install|warranty|track/i.test(
          `${t.name} ${t.body} ${t.category}`
        )
    );
  }, [meta]);

  const timelineItems = useMemo(() => {
    if (!chat?.messages?.length) return [] as { kind: "divider" | "msg"; key: string; msg?: ChatMessage; label?: string }[];
    const out: { kind: "divider" | "msg"; key: string; msg?: ChatMessage; label?: string }[] = [];
    let prevSession: number | undefined;
    for (const m of chat.messages) {
      const sid = m.session_id;
      if (sid != null && sid !== prevSession) {
        out.push({
          kind: "divider",
          key: `div-${sid}-${m.id}`,
          label: formatSessionDivider(m.session_started),
        });
        prevSession = sid;
      }
      out.push({ kind: "msg", key: `m-${m.id}`, msg: m });
    }
    return out;
  }, [chat?.messages]);

  async function refresh() {
    await loadList();
    await loadDetail();
  }

  async function action(body: Record<string, unknown>) {
    if (!chat) return;
    setSending(true);
    const res = await fetch(`/api/whatsapp/${chat.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    setSending(false);
    setNotice(data.notice || data.error || "");
    if (res.ok) {
      setDraft("");
      setTplPreview(null);
      await refresh();
    }
  }

  return (
    <div className="flex h-full min-h-0 bg-[#F7F9FC]" data-testid="whatsapp-app">
      {/* List */}
      <div
        className={cn(
          "flex w-full shrink-0 flex-col border-r border-slate-200/80 bg-white md:w-[360px]",
          selectedId ? "hidden md:flex" : "flex"
        )}
      >
        <div className="shrink-0 space-y-3 border-b border-slate-100 px-4 py-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h1 className="text-[15px] font-semibold text-[#0f1c2e]">
                WhatsApp
              </h1>
              <button
                type="button"
                data-testid="wa-to-inbox"
                onClick={() => router.push("/inbox")}
                className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-[#004E91] hover:underline"
              >
                <Mail className="h-3 w-3" />
                Email Tickets
              </button>
            </div>
            <button
              type="button"
              data-testid="wa-availability"
              onClick={() => {
                const next = availability === "active" ? "away" : "active";
                setAvailability(next);
                try {
                  localStorage.setItem("ws-wa-availability", next);
                } catch {
                  /* ignore */
                }
              }}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium",
                availability === "active"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-amber-200 bg-amber-50 text-amber-800"
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  availability === "active" ? "bg-emerald-500" : "bg-amber-500"
                )}
              />
              {availability === "active" ? "Active" : "Away"}
            </button>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              ref={searchRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="name, phone or message (press /)"
              data-testid="wa-search"
              className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50/80 pl-9 pr-3 text-sm outline-none focus:border-[#004E91]/40 focus:bg-white focus:ring-2 focus:ring-[#004E91]/15"
            />
          </div>

          <div className="flex rounded-xl border border-slate-200 bg-slate-50 p-0.5">
            {[
              { id: "all", label: "All" },
              {
                id: "Main",
                label: `Main ${counts.main != null ? counts.main : ""}`,
              },
              {
                id: "APS",
                label: `APS ${counts.aps != null ? counts.aps : ""}`,
              },
            ].map((a) => (
              <button
                key={a.id}
                type="button"
                data-testid={`account-${a.id}`}
                onClick={() => setAccount(a.id)}
                className={cn(
                  "flex-1 rounded-[10px] px-2 py-1.5 text-[12px] font-medium transition",
                  account === a.id
                    ? "bg-white text-[#004E91] shadow-sm"
                    : "text-slate-500"
                )}
              >
                {a.label}
              </button>
            ))}
          </div>

          <div className="flex gap-1 overflow-x-auto pb-0.5" data-testid="wa-tabs">
            {queueTabs.map((t) => (
              <button
                key={t.id}
                type="button"
                data-testid={`wa-tab-${t.id}`}
                onClick={() => setQueue(t.id)}
                className={cn(
                  "whitespace-nowrap rounded-full px-3 py-1.5 text-[13px] font-medium transition",
                  queue === t.id
                    ? "bg-[#004E91] text-white shadow-sm"
                    : "text-slate-500 hover:bg-slate-100"
                )}
              >
                {t.label}
                <span className="ml-1.5 opacity-70">{counts[t.id] ?? 0}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto" data-testid="wa-list">
          {loading ? (
            <p className="p-6 text-sm text-slate-400">Loading…</p>
          ) : items.length === 0 ? (
            <p className="p-6 text-sm text-slate-400">No chats</p>
          ) : (
            items.map((item) => {
              const color = avatarColor(item.display_name || "?");
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`wa-row-${item.id}`}
                  onClick={() => setSelectedId(item.id)}
                  className={cn(
                    "flex w-full gap-3 border-b border-slate-50 px-4 py-3 text-left transition",
                    selectedId === item.id
                      ? "bg-[#F0F7FF]"
                      : "hover:bg-slate-50/80"
                  )}
                >
                  <div
                    className={cn(
                      "relative mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold",
                      color.bg,
                      color.fg
                    )}
                  >
                    {(item.display_name || "?").slice(0, 1).toUpperCase()}
                    {item.unread ? (
                      <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-[#E83848] ring-2 ring-white" />
                    ) : null}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[14px] font-semibold text-[#0f1c2e]">
                        {item.display_name}
                      </span>
                      <span className="ml-auto shrink-0 text-[11px] tabular-nums text-slate-400">
                        {consoleRelativeTime(item.last_message_at)}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-[13px] text-slate-600">
                      {item.preview || "—"}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                      <span>{item.masked_phone || "—"}</span>
                      <span>·</span>
                      <span>{item.assignee || "Unassigned"}</span>
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 font-medium",
                          item.account_label === "APS"
                            ? "bg-violet-50 text-violet-700"
                            : "bg-sky-50 text-sky-700"
                        )}
                      >
                        {item.account_label}
                      </span>
                      {(item.session_count ?? 0) > 1 ? (
                        <span className="text-slate-400">
                          · {item.session_count} sessions
                        </span>
                      ) : null}
                      {item.window_status === "expired" ? (
                        <span className="text-amber-700/80">· Window closed</span>
                      ) : null}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Thread column: header full width; body = chat + optional details */}
      <div
        className={cn(
          "min-w-0 flex-1 flex-col",
          selectedId ? "flex" : "hidden md:flex"
        )}
        data-testid="wa-thread"
      >
        {!chat ? (
          <div className="flex flex-1 items-center justify-center bg-[#F7F9FC] text-sm text-slate-400">
            Select a chat
          </div>
        ) : (
          <>
            <header className="flex w-full shrink-0 items-center gap-2 border-b border-slate-200/80 bg-white px-3 py-3 sm:gap-3 sm:px-4">
              <button
                type="button"
                className="shrink-0 rounded-lg px-2 py-1 text-sm text-slate-500 md:hidden"
                onClick={() => setSelectedId(null)}
              >
                ←
              </button>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <h2
                    className="truncate text-[15px] font-semibold text-[#0f1c2e]"
                    data-testid="wa-customer"
                  >
                    {chat.display_name}
                  </h2>
                  <span className="text-[12px] text-slate-500">
                    {chat.masked_phone}
                  </span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                    {chatStatusLabel(
                      chat.chat_status === "bot_handling"
                        ? "bot"
                        : chat.chat_status === "missed"
                          ? "missed"
                          : chat.chat_status === "closed"
                            ? "closed"
                            : "open"
                    )}
                  </span>
                </div>
                {openLink ? (
                  <button
                    type="button"
                    data-testid="linked-ticket-chip"
                    onClick={() =>
                      router.push(`/inbox?ticket=${openLink.ticket_id}`)
                    }
                    className="mt-1 rounded-full bg-[#EFF6FF] px-2.5 py-0.5 text-[11px] font-medium text-[#004E91] transition hover:bg-[#DCEBFA]"
                  >
                    Linked to #{openLink.ticket_ref} · {openLink.stage_name}
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid="create-ticket"
                    onClick={() => action({ action: "create_ticket" })}
                    className="mt-1 text-[11px] font-medium text-[#004E91] hover:underline"
                  >
                    Create ticket
                  </button>
                )}
              </div>

              <select
                value={chat.assigned_user_id || ""}
                onChange={(e) => {
                  const id = Number(e.target.value);
                  const agent = meta?.agents.find((a) => a.id === id);
                  if (!id) return;
                  action({
                    assigned_user_id: id,
                    assigned_user_name: agent?.name || agent?.first_name,
                    chat_status:
                      chat.chat_status === "missed"
                        ? "needs_reply"
                        : chat.chat_status,
                  });
                }}
                data-testid="wa-assign"
                className="h-8 max-w-[7.5rem] shrink-0 rounded-full border border-slate-200 bg-white px-2 text-[12px]"
              >
                <option value="">Assign</option>
                {meta?.agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.first_name}
                  </option>
                ))}
              </select>

              <button
                type="button"
                data-testid="wa-details-toggle"
                onClick={() => setDetailsOpen((v) => !v)}
                className={cn(
                  "inline-flex h-8 shrink-0 items-center gap-1 rounded-xl border px-2.5 text-[12px]",
                  detailsOpen
                    ? "border-[#004E91]/30 bg-[#EFF6FF] text-[#004E91]"
                    : "border-slate-200 text-slate-600"
                )}
              >
                <PanelRight className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Details</span>
              </button>

              <div className="relative shrink-0">
                <details className="group">
                  <summary className="flex h-8 w-8 cursor-pointer list-none items-center justify-center rounded-xl border border-slate-200 text-slate-500">
                    ⋯
                  </summary>
                  <div className="absolute right-0 z-20 mt-1 w-44 rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
                    <button
                      type="button"
                      className="block w-full px-3 py-2 text-left text-[13px] hover:bg-slate-50"
                      onClick={() => action({ action: "assign_me" })}
                    >
                      Assign to me
                    </button>
                    <button
                      type="button"
                      className="block w-full px-3 py-2 text-left text-[13px] hover:bg-slate-50"
                      onClick={() => action({ action: "close" })}
                    >
                      Close chat
                    </button>
                    <button
                      type="button"
                      className="block w-full px-3 py-2 text-left text-[13px] hover:bg-slate-50"
                      onClick={() => action({ action: "reopen" })}
                    >
                      Reopen
                    </button>
                    {openLink ? (
                      <button
                        type="button"
                        className="block w-full px-3 py-2 text-left text-[13px] hover:bg-slate-50"
                        onClick={() =>
                          action({
                            action: "append_to_ticket",
                            ticket_id: openLink.ticket_id,
                          })
                        }
                      >
                        Link to ticket
                      </button>
                    ) : null}
                  </div>
                </details>
              </div>
            </header>

            <div className="flex min-h-0 flex-1">
              <div
                className="flex min-w-0 flex-1 flex-col"
                style={{ background: "#ECE5DD" }}
              >
                <div
                  ref={timelineRef}
                  className="min-h-0 flex-1 overflow-y-auto px-4 py-4"
                  data-testid="wa-timeline"
                >
                  <div className="mx-auto flex max-w-xl flex-col gap-2">
                    {timelineItems.map((item) => {
                      if (item.kind === "divider") {
                        return (
                          <div
                            key={item.key}
                            className="flex items-center gap-3 py-3"
                          >
                            <div className="h-px flex-1 bg-slate-400/30" />
                            <span className="shrink-0 text-[11px] font-medium text-slate-500/90">
                              {item.label}
                            </span>
                            <div className="h-px flex-1 bg-slate-400/30" />
                          </div>
                        );
                      }
                      const m = item.msg!;
                      if (m.internal) {
                        return (
                          <div
                            key={item.key}
                            className="max-w-[90%] self-center rounded-xl border border-amber-100 bg-[#FFFBEB] px-3 py-2 text-[12px] text-amber-950"
                          >
                            <div className="mb-0.5 flex items-center gap-1 text-[10px] text-amber-700">
                              <Lock className="h-3 w-3" /> Note ·{" "}
                              {relativeTime(m.date)}
                            </div>
                            {m.body}
                          </div>
                        );
                      }
                      const customer = m.from === "customer";
                      const bot = m.from === "bot";
                      return (
                        <div
                          key={item.key}
                          className={cn(
                            "max-w-[80%] rounded-2xl px-3.5 py-2.5 text-[14px] shadow-sm",
                            customer
                              ? "self-start bg-white"
                              : bot
                                ? "self-end bg-[#F1F5F9]"
                                : "self-end bg-[#DCF8C6]"
                          )}
                        >
                          <div className="whitespace-pre-wrap">{m.body}</div>
                          <div className="mt-1 flex justify-end gap-1 text-[10px] text-slate-500">
                            {relativeTime(m.date)}
                            {!customer ? (
                              <span
                                className={
                                  m.wa_delivery_state === "read"
                                    ? "text-sky-500"
                                    : ""
                                }
                              >
                                {deliveryTicks(m.wa_delivery_state)}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {notice ? (
                  <p className="shrink-0 bg-emerald-50 px-4 py-1.5 text-[12px] text-emerald-800">
                    {notice}
                  </p>
                ) : null}

                <div className="shrink-0 border-t border-slate-200/80 bg-white px-4 py-3">
                  {windowClosed && composerMode === "reply" ? (
                    <div data-testid="wa-template-composer">
                      <p className="mb-2 text-[12px] text-amber-800">
                        24-hour window closed — choose a template to message the
                        customer.
                      </p>
                      <div className="mb-2 flex gap-1">
                        <button
                          type="button"
                          onClick={() => setComposerMode("note")}
                          className="rounded-lg px-2.5 py-1 text-[12px] text-slate-500 hover:bg-slate-50"
                        >
                          Switch to note
                        </button>
                      </div>
                      <div className="max-h-48 space-y-1 overflow-y-auto rounded-2xl border border-slate-200 p-2">
                        {templates.map((t) => {
                          const preview = t.body.replace(
                            /\{\{1\}\}/g,
                            chat.display_name
                          );
                          const active = tplPreview === t.id;
                          return (
                            <div
                              key={t.id}
                              className="rounded-xl hover:bg-slate-50"
                            >
                              <button
                                type="button"
                                className="w-full px-3 py-2 text-left"
                                onClick={() =>
                                  setTplPreview(active ? null : t.id)
                                }
                              >
                                <p className="text-[13px] font-medium text-[#0f1c2e]">
                                  {t.name}
                                </p>
                                {active ? (
                                  <p className="mt-1 whitespace-pre-wrap text-[12px] text-slate-500">
                                    {preview}
                                  </p>
                                ) : (
                                  <p className="mt-0.5 line-clamp-1 text-[12px] text-slate-400">
                                    {preview}
                                  </p>
                                )}
                              </button>
                              {active ? (
                                <div className="px-3 pb-2">
                                  <button
                                    type="button"
                                    data-testid="send-template"
                                    disabled={sending}
                                    onClick={() =>
                                      action({
                                        action: "send_template",
                                        template_id: t.id,
                                      })
                                    }
                                    className="rounded-xl bg-[#004E91] px-3 py-1.5 text-[12px] font-semibold text-white"
                                  >
                                    Send template
                                  </button>
                                </div>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-slate-200 bg-slate-50/50 shadow-sm focus-within:border-[#004E91]/40 focus-within:ring-2 focus-within:ring-[#004E91]/10">
                      <div className="flex items-center gap-1 border-b border-slate-100 px-2 pt-2">
                        <button
                          type="button"
                          onClick={() => setComposerMode("reply")}
                          className={cn(
                            "rounded-lg px-2.5 py-1 text-[12px] font-medium",
                            composerMode === "reply"
                              ? "bg-white text-[#004E91] shadow-sm"
                              : "text-slate-500"
                          )}
                        >
                          Reply
                        </button>
                        <button
                          type="button"
                          onClick={() => setComposerMode("note")}
                          data-testid="wa-note"
                          className={cn(
                            "rounded-lg px-2.5 py-1 text-[12px] font-medium",
                            composerMode === "note"
                              ? "bg-white text-amber-700 shadow-sm"
                              : "text-slate-500"
                          )}
                        >
                          Note
                        </button>
                        <button
                          type="button"
                          className="ml-auto rounded-lg p-1.5 text-slate-400 hover:bg-white"
                          title="Canned"
                          onClick={() => {
                            const c = meta?.canned_responses?.[0];
                            if (c) setDraft(c.substitution);
                          }}
                        >
                          <FileText className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <textarea
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        data-testid="wa-composer"
                        rows={3}
                        placeholder={
                          composerMode === "note"
                            ? "Internal note…"
                            : "WhatsApp message…"
                        }
                        className="w-full resize-none bg-transparent px-3 py-2.5 text-[14px] outline-none"
                      />
                      <div className="flex justify-end px-2 pb-2">
                        <button
                          type="button"
                          disabled={sending || !draft.trim()}
                          onClick={() =>
                            action({
                              body: draft,
                              internal: composerMode === "note",
                            })
                          }
                          data-testid="wa-send"
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#004E91] px-3.5 py-1.5 text-[13px] font-semibold text-white disabled:opacity-40"
                        >
                          <Send className="h-3.5 w-3.5" />
                          Send
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {detailsOpen ? (
                <aside
                  className="flex w-full shrink-0 flex-col border-l border-slate-200/80 bg-white md:w-[300px]"
                  data-testid="wa-details"
                >
                  <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                    <h3 className="text-sm font-semibold text-[#0f1c2e]">
                      Details
                    </h3>
                    <button
                      type="button"
                      data-testid="wa-details-close"
                      onClick={() => setDetailsOpen(false)}
                      className="rounded-lg p-1 text-slate-400 hover:bg-slate-50 hover:text-slate-600"
                      aria-label="Close details"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 text-sm">
                    <section>
                      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                        Customer
                      </p>
                      <p className="mt-1 font-medium">{chat.display_name}</p>
                      <p className="text-slate-500">{chat.masked_phone}</p>
                      <p className="text-slate-500">{chat.account_label}</p>
                      {(chat.session_count ?? 0) > 1 ? (
                        <p className="mt-1 text-[12px] text-slate-400">
                          {chat.session_count} merged sessions
                        </p>
                      ) : null}
                    </section>
                    <section>
                      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                        Related tickets
                      </p>
                      <ul className="mt-2 space-y-1.5">
                        {(chat.link_candidates || []).length === 0 ? (
                          <li className="text-[13px] text-slate-400">None</li>
                        ) : (
                          chat.link_candidates.map((l) => (
                            <li key={l.ticket_id}>
                              <button
                                type="button"
                                onClick={() =>
                                  router.push(`/inbox?ticket=${l.ticket_id}`)
                                }
                                className="w-full rounded-xl bg-slate-50 px-3 py-2 text-left transition hover:bg-slate-100"
                              >
                                <p className="text-[13px] font-medium text-[#0f1c2e]">
                                  #{l.ticket_ref} · {l.stage_name} ·{" "}
                                  {l.clean_subject}
                                </p>
                                {(l.reasons || []).length ? (
                                  <p className="mt-0.5 text-[10px] text-[#004E91]">
                                    {(l.reasons || []).join(" · ")}
                                  </p>
                                ) : null}
                              </button>
                            </li>
                          ))
                        )}
                      </ul>
                    </section>
                    <section>
                      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                        Orders
                      </p>
                      <p className="mt-1 text-[13px] text-slate-600">
                        {chat.ws_known_order || "—"}
                      </p>
                      {chat.ws_known_product ? (
                        <p className="text-[12px] text-slate-500">
                          {chat.ws_known_product}
                        </p>
                      ) : null}
                    </section>
                    <section>
                      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                        Bot CSAT
                      </p>
                      <p className="mt-1 text-[13px] text-slate-600">
                        {chat.ws_feedback_rating ? (
                          <span className="font-medium text-[#0f1c2e]">
                            {chat.ws_feedback_rating}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </p>
                    </section>
                  </div>
                </aside>
              ) : null}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
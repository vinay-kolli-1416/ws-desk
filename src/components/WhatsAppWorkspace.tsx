"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Search, Send, Lock, X } from "lucide-react";
import { cn, relativeTime, deliveryTicks } from "@/lib/utils";
import { chatStatusLabel, type WaQueue } from "@/lib/whatsapp";

type Meta = {
  wa_templates: {
    id: number;
    name: string;
    template_name: string;
    account_id: number;
    body: string;
    category: string;
  }[];
  canned_responses: { id: number; source: string; substitution: string }[];
  agents: { id: number; name: string; first_name: string; online: boolean }[];
  session: { displayName: string; agentId: number; role: "lead" | "agent" };
};

type ListItem = {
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
};

type ChatDetail = {
  id: number;
  channel_id: number;
  display_name: string;
  customer_name: string;
  masked_phone: string;
  account_label: string;
  chat_status: string;
  window_status: string;
  pending_count: number;
  assigned_user_id: number | false;
  assigned_user_name: string | false;
  ticket_id: number | false;
  tags: string[];
  ws_known_order?: string;
  ws_known_product?: string;
  ws_topic_family?: string;
  ws_feedback_rating?: string | false;
  started?: string;
  last_message_at: string;
  link_candidates: {
    ticket_id: number;
    ticket_ref: string;
    clean_subject: string;
    stage_name: string;
    stage_fold: boolean;
    reasons: string[];
    confidence: string;
  }[];
  messages: {
    id: number;
    date: string;
    from: string;
    internal: boolean;
    wa_delivery_state?: string;
    body: string;
    author?: string;
  }[];
};

const QUEUES: { id: WaQueue; label: string }[] = [
  { id: "needs_reply", label: "Needs Reply" },
  { id: "waiting", label: "Waiting" },
  { id: "missed", label: "Missed" },
  { id: "bot", label: "Bot" },
  { id: "closed", label: "Closed" },
];

export function WhatsAppWorkspace() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const initialId = searchParams.get("id");

  const [meta, setMeta] = useState<Meta | null>(null);
  const [queue, setQueue] = useState<WaQueue>("needs_reply");
  const [account, setAccount] = useState("all");
  const [q, setQ] = useState("");
  const [items, setItems] = useState<ListItem[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [selectedId, setSelectedId] = useState<number | null>(
    initialId ? Number(initialId) : null
  );
  const [chat, setChat] = useState<ChatDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerMode, setComposerMode] = useState<"reply" | "note">("reply");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showCanned, setShowCanned] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");
  const timelineRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    fetch("/api/meta")
      .then((r) => r.json())
      .then(setMeta)
      .catch(() => setError("Failed to load meta"));
  }, []);

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ queue, account });
      if (q) params.set("q", q);
      const res = await fetch(`/api/whatsapp?${params}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setItems(data.items || []);
      setCounts(data.counts || {});
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    } finally {
      setLoading(false);
    }
  }, [queue, account, q]);

  useEffect(() => {
    const t = setTimeout(loadList, 100);
    return () => clearTimeout(t);
  }, [loadList]);

  useEffect(() => {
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
      setComposerOpen(false);
      setShowTemplates(false);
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

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "r") {
        e.preventDefault();
        setComposerMode("reply");
        setComposerOpen(true);
      }
      if (e.key === "n") {
        e.preventDefault();
        setComposerMode("note");
        setComposerOpen(true);
      }
      if (e.key === "Escape") setComposerOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const windowExpired =
    chat?.window_status === "expired" ||
    chat?.chat_status === "missed" ||
    chat?.chat_status === "closed";

  const openLinks = useMemo(
    () => (chat?.link_candidates || []).filter((l) => !l.stage_fold),
    [chat]
  );
  const primaryLink = openLinks[0] || chat?.link_candidates?.[0];

  const supportTemplates = useMemo(() => {
    const list = meta?.wa_templates || [];
    return list.filter(
      (t) =>
        /utility|support|refund|feedback|apolog|install|warranty|order|track/i.test(
          `${t.name} ${t.template_name} ${t.category} ${t.body}`
        ) || t.category === "utility"
    );
  }, [meta]);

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
    if (res.ok) {
      setNotice(data.notice || "Saved");
      if (data.chat) setChat(data.chat);
      if (data.ticket) {
        setNotice(
          `${data.notice || "Done"} · Ticket #${data.ticket.ticket_ref}`
        );
      }
      await loadList();
      await loadDetail();
      setDraft("");
      setComposerOpen(false);
    } else {
      setNotice(data.error || "Failed");
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="whatsapp-workspace">
      <div className="flex h-[52px] shrink-0 items-center gap-2 border-b border-[#E2E8F0] bg-white px-3">
        <div className="relative min-w-[180px] flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search WhatsApp…"
            className="h-9 w-full rounded-lg border border-[#E2E8F0] bg-[#F6F8FB] py-1.5 pl-8 pr-3 text-[13px] outline-none focus:ring-2 focus:ring-[#004E91]/30"
          />
        </div>
        <div className="flex rounded-lg border border-[#E2E8F0] p-0.5">
          {[
            { id: "all", label: "All" },
            { id: "Main", label: `Main (${counts.main || 0})` },
            { id: "APS", label: `APS (${counts.aps || 0})` },
          ].map((a) => (
            <button
              key={a.id}
              type="button"
              data-testid={`account-${a.id}`}
              onClick={() => setAccount(a.id)}
              className={cn(
                "rounded-md px-2.5 py-1.5 text-[12px]",
                account === a.id
                  ? "bg-[#004E91] text-white"
                  : "text-slate-600"
              )}
            >
              {a.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        <div className="flex w-[320px] shrink-0 flex-col border-r border-[#E2E8F0] bg-white">
          <div className="flex flex-wrap gap-1 border-b border-[#E2E8F0] p-2">
            {QUEUES.map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => setQueue(v.id)}
                data-testid={`wa-queue-${v.id}`}
                className={cn(
                  "rounded-full px-2.5 py-1 text-[11px] font-medium",
                  queue === v.id
                    ? "bg-[#004E91] text-white"
                    : "bg-[#F6F8FB] text-slate-600"
                )}
              >
                {v.label}
                {counts[v.id] != null ? (
                  <span className="ml-1 opacity-80">{counts[v.id]}</span>
                ) : null}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto" data-testid="wa-list">
            {loading ? (
              <p className="p-4 text-[13px] text-slate-500">Loading…</p>
            ) : error ? (
              <p className="p-4 text-[13px] text-[#E83848]">{error}</p>
            ) : items.length === 0 ? (
              <p className="p-4 text-[13px] text-slate-500">No chats</p>
            ) : (
              items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedId(item.id)}
                  data-testid={`wa-item-${item.id}`}
                  className={cn(
                    "w-full border-b border-[#E2E8F0] px-3 py-2.5 text-left",
                    selectedId === item.id ? "bg-[#EFF6FF]" : "hover:bg-[#F6F8FB]"
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[13px] font-semibold text-[#003366]">
                      {item.display_name}
                    </span>
                    <span className="shrink-0 text-[11px] text-slate-400">
                      {relativeTime(item.last_message_at)}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[12px] text-slate-600">
                    {item.preview}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-1">
                    {item.pending_count > 0 ? (
                      <span className="rounded-full bg-emerald-500 px-1.5 text-[10px] font-semibold text-white">
                        {item.pending_count}
                      </span>
                    ) : null}
                    {item.window_status === "expired" ? (
                      <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-700">
                        Window Closed
                      </span>
                    ) : null}
                    {item.ticket_id ? (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                        Ticket #{item.ticket_id}
                      </span>
                    ) : null}
                    <span className="text-[10px] text-slate-400">
                      {item.account_label}
                      {item.assignee ? ` · ${item.assignee.split(" ")[0]}` : ""}
                    </span>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>

        <div className="flex min-w-0 flex-1 flex-col bg-[#ECE5DD]" data-testid="wa-thread">
          {!chat ? (
            <p className="p-6 text-[13px] text-slate-500">Select a chat</p>
          ) : (
            <>
              <div className="shrink-0 border-b border-[#E2E8F0] bg-white px-4 py-2.5" style={{ maxHeight: 68 }}>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-[15px] font-semibold text-[#003366]" data-testid="wa-customer">
                    {chat.display_name}
                  </h2>
                  <span className="text-[12px] text-slate-500">{chat.masked_phone}</span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px]">
                    {chat.account_label}
                  </span>
                  <span className="rounded-full bg-[#DCEBFA] px-2 py-0.5 text-[11px] font-medium text-[#004E91]">
                    {chatStatusLabel(chat.chat_status)}
                  </span>
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-[11px] font-medium",
                      chat.window_status === "active"
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-amber-50 text-amber-800"
                    )}
                    data-testid="wa-window"
                  >
                    {chat.window_status === "active"
                      ? "24h Window Active"
                      : "Window Expired"}
                  </span>
                  <div className="ml-auto flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => action({ action: "assign_me" })}
                      className="rounded border border-[#E2E8F0] px-2 py-1 text-[11px]"
                    >
                      Assign to me
                    </button>
                    {chat.chat_status === "closed" ? (
                      <button
                        type="button"
                        onClick={() => action({ action: "reopen" })}
                        className="rounded border border-[#E2E8F0] px-2 py-1 text-[11px]"
                      >
                        Reopen
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => action({ action: "close" })}
                        data-testid="wa-close"
                        className="rounded border border-[#E2E8F0] px-2 py-1 text-[11px]"
                      >
                        Close Chat
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => action({ action: "create_ticket" })}
                      data-testid="wa-create-ticket"
                      className="rounded bg-[#004E91] px-2 py-1 text-[11px] font-semibold text-white"
                    >
                      Create Ticket
                    </button>
                  </div>
                </div>
              </div>

              {primaryLink ? (
                <div
                  className="flex h-9 shrink-0 items-center gap-2 border-b border-[#CFE6FF] bg-[#EFF6FF] px-4 text-[12px]"
                  data-testid="related-ticket-banner"
                >
                  <span className="truncate text-[#003366]">
                    Related {primaryLink.stage_fold ? "" : "Open "}Ticket: #
                    {primaryLink.ticket_ref} · {primaryLink.stage_name} ·{" "}
                    {primaryLink.clean_subject}
                    {primaryLink.reasons?.[0]
                      ? ` (Matched by ${primaryLink.reasons[0]})`
                      : ""}
                  </span>
                  <button
                    type="button"
                    className="shrink-0 font-semibold text-[#004E91]"
                    onClick={() =>
                      router.push(`/tickets?id=${primaryLink.ticket_id}`)
                    }
                  >
                    View Ticket
                  </button>
                  <button
                    type="button"
                    className="shrink-0 text-[#004E91]"
                    onClick={() =>
                      action({
                        action: "append_to_ticket",
                        ticket_id: primaryLink.ticket_id,
                      })
                    }
                  >
                    Append Chat
                  </button>
                </div>
              ) : null}

              <div
                ref={timelineRef}
                className="min-h-0 flex-1 overflow-y-auto px-4 py-3"
              >
                <div className="mx-auto flex max-w-2xl flex-col gap-2">
                  {chat.messages.map((m) => {
                    if (m.internal) {
                      return (
                        <div
                          key={m.id}
                          className="self-center max-w-[90%] rounded-lg border border-amber-200 bg-[#FFFBEB] px-3 py-2 text-[12px] text-amber-950"
                        >
                          <div className="mb-0.5 flex items-center gap-1 text-[10px] text-amber-700">
                            <Lock className="h-3 w-3" /> Note · {relativeTime(m.date)}
                          </div>
                          {m.body}
                        </div>
                      );
                    }
                    const isCustomer = m.from === "customer";
                    const isBot = m.from === "bot";
                    return (
                      <div
                        key={m.id}
                        className={cn(
                          "max-w-[80%] rounded-lg px-3 py-2 text-[13px] shadow-sm",
                          isCustomer
                            ? "self-start bg-white"
                            : isBot
                              ? "self-end bg-[#F1F5F9]"
                              : "self-end bg-[#DCF8C6]"
                        )}
                      >
                        <div className="whitespace-pre-wrap">{m.body}</div>
                        <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-slate-500">
                          {relativeTime(m.date)}
                          {!isCustomer ? (
                            <span
                              className={cn(
                                m.wa_delivery_state === "read"
                                  ? "text-sky-500"
                                  : m.wa_delivery_state === "error"
                                    ? "text-red-500"
                                    : ""
                              )}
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
                <p className="shrink-0 bg-emerald-50 px-4 py-1 text-[11px] text-emerald-800">
                  {notice}
                </p>
              ) : null}

              {windowExpired && composerMode === "reply" ? (
                <div className="shrink-0 border-t border-amber-200 bg-amber-50 px-4 py-3" data-testid="template-lock">
                  <p className="text-[12px] text-amber-900">
                    24-hour Meta WhatsApp window closed. Send an approved utility
                    template to message customer.
                  </p>
                  <button
                    type="button"
                    data-testid="send-template"
                    onClick={() => setShowTemplates(true)}
                    className="mt-2 rounded-lg bg-[#004E91] px-3.5 py-2 text-[12px] font-semibold text-white"
                  >
                    Send Template
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setComposerMode("note");
                      setComposerOpen(true);
                    }}
                    className="ml-2 rounded-lg border border-amber-300 px-3 py-2 text-[12px] text-amber-900"
                  >
                    Internal Note
                  </button>
                </div>
              ) : !composerOpen ? (
                <div className="flex h-12 shrink-0 items-center gap-2 border-t border-[#E2E8F0] bg-white px-3">
                  <button
                    type="button"
                    onClick={() => {
                      setComposerMode("reply");
                      setComposerOpen(true);
                    }}
                    className="rounded-full bg-[#004E91] px-3.5 py-1.5 text-[12px] font-semibold text-white"
                  >
                    Reply
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setComposerMode("note");
                      setComposerOpen(true);
                    }}
                    className="rounded-full border border-[#E2E8F0] px-3.5 py-1.5 text-[12px]"
                  >
                    Note
                  </button>
                </div>
              ) : (
                <div className="shrink-0 border-t border-[#E2E8F0] bg-white p-3">
                  <div className="mb-2 flex items-center gap-2">
                    <span className="text-[12px] font-medium text-slate-600">
                      {composerMode === "note" ? "Internal note" : "Reply"}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowCanned((v) => !v)}
                      className="text-[12px] text-[#004E91]"
                    >
                      /canned
                    </button>
                    <button
                      type="button"
                      onClick={() => setComposerOpen(false)}
                      className="ml-auto"
                    >
                      <X className="h-4 w-4 text-slate-400" />
                    </button>
                  </div>
                  {showCanned ? (
                    <div className="mb-2 max-h-24 overflow-y-auto rounded border border-[#E2E8F0] p-1">
                      {meta?.canned_responses.slice(0, 20).map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          className="block w-full truncate px-2 py-1 text-left text-[12px] hover:bg-slate-50"
                          onClick={() => {
                            setDraft((d) => (d ? d + "\n" : "") + c.substitution);
                            setShowCanned(false);
                          }}
                        >
                          /{c.source}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <textarea
                    ref={composerRef}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    data-testid="wa-composer"
                    className="min-h-[84px] w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-[13px]"
                    placeholder="Message…"
                  />
                  <button
                    type="button"
                    disabled={sending || !draft.trim()}
                    onClick={() =>
                      action({ body: draft, internal: composerMode === "note" })
                    }
                    data-testid="wa-send"
                    className="mt-2 ml-auto flex items-center gap-1 rounded-lg bg-[#004E91] px-3.5 py-1.5 text-[12px] font-semibold text-white disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" /> Send
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {chat ? (
          <div className="hidden w-[300px] shrink-0 overflow-y-auto border-l border-[#E2E8F0] bg-white xl:block">
            <section className="border-b border-[#E2E8F0] p-3">
              <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Customer
              </h3>
              <p className="mt-1 text-[14px] font-semibold text-[#003366]">
                {chat.display_name}
              </p>
              <p className="text-[12px] text-slate-500">{chat.masked_phone}</p>
              <p className="text-[12px] text-slate-500">{chat.account_label}</p>
              {chat.ws_feedback_rating ? (
                <p className="mt-1 text-[12px]">
                  Bot CSAT:{" "}
                  <span className="font-medium">{chat.ws_feedback_rating}</span>
                </p>
              ) : null}
            </section>
            <section className="border-b border-[#E2E8F0] p-3">
              <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Related Tickets
              </h3>
              <ul className="mt-2 space-y-2">
                {(chat.link_candidates || []).length === 0 ? (
                  <li className="text-[12px] text-slate-500">None yet</li>
                ) : (
                  chat.link_candidates.map((l) => (
                    <li key={l.ticket_id}>
                      <button
                        type="button"
                        onClick={() => router.push(`/tickets?id=${l.ticket_id}`)}
                        className="w-full rounded-lg border border-[#E2E8F0] p-2 text-left hover:bg-[#F6F8FB]"
                      >
                        <p className="text-[12px] font-medium">
                          #{l.ticket_ref} · {l.stage_name}
                        </p>
                        <p className="truncate text-[11px] text-slate-500">
                          {l.clean_subject}
                        </p>
                        <p className="text-[10px] text-[#004E91]">
                          {(l.reasons || []).join(" · ")}
                        </p>
                      </button>
                    </li>
                  ))
                )}
              </ul>
            </section>
            <section className="border-b border-[#E2E8F0] p-3">
              <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Context
              </h3>
              <dl className="mt-2 space-y-1 text-[12px]">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Product</dt>
                  <dd>{chat.ws_known_product || "—"}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Topic</dt>
                  <dd>{chat.ws_topic_family || "—"}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Order</dt>
                  <dd>{chat.ws_known_order || "—"}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Started</dt>
                  <dd>{chat.started ? relativeTime(chat.started) : "—"}</dd>
                </div>
              </dl>
            </section>
            <section className="p-3">
              <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Quick note
              </h3>
              <textarea
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                className="mt-2 min-h-[60px] w-full rounded-lg border border-[#E2E8F0] px-2 py-1.5 text-[12px]"
                placeholder="Add internal note…"
              />
              <button
                type="button"
                disabled={!noteDraft.trim()}
                onClick={async () => {
                  await action({ body: noteDraft, internal: true });
                  setNoteDraft("");
                }}
                className="mt-2 w-full rounded-lg border border-[#E2E8F0] py-1.5 text-[12px]"
              >
                Add note
              </button>
            </section>
          </div>
        ) : null}
      </div>

      {showTemplates ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="max-h-[80vh] w-full max-w-lg overflow-hidden rounded-xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] px-4 py-3">
              <h3 className="font-semibold text-[#003366]">
                Support utility templates
              </h3>
              <button type="button" onClick={() => setShowTemplates(false)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-[60vh] overflow-y-auto p-2" data-testid="template-picker">
              {supportTemplates.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className="mb-1 w-full rounded-lg border border-[#E2E8F0] p-3 text-left hover:bg-[#F6F8FB]"
                  onClick={() => {
                    setShowTemplates(false);
                    action({ action: "send_template", template_id: t.id });
                  }}
                >
                  <p className="text-[13px] font-medium text-[#003366]">{t.name}</p>
                  <p className="mt-1 line-clamp-3 text-[12px] text-slate-500">
                    {t.body.replace(/\{\{1\}\}/g, chat?.display_name || "Customer")}
                  </p>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

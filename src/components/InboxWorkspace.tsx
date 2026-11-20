"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Search,
  Star,
  Send,
  Sparkles,
  StickyNote,
  Reply,
  ChevronDown,
  AlertTriangle,
} from "lucide-react";
import { cn, priorityLabel, relativeTime, slaInfo } from "@/lib/utils";
import { CANNED_REPLIES, fillTemplate } from "@/lib/templates";
import {
  statusLabel,
  type ChannelKind,
  type StatusBucket,
  type TimelineMessage,
} from "@/lib/conversation";
import { StatusPill } from "@/components/StatusPill";
import { ChannelIcon } from "@/components/ChannelIcon";

const VIEWS = [
  { id: "my_open", label: "My open" },
  { id: "unassigned", label: "Unassigned queue" },
  { id: "sla", label: "SLA / due today" },
  { id: "waiting_customer", label: "Waiting on customer" },
  { id: "waiting_internal", label: "Waiting on us" },
  { id: "return_refund", label: "Return & Refund" },
  { id: "whatsapp", label: "WhatsApp" },
  { id: "all", label: "All" },
] as const;

type ListItem = {
  id: string;
  displayName: string;
  subject: string;
  preview: string;
  phone: string;
  status: StatusBucket;
  odooStage: string;
  tags: string[];
  priority: number;
  assignee?: string | false;
  sla_deadline?: string;
  sla_fail?: boolean;
  channels: ChannelKind[];
  updated_at: string;
  unread: number;
  primaryTicketId: number | null;
  ticketIds: number[];
};

type ConversationDetail = ListItem & {
  customerName: string;
  email: string;
  team_name: string;
  timeline: TimelineMessage[];
  tickets: {
    id: number;
    name: string;
    stage: string;
    channel: string;
    create_date: string;
    closed: boolean;
  }[];
  whatsappIds: number[];
};

type Meta = {
  teams: { id: number; name: string; stages: string[] }[];
  tags: { id: number; name: string }[];
  agents: { id: number; name: string }[];
  session: {
    displayName: string;
    agentId: number;
    role: "lead" | "agent";
    username?: string;
  };
};

export function InboxWorkspace() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const initialView = searchParams.get("view") || "my_open";

  const [view, setView] = useState(initialView);
  const [q, setQ] = useState("");
  const [team, setTeam] = useState("");
  const [tag, setTag] = useState("");
  const [priority, setPriority] = useState("");
  const [assignee, setAssignee] = useState("");
  const [items, setItems] = useState<ListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [composerMode, setComposerMode] = useState<"reply" | "note">("reply");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [notice, setNotice] = useState("");
  const [showTemplates, setShowTemplates] = useState(false);
  const [showActivity, setShowActivity] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setView(searchParams.get("view") || "my_open");
  }, [searchParams]);

  useEffect(() => {
    fetch("/api/meta")
      .then((r) => r.json())
      .then(setMeta)
      .catch(() => setError("Failed to load meta"));
  }, []);

  const loadList = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ view });
      if (q) params.set("q", q);
      if (team) params.set("team", team);
      if (tag) params.set("tag", tag);
      if (priority) params.set("priority", priority);
      if (assignee) params.set("assignee", assignee);
      const res = await fetch(`/api/conversations?${params}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setItems(data.items || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
    } finally {
      setLoading(false);
    }
  }, [view, q, team, tag, priority, assignee]);

  useEffect(() => {
    const t = setTimeout(loadList, 120);
    return () => clearTimeout(t);
  }, [loadList]);

  useEffect(() => {
    if (!selectedId && items.length) setSelectedId(items[0].id);
  }, [items, selectedId]);

  const loadDetail = useCallback(async () => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    setNotice("");
    const res = await fetch(`/api/conversations/${selectedId}`);
    const data = await res.json();
    if (res.ok) setDetail(data.conversation);
  }, [selectedId]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  const visibleTimeline = useMemo(() => {
    if (!detail) return [];
    if (showActivity) return detail.timeline;
    return detail.timeline.filter((m) => !m.is_system);
  }, [detail, showActivity]);

  const selectIndex = useCallback(
    (delta: number) => {
      if (!items.length) return;
      const idx = items.findIndex((i) => i.id === selectedId);
      const next = Math.max(0, Math.min(items.length - 1, (idx < 0 ? 0 : idx) + delta));
      setSelectedId(items[next].id);
      listRef.current
        ?.querySelector(`[data-item="${items[next].id}"]`)
        ?.scrollIntoView({ block: "nearest" });
    },
    [items, selectedId]
  );

  const ticketId = detail?.primaryTicketId;

  async function patchTicket(patch: Record<string, unknown>) {
    if (!ticketId) return;
    const res = await fetch(`/api/tickets/${ticketId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (res.ok) {
      setNotice(data.notice || "Saved locally (demo)");
      await loadList();
      await loadDetail();
    }
  }

  async function closeTicket() {
    await patchTicket({ stage: "Solved" });
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const tagName = (e.target as HTMLElement)?.tagName;
      if (tagName === "INPUT" || tagName === "TEXTAREA" || tagName === "SELECT") {
        if (e.key === "Escape") (e.target as HTMLElement).blur();
        return;
      }
      if (e.key === "j") {
        e.preventDefault();
        selectIndex(1);
      } else if (e.key === "k") {
        e.preventDefault();
        selectIndex(-1);
      } else if (e.key === "r") {
        e.preventDefault();
        setComposerMode("reply");
        composerRef.current?.focus();
      } else if (e.key === "n") {
        e.preventDefault();
        setComposerMode("note");
        composerRef.current?.focus();
      } else if (e.key === "e") {
        e.preventDefault();
        void closeTicket();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectIndex, ticketId]);

  async function sendMessage() {
    if (!ticketId || !draft.trim()) return;
    setSending(true);
    try {
      const res = await fetch(`/api/tickets/${ticketId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: draft, internal: composerMode === "note" }),
      });
      const data = await res.json();
      if (res.ok) {
        setDraft("");
        setNotice(data.notice);
        await loadList();
        await loadDetail();
      }
    } finally {
      setSending(false);
    }
  }

  async function aiSuggest() {
    if (!ticketId) return;
    setAiLoading(true);
    try {
      const res = await fetch("/api/ai/suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticketId }),
      });
      const data = await res.json();
      if (res.ok) {
        setComposerMode("reply");
        setDraft(data.body);
        setNotice(
          data.source === "gemini"
            ? "AI suggestion from Gemini"
            : `Suggested: ${data.title}`
        );
        composerRef.current?.focus();
      }
    } finally {
      setAiLoading(false);
    }
  }

  function changeView(v: string) {
    setView(v);
    setSelectedId(null);
    const params = new URLSearchParams();
    if (v !== "my_open") params.set("view", v);
    router.replace(`/inbox${params.toString() ? `?${params}` : ""}`);
  }

  const stagesForTeam = useMemo(() => {
    if (!meta || !detail) return [];
    return meta.teams.find((t) => t.name === detail.team_name)?.stages || [];
  }, [meta, detail]);

  const sla = slaInfo(detail?.sla_deadline, detail?.sla_fail);
  const primaryTicket = detail?.tickets.find((t) => t.id === detail.primaryTicketId);

  return (
    <div className="flex h-full min-h-0 flex-col text-[15px]" data-testid="inbox-workspace">
      <div className="flex flex-wrap items-center gap-2 border-b border-ws-border bg-white px-4 py-3">
        <h1 className="font-display mr-1 text-xl font-semibold text-ws-deep">Inbox</h1>
        <div className="relative min-w-[200px] flex-1 md:max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ws-muted" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name, subject, phone…"
            data-testid="inbox-search"
            className="w-full rounded-xl border border-ws-border bg-ws-bg py-2.5 pl-9 pr-3 text-[15px] outline-none ring-ws-blue/25 focus:ring-2"
          />
        </div>
        <select
          value={team}
          onChange={(e) => setTeam(e.target.value)}
          className="rounded-xl border border-ws-border bg-white px-3 py-2.5 text-[13px]"
          data-testid="filter-team"
        >
          <option value="">All teams</option>
          {meta?.teams.map((t) => (
            <option key={t.id} value={t.name}>
              {t.name}
            </option>
          ))}
        </select>
        <select
          value={tag}
          onChange={(e) => setTag(e.target.value)}
          className="hidden rounded-xl border border-ws-border bg-white px-3 py-2.5 text-[13px] sm:block"
        >
          <option value="">All tags</option>
          {meta?.tags.map((t) => (
            <option key={t.id} value={t.name}>
              {t.name}
            </option>
          ))}
        </select>
        <select
          value={priority}
          onChange={(e) => setPriority(e.target.value)}
          className="hidden rounded-xl border border-ws-border bg-white px-3 py-2.5 text-[13px] md:block"
        >
          <option value="">Priority</option>
          <option value="0">Low</option>
          <option value="1">Normal</option>
          <option value="2">High</option>
          <option value="3">Urgent</option>
        </select>
        {meta?.session?.role === "lead" ? (
          <select
            value={assignee}
            onChange={(e) => setAssignee(e.target.value)}
            className="hidden rounded-xl border border-ws-border bg-white px-3 py-2.5 text-[13px] lg:block"
            data-testid="filter-assignee"
          >
            <option value="">All agents</option>
            <option value="unassigned">Unassigned queue</option>
            {meta?.agents.map((a) => (
              <option key={a.id} value={a.name}>
                {a.name}
              </option>
            ))}
          </select>
        ) : null}
      </div>

      <div className="flex gap-1.5 overflow-x-auto border-b border-ws-border bg-white px-3 py-2 md:px-4">
        {VIEWS.map((v) => (
          <button
            key={v.id}
            type="button"
            onClick={() => changeView(v.id)}
            data-testid={`view-${v.id}`}
            className={cn(
              "whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] font-medium transition",
              view === v.id
                ? "bg-ws-blue text-white"
                : "bg-ws-bg text-ws-muted hover:text-ws-deep"
            )}
          >
            {v.label}
          </button>
        ))}
        <span className="ml-auto hidden items-center text-[12px] text-ws-muted md:flex">
          j/k · r reply · n note · e done
        </span>
      </div>

      {notice ? (
        <div className="border-b border-ws-tint bg-ws-tint/50 px-4 py-2 text-[13px] text-ws-deep">
          {notice}
        </div>
      ) : null}

      <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[320px_1fr] xl:grid-cols-[320px_1fr_300px]">
        {/* list */}
        <div
          ref={listRef}
          className="min-h-0 overflow-y-auto border-r border-ws-border bg-white"
          data-testid="inbox-list"
        >
          {loading ? (
            <p className="p-5 text-ws-muted">Loading…</p>
          ) : error ? (
            <p className="p-5 text-ws-red">{error}</p>
          ) : items.length === 0 ? (
            <p className="p-5 text-ws-muted">No conversations in this view.</p>
          ) : (
            items.map((item) => {
              const active = item.id === selectedId;
              const s = slaInfo(item.sla_deadline, item.sla_fail);
              return (
                <button
                  key={item.id}
                  type="button"
                  data-item={item.id}
                  data-testid={`inbox-item-${item.id}`}
                  onClick={() => setSelectedId(item.id)}
                  className={cn(
                    "block w-full border-b border-ws-border px-4 py-3.5 text-left transition",
                    active ? "bg-[var(--ws-row-active)]" : "hover:bg-ws-bg/80"
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="truncate text-[15px] font-semibold text-ws-deep">
                      {item.displayName}
                    </p>
                    <span className="shrink-0 text-[12px] text-ws-muted">
                      {relativeTime(item.updated_at)}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[14px] text-ws-deep/80">
                    {item.subject}
                  </p>
                  <p className="mt-1 line-clamp-2 text-[13px] leading-snug text-ws-muted">
                    {item.preview}
                  </p>
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    <StatusPill status={item.status} />
                    {item.channels.slice(0, 2).map((ch) => (
                      <span
                        key={ch}
                        className="inline-flex items-center rounded-full border border-ws-border bg-white px-1.5 py-0.5"
                        title={ch}
                      >
                        <ChannelIcon channel={ch} />
                      </span>
                    ))}
                    {s.breached ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-[12px] font-medium text-ws-red">
                        <AlertTriangle className="h-3 w-3" />
                        SLA
                      </span>
                    ) : null}
                    {item.unread ? (
                      <span className="rounded-full bg-ws-blue px-1.5 py-0.5 text-[11px] text-white">
                        {item.unread}
                      </span>
                    ) : null}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* thread */}
        <div className="flex min-h-0 flex-col bg-ws-bg" data-testid="conversation-pane">
          {detail ? (
            <>
              <div className="border-b border-ws-border bg-white px-5 py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="font-display text-lg font-semibold text-ws-deep">
                      {detail.displayName}
                    </h2>
                    <p className="mt-0.5 text-[15px] text-ws-deep/80">{detail.subject}</p>
                    <p className="mt-1 text-[13px] text-ws-muted">
                      {detail.phone}
                      {detail.team_name ? ` · ${detail.team_name}` : ""}
                      {detail.ticketIds.length > 1
                        ? ` · ${detail.ticketIds.length} linked tickets merged`
                        : ""}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-2">
                    <StatusPill status={detail.status} />
                    <div className="flex items-center gap-0.5">
                      {[0, 1, 2, 3].map((p) => (
                        <button
                          key={p}
                          type="button"
                          title={priorityLabel(p as 0 | 1 | 2 | 3)}
                          onClick={() => patchTicket({ priority: p })}
                          className="p-0.5"
                        >
                          <Star
                            className={cn(
                              "h-4 w-4",
                              detail.priority >= p
                                ? "fill-amber-400 text-amber-400"
                                : "text-ws-border"
                            )}
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <label className="mt-3 inline-flex cursor-pointer items-center gap-2 text-[13px] text-ws-muted">
                  <input
                    type="checkbox"
                    checked={showActivity}
                    onChange={(e) => setShowActivity(e.target.checked)}
                    data-testid="show-activity"
                    className="rounded border-ws-border"
                  />
                  Show activity (stage changes & system notices)
                </label>
              </div>

              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-5 md:px-6">
                {visibleTimeline.map((m) => (
                  <div
                    key={m.id}
                    className={cn(
                      "max-w-[88%] rounded-2xl px-4 py-3 shadow-sm animate-fade-up",
                      m.is_system
                        ? "mx-auto max-w-[94%] border border-dashed border-ws-border bg-transparent text-center"
                        : m.is_internal
                          ? "bubble-note mx-auto max-w-[94%]"
                          : m.author_type === "customer"
                            ? "bubble-customer"
                            : "bubble-agent ml-auto"
                    )}
                    data-testid={
                      m.is_system
                        ? "system-message"
                        : m.is_internal
                          ? "internal-note"
                          : "message-bubble"
                    }
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-3 text-[12px] text-ws-muted">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        {!m.is_system ? (
                          <ChannelIcon channel={m.channel} />
                        ) : null}
                        {m.is_internal
                          ? `Internal · ${m.author}`
                          : m.is_system
                            ? "Activity"
                            : m.author}
                      </span>
                      <span>{relativeTime(m.date)}</span>
                    </div>
                    <p
                      className={cn(
                        "whitespace-pre-wrap leading-relaxed",
                        m.is_system ? "text-[13px] text-ws-muted" : "text-[15px]"
                      )}
                    >
                      {m.body}
                    </p>
                  </div>
                ))}
              </div>

              {ticketId ? (
                <div
                  className="border-t border-ws-border bg-white p-4"
                  data-testid="composer"
                >
                  <div className="mb-2.5 flex flex-wrap items-center gap-2">
                    <div className="inline-flex rounded-xl border border-ws-border p-0.5 text-[13px]">
                      <button
                        type="button"
                        onClick={() => setComposerMode("reply")}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5",
                          composerMode === "reply"
                            ? "bg-ws-blue text-white"
                            : "text-ws-muted"
                        )}
                        data-testid="composer-reply"
                      >
                        <Reply className="h-3.5 w-3.5" /> Reply
                      </button>
                      <button
                        type="button"
                        onClick={() => setComposerMode("note")}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5",
                          composerMode === "note"
                            ? "bg-amber-500 text-white"
                            : "text-ws-muted"
                        )}
                        data-testid="composer-note"
                      >
                        <StickyNote className="h-3.5 w-3.5" /> Note
                      </button>
                    </div>

                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setShowTemplates((v) => !v)}
                        className="inline-flex items-center gap-1 rounded-xl border border-ws-border px-3 py-1.5 text-[13px] text-ws-muted hover:bg-ws-bg"
                        data-testid="templates-btn"
                      >
                        Templates <ChevronDown className="h-3.5 w-3.5" />
                      </button>
                      {showTemplates ? (
                        <div className="absolute bottom-full left-0 z-20 mb-1 w-60 rounded-xl border border-ws-border bg-white py-1 shadow-soft">
                          {CANNED_REPLIES.map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              className="block w-full px-3 py-2.5 text-left text-[13px] hover:bg-ws-bg"
                              onClick={() => {
                                setDraft(
                                  fillTemplate(t.body, {
                                    name: detail.displayName,
                                    agent: meta?.session.displayName || "Satya",
                                    status: "In transit",
                                    eta: "2–3 business days",
                                  })
                                );
                                setShowTemplates(false);
                                setComposerMode("reply");
                              }}
                            >
                              {t.title}
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>

                    <button
                      type="button"
                      onClick={aiSuggest}
                      disabled={aiLoading}
                      data-testid="ai-suggest"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-ws-tint2 bg-ws-tint px-3 py-1.5 text-[13px] font-medium text-ws-blue hover:bg-ws-tint2 disabled:opacity-60"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {aiLoading ? "Suggesting…" : "AI suggest"}
                    </button>
                  </div>

                  <textarea
                    ref={composerRef}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    rows={4}
                    placeholder={
                      composerMode === "note"
                        ? "Internal note (not visible to customer)…"
                        : "Write a reply…"
                    }
                    data-testid="composer-input"
                    className={cn(
                      "w-full resize-none rounded-2xl border px-4 py-3 text-[15px] leading-relaxed outline-none ring-ws-blue/25 focus:ring-2",
                      composerMode === "note"
                        ? "border-amber-200 bg-[var(--ws-note)]"
                        : "border-ws-border bg-ws-bg"
                    )}
                  />
                  <div className="mt-2.5 flex justify-end">
                    <button
                      type="button"
                      onClick={sendMessage}
                      disabled={sending || !draft.trim()}
                      data-testid="composer-send"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-ws-blue px-4 py-2.5 text-[14px] font-semibold text-white hover:bg-ws-mid disabled:opacity-50"
                    >
                      <Send className="h-4 w-4" />
                      {sending ? "Saving…" : composerMode === "note" ? "Add note" : "Send"}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="border-t border-ws-border bg-white p-4 text-[13px] text-ws-muted">
                  WhatsApp-only thread (no Odoo ticket yet). Demo replies need a linked ticket.
                </div>
              )}
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center text-ws-muted">
              Select a conversation
            </div>
          )}
        </div>

        {/* right panel */}
        <div
          className="hidden min-h-0 overflow-y-auto border-l border-ws-border bg-white xl:block"
          data-testid="right-panel"
        >
          {detail ? (
            <div className="space-y-6 p-5 animate-fade-up">
              <section>
                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-ws-muted">
                  Customer
                </h3>
                <p className="mt-1.5 text-[15px] font-semibold text-ws-deep">
                  {detail.displayName}
                </p>
                <p className="text-[13px] text-ws-muted">{detail.phone}</p>
                <p className="text-[13px] text-ws-muted">{detail.email}</p>
              </section>

              <section>
                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-ws-muted">
                  Status
                </h3>
                <div className="mt-2">
                  <StatusPill status={detail.status} />
                </div>
                <p className="mt-2 text-[13px] text-ws-muted">
                  Odoo stage:{" "}
                  <span className="text-ws-deep">{detail.odooStage}</span>
                </p>
                {ticketId ? (
                  <label className="mt-3 block text-[13px] text-ws-muted">
                    Change stage
                    <select
                      value={detail.odooStage}
                      onChange={(e) => patchTicket({ stage: e.target.value })}
                      data-testid="stage-select"
                      className="mt-1 w-full rounded-xl border border-ws-border px-3 py-2.5 text-[14px]"
                    >
                      {stagesForTeam.map((s) => (
                        <option key={s} value={s}>
                          {s} → {statusLabel(
                            // local map for preview labels
                            s === "Follow-Up Pending Customer" || s === "Waiting" || s === "On Hold"
                              ? "waiting_customer"
                              : s === "Follow-Up Pending Internal" || s === "Return & Refund" || s === "Assigned"
                                ? "waiting_us"
                                : ["Solved", "Closed", "Cancelled", "Converted", "Done"].includes(s)
                                  ? "done"
                                  : "open"
                          )}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {ticketId ? (
                  <label className="mt-3 block text-[13px] text-ws-muted">
                    Assignee
                    <select
                      value={
                        meta?.agents.find((a) => a.name === detail.assignee)?.id || ""
                      }
                      onChange={(e) => {
                        const id = e.target.value ? Number(e.target.value) : false;
                        const agent = meta?.agents.find((a) => a.id === id);
                        patchTicket({
                          user_id: id,
                          user_name: agent?.name || false,
                        });
                      }}
                      data-testid="assignee-select"
                      className="mt-1 w-full rounded-xl border border-ws-border px-3 py-2.5 text-[14px]"
                    >
                      <option value="">Unassigned</option>
                      {meta?.agents.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                <div className="mt-3">
                  <p className="text-[13px] text-ws-muted">SLA</p>
                  <p
                    className={cn(
                      "mt-0.5 text-[14px] font-medium",
                      sla.tone === "danger"
                        ? "text-ws-red"
                        : sla.tone === "warn"
                          ? "text-amber-600"
                          : "text-ws-deep"
                    )}
                    data-testid="sla-countdown"
                  >
                    {sla.label}
                  </p>
                </div>
                <div className="mt-3">
                  <p className="text-[13px] text-ws-muted">Tags</p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {detail.tags.map((t) => (
                      <span
                        key={t}
                        className="rounded-full bg-ws-tint px-2.5 py-0.5 text-[12px] font-medium text-ws-blue"
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                </div>
                {ticketId ? (
                  <button
                    type="button"
                    onClick={closeTicket}
                    data-testid="close-ticket"
                    className="mt-5 w-full rounded-xl border border-ws-border py-2.5 text-[14px] font-medium text-ws-deep hover:bg-ws-bg"
                  >
                    Mark done (e)
                  </button>
                ) : null}
              </section>

              <section>
                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-ws-muted">
                  Linked records
                </h3>
                <p className="mt-1 text-[12px] text-ws-muted">
                  Merged into one thread for this customer
                </p>
                <ul className="mt-2 space-y-2">
                  {detail.tickets.map((t) => (
                    <li
                      key={t.id}
                      className="rounded-xl border border-ws-border px-3 py-2.5"
                    >
                      <div className="flex items-center gap-1.5 text-[12px] text-ws-muted">
                        <ChannelIcon
                          channel={
                            t.channel === "whatsapp"
                              ? "whatsapp"
                              : t.channel === "phone"
                                ? "phone"
                                : "email"
                          }
                        />
                        #{t.id} · {t.stage}
                      </div>
                      <p className="mt-0.5 truncate text-[13px] text-ws-deep">
                        {t.name}
                      </p>
                    </li>
                  ))}
                  {!detail.tickets.length && detail.whatsappIds?.length ? (
                    <li className="text-[13px] text-ws-muted">WhatsApp chat only</li>
                  ) : null}
                </ul>
                {primaryTicket && primaryTicket.name !== detail.subject ? (
                  <p className="mt-3 rounded-xl bg-ws-bg px-3 py-2 text-[12px] leading-relaxed text-ws-muted">
                    <span className="font-medium text-ws-deep">Odoo title was: </span>
                    {primaryTicket.name}
                  </p>
                ) : null}
              </section>
            </div>
          ) : (
            <div className="p-5 text-ws-muted">Select a conversation</div>
          )}
        </div>
      </div>
    </div>
  );
}

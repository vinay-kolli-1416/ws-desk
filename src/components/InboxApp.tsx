"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Search,
  SlidersHorizontal,
  Mail,
  MessageCircle,
  Send,
  Sparkles,
  FileText,
  PanelRight,
  X,
  Command,
  Lock,
} from "lucide-react";
import { cn, relativeTime, priorityLabel, formatIst, deliveryTicks } from "@/lib/utils";
import { statusLabel, type SimpleStatus } from "@/lib/unified-inbox";

type Meta = {
  stages: { id: number; name: string; fold: boolean; team_ids: number[]; sequence: number }[];
  teams: { id: number; name: string; stage_ids: number[] }[];
  tag_taxonomy: { id: number; name: string; group: string; canonical: string }[];
  canned_responses: { id: number; source: string; substitution: string }[];
  mail_templates: { id: number; name: string; subject: string; body_text: string }[];
  wa_templates: { id: number; name: string; body: string; category: string }[];
  agents: { id: number; name: string; first_name: string; online: boolean }[];
  session: { displayName: string; agentId: number; role: "lead" | "agent" };
};

type Row = {
  id: string;
  display_name: string;
  subject: string;
  preview: string;
  channel: "email" | "whatsapp" | "both";
  status: SimpleStatus;
  updated_at: string;
  alert: boolean;
  primary_ticket_id: number | null;
  primary_chat_id: number | null;
  ticket_ids: number[];
  chat_ids: number[];
  assignee: string | null;
  team_name: string | null;
  priority: number;
  stage_name: string | null;
  window_status: string | null;
  tags: string[];
};

type Conversation = Row & {
  timeline: {
    id: string;
    date: string;
    author: string;
    role: string;
    body: string;
    channel: string;
    internal: boolean;
    is_system: boolean;
    delivery?: string;
  }[];
  tickets: {
    id: number;
    ticket_ref: string;
    clean_subject: string;
    stage_name: string;
    stage_fold: boolean;
    priority: number;
    tags: string[];
    tag_groups: { tag: string; group: string; canonical: string }[];
    user_id: number | false;
    user_name: string | false;
    team_id: number;
    team_name: string;
    sla_fail: boolean;
    sla_status: string;
    sla_deadline?: string;
    sla_policies: { name: string; target: string; status: string; deadline?: string }[];
    masked_phone: string;
    masked_email: string;
    linked_orders: { name: string; state?: string; amount_total?: number; awb?: string }[];
  }[];
  chats: {
    id: number;
    display_name: string;
    masked_phone: string;
    account_label: string;
    chat_status: string;
    window_status: string;
    assigned_user_id: number | false;
    assigned_user_name: string | false;
    tags: string[];
    ws_known_order?: string;
    ws_known_product?: string;
    link_candidates: {
      ticket_id: number;
      ticket_ref: string;
      clean_subject: string;
      stage_name: string;
      stage_fold: boolean;
      reasons: string[];
    }[];
  }[];
};

const TABS: { id: string; label: string }[] = [
  { id: "needs_reply", label: "Needs reply" },
  { id: "waiting", label: "Waiting" },
  { id: "done", label: "Done" },
  { id: "all", label: "All" },
];

export function InboxApp() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [tab, setTab] = useState("needs_reply");
  const [q, setQ] = useState("");
  const [filters, setFilters] = useState({
    team: "",
    tag: "",
    priority: "",
    assignee: "",
    stage: "",
    channel: "",
  });
  const [filterOpen, setFilterOpen] = useState(false);
  const [items, setItems] = useState<Row[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [conv, setConv] = useState<Conversation | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [composerMode, setComposerMode] = useState<"reply" | "note">("reply");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showSystem, setShowSystem] = useState(false);
  const timelineRef = useRef<HTMLDivElement>(null);
  const filterRef = useRef<HTMLDivElement>(null);

  const isLead = meta?.session?.role === "lead";
  const ticket = conv?.tickets?.[0] || null;
  const chat = conv?.chats?.[0] || null;
  const windowExpired =
    Boolean(chat) &&
    (chat?.window_status === "expired" ||
      chat?.chat_status === "missed" ||
      chat?.chat_status === "closed");
  const activeFilterCount = Object.values(filters).filter(Boolean).length;

  useEffect(() => {
    fetch("/api/meta")
      .then((r) => r.json())
      .then(setMeta)
      .catch(() => {});
  }, []);

  const loadList = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({ tab });
    if (q) params.set("q", q);
    Object.entries(filters).forEach(([k, v]) => v && params.set(k, v));
    const res = await fetch(`/api/inbox?${params}`);
    const data = await res.json();
    setItems(data.items || []);
    setCounts(data.counts || {});
    setLoading(false);
  }, [tab, q, filters]);

  useEffect(() => {
    const t = setTimeout(loadList, 120);
    return () => clearTimeout(t);
  }, [loadList]);

  useEffect(() => {
    if (!selectedId && items.length) setSelectedId(items[0].id);
  }, [items, selectedId]);

  const loadDetail = useCallback(async () => {
    if (!selectedId) {
      setConv(null);
      return;
    }
    const res = await fetch(`/api/inbox/${encodeURIComponent(selectedId)}`);
    const data = await res.json();
    if (res.ok) {
      setConv(data.conversation);
      setNotice("");
      setMenuOpen(false);
    }
  }, [selectedId]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    if (timelineRef.current) {
      timelineRef.current.scrollTop = timelineRef.current.scrollHeight;
    }
  }, [conv?.id, conv?.timeline?.length, showSystem]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
      if (e.key === "Escape") {
        setCmdOpen(false);
        setFilterOpen(false);
        setShowTemplates(false);
        setMenuOpen(false);
      }
    }
    function onClick(e: MouseEvent) {
      if (filterRef.current && !filterRef.current.contains(e.target as Node)) {
        setFilterOpen(false);
      }
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onClick);
    };
  }, []);

  const timeline = useMemo(() => {
    if (!conv) return [];
    if (showSystem) return conv.timeline;
    return conv.timeline.filter((m) => !m.is_system);
  }, [conv, showSystem]);

  const teamStages = useMemo(() => {
    if (!meta || !ticket) return meta?.stages || [];
    return meta.stages
      .filter((s) => s.team_ids.includes(ticket.team_id))
      .sort((a, b) => a.sequence - b.sequence);
  }, [meta, ticket]);

  const tagGroups = useMemo(() => {
    const map = new Map<string, { name: string; canonical: string }[]>();
    for (const t of meta?.tag_taxonomy || []) {
      if (!map.has(t.group)) map.set(t.group, []);
      map.get(t.group)!.push({ name: t.name, canonical: t.canonical });
    }
    return [...map.entries()];
  }, [meta]);

  async function refresh() {
    await loadList();
    await loadDetail();
  }

  async function patchTicket(body: Record<string, unknown>) {
    if (!ticket) return;
    const res = await fetch(`/api/tickets/${ticket.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    setNotice(data.notice || data.error || "");
    await refresh();
  }

  async function chatAction(body: Record<string, unknown>) {
    if (!chat) return;
    const res = await fetch(`/api/whatsapp/${chat.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    setNotice(data.notice || data.error || "");
    await refresh();
  }

  async function send() {
    if (!draft.trim()) return;
    const isNote = composerMode === "note";
    // WA-only free-text blocked when window expired
    if (!isNote && chat && !ticket && windowExpired) {
      setNotice("24-hour window closed — send a template instead.");
      setShowTemplates(true);
      return;
    }
    setSending(true);
    try {
      const preferWhatsApp =
        !isNote &&
        chat &&
        chat.window_status === "active" &&
        (conv?.channel === "whatsapp" || (!ticket && !!chat));

      if (preferWhatsApp && chat) {
        await chatAction({ body: draft, internal: false });
      } else if (ticket) {
        const res = await fetch(`/api/tickets/${ticket.id}/messages`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ body: draft, internal: isNote }),
        });
        const data = await res.json();
        setNotice(data.notice || data.error || "");
        await refresh();
      } else if (chat) {
        await chatAction({ body: draft, internal: isNote });
      }
      setDraft("");
    } finally {
      setSending(false);
    }
  }

  async function aiSuggest() {
    if (!ticket) return;
    const res = await fetch("/api/ai/suggest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ticketId: ticket.id, subject: ticket.clean_subject }),
    });
    const data = await res.json();
    if (data.suggestion || data.body) {
      setDraft(data.suggestion || data.body);
      setComposerMode("reply");
    }
  }

  const linkedChip =
    ticket && chat
      ? `#${ticket.ticket_ref}`
      : chat?.link_candidates?.find((l) => !l.stage_fold)?.ticket_ref
        ? `#${chat.link_candidates.find((l) => !l.stage_fold)!.ticket_ref}`
        : ticket
          ? `#${ticket.ticket_ref}`
          : null;

  return (
    <div className="flex h-full min-h-0 bg-[#F7F9FC]" data-testid="inbox-app">
      {/* List */}
      <div
        className={cn(
          "flex w-full shrink-0 flex-col border-r border-slate-200/80 bg-white md:w-[360px]",
          selectedId ? "hidden md:flex" : "flex"
        )}
      >
        <div className="shrink-0 space-y-3 border-b border-slate-100 px-4 py-3">
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search…"
                data-testid="inbox-search"
                className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50/80 pl-9 pr-3 text-sm outline-none transition focus:border-[#004E91]/40 focus:bg-white focus:ring-2 focus:ring-[#004E91]/15"
              />
            </div>
            <div className="relative" ref={filterRef}>
              <button
                type="button"
                data-testid="filter-button"
                onClick={() => setFilterOpen((v) => !v)}
                className={cn(
                  "inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-sm transition",
                  activeFilterCount
                    ? "border-[#004E91]/30 bg-[#EFF6FF] text-[#004E91]"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                )}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Filter
                {activeFilterCount ? (
                  <span className="rounded-full bg-[#004E91] px-1.5 text-[10px] text-white">
                    {activeFilterCount}
                  </span>
                ) : null}
              </button>
              {filterOpen ? (
                <div
                  className="absolute right-0 z-30 mt-2 w-64 rounded-2xl border border-slate-200 bg-white p-3 shadow-xl"
                  data-testid="filter-popover"
                >
                  <FilterSelect
                    label="Team"
                    value={filters.team}
                    onChange={(v) => setFilters((f) => ({ ...f, team: v }))}
                    options={(meta?.teams || []).map((t) => [t.name, t.name])}
                  />
                  <FilterSelect
                    label="Stage"
                    value={filters.stage}
                    onChange={(v) => setFilters((f) => ({ ...f, stage: v }))}
                    options={(meta?.stages || [])
                      .filter((s) => !s.fold)
                      .map((s) => [s.name, s.name])}
                  />
                  <FilterSelect
                    label="Priority"
                    value={filters.priority}
                    onChange={(v) => setFilters((f) => ({ ...f, priority: v }))}
                    options={[
                      ["0", "Low"],
                      ["1", "Medium"],
                      ["2", "High"],
                      ["3", "Urgent"],
                    ]}
                  />
                  {isLead ? (
                    <FilterSelect
                      label="Assignee"
                      value={filters.assignee}
                      onChange={(v) => setFilters((f) => ({ ...f, assignee: v }))}
                      options={[
                        ["unassigned", "Unassigned"],
                        ...(meta?.agents || []).map((a) => [a.name, a.first_name] as [string, string]),
                      ]}
                    />
                  ) : null}
                  <FilterSelect
                    label="Channel"
                    value={filters.channel}
                    onChange={(v) => setFilters((f) => ({ ...f, channel: v }))}
                    options={[
                      ["email", "Email"],
                      ["whatsapp", "WhatsApp"],
                    ]}
                  />
                  <FilterSelect
                    label="Tag"
                    value={filters.tag}
                    onChange={(v) => setFilters((f) => ({ ...f, tag: v }))}
                    options={(meta?.tag_taxonomy || []).map((t) => [t.name, t.canonical || t.name])}
                  />
                  <button
                    type="button"
                    className="mt-2 w-full rounded-lg py-1.5 text-xs text-slate-500 hover:bg-slate-50"
                    onClick={() =>
                      setFilters({
                        team: "",
                        tag: "",
                        priority: "",
                        assignee: "",
                        stage: "",
                        channel: "",
                      })
                    }
                  >
                    Clear filters
                  </button>
                </div>
              ) : null}
            </div>
            <button
              type="button"
              title="Command palette (⌘K)"
              onClick={() => setCmdOpen(true)}
              className="hidden h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-50 sm:flex"
            >
              <Command className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex gap-1 overflow-x-auto pb-0.5">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                data-testid={`tab-${t.id}`}
                onClick={() => setTab(t.id)}
                className={cn(
                  "whitespace-nowrap rounded-full px-3 py-1.5 text-[13px] font-medium transition",
                  tab === t.id
                    ? "bg-[#004E91] text-white shadow-sm"
                    : "text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                )}
              >
                {t.label}
                {counts[t.id] != null ? (
                  <span className="ml-1.5 opacity-70">{counts[t.id]}</span>
                ) : null}
              </button>
            ))}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto" data-testid="inbox-list">
          {loading ? (
            <p className="p-6 text-sm text-slate-400">Loading…</p>
          ) : items.length === 0 ? (
            <p className="p-6 text-sm text-slate-400">Nothing here</p>
          ) : (
            items.map((item) => (
              <button
                key={item.id}
                type="button"
                data-testid={`inbox-row-${item.id}`}
                onClick={() => setSelectedId(item.id)}
                className={cn(
                  "flex w-full gap-3 border-b border-slate-50 px-4 py-3.5 text-left transition",
                  selectedId === item.id
                    ? "bg-[#F0F7FF]"
                    : "hover:bg-slate-50/80"
                )}
              >
                <div className="relative mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#DCEBFA] text-[13px] font-semibold text-[#004E91]">
                  {item.display_name.slice(0, 1)}
                  {item.alert ? (
                    <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-[#E83848] ring-2 ring-white" />
                  ) : null}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-[14px] font-semibold text-[#0f1c2e]">
                      {item.display_name}
                    </span>
                    <span className="ml-auto shrink-0 text-[11px] text-slate-400">
                      {relativeTime(item.updated_at)}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[13px] text-slate-600">
                    {item.subject}
                  </p>
                  <div className="mt-1.5 flex items-center gap-2">
                    <ChannelIcon channel={item.channel} />
                    <StatusDot status={item.status} />
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Thread */}
      <div
        className={cn(
          "min-w-0 flex-1 flex-col bg-[#F7F9FC]",
          selectedId ? "flex" : "hidden md:flex"
        )}
        data-testid="conversation-pane"
      >
        {!conv ? (
          <div className="flex flex-1 items-center justify-center text-sm text-slate-400">
            Select a conversation
          </div>
        ) : (
          <>
            <header className="flex shrink-0 items-center gap-3 border-b border-slate-200/80 bg-white/90 px-4 py-3 backdrop-blur">
              <button
                type="button"
                className="rounded-lg px-2 py-1 text-sm text-slate-500 md:hidden"
                onClick={() => setSelectedId(null)}
              >
                ←
              </button>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2
                    className="truncate text-[15px] font-semibold text-[#0f1c2e]"
                    data-testid="conv-customer"
                  >
                    {conv.display_name}
                  </h2>
                  {linkedChip ? (
                    <span
                      className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500"
                      data-testid="linked-chip"
                    >
                      linked to {linkedChip}
                    </span>
                  ) : null}
                </div>
                <p className="truncate text-[13px] text-slate-500" data-testid="conv-subject">
                  {conv.subject}
                </p>
              </div>

              {ticket ? (
                <select
                  value={ticket.stage_name}
                  onChange={(e) => patchTicket({ stage_name: e.target.value })}
                  data-testid="status-select"
                  className="hidden max-w-[180px] rounded-xl border border-slate-200 bg-white px-2 py-1.5 text-[12px] sm:block"
                >
                  {teamStages.map((s) => (
                    <option key={s.id} value={s.name}>
                      {s.name}
                    </option>
                  ))}
                </select>
              ) : chat ? (
                <span className="hidden rounded-full bg-slate-100 px-2.5 py-1 text-[12px] text-slate-600 sm:inline">
                  {chat.chat_status.replace(/_/g, " ")}
                </span>
              ) : null}

              {ticket ? (
                <select
                  value={ticket.user_id || ""}
                  onChange={(e) => {
                    const id = Number(e.target.value);
                    const agent = meta?.agents.find((a) => a.id === id);
                    patchTicket({
                      user_id: id || false,
                      user_name: agent?.name || false,
                    });
                  }}
                  data-testid="assign-select"
                  className="h-8 max-w-[120px] rounded-full border border-slate-200 bg-white px-2 text-[12px]"
                  title="Assign"
                >
                  <option value="">Assign</option>
                  {meta?.agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.first_name}
                    </option>
                  ))}
                </select>
              ) : null}

              <button
                type="button"
                data-testid="details-toggle"
                onClick={() => setDetailsOpen((v) => !v)}
                className={cn(
                  "inline-flex h-8 items-center gap-1 rounded-xl border px-2.5 text-[12px] transition",
                  detailsOpen
                    ? "border-[#004E91]/30 bg-[#EFF6FF] text-[#004E91]"
                    : "border-slate-200 text-slate-600 hover:bg-slate-50"
                )}
              >
                <PanelRight className="h-3.5 w-3.5" />
                Details
              </button>

              <div className="relative">
                <button
                  type="button"
                  data-testid="more-menu"
                  onClick={() => setMenuOpen((v) => !v)}
                  className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-50"
                >
                  ⋯
                </button>
                {menuOpen ? (
                  <div className="absolute right-0 z-20 mt-1 w-48 rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
                    {ticket ? (
                      <>
                        <MenuItem onClick={() => patchTicket({ stage_name: "Solved" })}>
                          Mark solved
                        </MenuItem>
                        <MenuItem onClick={() => patchTicket({ stage_name: "Cancelled" })}>
                          Cancel ticket
                        </MenuItem>
                        <MenuItem
                          onClick={() => {
                            const target = prompt("Merge into ticket id?");
                            if (target) patchTicket({ merge_into: Number(target) });
                          }}
                        >
                          Merge into…
                        </MenuItem>
                      </>
                    ) : null}
                    {chat ? (
                      <>
                        <MenuItem onClick={() => chatAction({ action: "assign_me" })}>
                          Assign chat to me
                        </MenuItem>
                        <MenuItem onClick={() => chatAction({ action: "close" })}>
                          Close chat
                        </MenuItem>
                        <MenuItem onClick={() => chatAction({ action: "reopen" })}>
                          Reopen chat
                        </MenuItem>
                        <MenuItem onClick={() => chatAction({ action: "create_ticket" })}>
                          Create ticket from chat
                        </MenuItem>
                      </>
                    ) : null}
                    <MenuItem onClick={() => setShowSystem((v) => !v)}>
                      {showSystem ? "Hide" : "Show"} system activity
                    </MenuItem>
                  </div>
                ) : null}
              </div>
            </header>

            <div
              ref={timelineRef}
              className="min-h-0 flex-1 overflow-y-auto px-4 py-5 md:px-8"
              data-testid="timeline"
            >
              <div className="mx-auto flex max-w-2xl flex-col gap-3">
                {timeline.map((m) => {
                  if (m.is_system) {
                    return (
                      <div key={m.id} className="text-center text-[11px] text-slate-400">
                        {m.body.slice(0, 100)}
                      </div>
                    );
                  }
                  const mine = m.role !== "customer";
                  return (
                    <div
                      key={m.id}
                      className={cn(
                        "max-w-[85%] rounded-2xl px-4 py-3 text-[14px] leading-relaxed shadow-sm",
                        m.internal
                          ? "self-end border border-amber-100 bg-[#FFFBEB] text-amber-950"
                          : mine
                            ? m.channel === "whatsapp"
                              ? "self-end bg-[#DCF8C6] text-slate-800"
                              : "self-end bg-[#EFF6FF] text-slate-800"
                            : "self-start border border-slate-200/80 bg-white text-slate-800"
                      )}
                    >
                      <div className="mb-1 flex items-center gap-1.5 text-[11px] text-slate-500">
                        {m.internal ? <Lock className="h-3 w-3" /> : null}
                        <span className="font-medium">{m.author}</span>
                        {m.channel === "whatsapp" ? (
                          <MessageCircle className="h-3 w-3 opacity-60" />
                        ) : m.channel === "email" ? (
                          <Mail className="h-3 w-3 opacity-60" />
                        ) : null}
                        <span className="ml-auto">{relativeTime(m.date)}</span>
                        {mine && m.delivery ? (
                          <span className="text-sky-500">{deliveryTicks(m.delivery)}</span>
                        ) : null}
                      </div>
                      <div className="whitespace-pre-wrap">{m.body}</div>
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

            {/* Composer */}
            <div className="shrink-0 border-t border-slate-200/80 bg-white px-4 py-3 md:px-6">
              {windowExpired && composerMode === "reply" && chat ? (
                <div
                  className="mb-2 flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-[12px] text-amber-900"
                  data-testid="window-hint"
                >
                  <span>WhatsApp 24h window closed — send an approved template.</span>
                  <button
                    type="button"
                    data-testid="open-templates"
                    onClick={() => setShowTemplates(true)}
                    className="rounded-lg bg-[#004E91] px-2.5 py-1 font-medium text-white"
                  >
                    Templates
                  </button>
                </div>
              ) : null}
              <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-slate-50/50 shadow-sm focus-within:border-[#004E91]/40 focus-within:ring-2 focus-within:ring-[#004E91]/10">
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
                    data-testid="composer-note"
                    className={cn(
                      "rounded-lg px-2.5 py-1 text-[12px] font-medium",
                      composerMode === "note"
                        ? "bg-white text-amber-700 shadow-sm"
                        : "text-slate-500"
                    )}
                  >
                    Note
                  </button>
                  <div className="ml-auto flex items-center gap-1">
                    <IconBtn
                      title="Templates"
                      onClick={() => setShowTemplates(true)}
                      testId="composer-templates"
                    >
                      <FileText className="h-3.5 w-3.5" />
                    </IconBtn>
                    <IconBtn title="AI suggest" onClick={aiSuggest} testId="ai-suggest">
                      <Sparkles className="h-3.5 w-3.5" />
                    </IconBtn>
                  </div>
                </div>
                <textarea
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  data-testid="composer-input"
                  rows={3}
                  placeholder={
                    composerMode === "note"
                      ? "Write an internal note…"
                      : "Write a reply…"
                  }
                  className="w-full resize-none bg-transparent px-3 py-2.5 text-[14px] outline-none"
                />
                <div className="flex justify-end px-2 pb-2">
                  <button
                    type="button"
                    disabled={sending || !draft.trim()}
                    onClick={send}
                    data-testid="composer-send"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#004E91] px-3.5 py-1.5 text-[13px] font-semibold text-white shadow-sm transition hover:bg-[#003A6E] disabled:opacity-40"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Send
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Details drawer */}
      {detailsOpen && conv ? (
        <aside
          className="flex w-full shrink-0 flex-col border-l border-slate-200/80 bg-white md:w-[320px]"
          data-testid="details-panel"
        >
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <h3 className="text-sm font-semibold text-[#0f1c2e]">Details</h3>
            <button type="button" onClick={() => setDetailsOpen(false)}>
              <X className="h-4 w-4 text-slate-400" />
            </button>
          </div>
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 text-sm">
            <section>
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                Customer
              </p>
              <p className="mt-1 font-medium text-[#0f1c2e]">{conv.display_name}</p>
              <p className="text-slate-500">
                {ticket?.masked_phone || chat?.masked_phone || "—"}
              </p>
              <p className="text-slate-500">{ticket?.masked_email || chat?.account_label}</p>
            </section>

            {ticket ? (
              <section>
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                  Stage
                </p>
                <select
                  value={ticket.stage_name}
                  onChange={(e) => patchTicket({ stage_name: e.target.value })}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 px-2 py-2 text-[13px]"
                >
                  {teamStages.map((s) => (
                    <option key={s.id} value={s.name}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <select
                  value={ticket.priority}
                  onChange={(e) => patchTicket({ priority: Number(e.target.value) })}
                  className="mt-2 w-full rounded-xl border border-slate-200 px-2 py-2 text-[13px]"
                >
                  {[0, 1, 2, 3].map((p) => (
                    <option key={p} value={p}>
                      {priorityLabel(p)}
                    </option>
                  ))}
                </select>
              </section>
            ) : null}

            {ticket?.sla_policies?.length ? (
              <section>
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                  SLA
                </p>
                <ul className="mt-2 space-y-2">
                  {ticket.sla_policies.map((p) => (
                    <li key={p.name} className="rounded-xl bg-slate-50 px-3 py-2">
                      <div className="flex justify-between gap-2">
                        <span className="text-[13px]">{p.name}</span>
                        <span className="text-[11px] uppercase text-slate-500">
                          {p.status}
                        </span>
                      </div>
                      {p.deadline ? (
                        <p className="mt-0.5 text-[11px] text-slate-400">
                          {formatIst(p.deadline)}
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <section>
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                Tags
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {(ticket?.tags || chat?.tags || []).map((t) => (
                  <span
                    key={t}
                    className="rounded-full bg-[#EFF6FF] px-2.5 py-0.5 text-[12px] text-[#004E91]"
                  >
                    {t}
                    {ticket ? (
                      <button
                        type="button"
                        className="ml-1 opacity-50"
                        onClick={() =>
                          patchTicket({
                            tags: ticket.tags.filter((x) => x !== t),
                          })
                        }
                      >
                        ×
                      </button>
                    ) : null}
                  </span>
                ))}
              </div>
              {ticket ? (
                <details className="mt-2">
                  <summary className="cursor-pointer text-[12px] text-[#004E91]">
                    Add tag
                  </summary>
                  <div className="mt-2 max-h-40 space-y-2 overflow-y-auto">
                    {tagGroups.map(([group, tags]) => (
                      <div key={group}>
                        <p className="text-[10px] uppercase text-slate-400">{group}</p>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {tags.map((t) => (
                            <button
                              key={t.name}
                              type="button"
                              className="rounded-lg border border-slate-200 px-2 py-0.5 text-[11px] hover:bg-slate-50"
                              onClick={() => {
                                if (!ticket.tags.includes(t.name)) {
                                  patchTicket({ tags: [...ticket.tags, t.name] });
                                }
                              }}
                            >
                              {t.canonical || t.name}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </details>
              ) : null}
            </section>

            {(ticket?.linked_orders || []).length ? (
              <section>
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                  Orders
                </p>
                <ul className="mt-2 space-y-1.5">
                  {ticket!.linked_orders.map((o, i) => (
                    <li key={i} className="rounded-xl bg-slate-50 px-3 py-2 text-[13px]">
                      {o.name}
                      {o.state ? ` · ${o.state}` : ""}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {conv.chats.length || conv.tickets.length > 1 ? (
              <section>
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                  Linked
                </p>
                <ul className="mt-2 space-y-1.5 text-[13px]">
                  {conv.tickets.map((t) => (
                    <li key={t.id} className="rounded-xl bg-slate-50 px-3 py-2">
                      Ticket #{t.ticket_ref} · {t.stage_name}
                    </li>
                  ))}
                  {conv.chats.map((c) => (
                    <li key={c.id} className="rounded-xl bg-slate-50 px-3 py-2">
                      WhatsApp · {c.account_label} · {c.chat_status.replace(/_/g, " ")}
                      {c.link_candidates?.[0] ? (
                        <span className="block text-[11px] text-slate-400">
                          {(c.link_candidates[0].reasons || []).join(" · ")}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        </aside>
      ) : null}

      {/* Templates modal */}
      {showTemplates ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[2px]">
          <div className="max-h-[80vh] w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <h3 className="font-semibold text-[#0f1c2e]">
                {chat && windowExpired ? "WhatsApp templates" : "Templates"}
              </h3>
              <button type="button" onClick={() => setShowTemplates(false)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <div className="max-h-[60vh] overflow-y-auto p-2" data-testid="template-picker">
              {chat && windowExpired
                ? (meta?.wa_templates || [])
                    .filter((t) => /utility|refund|feedback|apolog|order|install/i.test(t.name + t.body + t.category) || t.category === "utility")
                    .map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        className="mb-1 w-full rounded-xl p-3 text-left hover:bg-slate-50"
                        onClick={async () => {
                          setShowTemplates(false);
                          await chatAction({
                            action: "send_template",
                            template_id: t.id,
                          });
                        }}
                      >
                        <p className="text-sm font-medium">{t.name}</p>
                        <p className="mt-1 line-clamp-2 text-[12px] text-slate-500">
                          {t.body}
                        </p>
                      </button>
                    ))
                : (meta?.mail_templates || []).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className="mb-1 w-full rounded-xl p-3 text-left hover:bg-slate-50"
                      onClick={() => {
                        setDraft(t.body_text || t.subject);
                        setShowTemplates(false);
                      }}
                    >
                      <p className="text-sm font-medium">{t.name}</p>
                    </button>
                  ))}
              {(meta?.canned_responses || []).slice(0, 12).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className="mb-1 w-full rounded-xl px-3 py-2 text-left text-[13px] hover:bg-slate-50"
                  onClick={() => {
                    setDraft((d) => (d ? d + "\n" : "") + c.substitution);
                    setShowTemplates(false);
                  }}
                >
                  /{c.source}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {/* Command palette */}
      {cmdOpen ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/20 pt-[15vh] backdrop-blur-[1px]">
          <div
            className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
            data-testid="command-palette"
          >
            <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2.5">
              <Command className="h-4 w-4 text-slate-400" />
              <span className="text-sm text-slate-500">Quick actions</span>
              <button type="button" className="ml-auto" onClick={() => setCmdOpen(false)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <div className="p-2">
              {[
                {
                  label: "Mark solved",
                  run: () => ticket && patchTicket({ stage_name: "Solved" }),
                },
                {
                  label: "Assign to me",
                  run: () =>
                    ticket
                      ? patchTicket({
                          user_id: meta?.session.agentId,
                          user_name: meta?.session.displayName,
                        })
                      : chatAction({ action: "assign_me" }),
                },
                {
                  label: "Create ticket from chat",
                  run: () => chat && chatAction({ action: "create_ticket" }),
                },
                {
                  label: "Close WhatsApp chat",
                  run: () => chat && chatAction({ action: "close" }),
                },
                {
                  label: "Toggle details",
                  run: () => setDetailsOpen((v) => !v),
                },
              ].map((a) => (
                <button
                  key={a.label}
                  type="button"
                  className="w-full rounded-xl px-3 py-2.5 text-left text-sm hover:bg-slate-50"
                  onClick={() => {
                    a.run();
                    setCmdOpen(false);
                  }}
                >
                  {a.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ChannelIcon({ channel }: { channel: string }) {
  if (channel === "whatsapp")
    return <MessageCircle className="h-3.5 w-3.5 text-emerald-600" />;
  if (channel === "both")
    return (
      <span className="flex items-center gap-0.5">
        <Mail className="h-3 w-3 text-slate-400" />
        <MessageCircle className="h-3 w-3 text-emerald-600" />
      </span>
    );
  return <Mail className="h-3.5 w-3.5 text-slate-400" />;
}

function StatusDot({ status }: { status: SimpleStatus }) {
  return (
    <span
      className={cn(
        "rounded-full px-2 py-0.5 text-[11px] font-medium",
        status === "needs_reply"
          ? "bg-[#EFF6FF] text-[#004E91]"
          : status === "waiting"
            ? "bg-slate-100 text-slate-600"
            : "bg-emerald-50 text-emerald-700"
      )}
    >
      {statusLabel(status)}
    </span>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: [string, string][];
}) {
  return (
    <label className="mb-2 block text-[11px] font-medium text-slate-500">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-[13px] text-slate-800"
      >
        <option value="">Any</option>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}

function MenuItem({
  children,
  onClick,
}: {
  children: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="block w-full px-3 py-2 text-left text-[13px] text-slate-700 hover:bg-slate-50"
    >
      {children}
    </button>
  );
}

function IconBtn({
  children,
  onClick,
  title,
  testId,
}: {
  children: React.ReactNode;
  onClick: () => void;
  title: string;
  testId?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      data-testid={testId}
      onClick={onClick}
      className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white hover:text-slate-700"
    >
      {children}
    </button>
  );
}

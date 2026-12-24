"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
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
  ChevronDown,
  Reply,
} from "lucide-react";
import {
  cn,
  relativeTime,
  priorityLabel,
  formatIst,
  splitEmailBody,
  avatarColor,
  avatarInitial,
} from "@/lib/utils";
import {
  CannedBrowseButton,
  CannedMenu,
  fillCannedClient,
  useCannedSlash,
  type CannedItem,
} from "@/components/CannedPicker";

function parseIstMs(iso?: string | null): number | null {
  if (!iso) return null;
  const raw = iso.includes("T") ? iso : iso.replace(" ", "T");
  const withTz = /[zZ]|[+-]\d{2}:?\d{2}$/.test(raw) ? raw : `${raw}+05:30`;
  const ms = new Date(withTz).getTime();
  return Number.isNaN(ms) ? null : ms;
}

function formatDuration(ms: number): string {
  const totalMin = Math.max(0, Math.round(ms / 60000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h <= 0) return `${m}m`;
  const d = Math.floor(h / 24);
  if (d > 0) return `${d}d ${h % 24}h`;
  return `${h}h ${m}m`;
}

type Meta = {
  stages: { id: number; name: string; fold: boolean; team_ids: number[]; sequence: number }[];
  teams: { id: number; name: string; stage_ids: number[] }[];
  tag_taxonomy: { id: number; name: string; group: string; canonical: string }[];
  canned_responses: { id: number; source: string; substitution: string }[];
  mail_templates: { id: number; name: string; subject: string; body_text: string }[];
  wa_templates: { id: number; name: string; body: string; category: string }[];
  agents: { id: number; name: string; first_name: string; online: boolean }[];
  session: {
    displayName: string;
    agentId: number;
    role: "lead" | "agent" | "manager";
  };
};

type Row = {
  id: string;
  display_name: string;
  subject: string;
  preview: string;
  channel: "email" | "whatsapp";
  updated_at: string;
  alert: boolean;
  primary_ticket_id: number;
  ticket_ids: number[];
  chat_ids: number[];
  assignee: string | null;
  team_name: string | null;
  priority: number;
  stage_name: string;
  stage_fold?: boolean;
  tags: string[];
  sla_breached?: boolean;
};

type TicketDetail = {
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
  create_date?: string;
  close_date?: string | null;
  first_response_hours?: number | null;
  masked_phone: string;
  masked_email: string;
  linked_orders: { name: string; state?: string; amount_total?: number; awb?: string }[];
  related?: boolean;
  mentioned_user_ids?: number[];
  ws_zoho_ticket_number?: string | null;
  ws_is_merged?: boolean;
  ws_merged_into_id?: number | null;
  ws_merged_into_ref?: string | null;
  can_edit?: boolean;
};

type ChatDetail = {
  id: number;
  conversation_id?: string;
  session_ids?: number[];
  session_count?: number;
  message_count?: number;
  display_name: string;
  masked_phone: string;
  account_label: string;
  chat_status: string;
  window_status: string;
  last_message_at?: string;
  preview?: string;
  label?: string;
  assigned_user_id: number | false;
  assigned_user_name: string | false;
  tags: string[];
  ws_known_order?: string;
  ws_known_product?: string;
};

type HistoryEvent = {
  id: string;
  date: string;
  author: string;
  kind: string;
  summary: string;
  body?: string;
  source?: string;
  meta?: { field?: string; old?: string; new?: string };
};

type TimelineMsg = {
  id: string;
  date: string;
  author: string;
  role: string;
  body: string;
  channel: string;
  internal: boolean;
  is_system: boolean;
  email?: string;
  subject?: string;
  attachments?: { name: string; size: number; mime?: string; url?: string }[];
};

type Conversation = Row & {
  can_edit?: boolean;
  timeline: TimelineMsg[];
  history?: HistoryEvent[];
  tickets: TicketDetail[];
  chats: ChatDetail[];
};

type TicketScope = "mine" | "support" | "all";

export function InboxApp() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const deepTicket = searchParams.get("ticket");
  const [meta, setMeta] = useState<Meta | null>(null);
  const [scope, setScope] = useState<TicketScope>("mine");
  const [scopeCounts, setScopeCounts] = useState({
    mine: 0,
    support: 0,
    all: 0,
  });
  /** open = all open stages (default for My/All); all = open+closed (Support default) */
  const [tab, setTab] = useState("open");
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
  const [stageMenuOpen, setStageMenuOpen] = useState(false);
  const [threadView, setThreadView] = useState<"conversation" | "history">(
    "conversation"
  );
  const [items, setItems] = useState<Row[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [openStages, setOpenStages] = useState<string[]>([]);
  const [closedStages, setClosedStages] = useState<
    { name: string; count: number }[]
  >([]);
  const [selectedId, setSelectedId] = useState<string | null>(
    deepTicket ? `t-${deepTicket}` : null
  );
  const [conv, setConv] = useState<Conversation | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [detailsOpen, setDetailsOpen] = useState(true);
  const [composerMode, setComposerMode] = useState<"reply" | "note">("reply");
  const [composerExpanded, setComposerExpanded] = useState(false);
  const [draft, setDraft] = useState("");
  const [composeTo, setComposeTo] = useState("");
  const [composeCc, setComposeCc] = useState("");
  const [composeSubject, setComposeSubject] = useState("");
  const [attachments, setAttachments] = useState<
    { name: string; size: number; mime?: string; url?: string }[]
  >([]);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showMergePicker, setShowMergePicker] = useState(false);
  const [mergeQuery, setMergeQuery] = useState("");
  const [cmdOpen, setCmdOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showSystem, setShowSystem] = useState(false);
  const [tagPickerOpen, setTagPickerOpen] = useState(false);
  const [tagQuery, setTagQuery] = useState("");
  const [waPreview, setWaPreview] = useState<ChatDetail | null>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const filterRef = useRef<HTMLDivElement>(null);
  const stageMenuRef = useRef<HTMLDivElement>(null);

  const isLead =
    meta?.session?.role === "lead" || meta?.session?.role === "manager";
  const ticket = conv?.tickets?.find((t) => !t.related) || conv?.tickets?.[0] || null;
  const chat = conv?.chats?.[0] || null;
  const canEdit = conv?.can_edit !== false && ticket?.can_edit !== false;
  const readOnly = Boolean(ticket && conv && !canEdit);
  const activeFilterCount = Object.values(filters).filter(Boolean).length;

  useEffect(() => {
    if (deepTicket) {
      setSelectedId(`t-${deepTicket}`);
      setScope("all");
      // All Tickets defaults to Open (same as clicking the All tab)
      setTab("open");
    }
  }, [deepTicket]);

  useEffect(() => {
    fetch("/api/meta")
      .then((r) => r.json())
      .then((m) => {
        setMeta(m);
        // Agents land on My Tickets (Open). Managers still start on My Tickets
        // per inventory; they can switch to All.
      })
      .catch(() => {});
  }, []);

  const loadList = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({ tab, scope });
    if (q) params.set("q", q);
    Object.entries(filters).forEach(([k, v]) => v && params.set(k, v));
    const res = await fetch(`/api/inbox?${params}`);
    const data = await res.json();
    setItems(data.items || []);
    setCounts(data.counts || {});
    if (data.scopeCounts) setScopeCounts(data.scopeCounts);
    if (data.openStages) setOpenStages(data.openStages);
    if (data.closedStages) setClosedStages(data.closedStages);
    setLoading(false);
  }, [tab, scope, q, filters]);

  useEffect(() => {
    const t = setTimeout(loadList, 120);
    return () => clearTimeout(t);
  }, [loadList]);

  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth < 768) return;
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
    setThreadView("conversation");
    setComposerMode("reply");
    setComposerExpanded(false);
    setDraft("");
    setComposeCc("");
    setAttachments([]);
  }, [selectedId]);

  useEffect(() => {
    if (!ticket) return;
    const subj = ticket.clean_subject || "";
    setComposeTo(ticket.masked_email || "");
    setComposeSubject(subj ? (subj.startsWith("Re:") ? subj : `Re: ${subj}`) : "Re:");
  }, [ticket?.id, ticket?.masked_email, ticket?.clean_subject]);

  useEffect(() => {
    if (timelineRef.current) {
      timelineRef.current.scrollTop = timelineRef.current.scrollHeight;
    }
  }, [conv?.id, conv?.timeline?.length, conv?.history?.length, showSystem, threadView]);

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
        setTagPickerOpen(false);
        setStageMenuOpen(false);
        setWaPreview(null);
      }
    }
    function onClick(e: MouseEvent) {
      if (filterRef.current && !filterRef.current.contains(e.target as Node)) {
        setFilterOpen(false);
      }
      if (
        stageMenuRef.current &&
        !stageMenuRef.current.contains(e.target as Node)
      ) {
        setStageMenuOpen(false);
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

  const filteredTagGroups = useMemo(() => {
    const q = tagQuery.trim().toLowerCase();
    if (!q) return tagGroups;
    return tagGroups
      .map(([group, tags]) => [
        group,
        tags.filter(
          (t) =>
            t.name.toLowerCase().includes(q) ||
            t.canonical.toLowerCase().includes(q)
        ),
      ] as [string, { name: string; canonical: string }[]])
      .filter(([, tags]) => tags.length > 0);
  }, [tagGroups, tagQuery]);

  async function refresh() {
    await loadList();
    await loadDetail();
  }

  async function patchTicket(body: Record<string, unknown>) {
    if (!ticket || readOnly) return;
    const res = await fetch(`/api/tickets/${ticket.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    setNotice(data.notice || data.error || "");
    await refresh();
  }

  async function mergeInto(targetId: number) {
    await patchTicket({ merge_into: targetId });
    setShowMergePicker(false);
  }

  async function addTag(name: string) {
    if (readOnly || !ticket || ticket.tags.includes(name)) return;
    await patchTicket({ tags: [...ticket.tags, name] });
    setTagPickerOpen(false);
    setTagQuery("");
  }

  async function removeTag(name: string) {
    if (readOnly || !ticket) return;
    await patchTicket({ tags: ticket.tags.filter((t) => t !== name) });
  }

  async function send() {
    if ((!draft.trim() && !attachments.length) || !ticket || readOnly) return;
    setSending(true);
    try {
      const res = await fetch(`/api/tickets/${ticket.id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          body: draft,
          internal: composerMode === "note",
          channel: "email",
          to: composeTo,
          cc: composeCc,
          subject: composeSubject,
          attachments,
        }),
      });
      const data = await res.json();
      setNotice(data.notice || data.error || "");
      if (res.ok) {
        setDraft("");
        setAttachments([]);
        setComposerExpanded(false);
      }
      await refresh();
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
      setComposerExpanded(true);
    }
  }

  const relatedTickets = (conv?.tickets || []).filter((t) => t.related);
  const history = conv?.history || [];

  const stageFilterLabel = (() => {
    if (tab === "open") return `Open (${counts.open ?? 0})`;
    if (tab === "closed") return `Closed (${counts.closed ?? 0})`;
    if (tab === "all") return `All (${counts.all ?? 0})`;
    const closedHit = closedStages.find((s) => s.name === tab);
    if (closedHit) return `${tab} (${closedHit.count})`;
    return `${tab} (${counts[tab] ?? 0})`;
  })();

  const cannedItems: CannedItem[] = meta?.canned_responses || [];
  const cannedCtx = {
    agentName: meta?.session.displayName,
    customerName: ticket?.clean_subject
      ? conv?.display_name
      : conv?.display_name,
    ticketNumber: ticket?.ticket_ref || ticket?.id,
  };
  const canned = useCannedSlash(draft, cannedItems, setDraft, cannedCtx);

  function insertCanned(item: CannedItem) {
    const filled = fillCannedClient(item.substitution, cannedCtx);
    setDraft((d) => {
      if (/(?:^|\s)[:/][a-zA-Z0-9_-]*$/.test(d)) {
        const next = d.replace(/(?:^|\s)[:/][a-zA-Z0-9_-]*$/, (m) =>
          m.startsWith(" ") ? ` ${filled}` : filled
        );
        return next.startsWith(" ") ? next.trimStart() : next;
      }
      return d ? `${d}\n${filled}` : filled;
    });
  }

  return (
    <div className="flex h-full min-h-0 bg-[#F4F6FA]" data-testid="inbox-app">
      {/* List */}
      <div
        className={cn(
          "flex w-full shrink-0 flex-col border-r border-slate-100 bg-white shadow-[1px_0_3px_rgba(15,28,46,0.03)] md:w-[300px]",
          selectedId ? "hidden md:flex" : "flex"
        )}
      >
        <div className="shrink-0 space-y-3 border-b border-slate-100 px-4 py-3">
          <div
            className="flex gap-1 rounded-xl border border-slate-200 bg-slate-50 p-0.5"
            data-testid="ticket-scope-tabs"
          >
            {(
              [
                { id: "mine" as const, label: "My Tickets" },
                { id: "support" as const, label: "Support Tickets" },
                { id: "all" as const, label: "All Tickets" },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                data-testid={`scope-${s.id}`}
                onClick={() => {
                  setScope(s.id);
                  // My/All → Open; Support → all mentioned (open+closed)
                  setTab(s.id === "support" ? "all" : "open");
                  setSelectedId(null);
                }}
                className={cn(
                  "flex-1 whitespace-nowrap rounded-[10px] px-2.5 py-1.5 text-[12px] font-medium transition",
                  scope === s.id
                    ? "bg-white text-[#004E91] shadow-sm"
                    : "text-slate-500"
                )}
              >
                {s.label}
                <span className="ml-1 opacity-70">{scopeCounts[s.id] ?? 0}</span>
              </button>
            ))}
          </div>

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
                        ...(meta?.agents || []).map(
                          (a) => [a.name, a.first_name] as [string, string]
                        ),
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
                    options={Array.from(
                      new Set(
                        (meta?.tag_taxonomy || []).map(
                          (t) => t.canonical || t.name
                        )
                      )
                    ).map((c) => [c, c])}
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

          <div className="relative" ref={stageMenuRef} data-testid="stage-filter">
            <button
              type="button"
              data-testid="stage-filter-button"
              onClick={() => setStageMenuOpen((v) => !v)}
              className="inline-flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-left text-[13px] font-medium text-slate-700 shadow-sm hover:border-[#004E91]/30"
            >
              <span>
                <span className="text-slate-400">Stage:</span>{" "}
                {stageFilterLabel}
              </span>
              <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
            </button>
            {stageMenuOpen ? (
              <div
                className="absolute left-0 right-0 z-30 mt-1 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg"
                data-testid="stage-filter-menu"
              >
                <StageMenuItem
                  active={tab === "open"}
                  label={`Open (${counts.open ?? 0})`}
                  testId="tab-open"
                  onClick={() => {
                    setTab("open");
                    setStageMenuOpen(false);
                  }}
                />
                {openStages.map((name) => (
                  <StageMenuItem
                    key={name}
                    active={tab === name}
                    label={`${name} (${counts[name] ?? 0})`}
                    testId={`tab-${name.replace(/\s+/g, "-").toLowerCase()}`}
                    onClick={() => {
                      setTab(name);
                      setStageMenuOpen(false);
                    }}
                  />
                ))}
                <div className="my-1 border-t border-slate-100" />
                <StageMenuItem
                  active={tab === "closed"}
                  label={`Closed (${counts.closed ?? 0})`}
                  testId="tab-closed"
                  onClick={() => {
                    setTab("closed");
                    setStageMenuOpen(false);
                  }}
                />
                {closedStages.map((s) => (
                  <StageMenuItem
                    key={s.name}
                    active={tab === s.name}
                    label={`${s.name} (${s.count})`}
                    testId={`tab-${s.name.replace(/\s+/g, "-").toLowerCase()}`}
                    onClick={() => {
                      setTab(s.name);
                      setStageMenuOpen(false);
                    }}
                  />
                ))}
                <div className="my-1 border-t border-slate-100" />
                <StageMenuItem
                  active={tab === "all"}
                  label={`All (${counts.all ?? 0})`}
                  testId="tab-all"
                  onClick={() => {
                    setTab("all");
                    setStageMenuOpen(false);
                  }}
                />
              </div>
            ) : null}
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
                  "flex w-full gap-3 border-b border-slate-50 px-4 py-3.5 text-left transition-colors",
                  selectedId === item.id
                    ? "bg-[#EDF5FF] shadow-[inset_2px_0_0_#004E91]"
                    : "hover:bg-slate-50"
                )}
              >
                <div className="relative mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#DCEBFA] text-[13px] font-semibold text-[#004E91] ring-1 ring-black/5">
                  {item.display_name.slice(0, 1)}
                  {item.alert ? (
                    <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-[#E83848] ring-2 ring-white" />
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
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                      {item.stage_name}
                    </span>
                    {item.priority >= 3 ? (
                      <span
                        className="rounded-full bg-[#FDECEE] px-2 py-0.5 text-[11px] font-medium text-[#C0394A]"
                        data-testid="priority-badge-urgent"
                      >
                        Urgent
                      </span>
                    ) : item.priority === 2 ? (
                      <span
                        className="rounded-full bg-[#FDF0E8] px-2 py-0.5 text-[11px] font-medium text-[#C45C26]"
                        data-testid="priority-badge-high"
                      >
                        High
                      </span>
                    ) : null}
                    {item.sla_breached ? (
                      <span
                        className="rounded-full bg-[#FDECEE] px-2 py-0.5 text-[11px] font-medium text-[#C0394A]"
                        data-testid="sla-badge-breached"
                      >
                        SLA breached
                      </span>
                    ) : null}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Thread + details */}
      <div
        className={cn(
          "min-w-0 flex-1 flex-col bg-[#F4F6FA]",
          selectedId ? "flex" : "hidden md:flex"
        )}
        data-testid="conversation-pane"
      >
        {!conv || !ticket ? (
          <div className="flex flex-1 items-center justify-center text-sm text-slate-400">
            Select a conversation
          </div>
        ) : (
          <>
            {/* Full-width header — never covered by drawer */}
            <header className="flex shrink-0 flex-col gap-2 border-b border-slate-100 bg-white/90 px-4 py-3 shadow-[0_1px_2px_rgba(15,28,46,0.03)] backdrop-blur">
              {readOnly ? (
                <div
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[12px] text-slate-600"
                  data-testid="readonly-banner"
                >
                  View only — you can reply on My Tickets or Support Tickets.
                </div>
              ) : null}
              <div className="flex items-center gap-3">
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
                    {chat ? (
                      <span
                        className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500"
                        data-testid="linked-chip"
                      >
                        linked to WA · {chat.account_label}
                      </span>
                    ) : null}
                  </div>
                  <p
                    className="truncate text-[13px] text-slate-500"
                    data-testid="conv-subject"
                  >
                    {conv.subject}
                  </p>
                </div>

                {readOnly ? (
                  <>
                    <span
                      className="hidden rounded-full bg-slate-100 px-2.5 py-1 text-[12px] text-slate-600 sm:inline"
                      data-testid="status-readonly"
                    >
                      {ticket.stage_name}
                    </span>
                    <span
                      className="hidden max-w-[120px] truncate rounded-full bg-slate-100 px-2.5 py-1 text-[12px] text-slate-600 sm:inline"
                      data-testid="assign-readonly"
                      title={
                        typeof ticket.user_name === "string"
                          ? ticket.user_name
                          : "Unassigned"
                      }
                    >
                      {typeof ticket.user_name === "string"
                        ? ticket.user_name.split(/\s+/)[0]
                        : "Unassigned"}
                    </span>
                  </>
                ) : (
                  <>
                    <LabeledSelect
                      label="Stage"
                      value={ticket.stage_name}
                      onChange={(v) => patchTicket({ stage_name: v })}
                      testId="status-select"
                      options={teamStages.map((s) => [s.name, s.name])}
                    />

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
                      title="Assignee"
                    >
                      <option value="">Assignee</option>
                      {meta?.agents.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.first_name}
                        </option>
                      ))}
                    </select>
                  </>
                )}

                <div
                  className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5"
                  data-testid="thread-view-tabs"
                >
                  <button
                    type="button"
                    data-testid="view-conversation"
                    onClick={() => setThreadView("conversation")}
                    className={cn(
                      "rounded-[10px] px-2.5 py-1 text-[12px] font-medium",
                      threadView === "conversation"
                        ? "bg-white text-[#004E91] shadow-sm"
                        : "text-slate-500"
                    )}
                  >
                    Conversation
                  </button>
                  <button
                    type="button"
                    data-testid="view-history"
                    onClick={() => setThreadView("history")}
                    className={cn(
                      "rounded-[10px] px-2.5 py-1 text-[12px] font-medium",
                      threadView === "history"
                        ? "bg-white text-[#004E91] shadow-sm"
                        : "text-slate-500"
                    )}
                  >
                    History
                    {history.length ? (
                      <span className="ml-1 opacity-70">{history.length}</span>
                    ) : null}
                  </button>
                </div>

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
                      {!readOnly ? (
                        <>
                          <MenuItem
                            onClick={() => {
                              setDetailsOpen(true);
                              setTagPickerOpen(true);
                              setMenuOpen(false);
                            }}
                          >
                            Add tag…
                          </MenuItem>
                          {teamStages.some((s) => s.name === "Closed") ? (
                            <MenuItem
                              onClick={() =>
                                patchTicket({ stage_name: "Closed" })
                              }
                            >
                              Mark closed
                            </MenuItem>
                          ) : null}
                          {teamStages.some((s) => s.name === "Cancelled") ? (
                            <MenuItem
                              onClick={() =>
                                patchTicket({ stage_name: "Cancelled" })
                              }
                            >
                              Cancel ticket
                            </MenuItem>
                          ) : null}
                          <MenuItem
                            onClick={() => {
                              setMergeQuery("");
                              setShowMergePicker(true);
                            }}
                          >
                            Merge into…
                          </MenuItem>
                        </>
                      ) : null}
                      <MenuItem onClick={() => setShowSystem((v) => !v)}>
                        {showSystem ? "Hide" : "Show"} system activity
                      </MenuItem>
                    </div>
                  ) : null}
                </div>
              </div>

              {/* Header tags */}
              <div
                className="flex flex-wrap items-center gap-1.5"
                data-testid="header-tags"
              >
                {ticket.tags.map((t) => (
                  <span
                    key={t}
                    className="inline-flex items-center gap-1 rounded-full bg-[#EFF6FF] px-2 py-0.5 text-[11px] text-[#004E91]"
                  >
                    {t}
                    {!readOnly ? (
                      <button
                        type="button"
                        className="opacity-50 hover:opacity-100"
                        onClick={() => removeTag(t)}
                      >
                        ×
                      </button>
                    ) : null}
                  </span>
                ))}
                {!readOnly ? (
                  <button
                    type="button"
                    data-testid="header-add-tag"
                    onClick={() => {
                      setDetailsOpen(true);
                      setTagPickerOpen(true);
                    }}
                    className="rounded-full border border-dashed border-slate-300 px-2 py-0.5 text-[11px] text-slate-500 hover:border-[#004E91] hover:text-[#004E91]"
                  >
                    + Tag
                  </button>
                ) : null}
              </div>
            </header>

            {ticket.ws_is_merged ? (
              <div
                className="flex items-center gap-2 border-b border-amber-200/80 bg-amber-50 px-4 py-2 text-[13px] text-amber-900 md:px-8"
                data-testid="merged-banner"
              >
                <span>This ticket was merged into</span>
                {ticket.ws_merged_into_id ? (
                  <button
                    type="button"
                    className="font-semibold underline underline-offset-2 hover:text-amber-700"
                    onClick={() =>
                      setSelectedId(`t-${ticket.ws_merged_into_id}`)
                    }
                  >
                    #{ticket.ws_merged_into_ref || ticket.ws_merged_into_id}
                  </button>
                ) : (
                  <span className="font-semibold">
                    another ticket (not recorded)
                  </span>
                )}
              </div>
            ) : null}

            <div className="flex min-h-0 flex-1">
              <div className="flex min-w-0 flex-1 flex-col">
                <div
                  ref={timelineRef}
                  className="min-h-0 flex-1 overflow-y-auto px-4 py-6 md:px-8"
                  data-testid={
                    threadView === "history" ? "history-timeline" : "timeline"
                  }
                >
                  {threadView === "history" ? (
                    <div
                      className="mx-auto flex max-w-2xl flex-col gap-0"
                      data-testid="history-list"
                    >
                      {history.length === 0 ? (
                        <p className="py-12 text-center text-[13px] text-slate-400">
                          No history yet
                        </p>
                      ) : (
                        history.map((ev) => (
                          <HistoryRow key={ev.id} event={ev} />
                        ))
                      )}
                    </div>
                  ) : (
                    <div
                      className="mx-auto flex max-w-2xl flex-col gap-4"
                      data-testid="email-thread"
                    >
                      {(conv.chats || []).map((c) => (
                        <LinkedWhatsAppCard
                          key={c.id}
                          chat={c}
                          onOpen={() =>
                            router.push(`/whatsapp?id=${c.id}`)
                          }
                        />
                      ))}
                      {timeline.filter((m) => !m.is_system).length === 0 &&
                      !(conv.chats || []).length ? (
                        <p
                          className="py-12 text-center text-[13px] text-slate-400"
                          data-testid="timeline-empty"
                        >
                          No messages on this ticket yet
                        </p>
                      ) : null}
                      {timeline.map((m) => {
                        if (m.is_system) {
                          if (!showSystem) return null;
                          return (
                            <div
                              key={m.id}
                              className="text-center text-[11px] text-slate-400"
                            >
                              {m.body.slice(0, 120)}
                            </div>
                          );
                        }
                        return (
                          <EmailMessageCard
                            key={m.id}
                            message={m}
                            ticketSubject={ticket?.clean_subject || ""}
                            customerEmail={ticket?.masked_email || ""}
                            customerName={conv?.display_name}
                            agentEmail="c***@waterscience.in"
                            onReply={
                              readOnly
                                ? undefined
                                : () => {
                                    setComposerMode("reply");
                                    setComposerExpanded(true);
                                  }
                            }
                          />
                        );
                      })}
                    </div>
                  )}
                </div>

                {notice ? (
                  <p className="shrink-0 bg-emerald-50 px-4 py-1.5 text-[12px] text-emerald-800">
                    {notice}
                  </p>
                ) : null}

                {readOnly ? (
                  <div
                    className="shrink-0 border-t border-slate-100 bg-white px-4 py-4 text-center text-[13px] text-slate-400"
                    data-testid="composer-readonly"
                  >
                    Composer disabled — read-only ticket
                  </div>
                ) : !composerExpanded ? (
                  <div
                    className="shrink-0 border-t border-slate-100 bg-white px-4 py-3 shadow-[0_-1px_2px_rgba(15,28,46,0.03)] md:px-6"
                    data-testid="email-composer-collapsed"
                  >
                    <button
                      type="button"
                      onClick={() => setComposerExpanded(true)}
                      data-testid="composer-expand"
                      className="mx-auto flex w-full max-w-2xl items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-left text-[14px] text-slate-400 shadow-sm transition hover:border-slate-300"
                    >
                      <Send className="h-3.5 w-3.5 shrink-0 text-slate-300" />
                      Write your reply… type :wsrefund or /wsrefund
                    </button>
                  </div>
                ) : (
                  <div
                    className="shrink-0 border-t border-slate-100 bg-white px-4 py-3 shadow-[0_-1px_2px_rgba(15,28,46,0.03)] md:px-6"
                    data-testid="email-composer"
                  >
                    <div className="relative mx-auto max-w-2xl rounded-xl border border-slate-200 bg-white shadow-sm">
                      <CannedMenu
                        open={canned.open}
                        items={canned.filtered}
                        onPick={canned.pick}
                        testId="email-canned-menu"
                      />
                      <div className="flex items-center gap-1 border-b border-slate-100 px-3 pt-2">
                        <button
                          type="button"
                          onClick={() => setComposerMode("reply")}
                          data-testid="composer-reply"
                          className={cn(
                            "rounded-lg px-2.5 py-1 text-[12px] font-medium",
                            composerMode === "reply"
                              ? "bg-[#EFF6FF] text-[#004E91]"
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
                              ? "bg-amber-50 text-amber-800"
                              : "text-slate-500"
                          )}
                        >
                          Note
                        </button>
                        <div className="ml-auto flex items-center gap-1">
                          <CannedBrowseButton
                            items={cannedItems}
                            onPick={insertCanned}
                            testId="email-canned-browse"
                          />
                          <IconBtn
                            title="Templates"
                            onClick={() => setShowTemplates(true)}
                            testId="composer-templates"
                          >
                            <FileText className="h-3.5 w-3.5" />
                          </IconBtn>
                          <label
                            className="cursor-pointer rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-50 hover:text-slate-700"
                            title="Attach file"
                            data-testid="composer-attach"
                          >
                            <PaperclipIcon />
                            <input
                              type="file"
                              className="hidden"
                              multiple
                              onChange={async (e) => {
                                const files = Array.from(e.target.files || []);
                                e.target.value = "";
                                if (!files.length) return;
                                setUploading(true);
                                try {
                                  for (const f of files) {
                                    const form = new FormData();
                                    form.append("file", f);
                                    const res = await fetch("/api/uploads", {
                                      method: "POST",
                                      body: form,
                                    });
                                    const data = await res.json();
                                    if (res.ok) {
                                      setAttachments((prev) => [
                                        ...prev,
                                        {
                                          name: data.name,
                                          size: data.size,
                                          mime: data.mime,
                                          url: data.url,
                                        },
                                      ]);
                                    } else {
                                      setNotice(data.error || "Upload failed");
                                    }
                                  }
                                } finally {
                                  setUploading(false);
                                }
                              }}
                            />
                          </label>
                          <IconBtn
                            title="AI suggest"
                            onClick={aiSuggest}
                            testId="ai-suggest"
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                          </IconBtn>
                          {!draft.trim() && !attachments.length ? (
                            <IconBtn
                              title="Minimize"
                              onClick={() => setComposerExpanded(false)}
                              testId="composer-collapse"
                            >
                              <ChevronDown className="h-3.5 w-3.5" />
                            </IconBtn>
                          ) : null}
                        </div>
                      </div>
                      {composerMode === "reply" ? (
                        <div className="space-y-0 border-b border-slate-100 px-3 py-1.5 text-[12px]">
                          <label className="flex items-center gap-2 py-1">
                            <span className="w-12 shrink-0 text-slate-400">
                              To
                            </span>
                            <input
                              value={composeTo}
                              onChange={(e) => setComposeTo(e.target.value)}
                              data-testid="composer-to"
                              className="min-w-0 flex-1 bg-transparent text-[13px] text-slate-800 outline-none"
                            />
                          </label>
                          <label className="flex items-center gap-2 py-1">
                            <span className="w-12 shrink-0 text-slate-400">
                              Cc
                            </span>
                            <input
                              value={composeCc}
                              onChange={(e) => setComposeCc(e.target.value)}
                              data-testid="composer-cc"
                              placeholder="optional"
                              className="min-w-0 flex-1 bg-transparent text-[13px] text-slate-800 outline-none placeholder:text-slate-300"
                            />
                          </label>
                          <label className="flex items-center gap-2 py-1">
                            <span className="w-12 shrink-0 text-slate-400">
                              Subject
                            </span>
                            <input
                              value={composeSubject}
                              onChange={(e) =>
                                setComposeSubject(e.target.value)
                              }
                              data-testid="composer-subject"
                              className="min-w-0 flex-1 bg-transparent text-[13px] text-slate-800 outline-none"
                            />
                          </label>
                        </div>
                      ) : (
                        <div className="border-b border-amber-100 bg-amber-50/50 px-3 py-2 text-[12px] text-amber-800">
                          Internal note — not emailed to the customer. Use @Name
                          to mention.
                        </div>
                      )}
                      <textarea
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        data-testid="composer-input"
                        autoFocus
                        rows={4}
                        placeholder={
                          composerMode === "note"
                            ? "Write an internal note… type :canned"
                            : "Write your reply… type :wsrefund or /wsrefund"
                        }
                        className="w-full resize-none bg-transparent px-3 py-2.5 text-[14px] outline-none"
                      />
                      {uploading ? (
                        <p className="px-3 pb-1 text-[11px] text-slate-400">
                          Uploading…
                        </p>
                      ) : null}
                      {attachments.length ? (
                        <div className="flex flex-wrap gap-1.5 px-3 pb-2">
                          {attachments.map((a) => (
                            <span
                              key={a.name + a.size}
                              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600"
                            >
                              {a.name}
                              <button
                                type="button"
                                onClick={() =>
                                  setAttachments((prev) =>
                                    prev.filter(
                                      (x) =>
                                        !(
                                          x.name === a.name &&
                                          x.size === a.size
                                        )
                                    )
                                  )
                                }
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                      ) : null}
                      <div className="flex justify-end px-3 pb-2.5">
                        <button
                          type="button"
                          disabled={
                            sending ||
                            uploading ||
                            (!draft.trim() && !attachments.length)
                          }
                          onClick={send}
                          data-testid="composer-send"
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#004E91] px-3.5 py-1.5 text-[13px] font-semibold text-white shadow-sm transition hover:bg-[#003A6E] disabled:opacity-40"
                        >
                          <Send className="h-3.5 w-3.5" />
                          {composerMode === "note" ? "Log note" : "Send email"}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Details drawer — sits beside conversation, below header */}
              {detailsOpen ? (
                <aside
                  className="flex w-full max-w-full shrink-0 flex-col border-l border-slate-100 bg-white shadow-[-1px_0_3px_rgba(15,28,46,0.03)] sm:w-[320px]"
                  data-testid="details-panel"
                >
                  <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                    <h3 className="text-sm font-semibold text-[#0f1c2e]">
                      Details
                    </h3>
                    <button
                      type="button"
                      data-testid="details-close"
                      onClick={() => setDetailsOpen(false)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-50 hover:text-slate-700"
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
                      <p className="mt-1 font-medium text-[#0f1c2e]">
                        {conv.display_name}
                      </p>
                      <p className="text-slate-500">
                        {ticket.masked_phone || "—"}
                      </p>
                      <p className="text-slate-500">
                        {ticket.masked_email || "—"}
                      </p>
                      {ticket.ws_zoho_ticket_number ? (
                        <p
                          className="mt-1 text-[12px] text-slate-400"
                          data-testid="zoho-ticket-number"
                        >
                          Legacy Zoho ticket: #{ticket.ws_zoho_ticket_number}
                        </p>
                      ) : null}
                    </section>

                    <section className="space-y-3" data-testid="details-fields">
                      {readOnly ? (
                        <>
                          <FieldReadout label="Stage" value={ticket.stage_name} />
                          <FieldReadout
                            label="Priority"
                            value={priorityLabel(ticket.priority)}
                          />
                          <FieldReadout
                            label="Assignee"
                            value={
                              typeof ticket.user_name === "string"
                                ? ticket.user_name
                                : "Unassigned"
                            }
                          />
                          <FieldReadout label="Team" value={ticket.team_name} />
                        </>
                      ) : (
                        <>
                          <FieldSelect
                            label="Stage"
                            value={ticket.stage_name}
                            onChange={(v) => patchTicket({ stage_name: v })}
                            options={teamStages.map((s) => [s.name, s.name])}
                          />
                          <FieldSelect
                            label="Priority"
                            value={String(ticket.priority)}
                            onChange={(v) =>
                              patchTicket({ priority: Number(v) })
                            }
                            options={[0, 1, 2, 3].map((p) => [
                              String(p),
                              priorityLabel(p),
                            ])}
                          />
                          <FieldSelect
                            label="Assignee"
                            value={ticket.user_id ? String(ticket.user_id) : ""}
                            onChange={(v) => {
                              const id = Number(v);
                              const agent = meta?.agents.find(
                                (a) => a.id === id
                              );
                              patchTicket({
                                user_id: id || false,
                                user_name: agent?.name || false,
                              });
                            }}
                            options={[
                              ["", "Unassigned"],
                              ...(meta?.agents || []).map(
                                (a) =>
                                  [String(a.id), a.name] as [string, string]
                              ),
                            ]}
                          />
                          <FieldSelect
                            label="Team"
                            value={ticket.team_name}
                            onChange={(v) => {
                              const team = meta?.teams.find((t) => t.name === v);
                              if (team)
                                patchTicket({
                                  team_id: team.id,
                                  team_name: team.name,
                                });
                            }}
                            options={(meta?.teams || []).map((t) => [
                              t.name,
                              t.name,
                            ])}
                          />
                        </>
                      )}
                    </section>

                    <section data-testid="tags-section">
                      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                        Tags
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {ticket.tags.map((t) => (
                          <span
                            key={t}
                            className="rounded-full bg-[#EFF6FF] px-2.5 py-0.5 text-[12px] text-[#004E91]"
                          >
                            {t}
                            {!readOnly ? (
                              <button
                                type="button"
                                className="ml-1 opacity-50"
                                onClick={() => removeTag(t)}
                              >
                                ×
                              </button>
                            ) : null}
                          </span>
                        ))}
                        {ticket.tags.length === 0 ? (
                          <span className="text-[12px] text-slate-400">—</span>
                        ) : null}
                      </div>
                      {!readOnly ? (
                      <button
                        type="button"
                        data-testid="add-tag"
                        onClick={() => setTagPickerOpen((v) => !v)}
                        className="mt-2 rounded-xl border border-dashed border-slate-300 px-3 py-1.5 text-[12px] font-medium text-[#004E91] hover:border-[#004E91]/40 hover:bg-[#EFF6FF]"
                      >
                        + Add tag
                      </button>
                      ) : null}
                      {!readOnly && tagPickerOpen ? (
                        <div
                          className="mt-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm"
                          data-testid="tag-picker"
                        >
                          <input
                            value={tagQuery}
                            onChange={(e) => setTagQuery(e.target.value)}
                            placeholder="Search tags…"
                            data-testid="tag-search"
                            className="mb-2 h-8 w-full rounded-lg border border-slate-200 px-2 text-[13px] outline-none focus:border-[#004E91]/40"
                            autoFocus
                          />
                          <div className="max-h-48 space-y-2 overflow-y-auto">
                            {filteredTagGroups.map(([group, tags]) => (
                              <div key={group}>
                                <p className="px-1 text-[10px] uppercase tracking-wide text-slate-400">
                                  {group}
                                </p>
                                <div className="mt-1 flex flex-wrap gap-1">
                                  {tags.map((t) => (
                                    <button
                                      key={t.name}
                                      type="button"
                                      className={cn(
                                        "rounded-lg border px-2 py-0.5 text-[11px]",
                                        ticket.tags.includes(t.name)
                                          ? "border-[#004E91]/30 bg-[#EFF6FF] text-[#004E91]"
                                          : "border-slate-200 hover:bg-slate-50"
                                      )}
                                      onClick={() => addTag(t.name)}
                                    >
                                      {t.canonical || t.name}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : null}
                    </section>

                    {ticket.sla_policies?.length ? (
                      <section>
                        <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                          SLA
                        </p>
                        <ul className="mt-2 space-y-2">
                          {ticket.sla_policies.map((p) => {
                            const statusLower = (p.status || "").toLowerCase();
                            const isReached = statusLower.includes("reach");
                            const deadlineMs = parseIstMs(p.deadline);
                            const overdueMs =
                              deadlineMs != null && !isReached
                                ? Date.now() - deadlineMs
                                : 0;
                            const isFirstResponse = /first response/i.test(
                              p.name
                            );
                            const createMs = parseIstMs(ticket.create_date);
                            const connectedMs =
                              isFirstResponse &&
                              createMs != null &&
                              typeof ticket.first_response_hours === "number"
                                ? createMs +
                                  ticket.first_response_hours * 3600000
                                : null;
                            return (
                              <li
                                key={p.name}
                                className="rounded-xl bg-slate-50 px-3 py-2"
                              >
                                <div className="flex justify-between gap-2">
                                  <span className="text-[13px]">{p.name}</span>
                                  <span
                                    className={cn(
                                      "text-[11px] uppercase",
                                      overdueMs > 0
                                        ? "font-semibold text-[#C0394A]"
                                        : "text-slate-500"
                                    )}
                                  >
                                    {p.status}
                                  </span>
                                </div>
                                {p.deadline ? (
                                  <p className="mt-0.5 text-[11px] text-slate-400">
                                    Due {formatIst(p.deadline)}
                                  </p>
                                ) : null}
                                {overdueMs > 0 ? (
                                  <p className="mt-0.5 text-[11px] font-medium text-[#C0394A]">
                                    Breached by {formatDuration(overdueMs)}
                                  </p>
                                ) : null}
                                {connectedMs != null ? (
                                  <p className="mt-0.5 text-[11px] text-slate-400">
                                    Agent first replied{" "}
                                    {formatIst(
                                      new Date(connectedMs).toISOString()
                                    )}
                                  </p>
                                ) : null}
                              </li>
                            );
                          })}
                        </ul>
                      </section>
                    ) : null}

                    {(conv.chats || []).length ? (
                      <section data-testid="details-linked">
                        <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                          Linked
                        </p>
                        <ul className="mt-2 space-y-2">
                          {conv.chats.map((c) => (
                            <li key={c.id}>
                              <button
                                type="button"
                                data-testid={`linked-wa-${c.id}`}
                                onClick={() =>
                                  router.push(`/whatsapp?id=${c.id}`)
                                }
                                className="w-full rounded-xl border border-emerald-100 bg-emerald-50/50 px-3 py-2 text-left hover:bg-emerald-50"
                              >
                                <p className="text-[13px] font-medium text-emerald-900">
                                  WhatsApp chat · {c.account_label}
                                </p>
                                <p className="mt-0.5 text-[11px] text-emerald-800/70">
                                  {c.message_count ?? 0} messages
                                  {c.last_message_at
                                    ? ` · ${formatIst(c.last_message_at)}`
                                    : ""}
                                </p>
                              </button>
                            </li>
                          ))}
                        </ul>
                      </section>
                    ) : null}

                    {(ticket.linked_orders || []).length ? (
                      <section>
                        <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                          Orders
                        </p>
                        <ul className="mt-2 space-y-1.5">
                          {ticket.linked_orders.map((o, i) => (
                            <li
                              key={i}
                              className="rounded-xl bg-slate-50 px-3 py-2 text-[13px]"
                            >
                              {o.name}
                              {o.state ? ` · ${o.state}` : ""}
                            </li>
                          ))}
                        </ul>
                      </section>
                    ) : null}

                    <section data-testid="linked-tickets">
                      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                        Tickets
                      </p>
                      <ul className="mt-2 space-y-1.5 text-[13px]">
                        <li>
                          <button
                            type="button"
                            className="w-full rounded-xl bg-[#EFF6FF] px-3 py-2 text-left"
                            onClick={() =>
                              setSelectedId(`t-${ticket.id}`)
                            }
                          >
                            #{ticket.ticket_ref} · {ticket.stage_name} ·{" "}
                            {ticket.clean_subject}
                            <span className="mt-0.5 block text-[10px] text-[#004E91]">
                              Current
                            </span>
                          </button>
                        </li>
                        {relatedTickets.map((t) => (
                          <li key={t.id}>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedId(`t-${t.id}`);
                                setTab("all");
                              }}
                              className="w-full rounded-xl bg-slate-50 px-3 py-2 text-left hover:bg-slate-100"
                            >
                              #{t.ticket_ref} · {t.stage_name} ·{" "}
                              {t.clean_subject}
                            </button>
                          </li>
                        ))}
                        {!relatedTickets.length ? (
                          <li className="px-1 text-[12px] text-slate-400">
                            No other tickets for this customer
                          </li>
                        ) : null}
                      </ul>
                    </section>

                    <section data-testid="linked-whatsapp">
                      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                        WhatsApp chats
                      </p>
                      <ul className="mt-2 space-y-1.5 text-[13px]">
                        {(conv.chats || []).length === 0 ? (
                          <li className="px-1 text-[12px] text-slate-400">
                            None linked
                          </li>
                        ) : (
                          conv.chats.map((c) => (
                            <li key={c.id}>
                              <button
                                type="button"
                                onClick={() => setWaPreview(c)}
                                className="w-full rounded-xl bg-slate-50 px-3 py-2 text-left hover:bg-slate-100"
                              >
                                <p className="font-medium text-[#0f1c2e]">
                                  {c.account_label} ·{" "}
                                  {c.chat_status.replace(/_/g, " ")}
                                  {c.session_count && c.session_count > 1
                                    ? ` · ${c.session_count} sessions`
                                    : ""}
                                </p>
                                <p className="truncate text-[11px] text-slate-500">
                                  {c.label ||
                                    `${c.preview || "—"} · ${
                                      c.last_message_at
                                        ? relativeTime(c.last_message_at)
                                        : ""
                                    }`}
                                </p>
                              </button>
                            </li>
                          ))
                        )}
                      </ul>
                    </section>
                  </div>
                </aside>
              ) : null}
            </div>
          </>
        )}
      </div>

      {/* WA side preview */}
      {waPreview ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[2px]">
          <div
            className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
            data-testid="wa-preview-modal"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <div>
                <h3 className="font-semibold text-[#0f1c2e]">
                  {waPreview.display_name}
                </h3>
                <p className="text-[12px] text-slate-500">
                  {waPreview.account_label} · {waPreview.masked_phone}
                  {waPreview.session_count && waPreview.session_count > 1
                    ? ` · ${waPreview.session_count} sessions`
                    : ""}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="rounded-xl bg-[#004E91] px-3 py-1.5 text-[12px] font-semibold text-white"
                  onClick={() => router.push(`/whatsapp?id=${waPreview.id}`)}
                >
                  Open in WhatsApp
                </button>
                <button type="button" onClick={() => setWaPreview(null)}>
                  <X className="h-4 w-4 text-slate-400" />
                </button>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto bg-[#ECE5DD] p-4 text-[13px]">
              <p className="rounded-xl bg-white/80 px-3 py-2 text-slate-600">
                {waPreview.preview || "Open in WhatsApp to read the full thread."}
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {showTemplates ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[2px]">
          <div className="max-h-[80vh] w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <h3 className="font-semibold text-[#0f1c2e]">Templates</h3>
              <button type="button" onClick={() => setShowTemplates(false)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <div
              className="max-h-[60vh] overflow-y-auto p-2"
              data-testid="template-picker"
            >
              {(meta?.mail_templates || []).map((t) => (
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
            </div>
          </div>
        </div>
      ) : null}

      {showMergePicker ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[2px]">
          <div className="flex max-h-[80vh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <h3 className="font-semibold text-[#0f1c2e]">
                Merge this ticket into…
              </h3>
              <button
                type="button"
                onClick={() => setShowMergePicker(false)}
              >
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <div className="border-b border-slate-100 p-3">
              <input
                autoFocus
                value={mergeQuery}
                onChange={(e) => setMergeQuery(e.target.value)}
                placeholder="Search by ticket number or subject…"
                data-testid="merge-search"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-[#004E91]"
              />
            </div>
            <div
              className="min-h-0 flex-1 overflow-y-auto p-2"
              data-testid="merge-picker"
            >
              {(() => {
                const qNorm = mergeQuery.trim().toLowerCase();
                const candidates = items
                  .filter((r) => r.primary_ticket_id !== ticket?.id)
                  .filter(
                    (r) =>
                      !qNorm ||
                      String(r.primary_ticket_id).includes(qNorm) ||
                      r.subject?.toLowerCase().includes(qNorm) ||
                      r.display_name?.toLowerCase().includes(qNorm)
                  )
                  .slice(0, 30);
                if (!candidates.length) {
                  return (
                    <p className="py-8 text-center text-[13px] text-slate-400">
                      No matching tickets in the current list — try switching
                      to All Tickets, or search by exact ticket number.
                    </p>
                  );
                }
                return candidates.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    className="mb-1 w-full rounded-xl p-3 text-left hover:bg-slate-50"
                    onClick={() => mergeInto(r.primary_ticket_id)}
                  >
                    <p className="text-sm font-medium">
                      #{r.primary_ticket_id} · {r.display_name}
                    </p>
                    <p className="truncate text-[12px] text-slate-500">
                      {r.subject}
                    </p>
                  </button>
                ));
              })()}
            </div>
          </div>
        </div>
      ) : null}

      {cmdOpen ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/20 pt-[15vh] backdrop-blur-[1px]">
          <div
            className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
            data-testid="command-palette"
          >
            <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2.5">
              <Command className="h-4 w-4 text-slate-400" />
              <span className="text-sm text-slate-500">Quick actions</span>
              <button
                type="button"
                className="ml-auto"
                onClick={() => setCmdOpen(false)}
              >
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <div className="p-2">
              {[
                !readOnly
                  ? {
                      label: "Add tag",
                      run: () => {
                        setDetailsOpen(true);
                        setTagPickerOpen(true);
                      },
                    }
                  : null,
                !readOnly && teamStages.some((s) => s.name === "Closed")
                  ? {
                      label: "Mark closed",
                      run: () =>
                        ticket && patchTicket({ stage_name: "Closed" }),
                    }
                  : null,
                !readOnly
                  ? {
                      label: "Assign to me",
                      run: () =>
                        ticket &&
                        patchTicket({
                          user_id: meta?.session.agentId,
                          user_name: meta?.session.displayName,
                        }),
                    }
                  : null,
                {
                  label: "Toggle details",
                  run: () => setDetailsOpen((v) => !v),
                },
              ]
                .filter(
                  (a): a is { label: string; run: () => void } => a != null
                )
                .map((a) => (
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
  return <Mail className="h-3.5 w-3.5 text-slate-400" />;
}

function PaperclipIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-3.5 w-3.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d="M21.44 11.05l-8.49 8.49a5.5 5.5 0 01-7.78-7.78l8.49-8.49a3.5 3.5 0 014.95 4.95l-8.5 8.49a1.5 1.5 0 01-2.12-2.12l7.79-7.78" />
    </svg>
  );
}

function LinkedWhatsAppCard({
  chat,
  onOpen,
}: {
  chat: ChatDetail;
  onOpen: () => void;
}) {
  const n = chat.message_count ?? 0;
  return (
    <button
      type="button"
      data-testid="linked-wa-card"
      onClick={onOpen}
      className="flex w-full items-start gap-3 rounded-xl border border-emerald-200/80 bg-emerald-50/40 px-4 py-3 text-left transition hover:bg-emerald-50"
    >
      <MessageCircle className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-semibold text-emerald-950">
          WhatsApp chat · {chat.account_label || "Main"}
        </p>
        <p className="mt-0.5 text-[12px] text-emerald-900/70">
          {n} message{n === 1 ? "" : "s"}
          {chat.last_message_at ? ` · last ${formatIst(chat.last_message_at)}` : ""}
        </p>
        {chat.preview ? (
          <p className="mt-1 line-clamp-2 text-[12px] text-slate-600">
            {chat.preview}
          </p>
        ) : null}
        <span className="mt-2 inline-flex text-[12px] font-medium text-[#004E91]">
          Open WhatsApp chat →
        </span>
      </div>
    </button>
  );
}

const URL_RE =
  /((?:https?:\/\/|www\.)[^\s<>"')\]]+)/g;

/** Turn bare URLs (with or without a protocol) in plain text into real clickable links. */
function linkify(text: string) {
  const parts = text.split(URL_RE);
  return parts.map((part, i) => {
    if (i % 2 === 1) {
      const clean = part.replace(/[.,;:]+$/, "");
      const trailing = part.slice(clean.length);
      const href = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
      return (
        <span key={i}>
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#004E91] underline underline-offset-2 hover:text-[#003A6E]"
          >
            {clean}
          </a>
          {trailing}
        </span>
      );
    }
    return <span key={i}>{part}</span>;
  });
}

function EmailMessageCard({
  message,
  ticketSubject,
  customerEmail,
  customerName,
  agentEmail,
  onReply,
}: {
  message: TimelineMsg;
  ticketSubject: string;
  customerEmail: string;
  customerName?: string;
  agentEmail: string;
  onReply?: () => void;
}) {
  const [showQuoted, setShowQuoted] = useState(false);
  const { main, quoted } = useMemo(
    () => splitEmailBody(message.body || ""),
    [message.body]
  );
  const isNote = message.internal;
  const isAgent = message.role === "agent" || message.role === "lead";
  const fromEmail = isAgent ? agentEmail : customerEmail || message.email || "";
  const toEmail = isAgent ? customerEmail || "customer" : agentEmail;
  const toLabel = isAgent ? customerName || toEmail || "customer" : "me";
  const showSubject =
    message.subject &&
    ticketSubject &&
    message.subject.trim() !== ticketSubject.trim();

  if (isNote) {
    return (
      <article
        data-testid="timeline-message"
        data-email-kind="note"
        className="rounded-xl border border-amber-200/80 bg-[#FFFBEB] px-4 py-3"
      >
        <div className="mb-2 flex items-center gap-2 text-[12px]">
          <Lock className="h-3.5 w-3.5 text-amber-700" />
          <span className="font-semibold text-amber-900">Internal note</span>
          <span className="text-amber-800/70">{message.author}</span>
          <span
            className="ml-auto text-amber-800/60"
            title={formatIst(message.date)}
          >
            {relativeTime(message.date)}
          </span>
        </div>
        <div className="whitespace-pre-wrap text-[14px] leading-relaxed text-amber-950">
          {linkify(main || message.body)}
        </div>
      </article>
    );
  }

  return (
    <article
      data-testid="timeline-message"
      data-email-kind={isAgent ? "out" : "in"}
      className={cn(
        "group rounded-xl border bg-white px-5 py-4 shadow-sm transition hover:shadow-md",
        isAgent
          ? "border-l-[3px] border-l-[#004E91] border-slate-200"
          : "border-slate-200"
      )}
    >
      <header className="flex items-start gap-3">
        <span
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[14px] font-semibold",
            avatarColor(message.author || "?").bg,
            avatarColor(message.author || "?").fg
          )}
        >
          {avatarInitial(message.author)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-[14px] font-semibold text-[#0f1c2e]">
              {message.author}
            </span>
            {fromEmail ? (
              <span className="text-[12px] text-slate-400">&lt;{fromEmail}&gt;</span>
            ) : null}
            {isAgent ? (
              <span className="rounded bg-[#EFF6FF] px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-[#004E91]">
                You replied
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 text-[12px] text-slate-500">to {toLabel}</p>
          {showSubject ? (
            <p className="mt-0.5 text-[12px] text-slate-500">
              Subject: {message.subject}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <time
            className="text-[12px] text-slate-400 group-hover:hidden"
            title={formatIst(message.date)}
          >
            {relativeTime(message.date)}
          </time>
          {onReply ? (
            <div className="hidden items-center gap-0.5 group-hover:flex">
              <button
                type="button"
                onClick={onReply}
                title="Reply"
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-[#004E91]"
              >
                <Reply className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : null}
        </div>
      </header>
      <div className="mt-3 whitespace-pre-wrap text-[14px] leading-relaxed text-slate-800">
        {linkify(main || message.body)}
      </div>
      {message.attachments?.length ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {message.attachments.map((a) =>
            a.url && a.mime?.startsWith("image/") ? (
              <a
                key={a.name + a.size}
                href={a.url}
                target="_blank"
                rel="noopener noreferrer"
                className="block overflow-hidden rounded-lg border border-slate-200"
                data-testid="message-attachment"
                title={a.name}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={a.url}
                  alt={a.name}
                  className="h-28 w-28 object-cover"
                />
              </a>
            ) : a.url ? (
              <a
                key={a.name + a.size}
                href={a.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[12px] text-slate-600 hover:bg-slate-100"
                data-testid="message-attachment"
              >
                <PaperclipIcon />
                {a.name}
              </a>
            ) : (
              <span
                key={a.name + a.size}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[12px] text-slate-600"
                data-testid="message-attachment"
                title="No file stored for this historical message"
              >
                <PaperclipIcon />
                {a.name}
              </span>
            )
          )}
        </div>
      ) : null}
      {quoted ? (
        <div className="mt-2">
          <button
            type="button"
            data-testid="show-quoted"
            onClick={() => setShowQuoted((v) => !v)}
            className="text-[12px] font-medium text-slate-500 hover:text-[#004E91]"
          >
            {showQuoted ? "Hide quoted text" : "… show quoted text"}
          </button>
          {showQuoted ? (
            <pre className="mt-2 max-h-56 overflow-y-auto whitespace-pre-wrap rounded-lg bg-slate-50 px-3 py-2 text-[12px] text-slate-500">
              {linkify(quoted)}
            </pre>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

function StageMenuItem({
  label,
  active,
  onClick,
  testId,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  testId?: string;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      className={cn(
        "flex w-full items-center justify-between px-3 py-2 text-left text-[13px]",
        active
          ? "bg-[#EFF6FF] font-medium text-[#004E91]"
          : "text-slate-700 hover:bg-slate-50"
      )}
    >
      {label}
    </button>
  );
}

function historyKindLabel(kind: string) {
  switch (kind) {
    case "email_in":
      return "Email in";
    case "email_out":
      return "Email out";
    case "note":
      return "Note";
    case "stage":
      return "Stage";
    case "assignee":
      return "Assignee";
    case "mention":
      return "Mention";
    case "priority":
      return "Priority";
    case "subject":
      return "Subject";
    case "tag_add":
    case "tag_remove":
      return "Tag";
    case "sla":
      return "SLA";
    case "merge":
      return "Merge";
    case "whatsapp":
      return "WhatsApp";
    case "created":
      return "Created";
    default:
      return "Activity";
  }
}

function isTrackingKind(kind: string) {
  return [
    "stage",
    "assignee",
    "priority",
    "subject",
    "tag_add",
    "tag_remove",
  ].includes(kind);
}

function HistoryRow({ event }: { event: HistoryEvent }) {
  const [open, setOpen] = useState(false);
  const hasBody = Boolean(event.body && event.body.trim());
  const tracking =
    isTrackingKind(event.kind) &&
    event.meta?.old != null &&
    event.meta?.new != null;

  if (tracking) {
    const label =
      event.meta?.field === "stage_id"
        ? "Stage"
        : event.meta?.field === "user_id"
          ? "Assigned to"
          : event.meta?.field === "priority"
            ? "Priority"
            : event.meta?.field === "name"
              ? "Subject"
              : historyKindLabel(event.kind);
    const line = `${event.author} · ${label}: ${event.meta?.old} → ${event.meta?.new} · ${formatIst(event.date)}`;
    return (
      <div
        className="border-b border-slate-100 py-2.5"
        data-testid={`history-row-${event.kind}`}
        data-history-kind={event.kind}
        data-history-source={event.source || ""}
      >
        <p className="text-[13px] leading-relaxed text-[#0f1c2e]">{line}</p>
      </div>
    );
  }

  return (
    <div
      className="border-b border-slate-100 py-3"
      data-testid={`history-row-${event.kind}`}
      data-history-kind={event.kind}
      data-history-source={event.source || ""}
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
          {historyKindLabel(event.kind)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-medium text-[#0f1c2e]">
            {event.summary}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            {event.author} · {formatIst(event.date)}
          </p>
          {hasBody ? (
            <button
              type="button"
              className="mt-1 text-[12px] font-medium text-[#004E91]"
              onClick={() => setOpen((v) => !v)}
            >
              {open ? "Hide details" : "Show details"}
            </button>
          ) : null}
          {open && hasBody ? (
            <pre className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap rounded-xl bg-slate-50 px-3 py-2 text-[12px] text-slate-700">
              {event.body}
            </pre>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function FieldReadout({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
        {label}
      </p>
      <p className="mt-1.5 text-[13px] text-slate-800">{value || "—"}</p>
    </div>
  );
}

function FieldSelect({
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
    <label className="block">
      <span className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
        {label}
      </span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1.5 w-full rounded-xl border border-slate-200 px-2 py-2 text-[13px]"
      >
        {options.map(([v, l]) => (
          <option key={`${label}-${v}`} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}

function LabeledSelect({
  label,
  value,
  onChange,
  options,
  testId,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: [string, string][];
  testId?: string;
  disabled?: boolean;
}) {
  return (
    <label className="hidden items-center gap-1.5 sm:flex" title={label}>
      <span className="sr-only">{label}</span>
      <select
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        data-testid={testId}
        className="max-w-[180px] rounded-xl border border-slate-200 bg-white px-2 py-1.5 text-[12px] disabled:opacity-50"
      >
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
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

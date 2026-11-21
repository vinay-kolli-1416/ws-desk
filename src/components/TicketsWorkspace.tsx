"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Search,
  Send,
  Sparkles,
  Lock,
  X,
  LayoutList,
  Columns3,
  Paperclip,
} from "lucide-react";
import {
  cn,
  priorityLabel,
  relativeTime,
  slaInfo,
  formatIst,
  previewText,
} from "@/lib/utils";
import type { TicketView } from "@/lib/tickets";

type Meta = {
  stages: { id: number; name: string; fold: boolean; team_ids: number[]; sequence: number }[];
  teams: { id: number; name: string; stage_ids: number[] }[];
  tag_taxonomy: { id: number; name: string; group: string; canonical: string }[];
  canned_responses: { id: number; source: string; substitution: string }[];
  mail_templates: { id: number; name: string; subject: string; body_text: string }[];
  agents: { id: number; name: string; first_name: string; online: boolean }[];
  session: {
    displayName: string;
    agentId: number;
    role: "lead" | "agent";
  };
};

type ListItem = {
  id: number;
  ticket_ref: string;
  display_name: string;
  clean_subject: string;
  stage_name: string;
  stage_fold: boolean;
  priority: number;
  tags: string[];
  assignee: string | null;
  user_id: number | null;
  team_name: string;
  sla_fail: boolean;
  sla_deadline?: string;
  channel: string;
  write_date: string;
  preview: string;
};

type TicketDetail = {
  id: number;
  ticket_ref: string;
  display_name: string;
  partner_name: string;
  clean_subject: string;
  stage_name: string;
  stage_id: number;
  stage_fold: boolean;
  priority: number;
  tags: string[];
  tag_groups: { tag: string; group: string; canonical: string }[];
  user_id: number | false;
  user_name: string | false;
  team_id: number;
  team_name: string;
  sla_fail: boolean;
  sla_deadline?: string;
  sla_status: string;
  sla_policies: { name: string; target: string; status: string; deadline?: string }[];
  channel: string;
  masked_phone: string;
  masked_email: string;
  linked_orders: { name: string; date?: string; state?: string; amount_total?: number; awb?: string }[];
  messages: {
    id: number;
    date: string;
    author: string;
    author_role: string;
    internal: boolean;
    is_system_notice: boolean;
    body: string;
  }[];
};

const AGENT_VIEWS: { id: TicketView; label: string }[] = [
  { id: "my_open", label: "My Open" },
  { id: "unassigned", label: "Unassigned" },
  { id: "pending_us", label: "Pending Us" },
  { id: "pending_customer", label: "Pending Customer" },
  { id: "return_refund", label: "Return & Refund" },
  { id: "sla_breached", label: "SLA Breached" },
  { id: "closed", label: "Closed" },
];

const LEAD_VIEWS: { id: TicketView; label: string }[] = [
  { id: "all_open", label: "All Open" },
  { id: "unassigned", label: "Unassigned" },
  { id: "pending_us", label: "Pending Us" },
  { id: "pending_customer", label: "Pending Customer" },
  { id: "return_refund", label: "Return & Refund" },
  { id: "sla_breached", label: "SLA Breached" },
  { id: "closed", label: "Closed" },
];

export function TicketsWorkspace() {
  const searchParams = useSearchParams();
  const initialId = searchParams.get("id");
  const [meta, setMeta] = useState<Meta | null>(null);
  const [view, setView] = useState<TicketView>("my_open");
  const [mode, setMode] = useState<"list" | "kanban">("list");
  const [q, setQ] = useState("");
  const [team, setTeam] = useState("");
  const [tagGroup, setTagGroup] = useState("");
  const [priority, setPriority] = useState("");
  const [assignee, setAssignee] = useState("");
  const [items, setItems] = useState<ListItem[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(
    initialId ? Number(initialId) : null
  );
  const [ticket, setTicket] = useState<TicketDetail | null>(null);
  const [linkedChats, setLinkedChats] = useState<
    { id: number; display_name: string; chat_status: string; preview: string; account_label: string }[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showSystem, setShowSystem] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerMode, setComposerMode] = useState<"reply" | "note">("reply");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showCanned, setShowCanned] = useState(false);
  const [showMerge, setShowMerge] = useState(false);
  const [mergeTarget, setMergeTarget] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [newSubject, setNewSubject] = useState("");
  const [newName, setNewName] = useState("");
  const timelineRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);

  const isLead = meta?.session?.role === "lead";
  const views = isLead ? LEAD_VIEWS : AGENT_VIEWS;

  useEffect(() => {
    fetch("/api/meta")
      .then((r) => r.json())
      .then((m) => {
        setMeta(m);
        setView(m.session?.role === "lead" ? "all_open" : "my_open");
      })
      .catch(() => setError("Failed to load meta"));
  }, []);

  const loadList = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ view });
      if (q) params.set("q", q);
      if (team) params.set("team", team);
      if (tagGroup) params.set("tagGroup", tagGroup);
      if (priority) params.set("priority", priority);
      if (assignee) params.set("assignee", assignee);
      const res = await fetch(`/api/tickets?${params}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setItems(data.items || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    } finally {
      setLoading(false);
    }
  }, [view, q, team, tagGroup, priority, assignee]);

  useEffect(() => {
    const t = setTimeout(loadList, 100);
    return () => clearTimeout(t);
  }, [loadList]);

  useEffect(() => {
    if (!selectedId && items.length) setSelectedId(items[0].id);
  }, [items, selectedId]);

  const loadDetail = useCallback(async () => {
    if (!selectedId) {
      setTicket(null);
      return;
    }
    const res = await fetch(`/api/tickets/${selectedId}`);
    const data = await res.json();
    if (res.ok) {
      setTicket(data.ticket);
      setLinkedChats(data.linked_chats || []);
      setNotice("");
      setComposerOpen(false);
    }
  }, [selectedId]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    if (timelineRef.current) {
      timelineRef.current.scrollTop = timelineRef.current.scrollHeight;
    }
  }, [ticket?.id, ticket?.messages?.length, showSystem]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "r") {
        e.preventDefault();
        setComposerMode("reply");
        setComposerOpen(true);
        setTimeout(() => composerRef.current?.focus(), 50);
      }
      if (e.key === "n") {
        e.preventDefault();
        setComposerMode("note");
        setComposerOpen(true);
        setTimeout(() => composerRef.current?.focus(), 50);
      }
      if (e.key === "Escape") setComposerOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const visibleMessages = useMemo(() => {
    if (!ticket) return [];
    if (showSystem) return ticket.messages;
    return ticket.messages.filter((m) => !m.is_system_notice);
  }, [ticket, showSystem]);

  const systemCount = ticket?.messages.filter((m) => m.is_system_notice).length || 0;

  const teamStages = useMemo(() => {
    if (!meta || !ticket) return [];
    const teamDef = meta.teams.find((t) => t.id === ticket.team_id);
    const ids = new Set(teamDef?.stage_ids || []);
    return meta.stages
      .filter((s) => ids.has(s.id) || s.team_ids.includes(ticket.team_id))
      .sort((a, b) => a.sequence - b.sequence);
  }, [meta, ticket]);

  const openKanbanStages = useMemo(() => {
    if (!meta) return [];
    const teamId = team
      ? meta.teams.find((t) => t.name === team)?.id || 1
      : 1;
    return meta.stages
      .filter((s) => !s.fold && s.team_ids.includes(teamId))
      .sort((a, b) => a.sequence - b.sequence);
  }, [meta, team]);

  const tagGroups = useMemo(() => {
    const map = new Map<string, { name: string; canonical: string }[]>();
    for (const t of meta?.tag_taxonomy || []) {
      const g = t.group || "Other";
      if (!map.has(g)) map.set(g, []);
      map.get(g)!.push({ name: t.name, canonical: t.canonical });
    }
    return [...map.entries()];
  }, [meta]);

  async function patch(body: Record<string, unknown>) {
    if (!ticket) return;
    const res = await fetch(`/api/tickets/${ticket.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (res.ok) {
      setNotice(data.notice || "Saved");
      await loadList();
      await loadDetail();
    } else setNotice(data.error || "Failed");
  }

  async function send() {
    if (!ticket || !draft.trim()) return;
    setSending(true);
    const res = await fetch(`/api/tickets/${ticket.id}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body: draft, internal: composerMode === "note" }),
    });
    const data = await res.json();
    setSending(false);
    if (res.ok) {
      setDraft("");
      setNotice(data.notice || "Sent");
      setComposerOpen(false);
      await loadDetail();
      await loadList();
    } else setNotice(data.error || "Failed");
  }

  async function aiSuggest() {
    if (!ticket) return;
    const res = await fetch("/api/ai/suggest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ticketId: ticket.id, subject: ticket.clean_subject }),
    });
    const data = await res.json();
    if (data.suggestion) {
      setDraft(data.suggestion);
      setComposerMode("reply");
      setComposerOpen(true);
    }
  }

  async function createNew() {
    const res = await fetch("/api/tickets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        partner_name: newName || "Customer",
        clean_subject: newSubject || "New ticket",
        assign_to_me: true,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setShowNew(false);
      setNewName("");
      setNewSubject("");
      setNotice(data.notice);
      await loadList();
      setSelectedId(data.ticket.id);
    }
  }

  const groupOptions = [...new Set((meta?.tag_taxonomy || []).map((t) => t.group))];

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="tickets-workspace">
      {/* Topbar 52px */}
      <div className="flex h-[52px] shrink-0 items-center gap-2 border-b border-[#E2E8F0] bg-white px-3">
        <div className="relative min-w-[180px] flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search tickets…"
            data-testid="ticket-search"
            className="h-9 w-full rounded-lg border border-[#E2E8F0] bg-[#F6F8FB] py-1.5 pl-8 pr-3 text-[13px] outline-none focus:ring-2 focus:ring-[#004E91]/30"
          />
        </div>
        <select
          value={team}
          onChange={(e) => setTeam(e.target.value)}
          className="h-9 rounded-lg border border-[#E2E8F0] bg-white px-2 text-[12px]"
        >
          <option value="">Team</option>
          {meta?.teams.map((t) => (
            <option key={t.id} value={t.name}>
              {t.name}
            </option>
          ))}
        </select>
        <select
          value={tagGroup}
          onChange={(e) => setTagGroup(e.target.value)}
          className="hidden h-9 rounded-lg border border-[#E2E8F0] bg-white px-2 text-[12px] sm:block"
        >
          <option value="">Tag group</option>
          {groupOptions.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>
        <select
          value={priority}
          onChange={(e) => setPriority(e.target.value)}
          className="hidden h-9 rounded-lg border border-[#E2E8F0] bg-white px-2 text-[12px] md:block"
        >
          <option value="">Priority</option>
          <option value="0">Low</option>
          <option value="1">Medium</option>
          <option value="2">High</option>
          <option value="3">Urgent</option>
        </select>
        {isLead ? (
          <select
            value={assignee}
            onChange={(e) => setAssignee(e.target.value)}
            className="hidden h-9 rounded-lg border border-[#E2E8F0] bg-white px-2 text-[12px] lg:block"
            data-testid="filter-assignee"
          >
            <option value="">Assignee</option>
            <option value="unassigned">Unassigned</option>
            {meta?.agents.map((a) => (
              <option key={a.id} value={a.name}>
                {a.first_name}
              </option>
            ))}
          </select>
        ) : null}
        <div className="ml-auto flex items-center gap-1 rounded-lg border border-[#E2E8F0] p-0.5">
          <button
            type="button"
            onClick={() => setMode("list")}
            data-testid="mode-list"
            className={cn(
              "flex h-8 items-center gap-1 rounded-md px-2 text-[12px]",
              mode === "list" ? "bg-[#004E91] text-white" : "text-slate-600"
            )}
          >
            <LayoutList className="h-3.5 w-3.5" /> List
          </button>
          <button
            type="button"
            onClick={() => setMode("kanban")}
            data-testid="mode-kanban"
            className={cn(
              "flex h-8 items-center gap-1 rounded-md px-2 text-[12px]",
              mode === "kanban" ? "bg-[#004E91] text-white" : "text-slate-600"
            )}
          >
            <Columns3 className="h-3.5 w-3.5" /> Kanban
          </button>
        </div>
        <button
          type="button"
          onClick={() => setShowNew(true)}
          data-testid="new-ticket"
          className="h-9 rounded-lg bg-[#004E91] px-3 text-[12px] font-semibold text-white hover:bg-[#003A6E]"
        >
          + New Ticket
        </button>
      </div>

      {mode === "kanban" ? (
        <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto bg-[#F6F8FB] p-3" data-testid="kanban-board">
          {openKanbanStages.map((stage) => {
            const cards = items.filter((i) => i.stage_name === stage.name);
            return (
              <div
                key={stage.id}
                className="flex w-[260px] shrink-0 flex-col rounded-xl border border-[#E2E8F0] bg-white"
              >
                <div className="flex items-center justify-between border-b border-[#E2E8F0] px-3 py-2">
                  <h3 className="text-[12px] font-semibold text-[#003366]">
                    {stage.name}
                  </h3>
                  <span className="text-[11px] text-slate-500">{cards.length}</span>
                </div>
                <div className="flex-1 space-y-2 overflow-y-auto p-2">
                  {cards.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setSelectedId(c.id);
                        setMode("list");
                      }}
                      className="w-full rounded-lg border border-[#E2E8F0] bg-[#F6F8FB] p-2.5 text-left hover:border-[#004E91]/40"
                    >
                      <div className="flex items-center gap-1.5">
                        <span
                          className={cn(
                            "h-2 w-2 rounded-full",
                            c.priority >= 3
                              ? "bg-[#E83848]"
                              : c.priority === 2
                                ? "bg-orange-400"
                                : "bg-slate-300"
                          )}
                        />
                        <span className="text-[11px] text-slate-500">#{c.ticket_ref}</span>
                        {c.sla_fail ? (
                          <span className="rounded bg-red-50 px-1 text-[10px] text-[#E83848]">
                            SLA
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 truncate text-[13px] font-medium text-[#003366]">
                        {c.display_name}
                      </p>
                      <p className="truncate text-[12px] text-slate-500">
                        {c.clean_subject}
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {c.tags.map((t) => (
                          <span
                            key={t}
                            className="rounded bg-[#DCEBFA] px-1.5 py-0.5 text-[10px] text-[#004E91]"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1">
          {/* Left queue 320px */}
          <div className="flex w-[320px] shrink-0 flex-col border-r border-[#E2E8F0] bg-white">
            <div className="flex flex-wrap gap-1 border-b border-[#E2E8F0] p-2">
              {views.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setView(v.id)}
                  data-testid={`view-${v.id}`}
                  className={cn(
                    "rounded-full px-2.5 py-1 text-[11px] font-medium",
                    view === v.id
                      ? "bg-[#004E91] text-white"
                      : "bg-[#F6F8FB] text-slate-600 hover:text-[#003366]"
                  )}
                >
                  {v.label}
                </button>
              ))}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {loading ? (
                <p className="p-4 text-[13px] text-slate-500">Loading…</p>
              ) : error ? (
                <p className="p-4 text-[13px] text-[#E83848]">{error}</p>
              ) : items.length === 0 ? (
                <p className="p-4 text-[13px] text-slate-500">No tickets in this queue</p>
              ) : (
                items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    data-testid={`ticket-item-${item.id}`}
                    className={cn(
                      "w-full border-b border-[#E2E8F0] px-3 py-2.5 text-left transition",
                      selectedId === item.id
                        ? "bg-[#EFF6FF]"
                        : "hover:bg-[#F6F8FB]"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[13px] font-semibold text-[#003366]">
                        {item.display_name}
                      </span>
                      <span className="shrink-0 text-[11px] text-slate-400">
                        {relativeTime(item.write_date)}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-[12px] text-slate-600">
                      {item.clean_subject}
                    </p>
                    <div className="mt-1 flex items-center gap-1.5">
                      <span className="rounded bg-[#DCEBFA] px-1.5 py-0.5 text-[10px] font-medium text-[#004E91]">
                        {item.stage_name}
                      </span>
                      {item.sla_fail ? (
                        <span className="rounded bg-red-50 px-1.5 py-0.5 text-[10px] text-[#E83848]">
                          SLA
                        </span>
                      ) : null}
                      <span className="text-[10px] text-slate-400">#{item.ticket_ref}</span>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Center thread */}
          <div className="flex min-w-0 flex-1 flex-col bg-[#F6F8FB]" data-testid="conversation-pane">
            {!ticket ? (
              <p className="p-6 text-[13px] text-slate-500">Select a ticket</p>
            ) : (
              <>
                <div className="shrink-0 border-b border-[#E2E8F0] bg-white px-4 py-2.5" style={{ maxHeight: 68 }}>
                  <div className="flex items-center gap-2">
                    <h2 className="text-[15px] font-semibold text-[#003366]" data-testid="ticket-customer">
                      {ticket.display_name}
                    </h2>
                    <span className="rounded-full bg-[#DCEBFA] px-2 py-0.5 text-[11px] font-medium text-[#004E91]" data-testid="ticket-stage">
                      {ticket.stage_name}
                    </span>
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[11px] font-medium",
                        ticket.priority >= 3
                          ? "bg-red-50 text-[#E83848]"
                          : "bg-slate-100 text-slate-600"
                      )}
                    >
                      {priorityLabel(ticket.priority)}
                    </span>
                    <div className="relative ml-auto">
                      <details className="group">
                        <summary className="cursor-pointer list-none rounded px-2 py-1 text-slate-500 hover:bg-slate-100">
                          ⋯
                        </summary>
                        <div className="absolute right-0 z-20 mt-1 w-48 rounded-lg border border-[#E2E8F0] bg-white py-1 shadow-lg">
                          <button
                            type="button"
                            className="block w-full px-3 py-1.5 text-left text-[12px] hover:bg-slate-50"
                            onClick={() => patch({ stage_name: "Cancelled" })}
                          >
                            Cancel Ticket
                          </button>
                          <button
                            type="button"
                            className="block w-full px-3 py-1.5 text-left text-[12px] hover:bg-slate-50"
                            onClick={() => patch({ stage_name: "Converted" })}
                          >
                            Mark Converted
                          </button>
                          <button
                            type="button"
                            className="block w-full px-3 py-1.5 text-left text-[12px] hover:bg-slate-50"
                            onClick={() => setShowMerge(true)}
                          >
                            Merge into…
                          </button>
                        </div>
                      </details>
                    </div>
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 text-[12px] text-slate-500">
                    <span className="truncate font-medium text-slate-700" data-testid="ticket-subject">
                      {ticket.clean_subject}
                    </span>
                    <span>·</span>
                    <span>{ticket.team_name}</span>
                    <button
                      type="button"
                      onClick={() => setShowSystem((v) => !v)}
                      className="ml-auto text-[11px] text-[#004E91] hover:underline"
                    >
                      {showSystem ? "Hide" : "Show"} system activity ({systemCount})
                    </button>
                  </div>
                </div>

                <div
                  ref={timelineRef}
                  className="min-h-0 flex-1 overflow-y-auto px-4 py-3"
                  data-testid="timeline"
                >
                  <div className="mx-auto flex max-w-3xl flex-col gap-2.5">
                    {visibleMessages.map((m) => {
                      if (m.is_system_notice) {
                        return (
                          <div
                            key={m.id}
                            className="my-1 text-center text-[11px] text-slate-400"
                          >
                            {previewText(m.body, 120)} · {relativeTime(m.date)}
                          </div>
                        );
                      }
                      const isCustomer = m.author_role === "customer";
                      const isNote = m.internal;
                      const isBot = m.author_role === "bot" || m.author === "OdooBot";
                      return (
                        <div
                          key={m.id}
                          className={cn(
                            "max-w-[85%] rounded-xl px-3.5 py-2.5 text-[13px] leading-relaxed shadow-sm",
                            isCustomer
                              ? "self-start border border-[#E2E8F0] bg-white text-slate-800"
                              : isNote
                                ? "self-end border border-amber-200 bg-[#FFFBEB] text-amber-950"
                                : isBot
                                  ? "self-end bg-[#F1F5F9] text-slate-700"
                                  : "self-end bg-[#EFF6FF] text-slate-800"
                          )}
                        >
                          <div className="mb-1 flex items-center gap-1.5 text-[11px] text-slate-500">
                            {isNote ? <Lock className="h-3 w-3" /> : null}
                            <span className="font-medium">
                              {isBot ? "Bot" : m.author}
                            </span>
                            {isNote ? <span>· Internal note</span> : null}
                            <span className="ml-auto">{relativeTime(m.date)}</span>
                          </div>
                          <div className="whitespace-pre-wrap">{m.body}</div>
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

                {/* Collapsible composer */}
                {!composerOpen ? (
                  <div className="flex h-12 shrink-0 items-center gap-2 border-t border-[#E2E8F0] bg-white px-3">
                    <button
                      type="button"
                      data-testid="composer-reply"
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
                      data-testid="composer-note"
                      onClick={() => {
                        setComposerMode("note");
                        setComposerOpen(true);
                      }}
                      className="rounded-full border border-[#E2E8F0] px-3.5 py-1.5 text-[12px] font-medium text-slate-700"
                    >
                      Internal Note
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setComposerMode("reply");
                        setComposerOpen(true);
                        setShowTemplates(true);
                      }}
                      className="rounded-full border border-[#E2E8F0] px-3.5 py-1.5 text-[12px] text-slate-700"
                    >
                      Templates ▾
                    </button>
                    <button
                      type="button"
                      onClick={aiSuggest}
                      data-testid="ai-suggest"
                      className="inline-flex items-center gap-1 rounded-full border border-[#E2E8F0] px-3.5 py-1.5 text-[12px] text-slate-700"
                    >
                      <Sparkles className="h-3.5 w-3.5" /> AI Suggest
                    </button>
                  </div>
                ) : (
                  <div className="shrink-0 border-t border-[#E2E8F0] bg-white p-3" style={{ maxHeight: 220 }}>
                    <div className="mb-2 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setComposerMode("reply")}
                        className={cn(
                          "rounded-full px-3 py-1 text-[12px] font-medium",
                          composerMode === "reply"
                            ? "bg-[#004E91] text-white"
                            : "bg-slate-100 text-slate-600"
                        )}
                      >
                        Reply
                      </button>
                      <button
                        type="button"
                        onClick={() => setComposerMode("note")}
                        className={cn(
                          "rounded-full px-3 py-1 text-[12px] font-medium",
                          composerMode === "note"
                            ? "bg-amber-500 text-white"
                            : "bg-slate-100 text-slate-600"
                        )}
                      >
                        Note
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowTemplates((v) => !v)}
                        className="text-[12px] text-[#004E91]"
                      >
                        Mail templates
                      </button>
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
                        className="ml-auto rounded p-1 text-slate-400 hover:bg-slate-100"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                    {showTemplates ? (
                      <div className="mb-2 max-h-24 overflow-y-auto rounded border border-[#E2E8F0] bg-[#F6F8FB] p-1">
                        {meta?.mail_templates.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            className="block w-full truncate rounded px-2 py-1 text-left text-[12px] hover:bg-white"
                            onClick={() => {
                              setDraft(t.body_text || t.subject);
                              setShowTemplates(false);
                            }}
                          >
                            {t.name}
                          </button>
                        ))}
                      </div>
                    ) : null}
                    {showCanned ? (
                      <div className="mb-2 max-h-24 overflow-y-auto rounded border border-[#E2E8F0] bg-[#F6F8FB] p-1">
                        {meta?.canned_responses.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            className="block w-full truncate rounded px-2 py-1 text-left text-[12px] hover:bg-white"
                            onClick={() => {
                              setDraft(
                                (draft ? draft + "\n" : "") + c.substitution
                              );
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
                      onChange={(e) => {
                        setDraft(e.target.value);
                        if (e.target.value.endsWith("/")) setShowCanned(true);
                      }}
                      placeholder={
                        composerMode === "note"
                          ? "Internal note — @agent to mention…"
                          : "Write a reply…"
                      }
                      data-testid="composer-input"
                      className="min-h-[84px] w-full resize-none rounded-lg border border-[#E2E8F0] px-3 py-2 text-[13px] outline-none focus:ring-2 focus:ring-[#004E91]/25"
                    />
                    <div className="mt-2 flex items-center gap-2">
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 rounded border border-[#E2E8F0] px-2 py-1 text-[11px] text-slate-500"
                        onClick={() =>
                          setNotice("Attachment simulated in demo mode")
                        }
                      >
                        <Paperclip className="h-3.5 w-3.5" /> Attach
                      </button>
                      <button
                        type="button"
                        disabled={sending || !draft.trim()}
                        onClick={send}
                        data-testid="composer-send"
                        className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-[#004E91] px-3.5 py-1.5 text-[12px] font-semibold text-white disabled:opacity-50"
                      >
                        <Send className="h-3.5 w-3.5" />
                        {sending ? "Sending…" : "Send"}
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Right inspector 300px */}
          {ticket ? (
            <div className="hidden w-[300px] shrink-0 flex-col overflow-y-auto border-l border-[#E2E8F0] bg-white xl:flex" data-testid="inspector">
              <section className="border-b border-[#E2E8F0] p-3">
                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Status & Stage
                </h3>
                <select
                  value={ticket.stage_name}
                  onChange={(e) => patch({ stage_name: e.target.value })}
                  data-testid="stage-select"
                  className="mt-2 w-full rounded-lg border border-[#E2E8F0] px-2 py-2 text-[13px]"
                >
                  <optgroup label="Open">
                    {teamStages
                      .filter((s) => !s.fold)
                      .map((s) => (
                        <option key={s.id} value={s.name}>
                          {s.name}
                        </option>
                      ))}
                  </optgroup>
                  <optgroup label="Closing">
                    {teamStages
                      .filter((s) => s.fold)
                      .map((s) => (
                        <option key={s.id} value={s.name}>
                          {s.name}
                        </option>
                      ))}
                  </optgroup>
                </select>
                <button
                  type="button"
                  onClick={() => patch({ stage_name: "Solved" })}
                  data-testid="mark-solved"
                  className="mt-2 w-full rounded-lg bg-[#004E91] py-2 text-[12px] font-semibold text-white"
                >
                  Mark Solved
                </button>
              </section>

              <section className="border-b border-[#E2E8F0] p-3">
                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Assignment & Priority
                </h3>
                <select
                  value={ticket.user_id || ""}
                  onChange={(e) => {
                    const id = Number(e.target.value);
                    const agent = meta?.agents.find((a) => a.id === id);
                    patch({
                      user_id: id || false,
                      user_name: agent?.name || false,
                    });
                  }}
                  data-testid="assignee-select"
                  className="mt-2 w-full rounded-lg border border-[#E2E8F0] px-2 py-2 text-[13px]"
                >
                  <option value="">Unassigned</option>
                  {meta?.agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.online ? "● " : "○ "}
                      {a.first_name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() =>
                    patch({
                      user_id: meta?.session.agentId,
                      user_name: meta?.session.displayName,
                    })
                  }
                  className="mt-2 w-full rounded-lg border border-[#E2E8F0] py-1.5 text-[12px]"
                >
                  Assign to me
                </button>
                <select
                  value={ticket.priority}
                  onChange={(e) =>
                    patch({ priority: Number(e.target.value) })
                  }
                  data-testid="priority-select"
                  className="mt-2 w-full rounded-lg border border-[#E2E8F0] px-2 py-2 text-[13px]"
                >
                  <option value={0}>Low (0)</option>
                  <option value={1}>Medium (1)</option>
                  <option value={2}>High (2)</option>
                  <option value={3}>Urgent (3)</option>
                </select>
              </section>

              <section className="border-b border-[#E2E8F0] p-3">
                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  SLA Policies
                </h3>
                <ul className="mt-2 space-y-2">
                  {(ticket.sla_policies || []).map((p) => (
                    <li key={p.name} className="rounded-lg bg-[#F6F8FB] p-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12px] font-medium text-[#003366]">
                          {p.name}
                        </span>
                        <span
                          className={cn(
                            "rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase",
                            p.status === "failed" || p.status === "breached"
                              ? "bg-red-50 text-[#E83848]"
                              : p.status === "reached"
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-amber-50 text-amber-700"
                          )}
                        >
                          {p.status}
                        </span>
                      </div>
                      {p.deadline ? (
                        <p className="mt-1 text-[11px] text-slate-500">
                          {formatIst(p.deadline)}
                        </p>
                      ) : null}
                    </li>
                  ))}
                  {!ticket.sla_policies?.length ? (
                    <p className="text-[12px] text-slate-500">
                      {slaInfo(ticket.sla_deadline, ticket.sla_fail).label}
                    </p>
                  ) : null}
                </ul>
                {(ticket.stage_name === "Follow-Up Pending Customer" ||
                  ticket.stage_name === "Return & Refund") && (
                  <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-[11px] text-amber-800">
                    Note: Odoo SLA clock continues in this stage.
                  </p>
                )}
              </section>

              <section className="border-b border-[#E2E8F0] p-3">
                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Tags
                </h3>
                <div className="mt-2 flex flex-wrap gap-1">
                  {ticket.tags.map((t) => (
                    <span
                      key={t}
                      className="inline-flex items-center gap-1 rounded-full bg-[#DCEBFA] px-2 py-0.5 text-[11px] text-[#004E91]"
                    >
                      {t}
                      <button
                        type="button"
                        onClick={() =>
                          patch({ tags: ticket.tags.filter((x) => x !== t) })
                        }
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <details className="mt-2">
                  <summary className="cursor-pointer text-[12px] font-medium text-[#004E91]">
                    + Tag
                  </summary>
                  <div className="mt-2 max-h-40 space-y-2 overflow-y-auto">
                    {tagGroups.map(([group, tags]) => (
                      <div key={group}>
                        <p className="text-[10px] font-semibold uppercase text-slate-400">
                          {group}
                        </p>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {tags.map((t) => (
                            <button
                              key={t.name}
                              type="button"
                              className="rounded border border-[#E2E8F0] px-1.5 py-0.5 text-[11px] hover:bg-[#EFF6FF]"
                              onClick={() => {
                                if (!ticket.tags.includes(t.name)) {
                                  patch({ tags: [...ticket.tags, t.name] });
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
              </section>

              <section className="border-b border-[#E2E8F0] p-3">
                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Linked WhatsApp
                </h3>
                {linkedChats.length === 0 ? (
                  <p className="mt-2 text-[12px] text-slate-500">No linked chats</p>
                ) : (
                  <ul className="mt-2 space-y-2">
                    {linkedChats.map((c) => (
                      <li key={c.id} className="rounded-lg border border-[#E2E8F0] p-2">
                        <p className="text-[12px] font-medium">{c.display_name}</p>
                        <p className="truncate text-[11px] text-slate-500">
                          {c.chat_status} · {previewText(c.preview, 60)}
                        </p>
                        <a
                          href={`/whatsapp?id=${c.id}`}
                          className="mt-1 inline-block text-[11px] font-medium text-[#004E91]"
                        >
                          Open in WhatsApp →
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="p-3">
                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Orders
                </h3>
                {(ticket.linked_orders || []).length === 0 ? (
                  <p className="mt-2 text-[12px] text-slate-500">No linked orders</p>
                ) : (
                  <ul className="mt-2 space-y-2">
                    {ticket.linked_orders.map((o, i) => (
                      <li key={i} className="rounded-lg bg-[#F6F8FB] p-2 text-[12px]">
                        <p className="font-medium">{o.name}</p>
                        <p className="text-slate-500">
                          {o.state}
                          {o.amount_total != null ? ` · ₹${o.amount_total}` : ""}
                          {o.awb ? ` · AWB ${o.awb}` : ""}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          ) : null}
        </div>
      )}

      {showMerge && ticket ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-4 shadow-xl">
            <h3 className="font-semibold text-[#003366]">Merge into another ticket</h3>
            <input
              value={mergeTarget}
              onChange={(e) => setMergeTarget(e.target.value)}
              placeholder="Target ticket id / ref"
              className="mt-3 w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-[13px]"
            />
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowMerge(false)}
                className="rounded-lg px-3 py-1.5 text-[12px]"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="merge-confirm"
                onClick={async () => {
                  await patch({ merge_into: Number(mergeTarget) });
                  setShowMerge(false);
                }}
                className="rounded-lg bg-[#004E91] px-3 py-1.5 text-[12px] text-white"
              >
                Merge
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {showNew ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-4 shadow-xl">
            <h3 className="font-semibold text-[#003366]">New manual ticket</h3>
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Customer name"
              className="mt-3 w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-[13px]"
            />
            <input
              value={newSubject}
              onChange={(e) => setNewSubject(e.target.value)}
              placeholder="Subject"
              className="mt-2 w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-[13px]"
            />
            <div className="mt-3 flex justify-end gap-2">
              <button type="button" onClick={() => setShowNew(false)} className="px-3 py-1.5 text-[12px]">
                Cancel
              </button>
              <button
                type="button"
                onClick={createNew}
                className="rounded-lg bg-[#004E91] px-3 py-1.5 text-[12px] text-white"
              >
                Create
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

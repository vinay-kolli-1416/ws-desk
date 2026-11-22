"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Search,
  Send,
  X,
  PanelRight,
  Lock,
  Mail,
  Users,
  Settings,
  ChevronDown,
} from "lucide-react";
import {
  cn,
  relativeTime,
  consoleRelativeTime,
  deliveryTicks,
  avatarColor,
} from "@/lib/utils";
import { chatStatusLabel, WA_QUEUES } from "@/lib/whatsapp";
import {
  CannedBrowseButton,
  CannedMenu,
  useCannedSlash,
} from "@/components/CannedPicker";

type Meta = {
  wa_templates: {
    id: number;
    name: string;
    body: string;
    category: string;
  }[];
  canned_responses: { id: number; source: string; substitution: string }[];
  agents: { id: number; name: string; first_name: string; online: boolean }[];
  tags?: { id: number; name: string }[];
  session: {
    displayName: string;
    agentId: number;
    role: "lead" | "agent" | "manager";
    username?: string;
  };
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
  needs_reply?: boolean;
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
  ws_tag_exempt?: boolean;
  tag_required?: boolean;
  console_tab?: string;
  ws_known_order?: string;
  ws_known_product?: string;
  ws_topic_family?: string;
  ws_feedback_rating?: string | false;
  ws_manager_feedback_rating?: string | false;
  ws_manager_feedback_notes?: string;
  session_count?: number;
  is_closed?: boolean;
  ws_missed_chat?: boolean;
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

type AgentRow = {
  user_id: number;
  name: string;
  first_name: string;
  role: string;
  is_active: boolean;
  open_chats: number;
  max_open_chats: number;
  over_cap?: boolean;
  label?: string;
};

type Board = {
  agents: AgentRow[];
  config: {
    max_open_chats: number;
    business_hours: { start: string; end: string; timezone: string; days: string };
    csat_totals: { great: number; okay: number; not_good: number };
  };
  unassigned: number;
  csat: { great: number; okay: number; not_good: number };
  canManage: boolean;
  myAvailability: AgentRow | null;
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
  const [board, setBoard] = useState<Board | null>(null);
  const [isMgr, setIsMgr] = useState(false);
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
  const [availability, setAvailability] = useState<"active" | "away">("away");
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferTo, setTransferTo] = useState<number | "">("");
  const [tagPrompt, setTagPrompt] = useState(false);
  const [pendingTag, setPendingTag] = useState("");
  const [reopenOpen, setReopenOpen] = useState(false);
  const [reopenMode, setReopenMode] = useState<"message" | "templates" | null>(
    null
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [feedbackNotes, setFeedbackNotes] = useState("");
  const [queueMenuOpen, setQueueMenuOpen] = useState(false);
  const timelineRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const queueMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("/api/meta")
      .then((r) => r.json())
      .then((data: Meta) => {
        setMeta(data);
        const mgr =
          data.session?.role === "lead" || data.session?.role === "manager";
        setIsMgr(mgr);
        // Agents land on Mine unless URL already set a queue
        if (
          !searchParams.get("queue") &&
          data.session?.role === "agent"
        ) {
          setQueue("mine");
        }
      })
      .catch(() => {});
    fetch("/api/whatsapp/availability")
      .then((r) => r.json())
      .then((data) => {
        if (data.myAvailability) {
          setAvailability(data.myAvailability.is_active ? "active" : "away");
        }
        setBoard(data);
        setIsMgr(Boolean(data.canManage));
      })
      .catch(() => {});
  }, [searchParams]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const tag = (e.target as HTMLElement)?.tagName;
        if (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          (e.target as HTMLElement)?.isContentEditable
        )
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
    if (data.board) setBoard(data.board);
    if (typeof data.isManager === "boolean") setIsMgr(data.isManager);
    setLoading(false);
  }, [queue, account, q]);

  useEffect(() => {
    const t = setTimeout(loadList, 100);
    return () => clearTimeout(t);
  }, [loadList]);

  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth < 768) return;
    if (queue === "agents") return;
    if (!selectedId && items.length) setSelectedId(items[0].id);
  }, [items, selectedId, queue]);

  const loadDetail = useCallback(async () => {
    if (!selectedId || queue === "agents") {
      setChat(null);
      return;
    }
    const res = await fetch(`/api/whatsapp/${selectedId}`);
    const data = await res.json();
    if (res.ok) {
      setChat(data.chat);
      setNotice("");
      setTplPreview(null);
      setTagPrompt(false);
      setReopenOpen(false);
      setReopenMode(null);
      setFeedbackNotes(data.chat?.ws_manager_feedback_notes || "");
    }
  }, [selectedId, queue]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    if (timelineRef.current) {
      timelineRef.current.scrollTop = timelineRef.current.scrollHeight;
    }
  }, [chat?.id, chat?.messages?.length]);

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (
        queueMenuRef.current &&
        !queueMenuRef.current.contains(e.target as Node)
      ) {
        setQueueMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const windowClosed = chat?.window_status === "expired";
  const chatClosed =
    chat?.is_closed ||
    chat?.chat_status === "closed" ||
    chat?.console_tab === "closed" ||
    chat?.ws_missed_chat;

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

  const cannedItems = meta?.canned_responses || [];
  const cannedCtx = {
    agentName: meta?.session.displayName,
    customerName: chat?.display_name || chat?.customer_name,
  };
  const canned = useCannedSlash(draft, cannedItems, setDraft, cannedCtx);

  const tagOptions = useMemo(() => {
    const fromMeta = (meta?.tags || []).map((t) => t.name).filter(Boolean);
    const fallback = [
      "Order Status",
      "Installation",
      "Refund",
      "Spare Parts",
      "General Enquiry",
    ];
    return [...new Set([...fromMeta, ...fallback])].slice(0, 24);
  }, [meta]);

  const timelineItems = useMemo(() => {
    if (!chat?.messages?.length)
      return [] as {
        kind: "divider" | "msg";
        key: string;
        msg?: ChatMessage;
        label?: string;
      }[];
    const out: {
      kind: "divider" | "msg";
      key: string;
      msg?: ChatMessage;
      label?: string;
    }[] = [];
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
    if (!chat) return null;
    setSending(true);
    const res = await fetch(`/api/whatsapp/${chat.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    setSending(false);
    setNotice(data.notice || data.error || "");
    if (data.blocked) {
      setTagPrompt(true);
      return data;
    }
    if (res.ok) {
      setDraft("");
      setTplPreview(null);
      setTransferOpen(false);
      setTagPrompt(false);
      setReopenOpen(false);
      setReopenMode(null);
      await refresh();
    }
    return data;
  }

  async function toggleAvailability() {
    const next = availability === "active" ? false : true;
    const res = await fetch("/api/whatsapp/availability", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        user_id: meta?.session.agentId,
        is_active: next,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setAvailability(next ? "active" : "away");
      setNotice(data.notice || "");
      if (data.board) setBoard(data.board);
      await loadList();
    } else {
      setNotice(data.error || "Could not update availability");
    }
  }

  async function toggleAgentActive(userId: number, isActive: boolean) {
    const res = await fetch("/api/whatsapp/availability", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user_id: userId, is_active: isActive }),
    });
    const data = await res.json();
    if (res.ok) {
      if (data.board) setBoard(data.board);
      if (userId === meta?.session.agentId) {
        setAvailability(isActive ? "active" : "away");
      }
      setNotice(data.notice || "");
      await loadList();
    }
  }

  const showAgentsPanel = queue === "agents";

  return (
    <div className="flex h-full min-h-0 bg-[#F7F9FC]" data-testid="whatsapp-app">
      {/* List */}
      <div
        className={cn(
          "flex w-full shrink-0 flex-col border-r border-slate-200/80 bg-white md:w-[360px]",
          selectedId && !showAgentsPanel ? "hidden md:flex" : "flex"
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
            <div className="flex items-center gap-1.5">
              {isMgr ? (
                <button
                  type="button"
                  data-testid="wa-settings"
                  onClick={() => setSettingsOpen(true)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 text-slate-500 hover:bg-slate-50"
                  title="Settings"
                >
                  <Settings className="h-3.5 w-3.5" />
                </button>
              ) : null}
              <button
                type="button"
                data-testid="wa-availability"
                onClick={toggleAvailability}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium",
                  availability === "active"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-slate-200 bg-slate-50 text-slate-600"
                )}
              >
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    availability === "active" ? "bg-emerald-500" : "bg-slate-400"
                  )}
                />
                {availability === "active" ? "Active" : "Away"}
              </button>
            </div>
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

          <div className="relative" ref={queueMenuRef} data-testid="wa-tabs">
            <button
              type="button"
              data-testid="wa-queue-filter"
              onClick={() => setQueueMenuOpen((v) => !v)}
              className="inline-flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-left text-[13px] font-medium text-slate-700 shadow-sm"
            >
              <span>
                <span className="text-slate-400">Queue:</span>{" "}
                {queueTabs.find((t) => t.id === queue)?.label || queue}
                {queue !== "agents" ? (
                  <span className="text-slate-400">
                    {" "}
                    ({counts[queue] ?? 0})
                  </span>
                ) : null}
              </span>
              <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
            </button>
            {queueMenuOpen ? (
              <div
                className="absolute left-0 right-0 z-30 mt-1 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg"
                data-testid="wa-queue-menu"
              >
                {queueTabs.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    data-testid={`wa-tab-${t.id}`}
                    onClick={() => {
                      setQueue(t.id);
                      if (t.id === "agents") setSelectedId(null);
                      setQueueMenuOpen(false);
                    }}
                    className={cn(
                      "flex w-full items-center justify-between px-3 py-2 text-left text-[13px]",
                      queue === t.id
                        ? "bg-[#EFF6FF] font-medium text-[#004E91]"
                        : "text-slate-700 hover:bg-slate-50"
                    )}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      {t.label}
                      {t.id === "agents" ? (
                        <Users className="h-3 w-3 opacity-70" />
                      ) : null}
                    </span>
                    {t.id !== "agents" ? (
                      <span className="text-slate-400">
                        {counts[t.id] ?? 0}
                      </span>
                    ) : null}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto" data-testid="wa-list">
          {showAgentsPanel ? (
            <div className="p-4 md:hidden">
              <p className="text-[13px] text-slate-500">
                Open the Agents panel on the right, or rotate to landscape.
              </p>
            </div>
          ) : loading ? (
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
                    {item.unread || item.needs_reply ? (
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

      {/* Main column */}
      <div
        className={cn(
          "min-w-0 flex-1 flex-col",
          showAgentsPanel || selectedId ? "flex" : "hidden md:flex"
        )}
        data-testid="wa-thread"
      >
        {showAgentsPanel ? (
          <div className="min-h-0 flex-1 overflow-y-auto p-6">
            <AgentsBoard
              board={board}
              onToggle={toggleAgentActive}
              canManage={isMgr}
            />
          </div>
        ) : !chat ? (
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
                      chat.ws_missed_chat
                        ? "missed"
                        : chat.chat_status === "bot_handling" ||
                            chat.console_tab === "bot"
                          ? "bot"
                          : chatClosed
                            ? "closed"
                            : "open"
                    )}
                  </span>
                  {windowClosed ? (
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] text-amber-800">
                      Window closed
                    </span>
                  ) : null}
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

              {chat.console_tab === "bot" ||
              chat.chat_status === "bot_handling" ? (
                <button
                  type="button"
                  data-testid="wa-takeover"
                  onClick={() => action({ action: "take_over" })}
                  className="h-8 shrink-0 rounded-xl bg-[#004E91] px-3 text-[12px] font-semibold text-white"
                >
                  Take over
                </button>
              ) : null}

              {chat.ws_missed_chat ? (
                <button
                  type="button"
                  data-testid="wa-apology"
                  onClick={() => action({ action: "apology" })}
                  className="h-8 shrink-0 rounded-xl border border-amber-200 bg-amber-50 px-3 text-[12px] font-medium text-amber-900"
                >
                  Apology & reopen
                </button>
              ) : null}

              <button
                type="button"
                data-testid="wa-transfer-open"
                onClick={() => {
                  setTransferTo("");
                  setTransferOpen(true);
                }}
                className="h-8 shrink-0 rounded-xl border border-slate-200 bg-white px-2.5 text-[12px] text-slate-600"
              >
                Transfer
              </button>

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

              {chatClosed ? (
                <div className="relative shrink-0">
                  <button
                    type="button"
                    data-testid="wa-reopen"
                    onClick={() => setReopenOpen((v) => !v)}
                    className="h-8 rounded-xl border border-slate-200 bg-white px-3 text-[12px] font-medium text-slate-700"
                  >
                    Reopen ▾
                  </button>
                  {reopenOpen ? (
                    <div
                      className="absolute right-0 z-30 mt-1 w-44 rounded-xl border border-slate-200 bg-white py-1 shadow-lg"
                      data-testid="wa-reopen-menu"
                    >
                      <button
                        type="button"
                        className="block w-full px-3 py-2 text-left text-[13px] hover:bg-slate-50"
                        data-testid="wa-reopen-message"
                        onClick={() => {
                          setReopenMode("message");
                          setReopenOpen(false);
                          setComposerMode("reply");
                        }}
                      >
                        Message
                      </button>
                      <button
                        type="button"
                        className="block w-full px-3 py-2 text-left text-[13px] hover:bg-slate-50"
                        data-testid="wa-reopen-templates"
                        onClick={() => {
                          setReopenMode("templates");
                          setReopenOpen(false);
                        }}
                      >
                        Templates
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : (
                <button
                  type="button"
                  data-testid="wa-close"
                  onClick={() => action({ action: "close" })}
                  className="h-8 shrink-0 rounded-xl border border-slate-200 px-3 text-[12px] font-medium text-slate-700 hover:bg-slate-50"
                >
                  Close
                </button>
              )}
            </header>

            {/* Inline tags */}
            <div
              className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 bg-white px-4 py-2"
              data-testid="wa-tags-bar"
            >
              {(chat.tags || []).map((t) => (
                <span
                  key={t}
                  className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700"
                >
                  {t}
                </span>
              ))}
              <select
                value=""
                data-testid="wa-add-tag"
                onChange={(e) => {
                  const tag = e.target.value;
                  if (!tag) return;
                  action({
                    tags: [...new Set([...(chat.tags || []), tag])],
                  });
                }}
                className="h-7 rounded-full border border-dashed border-slate-300 bg-white px-2 text-[11px] text-slate-500"
              >
                <option value="">+ Tag</option>
                {tagOptions.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              {chat.ws_tag_exempt ? (
                <span className="text-[11px] text-slate-400">Tag exempt</span>
              ) : null}
            </div>

            {tagPrompt ? (
              <div
                className="flex flex-wrap items-center gap-2 border-b border-amber-100 bg-amber-50 px-4 py-2"
                data-testid="wa-tag-prompt"
              >
                <p className="text-[12px] text-amber-900">
                  Select at least 1 tag to close this chat.
                </p>
                <select
                  value={pendingTag}
                  onChange={(e) => setPendingTag(e.target.value)}
                  data-testid="wa-tag-prompt-select"
                  className="h-8 rounded-lg border border-amber-200 bg-white px-2 text-[12px]"
                >
                  <option value="">Choose tag…</option>
                  {tagOptions.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  data-testid="wa-tag-prompt-close"
                  disabled={!pendingTag || sending}
                  onClick={() =>
                    action({ action: "close", tags: [pendingTag] })
                  }
                  className="rounded-lg bg-[#004E91] px-3 py-1.5 text-[12px] font-semibold text-white disabled:opacity-40"
                >
                  Close with tag
                </button>
                <button
                  type="button"
                  onClick={() => setTagPrompt(false)}
                  className="text-[12px] text-slate-500"
                >
                  Cancel
                </button>
              </div>
            ) : null}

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
                  {reopenMode === "templates" ||
                  (windowClosed && composerMode === "reply" && !reopenMode) ? (
                    <div data-testid="wa-template-composer">
                      <p className="mb-2 text-[12px] text-amber-800">
                        {chatClosed
                          ? "Reopen with an approved template."
                          : "24-hour window closed — choose a template to message the customer."}
                      </p>
                      {!chatClosed ? (
                        <div className="mb-2 flex gap-1">
                          <button
                            type="button"
                            onClick={() => setComposerMode("note")}
                            className="rounded-lg px-2.5 py-1 text-[12px] text-slate-500 hover:bg-slate-50"
                          >
                            Switch to note
                          </button>
                        </div>
                      ) : null}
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
                                      chatClosed
                                        ? action({
                                            action: "reopen",
                                            mode: "template",
                                            template_id: t.id,
                                          })
                                        : action({
                                            action: "send_template",
                                            template_id: t.id,
                                          })
                                    }
                                    className="rounded-xl bg-[#004E91] px-3 py-1.5 text-[12px] font-semibold text-white"
                                  >
                                    {chatClosed
                                      ? "Reopen with template"
                                      : "Send template"}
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
                        <div className="ml-auto">
                          <CannedBrowseButton
                            items={cannedItems}
                            onPick={(item) => canned.pick(item)}
                            testId="wa-canned-browse"
                          />
                        </div>
                      </div>
                      <div className="relative">
                        <CannedMenu
                          open={canned.open}
                          items={canned.filtered}
                          onPick={canned.pick}
                          testId="wa-canned-menu"
                        />
                        <textarea
                          value={draft}
                          onChange={(e) => setDraft(e.target.value)}
                          data-testid="wa-composer"
                          rows={3}
                          placeholder={
                            composerMode === "note"
                              ? "Internal note…"
                              : reopenMode === "message"
                                ? "Message to reopen…"
                                : "WhatsApp message… type :canned"
                          }
                          className="w-full resize-none bg-transparent px-3 py-2.5 text-[14px] outline-none"
                        />
                      </div>
                      <div className="flex justify-end px-2 pb-2">
                        <button
                          type="button"
                          disabled={sending || !draft.trim()}
                          onClick={() =>
                            reopenMode === "message" ||
                            (chatClosed && composerMode === "reply")
                              ? action({
                                  action: "reopen",
                                  mode: "message",
                                  body: draft,
                                })
                              : action({
                                  body: draft,
                                  internal: composerMode === "note",
                                })
                          }
                          data-testid="wa-send"
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#004E91] px-3.5 py-1.5 text-[13px] font-semibold text-white disabled:opacity-40"
                        >
                          <Send className="h-3.5 w-3.5" />
                          {reopenMode === "message" ? "Reopen & send" : "Send"}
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
                    </section>
                    <section>
                      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                        Customer CSAT
                      </p>
                      <p className="mt-1 text-[13px] text-slate-600">
                        {chat.ws_feedback_rating || "—"}
                      </p>
                    </section>
                    {isMgr ? (
                      <section data-testid="wa-manager-feedback">
                        <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                          Manager feedback
                        </p>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {(
                            [
                              ["great", "Great"],
                              ["okay", "Okay"],
                              ["not_good", "Not good"],
                            ] as const
                          ).map(([id, label]) => (
                            <button
                              key={id}
                              type="button"
                              data-testid={`wa-feedback-${id}`}
                              onClick={() =>
                                action({
                                  action: "manager_feedback",
                                  rating: id,
                                  notes: feedbackNotes,
                                })
                              }
                              className={cn(
                                "rounded-full border px-2.5 py-1 text-[11px] font-medium",
                                chat.ws_manager_feedback_rating === id
                                  ? "border-[#004E91] bg-[#EFF6FF] text-[#004E91]"
                                  : "border-slate-200 text-slate-600"
                              )}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                        <textarea
                          value={feedbackNotes}
                          onChange={(e) => setFeedbackNotes(e.target.value)}
                          placeholder="Notes…"
                          rows={2}
                          data-testid="wa-feedback-notes"
                          className="mt-2 w-full rounded-xl border border-slate-200 px-2.5 py-2 text-[12px] outline-none focus:border-[#004E91]/40"
                        />
                      </section>
                    ) : null}
                  </div>
                </aside>
              ) : null}
            </div>
          </>
        )}
      </div>

      {/* Transfer dialog */}
      {transferOpen && chat ? (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/30 p-4"
          data-testid="wa-transfer-dialog"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <h3 className="text-[15px] font-semibold text-[#0f1c2e]">
              Transfer chat
            </h3>
            <p className="mt-1 text-[13px] text-slate-500">
              Reassign {chat.display_name}. An internal transfer note is posted.
            </p>
            <select
              value={transferTo}
              onChange={(e) =>
                setTransferTo(e.target.value ? Number(e.target.value) : "")
              }
              data-testid="wa-transfer-select"
              className="mt-4 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm"
            >
              <option value="">Select agent…</option>
              {(board?.agents?.length
                ? board.agents.map((a) => ({
                    id: a.user_id,
                    label: a.label || `${a.first_name} ${a.open_chats}/${a.max_open_chats}`,
                  }))
                : (meta?.agents || []).map((a) => ({
                    id: a.id,
                    label: a.first_name,
                  }))
              ).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTransferOpen(false)}
                className="rounded-xl px-3 py-2 text-[13px] text-slate-500"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="wa-transfer-confirm"
                disabled={!transferTo || sending}
                onClick={() =>
                  action({ action: "transfer", to_user_id: transferTo })
                }
                className="rounded-xl bg-[#004E91] px-4 py-2 text-[13px] font-semibold text-white disabled:opacity-40"
              >
                Transfer
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Settings (read-only demo) */}
      {settingsOpen && board ? (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/30 p-4"
          data-testid="wa-settings-dialog"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-[#0f1c2e]">
                Console settings
              </h3>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="rounded-lg p-1 text-slate-400"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-[12px] text-slate-400">Read-only in demo</p>
            <dl className="mt-4 space-y-3 text-[13px]">
              <div className="flex justify-between">
                <dt className="text-slate-500">Open chats cap</dt>
                <dd className="font-medium text-[#0f1c2e]">
                  {board.config.max_open_chats}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Business hours</dt>
                <dd className="font-medium text-[#0f1c2e]">
                  {board.config.business_hours.start}–
                  {board.config.business_hours.end} IST
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Days</dt>
                <dd className="font-medium text-[#0f1c2e]">
                  {board.config.business_hours.days}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function AgentsBoard({
  board,
  onToggle,
  canManage,
}: {
  board: Board | null;
  onToggle: (userId: number, isActive: boolean) => void;
  canManage: boolean;
}) {
  if (!board) {
    return <p className="text-sm text-slate-400">Loading agents…</p>;
  }
  const csat = board.csat || board.config.csat_totals;
  return (
    <div className="mx-auto max-w-2xl space-y-6" data-testid="wa-agents-board">
      <div>
        <h2 className="text-lg font-semibold text-[#0f1c2e]">Agents</h2>
        <p className="mt-1 text-[13px] text-slate-500">
          Open load vs cap {board.config.max_open_chats}. Unassigned queue:{" "}
          {board.unassigned}.
        </p>
      </div>

      <div
        className="grid grid-cols-3 gap-3 rounded-2xl border border-slate-200 bg-white p-4"
        data-testid="wa-csat"
      >
        <div>
          <p className="text-[11px] uppercase tracking-wide text-slate-400">
            Great
          </p>
          <p className="mt-1 text-xl font-semibold text-emerald-700">
            {csat.great}
          </p>
        </div>
        <div>
          <p className="text-[11px] uppercase tracking-wide text-slate-400">
            Okay
          </p>
          <p className="mt-1 text-xl font-semibold text-slate-700">{csat.okay}</p>
        </div>
        <div>
          <p className="text-[11px] uppercase tracking-wide text-slate-400">
            Not good
          </p>
          <p className="mt-1 text-xl font-semibold text-rose-700">
            {csat.not_good}
          </p>
        </div>
      </div>

      <ul className="space-y-2">
        {board.agents.map((a) => {
          const over = a.open_chats > a.max_open_chats;
          return (
            <li
              key={a.user_id}
              data-testid={`wa-agent-${a.user_id}`}
              className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3"
            >
              <div className="min-w-0 flex-1">
                <p
                  className={cn(
                    "text-[14px] font-semibold",
                    over ? "text-rose-700" : "text-[#0f1c2e]"
                  )}
                  data-testid={`wa-agent-load-${a.user_id}`}
                >
                  {a.first_name} {a.open_chats}/{a.max_open_chats}
                </p>
                <p className="text-[12px] text-slate-500">{a.name}</p>
              </div>
              <button
                type="button"
                data-testid={`wa-agent-toggle-${a.user_id}`}
                disabled={!canManage}
                onClick={() => onToggle(a.user_id, !a.is_active)}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-[11px] font-medium",
                  a.is_active
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-slate-200 bg-slate-50 text-slate-600",
                  !canManage && "opacity-60"
                )}
              >
                {a.is_active ? "Active" : "Away"}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

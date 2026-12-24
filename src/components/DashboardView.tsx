"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

type Dash = {
  personal: boolean;
  openCount: number;
  slaBreached: number;
  slaBreachedPct: number;
  byStage: Record<string, number>;
  waNeedsReply: number;
  waMissed: number;
  waOpen: number;
  waMine?: number;
  waClosed?: number;
  waBot?: number;
  waConsole?: {
    open: number;
    mine: number;
    closed: number;
    bot: number;
    missed: number;
  };
  email: {
    newToday: number;
    solvedToday: number;
  };
  whatsapp: {
    closedToday: number;
    byQueue: Record<string, number>;
    unassignedBreakdown?: { key: string; label: string; detail: string; count: number }[];
  };
  csat: { Great: number; Okay: number; "Not Good": number; total: number };
  avgFirstResponseLabel: string;
  agentWorkload: {
    first_name: string;
    email_open: number;
    email_sla: number;
    wa_open: number;
    online: boolean;
  }[];
  role?: string;
};

/** IST calendar date (YYYY-MM-DD) `daysBack` days before now. */
function istDateString(daysBack: number) {
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const ist = new Date(Date.now() + istOffsetMs - daysBack * 24 * 60 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

const TODAY_STR = istDateString(0);
const YESTERDAY_STR = istDateString(1);

export function DashboardView() {
  const [data, setData] = useState<Dash | null>(null);
  const [error, setError] = useState("");
  const [agentFilter, setAgentFilter] = useState("");
  const [agents, setAgents] = useState<{ first_name: string }[]>([]);
  const [date, setDate] = useState(TODAY_STR);

  useEffect(() => {
    fetch("/api/meta")
      .then((r) => r.json())
      .then((m) => setAgents(m.agents || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const params = new URLSearchParams();
    if (agentFilter) params.set("agent", agentFilter);
    if (date) params.set("date", date);
    const qs = params.toString();
    fetch(`/api/dashboard${qs ? `?${qs}` : ""}`)
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || "Failed");
        setData(j);
      })
      .catch((e) => setError(e.message));
  }, [agentFilter, date]);

  if (error) return <p className="p-8 text-sm text-red-600">{error}</p>;
  if (!data) return <p className="p-8 text-sm text-slate-500">Loading…</p>;

  const stages = Object.entries(data.byStage).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const max = Math.max(1, ...stages.map(([, n]) => n));
  const waQueue = Object.entries(data.whatsapp.byQueue || {});
  const waMax = Math.max(1, ...waQueue.map(([, n]) => n));
  const dayLabel =
    date === TODAY_STR ? "Today" : date === YESTERDAY_STR ? "Yesterday" : date;
  const possessive = agentFilter ? `${agentFilter}'s` : "My";
  const possessiveLower = agentFilter ? `${agentFilter}'s` : "my";

  return (
    <div
      className="min-h-0 flex-1 overflow-y-auto p-5 md:p-8"
      data-testid="dashboard"
      data-personal={data.personal ? "true" : "false"}
    >
      <div className="mb-8 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#0f1c2e]">
            {!data.personal
              ? "Team overview"
              : agentFilter
                ? `${agentFilter}'s day`
                : "My day"}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {!data.personal
              ? "Customer Care performance"
              : agentFilter
                ? `${agentFilter}'s open work at a glance`
                : "Your open work at a glance"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div
            className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-0.5 shadow-sm"
            data-testid="dashboard-day-toggle"
          >
            <button
              type="button"
              data-testid="dashboard-day-today"
              onClick={() => setDate(TODAY_STR)}
              className={cn(
                "rounded-lg px-3 py-1.5 text-sm font-medium transition",
                date === TODAY_STR
                  ? "bg-[#004E91] text-white"
                  : "text-slate-500 hover:bg-slate-50"
              )}
            >
              Today
            </button>
            <button
              type="button"
              data-testid="dashboard-day-yesterday"
              onClick={() => setDate(YESTERDAY_STR)}
              className={cn(
                "rounded-lg px-3 py-1.5 text-sm font-medium transition",
                date === YESTERDAY_STR
                  ? "bg-[#004E91] text-white"
                  : "text-slate-500 hover:bg-slate-50"
              )}
            >
              Yesterday
            </button>
            <input
              type="date"
              value={date}
              max={TODAY_STR}
              onChange={(e) => e.target.value && setDate(e.target.value)}
              data-testid="dashboard-date-picker"
              className="rounded-lg border-0 bg-transparent px-2 py-1.5 text-sm text-slate-600 outline-none"
            />
          </div>
          {data.role === "lead" ? (
            <select
              value={agentFilter}
              onChange={(e) => setAgentFilter(e.target.value)}
              data-testid="dashboard-agent-filter"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm shadow-sm"
            >
              <option value="">All agents</option>
              {agents.map((a) => (
                <option key={a.first_name} value={a.first_name}>
                  {a.first_name}
                </option>
              ))}
            </select>
          ) : null}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: data.personal ? `${possessive} open` : "Open tickets", value: String(data.openCount) },
          {
            label: data.personal ? "SLA at risk" : "SLA breached",
            value: data.personal
              ? String(data.slaBreached)
              : `${data.slaBreached}`,
            danger: data.slaBreached > 0,
          },
          {
            label: "Avg first response",
            value: data.avgFirstResponseLabel,
            testId: "avg-first-response",
          },
          {
            label: data.personal ? `${possessive} WhatsApp chats` : "WA open",
            value: String(data.personal ? data.waMine ?? 0 : data.waOpen),
          },
        ].map((k) => (
          <div
            key={k.label}
            className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,28,46,0.04)]"
          >
            <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
              {k.label}
            </p>
            <p
              data-testid={k.testId}
              className={cn(
                "mt-2 text-3xl font-semibold tracking-tight",
                k.danger ? "text-[#E83848]" : "text-[#0f1c2e]"
              )}
            >
              {k.value}
            </p>
          </div>
        ))}
      </div>

      <div
        className="mt-6 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,28,46,0.04)]"
        data-testid="dashboard-day-summary"
      >
        <h2 className="text-sm font-semibold text-[#0f1c2e]">{dayLabel}</h2>
        <div className="mt-4 flex flex-wrap gap-6 text-sm text-slate-600">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
              Email · new tickets
            </p>
            <p className="mt-1 text-2xl font-semibold text-[#0f1c2e]">
              {data.email.newToday}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
              Email · solved tickets
            </p>
            <p className="mt-1 text-2xl font-semibold text-[#0f1c2e]">
              {data.email.solvedToday}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
              WhatsApp · chats closed
            </p>
            <p className="mt-1 text-2xl font-semibold text-[#0f1c2e]">
              {data.whatsapp.closedToday}
            </p>
          </div>
        </div>
      </div>

      <div
        className="mt-6 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,28,46,0.04)]"
        data-testid="wa-console-kpis"
      >
        <h2 className="text-sm font-semibold text-[#0f1c2e]">
          WhatsApp console (current, not day-filtered)
        </h2>
        <div className="mt-4 flex flex-wrap gap-6 text-sm text-slate-600">
          {(
            [
              ["Open", data.waConsole?.open ?? data.waOpen],
              ["Mine", data.waConsole?.mine ?? data.waMine ?? 0],
              ["Closed", data.waConsole?.closed ?? data.waClosed ?? 0],
              ["Bot", data.waConsole?.bot ?? data.waBot ?? 0],
              ["Missed", data.waConsole?.missed ?? data.waMissed],
            ] as [string, number][]
          ).map(([label, n]) => (
            <div key={label}>
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                {label}
              </p>
              <p className="mt-1 text-2xl font-semibold text-[#0f1c2e]">{n}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,28,46,0.04)]">
          <h2 className="text-sm font-semibold text-[#0f1c2e]">
            Email — {data.personal ? `${possessiveLower} stages` : "open by stage"}
          </h2>
          <ul className="mt-4 space-y-3">
            {stages.map(([name, count]) => (
              <li key={name}>
                <div className="mb-1 flex justify-between text-[13px]">
                  <span className="text-slate-700">{name}</span>
                  <span className="text-slate-400">{count}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-[#004E91] transition-all"
                    style={{ width: `${(count / max) * 100}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,28,46,0.04)]">
          <h2 className="text-sm font-semibold text-[#0f1c2e]">
            WhatsApp — chats by queue
          </h2>
          {data.personal ? (
            <p className="mt-1 text-[12px] text-slate-400">
              Open/Bot/Missed are shared with the whole team; Closed is what{" "}
              {agentFilter ? `${agentFilter} personally` : "you personally"}{" "}
              handled.
            </p>
          ) : null}
          <ul className="mt-4 space-y-3" data-testid="wa-by-queue">
            {waQueue.map(([name, count]) => (
              <li key={name}>
                <div className="mb-1 flex justify-between text-[13px]">
                  <span className="text-slate-700">{name}</span>
                  <span className="text-slate-400">{count}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-emerald-600 transition-all"
                    style={{ width: `${(count / waMax) * 100}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </div>

        {!data.personal ? (
          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,28,46,0.04)]">
            <h2 className="text-sm font-semibold text-[#0f1c2e]">Agents</h2>
            <ul className="mt-3 divide-y divide-slate-100" data-testid="tickets-per-agent">
              {data.agentWorkload.slice(0, 8).map((a) => (
                <li key={a.first_name} className="flex items-center justify-between py-2.5 text-sm">
                  <span className="flex items-center gap-2">
                    <span
                      className={cn(
                        "h-1.5 w-1.5 rounded-full",
                        a.online ? "bg-emerald-500" : "bg-slate-300"
                      )}
                    />
                    {a.first_name}
                  </span>
                  <span className="text-slate-500">
                    {a.email_open} open
                    {a.email_sla ? ` · ${a.email_sla} SLA` : ""}
                    {a.wa_open ? ` · ${a.wa_open} WA` : ""}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {!data.personal && data.whatsapp.unassignedBreakdown ? (
          <div
            className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,28,46,0.04)]"
            data-testid="wa-unassigned-breakdown"
          >
            <h2 className="text-sm font-semibold text-[#0f1c2e]">
              WhatsApp — never assigned to an agent
            </h2>
            <p className="mt-1 text-[12px] text-slate-400">
              Closed chats no agent ever handled, by why.
            </p>
            <ul className="mt-3 divide-y divide-slate-100">
              {data.whatsapp.unassignedBreakdown
                .filter((b) => b.count > 0)
                .map((b) => (
                  <li key={b.key} className="py-2.5 text-sm" title={b.detail}>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-700">{b.label}</span>
                      <span className="font-semibold text-[#0f1c2e]">{b.count}</span>
                    </div>
                  </li>
                ))}
              {data.whatsapp.unassignedBreakdown.every((b) => b.count === 0) ? (
                <li className="py-2.5 text-sm text-slate-400">None — every closed chat was handled by an agent.</li>
              ) : null}
            </ul>
          </div>
        ) : null}

        {data.personal ? (
          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,28,46,0.04)]">
            <h2 className="text-sm font-semibold text-[#0f1c2e]">CSAT (all time)</h2>
            <div className="mt-4 flex gap-6 text-sm">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                  Great
                </p>
                <p className="mt-1 text-2xl font-semibold text-emerald-600">
                  {data.csat.Great}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                  Okay
                </p>
                <p className="mt-1 text-2xl font-semibold text-amber-600">
                  {data.csat.Okay}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                  Not good
                </p>
                <p className="mt-1 text-2xl font-semibold text-[#E83848]">
                  {data.csat["Not Good"]}
                </p>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      <div className="mt-6">
        <NotesWidget />
      </div>
    </div>
  );
}

type Note = { id: number; text: string; done: boolean; created_at: string };

function NotesWidget() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [draft, setDraft] = useState("");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    fetch("/api/notes")
      .then((r) => r.json())
      .then((d) => setNotes(d.notes || []))
      .finally(() => setLoaded(true));
  }, []);

  async function add() {
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    const res = await fetch("/api/notes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    const data = await res.json();
    if (data.notes) setNotes(data.notes);
  }

  async function toggle(id: number, done: boolean) {
    setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, done } : n)));
    const res = await fetch("/api/notes", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, done }),
    });
    const data = await res.json();
    if (data.notes) setNotes(data.notes);
  }

  async function remove(id: number) {
    setNotes((prev) => prev.filter((n) => n.id !== id));
    const res = await fetch("/api/notes", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    const data = await res.json();
    if (data.notes) setNotes(data.notes);
  }

  const pending = notes.filter((n) => !n.done);
  const done = notes.filter((n) => n.done);

  return (
    <div
      className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,28,46,0.04)]"
      data-testid="notes-widget"
    >
      <h2 className="text-sm font-semibold text-[#0f1c2e]">My notes / to-do</h2>
      <p className="mt-1 text-[12px] text-slate-400">
        Private to you — only visible on this device (demo, local only).
      </p>
      <div className="mt-3 flex gap-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") add();
          }}
          placeholder="Add a note or to-do…"
          data-testid="notes-input"
          className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-[#004E91]/40"
        />
        <button
          type="button"
          onClick={add}
          data-testid="notes-add"
          className="rounded-xl bg-[#004E91] px-4 py-2 text-sm font-medium text-white"
        >
          Add
        </button>
      </div>

      {loaded && notes.length === 0 ? (
        <p className="mt-4 text-sm text-slate-400">Nothing here yet.</p>
      ) : null}

      <ul className="mt-4 space-y-1.5" data-testid="notes-list">
        {[...pending, ...done].map((n) => (
          <li
            key={n.id}
            className="flex items-center gap-2.5 rounded-xl px-2 py-1.5 hover:bg-slate-50"
          >
            <input
              type="checkbox"
              checked={n.done}
              onChange={(e) => toggle(n.id, e.target.checked)}
              className="h-4 w-4 shrink-0 rounded border-slate-300"
            />
            <span
              className={cn(
                "flex-1 text-sm",
                n.done ? "text-slate-400 line-through" : "text-slate-700"
              )}
            >
              {n.text}
            </span>
            <button
              type="button"
              onClick={() => remove(n.id)}
              className="shrink-0 text-[12px] text-slate-400 hover:text-[#E83848]"
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

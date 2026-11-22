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

export function DashboardView() {
  const [data, setData] = useState<Dash | null>(null);
  const [error, setError] = useState("");
  const [agentFilter, setAgentFilter] = useState("");
  const [agents, setAgents] = useState<{ first_name: string }[]>([]);

  useEffect(() => {
    fetch("/api/meta")
      .then((r) => r.json())
      .then((m) => setAgents(m.agents || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const qs = agentFilter ? `?agent=${encodeURIComponent(agentFilter)}` : "";
    fetch(`/api/dashboard${qs}`)
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || "Failed");
        setData(j);
      })
      .catch((e) => setError(e.message));
  }, [agentFilter]);

  if (error) return <p className="p-8 text-sm text-red-600">{error}</p>;
  if (!data) return <p className="p-8 text-sm text-slate-500">Loading…</p>;

  const stages = Object.entries(data.byStage).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const max = Math.max(1, ...stages.map(([, n]) => n));

  return (
    <div
      className="min-h-0 flex-1 overflow-y-auto p-5 md:p-8"
      data-testid="dashboard"
      data-personal={data.personal ? "true" : "false"}
    >
      <div className="mb-8 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#0f1c2e]">
            {data.personal ? "My day" : "Team overview"}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {data.personal ? "Your open work at a glance" : "Customer Care performance"}
          </p>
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

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: data.personal ? "My open" : "Open tickets", value: String(data.openCount) },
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
            label: data.personal ? "My WhatsApp open" : "WA open",
            value: String(data.waOpen),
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
        data-testid="wa-console-kpis"
      >
        <h2 className="text-sm font-semibold text-[#0f1c2e]">WhatsApp console</h2>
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
            {data.personal ? "My stages" : "Open by stage"}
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
        ) : (
          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,28,46,0.04)]">
            <h2 className="text-sm font-semibold text-[#0f1c2e]">Focus</h2>
            <p className="mt-4 text-sm text-slate-600">
              Your open WhatsApp conversations and SLA items appear above.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

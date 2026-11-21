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
  csat: { Great: number; Okay: number; "Not Good": number; total: number };
  avgFirstResponseMins: number;
  avgFirstResponseLabel: string;
  topTags: { name: string; count: number; group: string }[];
  agentWorkload: {
    id: number;
    name: string;
    first_name: string;
    open: number;
    sla: number;
    wa: number;
    online: boolean;
  }[];
  role?: string;
};

export function DashboardView() {
  const [data, setData] = useState<Dash | null>(null);
  const [error, setError] = useState("");
  const [agentFilter, setAgentFilter] = useState("");
  const [agents, setAgents] = useState<{ id: number; first_name: string; name: string }[]>([]);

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

  if (error) return <p className="p-6 text-sm text-[#E83848]">{error}</p>;
  if (!data) return <p className="p-6 text-sm text-slate-500">Loading dashboard…</p>;

  const stageEntries = Object.entries(data.byStage).sort((a, b) => b[1] - a[1]);
  const maxStage = Math.max(1, ...stageEntries.map(([, n]) => n));
  const csatTotal = data.csat.total || 1;

  return (
    <div
      className="min-h-0 flex-1 overflow-y-auto p-4 md:p-6"
      data-testid="dashboard"
      data-personal={data.personal ? "true" : "false"}
    >
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-[#003366]">
            {data.personal ? "My dashboard" : "Team dashboard"}
          </h1>
          <p className="mt-1 text-[14px] text-slate-500">
            {data.personal
              ? "Your open tickets, SLA risk, and WhatsApp load"
              : "Customer Care snapshot — tickets, WhatsApp, and agent workload"}
          </p>
        </div>
        {data.role === "lead" ? (
          <select
            value={agentFilter}
            onChange={(e) => setAgentFilter(e.target.value)}
            data-testid="dashboard-agent-filter"
            className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-[13px]"
          >
            <option value="">All agents</option>
            {agents.map((a) => (
              <option key={a.id} value={a.first_name}>
                {a.first_name}
              </option>
            ))}
          </select>
        ) : null}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label={data.personal ? "My open tickets" : "Open tickets"}
          value={String(data.openCount)}
        />
        <Stat
          label={data.personal ? "SLA at risk for me" : "SLA breached"}
          value={
            data.personal
              ? String(data.slaBreached)
              : `${data.slaBreached} (${data.slaBreachedPct}%)`
          }
          danger={data.slaBreached > 0}
        />
        <Stat
          label={data.personal ? "My avg first response" : "Avg first response"}
          value={data.avgFirstResponseLabel}
          testId="avg-first-response"
        />
        <Stat
          label={data.personal ? "My open WA chats" : "WA Needs Reply / Missed"}
          value={
            data.personal
              ? String(data.waOpen)
              : `${data.waNeedsReply} / ${data.waMissed}`
          }
        />
      </div>

      {!data.personal ? (
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <Stat
            label="Bot CSAT Great"
            value={`${Math.round((data.csat.Great / csatTotal) * 1000) / 10}%`}
          />
          <Stat
            label="Bot CSAT Okay"
            value={`${Math.round((data.csat.Okay / csatTotal) * 1000) / 10}%`}
          />
          <Stat
            label="Bot CSAT Not Good"
            value={`${Math.round((data.csat["Not Good"] / csatTotal) * 1000) / 10}%`}
          />
        </div>
      ) : null}

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Panel title={data.personal ? "My stages" : "Tickets by Odoo stage"}>
          <ul className="space-y-2">
            {stageEntries.map(([name, count]) => (
              <li key={name}>
                <div className="mb-1 flex justify-between text-[13px]">
                  <span>{name}</span>
                  <span className="text-slate-500">{count}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-[#F6F8FB]">
                  <div
                    className="h-full rounded-full bg-[#004E91]"
                    style={{ width: `${(count / maxStage) * 100}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </Panel>

        {!data.personal ? (
          <Panel title="Agent workload">
            <table className="w-full text-left text-[13px]" data-testid="tickets-per-agent">
              <thead>
                <tr className="text-[11px] uppercase text-slate-400">
                  <th className="pb-2 font-medium">Agent</th>
                  <th className="pb-2 font-medium">Open</th>
                  <th className="pb-2 font-medium">SLA</th>
                  <th className="pb-2 font-medium">WA</th>
                </tr>
              </thead>
              <tbody>
                {data.agentWorkload.map((a) => (
                  <tr key={a.id} className="border-t border-[#E2E8F0]">
                    <td className="py-2">
                      <span
                        className={cn(
                          "mr-1.5 inline-block h-2 w-2 rounded-full",
                          a.online ? "bg-emerald-500" : "bg-slate-300"
                        )}
                      />
                      {a.first_name}
                    </td>
                    <td>{a.open}</td>
                    <td className={a.sla ? "text-[#E83848]" : ""}>{a.sla}</td>
                    <td>{a.wa}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        ) : (
          <Panel title="My status focus">
            <p className="text-[13px] text-slate-600">
              Open WhatsApp: <strong>{data.waOpen}</strong> · Needs reply:{" "}
              <strong>{data.waNeedsReply}</strong> · Missed:{" "}
              <strong>{data.waMissed}</strong>
            </p>
          </Panel>
        )}

        <Panel title="Top issue tags" className="lg:col-span-2">
          <div className="flex flex-wrap gap-2">
            {data.topTags.map((t) => (
              <span
                key={t.name}
                className="inline-flex items-center gap-2 rounded-full border border-[#E2E8F0] bg-[#F6F8FB] px-3 py-1.5 text-[12px]"
              >
                <span className="text-[10px] uppercase text-slate-400">{t.group}</span>
                <span className="font-medium text-[#003366]">{t.name}</span>
                <span className="text-slate-500">{t.count}</span>
              </span>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  danger,
  testId,
}: {
  label: string;
  value: string;
  danger?: boolean;
  testId?: string;
}) {
  return (
    <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
        {label}
      </p>
      <p
        data-testid={testId}
        className={cn(
          "mt-1 text-3xl font-semibold",
          danger ? "text-[#E83848]" : "text-[#003366]"
        )}
      >
        {value}
      </p>
    </div>
  );
}

function Panel({
  title,
  children,
  className,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "rounded-xl border border-[#E2E8F0] bg-white p-4",
        className
      )}
    >
      <h2 className="mb-3 text-sm font-semibold text-[#003366]">{title}</h2>
      {children}
    </section>
  );
}

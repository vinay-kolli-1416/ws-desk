"use client";

import { useEffect, useState } from "react";
import { cn, formatDurationMins } from "@/lib/utils";

type Dash = {
  openCount: number;
  byStage: Record<string, number>;
  byStatus?: Record<string, number>;
  slaAtRisk: number;
  perAgent: Record<string, number>;
  avgFirstResponseMins: number;
  topTags: { name: string; count: number }[];
  personal?: boolean;
  role?: "lead" | "agent";
};

export function DashboardView() {
  const [data, setData] = useState<Dash | null>(null);
  const [error, setError] = useState("");
  const [agentFilter, setAgentFilter] = useState("");
  const [agents, setAgents] = useState<{ id: number; name: string }[]>([]);

  useEffect(() => {
    fetch("/api/meta")
      .then((r) => r.json())
      .then((m) => setAgents(m.agents || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const params = new URLSearchParams();
    if (agentFilter) params.set("agent", agentFilter);
    const qs = params.toString();
    fetch(`/api/dashboard${qs ? `?${qs}` : ""}`)
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || "Failed");
        setData(j);
      })
      .catch((e) => setError(e.message));
  }, [agentFilter]);

  if (error) {
    return <p className="p-6 text-sm text-ws-red">{error}</p>;
  }
  if (!data) {
    return <p className="p-6 text-sm text-ws-muted">Loading dashboard…</p>;
  }

  const isPersonal = data.personal || data.role === "agent";
  const statusEntries = Object.entries(data.byStatus || {}).sort(
    (a, b) => b[1] - a[1]
  );
  const stageEntries = Object.entries(data.byStage).sort((a, b) => b[1] - a[1]);
  const agentEntries = Object.entries(data.perAgent || {}).sort(
    (a, b) => b[1] - a[1]
  );
  const maxStatus = Math.max(1, ...statusEntries.map(([, n]) => n));
  const maxStage = Math.max(1, ...stageEntries.map(([, n]) => n));
  const maxAgent = Math.max(1, ...agentEntries.map(([, n]) => n));
  const maxTag = Math.max(1, ...data.topTags.map((t) => t.count));

  return (
    <div
      className="min-h-0 flex-1 overflow-y-auto p-4 md:p-6 text-[15px]"
      data-testid="dashboard"
      data-personal={isPersonal ? "true" : "false"}
    >
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ws-deep">
            {isPersonal ? "My dashboard" : "Team dashboard"}
          </h1>
          <p className="mt-1 text-[15px] text-ws-muted">
            {isPersonal
              ? "Your open work, SLA risk, and response time"
              : "Snapshot metrics for Customer Care leads"}
          </p>
        </div>
        {!isPersonal || data.role === "lead" ? (
          <select
            value={agentFilter}
            onChange={(e) => setAgentFilter(e.target.value)}
            className="rounded-xl border border-ws-border bg-white px-3 py-2.5 text-[13px]"
            data-testid="dashboard-agent-filter"
          >
            <option value="">All agents</option>
            {agents.map((a) => (
              <option key={a.id} value={a.name}>
                {a.name}
              </option>
            ))}
          </select>
        ) : null}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label={isPersonal ? "My open tickets" : "Open tickets"}
          value={String(data.openCount)}
        />
        <Stat
          label={isPersonal ? "SLA at risk for me" : "SLA at risk"}
          value={String(data.slaAtRisk)}
          danger={data.slaAtRisk > 0}
        />
        <Stat
          label={isPersonal ? "My avg first response" : "Avg first response"}
          value={formatDurationMins(data.avgFirstResponseMins)}
          testId="avg-first-response"
        />
        {isPersonal ? (
          <Stat
            label="Status buckets"
            value={String(statusEntries.length)}
          />
        ) : (
          <Stat
            label="Agents with open work"
            value={String(
              agentEntries.filter(([n]) => n !== "Unassigned").length
            )}
          />
        )}
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Panel title={isPersonal ? "My status breakdown" : "Open by status (simple)"}>
          <ul className="space-y-2">
            {statusEntries.map(([name, count]) => (
              <li key={name}>
                <div className="mb-1 flex justify-between text-[13px]">
                  <span className="text-ws-deep">{name}</span>
                  <span className="text-ws-muted">{count}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-ws-bg">
                  <div
                    className="h-full rounded-full bg-ws-blue transition-all"
                    style={{ width: `${(count / maxStatus) * 100}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title={isPersonal ? "My Odoo stages" : "Open by Odoo stage"}>
          <ul className="space-y-2">
            {stageEntries.map(([name, count]) => (
              <li key={name}>
                <div className="mb-1 flex justify-between text-[13px]">
                  <span className="text-ws-deep">{name}</span>
                  <span className="text-ws-muted">{count}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-ws-bg">
                  <div
                    className="h-full rounded-full bg-ws-mid/80 transition-all"
                    style={{ width: `${(count / maxStage) * 100}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </Panel>

        {!isPersonal ? (
          <Panel title="Tickets per agent">
            <ul className="space-y-2" data-testid="tickets-per-agent">
              {agentEntries.map(([name, count]) => (
                <li key={name}>
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="text-ws-deep">{name}</span>
                    <span className="text-ws-muted">{count}</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-ws-bg">
                    <div
                      className={cn(
                        "h-full rounded-full transition-all",
                        name === "Unassigned" ? "bg-ws-red/80" : "bg-ws-mid"
                      )}
                      style={{ width: `${(count / maxAgent) * 100}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}

        <Panel
          title={isPersonal ? "My tags this week" : "Top tags this week"}
          className={isPersonal ? "lg:col-span-2" : "lg:col-span-2"}
        >
          <div className="flex flex-wrap gap-2">
            {data.topTags.length === 0 ? (
              <p className="text-sm text-ws-muted">No tags in the last 7 days</p>
            ) : (
              data.topTags.map((t) => (
                <span
                  key={t.name}
                  className="inline-flex items-center gap-2 rounded-full border border-ws-border bg-ws-bg px-3 py-1.5 text-xs"
                  style={{
                    opacity: 0.55 + (t.count / maxTag) * 0.45,
                  }}
                >
                  <span className="font-medium text-ws-deep">{t.name}</span>
                  <span className="text-ws-muted">{t.count}</span>
                </span>
              ))
            )}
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
    <div className="rounded-xl border border-ws-border bg-white p-4 shadow-soft animate-fade-up">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-ws-muted">
        {label}
      </p>
      <p
        data-testid={testId}
        className={cn(
          "mt-1 font-display text-3xl font-semibold",
          danger ? "text-ws-red" : "text-ws-deep"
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
        "rounded-xl border border-ws-border bg-white p-4 shadow-soft",
        className
      )}
    >
      <h2 className="font-display mb-3 text-sm font-semibold text-ws-deep">
        {title}
      </h2>
      {children}
    </section>
  );
}

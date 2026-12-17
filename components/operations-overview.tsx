"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, ChevronRight } from "lucide-react";
import { CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { categoryDefinition } from "@/lib/incident-taxonomy";
import { rootCauseLabels, rootCauseOf, type RootCauseKey } from "@/lib/recovery-options";
import type { QueueFilters } from "@/lib/workspace-navigation";
import { slaStatus } from "@/lib/sla";
import type { BootstrapData } from "./logiwise-app";
import { IssueRow, issueIcon, ViewAll } from "./ui";

type Incident = BootstrapData["incidents"][number];
/** Opens the queue with exactly these filters; anything not named is reset. */
type Choose = (filters: QueueFilters) => void;

/* ------------------------------------------------------------------ */
/* Queue filters the overview widgets link to                          */
/* ------------------------------------------------------------------ */

export const stages = [
  ["NONE", "Needs evidence review", "Evidence checks are outstanding before a plan can be approved."],
  ["AWAITING_APPROVAL", "Awaiting approval", "A recovery plan is ready but not yet approved."],
  ["EXECUTING", "Executing", "Plan approved; operational steps are still open."],
  ["MONITORING", "Monitoring", "Execution steps are done; the case is being monitored."],
  ["ESCALATED", "Escalated", "The case was escalated for manual handling."],
] as const;
export const stageOptions: Array<[string, string]> = [...stages.map(([key, title]) => [key, title] as [string, string]), ["RESOLVED", "Resolved"]];

const attentionLabels: Record<string, string> = {
  INELIGIBLE: "Ineligible",
  NO_FEASIBLE_OPTION: "No verified feasible option",
  REQUIRES_REVERIFICATION: "Requires reverification",
  REVALIDATION_REQUIRED: "Revalidation required",
  REQUIRES_REVIEW: "Requires review",
};

const priorities = [
  ["HIGH", "High", "#dc2626"],
  ["MEDIUM", "Medium", "#f59e0b"],
  ["LOW", "Low", "#059669"],
  ["REQUIRES_REVIEW", "Missing info", "#7c3aed"],
] as const;

const open = (incident: Incident) => incident.status !== "RESOLVED";
const stageOf = (incident: Incident) => incident.analysis.executionStatus as string;
const attentionOf = (incident: Incident) => {
  const state = incident.analysis.feasibilityState as string;
  return state in attentionLabels ? state : undefined;
};
/** Why an open case is blocked from a normal approval, or undefined when it isn't. */
export const attentionReason = (incident: Incident) => {
  const state = open(incident) ? attentionOf(incident) : undefined;
  return state ? attentionLabels[state] : undefined;
};
const isDelay = (incident: Incident) => categoryDefinition(incident.category)?.key === "delay";
/** Root cause is read from the report text only — the same rule the recovery options use when no carrier source is loaded. */
export const causeOf = (incident: Incident): RootCauseKey => rootCauseOf(`${incident.description} ${incident.customerImpact || ""} ${incident.shipmentStatus}`);

/** Chip filters owned by the Overview (SLA at risk, Needs attention). Returns undefined for chips it does not own. */
export function overviewFilterMatch(incident: Incident, filter: string, now = new Date()): boolean | undefined {
  // Live SLA clock: 8 hours or less left, or already overdue.
  if (filter === "SLA_RISK") return open(incident) && slaStatus(incident, now).atRisk;
  if (filter === "ATTENTION") return open(incident) && Boolean(attentionOf(incident));
  return undefined;
}

/** Stage dropdown: the same execution stages as the Recovery pipeline, plus Resolved. */
export function matchesStage(incident: Incident, stage: string) {
  if (stage === "RESOLVED") return !open(incident);
  return open(incident) && stageOf(incident) === stage;
}

/* ------------------------------------------------------------------ */
/* Widgets                                                             */
/* ------------------------------------------------------------------ */

export function RecoveryPipeline({ incidents, choose }: { incidents: Incident[]; choose: Choose }) {
  const active = incidents.filter(open);
  const resolved = incidents.length - active.length;
  return <section className="card space-y-3 p-4" aria-labelledby="pipeline-title">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h3 id="pipeline-title" className="text-lg font-black">Recovery pipeline</h3>
      <p className="text-sm text-slate-600">{active.length} open · {resolved} resolved</p>
    </div>
    <ol className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
      {stages.map(([key, title, hint], index) => {
        const count = active.filter((incident) => stageOf(incident) === key).length;
        return <li key={key} className="min-w-0">
          <button type="button" title={hint} disabled={!count} onClick={() => choose({ stage: key })}
            className="flex h-full w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-left transition hover:border-brand-500 disabled:cursor-default disabled:hover:border-slate-200">
            <span className="min-w-0">
              <span className="block text-xs font-semibold text-slate-600">{index + 1}. {title}</span>
              <span className={`block text-2xl font-black tabular-nums ${count ? "" : "text-slate-400"}`}>{count}</span>
            </span>
            {count > 0 && <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-400" />}
          </button>
        </li>;
      })}
    </ol>
  </section>;
}

export function NeedsAttention({ incidents, choose, pick }: { incidents: Incident[]; choose: Choose; pick: (id: string) => void }) {
  const blocked = incidents.filter((incident) => open(incident) && attentionOf(incident));
  return <section className="card space-y-2 p-4" aria-labelledby="attention-title">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h3 id="attention-title" className="flex items-center gap-2 text-lg font-black"><AlertTriangle aria-hidden="true" className="h-5 w-5 text-red-600" /> Needs attention</h3>
      {blocked.length > 0 && <ViewAll count={blocked.length} onClick={() => choose({ filter: "ATTENTION" })} />}
    </div>
    {blocked.length ? <ul className="divide-y">{blocked.slice(0, 5).map((item) => <li key={item.id}>
      <button type="button" className="decision-row" onClick={() => pick(item.id)}>
        <IssueRow icon={issueIcon(item.category)} title={attentionLabels[attentionOf(item)!]}
          reference={<><b className="font-semibold text-slate-700">{item.incidentNumber}</b> · {item.category}</>} />
      </button>
    </li>)}</ul>
    : <p className="rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">No open case is blocked.</p>}
  </section>;
}

export function PriorityMix({ incidents, choose }: { incidents: Incident[]; choose: Choose }) {
  const active = incidents.filter(open);
  const slices = priorities.map(([key, name, color]) => ({ key, name, color, value: active.filter((incident) => incident.analysis.priority === key).length }));
  const visible = slices.filter(({ value }) => value);
  return <section className="card space-y-2 p-4" aria-labelledby="priority-title">
    <h3 id="priority-title" className="text-lg font-black">Priority mix · open cases</h3>
    {active.length ? <div className="flex flex-wrap items-center gap-4">
      <div className="relative h-40 w-40 shrink-0" role="img" aria-label={slices.map(({ name, value }) => `${name} ${value}`).join(", ")}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={visible} dataKey="value" nameKey="name" innerRadius="62%" outerRadius="100%" paddingAngle={0}
              stroke="rgb(var(--surface))" strokeWidth={2} isAnimationActive={false} onClick={(_, index) => { const slice = visible[index]; if (slice) choose({ filter: slice.key }); }} className="cursor-pointer">
              {visible.map(({ key, color }) => <Cell key={key} fill={color} />)}
            </Pie>
            <Tooltip formatter={(value) => [`${value} case${value === 1 ? "" : "s"}`, ""]} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"><span className="text-2xl font-black tabular-nums">{active.length}</span><span className="text-xs text-slate-600">open</span></div>
      </div>
      <ul className="min-w-0 flex-1 space-y-1">{slices.map(({ key, name, color, value }) => <li key={key}>
        <button type="button" disabled={!value} onClick={() => choose({ filter: key })} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-slate-100 disabled:cursor-default disabled:hover:bg-transparent">
          <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-sm" style={{ background: color }} />
          <span className="flex-1 font-semibold">{name}</span>
          <span className="tabular-nums">{value}</span>
          <span className="w-10 text-right text-xs tabular-nums text-slate-500">{Math.round((value / active.length) * 100)}%</span>
        </button>
      </li>)}</ul>
    </div> : <p className="text-sm text-slate-600">No open cases.</p>}
  </section>;
}

export function DelayCauses({ incidents, choose }: { incidents: Incident[]; choose: Choose }) {
  const delays = incidents.filter((incident) => open(incident) && isDelay(incident));
  const rows = (Object.keys(rootCauseLabels) as RootCauseKey[])
    .map((key) => ({ key, label: rootCauseLabels[key], count: delays.filter((incident) => causeOf(incident) === key).length }))
    .filter(({ count }) => count)
    .sort((a, b) => Number(a.key === "unknown") - Number(b.key === "unknown") || b.count - a.count);
  const max = Math.max(1, ...rows.map(({ count }) => count));
  return <section className="card space-y-2 p-4" aria-labelledby="delay-title">
    <h3 id="delay-title" className="text-lg font-black">Delay root causes · open cases</h3>
    {rows.length ? <ul className="space-y-1">{rows.map(({ key, label, count }) => <li key={key}>
      <button type="button" onClick={() => choose({ category: "Delay", cause: key })} title={`${label}: ${count} case${count === 1 ? "" : "s"}`}
        className="block w-full space-y-1.5 rounded-lg px-2 py-2 text-left text-sm hover:bg-slate-100">
        {/* Full cause name on its own line (it used to be cut off beside the bar), the count on the right, the bar underneath. */}
        <span className="flex items-baseline justify-between gap-3"><span className="min-w-0 font-semibold">{label}</span>
          <span className="shrink-0 text-slate-600"><span className="font-black tabular-nums text-navy-950">{count}</span> case{count === 1 ? "" : "s"}</span></span>
        <span className="block h-2.5 rounded-full bg-slate-100"><span className={`block h-2.5 rounded-full ${key === "unknown" ? "bg-slate-400" : "bg-brand-500"}`} style={{ width: `${(count / max) * 100}%` }} /></span>
      </button>
    </li>)}</ul>
    : <p className="text-sm text-slate-600">No open Delay incidents.</p>}
  </section>;
}

export function CaseTrend({ incidents }: { incidents: Incident[] }) {
  const [days, setDays] = useState<7 | 14>(14);
  const series = useMemo(() => {
    const end = new Date();
    end.setUTCHours(0, 0, 0, 0);
    return Array.from({ length: days }, (_, index) => {
      const key = new Date(end.getTime() - (days - 1 - index) * 86400000).toISOString().slice(0, 10);
      return {
        // "4 Dec", like dates elsewhere in the app.
        day: new Date(`${key}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }),
        Opened: incidents.filter((incident) => incident.createdAt.slice(0, 10) === key).length,
        Resolved: incidents.filter((incident) => incident.actions.some((action) => action.actionType === "RESOLVE" && action.createdAt?.slice(0, 10) === key)).length,
      };
    });
  }, [incidents, days]);
  const totals = series.reduce((sum, row) => ({ opened: sum.opened + row.Opened, resolved: sum.resolved + row.Resolved }), { opened: 0, resolved: 0 });
  return <section className="card space-y-2 p-4" aria-labelledby="trend-title">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 id="trend-title" className="text-lg font-black">Opened vs resolved</h3>
      <div className="flex gap-1" role="group" aria-label="Time range">
        {([7, 14] as const).map((value) => <button key={value} type="button" aria-pressed={days === value} onClick={() => setDays(value)}
          className={`rounded-lg px-3 py-1 text-sm font-bold ${days === value ? "bg-navy-950 text-white dark:bg-slate-200 dark:text-slate-900" : "border border-slate-200 text-slate-700 hover:bg-slate-100"}`}>{value} days</button>)}
      </div>
    </div>
    <p className="text-sm text-slate-600">{totals.opened} opened · {totals.resolved} resolved in the last {days} days</p>
    <div className="h-56">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={series} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgb(var(--slate-200))" />
          <XAxis dataKey="day" tick={{ fontSize: 12 }} stroke="rgb(var(--slate-400))" />
          <YAxis allowDecimals={false} tick={{ fontSize: 12 }} stroke="rgb(var(--slate-400))" />
          <Tooltip />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Line type="monotone" dataKey="Opened" stroke="#ea580c" strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5 }} isAnimationActive={false} />
          <Line type="monotone" dataKey="Resolved" stroke="#059669" strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5 }} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  </section>;
}

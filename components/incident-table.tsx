"use client";

import { Fragment, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronRight } from "lucide-react";
import type { BootstrapData } from "./logiwise-app";
import { Badge, Button } from "./ui";
import { rootCauseLabels } from "@/lib/recovery-options";
import { causeOf } from "./operations-overview";
import { useNow } from "./use-now";
import { displayedFeasibility } from "@/lib/feasibility-display";
import { slaStatus } from "@/lib/sla";

type Incident = BootstrapData["incidents"][number];
type SortKey = "rank" | "id" | "priority" | "sla" | "updated";
type Tone = "red" | "orange" | "green" | "purple" | "blue" | "slate";

const pageSize = 20;
// Stage already says the plan awaits acceptance or approval, so show only the strategy or next step here.
const nextOf = (incident: Incident) => incident.analysis.next.replace(/^Review and accept the plan: /, "").replace(/^Approve the accepted plan after the fleet re-check$/, incident.analysis.plan.title);
const words = (value: string) => value.toLowerCase().replaceAll("_", " ").replace(/^./, (char) => char.toUpperCase());

const priorityTone = (value: string): Tone => value === "HIGH" ? "red" : value === "MEDIUM" ? "orange" : value === "LOW" ? "green" : "purple";
const feasibility: Record<string, [string, Tone]> = {
  READY_FOR_APPROVAL: ["Ready for approval", "green"],
  APPROVED: ["Approved", "green"],
  REQUIRES_REVERIFICATION: ["Reverify", "orange"],
  INELIGIBLE: ["Ineligible", "red"],
  NO_FEASIBLE_OPTION: ["No feasible option", "red"],
  REQUIRES_REVIEW: ["Review", "purple"],
  REVALIDATION_REQUIRED: ["Revalidation required", "red"],
};

export function stageOf(incident: Incident): [string, Tone] {
  const { executionStatus, progress, plan } = incident.analysis;
  if (incident.status === "RESOLVED" || executionStatus === "RESOLVED") return ["Resolved", "green"];
  if (incident.status === "ESCALATED" || executionStatus === "ESCALATED") return ["Escalated", "red"];
  if (plan.checks.length) return ["Requires review", "purple"];
  if (executionStatus === "MONITORING") return ["Monitoring", "blue"];
  if (executionStatus === "EXECUTING") return ["Executing", "blue"];
  return progress.accepted ? ["Awaiting approval", "orange"] : ["Awaiting accept", "orange"];
}

/** Root cause detected from the report text — the same rule as the queue filter and the Overview panel. */
function CauseText({ incident, className = "" }: { incident: Incident; className?: string }) {
  const cause = causeOf(incident);
  return <span title="Detected from report text" className={`${cause === "unknown" ? "text-slate-400" : ""} ${className}`}>{cause === "unknown" ? "Not identified" : rootCauseLabels[cause]}</span>;
}

/** Live countdown from createdAt + slaHours: "2 h 15 min left" / "Overdue by 9 days", or "No SLA". */
function slaOf(incident: Incident, now: Date): [string, string, boolean] {
  const clock = slaStatus(incident, now);
  return [clock.label, clock.detail, clock.atRisk];
}

const feasibilityOf = (incident: Incident): [string, Tone] => {
  const state = displayedFeasibility(incident.analysis.feasibilityState, incident.analysis.progress.approved);
  return feasibility[state] ?? [words(state), "slate"];
};

function shipmentsOf(incident: Incident) {
  const ids = Array.isArray(incident.recoveryShipmentIds) ? incident.recoveryShipmentIds.length : 0;
  if (!incident.trackingId) return "Tracking unverified";
  return ids > 1 ? `${incident.trackingId} +${ids - 1}` : incident.trackingId;
}

export function relativeTime(value: string, now = Date.now()) {
  const minutes = Math.max(0, Math.round((now - new Date(value).getTime()) / 60_000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

function PriorityCell({ incident }: { incident: Incident }) {
  const { priority, priorityScore, priorityOverride, evidenceIncomplete, priorityManual } = incident.analysis;
  return <div className="flex flex-col items-start gap-0.5">
    <Badge tone={priorityTone(priority)}>{words(priority)}</Badge>
    <span className="text-xs tabular-nums text-slate-600">{priorityManual ? "Set by reviewer" : priorityOverride ? "Override" : priority === "REQUIRES_REVIEW" ? "Evidence missing" : `${priorityScore.toFixed(1)} / 100`}</span>
    {evidenceIncomplete && <span className="text-xs font-semibold text-orange-800">Evidence incomplete</span>}
  </div>;
}

function Factors({ incident }: { incident: Incident }) {
  const { priorityReason, priorityFactors } = incident.analysis;
  return <div className="space-y-2 text-sm">
    <p><b>Why this priority:</b> {priorityReason}</p>
    <ul className="grid gap-1 sm:grid-cols-2 xl:grid-cols-4">{priorityFactors.map((factor) => <li key={factor.key} className="rounded-lg bg-surface p-2">
      <p className="font-semibold">{factor.factor}</p>
      <p className="tabular-nums text-slate-600">Risk {factor.risk}/3 × {factor.weight}% = {factor.contribution.toFixed(1)}</p>
      <p className="text-xs text-slate-600">{factor.detail}</p>
    </li>)}</ul>
  </div>;
}

/** Ranked incident queue. Rows open the case; the chevron shows the priority reason and factor scores in place. */
export function IncidentTable({ incidents, ranks, busy, pick }: {
  incidents: Incident[]; ranks: Map<string, number>; busy: boolean; pick: (id: string) => void;
}) {
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "rank", dir: 1 });
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<string[]>([]);
  const now = useNow();
  const rows = useMemo(() => {
    const value = (incident: Incident): number | string => {
      switch (sort.key) {
        case "id": return incident.incidentNumber;
        case "priority": return incident.analysis.priorityOverride ? 1000 : incident.analysis.priority === "REQUIRES_REVIEW" ? -1 : incident.analysis.priorityScore;
        // Least time left first; resolved cases and cases without an SLA last.
        case "sla": return slaStatus(incident, now).minutes ?? Number.POSITIVE_INFINITY;
        case "updated": return incident.updatedAt;
        default: return ranks.get(incident.id) ?? Number.POSITIVE_INFINITY;
      }
    };
    return [...incidents].sort((a, b) => {
      const [x, y] = [value(a), value(b)];
      const order = typeof x === "number" && typeof y === "number" ? (x === y ? 0 : x < y ? -1 : 1) : String(x).localeCompare(String(y));
      return order * sort.dir || (ranks.get(a.id) ?? 0) - (ranks.get(b.id) ?? 0);
    });
  }, [incidents, ranks, sort, now]);
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(page, pages - 1);
  const visible = rows.slice(current * pageSize, current * pageSize + pageSize);
  const toggle = (id: string) => setOpen((ids) => ids.includes(id) ? ids.filter((entry) => entry !== id) : [...ids, id]);
  // Score and updated time read best highest/newest first; the rest ascend.
  const sortBy = (key: SortKey) => { setPage(0); setSort((state) => state.key === key ? { key, dir: state.dir === 1 ? -1 : 1 } : { key, dir: key === "priority" || key === "updated" ? -1 : 1 }); };
  const header = (children: React.ReactNode, id?: SortKey, className = "") => {
    const active = id && sort.key === id;
    const Icon = !active ? ArrowUpDown : sort.dir === 1 ? ArrowUp : ArrowDown;
    return <th scope="col" aria-sort={active ? (sort.dir === 1 ? "ascending" : "descending") : undefined} className={`sticky top-0 z-10 bg-slate-50 px-2.5 py-2 text-left text-xs font-bold uppercase tracking-wide text-slate-600 ${className}`}>
      {id ? <button type="button" className="inline-flex items-center gap-1 uppercase tracking-wide hover:text-slate-900" onClick={() => sortBy(id)}>{children}<Icon aria-hidden="true" className={`h-3.5 w-3.5 ${active ? "text-brand-600" : "text-slate-400"}`} /></button> : children}
    </th>;
  };

  return <div>
    <div className="hidden max-h-[70vh] overflow-auto md:block">
      <table className="w-full min-w-[1020px] table-fixed 2xl:min-w-[1150px] border-separate border-spacing-0 text-sm">
        <thead><tr>
          {header("#", "rank", "w-[60px]")}{header("Incident", "id", "w-[124px]")}{header("Category", undefined, "w-[140px]")}{header("Root cause", undefined, "hidden w-[130px] 2xl:table-cell")}{header("Priority", "priority", "w-[100px]")}
          {header("SLA", "sla", "w-[104px]")}{header("Feasibility", undefined, "w-[120px]")}{header("Stage", undefined, "w-[110px]")}{header("Next action / strategy")}
          {header("Owner", undefined, "w-[90px]")}{header("Updated", "updated", "w-[84px]")}
        </tr></thead>
        <tbody>{visible.map((incident) => {
          const expanded = open.includes(incident.id);
          const resolved = incident.status === "RESOLVED";
          const [slaValue, slaState, slaRisk] = slaOf(incident, now);
          const [stage, stageTone] = stageOf(incident);
          const [feasible, feasibleTone] = feasibilityOf(incident);
          const secondary = incident.analysis.classification.secondary;
          return <Fragment key={incident.id}>
            <tr tabIndex={0} aria-label={`Open ${incident.incidentNumber}`} aria-disabled={busy}
              className={`cursor-pointer align-top outline-none hover:bg-brand-50/60 focus-visible:bg-brand-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500 ${resolved ? "text-slate-400" : ""} ${expanded ? "bg-slate-50" : ""}`}
              onClick={() => !busy && pick(incident.id)} onKeyDown={(event) => { if ((event.key === "Enter" || event.key === " ") && !busy) { event.preventDefault(); pick(incident.id); } }}>
              <td className="border-b px-2.5 py-3">
                <div className="flex items-center gap-1">
                  <button type="button" aria-expanded={expanded} aria-label={`${expanded ? "Hide" : "Show"} priority factors for ${incident.incidentNumber}`} className="rounded p-0.5 hover:bg-slate-200"
                    onClick={(event) => { event.stopPropagation(); toggle(incident.id); }} onKeyDown={(event) => event.stopPropagation()}>
                    {expanded ? <ChevronDown aria-hidden="true" className="h-4 w-4" /> : <ChevronRight aria-hidden="true" className="h-4 w-4" />}
                  </button>
                  <span className="font-bold tabular-nums">{ranks.get(incident.id)}</span>
                </div>
              </td>
              <td className="border-b px-2.5 py-3"><p className="break-words font-bold text-slate-900">{incident.incidentNumber}</p><p className="text-xs text-slate-600">{shipmentsOf(incident)}</p></td>
              <td className="border-b px-2.5 py-3"><p className="font-semibold">{incident.category}</p>
                <CauseText incident={incident} className="block text-xs 2xl:hidden" />
                {secondary.length > 0 && <div className="mt-1 flex flex-wrap gap-1">{secondary.map((item) => <span key={item} className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700">+ {item}</span>)}</div>}</td>
              <td className="hidden border-b px-2.5 py-3 2xl:table-cell"><CauseText incident={incident} /></td>
              <td className="border-b px-2.5 py-3"><PriorityCell incident={incident} /></td>
              <td className="border-b px-2.5 py-3"><p className="font-semibold tabular-nums">{slaValue}</p><p className={`text-xs ${slaRisk ? "font-semibold text-red-700" : "text-slate-600"}`}>{slaState}</p></td>
              <td className="border-b px-2.5 py-3"><Badge tone={feasibleTone}>{feasible}</Badge></td>
              <td className="border-b px-2.5 py-3"><Badge tone={stageTone}>{stage}</Badge></td>
              <td className="border-b px-2.5 py-3"><p className="line-clamp-3" title={`${incident.analysis.next} · ${incident.analysis.plan.title}`}>{nextOf(incident)}</p></td>
              <td className="break-words border-b px-2.5 py-3">{incident.assignedStaff || <span className="text-slate-400">—</span>}</td>
              <td className="whitespace-nowrap border-b px-2.5 py-3 text-slate-600" title={new Date(incident.updatedAt).toLocaleString("en-MY", { timeZone: "Asia/Kuala_Lumpur" })}>{relativeTime(incident.updatedAt)}</td>
            </tr>
            {expanded && <tr className="bg-slate-50"><td colSpan={11} className="border-b px-4 py-3"><Factors incident={incident} /></td></tr>}
          </Fragment>;
        })}</tbody>
      </table>
    </div>

    <ul className="divide-y md:hidden">{visible.map((incident) => {
      const [stage, stageTone] = stageOf(incident);
      const [slaValue, slaState, slaRisk] = slaOf(incident, now);
      const [feasible, feasibleTone] = feasibilityOf(incident);
      return <li key={incident.id}>
        <button type="button" disabled={busy} className="w-full space-y-1.5 p-3 text-left hover:bg-brand-50/60" onClick={() => pick(incident.id)}>
          <span className="flex items-start justify-between gap-2"><span><b>{ranks.get(incident.id)} · {incident.incidentNumber}</b><span className="block text-xs text-slate-600">{incident.category} · <CauseText incident={incident} /> · {shipmentsOf(incident)}</span></span><PriorityCell incident={incident} /></span>
          <span className="flex flex-wrap gap-1"><Badge tone={feasibleTone}>{feasible}</Badge><Badge tone={stageTone}>{stage}</Badge><Badge tone={slaRisk ? "red" : "slate"}>{slaValue} · {slaState}</Badge></span>
          <span className="block line-clamp-2 text-sm">{nextOf(incident)}</span>
          <span className="block text-xs text-slate-500">{incident.assignedStaff || "Unassigned"} · {relativeTime(incident.updatedAt)}</span>
        </button>
      </li>;
    })}</ul>

    <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 text-sm">
      <p className="text-slate-600">Showing {rows.length ? current * pageSize + 1 : 0}–{Math.min(rows.length, (current + 1) * pageSize)} of {rows.length}</p>
      {pages > 1 && <div className="flex items-center gap-2">
        <Button variant="secondary" disabled={current === 0} onClick={() => setPage(current - 1)}>Previous</Button>
        <span className="tabular-nums">Page {current + 1} of {pages}</span>
        <Button variant="secondary" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>Next</Button>
      </div>}
    </div>
  </div>;
}

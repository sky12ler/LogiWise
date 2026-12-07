"use client";

import { Fragment, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, Circle, CircleDot, Lock, Printer, RefreshCw } from "lucide-react";
import type { AuditEntry, AuditHealth, AuditNext, AuditTab, AuditTrailEntry } from "@/lib/audit-report";
import { relativeTime } from "./incident-table";
import { Badge, Button, Empty } from "./ui";

type Tone = "green" | "orange" | "red" | "blue" | "slate" | "purple";
type Report = { generatedAt: string; summary: { progress: number; blocked: number; ready: number; closed: number; closedWeek: number }; entries: AuditEntry[] };

const health: Record<AuditHealth, [string, Tone]> = {
  ON_TRACK: ["On track", "green"], MONITORING: ["Monitoring", "blue"], AWAITING_APPROVAL: ["Awaiting approval", "orange"],
  BLOCKED: ["Blocked", "red"], ESCALATED: ["Escalated", "purple"], READY_TO_CLOSE: ["Ready to close", "green"], CLOSED: ["Closed", "slate"],
};
const nextState: Record<AuditNext["state"], [string, Tone]> = { READY: ["Ready", "blue"], MONITOR: ["Monitoring", "blue"], APPROVAL: ["Needs approval", "orange"], BLOCKED: ["Blocked", "red"] };
const trailDot: Record<AuditTrailEntry["kind"], string> = { decision: "bg-brand-500", step: "bg-emerald-500", blocked: "bg-red-500", case: "bg-slate-400", closed: "bg-slate-900" };
const healthOrder: AuditHealth[] = ["BLOCKED", "AWAITING_APPROVAL", "ESCALATED", "ON_TRACK", "MONITORING", "READY_TO_CLOSE", "CLOSED"];
const tabs: [AuditTab, string][] = [["progress", "In progress"], ["ready", "Ready to close"], ["closed", "Closed"]];
const emptyText: Record<AuditTab, string> = {
  progress: "No approved plan is in progress.",
  ready: "No case has finished every step of its approved plan yet.",
  closed: "No case has been closed yet.",
};
const statusText: Record<string, string> = { APPROVED: "Approved", ACCEPTED: "Accepted", CLOSED: "Closed", SUPERSEDED: "Superseded", REJECTED: "Rejected" };

export const formatTime = (value: string | null) => value
  ? new Date(value).toLocaleString("en-MY", { timeZone: "Asia/Kuala_Lumpur", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })
  : "—";

async function fetchReport(): Promise<Report> {
  const response = await fetch("/api/audit", { cache: "no-store" });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || "The audit report could not be loaded.");
  return data;
}

function Progress({ entry }: { entry: AuditEntry }) {
  const percent = entry.total ? Math.round((entry.done / entry.total) * 100) : 0;
  return <div className="space-y-1">
    <p className="text-xs font-semibold tabular-nums">{entry.done} / {entry.total} steps</p>
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuemin={0} aria-valuemax={entry.total} aria-valuenow={entry.done} aria-label={`${entry.incidentNumber} steps completed`}>
      <div className={`h-full rounded-full ${entry.tab === "progress" ? "bg-brand-500" : "bg-emerald-500"}`} style={{ width: `${percent}%` }} />
    </div>
  </div>;
}

function NextStep({ entry }: { entry: AuditEntry }) {
  if (!entry.next) return <p className="font-semibold text-emerald-700">All steps recorded</p>;
  const [text, tone] = nextState[entry.next.state];
  return <div className="space-y-1">
    <p className="font-semibold text-slate-900">{entry.next.label}</p>
    <Badge tone={tone}>{text}</Badge>
    {entry.next.reason && <p className={`line-clamp-3 text-xs ${entry.next.state === "BLOCKED" ? "text-red-700" : "text-slate-600"}`} title={entry.next.reason}>{entry.next.reason}</p>}
  </div>;
}

function PlanCell({ entry, final }: { entry: AuditEntry; final?: boolean }) {
  return <div className="space-y-1">
    <p className="font-semibold"><span className="text-slate-500">v{entry.plan.version} ·</span> {entry.plan.strategy}</p>
    {entry.plan.selection.length > 0 && <div className="flex flex-wrap gap-1">{entry.plan.selection.map((item) => <span key={item} className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700">{item}</span>)}</div>}
    {!final && entry.plan.status !== "APPROVED" && <p className="text-xs font-semibold text-orange-800">{statusText[entry.plan.status] ?? entry.plan.status} · not yet approved</p>}
  </div>;
}

function Details({ entry }: { entry: AuditEntry }) {
  return <div className="grid gap-4 text-sm lg:grid-cols-[1fr_1.3fr]">
    <div className="space-y-4">
      <section>
        <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600">Plan steps · v{entry.plan.version}</h4>
        <ol className="space-y-1.5">{entry.steps.map((step) => {
          const isNext = entry.next?.id === step.id;
          const Icon = step.done ? CheckCircle2 : isNext ? CircleDot : Circle;
          return <li key={step.id} className={`flex items-start gap-2 rounded-lg px-2 py-1.5 ${isNext ? (entry.next?.state === "BLOCKED" ? "bg-red-50" : "bg-brand-50") : ""}`}>
            <Icon aria-hidden="true" className={`mt-0.5 h-4 w-4 shrink-0 ${step.done ? "text-emerald-600" : isNext ? (entry.next?.state === "BLOCKED" ? "text-red-600" : "text-brand-600") : "text-slate-300"}`} />
            <span className="min-w-0 flex-1">
              <span className={step.done ? "text-slate-700" : isNext ? "font-semibold text-slate-900" : "text-slate-500"}>{step.label}</span>
              {step.optional && <span className="ml-1 text-xs text-slate-500">(optional)</span>}
              <span className="block text-xs text-slate-500">{step.done ? `Done ${formatTime(step.doneAt)}` : isNext ? (entry.next?.state === "BLOCKED" ? "Next · blocked" : "Next step") : `${step.phase[0].toUpperCase()}${step.phase.slice(1)} · pending`}</span>
            </span>
            <span className="sr-only">{step.done ? "Completed" : isNext ? "Next" : "Pending"}</span>
          </li>;
        })}</ol>
      </section>
      <section>
        <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600">Plan versions</h4>
        <ul className="space-y-2">{entry.versions.map((version) => <li key={version.version} className="rounded-lg border bg-surface p-2">
          <p className="font-semibold">v{version.version} · {statusText[version.status] ?? version.status} <span className="font-normal text-slate-600">· {version.strategy}</span></p>
          <p className="text-xs text-slate-600">{[version.acceptedAt && `Accepted ${formatTime(version.acceptedAt)}`, version.approvedAt && `Approved ${formatTime(version.approvedAt)} by ${version.approvedBy}`, version.closedAt && `Closed ${formatTime(version.closedAt)}`].filter(Boolean).join(" · ")}</p>
          {version.selection.length > 0 && <p className="text-xs text-slate-600">{version.selection.join(" · ")}</p>}
          {version.reason && <p className="text-xs text-slate-700"><b>Reason:</b> {version.reason}</p>}
        </li>)}</ul>
      </section>
    </div>
    <section>
      <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600">Audit trail · oldest first</h4>
      <ol className="relative space-y-3 border-l border-slate-200 pl-4">{entry.trail.map((item, index) => <li key={`${item.at}-${index}`} className="relative">
        <span aria-hidden="true" className={`absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full ring-2 ring-white ${trailDot[item.kind]}`} />
        <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="font-semibold">{item.label}</span>
          <span className="text-xs text-slate-500">{formatTime(item.at)}</span>
          {item.planVersion != null && <span className="rounded bg-slate-100 px-1.5 text-xs text-slate-700">v{item.planVersion}</span>}
          {item.simulated && <span className="rounded bg-blue-50 px-1.5 text-xs text-blue-700">Simulated</span>}
        </p>
        {item.detail && <p className="line-clamp-3 break-words text-xs text-slate-600" title={item.detail}>{item.detail}</p>}
      </li>)}</ol>
    </section>
  </div>;
}

function ClosureReport({ entry, close }: { entry: AuditEntry; close: () => void }) {
  const done = entry.steps.filter((step) => step.done);
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={close}>
    <div role="dialog" aria-modal="true" aria-labelledby="closure-title" className="print-report max-h-[90vh] w-full max-w-3xl space-y-4 overflow-auto rounded-2xl bg-surface p-6 shadow-xl" onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => { if (event.key === "Escape") close(); }}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-slate-500">SwiftTrack Logistics · Closure report</p>
          <h3 id="closure-title" className="text-xl font-black">{entry.incidentNumber} · {entry.category}</h3>
          <p className="text-sm text-slate-600">Tracking {entry.trackingId || "not supplied"} · Opened {formatTime(entry.openedAt)} · Closed {formatTime(entry.closure?.at ?? null)}</p>
        </div>
        <div className="no-print flex gap-2"><Button variant="secondary" autoFocus onClick={() => window.print()}><Printer aria-hidden="true" className="h-4 w-4" /> Print</Button><Button variant="ghost" onClick={close}>Close</Button></div>
      </div>
      <dl className="grid gap-2 rounded-xl bg-slate-50 p-3 text-sm sm:grid-cols-2">
        <div><dt className="text-xs font-bold uppercase text-slate-500">Closed by</dt><dd>{entry.closure?.by}</dd></div>
        <div><dt className="text-xs font-bold uppercase text-slate-500">Owner</dt><dd>{entry.owner || "Unassigned"}</dd></div>
        <div><dt className="text-xs font-bold uppercase text-slate-500">Final approved plan</dt><dd>v{entry.plan.version} · {entry.plan.strategy}</dd></div>
        <div><dt className="text-xs font-bold uppercase text-slate-500">Approved</dt><dd>{formatTime(entry.plan.approvedAt)} by {entry.plan.approvedBy}</dd></div>
        {entry.plan.selection.length > 0 && <div className="sm:col-span-2"><dt className="text-xs font-bold uppercase text-slate-500">Resources used</dt><dd>{entry.plan.selection.join(" · ")}</dd></div>}
      </dl>
      <section><h4 className="mb-1 font-black">Closing notes</h4><p className="whitespace-pre-wrap rounded-xl border p-3 text-sm">{entry.closure?.notes}</p></section>
      <section><h4 className="mb-1 font-black">Steps completed ({entry.done} of {entry.total})</h4>
        <table className="w-full text-sm"><thead><tr className="text-left text-xs uppercase text-slate-500"><th className="py-1">Step</th><th className="py-1">Phase</th><th className="py-1">Recorded</th></tr></thead>
          <tbody>{done.map((step) => <tr key={step.id} className="border-t"><td className="py-1.5">{step.label}</td><td className="py-1.5 capitalize">{step.phase}</td><td className="py-1.5 whitespace-nowrap">{formatTime(step.doneAt)}</td></tr>)}</tbody></table>
      </section>
      <section><h4 className="mb-1 font-black">Plan history</h4>
        <ul className="space-y-1 text-sm">{entry.versions.map((version) => <li key={version.version}>v{version.version} · {statusText[version.status] ?? version.status} · {version.strategy}{version.reason ? ` · ${version.reason}` : ""}</li>)}</ul>
      </section>
      <p className="text-xs text-slate-500">Demo data. Recovery actions were simulated and recorded by the {entry.closure?.by.toLowerCase()}.</p>
    </div>
  </div>;
}

/** Approved recovery plans, their next step, and closing finished cases. */
export function AuditReport({ refresh, openCase }: { refresh: () => Promise<unknown>; openCase: (id: string, stage: 2 | 3) => void }) {
  const [report, setReport] = useState<Report>();
  const [request, setRequest] = useState(0);
  const [loaded, setLoaded] = useState(-1);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [tab, setTab] = useState<AuditTab>("progress");
  const [blockedOnly, setBlockedOnly] = useState(false);
  const [open, setOpen] = useState<string[]>([]);
  const [dialog, setDialog] = useState<{ kind: "close" | "reopen"; entry: AuditEntry }>();
  const [notes, setNotes] = useState("");
  const [viewing, setViewing] = useState<AuditEntry>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    fetchReport()
      .then((data) => { if (live) { setReport(data); setError(""); setLoaded(request); } })
      .catch((problem) => { if (live) { setError(problem instanceof Error ? problem.message : "The audit report could not be loaded."); setLoaded(request); } });
    return () => { live = false; };
  }, [request]);

  const loading = loaded !== request;
  const reload = () => setRequest((value) => value + 1);
  const toggle = (id: string) => setOpen((ids) => ids.includes(id) ? ids.filter((entry) => entry !== id) : [...ids, id]);
  const choose = (next: AuditTab, blocked = false) => { setTab(next); setBlockedOnly(blocked); };
  const startDialog = (kind: "close" | "reopen", entry: AuditEntry) => { setDialog({ kind, entry }); setNotes(""); setError(""); setNotice(""); };

  const submit = async () => {
    if (!dialog || !notes.trim()) return;
    const { kind, entry } = dialog;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/incidents/${encodeURIComponent(entry.id)}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: kind === "close" ? "RESOLVE" : "REOPEN", value: notes.trim(), approved: true }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error || "The case could not be updated.");
      setNotice(kind === "close" ? `${entry.incidentNumber} is closed and no longer an active incident.` : `${entry.incidentNumber} is reopened. Accept and approve a new plan to continue.`);
      setTab(kind === "close" ? "closed" : "progress");
      setBlockedOnly(false);
      setDialog(undefined);
      reload();
      await refresh();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The case could not be updated.");
    } finally { setBusy(false); }
  };

  const entries = report?.entries ?? [];
  const rows = entries.filter((entry) => entry.tab === tab && (!blockedOnly || entry.health === "BLOCKED")).sort((a, b) => tab === "closed"
    ? (b.closure?.at ?? "").localeCompare(a.closure?.at ?? "")
    : healthOrder.indexOf(a.health) - healthOrder.indexOf(b.health) || b.updatedAt.localeCompare(a.updatedAt));
  const count = (value: AuditTab) => entries.filter((entry) => entry.tab === value).length;
  const summary = report?.summary;
  const tiles: { label: string; value: number; hint: string; icon: typeof Lock; tone: string; active: boolean; pick: () => void }[] = [
    { label: "In progress", value: summary?.progress ?? 0, hint: "Approved plans still running", icon: CircleDot, tone: "text-brand-600", active: tab === "progress" && !blockedOnly, pick: () => choose("progress") },
    { label: "Blocked", value: summary?.blocked ?? 0, hint: "Next step cannot run", icon: AlertTriangle, tone: "text-red-600", active: tab === "progress" && blockedOnly, pick: () => choose("progress", true) },
    { label: "Ready to close", value: summary?.ready ?? 0, hint: "Every step recorded", icon: CheckCircle2, tone: "text-emerald-600", active: tab === "ready", pick: () => choose("ready") },
    { label: "Closed · 7 days", value: summary?.closedWeek ?? 0, hint: `${summary?.closed ?? 0} closed in total`, icon: Lock, tone: "text-slate-700", active: tab === "closed", pick: () => choose("closed") },
  ];
  const fit = "whitespace-nowrap px-3";
  const actions = (entry: AuditEntry) => tab === "closed"
    ? <div className="flex flex-col items-stretch gap-1.5"><Button className={fit} variant="secondary" onClick={() => setViewing(entry)}>Closure report</Button><Button className={fit} variant="ghost" disabled={busy} onClick={() => startDialog("reopen", entry)}>Reopen case</Button></div>
    : tab === "ready"
      ? <div className="flex flex-col items-stretch gap-1.5"><Button className={fit} disabled={busy} onClick={() => startDialog("close", entry)}><Lock aria-hidden="true" className="h-4 w-4" /> Close case</Button><Button className={fit} variant="ghost" onClick={() => openCase(entry.id, 3)}>Open case</Button></div>
      : <Button className={fit} variant="secondary" onClick={() => openCase(entry.id, 3)}>{entry.next?.state === "BLOCKED" ? "Fix block" : "Go to step"}</Button>;
  const chevron = (entry: AuditEntry) => <button type="button" aria-expanded={open.includes(entry.id)} aria-label={`${open.includes(entry.id) ? "Hide" : "Show"} audit trail for ${entry.incidentNumber}`} className="rounded p-0.5 hover:bg-slate-200" onClick={() => toggle(entry.id)}>
    {open.includes(entry.id) ? <ChevronDown aria-hidden="true" className="h-4 w-4" /> : <ChevronRight aria-hidden="true" className="h-4 w-4" />}
  </button>;
  const th = (text: string, className = "") => <th scope="col" className={`sticky top-0 z-10 bg-slate-50 px-2.5 py-2 text-left text-xs font-bold uppercase tracking-wide text-slate-600 ${className}`}>{text}</th>;

  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm text-slate-600">Every incident with an approved recovery plan: what was approved, what has been done, the next step, and cases that are closed.</p>
      <div className="flex items-center gap-2 text-xs text-slate-500">{report && <span>Updated {formatTime(report.generatedAt)}</span>}<Button variant="secondary" disabled={loading} onClick={reload}><RefreshCw aria-hidden="true" className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Refresh</Button></div>
    </div>

    <section className="grid grid-cols-2 gap-3 xl:grid-cols-4" aria-label="Audit summary">{tiles.map((tile) => {
      const Icon = tile.icon;
      return <button key={tile.label} type="button" aria-pressed={tile.active} onClick={tile.pick}
        className={`card flex min-w-0 items-start gap-2 p-3 text-left transition hover:border-brand-300 sm:p-4 ${tile.active ? "ring-2 ring-brand-500" : ""}`}>
        <Icon aria-hidden="true" className={`mt-1 hidden h-5 w-5 shrink-0 sm:block ${tile.tone}`} />
        <span><span className="block text-sm font-semibold text-slate-600">{tile.label}</span><span className="block text-2xl font-black tabular-nums">{tile.value}</span><span className="block text-xs text-slate-500">{tile.hint}</span></span>
      </button>;
    })}</section>

    {(error || notice) && <p role={error ? "alert" : "status"} className={`rounded-xl border p-3 text-sm font-semibold ${error ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>{error || notice}</p>}

    <section className="card min-w-0 overflow-hidden p-0" aria-label="Audit report">
      <div className="flex flex-wrap items-center gap-2 border-b px-4 pt-3" role="tablist" aria-label="Audit report tabs">
        {tabs.map(([id, text]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => choose(id)}
          className={`-mb-px border-b-2 px-3 pb-2.5 text-sm font-bold ${tab === id ? "border-brand-600 text-brand-700" : "border-transparent text-slate-600 hover:text-slate-900"}`}>
          {text} <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs tabular-nums text-slate-700">{count(id)}</span>
        </button>)}
        {blockedOnly && <span className="mb-2 ml-auto flex items-center gap-2 text-sm"><Badge tone="red">Blocked only</Badge><Button variant="ghost" onClick={() => setBlockedOnly(false)}>Show all</Button></span>}
      </div>

      {!report && loading ? <p className="p-6 text-sm text-slate-600">Loading the audit report…</p>
        : !entries.length ? <div className="p-4"><Empty>Approve a recovery plan in the Incident Queue and it appears here.</Empty></div>
          : !rows.length ? <div className="p-4"><Empty>{blockedOnly ? "No approved plan is blocked." : emptyText[tab]}</Empty></div>
            : <>
              <div className="hidden max-h-[70vh] overflow-auto md:block">
                {tab === "closed" ? <table className="w-full min-w-[960px] table-fixed border-separate border-spacing-0 text-sm">
                  <thead><tr>{th("Incident", "w-[160px]")}{th("Final approved plan")}{th("Closed", "w-[140px]")}{th("Steps", "w-[110px]")}{th("Closing notes")}{th("Action", "w-[150px]")}</tr></thead>
                  <tbody>{rows.map((entry) => <Fragment key={entry.id}>
                    <tr className={`align-top ${open.includes(entry.id) ? "bg-slate-50" : ""}`}>
                      <td className="border-b px-2.5 py-3"><div className="flex items-start gap-1">{chevron(entry)}<div><p className="font-bold">{entry.incidentNumber}</p><p className="text-xs text-slate-600">{entry.category}</p></div></div></td>
                      <td className="border-b px-2.5 py-3"><PlanCell entry={entry} final /></td>
                      <td className="border-b px-2.5 py-3"><p className="font-semibold">{formatTime(entry.closure?.at ?? null)}</p><p className="text-xs text-slate-600">{entry.closure?.by}</p></td>
                      <td className="border-b px-2.5 py-3"><Progress entry={entry} /></td>
                      <td className="border-b px-2.5 py-3"><p className="line-clamp-3" title={entry.closure?.notes}>{entry.closure?.notes}</p></td>
                      <td className="border-b px-2.5 py-3">{actions(entry)}</td>
                    </tr>
                    {open.includes(entry.id) && <tr className="bg-slate-50"><td colSpan={6} className="border-b px-4 py-4"><Details entry={entry} /></td></tr>}
                  </Fragment>)}</tbody>
                </table> : <table className="w-full min-w-[1000px] table-fixed border-separate border-spacing-0 text-sm">
                  <thead><tr>{th("Incident", "w-[140px]")}{th("Approved plan")}{th("Approved", "w-[116px]")}{th("Progress", "w-[104px]")}{th("Next step")}{th("Status", "w-[120px]")}{th("Last action", "w-[116px]")}{th("Action", "w-[136px]")}</tr></thead>
                  <tbody>{rows.map((entry) => {
                    const [text, tone] = health[entry.health];
                    return <Fragment key={entry.id}>
                      <tr className={`align-top ${open.includes(entry.id) ? "bg-slate-50" : ""}`}>
                        <td className="border-b px-2.5 py-3"><div className="flex items-start gap-1">{chevron(entry)}<div><p className="font-bold">{entry.incidentNumber}</p><p className="text-xs text-slate-600">{entry.category}</p><p className="text-xs text-slate-500">{entry.owner || "Unassigned"}</p></div></div></td>
                        <td className="border-b px-2.5 py-3"><PlanCell entry={entry} /></td>
                        <td className="border-b px-2.5 py-3"><p className="font-semibold">{formatTime(entry.plan.approvedAt)}</p><p className="text-xs text-slate-600">{entry.plan.approvedBy ?? "—"}</p></td>
                        <td className="border-b px-2.5 py-3"><Progress entry={entry} /></td>
                        <td className="border-b px-2.5 py-3"><NextStep entry={entry} /></td>
                        <td className="border-b px-2.5 py-3"><Badge tone={tone}>{text}</Badge></td>
                        <td className="border-b px-2.5 py-3">{entry.lastAction ? <><p className="line-clamp-2">{entry.lastAction.label}</p><p className="text-xs text-slate-500" title={formatTime(entry.lastAction.at)}>{relativeTime(entry.lastAction.at)}</p></> : "—"}</td>
                        <td className="border-b px-2.5 py-3">{actions(entry)}</td>
                      </tr>
                      {open.includes(entry.id) && <tr className="bg-slate-50"><td colSpan={8} className="border-b px-4 py-4"><Details entry={entry} /></td></tr>}
                    </Fragment>;
                  })}</tbody>
                </table>}
              </div>

              <ul className="divide-y md:hidden">{rows.map((entry) => {
                const [text, tone] = health[entry.health];
                return <li key={entry.id} className="space-y-2 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div><p className="font-bold">{entry.incidentNumber}</p><p className="text-xs text-slate-600">{entry.category} · {entry.owner || "Unassigned"}</p></div>
                    <Badge tone={tone}>{text}</Badge>
                  </div>
                  <PlanCell entry={entry} final={tab === "closed"} />
                  <Progress entry={entry} />
                  {tab === "closed" ? <p className="text-sm"><b>Closed {formatTime(entry.closure?.at ?? null)}:</b> {entry.closure?.notes}</p> : <NextStep entry={entry} />}
                  <div className="flex flex-wrap gap-2">{actions(entry)}<Button variant="ghost" aria-expanded={open.includes(entry.id)} onClick={() => toggle(entry.id)}>{open.includes(entry.id) ? "Hide trail" : "Audit trail"}</Button></div>
                  {open.includes(entry.id) && <Details entry={entry} />}
                </li>;
              })}</ul>
            </>}
    </section>

    {dialog && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={() => !busy && setDialog(undefined)}>
      <form role="dialog" aria-modal="true" aria-labelledby="audit-dialog-title" className="w-full max-w-lg space-y-3 rounded-2xl bg-surface p-5 shadow-xl"
        onClick={(event) => event.stopPropagation()} onKeyDown={(event) => { if (event.key === "Escape" && !busy) setDialog(undefined); }}
        onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <h3 id="audit-dialog-title" className="text-lg font-black">{dialog.kind === "close" ? `Close ${dialog.entry.incidentNumber}?` : `Reopen ${dialog.entry.incidentNumber}?`}</h3>
        <p className="text-sm text-slate-600">{dialog.kind === "close"
          ? `All ${dialog.entry.total} steps of plan v${dialog.entry.plan.version} are recorded. Closing marks the incident as resolved: it leaves the active queue and the plan is closed. You can reopen it later with a reason.`
          : "Reopening returns the incident to the active queue. The closed plan stays in the history, and a new plan must be accepted and approved."}</p>
        <label className="block"><span className="label">{dialog.kind === "close" ? "Closing notes (required)" : "Reason for reopening (required)"}</span>
          <textarea autoFocus required maxLength={4000} rows={4} className="field" value={notes} onChange={(event) => setNotes(event.target.value)}
            placeholder={dialog.kind === "close" ? "Outcome, confirmation received and anything the customer was told." : "What changed since the case was closed."} />
        </label>
        {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" disabled={busy} onClick={() => setDialog(undefined)}>Cancel</Button>
          <Button type="submit" variant={dialog.kind === "close" ? "primary" : "secondary"} disabled={busy || !notes.trim()}>{dialog.kind === "close" ? "Close case" : "Reopen case"}</Button>
        </div>
      </form>
    </div>}
    {viewing && <ClosureReport entry={viewing} close={() => setViewing(undefined)} />}
  </div>;
}

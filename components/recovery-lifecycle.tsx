"use client";

import { useState } from "react";
import { CheckCircle2, CircleAlert, CircleHelp, CircleX } from "lucide-react";
import type { DetailedRecovery } from "@/lib/detailed-recovery";
import { formatDate } from "@/lib/utils";
import { Badge, Button } from "./ui";

type Action = (action: string, value: string, requireApproval?: boolean) => Promise<unknown>;

const time = (value: string | null | undefined) => value ? new Date(value).toLocaleTimeString("en-MY", { timeZone: "Asia/Kuala_Lumpur", hour: "2-digit", minute: "2-digit", hour12: false }) : "—";
const words = (value: string) => value.replaceAll("_", " ").toLowerCase().replace(/^\w/, (letter) => letter.toUpperCase());

const statusTone = { ELIGIBLE: "green", INELIGIBLE: "red", REQUIRES_VERIFICATION: "orange" } as const;
const statusLabel = { ELIGIBLE: "Eligible", INELIGIBLE: "Ineligible", REQUIRES_VERIFICATION: "Requires verification" } as const;
const stateTone: Record<string, "green" | "orange" | "red" | "purple"> = {
  READY_FOR_APPROVAL: "green", REQUIRES_REVERIFICATION: "orange", INELIGIBLE: "red", NO_FEASIBLE_OPTION: "red", REQUIRES_REVIEW: "purple", REVALIDATION_REQUIRED: "red",
};
const executionLabel: Record<string, string> = {
  NONE: "Not started", AWAITING_APPROVAL: "Awaiting approval", EXECUTING: "Executing", MONITORING: "Monitoring", ESCALATED: "Escalated", RESOLVED: "Resolved",
};

function StatusIcon({ status }: { status: keyof typeof statusTone }) {
  const Icon = status === "ELIGIBLE" ? CheckCircle2 : status === "INELIGIBLE" ? CircleX : CircleHelp;
  return <Icon aria-hidden="true" className={`h-4 w-4 shrink-0 ${status === "ELIGIBLE" ? "text-emerald-700" : status === "INELIGIBLE" ? "text-red-700" : "text-orange-700"}`} />;
}

/** Category, secondary impacts, root cause, strategy and execution status are separate fields. */
export function ClassificationGrid({ plan }: { plan: DetailedRecovery }) {
  const { classification } = plan;
  const cells = [
    ["Primary category", classification.primary],
    ["Secondary impacts", classification.secondary.length ? classification.secondary.join(", ") : "None identified"],
    ["Root cause / condition", `${classification.rootCause.label}${classification.rootCause.confirmed ? "" : " (unconfirmed)"}${classification.condition ? ` · ${classification.condition.label}` : ""}`],
    ["Recovery strategy", classification.strategy],
    ["Execution status", executionLabel[classification.executionStatus] ?? words(classification.executionStatus)],
  ];
  return <section aria-label="Incident classification" className="rounded-xl border p-3">
    <h5 className="font-black">Classification</h5>
    <dl className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
      {cells.map(([term, value]) => <div key={term} className="rounded-lg bg-slate-50 p-2"><dt className="text-xs font-semibold uppercase text-slate-500">{term}</dt><dd className="mt-0.5 break-words font-semibold">{value}</dd></div>)}
    </dl>
    <p className="mt-2 text-xs text-slate-600">Root-cause basis: {classification.rootCause.basis}</p>
    <details className="mt-2"><summary className="cursor-pointer font-semibold">Required evidence for {classification.primary}</summary>
      <ul className="mt-1 space-y-0.5">{classification.evidence.map(({ label, met }) => <li key={label} className="flex items-center gap-2">{met ? <CheckCircle2 aria-label="Supplied" className="h-4 w-4 text-emerald-700" /> : <CircleAlert aria-label="Missing" className="h-4 w-4 text-orange-700" />}{label}</li>)}</ul>
    </details>
  </section>;
}

/** Weighted priority: four factors 0–3, weights 30/25/25/20, HIGH ≥ 65, MEDIUM ≥ 35. */
export function PriorityBreakdown({ plan }: { plan: DetailedRecovery }) {
  const { impact } = plan;
  return <section aria-label="Priority score" className="rounded-xl border p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h5 className="font-black">Priority score</h5>
      <div className="flex flex-wrap items-center gap-1">
        <Badge tone={impact.priority === "HIGH" ? "red" : impact.priority === "MEDIUM" ? "orange" : impact.priority === "LOW" ? "green" : "purple"}>{words(impact.priority)}</Badge>
        <Badge tone="blue">{impact.score} / 100</Badge>
        {impact.evidenceIncomplete && <Badge tone="orange">Evidence Incomplete</Badge>}
      </div>
    </div>
    {impact.override && <p className="mt-1 font-semibold text-red-800">Override to HIGH: {impact.override}</p>}
    {impact.recalculated !== impact.priority && impact.recalculated !== "REQUIRES_REVIEW" && <p className="mt-1 text-slate-600">Current evidence scores {words(impact.recalculated)}. The stored priority is kept because a reviewer set it or the case is escalated or resolved.</p>}
    <table className="mt-2 w-full text-left">
      <thead className="text-xs uppercase text-slate-500"><tr><th className="py-1">Factor</th><th>Risk 0–3</th><th>Weight</th><th>Contribution</th></tr></thead>
      <tbody className="divide-y">{impact.factors.map((factor) => <tr key={factor.key}>
        <td className="py-1 pr-2"><b>{factor.factor}</b><p className="text-xs text-slate-600">{factor.detail}</p></td>
        <td>{factor.risk}</td><td>{factor.weight}%</td><td>{factor.contribution.toFixed(1)}</td>
      </tr>)}</tbody>
    </table>
    <p className="mt-2 text-xs text-slate-600">Score = Σ(risk × weight) ÷ 3. HIGH 65–100 · MEDIUM 35–64.99 · LOW below 35 · REVIEW when key evidence is missing. Priority is recalculated on new evidence and never changes approved or executed actions.</p>
  </section>;
}

/** Feasibility state banner and the applicable items of the 10-item checklist. */
export function FeasibilityPanel({ plan }: { plan: DetailedRecovery }) {
  const { feasibility } = plan;
  return <section aria-label="Feasibility checklist" className="rounded-xl border border-blue-100 bg-blue-50 p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h5 id="logistics-feasibility" tabIndex={-1} data-tour="logistics-feasibility" className="decision-anchor font-black">Feasibility checklist</h5>
      <Badge tone={stateTone[feasibility.state] ?? "slate"}>{feasibility.label}</Badge>
    </div>
    {feasibility.reason && <p className="mt-1">{feasibility.reason}</p>}
    {feasibility.scenarioClock && <p className="mt-1 text-xs text-slate-600">Evaluated at the scenario clock {formatDate(feasibility.clock)} ({time(feasibility.clock)} MYT).</p>}
    {feasibility.checklist.length > 0 ? <ul className="mt-2 divide-y rounded-lg bg-white">
      {feasibility.checklist.map((item) => <li key={item.key} className="flex gap-2 p-2">
        <StatusIcon status={item.status} />
        <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><b>{item.label}</b><Badge tone={statusTone[item.status]}>{statusLabel[item.status]}</Badge>{item.status !== "ELIGIBLE" && item.blocking && <Badge tone="red">Blocks execution</Badge>}</div>
          {item.reasons.map((reason) => <p key={reason} className="break-words text-slate-700">{reason}</p>)}</div>
      </li>)}
    </ul> : <p className="mt-2">No resource checks apply until the case facts are complete.</p>}
    {feasibility.selectionIssues.length > 0 && <div role="alert" className="mt-2 rounded-lg bg-red-50 p-2 text-red-800"><b>Revalidation failed:</b> {feasibility.selectionIssues.join(" ")}</div>}
    {feasibility.unknowns.length > 0 && <details className="mt-2"><summary className="cursor-pointer font-semibold">Remaining unknowns</summary><ul className="mt-1 list-disc pl-5">{feasibility.unknowns.map((entry) => <li key={entry}>{entry}</li>)}</ul></details>}
  </section>;
}

/** Driver and route comparison, including the rejected alternatives and why. */
export function CandidateComparison({ plan }: { plan: DetailedRecovery }) {
  const { candidates, feasibility } = plan;
  const selected = feasibility.selection;
  const showDrivers = candidates.drivers.length > 0 && plan.execution.some(({ id }) => ["REASSIGN_DRIVER", "ALLOCATE_CAPACITY", "PREPARE_TRANSFER", "SPLIT_LOAD"].includes(id));
  const showRoutes = candidates.routes.length > 0 && plan.execution.some(({ id }) => id === "REROUTE");
  if (!showDrivers && !showRoutes) return null;
  const shipments = candidates.shipments.map(({ trackingId }) => trackingId);
  return <section aria-label="Candidate comparison" className="space-y-3 rounded-xl border p-3">
    <div><h5 className="font-black">Candidate comparison</h5>
      {candidates.loadKg !== null && <p>{candidates.shipments.map(({ trackingId, weightKg, deadline }) => `${trackingId} ${weightKg} kg${deadline ? ` due ${time(deadline)}` : ""}`).join(" · ")} · total {candidates.loadKg} kg</p>}
      {feasibility.transfer && <p>Transfer at {feasibility.transfer.name}, {feasibility.transfer.transferBay}{feasibility.transfer.windowStart ? ` · window ${time(feasibility.transfer.windowStart)}–${time(feasibility.transfer.windowEnd)}` : ""} · {feasibility.transfer.handlingMinutes} min handling</p>}
    </div>
    {showDrivers && <div className="overflow-x-auto"><table className="w-full min-w-[36rem] text-left">
      <caption className="text-left font-semibold">Drivers and vehicles</caption>
      <thead className="text-xs uppercase text-slate-500"><tr><th className="py-1">Driver</th><th>Vehicle</th><th>Free</th><th>Duty / needed</th><th>Departs</th><th>Status</th></tr></thead>
      <tbody className="divide-y">{candidates.drivers.map((driver) => <tr key={driver.id} className={driver.id === selected.driverId ? "bg-emerald-50" : undefined}>
        <td className="py-1 pr-2"><b>{driver.id}</b> {driver.name}{driver.id === selected.driverId && <Badge tone="green">Selected</Badge>}</td>
        <td>{driver.vehicleId}</td><td>{driver.remainingKg} kg</td>
        <td>{driver.onDuty === false ? "Off duty" : `${driver.dutyMinutes ?? "?"} / ${driver.plannedMinutes ?? "?"} min`}</td>
        <td>{driver.status === "ELIGIBLE" ? time(driver.departure) : "—"}</td>
        <td><Badge tone={statusTone[driver.status]}>{statusLabel[driver.status]}</Badge>{driver.exclusions.map((reason) => <p key={reason} className="text-xs text-slate-700">{reason}</p>)}</td>
      </tr>)}</tbody>
    </table></div>}
    {showRoutes && <div className="overflow-x-auto"><table className="w-full min-w-[36rem] text-left">
      <caption className="text-left font-semibold">Routes{shipments.length ? ` · arrival per shipment` : ""}</caption>
      <thead className="text-xs uppercase text-slate-500"><tr><th className="py-1">Route</th><th>Distance / time</th>{shipments.map((id) => <th key={id}>{id}</th>)}<th>Status</th></tr></thead>
      <tbody className="divide-y">{candidates.routes.map((route) => <tr key={route.id} className={route.id === selected.routeId ? "bg-emerald-50" : undefined}>
        <td className="py-1 pr-2"><b>{route.id}</b> {route.name}{route.id === selected.routeId && <Badge tone="green">Selected</Badge>}</td>
        <td>{route.spec ? `${route.spec.distanceKm} km · ${route.spec.minutes} min` : "Unverified"}</td>
        {shipments.map((id) => { const arrival = route.arrivals.find(({ trackingId }) => trackingId === id); return <td key={id} className={arrival?.meets === false ? "font-semibold text-red-700" : undefined}>{arrival ? `${time(arrival.arrival)}${arrival.meets === false ? " late" : ""}` : "—"}</td>; })}
        <td><Badge tone={statusTone[route.status]}>{statusLabel[route.status]}</Badge>{route.exclusions.map((reason) => <p key={reason} className="text-xs text-slate-700">{reason}</p>)}</td>
      </tr>)}</tbody>
    </table></div>}
    {feasibility.selectionReasons.length > 0 && <div><p className="font-semibold">Why this selection</p><ul className="list-disc pl-5">{feasibility.selectionReasons.map((reason) => <li key={reason}>{reason}</li>)}</ul></div>}
    {feasibility.rejected.length > 0 && <div><p className="font-semibold">Why not the others</p><ul className="list-disc pl-5">{feasibility.rejected.map((entry) => <li key={`${entry.kind}-${entry.id}`}><b>{entry.label}</b> ({statusLabel[entry.status]}): {entry.reason}</li>)}</ul></div>}
    {feasibility.alternatives.length > 0 && <div><p className="font-semibold">Eligible alternatives</p><ul className="list-disc pl-5">{feasibility.alternatives.map((entry) => <li key={`${entry.kind}-${entry.id}`}>{entry.detail}</li>)}</ul></div>}
    {candidates.partial.length > 0 && <p><b>Partial option:</b> {candidates.partial[0].driverId} / {candidates.partial[0].vehicleId} covers {candidates.partial[0].covered.join(", ")}; uncovered {candidates.partial[0].uncovered.join(", ")}.</p>}
  </section>;
}

const timeline = ["Review", "Accept", "Approve", "Execute", "Monitor", "Resolve / escalate"];

/** Accept → Approve → execute. Reject applies to the plan; Replan keeps executed results. Buttons follow the server's feasibility state. */
export function PlanLifecycle({ plan, busy, onAction, closed }: { plan: DetailedRecovery; busy: boolean; onAction: Action; closed: boolean }) {
  const { lifecycle, feasibility } = plan;
  const { buttons } = lifecycle;
  const [note, setNote] = useState("");
  const [driverId, setDriverId] = useState("");
  const [routeId, setRouteId] = useState("");
  const [reason, setReason] = useState("");
  const uses = (ids: string[]) => plan.execution.some(({ id }) => ids.includes(id));
  const eligibleDrivers = uses(["REASSIGN_DRIVER", "ALLOCATE_CAPACITY", "PREPARE_TRANSFER"]) ? plan.candidates.drivers.filter(({ status }) => status === "ELIGIBLE") : [];
  const eligibleRoutes = uses(["REROUTE"]) ? plan.candidates.routes.filter(({ status }) => status === "ELIGIBLE") : [];
  const stage = closed ? 5 : lifecycle.executionStatus === "MONITORING" ? 4 : lifecycle.executionStatus === "ESCALATED" ? 5 : lifecycle.approved ? 3 : lifecycle.accepted ? 2 : 1;
  const accept = () => {
    const override = { ...(driverId && driverId !== feasibility.selection.driverId ? { driverId } : {}), ...(routeId && routeId !== feasibility.selection.routeId ? { routeId } : {}) };
    const text = note.trim() || "Reviewed the evidence and accepted the proposed plan.";
    return onAction("ACCEPT_PLAN", Object.keys(override).length ? JSON.stringify({ note: text, ...override }) : text, true);
  };
  return <section aria-label="Plan decision" className="space-y-3 rounded-xl border p-3">
    <ol className="flex flex-wrap gap-1 text-xs" aria-label="Plan lifecycle">{timeline.map((label, index) => <li key={label}>
      <span className={`inline-block rounded-full px-2 py-1 font-semibold ${index < stage ? "bg-emerald-100 text-emerald-800" : index === stage ? "bg-blue-100 text-blue-800" : "bg-slate-100 text-slate-500"}`}>{index + 1}. {label}</span>
    </li>)}</ol>
    <p><b>Plan:</b> {plan.classification.strategy}{lifecycle.active ? ` · v${lifecycle.active.version} ${words(lifecycle.active.status)}` : ""} · <Badge tone={stateTone[feasibility.state] ?? "slate"}>{feasibility.label}</Badge></p>
    {!closed && <>
      {!lifecycle.active && (eligibleDrivers.length > 1 || eligibleRoutes.length > 1) && <div className="grid gap-2 sm:grid-cols-2">
        {eligibleDrivers.length > 1 && <label><span className="label">Driver (eligible only)</span><select className="field" value={driverId || feasibility.selection.driverId || ""} onChange={(event) => setDriverId(event.target.value)}>
          {eligibleDrivers.map((driver) => <option key={driver.id} value={driver.id}>{driver.id} · {driver.vehicleId} · {driver.remainingKg} kg free</option>)}</select></label>}
        {eligibleRoutes.length > 1 && <label><span className="label">Route (eligible only)</span><select className="field" value={routeId || feasibility.selection.routeId || ""} onChange={(event) => setRouteId(event.target.value)}>
          {eligibleRoutes.map((route) => <option key={route.id} value={route.id}>{route.id} · {route.spec?.minutes ?? "?"} min</option>)}</select></label>}
      </div>}
      <label><span className="label">Decision note</span><textarea className="field" maxLength={4000} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Optional for Accept and Approve" /></label>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy || !buttons.accept.enabled} title={buttons.accept.reason || undefined} onClick={accept}>Accept plan</Button>
        <Button disabled={busy || !buttons.approve.enabled} title={buttons.approve.reason || undefined} onClick={() => onAction("APPROVE_PLAN", note.trim() || "Approved after the server re-checked the fleet and evidence.", true)}>Approve plan</Button>
      </div>
      {[buttons.accept, buttons.approve].map(({ enabled, reason: why }, index) => !enabled && why && <p key={index} className="text-xs text-slate-600">{index ? "Approve" : "Accept"}: {why}</p>)}
      <label><span className="label">Reason to reject or replan</span><input className="field" maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Required" /></label>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" disabled={busy || !buttons.reject.enabled || !reason.trim()} title={buttons.reject.reason || undefined} onClick={() => onAction("REJECT_PLAN", reason.trim(), true)}>Reject plan</Button>
        <Button variant="secondary" disabled={busy || !buttons.replan.enabled || !reason.trim()} title={buttons.replan.reason || undefined} onClick={() => onAction("REPLAN", reason.trim(), true)}>Replan</Button>
      </div>
      <p className="text-xs text-slate-600">Reject closes this plan only; the incident stays open. Replan builds a new proposal from current evidence and keeps executed results{lifecycle.completed.length ? ` (${lifecycle.completed.join(", ")})` : ""}.</p>
    </>}
    {lifecycle.versions.length > 0 && <details><summary className="cursor-pointer font-semibold">Plan versions ({lifecycle.versions.length})</summary>
      <ul className="mt-1 divide-y">{lifecycle.versions.map((version) => {
        const chosen = version.selection as { driverId?: string | null; routeId?: string | null } | null;
        return <li key={version.id} className="py-1"><b>v{version.version}</b> · {words(version.status)} · {version.strategy}{chosen?.driverId || chosen?.routeId ? ` · ${[chosen.driverId, chosen.routeId].filter(Boolean).join(" + ")}` : ""}
          {version.decisionReason && <p className="text-slate-600">{version.decisionReason}</p>}
          <p className="text-xs text-slate-500">{[version.acceptedAt && `Accepted ${formatDate(version.acceptedAt)}`, version.approvedAt && `Approved ${formatDate(version.approvedAt)}`, version.closedAt && `Closed ${formatDate(version.closedAt)}`].filter(Boolean).join(" · ")}</p></li>;
      })}</ul>
    </details>}
  </section>;
}

/** LOG-01 demo control: make the approved driver unavailable to see execution blocked and a replan offered. */
export function DriverAvailabilityDemo({ plan, onChanged }: { plan: DetailedRecovery; onChanged: () => Promise<unknown> | void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  if (plan.identification.incidentId !== "LOG-01") return null;
  const driver = plan.candidates.drivers.find(({ id }) => id === "DRV-012");
  if (!driver) return null;
  const toggle = async (available: boolean) => {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/fleet", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "SET_DRIVER_AVAILABILITY", driverId: "DRV-012", available }) });
      if (!response.ok) throw new Error();
      setMessage(available ? "DRV-012 is available again." : "DRV-012 is now unavailable. The next execution step re-checks the approved selection.");
      await onChanged();
    } catch { setMessage("The demo fleet could not be updated."); } finally { setBusy(false); }
  };
  return <section aria-label="Scenario control" className="rounded-xl border border-dashed border-orange-300 bg-orange-50 p-3">
    <p className="font-semibold">Scenario control (synthetic)</p>
    <p>DRV-012 is {driver.available ? "available" : "unavailable"}. Simulate a change after approval to see revalidation block execution and offer Replan.</p>
    <div className="mt-2 flex flex-wrap gap-2">
      <Button variant="secondary" disabled={busy || !driver.available} onClick={() => toggle(false)}>Make DRV-012 unavailable</Button>
      <Button variant="secondary" disabled={busy || driver.available} onClick={() => toggle(true)}>Restore DRV-012</Button>
    </div>
    {message && <p role="status" className="mt-1">{message}</p>}
  </section>;
}

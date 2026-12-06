"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, ClipboardCheck } from "lucide-react";
import { buildResolutionPlan, incidentCategories, manualReviewSteps, resolutionProgress, type RecoveryCapability } from "@/lib/resolution-plan";
import { ContextHelp } from "./context-help";
import { Badge, Button } from "./ui";
import type { IncidentAnalysis } from "@/lib/incident-analysis";
import type { DetailedRecovery } from "@/lib/detailed-recovery";
import { PlanLifecycle } from "./recovery-lifecycle";

export type PlanIncident = Omit<Parameters<typeof buildResolutionPlan>[0], "evidences"> & {
  incidentNumber: string;
  id: string;
  status: string;
  slaRisk: string;
  slaHours: number | null;
  actions: Array<Parameters<typeof resolutionProgress>[1][number] & { createdAt?: string }>;
  communications: { message: string; approvalState: string; deliveryState: string; communication?: unknown }[];
  evidences?: { id: string; note: string | null; fileName: string; mimeType: string }[];
  analysis?: IncidentAnalysis;
};

export type FleetView = {
  requiredKg: number;
  zone: string | null;
  shipments: { id: string; trackingId: string; weightKg: number; route: string; driverId: string | null; estimatedArrival: string | null }[];
  drivers: { id: string; name: string; registration: string; remainingKg: number; eligible: boolean }[];
  routes: { id: string; name: string; etaHours: number }[];
  capabilities: RecoveryCapability[];
  source: { event: string; facility: string; reason: string; eventAt: string; retrievedFrom: string } | null;
};

export function FleetSummary({ fleet }: { fleet: FleetView }) {
  return <div className="space-y-2 text-sm">
    <p className="font-semibold">{fleet.shipments.length} affected demo shipments · {fleet.requiredKg} kg {fleet.zone ? `· ${fleet.zone}` : ""}</p>
    {fleet.shipments.length ? <ul className="list-disc pl-5">{fleet.shipments.map((shipment) => <li key={shipment.id}>{shipment.trackingId} · {shipment.weightKg} kg · {shipment.route}{shipment.driverId ? ` · ${shipment.driverId}` : ""}{shipment.estimatedArrival ? ` · ETA ${new Date(shipment.estimatedArrival).toLocaleString("en-MY", { timeZone: "Asia/Kuala_Lumpur" })}` : ""}</li>)}</ul> : <p>There are no matching SwiftTrack fleet records for this case.</p>}
    {fleet.shipments.length > 0 && <ul className="list-disc pl-5">{fleet.drivers.map((driver) => <li key={driver.id}>{driver.name} · {driver.registration} · {driver.remainingKg} kg free · {driver.eligible ? "Eligible" : "Unavailable or incompatible"}</li>)}</ul>}
  </div>;
}

export function ResolutionPlan({ incident, busy, onAction, detailed }: {
  incident: PlanIncident;
  busy: boolean;
  onAction: (action: string, value: string, requireApproval?: boolean) => Promise<unknown>;
  detailed?: DetailedRecovery;
}) {
  const plan = incident.analysis?.plan ?? buildResolutionPlan(incident);
  const { approved, completed, next } = resolutionProgress(plan, incident.actions);
  const [stepNotes, setStepNotes] = useState<Record<string, string>>({});
  const [category, setCategory] = useState("");
  const [fleetAttempt, setFleetAttempt] = useState(0);
  const [fleetQuery, setFleetQuery] = useState<{ revision: string; fleet?: FleetView; error?: string }>();
  const draft = incident.communications[0];
  const closed = incident.status === "RESOLVED";
  const systems = [...new Set(plan.steps.flatMap((step) => step.systems || []))];
  const hasFleetSteps = plan.steps.some((step) => step.capability);
  const revision = `${incident.id}:${incident.actions.length}:${fleetAttempt}`;
  useEffect(() => {
    if (!hasFleetSteps) return;
    const controller = new AbortController();
    fetch(`/api/fleet?case=${encodeURIComponent(incident.id)}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Fleet information is unavailable.");
        const fleet: FleetView = await response.json();
        if (!controller.signal.aborted) setFleetQuery({ revision, fleet });
      })
      .catch(() => { if (!controller.signal.aborted) setFleetQuery({ revision, error: "Fleet information is unavailable. Try again to check current capability." }); });
    return () => controller.abort();
  }, [hasFleetSteps, incident.id, revision]);
  const currentFleet = fleetQuery?.revision === revision ? fleetQuery : undefined;
  const fleet = currentFleet?.fleet;
  const unavailable = next?.capability && fleet && !fleet.capabilities.includes(next.capability);
  const selection = detailed?.feasibility.selection;
  // Verification steps may be recorded before approval while the evidence needs reverification.
  const reverify = !approved && detailed?.feasibility.state === "REQUIRES_REVERIFICATION";

  return (
    <section aria-label="Condition-based resolution plan" className="space-y-4 rounded-2xl border border-slate-200 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1"><h4 data-tour="logistics-actions" className="flex items-center gap-2 font-black"><ClipboardCheck aria-hidden="true" className="h-4 w-4 text-brand-600" /> Approval &amp; execution</h4><ContextHelp term="demo" /></div>
        <Badge tone={plan.checks.length ? "red" : approved ? "green" : "orange"}>
          {plan.checks.length ? "Requires review" : approved ? "Staff approved" : detailed?.lifecycle.accepted ? "Accepted · awaiting approval" : "Awaiting acceptance"}
        </Badge>
      </div>
      <div className="rounded-xl bg-slate-50 p-3 text-sm">
        <p className="font-semibold">{plan.title}</p>
        {selection?.driverId && !completed.has("REASSIGN_DRIVER") && !completed.has("ALLOCATE_CAPACITY") && <p>Driver target: {selection.driverId}{selection.vehicleId ? ` · ${selection.vehicleId}` : ""}</p>}
        {selection?.routeId && !completed.has("REROUTE") && <p>Route target: {selection.routeId}</p>}
        <p className="mt-1">{next ? `Next execution step: ${next.label}` : closed ? "Closure recorded." : "Review the recorded outcomes and follow-up below."}</p>
      </div>
      {plan.checks.length > 0 && <ul className="list-disc space-y-1 rounded-xl bg-red-50 py-3 pl-8 pr-3 text-sm text-red-800">{plan.checks.map((check) => <li key={check}>{check}</li>)}</ul>}
      {systems.length > 0 && <details className="text-sm"><summary className="cursor-pointer font-semibold">Required integrations</summary><div className="my-2 flex flex-wrap gap-1">{systems.map((system) => <Badge key={system} tone="blue">{system}</Badge>)}</div>Demo adapters and operator-recorded evidence.</details>}
      {hasFleetSteps && !fleet && <div role={currentFleet?.error ? "alert" : "status"} className="decision-warning">
        <p>{currentFleet?.error || "Checking current fleet and provider capability…"}</p>
        {currentFleet?.error && <Button className="mt-2" variant="secondary" onClick={() => setFleetAttempt((attempt) => attempt + 1)}>Retry fleet evidence</Button>}
      </div>}
      {unavailable && !closed && detailed?.feasibility.state !== "REVALIDATION_REQUIRED" && <div className="rounded-xl bg-orange-50 p-3 text-sm"><p className="font-semibold">No supported option for {next?.label.toLowerCase()}.</p><Button className="mt-2" variant="secondary" disabled={busy || incident.status === "ESCALATED"} onClick={() => onAction("ESCALATE", "No compatible option in the verified demo dataset. Dispatcher review requested.", true)}>Escalate to dispatcher</Button></div>}
      {(approved || plan.checks.length > 0 || reverify) && <ol className="space-y-2">{plan.steps.map((step) => {
        const done = completed.has(step.id);
        const safeManual = plan.checks.length > 0 && manualReviewSteps.has(step.id) || reverify && step.phase === "verify";
        const available = !step.capability || fleet?.capabilities.includes(step.capability);
        const enabled = !closed && !!available && (safeManual || approved && (!done || step.mode === "source") && (step.optional ? !step.after || completed.has(step.after) : next?.id === step.id));
        if (!enabled && !done) return null;
        const approvedTarget = ["REASSIGN_DRIVER", "ALLOCATE_CAPACITY"].includes(step.id) ? selection?.driverId ?? undefined
          : step.id === "REROUTE" ? selection?.routeId ?? undefined : step.id === "SPLIT_LOAD" ? detailed?.candidates.partial[0]?.driverId : undefined;
        const fixedTarget = approvedTarget ? approvedTarget : step.id === "PRIORITISE_HUB_QUEUE" ? detailed?.recommended.hubQueue?.destinationQueue
          : step.id === "RECORD_SLA_ESCALATION" ? detailed?.recommended.service?.policyId
            : step.id !== "REQUEST_CORRECTION" ? detailed?.candidates.providerOptions.find(({ capability }) => capability === step.capability)?.id : undefined;
        const recommendedTarget = step.id === "REASSIGN_DRIVER" ? fleet?.drivers.find(({ id, eligible }) => eligible && id === detailed?.recommended.replacement?.id)?.id
          : step.id === "REROUTE" ? fleet?.routes.find(({ id }) => id === detailed?.recommended.route?.id)?.id : undefined;
        const transfer = detailed?.feasibility.transfer;
        const value = stepNotes[step.id] ?? (step.mode === "draft" ? draft?.message ?? "" : step.id === "PREPARE_TRANSFER" && transfer ? `Transfer at ${transfer.name}, ${transfer.transferBay}.` : fixedTarget || recommendedTarget || "");
        const applicableTarget = approvedTarget ? true : step.id === "REASSIGN_DRIVER" ? fleet?.drivers.some(({ id, eligible }) => eligible && id === value)
          : step.id === "REROUTE" ? fleet?.routes.some(({ id }) => id === value) : true;
        const demoValue = step.id === "UPDATE_ETA" ? "RECALCULATE" : step.mode === "source" ? "REFRESH" : value;
        const recorded = done ? incident.actions.find(({ actionType }) => actionType === step.id) : undefined;
        const failed = !done && incident.actions.find(({ actionType }) => actionType === `${step.id}_FAILED`);
        return <li key={step.id} className="rounded-xl border border-slate-200 p-3">
          <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
            {done && <CheckCircle2 aria-label="Recorded" className="h-4 w-4 text-emerald-700" />}
            {step.label}
            {step.optional && <Badge>Optional</Badge>}
            {step.mode === "demo" && <Badge tone="orange">Demo</Badge>}
            {step.mode === "draft" && <Badge>Draft only</Badge>}
            {done && <Badge tone="green">Confirmed</Badge>}
            {failed && <Badge tone="red">Failed</Badge>}
          </div>
          {recorded && <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-600">{recorded.details}</p>}
          {failed && <p className="mt-1 text-sm text-red-800">{failed.details}</p>}
          {step.mode === "draft" && <p className="mt-1 text-sm text-slate-600">Gmail and WhatsApp disconnected · {draft?.approvalState === "APPROVED" ? "Approved draft" : "Pending draft"} · unsent</p>}
          {enabled && <div className="mt-3">
            {(step.id === "REASSIGN_DRIVER" || step.id === "REROUTE") && !approvedTarget ? <>
              <p className="mb-2 text-sm"><b>Affected demo shipments:</b> {fleet?.shipments.map(({ trackingId }) => trackingId).join(", ")} · {fleet?.requiredKg} kg</p>
              <label className="label" htmlFor={`step-${step.id}`}>{step.id === "REASSIGN_DRIVER" ? "Eligible driver" : "Compatible route"}</label>
              <select id={`step-${step.id}`} className="field" value={value} onChange={(event) => setStepNotes((notes) => ({ ...notes, [step.id]: event.target.value }))}>
                <option value="">Choose a demo option</option>
                {step.id === "REASSIGN_DRIVER" ? fleet?.drivers.filter(({ eligible }) => eligible).map((driver) => <option key={driver.id} value={driver.id}>{driver.name} · {driver.remainingKg} kg free</option>) : fleet?.routes.map((route) => <option key={route.id} value={route.id}>{route.name} · {route.etaHours} hours</option>)}
              </select>
            </> : fixedTarget ? <p className="text-sm">{approvedTarget ? "Approved target" : "Authorised target"}: <b>{fixedTarget}</b>. The server re-checks this exact target before execution and blocks it if it is no longer eligible.</p>
              : step.id === "UPDATE_ETA" || step.mode === "source" ? <p className="text-sm">{step.mode === "source" ? "Read the synthetic source and record its result." : "Calculate a demo ETA from the saved route durations."}</p> : <>
              <label className="label" htmlFor={`step-${step.id}`}>{step.mode === "draft" ? "Customer draft" : "Finding or decision"}</label>
              <textarea id={`step-${step.id}`} className="field min-h-20" maxLength={4000} value={value} placeholder="Record the verified details and evidence source." onChange={(event) => setStepNotes((notes) => ({ ...notes, [step.id]: event.target.value }))} />
              {step.mode === "draft" && <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button variant="secondary" disabled={busy} onClick={() => { setStepNotes(({ [step.id]: discarded, ...rest }) => { void discarded; return rest; }); return onAction("GENERATE_DRAFT", "Generate from case evidence"); }}>Generate reply</Button>
                <Button variant="secondary" disabled={busy || !value.trim()} onClick={() => onAction("DRAFT_MESSAGE", value)}>Save draft</Button>
                {value && <a className="px-2 py-2 text-sm font-semibold underline" download={`${incident.incidentNumber}-draft.txt`} href={`data:text/plain;charset=utf-8,${encodeURIComponent(value)}`}>Export draft</a>}
              </div>}
            </>}
            <Button className="mt-2" variant="secondary" disabled={busy || !demoValue.trim() || !applicableTarget} onClick={() => onAction(step.id, demoValue, true)}>
              {step.mode === "draft" ? "Approve draft" : step.mode === "demo" ? "Approve demo action" : "Record step"}
            </Button>
          </div>}
        </li>;
      })}</ol>}
      {detailed ? <PlanLifecycle plan={detailed} busy={busy || (hasFleetSteps && !fleet)} onAction={onAction} closed={closed} />
        : !closed && !plan.checks.length && <p role="status" className="text-sm">Loading the plan decision controls…</p>}
      {!closed && <details className="text-sm">
        <summary className="cursor-pointer font-semibold">Correct incident category</summary>
        <p className="my-2 text-slate-600">Changing the category rebuilds the plan and requires a new approval. Earlier decisions stay in the audit trail.</p>
        <label className="label" htmlFor="correct-category">Corrected category</label>
        <select id="correct-category" className="field" value={category} onChange={(event) => setCategory(event.target.value)}>
          <option value="">Choose a category</option>
          {incidentCategories.filter((option) => option !== "Other" && option !== incident.category).map((option) => <option key={option}>{option}</option>)}
        </select>
        <Button className="mt-2" variant="secondary" disabled={busy || !category} onClick={() => onAction("RECLASSIFY", category, true)}>Save category</Button>
      </details>}
    </section>
  );
}

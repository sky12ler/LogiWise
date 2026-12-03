"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, ClipboardCheck } from "lucide-react";
import { buildResolutionPlan, incidentCategories, resolutionProgress } from "@/lib/resolution-plan";
import { Badge, Button } from "./ui";

export type PlanIncident = Parameters<typeof buildResolutionPlan>[0] & {
  incidentNumber: string;
  id: string;
  status: string;
  slaRisk: string;
  slaHours: number | null;
  actions: Array<Parameters<typeof resolutionProgress>[1][number] & { createdAt?: string }>;
  communications: { message: string; approvalState: string; deliveryState: string }[];
  evidences?: { id: string; note: string | null }[];
};

export type FleetView = {
  requiredKg: number;
  zone: string | null;
  shipments: { id: string; trackingId: string; weightKg: number; route: string; driverId: string | null; estimatedArrival: string | null }[];
  drivers: { id: string; name: string; registration: string; remainingKg: number; eligible: boolean }[];
  routes: { id: string; name: string; etaHours: number }[];
};

export function FleetSummary({ fleet }: { fleet: FleetView }) {
  return <div className="space-y-2 text-sm">
    <p className="font-semibold">{fleet.shipments.length} affected demo shipments · {fleet.requiredKg} kg {fleet.zone ? `· ${fleet.zone}` : ""}</p>
    {fleet.shipments.length ? <ul className="list-disc pl-5">{fleet.shipments.map((shipment) => <li key={shipment.id}>{shipment.trackingId} · {shipment.weightKg} kg · {shipment.route}{shipment.driverId ? ` · ${shipment.driverId}` : ""}{shipment.estimatedArrival ? ` · ETA ${new Date(shipment.estimatedArrival).toLocaleString("en-MY", { timeZone: "Asia/Kuala_Lumpur" })}` : ""}</li>)}</ul> : <p>There are no matching SwiftTrack fleet records for this case.</p>}
    {fleet.shipments.length > 0 && <ul className="list-disc pl-5">{fleet.drivers.map((driver) => <li key={driver.id}>{driver.name} · {driver.registration} · {driver.remainingKg} kg free · {driver.eligible ? "Eligible" : "Unavailable or incompatible"}</li>)}</ul>}
  </div>;
}

export function ResolutionPlan({ incident, busy, onAction }: {
  incident: PlanIncident;
  busy: boolean;
  onAction: (action: string, value: string, requireApproval?: boolean) => Promise<void>;
}) {
  const plan = buildResolutionPlan(incident);
  const { approved, completed, next } = resolutionProgress(plan, incident.actions);
  const [reviewNote, setReviewNote] = useState("");
  const [stepNotes, setStepNotes] = useState<Record<string, string>>({});
  const [category, setCategory] = useState("");
  const [fleetQuery, setFleetQuery] = useState<{ fleet?: FleetView; error?: string }>({});
  const draft = incident.communications[0];
  const closed = incident.status === "RESOLVED";
  const systems = [...new Set(plan.steps.flatMap((step) => step.systems || []))];
  const hasFleetSteps = plan.steps.some((step) => step.mode === "demo");
  const revision = incident.actions.length;
  useEffect(() => {
    if (!hasFleetSteps) return;
    const controller = new AbortController();
    fetch(`/api/fleet?case=${encodeURIComponent(incident.id)}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Fleet information is unavailable.");
        setFleetQuery({ fleet: await response.json() });
      })
      .catch(() => { if (!controller.signal.aborted) setFleetQuery({ error: "Fleet information is unavailable. Reload the case before trying again." }); });
    return () => controller.abort();
  }, [hasFleetSteps, incident.id, revision]);
  const fleet = fleetQuery.fleet;

  return (
    <section aria-label="Condition-based resolution plan" className="space-y-4 rounded-2xl border border-slate-200 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="flex items-center gap-2 font-black"><ClipboardCheck className="h-4 w-4 text-brand-600" /> Resolution plan</h4>
        <Badge tone={plan.checks.length ? "red" : approved ? "green" : "orange"}>
          {plan.checks.length ? "Requires review" : approved ? "Staff approved" : "Awaiting approval"}
        </Badge>
      </div>
      <div className="rounded-xl bg-slate-50 p-3 text-sm">
        <p className="text-xs font-bold uppercase tracking-wide text-slate-600">Recommended path</p>
        <p className="font-bold">{plan.title}</p>
        <p className="mt-2 text-slate-700">SLA impact: {incident.slaRisk === "UNKNOWN" ? "SLA not supplied" : `${incident.slaRisk === "AT_RISK" ? "At risk" : "On track"} · ${incident.slaHours} hours reported`}</p>
      </div>
      {plan.checks.length > 0 && <ul className="list-disc space-y-1 rounded-xl bg-red-50 py-3 pl-8 pr-3 text-sm text-red-800">{plan.checks.map((check) => <li key={check}>{check}</li>)}</ul>}
      {systems.length > 0 && <div><p className="mb-1 text-sm font-bold">Required integrations</p><div className="flex flex-wrap gap-1">{systems.map((system) => <Badge key={system} tone="blue">{system}</Badge>)}</div><p className="mt-2 text-sm text-slate-600">Record verified findings manually. Fleet actions use SwiftTrack’s simulated records.</p></div>}
      {hasFleetSteps && <div className="rounded-xl bg-blue-50 p-3">{fleet ? <FleetSummary fleet={fleet} /> : <p className="text-sm">{fleetQuery.error || "Loading SwiftTrack demo fleet…"}</p>}</div>}
      {plan.steps.length > 0 && <ol className="space-y-2">{plan.steps.map((step) => {
        const done = completed.has(step.id);
        const enabled = approved && !closed && !done && (step.optional ? !step.after || completed.has(step.after) : next?.id === step.id);
        const value = stepNotes[step.id] ?? (step.mode === "draft" ? draft?.message ?? "" : "");
        const demoValue = step.id === "UPDATE_ETA" ? "RECALCULATE" : value;
        const recorded = done ? incident.actions.find(({ actionType }) => actionType === step.id) : undefined;
        return <li key={step.id} className="rounded-xl border border-slate-200 p-3">
          <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
            {done && <CheckCircle2 aria-label="Recorded" className="h-4 w-4 text-emerald-700" />}
            {step.label}
            {step.optional && <Badge>Optional</Badge>}
            {step.mode === "demo" && <Badge tone="orange">Demo</Badge>}
            {step.mode === "draft" && <Badge>Draft only</Badge>}
          </div>
          {recorded && <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-600">{recorded.details}</p>}
          {step.mode === "draft" && <p className="mt-1 text-sm text-slate-600">Gmail and WhatsApp disconnected · {draft?.approvalState === "APPROVED" ? "Approved draft" : "Pending draft"} · unsent</p>}
          {enabled && <div className="mt-3">
            {step.id === "REASSIGN_DRIVER" || step.id === "REROUTE" ? <>
              <label className="label" htmlFor={`step-${step.id}`}>{step.id === "REASSIGN_DRIVER" ? "Eligible driver" : "Compatible route"}</label>
              <select id={`step-${step.id}`} className="field" value={value} onChange={(event) => setStepNotes((notes) => ({ ...notes, [step.id]: event.target.value }))}>
                <option value="">Choose a demo option</option>
                {step.id === "REASSIGN_DRIVER" ? fleet?.drivers.filter(({ eligible }) => eligible).map((driver) => <option key={driver.id} value={driver.id}>{driver.name} · {driver.remainingKg} kg free</option>) : fleet?.routes.map((route) => <option key={route.id} value={route.id}>{route.name} · {route.etaHours} hours</option>)}
              </select>
            </> : step.id === "UPDATE_ETA" ? <p className="text-sm">Calculate the new demo ETA from the saved route durations.</p> : <>
              <label className="label" htmlFor={`step-${step.id}`}>{step.mode === "draft" ? "Customer draft" : "Finding or decision"}</label>
              <textarea id={`step-${step.id}`} className="field min-h-20" maxLength={4000} value={value} placeholder="Record the verified details and evidence source." onChange={(event) => setStepNotes((notes) => ({ ...notes, [step.id]: event.target.value }))} />
              {step.mode === "draft" && <Button className="mt-2 mr-2" variant="secondary" disabled={busy || !value.trim()} onClick={() => onAction("DRAFT_MESSAGE", value)}>Save draft</Button>}
            </>}
            <Button className="mt-2" variant="secondary" disabled={busy || !demoValue.trim() || (step.mode === "demo" && !fleet?.shipments.length)} onClick={() => onAction(step.id, demoValue, true)}>
              {step.mode === "draft" ? "Approve draft" : step.mode === "demo" ? "Approve demo action" : "Record step"}
            </Button>
          </div>}
        </li>;
      })}</ol>}
      {!closed && !approved && !plan.checks.length && <div>
        <label className="label" htmlFor="plan-review-note">Approval note (optional)</label>
        <textarea id="plan-review-note" className="field" maxLength={4000} value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} />
        <Button className="mt-2" disabled={busy} onClick={() => onAction("APPROVE_PLAN", reviewNote.trim() || "Reviewed the case and approved the resolution path.", true)}>Approve plan</Button>
      </div>}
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

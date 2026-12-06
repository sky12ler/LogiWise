"use client";

import { useEffect, useState } from "react";
import type { DetailedRecovery } from "@/lib/detailed-recovery";
import { formatDate } from "@/lib/utils";
import { ContextHelp } from "./context-help";
import { Badge, Button } from "./ui";

export function useRecoveryDetails(id: string, updatedAt: string) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ revision: string; plan?: DetailedRecovery; error?: string }>();
  const revision = `${id}:${updatedAt}:${attempt}`;
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/incidents/${encodeURIComponent(id)}/plan`, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error();
        const plan: DetailedRecovery = await response.json();
        if (!controller.signal.aborted) setResult({ revision, plan });
      } catch {
        if (!controller.signal.aborted) setResult({ revision, error: "Operational evidence could not be loaded." });
      }
    }
    void load();
    return () => controller.abort();
  }, [id, revision]);
  return { ...(result?.revision === revision ? result : undefined), retry: () => setAttempt((current) => current + 1) };
}

const unique = (items: string[]) => [...new Set(items)];

export function RecoveryDetails({ plan, error, retry, stage, strategy, advance, busy, conditionalSteps, featureId }:  {
  plan?: DetailedRecovery; error?: string; retry: () => void; stage: number; strategy: string; advance?: () => void; busy: boolean; conditionalSteps: string[]; featureId?: string;
}) {
  if (!plan) return <div role={error ? "alert" : "status"} className="decision-warning">
    <p>{error ? `${error} Resource eligibility is unknown.` : "Loading recovery plan and operational evidence…"}</p>
    {error && <Button className="mt-2" variant="secondary" data-tour="logistics-retry" onClick={retry}>Retry operational evidence</Button>}
  </div>;
  const { recommended, verifiedSituation, candidates, monitoring, identification, impact, rootCause } = plan;
  const { replacement, route, transferPoint, hubQueue, investigation, service } = recommended;
  const completedDriver = plan.execution.find(({ id, state }) => id === "REASSIGN_DRIVER" && state === "Confirmed");
  const completedRoute = plan.execution.find(({ id, state }) => id === "REROUTE" && state === "Confirmed");
  const driverRequired = plan.execution.some(({ id }) => id === "REASSIGN_DRIVER");
  const routeRequired = plan.execution.some(({ id }) => id === "REROUTE");
  const canCheckFleet = candidates.loadKg !== null && Boolean(transferPoint?.fresh);
  const driverBlockers = driverRequired && !replacement && !completedDriver ? unique(candidates.drivers.flatMap(({ exclusions }) => exclusions)) : [];
  const routeBlockers = routeRequired && !route && !completedRoute ? unique(candidates.routes.flatMap(({ exclusions }) => exclusions)) : [];
  const blockers = unique([...driverBlockers, ...routeBlockers]);
  const outstanding = unique([...recommended.preconditions, ...verifiedSituation.missing]);
  const source = verifiedSituation.sourceEvidence;
  const displayCandidates = Boolean(candidates.drivers.length && driverRequired || candidates.routes.length && routeRequired || transferPoint);
  const focusedComparison = featureId && ["vehicle-breakdown", "driver-reassignment", "rerouting", "capacity-shortage", "no-feasible-recovery"].includes(featureId);
  const CandidateSection = focusedComparison ? "section" : "details";
  return <section className="space-y-4 text-sm" aria-label="Detailed Recovery Plan">
    <header className="space-y-2 rounded-xl border border-orange-200 bg-orange-50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center"><h4 id="logistics-plan" tabIndex={-1} data-tour="logistics-plan" className="decision-anchor text-lg font-black">AI Recommended Recovery Plan</h4><ContextHelp term="recovery" /></div><Badge tone="orange">Synthetic operational data</Badge>
      </div>
      <p className="font-bold">{strategy}</p>
      <p>{completedRoute?.result || completedDriver?.result || recommended.summary}</p>
      <p><b>Owner:</b> {recommended.owner}</p>
      {(driverRequired || routeRequired) && identification.originalAssignments.length > 0 && <ul className="space-y-1">
        {identification.originalAssignments.map(({ trackingId, driverId, vehicleId, routeId }) => <li key={trackingId} className="break-words">
          <b>{trackingId}</b> · driver {driverId || "unverified"} · vehicle {vehicleId || "unverified"} · route {routeId || "unverified"}
        </li>)}
      </ul>}
      {impact.deadline && <p><b>Demo commitment:</b> {formatDate(impact.deadline)} · {impact.minutesRemaining != null && impact.minutesRemaining < 0 ? `${-impact.minutesRemaining} minutes past deadline` : `${impact.minutesRemaining} minutes remaining`}</p>}
      {advance && <div className="decision-cta"><Button data-tour="logistics-actions" disabled={busy} onClick={advance}>Review &amp; Approve Recovery</Button></div>}
    </header>
    {(driverRequired || routeRequired || hubQueue || investigation || service || candidates.providerOptions.length > 0 || rootCause.evidenceToCheck.length > 0) &&
      <section className="space-y-2" aria-label="Resources and verified operational evidence">
        {driverRequired && <article className="rounded-xl border p-3">
          <div className="flex flex-wrap items-center"><h5 id="logistics-driver" tabIndex={-1} data-tour="logistics-resources" className="decision-anchor font-black">Replacement driver and vehicle</h5><ContextHelp term="driver" /></div>
          {completedDriver && <Badge tone="green">Mock assignment recorded</Badge>}
          {replacement && !completedDriver ? <>
            <p className="mt-1 font-semibold">{replacement.name} · {replacement.id} · {replacement.vehicleId} ({replacement.registration})</p>
            <p>{replacement.remainingKg} kg available for the {candidates.loadKg ?? "unverified"} kg load · driver and vehicle available</p>
            <p>Duty check passed · {replacement.dutyMinutes} min remaining · {replacement.qualification}</p>
            {transferPoint && <p>Transfer at {transferPoint.name}, {transferPoint.transferBay} · {replacement.transferTravelMinutes} min to transfer</p>}
            <p className="mt-1">Eligible for the full load. Selected for the shortest verified transfer time among eligible drivers.</p>
          </> : !completedDriver && <p className="mt-1 font-semibold">{canCheckFleet ? "No eligible full-load replacement in the available candidate set." : "Replacement availability unverified. Affected load or fresh transfer evidence is missing."}</p>}
          {!replacement && !completedDriver && candidates.loadKg !== null && <p className="mt-1">{candidates.loadKg} kg require a supported allocation.{!candidates.partial.length && identification.shipmentIds.length > 0 ? ` Coverage unconfirmed for ${identification.shipmentIds.join(", ")}.` : ""}</p>}
          {!completedDriver && candidates.partial.map((candidate) => <p className="mt-2" key={candidate.driverId}><b>Partial option for dispatcher review:</b> {candidate.driverId} / {candidate.vehicleId} can cover {candidate.covered.join(", ")}. Escalate uncovered shipments {candidate.uncovered.join(", ")}.</p>)}
        </article>}
        {routeRequired && <article className="rounded-xl border p-3">
          <h5 id="logistics-route" tabIndex={-1} data-tour={driverRequired ? undefined : "logistics-resources"} className="decision-anchor font-black">Route and delivery impact</h5>
          {candidates.currentRoutes.map(({ id, details }) => <p className="mt-1" key={id}><b>Current {id}</b>{details ? ` · ${details.distanceKm} km · ${details.minutes} min · ${details.stops.join(" → ")}` : " · stop sequence and route measures not supplied"}</p>)}
          {completedRoute && <Badge tone="green">Mock route change recorded</Badge>}
          {route?.spec && !completedRoute ? <>
            <p className="mt-2"><b>Proposed {route.id}</b> · {route.name} · {route.spec.distanceKm} km · {route.spec.minutes} min · {route.spec.stops.join(" → ")}</p>
            <p>{route.spec.road} · limit {route.spec.maxPayloadKg} kg load and {route.spec.maxVehicleCapacityKg} kg rated vehicle. Shortest verified feasible route in the candidate set.</p>
            {recommended.estimatedBenefitMinutes !== null && <p>Modelled time saving versus longest affected current route: {recommended.estimatedBenefitMinutes} min.</p>}
            <ul className="mt-1 space-y-1">{candidates.shipmentImpact.map((shipment) => <li className="break-words" key={shipment.trackingId}>{shipment.trackingId} · estimated arrival {formatDate(shipment.proposedZoneArrival)} ({shipment.differenceMinutes > 0 ? "+" : ""}{shipment.differenceMinutes} min)</li>)}</ul>
          </> : !completedRoute && <p className="mt-1 font-semibold">{canCheckFleet ? "No feasible replacement route in the available candidate set." : "Proposed route unavailable pending verified load, dispatch or routing evidence."}</p>}
        </article>}
        {investigation && <article className="rounded-xl border p-3"><h5 className="font-black">Parcel investigation</h5>
          <p>{investigation.hub.name} ({investigation.hub.id}) · {investigation.hub.team}</p>
          <p>{investigation.investigator} · {investigation.task}</p><p>Next expected scan: {investigation.expectedNext}. {monitoring.escalation}</p>
        </article>}
        {hubQueue && <article className="rounded-xl border p-3"><h5 id="logistics-hub" tabIndex={-1} data-tour={driverRequired || routeRequired ? undefined : "logistics-resources"} className="decision-anchor font-black">Hub processing capacity</h5>
          <p>{hubQueue.hub.name} ({hubQueue.hub.id}) · {hubQueue.backlog} queued · {hubQueue.priorityCount} priority · {hubQueue.availableSlots} reserve slots</p>
          <p>{hubQueue.queueId} to {hubQueue.destinationQueue} · {hubQueue.supervisor}. {hubQueue.policy}</p>
        </article>}
        {service && <article className="rounded-xl border p-3"><h5 className="font-black">Service commitment policy</h5><p>{service.policyId} · {service.rule} {service.response}</p></article>}
        {(source || rootCause.evidenceToCheck.length > 0 || candidates.providerOptions.length > 0) && <article className="rounded-xl border p-3">
          <h5 className="font-black">Source evidence and required checks</h5>
          <p>{source ? `${source.event} · ${source.facility} · ${formatDate(source.eventAt)}` : "No matching tracking-source record was supplied."}</p>
          <p>Reported cause: {rootCause.documentedSourceReason || rootCause.status}</p>
          {rootCause.evidenceToCheck.length > 0 && <ul className="mt-1 list-disc pl-5">{rootCause.evidenceToCheck.map((entry) => <li key={entry}>{entry}</li>)}</ul>}
          {candidates.providerOptions.map((option) => <p className="mt-1" key={option.id}><b>{option.id}:</b> {option.detail}</p>)}
        </article>}
      </section>}
    <section className="rounded-xl border border-blue-100 bg-blue-50 p-3" aria-label="Feasibility summary">
      <h5 id="logistics-feasibility" tabIndex={-1} data-tour="logistics-feasibility" className="decision-anchor font-black">Feasibility summary</h5>
      <ul className="mt-1 space-y-1">
        <li><b>Checks passed:</b> {replacement || route ? [replacement && "driver and vehicle eligibility", route && "route eligibility"].filter(Boolean).join(" · ") : source ? "Matching synthetic tracking evidence" : "No passed operational check documented"}</li>
        <li><b>Checks failed:</b> {blockers.length ? blockers.join(" ") : recommended.noFeasible ? "No full recovery candidate available." : "No failed eligibility check in the configured results."}</li>
        <li><b>Outstanding verification:</b> {outstanding.length ? outstanding.join(" ") : "Revalidate the selected action before execution."}</li>
        <li><b>Approval:</b> Recorded human approval is required for protected steps.</li>
      </ul>
    </section>
    <section aria-label="Recovery action sequence">
      <h5 className="font-black">Recovery action sequence</h5>
      <ol className="mt-2 divide-y rounded-xl border border-slate-200 bg-surface">
        {plan.execution.map((step) => <li key={step.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 p-3">
          <span aria-hidden="true" className="grid h-7 w-7 place-items-center rounded-full bg-blue-50 font-black">{step.number}</span>
          <div className="space-y-1 break-words">
            <div className="flex flex-wrap items-center gap-2"><b>{step.label}</b><Badge tone={step.state === "Confirmed" ? "green" : step.state === "Failed" ? "red" : "slate"}>{step.state}</Badge>{step.optional && <Badge>Conditional</Badge>}</div>
            <p>{step.owner}{step.targets.length > 0 && ` · ${step.targets.join(", ")}`}</p>
            <p>{step.verification} {step.approval}.</p><p>{step.result || step.expected}</p>
            {stage === 3 && <p className="text-slate-600">{step.executor} · {step.fallback}</p>}
          </div>
        </li>)}
      </ol>
      {conditionalSteps.length > 0 && <div className="mt-2 rounded-xl bg-slate-50 p-3">
        <p className="font-semibold">Proposed sequence after evidence review</p>
        <ol className="mt-1 list-decimal pl-5">{conditionalSteps.map((step) => <li key={step}>{step}</li>)}</ol>
      </div>}
    </section>
    <section className="rounded-xl border p-3">
      <h5 className="font-black">Monitoring and closure</h5>
      <p>Next trigger: {monitoring.trigger}</p><p>{monitoring.escalation}</p><p>{monitoring.closure}</p>
      {monitoring.latestOutcome && <p className="break-words"><b>Latest case record:</b> {monitoring.latestOutcome.replace(/^v\d+:[^\n]+\n/, "")}</p>}
    </section>
    {displayCandidates &&
      <CandidateSection className="rounded-xl border p-3">{focusedComparison ? <h5 className="font-black">Full resource comparison and source records</h5> : <summary className="cursor-pointer font-semibold">Full resource comparison and source records</summary>}
        <div className="mt-2 space-y-2">
          {driverRequired && candidates.drivers.map((driver) => <p key={driver.id}><b>{driver.id} · {driver.name} · {driver.vehicleId}</b> · {driver.remainingKg} kg · {driver.dutyMinutes ?? "Unverified"} duty minutes. {driver.eligible ? "Eligible." : driver.exclusions.join(" ")}</p>)}
          {routeRequired && candidates.routes.map((option) => <p key={option.id}><b>{option.id} · {option.name}</b>{option.spec && ` · ${option.spec.distanceKm} km · ${option.spec.minutes} min · ${option.spec.stops.join(" → ")}`}. {option.eligible ? "Verified feasible." : option.exclusions.join(" ")}{option.spec?.costSen == null && " Route cost unavailable."}</p>)}
          {transferPoint && <p>{transferPoint.name} · {transferPoint.latitude}, {transferPoint.longitude} · {formatDate(transferPoint.observedAt)} · {transferPoint.fresh ? "Current mock evidence" : "Stale evidence"}</p>}
        </div>
      </CandidateSection>}
  </section>;
}

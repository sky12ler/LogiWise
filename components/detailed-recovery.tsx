"use client";

import { useEffect, useState } from "react";
import type { DetailedRecovery } from "@/lib/detailed-recovery";
import { formatDate } from "@/lib/utils";
import { Badge } from "./ui";

export function useRecoveryDetails(id: string, updatedAt: string) {
  const [result, setResult] = useState<{ plan?: DetailedRecovery; error?: string }>();
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/incidents/${encodeURIComponent(id)}/plan`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        setResult({ plan: await response.json() });
      })
      .catch(() => { if (!controller.signal.aborted) setResult({ error: "Operational evidence is unavailable. Reopen the case to refresh it." }); });
    return () => controller.abort();
  }, [id, updatedAt]);
  return result;
}

export function RecoveryDetails({ plan, error }: { plan?: DetailedRecovery; error?: string }) {
  if (!plan) return <p role={error ? "alert" : "status"} className="rounded-xl bg-slate-50 p-3 text-sm">{error || "Retrieving operational evidence…"}</p>;
  const { recommended, verifiedSituation, candidates, monitoring, identification, impact, rootCause } = plan;
  return <section className="space-y-2 rounded-xl border border-orange-200 bg-orange-50/60 p-4 text-sm" aria-label="Detailed Recovery Plan">
    <header className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-black">Detailed Recovery Plan</h4><Badge tone={recommended.noFeasible ? "red" : "orange"}>Synthetic operational data</Badge></header>
    <p className="font-semibold">{recommended.summary}</p>
    <p>Responsible: {recommended.owner}</p>
    {identification.shipmentIds.length > 0 && <p className="break-words">Affected shipments: {identification.shipmentIds.join(", ")}</p>}
    <details className="rounded-lg border bg-white p-3">
      <summary className="cursor-pointer font-semibold">Plan details, impact and evidence</summary>
      <div className="mt-2 space-y-1">
        <p>{identification.incidentId} · {identification.category} · {identification.status} · {identification.source}</p>
        <p>{impact.priority} · {impact.sla} {impact.reason}</p><p>Customer impact: {impact.affectedCustomers}</p>
        {impact.deadline && <p>Applicable demo commitment: {formatDate(impact.deadline)} · {impact.minutesRemaining != null && impact.minutesRemaining < 0 ? `${-impact.minutesRemaining} minutes past deadline` : `${impact.minutesRemaining} minutes remaining`}</p>}
        {verifiedSituation.sourceEvidence && <p>{verifiedSituation.sourceEvidence.event} · {verifiedSituation.sourceEvidence.facility} · {formatDate(verifiedSituation.sourceEvidence.eventAt)}</p>}
        <p>Cause: {rootCause.documentedSourceReason || rootCause.status}</p>
        {recommended.transferPoint && <p>{recommended.transferPoint.fresh ? "Verified mock dispatch point" : "Last known dispatch point · stale"}: {recommended.transferPoint.id} · {recommended.transferPoint.name} · {recommended.transferPoint.transferBay} · {recommended.transferPoint.latitude}, {recommended.transferPoint.longitude} · {formatDate(recommended.transferPoint.observedAt)}</p>}
        <ul className="list-disc pl-5">{[...verifiedSituation.missing, ...rootCause.evidenceToCheck].map((entry) => <li key={entry}>{entry}</li>)}</ul>
        {recommended.investigation && <p>Investigation: {recommended.investigation.hub.id} · {recommended.investigation.hub.team}. Expected next scan: {recommended.investigation.expectedNext}.</p>}
        {recommended.hubQueue && <p>{recommended.hubQueue.hub.name} · {recommended.hubQueue.backlog} queued · {recommended.hubQueue.priorityCount} priority · {recommended.hubQueue.availableSlots} reserve slots. {recommended.hubQueue.policy}</p>}
        {recommended.service && <p>{recommended.service.rule} {recommended.service.response}</p>}
      </div>
    </details>
    {(candidates.drivers.length > 0 || candidates.routes.length > 0 || candidates.providerOptions.length > 0) && <details className="rounded-lg border bg-white p-3">
      <summary className="cursor-pointer font-semibold">Resource comparison and feasibility</summary>
      <div className="mt-2 space-y-2">
        {candidates.currentRoutes.map(({ id, details }) => <p key={id}><b>Original route {id}</b>{details ? ` · ${details.distanceKm} km · ${details.minutes} min · ${details.stops.join(" → ")}` : ""}</p>)}
        {candidates.routes.map((route) => <div className="rounded-lg bg-slate-50 p-2" key={route.id}><b>{route.id} · {route.name}</b>
          <p>{route.spec ? `${route.spec.distanceKm} km · ${route.spec.minutes} min · ${route.spec.stops.join(" → ")} · ${route.spec.road}` : "Detailed route data unavailable."}</p>
          <p>{route.eligible ? "Verified feasible under the supplied constraints." : route.exclusions.join(" ")}{route.spec?.costSen == null ? " Route cost unavailable." : ""}</p></div>)}
        {recommended.estimatedBenefitMinutes !== null && <p>Modelled route time difference: {recommended.estimatedBenefitMinutes} minutes compared with the longest affected current route.</p>}
        {candidates.shipmentImpact.map((shipment) => <p key={shipment.trackingId}>{shipment.trackingId} · {shipment.currentRoute} → {shipment.proposedRoute} ·
          estimated destination-zone arrival {formatDate(shipment.proposedZoneArrival)} ({shipment.differenceMinutes > 0 ? "+" : ""}{shipment.differenceMinutes} min)</p>)}
        {candidates.drivers.map((driver) => <div className="rounded-lg bg-slate-50 p-2" key={driver.id}><b>{driver.name} · {driver.id} · {driver.vehicleId}</b>
          <p>{driver.remainingKg} kg remaining · {driver.dutyMinutes == null ? "Duty evidence unavailable" : `${driver.dutyMinutes} minutes duty remaining`} · {driver.qualification || "Qualification unverified"}{driver.transferTravelMinutes !== null ? ` · ${driver.transferTravelMinutes} min to transfer` : ""}</p>
          <p>{driver.eligible ? "Verified full-load candidate." : driver.exclusions.join(" ")}</p></div>)}
        {candidates.partial.map((candidate) => <p key={candidate.driverId}><b>Partial option for dispatcher review:</b> {candidate.driverId} / {candidate.vehicleId} can cover {candidate.covered.join(", ")}. Escalate {candidate.uncovered.join(", ")}.</p>)}
        {candidates.providerOptions.map((option) => <p key={option.id}><b>{option.id}:</b> {option.detail}</p>)}
      </div>
    </details>}
    <details className="rounded-lg border bg-white p-3"><summary className="cursor-pointer font-semibold">Execution steps and approval</summary>
      <ol className="mt-2 list-decimal space-y-3 pl-5">{plan.execution.map((step) => <li key={step.id}>
        <b>{step.label}</b><p className="text-xs">{step.id} · {step.state} · {step.owner} · {step.executor}</p>
        {step.targets.length > 0 && <p className="break-words">Targets: {step.targets.join(", ")}</p>}
        <p>{step.input} {step.verification} {step.approval}.</p><p>{step.result || step.expected}</p><p className="text-slate-600">{step.fallback}</p>
      </li>)}</ol>
    </details>
    <details className="rounded-lg border bg-white p-3"><summary className="cursor-pointer font-semibold">Customer updates, monitoring and closure</summary>
      <div className="mt-2 space-y-1"><p>{plan.communication.channel}</p><p>Next trigger: {monitoring.trigger}</p><p>{monitoring.escalation}</p><p>{monitoring.closure}</p>
        {monitoring.latestOutcome && <p className="break-words">Latest case record: {monitoring.latestOutcome}</p>}</div>
    </details>
  </section>;
}

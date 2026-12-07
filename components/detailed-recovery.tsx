"use client";

import { useEffect, useState } from "react";
import type { DetailedRecovery } from "@/lib/detailed-recovery";
import type { ResourceView } from "@/lib/recovery-options";
import { formatDate } from "@/lib/utils";
import { ContextHelp } from "./context-help";
import { Badge } from "./ui";

export function useRecoveryDetails(id: string, updatedAt: string) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ revision: string; plan?: DetailedRecovery & { changed?: boolean }; error?: string }>();
  const revision = `${id}:${updatedAt}:${attempt}`;
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/incidents/${encodeURIComponent(id)}/plan`, { signal: controller.signal, cache: "no-store" });
        const body = await response.json().catch(() => null);
        if (!response.ok || !body) throw new Error(typeof body?.error === "string" ? body.error : `The plan service returned ${response.status}.`);
        if (!controller.signal.aborted) setResult({ revision, plan: body as DetailedRecovery & { changed?: boolean } });
      } catch (problem) {
        if (controller.signal.aborted) return;
        const detail = problem instanceof Error && problem.message && !/fetch|network/i.test(problem.message) ? ` ${problem.message}` : " The service could not be reached.";
        setResult({ revision, error: `Operational evidence could not be loaded.${detail}` });
      }
    }
    void load();
    return () => controller.abort();
  }, [id, revision]);
  return { ...(result?.revision === revision ? result : undefined), retry: () => setAttempt((current) => current + 1) };
}

/**
 * Verified resources behind one recovery option. Only the resource types the option depends on are shown; every
 * figure comes from the synthetic fleet, hub, provider or tracking records the server evaluated.
 */
export function ResourcePanels({ plan, views }: { plan: DetailedRecovery; views: ResourceView[] }) {
  const { recommended, verifiedSituation, candidates, monitoring, identification, rootCause } = plan;
  const { replacement, route, transferPoint, hubQueue, investigation, service } = recommended;
  const completedDriver = plan.execution.find(({ id, state }) => id === "REASSIGN_DRIVER" && state === "Confirmed");
  const completedRoute = plan.execution.find(({ id, state }) => id === "REROUTE" && state === "Confirmed");
  const canCheckFleet = candidates.loadKg !== null && Boolean(transferPoint?.fresh);
  const source = verifiedSituation.sourceEvidence;
  const show = (view: ResourceView) => views.includes(view);
  const drivers = show("drivers") || show("transfer");
  const routes = show("routes");
  const first = drivers ? "driver" : routes ? "route" : show("hub") && hubQueue ? "hub" : "other";
  const tour = (name: string) => first === name ? "logistics-resources" : undefined;
  const panels = [
    drivers && <article key="driver" className="rounded-xl border p-3">
      <div className="flex flex-wrap items-center"><h5 id="logistics-driver" tabIndex={-1} data-tour={tour("driver")} className="decision-anchor font-black">Drivers, vehicles and transfer</h5><ContextHelp term="driver" /></div>
      {identification.originalAssignments.length > 0 && <ul className="mt-1 space-y-1">{identification.originalAssignments.map(({ trackingId, driverId, vehicleId, routeId }) => <li key={trackingId} className="break-words">
        <b>{trackingId}</b> · driver {driverId || "unverified"} · vehicle {vehicleId || "unverified"} · route {routeId || "unverified"}</li>)}</ul>}
      {completedDriver && <Badge tone="green">Mock assignment recorded</Badge>}
      {replacement && !completedDriver ? <>
        <p className="mt-1 font-semibold">{replacement.name} · {replacement.id} · {replacement.vehicleId} ({replacement.registration})</p>
        <p>{replacement.remainingKg} kg available for the {candidates.loadKg ?? "unverified"} kg load · duty check passed · {replacement.dutyMinutes} min remaining · {replacement.qualification}</p>
        {transferPoint && <p>Transfer at {transferPoint.name}, {transferPoint.transferBay} · {replacement.transferTravelMinutes} min to transfer</p>}
      </> : !completedDriver && <p className="mt-1 font-semibold">{canCheckFleet ? "No eligible full-load replacement in the available candidate set." : "Replacement availability unverified. Affected load or fresh transfer evidence is missing."}</p>}
      {transferPoint && <p className="mt-1">{transferPoint.name} · {transferPoint.latitude}, {transferPoint.longitude} · observed {formatDate(transferPoint.observedAt)} · {transferPoint.fresh ? "current mock evidence" : "stale evidence"}</p>}
      {!completedDriver && candidates.partial.map((candidate) => <p className="mt-2" key={candidate.driverId}><b>Partial option for dispatcher review:</b> {candidate.driverId} / {candidate.vehicleId} can cover {candidate.covered.join(", ")}. Uncovered: {candidate.uncovered.join(", ")}.</p>)}
    </article>,
    routes && <article key="route" className="rounded-xl border p-3">
      <h5 id="logistics-route" tabIndex={-1} data-tour={tour("route")} className="decision-anchor font-black">Routes and delivery impact</h5>
      {candidates.currentRoutes.map(({ id, details }) => <p className="mt-1" key={id}><b>Current {id}</b>{details ? ` · ${details.distanceKm} km · ${details.minutes} min · ${details.stops.join(" → ")}` : " · stop sequence and route measures not supplied"}</p>)}
      {completedRoute && <Badge tone="green">Mock route change recorded</Badge>}
      {route?.spec && !completedRoute ? <>
        <p className="mt-2"><b>Best verified alternative {route.id}</b> · {route.name} · {route.spec.distanceKm} km · {route.spec.minutes} min · {route.spec.stops.join(" → ")}</p>
        <p>{route.spec.road} · limit {route.spec.maxPayloadKg} kg load and {route.spec.maxVehicleCapacityKg} kg rated vehicle.</p>
        <ul className="mt-1 space-y-1">{candidates.shipmentImpact.map((shipment) => <li className="break-words" key={shipment.trackingId}>{shipment.trackingId} · estimated arrival {formatDate(shipment.proposedZoneArrival)} ({shipment.differenceMinutes > 0 ? "+" : ""}{shipment.differenceMinutes} min)</li>)}</ul>
      </> : !completedRoute && <p className="mt-1 font-semibold">{candidates.loadKg !== null ? "No feasible replacement route in the available candidate set." : "Route alternatives unavailable pending verified load, dispatch or routing evidence."}</p>}
    </article>,
    show("hub") && <article key="hub" className="rounded-xl border p-3"><h5 id="logistics-hub" tabIndex={-1} data-tour={tour("hub")} className="decision-anchor font-black">Hub backlog and processing capacity</h5>
      {hubQueue ? <>
        <p>{hubQueue.hub.name} ({hubQueue.hub.id}) · {hubQueue.backlog} queued · {hubQueue.priorityCount} priority · {hubQueue.availableSlots} reserve slots</p>
        <p>{hubQueue.queueId} to {hubQueue.destinationQueue} · {hubQueue.supervisor}. {hubQueue.policy}</p>
      </> : <p>No hub backlog, sorting capacity or lane record is linked to this incident. Unknown, not zero.</p>}
    </article>,
    show("investigation") && <article key="investigation" className="rounded-xl border p-3"><h5 className="font-black">Investigation and custody</h5>
      {investigation ? <><p>{investigation.hub.name} ({investigation.hub.id}) · {investigation.hub.team}</p>
        <p>{investigation.investigator} · {investigation.task}</p><p>Next expected scan: {investigation.expectedNext}.</p></>
        : <p>No investigation owner or search location is recorded yet.</p>}
      <p className="mt-1">Last verified scan: {source ? `${source.event} · ${source.facility} · ${formatDate(source.eventAt)}` : "none on record"}{source?.proofOfDelivery ? ` · POD: ${source.proofOfDelivery}` : ""}</p>
    </article>,
    show("service") && <article key="service" className="rounded-xl border p-3"><h5 className="font-black">Service commitment policy</h5>
      {service ? <p>{service.policyId} · {service.rule} {service.response}</p> : <p>No applicable SLA policy is linked.</p>}
    </article>,
    (show("provider") || show("evidence")) && <article key="evidence" className="rounded-xl border p-3">
      <h5 data-tour={tour("other")} className="font-black">Source evidence and provider options</h5>
      <p>{source ? `${source.event} · ${source.facility} · ${formatDate(source.eventAt)}` : "No matching tracking-source record was supplied."}</p>
      {source?.proofOfDelivery && <p>Proof of delivery: {source.proofOfDelivery}</p>}
      <p>Reported cause: {rootCause.documentedSourceReason || rootCause.status}</p>
      {rootCause.evidenceToCheck.length > 0 && <ul className="mt-1 list-disc pl-5">{rootCause.evidenceToCheck.map((entry) => <li key={entry}>{entry}</li>)}</ul>}
      {show("provider") && (candidates.providerOptions.length ? candidates.providerOptions.map((option) => <p className="mt-1" key={option.id}><b>{option.id}:</b> {option.detail}</p>)
        : <p className="mt-1">No provider slot, pickup point or return option is documented for this shipment.</p>)}
    </article>,
  ].filter(Boolean);
  return <div className="space-y-2">
    {panels}
    <article className="rounded-xl border p-3">
      <h5 className="font-black">Monitoring and closure</h5>
      <p>Next trigger: {monitoring.trigger}</p><p>{monitoring.escalation}</p><p>{monitoring.closure}</p>
    </article>
  </div>;
}

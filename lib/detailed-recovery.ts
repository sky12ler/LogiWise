import type { fleetContext } from "./demo-fleet";
import { incidentAnalysis } from "./incident-analysis";
import { playbookResources } from "./operational-sources";
import { providerCaseOptions, sourceEvidence } from "./recovery-evidence";

type DetailedIncident = Parameters<typeof incidentAnalysis>[0] & {
  assignedStaff?: string | null;
  affectedVehicleId?: string | null;
  resolutionNotes?: string | null;
  createdAt?: Date;
  communications?: { message: string; approvalState: string; deliveryState: string }[];
};
type FleetEvidence = Awaited<ReturnType<typeof fleetContext>>;

export function detailedRecovery(incident: DetailedIncident, fleet: FleetEvidence, now = new Date()) {
  const analysis = incidentAnalysis(incident);
  const resources = playbookResources(incident.category, incident.trackingId);
  const evidence = sourceEvidence(incident.trackingId);
  const options = providerCaseOptions(incident);
  const { replacement, recommendedRoute, telemetry, shipments } = fleet;
  const owner = incident.assignedStaff || resources.investigation?.investigator || resources.hubQueue?.supervisor || resources.service?.owner || resources.owner;
  const shipmentIds = shipments.length ? shipments.map(({ trackingId }) => trackingId) : incident.trackingId ? [incident.trackingId] : [];
  const missing = [...new Set([...analysis.review,
    ...(analysis.plan.steps.some(({ capability }) => capability === "route" || capability === "driver") && !telemetry?.fresh ? ["Refresh the fleet or dispatch location before approving routing, ETA or assignment."] : []),
    ...(!evidence ? ["No matching tracking-source record was supplied."] : []),
  ])];
  const reportedCause = evidence?.reason ?? null;
  const latest = incident.actions[0];
  const deadline = resources.service && incident.createdAt && incident.slaHours != null ? new Date(incident.createdAt.getTime() + incident.slaHours * 3_600_000) : null;
  const minutesRemaining = deadline ? Math.floor((deadline.getTime() - now.getTime()) / 60_000) : null;
  const noFeasible = !analysis.plan.checks.length && !analysis.resolved && (
    resources.key === "capacity" && !replacement
    || resources.key === "delay" && analysis.plan.steps.some(({ capability }) => capability === "route") && !recommendedRoute
  );
  const recommendation = analysis.resolved ? "Review the confirmed closure record."
    : analysis.plan.checks.length ? "Requires Review — Insufficient Verified Operational Data"
      : resources.key === "capacity" && replacement && telemetry ? `Transfer ${shipmentIds.join(", ")} to ${replacement.name} (${replacement.id}) in ${replacement.vehicleId} at ${telemetry.name}, ${telemetry.transferBay}, after dispatcher approval.`
        : resources.key === "delay" && recommendedRoute ? `Review ${recommendedRoute.id} (${recommendedRoute.name}), the shortest verified feasible route in this mock candidate set.`
          : resources.key === "missing" && resources.investigation ? `${resources.investigation.investigator}: ${resources.investigation.task}`
            : resources.key === "hub" && resources.hubQueue ? `Approve ${resources.hubQueue.priorityCount} documented priority parcels from ${resources.hubQueue.queueId} for ${resources.hubQueue.destinationQueue}. The reserve lane has ${resources.hubQueue.availableSlots} slots.`
              : resources.key === "sla" && resources.service ? `Verify ${resources.service.policyId} and escalate to ${resources.service.owner} if the current facts meet the policy threshold.`
                : noFeasible ? "No Verified Feasible Recovery Option. Gather fresh evidence or escalate."
                  : options.length ? `Verify case prerequisites before approving ${options[0].id}. ${options[0].detail}` : `${analysis.next}. Responsible team: ${owner}.`;
  const execution = analysis.plan.steps.map((step, index) => {
    const providerOption = options.find(({ capability }) => capability === step.capability);
    const targets = step.id === "REASSIGN_DRIVER" && replacement ? [replacement.id, replacement.vehicleId, ...shipmentIds]
      : step.id === "REROUTE" && recommendedRoute ? [recommendedRoute.id, ...shipmentIds]
        : step.id === "PRIORITISE_HUB_QUEUE" && resources.hubQueue ? [resources.hubQueue.queueId, resources.hubQueue.destinationQueue]
          : step.id === "RECORD_SLA_ESCALATION" && resources.service ? [resources.service.policyId, resources.service.owner]
            : providerOption ? [providerOption.id, ...shipmentIds] : shipmentIds;
    const history = incident.actions.find(({ actionType }) => actionType === step.id || actionType === `${step.id}_FAILED`);
    const state = history ? history.actionType.endsWith("_FAILED") ? "Failed" : "Confirmed"
      : analysis.resolved ? "Closed" : analysis.plan.checks.length ? "Requires review" : "Awaiting verification or approval";
    return {
      number: index + 1, id: step.id, label: step.label, owner, targets, optional: Boolean(step.optional),
      input: targets.length ? "Confirm the listed targets and record the supporting source or approved operator finding." : "Provide the missing subject and supporting source.",
      verification: step.capability ? `Revalidate ${step.capability} against current provider evidence${step.after ? ` after ${step.after}` : ""}.`
        : `Check applicable case evidence${step.after ? ` and completion of ${step.after}` : ""}.`,
      approval: "Recorded human approval",
      executor: step.mode === "demo" ? `SwiftTrack mock ${step.systems?.[0] || "operations"} adapter` : step.mode === "source" ? "Read-only SwiftTrack synthetic source" : "Local SwiftTrack case workflow",
      expected: step.mode === "draft" ? "Approved local draft, pending any authorised delivery." : "Record the provider response or independently verified result in case history.",
      fallback: "Keep the case open, refresh evidence and escalate if no verified option remains.",
      result: history?.details ?? null, state,
    };
  });
  return {
    identification: { incidentId: incident.incidentNumber, category: incident.category, status: incident.status, source: analysis.source,
      shipmentIds, originalAssignments: shipments.map(({ trackingId, driverId, vehicleId, routeId }) => ({ trackingId, driverId, vehicleId, routeId })) },
    verifiedSituation: { issue: analysis.evidence.issue, shipmentStatus: analysis.evidence.shipmentStatus, sourceEvidence: evidence, telemetry, missing, lastVerified: evidence?.eventAt ?? null },
    impact: { priority: analysis.priority, reason: analysis.priorityReason, affectedCustomers: analysis.evidence.customerImpact, sla: analysis.sla, financial: null,
      deadline: deadline?.toISOString() ?? null, minutesRemaining },
    rootCause: { documentedSourceReason: reportedCause, status: reportedCause ? "Reported by the synthetic source" : "Requires investigation", evidenceToCheck: resources.evidence },
    candidates: { loadKg: shipments.length ? fleet.requiredKg : null, drivers: fleet.drivers, routes: fleet.candidates, currentRoutes: fleet.originalRoutes, partial: fleet.partial, providerOptions: options,
      shipmentImpact: recommendedRoute?.spec ? shipments.map((shipment) => {
        const minutes = recommendedRoute.spec.minutes;
        return { trackingId: shipment.trackingId, currentRoute: shipment.routeId, proposedRoute: recommendedRoute.id,
          differenceMinutes: minutes - shipment.minutes, proposedZoneArrival: new Date(now.getTime() + minutes * 60_000).toISOString() };
      }) : [] },
    recommended: { summary: recommendation, noFeasible, owner, replacement, route: recommendedRoute, investigation: resources.investigation,
      hubQueue: resources.hubQueue, service: resources.service, preconditions: analysis.plan.checks, transferPoint: telemetry,
      estimatedBenefitMinutes: recommendedRoute?.spec && shipments.length ? Math.max(...shipments.map(({ minutes }) => minutes)) - recommendedRoute.spec.minutes : null },
    execution,
    communication: { channel: "Editable local draft · provider delivery disconnected", approvalRequired: true,
      draft: incident.communications?.[0] ?? null },
    monitoring: { trigger: resources.monitor, escalation: "Escalate if verification fails, no supported option remains, or the documented commitment is at risk.",
      closure: resources.closure, latestOutcome: incident.resolutionNotes || latest?.details || null },
  };
}

export type DetailedRecovery = ReturnType<typeof detailedRecovery>;

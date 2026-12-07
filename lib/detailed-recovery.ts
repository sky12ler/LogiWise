import { actionBlockers, actionRegistry } from "./action-registry";
import { incidentAnalysis } from "./incident-analysis";
import type { CategoryKey } from "./incident-taxonomy";
import { optionForCondition } from "./recovery-options";
import { lifecycleButtons, stateLabels } from "./plan-lifecycle";
import type { IncidentEvaluation } from "./recovery-evaluation";
import { sourceEvidence } from "./recovery-evidence";

type DetailedIncident = Parameters<typeof incidentAnalysis>[0] & {
  assignedStaff?: string | null;
  affectedVehicleId?: string | null;
  resolutionNotes?: string | null;
  createdAt?: Date;
  communications?: { message: string; approvalState: string; deliveryState: string }[];
};

export function detailedRecovery(incident: DetailedIncident, evaluation: IncidentEvaluation, now = new Date()) {
  const analysis = incidentAnalysis({ ...incident, recoveryCondition: evaluation.plan.condition?.id ?? null, feasibilityState: evaluation.state.state });
  const { plan, progress, fleet, resources, providerOptions: options, state, checklist } = evaluation;
  const evidence = sourceEvidence(incident.trackingId);
  const { replacement, recommendedRoute, telemetry, shipments } = fleet;
  const owner = incident.assignedStaff || resources.investigation?.investigator || resources.hubQueue?.supervisor || resources.service?.owner || resources.owner;
  const shipmentIds = shipments.length ? shipments.map(({ trackingId }) => trackingId) : incident.trackingId ? [incident.trackingId] : [];
  const missing = [...new Set([...analysis.review,
    ...(plan.steps.some(({ capability }) => capability === "route" || capability === "driver") && !telemetry?.fresh ? ["Refresh the fleet or dispatch location before approving routing, ETA or assignment."] : []),
    ...(!evidence ? ["No matching tracking-source record was supplied."] : []),
  ])];
  const latest = incident.actions[0];
  const deadline = resources.service && incident.createdAt && incident.slaHours != null ? new Date(incident.createdAt.getTime() + incident.slaHours * 3_600_000) : null;
  const minutesRemaining = deadline ? Math.floor((deadline.getTime() - now.getTime()) / 60_000) : null;
  const noFeasible = state.state === "NO_FEASIBLE_OPTION";
  const selection = evaluation.selection;
  const selectedDriver = fleet.drivers.find(({ id }) => id === selection.driverId) ?? replacement;
  const selectedRoute = [...fleet.candidates, ...fleet.currentRoutes].find(({ id }) => id === selection.routeId) ?? recommendedRoute;
  const recommendation = analysis.resolved ? "Review the confirmed closure record."
    : plan.checks.length ? "Requires Review — Insufficient Verified Operational Data"
      : state.state === "REVALIDATION_REQUIRED" ? `Revalidation Required: ${state.reason} Replan to choose another option. Executed steps stay recorded.`
        : state.state === "REQUIRES_REVERIFICATION" ? `Requires Reverification: ${state.reason || plan.condition?.label}. Refresh the evidence before committing resources.`
          : noFeasible && fleet.partial.length ? `No Verified Feasible Recovery Option for the full ${fleet.requiredKg} kg load. Partial option: ${fleet.partial[0].driverId} / ${fleet.partial[0].vehicleId} covers ${fleet.partial[0].covered.join(", ")}. Escalate ${fleet.partial[0].uncovered.join(", ")}.`
            : noFeasible ? `No Verified Feasible Recovery Option. ${plan.title}.`
              : selectedDriver && selection.driverId && fleet.transfer ? `${plan.title}: transfer ${shipmentIds.join(", ")} (${fleet.requiredKg} kg) at ${fleet.transfer.name}, ${fleet.transfer.transferBay} to ${selectedDriver.name} (${selectedDriver.id}) in ${selectedDriver.vehicleId}${selectedRoute && selection.routeId ? `, then run ${selectedRoute.id}` : ""}, after dispatcher approval.`
                : selectedDriver && selection.driverId ? `${plan.title}: assign ${shipmentIds.join(", ")} to ${selectedDriver.name} (${selectedDriver.id}) in ${selectedDriver.vehicleId} after dispatcher approval.`
                  : selectedRoute && selection.routeId ? `${plan.title}: review ${selectedRoute.id} (${selectedRoute.name}), the shortest route that meets every deadline.`
                    : resources.key === "missing" && resources.investigation ? `${resources.investigation.investigator}: ${resources.investigation.task}`
                      : resources.key === "hub" && resources.hubQueue ? `Approve ${resources.hubQueue.priorityCount} documented priority parcels from ${resources.hubQueue.queueId} for ${resources.hubQueue.destinationQueue}. The reserve lane has ${resources.hubQueue.availableSlots} slots.`
                        : resources.key === "sla" && resources.service ? `Verify ${resources.service.policyId} and escalate to ${resources.service.owner} if the current facts meet the policy threshold.`
                          : options.length ? `Verify case prerequisites before approving ${options[0].id}. ${options[0].detail}` : `${plan.title}. Responsible team: ${owner}.`;
  const execution = plan.steps.map((step, index) => {
    const providerOption = options.find(({ capability }) => capability === step.capability);
    const targets = ["REASSIGN_DRIVER", "ALLOCATE_CAPACITY", "PREPARE_TRANSFER"].includes(step.id) && selectedDriver ? [selectedDriver.id, selectedDriver.vehicleId, ...shipmentIds]
      : step.id === "SPLIT_LOAD" && fleet.partial[0] ? [fleet.partial[0].driverId, fleet.partial[0].vehicleId, ...fleet.partial[0].covered]
        : step.id === "REROUTE" && selectedRoute ? [selectedRoute.id, ...shipmentIds]
          : step.id === "PRIORITISE_HUB_QUEUE" && resources.hubQueue ? [resources.hubQueue.queueId, resources.hubQueue.destinationQueue]
            : step.id === "RECORD_SLA_ESCALATION" && resources.service ? [resources.service.policyId, resources.service.owner]
              : providerOption ? [providerOption.id, ...shipmentIds] : shipmentIds;
    const history = incident.actions.find(({ actionType }) => actionType === step.id || actionType === `${step.id}_FAILED`);
    const done = progress.completed.has(step.id);
    const definition = step.action ? actionRegistry[step.action] : null;
    const blockers = step.action ? actionBlockers(step.action, checklist) : [];
    const executionState = done ? "Confirmed" : history?.actionType.endsWith("_FAILED") ? "Failed"
      : analysis.resolved ? "Closed" : plan.checks.length ? "Requires review"
        : state.state === "REVALIDATION_REQUIRED" && step.phase === "execute" ? "Blocked: revalidation required"
          : blockers.length && step.phase === "execute" ? "Blocked" : progress.approved ? "Ready" : "Awaiting approval";
    return {
      number: index + 1, id: step.id, label: step.label, phase: step.phase, owner, targets, optional: Boolean(step.optional), after: step.after ?? null,
      action: definition ? { key: step.action!, label: definition.label, inputs: definition.inputs, preconditions: definition.preconditions, evidence: definition.evidence, operational: definition.operational } : null,
      blockers,
      input: targets.length ? "Confirm the listed targets and record the supporting source or approved operator finding." : "Provide the missing subject and supporting source.",
      verification: definition ? `Server re-checks: ${definition.preconditions.join("; ")}.` : `Check applicable case evidence${step.after ? ` and completion of ${step.after}` : ""}.`,
      approval: "Recorded human approval",
      executor: step.mode === "demo" ? `SwiftTrack mock ${step.systems?.[0] || "operations"} adapter` : step.mode === "source" ? "Read-only SwiftTrack synthetic source" : "Local SwiftTrack case workflow",
      expected: definition?.expected ?? (step.mode === "draft" ? "Approved local draft, pending any authorised delivery." : "Record the provider response or independently verified result in case history."),
      fallback: "Keep the case open, refresh evidence and escalate if no verified option remains.",
      result: done ? incident.actions.find(({ actionType }) => actionType === step.id)?.details ?? null : history?.details ?? null,
      state: executionState,
    };
  });
  const buttons = lifecycleButtons(evaluation, incident.status);
  return {
    identification: { incidentId: incident.incidentNumber, category: incident.category, status: incident.status, source: analysis.source,
      shipmentIds, originalAssignments: shipments.map(({ trackingId, driverId, vehicleId, routeId }) => ({ trackingId, driverId, vehicleId, routeId })) },
    classification: {
      primary: evaluation.classification.primary, secondary: evaluation.classification.secondary, rootCause: evaluation.classification.rootCause,
      evidence: evaluation.classification.evidence, triggers: evaluation.classification.triggers,
      condition: plan.condition, strategy: plan.title, executionStatus: evaluation.executionStatus,
    },
    verifiedSituation: { issue: analysis.evidence.issue, shipmentStatus: analysis.evidence.shipmentStatus, sourceEvidence: evidence, telemetry, missing, lastVerified: evidence?.eventAt ?? null },
    impact: { priority: analysis.priority, reason: analysis.priorityReason, factors: evaluation.priority.factors, score: evaluation.priority.score,
      band: evaluation.priority.band, override: evaluation.priority.override, evidenceIncomplete: analysis.evidenceIncomplete || (analysis.priority === "HIGH" && evaluation.priority.evidenceIncomplete),
      recalculated: evaluation.priority.priority, context: evaluation.priorityContext, affectedCustomers: analysis.evidence.customerImpact, sla: analysis.sla, financial: null,
      deadline: deadline?.toISOString() ?? null, minutesRemaining },
    rootCause: { documentedSourceReason: evidence?.reason ?? null, status: evidence?.reason ? "Reported by the synthetic source" : "Requires investigation", evidenceToCheck: resources.evidence },
    feasibility: {
      state: state.state, label: stateLabels[state.state], reason: state.reason, checklist, selection, selectionIssues: evaluation.selectionIssues,
      selectionReasons: fleet.selectionReasons, rejected: fleet.rejected, alternatives: fleet.alternatives, unknowns: fleet.unknowns,
      clock: fleet.clock, scenarioClock: fleet.scenarioClock, mode: fleet.mode, transfer: fleet.transfer, departure: fleet.departure,
    },
    candidates: { loadKg: shipments.length ? fleet.requiredKg : null, drivers: fleet.drivers, routes: fleet.candidates, currentRoutes: fleet.originalRoutes,
      currentRouteChecks: fleet.currentRoutes, shipments: fleet.shipments, partial: fleet.partial, providerOptions: options,
      shipmentImpact: selectedRoute?.spec ? shipments.map((shipment) => {
        const arrival = selectedRoute.arrivals.find(({ trackingId }) => trackingId === shipment.trackingId);
        return { trackingId: shipment.trackingId, currentRoute: shipment.routeId, proposedRoute: selectedRoute.id,
          differenceMinutes: selectedRoute.spec!.minutes - shipment.minutes, proposedZoneArrival: arrival?.arrival ?? new Date(now.getTime() + selectedRoute.spec!.minutes * 60_000).toISOString(),
          deadline: arrival?.deadline ?? null, meets: arrival?.meets ?? null };
      }) : [] },
    recommended: { summary: recommendation, noFeasible, owner, replacement: selectedDriver ?? null, route: selectedRoute ?? null, investigation: resources.investigation,
      hubQueue: resources.hubQueue, service: resources.service, preconditions: plan.checks, transferPoint: telemetry,
      estimatedBenefitMinutes: selectedRoute?.spec && shipments.length ? Math.max(...shipments.map(({ minutes }) => minutes)) - selectedRoute.spec.minutes : null },
    lifecycle: {
      accepted: progress.accepted, approved: progress.approved, rejected: progress.rejected, replanned: progress.replanned,
      active: evaluation.active ? { version: evaluation.active.version, status: evaluation.active.status } : null,
      versions: evaluation.versions.map(({ id, version, status, strategy, condition, feasibilityState, decisionReason, acceptedAt, approvedAt, closedAt, selection: chosen }) => ({
        id, version, status, strategy, condition, feasibilityState, decisionReason, acceptedAt, approvedAt, closedAt, selection: chosen })),
      buttons, decisions: plan.decisions, executionStatus: evaluation.executionStatus,
      completed: [...progress.completed].filter((id) => plan.steps.some((step) => step.id === id)),
    },
    execution,
    communication: { channel: "Editable local draft · provider delivery disconnected", approvalRequired: true,
      draft: incident.communications?.[0] ?? null },
    monitoring: { trigger: plan.monitoring || resources.monitor, escalation: "Escalate if verification fails, no supported option remains, or the documented commitment is at risk.",
      closure: plan.closure || resources.closure, latestOutcome: incident.resolutionNotes || latest?.details || null },
    /** Category- and condition-specific recovery options, each checked individually against verified evidence. */
    recovery: {
      ...evaluation.options,
      /** The option the current plan follows: an operator choice ("opt:X") or the matching action-matrix row. */
      planOptionId: optionForCondition(plan.categoryKey as CategoryKey, plan.condition?.id),
      operatorChosen: Boolean(plan.optionId),
      next: progress.next ? { id: progress.next.id, label: progress.next.label, phase: progress.next.phase } : null,
    },
    assessment: evaluation.assessment,
  };
}

export type DetailedRecovery = ReturnType<typeof detailedRecovery>;

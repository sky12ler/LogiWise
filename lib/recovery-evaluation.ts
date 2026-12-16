import type { Prisma } from "@logiwise/prisma";
import { fleetContext, type FleetContext, type FleetSelection } from "./demo-fleet";
import { feasibilityChecklist, feasibilityState } from "./feasibility";
import { classifyIncident, classifyReportedCategory, type CategoryKey, type ConditionFacts } from "./incident-taxonomy";
import { playbookResources } from "./operational-sources";
import { assessPriority, priorityDetailOf, priorityPinned, readPriorityDetail, type PriorityContext } from "./priority";
import { liveSlaContext, slaBucket, slaMinutesRemaining } from "./sla";
import { assessRecoveryOptions, incidentAssessment, type OptionContext } from "./recovery-options";
import { documentedCapabilities, providerCaseOptions, sourceEvidence } from "./recovery-evidence";
import { buildResolutionPlan, executionStatus, operationalStepIds, resolutionProgress, staticConditionFacts, type ResolutionPlanModel } from "./resolution-plan";

export type PlanSelection = FleetSelection & {
  partialDriverId?: string | null;
  hubQueue?: string | null;
  policyId?: string | null;
  providerOptionIds?: string[];
  transferPoint?: string | null;
};

export type EvaluationIncident = {
  id: string;
  organisationId: string;
  category: string;
  trackingId: string;
  description: string;
  shipmentStatus: string;
  customerImpact: string | null;
  requiresReview: boolean;
  reviewReason: string | null;
  sourceReference?: string | null;
  slaHours: number | null;
  status: string;
  createdAt: Date;
  affectedVehicleId: string | null;
  recoveryShipmentIds: Prisma.JsonValue | null;
  recoveryCondition?: string | null;
  actions: { actionType: string; details: string; approvalState: string }[];
  evidences?: unknown[];
  communications?: unknown[];
  incidentNumber?: string;
  priority?: string;
  slaRisk?: string;
  intakeSource?: string | null;
};

function draftFacts(communications: unknown[] | undefined) {
  const draft = communications?.[0] as { approvalState?: string; communication?: unknown } | undefined;
  const details = (draft?.communication ?? {}) as { email?: string | null; phone?: string | null; verifiedAt?: string | null };
  return { contact: Boolean(details.verifiedAt && (details.email || details.phone)), approved: draft?.approvalState === "APPROVED" };
}

/** Verified facts for the recovery option registry, derived from the same evidence as the plan. */
function optionContext(incident: EvaluationIncident, parts: {
  fleet: FleetContext; resources: ReturnType<typeof playbookResources>; providerOptions: ReturnType<typeof providerCaseOptions>;
  plan: ResolutionPlanModel; progress: ReturnType<typeof resolutionProgress>; classification: ReturnType<typeof classifyIncident>; remainingMinutes: number | null;
}): OptionContext {
  const { fleet, resources, plan, progress, classification } = parts;
  const source = sourceEvidence(incident.trackingId);
  const draft = draftFacts(incident.communications);
  return {
    categoryKey: plan.categoryKey as CategoryKey, incidentNumber: incident.incidentNumber ?? incident.id, trackingId: incident.trackingId,
    text: `${incident.description} ${incident.customerImpact || ""} ${incident.shipmentStatus}`.toLowerCase(),
    causeText: `${incident.description} ${incident.customerImpact || ""}`.toLowerCase(),
    shipmentStatus: incident.shipmentStatus.trim(), incidentStatus: incident.status, priority: incident.priority ?? "REQUIRES_REVIEW", slaRisk: incident.slaRisk ?? "UNKNOWN",
    slaMinutesRemaining: parts.remainingMinutes, reportedHoursAgo: (Date.now() - incident.createdAt.getTime()) / 3_600_000,
    source: source ? { event: source.event, facility: source.facility, reason: source.reason, eventAt: source.eventAt, proofOfDelivery: source.proofOfDelivery } : null,
    evidenceCount: incident.evidences?.length ?? 0, contactChannel: draft.contact, draftApproved: draft.approved,
    capabilities: documentedCapabilities(incident).capabilities, providerOptions: parts.providerOptions, owner: resources.owner,
    caseChecks: plan.checks, completed: [...progress.completed],
    fleet: { mode: fleet.mode, loadKnown: fleet.loadKnown, requiredKg: fleet.requiredKg, zone: fleet.zone, fresh: Boolean(fleet.telemetry?.fresh),
      shipments: fleet.shipments.map(({ trackingId, weightKg, deadline, routeId }) => ({ trackingId, weightKg, deadline, routeId })),
      transfer: fleet.transfer, drivers: fleet.drivers, routes: fleet.candidates, currentRoutes: fleet.currentRoutes, replacement: fleet.replacement,
      recommendedRoute: fleet.recommendedRoute, partial: fleet.partial, breachPredicted: fleet.breachPredicted, currentRouteFeasible: fleet.currentRouteFeasible, unknowns: fleet.unknowns },
    hubQueue: resources.hubQueue, investigation: resources.investigation, service: resources.service,
    secondary: classification.secondary, suggestedCategory: (() => { const value = classifyReportedCategory(incident.description); return value === "Other" ? null : value; })(),
    intakeSource: incident.intakeSource ?? null,
  };
}

const activeStatuses = ["ACCEPTED", "APPROVED"];
const resourceSteps = { driver: ["PREPARE_TRANSFER", "REASSIGN_DRIVER", "ALLOCATE_CAPACITY"], route: ["REROUTE"], partial: ["SPLIT_LOAD"] };

function proposeSelection(plan: ResolutionPlanModel, fleet: FleetContext, resources: ReturnType<typeof playbookResources>, options: { id: string }[]): PlanSelection {
  const uses = (ids: string[]) => plan.steps.some(({ id }) => ids.includes(id));
  return {
    driverId: uses(resourceSteps.driver) ? fleet.replacement?.id ?? null : null,
    vehicleId: uses(resourceSteps.driver) ? fleet.replacement?.vehicleId ?? null : null,
    routeId: uses(resourceSteps.route) ? fleet.recommendedRoute?.id ?? null : null,
    partialDriverId: uses(resourceSteps.partial) ? fleet.partial[0]?.driverId ?? null : null,
    hubQueue: plan.steps.some(({ id }) => id === "PRIORITISE_HUB_QUEUE") ? resources.hubQueue?.destinationQueue ?? null : null,
    policyId: plan.steps.some(({ id }) => id === "RECORD_SLA_ESCALATION") ? resources.service?.policyId ?? null : null,
    providerOptionIds: options.map(({ id }) => id),
    transferPoint: uses(["PREPARE_TRANSFER"]) && fleet.transfer ? `${fleet.transfer.name}, ${fleet.transfer.transferBay}` : null,
  };
}

/**
 * Evaluates a case against current evidence. While a plan version is accepted or approved, its condition and
 * selection are frozen and re-checked; otherwise the action-matrix row is chosen from fresh facts.
 */
export async function evaluateIncident(tx: Prisma.TransactionClient, incident: EvaluationIncident, options: { selection?: PlanSelection | null; conditionId?: string | null; now?: Date } = {}) {
  const versions = await tx.recoveryPlan.findMany({ where: { incidentId: incident.id }, orderBy: { version: "desc" } });
  const active = versions[0] && activeStatuses.includes(versions[0].status) ? versions[0] : null;
  const frozen = (active?.selection ?? null) as PlanSelection | null;
  const selectionToCheck = options.selection ?? frozen;
  const fleet = await fleetContext(tx, incident, { prefer: selectionToCheck });
  const resources = playbookResources(incident.category, incident.trackingId);
  const providerOptions = providerCaseOptions(incident);
  const now = options.now ?? new Date();
  const remainingMinutes = slaMinutesRemaining(incident, now);
  const facts: ConditionFacts = {
    ...staticConditionFacts(incident),
    fleet: { loadKnown: fleet.loadKnown, fresh: Boolean(fleet.telemetry?.fresh), fullReplacement: Boolean(fleet.replacement), routeFeasible: Boolean(fleet.recommendedRoute),
      currentRouteFeasible: fleet.currentRouteFeasible, partial: fleet.partial.length > 0, breachPredicted: fleet.breachPredicted },
    hub: resources.hubQueue ? { verified: true, fits: resources.hubQueue.priorityCount <= resources.hubQueue.availableSlots } : null,
    service: resources.service ? { verified: true, thresholdMet: remainingMinutes !== null && remainingMinutes <= 240 } : null,
  };
  // A frozen plan version wins; otherwise an option the operator is choosing; otherwise the action-matrix row from fresh facts.
  const plan = active ? buildResolutionPlan({ ...incident, recoveryCondition: active.condition })
    : options.conditionId ? buildResolutionPlan({ ...incident, recoveryCondition: options.conditionId }) : buildResolutionPlan(incident, facts);
  const progress = resolutionProgress(plan, incident.actions);
  const pendingOperational = plan.steps.filter(({ id }) => operationalStepIds.has(id) && !progress.completed.has(id));
  const pending = (ids: string[]) => pendingOperational.some(({ id }) => ids.includes(id));
  const selectionIssues = selectionToCheck ? [
    ...(fleet.preference.driver && pending([...resourceSteps.driver, ...resourceSteps.route]) ? [fleet.preference.driver] : []),
    ...(fleet.preference.route && pending(resourceSteps.route) ? [fleet.preference.route] : []),
    ...(selectionToCheck.partialDriverId && pending(resourceSteps.partial) && !fleet.partial.some(({ driverId }) => driverId === selectionToCheck.partialDriverId)
      ? [`${selectionToCheck.partialDriverId} no longer has partial capacity for this load.`] : []),
    ...(selectionToCheck.hubQueue && pending(["PRIORITISE_HUB_QUEUE"]) && !facts.hub?.fits ? [`${selectionToCheck.hubQueue} no longer has enough reserve slots.`] : []),
    ...(pending(["SCHEDULE_REDELIVERY", "ARRANGE_PICKUP", "ARRANGE_RETURN", "REQUEST_CORRECTION", "REQUEST_INTERCEPT"])
      ? (selectionToCheck.providerOptionIds ?? []).filter((id) => !providerOptions.some((option) => option.id === id)).map((id) => `${id} is no longer offered by the provider.`) : []),
  ] : [];
  const checklist = feasibilityChecklist({
    items: plan.feasibilityItems,
    fleet: { ...fleet, loadKnown: fleet.loadKnown, requiredKg: fleet.requiredKg, mode: fleet.mode,
      transfer: fleet.transfer ? { ...fleet.transfer, windowStart: fleet.transfer.windowStart ? new Date(fleet.transfer.windowStart) : null, windowEnd: fleet.transfer.windowEnd ? new Date(fleet.transfer.windowEnd) : null } : null,
      drivers: fleet.drivers, routes: fleet.candidates },
    hubQueue: resources.hubQueue, capabilities: fleet.capabilities, providerOptions,
    status: incident.shipmentStatus.trim().toLowerCase(), evidenceCount: incident.evidences?.length ?? 0,
    hasDraft: Boolean(incident.communications?.length), categoryKey: plan.categoryKey,
  });
  const state = feasibilityState({ checks: plan.checks, conditionState: plan.condition?.state ?? "READY_FOR_APPROVAL", checklist, steps: plan.steps,
    accepted: progress.accepted, approved: progress.approved, selectionIssues });
  const source = sourceEvidence(incident.trackingId);
  const classification = classifyIncident({
    ...incident, sourceReason: source?.reason ?? null,
    evidence: {
      text: `${incident.description} ${incident.customerImpact || ""} ${incident.shipmentStatus}`.toLowerCase(),
      trackingSupplied: Boolean(incident.trackingId), statusKnown: Boolean(incident.shipmentStatus.trim()) && !/^(unknown|not provided)$/i.test(incident.shipmentStatus.trim()),
      sourceRecord: Boolean(source) || Boolean(fleet.telemetry?.fresh), evidenceOnFile: Boolean(incident.evidences?.length), customerImpact: Boolean(incident.customerImpact?.trim()),
      slaSupplied: incident.slaHours != null || fleet.shipments.some(({ deadline }) => deadline), proofOfDelivery: Boolean(source?.proofOfDelivery),
    },
  });
  if (fleet.mode === "transfer" && fleet.loadKnown && !fleet.replacement && plan.categoryKey !== "capacity") classification.secondary.push("Capacity shortage");
  if (fleet.breachPredicted && !classification.secondary.includes("Delay") && plan.categoryKey !== "delay") classification.secondary.push("Delay");
  const selection = frozen ?? proposeSelection(plan, fleet, resources, providerOptions);
  const status = executionStatus(plan, progress, incident.status);
  // Priority is recalculated from verified operational evidence; it never changes plan or action state.
  const fleetCase = Boolean(fleet.mode) && fleet.loadKnown;
  const priorityContext: PriorityContext = {
    shipmentCount: fleet.loadKnown && fleet.shipments.length ? fleet.shipments.length : resources.hubQueue ? resources.hubQueue.priorityCount : undefined,
    replacementAvailable: fleetCase ? Boolean(fleet.replacement) : undefined,
    noFeasibleRecovery: fleetCase && !status.startsWith("MONITOR") && (plan.state === "NO_FEASIBLE_OPTION" || (state.state === "REVALIDATION_REQUIRED" && !fleet.replacement)),
    breachPredicted: fleetCase ? fleet.breachPredicted : undefined,
    recoveryConfirmedOnTime: ["REROUTE", "UPDATE_ETA"].some((id) => progress.completed.has(id)) && !selectionIssues.length && !fleet.breachPredicted,
    recoveryComplete: status === "MONITORING" || status === "RESOLVED",
    backlog: Boolean(resources.hubQueue),
    mandatoryEscalation: Boolean(facts.service?.thresholdMet),
    ...liveSlaContext(incident, now),
  };
  const priority = assessPriority({ ...incident, customerImpact: incident.customerImpact ?? undefined, slaHours: incident.slaHours ?? undefined }, priorityContext);
  const context = optionContext(incident, { fleet, resources, providerOptions, plan, progress, classification, remainingMinutes });
  return {
    fleet, plan, progress, checklist, state, selection, selectionIssues, versions, active, resources, providerOptions, classification,
    frozen: Boolean(active), priority, priorityContext,
    executionStatus: status,
    options: assessRecoveryOptions(context),
    assessment: incidentAssessment(context, classification.evidence, incident.description),
  };
}



export type IncidentEvaluation = Awaited<ReturnType<typeof evaluateIncident>>;

/**
 * True when an open case's stored priority was computed in a different live SLA band (for example it has since become
 * overdue), so it should be re-evaluated. Cases that persistEvaluation would not recalculate are skipped.
 */
export function slaRefreshDue(incident: { status: string; slaHours: number | null; createdAt: Date; actions: { actionType: string }[]; priorityDetail?: unknown; requiresReview?: boolean }, now: Date) {
  if (incident.slaHours == null || incident.status === "RESOLVED" || incident.status === "ESCALATED" || priorityPinned(incident.actions)) return false;
  return (readPriorityDetail(incident.priorityDetail)?.slaBucket ?? null) !== slaBucket(slaMinutesRemaining(incident, now));
}

/** Stores the derived classification and plan fields so lists and exports read the same values. Returns true when anything changed. */
export async function persistEvaluation(tx: Prisma.TransactionClient, incident: EvaluationIncident & Partial<Record<"rootCause" | "recoveryStrategy" | "executionStatus" | "feasibilityState" | "priority" | "priorityReason" | "slaRisk", string | null>> & { secondaryImpacts?: Prisma.JsonValue | null; priorityDetail?: Prisma.JsonValue | null }, evaluation: IncidentEvaluation) {
  // Recalculate priority on new evidence unless a reviewer pinned it, the case is resolved or its facts are incomplete.
  const recalc = incident.priority !== undefined && incident.status !== "RESOLVED" && incident.status !== "ESCALATED" && !priorityPinned(incident.actions)
    && !evaluation.plan.checks.length && !evaluation.priority.requiresReview;
  const priority = recalc && (evaluation.priority.priority !== incident.priority || evaluation.priority.priorityReason !== incident.priorityReason || evaluation.priority.slaRisk !== incident.slaRisk
    || JSON.stringify(priorityDetailOf(evaluation.priority)) !== JSON.stringify(incident.priorityDetail ?? null))
    ? { priority: evaluation.priority.priority, priorityReason: evaluation.priority.priorityReason, slaRisk: evaluation.priority.slaRisk, nextAction: evaluation.priority.nextAction,
      priorityDetail: priorityDetailOf(evaluation.priority) as unknown as Prisma.InputJsonObject }
    : null;
  const next = {
    recoveryCondition: evaluation.plan.condition?.id ?? null,
    recoveryStrategy: evaluation.plan.title,
    rootCause: evaluation.classification.rootCause.label,
    secondaryImpacts: evaluation.classification.secondary,
    executionStatus: evaluation.executionStatus,
    feasibilityState: evaluation.state.state,
  };
  const changed = next.recoveryCondition !== (incident.recoveryCondition ?? null) || next.recoveryStrategy !== incident.recoveryStrategy
    || next.rootCause !== incident.rootCause || JSON.stringify(next.secondaryImpacts) !== JSON.stringify(incident.secondaryImpacts ?? null)
    || next.executionStatus !== incident.executionStatus || next.feasibilityState !== incident.feasibilityState;
  if (changed || priority) await tx.incident.update({ where: { id: incident.id }, data: { ...next, ...priority } });
  return changed || Boolean(priority);
}

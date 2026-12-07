import { actionRegistry } from "./action-registry";
import { requiredItems } from "./feasibility";
import {
  allPlanSteps, catalogueSteps, categoryDefinition, incidentCategories, reviewSteps, selectCondition,
  type ConditionFacts, type FeasibilityState, type PlanStep, type RecoveryCapability,
} from "./incident-taxonomy";
import { playbookResources } from "./operational-sources";
import { optionCondition } from "./recovery-options";
import { documentedCapabilities, providerCaseOptions, sourceEvidence } from "./recovery-evidence";

export type { RecoveryCapability, PlanStep };
export { incidentCategories };

export const resolutionStepIds = new Set<string>([...allPlanSteps, ...reviewSteps, ...catalogueSteps].map(({ id }) => id));
export const manualReviewSteps = new Set(reviewSteps.map(({ id }) => id));
/** Steps whose results change an operational record. They stay completed after a replan. */
export const operationalStepIds = new Set([...allPlanSteps, ...catalogueSteps].filter(({ action }) => action && actionRegistry[action].operational).map(({ id }) => id));

type CaseInput = {
  category: string;
  trackingId: string;
  description: string;
  shipmentStatus: string;
  requiresReview: boolean;
  reviewReason: string | null;
  sourceReference?: string | null;
  slaHours?: number | null;
  customerImpact?: string | null;
  recoveryCondition?: string | null;
  evidences?: unknown[];
};

/** Facts that can be derived without fleet or time data, so the browser builds the same plan as the server. */
export function staticConditionFacts(incident: CaseInput): ConditionFacts {
  const source = sourceEvidence(incident.trackingId);
  return {
    text: `${incident.description} ${incident.customerImpact || ""} ${incident.shipmentStatus}`.toLowerCase(),
    status: incident.shipmentStatus.trim().toLowerCase(),
    capabilities: documentedCapabilities(incident).capabilities,
    providerCapabilities: providerCaseOptions(incident).map(({ capability }) => capability as RecoveryCapability),
    proofOfDelivery: Boolean(source?.proofOfDelivery),
    evidenceOnFile: Boolean(incident.evidences?.length),
  };
}

export function buildResolutionPlan(incident: CaseInput, facts?: ConditionFacts) {
  const definition = categoryDefinition(incident.category);
  // A recovery option chosen by the operator is stored as an "opt:X" condition and replaces the action-matrix row.
  const chosenOption = definition && !facts ? optionCondition(definition.key, incident.recoveryCondition) : undefined;
  const condition = chosenOption ?? (definition ? selectCondition(definition, facts ?? staticConditionFacts(incident), facts ? null : incident.recoveryCondition) : undefined);
  const operational = playbookResources(incident.category, incident.trackingId);
  const missing = [
    !incident.trackingId.trim() && (!incident.sourceReference || /without (?:a )?tracking|no tracking (?:id|reference)|tracking (?:id|reference) (?:missing|unavailable)/i.test(incident.description)) && "tracking reference",
    !incident.description.trim() && "issue summary",
    (!incident.shipmentStatus.trim() || /^(unknown|not provided)$/i.test(incident.shipmentStatus.trim())) && "shipment status",
  ].filter(Boolean);
  const checks = [...new Set([
    ...(!definition ? ["The reported category has no configured resolution path."] : []),
    ...(missing.length ? [`Supply the missing ${missing.join(", ")}.`] : []),
    ...(/conflicting proof of delivery|contradictory delivery records/i.test(incident.description) ? ["Verify the conflicting delivery evidence before choosing a recovery action."] : []),
    ...(definition?.key === "hub" && !operational.hubQueue ? ["Retrieve verified hub capacity and workload policy before approving an allocation."] : []),
    ...(definition?.key === "sla" && (!operational.service || incident.slaHours == null) ? ["An applicable SLA policy and documented time remaining are required."] : []),
    ...(incident.requiresReview ? [incident.reviewReason || "An operator must verify this case."] : []),
  ])];
  const conditionalSteps = condition?.steps ?? [];
  const state: FeasibilityState = checks.length ? "REQUIRES_REVIEW" : condition?.state ?? "READY_FOR_APPROVAL";
  return {
    key: definition && condition ? `v4:${definition.key}:${condition.id}` : "",
    title: checks.length ? "Manual evidence review" : condition?.strategy || "Manual evidence review",
    category: definition?.label ?? "Other",
    categoryKey: definition?.key ?? "other",
    condition: condition ? { id: condition.id, label: condition.label, state: condition.state ?? "READY_FOR_APPROVAL" } : null,
    state,
    checks,
    steps: checks.length ? reviewSteps : conditionalSteps,
    conditionalSteps,
    // An option may use resources outside the category's default checklist (for example a driver for a delay).
    feasibilityItems: [...new Set([...(definition?.feasibility ?? []), ...(chosenOption ? requiredItems(chosenOption.steps) : [])])],
    optionId: chosenOption ? chosenOption.id.slice(4) : null,
    decisions: definition?.decisions ?? null,
    monitoring: definition?.monitoring ?? "",
    closure: definition?.closure ?? "",
  };
}

export type ResolutionPlanModel = ReturnType<typeof buildResolutionPlan>;

const hardResets = ["RECLASSIFY", "EDIT_CASE", "REOPEN"];
export const planDecisions = ["ACCEPT_PLAN", "APPROVE_PLAN", "REJECT_PLAN", "REPLAN"];

/**
 * Derives the plan lifecycle from case history (newest first).
 * A plan is approved only by APPROVE_PLAN directly after an ACCEPT_PLAN for the same plan key.
 * Editing, reclassifying or reopening the case clears everything. Reject and Replan clear the approval,
 * but operational results already executed stay completed.
 */
export function resolutionProgress(plan: Pick<ResolutionPlanModel, "key" | "checks" | "steps">, actions: { actionType: string; details: string; approvalState: string }[]) {
  const resetIndex = actions.findIndex(({ actionType }) => hardResets.includes(actionType));
  const window = resetIndex === -1 ? actions : actions.slice(0, resetIndex);
  const decisionIndex = window.findIndex(({ actionType }) => planDecisions.includes(actionType));
  const latest = decisionIndex === -1 ? undefined : window[decisionIndex];
  const prior = decisionIndex === -1 ? undefined : window.slice(decisionIndex + 1).find(({ actionType }) => planDecisions.includes(actionType));
  const matches = (entry?: { details: string; approvalState: string }) => Boolean(plan.key && entry?.approvalState === "APPROVED" && entry.details.startsWith(`${plan.key}\n`));
  const reviewable = !plan.checks.length;
  const approved = reviewable && latest?.actionType === "APPROVE_PLAN" && matches(latest) && prior?.actionType === "ACCEPT_PLAN" && matches(prior);
  const accepted = approved || reviewable && latest?.actionType === "ACCEPT_PLAN" && matches(latest);
  const current = approved ? window.slice(0, decisionIndex) : [];
  const carried = window.filter(({ actionType }) => operationalStepIds.has(actionType));
  const completed = new Set([...current, ...carried].map(({ actionType }) => actionType));
  const latestMessage = current.find(({ actionType }) => ["DRAFT_MESSAGE", "GENERATE_DRAFT", "SAVE_COMMUNICATION", "APPROVE_MESSAGE"].includes(actionType));
  if (latestMessage && latestMessage.actionType !== "APPROVE_MESSAGE") completed.delete("APPROVE_MESSAGE");
  const next = plan.steps.find(({ id, optional }) => !optional && !completed.has(id));
  return {
    approved,
    accepted,
    rejected: latest?.actionType === "REJECT_PLAN",
    replanned: latest?.actionType === "REPLAN",
    /** An approval exists but no longer matches the current plan. */
    staleApproval: latest?.actionType === "APPROVE_PLAN" && !approved,
    completed,
    next,
  };
}

export type ExecutionStatus = "NONE" | "AWAITING_APPROVAL" | "EXECUTING" | "MONITORING" | "ESCALATED" | "RESOLVED";

export function executionStatus(plan: Pick<ResolutionPlanModel, "checks" | "steps" | "key">, progress: ReturnType<typeof resolutionProgress>, status: string): ExecutionStatus {
  if (status === "RESOLVED") return "RESOLVED";
  if (status === "ESCALATED") return "ESCALATED";
  if (plan.checks.length) return "NONE";
  if (!progress.approved) return "AWAITING_APPROVAL";
  return !progress.next || progress.next.phase === "monitor" ? "MONITORING" : "EXECUTING";
}

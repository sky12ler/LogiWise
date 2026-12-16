import type { Prisma } from "@logiwise/prisma";
import type { FeasibilityState } from "./incident-taxonomy";
import { evaluateIncident, type EvaluationIncident, type IncidentEvaluation, type PlanSelection } from "./recovery-evaluation";

export const stateLabels: Record<FeasibilityState, string> = {
  READY_FOR_APPROVAL: "Eligible – Ready for Approval",
  REQUIRES_REVERIFICATION: "Requires Reverification",
  INELIGIBLE: "Ineligible",
  NO_FEASIBLE_OPTION: "No Verified Feasible Option",
  REQUIRES_REVIEW: "Requires Review",
  REVALIDATION_REQUIRED: "Revalidation Required",
};

/** States in which the proposed plan may be accepted. A No Feasible Option plan is the escalation plan. */
const acceptable: FeasibilityState[] = ["READY_FOR_APPROVAL", "NO_FEASIBLE_OPTION"];
const dispatcher = "Logistics demo dispatcher";

type Failure = { status: number; error: string };
type Success = { details: string; planVersion: number; data?: Prisma.IncidentUpdateInput };
export type LifecycleResult = Failure | Success;

export function snapshotOf(evaluation: IncidentEvaluation) {
  const { fleet, plan, state, checklist, selection } = evaluation;
  return {
    evaluatedAt: new Date().toISOString(), clock: fleet.clock, scenarioClock: fleet.scenarioClock,
    condition: plan.condition, strategy: plan.title, state, checklist, selection,
    selectionReasons: fleet.selectionReasons, rejected: fleet.rejected, alternatives: fleet.alternatives, unknowns: fleet.unknowns,
    load: { requiredKg: fleet.requiredKg, shipments: fleet.shipments.map(({ trackingId, weightKg, deadline }) => ({ trackingId, weightKg, deadline })) },
    drivers: fleet.drivers.map(({ id, vehicleId, status, exclusions }) => ({ id, vehicleId, status, exclusions })),
    routes: fleet.candidates.map(({ id, status, exclusions, arrivals }) => ({ id, status, exclusions, arrivals })),
  } as Prisma.InputJsonObject;
}

export function lifecycleButtons(evaluation: IncidentEvaluation, status: string) {
  const { progress, active, state, selectionIssues } = evaluation;
  const closed = status === "RESOLVED";
  const blockedReason = state.state === "REQUIRES_REVIEW" ? "Correct the missing or conflicting case facts first."
    : state.state === "REQUIRES_REVERIFICATION" ? `Refresh the evidence first. ${state.reason}`.trim()
      : state.state === "INELIGIBLE" ? `The selected option failed a check: ${state.reason} Replan to choose another option.`
        : state.state === "REVALIDATION_REQUIRED" ? `The approved selection failed revalidation: ${state.reason} Replan to continue.` : "";
  const accept = closed ? "The case is resolved." : active ? `Plan v${active.version} is already ${active.status.toLowerCase()}.`
    : !acceptable.includes(state.state) ? blockedReason : "";
  const approve = closed ? "The case is resolved." : !active ? "Accept the plan first." : active.status !== "ACCEPTED" ? `Plan v${active.version} is already approved.`
    : selectionIssues.length ? `Revalidation failed: ${selectionIssues.join(" ")} Replan to choose another option.`
      : !acceptable.includes(evaluation.plan.state) ? blockedReason : "";
  const replanUseful = Boolean(active) || progress.rejected || ["INELIGIBLE", "REVALIDATION_REQUIRED", "REQUIRES_REVERIFICATION", "NO_FEASIBLE_OPTION"].includes(state.state);
  return {
    accept: { enabled: !accept, reason: accept },
    approve: { enabled: !approve, reason: approve },
    reject: { enabled: !closed && !evaluation.plan.checks.length, reason: closed ? "The case is resolved." : evaluation.plan.checks.length ? "There is no plan to reject until the case facts are complete." : "" },
    replan: { enabled: !closed && replanUseful, reason: closed ? "The case is resolved." : replanUseful ? "" : "The current proposal already reflects the latest evidence." },
  };
}

/** An operator-chosen option must be Feasible under the server's own evaluation. Returns the blocking reason, if any. */
export function optionBlocker(evaluation: IncidentEvaluation, conditionId: string | null | undefined) {
  if (!conditionId?.startsWith("opt:")) return "";
  const option = evaluation.options.options.find((entry) => entry.conditionId === conditionId);
  if (!option) return "This recovery option does not apply to the incident's category and verified cause.";
  if (option.caseAction) return `${option.name} is a case action, not an executable plan.`;
  return option.status === "FEASIBLE" ? "" : `Option ${option.id} · ${option.name} is ${option.status.toLowerCase().replaceAll("_", " ")}: ${option.reason}`;
}

export async function acceptPlan(tx: Prisma.TransactionClient, incident: EvaluationIncident, evaluation: IncidentEvaluation, note: string, override?: { driverId?: string; routeId?: string; optionId?: string }): Promise<LifecycleResult> {
  const buttons = lifecycleButtons(evaluation, incident.status);
  if (!buttons.accept.enabled) return { status: 409, error: buttons.accept.reason };
  const blocked = optionBlocker(evaluation, evaluation.plan.condition?.id);
  if (blocked) return { status: 409, error: blocked };
  const { plan } = evaluation;
  let selection: PlanSelection = evaluation.selection;
  let chosen = evaluation;
  if (override?.driverId || override?.routeId) {
    const merged = { ...selection, driverId: override.driverId ?? selection.driverId, routeId: override.routeId ?? selection.routeId };
    chosen = await evaluateIncident(tx, incident, { selection: merged, conditionId: plan.condition?.id?.startsWith("opt:") ? plan.condition.id : null });
    if (chosen.fleet.preferenceIssues.length) return { status: 409, error: `The chosen option is not eligible. ${chosen.fleet.preferenceIssues.join(" ")}` };
    selection = { ...merged, vehicleId: chosen.fleet.replacement?.vehicleId ?? merged.vehicleId };
  }
  const version = (evaluation.versions[0]?.version ?? 0) + 1;
  await tx.recoveryPlan.create({
    data: {
      incidentId: incident.id, version, planKey: plan.key, condition: plan.condition?.id ?? "", strategy: plan.title, status: "ACCEPTED",
      feasibilityState: chosen.state.state, selection: selection as Prisma.InputJsonObject, snapshot: snapshotOf({ ...chosen, selection }),
      acceptedBy: dispatcher, acceptedAt: new Date(),
    },
  });
  const targets = [selection.driverId, selection.vehicleId, selection.routeId, selection.partialDriverId, selection.hubQueue, selection.policyId].filter(Boolean).join(" + ");
  const option = plan.optionId ? `option ${plan.optionId} · ` : "";
  return { planVersion: version, details: `${plan.key}\nAccepted ${option}plan v${version}: ${plan.title}${targets ? ` · ${targets}` : ""}. ${note}`.trim(), data: { recoveryCondition: plan.condition?.id ?? null } };
}

export async function approvePlan(tx: Prisma.TransactionClient, incident: EvaluationIncident, evaluation: IncidentEvaluation, note: string, owner: string): Promise<LifecycleResult> {
  const buttons = lifecycleButtons(evaluation, incident.status);
  const { active, plan } = evaluation;
  if (!buttons.approve.enabled || !active) return { status: 409, error: buttons.approve.reason || "Accept the plan first." };
  if (active.planKey !== plan.key) return { status: 409, error: "The accepted plan no longer matches the case. Replan to continue." };
  // Revalidate the chosen option against current evidence before approval.
  const blocked = optionBlocker(evaluation, active.condition);
  if (blocked) return { status: 409, error: `Revalidation failed. ${blocked} Replan to choose another option.` };
  await tx.recoveryPlan.update({
    where: { id: active.id },
    data: { status: "APPROVED", approvedBy: dispatcher, approvedAt: new Date(), feasibilityState: evaluation.state.state,
      snapshot: { ...(active.snapshot as Prisma.JsonObject), approvalCheck: snapshotOf(evaluation), owner } as Prisma.InputJsonObject },
  });
  return { planVersion: active.version, details: `${plan.key}\nApproved plan v${active.version} after re-checking the fleet and evidence. Person responsible: ${owner}. ${note}`.trim(),
    data: { assignedStaff: owner } };
}

export async function rejectPlan(tx: Prisma.TransactionClient, incident: EvaluationIncident, evaluation: IncidentEvaluation, reason: string): Promise<LifecycleResult> {
  const buttons = lifecycleButtons(evaluation, incident.status);
  if (!buttons.reject.enabled) return { status: 409, error: buttons.reject.reason };
  const { active, plan } = evaluation;
  let version = active?.version;
  if (active) {
    await tx.recoveryPlan.update({ where: { id: active.id }, data: { status: "REJECTED", decisionReason: reason, closedAt: new Date() } });
  } else {
    version = (evaluation.versions[0]?.version ?? 0) + 1;
    await tx.recoveryPlan.create({
      data: { incidentId: incident.id, version, planKey: plan.key, condition: plan.condition?.id ?? "", strategy: plan.title, status: "REJECTED",
        feasibilityState: evaluation.state.state, selection: evaluation.selection as Prisma.InputJsonObject, snapshot: snapshotOf(evaluation), decisionReason: reason, closedAt: new Date() },
    });
  }
  const option = plan.optionId ? `option ${plan.optionId} (${plan.title}) in ` : "";
  return { planVersion: version!, details: `${plan.key}\nRejected ${option}plan v${version}: ${reason} The incident stays open; confirmed operations are not undone.`, data: { recoveryCondition: null } };
}

export async function replanPlan(tx: Prisma.TransactionClient, incident: EvaluationIncident, evaluation: IncidentEvaluation, reason: string): Promise<LifecycleResult> {
  const buttons = lifecycleButtons(evaluation, incident.status);
  if (!buttons.replan.enabled) return { status: 409, error: buttons.replan.reason };
  const { active, plan } = evaluation;
  if (active) await tx.recoveryPlan.update({ where: { id: active.id }, data: { status: "SUPERSEDED", decisionReason: reason, closedAt: new Date() } });
  const executed = [...evaluation.progress.completed].filter((id) => plan.steps.some((step) => step.id === id));
  return {
    planVersion: active?.version ?? evaluation.versions[0]?.version ?? 0,
    details: `${plan.key}\nReplanned${active ? ` from v${active.version}` : ""}: ${reason}${executed.length ? ` Executed results kept: ${executed.join(", ")}.` : ""}`,
    data: { recoveryCondition: null },
  };
}

/** Closes the active plan version when the case facts change, the case is reopened or it is resolved. */
export async function closeActivePlan(tx: Prisma.TransactionClient, evaluation: IncidentEvaluation, status: "SUPERSEDED" | "CLOSED", reason: string) {
  if (!evaluation.active) return;
  await tx.recoveryPlan.update({ where: { id: evaluation.active.id }, data: { status, decisionReason: reason, closedAt: new Date() } });
}

import { actionBlockers } from "./action-registry";
import { allPlanSteps, reviewSteps } from "./incident-taxonomy";
import { buildResolutionPlan, resolutionProgress, type ResolutionPlanModel } from "./resolution-plan";
import type { EvaluationIncident, IncidentEvaluation } from "./recovery-evaluation";

export type AuditTab = "progress" | "ready" | "closed";
export type AuditHealth = "ON_TRACK" | "MONITORING" | "AWAITING_APPROVAL" | "BLOCKED" | "ESCALATED" | "READY_TO_CLOSE" | "CLOSED";
export type AuditNext = { id: string | null; label: string; phase: string | null; state: "READY" | "MONITOR" | "APPROVAL" | "BLOCKED"; reason: string };
export type AuditTrailEntry = { at: string; kind: "decision" | "step" | "blocked" | "case" | "closed"; type: string; label: string; detail: string; planVersion: number | null; simulated: boolean };
export type AuditVersion = {
  version: number; status: string; strategy: string; selection: string[]; reason: string | null;
  acceptedBy: string | null; acceptedAt: string | null; approvedBy: string | null; approvedAt: string | null; closedAt: string | null;
};
export type AuditEntry = {
  id: string; incidentNumber: string; category: string; trackingId: string; priority: string; status: string; owner: string | null;
  openedAt: string; updatedAt: string; tab: AuditTab; health: AuditHealth;
  plan: AuditVersion; steps: { id: string; label: string; phase: string; optional: boolean; done: boolean; doneAt: string | null }[];
  done: number; total: number; next: AuditNext | null;
  lastAction: { label: string; at: string } | null;
  closure: { at: string; by: string; notes: string; version: number } | null;
  versions: AuditVersion[]; trail: AuditTrailEntry[];
};

type StoredAction = { actionType: string; details: string; approvalState: string; createdAt: Date; planVersion: number | null; simulated: boolean };
type StoredVersion = {
  version: number; status: string; strategy: string; condition: string; selection: unknown; decisionReason: string | null;
  acceptedBy: string | null; acceptedAt: Date | null; approvedBy: string | null; approvedAt: Date | null; closedAt: Date | null;
};
export type AuditIncident = Omit<EvaluationIncident, "actions"> & {
  incidentNumber: string; priority: string; assignedStaff: string | null; resolutionNotes: string | null; updatedAt: Date;
  actions: StoredAction[]; recoveryPlans: StoredVersion[];
};

/** Actions are recorded as a demo dispatcher; the demo has no signed-in users. */
export const auditActor = "Logistics demo dispatcher";

const stepLabels = new Map<string, string>([...allPlanSteps, ...reviewSteps].map(({ id, label }) => [id, label]));
const caseLabels: Record<string, string> = {
  ACCEPT_PLAN: "Plan accepted", APPROVE_PLAN: "Plan approved", REJECT_PLAN: "Plan rejected", REPLAN: "Replanned",
  REVALIDATION_FAILED: "Step blocked by revalidation", RESOLVE: "Case closed", REOPEN: "Case reopened", ASSIGN: "Person responsible assigned",
  STATUS: "Status changed", ESCALATE: "Case escalated", NOTES: "Notes saved", PRIORITY: "Priority set by reviewer",
  RECLASSIFY: "Case reclassified", EDIT_CASE: "Case facts edited", DRAFT_MESSAGE: "Customer message drafted",
  GENERATE_DRAFT: "Customer message generated", APPROVE_DRAFT: "Customer message approved",
  SEND_GMAIL: "Sent via Gmail", SAVE_COMMUNICATION: "Customer message saved and approved",
};
const decisions = new Set(["ACCEPT_PLAN", "APPROVE_PLAN", "REJECT_PLAN", "REPLAN"]);
const words = (value: string) => value.toLowerCase().replaceAll("_", " ").replace(/^./, (char) => char.toUpperCase());

export function actionLabel(type: string) {
  const failed = type.endsWith("_FAILED") && type !== "REVALIDATION_FAILED";
  const base = failed ? type.slice(0, -"_FAILED".length) : type;
  const label = stepLabels.get(base) ?? caseLabels[base] ?? words(base);
  return failed ? `${label} (failed)` : label;
}

function trailKind(type: string): AuditTrailEntry["kind"] {
  if (decisions.has(type)) return "decision";
  if (type === "RESOLVE") return "closed";
  if (type === "REVALIDATION_FAILED" || type.endsWith("_FAILED")) return "blocked";
  return stepLabels.has(type) ? "step" : "case";
}

/** Lists the resources a plan version froze, such as the driver, vehicle and route. */
export function selectionSummary(selection: unknown) {
  if (!selection || typeof selection !== "object") return [];
  const value = selection as Record<string, unknown>;
  const text = (key: string) => typeof value[key] === "string" && value[key] ? String(value[key]) : null;
  return [
    text("driverId") && `Driver ${text("driverId")}`, text("vehicleId") && `Vehicle ${text("vehicleId")}`, text("routeId") && `Route ${text("routeId")}`,
    text("partialDriverId") && `Split to ${text("partialDriverId")}`, text("transferPoint") && `Transfer at ${text("transferPoint")}`,
    text("hubQueue") && `Hub queue ${text("hubQueue")}`, text("policyId") && `SLA policy ${text("policyId")}`,
  ].filter((entry): entry is string => Boolean(entry));
}

const iso = (value: Date | null) => value ? value.toISOString() : null;
const versionOf = (stored: StoredVersion): AuditVersion => ({
  version: stored.version, status: stored.status, strategy: stored.strategy, selection: selectionSummary(stored.selection), reason: stored.decisionReason,
  acceptedBy: stored.acceptedBy, acceptedAt: iso(stored.acceptedAt), approvedBy: stored.approvedBy, approvedAt: iso(stored.approvedAt), closedAt: iso(stored.closedAt),
});

/**
 * The next step of an approved plan, using the same rules the case page and the action endpoint enforce.
 * Returns null when every required step is recorded and the case can be closed.
 */
export function nextAuditStep(input: {
  plan: Pick<ResolutionPlanModel, "checks" | "steps" | "title">; progress: ReturnType<typeof resolutionProgress>;
  active: { version: number; status: string } | null; selectionIssues: string[]; checklist?: IncidentEvaluation["checklist"];
}): AuditNext | null {
  const { plan, progress, active, selectionIssues } = input;
  if (plan.checks.length) return { id: null, label: "Correct the case facts", phase: null, state: "BLOCKED", reason: plan.checks.join(" ") };
  if (!progress.approved) {
    return active?.status === "ACCEPTED"
      ? { id: null, label: `Approve plan v${active.version}`, phase: null, state: "APPROVAL", reason: "The accepted plan is re-checked against the fleet before approval." }
      : { id: null, label: `Accept and approve a new plan: ${plan.title}`, phase: null, state: "APPROVAL", reason: progress.replanned ? "The previous plan was replanned." : progress.rejected ? "The previous plan was rejected." : "The previous approval no longer applies to the case." };
  }
  const step = progress.next;
  if (!step) return null;
  if (step.phase === "execute" && selectionIssues.length) {
    return { id: step.id, label: step.label, phase: step.phase, state: "BLOCKED", reason: `${selectionIssues.join(" ")} Replan to continue.` };
  }
  const blockers = step.action && step.phase === "execute" && input.checklist ? actionBlockers(step.action, input.checklist) : [];
  if (blockers.length) return { id: step.id, label: step.label, phase: step.phase, state: "BLOCKED", reason: `Precondition not met: ${blockers.join(" ")}` };
  return { id: step.id, label: step.label, phase: step.phase, state: step.phase === "monitor" ? "MONITOR" : "READY", reason: "" };
}

export function auditHealth(tab: AuditTab, next: AuditNext | null, status: string): AuditHealth {
  if (tab === "closed") return "CLOSED";
  if (tab === "ready") return "READY_TO_CLOSE";
  if (next?.state === "BLOCKED") return "BLOCKED";
  if (next?.state === "APPROVAL") return "AWAITING_APPROVAL";
  if (status === "ESCALATED") return "ESCALATED";
  return next?.state === "MONITOR" ? "MONITORING" : "ON_TRACK";
}

/**
 * Builds the audit view of one incident that has had a plan approved. Open cases use the live evaluation, so the
 * next step matches the case page; closed cases rebuild the plan of the last approved version from history.
 */
export function auditEntry(incident: AuditIncident, evaluation: IncidentEvaluation | null): AuditEntry | null {
  const versions = [...incident.recoveryPlans].sort((a, b) => b.version - a.version);
  const approved = versions.find(({ approvedAt }) => approvedAt);
  if (!approved) return null;
  const closed = incident.status === "RESOLVED";
  const plan = !closed && evaluation ? evaluation.plan : buildResolutionPlan({ ...incident, recoveryCondition: approved.condition });
  const progress = !closed && evaluation ? evaluation.progress : resolutionProgress(plan, incident.actions);
  const active = !closed && evaluation ? evaluation.active : null;
  const next = closed ? null : nextAuditStep({ plan, progress, active, selectionIssues: evaluation?.selectionIssues ?? [], checklist: evaluation?.checklist });
  const tab: AuditTab = closed ? "closed" : !next ? "ready" : "progress";
  const doneAt = (id: string) => incident.actions.find(({ actionType }) => actionType === id)?.createdAt ?? null;
  const steps = plan.steps.map(({ id, label, phase, optional }) => {
    const done = progress.completed.has(id);
    return { id, label, phase, optional: Boolean(optional), done, doneAt: done ? iso(doneAt(id)) : null };
  });
  const required = steps.filter(({ optional }) => !optional);
  const resolve = closed ? incident.actions.find(({ actionType }) => actionType === "RESOLVE") : undefined;
  const current = active ?? (closed ? approved : versions[0]?.status === "ACCEPTED" ? versions[0] : approved);
  const latest = incident.actions[0];
  return {
    id: incident.id, incidentNumber: incident.incidentNumber, category: incident.category, trackingId: incident.trackingId,
    priority: incident.priority, status: incident.status, owner: incident.assignedStaff,
    openedAt: incident.createdAt.toISOString(), updatedAt: incident.updatedAt.toISOString(),
    tab, health: auditHealth(tab, next, incident.status),
    plan: versionOf(current), steps, done: required.filter(({ done }) => done).length, total: required.length, next,
    lastAction: latest ? { label: actionLabel(latest.actionType), at: latest.createdAt.toISOString() } : null,
    closure: resolve ? { at: resolve.createdAt.toISOString(), by: auditActor, notes: incident.resolutionNotes || resolve.details, version: approved.version } : null,
    versions: versions.map(versionOf),
    trail: [...incident.actions].reverse().map((entry) => ({
      at: entry.createdAt.toISOString(), kind: trailKind(entry.actionType), type: entry.actionType, label: actionLabel(entry.actionType),
      detail: entry.details.replace(/^v\d+:[^\n]+\n/, ""), planVersion: entry.planVersion, simulated: entry.simulated,
    })),
  };
}

export function auditSummary(entries: AuditEntry[], now = Date.now()) {
  const week = now - 7 * 86_400_000;
  return {
    progress: entries.filter(({ tab }) => tab === "progress").length,
    blocked: entries.filter(({ health }) => health === "BLOCKED").length,
    ready: entries.filter(({ tab }) => tab === "ready").length,
    closed: entries.filter(({ tab }) => tab === "closed").length,
    closedWeek: entries.filter(({ closure }) => closure && new Date(closure.at).getTime() >= week).length,
  };
}

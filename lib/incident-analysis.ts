import type { AnalysisMeta } from "./analysis-output";
import { buildResolutionPlan, resolutionProgress } from "./resolution-plan";
import { prioritiseIncident } from "./rules";
import type { IncidentInput } from "./types";

export const incidentPriorityRank = { HIGH: 0, MEDIUM: 1, LOW: 2, REQUIRES_REVIEW: 3 };

export function assessIncidentIntake(input: IncidentInput) {
  const assessment = prioritiseIncident(input);
  const plan = buildResolutionPlan({ ...input, requiresReview: false, reviewReason: null });
  const reason = plan.checks.join(" ") || (assessment.requiresReview ? assessment.priorityReason : null);
  return reason ? { ...assessment, priority: "REQUIRES_REVIEW", priorityReason: reason, nextAction: "Review case information", requiresReview: true, reviewReason: reason }
    : { ...assessment, reviewReason: null };
}

type IncidentEvidenceInput = Parameters<typeof buildResolutionPlan>[0] & {
  id: string;
  incidentNumber: string;
  status: string;
  priority: string;
  priorityReason: string;
  slaRisk: string;
  slaHours: number | null;
  customerImpact: string | null;
  updatedAt: Date | string;
  intakeSource?: string | null;
  reportedAtText?: string | null;
  actions: Parameters<typeof resolutionProgress>[1];
  evidences?: unknown[];
};

export function incidentAnalysis(incident: IncidentEvidenceInput) {
  const plan = buildResolutionPlan(incident);
  const progress = resolutionProgress(plan, incident.actions);
  const resolved = incident.status === "RESOLVED";
  const priority = plan.checks.length ? "REQUIRES_REVIEW" : incident.priority;
  const priorityReason = plan.checks.length ? plan.checks.join(" ") : incident.priorityReason;
  const damage = /^(damaged (?:parcel|item)|damage)$/i.test(incident.category);
  const review = [...plan.checks, ...(damage ? ["Confirm the extent of the damage and item value before deciding whether claims escalation or compensation applies."] : [])];
  const sla = incident.slaHours === null || incident.slaRisk === "UNKNOWN" ? "SLA not supplied." : `${incident.slaHours} SLA hours supplied · ${incident.slaRisk === "AT_RISK" ? "At risk" : "On track"}.`;
  const next = resolved ? "Resolved"
    : plan.checks.length ? "Request or review missing incident evidence"
      : progress.approved ? progress.next?.label || "Review outcome and close case" : `Review ${plan.title.toLowerCase()} plan`;
  const updatedAt = new Date(incident.updatedAt).toISOString();
  return {
    id: `${incident.id}:${updatedAt}`, type: "INCIDENT", provider: "deterministic",
    source: incident.intakeSource || "Incident record", sourceTimestamp: incident.reportedAtText || null, analysedAt: updatedAt,
    verification: plan.checks.length ? "REQUIRES_REVIEW" : "VERIFIED", incidentId: incident.id,
    priority, priorityReason, next, plan, review, sla, resolved, category: incident.category,
    evidence: {
      issue: incident.description || "An issue description was not supplied.",
      shipmentStatus: incident.shipmentStatus || "Not supplied",
      customerImpact: incident.customerImpact || "Not documented",
      trackingSupplied: Boolean(incident.trackingId),
      supportingRecords: incident.evidences?.length || 0,
    },
  } satisfies AnalysisMeta<"INCIDENT"> & Record<string, unknown>;
}

export function rankIncidents<T extends { incidentNumber: string; status: string; slaRisk: string; slaHours: number | null; analysis: Pick<ReturnType<typeof incidentAnalysis>, "priority"> }>(incidents: T[]) {
  const score = (priority: string) => incidentPriorityRank[priority as keyof typeof incidentPriorityRank] ?? 3;
  return [...incidents].sort((a, b) => Number(a.status === "RESOLVED") - Number(b.status === "RESOLVED")
    || score(a.analysis.priority) - score(b.analysis.priority)
    || Number(b.slaRisk === "AT_RISK") - Number(a.slaRisk === "AT_RISK")
    || (a.slaHours ?? Infinity) - (b.slaHours ?? Infinity)
    || a.incidentNumber.localeCompare(b.incidentNumber));
}

export type IncidentAnalysis = ReturnType<typeof incidentAnalysis>;

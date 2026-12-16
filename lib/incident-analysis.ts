import type { AnalysisMeta } from "./analysis-output";
import { classifyIncident } from "./incident-taxonomy";
import { assessPriority, priorityPinned, readPriorityDetail } from "./priority";
import { sourceEvidence } from "./recovery-evidence";
import { buildResolutionPlan, executionStatus, resolutionProgress } from "./resolution-plan";
import { prioritiseIncident } from "./rules";
import { formatDeadline, liveSlaContext, slaStatus } from "./sla";
import type { IncidentInput } from "./types";

export const incidentPriorityRank = { HIGH: 0, MEDIUM: 1, LOW: 2, REQUIRES_REVIEW: 3 };

export function assessIncidentIntake(input: IncidentInput) {
  const assessment = prioritiseIncident(input);
  const plan = buildResolutionPlan({ ...input, requiresReview: false, reviewReason: null });
  const reason = plan.checks.join(" ") || (assessment.requiresReview ? assessment.priorityReason : null);
  // A confirmed HIGH (safety, mandatory escalation or a weighted score of 65+) stays HIGH while facts are completed.
  if (reason && assessment.priority === "HIGH") {
    return { ...assessment, priorityReason: `${assessment.priorityReason.replace(/ Evidence Incomplete\.$/, "")} Evidence Incomplete: ${reason}`, requiresReview: true, reviewReason: reason };
  }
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
  createdAt: Date | string;
  updatedAt: Date | string;
  intakeSource?: string | null;
  reportedAtText?: string | null;
  actions: Parameters<typeof resolutionProgress>[1];
  evidences?: unknown[];
  feasibilityState?: string | null;
  secondaryImpacts?: unknown;
  priorityDetail?: unknown;
};

export function incidentAnalysis(incident: IncidentEvidenceInput, now = new Date()) {
  const plan = buildResolutionPlan(incident);
  const progress = resolutionProgress(plan, incident.actions);
  const resolved = incident.status === "RESOLVED";
  const evidencePriority = assessPriority({ ...incident, customerImpact: incident.customerImpact ?? undefined, slaHours: incident.slaHours ?? undefined }, liveSlaContext(incident, now));
  const clock = slaStatus(incident, now);
  const confirmedHigh = incident.priority === "HIGH" || evidencePriority.confirmedHigh;
  const evidenceIncomplete = plan.checks.length > 0 || evidencePriority.evidenceIncomplete;
  const priority = plan.checks.length ? (confirmedHigh ? "HIGH" : "REQUIRES_REVIEW") : incident.priority;
  const priorityReason = plan.checks.length && !confirmedHigh ? plan.checks.join(" ") : incident.priorityReason;
  const damage = /^(damaged (?:parcel|item)|damage)$/i.test(incident.category);
  const review = [...plan.checks, ...(damage ? ["Confirm the extent of the damage and item value before deciding whether claims escalation or compensation applies."] : [])];
  // Live countdown from createdAt + slaHours, the same clock the queue and case header show.
  const sla = clock.state === "NONE" ? "SLA not supplied."
    : clock.state === "RESOLVED" ? `${incident.slaHours} SLA hours supplied · Case resolved, so the SLA is no longer counted down.`
      : `${incident.slaHours} SLA hours supplied · ${clock.label} (deadline ${formatDeadline(clock.deadline!)}) · ${clock.detail}.`;
  const next = resolved ? "Resolved"
    : plan.checks.length ? "Request or review missing incident evidence"
      : progress.approved ? progress.next?.label || "Review outcome and close case"
        : progress.accepted ? "Approve the accepted plan after the fleet re-check" : `Review and accept the plan: ${plan.title}`;
  const updatedAt = new Date(incident.updatedAt).toISOString();
  const source = sourceEvidence(incident.trackingId);
  const classification = classifyIncident({
    ...incident, sourceReason: source?.reason ?? null,
    evidence: {
      text: `${incident.description} ${incident.customerImpact || ""} ${incident.shipmentStatus}`.toLowerCase(),
      trackingSupplied: Boolean(incident.trackingId), statusKnown: Boolean(incident.shipmentStatus.trim()) && !/^(unknown|not provided)$/i.test(incident.shipmentStatus.trim()),
      sourceRecord: Boolean(source), evidenceOnFile: Boolean(incident.evidences?.length), customerImpact: Boolean(incident.customerImpact?.trim()),
      slaSupplied: incident.slaHours != null, proofOfDelivery: Boolean(source?.proofOfDelivery),
    },
  });
  const savedSecondary = Array.isArray(incident.secondaryImpacts) ? incident.secondaryImpacts.filter((item): item is string => typeof item === "string") : [];
  return {
    id: `${incident.id}:${updatedAt}`, type: "INCIDENT", provider: "deterministic",
    source: incident.intakeSource || "Incident record", sourceTimestamp: incident.reportedAtText || null, analysedAt: updatedAt,
    verification: plan.checks.length ? "REQUIRES_REVIEW" : "VERIFIED", incidentId: incident.id,
    priority, priorityReason, next, plan, review, sla, resolved, category: incident.category,
    classification: { ...classification, secondary: [...new Set([...classification.secondary, ...savedSecondary])] },
    // The stored breakdown is what the backend last decided (including fleet and recovery evidence); fall back to the report text.
    priorityFactors: (readPriorityDetail(incident.priorityDetail) ?? evidencePriority).factors,
    priorityScore: (readPriorityDetail(incident.priorityDetail) ?? evidencePriority).score,
    priorityOverride: (readPriorityDetail(incident.priorityDetail) ?? evidencePriority).override,
    priorityManual: priorityPinned(incident.actions) && !plan.checks.length,
    evidenceIncomplete: priority === "HIGH" && evidenceIncomplete,
    priorityOverridden: incident.priority !== evidencePriority.priority && !plan.checks.length,
    executionStatus: executionStatus(plan, progress, incident.status),
    feasibilityState: plan.checks.length ? "REQUIRES_REVIEW" : incident.feasibilityState || plan.state,
    progress: { approved: progress.approved, accepted: progress.accepted, rejected: progress.rejected, next: progress.next?.id ?? null },
    evidence: {
      issue: incident.description || "An issue description was not supplied.",
      shipmentStatus: incident.shipmentStatus || "Not supplied",
      customerImpact: incident.customerImpact || "Not documented",
      trackingSupplied: Boolean(incident.trackingId),
      supportingRecords: incident.evidences?.length || 0,
    },
  } satisfies AnalysisMeta<"INCIDENT"> & Record<string, unknown>;
}

export function rankIncidents<T extends { incidentNumber: string; status: string; createdAt: Date | string; slaHours: number | null; analysis: Pick<ReturnType<typeof incidentAnalysis>, "priority"> & { priorityScore?: number } }>(incidents: T[], now = new Date()) {
  const score = (priority: string) => incidentPriorityRank[priority as keyof typeof incidentPriorityRank] ?? 3;
  // Ties are broken by the live SLA clock: at-risk or overdue first, then the least time left.
  const clocks = new Map(incidents.map((incident) => [incident, slaStatus(incident, now)]));
  const atRisk = (incident: T) => Number(clocks.get(incident)!.atRisk);
  const left = (incident: T) => clocks.get(incident)!.minutes ?? Infinity;
  return [...incidents].sort((a, b) => Number(a.status === "RESOLVED") - Number(b.status === "RESOLVED")
    || score(a.analysis.priority) - score(b.analysis.priority)
    || (b.analysis.priorityScore ?? 0) - (a.analysis.priorityScore ?? 0)
    || atRisk(b) - atRisk(a)
    || left(a) - left(b)
    || a.incidentNumber.localeCompare(b.incidentNumber));
}

export type IncidentAnalysis = ReturnType<typeof incidentAnalysis>;

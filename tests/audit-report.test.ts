import { describe, expect, it } from "vitest";
import { actionLabel, auditEntry, auditHealth, auditSummary, nextAuditStep, selectionSummary, type AuditIncident } from "../lib/audit-report";
import { buildResolutionPlan, resolutionProgress } from "../lib/resolution-plan";

const base = {
  id: "case-1", organisationId: "org", incidentNumber: "CASE-1", category: "Damaged item", trackingId: "ST-1",
  description: "Damaged item with a crushed carton reported by the depot.", shipmentStatus: "Held", customerImpact: null,
  requiresReview: false, reviewReason: null, slaHours: 6, priority: "MEDIUM", assignedStaff: "Farah Hassan", resolutionNotes: null,
  createdAt: new Date("2026-12-01T00:00:00Z"), updatedAt: new Date("2026-12-01T05:00:00Z"), affectedVehicleId: null, recoveryShipmentIds: null,
  evidences: [{ id: "e1" }], communications: [],
};
const plan = buildResolutionPlan(base);
const at = (minutes: number) => new Date(Date.UTC(2026, 11, 1, 1, minutes));
// History is stored newest first, as the API reads it.
const history = (steps: string[], extra: { actionType: string; details: string }[] = []) => [
  ...extra.map((entry, index) => ({ ...entry, approvalState: "APPROVED", createdAt: at(50 + index), planVersion: 1, simulated: false })).reverse(),
  ...steps.map((id, index) => ({ actionType: id, details: `${id} recorded.`, approvalState: "APPROVED", createdAt: at(10 + index), planVersion: 1, simulated: true })).reverse(),
  { actionType: "APPROVE_PLAN", details: `${plan.key}\nApproved plan v1.`, approvalState: "APPROVED", createdAt: at(2), planVersion: 1, simulated: false },
  { actionType: "ACCEPT_PLAN", details: `${plan.key}\nAccepted plan v1.`, approvalState: "APPROVED", createdAt: at(1), planVersion: 1, simulated: false },
];
const version = {
  version: 1, status: "APPROVED", strategy: plan.title, condition: plan.condition?.id ?? "", selection: { driverId: null, routeId: "RT-07", transferPoint: "HUB-P1, Bay 1" },
  decisionReason: null, acceptedBy: "Logistics demo dispatcher", acceptedAt: at(1), approvedBy: "Logistics demo dispatcher", approvedAt: at(2), closedAt: null,
};

describe("audit report", () => {
  it("summarises the resources a plan froze", () => {
    expect(selectionSummary({ driverId: "DRV-012", vehicleId: "VH-12", routeId: "RT-07", partialDriverId: null })).toEqual(["Driver DRV-012", "Vehicle VH-12", "Route RT-07"]);
    expect(selectionSummary(null)).toEqual([]);
  });

  it("labels steps, decisions and failures", () => {
    expect(actionLabel("APPROVE_PLAN")).toBe("Plan approved");
    expect(actionLabel("RESOLVE")).toBe("Case closed");
    expect(actionLabel("REASSIGN_DRIVER_FAILED")).toMatch(/\(failed\)$/);
    expect(actionLabel("REVALIDATION_FAILED")).toBe("Step blocked by revalidation");
  });

  it("follows the approved plan to its next step and blocks it when revalidation fails", () => {
    const required = plan.steps.filter(({ optional }) => !optional);
    const progress = resolutionProgress(plan, history([required[0].id]));
    const active = { version: 1, status: "APPROVED" };
    expect(nextAuditStep({ plan, progress, active, selectionIssues: [] })).toMatchObject({ id: required[1].id, state: required[1].phase === "monitor" ? "MONITOR" : "READY" });
    const blocked = nextAuditStep({ plan: { ...plan, steps: plan.steps.map((step) => ({ ...step, phase: "execute" as const })) }, progress, active, selectionIssues: ["DRV-012 is unavailable."] });
    expect(blocked).toMatchObject({ state: "BLOCKED", reason: "DRV-012 is unavailable. Replan to continue." });
    expect(auditHealth("progress", blocked, "IN_PROGRESS")).toBe("BLOCKED");
    const done = resolutionProgress(plan, history(required.map(({ id }) => id)));
    expect(nextAuditStep({ plan, progress: done, active, selectionIssues: [] })).toBeNull();
  });

  it("asks for a new approval after a replan", () => {
    const progress = resolutionProgress(plan, [{ actionType: "REPLAN", details: `${plan.key}\nReplanned.`, approvalState: "APPROVED" }, ...history([])]);
    expect(nextAuditStep({ plan, progress, active: null, selectionIssues: [] })).toMatchObject({ state: "APPROVAL", reason: "The previous plan was replanned." });
    expect(nextAuditStep({ plan, progress, active: { version: 2, status: "ACCEPTED" }, selectionIssues: [] })).toMatchObject({ label: "Approve plan v2" });
  });

  it("reports a closed case with its notes, steps and trail", () => {
    const required = plan.steps.filter(({ optional }) => !optional).map(({ id }) => id);
    const incident: AuditIncident = {
      ...base, status: "RESOLVED", resolutionNotes: "Claims team accepted the referral.",
      actions: history(required, [{ actionType: "RESOLVE", details: "Claims team accepted the referral." }]),
      recoveryPlans: [{ ...version, status: "CLOSED", decisionReason: "Case resolved.", closedAt: at(50) }],
    };
    const entry = auditEntry(incident, null)!;
    expect(entry).toMatchObject({ tab: "closed", health: "CLOSED", next: null, done: required.length, total: required.length });
    expect(entry.closure).toMatchObject({ notes: "Claims team accepted the referral.", version: 1, at: at(50).toISOString() });
    expect(entry.plan.selection).toEqual(["Route RT-07", "Transfer at HUB-P1, Bay 1"]);
    expect(entry.trail[0].label).toBe("Plan accepted");
    expect(entry.trail.at(-1)).toMatchObject({ kind: "closed", label: "Case closed" });
    expect(entry.trail[0].detail).toBe("Accepted plan v1.");
    expect(auditSummary([entry], at(60).getTime())).toMatchObject({ closed: 1, closedWeek: 1, progress: 0 });
  });

  it("leaves out cases that never had a plan approved", () => {
    expect(auditEntry({ ...base, status: "OPEN", actions: [], recoveryPlans: [{ ...version, status: "ACCEPTED", approvedAt: null }] }, null)).toBeNull();
  });
});

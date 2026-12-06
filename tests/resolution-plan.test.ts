import { describe, expect, it } from "vitest";
import { buildResolutionPlan, executionStatus, resolutionProgress } from "../lib/resolution-plan";
import { customerReply, documentedCapabilities, executeDemoCaseOperation, sourceEvidence } from "../lib/recovery-evidence";

const planFor = (category: string, extra: Partial<Parameters<typeof buildResolutionPlan>[0]> = {}) => buildResolutionPlan({
  category, trackingId: "TEST-123", description: "Parcel exception reported.",
  shipmentStatus: "In transit", requiresReview: false, reviewReason: null, ...extra,
});
const ids = (category: string, extra?: Partial<Parameters<typeof buildResolutionPlan>[0]>) => planFor(category, extra).steps.map(({ id }) => id);
const decision = (actionType: string, key: string, note = "Reviewed.") => ({ actionType, approvalState: "APPROVED", details: `${key}\n${note}` });
const step = (actionType: string) => ({ actionType, approvalState: "APPROVED", details: `${actionType} recorded.` });

describe("condition-based incident plans", () => {
  it.each([
    ["Delay", ["REVIEW_TRACKING", "REFRESH_TRACKING", "UPDATE_ETA", "MONITOR_DELIVERY"]],
    ["Vehicle breakdown", ["PREPARE_TRANSFER", "REASSIGN_DRIVER", "REROUTE", "UPDATE_ETA", "MONITOR_RECOVERY"]],
    ["Driver unavailable", ["REASSIGN_DRIVER", "UPDATE_ETA", "MONITOR_RECOVERY"]],
    ["Capacity shortage", ["PREPARE_TRANSFER", "ALLOCATE_CAPACITY", "MONITOR_RECOVERY"]],
    ["Wrong address", ["VERIFY_ADDRESS", "REQUEST_CORRECTION", "REQUEST_INTERCEPT"]],
    ["Address query", ["VERIFY_ADDRESS", "REQUEST_CORRECTION", "CONFIRM_DELIVERY_PLAN"]],
    ["Route problem", ["VERIFY_ROUTE_ISSUE", "REROUTE", "UPDATE_ETA"]],
    ["Missing parcel", ["TRACE_PARCEL", "CHECK_LAST_SCAN", "CHECK_POD", "START_INVESTIGATION"]],
    ["Damaged item", ["REQUEST_EVIDENCE", "START_INSPECTION", "REVIEW_CLAIM", "CLAIM_OUTCOME"]],
    ["Failed delivery", ["VERIFY_ADDRESS", "SCHEDULE_REDELIVERY", "ARRANGE_PICKUP"]],
    ["Wrong delivery", ["VERIFY_ADDRESS", "WRONG_DELIVERY_INVESTIGATION"]],
    ["Delivery refused", ["CONFIRM_RETURN_REASON", "REVIEW_RETURN", "RETURN_OUTCOME"]],
  ])("assigns only the applicable actions for %s", (category, expected) => {
    const steps = ids(category);
    expect(steps).toEqual(expect.arrayContaining(expected));
    if (!["Vehicle breakdown", "Driver unavailable"].includes(category)) expect(steps).not.toContain("REASSIGN_DRIVER");
  });

  it("gives breakdown, driver and capacity cases different playbooks", () => {
    expect(ids("Vehicle breakdown")).toContain("REROUTE");
    expect(ids("Driver unavailable")).not.toContain("PREPARE_TRANSFER");
    expect(ids("Capacity shortage")).toContain("ALLOCATE_CAPACITY");
    expect(ids("Capacity shortage")).not.toContain("REASSIGN_DRIVER");
    expect(ids("Address query")).not.toContain("REQUEST_INTERCEPT");
    expect(ids("Route problem")).not.toContain("VERIFY_ADDRESS");
  });

  it("chooses the action-matrix row from the evidence", () => {
    expect(ids("Damaged item", { evidences: [{}] })).toContain("REVIEW_EVIDENCE");
    expect(ids("Damaged item")).toContain("REQUEST_EVIDENCE");
    expect(ids("Failed delivery", { shipmentStatus: "Attempts exhausted" })).toContain("ARRANGE_RETURN");
    expect(ids("Wrong address", { shipmentStatus: "Address locked" })).not.toContain("REQUEST_CORRECTION");
    expect(ids("Delivery refused", { trackingId: "ST-RTN-311", shipmentStatus: "Held for return" })).toContain("ARRANGE_RETURN");
    expect(ids("Damaged packaging", { description: "Mailer scuffed; the item is intact." })).toEqual(["RECORD_GUIDANCE", "APPROVE_MESSAGE"]);
    expect(planFor("Vehicle breakdown", { recoveryCondition: "no-feasible" }).state).toBe("NO_FEASIBLE_OPTION");
  });

  it("blocks unsupported categories", () => {
    expect(planFor("Other").checks).not.toHaveLength(0);
    expect(planFor("constructor").steps.map(({ id }) => id)).toEqual(["REQUEST_INFORMATION", "REFRESH_SOURCE"]);
  });

  it("separates address correction from wrong-delivery investigation and gates operational evidence", () => {
    expect(ids("Wrong address")).not.toContain("WRONG_DELIVERY_INVESTIGATION");
    expect(ids("Wrong delivery")).not.toContain("REQUEST_CORRECTION");
    expect(planFor("Hub congestion").checks.join(" ")).toContain("hub capacity");
    expect(planFor("SLA escalation").checks.join(" ")).toContain("SLA policy");
  });
});

describe("plan lifecycle from case history", () => {
  it("requires Accept before Approve for the same plan", () => {
    const plan = planFor("Delay");
    expect(resolutionProgress(plan, [decision("APPROVE_PLAN", plan.key)]).approved).toBe(false);
    expect(resolutionProgress(plan, [decision("ACCEPT_PLAN", plan.key)]).accepted).toBe(true);
    expect(resolutionProgress(plan, [decision("APPROVE_PLAN", plan.key), decision("ACCEPT_PLAN", plan.key)]).approved).toBe(true);
    expect(resolutionProgress(plan, [decision("APPROVE_PLAN", plan.key), decision("ACCEPT_PLAN", "v4:delay:other")]).approved).toBe(false);
  });

  it("skips an optional step when determining the next required action", () => {
    const plan = planFor("Delay");
    const history = [step("UPDATE_ETA"), step("REVIEW_TRACKING"), decision("APPROVE_PLAN", plan.key), decision("ACCEPT_PLAN", plan.key)];
    expect(resolutionProgress(plan, history).next?.id).toBe("NOTIFY_STAFF");
    expect(resolutionProgress(plan, history).approved).toBe(true);
    expect(resolutionProgress(plan, [{ actionType: "RECLASSIFY", details: "Delay", approvalState: "APPROVED" }, ...history]).approved).toBe(false);
  });

  it("clears approval on edit and reject, and keeps executed results after a replan", () => {
    const plan = planFor("Vehicle breakdown");
    const approved = [decision("APPROVE_PLAN", plan.key), decision("ACCEPT_PLAN", plan.key)];
    expect(resolutionProgress(plan, [step("EDIT_CASE"), ...approved]).approved).toBe(false);
    const rejected = resolutionProgress(plan, [decision("REJECT_PLAN", plan.key, "Wrong driver."), ...approved]);
    expect(rejected.approved).toBe(false);
    expect(rejected.rejected).toBe(true);
    const executed = [step("REASSIGN_DRIVER"), step("PREPARE_TRANSFER"), ...approved];
    const replanned = resolutionProgress(plan, [decision("REPLAN", plan.key, "Driver unavailable."), ...executed]);
    expect(replanned.approved).toBe(false);
    expect([...replanned.completed]).toEqual(expect.arrayContaining(["PREPARE_TRANSFER", "REASSIGN_DRIVER"]));
    const reapproved = resolutionProgress(plan, [...approved, decision("REPLAN", plan.key), ...executed]);
    expect(reapproved.approved).toBe(true);
    expect(reapproved.next?.id).toBe("REROUTE");
    expect(executionStatus(plan, reapproved, "IN_PROGRESS")).toBe("EXECUTING");
    const monitoring = resolutionProgress(plan, [step("APPROVE_MESSAGE"), step("UPDATE_ETA"), step("REROUTE"), ...executed]);
    expect(monitoring.next?.id).toBe("MONITOR_RECOVERY");
    expect(executionStatus(plan, { ...monitoring, approved: true }, "IN_PROGRESS")).toBe("MONITORING");
    expect(executionStatus(plan, resolutionProgress(plan, []), "OPEN")).toBe("AWAITING_APPROVAL");
  });
});

describe("provider evidence", () => {
  it("checks provider permissions and terminal shipment state", () => {
    expect(documentedCapabilities({ trackingId: "ST-DELAY-311", category: "Delay", shipmentStatus: "Held at hub" }).capabilities).not.toContain("driver");
    expect(documentedCapabilities({ trackingId: "ST-ADR-0510", shipmentStatus: "Address locked" }).capabilities).not.toContain("correction");
    expect(documentedCapabilities({ trackingId: "ST-ADR-0510", shipmentStatus: "Delivered" }).capabilities).not.toContain("intercept");
    expect(executeDemoCaseOperation({ trackingId: "ST-RED-0900", shipmentStatus: "Returned" }, "SCHEDULE_REDELIVERY", "Friday")).toHaveProperty("error");
    expect(executeDemoCaseOperation({ trackingId: "ST-RED-0900", shipmentStatus: "Returned to hub" }, "SCHEDULE_REDELIVERY", "Friday")).toHaveProperty("status", "Redelivery scheduled (demo)");
    expect(sourceEvidence("UNKNOWN")).toBeNull();
    expect(customerReply("Missing parcel", "ST-1")).toContain("location is still under review");
  });
});

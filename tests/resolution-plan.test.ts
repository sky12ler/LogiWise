import { describe, expect, it } from "vitest";
import { buildResolutionPlan, resolutionProgress } from "../lib/resolution-plan";
import { customerReply, documentedCapabilities, executeDemoCaseOperation, sourceEvidence } from "../lib/recovery-evidence";

const planFor = (category: string) => buildResolutionPlan({
  category, trackingId: "TEST-123", description: "Parcel exception reported.",
  shipmentStatus: "In transit", requiresReview: false, reviewReason: null,
});

describe("condition-based incident plans", () => {
  it.each([
    ["Delay", ["REFRESH_TRACKING", "REVIEW_TRACKING", "UPDATE_ETA", "MONITOR_DELIVERY"]],
    ["Vehicle breakdown", ["IDENTIFY_LOAD", "CHECK_CAPACITY", "REASSIGN_DRIVER", "MONITOR_RECOVERY"]],
    ["Wrong address", ["VERIFY_ADDRESS", "REQUEST_CORRECTION", "REQUEST_INTERCEPT"]],
    ["Missing parcel", ["TRACE_PARCEL", "CHECK_LAST_SCAN", "CHECK_POD", "START_INVESTIGATION"]],
    ["Damaged item", ["REVIEW_EVIDENCE", "START_INSPECTION", "CLAIM_POLICY_REVIEW", "CLAIM_OUTCOME"]],
    ["Failed delivery", ["VERIFY_ADDRESS", "SCHEDULE_REDELIVERY", "ARRANGE_PICKUP"]],
    ["Wrong delivery", ["VERIFY_ADDRESS", "WRONG_DELIVERY_INVESTIGATION"]],
    ["Delivery refused", ["CONFIRM_RETURN_REASON", "REVIEW_RETURN", "ARRANGE_RETURN", "RETURN_OUTCOME"]],
  ])("assigns only the applicable actions for %s", (category, expected) => {
    const steps = planFor(category).steps.map(({ id }) => id);
    expect(steps).toEqual(expect.arrayContaining(expected));
    if (!["Delay", "Vehicle breakdown"].includes(category)) expect(steps).not.toContain("REASSIGN_DRIVER");
  });

  it("blocks unsupported categories", () => {
    expect(planFor("Other").checks).not.toHaveLength(0);
    expect(planFor("constructor").steps.map(({ id }) => id)).toEqual(["REQUEST_INFORMATION", "REFRESH_SOURCE"]);
  });

  it("separates address correction from wrong-delivery investigation and gates operational evidence", () => {
    expect(planFor("Wrong address").steps.map(({ id }) => id)).not.toContain("WRONG_DELIVERY_INVESTIGATION");
    expect(planFor("Wrong delivery").steps.map(({ id }) => id)).not.toContain("REQUEST_CORRECTION");
    expect(planFor("Hub congestion").checks.join(" ")).toContain("hub capacity");
    expect(planFor("SLA escalation").checks.join(" ")).toContain("SLA policy");
    const prior = [{ actionType: "APPROVE_PLAN", approvalState: "APPROVED", details: "v3:Wrong address or route problem\nReviewed." }];
    expect(resolutionProgress(planFor("Wrong delivery"), prior).approved).toBe(true);
  });

  it("skips an optional step when determining the next required action", () => {
    const plan = planFor("Delay");
    const history = [
      { actionType: "REROUTE", details: "Demo route reviewed.", approvalState: "APPROVED" },
      { actionType: "REVIEW_TRACKING", details: "Tracking checked.", approvalState: "APPROVED" },
      { actionType: "APPROVE_PLAN", details: `${plan.key}\nApproved by staff.`, approvalState: "APPROVED" },
    ];
    expect(resolutionProgress(plan, history).next?.id).toBe("NOTIFY_STAFF");
    expect(resolutionProgress(plan, history).approved).toBe(true);
    expect(resolutionProgress(plan, [
      { actionType: "RECLASSIFY", details: "Delay", approvalState: "APPROVED" }, ...history,
    ]).approved).toBe(false);
  });

  it("preserves previous plan approvals and invalidates them when case facts are edited", () => {
    const plan = planFor("Delay");
    const history = [{ actionType: "APPROVE_PLAN", approvalState: "APPROVED", details: "v2:Delivery delay\nReviewed." }];
    expect(resolutionProgress(plan, history).approved).toBe(true);
    expect(resolutionProgress(plan, [{ actionType: "EDIT_CASE", approvalState: "APPROVED", details: "Corrected facts." }, ...history]).approved).toBe(false);
  });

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

import { describe, expect, it } from "vitest";
import { buildResolutionPlan, resolutionProgress } from "../lib/resolution-plan";

const planFor = (category: string) => buildResolutionPlan({
  category, trackingId: "TEST-123", description: "Parcel exception reported.",
  shipmentStatus: "In transit", requiresReview: false, reviewReason: null,
});

describe("condition-based incident plans", () => {
  it.each([
    ["Delay", ["REVIEW_TRACKING", "REROUTE", "REASSIGN_DRIVER", "UPDATE_ETA", "NOTIFY_STAFF", "APPROVE_MESSAGE", "MONITOR_DELIVERY"]],
    ["Vehicle breakdown", ["IDENTIFY_LOAD", "CHECK_CAPACITY", "REASSIGN_DRIVER", "REROUTE", "UPDATE_ETA"]],
    ["Wrong address", ["VERIFY_ADDRESS", "REVIEW_RECOVERY", "REROUTE", "CONFIRM_DELIVERY_PLAN", "APPROVE_MESSAGE"]],
    ["Missing parcel", ["TRACE_PARCEL", "CHECK_LAST_SCAN", "START_INVESTIGATION", "RECOVERY_REVIEW"]],
    ["Damaged item", ["REVIEW_EVIDENCE", "REVIEW_CLAIM", "APPROVE_MESSAGE", "CLAIM_OUTCOME"]],
    ["Failed delivery", ["VERIFY_ADDRESS", "REVIEW_RECOVERY", "CONFIRM_DELIVERY_PLAN", "APPROVE_MESSAGE"]],
    ["Wrong delivery", ["VERIFY_ADDRESS", "REVIEW_RECOVERY", "CONFIRM_DELIVERY_PLAN", "APPROVE_MESSAGE"]],
  ])("assigns only the applicable actions for %s", (category, expected) => {
    expect(planFor(category).steps.map(({ id }) => id)).toEqual(expected);
  });

  it("blocks unsupported categories", () => {
    expect(planFor("Other").checks).not.toHaveLength(0);
    expect(planFor("constructor").steps).toEqual([]);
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
});

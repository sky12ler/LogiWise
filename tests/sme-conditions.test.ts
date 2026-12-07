import { describe, expect, it } from "vitest";
import { conditionTimeline, latestSellerDecision, sellerDecisionDetail, smeConditions } from "../lib/sme-conditions";
import { sellerQueueRow, type QueueOrder } from "../lib/seller-queue";

const at = (minute: number) => `2026-12-06T10:${String(minute).padStart(2, "0")}:00.000Z`;
const log = (action: string, detail: string, minute: number) => ({ action, detail, createdAt: at(minute) });

describe("SME conditions", () => {
  it("defines all 18 conditions across four categories", () => {
    expect(Object.keys(smeConditions)).toHaveLength(18);
    expect(new Set(Object.values(smeConditions).map(({ category }) => category)).size).toBe(4);
  });

  it("reads the latest seller decision for a condition", () => {
    const actions = [log("SELLER_DECISION", sellerDecisionDetail("ACCEPT", 7), 1), log("SELLER_DECISION", sellerDecisionDetail("REJECT", 7, "Customer agreed to wait"), 2), log("SELLER_DECISION", sellerDecisionDetail("ACCEPT", 3), 3)];
    expect(latestSellerDecision(actions, 7)).toMatchObject({ choice: "REJECT", reason: "Customer agreed to wait" });
    expect(latestSellerDecision(actions, 14)).toBeUndefined();
  });

  it("moves through the unified timeline", () => {
    const base = { condition: 14 as const, actions: [], escalated: false, held: false, implicitAccept: false, waiting: false };
    expect(conditionTimeline(base).reached).toBe(2);
    const accepted = [log("SELLER_DECISION", sellerDecisionDetail("ACCEPT", 14), 1)];
    expect(conditionTimeline({ ...base, actions: accepted }).reached).toBe(3);
    expect(conditionTimeline({ ...base, actions: [...accepted, log("REQUEST_COURIER", "Request a confirmed ETA", 2)] }).reached).toBe(4);
    expect(conditionTimeline({ ...base, implicitAccept: true, waiting: true }).reached).toBe(4);
    expect(conditionTimeline({ ...base, escalated: true }).reached).toBe(6);
    expect(conditionTimeline({ ...base, actions: [log("SELLER_DECISION", sellerDecisionDetail("REJECT", 14, "No"), 1)] })).toMatchObject({ choice: "REJECT", reached: 3, submitted: false });
  });

  it("keeps a rejected recommendation in Needs Attention", () => {
    const order: QueueOrder = {
      courier: "Meteor Parcel", bookingState: "COURIER_SELECTED", financialReview: false, decisions: [],
      actions: [log("SELLER_DECISION", sellerDecisionDetail("REJECT", 7, "Too expensive"), 1)],
      analysis: {
        check: { issues: [{ code: "DEADLINE_CONFLICT" }] }, problems: [], best: null, options: [],
        business: { promise: { status: "CONFLICT" }, financial: { belowThreshold: false, contribution: 2500 } },
        lifecycle: { status: "Tracking unavailable", issues: [], requests: [] }, priority: { attention: true },
      },
    };
    expect(sellerQueueRow(order)).toMatchObject({ condition: 7, decision: "Rejected", resolution: "Needs Attention" });
  });
});

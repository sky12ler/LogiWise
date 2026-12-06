import { describe, expect, it } from "vitest";
import { sellerQueueRow, type QueueOrder } from "../lib/seller-queue";

type Patch = Partial<Omit<QueueOrder, "analysis">> & { analysis?: Partial<QueueOrder["analysis"]> };
const order = (patch: Patch = {}): QueueOrder => {
  const { analysis, ...rest } = patch;
  return {
    courier: "Demo Parcel", bookingState: "COURIER_SELECTED", financialReview: false, decisions: [], ...rest,
    analysis: {
      check: { issues: [] }, problems: [], best: null, options: [],
      business: { promise: { status: "COMPATIBLE" }, financial: { belowThreshold: false, contribution: 2500 } },
      lifecycle: { status: "Tracking unavailable", issues: [], requests: [] },
      priority: { attention: false }, ...analysis,
    },
  };
};

describe("seller priority queue", () => {
  it("asks an unplanned order to compare couriers", () => {
    const row = sellerQueueRow(order({ courier: null, bookingState: "NOT_BOOKED", analysis: { check: { issues: [{ code: "COURIER_REQUIRED" }] }, problems: [{ code: "FINANCIAL_EVIDENCE" }], options: [{ suitability: "VERIFIED" }] } }));
    expect(row).toMatchObject({ issue: "No courier", feasibility: "Suitable quotes available", next: "Compare couriers", decision: "Proposed", execution: "Not Started", resolution: "Needs Attention" });
  });

  it("flags a promise and profit conflict with no option meeting both", () => {
    const row = sellerQueueRow(order({ analysis: {
      check: { issues: [{ code: "DEADLINE_CONFLICT" }] }, options: [{ suitability: "VERIFIED" }],
      business: { promise: { status: "CONFLICT" }, financial: { belowThreshold: true, contribution: 900 } },
      best: { business: { financial: { contribution: 700, belowThreshold: true } } },
    } }));
    expect(row).toMatchObject({ issue: "Promise vs profit", impact: "Deadline and contribution conflict", feasibility: "No option meets both", next: "Review trade-off" });
  });

  it("asks for a weight check on a source conflict", () => {
    expect(sellerQueueRow(order({ analysis: { check: { issues: [{ code: "QUOTED_WEIGHT_CONFLICT" }] } } }))).toMatchObject({ issue: "Source conflict", next: "Verify weight" });
  });

  it("asks for a fresh quote when the quotation expired", () => {
    expect(sellerQueueRow(order({ analysis: { check: { issues: [{ code: "SOURCE_RELIABILITY" }] } } }))).toMatchObject({ issue: "Expired quote", feasibility: "Fresh quote required", next: "Refresh quote" });
  });

  it("tracks a delivery delay through the courier request", () => {
    const delayed = { status: "In transit", issues: [{ code: "DELAY", kind: "eta" as const }], requests: [] as { kind: string; state: string }[] };
    expect(sellerQueueRow(order({ bookingState: "DISPATCHED", analysis: { lifecycle: delayed, priority: { attention: true } } })))
      .toMatchObject({ issue: "Delivery delay", feasibility: "Courier response required", next: "Request ETA", execution: "Confirmed", resolution: "Needs Attention" });
    expect(sellerQueueRow(order({ bookingState: "DISPATCHED", analysis: { lifecycle: { ...delayed, requests: [{ kind: "eta", state: "EXECUTION_PENDING" }] }, priority: { attention: true } } })))
      .toMatchObject({ feasibility: "Courier response pending", execution: "Submitted", resolution: "Monitoring" });
  });

  it("covers booking, damage and return cases", () => {
    const booked = (code: string, kind?: "claims-review" | "return-review") => sellerQueueRow(order({ bookingState: "BOOKED", analysis: { lifecycle: { status: "In transit", issues: [{ code, kind }], requests: [] } } }));
    expect(booked("UNCONFIRMED_BOOKING")).toMatchObject({ issue: "Booking pending", next: "Check booking" });
    expect(booked("DAMAGE", "claims-review")).toMatchObject({ issue: "Damage report", impact: "Possible claims exposure", feasibility: "Evidence incomplete", next: "Request inspection" });
    expect(booked("RETURNED", "return-review")).toMatchObject({ issue: "Returned parcel", feasibility: "Return in progress", next: "Monitor return" });
  });

  it("derives decision and resolution states", () => {
    const at = "2026-12-01T00:00:00.000Z";
    expect(sellerQueueRow(order({ decisions: [{ kind: "SELECT_SERVICE", state: "PENDING_APPROVAL", createdAt: at }] }))).toMatchObject({ issue: "Decision awaiting approval", decision: "Accepted" });
    expect(sellerQueueRow(order({ financialReview: true })).decision).toBe("Replanning");
    expect(sellerQueueRow(order({ manuallyEscalated: true })).resolution).toBe("Escalated");
    expect(sellerQueueRow(order({ bookingState: "DISPATCHED", analysis: { lifecycle: { status: "Delivered", issues: [], requests: [] } } }))).toMatchObject({ issue: "Delivered", resolution: "Resolved" });
  });
});

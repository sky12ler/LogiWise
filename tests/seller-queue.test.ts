import { describe, expect, it } from "vitest";
import { sellerQueueRow, type QueueOrder } from "../lib/seller-queue";

type Patch = Partial<Omit<QueueOrder, "analysis">> & { analysis?: Partial<QueueOrder["analysis"]> };
const order = (patch: Patch = {}): QueueOrder => {
  const { analysis, ...rest } = patch;
  return {
    courier: "Meteor Parcel", bookingState: "COURIER_SELECTED", financialReview: false, decisions: [], ...rest,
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
    expect(row).toMatchObject({ issue: "No courier chosen", feasibility: "Couriers available", next: "Choose courier", decision: "Proposed", execution: "Not Started", resolution: "Needs Attention" });
  });

  it("flags a promise and profit conflict with no option meeting both", () => {
    const row = sellerQueueRow(order({ analysis: {
      check: { issues: [{ code: "DEADLINE_CONFLICT" }] }, options: [{ suitability: "VERIFIED" }],
      business: { promise: { status: "CONFLICT" }, financial: { belowThreshold: true, contribution: 900 } },
      best: { business: { financial: { contribution: 700, belowThreshold: true } } },
    } }));
    expect(row).toMatchObject({ issue: "Will arrive late", impact: "Late and below your profit target", feasibility: "Faster courier lowers profit", next: "Review promise & profit" });
  });

  it("asks for a weight check on a source conflict", () => {
    expect(sellerQueueRow(order({ analysis: { check: { issues: [{ code: "QUOTED_WEIGHT_CONFLICT" }] } } }))).toMatchObject({ issue: "Order details don't match", next: "Verify weight conflict" });
  });

  it("asks for a fresh quote when the quotation expired", () => {
    expect(sellerQueueRow(order({ analysis: { check: { issues: [{ code: "SOURCE_RELIABILITY" }] } } }))).toMatchObject({ issue: "Shipping price expired", feasibility: "Get a new price first", next: "Get new price" });
  });

  it("tracks a delivery delay through the courier request", () => {
    const delayed = { status: "In transit", issues: [{ code: "DELAY", kind: "eta" as const }], requests: [] as { kind: string; state: string }[] };
    expect(sellerQueueRow(order({ bookingState: "DISPATCHED", analysis: { lifecycle: delayed, priority: { attention: true } } })))
      .toMatchObject({ issue: "Courier delay", feasibility: "Courier not contacted yet", next: "Review delay resolution", execution: "Confirmed", resolution: "Needs Attention" });
    expect(sellerQueueRow(order({ bookingState: "DISPATCHED", analysis: { lifecycle: { ...delayed, requests: [{ kind: "eta", state: "EXECUTION_PENDING" }] }, priority: { attention: true } } })))
      .toMatchObject({ feasibility: "Waiting for the courier's reply", execution: "Submitted", resolution: "Monitoring" });
  });

  it("covers booking, damage and return cases", () => {
    const booked = (code: string, kind?: "claims-review" | "return-review") => sellerQueueRow(order({ bookingState: "BOOKED", analysis: { lifecycle: { status: "In transit", issues: [{ code, kind }], requests: [] } } }));
    expect(booked("UNCONFIRMED_BOOKING")).toMatchObject({ issue: "Waiting for booking confirmation", next: "Check booking status" });
    expect(booked("DAMAGE", "claims-review")).toMatchObject({ issue: "Parcel damaged", impact: "You may need to make a claim", feasibility: "Photos or proof needed", next: "Review damage case" });
    expect(booked("RETURNED", "return-review")).toMatchObject({ issue: "Parcel being sent back", feasibility: "Return is on the way", next: "Ask about the return" });
  });

  it("derives decision and resolution states", () => {
    const at = "2026-12-01T00:00:00.000Z";
    expect(sellerQueueRow(order({ decisions: [{ kind: "SELECT_SERVICE", state: "PENDING_APPROVAL", createdAt: at }] }))).toMatchObject({ issue: "Your choice needs confirming", decision: "Accepted" });
    expect(sellerQueueRow(order({ financialReview: true })).decision).toBe("Replanning");
    expect(sellerQueueRow(order({ manuallyEscalated: true })).resolution).toBe("Escalated");
    expect(sellerQueueRow(order({ bookingState: "DISPATCHED", analysis: { lifecycle: { status: "Delivered", issues: [], requests: [] } } }))).toMatchObject({ issue: "Delivered", resolution: "Resolved" });
  });
  it("classifies orders into the two shipping stages without re-offering booking", () => {
    const lifecycle = (code?: string) => ({ status: "In transit", issues: code ? [{ code }] : [], requests: [] });
    expect(sellerQueueRow(order()).phase).toBe("BEFORE_BOOKING");
    const shipping = [sellerQueueRow(order({ bookingState: "BOOKING_PENDING", analysis: { lifecycle: lifecycle("UNCONFIRMED_BOOKING") } })),
      sellerQueueRow(order({ bookingState: "DISPATCHED", analysis: { lifecycle: lifecycle() } })),
      sellerQueueRow(order({ bookingState: "BOOKED", analysis: { lifecycle: lifecycle("PICKUP_WINDOW") } }))];
    for (const row of shipping) expect(row).toMatchObject({ phase: "DURING_SHIPPING" });
    for (const code of ["DELAY", "FAILED_ATTEMPT", "DAMAGE", "RETURNED"]) {
      expect(sellerQueueRow(order({ bookingState: "DISPATCHED", analysis: { lifecycle: lifecycle(code) } }))).toMatchObject({ phase: "DURING_SHIPPING", resolution: "Needs Attention" });
    }
    for (const row of [...shipping, sellerQueueRow(order({ bookingState: "DISPATCHED", analysis: { lifecycle: lifecycle("DELAY") } }))]) expect(row.next).not.toBe("Book courier");
  });
});

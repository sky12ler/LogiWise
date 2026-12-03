import { describe, expect, it } from "vitest";
import { canChangeService, demoQuotations, orderInput, verifyOrder, type OrderFacts } from "../lib/shipping-readiness";
import { parseCsv } from "../lib/csv";

const now = new Date("2026-12-03T02:00:00Z");
const [standard, express] = demoQuotations(now);
const sample: OrderFacts = {
  destination: "George Town", postcode: "10200", weightKg: 2, lengthCm: 30, widthCm: 20, heightCm: 10,
  parcelCategory: "General goods", requiredBy: new Date("2026-12-05T15:59:59Z"), budget: null,
  courier: standard.courier, serviceCode: standard.code, quote: standard,
  bookingState: "COURIER_SELECTED", bookingReference: null, manuallyEscalated: false,
};
const issues = (changes: Partial<OrderFacts>) => verifyOrder({ ...sample, ...changes }, now).issues.map(({ code }) => code);

describe("shipping readiness", () => {
  it("finds a deadline conflict for the existing courier and verifies a faster service", () => {
    expect(issues({})).toEqual(["DEADLINE_CONFLICT"]);
    expect(verifyOrder({ ...sample, quote: express, serviceCode: express.code }, now).readiness).toBe("READY_FOR_DISPATCH_REVIEW");
  });

  it("separates unselected couriers from incomplete orders", () => {
    const unselected = { courier: null, serviceCode: null, quote: null, bookingState: "NOT_BOOKED" };
    expect(verifyOrder({ ...sample, ...unselected }, now).readiness).toBe("ATTENTION_REQUIRED");
    expect(verifyOrder({ ...sample, ...unselected, postcode: null }, now).readiness).toBe("REQUIRES_REVIEW");
  });

  it("checks dimensions, coverage, weight, and supported parcel category", () => {
    expect(issues({ lengthCm: null })).toContain("ORDER_COMPLETENESS");
    expect(issues({ postcode: "88000", weightKg: 20, parcelCategory: "Perishable goods" })).toContain("SERVICE_ELIGIBILITY");
  });

  it("requires review for contradictory totals and expired quotes", () => {
    expect(issues({ quote: { ...standard, total: 3 } })).toContain("CHARGE_DISCREPANCY");
    expect(issues({ quote: { ...standard, expiresAt: now.toISOString() } })).toContain("SOURCE_RELIABILITY");
  });

  it("flags verified over-budget charges without penalising an unspecified budget", () => {
    expect(issues({ budget: 9 })).toContain("BUDGET_CONFLICT");
    expect(issues({ budget: null })).not.toContain("BUDGET_CONFLICT");
    expect(issues({ budget: 9, quote: { ...standard, total: 80 } })).not.toContain("BUDGET_CONFLICT");
  });

  it("requires review for pending or contradictory bookings and locks handovers", () => {
    expect(issues({ bookingState: "BOOKING_PENDING" })).toContain("BOOKING_INCONSISTENCY");
    expect(issues({ bookingState: "BOOKED" })).toContain("BOOKING_INCONSISTENCY");
    expect(canChangeService("HANDED_OVER")).toBe(false);
    expect(canChangeService("DISPATCHED")).toBe(false);
  });

  it("retains incomplete CSV rows for review and understands quoted fields", () => {
    const [row] = parseCsv('orderNumber,recipient,destination\nA01,"Tan, Amelia","George Town"', ["orderNumber"]);
    expect(row.values.recipient).toBe("Tan, Amelia");
    const parsed = orderInput.parse(row.values);
    expect(parsed.weightKg).toBeNull();
    expect(parsed.postcode).toBeNull();
    expect(() => parseCsv("trackingId\nST101", ["orderNumber"])).toThrow("Missing CSV columns");
  });
});

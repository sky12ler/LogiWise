import { describe, expect, it } from "vitest";
import { assessBusiness, businessInput, calculateContribution, canRevisePromise, verifyPromise, type BusinessOrder } from "../lib/order-business";
import { evidenceKey } from "../lib/decision-evidence";
import { demoQuotations } from "../lib/shipping-readiness";

const now = new Date("2026-12-03T06:00:00.000Z");
const [standard, express] = demoQuotations(now);
const input = {
  sellingPrice: "100.00", discount: "0", customerShipping: "0", productCost: "60",
  packagingCost: "5", marketplaceFees: "0", paymentFees: "0", otherCosts: "0",
  commitmentType: "SELLER", commitmentSource: "Confirmed order", promisedBy: "2026-12-04",
};
const facts = (changes: Record<string, unknown> = {}) => businessInput.parse({ ...input, ...changes });
const order = (changes: Partial<BusinessOrder> = {}): BusinessOrder => ({
  destination: "Shah Alam", postcode: "40000", weightKg: 2, lengthCm: 30, widthCm: 20, heightCm: 15, parcelCategory: "General goods",
  budget: 40, requiredBy: null, courier: standard.courier, serviceCode: standard.code, quote: standard,
  bookingState: "COURIER_SELECTED", bookingReference: null, manuallyEscalated: false, business: facts(), ...changes,
});

describe("verified order contribution", () => {
  it("includes discounts, customer-paid shipping and both fee categories", () => {
    const result = calculateContribution(facts({ discount: "5", customerShipping: "4", marketplaceFees: "2.25", paymentFees: "1.75" }), 800);
    expect(result).toMatchObject({ completeness: "COMPLETE", revenue: 9900, recordedCosts: 7700, contribution: 2200, margin: 22.22 });
  });
  it("rounds each entered MYR amount to sen without binary floating-point drift", () => {
    const parsed = facts({ productCost: "1.005", packagingCost: "0.105" });
    expect(parsed.productCost).toBe(101);
    expect(parsed.packagingCost).toBe(11);
    expect(calculateContribution(parsed, 800).contribution).toBe(9088);
  });
  it("keeps missing costs unknown and never supplies a partial contribution total", () => {
    const result = calculateContribution(facts({ productCost: null }), 800);
    expect(result).toMatchObject({ completeness: "PARTIAL", contribution: null, margin: null });
    expect(result.missing).toContain("Product cost");
    expect(calculateContribution(facts({ otherCosts: null }), null).missing).toContain("Other fulfilment costs");
    expect(calculateContribution(facts({ currency: "SGD" }), 800).contribution).toBeNull();
  });
  it("shows contribution for zero revenue and leaves the margin undefined", () => {
    expect(calculateContribution(facts({ sellingPrice: "0" }), 800)).toMatchObject({ revenue: 0, contribution: -7300, margin: null });
  });
  it("treats greater-than-price discounts as contradictory", () => {
    expect(calculateContribution(facts({ discount: "101" }), 800)).toMatchObject({ completeness: "UNVERIFIED", contribution: null });
  });
  it("compares candidate charges without carrying over already recorded shipping", () => {
    const business = facts({ sellerShipping: "8", minimumMargin: "22.50" });
    const current = calculateContribution(business, 1500);
    const alternative = calculateContribution(business, 1500, true);
    expect(current).toMatchObject({ contribution: 2700, belowThreshold: false });
    expect(alternative).toMatchObject({ contribution: 2000, belowThreshold: true });
    expect(alternative.contribution! - current.contribution!).toBe(-700);
  });
  it("deducts refunds once and uses a separate surcharge only when the shipping basis is itemised", () => {
    const gross = facts({ discount: "5", refundTreatment: "ADDITIONAL", refund: "10", sellerShipping: "8", shippingSurcharge: "2", shippingCostBasis: "BASE_PLUS_SURCHARGE" });
    expect(calculateContribution(gross)).toMatchObject({ revenue: 8500, shipping: 1000, contribution: 1000 });
    const net = facts({ sellingPrice: "85", revenueBasis: "NET_AFTER_ADJUSTMENTS", discount: "5", refund: "10", sellerShipping: "10", shippingSurcharge: "2" });
    expect(calculateContribution(net)).toMatchObject({ revenue: 8500, shipping: 1000, contribution: 1000 });
    expect(calculateContribution(facts({ refundTreatment: "ADDITIONAL" }), 800).missing).toContain("Applicable refund amount");
  });
});

describe("promise and approval evidence", () => {
  it("distinguishes an incompatible ETA, a window crossing the date, and a compatible estimate", () => {
    expect(verifyPromise(order(), now).status).toBe("CONFLICT");
    expect(verifyPromise(order({ business: facts({ promisedBy: "2026-12-06" }) }), now).status).toBe("AT_RISK");
    expect(verifyPromise(order({ quote: express, serviceCode: express.code }), now).status).toBe("COMPATIBLE");
  });
  it("requires evidence for ETA, date, booking and service eligibility", () => {
    expect(verifyPromise(order({ quote: { ...standard, minDays: null } }), now).status).toBe("UNVERIFIED");
    expect(verifyPromise(order({ business: facts({ promisedBy: null }) }), now).status).toBe("UNVERIFIED");
    expect(verifyPromise(order({ quote: { ...standard, expiresAt: now.toISOString() } }), now).status).toBe("UNVERIFIED");
    expect(verifyPromise(order({ quote: express, serviceCode: express.code, bookingState: "BOOKING_PENDING" }), now).status).toBe("UNVERIFIED");
    expect(verifyPromise(order({ quote: express, serviceCode: express.code, weightKg: 99 }), now).status).toBe("CONFLICT");
    expect(verifyPromise(order({ quote: null, courier: null, serviceCode: null }), now).status).toBe("UNVERIFIED");
  });
  it("identifies marketplace constraints and changes the approval fingerprint when the quote changes", () => {
    expect(canRevisePromise(facts({ commitmentType: "MARKETPLACE" }))).toBe(false);
    const previous = { ...order(), held: false };
    const changed = { ...previous, quote: { ...standard, total: standard.total + 3, surcharge: standard.surcharge + 3 } };
    expect(evidenceKey(changed)).not.toBe(evidenceKey(previous));
    expect(evidenceKey({ ...previous })).toBe(evidenceKey(previous));
  });
  it("keeps unknown evidence out of high financial priority", () => {
    const incomplete = order({ business: facts({ productCost: null, promisedBy: null, minimumContribution: "85" }) });
    expect(assessBusiness(incomplete, now).priority).toBe("NORMAL");
    expect(assessBusiness(order({ business: facts({ promisedBy: null, minimumContribution: "85" }) }), now).priority).toBe("HIGH");
  });
});

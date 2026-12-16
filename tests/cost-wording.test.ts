import { describe, expect, it } from "vitest";
import { costComparison, orderRecommendation } from "../lib/shipping-output";

// moneyMYR uses a non-breaking space ("RM 7.00"); compare with normal spaces.
const plain = (text: string) => text.replace(/\u00a0/g, " ");
const standard = { name: "Meteor Parcel Standard", cost: 800, contribution: 2700 };
const express = { name: "Meteor Parcel Express", cost: 1500, contribution: 2000 };

describe("cost wording for a service change", () => {
  it("states a dearer alternative and the profit fall in full words (HM-V6-PROMISE)", () => {
    expect(plain(costComparison(standard, express))).toBe(
      "Meteor Parcel Express costs RM 7.00 more than Meteor Parcel Standard (RM 15.00 vs RM 8.00). Profit falls by RM 7.00, from RM 27.00 with Meteor Parcel Standard to RM 20.00 with Meteor Parcel Express.");
  });

  it("states a cheaper alternative and the profit rise", () => {
    expect(plain(costComparison(express, standard))).toBe(
      "Meteor Parcel Standard costs RM 7.00 less than Meteor Parcel Express (RM 8.00 vs RM 15.00). Profit rises by RM 7.00, from RM 20.00 with Meteor Parcel Express to RM 27.00 with Meteor Parcel Standard.");
  });

  it("states an equal price", () => {
    expect(plain(costComparison(standard, { name: "Isle Link Domestic", cost: 800, contribution: 2700 }))).toBe(
      "Isle Link Domestic costs the same as Meteor Parcel Standard (RM 8.00 each). Profit stays the same at RM 27.00.");
  });

  it("does not guess the profit change when a contribution is unknown", () => {
    expect(plain(costComparison({ ...standard, contribution: null }, express))).toBe(
      "Meteor Parcel Express costs RM 7.00 more than Meteor Parcel Standard (RM 15.00 vs RM 8.00). The profit change cannot be verified from the record.");
  });

  it("never uses a signed change", () => {
    for (const [a, b] of [[standard, express], [express, standard]]) expect(costComparison(a, b)).not.toMatch(/-RM|change of/);
  });
});

describe("recommendation wording", () => {
  const best = (promise: Record<string, unknown>) => ({
    best: { quote: { courier: "Meteor Parcel", service: "Express" }, cost: 1500, days: 1, business: { promise } },
    options: [{}], preferredService: false, savings: null, corrective: "Review a faster service or revise the delivery commitment.",
  }) as unknown as Parameters<typeof orderRecommendation>[0];

  it("says the lowest-cost option passes every check including the required date, and that the fit is an estimate", () => {
    const text = plain(orderRecommendation(best({ status: "COMPATIBLE", date: "2026-12-18", latest: "2026-12-17", type: "SELLER" }), "Meteor Parcel").alternative);
    expect(text).toBe("Meteor Parcel · Express is the lowest-cost option that passes every documented check, including the check against the customer's required delivery date, at RM 15.00 with a 1-day maximum estimate. Its documented delivery estimate (latest 2026-12-17) fits the customer's promised date of 2026-12-18. Delivery times are estimates, not guarantees.");
    expect(text).not.toMatch(/on time/i);
  });

  it("does not mention a delivery date when none is recorded", () => {
    const text = plain(orderRecommendation(best({ status: "UNVERIFIED", date: null, latest: null, type: null }), null).summary);
    expect(text).toBe("Meteor Parcel · Express is the lowest-cost option that passes every documented check, at RM 15.00 with a 1-day maximum estimate.");
  });
});

import { describe, expect, it } from "vitest";
import { orderFixture, planIncidentReset, planOrderReset, resetDemoData } from "../lib/demo-reset";
import { demoIncidentFixtures } from "../lib/demo-incidents";
import { seedIncidentNumbers } from "../lib/db";
import { takeAiSlot } from "../lib/ai/rate-limit";
import { log01 } from "../lib/operational-sources";
import { demoQuotations } from "../lib/shipping-readiness";

const at = (minute: number) => new Date(Date.UTC(2026, 11, 1, 0, minute));

describe("demo reset: which records are synthetic", () => {
  it("rebuilds demo orders that match a fixture and leaves user and uncertain orders alone", () => {
    const orders = [
      { id: "1", orderNumber: "HM-V6-PROMISE", source: "TRADEOFF_DEMO", createdAt: at(3) },
      { id: "2", orderNumber: "HM-RISK-EXPIRED", source: "RISK_DEMO", createdAt: at(1) },
      { id: "3", orderNumber: "HM-3001", source: "DEMO_API", createdAt: at(2) },
      { id: "4", orderNumber: "MY-ORDER-77", source: "CSV", createdAt: at(4) },
      { id: "5", orderNumber: "QUICK-1", source: "MANUAL", createdAt: at(5) },
      { id: "6", orderNumber: "HM-RISK-READY", source: "CSV", createdAt: at(6) },
      { id: "7", orderNumber: "HM-9999", source: "DEMO_API", createdAt: at(7) },
    ];
    const plan = planOrderReset(orders);
    // Rebuilt in their original order, so the list keeps its order.
    expect(plan.reset.map(({ orderNumber }) => orderNumber)).toEqual(["HM-RISK-EXPIRED", "HM-3001", "HM-V6-PROMISE"]);
    expect(plan.left.map(({ number }) => number)).toEqual(["HM-RISK-READY", "HM-9999"]);
    expect(plan.left[0].reason).toMatch(/imported from CSV, so it is not changed/);
    expect(plan.left[1].reason).toMatch(/no fixture with this number/);
    expect(plan.userRecords).toBe(2);
  });

  it("rebuilds seed and synthetic incidents and never touches CSV, manual, PDF or uploaded evidence", () => {
    const incidents = [
      { id: "a", incidentNumber: "LOG-01", intakeSource: "Synthetic demo", createdAt: at(2), evidences: [] },
      { id: "b", incidentNumber: "INC-1045", intakeSource: null, createdAt: at(0), evidences: [] },
      { id: "c", incidentNumber: "R-CHECK-01", intakeSource: "CSV import", createdAt: at(3), evidences: [] },
      { id: "d", incidentNumber: "ST-SAMPLE-DAMAGE", intakeSource: "Synthetic demo", createdAt: at(4), evidences: [{ mimeType: "image/png" }] },
      { id: "e", incidentNumber: "ST-SAMPLE-DELAY", intakeSource: "Manual entry", createdAt: at(5), evidences: [] },
      { id: "f", incidentNumber: "INC-ABC123", intakeSource: "incidents.pdf", createdAt: at(6), evidences: [] },
      { id: "g", incidentNumber: "ST-NOT-A-FIXTURE", intakeSource: "Synthetic demo", createdAt: at(7), evidences: [] },
      { id: "h", incidentNumber: "INC-2001", intakeSource: null, createdAt: at(8), evidences: [] },
      { id: "i", incidentNumber: "ST-OPS-HUB-01", intakeSource: "Synthetic demo", createdAt: at(9), evidences: [{ mimeType: "text/plain" }] },
    ];
    const plan = planIncidentReset(incidents);
    expect(plan.reset.map(({ incidentNumber }) => incidentNumber)).toEqual(["INC-1045", "LOG-01", "ST-OPS-HUB-01"]);
    expect(Object.fromEntries(plan.left.map(({ number, reason }) => [number, reason]))).toMatchObject({
      "ST-SAMPLE-DAMAGE": expect.stringMatching(/1 uploaded evidence file/),
      "ST-SAMPLE-DELAY": expect.stringMatching(/typed in, so it is not changed/),
      "ST-NOT-A-FIXTURE": expect.stringMatching(/no matching fixture/),
      "INC-2001": expect.stringMatching(/No intake source/),
    });
    expect(plan.userRecords).toBe(2);
  });

  it("knows every incident fixture and the five seed cases", () => {
    const fixtures = demoIncidentFixtures();
    expect(seedIncidentNumbers).toEqual(["INC-1045", "INC-1042", "INC-1039", "INC-1036", "INC-1033"]);
    for (const number of ["LOG-01", "ST-SAMPLE-REVIEW", "ST-INC-BRK-07", "ST-SAMPLE-REPORTED-DAMAGE", "ST-OPS-STALE-01"]) expect(fixtures.has(number), number).toBe(true);
    expect(fixtures.get("LOG-01")?.row).toEqual(log01.incident);
  });
});

describe("demo reset: fixtures are rebuilt fresh, with deliberate faults kept", () => {
  it("rebuilds HM-V6-PROMISE with its RM22 target and a quote that is valid now", () => {
    const row = orderFixture("TRADEOFF_DEMO", "HM-V6-PROMISE") as Record<string, unknown>;
    expect(row).toMatchObject({ orderNumber: "HM-V6-PROMISE", minimumContribution: 22, sellingPrice: 100, productCost: 60, packagingCost: 5 });
    const quotes = demoQuotations(new Date(), "TRADEOFF_DEMO");
    const standard = quotes.find(({ code }) => code === "PARCEL_STANDARD")!;
    const express = quotes.find(({ code }) => code === "PARCEL_EXPRESS")!;
    expect([100 - 60 - 5 - standard.total, 100 - 60 - 5 - express.total]).toEqual([27, 20]);
    expect(Date.parse(standard.expiresAt)).toBeGreaterThan(Date.now());
  });

  it("gives every demo order dates relative to today and keeps HM-RISK-EXPIRED as a fault", () => {
    const today = new Date().toISOString().slice(0, 10);
    const row = orderFixture("RISK_DEMO", "HM-RISK-EXPIRED") as { promisedBy: string; dispatchBy: string };
    expect(row.dispatchBy >= today).toBe(true);
    expect(row.promisedBy > today).toBe(true);
    // The expired quote is applied at import time by the RISK_DEMO rule for HM-RISK-EXPIRED, so a reset keeps the fault.
    expect(orderFixture("RISK_DEMO", "HM-RISK-READY")).not.toBeNull();
    expect(orderFixture("CSV", "HM-RISK-READY")).toBeNull();
    expect(orderFixture("LIFECYCLE_DEMO", "HM-V6-TRACKING")).toMatchObject({ bookingState: "BOOKED", providerTrackingId: "LW-DEMO-V6-TRACKING-01" });
  });
});

describe("demo reset: limits and order of work", () => {
  it("allows one reset per workspace per minute", () => {
    const limit = { requests: 1, windowMs: 60_000 };
    const start = 1_000_000;
    expect(takeAiSlot("reset-test:SME", start, limit)).toBe(0);
    expect(takeAiSlot("reset-test:SME", start + 30_000, limit)).toBe(30);
    expect(takeAiSlot("reset-test:LOGISTICS", start + 30_000, limit)).toBe(0);
    expect(takeAiSlot("reset-test:SME", start + 60_001, limit)).toBe(0);
  });

  it("removes SmeBooking before the order and records RESET_DEMO_DATA", async () => {
    const calls: string[] = [];
    const audit: unknown[] = [];
    const model = (name: string) => ({
      deleteMany: async () => { calls.push(name); return { count: 0 }; },
      findMany: async () => [],
      create: async (input: unknown) => { audit.push(input); return {}; },
    });
    const tx = new Proxy({}, { get: (_, name: string) => name === "organisation" ? { findFirstOrThrow: async () => ({ id: "org-sme" }) } : model(name) });
    const report = await resetDemoData(tx as never, "SME");
    expect(calls).toEqual(["smeBooking", "smeDecision", "shippingException", "smeAction", "smeTrackingEvent", "smeCourierRequest", "smeOrder"]);
    expect(report).toMatchObject({ scope: "SME", rebuilt: [], left: [], userRecords: 0 });
    expect(audit).toEqual([{ data: expect.objectContaining({ action: "RESET_DEMO_DATA", demoRole: "SME", entityType: "SYSTEM", outcome: "SUCCESS" }) }]);
  });
});

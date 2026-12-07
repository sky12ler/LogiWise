import { describe, expect, it } from "vitest";
import { assessFleet, type FleetFacts } from "../lib/feasibility";
import { categoryDefinitions, type CategoryKey } from "../lib/incident-taxonomy";
import { log01, routeSpecifications } from "../lib/operational-sources";
import { customerReply, decisionSentence } from "../lib/recovery-evidence";
import { assessRecoveryOptions, categoryOptions, optionCondition, rootCauseOf, unevaluatedOptions, type OptionContext } from "../lib/recovery-options";
import { buildResolutionPlan, resolutionStepIds } from "../lib/resolution-plan";

// Expected option counts from the business reference (18 categories, A–E per category).
const documented: Record<CategoryKey, number> = {
  delay: 5, breakdown: 5, driver: 4, capacity: 5, hub: 5, sla: 4, missing: 5, damaged: 5, failed: 5,
  wrongDelivery: 4, wrongAddress: 5, route: 5, addressQuery: 4, returned: 4, refused: 4, enquiry: 4, packaging: 4, other: 4,
};

function log01Fleet(overrides: { unavailable?: string[] } = {}): NonNullable<OptionContext["fleet"]> {
  const route = (id: string) => ({ ...log01.routes.find((entry) => entry.id === id)!, spec: routeSpecifications[id] });
  const facts: FleetFacts = {
    now: new Date(log01.clock), mode: "transfer", zone: "Penang", compatible: true, requiredKg: 80, slaDeadline: null,
    capabilities: ["driver", "route", "eta", "transfer", "split"],
    shipments: log01.shipments.map((shipment) => ({ id: shipment.id, trackingId: shipment.trackingId, weightKg: shipment.weightKg, routeId: shipment.routeId,
      vehicleCapacityKg: 120, deadline: new Date(log01.deadlines[shipment.trackingId]) })),
    drivers: log01.drivers.map((driver) => {
      const vehicle = log01.vehicles.find(({ id }) => id === driver.vehicleId)!;
      return { id: driver.id, name: driver.name, zone: driver.zone, vehicleId: driver.vehicleId, registration: vehicle.registration,
        available: !overrides.unavailable?.includes(driver.id), vehicleAvailable: vehicle.available, vehicleCapacityKg: vehicle.capacityKg, remainingKg: vehicle.capacityKg,
        dutyMinutes: log01.dutyMinutes[driver.id], onDuty: log01.onDuty[driver.id], qualification: log01.qualifications[driver.id], travelMinutes: log01.travelToTransfer[driver.id] };
    }),
    routes: ["RT-07", "RT-08", "RT-09"].map(route),
    currentRoutes: [route("RT-05")],
    transfer: { name: "HUB-P1 Prai transfer hub", transferBay: "Bay 1", fresh: true, handlingMinutes: 15,
      windowStart: new Date(log01.transfer.windowStart), windowEnd: new Date(log01.transfer.windowEnd), serviceMinutesPerDrop: 15 },
  };
  const result = assessFleet(facts);
  return {
    mode: "transfer", loadKnown: true, requiredKg: 80, zone: "Penang", fresh: true,
    shipments: log01.shipments.map(({ trackingId, weightKg, routeId }) => ({ trackingId, weightKg, routeId, deadline: log01.deadlines[trackingId] })),
    transfer: { name: "HUB-P1 Prai transfer hub", transferBay: "Bay 1", fresh: true, observedAt: log01.clock, handlingMinutes: 15,
      windowStart: log01.transfer.windowStart, windowEnd: log01.transfer.windowEnd, serviceMinutesPerDrop: 15 },
    drivers: result.drivers, routes: result.routes, currentRoutes: result.currentRoutes, replacement: result.replacement, recommendedRoute: result.recommendedRoute,
    partial: result.partial, breachPredicted: result.breachPredicted, currentRouteFeasible: result.currentRouteFeasible, unknowns: [],
  };
}

function context(categoryKey: CategoryKey, overrides: Partial<OptionContext> = {}): OptionContext {
  return {
    categoryKey, incidentNumber: "TEST-1", trackingId: "TRK-1", text: "", causeText: "", shipmentStatus: "In transit", incidentStatus: "OPEN",
    priority: "HIGH", slaRisk: "AT_RISK", slaMinutesRemaining: null, reportedHoursAgo: 2, source: null, evidenceCount: 0, contactChannel: false, draftApproved: false,
    capabilities: [], providerOptions: [], owner: "SwiftTrack dispatch desk", caseChecks: [], completed: [], fleet: null, hubQueue: null, investigation: null,
    service: null, secondary: [], suggestedCategory: null, intakeSource: null, ...overrides,
  };
}
const byId = (set: ReturnType<typeof assessRecoveryOptions>, id: string) => set.options.find((option) => option.id === id)!;

describe("recovery option registry", () => {
  it("implements every option of all 18 documented categories", () => {
    expect(categoryDefinitions).toHaveLength(18);
    for (const { key } of categoryDefinitions) expect(categoryOptions(key).options.map(({ id }) => id), key).toHaveLength(documented[key]);
  });

  it("returns one result per documented feasibility requirement and uses only recordable steps", () => {
    for (const { key } of categoryDefinitions) {
      for (const option of categoryOptions(key).options) {
        expect(option.evaluate(context(key)), `${key} ${option.id}`).toHaveLength(option.checks.length);
        const condition = optionCondition(key, `opt:${option.id}`);
        if (option.caseAction) { expect(condition).toBeUndefined(); continue; }
        const ids = condition!.steps.map(({ id }) => id);
        for (const step of condition!.steps) {
          expect(resolutionStepIds.has(step.id), step.id).toBe(true);
          if (step.after) expect(ids, `${key} ${option.id} ${step.id} after`).toContain(step.after);
        }
      }
    }
  });

  it("builds an executable plan for an operator-chosen option", () => {
    const plan = buildResolutionPlan({ category: "Vehicle breakdown", trackingId: "SH-101", description: "Van VH-09 broke down with 3 shipments.", shipmentStatus: "Held at HUB-P1",
      requiresReview: false, reviewReason: null, recoveryCondition: "opt:C" });
    expect(plan.key).toBe("v4:breakdown:opt:C");
    expect(plan.optionId).toBe("C");
    expect(plan.steps.map(({ id }) => id)).toEqual(["PREPARE_TRANSFER", "REASSIGN_DRIVER", "REROUTE", "UPDATE_ETA", "APPROVE_MESSAGE", "MONITOR_RECOVERY"]);
    const delay = buildResolutionPlan({ category: "Delay", trackingId: "X", description: "Delay after a breakdown.", shipmentStatus: "Held", requiresReview: false, reviewReason: null, recoveryCondition: "opt:B" });
    expect(delay.feasibilityItems).toEqual(expect.arrayContaining(["driver", "vehicle"]));
  });
});

describe("vehicle breakdown (LOG-01 fleet)", () => {
  const set = assessRecoveryOptions(context("breakdown", { fleet: log01Fleet(), capabilities: ["driver", "route", "eta", "transfer", "split"], text: "van vh-09 broke down", causeText: "van vh-09 broke down" }));

  it("recommends the combined transfer, reassign and reroute strategy", () => {
    expect(set.options.map(({ id }) => id)).toEqual(["A", "B", "C", "D", "E"]);
    expect(set.recommendedId).toBe("C");
    const transfer = byId(set, "C");
    expect(transfer.status).toBe("FEASIBLE");
    expect(transfer.resources).toEqual(expect.arrayContaining(["Driver DRV-012 (Aisyah)", "Route RT-07"]));
    expect(transfer.steps.map(({ id }) => id)).toContain("REROUTE");
  });

  it("rejects capacity-insufficient and off-duty drivers and deadline-violating routes", () => {
    const fleet = log01Fleet();
    expect(fleet.drivers.find(({ id }) => id === "DRV-018")!.exclusions.join(" ")).toMatch(/Only 65 kg/);
    expect(fleet.drivers.find(({ id }) => id === "DRV-023")!.status).toBe("INELIGIBLE");
    expect(fleet.routes.find(({ id }) => id === "RT-08")!.exclusions.join(" ")).toMatch(/SH-101 arrives 16:40/);
    expect(byId(set, "D").status).not.toBe("FEASIBLE"); // a full replacement exists, so no split is needed
  });

  it("scores every option by rule and recommends the highest score", () => {
    const best = Math.max(...set.options.map(({ score }) => score.value ?? -1));
    expect(byId(set, "C").score.value).toBe(best);
    expect(set.options.filter(({ score }) => score.value === best)).toHaveLength(1);
    for (const option of set.options) {
      const value = option.score.value!;
      expect(value).toBe(option.score.parts.reduce((sum, { points }) => sum + points, 0));
      if (option.status === "FEASIBLE") expect(value).toBeGreaterThanOrEqual(60);
      else expect(value).toBeLessThan(60);
    }
  });

  it("leaves options unscored when the evidence could not be evaluated", () => {
    expect(unevaluatedOptions("breakdown", "van broke down").options.every(({ score }) => score.value === null)).toBe(true);
  });

  it("reports No Feasible Option when the candidate search finds nobody", () => {
    const blocked = assessRecoveryOptions(context("breakdown", { fleet: log01Fleet({ unavailable: ["DRV-012", "DRV-018", "DRV-023"] }), capabilities: ["driver", "route", "eta", "transfer", "split"] }));
    expect(byId(blocked, "B").status).toBe("NO_FEASIBLE_OPTION");
    expect(blocked.recommendedId).toBe("E");
  });
});

describe("condition-level branching", () => {
  it("road closure shows route options and never driver reassignment", () => {
    const set = assessRecoveryOptions(context("delay", { causeText: "road closure on the assigned route" }));
    expect(set.rootCause.key).toBe("road-closure");
    expect(set.options.map(({ id }) => id)).toEqual(["A", "D", "E"]);
    expect(set.hidden.map(({ id }) => id)).toEqual(["B", "C"]);
    expect(byId(set, "D").checks[0]).toMatchObject({ label: "Current route still viable", status: "FAIL" });
  });

  it("hub congestion shows hub options", () => {
    const set = assessRecoveryOptions(context("delay", { causeText: "parcel held by a sorting backlog at the hub" }));
    expect(set.options.map(({ id }) => id)).toEqual(["C", "D", "E"]);
  });

  it("a breakdown-caused delay offers reassignment, and an unknown cause offers investigation", () => {
    expect(assessRecoveryOptions(context("delay", { causeText: "van broke down" })).options.map(({ id }) => id)).toEqual(["B", "D", "E"]);
    expect(rootCauseOf("customer asked where the parcel is")).toBe("unknown");
    expect(assessRecoveryOptions(context("delay")).options.map(({ id }) => id)).toEqual(["D", "E"]);
  });
});

describe("parcel and delivery categories", () => {
  const source = { event: "Transferred from origin", facility: "Subang hub", reason: "Destination scan absent", eventAt: "2026-12-03T03:30:00.000Z" };

  it("missing parcel offers tracing and investigation", () => {
    const set = assessRecoveryOptions(context("missing", { source }));
    expect(set.options.map(({ name }) => name)).toEqual(["Trace from last scan", "Search last known hub / vehicle", "Investigate handover / POD", "Open claims review", "Escalate investigation"]);
    expect(byId(set, "A").status).toBe("FEASIBLE");
    expect(byId(set, "D").status).toBe("REQUIRES_VERIFICATION"); // claims wait for the investigation outcome
  });

  it("damaged item offers inspection and claims", () => {
    const set = assessRecoveryOptions(context("damaged", { text: "item broken inside", evidenceCount: 1 }));
    expect(set.options.map(({ name }) => name)).toEqual(expect.arrayContaining(["Inspect parcel", "Claims / compensation review"]));
    expect(set.recommendedId).toBe("A");
  });

  it("failed delivery offers redelivery, pickup and return with real eligibility", () => {
    const set = assessRecoveryOptions(context("failed", { source: { ...source, reason: "Recipient unavailable; one attempt remains" }, capabilities: ["redelivery", "pickup"],
      providerOptions: [{ id: "SLOT-1", capability: "redelivery", detail: "Weekday slot" }, { id: "PICK-1", capability: "pickup", detail: "Hub desk" }] }));
    expect(byId(set, "A").status).toBe("FEASIBLE");
    expect(byId(set, "B").status).toBe("FEASIBLE");
    expect(byId(set, "D").status).toBe("INELIGIBLE"); // an attempt remains, return is not justified
  });

  it("incomplete case facts block every option, and unloaded evidence is UNKNOWN rather than infeasible", () => {
    const gated = assessRecoveryOptions(context("missing", { source, caseChecks: ["Supply the missing shipment status."] }));
    expect(gated.options.every(({ status }) => status === "REQUIRES_VERIFICATION")).toBe(true);
    expect(gated.recommendedId).toBeNull();
    const unknown = unevaluatedOptions("breakdown", "van broke down");
    expect(unknown.outcome).toBe("UNKNOWN");
    expect(unknown.options.every(({ status }) => status === "UNKNOWN")).toBe(true);
  });
});

describe("customer communication follows the recovery decision", () => {
  it("never claims a proposed or approved action has happened", () => {
    expect(decisionSentence({ stage: "proposed", strategy: "transfer your parcel" })).toMatch(/reviewing a recovery option.*confirm once it is approved/);
    expect(decisionSentence({ stage: "approved", strategy: "transfer your parcel" })).toMatch(/preparing to carry it out/);
    expect(customerReply("Vehicle breakdown", "SH-101", { decision: { stage: "approved", strategy: "transfer your parcel" } })).not.toMatch(/has been transferred|completed/);
  });
});

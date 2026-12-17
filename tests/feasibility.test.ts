import { describe, expect, it } from "vitest";
import { assessFleet, feasibilityChecklist, feasibilityState, type FleetFacts } from "../lib/feasibility";
import { log01, routeSpecifications } from "../lib/operational-sources";
import { buildResolutionPlan } from "../lib/resolution-plan";

// LOG-01: 80 kg across SH-101/102/103, transfer at HUB-P1 (14:30–15:00, 15 min handling), SH-101 due 16:30.
function log01Facts(overrides: { unavailable?: string[]; stale?: boolean; prefer?: FleetFacts["prefer"] } = {}): FleetFacts {
  const route = (id: string) => ({ ...log01.routes.find((entry) => entry.id === id)!, spec: routeSpecifications[id] });
  return {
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
    transfer: { name: "HUB-P1 Prai transfer hub", transferBay: "Bay 1", fresh: !overrides.stale, handlingMinutes: 15,
      windowStart: new Date(log01.transfer.windowStart), windowEnd: new Date(log01.transfer.windowEnd), serviceMinutesPerDrop: 15 },
    prefer: overrides.prefer,
  };
}
const byId = <T extends { id: string }>(list: T[], id: string) => list.find((entry) => entry.id === id)!;

describe("LOG-01 resource feasibility", () => {
  const result = assessFleet(log01Facts());

  it("recommends DRV-012 with VH-12 on RT-07", () => {
    expect(result.replacement).toMatchObject({ id: "DRV-012", vehicleId: "VH-12", status: "ELIGIBLE", plannedMinutes: 195, dutyMinutes: 240 });
    expect(result.recommendedRoute?.id).toBe("RT-07");
    expect(byId(result.routes, "RT-07").arrivals.map(({ trackingId, meets }) => [trackingId, meets])).toEqual([["SH-101", true], ["SH-102", true], ["SH-103", true]]);
    expect(result.selectionReasons.join(" ")).toContain("DRV-012 with VH-12: 130 kg free for the 80 kg load");
  });

  it("rejects DRV-018 for capacity and DRV-023 for duty", () => {
    const drv018 = byId(result.drivers, "DRV-018");
    expect(drv018.status).toBe("INELIGIBLE");
    expect(drv018.reasons).toEqual([expect.objectContaining({ code: "capacity", text: "Only 65 kg is available for the 80 kg load." })]);
    const drv023 = byId(result.drivers, "DRV-023");
    expect(drv023.status).toBe("INELIGIBLE");
    expect(drv023.reasons.map(({ code }) => code)).toEqual(["duty"]);
  });

  it("rejects the fastest route RT-08 because SH-101 misses 16:30 and keeps RT-09 as an alternative", () => {
    const rt08 = byId(result.routes, "RT-08");
    expect(rt08.status).toBe("INELIGIBLE");
    expect(rt08.exclusions.join(" ")).toMatch(/SH-101 arrives 16:40, 10 min after its 16:30 deadline/);
    expect(byId(result.routes, "RT-09").status).toBe("ELIGIBLE");
    expect(result.alternatives.map(({ id }) => id)).toContain("RT-09");
    expect(result.rejected.map(({ id }) => id)).toEqual(expect.arrayContaining(["DRV-018", "DRV-023", "RT-08"]));
  });

  it("marks stale transfer evidence as Requires Verification rather than Ineligible", () => {
    const stale = assessFleet(log01Facts({ stale: true }));
    expect(stale.replacement).toBeNull();
    expect(byId(stale.drivers, "DRV-012").status).toBe("REQUIRES_VERIFICATION");
    expect(byId(stale.routes, "RT-07").status).toBe("REQUIRES_VERIFICATION");
  });

  it("flags the approved DRV-012 when it becomes unavailable and offers only a partial split", () => {
    const changed = assessFleet(log01Facts({ unavailable: ["DRV-012"], prefer: { driverId: "DRV-012", routeId: "RT-07" } }));
    expect(changed.replacement).toBeNull();
    expect(changed.preference.driver).toContain("DRV-012 is no longer eligible: Driver or vehicle is unavailable.");
    expect(changed.preference.route).toBe("RT-07 cannot run: no eligible driver is available for the load.");
    expect(changed.partial).toEqual([{ driverId: "DRV-018", vehicleId: "VH-18", covered: ["SH-101", "SH-102"], uncovered: ["SH-103"] }]);
  });

  it("honours an eligible operator choice of route", () => {
    const chosen = assessFleet(log01Facts({ prefer: { driverId: "DRV-012", routeId: "RT-09" } }));
    expect(chosen.recommendedRoute?.id).toBe("RT-09");
    expect(chosen.preferenceIssues).toEqual([]);
    expect(assessFleet(log01Facts({ prefer: { routeId: "RT-08" } })).preference.route).toContain("RT-08 is no longer eligible");
  });
});

describe("driver selection is fair to names", () => {
  // Malay, Chinese, Indian and English names, one usually female and one usually male for each.
  const names = ["Aisyah", "Ahmad", "Wei Ling", "Jun Wei", "Priya", "Kumar", "Sarah", "David"];
  const assess = (assigned: string[]) => {
    const facts = log01Facts();
    const result = assessFleet({ ...facts, drivers: facts.drivers.map((driver, index) => ({ ...driver, name: assigned[index] })) });
    return {
      chosen: result.replacement?.id, route: result.recommendedRoute?.id,
      drivers: result.drivers.map(({ id, status, exclusions }) => ({ id, status, exclusions })),
    };
  };
  const assignments = names.flatMap((a) => names.flatMap((b) => names.map((c) => [a, b, c]))).filter((list) => new Set(list).size === 3);

  it("chooses the same driver, with the same rejection reasons, whatever the drivers are called", () => {
    const original = assess(log01.drivers.map(({ name }) => name));
    expect(original.chosen).toBe("DRV-012");
    expect(assignments).toHaveLength(336);
    for (const assigned of assignments) expect(assess(assigned), assigned.join(", ")).toEqual(original);
  });

  it("does change the choice when duty changes, so the check above can fail", () => {
    const facts = log01Facts();
    const result = assessFleet({ ...facts, drivers: facts.drivers.map((driver) => driver.id === "DRV-012" ? { ...driver, onDuty: false } : driver) });
    expect(result.replacement?.id).not.toBe("DRV-012");
  });
});

describe("feasibility checklist and button state", () => {
  const fleet = assessFleet(log01Facts());
  const plan = buildResolutionPlan({ ...log01.incident, requiresReview: false, reviewReason: null, recoveryCondition: "full-reroute" });
  const checklist = feasibilityChecklist({
    items: plan.feasibilityItems, hubQueue: null, capabilities: ["driver", "route", "eta", "transfer"], providerOptions: [], status: "held at hub-p1",
    evidenceCount: 0, hasDraft: true, categoryKey: plan.categoryKey,
    fleet: { ...fleet, loadKnown: true, requiredKg: 80, mode: "transfer", transfer: log01Facts().transfer },
  });
  const status = (key: string) => checklist.find((entry) => entry.key === key);

  it("marks each applicable item Eligible with its evidence", () => {
    expect(checklist.map(({ key }) => key)).toEqual(["driver", "vehicle", "transfer", "route", "window", "hub", "communication"]);
    expect(checklist.every(({ status: value }) => value === "ELIGIBLE")).toBe(true);
    expect(status("transfer")?.reasons[0]).toMatch(/80 kg · 14:30–15:00 window · 15 min handling · departs 14:45/);
    expect(status("window")?.reasons[0]).toContain("SH-101 15:20 by 16:30");
  });

  it("derives the state that controls Accept, Approve and Replan", () => {
    const base = { checks: [], conditionState: "READY_FOR_APPROVAL" as const, checklist, steps: plan.steps, accepted: false, approved: false, selectionIssues: [] };
    expect(feasibilityState(base).state).toBe("READY_FOR_APPROVAL");
    expect(feasibilityState({ ...base, checks: ["Supply the missing shipment status."] }).state).toBe("REQUIRES_REVIEW");
    expect(feasibilityState({ ...base, accepted: true, selectionIssues: ["DRV-012 is no longer eligible."] }).state).toBe("INELIGIBLE");
    expect(feasibilityState({ ...base, accepted: true, approved: true, selectionIssues: ["DRV-012 is no longer eligible."] }).state).toBe("REVALIDATION_REQUIRED");
    expect(feasibilityState({ ...base, conditionState: "NO_FEASIBLE_OPTION" }).state).toBe("NO_FEASIBLE_OPTION");
    const ineligible = checklist.map((entry) => entry.key === "route" ? { ...entry, status: "INELIGIBLE" as const } : entry);
    expect(feasibilityState({ ...base, checklist: ineligible }).state).toBe("INELIGIBLE");
  });
});

import { describe, expect, it } from "vitest";
import { actionRegistry } from "../lib/action-registry";
import { categoryDefinitions, classifyIncident, incidentCategories, selectCondition, type ConditionFacts } from "../lib/incident-taxonomy";
import { assessPriority } from "../lib/priority";
import { prioritiseIncident } from "../lib/rules";

const specCategories = ["Delay", "Vehicle breakdown", "Driver unavailable", "Capacity shortage", "Hub congestion", "SLA escalation", "Missing parcel", "Damaged item", "Failed delivery", "Wrong delivery", "Wrong address", "Route problem", "Address query", "Returned parcel", "Delivery refused", "Routine enquiry", "Damaged packaging", "Other"];
const evidence = { text: "", trackingSupplied: true, statusKnown: true, sourceRecord: false, evidenceOnFile: false, customerImpact: false, slaSupplied: false, proofOfDelivery: false };

describe("incident taxonomy", () => {
  it("covers the 18 categories", () => {
    expect([...incidentCategories].sort()).toEqual([...specCategories].sort());
  });

  it.each(categoryDefinitions.filter(({ key }) => key !== "other").map((definition) => [definition.label, definition] as const))("defines a complete matrix for %s", (_label, definition) => {
    expect(definition.triggers.length).toBeGreaterThan(0);
    expect(definition.requiredEvidence.length).toBeGreaterThan(0);
    expect(definition.rootCauses.length).toBeGreaterThan(0);
    expect(definition.feasibility).toContain("communication");
    expect(definition.decisions.approve && definition.decisions.reject && definition.decisions.replan).toBeTruthy();
    expect(definition.monitoring && definition.closure).toBeTruthy();
    expect(definition.conditions.filter((condition) => condition.default)).toHaveLength(1);
    for (const condition of definition.conditions) {
      expect(condition.steps.length).toBeGreaterThan(0);
      expect(condition.steps.map(({ id }) => id)).toContain("APPROVE_MESSAGE");
      for (const step of condition.steps) if (step.action) expect(actionRegistry[step.action]).toBeDefined();
    }
  });

  it("defines inputs, preconditions, expected result and evidence for every registered action", () => {
    expect(Object.keys(actionRegistry)).toHaveLength(15);
    for (const action of Object.values(actionRegistry)) {
      expect(action.inputs.length).toBeGreaterThan(0);
      expect(action.preconditions.length).toBeGreaterThan(0);
      expect(action.expected && action.evidence).toBeTruthy();
    }
  });

  it("selects breakdown rows from fleet facts", () => {
    const breakdown = categoryDefinitions.find(({ key }) => key === "breakdown")!;
    const facts = (fleet: Partial<NonNullable<ConditionFacts["fleet"]>>): ConditionFacts => ({ text: "", status: "", capabilities: [], providerCapabilities: [], proofOfDelivery: false, evidenceOnFile: false,
      fleet: { loadKnown: true, fresh: true, fullReplacement: false, routeFeasible: false, currentRouteFeasible: false, partial: false, breachPredicted: false, ...fleet } });
    expect(selectCondition(breakdown, facts({ fullReplacement: true, routeFeasible: true })).id).toBe("full-reroute");
    expect(selectCondition(breakdown, facts({ fullReplacement: true, currentRouteFeasible: true })).id).toBe("full-current-route");
    expect(selectCondition(breakdown, facts({ partial: true })).id).toBe("partial-capacity");
    expect(selectCondition(breakdown, facts({})).id).toBe("no-feasible");
    expect(selectCondition(breakdown, facts({ fresh: false })).id).toBe("evidence-stale");
    expect(selectCondition(breakdown, facts({ loadKnown: false })).id).toBe("load-unverified");
  });

  it("separates primary category, secondary impacts and root cause", () => {
    const result = classifyIncident({ category: "Vehicle breakdown", description: "Van VH-09 broke down with 3 shipments held.", shipmentStatus: "Held", trackingId: "SH-101", slaHours: 3, evidence });
    expect(result.primary).toBe("Vehicle breakdown");
    expect(result.secondary).toEqual(expect.arrayContaining(["Delay", "SLA escalation"]));
    expect(result.rootCause.label).toBe("Mechanical failure");
    const delay = classifyIncident({ category: "Delay", description: "Parcel late.", shipmentStatus: "Held", trackingId: "ST-DELAY-311", sourceReason: "Road closure on assigned route", evidence });
    expect(delay.rootCause).toMatchObject({ label: "Road closure on the assigned route", confirmed: true });
    expect(classifyIncident({ category: "Other", description: "Unclear.", shipmentStatus: "Unknown", trackingId: "", evidence }).rootCause.confirmed).toBe(false);
  });
});

describe("evidence-based priority", () => {
  const base = { trackingId: "MY-1", shipmentStatus: "In transit" };
  it("gives one category different priorities from different evidence", () => {
    expect(assessPriority({ ...base, category: "Delay", description: "Parcel is one day late." }).priority).toBe("LOW");
    expect(assessPriority({ ...base, category: "Delay", description: "Medical supplies are delayed.", customerImpact: "Urgent appointment tomorrow", slaHours: 2 }).priority).toBe("HIGH");
  });

  it("does not use the category label as a priority input", () => {
    const facts = { ...base, description: "Shipment held at depot after a road closure.", customerImpact: "Customer requests an update" };
    const priorities = ["Missing parcel", "Routine enquiry", "SLA escalation"].map((category) => prioritiseIncident({ ...facts, category }).priority);
    expect(new Set(priorities).size).toBe(1);
  });

  it("scores four weighted factors 0–3 and bands the result at 65 and 35", () => {
    const result = assessPriority({ ...base, category: "Damaged item", description: "Item inside is broken.", customerImpact: "Customer requests compensation", slaHours: 6 });
    expect(result.factors.map(({ factor, weight, risk }) => [factor, weight, risk])).toEqual([
      ["SLA / customer promise", 30, 2], ["Operational disruption / financial", 25, 2], ["Shipment impact", 25, 1], ["Action urgency", 20, 2]]);
    expect(result.score).toBe(58.3);
    expect(result.priority).toBe("MEDIUM");
    expect(assessPriority({ ...base, category: "Delay", description: "Parcel is one day late." }).score).toBeLessThan(35);
  });

  it("applies the HIGH overrides and keeps a confirmed HIGH when evidence is incomplete", () => {
    const injury = assessPriority({ ...base, category: "Delay", description: "Staff injury during unloading." });
    expect(injury).toMatchObject({ priority: "HIGH", override: "Critical safety risk reported." });
    expect(injury.score).toBeLessThan(65);
    expect(assessPriority({ ...base, description: "Shipment held.", category: "SLA escalation" }, { mandatoryEscalation: true }).priority).toBe("HIGH");
    const incomplete = { trackingId: "", shipmentStatus: "Unknown", category: "Missing parcel" };
    expect(assessPriority({ ...incomplete, description: "Customer says parcel missing.", customerImpact: "Requests investigation" }).priority).toBe("REQUIRES_REVIEW");
    const unsafe = assessPriority({ ...incomplete, description: "Chemical leak reported at the hub." });
    expect(unsafe).toMatchObject({ priority: "HIGH", evidenceIncomplete: true });
    expect(unsafe.priorityReason).toContain("Evidence Incomplete");
  });

  it("recalculates LOG-01 from new recovery evidence", () => {
    const log01 = { trackingId: "SH-101", category: "Vehicle breakdown", shipmentStatus: "Held at HUB-P1", slaHours: 3,
      description: "Van VH-09 broke down on RT-05 with 3 shipments (80 kg).", customerImpact: "SH-101 must be delivered by 16:30 MYT" };
    const initial = assessPriority(log01, { shipmentCount: 3, replacementAvailable: true });
    expect(initial).toMatchObject({ priority: "HIGH", score: 83.3 });
    expect(assessPriority(log01, { shipmentCount: 3, replacementAvailable: true, recoveryConfirmedOnTime: true })).toMatchObject({ priority: "MEDIUM", score: 50 });
    const unavailable = assessPriority(log01, { shipmentCount: 3, noFeasibleRecovery: true, breachPredicted: true });
    expect(unavailable).toMatchObject({ priority: "HIGH", score: 91.7 });
    expect(unavailable.override).toContain("Confirmed urgent risk");
    expect(assessPriority(log01, { shipmentCount: 3, recoveryComplete: true }).priority).toBe("LOW");
  });
});

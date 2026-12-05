import { describe, expect, it } from "vitest";
import { analyseQuotation, quotationSummary } from "../lib/quotation-analysis";
import { assessIncidentIntake } from "../lib/incident-analysis";
import { parseIncidentDocument, referenceIncidentRows } from "../lib/incident-document";
import { customerReply } from "../lib/recovery-evidence";

const sample = [
  "DEMO ONLY - SYNTHETIC DATA.",
  "ReferenceLW-DEMO-2026-001", "OriginIpoh, Perak, Malaysia", "DestinationGeorge Town, Penang, Malaysia",
  "Parcel1 carton; actual weight 2.0 kg; 30 x 20 x 15 cm", "Maximum shipping budgetRM15.00 (including all stated fees)",
  "Required delivery timeframeMaximum 2 days after pickup", "Shipment typeDomestic parcel; no restricted goods",
  "GDEX (simulated)RM11.00RM1.00RM12.002 days", "Courier B (fictional)RM8.00RM0.00RM8.004 days", "Courier C (fictional)RM14.00RM1.00RM15.001 day",
].join("\n");
const meta = { id: "test", source: "test PDF", analysedAt: "2026-12-05T00:00:00.000Z" };

describe("PartyRock quotation evidence", () => {
  it("extracts the original values and separates cost leadership from eligibility", () => {
    const analysis = analyseQuotation(sample, meta);
    expect(analysis.shipment).toMatchObject({ origin: "Ipoh, Perak, Malaysia", weightKg: 2, dimensionsCm: [30, 20, 15], budget: 1500, deadlineDays: 2 });
    expect(analysis.options.map(({ suitability }) => suitability)).toEqual(["UNCERTAIN", "UNCERTAIN", "INELIGIBLE"]);
    expect(analysis.best).toBeNull();
    expect(analysis.priceLeader?.courier).toBe("GDEX (simulated)");
    expect(analysis.conditionalSavings).toBe(300);
    expect(quotationSummary(analysis)).toContain("Eligibility still needs verification");
  });

  it("recognises substantiated eligibility and flags stale or contradictory data", () => {
    const eligible = sample.replace(/(\d days?|1 day)$/gm, "$1 | Eligible for this shipment under documented restrictions.");
    const good = analyseQuotation(eligible, meta);
    expect(good.best?.courier).toBe("GDEX (simulated)");
    expect(good.savings).toBe(300);
    const stale = analyseQuotation(eligible + "\nValid until: 2026-11-30", meta);
    expect(stale.best).toBeNull();
    const contradict = analyseQuotation(eligible.replace("RM12.002", "RM9.002"), meta);
    expect(contradict.options.find(({ courier }) => courier.startsWith("GDEX"))?.risks.join(" ")).toContain("conflicts");
    expect(contradict.best?.courier).toBe("Courier C (fictional)");
  });

  it("continues deadline checks while a missing budget prevents a recommendation", () => {
    const missing = sample.replace("RM15.00 (including all stated fees)", "NOT PROVIDED");
    const output = analyseQuotation(missing, meta);
    expect(output.verification).toBe("NEEDS_CLARIFICATION");
    expect(output.options.find(({ courier }) => courier.includes("Courier B"))?.suitability).toBe("INELIGIBLE");
    expect(analyseQuotation(missing, meta, { budget: "15.00" }).shipment.budget).toBe(1500);
  });
});

describe("PartyRock incident evidence", () => {
  it("keeps an incomplete identifiable case and derives the reference priority totals", () => {
    const results = referenceIncidentRows.map((row) => assessIncidentIntake({ ...row, trackingId: "", sourceReference: row.incidentNumber }));
    expect(results.map(({ priority }) => priority).sort()).toEqual(["HIGH", "HIGH", "LOW", "LOW", "LOW", "LOW", "MEDIUM", "MEDIUM", "MEDIUM", "REQUIRES_REVIEW"]);
    expect(results[6].priorityReason).toContain("shipment status");
    expect(results.every(({ slaRisk }) => slaRisk === "UNKNOWN")).toBe(true);
  });

  it("extracts multiline reports without fabricating tracking or SLA values", () => {
    const rows = parseIncidentDocument("LW-INC-007 | Missing parcel\nStatus: Unknown    Reported: 26 Nov 2026\nIncident: A complaint\nwithout a tracking reference.\nEvidence / limitations: Incomplete.\nLW-INC-008 | Delayed delivery\nStatus: In transit\nIncident description: Shipment delayed.\nDeadline / SLA: No SLA supplied.");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ incidentNumber: "LW-INC-007", trackingId: "", reportedAtText: "26 Nov 2026" });
    expect(rows[0].description).toContain("without a tracking reference");
    expect(rows[1].evidenceNote).toContain("No SLA supplied");
  });

  it("drafts damage and missing-parcel replies without a remedy commitment", () => {
    const damaged = customerReply("Damaged item", "CASE-1", { trackingSupplied: false, shipmentStatus: "Unknown" });
    expect(damaged).toContain("photos");
    expect(damaged).toContain("case CASE-1");
    expect(damaged).not.toMatch(/refund|compensation|Unknown/);
    expect(customerReply("Missing parcel", "MY-2")).toContain("last available scan");
  });
});

import { describe, expect, it } from "vitest";
import { analyseQuotes, prioritiseIncident } from "../lib/rules";

describe("courier recommendation rules", () => {
  const shipment = { origin: "KL", destination: "Penang", weightKg: 2, budget: 50, deadlineDays: 3, serviceType: "Standard" };
  it("excludes over-budget and late quotations", () => {
    const result = analyseQuotes(shipment, [
      { courier: "Eligible", baseCost: 30, fuelSurcharge: 5, quotedTotal: 35, minDays: 1, maxDays: 2 },
      { courier: "Late", baseCost: 20, quotedTotal: 20, minDays: 4, maxDays: 5 },
      { courier: "Expensive", baseCost: 60, quotedTotal: 60, minDays: 1, maxDays: 2 },
    ]);
    expect(result.recommendation.courier).toBe("Eligible");
    expect(result.quotes.filter((q) => q.eligible)).toHaveLength(1);
  });
  it("flags inconsistent totals and returns requires review", () => {
    const result = analyseQuotes(shipment, [{ courier: "Mismatch", baseCost: 30, fuelSurcharge: 5, quotedTotal: 31, minDays: 1, maxDays: 2 }]);
    expect(result.quotes[0].inconsistentTotal).toBe(true);
    expect(result.recommendation.status).toBe("REQUIRES_REVIEW");
  });
});

describe("incident priority rules", () => {
  it("uses supplied SLA and customer impact for high priority", () => {
    const result = prioritiseIncident({ trackingId: "MY-1", category: "Delay", description: "Parcel stuck at depot", shipmentStatus: "Exception", customerImpact: "Customer waiting for urgent inventory", slaHours: 4 });
    expect(result.priority).toBe("HIGH");
    expect(result.slaRisk).toBe("AT_RISK");
  });
  it("does not claim SLA risk without SLA data", () => {
    const result = prioritiseIncident({ trackingId: "MY-2", category: "Address query", description: "Unit number needs confirmation", shipmentStatus: "Pending" });
    expect(result.slaRisk).toBe("UNKNOWN");
  });
});

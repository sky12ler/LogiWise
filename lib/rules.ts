import type { AnalysedQuote, IncidentInput, QuoteInput, ShipmentInput } from "./types";

const money = (value: number) => Math.round(value * 100) / 100;

export function analyseQuotes(shipment: ShipmentInput, quotes: QuoteInput[]) {
  const analysed: AnalysedQuote[] = quotes.map((quote) => {
    const calculatedTotal = money(quote.baseCost + (quote.fuelSurcharge || 0) + (quote.insurance || 0));
    const totalMismatch = quote.quotedTotal !== undefined && Math.abs(quote.quotedTotal - calculatedTotal) > 0.01;
    const missingEta = quote.maxDays === undefined;
    const deadlineMiss = shipment.deadlineDays !== undefined && quote.maxDays !== undefined && quote.maxDays > shipment.deadlineDays;
    const overBudget = shipment.budget !== undefined && calculatedTotal > shipment.budget;
    const restricted = Boolean(quote.restrictions?.toLowerCase().includes("not available"));
    const reasons = [
      missingEta ? "Delivery estimate missing" : "",
      deadlineMiss ? `Misses ${shipment.deadlineDays}-day deadline` : "",
      overBudget ? `Exceeds RM ${shipment.budget?.toFixed(2)} budget` : "",
      restricted ? quote.restrictions || "Service restriction" : "",
      totalMismatch ? "Quoted total does not match itemised charges" : "",
    ].filter(Boolean);
    const eligible = !missingEta && !deadlineMiss && !overBudget && !restricted && !totalMismatch;
    return {
      ...quote,
      calculatedTotal,
      eligible,
      inconsistentTotal: totalMismatch,
      risk: reasons.length ? (eligible ? "Medium" : "Requires review") : quote.maxDays && quote.maxDays >= 5 ? "Medium" : "Low",
      reason: eligible ? "Meets mandatory budget, deadline and service checks" : reasons.join("; "),
    };
  });

  const eligible = analysed.filter((q) => q.eligible).sort((a, b) => a.calculatedTotal - b.calculatedTotal || (a.maxDays || 99) - (b.maxDays || 99));
  const best = eligible[0];
  const next = eligible[1];
  return {
    quotes: analysed,
    recommendation: best
      ? {
          status: "RECOMMENDED",
          courier: best.courier,
          savings: next ? money(next.calculatedTotal - best.calculatedTotal) : 0,
          explanation: `${best.courier} is the lowest-cost eligible option at RM ${best.calculatedTotal.toFixed(2)} and meets the verified constraints.`,
        }
      : {
          status: "REQUIRES_REVIEW",
          courier: null,
          savings: null,
          explanation: "No Suitable Courier / Requires Review. Every quotation failed at least one mandatory check.",
        },
  };
}

export function prioritiseIncident(input: IncidentInput) {
  const category = input.category.toLowerCase();
  const impact = (input.customerImpact || "").toLowerCase();
  const text = `${category} ${input.description.toLowerCase()} ${impact}`;
  const severe = /(lost|missing|injury|theft|wrong delivery|temperature|medical|breakdown|driver unavailable)/.test(text);
  const damaged = /(damage|broken|leak)/.test(text);
  const delayed = /(delay|late|stuck)/.test(text);
  const highImpact = /(urgent|critical|business stopped|customer waiting|high|replacement)/.test(impact);
  const slaRisk = input.slaHours === undefined ? "UNKNOWN" : input.slaHours <= 8 ? "AT_RISK" : "ON_TRACK";
  const incomplete = !input.description.trim() || !input.trackingId.trim();

  if (incomplete) return { priority: "REQUIRES_REVIEW", priorityReason: "Missing tracking ID or incident description", slaRisk, nextAction: "Complete required incident information", requiresReview: true };
  if (severe || highImpact || (slaRisk === "AT_RISK" && (damaged || delayed))) {
    return { priority: "HIGH", priorityReason: `High customer or operational impact${slaRisk === "AT_RISK" ? " with supplied SLA at risk" : ""}`, slaRisk, nextAction: severe ? "Escalate and contact carrier immediately" : "Contact customer and obtain an updated ETA", requiresReview: false };
  }
  if (damaged || delayed) return { priority: "MEDIUM", priorityReason: "Material delivery exception requiring timely intervention", slaRisk, nextAction: damaged ? "Review evidence and arrange replacement" : "Obtain carrier update and notify customer", requiresReview: false };
  return { priority: "LOW", priorityReason: "Limited impact indicated by the available record", slaRisk, nextAction: "Verify status and monitor to completion", requiresReview: false };
}

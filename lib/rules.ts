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
  const severe = /missing parcel|parcel (?:missing|lost)|lost parcel|injury|theft|wrong delivery|medical equipment|breakdown|driver unavailable|capacity shortage|sla escalation|staff safety|leaking unknown/.test(text);
  const cosmetic = category === "damaged packaging" && /(?:item|contents) (?:is |are )?intact/.test(text);
  const damaged = !cosmetic && /damage|broken|leak|crushed|torn/.test(text);
  const delayed = /\b(?:delay(?:ed)?|late|stuck)\b/.test(text);
  const highImpact = /(urgent|critical|business stopped|customer waiting|high|replacement)/.test(impact);
  const slaRisk = input.slaHours === undefined ? "UNKNOWN" : input.slaHours <= 8 ? "AT_RISK" : "ON_TRACK";
  const incomplete = !input.description.trim() || (!input.trackingId.trim() && !input.sourceReference)
    || !input.shipmentStatus.trim() || /^(unknown|not provided)$/i.test(input.shipmentStatus.trim());

  if (incomplete) return { priority: "REQUIRES_REVIEW", priorityReason: "Verify the tracking reference, reported issue and current shipment status before routing this case.", slaRisk, nextAction: "Complete required incident information", requiresReview: true };
  if (severe || highImpact || (slaRisk === "AT_RISK" && (damaged || delayed))) {
    const reason = /missing parcel|parcel (?:missing|lost)|lost parcel/.test(text) ? "A missing shipment requires prompt tracing"
      : /medical equipment/.test(text) ? "Reported medical equipment delay has a time-sensitive customer impact"
        : /breakdown|driver unavailable/.test(text) ? "A reported resource failure can interrupt the affected shipments"
          : "The reported severity or customer impact requires prompt review";
    return { priority: "HIGH", priorityReason: `${reason}${slaRisk === "AT_RISK" ? " and the supplied SLA is at risk" : ""}.`, slaRisk, nextAction: severe ? "Escalate and contact carrier immediately" : "Contact customer and obtain an updated ETA", requiresReview: false };
  }
  if (damaged || delayed || category === "hub congestion") return { priority: "MEDIUM", priorityReason: damaged ? "Damage was reported. Verify the affected item and supporting evidence before deciding a remedy." : category === "hub congestion" ? "A sorting backlog requires a verified priority-processing plan." : "A delay was reported. Check tracking and any documented timing commitments.", slaRisk, nextAction: damaged ? "Review evidence and assess the appropriate remedy" : "Obtain the next verified operating update", requiresReview: false };
  return { priority: "LOW", priorityReason: cosmetic ? "The customer reports cosmetic packaging damage and confirms the contents are intact." : "The supplied report indicates limited impact and does not establish urgency.", slaRisk, nextAction: "Verify status and monitor to completion", requiresReview: false };
}

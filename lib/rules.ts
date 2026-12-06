import { assessPriority, priorityDetailOf, type PriorityContext } from "./priority";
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

/** Weighted, evidence-based incident priority (see lib/priority.ts). Returns only the stored incident fields. */
export function prioritiseIncident(input: IncidentInput, context?: PriorityContext) {
  const assessment = assessPriority(input, context);
  const { priority, priorityReason, slaRisk, nextAction, requiresReview } = assessment;
  return { priority, priorityReason, slaRisk, nextAction, requiresReview, priorityDetail: priorityDetailOf(assessment) };
}

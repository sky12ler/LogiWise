import { z } from "zod";
import { courierRank, type AnalysisMeta, type CourierSuitability } from "./analysis-output";

export const quotationClarification = z.object({
  budget: z.string().trim().regex(/^\d{1,7}(?:\.\d{1,2})?$/).optional(),
  deadlineDays: z.coerce.number().int().positive().max(90).optional(),
});

const compact = (text: string) => text.replace(/\u00a0/g, " ").replace(/\r/g, "");
const money = (value: string) => {
  const [whole, fraction = ""] = value.replaceAll(",", "").split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
};
const amountPattern = "(\\d{1,7}(?:,\\d{3})*(?:\\.\\d{1,2})?)";
const budgetPattern = new RegExp(`^(?:Maximum shipping budget|Shipping budget|Budget)\\s*:?\\s*RM\\s*${amountPattern}`, "im");
const quoteRow = new RegExp(`^([^\\n]+?)\\s*RM\\s*${amountPattern}\\s*RM\\s*${amountPattern}\\s*RM\\s*${amountPattern}\\s*(\\d{1,2})(?:\\s*[–-]\\s*(\\d{1,2}))?\\s*(?:business\\s+)?days?\\s*(?:\\|\\s*(.+))?$`, "gim");

export function analyseQuotation(text: string, meta: Pick<AnalysisMeta<"QUOTATION">, "id" | "source" | "analysedAt">, clarification: z.infer<typeof quotationClarification> = {}) {
  const raw = compact(text);
  const field = (name: string) => raw.match(new RegExp(`^(?:${name})[^\\S\\n]*:?[^\\S\\n]*([^\\n]+)`, "im"))?.[1].trim() || null;
  const parcel = field("Parcel");
  const dimensions = parcel?.match(/(\d+(?:\.\d+)?)\s*[×x]\s*(\d+(?:\.\d+)?)\s*[×x]\s*(\d+(?:\.\d+)?)\s*cm\b/i);
  const weight = parcel?.match(/(\d+(?:\.\d+)?)\s*kg\b/i);
  const budget = raw.match(budgetPattern);
  const requestedDays = field("Required delivery timeframe|Delivery deadline")?.match(/\b(\d{1,2})\s*(?:business\s+)?days?\b/i);
  const statedValidity = field("Valid until|Quotation validity");
  const validUntil = statedValidity && /^\d{4}-\d{2}-\d{2}$/.test(statedValidity) && !Number.isNaN(Date.parse(statedValidity)) ? statedValidity : null;
  const synthetic = /\bsynthetic (?:data|test values)|\bfictional test values\b/i.test(raw);
  const shipment = {
    reference: field("Reference"), origin: field("Origin"), destination: field("Destination"),
    weightKg: weight && Number(weight[1]) > 0 ? Number(weight[1]) : null,
    dimensionsCm: dimensions && dimensions.slice(1).every((value) => Number(value) > 0) ? dimensions.slice(1).map(Number) : null,
    parcelType: field("Shipment type"), budget: clarification.budget ? money(clarification.budget) : budget ? money(budget[1]) : null,
    deadlineDays: clarification.deadlineDays ?? (requestedDays ? Number(requestedDays[1]) : null),
    preference: field("Service preference"),
  };
  const missing = [
    !shipment.origin && "Origin determines courier route coverage.",
    !shipment.destination && "Destination determines courier route coverage.",
    !shipment.weightKg && "Parcel weight is needed to check carrier limits.",
    !shipment.dimensionsCm && "Parcel dimensions are needed to check carrier limits.",
    !shipment.parcelType && "Parcel type is needed to check service restrictions.",
    !shipment.deadlineDays && "Delivery timeframe is needed to check the quoted ETA.",
    shipment.budget === null && "Budget was not supplied. Provide it to verify cost suitability.",
  ].filter((entry): entry is string => Boolean(entry));
  const rows = [...raw.matchAll(quoteRow)];
  const options = courierRank(rows.map(([, courier, base, fees, total, min, max, restrictions], index) => {
    const baseCost = money(base);
    const additionalFees = money(fees);
    const cost = money(total);
    const minDays = Number(min);
    const days = Number(max || min);
    const conflict = baseCost + additionalFees !== cost;
    const deadlineMiss = Boolean(shipment.deadlineDays && days > shipment.deadlineDays);
    const budgetMiss = shipment.budget !== null && cost > shipment.budget;
    const excluded = Boolean(restrictions && /ineligible|not eligible|not covered|not accepted/i.test(restrictions));
    const eligibleEvidence = Boolean(restrictions && /^eligible for this shipment\b/i.test(restrictions));
    const badEta = !minDays || days < minDays;
    const stale = Boolean(validUntil && validUntil < meta.analysedAt.slice(0, 10));
    const identity = courier.trim().toLowerCase();
    const duplicate = rows.some((row, position) => position !== index && row[1].trim().toLowerCase() === identity);
    const blocked = deadlineMiss || budgetMiss || excluded;
    const uncertain = conflict || duplicate || badEta || !eligibleEvidence || missing.length > 0 || stale || !validUntil && !synthetic;
    const suitability: CourierSuitability = blocked ? "INELIGIBLE" : uncertain ? "UNCERTAIN" : "VERIFIED";
    const risks = [
      deadlineMiss && `The ${days}-day estimate exceeds the documented ${shipment.deadlineDays}-day limit.`,
      budgetMiss && "The stated total exceeds the budget.",
      excluded && "The quoted restrictions exclude this parcel.",
      conflict && "The quoted total conflicts with the itemised charges.",
      duplicate && "More than one row quotes this courier. Verify which rate applies.",
      badEta && "The quoted delivery range is inconsistent.",
      stale && "The quotation validity date has passed.",
      !validUntil && !synthetic && "Quotation validity is unverified.",
      !eligibleEvidence && !excluded && "Courier restrictions and parcel eligibility are unverified.",
      shipment.deadlineDays === days && "The estimate leaves no delivery buffer.",
      missing.length > 0 && "Shipment requirements need clarification.",
    ].filter((entry): entry is string => Boolean(entry));
    return { code: String(index + 1), courier: courier.trim(), baseCost, additionalFees, cost, minDays, days, risks, suitability, restrictions: restrictions || null, validUntil };
  }));
  const verified = options.filter((option) => option.suitability === "VERIFIED");
  const provisional = options.filter((option) => option.suitability !== "INELIGIBLE" && option.baseCost + option.additionalFees === option.cost)
    .sort((a, b) => a.cost - b.cost || a.days - b.days);
  const best = verified[0] || null;
  const alternative = verified[1] || null;
  const priceLeader = provisional[0] || null;
  const verification = missing.length ? "NEEDS_CLARIFICATION" : options.every(({ suitability }) => suitability !== "VERIFIED") ? "REQUIRES_REVIEW" : "VERIFIED";
  return {
    ...meta, type: "QUOTATION", provider: "deterministic", sourceTimestamp: field("Date"), verification,
    shipment, options, synthetic, missing: [...missing, ...(!options.length ? ["No itemised courier rows could be extracted. Check the source layout and supply documented quotations."] : [])],
    best, savings: best && alternative ? alternative.cost - best.cost : null,
    priceLeader, conditionalSavings: priceLeader && provisional[1] ? provisional[1].cost - priceLeader.cost : null,
    next: best ? "Confirm the quotation with the courier before recording a shipping decision."
      : "Confirm the missing shipment facts and courier restrictions before selecting a service.",
  } satisfies AnalysisMeta<"QUOTATION"> & Record<string, unknown>;
}

export type QuotationAnalysis = ReturnType<typeof analyseQuotation>;

export function quotationSummary(analysis: QuotationAnalysis) {
  const cost = (amount: number) => `RM${(amount / 100).toFixed(2)}`;
  if (analysis.best) return `${analysis.best.courier} is the lowest-cost verified option at ${cost(analysis.best.cost)} with a ${analysis.best.days}-day maximum estimate.${analysis.savings !== null ? ` It costs ${cost(analysis.savings)} less than the next verified option.` : ""} ${analysis.next}`;
  return `No verified courier recommendation.${analysis.priceLeader ? ` ${analysis.priceLeader.courier} leads on documented price at ${cost(analysis.priceLeader.cost)}${analysis.conditionalSavings === null ? "" : `, ${cost(analysis.conditionalSavings)} less than the next comparable quote`}. Eligibility still needs verification.` : ""} ${analysis.next}`;
}

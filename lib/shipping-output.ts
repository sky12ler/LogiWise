import { moneyMYR } from "./order-business";
import type { OrderAnalysis } from "./sme-orders";

type PricedService = { name: string; cost: number; contribution: number | null };

/**
 * States a service change in full words, from the recorded totals and contributions (in sen), so the direction
 * cannot be misread as a signed "change of -RM7.00". It only words figures that are already calculated.
 */
export function costComparison(current: PricedService, alternative: PricedService) {
  const gap = alternative.cost - current.cost;
  const price = gap > 0 ? `${alternative.name} costs ${moneyMYR(gap)} more than ${current.name} (${moneyMYR(alternative.cost)} vs ${moneyMYR(current.cost)}).`
    : gap < 0 ? `${alternative.name} costs ${moneyMYR(-gap)} less than ${current.name} (${moneyMYR(alternative.cost)} vs ${moneyMYR(current.cost)}).`
      : `${alternative.name} costs the same as ${current.name} (${moneyMYR(current.cost)} each).`;
  if (current.contribution === null || alternative.contribution === null) return `${price} The profit change cannot be verified from the record.`;
  const change = alternative.contribution - current.contribution;
  const profit = change < 0 ? `Profit falls by ${moneyMYR(-change)}, from ${moneyMYR(current.contribution)} with ${current.name} to ${moneyMYR(alternative.contribution)} with ${alternative.name}.`
    : change > 0 ? `Profit rises by ${moneyMYR(change)}, from ${moneyMYR(current.contribution)} with ${current.name} to ${moneyMYR(alternative.contribution)} with ${alternative.name}.`
      : `Profit stays the same at ${moneyMYR(current.contribution)}.`;
  return `${price} ${profit}`;
}

/**
 * The recommended option is the cheapest one with no shipping issue (including a delivery estimate later than the
 * customer's required date) and no open promise or cost-evidence question. Say so, and name the promised date when
 * its estimate fits it, always as an estimate.
 */
function promiseFit(best: NonNullable<OrderAnalysis["best"]>) {
  const promise = best.business.promise;
  return promise.status === "COMPATIBLE" && promise.date && promise.latest
    ? ` Its documented delivery estimate (latest ${promise.latest}) fits the customer's promised date of ${promise.date}. Delivery times are estimates, not guarantees.`
    : "";
}

export function orderRecommendation(analysis: OrderAnalysis, courier: string | null) {
  const best = analysis.best;
  const suitable = best
    ? `${best.quote.courier} · ${best.quote.service} ${analysis.preferredService ? "matches the seller’s documented service preference and passes the mandatory checks" : `is the lowest-cost option that passes every documented check${best.business.promise.date && best.business.promise.type !== "REQUEST" ? ", including the check against the customer's required delivery date" : ""}`}, at ${moneyMYR(best.cost)} with a ${best.days}-day maximum estimate.${promiseFit(best)}${analysis.savings !== null ? ` Savings versus the next verified option are ${moneyMYR(analysis.savings)}.` : ""}`
    : analysis.options.length ? "No courier passed all mandatory checks." : "";
  if (courier) return { summary: analysis.corrective, alternative: suitable, next: "Review the evidence and approve any change before booking." };
  return {
    summary: suitable || "Courier selection requires verified constraints and quotations.",
    alternative: "",
    next: best ? "Review the documented restrictions and submit your preferred option for approval." : "Correct the missing information and compare again.",
  };
}

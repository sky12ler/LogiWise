import { moneyMYR } from "./order-business";
import type { OrderAnalysis } from "./sme-orders";

export function orderRecommendation(analysis: OrderAnalysis, courier: string | null) {
  const best = analysis.best;
  const suitable = best
    ? `${best.quote.courier} · ${best.quote.service} ${analysis.preferredService ? "matches the seller’s documented service preference and passes the mandatory checks" : "is the lowest-cost option that passes the documented checks"}, at ${moneyMYR(best.cost)} with a ${best.days}-day maximum estimate.${analysis.savings !== null ? ` Savings versus the next verified option are ${moneyMYR(analysis.savings)}.` : ""}`
    : analysis.options.length ? "No courier passed all mandatory checks." : "";
  if (courier) return { summary: analysis.corrective, alternative: suitable, next: "Review the evidence and approve any change before booking." };
  return {
    summary: suitable || "Courier selection requires verified constraints and quotations.",
    alternative: "",
    next: best ? "Review the documented restrictions and submit your preferred option for approval." : "Correct the missing information and compare again.",
  };
}

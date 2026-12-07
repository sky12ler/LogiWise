import { malaysiaDate, moneyMYR, type BusinessFacts, type BusinessAssessment } from "./order-business";
import { courierRequestActions, type ShipmentLifecycle } from "./shipment-lifecycle";
import type { ShippingIssue } from "./shipping-readiness";
import type { ShippingProblem } from "./analysis-output";

export type Priority = "HIGH" | "MEDIUM" | "LOW" | "REQUIRES_REVIEW";
const rank: Record<Priority, number> = { HIGH: 0, REQUIRES_REVIEW: 1, MEDIUM: 2, LOW: 3 };

export function businessPriority(input: {
  order: { courier: string | null; financialReview: boolean; held: boolean; bookingState: string };
  business: BusinessAssessment;
  terms: BusinessFacts | null;
  shippingIssues: ShippingIssue[];
  problems: ShippingProblem[];
  lifecycle: ShipmentLifecycle;
  pendingDecisionAt?: Date;
  proposedCostIncrease: number | null;
  now: Date;
}) {
  const { order, business, terms, shippingIssues, problems, lifecycle, pendingDecisionAt, proposedCostIncrease, now } = input;
  const { financial, promise } = business;
  const deadline = promise.date ? Date.parse(`${promise.date}T23:59:59+08:00`) : null;
  const riskPromise = ["CONFLICT", "AT_RISK"].includes(promise.status);
  const imminent = riskPromise && (business.dispatchSoon || deadline !== null && deadline <= now.getTime() + 2 * 86_400_000);
  const providerProblem = lifecycle.issues[0];
  const operationalReview = shippingIssues.find(({ severity }) => severity === "REVIEW");
  const expiry = pendingDecisionAt && now.getTime() - pendingDecisionAt.getTime() > 24 * 3_600_000;
  const overTolerance = proposedCostIncrease !== null && terms?.maximumShippingIncrease != null && proposedCostIncrease > terms.maximumShippingIncrease;
  const highValue = terms?.highValueOrderThreshold != null && financial.revenue !== null && financial.revenue >= terms.highValueOrderThreshold;
  const completed = lifecycle.status === "Delivered" || lifecycle.status === "Returned to sender" || lifecycle.status === "Returned to you";
  const readinessIssues = completed ? [] : shippingIssues;
  const readinessReview = completed ? undefined : operationalReview;
  const reasons = [
    imminent && `The documented delivery promise is at risk and the decision is time-sensitive${promise.date ? ` (${promise.date})` : ""}.`,
    financial.negative && `Known direct costs exceed recorded revenue by ${moneyMYR(-financial.contribution!)}.`,
    !financial.negative && financial.belowThreshold && "The contribution or margin falls below the seller’s target.",
    overTolerance && `The eligible change costs ${moneyMYR(proposedCostIncrease)} more and exceeds the seller’s recorded tolerance.`,
    highValue && (riskPromise || Boolean(providerProblem) || readinessIssues.length > 0) && "The affected order meets the seller’s high-value review threshold.",
    readinessReview?.evidence, providerProblem?.evidence,
    expiry && "A shipping decision has awaited approval for more than 24 hours.",
    order.financialReview && "Previously approved evidence requires a new approval.",
    order.held && "The seller placed the order on hold.",
    readinessIssues[0]?.evidence,
    !completed && terms && financial.missing.length > 0 && `Estimated contribution is unverified. Missing ${financial.missing.join(", ")}.`,
  ].filter((entry): entry is string => typeof entry === "string" && Boolean(entry));
  const review = Boolean(readinessReview || lifecycle.issues.some(({ severity }) => severity === "REVIEW"));
  // Weighted SME model (LOGIWISE priority spec): Promise 30 · Financial 30 · Order readiness 20 · Urgency 20, each 0–3.
  const majorFinancial = financial.negative || business.majorLoss;
  const lifecycleHigh = lifecycle.issues.some(({ severity }) => severity === "HIGH");
  const deadlineSoon = deadline !== null && deadline <= now.getTime() + 2 * 86_400_000;
  const blocking = readinessIssues.length > 0 && business.dispatchSoon;
  const levels = completed ? { promise: 0, financial: 0, readiness: 0, urgency: 0 } : {
    promise: imminent || lifecycleHigh ? 3 : riskPromise || providerProblem ? 2 : promise.date && promise.status === "UNVERIFIED" ? 1 : 0,
    financial: majorFinancial ? 3 : financial.belowThreshold || overTolerance ? 2 : terms && financial.missing.length > 0 || highValue ? 1 : 0,
    readiness: blocking ? 3 : readinessReview || readinessIssues.some(({ code }) => code !== "COURIER_REQUIRED") || order.financialReview ? 2
      : readinessIssues.length > 0 || pendingDecisionAt || order.held ? 1 : 0,
    urgency: imminent || blocking ? 3 : expiry || providerProblem || riskPromise && deadlineSoon ? 2 : reasons.length > 0 ? 1 : 0,
  };
  const details = {
    promise: levels.promise === 3 ? "The delivery promise is breached or needs immediate remedy." : levels.promise === 2 ? "The ETA may exceed the customer promise." : levels.promise === 1 ? "The promise buffer is not yet verified." : "The promise has a sufficient delivery buffer or none is recorded.",
    financial: levels.financial === 3 ? "A confirmed loss or the seller’s major shortfall threshold is reached." : levels.financial === 2 ? "Contribution is below the seller’s minimum or the cost exceeds tolerance." : levels.financial === 1 ? "Cost evidence is incomplete or the order is high value." : "Contribution meets the seller’s targets.",
    readiness: levels.readiness === 3 ? "Readiness issues block an imminent dispatch." : levels.readiness === 2 ? "Order data conflicts or needs correction before booking." : levels.readiness === 1 ? "A normal pending decision, courier choice or hold." : "Ready to ship.",
    urgency: levels.urgency === 3 ? "The dispatch or promise deadline is imminent." : levels.urgency === 2 ? "A decision is overdue or a provider issue needs follow-up." : levels.urgency === 1 ? "A review is due without an imminent deadline." : "No action is time-critical.",
  };
  const weights = { promise: 30, financial: 30, readiness: 20, urgency: 20 } as const;
  const names = { promise: "Promise risk", financial: "Financial impact", readiness: "Order readiness", urgency: "Action urgency" } as const;
  const factors = (Object.keys(weights) as (keyof typeof weights)[]).map((key) => ({
    key, factor: names[key], weight: weights[key], risk: levels[key], contribution: Math.round(levels[key] * weights[key] / 3 * 10) / 10, detail: details[key] }));
  const score = Math.round(factors.reduce((sum, { risk, weight }) => sum + risk * weight, 0) / 3 * 10) / 10;
  const band: Priority = score >= 65 ? "HIGH" : score >= 35 ? "MEDIUM" : "LOW";
  // Confirmed urgent risks override the score: an imminent promise breach, a confirmed major loss or a major provider issue.
  const override = completed ? null : imminent ? "Confirmed urgent promise risk." : majorFinancial ? "Confirmed major financial loss." : lifecycleHigh ? "Confirmed major delivery issue." : null;
  const priority: Priority = override || band === "HIGH" ? "HIGH" : review ? "REQUIRES_REVIEW" : band;
  const evidenceIncomplete = priority === "HIGH" && (review || financial.completeness !== "COMPLETE");
  // A low score never skips required approval: a contribution shortfall still goes to the finance queue.
  const financeReview = !completed && (financial.belowThreshold || overTolerance || order.financialReview);
  const next = providerProblem?.kind ? courierRequestActions[providerProblem.kind]
    : providerProblem ? "Check the saved booking and confirm its status"
      : order.financialReview ? "Review the revised evidence and approve again"
        : pendingDecisionAt ? "Review the pending approval"
          : readinessReview?.recommendation || readinessIssues[0]?.recommendation
            || (overTolerance || financial.belowThreshold ? "Review contribution and delivery alternatives" : problems[0]?.correction || "Review readiness for dispatch");
  const attention = Boolean(reasons.length && (!completed || providerProblem || order.financialReview));
  return { priority, score, band, factors, override, evidenceIncomplete, financeReview, attention: attention || financeReview, reasons: [...new Set(reasons)], next, financialImpact: financial.contribution, contributionGap: financial.contributionGap,
    knownCostIncrease: proposedCostIncrease, evidence: review ? "Requires verification" : financial.completeness !== "COMPLETE" ? "Contribution unverified" : "Recorded evidence",
    commitment: promise.date, urgency: deadline, owner: "Seller", status: order.held ? "On hold" : pendingDecisionAt ? "Awaiting approval"
      : providerProblem ? lifecycle.status : order.financialReview ? "Reapproval required" : "Review due",
    evaluatedDate: malaysiaDate(now) };
}

export type BusinessPriority = ReturnType<typeof businessPriority>;

export function compareBusinessPriority(a: BusinessPriority, b: BusinessPriority) {
  return rank[a.priority] - rank[b.priority] || b.score - a.score || (a.urgency ?? Infinity) - (b.urgency ?? Infinity)
    || (a.contributionGap ?? Infinity) - (b.contributionGap ?? Infinity) || 0;
}

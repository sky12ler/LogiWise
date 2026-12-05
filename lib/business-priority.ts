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
  const completed = lifecycle.status === "Delivered" || lifecycle.status === "Returned to sender";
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
  const high = !completed && (imminent || financial.negative || business.majorLoss || lifecycle.issues.some(({ severity }) => severity === "HIGH"));
  const medium = !completed && (riskPromise || financial.belowThreshold || overTolerance || Boolean(pendingDecisionAt) || order.financialReview
    || readinessIssues.some(({ code }) => code !== "COURIER_REQUIRED"));
  const priority: Priority = high ? "HIGH" : review ? "REQUIRES_REVIEW" : medium ? "MEDIUM" : "LOW";
  const next = providerProblem?.kind ? courierRequestActions[providerProblem.kind]
    : providerProblem ? "Check the saved booking and confirm its status"
      : order.financialReview ? "Review the revised evidence and approve again"
        : pendingDecisionAt ? "Review the pending approval"
          : readinessReview?.recommendation || readinessIssues[0]?.recommendation
            || (overTolerance || financial.belowThreshold ? "Review contribution and delivery alternatives" : problems[0]?.correction || "Review readiness for dispatch");
  const attention = Boolean(reasons.length && (!completed || providerProblem || order.financialReview));
  return { priority, attention, reasons: [...new Set(reasons)], next, financialImpact: financial.contribution, contributionGap: financial.contributionGap,
    knownCostIncrease: proposedCostIncrease, evidence: review ? "Requires verification" : financial.completeness !== "COMPLETE" ? "Contribution unverified" : "Recorded evidence",
    commitment: promise.date, urgency: deadline, owner: "Seller", status: order.held ? "On hold" : pendingDecisionAt ? "Awaiting approval"
      : providerProblem ? lifecycle.status : order.financialReview ? "Reapproval required" : "Review due",
    evaluatedDate: malaysiaDate(now) };
}

export type BusinessPriority = ReturnType<typeof businessPriority>;

export function compareBusinessPriority(a: BusinessPriority, b: BusinessPriority) {
  return rank[a.priority] - rank[b.priority] || (a.urgency ?? Infinity) - (b.urgency ?? Infinity)
    || (a.contributionGap ?? Infinity) - (b.contributionGap ?? Infinity) || 0;
}

import type { AssistantWorkspace } from "./assistant-types";
import { db } from "./db";
import { moneyMYR } from "./order-business";
import { quoteSchema } from "./shipping-readiness";
import { orderAnalysis, orderInclude, ordersWithAnalysis } from "./sme-orders";
import { compareBusinessPriority } from "./business-priority";
import { costComparison, orderRecommendation } from "./shipping-output";
import type { ProfitFacts } from "./assistant-figures";
import { incidentAnalysis, rankIncidents } from "./incident-analysis";
import { findQuotationReview } from "./quotation-reviews";
import { quotationSummary } from "./quotation-analysis";
import { evaluateIncident } from "./recovery-evaluation";
import { detailedRecovery } from "./detailed-recovery";
import { assistantTopics } from "./assistant-topics";
import { rejectedCandidatesEvidence } from "./rejected-candidates";

export type AssistantContext = {
  workspace: AssistantWorkspace;
  question: string;
  previousQuestions: string[];
  reference?: string;
  evidence?: Record<string, string>;
  /** Set when the order has a current and a recommended service with different profits, so the reply can be checked. */
  profitFacts?: ProfitFacts;
  demoAnswer: string;
};

const label = (value: string) => value.toLowerCase().replaceAll("_", " ");

function shippingGuidance(question: string) {
  if (assistantTopics.smeProfit.test(question)) return "To estimate contribution, subtract recorded product, shipping and fulfilment costs and fees from net sales and shipping revenue. Open an order to check its estimate and any missing costs.";
  if (assistantTopics.smePromise.test(question)) return "Compare the latest verified arrival estimate with the customer commitment. If the service misses it, compare eligible faster services and their contribution before deciding.";
  if (assistantTopics.smeCost.test(question)) return "Compare itemised shipping totals for services that meet the parcel restrictions and delivery deadline. Open an order to review its verified quote and any corrective actions.";
  return "Open an order to see readiness checks, delivery commitments, expected contribution, and options for correcting shipping exceptions.";
}

function logisticsGuidance(question: string) {
  if (assistantTopics.logisticsRoute.test(question)) return "Check confirmed tracking and the affected shipments first. Verify route coverage, driver availability and remaining payload before approving reassignment. Update the ETA only from a verified estimate.";
  if (assistantTopics.logisticsLoss.test(question)) return "For a missing parcel, check the last confirmed scan and handover. For damage, preserve photos and handling evidence. Confirm the incident category before following its recovery plan.";
  if (assistantTopics.logisticsPriority.test(question)) return "Confirm the incident category, tracking status, customer impact and SLA. Use the recorded deadline and evidence to prioritise the case and choose the applicable recovery plan.";
  return "Open an incident to review its classification, priority, SLA and the next step in its condition-based recovery plan.";
}

export async function resolveAssistantContext(
  workspace: AssistantWorkspace,
  question: string,
  previousQuestions: string[],
  selected?: { orderId?: string; id?: string; quotationId?: string },
): Promise<AssistantContext | null> {
  const input = { workspace, question, previousQuestions };
  const topic = (assistantTopics.followUp.test(question)
    ? previousQuestions.at(-1) || question : question).toLowerCase();

  if (workspace === "SME") {
    const organisation = { type: "SME", name: "HappyMart Store" };
    if (selected?.quotationId) {
      const review = await findQuotationReview(selected.quotationId);
      if (!review) return null;
      const recommendation = quotationSummary(review.analysis);
      const risks = review.analysis.options.flatMap((option) => option.risks.slice(0, 1).map((risk) => `${option.courier}: ${risk}`)).slice(0, 3).join(" ");
      const comparison = assistantTopics.quoteCompare.test(topic) ? review.analysis.options.slice(0, 6).map((option) =>
        `${option.courier} · ${moneyMYR(option.cost)} · ${option.days} days · ${label(option.suitability)}${option.risks[0] ? `. ${option.risks[0]}` : ""}`).join("\n") : "";
      return { ...input, reference: review.analysis.shipment.reference || "Quotation review",
        evidence: { recommendation, risks, comparison, clarification: review.analysis.missing.join(" ") },
        demoAnswer: comparison ? `${comparison}\n\n${recommendation}`
          : assistantTopics.quoteRisk.test(topic) ? `${recommendation} ${risks} ${review.analysis.missing.join(" ")}`.trim() : recommendation };
    }
    if (!selected?.orderId && !selected?.id) {
      if (!assistantTopics.smeQueue.test(topic)) return { ...input, demoAnswer: shippingGuidance(topic) };
      const queue = (await ordersWithAnalysis()).filter(({ analysis }) => analysis.priority.attention)
        .sort((a, b) => compareBusinessPriority(a.analysis.priority, b.analysis.priority) || a.orderNumber.localeCompare(b.orderNumber));
      const ranking = queue.length ? queue.slice(0, 3).map(({ orderNumber, analysis }, index) =>
        `${index + 1}. ${orderNumber} · ${analysis.priority.priority.replaceAll("_", " ")}. ${analysis.priority.reasons[0]} ${analysis.priority.next}.`).join("\n")
        : "No seller orders currently need attention.";
      return { ...input, demoAnswer: ranking, evidence: { queue: ranking } };
    }
    if (!selected.orderId) {
      const comparison = await db.shipment.findFirst({
        where: { id: selected.id, organisation },
        select: { reference: true, recommendation: { select: { explanation: true } } },
      });
      if (!comparison) return null;
      const recommendation = comparison.recommendation?.explanation || "This shipping comparison has no saved recommendation.";
      return { ...input, reference: comparison.reference, evidence: { recommendation }, demoAnswer: `${comparison.reference}. ${recommendation}` };
    }
    const order = await db.smeOrder.findFirst({
      where: { id: selected.orderId, organisation },
      include: orderInclude,
    });
    if (!order) return null;
    const analysis = orderAnalysis(order);
    const assessment = analysis.business;
    const issues = analysis.check.issues;
    const decision = orderRecommendation(analysis, order.courier);
    const quote = quoteSchema.safeParse(order.quote);
    const verifiedQuote = quote.success && quote.data.courier === order.courier && quote.data.code === order.serviceCode
      && !analysis.unresolvedQuote ? quote.data : null;
    const cost = assessment.financial.contribution === null
      ? `Estimated contribution cannot be verified.${assessment.financial.missing.length ? ` Missing ${assessment.financial.missing.join(", ")}.` : ""}`
      : `Estimated contribution${verifiedQuote ? ` with the current ${verifiedQuote.courier} ${verifiedQuote.service}` : ""} is ${moneyMYR(assessment.financial.contribution)}${assessment.financial.belowThreshold ? ", below the seller’s threshold" : ""}.`;
    const courier = verifiedQuote
      ? `The recorded ${verifiedQuote.courier} ${verifiedQuote.service} quote is ${moneyMYR(Math.round(verifiedQuote.total * 100))}.`
      : "There is no verified current courier quotation.";
    const next = issues.length ? issues.slice(0, 2).map(({ evidence, recommendation }) => `${evidence} Next, ${recommendation.charAt(0).toLowerCase()}${recommendation.slice(1)}.`).join(" ")
      : order.financialReview ? "Review the changed quotation and request reapproval before booking." : "Review the recorded requirements before dispatch.";
    // Said outright, so a question that assumes a missing cost is not explained as if it were true.
    const missingCosts = assessment.financial.contribution !== null && assessment.financial.shipping !== null && !assessment.financial.missing.length
      ? `No cost is missing. Seller-paid shipping is recorded as ${moneyMYR(assessment.financial.shipping)}.` : "";
    const promise = assessment.promise.evidence;
    const { lifecycle, benchmark } = analysis;
    const booking = `Recorded booking state is ${label(order.bookingState)}.${lifecycle.bookingReference ? ` Reference ${lifecycle.bookingReference}.` : ""}${lifecycle.trackingId ? ` Tracking ${lifecycle.trackingId}.` : ""}`;
    const tracking = `${lifecycle.status}.${lifecycle.events[0] ? ` Latest event: ${lifecycle.events[0].description} (${lifecycle.events[0].occurredAt}).` : ""}${lifecycle.expectedDelivery ? ` Mock ETA ${lifecycle.expectedDelivery}.` : ""}`;
    const benchmarkSummary = benchmark ? `${benchmark.count} like-for-like synthetic samples range from ${moneyMYR(benchmark.lowest)} to ${moneyMYR(benchmark.highest)}, with a median of ${moneyMYR(benchmark.median)}. Quote difference from median: ${moneyMYR(benchmark.difference)}.` : "Insufficient Comparable Market Data.";
    const lifecycleRisks = lifecycle.issues.slice(0, 3).map(({ title, evidence, impact }) => `${title}: ${evidence} ${impact}`).join(" ");
    // The recommended option against the current service, in full words (never a signed "change of -RM7.00").
    const currentQuote = quote.success ? quote.data : null;
    const best = analysis.best;
    const contribution = best && currentQuote && best.code !== currentQuote.code && assessment.financial.shipping !== null
      ? ` ${costComparison(
        { name: `${currentQuote.courier} ${currentQuote.service}`, cost: assessment.financial.shipping, contribution: assessment.financial.contribution },
        { name: `${best.quote.courier} ${best.quote.service}`, cost: best.cost, contribution: best.business.financial.contribution ?? null },
      )}` : "";
    const bestProfit = best?.business.financial.contribution ?? null;
    const profitFacts: ProfitFacts | undefined = best && currentQuote && best.quote.service !== currentQuote.service && bestProfit !== null
      && assessment.financial.contribution !== null && bestProfit !== assessment.financial.contribution
      ? { current: { service: currentQuote.service, profit: moneyMYR(assessment.financial.contribution) }, alternative: { service: best.quote.service, profit: moneyMYR(bestProfit) } } : undefined;
    const recommendation = [decision.summary, decision.alternative, decision.next].filter(Boolean).join(" ");
    const risks = analysis.problems.slice(0, 3).map(({ title, evidence, correction }) => `${title}: ${evidence} ${correction}.`).join(" ");
    const sourceConflicts = analysis.sourceVerification.findings.map(({ source, timestamp, evidence, recommendation }) => `${source}${timestamp ? ` (${timestamp})` : ""}: ${evidence} ${recommendation}`).join(" ");
    const guidance = assistantTopics.orderSource.test(topic) && sourceConflicts ? sourceConflicts
      : assistantTopics.orderBenchmark.test(topic) ? benchmarkSummary
      : assistantTopics.orderTracking.test(topic) ? `${tracking} ${lifecycleRisks}`.trim()
      : assistantTopics.orderBooking.test(topic) ? `${booking} ${next}`
      : assistantTopics.orderMoney.test(topic) ? `${cost} ${courier}${contribution}`
      : assistantTopics.orderPromise.test(topic) ? `${promise} ${next}`
      : assistantTopics.orderRisk.test(topic) ? [analysis.priority.reasons[0], risks || lifecycleRisks].filter(Boolean).join(" ") || "The documented evidence shows no shipping or contribution issue."
      : assistantTopics.orderCourier.test(topic) ? recommendation
      : `${promise} ${cost} ${next}`;
    return {
      ...input, reference: order.orderNumber, profitFacts, evidence: { promise, cost: cost + contribution, missingCosts, courier, next, booking, recommendation, risks, tracking, lifecycleRisks, benchmark: benchmarkSummary, sourceConflicts },
      demoAnswer: `${order.orderNumber}. ${guidance}`,
    };
  }

  if (!selected?.id) {
    if (!assistantTopics.logisticsQueue.test(topic)) return { ...input, demoAnswer: logisticsGuidance(topic) };
    const cases = await db.incident.findMany({
      where: { status: { not: "RESOLVED" }, organisation: { type: "LOGISTICS", name: "SwiftTrack Logistics" } },
      include: { actions: { orderBy: [{ createdAt: "desc" }, { id: "desc" }] } },
    });
    const ranked = rankIncidents(cases.map((entry) => ({ ...entry, analysis: incidentAnalysis(entry) })));
    const [first] = ranked;
    if (!first) return { ...input, demoAnswer: "The operations queue has no open incidents." };
    const counts = ["HIGH", "MEDIUM", "LOW", "REQUIRES_REVIEW"].map((priority) => `${ranked.filter((entry) => entry.analysis.priority === priority).length} ${label(priority)}`).join(" · ");
    const summary = assistantTopics.logisticsQueueList.test(topic) ? `${ranked.length} open cases across the workspace · ${counts}.\n${ranked.slice(0, 10).map((entry, i) => `${i + 1}. ${entry.incidentNumber} · ${label(entry.analysis.priority)} · ${entry.analysis.next}`).join("\n")}${ranked.length > 10 ? "\nOpen the incident queue for the remaining cases and their reasons." : ""}`
      : `${first.incidentNumber} is first in the current open priority queue with ${label(first.analysis.priority)} priority. ${first.analysis.priorityReason} ${first.analysis.next}.`;
    return { ...input, evidence: { queue: summary }, demoAnswer: summary };
  }
  const incident = await db.incident.findFirst({
    where: { id: selected.id, organisation: { type: "LOGISTICS", name: "SwiftTrack Logistics" } },
    include: { actions: { orderBy: [{ createdAt: "desc" }, { id: "desc" }] }, evidences: { select: { id: true } }, communications: { select: { message: true, approvalState: true, deliveryState: true } } },
  });
  if (!incident) return null;
  const analysis = incidentAnalysis(incident);
  const { plan, sla } = analysis;
  const priority = `Recorded priority is ${label(analysis.priority)}. ${analysis.priorityReason}`;
  const category = `Recorded classification is ${incident.category}.`;
  const next = analysis.resolved ? "This case is recorded as resolved." : `Next: ${analysis.next}. ${analysis.review.join(" ")}`.trim();
  const draft = incident.communications[0];
  const response = draft ? `Saved ${label(draft.approvalState)} customer message · ${label(draft.deliveryState)}. ${draft.message}` : "There is no saved customer response.";
  const operationalTopic = assistantTopics.logisticsOperational.test(topic);
  const detailed = operationalTopic ? detailedRecovery(incident, await evaluateIncident(db, incident)) : null;
  const resourceSummary = detailed ? [
    detailed.recommended.summary,
    detailed.recommended.route?.spec ? `${detailed.recommended.route.id} · ${detailed.recommended.route.spec.distanceKm} km · ${detailed.recommended.route.spec.minutes} min · ${detailed.recommended.route.spec.stops.join(" → ")}.` : "",
    detailed.candidates.partial.length ? `Partial option: ${detailed.candidates.partial[0].driverId} can cover ${detailed.candidates.partial[0].covered.join(", ")}. Escalate ${detailed.candidates.partial[0].uncovered.join(", ")}.` : "",
    `Feasibility: ${detailed.feasibility.label}.`,
    `Next review: ${detailed.monitoring.trigger}.`,
  ].filter(Boolean).join(" ") : "";
  const guidance = assistantTopics.logisticsReply.test(topic) ? response
    : assistantTopics.logisticsHistory.test(topic) ? `${incident.actions[0]?.actionType ? `Latest recorded action: ${label(incident.actions[0].actionType)}. ` : ""}${next}`
    : analysis.resolved || plan.checks.length ? `${priority} ${next}`
    : detailed ? `${resourceSummary} ${next}`
    : assistantTopics.logisticsUrgency.test(topic) ? `${priority} ${sla} ${next}`
    : assistantTopics.logisticsEta.test(topic) ? `${next} ${logisticsGuidance(topic)}`
    : `${category} ${priority} ${next}`;
  // The feasibility check's rejected drivers and routes, with the reasons it recorded.
  const rejected: Record<string, string> = detailed ? { rejected: rejectedCandidatesEvidence(detailed.feasibility.rejected) } : {};
  return { ...input, reference: incident.incidentNumber, evidence: { category, priority, sla, next, ...(detailed ? { resources: resourceSummary } : {}), ...rejected, ...(assistantTopics.logisticsReply.test(topic) ? { response } : {}) }, demoAnswer: `${incident.incidentNumber}. ${guidance}` };
}

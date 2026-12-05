import type { AssistantWorkspace } from "./assistant-types";
import { db } from "./db";
import { moneyMYR } from "./order-business";
import { quoteSchema } from "./shipping-readiness";
import { orderAnalysis, orderInclude } from "./sme-orders";
import { orderRecommendation } from "./shipping-output";
import { incidentAnalysis, rankIncidents } from "./incident-analysis";
import { findQuotationReview } from "./quotation-reviews";
import { quotationSummary } from "./quotation-analysis";
import { fleetContext } from "./demo-fleet";

export type AssistantContext = {
  workspace: AssistantWorkspace;
  question: string;
  previousQuestions: string[];
  reference?: string;
  evidence?: Record<string, string>;
  demoAnswer: string;
};

const label = (value: string) => value.toLowerCase().replaceAll("_", " ");

function shippingGuidance(question: string) {
  if (/contribution|profit|margin/.test(question)) return "To estimate contribution, subtract recorded product, shipping and fulfilment costs and fees from net sales and shipping revenue. Open an order to check its estimate and any missing costs.";
  if (/promise|deadline|late|delay/.test(question)) return "Compare the latest verified arrival estimate with the customer commitment. If the service misses it, compare eligible faster services and their contribution before deciding.";
  if (/cost|save|rate|courier|compar|recommend/.test(question)) return "Compare itemised shipping totals for services that meet the parcel restrictions and delivery deadline. Open an order to review its verified quote and any corrective actions.";
  return "Open an order to see readiness checks, delivery commitments, expected contribution, and options for correcting shipping exceptions.";
}

function logisticsGuidance(question: string) {
  if (/driver|rerout|route|eta/.test(question)) return "Check confirmed tracking and the affected shipments first. Verify route coverage, driver availability and remaining payload before approving reassignment. Update the ETA only from a verified estimate.";
  if (/missing|lost|damage/.test(question)) return "For a missing parcel, check the last confirmed scan and handover. For damage, preserve photos and handling evidence. Confirm the incident category before following its recovery plan.";
  if (/priority|sla|classif|delay/.test(question)) return "Confirm the incident category, tracking status, customer impact and SLA. Use the recorded deadline and evidence to prioritise the case and choose the applicable recovery plan.";
  return "Open an incident to review its classification, priority, SLA and the next step in its condition-based recovery plan.";
}

export async function resolveAssistantContext(
  workspace: AssistantWorkspace,
  question: string,
  previousQuestions: string[],
  selected?: { orderId?: string; id?: string; quotationId?: string },
): Promise<AssistantContext | null> {
  const input = { workspace, question, previousQuestions };
  const topic = (/^(why|how so|what about it|tell me more)[?.!]*$/i.test(question)
    ? previousQuestions.at(-1) || question : question).toLowerCase();

  if (workspace === "SME") {
    const organisation = { type: "SME", name: "HappyMart Store" };
    if (selected?.quotationId) {
      const review = await findQuotationReview(selected.quotationId);
      if (!review) return null;
      const recommendation = quotationSummary(review.analysis);
      const risks = review.analysis.options.flatMap((option) => option.risks.slice(0, 1).map((risk) => `${option.courier}: ${risk}`)).slice(0, 3).join(" ");
      const comparison = /compar|alternative|options|table/.test(topic) ? review.analysis.options.slice(0, 6).map((option) =>
        `${option.courier} · ${moneyMYR(option.cost)} · ${option.days} days · ${label(option.suitability)}${option.risks[0] ? `. ${option.risks[0]}` : ""}`).join("\n") : "";
      return { ...input, reference: review.analysis.shipment.reference || "Quotation review",
        evidence: { recommendation, risks, comparison, clarification: review.analysis.missing.join(" ") },
        demoAnswer: comparison ? `${comparison}\n\n${recommendation}`
          : /risk|why|eligib|missing|valid/.test(topic) ? `${recommendation} ${risks} ${review.analysis.missing.join(" ")}`.trim() : recommendation };
    }
    if (!selected?.orderId && !selected?.id) return { ...input, demoAnswer: shippingGuidance(topic) };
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
      : `Estimated contribution is ${moneyMYR(assessment.financial.contribution)}${assessment.financial.belowThreshold ? ", below the seller’s threshold" : ""}.`;
    const courier = verifiedQuote
      ? `The recorded ${verifiedQuote.courier} ${verifiedQuote.service} quote is ${moneyMYR(Math.round(verifiedQuote.total * 100))}.`
      : "There is no verified current courier quotation.";
    const next = issues.length ? issues.slice(0, 2).map(({ evidence, recommendation }) => `${evidence} Next, ${recommendation.charAt(0).toLowerCase()}${recommendation.slice(1)}.`).join(" ")
      : order.financialReview ? "Review the changed quotation and request reapproval before booking." : "Review the recorded requirements before dispatch.";
    const promise = assessment.promise.evidence;
    const booking = `Recorded booking state is ${label(order.bookingState)}.`;
    const alternativeContribution = analysis.best?.business.financial.contribution;
    const contribution = analysis.best && alternativeContribution != null && assessment.financial.contribution !== null
      ? ` ${analysis.best.quote.service} would leave ${moneyMYR(alternativeContribution)}, a change of ${moneyMYR(alternativeContribution - assessment.financial.contribution)}.` : "";
    const recommendation = [decision.summary, decision.alternative, decision.next].filter(Boolean).join(" ");
    const risks = analysis.problems.slice(0, 3).map(({ title, evidence, correction }) => `${title}: ${evidence} ${correction}.`).join(" ");
    const guidance = /book|handover/.test(topic) ? `${booking} ${next}`
      : /profit|margin|cost|contribution|price/.test(topic) ? `${cost} ${courier}${contribution}`
      : /promise|deadline|eta|commitment|late/.test(topic) ? `${promise} ${next}`
      : /risks?|not ready|problems?/.test(topic) ? risks || "The documented evidence shows no shipping or contribution issue."
      : /courier|compar|quote|recommend|sav(e|ings)|best value/.test(topic) ? recommendation
      : `${promise} ${cost} ${next}`;
    return {
      ...input, reference: order.orderNumber, evidence: { promise, cost: cost + contribution, courier, next, booking, recommendation, risks },
      demoAnswer: `${order.orderNumber}. ${guidance}`,
    };
  }

  if (!selected?.id) {
    if (!/priorit|which (?:case|incident)|handle first|queue/.test(topic)) return { ...input, demoAnswer: logisticsGuidance(topic) };
    const cases = await db.incident.findMany({
      where: { status: { not: "RESOLVED" }, organisation: { type: "LOGISTICS", name: "SwiftTrack Logistics" } },
      include: { actions: { orderBy: [{ createdAt: "desc" }, { id: "desc" }] } },
    });
    const ranked = rankIncidents(cases.map((entry) => ({ ...entry, analysis: incidentAnalysis(entry) })));
    const [first] = ranked;
    if (!first) return { ...input, demoAnswer: "The operations queue has no open incidents." };
    const counts = ["HIGH", "MEDIUM", "LOW", "REQUIRES_REVIEW"].map((priority) => `${ranked.filter((entry) => entry.analysis.priority === priority).length} ${label(priority)}`).join(" · ");
    const summary = /queue/.test(topic) ? `${ranked.length} open cases across the workspace · ${counts}.\n${ranked.slice(0, 10).map((entry, i) => `${i + 1}. ${entry.incidentNumber} · ${label(entry.analysis.priority)} · ${entry.analysis.next}`).join("\n")}${ranked.length > 10 ? "\nOpen the incident queue for the remaining cases and their reasons." : ""}`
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
  const driverTopic = /driver|reassign/.test(topic);
  const fleet = driverTopic && !plan.checks.length && !analysis.resolved && plan.steps.some(({ capability }) => capability === "driver") ? await fleetContext(db, incident) : null;
  const driver = fleet ? fleet.drivers.filter(({ eligible }) => eligible).map(({ name }) => name).join(", ") : "";
  const availability = fleet ? driver ? `Available verified demo drivers for the ${fleet.requiredKg} kg load: ${driver}. Review the plan prerequisites before approving reassignment.` : "No verified replacement driver can take the affected load. Escalate for dispatcher review." : "Driver reassignment needs a matching recovery path and verified fleet evidence.";
  const guidance = /reply|draft|respond|customer message/.test(topic) ? response
    : /happened|history|outcome/.test(topic) ? `${incident.actions[0]?.actionType ? `Latest recorded action: ${label(incident.actions[0].actionType)}. ` : ""}${next}`
    : analysis.resolved || plan.checks.length ? `${priority} ${next}`
    : driverTopic ? `${next} ${availability}`
    : /priority|sla|urgent/.test(topic) ? `${priority} ${sla} ${next}`
    : /driver|rerout|route|eta/.test(topic) ? `${next} ${logisticsGuidance(topic)}`
    : `${category} ${priority} ${next}`;
  return { ...input, reference: incident.incidentNumber, evidence: { category, priority, sla, next, ...(fleet ? { availability } : {}), ...(/reply|draft|respond|customer message/.test(topic) ? { response } : {}) }, demoAnswer: `${incident.incidentNumber}. ${guidance}` };
}

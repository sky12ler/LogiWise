import { randomUUID } from "node:crypto";
import { Prisma } from "@logiwise/prisma";
import { z } from "zod";
import { db, ensureSeeded } from "./db";
import { canChangeService, demoQuotations, isHandedOver, orderActions, orderInput, quoteSchema, verifyOrder, type ShippingQuote } from "./shipping-readiness";
import { assessBusiness, businessInput, canRevisePromise, malaysiaDate, moneyMYR, promiseDeadline, promiseNeedsReview, readBusiness } from "./order-business";
import { decisionEvidence, evidenceKey } from "./decision-evidence";
import { courierRank, type AnalysisMeta, type CourierSuitability, type ShippingProblem } from "./analysis-output";
import { courierRequestActions, shipmentLifecycle } from "./shipment-lifecycle";
import { mockCarrier, shippingCaseFixtures } from "./carrier-adapter";
import { rateBenchmark } from "./rate-benchmark";
import { orderSourceInput, readOrderSources, sourceIdentity, verifyOrderSources } from "./order-source-verification";
import { businessPriority } from "./business-priority";
import { communicationDetails, customerUpdateState } from "./customer-communication";
import { smeEmailFacts, withSignOff } from "./agents/customer-email";
import { draftNotice, sameFacts, templateDraft, type DraftNotice, type EmailDraftOutcome } from "./customer-email-draft";

const actor = "HappyMart Store demo seller";
export const orderInclude = {
  exceptions: true, actions: { orderBy: { createdAt: "desc" }, take: 40 }, requests: true,
  decisions: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 20 },
  trackingEvents: { orderBy: [{ occurredAt: "desc" }, { eventKey: "desc" }], take: 100 },
  courierRequests: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 40 },
} as const satisfies Prisma.SmeOrderInclude;

const dayIn = (days: number) => malaysiaDate(new Date(Date.now() + days * 86_400_000));
function demoOrders() {
  const common = { parcelCategory: "General goods", weightKg: 2, lengthCm: 30, widthCm: 20, heightCm: 15, budget: 35 };
  return [
    { ...common, orderNumber: "HM-3001", recipient: "Aina", destination: "George Town", postcode: "10200", serviceCode: "PARCEL_STANDARD", requiredBy: dayIn(2), bookingState: "COURIER_SELECTED" },
    { ...common, orderNumber: "HM-3002", recipient: "Kumar", destination: "Shah Alam", postcode: "40000", requiredBy: dayIn(5), bookingState: "NOT_BOOKED" },
    { ...common, orderNumber: "HM-3003", recipient: "Mei", destination: "Ipoh", postcode: "", bookingState: "NOT_BOOKED" },
    { ...common, orderNumber: "HM-3004", recipient: "Hana", destination: "Johor Bahru", postcode: "80000", serviceCode: "PARCEL_EXPRESS", bookingState: "BOOKING_PENDING" },
    { ...common, orderNumber: "HM-3005", recipient: "Faris", destination: "Kota Kinabalu", postcode: "88000", serviceCode: "BORNEO_STANDARD", bookingState: "BOOKED", bookingReference: "SYNTH-CONF-05" },
    { ...common, orderNumber: "HM-3006", recipient: "Liyana", destination: "Melaka", postcode: "75000", serviceCode: "PARCEL_STANDARD", bookingState: "HANDED_OVER", bookingReference: "SYNTH-CONF-06" },
    { ...common, orderNumber: "HM-3007", recipient: "Ravi", destination: "Kuala Lumpur", postcode: "50000", serviceCode: "PARCEL_STANDARD", bookingState: "DISPATCHED", bookingReference: "SYNTH-CONF-07" },
  ];
}

function demoBusinessOrders() {
  const base = {
    origin: "Ipoh", destination: "Shah Alam", postcode: "40000", parcelCategory: "General goods", weightKg: 2,
    lengthCm: 30, widthCm: 20, heightCm: 15, budget: 35, currency: "MYR", sellingPrice: 100,
    discount: 0, customerShipping: 0, productCost: 60, packagingCost: 5, marketplaceFees: 0,
    paymentFees: 0, otherCosts: 0, platform: "HappyMart demo storefront", minimumContribution: 15,
    commitmentType: "SELLER", commitmentSource: "Order confirmation", dispatchBy: dayIn(0),
  };
  return [
    { ...base, orderNumber: "HM-PROMISE-01", recipient: "Aina", serviceCode: "PARCEL_STANDARD", promisedBy: dayIn(2) },
    { ...base, orderNumber: "HM-PROMISE-02", recipient: "Kumar", sellingPrice: 115, customerShipping: 4, promisedBy: dayIn(5), minimumContribution: 30 },
    { ...base, orderNumber: "HM-PROMISE-03", recipient: "Mei", serviceCode: "PARCEL_STANDARD", promisedBy: dayIn(5), productCost: null },
    { ...base, orderNumber: "HM-PROMISE-04", recipient: "Hana", serviceCode: "PARCEL_STANDARD", promisedBy: dayIn(5), commitmentType: "MARKETPLACE", commitmentSource: "Marketplace order SLA", minimumContribution: 24 },
  ];
}

function demoRiskOrders() {
  const base = demoBusinessOrders()[0];
  return [
    { ...base, orderNumber: "HM-RISK-MARGIN", promisedBy: dayIn(2), minimumContribution: 23 },
    { ...base, orderNumber: "HM-RISK-PARCEL", lengthCm: null, promisedBy: dayIn(6) },
    { ...base, orderNumber: "HM-RISK-SERVICE", postcode: "88000", promisedBy: dayIn(6) },
    { ...base, orderNumber: "HM-RISK-EXPIRED", promisedBy: dayIn(6) },
    { ...base, orderNumber: "HM-RISK-TOTAL", promisedBy: dayIn(6) },
    { ...base, orderNumber: "HM-RISK-READY", promisedBy: dayIn(6) },
  ];
}

function demoSourceOrders() {
  const now = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000).toISOString();
  const base = { ...demoBusinessOrders()[0], promisedBy: dayIn(7), sourceUpdatedAt: now, omsUpdatedAt: now, commitmentType: "SELLER", refundTreatment: "NONE" };
  return [
    { ...base, orderNumber: "HM-SRC-WEIGHT", sourcePlatform: "Synthetic Marketplace", externalOrderId: "MK-5501", omsReference: "OMS-9921", omsWeightKg: 2, quoteWeightKg: 1, quotedAt: now },
    { ...base, orderNumber: "HM-SRC-URGENT", sourcePlatform: "Synthetic Storefront", externalOrderId: "SF-5512", promisedBy: dayIn(1), minimumContribution: 30 },
    { ...base, orderNumber: "HM-SRC-LOSS", sourcePlatform: "Synthetic Storefront", externalOrderId: "SF-5513", sellingPrice: 65, productCost: 69 },
    { ...base, orderNumber: "HM-SRC-LOW", sourcePlatform: "Synthetic Marketplace", externalOrderId: "MK-5504", productCost: null, minimumContribution: null },
  ];
}

export async function smeOrganisation() {
  await ensureSeeded();
  return db.organisation.findFirstOrThrow({ where: { type: "SME", name: "HappyMart Store" } });
}

export async function listOrders() {
  const org = await smeOrganisation();
  const orders = await db.smeOrder.findMany({ where: { organisationId: org.id }, include: orderInclude, orderBy: { createdAt: "desc" } });
  return Promise.all(orders.map(async (order) => {
    // A quote can expire between page loads. Update the stored verification when it changes.
    const budgetException = hasBudgetException(order.actions, order.quote);
    const now = new Date();
    const check = verifyShipping(order, now, budgetException);
    const businessAssessment = summarizeBusiness(order, now);
    const evidenceIssues = check.issues.filter(({ code }) => ["SOURCE_RELIABILITY", "CHARGE_DISCREPANCY", "DEADLINE_CONFLICT", "SERVICE_ELIGIBILITY"].includes(code));
    const sourceFindings = verifyOrderSources(order, now).findings.length > 0;
    const confirmed = evidenceIssues.length || sourceFindings ? await db.smeDecision.findMany({
      where: { orderId: order.id, state: "CONFIRMED", kind: { in: ["KEEP_SERVICE", "SELECT_SERVICE"] } },
      select: { evidence: true },
    }) : [];
    // A late courier the seller knowingly chose (override) is not lost evidence.
    const knowinglyAccepted = !sourceFindings && canOverride(evidenceIssues) && confirmed.some(({ evidence }) => decisionEvidence.safeParse(evidence).data?.override);
    const lostEvidence = confirmed.length > 0 && !knowinglyAccepted;
    const financialReview = order.financialReview || lostEvidence;
    if (check.readiness === order.readiness && sameIssues(check.issues, order.exceptions) && financialReview === order.financialReview && JSON.stringify(businessAssessment) === JSON.stringify(order.businessAssessment)) return order;
    return db.smeOrder.update({
      where: { id: order.id, updatedAt: order.updatedAt },
      data: {
        readiness: check.readiness,
        readinessApprovedAt: check.issues.length ? null : order.readinessApprovedAt,
        businessAssessment, financialReview,
        exceptions: { deleteMany: {}, create: check.issues },
        ...(lostEvidence ? { decisions: { updateMany: { where: { state: { in: ["CONFIRMED", "PENDING_APPROVAL"] }, kind: { in: ["KEEP_SERVICE", "SELECT_SERVICE"] } }, data: { state: "REQUIRES_REVIEW", outcome: "The documented shipping evidence is no longer current or compatible." } } } } : {}),
      },
      include: orderInclude,
    }).catch((error: unknown) => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
        return db.smeOrder.findUniqueOrThrow({ where: { id: order.id }, include: orderInclude });
      }
      throw error;
    });
  }));
}

const operationalDecision = (kind: string) => kind === "KEEP_SERVICE" || kind === "SELECT_SERVICE";
/** Trade-offs a seller may knowingly accept (late or over budget). Anything else, like a courier that can't carry the parcel, stays blocked. */
const overridable = new Set(["DEADLINE_CONFLICT", "BUDGET_CONFLICT"]);
const canOverride = (issues: { code: string }[]) => issues.every(({ code }) => overridable.has(code));

const verifyShipping = (order: Parameters<typeof verifyOrderSources>[0], now: Date, budgetException = false) => {
  const checks = verifyOrder({ ...order, requiredBy: readBusiness(order.business)?.commitmentType === "REQUEST" ? order.requiredBy : promiseDeadline(order) }, now, budgetException);
  const source = verifyOrderSources(order, now);
  return source.findings.length ? {
    readiness: "REQUIRES_REVIEW" as const,
    issues: [...checks.issues, ...source.findings.map(({ code, severity, evidence, recommendation }) => ({ code, severity, evidence, recommendation }))],
  } : checks;
};

function sameIssues(left: { code: string; evidence: string }[], right: { code: string; evidence: string }[]) {
  return left.length === right.length && left.every((issue) => right.some((entry) => entry.code === issue.code && entry.evidence === issue.evidence));
}

function hasBudgetException(actions: { action: string; detail: string }[], quote: unknown) {
  const parsed = quoteSchema.safeParse(quote);
  const decision = actions.find(({ action }) => ["APPROVE_BUDGET_EXCEPTION", "EDIT", "SELECT_SERVICE", "REFRESH_QUOTE"].includes(action));
  return parsed.success && decision?.action === "APPROVE_BUDGET_EXCEPTION" && decision.detail.startsWith(`${parsed.data.reference}: `);
}

type SourceAwareOrder = Parameters<typeof verifyOrderSources>[0];
function quoteEvidence(order: SourceAwareOrder, quote: ShippingQuote) {
  const source = readOrderSources(order.sourceEvidence);
  if (!Object.keys(source).length || order.weightKg === null || source.omsWeightKg != null && source.omsWeightKg !== order.weightKg) return undefined;
  return { ...source, quoteWeightKg: order.weightKg, quotedTotalSen: Math.round(quote.total * 100), quotedAt: quote.retrievedAt };
}

function assessService(order: SourceAwareOrder, quote: ShippingQuote, now: Date) {
  const candidate = {
    ...order, quote, serviceCode: quote.code, courier: quote.courier,
    bookingState: "COURIER_SELECTED", bookingReference: null, manuallyEscalated: false,
    sourceEvidence: quoteEvidence(order, quote) ?? order.sourceEvidence,
  };
  return { ...verifyShipping(candidate, now), business: assessBusiness(candidate, now, quote) };
}

function verifiedBusiness(order: SourceAwareOrder, now: Date) {
  const invalid = verifyOrderSources(order, now).findings.some(({ code }) => ["QUOTED_WEIGHT_CONFLICT", "SOURCE_QUOTE_TOTAL_CONFLICT"].includes(code));
  return assessBusiness(invalid ? { ...order, quote: null } : order, now);
}

function summarizeBusiness(order: SourceAwareOrder, now: Date) {
  const baseline = verifiedBusiness(order, now);
  const baselineContribution = baseline.financial.contribution;
  const fasterReducesContribution = canChangeService(order.bookingState) && baselineContribution !== null
    && ["CONFLICT", "AT_RISK"].includes(baseline.promise.status)
    && demoQuotations(now, order.source).some((quote) => {
      const option = assessService(order, quote, now);
      return !option.issues.length && option.business.promise.status === "COMPATIBLE"
        && option.business.financial.contribution !== null && option.business.financial.contribution < baselineContribution;
    });
  return { ...baseline, fasterReducesContribution };
}

type SavedOrder = Prisma.SmeOrderGetPayload<{ include: typeof orderInclude }>;

export function orderAnalysis(order: SavedOrder, now = new Date(), requested = false) {
  const check = verifyShipping(order, now, hasBudgetException(order.actions, order.quote));
  const sourceVerification = verifyOrderSources(order, now);
  const business = summarizeBusiness(order, now);
  const context = !order.courier || check.issues.some(({ code }) => ["DEADLINE_CONFLICT", "SERVICE_ELIGIBILITY", "BUDGET_CONFLICT"].includes(code))
    || ["CONFLICT", "AT_RISK"].includes(business.promise.status) || business.financial.belowThreshold;
  const comparison = requested || order.decisions.some((decision) => decision.kind === "COMPARISON" && decision.evidenceKey === evidenceKey(order));
  const options = canChangeService(order.bookingState) && (context || comparison) ? courierRank(demoQuotations(now, order.source).map((quote) => {
    const assessment = assessService(order, quote, now);
    const extra = [
      ...(promiseNeedsReview(assessment.business.promise) ? [assessment.business.promise.evidence] : []),
      ...assessment.business.financial.problems,
    ];
    const suitability: CourierSuitability = assessment.issues.some(({ severity }) => severity === "BLOCKING") ? "INELIGIBLE"
      : assessment.issues.length || extra.length ? "UNCERTAIN" : "VERIFIED";
    return {
      code: quote.code, cost: Math.round(quote.total * 100), days: quote.maxDays, quote, suitability, ...assessment,
      // The AI only recommends: the seller may still pick this courier if every problem is a trade-off they can accept.
      choosable: suitability === "VERIFIED" || canOverride(assessment.issues),
      risks: [...assessment.issues.map(({ evidence }) => evidence), ...extra,
        ...(assessment.business.financial.belowThreshold ? ["Estimated contribution falls below the seller’s threshold."] : []),
        ...(assessment.business.financial.contribution === null ? ["Contribution is unverified."] : []),
      ],
    };
  })) : [];
  const eligible = options.filter(({ suitability }) => suitability === "VERIFIED");
  const preference = order.servicePreference?.trim().toLowerCase();
  const preferred = preference ? eligible.find(({ quote }) => quote.service.toLowerCase() === preference) : undefined;
  const best = preferred ?? eligible[0];
  const alternative = eligible.find(({ code }) => code !== best?.code);
  const economics = business.financial;
  const change = economics.contribution !== null && best?.business.financial.contribution != null
    ? best.business.financial.contribution - economics.contribution : null;
  const problems: ShippingProblem[] = check.issues.map((issue) => ({
    code: issue.code, title: issue.code.toLowerCase().replaceAll("_", " "), severity: issue.severity,
    evidence: issue.evidence, correction: issue.recommendation,
    customerImpact: issue.code === "DEADLINE_CONFLICT" ? "The current service estimate conflicts with the documented delivery requirement."
      : issue.code === "BOOKING_INCONSISTENCY" ? "An unconfirmed or duplicate booking can disrupt dispatch."
        : "Dispatch readiness depends on resolving this requirement.",
    financialImpact: ["DEADLINE_CONFLICT", "BUDGET_CONFLICT"].includes(issue.code) && change !== null ? `${moneyMYR(change)} if you switch to the recommended option.` : null,
  }));
  if (business.promise.status === "AT_RISK" && !problems.some(({ code }) => code === "DEADLINE_CONFLICT")) problems.push({
    code: "PROMISE_RISK", title: "Delivery promise at risk", evidence: business.promise.evidence, severity: "ADVISORY",
    customerImpact: "Part of the recorded transit estimate falls after the customer commitment.",
    financialImpact: change === null ? null : `${moneyMYR(change)} if you switch to the recommended option.`,
    correction: "Compare an eligible faster service or review an authorised commitment change.",
  });
  if (economics.belowThreshold) problems.push({
    code: "CONTRIBUTION_THRESHOLD", title: "Contribution below seller threshold", evidence: `Estimated contribution is ${moneyMYR(economics.contribution)}.`, severity: "ADVISORY",
    customerImpact: "The delivery commitment remains in force.", financialImpact: "The recorded contribution or margin falls below the seller’s threshold.",
    correction: "Review cost and delivery trade-offs before approving shipping.",
  });
  if (business.fasterReducesContribution) problems.push({
    code: "UPGRADE_COST", title: "Faster service reduces contribution", evidence: "A verified faster option improves the delivery estimate.", severity: "ADVISORY",
    customerImpact: "The faster estimate better fits the recorded commitment.", financialImpact: change === null ? null : `${moneyMYR(change)} if you switch to the recommended option.`,
    correction: "Review the promise and profit decision brief before approving an upgrade.",
  });
  if (economics.missing.length || economics.problems.length) problems.push({
    code: "FINANCIAL_EVIDENCE", title: "Contribution needs clarification", evidence: [economics.missing.length ? `Missing ${economics.missing.join(", ")}.` : "", ...economics.problems].filter(Boolean).join(" "), severity: "REVIEW",
    customerImpact: "Delivery validation can continue using the available shipping facts.",
    financialImpact: "The recorded costs are insufficient to verify contribution.", correction: "Correct or confirm the missing order economics.",
  });
  const unresolvedQuote = check.issues.some(({ code }) => ["SOURCE_RELIABILITY", "CHARGE_DISCREPANCY", "QUOTED_WEIGHT_CONFLICT", "SOURCE_QUOTE_TOTAL_CONFLICT"].includes(code));
  const selectedQuote = quoteSchema.safeParse(order.quote);
  const benchmark = rateBenchmark(order, selectedQuote.success ? selectedQuote.data : best?.quote ?? null,
    selectedQuote.success ? !check.issues.length : Boolean(best), now);
  const lifecycle = shipmentLifecycle(order, business.promise, now);
  const costIncrease = best && economics.shipping !== null ? best.cost - economics.shipping : null;
  const priority = businessPriority({ order, business, terms: readBusiness(order.business), shippingIssues: check.issues, lifecycle, problems,
    pendingDecisionAt: order.decisions.find(({ state }) => state === "PENDING_APPROVAL")?.createdAt, proposedCostIncrease: costIncrease, now });
  const corrective = order.financialReview ? "Review the updated quotation and approve a fresh decision before requesting a booking."
    : check.issues[0]?.recommendation || (promiseNeedsReview(business.promise) ? "Verify the delivery commitment and quotation."
      : business.financial.belowThreshold ? "Review the cost impact and approve an acceptable trade-off."
        : "Keep the current courier after reviewing the documented costs and delivery estimate.");
  const trackingIssue = lifecycle.issues.at(0);
  const shippingProblem = problems.at(0);
  const topIssue = trackingIssue ?? shippingProblem;
  const resolution = {
    problem: topIssue?.title || "The order is ready for the next documented decision",
    evidence: topIssue?.evidence || "No active shipping conflict in the verified evidence.",
    source: sourceVerification.findings[0]?.source || sourceVerification.provenance[0]?.source || order.source,
    observedAt: sourceVerification.findings[0]?.timestamp || lifecycle.lastUpdated || order.retrievedAt.toISOString(),
    customerImpact: trackingIssue?.impact ?? shippingProblem?.customerImpact ?? business.promise.evidence,
    financialImpact: shippingProblem?.financialImpact ?? null,
    viableOptions: options.filter(({ suitability }) => suitability === "VERIFIED").map(({ quote }) => `${quote.courier} · ${quote.service}`),
    next: priority.next, approval: "Confirm any operational change before submission.",
    executor: lifecycle.issues.length ? "Courier request workflow · demo courier when available" : "LogiWise seller approval and booking workflow",
    outcome: order.actions[0]?.detail ?? "Awaiting seller decision.",
    followUp: lifecycle.requests.some(({ state }) => state === "EXECUTION_PENDING") ? "Check the saved courier request before sending another." : "Refresh source evidence when the order, quotation or tracking changes.",
  };
  return {
    id: `${order.id}:${order.updatedAt.toISOString()}`, type: "ORDER", provider: "deterministic", source: order.source,
    sourceTimestamp: order.retrievedAt.toISOString(), analysedAt: now.toISOString(), orderId: order.id,
    currentServiceCode: order.serviceCode,
    verification: check.issues.some(({ code }) => code === "ORDER_COMPLETENESS") ? "NEEDS_CLARIFICATION"
      : check.issues.some(({ code }) => code !== "COURIER_REQUIRED") || promiseNeedsReview(business.promise) ? "REQUIRES_REVIEW" : "VERIFIED",
    business, check, sourceVerification, resolution, priority, problems, options, unresolvedQuote, best: best ?? null, benchmark, lifecycle,
    lineItems: readOrderSources(order.sourceEvidence).lineItems ?? [],
    savings: best && alternative && alternative.cost >= best.cost ? alternative.cost - best.cost : null,
    preferredService: Boolean(preferred && preferred.code !== eligible[0]?.code), corrective,
  } satisfies AnalysisMeta<"ORDER"> & Record<string, unknown>;
}

export type OrderAnalysis = ReturnType<typeof orderAnalysis>;
export type OrderQuoteOption = OrderAnalysis["options"][number];

export async function ordersWithAnalysis() {
  const now = new Date();
  return (await listOrders()).map((order) => ({ ...order, analysis: orderAnalysis(order, now) }));
}
export type OrderSource = "DEMO_API" | "BUSINESS_DEMO" | "RISK_DEMO" | "TRADEOFF_DEMO" | "LIFECYCLE_DEMO" | "SOURCE_DEMO" | "SAMPLE" | "CSV" | "MANUAL";
export const demoOrderSources = ["DEMO_API", "BUSINESS_DEMO", "RISK_DEMO", "TRADEOFF_DEMO", "LIFECYCLE_DEMO", "SOURCE_DEMO", "SAMPLE"] as const;
export type DemoOrderSource = (typeof demoOrderSources)[number];

/** The synthetic fixture rows for a demo source, with dates relative to now. CSV and manual sources have none. */
export function demoOrderCandidates(source: OrderSource, example?: string): unknown[] | null {
  const trackingExample = source === "LIFECYCLE_DEMO" && example === "HM-V6-TRACKING";
  return trackingExample ? [{
    ...demoBusinessOrders()[3], orderNumber: example, bookingState: "BOOKED", commitmentType: "SELLER",
    commitmentSource: "Synthetic order confirmation", promisedBy: dayIn(2), bookingReference: "DEMO-V6-TRACKING-01",
    providerTrackingId: "LW-DEMO-V6-TRACKING-01",
  }] : source === "DEMO_API" ? demoOrders() : source === "BUSINESS_DEMO" ? demoBusinessOrders()
    : source === "RISK_DEMO" ? demoRiskOrders() : source === "SAMPLE" ? demoBusinessOrders().slice(0, 1)
      : source === "TRADEOFF_DEMO" ? [example === "HM-V6-PROMISE"
        ? { ...demoBusinessOrders()[0], orderNumber: "HM-V6-PROMISE", minimumContribution: 22 }
        : { ...demoBusinessOrders()[0], orderNumber: "HM-TRADEOFF-27" }]
        : source === "LIFECYCLE_DEMO" ? [...["NORMAL", "DELAY", "PICKUP", "FAILED", "DAMAGE", "ADDRESS", "TRACE", "RETURN", "CHARGE", "CONFLICT"].map((kind) => ({
          ...demoBusinessOrders()[3], commitmentType: "SELLER", promisedBy: dayIn(7), orderNumber: `HM-LIFE-${kind}`,
        })), ...Object.keys(shippingCaseFixtures).map((orderNumber) => ({
          // Already booked, so each During Shipping case shows up straight away.
          ...demoBusinessOrders()[3], commitmentType: "SELLER", promisedBy: dayIn(orderNumber === "HM-D03-DELAY" ? 2 : 5), orderNumber,
          bookingState: shippingCaseFixtures[orderNumber].pending ? "BOOKING_PENDING" : shippingCaseFixtures[orderNumber].events.length ? "DISPATCHED" : "BOOKED",
        }))] : source === "SOURCE_DEMO" ? demoSourceOrders() : null;
}

export async function importOrders(source: OrderSource, input: unknown[], preview: boolean, example?: string) {
  const org = await smeOrganisation();
  const candidates = demoOrderCandidates(source, example) ?? input;
  const rows = example ? candidates.filter((row) => row && typeof row === "object" && "orderNumber" in row && row.orderNumber === example) : candidates;
  return db.$transaction((tx) => importOrderRows(tx, org.id, source, rows, preview, example), { timeout: 15_000 });
}

/** Validates and saves order rows inside the caller's transaction (also used by the demo reset). */
export async function importOrderRows(tx: Prisma.TransactionClient, organisationId: string, source: OrderSource, rows: unknown[], preview: boolean, example?: string) {
  const org = { id: organisationId };
  const trackingExample = source === "LIFECYCLE_DEMO" && example === "HM-V6-TRACKING";
  const saved = await tx.smeOrder.findMany({ where: { organisationId: org.id }, select: { id: true, orderNumber: true, sourceEvidence: true, financialReview: true } });
  const known = new Map(saved.map((entry) => [entry.orderNumber, entry]));
  const identities = new Map(saved.flatMap((entry) => {
    const key = sourceIdentity(readOrderSources(entry.sourceEvidence));
    return key ? [[key, entry] as const] : [];
  }));
  const results: { row: number; orderNumber?: string; status: string; note?: string }[] = [];
  for (const [index, row] of rows.entries()) {
    const result = orderInput.safeParse(row);
    const businessResult = businessInput.safeParse(row);
    const sourceResult = orderSourceInput.safeParse(row);
    if (!result.success || !businessResult.success || !sourceResult.success) {
      const issues = [...(result.error?.issues || []), ...(businessResult.error?.issues || []), ...(sourceResult.error?.issues || [])];
      results.push({ row: index + 1, status: "INVALID", note: issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join(" · ") });
      continue;
    }
    const { orderNumber, serviceCode, courier, ...fields } = result.data;
    const sources = { ...sourceResult.data };
    if (sourceIdentity(sources)) {
      if (fields.destination && !sources.marketplaceDestination) sources.marketplaceDestination = fields.destination;
      if (fields.postcode && !sources.marketplacePostcode) sources.marketplacePostcode = fields.postcode;
      if (fields.weightKg && !sources.reportedWeightKg) sources.reportedWeightKg = fields.weightKg;
      if (fields.lengthCm && fields.widthCm && fields.heightCm && !sources.reportedDimensionsCm) sources.reportedDimensionsCm = [fields.lengthCm, fields.widthCm, fields.heightCm];
      if (businessResult.data.commitmentType === "MARKETPLACE" && businessResult.data.promisedBy && !sources.marketplacePromise) {
        sources.marketplacePromise = businessResult.data.promisedBy;
      }
    }
    const identity = sourceIdentity(sources);
    const sameNumber = known.get(orderNumber);
    const sameSource = identity ? identities.get(identity) : undefined;
    const prior = sameNumber ?? sameSource;
    if (prior) {
      if (example) {
        results.push({ row: index + 1, orderNumber: prior.orderNumber, status: "DUPLICATE" });
        continue;
      }
      const priorSources = readOrderSources(prior.sourceEvidence);
      const existingIdentity = sourceIdentity(priorSources);
      if (sameNumber && identity && (existingIdentity && existingIdentity !== identity || sameSource && sameSource.id !== sameNumber.id)) {
        results.push({ row: index + 1, orderNumber, status: "INVALID", note: "Order number and external source identity refer to different orders." });
        continue;
      }
      if (prior.id && identity && existingIdentity === identity && sources.sourceUpdatedAt && Date.parse(sources.sourceUpdatedAt) <= Date.now()
        && (!priorSources.sourceUpdatedAt || Date.parse(sources.sourceUpdatedAt) > Date.parse(priorSources.sourceUpdatedAt))) {
        const snapshot = { ...priorSources, ...sources };
        const changed = Object.entries(sources).some(([field, observation]) => !["sourceUpdatedAt", "omsUpdatedAt", "quotedAt", "bookingSourceAt", "trackingSourceAt"].includes(field)
          && JSON.stringify(priorSources[field as keyof typeof priorSources]) !== JSON.stringify(observation));
        if (!preview) {
          const invalidated = changed ? await tx.smeDecision.updateMany({
            where: { orderId: prior.id, state: { in: ["CONFIRMED", "PENDING_APPROVAL"] }, kind: { in: ["KEEP_SERVICE", "SELECT_SERVICE"] } },
            data: { state: "REQUIRES_REVIEW", outcome: "Re-imported source facts require revalidation." },
          }) : { count: 0 };
          await tx.smeOrder.update({ where: { id: prior.id }, data: {
            sourceEvidence: snapshot, retrievedAt: new Date(), ...(changed ? { readinessApprovedAt: null, financialReview: Boolean(prior.financialReview || invalidated.count) } : {}),
            actions: { create: { action: "RECONCILE_SOURCE", actor, detail: `${sources.sourcePlatform} · ${sources.externalOrderId} · ${sources.sourceUpdatedAt}`, approved: false, outcome: changed ? "REQUIRES_REVIEW" : "SUCCESS" } },
          } });
          await tx.auditEvent.create({ data: {
            action: "RECONCILE_SOURCE", demoRole: "SME", entityType: "SME_ORDER", entityId: prior.id,
            outcome: changed ? "REQUIRES_REVIEW" : "SUCCESS",
            newState: JSON.stringify({ source: sources.sourcePlatform, reference: sources.externalOrderId, observedAt: sources.sourceUpdatedAt, changed }),
          } });
        }
        const updated = { ...prior, sourceEvidence: snapshot };
        known.set(prior.orderNumber, updated);
        identities.set(identity, updated);
        results.push({ row: index + 1, orderNumber: prior.orderNumber, status: preview ? "READY_TO_UPDATE" : "UPDATED", note: changed ? "New source evidence requires review." : "Source timestamp refreshed." });
        continue;
      }
      results.push({ row: index + 1, orderNumber: prior.orderNumber, status: "DUPLICATE" });
      continue;
    }
    const entry = { id: "", orderNumber, sourceEvidence: sources, financialReview: false };
    known.set(orderNumber, entry);
    if (identity) identities.set(identity, entry);
    const standard = demoQuotations(new Date(), source).find(({ code, courier: name }) => code === serviceCode && (!courier || courier === name));
    const quote = source === "RISK_DEMO" && standard && orderNumber === "HM-RISK-EXPIRED"
      ? { ...standard, retrievedAt: new Date(Date.now() - 172800000).toISOString(), expiresAt: new Date(Date.now() - 86400000).toISOString() }
      : source === "RISK_DEMO" && standard && orderNumber === "HM-RISK-TOTAL" ? { ...standard, total: standard.total + 3 }
        : standard;
    const facts = { ...fields, orderNumber, serviceCode: serviceCode || null, courier: courier || quote?.courier || null, bookingState: quote && fields.bookingState === "NOT_BOOKED" ? "COURIER_SELECTED" : fields.bookingState };
    const fixture = source === "LIFECYCLE_DEMO" && quote ? shippingCaseFixtures[orderNumber] : undefined;
    const caseReference = fixture ? `DEMO-${orderNumber.slice(3)}-${randomUUID().slice(0, 6).toUpperCase()}` : null;
    if (fixture && caseReference && !fixture.pending) Object.assign(facts, { bookingReference: caseReference, providerTrackingId: `LW-${caseReference}` });
    const values = { ...businessResult.data };
    if (values.productCost === null && sources.lineItems?.length && sources.lineItems.every(({ unitCostSen }) => unitCostSen != null)) {
      values.productCost = sources.lineItems.reduce((sum, item) => sum + item.quantity * (item.unitCostSen ?? 0), 0);
    }
    const business = Object.entries(values).some(([key, val]) => !["currency", "priority", "revenueBasis", "shippingCostBasis"].includes(key) && val !== null) ? values : null;
    const evidence = { ...facts, quote, business, source, sourceEvidence: sources, manuallyEscalated: false };
    const check = verifyShipping(evidence, new Date());
    if (!preview) {
      const recordedAt = new Date();
      const earlier = new Date(recordedAt.getTime() - 3_600_000);
      const order = await tx.smeOrder.create({
        data: {
          ...facts, ...(quote ? { quote } : {}), ...(business ? { business } : {}), businessAssessment: summarizeBusiness(evidence, new Date()), organisationId: org.id, source,
          sourceReference: sources.externalOrderId || orderNumber, ...(Object.keys(sources).length ? { sourceEvidence: sources } : {}), readiness: check.readiness,
          exceptions: { create: check.issues },
          // This imports a historical mock confirmation and scans. It does not send a booking request.
          ...(trackingExample && quote && facts.bookingReference && facts.providerTrackingId ? {
            requests: { create: { reference: facts.bookingReference, serviceCode: quote.code, trackingId: facts.providerTrackingId,
              status: "DEMO_CONFIRMED", confirmedAt: earlier, amountSen: Math.round(quote.total * 100),
              expectedDelivery: new Date(recordedAt.getTime() + 4 * 86_400_000), providerEvidence: { source: "Synthetic booking fixture" } } },
            trackingEvents: { create: [
              { eventKey: "v6-fixture-pickup", kind: "PICKED_UP", description: "Synthetic courier recorded pickup from Ipoh.", occurredAt: earlier, source: "Synthetic tracking fixture" },
              { eventKey: "v6-fixture-delay", kind: "DELAY", description: "Synthetic trunk-route delay recorded. Request a verified ETA before updating the customer.", occurredAt: recordedAt, source: "Synthetic tracking fixture" },
            ] },
          } : {}),
          ...(fixture && quote && caseReference ? (() => {
            const ago = (hours: number) => new Date(recordedAt.getTime() - hours * 3_600_000);
            const bookedAt = ago(Math.max(48, ...fixture.events.map(([, , hours]) => hours + 4), (fixture.pickupHoursAgo ?? 0) + 24));
            return {
              requests: { create: fixture.pending
                ? { reference: caseReference, serviceCode: quote.code, status: "DEMO_REQUESTED", amountSen: Math.round(quote.total * 100), createdAt: ago(3) }
                : { reference: caseReference, serviceCode: quote.code, trackingId: `LW-${caseReference}`, status: "DEMO_CONFIRMED", confirmedAt: bookedAt, createdAt: bookedAt,
                  pickupBy: fixture.pickupHoursAgo ? ago(fixture.pickupHoursAgo) : new Date(bookedAt.getTime() + 24 * 3_600_000), amountSen: Math.round(quote.total * 100),
                  expectedDelivery: new Date(recordedAt.getTime() + (orderNumber === "HM-D03-DELAY" ? 4 : 2) * 86_400_000), providerEvidence: { source: mockCarrier.source, fixture: orderNumber } } },
              trackingEvents: { create: fixture.events.map(([kind, description, hours], index) => ({
                eventKey: `${caseReference}:${index + 1}`, kind, description, occurredAt: ago(hours),
                source: kind === "DISPUTED" ? "Customer report (recorded by seller)" : mockCarrier.source,
              })) },
            };
          })() : {}),
          actions: { create: { action: "IMPORT", actor, approved: false, outcome: "SUCCESS", detail: `${source} · ${check.readiness}` } },
        },
      });
      await tx.auditEvent.create({
        data: { action: "IMPORT_ORDER", demoRole: "SME", entityType: "SME_ORDER", entityId: order.id, outcome: "SUCCESS", newState: JSON.stringify({ source, ...check }) },
      });
    }
    results.push({ row: index + 1, orderNumber, status: preview ? "READY_TO_IMPORT" : "IMPORTED", note: check.readiness });
  }
  return { imported: results.filter(({ status }) => status === "IMPORTED").length, updated: results.filter(({ status }) => status === "UPDATED").length, rows: results };
}

export const orderActionSchema = z.object({
  action: z.enum(orderActions), approved: z.boolean().default(false),
  value: z.string().trim().max(4000).optional(), fields: z.unknown().optional(),
});

/** The customer-safe facts for the AI email about this order (no costs, profit or notes). */
export function orderEmailFacts(order: SavedOrder, now: Date) {
  const promise = verifiedBusiness(order, now).promise;
  const decision = order.decisions.find(({ state, kind }) => state === "CONFIRMED" && ["KEEP_SERVICE", "SELECT_SERVICE"].includes(kind)) ?? null;
  return smeEmailFacts({ orderNumber: order.orderNumber, bookingState: order.bookingState, lifecycle: shipmentLifecycle(order, promise, now), promise, decision, now });
}

export async function loadOrderEmailFacts(id: string) {
  const org = await smeOrganisation();
  const order = await db.smeOrder.findFirst({ where: { id, organisationId: org.id }, include: orderInclude });
  return order ? orderEmailFacts(order, new Date()) : null;
}

export async function applyOrderAction(id: string, input: z.infer<typeof orderActionSchema>, extra: { emailDraft?: EmailDraftOutcome | null } = {}) {
  const org = await smeOrganisation();
  const { action, approved, value, fields } = input;
  let draft: DraftNotice | null = null;
  return db.$transaction(async (tx) => {
    const order = await tx.smeOrder.findFirstOrThrow({ where: { id, organisationId: org.id }, include: orderInclude });
    const actorApproval = ["SELECT_SERVICE", "REVISE_COMMITMENT", "ACCEPT_SOURCE_COMMITMENT", "HOLD", "RELEASE", "APPROVE_READINESS", "BOOK", "VERIFY_BOOKING", "REQUEST_COURIER", "ESCALATE", "APPROVE_BUDGET_EXCEPTION", "APPROVE_DECISION", "CANCEL_BOOKING"].includes(action);
    const fail = async (error: string) => {
      await tx.auditEvent.create({
        data: { action, demoRole: "SME", entityType: "SME_ORDER", entityId: id, outcome: "REJECTED", newState: JSON.stringify({ error }) },
      });
      return { error } as const;
    };
    if (actorApproval && !approved) return fail("Confirm this action to proceed.");
    if (["EDIT", "REVISE_COMMITMENT", "HOLD", "RELEASE", "APPROVE_READINESS", "BOOK"].includes(action) && isHandedOver(order.bookingState)) {
      return fail("This order has already been handed over. Contact operations to correct shipment records.");
    }
    const now = new Date();
    let next = { ...order, quote: order.quote };
    let budgetException = hasBudgetException(order.actions, order.quote);
    let detail = value || action.replaceAll("_", " ").toLowerCase();
    let outcome = "SUCCESS";
    const before = verifyShipping(order, now, budgetException);
    const beforeBusiness = verifiedBusiness(order, now);
    const approvedFinancialDecision = Boolean(await tx.smeDecision.findFirst({
      where: { orderId: id, state: "CONFIRMED", kind: { in: ["KEEP_SERVICE", "SELECT_SERVICE"] } },
      select: { id: true },
    }));
    let approvedDecisionId: string | undefined;

    if (action === "EDIT") {
      const edit = orderInput.pick({ recipient: true, origin: true, servicePreference: true, destination: true, postcode: true, parcelCategory: true, weightKg: true, lengthCm: true, widthCm: true, heightCm: true, budget: true, requiredBy: true }).safeParse(fields);
      if (!edit.success) return fail("Check the order fields and delivery date.");
      next = { ...next, ...edit.data, manuallyEscalated: false, readinessApprovedAt: null };
      if (fields && typeof fields === "object") {
        if (!("origin" in fields)) next.origin = order.origin;
        if (!("servicePreference" in fields)) next.servicePreference = order.servicePreference;
      }
      if (fields && typeof fields === "object" && "businessForm" in fields) {
        const parsed = businessInput.safeParse(fields);
        if (!parsed.success) return fail(parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join(" · "));
        const prior = readBusiness(order.business);
        if (!canRevisePromise(prior) && (parsed.data.promisedBy !== prior?.promisedBy || parsed.data.commitmentType !== prior?.commitmentType || parsed.data.commitmentSource !== prior?.commitmentSource || parsed.data.deliveryConditions !== prior?.deliveryConditions)) {
          return fail("Record a request for authorised marketplace revision. The documented commitment remains in force.");
        }
        next.business = parsed.data;
      }
      budgetException = false;
    }
    if (action === "REVISE_COMMITMENT") {
      const business = readBusiness(order.business);
      if (!canRevisePromise(business)) return fail("Marketplace commitments require an authorised revision. Record a request instead.");
      const date = orderInput.shape.requiredBy.safeParse(value);
      if (!date.success || !date.data || date.data < now) return fail("Choose a valid delivery date in the future.");
      if (business?.promisedBy) next.business = { ...business, promisedBy: malaysiaDate(date.data) };
      else next.requiredBy = date.data;
      next.readinessApprovedAt = null;
    }
    if (action === "ACCEPT_SOURCE_COMMITMENT") {
      const sources = readOrderSources(order.sourceEvidence);
      const terms = readBusiness(order.business);
      const current = verifyOrderSources(order, now).findings;
      if (!terms || terms.commitmentType !== "MARKETPLACE" || !sources.sourcePlatform || !sources.externalOrderId || !sources.sourceUpdatedAt
        || !sources.marketplacePromise || value !== sources.marketplacePromise || !current.some(({ code }) => code === "SOURCE_PROMISE_CONFLICT")
        || current.some(({ code }) => code === "ORDER_SOURCE_FRESHNESS")) {
        return fail("The imported marketplace commitment must be current and match the seller-confirmed source date.");
      }
      next.business = { ...terms, promisedBy: sources.marketplacePromise, commitmentSource: `${sources.sourcePlatform} · ${sources.externalOrderId}`.slice(0, 160) };
      next.readinessApprovedAt = null;
      detail = `Seller confirmed the imported marketplace commitment ${sources.marketplacePromise} from ${sources.sourcePlatform} · ${sources.externalOrderId}. Original provider arrangements require separate verification.`;
    }
    if (["REFRESH_QUOTE", "SIMULATE_QUOTE_CHANGE", "SELECT_SERVICE"].includes(action)) {
      if (action === "SELECT_SERVICE" && !canChangeService(order.bookingState)) return fail("Verify or cancel the existing booking before changing services.");
      const catalog = demoQuotations(now, order.source).find(({ code }) => code === (action === "SELECT_SERVICE" ? value : order.serviceCode));
      if (!catalog || (action !== "SELECT_SERVICE" && catalog.courier !== order.courier)) return fail("This courier has no supported demo quotation adapter.");
      if (action === "SIMULATE_QUOTE_CHANGE" && !canChangeService(order.bookingState)) return fail("The synthetic rate change applies only before booking.");
      const quote = action === "SIMULATE_QUOTE_CHANGE" ? { ...catalog, surcharge: catalog.surcharge + 3, total: catalog.total + 3, source: "Synthetic courier rate change" } : catalog;
      if (action === "SELECT_SERVICE") {
        const priorQuote = quoteSchema.safeParse(order.quote);
        if (order.business || order.financialReview || priorQuote.success && quote.total > priorQuote.data.total) return fail("Review the shipping and financial evidence, then approve the proposed decision.");
        const check = assessService(order, quote, now);
        if (check.issues.length) return fail(check.issues.map(({ evidence }) => evidence).join(" "));
        next.bookingState = "COURIER_SELECTED";
        next.bookingReference = null;
      }
      const business = readBusiness(next.business);
      const old = quoteSchema.safeParse(order.quote);
      if (business && canChangeService(order.bookingState) && old.success && old.data.total !== quote.total) {
        next.business = { ...business, sellerShipping: null, shippingCostBasis: "TOTAL" };
      }
      next = { ...next, quote, serviceCode: quote.code, courier: quote.courier, readinessApprovedAt: null };
      next.sourceEvidence = quoteEvidence(order, quote) ?? next.sourceEvidence;
      // A corrected quote answers a charge check, so that review no longer blocks booking.
      const lastEscalation = order.actions.find(({ action: logged }) => logged === "ESCALATE");
      if (action === "REFRESH_QUOTE" && order.manuallyEscalated && lastEscalation?.detail.startsWith("Charge discrepancy")) next.manuallyEscalated = false;
      budgetException = false;
      detail = `${quote.courier} · ${quote.service} · ${quote.reference}`;
    }
    if (action === "SELLER_DECISION") {
      const match = /^(ACCEPT|REJECT|REPLAN|HOLD) · Condition (\d+)(?: · ([\s\S]+))?$/.exec(value || "");
      if (!match || Number(match[2]) < 1 || Number(match[2]) > 18) return fail("Record the decision against a documented SME condition.");
      if (match[1] === "REJECT" && !match[3]?.trim()) return fail("Give a reason for rejecting the recommendation.");
    }
    if (action === "PROPOSE_DECISION") {
      const keeping = value === "KEEP_SERVICE";
      const current = quoteSchema.safeParse(order.quote);
      const quote = keeping ? (current.success ? current.data : undefined) : demoQuotations(now, order.source).find(({ code }) => code === value);
      if (!quote) return fail("A documented courier quotation is required for this decision.");
      if (!keeping && !canChangeService(order.bookingState)) return fail("The current booking state prevents a service change.");
      const assessment = keeping ? { ...before, business: beforeBusiness } : assessService(order, quote, now);
      const oldApproval = order.financialReview ? order.decisions
        .map(({ evidence }) => decisionEvidence.safeParse(evidence))
        .find((candidate) => candidate.success && candidate.data.reviewedAt) : undefined;
      const snapshot = {
        quote, previousCost: oldApproval?.success ? oldApproval.data.nextCost : beforeBusiness.financial.shipping ?? (current.success ? Math.round(current.data.total * 100) : null),
        nextCost: Math.round(quote.total * 100), previousContribution: oldApproval?.success ? oldApproval.data.nextContribution : beforeBusiness.financial.contribution,
        nextContribution: assessment.business.financial.contribution, promise: assessment.business.promise.status,
      };
      const issues = assessment.issues.map(({ evidence }) => evidence);
      if (promiseNeedsReview(assessment.business.promise)) issues.push(assessment.business.promise.evidence);
      if (assessment.business.financial.problems.length) issues.push(...assessment.business.financial.problems);
      const reason = typeof (fields as { override?: unknown } | undefined)?.override === "string" ? String((fields as { override: string }).override).trim().slice(0, 300) : "";
      const override = issues.length && reason && approved && canOverride(assessment.issues) ? { reason, risks: issues } : undefined;
      // A new pick replaces any earlier unconfirmed pick, so only one choice waits for confirmation.
      await tx.smeDecision.updateMany({ where: { orderId: id, state: "PENDING_APPROVAL" }, data: { state: "REQUIRES_REVIEW", outcome: "Replaced by a newer courier choice." } });
      await tx.smeDecision.create({
        data: { orderId: id, actor, kind: keeping ? "KEEP_SERVICE" : "SELECT_SERVICE", state: issues.length && !override ? "REQUIRES_REVIEW" : "PENDING_APPROVAL", evidenceKey: evidenceKey(order),
          evidence: override ? { ...snapshot, override } : snapshot, outcome: override ? `Seller chose this despite: ${issues.join(" ")} Reason: ${reason}` : issues.join(" ") || null },
      });
      detail = `${quote.courier} · ${quote.service} · ${moneyMYR(snapshot.nextCost)}${override ? ` · seller override (${reason}) · accepted risks: ${issues.join(" ")}` : issues.length ? ` · ${issues.join(" ")}` : " · Pending seller approval"}`;
    }
    if (action === "APPROVE_DECISION") {
      const decision = value ? order.decisions.find(({ id }) => id === value) : null;
      if (!decision || decision.state !== "PENDING_APPROVAL" || !operationalDecision(decision.kind)) return fail("Choose a pending shipping decision.");
      const snapshot = decisionEvidence.safeParse(decision.evidence);
      const reject = async (error: string, state = "REQUIRES_REVIEW") => {
        await tx.smeDecision.update({ where: { id: decision.id }, data: { state, outcome: error } });
        return fail(error);
      };
      if (!snapshot.success) return reject("The saved decision evidence is incomplete.", "FAILED");
      if (decision.evidenceKey !== evidenceKey(order)) return reject("Order or quotation evidence changed. Review a new decision before approving.");
      const quote = snapshot.data.quote;
      if (Date.parse(quote.expiresAt) <= now.getTime()) return reject("The proposed quotation expired. Refresh and review a new decision.");
      const keeping = decision.kind === "KEEP_SERVICE";
      if (isHandedOver(order.bookingState) || (!keeping && !canChangeService(order.bookingState))) return reject("The current booking state prevents this decision.");
      const assessment = keeping ? { ...before, business: beforeBusiness } : assessService(order, quote, now);
      const issues = [...assessment.issues.map(({ evidence }) => evidence), ...assessment.business.financial.problems];
      if (promiseNeedsReview(assessment.business.promise)) issues.push(assessment.business.promise.evidence);
      // A seller override covers late or over-budget trade-offs only; hard limits are still checked here.
      if (issues.length && !(snapshot.data.override && canOverride(assessment.issues))) return reject(issues.join(" "));
      await tx.smeDecision.update({ where: { id: decision.id }, data: { state: "EXECUTING", evidence: { ...snapshot.data, reviewedAt: now.toISOString() } } });
      if (!keeping) {
        const business = readBusiness(next.business);
        next = { ...next, quote, serviceCode: quote.code, courier: quote.courier, bookingState: "COURIER_SELECTED", bookingReference: null, readinessApprovedAt: null, business: business ? { ...business, sellerShipping: null, shippingCostBasis: "TOTAL" } : next.business,
          sourceEvidence: quoteEvidence(order, quote) ?? next.sourceEvidence };
        budgetException = false;
      }
      next.financialReview = false;
      approvedDecisionId = decision.id;
      detail = `${quote.courier} · ${quote.service} · approved shipping cost ${moneyMYR(snapshot.data.nextCost)}${snapshot.data.override ? ` (seller override: ${snapshot.data.override.reason})` : ""}. Local decision saved. No external booking was confirmed.`;
    }
    if (action === "REQUEST_COMMITMENT") {
      if (!value) return fail("Enter the proposed delivery date and why a revision is needed.");
      await tx.smeDecision.create({
        data: { orderId: id, actor, kind: "REVISE_COMMITMENT", state: "REQUIRES_REVIEW", evidenceKey: evidenceKey(order), evidence: { request: value, original: beforeBusiness.promise }, outcome: "Authorised confirmation is required. Current commitment unchanged." },
      });
      detail = `Revision requested for manual review: ${value}`;
    }
    if (action === "DRAFT_CUSTOMER" && value !== "CLARIFICATION") {
      draft = draftNotice(extra.emailDraft ?? templateDraft("MODEL_ERROR", ["The order could not be loaded for an AI draft."]));
    }
    if (action === "DRAFT_CUSTOMER" && value !== "CLARIFICATION" && extra.emailDraft?.source === "AI") {
      // The AI body was written before this transaction. Save it only if the facts it was written from are unchanged.
      if (!sameFacts(orderEmailFacts(order, now), extra.emailDraft.facts)) {
        return fail("The order changed while the AI draft was being written. Nothing was saved. Click Generate reply again.");
      }
      next.customerDraft = withSignOff(extra.emailDraft.body, "HappyMart Store");
      detail = "Generated customer draft with AI. It has not been sent.";
    } else if (action === "DRAFT_CUSTOMER") {
      const promise = beforeBusiness.promise;
      const tracking = shipmentLifecycle(order, promise, now);
      // Same email layout as the logistics customer draft: greeting, short paragraphs, sign-off.
      const letter = (...paragraphs: string[]) => ["Dear customer,", ...paragraphs, "Thank you for your patience.\nHappyMart Store"].join("\n\n");
      next.customerDraft = value === "CLARIFICATION"
        ? letter(`We are following up on order ${order.orderNumber}. Please confirm the delivery address, postcode and any access instructions.`,
          "We will review the shipping arrangements once you confirm.")
        : letter(`We are following up on order ${order.orderNumber}.${promise.date ? ` The recorded delivery commitment is ${promise.date}.` : ""}${promise.status === "CONFLICT" || promise.status === "AT_RISK" ? " The current courier estimate may miss that date." : ""}`,
          ...(tracking.events[0] ? [`Latest status: ${tracking.events[0].description}`] : []),
          "We will confirm the next update after checking the available options.");
      detail = "Generated customer draft. It has not been sent.";
    }
    if (action === "SAVE_DRAFT") {
      if (!value) return fail("Enter a message before saving.");
      next.customerDraft = value;
      detail = "Edited customer draft saved locally. It has not been sent.";
    }
    if (action === "DRAFT_CUSTOMER" || action === "SAVE_DRAFT") {
      next.communication = { ...communicationDetails(order.communication, `Shipping update for ${order.orderNumber}`), approvedFingerprint: null, lastOpened: null };
    }
    if (action === "APPROVE_BUDGET_EXCEPTION") {
      const quote = quoteSchema.safeParse(order.quote);
      if (!quote.success || !before.issues.some(({ code }) => code === "BUDGET_CONFLICT") || !value) return fail("A verified budget conflict and an approval reason are required.");
      budgetException = true;
      detail = `${quote.data.reference}: ${value}`;
    }
    if (action === "CLEAR_REVIEW") {
      if (!order.manuallyEscalated) return fail("This order is not waiting for a review.");
      next.manuallyEscalated = false;
      detail = value || "Seller confirmed the review is done.";
    }
    if (action === "ESCALATE") {
      next.manuallyEscalated = true;
      next.readinessApprovedAt = null;
    }
    if (action === "CHECK_BOOKING") {
      const request = order.requests[0];
      detail = request ? `Local request ${request.reference} · ${request.status}. No courier confirmation is available. Check the booking source before retrying.`
        : order.bookingReference ? `Recorded source reference ${order.bookingReference}. A live provider check is unavailable.`
          : "No local booking request or confirmation reference was found. Check the original booking source before retrying.";
    }
    if (action === "CANCEL_BOOKING") {
      const pickedUp = order.trackingEvents.some(({ kind }) => ["PICKED_UP", "IN_TRANSIT", "DELIVERED"].includes(kind));
      if (!["BOOKING_PENDING", "BOOKED"].includes(order.bookingState) || pickedUp) return fail("The courier already has this parcel. Contact the courier to change or cancel the shipment.");
      if (!order.requests.length) return fail("This booking was made outside LogiWise. Cancel it in the courier's system, then update the order.");
      await tx.smeBooking.deleteMany({ where: { orderId: id } });
      await tx.smeTrackingEvent.deleteMany({ where: { orderId: id } });
      await tx.smeCourierRequest.deleteMany({ where: { orderId: id } });
      next = { ...next, requests: [], trackingEvents: [], courierRequests: [], bookingState: "COURIER_SELECTED", bookingReference: null, providerTrackingId: null, readinessApprovedAt: null };
      detail = `Demo booking ${order.requests[0].reference} cancelled before pickup. The order is back to Before Booking with ${order.courier || "its courier"} selected.`;
    }
    if (action === "CONFIRM_BOOKING") {
      const request = order.requests[0];
      if (!request?.reference.startsWith("DEMO-")) return fail("A local mock booking request is required to look up confirmation.");
      if (request.confirmedAt) return { order: { ...order, analysis: orderAnalysis(order, now) }, options: undefined } as const;
      const quote = quoteSchema.safeParse(order.quote);
      if (!quote.success || request.serviceCode !== quote.data.code) return fail("The saved booking request has no matching quotation evidence.");
      const receipt = mockCarrier.verifyBooking({ reference: request.reference, requestedAt: request.createdAt, maxDays: quote.data.maxDays, now, timeout: value === "SIMULATE_TIMEOUT" || (order.orderNumber === "HM-D01-PENDING" && request.status === "DEMO_REQUESTED") });
      if (receipt.status === "UNCERTAIN") {
        await tx.smeBooking.update({ where: { id: request.id }, data: { status: "REQUIRES_REVIEW", providerEvidence: { source: mockCarrier.source, result: receipt.detail, checkedAt: now.toISOString() } } });
        detail = receipt.detail;
        outcome = "REQUIRES_REVIEW";
      } else {
        const { trackingId, confirmedAt, pickupBy, expectedDelivery } = receipt;
        await tx.smeBooking.update({ where: { id: request.id }, data: {
          status: "DEMO_CONFIRMED", trackingId, confirmedAt, pickupBy, expectedDelivery,
          providerEvidence: { source: mockCarrier.source, confirmation: request.reference, service: quote.data.code },
        } });
        next.bookingReference = request.reference;
        next.bookingState = "BOOKED";
        next.providerTrackingId = trackingId;
        detail = `Mock booking confirmed · ${request.reference} · tracking ${trackingId}.`;
        outcome = "SIMULATED_SUCCESS";
      }
    }
    if (action === "REFRESH_TRACKING") {
      const request = order.requests[0];
      if (!request?.confirmedAt || !request.trackingId) return fail("Tracking requires a confirmed booking and a connected tracking adapter.");
      const event = mockCarrier.nextEvent({ reference: request.reference, confirmedAt: request.confirmedAt, step: order.trackingEvents.length, scenario: order.source === "LIFECYCLE_DEMO" ? order.orderNumber : "", now,
        resumed: order.courierRequests.some(({ state }) => state === "CONFIRMED"), latest: order.trackingEvents[0] });
      if (!event) return { order: { ...order, analysis: orderAnalysis(order, now) }, options: undefined } as const;
      await tx.smeTrackingEvent.upsert({ where: { orderId_eventKey: { orderId: id, eventKey: event.eventKey } }, create: { ...event, orderId: id }, update: {} });
      if (event.kind === "PICKED_UP") next.bookingState = "HANDED_OVER";
      if (event.kind === "IN_TRANSIT" || event.kind === "DELIVERED") next.bookingState = "DISPATCHED";
      outcome = "SIMULATED_SUCCESS";
      detail = event.description;
    }
    if (action === "REQUEST_COURIER") {
      const lifecycle = shipmentLifecycle(order, beforeBusiness.promise, now);
      const kind = lifecycle.available.find((entry) => entry === value);
      if (!kind || !lifecycle.simulated || !lifecycle.trackingId) return fail("The current evidence and courier capabilities do not support this request.");
      const key = `${kind}:${order.trackingEvents[0]?.id || order.bookingReference}`;
      if (await tx.smeCourierRequest.findUnique({ where: { orderId_key: { orderId: id, key } } })) return { order: { ...order, analysis: orderAnalysis(order, now) }, options: undefined } as const;
      const reference = `LW-CASE-${randomUUID().slice(0, 10).toUpperCase()}`;
      await tx.smeCourierRequest.create({ data: { orderId: id, key, reference, kind, evidence: {
        source: mockCarrier.source, trackingId: lifecycle.trackingId, issues: lifecycle.issues.filter((issue) => issue.kind === kind), requestedBy: actor,
      } } });
      detail = `${courierRequestActions[kind]} · ${reference} · waiting for the courier's reply.`;
      outcome = "EXECUTION_PENDING";
    }
    if (action === "REPORT_NOT_RECEIVED") {
      const latest = order.trackingEvents[0];
      if (latest?.kind !== "DELIVERED") return fail("Only a parcel the courier marked as delivered can be reported as not received.");
      await tx.smeTrackingEvent.create({ data: { orderId: id, eventKey: `${latest.eventKey}:disputed`, kind: "DISPUTED", occurredAt: now,
        description: `Customer report: ${value || "the parcel was not received."}`, source: "Customer report (recorded by seller)" } });
      next.bookingState = "DISPATCHED";
      detail = `Customer disputes delivery: ${value || "parcel not received"}. Courier says delivered at ${latest.occurredAt.toISOString()}.`;
      outcome = "REQUIRES_REVIEW";
    }
    if (action === "NOTE_EVIDENCE") {
      if (!value) return fail("Describe what you checked or attached.");
      if (canChangeService(order.bookingState)) return fail("Add case notes once the parcel is booked.");
      detail = value;
    }
    if (action === "CUSTOMER_TOLD") {
      if (canChangeService(order.bookingState)) return fail("Mark the customer update done once the parcel is booked.");
      // One "Done" per booking: a second click does not add another entry.
      const { done, lastSent: sent } = customerUpdateState(order.actions);
      if (done) return { order: { ...order, analysis: orderAnalysis(order, now) }, options: undefined } as const;
      detail = sent ? `Seller marked the customer update done (${sent.action === "SEND_GMAIL" ? "sent via Gmail" : "opened in WhatsApp"}).`
        : `Seller marked the customer update done without a recorded send${value ? `: ${value}` : "."}`;
    }
    if (action === "CHECK_COURIER_REQUEST") {
      const request = order.courierRequests.find(({ reference }) => reference === value);
      if (!request) return fail("Choose a courier request for this order.");
      if (request.state === "CONFIRMED") return { order: { ...order, analysis: orderAnalysis(order, now) }, options: undefined } as const;
      await tx.smeCourierRequest.update({ where: { id: request.id }, data: { state: "CONFIRMED" } });
      detail = `Courier acknowledged ${request.reference}. The problem is solved only when tracking confirms it.`;
      outcome = "SIMULATED_SUCCESS";
    }
    if (action === "VERIFY_BOOKING") {
      if (!order.courier || !value || !["BOOKING_PENDING", "BOOKED"].includes(order.bookingState) || order.requests.length || /^DEMO-/i.test(value)) {
        return fail("This action requires a confirmation reference from the imported booking. Locally simulated requests have no provider confirmation.");
      }
      next.bookingReference = value;
      next.bookingState = "BOOKED";
      next.readinessApprovedAt = null;
      detail = `Seller recorded source booking confirmation reference ${value}.`;
    }
    if (action === "HOLD") {
      next.held = true;
      next.readinessApprovedAt = null;
    }
    if (action === "RELEASE" || action === "APPROVE_READINESS" || action === "BOOK") {
      if (before.issues.length) return fail("Resolve the current shipping exceptions first.");
      if (action !== "RELEASE" && promiseNeedsReview(beforeBusiness.promise)) return fail(beforeBusiness.promise.evidence);
      if (action !== "RELEASE" && order.held) return fail("Release the hold before proceeding.");
      if (action === "RELEASE") next.held = false;
      if (action === "APPROVE_READINESS") next.readinessApprovedAt = now;
      if (action === "BOOK") {
        if (order.financialReview) return fail("The shipping decision needs reapproval before a new booking request.");
        if (order.bookingState !== "COURIER_SELECTED" || !order.serviceCode || order.requests.length) return fail("This order already has a booking or cannot be booked in its current state.");
        const reference = `DEMO-${randomUUID().slice(0, 8).toUpperCase()}`;
        const approvedQuote = quoteSchema.safeParse(order.quote);
        if (!approvedQuote.success) return fail("Confirm the current itemised quotation before booking.");
        await tx.smeBooking.create({ data: { orderId: id, reference, serviceCode: order.serviceCode,
          amountSen: Math.round(approvedQuote.data.total * 100), providerEvidence: { source: mockCarrier.source, quoteReference: approvedQuote.data.reference } } });
        next.bookingState = "BOOKING_PENDING";
        next.bookingReference = reference;
        next.readinessApprovedAt = null;
        detail = `${reference} · demo request only; provider confirmation pending`;
      }
    }
    const check = verifyShipping(next, now, budgetException);
    const businessAssessment = summarizeBusiness(next, now);
    const oldQuote = quoteSchema.safeParse(order.quote);
    const newQuote = quoteSchema.safeParse(next.quote);
    const priceChanged = oldQuote.success && newQuote.success && Math.round(oldQuote.data.total * 100) !== Math.round(newQuote.data.total * 100);
    const sourceChanged = evidenceKey(order) !== evidenceKey(next);
    if (sourceChanged) {
      await tx.smeDecision.updateMany({
        where: { orderId: id, state: "PENDING_APPROVAL", id: approvedDecisionId ? { not: approvedDecisionId } : undefined },
        data: { state: "REQUIRES_REVIEW", outcome: "Order, booking or quotation evidence changed. Review a new decision." },
      });
    }
    if (!approvedDecisionId && approvedFinancialDecision && (priceChanged || ["EDIT", "REVISE_COMMITMENT", "ACCEPT_SOURCE_COMMITMENT"].includes(action) && sourceChanged)) {
      next.financialReview = true;
      detail += " · Previous shipping decision needs reapproval.";
      await tx.smeDecision.updateMany({
        where: { orderId: id, state: "CONFIRMED", kind: { in: ["KEEP_SERVICE", "SELECT_SERVICE"] } },
        data: { state: "REQUIRES_REVIEW", outcome: "Previously approved evidence changed. Seller reapproval is required." },
      });
    }
    if (approvedDecisionId) {
      await tx.smeDecision.update({ where: { id: approvedDecisionId }, data: { state: "CONFIRMED", outcome: detail } });
    }
    const options = action === "COMPARE" ? orderAnalysis(next, now, true).options : undefined;
    if (options) {
      await tx.smeDecision.create({
        data: { orderId: id, actor, kind: "COMPARISON", state: "SUGGESTED", evidenceKey: evidenceKey(order), evidence: { options, capturedAt: now.toISOString() } },
      });
    }
    if (check.issues.length) next.readinessApprovedAt = null;
    const { recipient, destination, postcode, parcelCategory, weightKg, lengthCm, widthCm, heightCm, budget, requiredBy, courier, serviceCode, quote, bookingState, bookingReference, held, manuallyEscalated, readinessApprovedAt } = next;
    const updated = await tx.smeOrder.update({
      where: { id },
      data: {
        recipient, origin: next.origin, servicePreference: next.servicePreference, destination, postcode, parcelCategory, weightKg, lengthCm, widthCm, heightCm, budget, requiredBy,
        courier, serviceCode, quote: quote ?? Prisma.DbNull, bookingState, bookingReference, providerTrackingId: next.providerTrackingId, held, manuallyEscalated, readinessApprovedAt,
        business: next.business ?? Prisma.DbNull, businessAssessment, financialReview: next.financialReview, customerDraft: next.customerDraft,
        sourceEvidence: next.sourceEvidence ?? Prisma.DbNull, communication: next.communication ?? Prisma.DbNull,
        readiness: check.readiness, exceptions: { deleteMany: {}, create: check.issues },
        actions: { create: { action, detail, actor, approved: actorApproval, outcome } },
      },
      include: orderInclude,
    });
    if (actorApproval) {
      await tx.approvalRecord.create({ data: { entityType: "SME_ORDER", entityId: id, action, approvedBy: actor, state: "APPROVED" } });
    }
    await tx.auditEvent.create({
      data: {
        action, demoRole: "SME", entityType: "SME_ORDER", entityId: id, outcome,
        previousState: JSON.stringify({ readiness: order.readiness, bookingState: order.bookingState, courier: order.courier }),
        newState: JSON.stringify({ ...check, bookingState, courier, detail, business: businessAssessment, financialReview: next.financialReview, previousShippingCents: oldQuote.success ? Math.round(oldQuote.data.total * 100) : null, currentShippingCents: newQuote.success ? Math.round(newQuote.data.total * 100) : null }),
      },
    });
    return { order: { ...updated, analysis: orderAnalysis(updated, now, action === "COMPARE") }, options, ...(draft ? { draft } : {}) } as const;
  });
}

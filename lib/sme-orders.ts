import { randomUUID } from "node:crypto";
import { Prisma } from "@logiwise/prisma";
import { z } from "zod";
import { db, ensureSeeded } from "./db";
import { canChangeService, demoQuotations, isHandedOver, orderActions, orderInput, quoteSchema, verifyOrder, type ShippingQuote } from "./shipping-readiness";
import { assessBusiness, businessInput, canRevisePromise, malaysiaDate, moneyMYR, promiseDeadline, promiseNeedsReview, readBusiness, type BusinessOrder } from "./order-business";
import { decisionEvidence, evidenceKey } from "./decision-evidence";
import { courierRank, type AnalysisMeta, type CourierSuitability, type ShippingProblem } from "./analysis-output";

const actor = "HappyMart Store demo seller";
export const orderInclude = {
  exceptions: true, actions: { orderBy: { createdAt: "desc" }, take: 40 }, requests: true,
  decisions: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 20 },
} as const satisfies Prisma.SmeOrderInclude;

const dayIn = (days: number) => malaysiaDate(new Date(Date.now() + days * 86_400_000));
function demoOrders() {
  const common = { parcelCategory: "General goods", weightKg: 2, lengthCm: 30, widthCm: 20, heightCm: 15, budget: 35 };
  return [
    { ...common, orderNumber: "HM-3001", recipient: "Demo Aina", destination: "George Town", postcode: "10200", serviceCode: "PARCEL_STANDARD", requiredBy: dayIn(2), bookingState: "COURIER_SELECTED" },
    { ...common, orderNumber: "HM-3002", recipient: "Demo Kumar", destination: "Shah Alam", postcode: "40000", requiredBy: dayIn(5), bookingState: "NOT_BOOKED" },
    { ...common, orderNumber: "HM-3003", recipient: "Demo Mei", destination: "Ipoh", postcode: "", bookingState: "NOT_BOOKED" },
    { ...common, orderNumber: "HM-3004", recipient: "Demo Hana", destination: "Johor Bahru", postcode: "80000", serviceCode: "PARCEL_EXPRESS", bookingState: "BOOKING_PENDING" },
    { ...common, orderNumber: "HM-3005", recipient: "Demo Faris", destination: "Kota Kinabalu", postcode: "88000", serviceCode: "BORNEO_STANDARD", bookingState: "BOOKED", bookingReference: "SYNTH-CONF-05" },
    { ...common, orderNumber: "HM-3006", recipient: "Demo Liyana", destination: "Melaka", postcode: "75000", serviceCode: "PARCEL_STANDARD", bookingState: "HANDED_OVER", bookingReference: "SYNTH-CONF-06" },
    { ...common, orderNumber: "HM-3007", recipient: "Demo Ravi", destination: "Kuala Lumpur", postcode: "50000", serviceCode: "PARCEL_STANDARD", bookingState: "DISPATCHED", bookingReference: "SYNTH-CONF-07" },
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
    { ...base, orderNumber: "HM-PROMISE-01", recipient: "Demo Aina", serviceCode: "PARCEL_STANDARD", promisedBy: dayIn(1) },
    { ...base, orderNumber: "HM-PROMISE-02", recipient: "Demo Kumar", sellingPrice: 115, customerShipping: 4, promisedBy: dayIn(5), minimumContribution: 30 },
    { ...base, orderNumber: "HM-PROMISE-03", recipient: "Demo Mei", serviceCode: "PARCEL_STANDARD", promisedBy: dayIn(5), productCost: null },
    { ...base, orderNumber: "HM-PROMISE-04", recipient: "Demo Hana", serviceCode: "PARCEL_STANDARD", promisedBy: dayIn(5), commitmentType: "MARKETPLACE", commitmentSource: "Marketplace order SLA", minimumContribution: 24 },
  ];
}

function demoRiskOrders() {
  const base = demoBusinessOrders()[0];
  return [
    { ...base, orderNumber: "HM-RISK-MARGIN", promisedBy: dayIn(1), minimumContribution: 23 },
    { ...base, orderNumber: "HM-RISK-PARCEL", lengthCm: null, promisedBy: dayIn(6) },
    { ...base, orderNumber: "HM-RISK-SERVICE", postcode: "88000", promisedBy: dayIn(6) },
    { ...base, orderNumber: "HM-RISK-EXPIRED", promisedBy: dayIn(6) },
    { ...base, orderNumber: "HM-RISK-TOTAL", promisedBy: dayIn(6) },
    { ...base, orderNumber: "HM-RISK-READY", promisedBy: dayIn(6) },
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
    const problemWithEvidence = check.issues.some(({ code }) => ["SOURCE_RELIABILITY", "CHARGE_DISCREPANCY", "DEADLINE_CONFLICT", "SERVICE_ELIGIBILITY"].includes(code));
    const lostEvidence = problemWithEvidence && Boolean(await db.smeDecision.findFirst({
      where: { orderId: order.id, state: "CONFIRMED", kind: { in: ["KEEP_SERVICE", "SELECT_SERVICE"] } },
      select: { id: true },
    }));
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
const verifyShipping = (order: BusinessOrder, now: Date, budgetException = false) =>
  verifyOrder({ ...order, requiredBy: readBusiness(order.business)?.commitmentType === "REQUEST" ? order.requiredBy : promiseDeadline(order) }, now, budgetException);

function sameIssues(left: { code: string; evidence: string }[], right: { code: string; evidence: string }[]) {
  return left.length === right.length && left.every((issue) => right.some((entry) => entry.code === issue.code && entry.evidence === issue.evidence));
}

function hasBudgetException(actions: { action: string; detail: string }[], quote: unknown) {
  const parsed = quoteSchema.safeParse(quote);
  const decision = actions.find(({ action }) => ["APPROVE_BUDGET_EXCEPTION", "EDIT", "SELECT_SERVICE", "REFRESH_QUOTE"].includes(action));
  return parsed.success && decision?.action === "APPROVE_BUDGET_EXCEPTION" && decision.detail.startsWith(`${parsed.data.reference}: `);
}

function assessService(order: BusinessOrder, quote: ShippingQuote, now: Date) {
  const candidate = {
    ...order, quote, serviceCode: quote.code, courier: quote.courier,
    bookingState: "COURIER_SELECTED", bookingReference: null, manuallyEscalated: false,
  };
  return { ...verifyShipping(candidate, now), business: assessBusiness(candidate, now, quote) };
}

function summarizeBusiness(order: BusinessOrder & { source?: string }, now: Date) {
  const baseline = assessBusiness(order, now);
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
      risks: [...assessment.issues.map(({ evidence }) => evidence), ...extra,
        ...(assessment.business.financial.belowThreshold ? ["Estimated contribution falls below the seller’s threshold."] : []),
        ...(assessment.business.financial.contribution === null ? ["Contribution is unverified."] : []),
      ],
    };
  })) : [];
  const [best, alternative] = options.filter(({ suitability }) => suitability === "VERIFIED");
  const economics = business.financial;
  const change = economics.contribution !== null && best?.business.financial.contribution != null
    ? best.business.financial.contribution - economics.contribution : null;
  const problems: ShippingProblem[] = check.issues.map((issue) => ({
    code: issue.code, title: issue.code.toLowerCase().replaceAll("_", " "), severity: issue.severity,
    evidence: issue.evidence, correction: issue.recommendation,
    customerImpact: issue.code === "DEADLINE_CONFLICT" ? "The current service estimate conflicts with the documented delivery requirement."
      : issue.code === "BOOKING_INCONSISTENCY" ? "An unconfirmed or duplicate booking can disrupt dispatch."
        : "Dispatch readiness depends on resolving this requirement.",
    financialImpact: ["DEADLINE_CONFLICT", "BUDGET_CONFLICT"].includes(issue.code) && change !== null ? `${moneyMYR(change)} contribution change with the lowest-cost verified alternative.` : null,
  }));
  if (business.promise.status === "AT_RISK" && !problems.some(({ code }) => code === "DEADLINE_CONFLICT")) problems.push({
    code: "PROMISE_RISK", title: "Delivery promise at risk", evidence: business.promise.evidence, severity: "ADVISORY",
    customerImpact: "Part of the recorded transit estimate falls after the customer commitment.",
    financialImpact: change === null ? null : `${moneyMYR(change)} contribution change with the lowest-cost verified alternative.`,
    correction: "Compare an eligible faster service or review an authorised commitment change.",
  });
  if (economics.belowThreshold) problems.push({
    code: "CONTRIBUTION_THRESHOLD", title: "Contribution below seller threshold", evidence: `Estimated contribution is ${moneyMYR(economics.contribution)}.`, severity: "ADVISORY",
    customerImpact: "The delivery commitment remains in force.", financialImpact: "The recorded contribution or margin falls below the seller’s threshold.",
    correction: "Review cost and delivery trade-offs before approving shipping.",
  });
  if (business.fasterReducesContribution) problems.push({
    code: "UPGRADE_COST", title: "Faster service reduces contribution", evidence: "A verified faster option improves the delivery estimate.", severity: "ADVISORY",
    customerImpact: "The faster estimate better fits the recorded commitment.", financialImpact: change === null ? null : `${moneyMYR(change)} contribution change with the lowest-cost verified alternative.`,
    correction: "Review the promise and profit decision brief before approving an upgrade.",
  });
  if (economics.missing.length || economics.problems.length) problems.push({
    code: "FINANCIAL_EVIDENCE", title: "Contribution needs clarification", evidence: [economics.missing.length ? `Missing ${economics.missing.join(", ")}.` : "", ...economics.problems].filter(Boolean).join(" "), severity: "REVIEW",
    customerImpact: "Delivery validation can continue using the available shipping facts.",
    financialImpact: "The recorded costs are insufficient to verify contribution.", correction: "Correct or confirm the missing order economics.",
  });
  const unresolvedQuote = check.issues.some(({ code }) => ["SOURCE_RELIABILITY", "CHARGE_DISCREPANCY"].includes(code));
  const corrective = order.financialReview ? "Review the updated quotation and approve a fresh decision before requesting a booking."
    : check.issues[0]?.recommendation || (promiseNeedsReview(business.promise) ? "Verify the delivery commitment and quotation."
      : business.financial.belowThreshold ? "Review the cost impact and approve an acceptable trade-off."
        : "Keep the current courier after reviewing the documented costs and delivery estimate.");
  return {
    id: `${order.id}:${order.updatedAt.toISOString()}`, type: "ORDER", provider: "deterministic", source: order.source,
    sourceTimestamp: order.retrievedAt.toISOString(), analysedAt: now.toISOString(), orderId: order.id,
    verification: check.issues.some(({ code }) => code === "ORDER_COMPLETENESS") ? "NEEDS_CLARIFICATION"
      : check.issues.some(({ code }) => code !== "COURIER_REQUIRED") || promiseNeedsReview(business.promise) ? "REQUIRES_REVIEW" : "VERIFIED",
    business, check, problems, options, unresolvedQuote, best: best ?? null,
    savings: best && alternative ? alternative.cost - best.cost : null, corrective,
  } satisfies AnalysisMeta<"ORDER"> & Record<string, unknown>;
}

export type OrderAnalysis = ReturnType<typeof orderAnalysis>;
export type OrderQuoteOption = OrderAnalysis["options"][number];

export async function ordersWithAnalysis() {
  const now = new Date();
  return (await listOrders()).map((order) => ({ ...order, analysis: orderAnalysis(order, now) }));
}
export async function importOrders(source: "DEMO_API" | "BUSINESS_DEMO" | "RISK_DEMO" | "TRADEOFF_DEMO" | "SAMPLE" | "CSV" | "MANUAL", input: unknown[], preview: boolean) {
  const org = await smeOrganisation();
  const rows = source === "DEMO_API" ? demoOrders() : source === "BUSINESS_DEMO" ? demoBusinessOrders()
    : source === "RISK_DEMO" ? demoRiskOrders() : source === "SAMPLE" ? demoBusinessOrders().slice(0, 1)
      : source === "TRADEOFF_DEMO" ? [{ ...demoBusinessOrders()[0], orderNumber: "HM-TRADEOFF-27" }] : input;
  return db.$transaction(async (tx) => {
    const known = new Set((await tx.smeOrder.findMany({ where: { organisationId: org.id }, select: { orderNumber: true } })).map(({ orderNumber }) => orderNumber));
    const results = [];
    for (const [index, row] of rows.entries()) {
      const result = orderInput.safeParse(row);
      const businessResult = businessInput.safeParse(row);
      if (!result.success || !businessResult.success) {
        const issues = [...(result.error?.issues || []), ...(businessResult.error?.issues || [])];
        results.push({ row: index + 1, status: "INVALID", note: issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join(" · ") });
        continue;
      }
      const { orderNumber, serviceCode, courier, ...fields } = result.data;
      if (known.has(orderNumber)) {
        results.push({ row: index + 1, orderNumber, status: "DUPLICATE" });
        continue;
      }
      known.add(orderNumber);
      const standard = demoQuotations(new Date(), source).find(({ code, courier: name }) => code === serviceCode && (!courier || courier === name));
      const quote = source === "RISK_DEMO" && standard && orderNumber === "HM-RISK-EXPIRED"
        ? { ...standard, retrievedAt: new Date(Date.now() - 172800000).toISOString(), expiresAt: new Date(Date.now() - 86400000).toISOString() }
        : source === "RISK_DEMO" && standard && orderNumber === "HM-RISK-TOTAL" ? { ...standard, total: standard.total + 3 }
          : standard;
      const facts = { ...fields, orderNumber, serviceCode: serviceCode || null, courier: courier || quote?.courier || null, bookingState: quote && fields.bookingState === "NOT_BOOKED" ? "COURIER_SELECTED" : fields.bookingState };
      const values = businessResult.data;
      const business = Object.entries(values).some(([key, val]) => !["currency", "priority"].includes(key) && val !== null) ? values : null;
      const evidence = { ...facts, quote, business, source, manuallyEscalated: false };
      const check = verifyShipping(evidence, new Date());
      if (!preview) {
        const order = await tx.smeOrder.create({
          data: {
            ...facts, ...(quote ? { quote } : {}), ...(business ? { business } : {}), businessAssessment: summarizeBusiness(evidence, new Date()), organisationId: org.id, source,
            sourceReference: orderNumber, readiness: check.readiness,
            exceptions: { create: check.issues },
            actions: { create: { action: "IMPORT", actor, approved: false, outcome: "SUCCESS", detail: `${source} · ${check.readiness}` } },
          },
        });
        await tx.auditEvent.create({
          data: { action: "IMPORT_ORDER", demoRole: "SME", entityType: "SME_ORDER", entityId: order.id, outcome: "SUCCESS", newState: JSON.stringify({ source, ...check }) },
        });
      }
      results.push({ row: index + 1, orderNumber, status: preview ? "READY_TO_IMPORT" : "IMPORTED", note: check.readiness });
    }
    return { imported: results.filter(({ status }) => status === "IMPORTED").length, rows: results };
  }, { timeout: 15_000 });
}

export const orderActionSchema = z.object({
  action: z.enum(orderActions), approved: z.boolean().default(false),
  value: z.string().trim().max(4000).optional(), fields: z.unknown().optional(),
});

export async function applyOrderAction(id: string, input: z.infer<typeof orderActionSchema>) {
  const org = await smeOrganisation();
  const { action, approved, value, fields } = input;
  return db.$transaction(async (tx) => {
    const order = await tx.smeOrder.findFirstOrThrow({ where: { id, organisationId: org.id }, include: orderInclude });
    const actorApproval = ["SELECT_SERVICE", "REVISE_COMMITMENT", "HOLD", "RELEASE", "APPROVE_READINESS", "BOOK", "VERIFY_BOOKING", "ESCALATE", "APPROVE_BUDGET_EXCEPTION", "APPROVE_DECISION"].includes(action);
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
    const before = verifyShipping(order, now, budgetException);
    const beforeBusiness = assessBusiness(order, now);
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
        next.business = { ...business, sellerShipping: null };
      }
      next = { ...next, quote, serviceCode: quote.code, courier: quote.courier, readinessApprovedAt: null };
      budgetException = false;
      detail = `${quote.courier} · ${quote.service} · ${quote.reference}`;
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
      await tx.smeDecision.create({
        data: { orderId: id, actor, kind: keeping ? "KEEP_SERVICE" : "SELECT_SERVICE", state: issues.length ? "REQUIRES_REVIEW" : "PENDING_APPROVAL", evidenceKey: evidenceKey(order), evidence: snapshot, outcome: issues.join(" ") || null },
      });
      detail = `${quote.courier} · ${quote.service} · ${moneyMYR(snapshot.nextCost)}${issues.length ? ` · ${issues.join(" ")}` : " · Pending seller approval"}`;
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
      if (issues.length) return reject(issues.join(" "));
      await tx.smeDecision.update({ where: { id: decision.id }, data: { state: "EXECUTING", evidence: { ...snapshot.data, reviewedAt: now.toISOString() } } });
      if (!keeping) {
        const business = readBusiness(next.business);
        next = { ...next, quote, serviceCode: quote.code, courier: quote.courier, bookingState: "COURIER_SELECTED", bookingReference: null, readinessApprovedAt: null, business: business ? { ...business, sellerShipping: null } : next.business };
        budgetException = false;
      }
      next.financialReview = false;
      approvedDecisionId = decision.id;
      detail = `${quote.courier} · ${quote.service} · approved shipping cost ${moneyMYR(snapshot.data.nextCost)}. Local decision saved. No external booking was confirmed.`;
    }
    if (action === "REQUEST_COMMITMENT") {
      if (!value) return fail("Enter the proposed delivery date and why a revision is needed.");
      await tx.smeDecision.create({
        data: { orderId: id, actor, kind: "REVISE_COMMITMENT", state: "REQUIRES_REVIEW", evidenceKey: evidenceKey(order), evidence: { request: value, original: beforeBusiness.promise }, outcome: "Authorised confirmation is required. Current commitment unchanged." },
      });
      detail = `Revision requested for manual review: ${value}`;
    }
    if (action === "DRAFT_CUSTOMER") {
      const promise = beforeBusiness.promise;
      next.customerDraft = `Hello ${order.recipient || "there"}, we’re reviewing the delivery arrangements for order ${order.orderNumber}.${promise.date ? ` The recorded delivery commitment is ${promise.date}.` : ""}${promise.status === "CONFLICT" || promise.status === "AT_RISK" ? " The current courier estimate may miss that date." : ""} We’ll confirm the next update after checking the available options. Thank you for your patience.`;
      detail = "Generated customer draft. It has not been sent.";
    }
    if (action === "SAVE_DRAFT") {
      if (!value) return fail("Enter a message before saving.");
      next.customerDraft = value;
      detail = "Edited customer draft saved locally. It has not been sent.";
    }
    if (action === "APPROVE_BUDGET_EXCEPTION") {
      const quote = quoteSchema.safeParse(order.quote);
      if (!quote.success || !before.issues.some(({ code }) => code === "BUDGET_CONFLICT") || !value) return fail("A verified budget conflict and an approval reason are required.");
      budgetException = true;
      detail = `${quote.data.reference}: ${value}`;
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
        await tx.smeBooking.create({ data: { orderId: id, reference, serviceCode: order.serviceCode } });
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
    if (!approvedDecisionId && approvedFinancialDecision && (priceChanged || action === "EDIT" && sourceChanged || action === "REVISE_COMMITMENT" && sourceChanged)) {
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
        courier, serviceCode, quote: quote ?? Prisma.DbNull, bookingState, bookingReference, held, manuallyEscalated, readinessApprovedAt,
        business: next.business ?? Prisma.DbNull, businessAssessment, financialReview: next.financialReview, customerDraft: next.customerDraft,
        readiness: check.readiness, exceptions: { deleteMany: {}, create: check.issues },
        actions: { create: { action, detail, actor, approved: actorApproval, outcome: "SUCCESS" } },
      },
      include: orderInclude,
    });
    if (actorApproval) {
      await tx.approvalRecord.create({ data: { entityType: "SME_ORDER", entityId: id, action, approvedBy: actor, state: "APPROVED" } });
    }
    await tx.auditEvent.create({
      data: {
        action, demoRole: "SME", entityType: "SME_ORDER", entityId: id, outcome: "SUCCESS",
        previousState: JSON.stringify({ readiness: order.readiness, bookingState: order.bookingState, courier: order.courier }),
        newState: JSON.stringify({ ...check, bookingState, courier, detail, business: businessAssessment, financialReview: next.financialReview, previousShippingCents: oldQuote.success ? Math.round(oldQuote.data.total * 100) : null, currentShippingCents: newQuote.success ? Math.round(newQuote.data.total * 100) : null }),
      },
    });
    return { order: { ...updated, analysis: orderAnalysis(updated, now, action === "COMPARE") }, options } as const;
  });
}

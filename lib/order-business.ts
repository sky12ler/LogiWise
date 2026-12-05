import { z } from "zod";
import { quoteSchema, validateQuote, type OrderFacts, type ShippingQuote } from "./shipping-readiness";

export const moneyFields = [
  ["sellingPrice", "Selling price"], ["discount", "Discount"], ["customerShipping", "Shipping charged to customer"],
  ["productCost", "Product cost"], ["packagingCost", "Packaging cost"], ["marketplaceFees", "Marketplace fees"],
  ["paymentFees", "Payment fees"], ["otherCosts", "Other fulfilment costs"], ["sellerShipping", "Recorded seller-paid shipping"],
  ["minimumContribution", "Minimum order contribution"],
] as const;
export const adjustmentFields = [
  ["refund", "Additional refund"], ["shippingSurcharge", "Separate shipping surcharge"],
  ["maximumShippingIncrease", "Acceptable additional shipping cost"], ["highValueOrderThreshold", "High-value order review threshold"],
] as const;
export const commitmentTypes = ["SELLER", "MARKETPLACE", "REQUEST"] as const;
const moneyInput = z.union([z.string(), z.number()]).nullish().transform((value, context) => {
  const raw = value == null ? "" : String(value).trim();
  if (!raw) return null;
  const parts = /^(\d{1,8})(?:\.(\d{1,3}))?$/.exec(raw);
  if (!parts) {
    context.addIssue({ code: "custom", message: "Enter a nonnegative amount with up to three decimal places." });
    return z.NEVER;
  }
  const fraction = (parts[2] || "").padEnd(3, "0");
  return Number(parts[1]) * 100 + Number(fraction.slice(0, 2)) + (Number(fraction[2]) >= 5 ? 1 : 0);
});
const optionalDate = z.preprocess((value) => value === "" || value == null ? null : value, z.iso.date().nullable());
const optionalText = z.string().trim().max(160).nullish().transform((value) => value || null);
const cents = z.number().int().nonnegative().safe();
const moneyShape = Object.fromEntries(moneyFields.map(([key]) => [key, moneyInput])) as Record<typeof moneyFields[number][0], typeof moneyInput>;
const storedMoneyShape = Object.fromEntries(moneyFields.map(([key]) => [key, cents.nullable()])) as Record<typeof moneyFields[number][0], ReturnType<typeof cents.nullable>>;
export const businessInput = z.object({
  ...moneyShape,
  currency: z.string().trim().length(3).or(z.literal("")).nullish().transform((value) => value?.toUpperCase() || "MYR"),
  minimumMargin: moneyInput.refine((value) => value === null || value <= 10000, "Enter a margin between 0 and 100%."),
  promisedBy: optionalDate, dispatchBy: optionalDate,
  commitmentType: z.preprocess((value) => value || null, z.enum(commitmentTypes).nullable()),
  commitmentSource: optionalText, platform: optionalText, deliveryConditions: optionalText,
  priority: z.preprocess((value) => value || "NORMAL", z.enum(["NORMAL", "TIME_CRITICAL"])),
  financialPriorityThreshold: moneyInput,
  refund: moneyInput, shippingSurcharge: moneyInput, maximumShippingIncrease: moneyInput, highValueOrderThreshold: moneyInput,
  revenueBasis: z.preprocess((value) => value || "GROSS", z.enum(["GROSS", "NET_AFTER_ADJUSTMENTS"])),
  shippingCostBasis: z.preprocess((value) => value || "TOTAL", z.enum(["TOTAL", "BASE_PLUS_SURCHARGE"])),
  refundTreatment: z.preprocess((value) => value || null, z.enum(["NONE", "ADDITIONAL"]).nullable()),
});
export const businessSchema = z.object({
  ...storedMoneyShape,
  currency: z.string(),
  minimumMargin: cents.nullable(), promisedBy: z.iso.date().nullable(), dispatchBy: z.iso.date().nullable(),
  commitmentType: z.enum(commitmentTypes).nullable(), commitmentSource: z.string().nullable(), platform: z.string().nullable(),
  deliveryConditions: z.string().nullable(), priority: z.enum(["NORMAL", "TIME_CRITICAL"]),
  financialPriorityThreshold: cents.nullable(),
  refund: cents.nullable().optional(), shippingSurcharge: cents.nullable().optional(),
  maximumShippingIncrease: cents.nullable().optional(), highValueOrderThreshold: cents.nullable().optional(),
  revenueBasis: z.enum(["GROSS", "NET_AFTER_ADJUSTMENTS"]).optional(),
  shippingCostBasis: z.enum(["TOTAL", "BASE_PLUS_SURCHARGE"]).optional(),
  refundTreatment: z.enum(["NONE", "ADDITIONAL"]).nullable().optional(),
});
export type BusinessFacts = z.infer<typeof businessSchema>;
export function readBusiness(value: unknown) {
  const parsed = businessSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export type BusinessOrder = OrderFacts & { business: unknown };
const costs = ["productCost", "packagingCost", "marketplaceFees", "paymentFees", "otherCosts"] as const;
const labels = Object.fromEntries(moneyFields);
export const moneyMYR = (amount: number | null) => amount === null ? "Unavailable" : new Intl.NumberFormat("en-MY", { style: "currency", currency: "MYR" }).format(amount / 100);
export const malaysiaDate = (date: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kuala_Lumpur" }).format(date);

export function calculateContribution(business: BusinessFacts | null, quoteShipping: number | null = null, asAlternative = false) {
  const zero = { currency: business?.currency || "MYR", revenue: null, recordedRevenue: 0, recordedCosts: 0, contribution: null, margin: null, shipping: null, belowThreshold: false, contributionGap: null, marginGap: null, negative: false };
  if (!business || business.currency !== "MYR") {
    return { ...zero, completeness: "UNVERIFIED" as const, missing: [business ? "Supported currency (MYR)" : "Recorded order economics"], problems: [] as string[] };
  }
  const itemised = !asAlternative && business.shippingCostBasis === "BASE_PLUS_SURCHARGE";
  const shipping = itemised ? business.sellerShipping != null && business.shippingSurcharge != null ? business.sellerShipping + business.shippingSurcharge : null
    : asAlternative ? quoteShipping : business.sellerShipping ?? quoteShipping;
  const net = business.revenueBasis === "NET_AFTER_ADJUSTMENTS";
  const additionalRefund = !net && business.refundTreatment !== "NONE" && (business.refundTreatment === "ADDITIONAL" || business.refund != null);
  const revenueKeys: Array<"sellingPrice" | "discount" | "customerShipping"> = net ? ["sellingPrice", "customerShipping"] : ["sellingPrice", "discount", "customerShipping"];
  const missing: string[] = [...revenueKeys, ...costs].filter((key) => business[key] === null).map((key) => labels[key]);
  if (additionalRefund && business.refund == null) missing.push("Applicable refund amount");
  if (shipping === null) {
    if (!itemised || business.sellerShipping == null) missing.push("Seller-paid shipping");
    if (itemised && business.shippingSurcharge == null) missing.push("Documented shipping surcharge");
  }
  const recordedRevenue = (business.sellingPrice ?? 0) - (net ? 0 : business.discount ?? 0)
    - (additionalRefund ? business.refund ?? 0 : 0) + (business.customerShipping ?? 0);
  const recordedCosts = costs.reduce((sum, key) => sum + (business[key] ?? 0), 0) + (shipping ?? 0);
  const revenue = revenueKeys.every((key) => business[key] !== null) && (!additionalRefund || business.refund != null) ? recordedRevenue : null;
  const problems = [
    !net && business.discount !== null && business.sellingPrice !== null && business.discount > business.sellingPrice ? "Discount exceeds the recorded selling price." : "",
    business.refundTreatment === "NONE" && (business.refund ?? 0) > 0 ? "A refund was entered even though the order says none applies." : "",
    revenue !== null && revenue < 0 ? "The reviewed deductions exceed the recorded revenue." : "",
  ].filter(Boolean);
  const complete = missing.length === 0 && !problems.length;
  const contribution = complete ? recordedRevenue - recordedCosts : null;
  const margin = contribution !== null && recordedRevenue > 0 ? Math.round(contribution * 10000 / recordedRevenue) / 100 : null;
  const marginBelow = contribution !== null && recordedRevenue > 0 && business.minimumMargin !== null
    && BigInt(contribution) * BigInt(10000) < BigInt(recordedRevenue) * BigInt(business.minimumMargin);
  const negative = contribution !== null && contribution < 0;
  const contributionGap = contribution !== null && business.minimumContribution !== null ? contribution - business.minimumContribution : null;
  const marginGap = margin !== null && business.minimumMargin !== null ? Math.round((margin - business.minimumMargin / 100) * 100) / 100 : null;
  const belowThreshold = negative || marginBelow || (contributionGap !== null && contributionGap < 0);
  const knownInputs = Object.values(business).some((field) => typeof field === "number");
  const completeness = complete ? "COMPLETE" : !problems.length && knownInputs ? "PARTIAL" : "UNVERIFIED";
  return { currency: business.currency, completeness, missing, problems, revenue, recordedRevenue, recordedCosts, contribution, margin, shipping, belowThreshold, contributionGap, marginGap, negative } as const;
}

export function promiseDeadline(order: BusinessOrder) {
  const business = readBusiness(order.business);
  return business?.promisedBy ? new Date(`${business.promisedBy}T23:59:59+08:00`) : order.requiredBy;
}

function currentQuote(order: BusinessOrder, now: Date) {
  const quote = quoteSchema.safeParse(order.quote);
  if (!quote.success || quote.data.code !== order.serviceCode || quote.data.courier !== order.courier) return null;
  if (validateQuote(order, quote.data, now).some(({ code }) => ["SOURCE_RELIABILITY", "CHARGE_DISCREPANCY"].includes(code))) return null;
  return quote.data;
}

export function verifyPromise(order: BusinessOrder, now = new Date(), quote = currentQuote(order, now)) {
  const business = readBusiness(order.business);
  const deadline = promiseDeadline(order);
  const type = business?.commitmentType || (order.requiredBy ? "LEGACY" : null);
  const base = { date: deadline ? malaysiaDate(deadline) : null, type, source: business?.commitmentSource || null, earliest: null, latest: null };
  if (!deadline) return { ...base, status: "UNVERIFIED" as const, evidence: "No customer commitment date is recorded." };
  if (!quote) return { ...base, status: "UNVERIFIED" as const, evidence: "A matching, current quotation with a documented delivery estimate is required." };
  const reference = Date.parse(quote.retrievedAt);
  const minimum = new Date(reference + quote.minDays * 86400000);
  const maximum = new Date(reference + quote.maxDays * 86400000);
  const range = { ...base, earliest: malaysiaDate(minimum), latest: malaysiaDate(maximum) };
  const checks = validateQuote(order, quote, now, true);
  if (checks.some(({ code }) => ["SOURCE_RELIABILITY", "CHARGE_DISCREPANCY"].includes(code))) {
    return { ...base, status: "UNVERIFIED" as const, evidence: "The quotation is outdated or its evidence is contradictory." };
  }
  if (minimum > deadline || checks.some(({ code }) => code === "SERVICE_ELIGIBILITY")) {
    return { ...range, status: "CONFLICT" as const, evidence: minimum > deadline ? "Even the earliest documented estimate is later than the commitment." : "The selected service does not support the documented parcel or destination." };
  }
  if (maximum > deadline) return { ...range, status: "AT_RISK" as const, evidence: "The documented ETA window extends beyond the commitment." };
  if (checks.some(({ code }) => code === "ORDER_COMPLETENESS") || business?.deliveryConditions || order.bookingState === "BOOKING_PENDING" || (["BOOKED", "HANDED_OVER", "DISPATCHED"].includes(order.bookingState) && !order.bookingReference)) {
    return { ...range, status: "UNVERIFIED" as const, evidence: "The ETA fits, but parcel facts, booking confirmation or additional delivery conditions need verification." };
  }
  return { ...range, status: "COMPATIBLE" as const, evidence: "The documented ETA window fits this commitment. Delivery times are estimates." };
}

export function assessBusiness(order: BusinessOrder, now = new Date(), alternative?: ShippingQuote) {
  const business = readBusiness(order.business);
  const quote = alternative || currentQuote(order, now);
  const financial = calculateContribution(business, quote ? Math.round(quote.total * 100) : null, Boolean(alternative));
  const promise = verifyPromise(order, now, quote);
  const dispatchSoon = Boolean(business?.dispatchBy && business.dispatchBy <= malaysiaDate(new Date(now.getTime() + (business.priority === "TIME_CRITICAL" ? 2 : 1) * 86400000)));
  const gap = financial.contribution !== null && business?.minimumContribution != null ? business.minimumContribution - financial.contribution : 0;
  const majorLoss = gap > 0 && gap >= (business?.financialPriorityThreshold ?? 2000);
  const priority = promise.status === "CONFLICT" && dispatchSoon || majorLoss
    ? "HIGH" : promise.status === "CONFLICT" || promise.status === "AT_RISK" || financial.belowThreshold ? "MEDIUM" : "NORMAL";
  return { financial, promise, priority, dispatchSoon, majorLoss } as const;
}

export type BusinessAssessment = ReturnType<typeof assessBusiness>;
export function canRevisePromise(business: BusinessFacts | null) {
  return business?.commitmentType !== "MARKETPLACE";
}

export function promiseNeedsReview(promise: BusinessAssessment["promise"]) {
  return Boolean(promise.date && promise.type !== "REQUEST" && promise.status === "UNVERIFIED");
}

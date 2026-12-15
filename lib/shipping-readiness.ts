import { z } from "zod";

export const bookingStates = ["NOT_BOOKED", "COURIER_SELECTED", "BOOKING_PENDING", "BOOKED", "HANDED_OVER", "DISPATCHED"] as const;
export const parcelCategories = ["General goods", "Fragile goods", "Perishable goods", "Restricted goods"] as const;
export const orderActions = ["EDIT", "REFRESH_QUOTE", "SIMULATE_QUOTE_CHANGE", "COMPARE", "SELECT_SERVICE", "REVISE_COMMITMENT", "ACCEPT_SOURCE_COMMITMENT", "HOLD", "RELEASE", "APPROVE_READINESS", "BOOK", "CHECK_BOOKING", "VERIFY_BOOKING", "CONFIRM_BOOKING", "REFRESH_TRACKING", "REQUEST_COURIER", "CHECK_COURIER_REQUEST", "ESCALATE", "APPROVE_BUDGET_EXCEPTION", "RECALCULATE", "PROPOSE_DECISION", "APPROVE_DECISION", "REQUEST_COMMITMENT", "DRAFT_CUSTOMER", "SAVE_DRAFT", "SELLER_DECISION", "CANCEL_BOOKING", "CLEAR_REVIEW", "REPORT_NOT_RECEIVED", "NOTE_EVIDENCE", "CUSTOMER_TOLD"] as const;

const text = z.string().trim().max(160).nullish().transform((value) => value || null);
const number = z.preprocess((value) => {
  if (value == null || (typeof value === "string" && !value.trim())) return null;
  return typeof value === "string" ? Number(value) : value;
}, z.number().finite().nullable());
const day = z.iso.date().transform((value) => new Date(`${value}T23:59:59+08:00`));
export const orderInput = z.object({
  orderNumber: z.string().trim().min(1).max(80).transform((value) => value.toUpperCase()),
  recipient: text, origin: text, servicePreference: text, destination: text, postcode: text, parcelCategory: text,
  weightKg: number, lengthCm: number, widthCm: number, heightCm: number,
  budget: number,
  requiredBy: z.preprocess((value) => value === "" || value == null ? null : value, day.nullable()),
  courier: text, serviceCode: text, bookingReference: text, providerTrackingId: text,
  bookingState: z.preprocess((value) => value || "NOT_BOOKED", z.enum(bookingStates)),
});

export const quoteSchema = z.object({
  code: z.string(), courier: z.string(), service: z.string(),
  base: z.number().nonnegative(), surcharge: z.number().nonnegative(), total: z.number().nonnegative(),
  minDays: z.number().int().positive(), maxDays: z.number().int().positive(),
  maxWeight: z.number().positive(), maxSide: z.number().positive(), dimensionsRequired: z.boolean(),
  regions: z.array(z.enum(["Peninsular", "East Malaysia"])), categories: z.array(z.string()),
  source: z.string(), reference: z.string(), retrievedAt: z.iso.datetime(), expiresAt: z.iso.datetime(),
});
export type ShippingQuote = z.infer<typeof quoteSchema>;
type ShipmentFacts = {
  destination: string | null; postcode: string | null; parcelCategory: string | null;
  weightKg: number | null; lengthCm: number | null; widthCm: number | null; heightCm: number | null;
  budget: number | null; requiredBy: Date | null;
};
export type OrderFacts = ShipmentFacts & {
  courier: string | null; serviceCode: string | null; quote: unknown;
  bookingState: string; bookingReference: string | null; manuallyEscalated: boolean;
};
export type ShippingIssue = { code: string; severity: "REVIEW" | "BLOCKING"; evidence: string; recommendation: string };

const dayMs = 86_400_000;
const services = [
  { code: "PARCEL_STANDARD", courier: "Meteor Parcel", service: "Standard", base: 8, surcharge: 2, minDays: 2, maxDays: 4, maxWeight: 15, maxSide: 60, dimensionsRequired: true, regions: ["Peninsular"], categories: ["General goods", "Fragile goods"] },
  { code: "PARCEL_EXPRESS", courier: "Meteor Parcel", service: "Express", base: 16, surcharge: 2, minDays: 1, maxDays: 1, maxWeight: 10, maxSide: 50, dimensionsRequired: true, regions: ["Peninsular"], categories: ["General goods", "Fragile goods"] },
  { code: "BORNEO_STANDARD", courier: "Isle Link", service: "Domestic", base: 21, surcharge: 3, minDays: 2, maxDays: 3, maxWeight: 25, maxSide: 80, dimensionsRequired: true, regions: ["Peninsular", "East Malaysia"], categories: ["General goods", "Fragile goods"] },
] satisfies Omit<ShippingQuote, "total" | "source" | "reference" | "retrievedAt" | "expiresAt">[];

export const demoServices = services.map(({ code, courier, service }) => ({ code, courier, service }));

export function demoQuotations(now = new Date(), scenario?: string): ShippingQuote[] {
  const catalogue = scenario === "TRADEOFF_DEMO" ? services.slice(0, 2).map((service, index) => ({
    ...service, base: index === 0 ? 8 : 14, surcharge: index === 0 ? 0 : 1,
  })) : services;
  return catalogue.map((service) => ({
    ...service, total: service.base + service.surcharge, source: "Synthetic courier catalogue",
    reference: `${service.code}-${now.getTime()}`, retrievedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + dayMs).toISOString(),
  }));
}

const positive = (value: number | null) => value !== null && value > 0;
const validPostcode = (postcode: string | null) => /^\d{5}$/.test(postcode ?? "");
const regionOf = (postcode: string) => /^[89][0-9]/.test(postcode) && Number(postcode) >= 87000 ? "East Malaysia" : "Peninsular";
export const isHandedOver = (state: string) => ["HANDED_OVER", "DISPATCHED"].includes(state);
export const canChangeService = (state: string) => ["NOT_BOOKED", "COURIER_SELECTED"].includes(state);
export const estimateDate = (quote: ShippingQuote) => new Date(Date.parse(quote.retrievedAt) + quote.maxDays * dayMs);

export function validateQuote(order: ShipmentFacts, quote: ShippingQuote, now = new Date(), budgetException = false): ShippingIssue[] {
  const issues: ShippingIssue[] = [];
  const add = (code: string, severity: ShippingIssue["severity"], evidence: string, recommendation: string) => issues.push({ code, severity, evidence, recommendation });
  const dimensions = [order.lengthCm, order.widthCm, order.heightCm];
  if (quote.dimensionsRequired && !dimensions.every(positive)) add("ORDER_COMPLETENESS", "REVIEW", "The selected service requires three positive parcel dimensions.", "Update parcel information");
  const cents = (amount: number) => Math.round(amount * 100);
  const chargeMismatch = cents(quote.base) + cents(quote.surcharge) !== cents(quote.total);
  if (chargeMismatch) add("CHARGE_DISCREPANCY", "REVIEW", `RM ${quote.base} base plus RM ${quote.surcharge} in fees differs from the stated RM ${quote.total} total.`, "Refresh the quotation or escalate for manual review");
  const quoteUnreliable = Date.parse(quote.expiresAt) <= now.getTime() || Date.parse(quote.retrievedAt) > now.getTime() || quote.maxDays < quote.minDays;
  if (quoteUnreliable) add("SOURCE_RELIABILITY", "REVIEW", `Quotation ${quote.reference} has expired or has inconsistent dates.`, "Refresh quotation");
  const reasons = [
    positive(order.weightKg) && order.weightKg! > quote.maxWeight && `weight exceeds ${quote.maxWeight} kg`,
    dimensions.some((value) => value !== null && value > quote.maxSide) && `a side exceeds ${quote.maxSide} cm`,
    validPostcode(order.postcode) && !quote.regions.includes(regionOf(order.postcode!)) && "postcode is outside demo coverage",
    order.parcelCategory && !quote.categories.includes(order.parcelCategory) && `service excludes ${order.parcelCategory.toLowerCase()}`,
  ].filter(Boolean);
  if (reasons.length) add("SERVICE_ELIGIBILITY", "BLOCKING", reasons.join(", "), "Review an eligible service or hold the order");
  if (!quoteUnreliable && order.requiredBy && estimateDate(quote) > order.requiredBy) {
    add("DEADLINE_CONFLICT", "BLOCKING", `Estimated delivery (${estimateDate(quote).toISOString().slice(0, 10)}) is later than the customer's required date.`, "Review a faster service or revise the delivery commitment");
  }
  if (!quoteUnreliable && !chargeMismatch && !budgetException && order.budget != null && order.budget > 0 && cents(quote.total) > cents(order.budget)) {
    add("BUDGET_CONFLICT", "BLOCKING", `The verified demo quote of RM ${quote.total.toFixed(2)} exceeds the RM ${order.budget.toFixed(2)} budget.`, "Review alternatives, edit the budget, or approve an exception");
  }
  return issues;
}

export function verifyOrder(order: OrderFacts, now = new Date(), budgetException = false) {
  const issues: ShippingIssue[] = [];
  const missing = [
    !order.destination && "destination", !validPostcode(order.postcode) && "valid five-digit postcode",
    !positive(order.weightKg) && "positive parcel weight",
    !parcelCategories.some((category) => category === order.parcelCategory) && "supported parcel category",
    order.budget != null && order.budget <= 0 && "positive budget or no budget",
    [order.lengthCm, order.widthCm, order.heightCm].some((value) => value != null && value <= 0) && "positive parcel dimensions",
  ].filter(Boolean);
  if (missing.length) issues.push({ code: "ORDER_COMPLETENESS", severity: "REVIEW", evidence: `Check ${missing.join(", ")}.`, recommendation: "Correct order information" });
  const parsed = quoteSchema.safeParse(order.quote);
  if (!order.courier) {
    issues.push({ code: "COURIER_REQUIRED", severity: "BLOCKING", evidence: "This order has no selected courier.", recommendation: "Compare courier options" });
  } else if (!parsed.success || parsed.data.code !== order.serviceCode || parsed.data.courier !== order.courier) {
    issues.push({ code: "SOURCE_RELIABILITY", severity: "REVIEW", evidence: "The selected courier has no matching verified quotation.", recommendation: "Request courier confirmation or refresh a supported demo quotation" });
  } else {
    issues.push(...validateQuote(order, parsed.data, now, budgetException));
  }
  if (
    (order.bookingState !== "NOT_BOOKED" && !order.courier) ||
    (["NOT_BOOKED", "COURIER_SELECTED"].includes(order.bookingState) && order.bookingReference) ||
    (["BOOKED", "HANDED_OVER", "DISPATCHED"].includes(order.bookingState) && !order.bookingReference) ||
    order.bookingState === "BOOKING_PENDING"
  ) {
    issues.push({ code: "BOOKING_INCONSISTENCY", severity: "REVIEW", evidence: order.bookingState === "BOOKING_PENDING" ? "A booking is pending without a verified provider confirmation." : "The booking state, courier, and confirmation reference are inconsistent.", recommendation: "Verify booking status before retrying" });
  }
  if (order.manuallyEscalated) issues.push({ code: "MANUAL_REVIEW", severity: "REVIEW", evidence: "The seller requested staff review.", recommendation: "Document the findings and clear manual review after correction" });
  const readiness = issues.some(({ severity }) => severity === "REVIEW") ? "REQUIRES_REVIEW" : issues.length ? "ATTENTION_REQUIRED" : "READY_FOR_DISPATCH_REVIEW";
  return { readiness, issues };
}

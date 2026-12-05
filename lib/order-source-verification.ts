import { z } from "zod";
import { readBusiness, type BusinessOrder } from "./order-business";
import { quoteSchema, type ShippingIssue } from "./shipping-readiness";

const field = z.string().trim().min(1).max(160);
const optionalField = z.preprocess((value) => value === "" || value == null ? undefined : value, field.optional());
const timestamp = z.preprocess((value) => value === "" || value == null ? undefined : value, z.iso.datetime({ offset: true }).optional());
const optionalPositive = z.preprocess((value) => value === "" || value == null ? undefined : value, z.coerce.number().finite().positive().optional());
export const orderSourceInput = z.object({
  sourcePlatform: optionalField, externalOrderId: optionalField, sourceUpdatedAt: timestamp,
  marketplaceDestination: optionalField, marketplacePostcode: optionalField,
  marketplacePromise: z.preprocess((value) => value === "" || value == null ? undefined : value, z.iso.date().optional()),
  omsReference: optionalField, omsWeightKg: optionalPositive, omsUpdatedAt: timestamp,
  reportedWeightKg: optionalPositive,
  reportedDimensionsCm: z.tuple([z.number().positive(), z.number().positive(), z.number().positive()]).optional(),
  quoteWeightKg: optionalPositive, quotedAt: timestamp,
  quotedTotalSen: z.preprocess((value) => value === "" || value == null ? undefined : value, z.coerce.number().int().nonnegative().safe().optional()),
  lineItems: z.preprocess((value) => {
    if (typeof value !== "string") return value;
    if (!value.trim()) return undefined;
    try { return JSON.parse(value); } catch { return value; }
  }, z.array(z.object({ sku: field, quantity: z.number().int().positive().max(10000), unitCostSen: z.number().int().nonnegative().max(100000000).optional() })).max(100).optional()),
  bookingCourier: optionalField, bookingSourceAt: timestamp,
  observedTrackingId: optionalField, trackingSourceAt: timestamp,
});

export type OrderSourceEvidence = z.infer<typeof orderSourceInput>;
type SourceOrder = BusinessOrder & { id?: string; source?: string; sourceReference?: string; retrievedAt?: Date; sourceEvidence?: unknown; providerTrackingId?: string | null };
type Finding = ShippingIssue & { source: string; timestamp: string | null; blocked: string[]; correction: "EDIT" | "REFRESH_QUOTE" | "CHECK_BOOKING" | "REVIEW" };

export function readOrderSources(value: unknown): OrderSourceEvidence {
  const result = orderSourceInput.safeParse(value);
  return result.success ? result.data : {};
}

const same = (a: string, b: string | null | undefined) => a.trim().toLowerCase() === b?.trim().toLowerCase();
const decisionBlocks = ["Approve shipping change", "Approve readiness", "Submit booking"];

export function verifyOrderSources(order: SourceOrder, now: Date) {
  const sources = readOrderSources(order.sourceEvidence);
  const findings: Finding[] = [];
  const quote = quoteSchema.safeParse(order.quote);
  const timestamp = order.retrievedAt?.toISOString() ?? null;
  const awaitingDispatch = !["BOOKED", "HANDED_OVER", "DISPATCHED"].includes(order.bookingState);
  const record = sources.sourcePlatform || order.source || "Seller order";
  const reference = sources.externalOrderId || order.sourceReference || order.id || "Order not yet saved";
  const add = (code: string, evidence: string, source: string, timestamp: string | undefined | null, recommendation: string, correction: Finding["correction"]) => {
    findings.push({ code, severity: "REVIEW", evidence, source, timestamp: timestamp ?? null, recommendation, correction, blocked: decisionBlocks });
  };
  if (sources.sourceUpdatedAt && (Date.parse(sources.sourceUpdatedAt) > now.getTime()
    || (awaitingDispatch && now.getTime() - Date.parse(sources.sourceUpdatedAt) > 30 * 86400000))) {
    add("ORDER_SOURCE_FRESHNESS", "The supplied order timestamp is in the future or outside the 30-day pre-dispatch verification window.", record, sources.sourceUpdatedAt, "Import a current source record before approval.", "REVIEW");
  }
  if (sources.marketplaceDestination && !same(sources.marketplaceDestination, order.destination)
    || sources.marketplacePostcode && !same(sources.marketplacePostcode, order.postcode)) {
    add("SOURCE_DESTINATION_CONFLICT", `Imported destination ${[sources.marketplaceDestination, sources.marketplacePostcode].filter(Boolean).join(" ")} differs from the saved order ${[order.destination, order.postcode].filter(Boolean).join(" ") || "(unsupplied)"}.`,
      record, sources.sourceUpdatedAt ?? timestamp, "Verify the customer’s destination. Correct the saved order through seller review.", "EDIT");
  }
  const commitment = readBusiness(order.business)?.promisedBy;
  if (sources.marketplacePromise && sources.marketplacePromise !== commitment) {
    add("SOURCE_PROMISE_CONFLICT", `The recorded marketplace commitment ${sources.marketplacePromise} differs from the saved commitment ${commitment || "(unsupplied)"}.`,
      record, sources.sourceUpdatedAt ?? timestamp, "Verify the commitment with the marketplace. Keep the existing contractual promise until the authoritative record is confirmed.", "REVIEW");
  }
  if (sources.omsWeightKg != null && sources.omsWeightKg !== order.weightKg) {
    add("OMS_WEIGHT_CONFLICT", `OMS reports ${sources.omsWeightKg} kg and the saved order reports ${order.weightKg ?? "no"} kg.`,
      `OMS ${sources.omsReference || reference}`, sources.omsUpdatedAt ?? timestamp, "Verify the physical parcel and correct the saved order.", "EDIT");
  }
  if (sources.omsUpdatedAt && (Date.parse(sources.omsUpdatedAt) > now.getTime() || awaitingDispatch && now.getTime() - Date.parse(sources.omsUpdatedAt) > 30 * 86400000)) {
    add("OMS_SOURCE_FRESHNESS", "The OMS parcel record needs a current timestamp.", "Seller OMS", sources.omsUpdatedAt, "Refresh the OMS evidence before approval.", "REVIEW");
  }
  if ((sources.reportedWeightKg != null && sources.reportedWeightKg !== order.weightKg)
    || sources.reportedDimensionsCm?.some((value, index) => value !== [order.lengthCm, order.widthCm, order.heightCm][index])) {
    add("SOURCE_PARCEL_CONFLICT", "The imported parcel weight or dimensions differ from the saved order.",
      record, sources.sourceUpdatedAt ?? timestamp, "Check the current parcel and correct the saved order.", "EDIT");
  }
  if (quote.success && sources.quoteWeightKg != null && sources.quoteWeightKg !== (sources.omsWeightKg ?? order.weightKg)) {
    add("QUOTED_WEIGHT_CONFLICT", `The quote was requested for ${sources.quoteWeightKg} kg. ${sources.omsWeightKg != null ? "The OMS reports" : "The saved order shows"} ${sources.omsWeightKg ?? order.weightKg ?? "an unknown weight"} kg.`,
      `${quote.data.source} · ${quote.data.reference}`, sources.quotedAt ?? quote.data.retrievedAt, "Reconcile the parcel weight, then refresh the quotation.", "REFRESH_QUOTE");
  }
  if (quote.success && sources.quotedTotalSen != null && sources.quotedTotalSen !== Math.round(quote.data.base * 100) + Math.round(quote.data.surcharge * 100)) {
    add("SOURCE_QUOTE_TOTAL_CONFLICT", "The imported courier total differs from the recalculated itemised charges.",
      `${quote.data.source} · ${quote.data.reference}`, sources.quotedAt ?? quote.data.retrievedAt, "Refresh or verify the authoritative itemised quotation.", "REFRESH_QUOTE");
  }
  if (sources.bookingCourier && !same(sources.bookingCourier, order.courier)) {
    add("BOOKING_COURIER_CONFLICT", `The booking names ${sources.bookingCourier}, while the order selects ${order.courier || "no courier"}.`,
      "Imported carrier booking", sources.bookingSourceAt ?? timestamp, "Check the existing provider reference and confirm the booked service before any retry.", "CHECK_BOOKING");
  }
  if (sources.observedTrackingId && order.providerTrackingId && !same(sources.observedTrackingId, order.providerTrackingId)) {
    add("TRACKING_REFERENCE_CONFLICT", "The observed tracking number does not match the saved booking tracking number.",
      "Imported carrier tracking", sources.trackingSourceAt ?? timestamp, "Check the provider’s booking and tracking evidence.", "CHECK_BOOKING");
  }
  const provenance = [{ source: record, reference, timestamp: sources.sourceUpdatedAt ?? timestamp },
    ...(sources.omsWeightKg != null ? [{ source: "OMS", reference: sources.omsReference || reference, timestamp: sources.omsUpdatedAt ?? timestamp }] : []),
    ...(quote.success ? [{ source: quote.data.source, reference: quote.data.reference, timestamp: quote.data.retrievedAt }] : []),
  ];
  return { findings, provenance, marketplaceDate: sources.marketplacePromise ?? null, policy: "Use OMS parcel facts, documented marketplace commitments and carrier confirmations in their respective scopes. Conflicting records require review." };
}

export function sourceIdentity(evidence: OrderSourceEvidence) {
  return evidence.sourcePlatform && evidence.externalOrderId ? JSON.stringify([evidence.sourcePlatform.toLowerCase(), evidence.externalOrderId]) : null;
}

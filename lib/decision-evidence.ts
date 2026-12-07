import { createHash } from "node:crypto";
import { z } from "zod";
import { quoteSchema, type OrderFacts } from "./shipping-readiness";

export const decisionEvidence = z.object({
  quote: quoteSchema,
  previousCost: z.number().int().nullable(),
  nextCost: z.number().int(),
  previousContribution: z.number().int().nullable(),
  nextContribution: z.number().int().nullable(),
  promise: z.string(),
  reviewedAt: z.iso.datetime().optional(),
  /** Set when the seller knowingly picked a courier the checks flagged (late or over budget). */
  override: z.object({ reason: z.string(), risks: z.array(z.string()) }).optional(),
});

export function evidenceKey(order: OrderFacts & { business: unknown; held: boolean; origin?: string | null; servicePreference?: string | null; sourceEvidence?: unknown }) {
  const facts = [
    order.destination, order.postcode, order.weightKg, order.lengthCm, order.widthCm, order.heightCm,
    order.parcelCategory, order.requiredBy, order.budget, order.courier, order.serviceCode,
    order.quote, order.bookingState, order.bookingReference, order.business, order.held, order.manuallyEscalated,
  ];
  if (order.origin || order.servicePreference) facts.push(order.origin ?? null, order.servicePreference ?? null);
  if (order.sourceEvidence) facts.push(order.sourceEvidence);
  return createHash("sha256").update(JSON.stringify(facts)).digest("hex");
}

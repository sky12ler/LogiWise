import { z } from "zod";
import { db } from "./db";
import { smeOrganisation } from "./sme-orders";
import { analyseQuotation, quotationClarification } from "./quotation-analysis";

type DocumentRow = { id: string; fileName: string; extractedText: string; pageCount: number; clarification: unknown; createdAt: Date };

const readValue = z.object({ value: z.string(), quote: z.string() });
/**
 * How an AI-read quotation was produced, kept in the review's clarification JSON (no schema change).
 * Until confirmedAt is set the values are a proposal: no recommendation is shown and the review stays out of history.
 */
export const aiReading = z.object({
  model: z.string(), readAt: z.string(), confirmedAt: z.string().optional(), fileKind: z.enum(["pdf", "image"]),
  readable: z.enum(["CLEAR", "PARTLY", "UNREADABLE"]),
  fields: z.record(z.string(), readValue),
  couriers: z.array(z.object({ courier: z.string(), baseRM: z.number(), feesRM: z.number(), totalRM: z.number(), minDays: z.number(), maxDays: z.number(), restrictions: z.string().nullable(), quote: z.string() })),
  warnings: z.array(z.string()), flagged: z.array(z.string()),
});
export type AiReading = z.infer<typeof aiReading>;

/** The AI reading stored with a review, if it was read by AI. */
export function storedReading(clarification: unknown) {
  const ai = (clarification && typeof clarification === "object" ? (clarification as { ai?: unknown }).ai : undefined);
  const parsed = aiReading.safeParse(ai);
  return parsed.success ? parsed.data : null;
}

export function quotationReview(row: DocumentRow) {
  const parsed = quotationClarification.safeParse(row.clarification);
  const clarification = parsed.success ? parsed.data : {};
  const analysis = analyseQuotation(row.extractedText, { id: row.id, source: row.fileName, analysedAt: row.createdAt.toISOString() }, clarification);
  const ai = storedReading(row.clarification);
  return { fileName: row.fileName, text: row.extractedText, pageCount: row.pageCount, missing: analysis.missing, analysis, clarification, ai };
}

export async function findQuotationReview(id: string) {
  const organisation = await smeOrganisation();
  const row = await db.quotationReview.findFirst({ where: { id, organisationId: organisation.id } });
  return row ? quotationReview(row) : null;
}

export function demoQuotationText(scenario: "complete" | "incomplete" | "conflicting") {
  const restriction = scenario === "complete" ? " | Eligible for this shipment under the synthetic scenario; domestic general goods within the supplied limits." : "";
  return [
    "SYNTHETIC DATA. Reproducible PartyRock quotation fixture.",
    "Reference: LW-DEMO-2026-001", "Origin: Ipoh, Perak, Malaysia", "Destination: George Town, Penang, Malaysia",
    "Parcel: actual weight 2.0 kg; 30 x 20 x 15 cm",
    scenario === "incomplete" ? "Maximum shipping budget: Not provided" : "Maximum shipping budget: RM15.00",
    "Required delivery timeframe: Maximum 2 days after pickup", "Shipment type: Domestic parcel; no restricted goods",
    `GDEX (simulated) RM11.00 RM1.00 RM${scenario === "conflicting" ? "9.00" : "12.00"} 2 days${restriction}`,
    `Courier B (fictional) RM8.00 RM0.00 RM8.00 4 days${restriction}`,
    `Courier C (fictional) RM14.00 RM1.00 RM15.00 1 day${restriction}`,
  ].join("\n");
}

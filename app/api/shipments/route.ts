import { NextResponse } from "next/server";
import { db, ensureSeeded } from "@/lib/db";
import { demoQuotes } from "@/lib/mock-data";
import { analyseQuotes } from "@/lib/rules";
import { shipmentSchema } from "@/lib/validation";

export async function POST(request: Request) {
  await ensureSeeded();
  const parsed = shipmentSchema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: "Please correct the shipment details.", issues: parsed.error.flatten() }, { status: 400 });
  const input = parsed.data;
  const analysis = analyseQuotes(input, demoQuotes);
  const organisation = await db.organisation.findFirstOrThrow({ where: { type: "SME" } });
  const reference = `SHP-${Date.now().toString().slice(-8)}`;
  const shipment = await db.shipment.create({
    data: {
      reference, organisationId: organisation.id, origin: input.origin, destination: input.destination, weightKg: input.weightKg,
      lengthCm: input.lengthCm, widthCm: input.widthCm, heightCm: input.heightCm, budget: input.budget, deadlineDays: input.deadlineDays,
      serviceType: input.serviceType, source: input.source, status: "COMPARED", reviewReason: analysis.recommendation.status === "REQUIRES_REVIEW" ? analysis.recommendation.explanation : null,
      quotations: { create: analysis.quotes.map((q) => ({ courier: q.courier, baseCost: q.baseCost, fuelSurcharge: q.fuelSurcharge || 0, insurance: q.insurance || 0, quotedTotal: q.quotedTotal, calculatedTotal: q.calculatedTotal, minDays: q.minDays, maxDays: q.maxDays, restrictions: q.restrictions, eligible: q.eligible, risk: q.risk, reason: q.reason })) },
      recommendation: { create: { courier: analysis.recommendation.courier, savings: analysis.recommendation.savings, status: analysis.recommendation.status, explanation: analysis.recommendation.explanation } },
    }, include: { quotations: true, recommendation: true, bookings: true },
  });
  await db.auditEvent.create({ data: { action: "SHIPMENT_COMPARED", demoRole: "SME", entityType: "SHIPMENT", entityId: shipment.id, newState: JSON.stringify({ status: shipment.status, recommendation: shipment.recommendation?.courier }), outcome: "SUCCESS" } });
  return NextResponse.json(shipment, { status: 201 });
}

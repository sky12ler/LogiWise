import { NextResponse } from "next/server";
import { z } from "zod";
import { db, ensureSeeded } from "@/lib/db";

const schema = z.object({ shipmentId: z.string().min(1), courier: z.string().min(2), approved: z.literal(true) });

export async function POST(request: Request) {
  await ensureSeeded();
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: "Human approval is required before creating a booking request." }, { status: 400 });
  const shipment = await db.shipment.findUnique({ where: { id: parsed.data.shipmentId }, include: { quotations: true } });
  if (!shipment) return NextResponse.json({ error: "Shipment not found." }, { status: 404 });
  const quote = shipment.quotations.find((q) => q.courier === parsed.data.courier && q.eligible);
  if (!quote) return NextResponse.json({ error: "Only an eligible, verified quotation can be booked." }, { status: 400 });
  const booking = await db.bookingRequest.create({ data: { bookingNumber: `DEMO-BKG-${Date.now().toString().slice(-7)}`, shipmentId: shipment.id, courier: quote.courier, amount: quote.calculatedTotal, approved: true } });
  await db.$transaction([
    db.shipment.update({ where: { id: shipment.id }, data: { status: "BOOKING_REQUESTED" } }),
    db.approvalRecord.create({ data: { entityType: "BOOKING", entityId: booking.id, action: "CREATE_DEMO_BOOKING", approvedBy: "SME demo user", state: "APPROVED" } }),
    db.auditEvent.create({ data: { action: "DEMO_BOOKING_CREATED", demoRole: "SME", entityType: "BOOKING", entityId: booking.id, previousState: JSON.stringify({ shipmentStatus: shipment.status }), newState: JSON.stringify(booking), outcome: "SUCCESS" } }),
  ]);
  return NextResponse.json(booking, { status: 201 });
}

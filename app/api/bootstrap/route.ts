import { NextResponse } from "next/server";
import { db, ensureSeeded } from "@/lib/db";

export async function GET() {
  await ensureSeeded();
  const [organisations, shipments, incidents, bookings, audits, approvals] = await Promise.all([
    db.organisation.findMany(),
    db.shipment.findMany({ include: { quotations: true, recommendation: true, bookings: true }, orderBy: { createdAt: "desc" } }),
    db.incident.findMany({ include: { communications: true, actions: { orderBy: { createdAt: "desc" } }, assignments: true }, orderBy: [{ priority: "asc" }, { createdAt: "desc" }] }),
    db.bookingRequest.findMany({ orderBy: { createdAt: "desc" } }),
    db.auditEvent.findMany({ orderBy: { createdAt: "desc" }, take: 30 }),
    db.approvalRecord.findMany({ orderBy: { createdAt: "desc" }, take: 30 }),
  ]);
  return NextResponse.json({
    organisations, shipments, incidents, bookings, audits, approvals,
    integrations: {
      courierApi: "Demo data", incidentApi: "Demo data", ai: "Deterministic guidance",
      oms: "Not connected", trackingApi: "Not connected", tms: "Not connected",
      fleet: "Not connected", crm: "Not connected", gmail: "Not connected", whatsapp: "Not connected",
    },
  });
}

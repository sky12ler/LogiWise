import { NextResponse } from "next/server";
import { databaseUnavailable, db, ensureSeeded } from "@/lib/db";
import { listOrders } from "@/lib/sme-orders";
import { incidentAnalysis } from "@/lib/incident-analysis";
import { assistantProvider } from "@/lib/assistant-service";
import { evaluateIncident, persistEvaluation, slaRefreshDue } from "@/lib/recovery-evaluation";
import { slaBucket, slaMinutesRemaining } from "@/lib/sla";

/** Cases already re-evaluated for their current SLA band in this server process, so each band change costs one evaluation. */
const slaRefreshed = new Set<string>();

export async function GET(request: Request) {
  try {
    return await loadWorkspace(request);
  } catch (problem) {
    return databaseUnavailable("load workspace", problem);
  }
}

async function loadWorkspace(request: Request) {
  await ensureSeeded();
  const logisticsOnly = new URL(request.url).searchParams.get("role") === "logistics";
  const orders = logisticsOnly ? [] : await listOrders();
  const incidentQuery = () => db.incident.findMany({ where: logisticsOnly ? { organisation: { type: "LOGISTICS", name: "SwiftTrack Logistics" } } : undefined, include: { communications: true, evidences: true, actions: { orderBy: [{ createdAt: "desc" }, { id: "desc" }] }, assignments: true }, orderBy: [{ priority: "asc" }, { createdAt: "desc" }] });
  const now = new Date();
  const [organisations, shipments, loaded, bookings, audits, approvals] = await Promise.all([
    db.organisation.findMany(),
    logisticsOnly ? [] : db.shipment.findMany({ include: { quotations: true, recommendation: true, bookings: true }, orderBy: { createdAt: "desc" } }),
    incidentQuery(),
    logisticsOnly ? [] : db.bookingRequest.findMany({ orderBy: { createdAt: "desc" } }),
    db.auditEvent.findMany({ where: logisticsOnly ? { demoRole: "LOGISTICS" } : undefined, orderBy: { createdAt: "desc" }, take: 30 }),
    db.approvalRecord.findMany({ where: logisticsOnly ? { entityType: "INCIDENT" } : undefined, orderBy: { createdAt: "desc" }, take: 30 }),
  ]);
  // A stored priority was computed in an earlier SLA band (for example before the deadline passed): re-evaluate it once per band.
  const due = loaded.filter((incident) => slaRefreshDue(incident, now) && !slaRefreshed.has(`${incident.id}:${incident.updatedAt.getTime()}:${slaBucket(slaMinutesRemaining(incident, now))}`));
  let refreshed = false;
  for (const incident of due) {
    slaRefreshed.add(`${incident.id}:${incident.updatedAt.getTime()}:${slaBucket(slaMinutesRemaining(incident, now))}`);
    refreshed = await db.$transaction(async (tx) => persistEvaluation(tx, incident, await evaluateIncident(tx, incident, { now }))) || refreshed;
  }
  const incidents = refreshed ? await incidentQuery() : loaded;
  return NextResponse.json({
    organisations, shipments, incidents: incidents.map((incident) => ({ ...incident, analysis: incidentAnalysis(incident, now) })), bookings, audits, approvals,
    orderSummary: {
      total: orders.length,
      ready: orders.filter((order) => order.readiness === "READY_FOR_DISPATCH_REVIEW").length,
      attention: orders.filter((order) => order.readiness === "ATTENTION_REQUIRED").length,
      review: orders.filter((order) => order.readiness === "REQUIRES_REVIEW").length,
      bookings: orders.filter((order) => order.bookingReference && ["BOOKED", "HANDED_OVER", "DISPATCHED"].includes(order.bookingState)).length,
    },
    integrations: {
      courierApi: "Demo data", incidentApi: "Demo data", ai: assistantProvider() === "amazon-bedrock" ? "Amazon Bedrock chat · deterministic verification" : "Deterministic guidance",
      orderApi: "Demo data", oms: "Not connected", trackingApi: "Demo data", tms: "Demo adapter",
      fleet: "Demo data", crm: "Not connected", gmail: "Not connected", whatsapp: "Not connected",
    },
  });
}

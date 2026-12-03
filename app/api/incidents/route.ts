import { NextResponse } from "next/server";
import { db, ensureSeeded } from "@/lib/db";
import { prioritiseIncident } from "@/lib/rules";
import { incidentSchema } from "@/lib/validation";
import { buildResolutionPlan } from "@/lib/resolution-plan";

export async function POST(request: Request) {
  await ensureSeeded();
  const payload = await request.json();
  const items = Array.isArray(payload) ? payload : [payload];
  const organisation = await db.organisation.findFirstOrThrow({ where: { type: "LOGISTICS" } });
  const result = { imported: 0, skipped: 0, duplicate: 0, invalid: 0, incidents: [] as unknown[] };
  for (const item of items) {
    const parsed = incidentSchema.safeParse(item);
    if (!parsed.success) { result.invalid++; continue; }
    if (await db.incident.findFirst({ where: { trackingId: parsed.data.trackingId, status: { not: "RESOLVED" } } })) { result.duplicate++; continue; }
    const analysis = prioritiseIncident(parsed.data);
    const plan = buildResolutionPlan({ ...parsed.data, requiresReview: analysis.requiresReview, reviewReason: null });
    if (plan.checks.length) {
      analysis.priority = "REQUIRES_REVIEW";
      analysis.priorityReason = plan.checks.join(" ");
      analysis.requiresReview = true;
      analysis.nextAction = "Review case information";
    }
    const incident = await db.incident.create({ data: { incidentNumber: `INC-${Date.now().toString().slice(-6)}-${result.imported + 1}`, organisationId: organisation.id, ...parsed.data, ...analysis, reviewReason: plan.checks.length ? plan.checks.join(" ") : null, communications: { create: { recipient: "customer@example.com", channel: "EMAIL", message: `Dear customer, we are reviewing the ${parsed.data.category.toLowerCase()} affecting shipment ${parsed.data.trackingId}. We will send a verified update after our operations team completes its review.` } } }, include: { communications: true, actions: true, assignments: true } });
    await db.auditEvent.create({ data: { action: "INCIDENT_CREATED", demoRole: "LOGISTICS", entityType: "INCIDENT", entityId: incident.id, newState: JSON.stringify({ priority: incident.priority, status: incident.status }), outcome: "SUCCESS" } });
    result.imported++; result.incidents.push(incident);
  }
  result.skipped = result.duplicate + result.invalid;
  return NextResponse.json(result, { status: result.imported ? 201 : 400 });
}

import { randomUUID } from "node:crypto";
import { db, ensureSeeded } from "@/lib/db";
import { prioritiseIncident } from "@/lib/rules";
import { incidentSchema } from "@/lib/validation";
import { buildResolutionPlan } from "@/lib/resolution-plan";
import { breakdownVehicle, ensureDemoFleet } from "@/lib/demo-fleet";

const demoIncidents = [
  { incidentNumber: "ST-INC-BRK-07", trackingId: "ST-BRK-0701", category: "Vehicle breakdown", description: "Demo van ST-VAN-07 is out of service. Its active load needs dispatcher review.", shipmentStatus: "Held", customerImpact: "Two shipments on the affected route", affectedVehicleId: breakdownVehicle, slaHours: 4 },
  { incidentNumber: "ST-INC-ADR-51", trackingId: "ST-ADR-0510", category: "Wrong address", description: "Customer reported a different delivery postcode. Verify the corrected address with the recipient.", shipmentStatus: "Pending", slaHours: 15 },
  { incidentNumber: "ST-INC-RED-09", trackingId: "ST-RED-0900", category: "Failed delivery", description: "Recipient was unavailable during the documented delivery attempt.", shipmentStatus: "Returned to hub" },
];
function classify(description: string) {
  const conditions = [
    [/vehicle breakdown|van broke down/i, "Vehicle breakdown"],
    [/driver unavailable/i, "Driver unavailable"],
    [/parcel damaged|crushed|broken item/i, "Damaged item"],
    [/missing parcel|parcel missing|lost parcel/i, "Missing parcel"],
    [/wrong address|incorrect postcode/i, "Wrong address"],
    [/failed delivery|recipient unavailable/i, "Failed delivery"],
    [/\bdelayed\b|\bdelay\b/i, "Delay"],
  ] as const;
  const matches = conditions.filter(([pattern]) => pattern.test(description));
  return matches.length === 1 ? matches[0][1] : "Other";
}

export async function POST(request: Request) {
  const payload = await request.json().catch(() => null);
  if (!payload || typeof payload !== "object") return Response.json({ error: "Provide incident records." }, { status: 400 });
  const sync = payload.source === "DEMO_API";
  const preview = payload.preview === true;
  const items: unknown[] = sync ? demoIncidents : Array.isArray(payload.rows) ? payload.rows : Array.isArray(payload) ? payload : [payload];
  if (!items.length || items.length > 100) return Response.json({ error: "Provide between 1 and 100 incidents." }, { status: 400 });
  await ensureSeeded();
  const organisation = await db.organisation.findFirstOrThrow({ where: { type: "LOGISTICS", name: "SwiftTrack Logistics" } });
  if (sync || items.some((item) => item && typeof item === "object" && "affectedVehicleId" in item && item.affectedVehicleId)) await ensureDemoFleet();
  const result = await db.$transaction(async (tx) => {
    const summary = { imported: 0, skipped: 0, duplicate: 0, invalid: 0, incidents: [] as { id: string }[], rows: [] as { row: number; status: string; note: string }[] };
    const seen = new Set<string>();
    for (const [index, item] of items.entries()) {
      const parsed = incidentSchema.safeParse(item);
      if (!parsed.success) {
        summary.invalid++;
        summary.rows.push({ row: index + 1, status: "INVALID", note: parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join(" · ") });
        continue;
      }
      const { incidentNumber, affectedVehicleId, evidenceNote, ...fields } = parsed.data;
      const trackingId = fields.trackingId.toUpperCase();
      const number = incidentNumber?.toUpperCase() || `INC-${randomUUID().slice(0, 8).toUpperCase()}`;
      const existing = await tx.incident.findFirst({
        where: { organisationId: organisation.id, OR: [{ incidentNumber: number }, { trackingId, status: { not: "RESOLVED" } }] },
        select: { id: true },
      });
      if (existing || seen.has(trackingId) || seen.has(number)) {
        summary.duplicate++; summary.rows.push({ row: index + 1, status: "DUPLICATE", note: trackingId }); continue;
      }
      if (affectedVehicleId && !await tx.demoVehicle.findFirst({ where: { id: affectedVehicleId, organisationId: organisation.id }, select: { id: true } })) {
        summary.invalid++; summary.rows.push({ row: index + 1, status: "INVALID", note: "Unknown SwiftTrack demo vehicle." }); continue;
      }
      seen.add(trackingId); seen.add(number);
      const category = fields.category.toLowerCase() === "other" ? classify(fields.description) : fields.category;
      const incidentInput = { ...fields, trackingId, category };
      const analysis = prioritiseIncident(incidentInput);
      const plan = buildResolutionPlan({ ...incidentInput, requiresReview: analysis.requiresReview, reviewReason: null });
      if (plan.checks.length) {
        analysis.priority = "REQUIRES_REVIEW";
        analysis.priorityReason = plan.checks.join(" ");
        analysis.requiresReview = true;
        analysis.nextAction = "Review case information";
      }
      if (!preview) {
        const incident = await tx.incident.create({
          data: {
            incidentNumber: number, organisationId: organisation.id, ...incidentInput, ...analysis,
            affectedVehicleId: affectedVehicleId || null, reviewReason: plan.checks.join(" ") || null,
            ...(evidenceNote ? { evidences: { create: { fileName: "Operator note", mimeType: "text/plain", note: evidenceNote } } } : {}),
            communications: { create: { recipient: "customer@example.com", channel: "EMAIL", message: `Dear customer, we are reviewing the reported exception affecting shipment ${trackingId}. We will share a verified update when available.` } },
          },
        });
        await tx.auditEvent.create({ data: { action: "INCIDENT_CREATED", demoRole: "LOGISTICS", entityType: "INCIDENT", entityId: incident.id, newState: JSON.stringify({ source: sync ? "DEMO_API" : items.length > 1 ? "CSV" : "MANUAL", priority: incident.priority, path: plan.title }), outcome: "SUCCESS" } });
        summary.imported++; summary.incidents.push({ id: incident.id });
      }
      summary.rows.push({ row: index + 1, status: preview ? "READY_TO_IMPORT" : "IMPORTED", note: `${trackingId} · ${analysis.priority}` });
    }
    summary.skipped = summary.invalid + summary.duplicate;
    return summary;
  }, { timeout: 15_000 });
  return Response.json(result, { status: result.imported ? 201 : 200 });
}

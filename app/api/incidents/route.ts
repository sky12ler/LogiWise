import { randomUUID } from "node:crypto";
import { db, ensureSeeded } from "@/lib/db";
import { incidentSchema } from "@/lib/validation";
import { breakdownVehicle, ensureDemoFleet } from "@/lib/demo-fleet";
import { customerReply } from "@/lib/recovery-evidence";
import { assessIncidentIntake, incidentAnalysis } from "@/lib/incident-analysis";
import { parseIncidentDocument, referenceIncidentRows } from "@/lib/incident-document";
import { extractPdf } from "@/lib/document-extraction";

const demoIncidents = [
  { incidentNumber: "ST-INC-BRK-07", trackingId: "ST-BRK-0701", category: "Vehicle breakdown", description: "Demo van ST-VAN-07 is out of service. Its active load needs dispatcher review.", shipmentStatus: "Held", customerImpact: "Two shipments on the affected route", affectedVehicleId: breakdownVehicle, slaHours: 4 },
  { incidentNumber: "ST-INC-ADR-51", trackingId: "ST-ADR-0510", category: "Wrong address", description: "Customer reported a different delivery postcode. Verify the corrected address with the recipient.", shipmentStatus: "Pending", slaHours: 15 },
  { incidentNumber: "ST-INC-RED-09", trackingId: "ST-RED-0900", category: "Failed delivery", description: "Recipient was unavailable during the documented delivery attempt.", shipmentStatus: "Returned to hub" },
];
const playbookSamples = [
  { incidentNumber: "ST-SAMPLE-DELAY", trackingId: "ST-DELAY-311", category: "Delay", description: "The synthetic tracking source records a road closure delaying the assigned route.", shipmentStatus: "Held at hub", slaHours: 5 },
  { incidentNumber: "ST-SAMPLE-TRACE", trackingId: "ST-MISS-311", category: "Missing parcel", description: "The destination scan has not been recorded. The parcel location remains unknown.", shipmentStatus: "In transit" },
  { incidentNumber: "ST-SAMPLE-DAMAGE", trackingId: "ST-DMG-311", category: "Damaged item", description: "Recipient reported a crushed carton. Request photos before claims evaluation.", shipmentStatus: "Held for inspection" },
  { incidentNumber: "ST-SAMPLE-CAPACITY", trackingId: "ST-BRK-9901", category: "Vehicle breakdown", description: "A 170 kg payload needs a replacement vehicle. The demo fleet has no candidate with enough space.", shipmentStatus: "Held", affectedVehicleId: "ST-VAN-99", slaHours: 3 },
  { incidentNumber: "ST-SAMPLE-DRIVER", trackingId: "ST-DRIVER-311", category: "Driver unavailable", description: "A demo assignment is held because its original driver is unavailable. Review the replacement capacity.", shipmentStatus: "Held for dispatch", slaHours: 6 },
  { incidentNumber: "ST-SAMPLE-RETURN", trackingId: "ST-RTN-311", category: "Delivery refused", description: "Recipient refused the delivery. The demo merchant instruction allows a return.", shipmentStatus: "Held for return" },
  { incidentNumber: "ST-SAMPLE-REVIEW", trackingId: "ST-UNK-311", category: "Other", description: "The submitted notes do not establish what happened. Request the original dispatch record.", shipmentStatus: "Unknown" },
];
const damageSample = { incidentNumber: "ST-SAMPLE-REPORTED-DAMAGE", category: "Damaged item", description: "Item inside parcel broken." };
const operationsSamples = [
  { incidentNumber: "ST-OPS-HUB-01", trackingId: "ST-OPS-HUB-01", category: "Hub congestion", description: "Verified Subang intake backlog and reserve lane require supervisor review.", shipmentStatus: "Held for sort" },
  { incidentNumber: "ST-OPS-CAP-01", trackingId: "ST-OPS-CAP-01", category: "Capacity shortage", description: "Two domestic parcels are held after the assigned van became unavailable.", shipmentStatus: "Held for dispatcher review", affectedVehicleId: "ST-VAN-03" },
  { incidentNumber: "ST-OPS-SLA-01", trackingId: "ST-OPS-SLA-01", category: "SLA escalation", description: "Documented priority service commitment requires service-owner review.", shipmentStatus: "Held pending source review", slaHours: 3 },
  { incidentNumber: "ST-OPS-ATTEMPTS-01", trackingId: "ST-RED-EXHAUSTED", category: "Failed delivery", description: "The confirmed retry limit has been reached; parcel remains at the depot.", shipmentStatus: "Attempts exhausted" },
  { incidentNumber: "ST-OPS-STALE-01", trackingId: "ST-OPS-STALE-01", category: "Delay", description: "Dispatch reported a delay and the location snapshot is stale.", shipmentStatus: "Held at hub", slaHours: 6 },
];
function classify(description: string) {
  const conditions = [
    [/hub congestion|sorting backlog/i, "Hub congestion"],
    [/capacity shortage/i, "Capacity shortage"],
    [/sla escalation/i, "SLA escalation"],
    [/vehicle breakdown|van broke down/i, "Vehicle breakdown"],
    [/driver unavailable/i, "Driver unavailable"],
    [/parcel damaged|crushed|broken item|item inside parcel broken/i, "Damaged item"],
    [/missing parcel|parcel missing|lost parcel/i, "Missing parcel"],
    [/wrong address|incorrect postcode/i, "Wrong address"],
    [/failed delivery|recipient unavailable/i, "Failed delivery"],
    [/delivery refused|returned parcel|parcel return/i, "Delivery refused"],
    [/\bdelayed\b|\bdelay\b/i, "Delay"],
  ] as const;
  const matches = conditions.filter(([pattern]) => pattern.test(description));
  return matches.length === 1 ? matches[0][1] : "Other";
}

export async function POST(request: Request) {
  const multipart = request.headers.get("content-type")?.startsWith("multipart/form-data");
  const form = multipart ? await request.formData().catch(() => null) : null;
  const document = multipart ? await extractPdf(form?.get("file") ?? null) : null;
  if (document && "error" in document) return Response.json({ error: document.error }, { status: 400 });
  const payload = document ? { rows: parseIncidentDocument(document.text), source: "BATCH_PDF", preview: form?.get("preview") === "true" }
    : await request.json().catch(() => null);
  if (!payload || typeof payload !== "object") return Response.json({ error: "Provide incident records." }, { status: 400 });
  const sync = ["DEMO_API", "PLAYBOOK_DEMO", "SAMPLE", "REFERENCE_DEMO", "DAMAGE_DEMO", "OPS_DEMO", "EVENT_DEMO"].includes(payload.source);
  const preview = payload.preview === true;
  const candidates: unknown[] = payload.source === "OPS_DEMO" ? operationsSamples : payload.source === "EVENT_DEMO" ? operationsSamples.slice(0, 1)
    : payload.source === "REFERENCE_DEMO" ? referenceIncidentRows : payload.source === "DAMAGE_DEMO" ? [damageSample]
    : payload.source === "SAMPLE" ? playbookSamples.slice(0, 1)
    : payload.source === "PLAYBOOK_DEMO" ? [...playbookSamples, ...demoIncidents]
      : sync ? demoIncidents : Array.isArray(payload.rows) ? payload.rows : Array.isArray(payload) ? payload : [payload];
  if (payload.example !== undefined && (!sync || typeof payload.example !== "string" || payload.example.length > 80)) {
    return Response.json({ error: "Choose an example from a demo source." }, { status: 400 });
  }
  const items = payload.example ? candidates.filter((item) => item && typeof item === "object" && "incidentNumber" in item && item.incidentNumber === payload.example) : candidates;
  if (payload.example && !items.length) return Response.json({ error: "This demo incident is unavailable." }, { status: 404 });
  if (!items.length || items.length > 100) return Response.json({ error: document ? "No supported incident sections were found. Use a text PDF with incident headings and labelled details, or import CSV." : "Provide between 1 and 100 incidents." }, { status: 400 });
  await ensureSeeded();
  const organisation = await db.organisation.findFirstOrThrow({ where: { type: "LOGISTICS", name: "SwiftTrack Logistics" } });
  if (sync || items.some((item) => item && typeof item === "object" && "affectedVehicleId" in item && item.affectedVehicleId)) await ensureDemoFleet();
  const result = await db.$transaction(async (tx) => {
    const summary = { imported: 0, skipped: 0, duplicate: 0, invalid: 0, incidents: [] as { id: string }[], rows: [] as { row: number; status: string; note: string; incidentNumber?: string; priority?: string }[] };
    const seen = new Set<string>();
    for (const [index, item] of items.entries()) {
      const parsed = incidentSchema.safeParse(item);
      if (!parsed.success) {
        summary.invalid++;
        summary.rows.push({ row: index + 1, status: "INVALID", note: parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join(" · ") });
        continue;
      }
      const { incidentNumber, affectedVehicleId, evidenceNote, ...fields } = parsed.data;
      const trackingId = fields.trackingId.length >= 3 ? fields.trackingId.toUpperCase() : "";
      const number = incidentNumber?.toUpperCase() || `INC-${randomUUID().slice(0, 8).toUpperCase()}`;
      if (Array.isArray(payload.rows) && !trackingId && !incidentNumber) {
        summary.invalid++; summary.rows.push({ row: index + 1, status: "INVALID", note: "No incident or tracking reference could be identified." }); continue;
      }
      const existing = await tx.incident.findFirst({
        where: { organisationId: organisation.id, OR: [{ incidentNumber: number }, ...(trackingId ? [{ trackingId, status: { not: "RESOLVED" } }] : [])] },
        select: { id: true },
      });
      if (existing || trackingId && seen.has(trackingId) || seen.has(number)) {
        if (sync && existing && !preview) summary.incidents.push(existing);
        summary.duplicate++; summary.rows.push({ row: index + 1, status: "DUPLICATE", incidentNumber: number, note: trackingId || number }); continue;
      }
      if (affectedVehicleId && !await tx.demoVehicle.findFirst({ where: { id: affectedVehicleId, organisationId: organisation.id }, select: { id: true } })) {
        summary.invalid++; summary.rows.push({ row: index + 1, status: "INVALID", note: "Unknown SwiftTrack demo vehicle." }); continue;
      }
      if (trackingId) seen.add(trackingId);
      seen.add(number);
      const category = fields.category.toLowerCase() === "other" ? classify(fields.description) : fields.category;
      const sourceReference = (document || payload.source === "REFERENCE_DEMO") && incidentNumber ? number : null;
      const reportedAtText = document && item && typeof item === "object" && "reportedAtText" in item && typeof item.reportedAtText === "string" ? item.reportedAtText.slice(0, 100) : null;
      const incidentInput = { ...fields, trackingId, category, sourceReference };
      const analysis = assessIncidentIntake(incidentInput);
      if (!preview) {
        const incident = await tx.incident.create({
          data: {
            incidentNumber: number, organisationId: organisation.id, ...incidentInput, ...analysis,
            affectedVehicleId: affectedVehicleId || null, intakeSource: document?.fileName || (sync ? "Synthetic demo" : Array.isArray(payload.rows) ? "CSV import" : "Manual entry"), reportedAtText,
            ...(evidenceNote ? { evidences: { create: { fileName: "Operator note", mimeType: "text/plain", note: evidenceNote } } } : {}),
            communications: { create: { recipient: "customer@example.com", channel: "EMAIL", message: customerReply(category, trackingId || number, { shipmentStatus: fields.shipmentStatus, trackingSupplied: Boolean(trackingId) }) } },
          },
        });
        await tx.auditEvent.create({ data: { action: "INCIDENT_CREATED", demoRole: "LOGISTICS", entityType: "INCIDENT", entityId: incident.id, newState: JSON.stringify(incidentAnalysis({ ...incident, actions: [], evidences: evidenceNote ? [evidenceNote] : [] })), outcome: "SUCCESS" } });
        summary.imported++; summary.incidents.push({ id: incident.id });
      }
      summary.rows.push({ row: index + 1, status: preview ? "READY_TO_IMPORT" : "IMPORTED", incidentNumber: number, priority: analysis.priority, note: `${number} · ${analysis.priority}` });
    }
    summary.skipped = summary.invalid + summary.duplicate;
    return summary;
  }, { timeout: 15_000 });
  return Response.json(result, { status: result.imported ? 201 : 200 });
}

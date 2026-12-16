import { randomUUID } from "node:crypto";
import type { Prisma } from "@logiwise/prisma";
import { incidentSchema } from "./validation";
import { customerReply } from "./recovery-evidence";
import { assessIncidentIntake, incidentAnalysis } from "./incident-analysis";
import { classifyReportedCategory } from "./incident-taxonomy";
import { evaluateIncident, persistEvaluation } from "./recovery-evaluation";

export type IntakeOptions = {
  /** A demo source: rows are synthetic fixtures. */
  sync: boolean;
  preview: boolean;
  /** Rows came from a CSV or PDF table rather than a single form. */
  rowsImport: boolean;
  /** REFERENCE_DEMO keeps the supplied incident number as the source reference. */
  referenceSource: boolean;
  document: { fileName: string } | null;
};

export type IntakeSummary = {
  imported: number; skipped: number; duplicate: number; invalid: number; incidents: { id: string }[];
  rows: { row: number; status: string; note: string; incidentNumber?: string; priority?: string }[];
};

/** Validates and saves incident rows inside the caller's transaction (also used by the demo reset). */
export async function importIncidents(tx: Prisma.TransactionClient, organisationId: string, items: unknown[], options: IntakeOptions): Promise<IntakeSummary> {
  const { sync, preview, rowsImport, referenceSource, document } = options;
  const summary: IntakeSummary = { imported: 0, skipped: 0, duplicate: 0, invalid: 0, incidents: [], rows: [] };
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
    if (rowsImport && !trackingId && !incidentNumber) {
      summary.invalid++; summary.rows.push({ row: index + 1, status: "INVALID", note: "No incident or tracking reference could be identified." }); continue;
    }
    const existing = await tx.incident.findFirst({
      where: { organisationId, OR: [{ incidentNumber: number }, ...(trackingId ? [{ trackingId, status: { not: "RESOLVED" } }] : [])] },
      select: { id: true },
    });
    if (existing || trackingId && seen.has(trackingId) || seen.has(number)) {
      if (sync && existing && !preview) summary.incidents.push(existing);
      summary.duplicate++; summary.rows.push({ row: index + 1, status: "DUPLICATE", incidentNumber: number, note: trackingId || number }); continue;
    }
    if (affectedVehicleId && !await tx.demoVehicle.findFirst({ where: { id: affectedVehicleId, organisationId }, select: { id: true } })) {
      summary.invalid++; summary.rows.push({ row: index + 1, status: "INVALID", note: "Unknown SwiftTrack demo vehicle." }); continue;
    }
    if (trackingId) seen.add(trackingId);
    seen.add(number);
    const category = fields.category.toLowerCase() === "other" ? classifyReportedCategory(fields.description) : fields.category;
    const sourceReference = (document || referenceSource) && incidentNumber ? number : null;
    const reportedAtText = document && item && typeof item === "object" && "reportedAtText" in item && typeof item.reportedAtText === "string" ? item.reportedAtText.slice(0, 100) : null;
    const incidentInput = { ...fields, trackingId, category, sourceReference };
    const analysis = assessIncidentIntake(incidentInput);
    if (!preview) {
      const incident = await tx.incident.create({
        data: {
          incidentNumber: number, organisationId, ...incidentInput, ...analysis,
          affectedVehicleId: affectedVehicleId || null, intakeSource: document?.fileName || (sync ? "Synthetic demo" : rowsImport ? "CSV import" : "Manual entry"), reportedAtText,
          ...(evidenceNote ? { evidences: { create: { fileName: "Operator note", mimeType: "text/plain", note: evidenceNote } } } : {}),
          communications: { create: { recipient: "customer@example.com", channel: "EMAIL", message: customerReply(category, trackingId || number, { shipmentStatus: fields.shipmentStatus, trackingSupplied: Boolean(trackingId) }) } },
        },
        include: { actions: true, evidences: true, communications: true },
      });
      // Store the classification, matrix condition and feasibility state chosen from the evidence at intake.
      await persistEvaluation(tx, incident, await evaluateIncident(tx, incident));
      await tx.auditEvent.create({ data: { action: "INCIDENT_CREATED", demoRole: "LOGISTICS", entityType: "INCIDENT", entityId: incident.id, newState: JSON.stringify(incidentAnalysis({ ...incident, actions: [], evidences: evidenceNote ? [evidenceNote] : [] })), outcome: "SUCCESS" } });
      summary.imported++; summary.incidents.push({ id: incident.id });
    }
    summary.rows.push({ row: index + 1, status: preview ? "READY_TO_IMPORT" : "IMPORTED", incidentNumber: number, priority: analysis.priority, note: `${number} · ${analysis.priority}` });
  }
  summary.skipped = summary.invalid + summary.duplicate;
  return summary;
}

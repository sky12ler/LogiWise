import { db } from "@/lib/db";
import { ensureDemoFleet } from "@/lib/demo-fleet";
import { auditEntry, auditSummary, type AuditEntry } from "@/lib/audit-report";
import { evaluateIncident } from "@/lib/recovery-evaluation";

/**
 * Audit report: every incident whose recovery plan was approved, its progress and next step, and closed cases.
 * Read-only: open cases are re-evaluated against the fleet, but nothing is persisted here.
 */
export async function GET() {
  const organisationId = await ensureDemoFleet();
  const incidents = await db.incident.findMany({
    where: { organisationId, recoveryPlans: { some: { approvedAt: { not: null } } } },
    include: {
      actions: { orderBy: [{ createdAt: "desc" }, { id: "desc" }] },
      communications: true,
      evidences: { select: { id: true } },
      recoveryPlans: { orderBy: { version: "desc" } },
    },
    orderBy: { updatedAt: "desc" },
  });
  const entries: AuditEntry[] = [];
  for (const incident of incidents) {
    const evaluation = incident.status === "RESOLVED" ? null : await evaluateIncident(db, incident);
    const entry = auditEntry(incident, evaluation);
    if (entry) entries.push(entry);
  }
  return Response.json({ generatedAt: new Date().toISOString(), summary: auditSummary(entries), entries });
}

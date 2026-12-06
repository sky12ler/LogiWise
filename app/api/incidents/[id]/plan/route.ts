import { db } from "@/lib/db";
import { ensureDemoFleet } from "@/lib/demo-fleet";
import { detailedRecovery } from "@/lib/detailed-recovery";
import { evaluateIncident, persistEvaluation } from "@/lib/recovery-evaluation";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const organisationId = await ensureDemoFleet();
  const incident = await db.incident.findFirst({
    where: { id, organisationId },
    include: { actions: { orderBy: [{ createdAt: "desc" }, { id: "desc" }] }, communications: true, evidences: { select: { id: true } } },
  });
  if (!incident) return Response.json({ error: "Incident not found." }, { status: 404 });
  // Feasibility is recomputed on every read. The stored condition and state are refreshed when they change,
  // so the queue shows the same plan the detail view proposes.
  const evaluation = await evaluateIncident(db, incident);
  const changed = await persistEvaluation(db, incident, evaluation);
  return Response.json({ ...detailedRecovery(incident, evaluation), changed });
}

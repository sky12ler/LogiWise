import { db, databaseUnavailable } from "@/lib/db";
import { ensureDemoFleet } from "@/lib/demo-fleet";
import { detailedRecovery } from "@/lib/detailed-recovery";
import { evaluateIncident, persistEvaluation } from "@/lib/recovery-evaluation";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // A stale generated Prisma client (schema changed but `prisma generate` did not run, e.g. because a dev server
  // held the engine file) has no recoveryPlan delegate. Report it precisely instead of failing every evaluation.
  if (!("recoveryPlan" in db) || !db.recoveryPlan) {
    console.error("LogiWise plan evaluation unavailable", { reason: "PRISMA_CLIENT_OUTDATED" });
    return Response.json({ error: "Operational evidence is unavailable: the database client is out of date. Run `npm run db:generate` and `npm run db:push`, then restart the server.", code: "CLIENT_OUTDATED" }, { status: 503 });
  }
  try {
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
  } catch (problem) {
    return databaseUnavailable("incident recovery plan", problem);
  }
}

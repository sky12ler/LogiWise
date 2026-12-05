import { db } from "@/lib/db";
import { ensureDemoFleet, fleetContext } from "@/lib/demo-fleet";
import { detailedRecovery } from "@/lib/detailed-recovery";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const organisationId = await ensureDemoFleet();
  const incident = await db.incident.findFirst({
    where: { id, organisationId },
    include: { actions: { orderBy: [{ createdAt: "desc" }, { id: "desc" }] }, communications: true, evidences: { select: { id: true } } },
  });
  if (!incident) return Response.json({ error: "Incident not found." }, { status: 404 });
  return Response.json(detailedRecovery(incident, await fleetContext(db, incident)));
}

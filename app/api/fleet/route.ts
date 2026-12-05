import { db } from "@/lib/db";
import { breakdownVehicle, ensureDemoFleet, fleetContext } from "@/lib/demo-fleet";

export async function GET(request: Request) {
  const organisationId = await ensureDemoFleet();
  const id = new URL(request.url).searchParams.get("case");
  const incident = id ? await db.incident.findFirst({ where: { id, organisationId } }) : null;
  if (id && !incident) return Response.json({ error: "Incident not found." }, { status: 404 });
  return Response.json(await fleetContext(db, incident ?? { organisationId, trackingId: "", category: "Vehicle breakdown", affectedVehicleId: breakdownVehicle, recoveryShipmentIds: null }));
}

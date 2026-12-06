import { z } from "zod";
import { db } from "@/lib/db";
import { breakdownVehicle, ensureDemoFleet, fleetContext, setDemoDriverAvailability } from "@/lib/demo-fleet";

export async function GET(request: Request) {
  const organisationId = await ensureDemoFleet();
  const id = new URL(request.url).searchParams.get("case");
  const incident = id ? await db.incident.findFirst({ where: { id, organisationId } }) : null;
  if (id && !incident) return Response.json({ error: "Incident not found." }, { status: 404 });
  return Response.json(await fleetContext(db, incident ?? { organisationId, trackingId: "", category: "Vehicle breakdown", affectedVehicleId: breakdownVehicle, recoveryShipmentIds: null }));
}

const availabilitySchema = z.object({ action: z.literal("SET_DRIVER_AVAILABILITY"), driverId: z.string().trim().min(2).max(40), available: z.boolean() });

/** Demo control: change a synthetic driver's availability to exercise revalidation after approval. */
export async function POST(request: Request) {
  const parsed = availabilitySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Choose a demo driver and availability." }, { status: 400 });
  const organisationId = await ensureDemoFleet();
  const driver = await setDemoDriverAvailability(organisationId, parsed.data.driverId, parsed.data.available);
  if (!driver) return Response.json({ error: "Demo driver not found." }, { status: 404 });
  await db.auditEvent.create({ data: { action: "DEMO_DRIVER_AVAILABILITY", demoRole: "LOGISTICS", entityType: "DEMO_DRIVER", entityId: driver.id, outcome: "SIMULATED_SUCCESS", newState: JSON.stringify({ available: driver.available }) } });
  return Response.json({ id: driver.id, available: driver.available });
}

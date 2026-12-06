import type { Prisma } from "@logiwise/prisma";
import { db, ensureSeeded } from "./db";
import { documentedCapabilities } from "./recovery-evidence";
import { fleetOperationalSource, routeSpecifications } from "./operational-sources";

export const breakdownVehicle = "ST-VAN-07";
const vehicles = [
  { id: breakdownVehicle, registration: "DEMO V07", capacityKg: 120, available: false },
  { id: "ST-VAN-12", registration: "DEMO V12", capacityKg: 100, available: true },
  { id: "ST-VAN-15", registration: "DEMO V15", capacityKg: 20, available: true },
  { id: "ST-VAN-99", registration: "DEMO V99", capacityKg: 200, available: false },
  { id: "ST-VAN-03", registration: "DEMO V03", capacityKg: 130, available: false },
];
const drivers = [
  { id: "ST-DR-12", name: "Demo Farah", zone: "Klang Valley", vehicleId: "ST-VAN-12", available: true },
  { id: "ST-DR-15", name: "Demo Hakim", zone: "Klang Valley", vehicleId: "ST-VAN-15", available: true },
  { id: "ST-DR-18", name: "Demo Daniel", zone: "Southern", vehicleId: "ST-VAN-12", available: false },
  { id: "ST-DR-21", name: "Demo Suraya", zone: "Klang Valley", vehicleId: "ST-VAN-15", available: false },
];
const routes = [
  { id: "ST-RTE-10", name: "Shah Alam → Petaling Jaya", zone: "Klang Valley", etaHours: 6, available: true },
  { id: "ST-RTE-11", name: "Subang hub → Petaling Jaya", zone: "Klang Valley", etaHours: 4, available: true },
  { id: "ST-RTE-12", name: "Johor Bahru local", zone: "Southern", etaHours: 3, available: true },
  { id: "ST-RTE-13", name: "Restricted metro route", zone: "Klang Valley", etaHours: 8, available: true },
];

export async function ensureDemoFleet() {
  await ensureSeeded();
  const org = await db.organisation.findFirstOrThrow({ where: { name: "SwiftTrack Logistics", type: "LOGISTICS" } });
  if (await db.logisticsShipment.findUnique({ where: { id: "ST-DEMO-S7" }, select: { id: true } })
    && await db.logisticsShipment.findUnique({ where: { id: "ST-DEMO-S10" }, select: { id: true } })) return org.id;
  await db.$transaction(async (tx) => {
    for (const vehicle of vehicles) await tx.demoVehicle.upsert({ where: { id: vehicle.id }, update: {}, create: { ...vehicle, organisationId: org.id } });
    for (const driver of drivers) await tx.demoDriver.upsert({ where: { id: driver.id }, update: {}, create: { ...driver, organisationId: org.id } });
    for (const route of routes) await tx.demoRoute.upsert({ where: { id: route.id }, update: {}, create: { ...route, organisationId: org.id } });
    const shipments = [
      { id: "ST-DEMO-S1", trackingId: "ST-BRK-0701", weightKg: 18, vehicleId: breakdownVehicle, routeId: "ST-RTE-10" },
      { id: "ST-DEMO-S2", trackingId: "ST-BRK-0702", weightKg: 14, vehicleId: breakdownVehicle, routeId: "ST-RTE-10" },
      { id: "ST-DEMO-S3", trackingId: "ST-MY-884103", weightKg: 8, vehicleId: "ST-VAN-12", driverId: "ST-DR-12", routeId: "ST-RTE-10" },
      { id: "ST-DEMO-S4", trackingId: "ST-ADR-0510", weightKg: 3, vehicleId: "ST-VAN-12", driverId: "ST-DR-12", routeId: "ST-RTE-10" },
      { id: "ST-DEMO-S5", trackingId: "ST-DELAY-311", weightKg: 5, vehicleId: "ST-VAN-12", driverId: "ST-DR-12", routeId: "ST-RTE-10" },
      { id: "ST-DEMO-S6", trackingId: "ST-BRK-9901", weightKg: 170, vehicleId: "ST-VAN-99", routeId: "ST-RTE-10" },
      { id: "ST-DEMO-S7", trackingId: "ST-DRIVER-311", weightKg: 12, vehicleId: "ST-VAN-15", driverId: "ST-DR-21", routeId: "ST-RTE-10" },
      { id: "ST-DEMO-S8", trackingId: "ST-OPS-CAP-01", weightKg: 45, vehicleId: "ST-VAN-03", routeId: "ST-RTE-10" },
      { id: "ST-DEMO-S9", trackingId: "ST-OPS-CAP-02", weightKg: 65, vehicleId: "ST-VAN-03", routeId: "ST-RTE-10" },
      { id: "ST-DEMO-S10", trackingId: "ST-OPS-STALE-01", weightKg: 2, vehicleId: "ST-VAN-12", driverId: "ST-DR-12", routeId: "ST-RTE-10" },
    ];
    for (const shipment of shipments) await tx.logisticsShipment.upsert({ where: { id: shipment.id }, update: {}, create: { ...shipment, organisationId: org.id } });
  });
  return org.id;
}

type FleetCase = { organisationId: string; trackingId: string; affectedVehicleId: string | null; recoveryShipmentIds: Prisma.JsonValue | null; category?: string; shipmentStatus?: string; slaHours?: number | null; createdAt?: Date };

export async function fleetContext(tx: Prisma.TransactionClient, incident: FleetCase) {
  const base = { organisationId: incident.organisationId, active: true };
  const savedIds = Array.isArray(incident.recoveryShipmentIds) ? incident.recoveryShipmentIds.filter((item): item is string => typeof item === "string") : [];
  const matchedShipment = !savedIds.length && !incident.affectedVehicleId && /breakdown|driver unavailable|capacity/i.test(incident.category || "")
    ? await tx.logisticsShipment.findFirst({ where: { ...base, trackingId: incident.trackingId }, select: { vehicleId: true, driverId: true } })
    : null;
  const vehicleId = incident.affectedVehicleId || matchedShipment?.vehicleId;
  const scope = savedIds.length
    ? { id: { in: savedIds } }
    : matchedShipment?.driverId && /driver unavailable/i.test(incident.category || "") ? { driverId: matchedShipment.driverId }
      : vehicleId ? { vehicleId } : { trackingId: incident.trackingId };
  const shipments = await tx.logisticsShipment.findMany({ where: { ...base, ...scope }, include: { route: true, vehicle: true }, orderBy: { trackingId: "asc" } });
  const zone = shipments[0]?.route.zone;
  const compatible = Boolean(zone && shipments.every((shipment) => shipment.route.zone === zone));
  const ids = shipments.map(({ id }) => id);
  const requiredKg = shipments.reduce((sum, item) => sum + item.weightKg, 0);
  const { capabilities, source } = documentedCapabilities(incident);
  const now = new Date();
  const telemetry = fleetOperationalSource(incident.trackingId, vehicleId || shipments[0]?.vehicleId, now);
  const remainingMinutes = incident.slaHours == null || !incident.createdAt ? null : Math.max(0, (incident.createdAt.getTime() + incident.slaHours * 3_600_000 - now.getTime()) / 60_000);
  const [driverList, routeList, activeLoads] = await Promise.all([
    tx.demoDriver.findMany({ where: { organisationId: incident.organisationId }, include: { vehicle: true } }),
    tx.demoRoute.findMany({ where: { organisationId: incident.organisationId } }),
    tx.logisticsShipment.groupBy({ by: ["vehicleId"], where: { ...base, id: { notIn: ids } }, _sum: { weightKg: true } }),
  ]);
  const drivers = driverList.map((driver) => {
    const remainingKg = driver.vehicle.capacityKg - (activeLoads.find((load) => load.vehicleId === driver.vehicleId)?._sum.weightKg ?? 0);
    const dutyMinutes = telemetry?.dutyMinutes[driver.id] ?? null;
    const qualification = telemetry?.qualifications[driver.id] ?? null;
    const transferTravelMinutes = telemetry?.travelToTransfer[driver.id] ?? null;
    const requiredDuty = Math.max(0, ...shipments.map(({ routeId, route }) => routeSpecifications[routeId]?.minutes ?? route.etaHours * 60))
      + (telemetry?.transferMinutes ?? 0) + (transferTravelMinutes ?? 0);
    const exclusions = [
      (!compatible || driver.zone !== zone) && "Route and driver zone do not match.",
      !capabilities.includes("driver") && "Driver reassignment is unsupported for this case.",
      (!driver.available || !driver.vehicle.available) && "Driver or vehicle is unavailable.",
      remainingKg < requiredKg && `Only ${remainingKg} kg is available for the ${requiredKg} kg load.`,
      (!telemetry?.fresh || dutyMinutes === null || transferTravelMinutes === null) && "Verified duty or fresh transfer evidence is missing.",
      !qualification && "Required handling qualification is unverified.",
      dutyMinutes !== null && dutyMinutes < requiredDuty && "Remaining duty cannot cover the planned route and transfer.",
    ].filter((item): item is string => Boolean(item));
    return { id: driver.id, name: driver.name, registration: driver.vehicle.registration, vehicleId: driver.vehicleId,
      available: driver.available, vehicleAvailable: driver.vehicle.available, vehicleCapacityKg: driver.vehicle.capacityKg,
      remainingKg, dutyMinutes, qualification, transferTravelMinutes, exclusions, eligible: exclusions.length === 0 };
  });
  const candidates = routeList.filter((route) => shipments.some(({ routeId }) => routeId !== route.id)).map((route) => {
    const spec = routeSpecifications[route.id];
    const exclusions = [
      (!capabilities.includes("route") || !compatible || route.zone !== zone) && "Unsupported operation or route zone mismatch.",
      !route.available && "Route is unavailable.",
      (!telemetry?.fresh || !spec) && "Fresh verified dispatch location or routing details are missing.",
      Boolean(spec && (requiredKg > spec.maxPayloadKg || shipments.some(({ vehicle }) => vehicle.capacityKg > spec.maxVehicleCapacityKg))) && "Vehicle or affected load exceeds the documented route limit.",
      remainingMinutes !== null && Boolean(spec && spec.minutes > remainingMinutes) && "Estimated duration exceeds the supplied service window.",
    ].filter((item): item is string => Boolean(item));
    return { id: route.id, name: route.name, etaHours: route.etaHours, spec, exclusions, eligible: exclusions.length === 0 };
  }).sort((a, b) => (a.spec?.minutes ?? Infinity) - (b.spec?.minutes ?? Infinity) || a.id.localeCompare(b.id));
  const routeOptions = candidates.filter(({ eligible }) => eligible);
  const replacement = [...drivers].filter(({ eligible }) => eligible).sort((a, b) =>
    (a.transferTravelMinutes ?? Infinity) - (b.transferTravelMinutes ?? Infinity) || b.remainingKg - a.remainingKg || a.id.localeCompare(b.id))[0] ?? null;
  const partial = !replacement && capabilities.includes("driver") && compatible && telemetry
    ? drivers.filter((driver) => driver.exclusions.every((reason) => reason.startsWith("Only "))).flatMap((driver) => {
      let free = driver.remainingKg;
      const covered = shipments.filter(({ weightKg }) => { if (weightKg > free) return false; free -= weightKg; return true; });
      return covered.length ? [{ driverId: driver.id, vehicleId: driver.vehicleId, covered: covered.map(({ trackingId }) => trackingId),
        uncovered: shipments.filter((item) => !covered.includes(item)).map(({ trackingId }) => trackingId) }] : [];
    }) : [];
  return {
    shipments: shipments.map(({ id, trackingId, weightKg, route, estimatedArrival, driverId, vehicleId }) => ({
      id, trackingId, weightKg, route: route.name, routeId: route.id, etaHours: route.etaHours, minutes: routeSpecifications[route.id]?.minutes ?? route.etaHours * 60, estimatedArrival, driverId, vehicleId,
    })),
    requiredKg,
    zone: compatible ? zone : null,
    drivers, source, telemetry, candidates, replacement, recommendedRoute: routeOptions[0] ?? null, partial,
    originalRoutes: [...new Set(shipments.map(({ routeId }) => routeId))].map((id) => ({ id, details: routeSpecifications[id] })),
    capabilities: capabilities.filter((item) => item === "driver" ? drivers.some(({ eligible }) => eligible) : item === "route" ? routeOptions.length > 0 : item === "eta" ? Boolean(telemetry?.fresh) && compatible && shipments.every(({ route }) => route.available && route.etaHours > 0) : true),
    routes: routeOptions,
  };
}

export async function executeDemoFleet(tx: Prisma.TransactionClient, incident: FleetCase, action: string, value: string) {
  const context = await fleetContext(tx, incident);
  const ids = context.shipments.map(({ id }) => id);
  if (!ids.length || !context.zone) return { error: "No compatible shipment records are available in SwiftTrack’s demo fleet." } as const;
  const where = { id: { in: ids }, organisationId: incident.organisationId };
  const tracking = context.shipments.map(({ trackingId }) => trackingId).join(", ");
  if (action === "REASSIGN_DRIVER") {
    const driver = context.drivers.find(({ id, eligible }) => id === value && eligible);
    if (!driver) return { error: "The selected demo driver is unavailable, incompatible, or has insufficient capacity." } as const;
    await tx.logisticsShipment.updateMany({ where, data: { driverId: driver.id, vehicleId: driver.vehicleId } });
    return { ids, detail: `Demo assignment confirmed for ${tracking}: ${driver.name} (${driver.id}) · ${driver.registration} (${driver.vehicleId}) · ${context.requiredKg} kg. Transfer evidence: ${context.telemetry?.name}, ${context.telemetry?.transferBay}. Physical handover still requires a scan.` } as const;
  }
  if (action === "REROUTE") {
    const route = context.routes.find(({ id }) => id === value);
    if (!route) return { error: "The selected demo route is unavailable or incompatible with the shipment zone." } as const;
    const eta = new Date(Date.now() + route.spec.minutes * 60_000);
    await tx.logisticsShipment.updateMany({ where, data: { routeId: route.id, estimatedArrival: eta } });
    return { ids, detail: `Demo TMS route confirmed for ${tracking}: ${context.originalRoutes.map(({ id }) => id).join(", ")} → ${route.id}. ${route.spec.stops.join(" → ")} · ${route.spec.distanceKm} km · ${route.spec.minutes} min · estimated arrival ${eta.toISOString()}.` } as const;
  }
  if (action === "UPDATE_ETA") {
    if (!context.capabilities.includes("eta")) return { error: "A supported current route and ETA source are required." } as const;
    if (value !== "RECALCULATE") return { error: "Choose recalculation from the current verified demo route." } as const;
    const now = Date.now();
    const estimates = await Promise.all(context.shipments.map(async ({ id, trackingId, minutes }) => {
      const eta = new Date(now + minutes * 60_000);
      await tx.logisticsShipment.update({ where: { id }, data: { estimatedArrival: eta } });
      return `${trackingId}: ${eta.toISOString()}`;
    }));
    return { ids, detail: `Demo ETA calculated from saved route times. ${estimates.join(" · ")}` } as const;
  }
  return { error: "Unsupported fleet operation." } as const;
}

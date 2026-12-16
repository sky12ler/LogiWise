import type { Prisma } from "@logiwise/prisma";
import { db, ensureSeeded } from "./db";
import { documentedCapabilities } from "./recovery-evidence";
import { fleetOperationalSource, log01, routeSpecifications } from "./operational-sources";
import { assessFleet, clockTime, type RecoveryMode } from "./feasibility";
import { slaDeadline as deadlineOf } from "./sla";

export const breakdownVehicle = "ST-VAN-07";
const vehicles = [
  { id: breakdownVehicle, registration: "DEMO V07", capacityKg: 120, available: false },
  { id: "ST-VAN-12", registration: "DEMO V12", capacityKg: 100, available: true },
  { id: "ST-VAN-15", registration: "DEMO V15", capacityKg: 20, available: true },
  { id: "ST-VAN-99", registration: "DEMO V99", capacityKg: 200, available: false },
  { id: "ST-VAN-03", registration: "DEMO V03", capacityKg: 130, available: false },
  ...log01.vehicles,
];
const drivers = [
  { id: "ST-DR-12", name: "Farah", zone: "Klang Valley", vehicleId: "ST-VAN-12", available: true },
  { id: "ST-DR-15", name: "Hakim", zone: "Klang Valley", vehicleId: "ST-VAN-15", available: true },
  { id: "ST-DR-18", name: "Daniel", zone: "Southern", vehicleId: "ST-VAN-12", available: false },
  { id: "ST-DR-21", name: "Suraya", zone: "Klang Valley", vehicleId: "ST-VAN-15", available: false },
  ...log01.drivers,
];
const routes = [
  { id: "ST-RTE-10", name: "Shah Alam → Petaling Jaya", zone: "Klang Valley", etaHours: 6, available: true },
  { id: "ST-RTE-11", name: "Subang hub → Petaling Jaya", zone: "Klang Valley", etaHours: 4, available: true },
  { id: "ST-RTE-12", name: "Johor Bahru local", zone: "Southern", etaHours: 3, available: true },
  { id: "ST-RTE-13", name: "Restricted metro route", zone: "Klang Valley", etaHours: 8, available: true },
  ...log01.routes,
];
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
  ...log01.shipments,
];

export async function ensureDemoFleet() {
  await ensureSeeded();
  const org = await db.organisation.findFirstOrThrow({ where: { name: "SwiftTrack Logistics", type: "LOGISTICS" } });
  const present = await db.logisticsShipment.count({ where: { id: { in: ["ST-DEMO-S7", "ST-DEMO-S10", "LOG-S103"] } } });
  if (present === 3) return org.id;
  await db.$transaction(async (tx) => {
    for (const vehicle of vehicles) await tx.demoVehicle.upsert({ where: { id: vehicle.id }, update: {}, create: { ...vehicle, organisationId: org.id } });
    for (const driver of drivers) await tx.demoDriver.upsert({ where: { id: driver.id }, update: {}, create: { ...driver, organisationId: org.id } });
    for (const route of routes) await tx.demoRoute.upsert({ where: { id: route.id }, update: {}, create: { ...route, organisationId: org.id } });
    for (const shipment of shipments) await tx.logisticsShipment.upsert({ where: { id: shipment.id }, update: {}, create: { ...shipment, organisationId: org.id } });
  });
  return org.id;
}

/** Demo reset: put every synthetic vehicle, driver, route and shipment back to its fixture values (availability, assignment, route, no ETA). */
export async function resetDemoFleet(tx: Prisma.TransactionClient, organisationId: string) {
  for (const vehicle of vehicles) await tx.demoVehicle.upsert({ where: { id: vehicle.id }, update: { ...vehicle, organisationId }, create: { ...vehicle, organisationId } });
  for (const driver of drivers) await tx.demoDriver.upsert({ where: { id: driver.id }, update: { ...driver, organisationId }, create: { ...driver, organisationId } });
  for (const route of routes) await tx.demoRoute.upsert({ where: { id: route.id }, update: { ...route, organisationId }, create: { ...route, organisationId } });
  for (const shipment of shipments) {
    const values = { driverId: null, ...shipment, organisationId, estimatedArrival: null, active: true };
    await tx.logisticsShipment.upsert({ where: { id: shipment.id }, update: values, create: values });
  }
  return { vehicles: vehicles.length, drivers: drivers.length, routes: routes.length, shipments: shipments.length };
}

/** Demo control: mark a synthetic driver available or unavailable to exercise revalidation. */
export async function setDemoDriverAvailability(organisationId: string, driverId: string, available: boolean) {
  const driver = await db.demoDriver.findFirst({ where: { id: driverId, organisationId } });
  if (!driver) return null;
  return db.demoDriver.update({ where: { id: driverId }, data: { available } });
}

type FleetCase = { organisationId: string; trackingId: string; affectedVehicleId: string | null; recoveryShipmentIds: Prisma.JsonValue | null; category?: string; shipmentStatus?: string; slaHours?: number | null; createdAt?: Date };
export type FleetSelection = { driverId?: string | null; vehicleId?: string | null; routeId?: string | null };

export function recoveryMode(category = ""): RecoveryMode {
  return /breakdown|capacity/i.test(category) ? "transfer" : /driver unavailable/i.test(category) ? "reassign" : "route";
}

export async function fleetContext(tx: Prisma.TransactionClient, incident: FleetCase, options: { prefer?: FleetSelection | null; now?: Date } = {}) {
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
  const load = await tx.logisticsShipment.findMany({ where: { ...base, ...scope }, include: { route: true, vehicle: true }, orderBy: { trackingId: "asc" } });
  const zone = load[0]?.route.zone ?? null;
  const compatible = Boolean(zone && load.every((shipment) => shipment.route.zone === zone));
  const ids = load.map(({ id }) => id);
  const requiredKg = load.reduce((sum, item) => sum + item.weightKg, 0);
  const { capabilities, source } = documentedCapabilities(incident);
  const telemetry = fleetOperationalSource(incident.trackingId, vehicleId || load[0]?.vehicleId, options.now ?? new Date());
  const now = telemetry?.clock ? new Date(telemetry.clock) : options.now ?? new Date();
  const slaDeadline = incident.createdAt ? deadlineOf({ createdAt: incident.createdAt, slaHours: incident.slaHours }) : null;
  const zoneFilter = zone ? { zone } : {};
  const [driverList, routeList, activeLoads] = await Promise.all([
    tx.demoDriver.findMany({ where: { organisationId: incident.organisationId, ...zoneFilter }, include: { vehicle: true } }),
    tx.demoRoute.findMany({ where: { organisationId: incident.organisationId, ...zoneFilter } }),
    tx.logisticsShipment.groupBy({ by: ["vehicleId"], where: { ...base, id: { notIn: ids } }, _sum: { weightKg: true } }),
  ]);
  const currentIds = [...new Set(load.map(({ routeId }) => routeId))];
  const routeFacts = (route: (typeof routeList)[number]) => ({ id: route.id, name: route.name, zone: route.zone, available: route.available, etaHours: route.etaHours, spec: routeSpecifications[route.id] });
  const mode = recoveryMode(incident.category);
  const assessment = assessFleet({
    now, mode, zone, compatible, requiredKg, slaDeadline, capabilities,
    shipments: load.map((shipment) => ({ id: shipment.id, trackingId: shipment.trackingId, weightKg: shipment.weightKg, routeId: shipment.routeId,
      vehicleCapacityKg: shipment.vehicle.capacityKg, deadline: telemetry?.deadlines?.[shipment.trackingId] ? new Date(telemetry.deadlines[shipment.trackingId]) : null })),
    drivers: driverList.map((driver) => ({
      id: driver.id, name: driver.name, zone: driver.zone, vehicleId: driver.vehicleId, registration: driver.vehicle.registration,
      available: driver.available, vehicleAvailable: driver.vehicle.available, vehicleCapacityKg: driver.vehicle.capacityKg,
      remainingKg: driver.vehicle.capacityKg - (activeLoads.find((entry) => entry.vehicleId === driver.vehicleId)?._sum.weightKg ?? 0),
      dutyMinutes: telemetry?.dutyMinutes[driver.id] ?? null, onDuty: telemetry?.onDuty?.[driver.id] ?? null,
      qualification: telemetry?.qualifications[driver.id] ?? null, travelMinutes: telemetry?.travelToTransfer[driver.id] ?? null,
    })),
    routes: routeList.filter((route) => load.some(({ routeId }) => routeId !== route.id)).map(routeFacts),
    currentRoutes: routeList.filter(({ id }) => currentIds.includes(id)).map(routeFacts),
    transfer: telemetry ? { name: telemetry.name, transferBay: telemetry.transferBay, fresh: telemetry.fresh, handlingMinutes: telemetry.transferMinutes,
      windowStart: telemetry.windowStart ? new Date(telemetry.windowStart) : null, windowEnd: telemetry.windowEnd ? new Date(telemetry.windowEnd) : null,
      serviceMinutesPerDrop: telemetry.serviceMinutesPerDrop ?? 0 } : null,
    prefer: options.prefer ?? undefined,
  });
  const routeOptions = assessment.routes.filter(({ eligible }) => eligible);
  return {
    mode,
    clock: now.toISOString(),
    scenarioClock: Boolean(telemetry?.clock),
    loadKnown: load.length > 0,
    shipments: load.map(({ id, trackingId, weightKg, route, estimatedArrival, driverId, vehicleId: assigned }) => ({
      id, trackingId, weightKg, route: route.name, routeId: route.id, etaHours: route.etaHours, minutes: routeSpecifications[route.id]?.minutes ?? route.etaHours * 60,
      estimatedArrival, driverId, vehicleId: assigned, deadline: telemetry?.deadlines?.[trackingId] ?? (slaDeadline?.toISOString() ?? null),
    })),
    requiredKg,
    zone: compatible ? zone : null,
    drivers: assessment.drivers,
    source,
    telemetry,
    transfer: telemetry ? { name: telemetry.name, transferBay: telemetry.transferBay, fresh: telemetry.fresh, observedAt: telemetry.observedAt, handlingMinutes: telemetry.transferMinutes,
      windowStart: telemetry.windowStart ?? null, windowEnd: telemetry.windowEnd ?? null, serviceMinutesPerDrop: telemetry.serviceMinutesPerDrop ?? 0 } : null,
    candidates: assessment.routes,
    currentRoutes: assessment.currentRoutes,
    replacement: assessment.replacement,
    recommendedRoute: assessment.recommendedRoute,
    partial: assessment.partial,
    preference: assessment.preference,
    preferenceIssues: assessment.preferenceIssues,
    rejected: assessment.rejected,
    alternatives: assessment.alternatives,
    selectionReasons: assessment.selectionReasons,
    departure: assessment.departure,
    breachPredicted: assessment.breachPredicted,
    currentRouteFeasible: assessment.currentRouteFeasible,
    unknowns: telemetry?.unknowns ?? [],
    originalRoutes: currentIds.map((id) => ({ id, details: routeSpecifications[id] })),
    capabilities: capabilities.filter((item) => item === "driver" ? Boolean(assessment.replacement)
      : item === "route" ? routeOptions.length > 0
        : item === "eta" ? Boolean(telemetry?.fresh) && compatible && load.every(({ route }) => route.available && route.etaHours > 0)
          : item === "transfer" ? Boolean(assessment.replacement && telemetry?.fresh)
            : item === "split" ? assessment.partial.length > 0 : true),
    routes: routeOptions,
  };
}

export type FleetContext = Awaited<ReturnType<typeof fleetContext>>;

type Execution = { ids: string[]; detail: string } | { error: string };

export async function executeDemoFleet(tx: Prisma.TransactionClient, incident: FleetCase, action: string, value: string, selection?: FleetSelection | null): Promise<Execution> {
  const context = await fleetContext(tx, incident, { prefer: selection });
  const ids = context.shipments.map(({ id }) => id);
  if (!ids.length || !context.zone) return { error: "No compatible shipment records are available in SwiftTrack’s demo fleet." };
  const where = { id: { in: ids }, organisationId: incident.organisationId };
  const tracking = context.shipments.map(({ trackingId }) => trackingId).join(", ");
  const approvedDriver = selection?.driverId;
  const approvedRoute = selection?.routeId;
  if (action === "PREPARE_TRANSFER") {
    const driver = context.replacement;
    const transfer = context.transfer;
    if (!driver || !transfer?.fresh) return { error: "No eligible receiving driver or fresh transfer evidence. Revalidate before preparing the transfer." };
    if (approvedDriver && driver.id !== approvedDriver) return { error: `The approved driver ${approvedDriver} is no longer the eligible receiver. Replan to continue.` };
    const window = transfer.windowStart && transfer.windowEnd ? `window ${clockTime(new Date(transfer.windowStart))}–${clockTime(new Date(transfer.windowEnd))}` : "no documented window";
    return { ids, detail: `Demo transfer prepared at ${transfer.name}, ${transfer.transferBay}: ${tracking} · ${context.requiredKg} kg · ${window} · ${transfer.handlingMinutes} min handling · receiving ${driver.id} / ${driver.vehicleId} · departs ${clockTime(new Date(driver.departure))}. Physical handover still requires a scan.` };
  }
  if (action === "REASSIGN_DRIVER" || action === "ALLOCATE_CAPACITY") {
    if (approvedDriver && value !== approvedDriver) return { error: `This target differs from the approved driver ${approvedDriver}. Replan to change it.` };
    const driver = context.drivers.find(({ id, eligible }) => id === value && eligible);
    if (!driver) return { error: "The selected demo driver is unavailable, incompatible, or has insufficient capacity." };
    await tx.logisticsShipment.updateMany({ where, data: { driverId: driver.id, vehicleId: driver.vehicleId } });
    return { ids, detail: `Demo ${action === "ALLOCATE_CAPACITY" ? "allocation" : "assignment"} confirmed for ${tracking}: ${driver.name} (${driver.id}) · ${driver.registration} (${driver.vehicleId}) · ${context.requiredKg} kg. Transfer evidence: ${context.telemetry?.name}, ${context.telemetry?.transferBay}. Physical handover still requires a scan.` };
  }
  if (action === "SPLIT_LOAD") {
    const option = context.partial.find(({ driverId }) => driverId === value);
    if (!option) return { error: "The selected partial option no longer has capacity for these shipments." };
    const covered = context.shipments.filter(({ trackingId }) => option.covered.includes(trackingId)).map(({ id }) => id);
    await tx.logisticsShipment.updateMany({ where: { id: { in: covered }, organisationId: incident.organisationId }, data: { driverId: option.driverId, vehicleId: option.vehicleId } });
    return { ids, detail: `Demo split allocation: ${option.covered.join(", ")} assigned to ${option.driverId} / ${option.vehicleId}. Uncovered and awaiting escalation: ${option.uncovered.join(", ") || "none"}.` };
  }
  if (action === "REROUTE") {
    if (approvedRoute && value !== approvedRoute) return { error: `This target differs from the approved route ${approvedRoute}. Replan to change it.` };
    const route = context.routes.find(({ id }) => id === value);
    if (!route?.spec) return { error: "The selected demo route is unavailable, misses a delivery deadline or is incompatible with the shipment zone." };
    const eta = (trackingId: string) => new Date(route.arrivals.find((entry) => entry.trackingId === trackingId)?.arrival ?? Date.now() + route.spec!.minutes * 60_000);
    for (const shipment of context.shipments) await tx.logisticsShipment.update({ where: { id: shipment.id }, data: { routeId: route.id, estimatedArrival: eta(shipment.trackingId) } });
    return { ids, detail: `Demo TMS route confirmed for ${tracking}: ${context.originalRoutes.map(({ id }) => id).join(", ")} → ${route.id}. ${route.spec.stops.join(" → ")} · ${route.spec.distanceKm} km · ${route.spec.minutes} min · ${route.arrivals.map(({ trackingId, arrival }) => `${trackingId} ${clockTime(new Date(arrival))}`).join(" · ")}.` };
  }
  if (action === "UPDATE_ETA") {
    if (!context.capabilities.includes("eta")) return { error: "A supported current route and ETA source are required." };
    if (value !== "RECALCULATE") return { error: "Choose recalculation from the current verified demo route." };
    const schedule = context.currentRoutes.flatMap(({ arrivals }) => arrivals);
    const estimates = await Promise.all(context.shipments.map(async ({ id, trackingId, minutes }) => {
      const planned = schedule.find((entry) => entry.trackingId === trackingId)?.arrival;
      const eta = planned ? new Date(planned) : new Date(Date.now() + minutes * 60_000);
      await tx.logisticsShipment.update({ where: { id }, data: { estimatedArrival: eta } });
      return `${trackingId}: ${eta.toISOString()}`;
    }));
    return { ids, detail: `Demo ETA calculated from the current route. ${estimates.join(" · ")}` };
  }
  return { error: "Unsupported fleet operation." };
}

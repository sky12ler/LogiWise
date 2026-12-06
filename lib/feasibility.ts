import type { FeasibilityItemKey } from "./action-registry";
import { actionRegistry } from "./action-registry";
import type { FeasibilityState, PlanStep, RecoveryCapability } from "./incident-taxonomy";
import type { RouteSpecification } from "./operational-sources";

// Pure resource feasibility. Every candidate is Eligible, Ineligible (with reasons) or Requires Verification.
// The same functions run when a plan is proposed, at approval and again before each execution step.

export type CandidateStatus = "ELIGIBLE" | "INELIGIBLE" | "REQUIRES_VERIFICATION";
export type ReasonCode = "zone" | "unsupported" | "availability" | "duty" | "capacity" | "evidence" | "qualification" | "window" | "limit";
export type Reason = { kind: "fail" | "unknown"; code: ReasonCode; text: string };

export type DriverFacts = {
  id: string; name: string; zone: string; vehicleId: string; registration: string; available: boolean; vehicleAvailable: boolean;
  vehicleCapacityKg: number; remainingKg: number; dutyMinutes: number | null; onDuty: boolean | null; qualification: string | null; travelMinutes: number | null;
};
export type RouteFacts = { id: string; name: string; zone: string; available: boolean; etaHours: number; spec?: RouteSpecification };
export type ShipmentFacts = { id: string; trackingId: string; weightKg: number; routeId: string; vehicleCapacityKg: number; deadline: Date | null };
export type TransferFacts = {
  name: string; transferBay: string; fresh: boolean; handlingMinutes: number; windowStart: Date | null; windowEnd: Date | null; serviceMinutesPerDrop: number;
} | null;
export type RecoveryMode = "transfer" | "reassign" | "route";

export type FleetFacts = {
  now: Date;
  mode: RecoveryMode;
  zone: string | null;
  compatible: boolean;
  requiredKg: number;
  shipments: ShipmentFacts[];
  drivers: DriverFacts[];
  /** Alternative routes for the load. */
  routes: RouteFacts[];
  /** Routes the shipments are currently on. */
  currentRoutes: RouteFacts[];
  transfer: TransferFacts;
  capabilities: RecoveryCapability[];
  slaDeadline: Date | null;
  prefer?: { driverId?: string | null; routeId?: string | null };
};

const time = new Intl.DateTimeFormat("en-MY", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kuala_Lumpur" });
export const clockTime = (date: Date) => time.format(date);
const addMinutes = (date: Date, minutes: number) => new Date(date.getTime() + minutes * 60_000);
const minutesBetween = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / 60_000);
const statusOf = (reasons: Reason[]): CandidateStatus => reasons.some(({ kind }) => kind === "fail") ? "INELIGIBLE" : reasons.length ? "REQUIRES_VERIFICATION" : "ELIGIBLE";

export type Arrival = { trackingId: string; arrival: string; deadline: string | null; meets: boolean | null; marginMinutes: number | null };

function arrivals(route: RouteFacts, shipments: ShipmentFacts[], departure: Date, transfer: TransferFacts, slaDeadline: Date | null): { list: Arrival[]; finish: Date } | null {
  const spec = route.spec;
  if (!spec) return null;
  const service = spec.drops ? transfer?.serviceMinutesPerDrop ?? 0 : 0;
  const offsets = shipments.map(({ trackingId }) => spec.drops?.[trackingId] ?? spec.minutes);
  const list = shipments.map((shipment, index) => {
    const before = spec.drops ? offsets.filter((offset) => offset < offsets[index]).length : 0;
    const arrival = addMinutes(departure, offsets[index] + before * service);
    const deadline = shipment.deadline ?? slaDeadline;
    return { trackingId: shipment.trackingId, arrival: arrival.toISOString(), deadline: deadline?.toISOString() ?? null,
      meets: deadline ? arrival <= deadline : null, marginMinutes: deadline ? minutesBetween(arrival, deadline) : null };
  });
  const finish = addMinutes(departure, spec.minutes + (spec.drops ? Object.keys(spec.drops).length * service : 0));
  return { list, finish };
}

function evaluateRoute(route: RouteFacts, facts: FleetFacts, departure: Date, vehicleCapacityKg: number | null) {
  const { spec } = route;
  const reasons: Reason[] = [];
  if (!facts.capabilities.includes("route") || !facts.compatible || route.zone !== facts.zone) reasons.push({ kind: "fail", code: "unsupported", text: "Unsupported operation or route zone mismatch." });
  if (!route.available) reasons.push({ kind: "fail", code: "availability", text: "Route is unavailable." });
  if (!facts.transfer?.fresh || !spec) reasons.push({ kind: "unknown", code: "evidence", text: "Fresh verified dispatch location or routing details are missing." });
  if (spec && (facts.requiredKg > spec.maxPayloadKg || facts.shipments.some((shipment) => shipment.vehicleCapacityKg > spec.maxVehicleCapacityKg) || (vehicleCapacityKg ?? 0) > spec.maxVehicleCapacityKg)) {
    reasons.push({ kind: "fail", code: "limit", text: "Vehicle or affected load exceeds the documented route limit." });
  }
  const schedule = arrivals(route, facts.shipments, departure, facts.transfer, facts.slaDeadline);
  for (const late of schedule?.list.filter(({ meets }) => meets === false) ?? []) {
    reasons.push({ kind: "fail", code: "window", text: `${late.trackingId} arrives ${clockTime(new Date(late.arrival))}, ${-(late.marginMinutes ?? 0)} min after its ${clockTime(new Date(late.deadline!))} deadline.` });
  }
  return {
    id: route.id, name: route.name, etaHours: route.etaHours, spec: spec ?? null, status: statusOf(reasons), reasons,
    exclusions: reasons.map(({ text }) => text), eligible: reasons.length === 0,
    arrivals: schedule?.list ?? [], finish: schedule?.finish.toISOString() ?? null,
  };
}
export type RouteEvaluation = ReturnType<typeof evaluateRoute>;

function baseDriverReasons(driver: DriverFacts, facts: FleetFacts) {
  const reasons: Reason[] = [];
  if (!facts.compatible || driver.zone !== facts.zone) reasons.push({ kind: "fail", code: "zone", text: "Route and driver zone do not match." });
  if (!facts.capabilities.includes("driver")) reasons.push({ kind: "fail", code: "unsupported", text: "Driver reassignment is unsupported for this case." });
  if (!driver.available || !driver.vehicleAvailable) reasons.push({ kind: "fail", code: "availability", text: "Driver or vehicle is unavailable." });
  if (driver.onDuty === false) reasons.push({ kind: "fail", code: "duty", text: "Off duty on the current roster." });
  if (driver.remainingKg < facts.requiredKg) reasons.push({ kind: "fail", code: "capacity", text: `Only ${driver.remainingKg} kg is available for the ${facts.requiredKg} kg load.` });
  if (!facts.transfer?.fresh || driver.dutyMinutes === null || driver.travelMinutes === null) reasons.push({ kind: "unknown", code: "evidence", text: "Verified duty or fresh transfer evidence is missing." });
  if (!driver.qualification) reasons.push({ kind: "unknown", code: "qualification", text: "Required handling qualification is unverified." });
  const window = facts.transfer?.windowEnd;
  if (facts.mode === "transfer" && window && driver.travelMinutes !== null && addMinutes(facts.now, driver.travelMinutes) > window) {
    reasons.push({ kind: "fail", code: "window", text: `Reaches ${facts.transfer!.name} at ${clockTime(addMinutes(facts.now, driver.travelMinutes))}, after the handover window closes at ${clockTime(window)}.` });
  }
  return reasons;
}

function departureFor(driver: DriverFacts | null, facts: FleetFacts) {
  if (facts.mode === "route" || !driver) {
    const start = facts.mode === "route" ? facts.now : facts.transfer?.windowStart && facts.transfer.windowStart > facts.now ? facts.transfer.windowStart : facts.now;
    return facts.mode === "route" ? start : addMinutes(start, facts.transfer?.handlingMinutes ?? 0);
  }
  const arrival = addMinutes(facts.now, driver.travelMinutes ?? 0);
  const start = facts.transfer?.windowStart && facts.transfer.windowStart > arrival ? facts.transfer.windowStart : arrival;
  return addMinutes(start, facts.transfer?.handlingMinutes ?? 0);
}

const pickRoute = (routes: RouteEvaluation[], preferred?: string | null) =>
  routes.find(({ id, eligible }) => eligible && id === preferred) ?? routes.filter(({ eligible }) => eligible).sort((a, b) => (a.spec?.minutes ?? Infinity) - (b.spec?.minutes ?? Infinity) || a.id.localeCompare(b.id))[0] ?? null;

export function assessFleet(facts: FleetFacts) {
  const needsDriver = facts.mode !== "route";
  const order = [...facts.drivers].sort((a, b) => Number(b.id === facts.prefer?.driverId) - Number(a.id === facts.prefer?.driverId)
    || (a.travelMinutes ?? Infinity) - (b.travelMinutes ?? Infinity) || b.remainingKg - a.remainingKg || a.id.localeCompare(b.id));
  const plans = order.map((driver) => {
    const reasons = baseDriverReasons(driver, facts);
    const departure = departureFor(driver, facts);
    const routes = facts.routes.map((route) => evaluateRoute(route, facts, departure, driver.vehicleCapacityKg));
    const current = facts.currentRoutes.map((route) => evaluateRoute({ ...route, available: true }, { ...facts, capabilities: [...facts.capabilities, "route"] }, departure, driver.vehicleCapacityKg));
    const route = facts.mode === "transfer" ? pickRoute(routes, facts.prefer?.routeId) : null;
    const finishes = (route ? [route] : current).map(({ finish }) => finish).filter((value): value is string => Boolean(value));
    const plannedMinutes = finishes.length ? Math.max(...finishes.map((value) => minutesBetween(facts.now, new Date(value)))) : null;
    if (driver.dutyMinutes !== null && plannedMinutes !== null && driver.dutyMinutes < plannedMinutes && driver.onDuty !== false) {
      reasons.push({ kind: "fail", code: "duty", text: `${driver.dutyMinutes} min duty remaining, but the transfer and route need ${plannedMinutes} min.` });
    }
    if (facts.mode === "reassign") {
      for (const late of current.flatMap(({ arrivals: list }) => list).filter(({ meets }) => meets === false)) {
        reasons.push({ kind: "fail", code: "window", text: `${late.trackingId} would arrive ${clockTime(new Date(late.arrival))} on the current route, after its ${clockTime(new Date(late.deadline!))} deadline.` });
      }
    }
    return { driver, reasons, departure, routes, current, route, plannedMinutes };
  });
  const chosen = needsDriver ? plans.find((plan) => statusOf(plan.reasons) === "ELIGIBLE" && (facts.mode !== "transfer" || plan.route || plan.current.every(({ eligible }) => eligible))) ?? null : null;
  const defaultDeparture = chosen?.departure ?? departureFor(null, facts);
  const routes = chosen?.routes ?? facts.routes.map((route) => evaluateRoute(route, facts, defaultDeparture, null));
  const current = chosen?.current ?? facts.currentRoutes.map((route) => evaluateRoute({ ...route, available: true }, { ...facts, capabilities: [...facts.capabilities, "route"] }, defaultDeparture, null));
  const recommendedRoute = facts.mode === "reassign" ? null : chosen?.route ?? (facts.mode === "route" ? pickRoute(routes, facts.prefer?.routeId) : null);
  const drivers = plans.map(({ driver, reasons, plannedMinutes, departure }) => ({
    id: driver.id, name: driver.name, registration: driver.registration, vehicleId: driver.vehicleId, available: driver.available,
    vehicleAvailable: driver.vehicleAvailable, vehicleCapacityKg: driver.vehicleCapacityKg, remainingKg: driver.remainingKg,
    dutyMinutes: driver.dutyMinutes, onDuty: driver.onDuty, qualification: driver.qualification, transferTravelMinutes: driver.travelMinutes,
    plannedMinutes, departure: departure.toISOString(), status: statusOf(reasons), reasons, exclusions: reasons.map(({ text }) => text), eligible: reasons.length === 0,
  })).sort((a, b) => a.id.localeCompare(b.id));
  const replacement = chosen ? drivers.find(({ id }) => id === chosen.driver.id) ?? null : null;
  const partial = !replacement && needsDriver && facts.capabilities.includes("driver") && facts.compatible && facts.transfer
    ? drivers.filter((driver) => driver.reasons.length > 0 && driver.reasons.every(({ code }) => code === "capacity")).flatMap((driver) => {
      let free = driver.remainingKg;
      const covered = facts.shipments.filter(({ weightKg }) => { if (weightKg > free) return false; free -= weightKg; return true; });
      return covered.length ? [{ driverId: driver.id, vehicleId: driver.vehicleId, covered: covered.map(({ trackingId }) => trackingId),
        uncovered: facts.shipments.filter((item) => !covered.includes(item)).map(({ trackingId }) => trackingId) }] : [];
    }) : [];

  const preferredDriver = needsDriver && facts.prefer?.driverId && replacement?.id !== facts.prefer.driverId
    ? `${facts.prefer.driverId} is no longer eligible: ${drivers.find(({ id }) => id === facts.prefer?.driverId)?.exclusions.join(" ") || "not found in the fleet record."}` : null;
  const preferredRoute = facts.prefer?.routeId && recommendedRoute?.id !== facts.prefer.routeId
    && !current.some(({ id, arrivals: list }) => id === facts.prefer?.routeId && list.every(({ meets }) => meets !== false))
    ? (() => {
      const found = [...routes, ...current].find(({ id }) => id === facts.prefer?.routeId);
      if (found?.eligible && needsDriver && !replacement) return `${facts.prefer.routeId} cannot run: no eligible driver is available for the load.`;
      return `${facts.prefer.routeId} is no longer eligible: ${found?.exclusions.join(" ") || "not found for this load."}`;
    })() : null;
  const preference = { driver: preferredDriver, route: preferredRoute };
  const preferenceIssues = [preferredDriver, preferredRoute].filter((issue): issue is string => Boolean(issue));

  const rejected = [
    ...drivers.filter(({ status }) => status !== "ELIGIBLE").map(({ id, vehicleId, exclusions, status }) => ({ kind: "driver" as const, id, label: `${id} · ${vehicleId}`, status, reason: exclusions.join(" ") })),
    ...routes.filter(({ status }) => status !== "ELIGIBLE").map(({ id, exclusions, status }) => ({ kind: "route" as const, id, label: id, status, reason: exclusions.join(" ") })),
  ];
  const alternatives = [
    ...drivers.filter(({ eligible, id }) => eligible && id !== replacement?.id).map(({ id, vehicleId, remainingKg }) => ({ kind: "driver" as const, id, detail: `${id} · ${vehicleId} is also eligible (${remainingKg} kg free).` })),
    ...routes.filter(({ eligible, id }) => eligible && id !== recommendedRoute?.id).map((route) => ({ kind: "route" as const, id: route.id,
      detail: `${route.id} is an eligible alternative: ${route.spec?.distanceKm} km, ${route.spec?.minutes} min${recommendedRoute?.spec && route.spec ? ` (${route.spec.minutes - recommendedRoute.spec.minutes > 0 ? "+" : ""}${route.spec.minutes - recommendedRoute.spec.minutes} min)` : ""}.` })),
  ];
  const selectionReasons = [
    replacement && `${replacement.id} with ${replacement.vehicleId}: ${replacement.remainingKg} kg free for the ${facts.requiredKg} kg load${replacement.dutyMinutes !== null && replacement.plannedMinutes !== null ? `, ${replacement.dutyMinutes} min duty for ${replacement.plannedMinutes} min of transfer and driving` : ""}${replacement.transferTravelMinutes !== null && facts.transfer ? `, reaches ${facts.transfer.name} at ${clockTime(addMinutes(facts.now, replacement.transferTravelMinutes))}` : ""}.`,
    recommendedRoute && `${recommendedRoute.id}: shortest route meeting every delivery deadline${recommendedRoute.arrivals.length ? ` (${recommendedRoute.arrivals.map(({ trackingId, arrival, deadline }) => `${trackingId} ${clockTime(new Date(arrival))}${deadline ? ` by ${clockTime(new Date(deadline))}` : ""}`).join(", ")})` : ""}.`,
  ].filter((reason): reason is string => Boolean(reason));
  const breachPredicted = current.some(({ arrivals: list }) => list.some(({ meets }) => meets === false));
  return {
    drivers, routes, currentRoutes: current, replacement, recommendedRoute, partial, preference, preferenceIssues, rejected, alternatives, selectionReasons,
    departure: defaultDeparture.toISOString(),
    breachPredicted,
    currentRouteFeasible: current.length > 0 && current.every(({ arrivals: list }) => list.every(({ meets }) => meets !== false)),
  };
}

export type FleetAssessment = ReturnType<typeof assessFleet>;

// ---------------------------------------------------------------------------------------------
// The ten-item resource feasibility checklist and the state that controls the approval buttons.
// ---------------------------------------------------------------------------------------------
export const checklistLabels: Record<FeasibilityItemKey, string> = {
  driver: "Driver", vehicle: "Vehicle", transfer: "Load transfer", route: "Route", window: "Delivery window", hub: "Hub",
  redelivery: "Redelivery", claims: "Claims", return: "Return", communication: "Customer communication",
};

export type ChecklistItem = { key: FeasibilityItemKey; label: string; status: CandidateStatus; blocking: boolean; reasons: string[] };

export type ChecklistFacts = {
  items: FeasibilityItemKey[];
  fleet: (FleetAssessment & { loadKnown: boolean; requiredKg: number; mode: RecoveryMode; transfer: (NonNullable<TransferFacts> & { observedAt?: string }) | null }) | null;
  hubQueue: { priorityCount: number; availableSlots: number; destinationQueue: string } | null;
  capabilities: RecoveryCapability[];
  providerOptions: { id: string; capability: string }[];
  status: string;
  evidenceCount: number;
  hasDraft: boolean;
  categoryKey: string;
};

const item = (key: FeasibilityItemKey, status: CandidateStatus, reasons: string[], blocking = status !== "ELIGIBLE"): ChecklistItem =>
  ({ key, label: checklistLabels[key], status, blocking, reasons });

export function feasibilityChecklist(facts: ChecklistFacts): ChecklistItem[] {
  const { fleet } = facts;
  const loadUnknown = !fleet?.loadKnown;
  return facts.items.map((key) => {
    if (key === "driver") {
      if (loadUnknown) return item(key, "REQUIRES_VERIFICATION", ["The affected load is not verified."]);
      const choice = fleet!.replacement;
      if (choice) return item(key, "ELIGIBLE", [`${choice.id}: ${choice.remainingKg} kg free for ${fleet!.requiredKg} kg${choice.dutyMinutes !== null && choice.plannedMinutes !== null ? ` · ${choice.dutyMinutes} min duty for ${choice.plannedMinutes} min planned` : ""}.`]);
      const onlyUnknown = fleet!.drivers.some(({ reasons }) => reasons.length > 0 && reasons.every(({ kind }) => kind === "unknown"));
      return onlyUnknown ? item(key, "REQUIRES_VERIFICATION", ["Driver duty or transfer evidence needs refreshing."])
        : item(key, "INELIGIBLE", [fleet!.drivers.length ? "No driver passes the availability, duty and capacity checks." : "No driver is documented in this zone."]);
    }
    if (key === "vehicle") {
      if (loadUnknown) return item(key, "REQUIRES_VERIFICATION", ["The affected load is not verified."]);
      const choice = fleet!.replacement;
      if (choice) return item(key, "ELIGIBLE", [`${choice.vehicleId} (${choice.registration}) available · ${choice.vehicleCapacityKg} kg rated.`]);
      return item(key, "INELIGIBLE", [fleet!.partial.length ? `No single available vehicle can carry ${fleet!.requiredKg} kg. Partial capacity only.` : `No available vehicle has ${fleet!.requiredKg} kg free.`]);
    }
    if (key === "transfer") {
      if (fleet?.mode !== "transfer") return item(key, "ELIGIBLE", ["No load transfer is needed for this case."]);
      const transfer = fleet.transfer;
      if (!transfer) return item(key, "REQUIRES_VERIFICATION", ["Transfer location evidence is missing."]);
      if (!transfer.fresh) return item(key, "REQUIRES_VERIFICATION", [`${transfer.name} evidence is stale. Refresh the dispatch location.`]);
      const choice = fleet.replacement;
      const window = transfer.windowStart && transfer.windowEnd ? `${clockTime(transfer.windowStart)}–${clockTime(transfer.windowEnd)} window` : "No handover window constraint documented";
      if (!choice) return item(key, fleet.drivers.some(({ reasons }) => reasons.some(({ code }) => code === "window")) ? "INELIGIBLE" : "REQUIRES_VERIFICATION", [`${transfer.name}, ${transfer.transferBay} · ${window}. No receiving driver is eligible.`]);
      return item(key, "ELIGIBLE", [`${transfer.name}, ${transfer.transferBay} · ${fleet.requiredKg} kg · ${window} · ${transfer.handlingMinutes} min handling · departs ${clockTime(new Date(choice.departure))}.`]);
    }
    if (key === "route") {
      if (loadUnknown) return item(key, "REQUIRES_VERIFICATION", ["The affected load is not verified."]);
      const route = fleet!.recommendedRoute;
      if (route) return item(key, "ELIGIBLE", [`${route.id}: ${route.spec?.distanceKm} km · ${route.spec?.minutes} min · ${route.spec?.stops.join(" → ")}.`]);
      if (!fleet!.routes.length) return item(key, "INELIGIBLE", ["No alternative route is documented for this zone."]);
      return fleet!.routes.every(({ reasons }) => reasons.every(({ kind }) => kind === "unknown"))
        ? item(key, "REQUIRES_VERIFICATION", ["Routing details or fresh dispatch evidence are missing."])
        : item(key, "INELIGIBLE", ["No alternative route passes the payload, availability and deadline checks."]);
    }
    if (key === "window") {
      if (loadUnknown) return item(key, "REQUIRES_VERIFICATION", ["No delivery commitment can be checked without the load."], false);
      const schedule = (fleet!.recommendedRoute ?? fleet!.currentRoutes[0])?.arrivals ?? [];
      const checked = schedule.filter(({ deadline }) => deadline);
      if (!checked.length) return item(key, "REQUIRES_VERIFICATION", ["No delivery deadline or SLA is documented."], false);
      const late = checked.filter(({ meets }) => !meets);
      return late.length ? item(key, "INELIGIBLE", late.map(({ trackingId, arrival, deadline }) => `${trackingId} arrives ${clockTime(new Date(arrival))}, after ${clockTime(new Date(deadline!))}.`))
        : item(key, "ELIGIBLE", [`All ${checked.length} shipment${checked.length === 1 ? "" : "s"} arrive before their deadlines (${checked.map(({ trackingId, arrival, deadline }) => `${trackingId} ${clockTime(new Date(arrival))} by ${clockTime(new Date(deadline!))}`).join(", ")}).`]);
    }
    if (key === "hub") {
      if (facts.hubQueue) {
        const { priorityCount, availableSlots, destinationQueue } = facts.hubQueue;
        return priorityCount <= availableSlots ? item(key, "ELIGIBLE", [`${destinationQueue} has ${availableSlots} reserve slots for ${priorityCount} priority parcels.`])
          : item(key, "INELIGIBLE", [`Only ${availableSlots} reserve slots for ${priorityCount} priority parcels.`]);
      }
      if (fleet?.transfer) return fleet.transfer.fresh ? item(key, "ELIGIBLE", [`${fleet.transfer.name} ${fleet.transfer.transferBay} accepts the handover.`])
        : item(key, "REQUIRES_VERIFICATION", [`${fleet.transfer.name} evidence is stale.`]);
      return item(key, "REQUIRES_VERIFICATION", ["Verified hub capacity is not documented."], facts.categoryKey === "hub");
    }
    if (key === "redelivery") {
      const options = facts.providerOptions.filter(({ capability }) => capability === "redelivery" || capability === "pickup");
      if (options.length) return item(key, "ELIGIBLE", options.map(({ id }) => `${id} is available from the provider record.`));
      if (/attempts? exhausted|limit reached|final attempt/.test(facts.status)) return item(key, "INELIGIBLE", ["The documented attempt limit is reached."]);
      return item(key, "REQUIRES_VERIFICATION", ["No provider redelivery slot is documented."], false);
    }
    if (key === "claims") {
      if (facts.categoryKey === "missing") return item(key, "REQUIRES_VERIFICATION", ["Claims review follows the investigation outcome."], false);
      return facts.evidenceCount ? item(key, "ELIGIBLE", [`${facts.evidenceCount} evidence record${facts.evidenceCount === 1 ? "" : "s"} on file for the claims review.`])
        : item(key, "REQUIRES_VERIFICATION", ["Photos or an inspection report are outstanding."]);
    }
    if (key === "return") {
      if (/^(returned|returned to sender)$/.test(facts.status)) return item(key, "INELIGIBLE", ["The shipment is already returned."]);
      return facts.capabilities.includes("return") ? item(key, "ELIGIBLE", ["A merchant return instruction is recorded."])
        : item(key, "REQUIRES_VERIFICATION", ["No merchant return instruction is recorded."], false);
    }
    return facts.hasDraft ? item(key, "ELIGIBLE", ["Draft saved. Verify the recipient before sending."])
      : item(key, "REQUIRES_VERIFICATION", ["Generate a draft from the verified case facts."], false);
  });
}

/** Checklist items that the plan's own actions depend on. Only these can block approval. */
export function requiredItems(steps: Pick<PlanStep, "action">[]) {
  return new Set(steps.flatMap(({ action }) => action ? actionRegistry[action].requires : []));
}

export function feasibilityState(input: {
  checks: string[]; conditionState: FeasibilityState; checklist: ChecklistItem[]; steps: Pick<PlanStep, "action">[];
  accepted: boolean; approved: boolean; selectionIssues: string[];
}) {
  if (input.checks.length) return { state: "REQUIRES_REVIEW" as FeasibilityState, reason: input.checks.join(" ") };
  if (input.approved && input.selectionIssues.length) return { state: "REVALIDATION_REQUIRED" as FeasibilityState, reason: input.selectionIssues.join(" ") };
  if (input.accepted && input.selectionIssues.length) return { state: "INELIGIBLE" as FeasibilityState, reason: input.selectionIssues.join(" ") };
  if (input.conditionState !== "READY_FOR_APPROVAL") return { state: input.conditionState, reason: "" };
  const needed = requiredItems(input.steps);
  const relevant = input.checklist.filter(({ key }) => needed.has(key));
  const failed = relevant.find(({ status }) => status === "INELIGIBLE");
  if (failed) return { state: "INELIGIBLE" as FeasibilityState, reason: `${failed.label}: ${failed.reasons.join(" ")}` };
  const unknown = relevant.find(({ status, blocking }) => status === "REQUIRES_VERIFICATION" && blocking);
  if (unknown) return { state: "REQUIRES_REVERIFICATION" as FeasibilityState, reason: `${unknown.label}: ${unknown.reasons.join(" ")}` };
  return { state: "READY_FOR_APPROVAL" as FeasibilityState, reason: "" };
}

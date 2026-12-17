import type { FleetContext } from "./demo-fleet";
import { clockTime } from "./feasibility";
import { formatDuration } from "./sla";
/** "1 day", "2 days": the noun in singular or plural to match the count. */
const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;
import { planSteps, type CategoryKey, type MatrixCondition, type RecoveryCapability, type StepRef } from "./incident-taxonomy";

// LogiWise Recovery Option Registry + Feasibility Policy (business reference: "LogiWise Incident Category With Option").
// Incident Category → Specific Recovery Options → Individual Feasibility Checks → Best Feasible Recommendation
// → Operator Approval → Execution. This module is pure: the server evaluates it from verified evidence, and the
// browser uses the same definitions to show UNKNOWN feasibility when that evidence cannot be loaded.

export type OptionStatus = "FEASIBLE" | "REQUIRES_VERIFICATION" | "INELIGIBLE" | "NO_FEASIBLE_OPTION" | "UNKNOWN";
export type CheckStatus = "PASS" | "FAIL" | "UNKNOWN";
/** advisory: an unverified fact that is confirmed by an execution step, so it does not block approval. search: the candidate search completed and found nothing. */
export type CheckResult = { label: string; status: CheckStatus; detail: string; advisory?: boolean; search?: boolean };
export type ResourceView = "drivers" | "routes" | "transfer" | "hub" | "investigation" | "provider" | "service" | "evidence";
export type OptionKind = "recovery" | "reschedule" | "investigate" | "escalate" | "case";
export type RootCauseKey = "road-closure" | "route-disruption" | "traffic" | "weather" | "breakdown" | "driver" | "hub" | "recipient" | "unknown";
export type CaseActionKey = "REQUEST_INFORMATION" | "ASSIGN" | "RECLASSIFY" | "ESCALATE";

export const optionStatusLabels: Record<OptionStatus, string> = {
  FEASIBLE: "Feasible", REQUIRES_VERIFICATION: "Requires verification", INELIGIBLE: "Ineligible", NO_FEASIBLE_OPTION: "No feasible option", UNKNOWN: "Unknown",
};

export const rootCauseLabels: Record<RootCauseKey, string> = {
  "road-closure": "Road closure", "route-disruption": "Linehaul or route disruption", traffic: "Traffic congestion", weather: "Weather disruption",
  breakdown: "Vehicle breakdown", driver: "Driver unavailable", hub: "Hub congestion", recipient: "Recipient unavailable", unknown: "Unknown cause",
};

type Outcome = Omit<CheckResult, "label">;
const ok = (detail: string): Outcome => ({ status: "PASS", detail });
const no = (detail: string): Outcome => ({ status: "FAIL", detail });
const none = (detail: string): Outcome => ({ status: "FAIL", detail, search: true });
const unk = (detail: string): Outcome => ({ status: "UNKNOWN", detail });
const adv = (outcome: Outcome): Outcome => ({ ...outcome, advisory: outcome.status === "UNKNOWN" });

type Fleet = {
  mode: string; loadKnown: boolean; requiredKg: number; zone: string | null; fresh: boolean;
  shipments: { trackingId: string; weightKg: number; deadline: string | null; routeId: string }[];
  transfer: FleetContext["transfer"]; drivers: FleetContext["drivers"]; routes: FleetContext["candidates"]; currentRoutes: FleetContext["currentRoutes"];
  replacement: FleetContext["replacement"]; recommendedRoute: FleetContext["recommendedRoute"]; partial: FleetContext["partial"];
  breachPredicted: boolean; currentRouteFeasible: boolean; unknowns: string[];
};

/** Verified facts an option is checked against. Built on the server from the incident, fleet and source records. */
export type OptionContext = {
  categoryKey: CategoryKey;
  incidentNumber: string;
  trackingId: string;
  /** Description, customer impact and shipment status, lower case. */
  text: string;
  /** Description and customer impact only, used for the root cause. */
  causeText: string;
  shipmentStatus: string;
  incidentStatus: string;
  priority: string;
  slaRisk: string;
  slaMinutesRemaining: number | null;
  reportedHoursAgo: number | null;
  source: { event: string; facility: string; reason: string; eventAt: string; proofOfDelivery?: string } | null;
  evidenceCount: number;
  contactChannel: boolean;
  draftApproved: boolean;
  capabilities: RecoveryCapability[];
  providerOptions: { id: string; capability: string; detail: string }[];
  owner: string;
  /** Missing or conflicting case facts. While present, no option can be approved. */
  caseChecks: string[];
  completed: string[];
  fleet: Fleet | null;
  hubQueue: { hub: { id: string; name: string }; backlog: number; priorityCount: number; availableSlots: number; queueId: string; destinationQueue: string; supervisor: string; policy: string } | null;
  investigation: { hub: { id: string; name: string; team: string }; investigator: string; task: string; expectedNext: string } | null;
  service: { policyId: string; rule: string; owner: string; response: string } | null;
  secondary: string[];
  suggestedCategory: string | null;
  intakeSource: string | null;
};

type OptionDefinition = {
  id: "A" | "B" | "C" | "D" | "E";
  name: string;
  summary: string;
  kind: OptionKind;
  /** Feasibility requirements from the business reference, in the order evaluate returns them. */
  checks: string[];
  /** Root causes the option applies to. Omitted means every cause. */
  causes?: RootCauseKey[];
  notApplicable?: string;
  steps: StepRef[];
  views: ResourceView[];
  approval: string;
  /** Customer-safe wording of the strategy, used in drafts. */
  customer: string;
  caseAction?: { action: CaseActionKey; label: string };
  evaluate: (ctx: OptionContext) => Outcome[];
  impact?: (ctx: OptionContext) => string;
  uses?: (ctx: OptionContext) => string[];
};

type CategoryOptions = { order: OptionDefinition["id"][]; legacy: Record<string, OptionDefinition["id"]>; options: OptionDefinition[] };

// ---------------------------------------------------------------------------------------------
// Shared checks
// ---------------------------------------------------------------------------------------------
const has = (ctx: OptionContext, pattern: RegExp) => pattern.test(ctx.text);
const list = (items: string[]) => items.join(", ");
const time = (iso: string | null | undefined) => iso ? clockTime(new Date(iso)) : "—";
const owner = (ctx: OptionContext) => ok(`${ctx.owner} (documented playbook owner).`);
const operatorApproval = () => ok("Recorded human approval is required and captured by Approve selected plan.");
const trackingRef = (ctx: OptionContext) => ctx.trackingId ? ok(`Tracking reference ${ctx.trackingId}.`) : unk("No tracking reference is recorded.");
const statusKnown = (ctx: OptionContext) => ctx.shipmentStatus && !/^(unknown|not provided)$/i.test(ctx.shipmentStatus) ? ok(`Shipment status: ${ctx.shipmentStatus}.`) : unk("Current shipment status is not documented.");
const sourceScan = (ctx: OptionContext) => ctx.source ? ok(`${ctx.source.event} · ${ctx.source.facility} (${ctx.source.reason}).`) : unk("No matching tracking-source record was supplied.");
const sourceTime = (ctx: OptionContext) => ctx.source ? ok(`Source event recorded ${new Date(ctx.source.eventAt).toISOString().slice(0, 16).replace("T", " ")} UTC.`) : unk("No source timestamp is available.");
const lastLocation = (ctx: OptionContext) => ctx.source ? ok(`${ctx.source.facility} (${ctx.source.event}).`) : unk("The current parcel location is not verified.");
const photos = (ctx: OptionContext) => ctx.evidenceCount > 0 ? ok(`${plural(ctx.evidenceCount, "evidence file")} on the case.`) : has(ctx, /photo|inspection report/) ? ok("Photos or an inspection report are referenced in the report.") : unk("Photos or an inspection report are outstanding.");
const declaredValue = (ctx: OptionContext) => has(ctx, /value|rm\s?\d|declared/) ? ok("A declared value is documented in the report.") : unk("The declared item value is not documented.");
const claimsTerms = (ctx: OptionContext) => has(ctx, /claim|policy|terms/) ? ok("Claims terms are referenced in the report.") : unk("The applicable claims terms are not attached to the case.");
const merchantInstruction = (ctx: OptionContext) => ctx.capabilities.includes("return") ? ok("A merchant return instruction is recorded at the source.")
  : has(ctx, /merchant (?:instruction|approv|confirm)|seller instruct/) ? ok("A merchant instruction is documented in the report.") : unk("No merchant instruction is recorded.");
const recipientAgreed = (ctx: OptionContext, step: string) => has(ctx, /recipient (?:confirmed|agreed|accepts)|customer (?:confirmed|agreed)/)
  ? ok("The recipient's agreement is documented.") : adv(unk(`Not yet documented. Confirmed in “${step}” before the operational step runs.`));
const contact = (ctx: OptionContext) => ctx.contactChannel ? ok("A recipient email or WhatsApp number is on the draft.") : unk("No verified recipient contact channel is recorded.");
const deadlineKnown = (ctx: OptionContext) => {
  const deadlines = ctx.fleet?.shipments.filter(({ deadline }) => deadline) ?? [];
  if (deadlines.length) return ok(deadlines.map(({ trackingId, deadline }) => `${trackingId} due ${time(deadline)}`).join(" · ") + " MYT.");
  if (ctx.slaMinutesRemaining !== null) return ctx.slaMinutesRemaining < 0 ? ok(`SLA passed ${formatDuration(ctx.slaMinutesRemaining)} ago.`) : ok(`${formatDuration(ctx.slaMinutesRemaining)} of SLA remaining.`);
  return unk("No delivery deadline or SLA is documented.");
};
const provider = (ctx: OptionContext, capability: RecoveryCapability, label: string) => {
  const option = ctx.providerOptions.find((entry) => entry.capability === capability);
  if (option) return ok(`${option.id}: ${option.detail}`);
  return ctx.capabilities.includes(capability) ? unk(`${label} is supported, but no provider slot or reference is documented.`)
    : no(`${label} is not supported for the documented shipment state or provider permissions.`);
};
const done = (ctx: OptionContext, ...ids: string[]) => ids.some((id) => ctx.completed.includes(id));

// Fleet checks reuse the server's candidate assessment (drivers, vehicles, routes, transfer point, deadlines).
const loadVerified = (ctx: OptionContext) => !ctx.fleet?.loadKnown ? unk("The affected shipments and load are not verified in the fleet record.")
  : ok(`${plural(ctx.fleet.shipments.length, "shipment")}, ${ctx.fleet.requiredKg} kg: ${list(ctx.fleet.shipments.map(({ trackingId, weightKg }) => `${trackingId} ${weightKg} kg`))}.`);
const transferPoint = (ctx: OptionContext) => {
  const transfer = ctx.fleet?.transfer;
  if (!transfer) return unk("No transfer point is documented for this load.");
  if (!transfer.fresh) return unk(`${transfer.name} evidence is stale. Refresh the dispatch location.`);
  const window = transfer.windowStart && transfer.windowEnd ? ` · handover window ${time(transfer.windowStart)}–${time(transfer.windowEnd)}` : "";
  return ok(`${transfer.name}, ${transfer.transferBay}${window}.`);
};
const chosenDriver = (ctx: OptionContext) => ctx.fleet?.replacement ?? ctx.fleet?.drivers.find(({ status }) => status === "ELIGIBLE") ?? null;
function driverSearch(ctx: OptionContext) {
  const fleet = ctx.fleet;
  if (!fleet?.loadKnown) return unk("Verify the affected load before checking candidates.");
  const driver = chosenDriver(ctx);
  if (driver) return ok(`${driver.id} (${driver.name}) with ${driver.vehicleId} is eligible.`);
  if (!fleet.drivers.length) return none("No driver is documented in this zone.");
  if (fleet.drivers.every(({ reasons }) => reasons.every(({ kind }) => kind === "unknown"))) return unk("Candidate duty or transfer evidence needs refreshing.");
  return none(`No candidate passes: ${fleet.drivers.map(({ id, exclusions }) => `${id} – ${exclusions[0]}`).join("; ")}`);
}
/** One constraint across every candidate: the chosen candidate's value, or which candidates fail it. */
function driverCheck(ctx: OptionContext, codes: string[], pass: (driver: NonNullable<ReturnType<typeof chosenDriver>>) => string) {
  const fleet = ctx.fleet;
  if (!fleet?.loadKnown) return unk("Verify the affected load first.");
  const driver = chosenDriver(ctx);
  if (driver) return ok(pass(driver));
  const failing = fleet.drivers.filter(({ reasons }) => reasons.some(({ code, kind }) => kind === "fail" && codes.includes(code)));
  if (failing.length) return none(failing.map(({ id, reasons }) => `${id}: ${reasons.filter(({ code }) => codes.includes(code)).map(({ text }) => text).join(" ")}`).join(" "));
  const unknown = fleet.drivers.filter(({ reasons }) => reasons.some(({ code, kind }) => kind === "unknown" && codes.includes(code)));
  if (unknown.length) return unk(unknown.map(({ id, reasons }) => `${id}: ${reasons.filter(({ code }) => codes.includes(code)).map(({ text }) => text).join(" ")}`).join(" "));
  return fleet.drivers.length ? ok(`No candidate is excluded on this check (${fleet.drivers.length} checked).`) : none("No driver is documented in this zone.");
}
function routeSearch(ctx: OptionContext) {
  const fleet = ctx.fleet;
  if (!fleet?.loadKnown) return unk("Verify the affected load before checking routes.");
  const route = fleet.recommendedRoute;
  if (route?.spec) return ok(`${route.id} ${route.name}: ${route.spec.distanceKm} km · ${route.spec.minutes} min.`);
  if (!fleet.routes.length) return none("No alternative route is documented for this zone.");
  if (fleet.routes.every(({ reasons }) => reasons.every(({ kind }) => kind === "unknown"))) return unk("Routing details or fresh dispatch evidence are missing.");
  return none(`No route passes: ${fleet.routes.map(({ id, exclusions }) => `${id} – ${exclusions[0] ?? "not eligible"}`).join("; ")}`);
}
function routeCheck(ctx: OptionContext, codes: string[], pass: (route: NonNullable<Fleet["recommendedRoute"]>) => string) {
  const fleet = ctx.fleet;
  if (!fleet?.loadKnown) return unk("Verify the affected load first.");
  if (fleet.recommendedRoute) return ok(pass(fleet.recommendedRoute));
  const failing = fleet.routes.filter(({ reasons }) => reasons.some(({ code, kind }) => kind === "fail" && codes.includes(code)));
  if (failing.length) return none(failing.map(({ id, reasons }) => `${id}: ${reasons.filter(({ code }) => codes.includes(code)).map(({ text }) => text).join(" ")}`).join(" "));
  const unknown = fleet.routes.filter(({ reasons }) => reasons.some(({ code, kind }) => kind === "unknown" && codes.includes(code)));
  if (unknown.length) return unk(`${list(unknown.map(({ id }) => id))}: routing details or fresh evidence missing.`);
  return fleet.routes.length ? ok(`No route is excluded on this check (${fleet.routes.length} checked).`) : none("No alternative route is documented for this zone.");
}
const routeWindows = (ctx: OptionContext) => routeCheck(ctx, ["window"], (route) => route.arrivals.some(({ deadline }) => deadline)
  ? `Every shipment arrives in time on ${route.id}: ${route.arrivals.map(({ trackingId, arrival, deadline }) => `${trackingId} ${time(arrival)}${deadline ? ` by ${time(deadline)}` : ""}`).join(" · ")}.`
  : `${route.id} has no documented per-shipment deadline.`);
function currentRoute(ctx: OptionContext) {
  const fleet = ctx.fleet;
  if (rootCauseOf(ctx.causeText, ctx.source?.reason) === "road-closure") return no("The verified cause is a road closure on the assigned route. It cannot be used until reopened.");
  if (!fleet?.loadKnown || !fleet.currentRoutes.length) return unk("The current route and stop sequence are not verified.");
  if (fleet.currentRouteFeasible) return ok(`${list(fleet.currentRoutes.map(({ id }) => id))} still meets every documented deadline.`);
  const late = fleet.currentRoutes.flatMap(({ arrivals }) => arrivals).filter(({ meets }) => meets === false);
  return late.length ? no(late.map(({ trackingId, arrival, deadline }) => `${trackingId} would arrive ${time(arrival)}, after ${time(deadline)}`).join("; ") + ".")
    : unk("No delivery deadline is documented to check the current route against.");
}
const unsupportedFleet = (ctx: OptionContext, what: string) => !ctx.capabilities.includes("driver")
  ? unk(`${what} is not supported by the documented fleet record for this case. Confirm the current assignment with dispatch.`) : null;
/** When the first check cannot run, the remaining checks are unknown rather than failed. */
const unchecked = (first: Outcome | null, count: number) => first ? [first, ...Array.from({ length: count - 1 }, () => unk("Not checked until dispatch confirms the assignment."))] : null;
const transferImpact = (ctx: OptionContext) => {
  const driver = chosenDriver(ctx);
  const route = ctx.fleet?.recommendedRoute;
  if (!driver) return "No eligible receiving driver yet. Impact cannot be estimated.";
  return `${driver.id} departs ${ctx.fleet?.transfer?.name ?? "the transfer point"} ${time(driver.departure)} MYT${route ? ` on ${route.id}: ${route.arrivals.map(({ trackingId, arrival }) => `${trackingId} ${time(arrival)}`).join(" · ")}` : ""}.`;
};
const routeImpact = (ctx: OptionContext) => {
  const route = ctx.fleet?.recommendedRoute;
  if (!route?.spec) return "No verified route. Impact cannot be estimated.";
  const longest = Math.max(0, ...(ctx.fleet?.shipments.map(({ routeId }) => ctx.fleet?.currentRoutes.find(({ id }) => id === routeId)?.spec?.minutes ?? 0) ?? [0]));
  return `${route.id}: ${route.spec.minutes} min${longest ? ` (${route.spec.minutes - longest > 0 ? "+" : ""}${route.spec.minutes - longest} min vs current route)` : ""}${route.arrivals.length ? ` · ${route.arrivals.map(({ trackingId, arrival }) => `${trackingId} ${time(arrival)}`).join(" · ")}` : ""}.`;
};
const driverUses = (ctx: OptionContext) => { const driver = chosenDriver(ctx); return driver ? [`Driver ${driver.id} (${driver.name})`, `Vehicle ${driver.vehicleId} · ${driver.remainingKg} kg free`] : []; };
const routeUses = (ctx: OptionContext) => ctx.fleet?.recommendedRoute ? [`Route ${ctx.fleet.recommendedRoute.id}`] : [];
const transferUses = (ctx: OptionContext) => ctx.fleet?.transfer ? [`Transfer ${ctx.fleet.transfer.name}, ${ctx.fleet.transfer.transferBay}`] : [];
const splitCombined = (ctx: OptionContext) => {
  const fleet = ctx.fleet;
  if (!fleet?.loadKnown) return unk("Verify the affected load first.");
  const usable = fleet.drivers.filter(({ reasons }) => reasons.length > 0 && reasons.every(({ code }) => code === "capacity"));
  const total = usable.reduce((sum, { remainingKg }) => sum + remainingKg, 0);
  if (!usable.length) return none(chosenDriver(ctx) ? "A single eligible vehicle can carry the whole load; no split is needed." : "No vehicle with partial capacity passes the other checks.");
  return total >= fleet.requiredKg ? ok(`${total} kg combined across ${list(usable.map(({ vehicleId }) => vehicleId))} for ${fleet.requiredKg} kg.`)
    : no(`Only ${total} kg combined across ${list(usable.map(({ vehicleId }) => vehicleId))} for ${fleet.requiredKg} kg. Uncovered shipments must be escalated.`);
};
const splitAllocation = (ctx: OptionContext) => {
  const partial = ctx.fleet?.partial[0];
  return partial ? ok(`${partial.driverId} / ${partial.vehicleId} covers ${list(partial.covered)}; escalate ${list(partial.uncovered) || "none"}.`)
    : ctx.fleet?.loadKnown ? none("No partial allocation is available for these shipments.") : unk("Verify the affected load first.");
};
const splitPermission = (ctx: OptionContext) => ctx.capabilities.includes("split") ? ok("Split dispatch is supported for this load in the fleet record.") : no("Splitting is not permitted for this case.");
const hub = (ctx: OptionContext, pick: (queue: NonNullable<OptionContext["hubQueue"]>) => Outcome) => ctx.hubQueue ? pick(ctx.hubQueue) : unk("No verified hub queue, capacity or policy record is linked to this case.");
const noRoster = (what: string) => adv(unk(`${what} is not integrated in the demo data. Confirm it in the first plan step.`));

// ---------------------------------------------------------------------------------------------
// Option steps reused across categories
// ---------------------------------------------------------------------------------------------
const message: StepRef = ["APPROVE_MESSAGE", { optional: true }];
const escalateSteps: StepRef[] = ["ESCALATE_INCIDENT", message, "MONITOR_RECOVERY"];

const registry: Record<CategoryKey, CategoryOptions> = {
  // 1 ── Delay ─────────────────────────────────────────────────────────────────────────────────
  delay: {
    order: ["A", "B", "C", "D", "E"],
    legacy: { "breach-reroute": "A", "breach-no-route": "E", "monitor-eta": "D", "evidence-stale": "E" },
    options: [
      { id: "A", name: "Reroute delivery", summary: "Move the affected shipments to a verified alternative route.", kind: "recovery",
        causes: ["road-closure", "route-disruption", "traffic", "weather"], notApplicable: "Rerouting only helps when the route itself is disrupted.",
        checks: ["Alternative route", "Road accessibility", "Vehicle compatibility", "Stop sequence", "Delivery window per shipment", "Estimated duration"],
        evaluate: (ctx) => [routeSearch(ctx), routeCheck(ctx, ["availability", "unsupported"], (route) => `${route.id} is open in the ${ctx.fleet?.zone ?? "load"} zone.`),
          routeCheck(ctx, ["limit"], (route) => `${ctx.fleet?.requiredKg} kg within the ${route.spec?.maxPayloadKg} kg route limit.`),
          routeCheck(ctx, ["evidence"], (route) => route.spec?.stops.join(" → ") ?? "Stops documented."), routeWindows(ctx),
          routeCheck(ctx, ["evidence"], (route) => `${route.spec?.minutes} min · ${route.spec?.distanceKm} km.`)],
        impact: routeImpact, uses: routeUses, views: ["routes"], customer: "move your parcel to an alternative delivery route",
        steps: ["REVIEW_TRACKING", ["REROUTE", { after: "REVIEW_TRACKING" }], ["UPDATE_ETA", { after: "REROUTE" }], message, "MONITOR_DELIVERY"],
        approval: "Dispatcher approval. The server re-checks the route and every deadline at approval and before the TMS change." },
      { id: "B", name: "Reassign driver / vehicle", summary: "Hand the held assignment to an eligible driver and vehicle (resource failure only).", kind: "recovery",
        causes: ["breakdown", "driver"], notApplicable: "Reassignment applies only when a vehicle or driver failure caused the delay.",
        checks: ["Current assignment", "Driver availability", "Duty hours", "Vehicle capacity", "Handover time", "New route", "SLA"],
        evaluate: (ctx) => unchecked(unsupportedFleet(ctx, "Driver reassignment"), 7) ?? [loadVerified(ctx), driverSearch(ctx),
          driverCheck(ctx, ["duty"], (driver) => `${driver.dutyMinutes ?? "?"} min duty for ${driver.plannedMinutes ?? "?"} min planned.`),
          driverCheck(ctx, ["capacity"], (driver) => `${driver.remainingKg} kg free for ${ctx.fleet?.requiredKg} kg.`),
          driverCheck(ctx, ["window", "evidence"], (driver) => `${driver.transferTravelMinutes ?? "?"} min to the handover point.`), currentRoute(ctx), deadlineKnown(ctx)],
        impact: transferImpact, uses: driverUses, views: ["drivers", "routes"], customer: "assign your parcel to another driver",
        steps: ["REASSIGN_DRIVER", ["UPDATE_ETA", { after: "REASSIGN_DRIVER" }], message, "MONITOR_DELIVERY"],
        approval: "Dispatcher approval. The driver is re-checked at approval and before the fleet assignment." },
      { id: "C", name: "Expedite hub processing", summary: "Move documented priority parcels to a reserve sorting lane (hub-caused delay only).", kind: "recovery",
        causes: ["hub"], notApplicable: "Hub expediting applies only when the hub caused the delay.",
        checks: ["Hub backlog", "Priority lane", "Available slots", "Processing capacity", "Priority policy"],
        evaluate: (ctx) => [hub(ctx, (q) => ok(`${q.backlog} parcels queued in ${q.queueId}.`)), hub(ctx, (q) => ok(`${q.destinationQueue} at ${q.hub.name}.`)),
          hub(ctx, (q) => q.priorityCount <= q.availableSlots ? ok(`${q.availableSlots} slots for ${q.priorityCount} priority parcels.`) : no(`Only ${q.availableSlots} slots for ${q.priorityCount} priority parcels.`)),
          hub(ctx, () => noRoster("Lane processing rate")), hub(ctx, (q) => ok(q.policy))],
        views: ["hub"], customer: "prioritise your parcel at the sorting hub", uses: (ctx) => ctx.hubQueue ? [`Lane ${ctx.hubQueue.destinationQueue}`] : [],
        steps: ["VERIFY_HUB_QUEUE", "PRIORITISE_HUB_QUEUE", "MONITOR_HUB_QUEUE", message],
        approval: "Hub supervisor approval under the documented priority policy." },
      { id: "D", name: "Continue / reschedule delivery", summary: "Keep the current route if it still works, or agree a new delivery slot.", kind: "reschedule",
        checks: ["Current route still viable", "Expected recovery time", "Available delivery slot", "Deadline", "Customer or service constraints"],
        evaluate: (ctx) => [currentRoute(ctx), ctx.source ? ok(`Latest event: ${ctx.source.event} (${ctx.source.reason}).`) : unk("No source event gives a recovery time."),
          ctx.fleet?.currentRouteFeasible ? ok("Not needed while the current route meets the deadline.") : provider(ctx, "redelivery", "A new delivery slot"),
          deadlineKnown(ctx), has(ctx, /customer|recipient|appointment|commitment|must/) ? ok("Customer constraints are documented in the report.") : adv(unk("No customer constraint is documented."))],
        views: ["routes", "provider"], customer: "keep your delivery on its current plan or agree a new delivery slot",
        steps: ["REVIEW_TRACKING", ["RECORD_DECISION", { label: "Confirm continuation or record the agreed delivery slot" }], message, "MONITOR_DELIVERY"],
        approval: "Operator approval. A rescheduled slot must be agreed with the customer." },
      { id: "E", name: "Escalate / request updated ETA", summary: "Refresh tracking and escalate to the dispatch owner for an updated ETA.", kind: "escalate",
        checks: ["Incident owner", "Tracking evidence", "SLA threshold", "Dispatch / carrier response channel"],
        evaluate: (ctx) => [owner(ctx), sourceScan(ctx), deadlineKnown(ctx), ok("SwiftTrack dispatch desk via OMS case assignment (demo adapter).")],
        views: ["routes"], customer: "escalate your delivery to our dispatch team for an updated arrival time",
        steps: ["REVIEW_TRACKING", ["REFRESH_TRACKING", { after: "REVIEW_TRACKING" }], ...escalateSteps],
        approval: "Operator approval. The escalation owner receives the case." },
    ],
  },
  // 2 ── Vehicle breakdown ─────────────────────────────────────────────────────────────────────
  breakdown: {
    order: ["C", "A", "B", "D", "E"],
    legacy: { "full-reroute": "C", "full-current-route": "B", "partial-capacity": "D", "no-feasible": "E" },
    options: [
      { id: "A", name: "Replace vehicle", summary: "Send an available replacement vehicle to the transfer point and continue on the current route.", kind: "recovery",
        checks: ["Replacement vehicle operational status", "Capacity", "Location", "Availability", "Cargo compatibility", "ETA to transfer point", "Deadlines on the current route"],
        evaluate: (ctx) => [driverCheck(ctx, ["availability"], (driver) => `${driver.vehicleId} (${driver.registration}) is operational.`),
          driverCheck(ctx, ["capacity"], (driver) => `${driver.remainingKg} kg free for ${ctx.fleet?.requiredKg} kg.`), driverCheck(ctx, ["zone"], () => `In the ${ctx.fleet?.zone} zone.`),
          driverSearch(ctx), routeCheck(ctx, ["limit"], (route) => `Load within the ${route.spec?.maxVehicleCapacityKg} kg vehicle limit.`),
          driverCheck(ctx, ["window", "evidence"], (driver) => `Reaches ${ctx.fleet?.transfer?.name} in ${driver.transferTravelMinutes} min.`), currentRoute(ctx)],
        impact: transferImpact, uses: (ctx) => [...driverUses(ctx), ...transferUses(ctx)], views: ["drivers", "transfer"], customer: "send a replacement vehicle for your parcel",
        steps: ["PREPARE_TRANSFER", ["ALLOCATE_CAPACITY", { after: "PREPARE_TRANSFER" }], ["UPDATE_ETA", { after: "ALLOCATE_CAPACITY" }], message, "MONITOR_RECOVERY"],
        approval: "Dispatcher approval. Vehicle and transfer evidence are re-checked before each fleet step." },
      { id: "B", name: "Reassign driver", summary: "Hand the load to an eligible driver with their own vehicle on the current route.", kind: "recovery",
        checks: ["Driver availability", "Duty hours", "Licence / qualification", "Assigned vehicle", "Zone", "Existing assignments", "Deadlines on the current route"],
        evaluate: (ctx) => [driverSearch(ctx), driverCheck(ctx, ["duty"], (driver) => `${driver.dutyMinutes} min duty for ${driver.plannedMinutes} min planned.`),
          driverCheck(ctx, ["qualification"], (driver) => driver.qualification ?? "Verified."), driverCheck(ctx, ["availability"], (driver) => `${driver.vehicleId} is available.`),
          driverCheck(ctx, ["zone"], () => `Same ${ctx.fleet?.zone} zone.`), driverCheck(ctx, ["capacity"], (driver) => `${driver.remainingKg} kg free after existing loads.`), currentRoute(ctx)],
        impact: transferImpact, uses: (ctx) => [...driverUses(ctx), ...transferUses(ctx)], views: ["drivers", "transfer"], customer: "assign your parcel to another driver",
        steps: ["PREPARE_TRANSFER", ["REASSIGN_DRIVER", { after: "PREPARE_TRANSFER" }], ["UPDATE_ETA", { after: "REASSIGN_DRIVER" }], message, "MONITOR_RECOVERY"],
        approval: "Dispatcher approval. The driver is re-checked at approval and before the fleet assignment." },
      { id: "C", name: "Transfer entire load", summary: "Transfer the whole load at the hub to an eligible driver and vehicle, then run the fastest route that meets every deadline.", kind: "recovery",
        checks: ["Total shipment weight", "Remaining capacity", "Transfer bay", "Handling time", "Handover personnel", "Shipment custody", "New route", "Delivery windows"],
        evaluate: (ctx) => [loadVerified(ctx), driverCheck(ctx, ["capacity"], (driver) => `${driver.vehicleId}: ${driver.remainingKg} kg free for ${ctx.fleet?.requiredKg} kg.`), transferPoint(ctx),
          ctx.fleet?.transfer ? ok(`${ctx.fleet.transfer.handlingMinutes} min handling at ${ctx.fleet.transfer.transferBay}.`) : unk("Handling time is not documented."),
          driverSearch(ctx), ctx.fleet?.transfer?.fresh ? adv(unk("Physical handover scan is recorded during execution (Prepare transfer).")) : unk("No fresh custody record at the transfer point."),
          routeSearch(ctx), routeWindows(ctx)],
        impact: transferImpact, uses: (ctx) => [...driverUses(ctx), ...routeUses(ctx), ...transferUses(ctx)], views: ["drivers", "routes", "transfer"],
        customer: "transfer your parcel to another vehicle and driver and continue the delivery",
        steps: ["PREPARE_TRANSFER", ["REASSIGN_DRIVER", { after: "PREPARE_TRANSFER" }], ["REROUTE", { after: "REASSIGN_DRIVER" }], ["UPDATE_ETA", { after: "REROUTE" }], message, "MONITOR_RECOVERY"],
        approval: "Dispatcher approval. Driver, vehicle, transfer and route are re-checked at approval and before each execution step." },
      { id: "D", name: "Split load across vehicles", summary: "Allocate the shipments a partial vehicle can carry and escalate the rest.", kind: "recovery",
        checks: ["Split permission", "Shipment-level weights", "Combined available capacity", "Vehicle allocation", "Individual delivery windows"],
        evaluate: (ctx) => [splitPermission(ctx), loadVerified(ctx), splitCombined(ctx), splitAllocation(ctx), deadlineKnown(ctx)],
        uses: (ctx) => ctx.fleet?.partial[0] ? [`Partial ${ctx.fleet.partial[0].driverId} / ${ctx.fleet.partial[0].vehicleId}`] : [], views: ["drivers"],
        customer: "split the shipments across available vehicles",
        steps: ["SPLIT_LOAD", "ESCALATE_INCIDENT", message, "MONITOR_RECOVERY"], approval: "Dispatcher approval. Uncovered shipments are escalated." },
      { id: "E", name: "Reschedule / escalate", summary: "Escalate the affected shipments to the dispatcher with the verified gaps.", kind: "escalate",
        checks: ["Recoverable delivery window", "Affected shipments", "Escalation policy", "Owner"],
        evaluate: (ctx) => [deadlineKnown(ctx), loadVerified(ctx), ok("Escalate when no supported option remains or a commitment is at risk."), owner(ctx)],
        views: ["drivers", "routes"], customer: "escalate your delivery to our dispatch team", steps: escalateSteps, approval: "Operator approval. The escalation owner receives the case." },
    ],
  },
  // 3 ── Driver unavailable ────────────────────────────────────────────────────────────────────
  driver: {
    order: ["A", "B", "C", "D"],
    legacy: { reassign: "A", "no-feasible": "D" },
    options: [
      { id: "A", name: "Reassign replacement driver", summary: "Assign an eligible driver to the held assignment.", kind: "recovery",
        checks: ["Available drivers", "Duty status", "Driving qualification", "Vehicle compatibility", "Location", "Remaining duty hours"],
        evaluate: (ctx) => [driverSearch(ctx), driverCheck(ctx, ["availability"], () => "On duty and available."), driverCheck(ctx, ["qualification"], (driver) => driver.qualification ?? "Verified."),
          driverCheck(ctx, ["capacity"], (driver) => `${driver.vehicleId}: ${driver.remainingKg} kg free.`), driverCheck(ctx, ["zone"], () => `Same ${ctx.fleet?.zone} zone.`),
          driverCheck(ctx, ["duty"], (driver) => `${driver.dutyMinutes} min remaining for ${driver.plannedMinutes ?? "?"} min planned.`)],
        impact: transferImpact, uses: driverUses, views: ["drivers"], customer: "assign your parcel to another driver",
        steps: ["REASSIGN_DRIVER", ["UPDATE_ETA", { after: "REASSIGN_DRIVER" }], message, "MONITOR_RECOVERY"],
        approval: "Dispatcher approval. The driver is re-checked before the fleet assignment." },
      { id: "B", name: "Transfer assignment to another team", summary: "Hand the assignment to another depot team with a driver and vehicle.", kind: "recovery",
        checks: ["Team coverage", "Available driver and vehicle", "Existing workload", "Shipment handover", "Service area"],
        evaluate: (ctx) => [unk("No other team's roster is linked to this case."), driverSearch(ctx), driverCheck(ctx, ["capacity"], (driver) => `${driver.remainingKg} kg free.`),
          loadVerified(ctx), unk("The receiving team's service area is not documented.")],
        uses: driverUses, views: ["drivers"], customer: "hand your delivery to another team",
        steps: [["RECORD_DECISION", { label: "Record the receiving team's acceptance" }], ["REASSIGN_DRIVER", { after: "RECORD_DECISION" }], message, "MONITOR_RECOVERY"],
        approval: "Dispatcher and receiving team approval." },
      { id: "C", name: "Reschedule dispatch", summary: "Move the assignment to the next dispatch slot.", kind: "reschedule",
        checks: ["New dispatch slot", "Vehicle availability", "Delivery window", "SLA"],
        evaluate: (ctx) => [unk("No dispatch slot schedule is linked to this case."), adv(unk("The held vehicle is confirmed for the new slot when it is booked.")), currentRoute(ctx), deadlineKnown(ctx)],
        views: ["drivers"], customer: "reschedule your delivery to the next dispatch slot",
        steps: [["RECORD_DECISION", { label: "Record the rescheduled dispatch slot" }], message, "MONITOR_RECOVERY"], approval: "Dispatcher approval and customer agreement." },
      { id: "D", name: "Escalate staffing shortage", summary: "Escalate to the dispatcher when no eligible driver exists.", kind: "escalate",
        checks: ["Confirmed lack of eligible drivers", "Staffing / dispatcher authority", "Escalation owner"],
        evaluate: (ctx) => [!ctx.fleet?.loadKnown ? unk("Verify the load before confirming the shortage.") : chosenDriver(ctx) ? no(`${chosenDriver(ctx)!.id} is eligible, so there is no confirmed shortage.`)
          : ok(`All ${ctx.fleet.drivers.length} candidates are excluded.`), ok("SwiftTrack dispatcher has staffing authority."), owner(ctx)],
        views: ["drivers"], customer: "escalate your delivery to our dispatch team", steps: escalateSteps, approval: "Operator approval." },
    ],
  },
  // 4 ── Capacity shortage ─────────────────────────────────────────────────────────────────────
  capacity: {
    order: ["A", "B", "C", "D", "E"],
    legacy: { allocate: "A", split: "B", "no-feasible": "E" },
    options: [
      { id: "A", name: "Allocate spare vehicle", summary: "Allocate the whole load to one verified vehicle.", kind: "recovery",
        checks: ["Vehicle remaining capacity ≥ required load", "Operational status", "Location", "Availability", "Cargo restrictions"],
        evaluate: (ctx) => [driverCheck(ctx, ["capacity"], (driver) => `${driver.vehicleId}: ${driver.remainingKg} kg free for ${ctx.fleet?.requiredKg} kg.`),
          driverCheck(ctx, ["availability"], (driver) => `${driver.vehicleId} operational.`), driverCheck(ctx, ["zone"], () => `In the ${ctx.fleet?.zone} zone.`), driverSearch(ctx),
          routeCheck(ctx, ["limit"], (route) => `Within ${route.id}'s ${route.spec?.maxPayloadKg} kg limit.`)],
        impact: transferImpact, uses: (ctx) => [...driverUses(ctx), ...transferUses(ctx)], views: ["drivers", "transfer"], customer: "move your parcel to a vehicle with space",
        steps: ["PREPARE_TRANSFER", ["ALLOCATE_CAPACITY", { after: "PREPARE_TRANSFER" }], ["UPDATE_ETA", { optional: true, after: "ALLOCATE_CAPACITY" }], message, "MONITOR_RECOVERY"],
        approval: "Dispatcher approval. Capacity is re-checked before the allocation." },
      { id: "B", name: "Split shipments", summary: "Allocate covered shipments to a partial vehicle and escalate the rest.", kind: "recovery",
        checks: ["Split allowed", "Individual weight", "Vehicle assignments", "Combined capacity", "Each shipment deadline"],
        evaluate: (ctx) => [splitPermission(ctx), loadVerified(ctx), splitAllocation(ctx), splitCombined(ctx), deadlineKnown(ctx)],
        uses: (ctx) => ctx.fleet?.partial[0] ? [`Partial ${ctx.fleet.partial[0].driverId} / ${ctx.fleet.partial[0].vehicleId}`] : [], views: ["drivers"],
        customer: "split the shipments across available vehicles", steps: ["SPLIT_LOAD", "ESCALATE_INCIDENT", message, "MONITOR_RECOVERY"], approval: "Dispatcher approval." },
      { id: "C", name: "Reallocate existing fleet", summary: "Free capacity by moving lower-priority work off an assigned vehicle.", kind: "recovery",
        checks: ["Existing assignment priorities", "Capacity after reallocation", "Impact on other shipments", "Driver duty"],
        evaluate: (ctx) => [unk("Priorities of other assignments are not in the fleet record."), unk("Capacity after reallocation cannot be calculated without them."),
          unk("Impact on other customers' shipments is unverified."), driverCheck(ctx, ["duty"], (driver) => `${driver.dutyMinutes} min duty.`)],
        views: ["drivers"], customer: "rearrange our fleet to carry your parcel",
        steps: [["VERIFY_FACTS", { label: "Verify which assignments can be released" }], ["RECORD_DECISION", { label: "Record the approved reallocation", after: "VERIFY_FACTS" }], message, "MONITOR_RECOVERY"],
        approval: "Dispatcher approval for every affected assignment." },
      { id: "D", name: "Reschedule lower-priority loads", summary: "Move lower-priority shipments to the next capacity slot.", kind: "reschedule",
        checks: ["Permitted reschedule", "Customer / SLA commitments", "New capacity slot", "Approval"],
        evaluate: (ctx) => [unk("Which loads may be rescheduled is not documented."), deadlineKnown(ctx), unk("No later capacity slot is documented."), operatorApproval()],
        views: ["drivers"], customer: "reschedule part of the delivery",
        steps: [["RECORD_DECISION", { label: "Record the rescheduled shipments and new slot" }], message, "MONITOR_RECOVERY"], approval: "Dispatcher approval and customer agreement." },
      { id: "E", name: "Escalate capacity shortage", summary: "Escalate the uncovered load with the documented evidence.", kind: "escalate",
        checks: ["Documented uncovered load", "Unavailable alternatives", "Capacity owner"],
        evaluate: (ctx) => [!ctx.fleet?.loadKnown ? unk("The load is not verified.") : chosenDriver(ctx) ? no(`${chosenDriver(ctx)!.vehicleId} can carry the whole load.`) : ok(`${ctx.fleet.requiredKg} kg is uncovered.`),
          !ctx.fleet?.loadKnown ? unk("Candidates not checked.") : ok(`${ctx.fleet.drivers.filter(({ status }) => status !== "ELIGIBLE").length} of ${ctx.fleet.drivers.length} candidates excluded.`), owner(ctx)],
        views: ["drivers"], customer: "escalate your delivery to our dispatch team", steps: escalateSteps, approval: "Operator approval." },
    ],
  },
  // 5 ── Hub congestion ────────────────────────────────────────────────────────────────────────
  hub: {
    order: ["A", "B", "C", "D", "E"],
    legacy: { "priority-lane": "A", "lane-full": "E" },
    options: [
      { id: "A", name: "Priority sorting", summary: "Move documented priority parcels to the staffed reserve lane.", kind: "recovery",
        checks: ["Queue length", "Priority criteria", "Available sorting lane", "Staff capacity", "Processing time"],
        evaluate: (ctx) => [hub(ctx, (q) => ok(`${q.backlog} parcels in ${q.queueId}; ${q.priorityCount} documented priority.`)), hub(ctx, (q) => ok(q.policy)),
          hub(ctx, (q) => q.priorityCount <= q.availableSlots ? ok(`${q.destinationQueue}: ${q.availableSlots} slots for ${q.priorityCount}.`) : no(`${q.destinationQueue}: only ${q.availableSlots} slots for ${q.priorityCount}.`)),
          hub(ctx, (q) => /staffed/.test(q.policy) ? ok("The reserve lane is staffed under the policy.") : unk("Lane staffing is not documented.")), hub(ctx, () => noRoster("Lane processing rate"))],
        uses: (ctx) => ctx.hubQueue ? [`${ctx.hubQueue.queueId} → ${ctx.hubQueue.destinationQueue}`, ctx.hubQueue.supervisor] : [], views: ["hub"], customer: "prioritise your parcel at the sorting hub",
        steps: ["VERIFY_HUB_QUEUE", "PRIORITISE_HUB_QUEUE", "MONITOR_HUB_QUEUE", message], approval: "Hub supervisor approval under the documented priority policy." },
      { id: "B", name: "Allocate additional hub resources", summary: "Add staff or equipment to the congested lanes.", kind: "recovery",
        checks: ["Available staff", "Equipment", "Sorting capacity", "Shift constraints", "Authorisation"],
        evaluate: (ctx) => [unk("No staff roster is linked to the hub."), unk("Equipment availability is not documented."), hub(ctx, (q) => ok(`${q.availableSlots} reserve slots documented.`)),
          unk("Shift limits are not documented."), hub(ctx, (q) => ok(`${q.supervisor} can authorise.`))],
        views: ["hub"], customer: "add more staff to process your parcel",
        steps: [["RECORD_DECISION", { label: "Record the additional staff or equipment allocated" }], "MONITOR_HUB_QUEUE", message], approval: "Hub supervisor approval." },
      { id: "C", name: "Transfer to alternative hub", summary: "Send parcels to another hub that accepts them.", kind: "recovery",
        checks: ["Alternative hub acceptance", "Available capacity", "Transfer route", "Vehicle", "Cost", "Shipment windows"],
        evaluate: (ctx) => [unk("No alternative hub has confirmed acceptance."), unk("Alternative hub capacity is not documented."), unk("No transfer route is documented."),
          unk("No transfer vehicle is allocated."), adv(unk("Transfer cost is not documented.")), deadlineKnown(ctx)],
        views: ["hub"], customer: "process your parcel at another hub",
        steps: [["VERIFY_FACTS", { label: "Confirm the alternative hub's acceptance and capacity" }], ["RECORD_DECISION", { label: "Record the hub transfer", after: "VERIFY_FACTS" }], message, "MONITOR_HUB_QUEUE"],
        approval: "Both hub supervisors approve." },
      { id: "D", name: "Reschedule processing", summary: "Move processing to a later documented slot.", kind: "reschedule",
        checks: ["New processing slot", "Backlog clearance estimate", "SLA impact"],
        evaluate: (ctx) => [unk("No processing slot schedule is documented."), unk("No clearance estimate is documented."), deadlineKnown(ctx)],
        views: ["hub"], customer: "process your parcel in the next available slot",
        steps: [["RECORD_DECISION", { label: "Record the rescheduled processing slot" }], "MONITOR_HUB_QUEUE", message], approval: "Hub supervisor approval." },
      { id: "E", name: "Escalate hub bottleneck", summary: "Escalate when the documented backlog exceeds reserve capacity.", kind: "escalate",
        checks: ["Confirmed backlog", "Capacity deficit", "Responsible hub supervisor"],
        evaluate: (ctx) => [hub(ctx, (q) => ok(`${q.backlog} queued.`)), hub(ctx, (q) => q.priorityCount > q.availableSlots ? ok(`${q.priorityCount - q.availableSlots} priority parcels exceed the reserve lane.`) : no(`No deficit: ${q.availableSlots} slots cover ${q.priorityCount} priority parcels.`)),
          hub(ctx, (q) => ok(q.supervisor))],
        views: ["hub"], customer: "escalate the hub delay to the hub supervisor", steps: ["VERIFY_HUB_QUEUE", "ESCALATE_INCIDENT", "MONITOR_HUB_QUEUE", message], approval: "Operator approval." },
    ],
  },
  // 6 ── SLA escalation ────────────────────────────────────────────────────────────────────────
  sla: {
    order: ["A", "B", "C", "D"],
    legacy: { "threshold-met": "A", watch: "C" },
    options: [
      { id: "A", name: "Assign escalation owner", summary: "Escalate to the verified service owner under the documented policy.", kind: "escalate",
        checks: ["Valid SLA policy", "Incident severity", "Responsible team", "Escalation routing"],
        evaluate: (ctx) => [ctx.service ? ok(`${ctx.service.policyId}: ${ctx.service.rule}`) : unk("No applicable SLA policy is linked."),
          ["HIGH", "MEDIUM"].includes(ctx.priority) ? ok(`${ctx.priority} priority.`) : unk(`Priority is ${ctx.priority.toLowerCase().replaceAll("_", " ")}.`),
          ctx.service ? ok(ctx.service.owner) : unk("No service owner is documented."),
          ctx.slaMinutesRemaining === null ? unk("Time remaining is not documented.") : ctx.slaMinutesRemaining <= 240 ? ok(`${Math.round(ctx.slaMinutesRemaining)} min remaining meets the 4-hour threshold.`) : no(`${Math.round(ctx.slaMinutesRemaining / 60)} h remaining. The 4-hour threshold is not met yet.`)],
        uses: (ctx) => ctx.service ? [ctx.service.policyId, ctx.service.owner] : [], views: ["service"], customer: "escalate your delivery to our service team",
        steps: ["VERIFY_SLA_POLICY", "RECORD_SLA_ESCALATION", "MONITOR_SLA", message], approval: "Operator approval under the policy threshold." },
      { id: "B", name: "Activate urgent recovery plan", summary: "Run an operational recovery from the underlying incident.", kind: "recovery",
        checks: ["Verified SLA risk", "Eligible operational recovery strategy", "Required resources", "Approval"],
        evaluate: (ctx) => [ctx.slaRisk === "AT_RISK" || (ctx.slaMinutesRemaining ?? Infinity) <= 240 ? ok("The commitment is at risk.") : unk("SLA risk is not confirmed."),
          ctx.secondary.length ? unk(`Choose the recovery under the underlying incident (${list(ctx.secondary)}).`) : unk("No underlying incident category is identified."),
          unk("Resources depend on the underlying recovery."), operatorApproval()],
        views: ["service"], customer: "start an urgent recovery for your delivery",
        steps: ["VERIFY_SLA_POLICY", ["RECORD_DECISION", { label: "Record the urgent recovery plan and its owner" }], "MONITOR_SLA", message], approval: "Service owner approval." },
      { id: "C", name: "Request updated recovery ETA", summary: "Ask the responsible dispatcher for an updated ETA and watch the commitment.", kind: "investigate",
        checks: ["Current shipment / incident status", "Applicable ETA source", "Responsible dispatcher"],
        evaluate: (ctx) => [statusKnown(ctx), ctx.source ? ok("Synthetic tracking source.") : ctx.fleet?.loadKnown ? ok("Fleet route record.") : unk("No ETA source is linked."), owner(ctx)],
        views: ["service"], customer: "request an updated arrival time from our dispatcher",
        steps: ["VERIFY_SLA_POLICY", ["NOTIFY_STAFF", { label: "Request the updated recovery ETA from the dispatcher" }], "MONITOR_SLA", message], approval: "Operator approval." },
      { id: "D", name: "Escalate to supervisor / account team", summary: "Escalate a documented breach or risk to a supervisor.", kind: "escalate",
        checks: ["Policy threshold", "Escalation level", "Recipient authority", "Documented breach / risk"],
        evaluate: (ctx) => [ctx.service ? ok(ctx.service.rule) : unk("No policy threshold is linked."), ok("Supervisor / customer account team."), ctx.service ? ok(ctx.service.owner) : owner(ctx),
          ctx.slaRisk === "AT_RISK" || (ctx.slaMinutesRemaining ?? Infinity) < 0 ? ok("Breach or risk documented.") : unk("No breach or risk is documented.")],
        views: ["service"], customer: "escalate your delivery to a supervisor", steps: ["VERIFY_SLA_POLICY", "ESCALATE_INCIDENT", "MONITOR_SLA", message], approval: "Operator approval." },
    ],
  },
  // 7 ── Missing parcel ────────────────────────────────────────────────────────────────────────
  missing: {
    order: ["A", "B", "C", "E", "D"],
    legacy: { trace: "A", "pod-recorded": "C" },
    options: [
      { id: "A", name: "Trace from last scan", summary: "Trace the parcel from its last confirmed scan and custody record.", kind: "investigate",
        checks: ["Last confirmed scan", "Timestamp", "Hub", "Tracking history", "Custody record"],
        evaluate: (ctx) => [sourceScan(ctx), sourceTime(ctx), ctx.source ? ok(ctx.source.facility) : unk("Last hub unknown."), ctx.source ? ok(`${ctx.source.event} is the latest event; no later scan.`) : unk("No tracking history is available."),
          has(ctx, /handover|manifest|custody/) || ctx.investigation ? ok(ctx.investigation ? `Handover register at ${ctx.investigation.hub.name}.` : "Handover log referenced in the report.") : adv(unk("Custody record is retrieved in the trace step."))],
        views: ["investigation", "evidence"], customer: "trace your parcel from its last confirmed scan",
        steps: ["TRACE_PARCEL", ["REFRESH_TRACKING", { after: "TRACE_PARCEL" }], "CHECK_LAST_SCAN", ["CHECK_POD", { after: "CHECK_LAST_SCAN" }], "RECOVERY_REVIEW", message],
        approval: "Operator approval. No loss is confirmed until the trace and search are complete." },
      { id: "B", name: "Search last known hub / vehicle", summary: "Physically search the last known hub or vehicle with an assigned owner.", kind: "investigate",
        checks: ["Last known location", "Assigned search team", "Physical search access", "Asset records"],
        evaluate: (ctx) => [lastLocation(ctx), ctx.investigation ? ok(`${ctx.investigation.investigator} · ${ctx.investigation.hub.team}.`) : unk("No search team is assigned."),
          ctx.investigation ? ok(ctx.investigation.task) : unk("Search access is not documented."), ctx.investigation ? ok(`${ctx.investigation.hub.name} (${ctx.investigation.hub.id}).`) : unk("No asset record is linked.")],
        uses: (ctx) => ctx.investigation ? [ctx.investigation.investigator, ctx.investigation.hub.name] : [], views: ["investigation"], customer: "search the last facility that handled your parcel",
        steps: ["CHECK_LAST_SCAN", ["START_INVESTIGATION", { label: "Assign and record the physical search" }], "RECOVERY_REVIEW", message], approval: "Operator approval." },
      { id: "C", name: "Investigate handover / POD", summary: "Review handover logs and proof of delivery for conflicting evidence.", kind: "investigate",
        checks: ["Handover logs", "POD", "Driver / hub records", "Conflicting evidence"],
        evaluate: (ctx) => [has(ctx, /handover|manifest/) || ctx.investigation ? ok("Handover records are available.") : unk("Handover logs are not linked."),
          ctx.source?.proofOfDelivery ? ok(ctx.source.proofOfDelivery) : unk("No proof of delivery is returned by the source."), ctx.source ? ok(`${ctx.source.facility} records.`) : unk("No driver or hub record is linked."),
          ctx.source?.proofOfDelivery && has(ctx, /not (?:been )?received|missing|did not/) ? ok("POD conflicts with the customer's report.") : adv(unk("No conflict documented yet."))],
        views: ["evidence"], customer: "investigate the handover and delivery records",
        steps: [["CHECK_POD", { optional: false }], ["START_INVESTIGATION", { label: "Investigate the recorded handover" }], "RECOVERY_REVIEW", message], approval: "Operator approval." },
      { id: "D", name: "Open claims review", summary: "Refer the case to claims once the investigation is concluded.", kind: "escalate",
        checks: ["Investigation findings", "Claims policy", "Evidence requirements", "Eligibility", "Authorised reviewer"],
        evaluate: (ctx) => [done(ctx, "START_INVESTIGATION", "RECOVERY_REVIEW") ? ok("Investigation outcome recorded.") : unk("Claims review follows the investigation outcome."),
          claimsTerms(ctx), declaredValue(ctx), unk("Eligibility depends on the investigation outcome."), ok("SwiftTrack claims and inspections.")],
        views: ["evidence"], customer: "open a claims review for your parcel",
        steps: [["OPEN_CLAIMS_REVIEW", { optional: false }], "CLAIM_OUTCOME", message], approval: "Authorised claims reviewer. No compensation is promised." },
      { id: "E", name: "Escalate investigation", summary: "Escalate when the search is unresolved past the investigation policy.", kind: "escalate",
        checks: ["Search outcome", "Elapsed time", "Investigation policy", "Assigned supervisor"],
        evaluate: (ctx) => [done(ctx, "START_INVESTIGATION", "TRACE_PARCEL") ? ok("A search or trace is recorded.") : unk("No search outcome is recorded yet."),
          ctx.reportedHoursAgo !== null ? ok(`Reported ${Math.round(ctx.reportedHoursAgo)} h ago.`) : unk("Report time unknown."), ok("Escalate when the next facility search finds nothing."), owner(ctx)],
        views: ["investigation"], customer: "escalate the search for your parcel", steps: ["ESCALATE_INCIDENT", "RECOVERY_REVIEW", message], approval: "Operator approval." },
    ],
  },
  // 8 ── Damaged item ──────────────────────────────────────────────────────────────────────────
  damaged: {
    order: ["A", "D", "B", "C", "E"],
    legacy: { "evidence-on-file": "D", "evidence-outstanding": "A" },
    options: [
      { id: "A", name: "Inspect parcel", summary: "Inspect the parcel and record its condition before any claims decision.", kind: "investigate",
        checks: ["Damage photos", "Shipment ID", "Current location", "Inspector availability", "Parcel condition"],
        evaluate: (ctx) => [photos(ctx), trackingRef(ctx), lastLocation(ctx).status === "PASS" ? lastLocation(ctx) : statusKnown(ctx), noRoster("Inspector roster"),
          has(ctx, /broken|crush|crack|leak|dent|damag/) ? ok("Damage described in the report.") : unk("Parcel condition is not described.")],
        views: ["evidence"], customer: "inspect your parcel",
        steps: ["REVIEW_EVIDENCE", ["START_INSPECTION", { optional: false }], ["CONFIRM_OUTCOME", { label: "Record the inspection result" }], message], approval: "Operator approval." },
      { id: "B", name: "Isolate / hold shipment", summary: "Hold the parcel in safe storage while damage is confirmed.", kind: "recovery",
        checks: ["Confirmed damage / safety concern", "Storage availability", "Handling policy", "Authorisation"],
        evaluate: (ctx) => [photos(ctx).status === "PASS" || has(ctx, /leak|hazard|broken|shatter/) ? ok("Damage evidence or a safety concern is documented.") : unk("Damage is not confirmed."),
          noRoster("Storage space"), ok("Hold damaged parcels pending inspection."), operatorApproval()],
        views: ["evidence"], customer: "hold your parcel safely while we review the damage",
        steps: [["RECORD_DECISION", { label: "Place the parcel on hold and record its storage location" }], ["CONFIRM_OUTCOME", { label: "Record the hold release or next decision" }], message], approval: "Operator approval." },
      { id: "C", name: "Repack / continue delivery", summary: "Repack and continue only when policy allows and the item is fit to deliver.", kind: "recovery",
        checks: ["Actual item condition", "Repack permission", "Materials", "Handling staff", "Delivery suitability"],
        evaluate: (ctx) => [done(ctx, "START_INSPECTION") ? ok("Inspection recorded.") : unk("The item has not been inspected."), unk("Repacking is not permitted until policy confirms it."),
          noRoster("Packing materials"), noRoster("Handling staff"), done(ctx, "START_INSPECTION") ? ok("Inspection recorded.") : unk("Suitability depends on the inspection.")],
        views: ["evidence"], customer: "repack your item and continue the delivery",
        steps: [["RECORD_DECISION", { label: "Record the repack and condition check" }], "MONITOR_DELIVERY", message], approval: "Policy-permitted only. Operator approval." },
      { id: "D", name: "Claims / compensation review", summary: "Open a claims review with the evidence on file. No compensation is promised.", kind: "escalate",
        checks: ["Claim evidence", "Declared value", "Policy", "Claim deadline", "Authorised decision maker"],
        evaluate: (ctx) => [photos(ctx), declaredValue(ctx), claimsTerms(ctx), adv(unk("The claim filing deadline is checked by the claims reviewer.")), ok("SwiftTrack claims and inspections.")],
        views: ["evidence"], customer: "open a claims review for the damage",
        steps: ["REVIEW_EVIDENCE", "REVIEW_CLAIM", ["CLAIM_POLICY_REVIEW", { after: "REVIEW_CLAIM" }], "CLAIM_OUTCOME", message], approval: "Authorised claims reviewer. Compensation needs a separate decision." },
      { id: "E", name: "Return / replacement coordination", summary: "Coordinate a return or replacement with the merchant and customer.", kind: "recovery",
        checks: ["Merchant approval", "Customer instructions", "Return eligibility", "Available operational capacity"],
        evaluate: (ctx) => [merchantInstruction(ctx), has(ctx, /customer (?:wants|requests|asked)|replacement|refund/) ? ok("Customer request documented.") : unk("Customer instructions are not documented."),
          provider(ctx, "return", "Return to sender"), noRoster("Return lane capacity")],
        views: ["provider"], customer: "arrange a return or replacement with the merchant",
        steps: [["RECORD_DECISION", { label: "Record the merchant and customer instructions" }], ["ARRANGE_RETURN", { after: "RECORD_DECISION" }], "CONFIRM_OUTCOME", message], approval: "Merchant approval." },
    ],
  },
  // 9 ── Failed delivery ───────────────────────────────────────────────────────────────────────
  failed: {
    order: ["A", "B", "C", "D", "E"],
    legacy: { "attempt-remaining": "A", "attempts-exhausted": "D" },
    options: [
      { id: "A", name: "Schedule redelivery", summary: "Book the next eligible delivery attempt.", kind: "recovery",
        checks: ["Failure reason", "Remaining attempts", "Recipient agreement", "Valid address", "Available delivery slot", "Driver / route capacity"],
        evaluate: (ctx) => [sourceScan(ctx), exhausted(ctx) ? no("The documented attempt limit is reached.") : ctx.source ? ok(ctx.source.reason) : unk("Attempt history is not documented."),
          recipientAgreed(ctx, "Verify the delivery address and recipient instructions"), has(ctx, /address (?:incomplete|wrong|invalid)|unit missing/) ? no("The address is reported incomplete.") : adv(ok("No address problem is documented.")),
          provider(ctx, "redelivery", "Redelivery"), ctx.providerOptions.some(({ capability }) => capability === "redelivery") ? ok("The provider slot includes route capacity.") : unk("Route capacity for a new attempt is not documented.")],
        uses: (ctx) => ctx.providerOptions.filter(({ capability }) => capability === "redelivery").map(({ id }) => id), views: ["provider"], customer: "book another delivery attempt",
        steps: ["VERIFY_ADDRESS", ["SCHEDULE_REDELIVERY", { optional: false, after: "VERIFY_ADDRESS" }], "CONFIRM_DELIVERY_PLAN", message], approval: "Operator approval. Booked with the provider adapter." },
      { id: "B", name: "Arrange pickup point collection", summary: "Hold the parcel at a supported pickup point for collection.", kind: "recovery",
        checks: ["Supported pickup point", "Parcel location", "Storage window", "Recipient agreement"],
        evaluate: (ctx) => [provider(ctx, "pickup", "Pickup point collection"), lastLocation(ctx), noRoster("Pickup storage window"), recipientAgreed(ctx, "Verify the delivery address and recipient instructions")],
        uses: (ctx) => ctx.providerOptions.filter(({ capability }) => capability === "pickup").map(({ id }) => id), views: ["provider"], customer: "hold your parcel for collection at a pickup point",
        steps: ["VERIFY_ADDRESS", ["ARRANGE_PICKUP", { optional: false, after: "VERIFY_ADDRESS" }], "CONFIRM_DELIVERY_PLAN", message], approval: "Operator approval." },
      { id: "C", name: "Correct address / delivery instructions", summary: "Record a recipient-verified correction before the next attempt.", kind: "recovery",
        checks: ["Verified address", "Permitted modification", "Recipient confirmation", "Carrier / dispatcher support"],
        evaluate: (ctx) => [has(ctx, /correct(?:ed)? address|new address|postcode/) ? ok("A corrected address is documented.") : unk("No corrected address is documented."),
          ctx.capabilities.includes("correction") ? ok("Correction allowed before dispatch.") : no("Address changes are not permitted for this shipment state."),
          recipientAgreed(ctx, "Verify the delivery address and recipient instructions"), provider(ctx, "correction", "Address correction")],
        views: ["provider"], customer: "update your delivery address or instructions",
        steps: ["VERIFY_ADDRESS", ["REQUEST_CORRECTION", { optional: false, after: "VERIFY_ADDRESS" }], "CONFIRM_DELIVERY_PLAN", message], approval: "Recipient confirmation and operator approval." },
      { id: "D", name: "Return to sender", summary: "Return the parcel once attempts are exhausted or a valid return reason exists.", kind: "reschedule",
        checks: ["Attempts exhausted / valid return reason", "Merchant policy", "Return route", "Hub capacity"],
        evaluate: (ctx) => [exhausted(ctx) || has(ctx, /refus|return/) ? ok("Attempt limit reached or a return reason is documented.") : no("An attempt remains. Returning is not justified yet."),
          merchantInstruction(ctx), provider(ctx, "return", "Return to sender"), noRoster("Hub return capacity")],
        views: ["provider"], customer: "return your parcel to the sender",
        steps: ["CONFIRM_RETURN_REASON", ["ARRANGE_RETURN", { optional: false, after: "CONFIRM_RETURN_REASON" }], "RETURN_OUTCOME", message], approval: "Merchant instruction and operator approval." },
      { id: "E", name: "Escalate repeated failure", summary: "Escalate when attempts keep failing for an unresolved recipient issue.", kind: "escalate",
        checks: ["Attempt history", "Unresolved recipient issue", "SLA / policy threshold"],
        evaluate: (ctx) => [sourceScan(ctx), has(ctx, /unavailable|not home|refus|access/) || /recipient/i.test(ctx.source?.reason ?? "") ? ok("Recipient issue documented.") : unk("No recipient issue is documented."),
          exhausted(ctx) || has(ctx, /repeat|second|third|again/) ? ok("Repeated failure or attempt limit documented.") : no("This is not a repeated failure.")],
        views: ["provider"], customer: "escalate the delivery to our last-mile team", steps: ["ESCALATE_INCIDENT", message, "CONFIRM_DELIVERY_PLAN"], approval: "Operator approval." },
    ],
  },
  // 10 ── Wrong delivery ───────────────────────────────────────────────────────────────────────
  wrongDelivery: {
    order: ["A", "B", "C", "D"],
    legacy: { "pod-recorded": "A" },
    options: [
      { id: "A", name: "Verify proof of delivery", summary: "Check the POD, timestamp and recorded address against the customer's report.", kind: "investigate",
        checks: ["POD", "Delivery timestamp", "Recorded address", "Recipient confirmation", "Driver report"],
        evaluate: (ctx) => [ctx.source?.proofOfDelivery ? ok(ctx.source.proofOfDelivery) : unk("No POD is returned by the source."), sourceTime(ctx),
          /unit|address/i.test(ctx.source?.proofOfDelivery ?? "") ? ok("POD records the delivery location.") : unk("Recorded address is not in the POD."),
          has(ctx, /not received|different unit|wrong|did not/) ? ok("Customer reports a wrong delivery.") : unk("Customer report not documented."), noRoster("Driver statement")],
        views: ["evidence"], customer: "verify the delivery record with the driver and proof of delivery",
        steps: [["CHECK_POD", { optional: false }], "WRONG_DELIVERY_INVESTIGATION", ["CONFIRM_OUTCOME", { label: "Record the verified delivery location" }], message], approval: "Operator approval." },
      { id: "B", name: "Retrieve misdelivered parcel", summary: "Recover the parcel from the recorded location with consent.", kind: "recovery",
        checks: ["Verified actual location", "Assigned recovery personnel", "Access / consent", "Collection route", "Authority"],
        evaluate: (ctx) => [ctx.source?.proofOfDelivery ? ok(ctx.source.proofOfDelivery) : unk("Actual location unverified."), owner(ctx), unk("Consent from the occupant is not documented."), noRoster("Collection route"), operatorApproval()],
        views: ["evidence"], customer: "retrieve your parcel from where it was delivered",
        steps: ["WRONG_DELIVERY_INVESTIGATION", ["RECORD_DECISION", { label: "Record the retrieval from the recorded location" }], "CONFIRM_DELIVERY_PLAN", message], approval: "Operator approval with occupant consent." },
      { id: "C", name: "Arrange correct delivery", summary: "Deliver the recovered parcel to the correct address.", kind: "recovery",
        checks: ["Parcel successfully recovered", "Correct address", "Driver / vehicle capacity", "Delivery window"],
        evaluate: (ctx) => [done(ctx, "RECORD_DECISION") ? ok("Retrieval recorded.") : no("The parcel has not been recovered yet."),
          has(ctx, /unit|address/) ? ok("Correct destination documented.") : unk("Correct address not documented."), noRoster("Driver capacity"), deadlineKnown(ctx)],
        views: ["evidence"], customer: "deliver your parcel to the correct address",
        steps: ["VERIFY_ADDRESS", ["RECORD_DECISION", { label: "Record the corrected delivery booking" }], "CONFIRM_DELIVERY_PLAN", message], approval: "Operator approval." },
      { id: "D", name: "Claims / replacement review", summary: "Refer to claims if the parcel cannot be recovered.", kind: "escalate",
        checks: ["Investigation outcome", "Claims policy", "Merchant / customer authorisation"],
        evaluate: (ctx) => [done(ctx, "WRONG_DELIVERY_INVESTIGATION") ? ok("Investigation recorded.") : unk("Investigation outcome is pending."), claimsTerms(ctx), merchantInstruction(ctx)],
        views: ["evidence"], customer: "review a claim or replacement", steps: [["OPEN_CLAIMS_REVIEW", { optional: false }], "CLAIM_OUTCOME", message], approval: "Authorised claims reviewer." },
    ],
  },
  // 11 ── Wrong address ────────────────────────────────────────────────────────────────────────
  wrongAddress: {
    order: ["A", "B", "C", "D", "E"],
    legacy: { correctable: "A", locked: "B" },
    options: [
      { id: "A", name: "Correct delivery address", summary: "Apply the recipient-verified correction before dispatch.", kind: "recovery",
        checks: ["Verified new address", "Recipient confirmation", "Shipment state", "Allowed modification window"],
        evaluate: (ctx) => [has(ctx, /correct|postcode|new address/) ? ok("A corrected address or postcode is documented.") : unk("No corrected address is documented."),
          recipientAgreed(ctx, "Verify the delivery address and recipient instructions"), /address locked|out for delivery/.test(ctx.shipmentStatus.toLowerCase()) ? no(`Shipment is ${ctx.shipmentStatus}.`) : ok(`Shipment is ${ctx.shipmentStatus || "pre-dispatch"}.`),
          provider(ctx, "correction", "Address correction")],
        uses: (ctx) => ctx.providerOptions.filter(({ capability }) => capability === "correction").map(({ id }) => id), views: ["provider"], customer: "correct your delivery address",
        steps: ["VERIFY_ADDRESS", ["REQUEST_CORRECTION", { optional: false, after: "VERIFY_ADDRESS" }], "CONFIRM_DELIVERY_PLAN", message], approval: "Recipient confirmation and operator approval." },
      { id: "B", name: "Intercept parcel", summary: "Request a carrier intercept when the record is locked.", kind: "recovery",
        checks: ["Current location", "Carrier / TMS interception capability", "Dispatch stage", "Available personnel"],
        evaluate: (ctx) => [lastLocation(ctx), provider(ctx, "intercept", "Interception"), statusKnown(ctx), noRoster("Interception staff")],
        uses: (ctx) => ctx.providerOptions.filter(({ capability }) => capability === "intercept").map(({ id }) => id), views: ["provider"], customer: "intercept your parcel before delivery",
        steps: ["VERIFY_ADDRESS", ["REQUEST_INTERCEPT", { optional: false, after: "VERIFY_ADDRESS" }], "CONFIRM_DELIVERY_PLAN", message], approval: "Operator approval." },
      { id: "C", name: "Reroute to correct address", summary: "Move the parcel to a route that serves the corrected address.", kind: "recovery",
        checks: ["Valid corrected address", "Alternative route", "Driver / vehicle", "ETA", "Delivery windows"],
        evaluate: (ctx) => [has(ctx, /correct|postcode|new address/) ? ok("Corrected address documented.") : unk("No corrected address is documented."), routeSearch(ctx),
          ctx.fleet?.loadKnown ? ok("Current assigned vehicle.") : unk("Assigned vehicle not verified."), routeCheck(ctx, ["evidence"], (route) => `${route.spec?.minutes} min.`), routeWindows(ctx)],
        impact: routeImpact, uses: routeUses, views: ["routes"], customer: "move your parcel to a route serving the corrected address",
        steps: ["VERIFY_ADDRESS", ["REROUTE", { after: "VERIFY_ADDRESS" }], ["UPDATE_ETA", { after: "REROUTE" }], "CONFIRM_DELIVERY_PLAN", message], approval: "Dispatcher approval." },
      { id: "D", name: "Hold at hub / arrange collection", summary: "Hold the parcel at the hub until it is collected or corrected.", kind: "reschedule",
        checks: ["Hub location", "Storage capacity", "Pickup eligibility", "Recipient agreement"],
        evaluate: (ctx) => [lastLocation(ctx), noRoster("Hub storage capacity"), ctx.capabilities.includes("pickup") ? ok("Pickup supported.") : unk("Pickup eligibility is not documented."),
          recipientAgreed(ctx, "Verify the delivery address and recipient instructions")],
        views: ["provider"], customer: "hold your parcel at the hub for collection",
        steps: ["VERIFY_ADDRESS", ["RECORD_DECISION", { label: "Hold the parcel and record the collection arrangement" }], "CONFIRM_DELIVERY_PLAN", message], approval: "Operator approval." },
      { id: "E", name: "Escalate address issue", summary: "Escalate when correction and interception are both unsupported.", kind: "escalate",
        checks: ["Unsupported interception / correction", "Carrier rules", "Escalation owner"],
        evaluate: (ctx) => [ctx.capabilities.includes("correction") || ctx.capabilities.includes("intercept") ? no("Correction or interception is supported, so escalation is not needed.") : ok("Neither correction nor interception is supported."),
          statusKnown(ctx), owner(ctx)],
        views: ["provider"], customer: "escalate the address problem", steps: ["ESCALATE_INCIDENT", message, "CONFIRM_DELIVERY_PLAN"], approval: "Operator approval." },
    ],
  },
  // 12 ── Route problem ────────────────────────────────────────────────────────────────────────
  route: {
    order: ["B", "A", "C", "D", "E"],
    legacy: { reroute: "B", "no-route": "E" },
    options: [
      { id: "A", name: "Compare alternative routes", summary: "Record a verified comparison of candidate routes before any change.", kind: "investigate",
        checks: ["Road restrictions", "Candidate routes", "Stop sequence", "Distance", "Travel time", "Delivery windows"],
        evaluate: (ctx) => [has(ctx, /closure|restrict|blocked|road/) ? ok("Restriction documented in the report.") : unk("No road restriction is documented."),
          ctx.fleet?.routes.length ? ok(`${plural(ctx.fleet.routes.length, "candidate route")}: ${list(ctx.fleet.routes.map(({ id }) => id))}.`) : ctx.fleet?.loadKnown ? none("No candidate route is documented.") : unk("Verify the affected load first."),
          ctx.fleet?.routes.some(({ spec }) => spec?.stops.length) ? ok("Stop sequences documented.") : unk("Stop sequences missing."),
          ctx.fleet?.routes.some(({ spec }) => spec) ? ok("Distances documented.") : unk("Distances missing."), ctx.fleet?.routes.some(({ spec }) => spec) ? ok("Travel times documented.") : unk("Travel times missing."), deadlineKnown(ctx)],
        views: ["routes"], customer: "review alternative routes for your delivery",
        steps: ["VERIFY_ROUTE_ISSUE", ["REVIEW_RECOVERY", { label: "Record the verified route comparison" }], message], approval: "Operator approval." },
      { id: "B", name: "Reroute assigned vehicle", summary: "Move the shipments to the fastest route that meets every deadline.", kind: "recovery",
        checks: ["Eligible route", "Vehicle compatibility", "Driver duty", "TMS support", "Route approval"],
        evaluate: (ctx) => [routeSearch(ctx), routeCheck(ctx, ["limit"], (route) => `Within ${route.spec?.maxPayloadKg} kg payload.`), adv(unk("Driver duty is confirmed by dispatch before the TMS change.")),
          ctx.capabilities.includes("route") ? ok("TMS demo adapter supports rerouting.") : no("Rerouting is not supported for this case."), operatorApproval()],
        impact: routeImpact, uses: routeUses, views: ["routes"], customer: "move your parcel to a route that avoids the problem",
        steps: ["VERIFY_ROUTE_ISSUE", ["REROUTE", { after: "VERIFY_ROUTE_ISSUE" }], ["UPDATE_ETA", { after: "REROUTE" }], message, "MONITOR_DELIVERY"], approval: "Dispatcher approval. Re-checked before the TMS change." },
      { id: "C", name: "Adjust stop sequence", summary: "Re-order stops to protect the earliest deadlines.", kind: "recovery",
        checks: ["Stop-level deadline", "Location", "Road access", "Route duration", "Customer commitments"],
        evaluate: (ctx) => [ctx.fleet?.shipments.some(({ deadline }) => deadline) ? deadlineKnown(ctx) : unk("No stop-level deadlines are documented."),
          ctx.fleet?.loadKnown ? ok("Stops documented in the fleet record.") : unk("Stops not verified."), has(ctx, /closure|restrict|blocked/) ? unk("Access to some stops is restricted.") : ok("No access restriction documented."),
          ctx.fleet?.currentRoutes.some(({ spec }) => spec) ? ok("Route duration documented.") : unk("Route duration missing."), has(ctx, /commitment|appointment|must/) ? ok("Commitments documented.") : adv(unk("No customer commitment documented."))],
        views: ["routes"], customer: "re-order the delivery stops",
        steps: ["VERIFY_ROUTE_ISSUE", ["RECORD_DECISION", { label: "Record the approved stop sequence" }], message, "MONITOR_DELIVERY"], approval: "Dispatcher approval." },
      { id: "D", name: "Reassign route to another vehicle", summary: "Give the route to another eligible driver and vehicle.", kind: "recovery",
        checks: ["Replacement driver / vehicle", "Capacity", "Zone", "Handover feasibility", "Shipment deadline"],
        evaluate: (ctx) => unchecked(unsupportedFleet(ctx, "Driver reassignment"), 5) ?? [driverSearch(ctx), driverCheck(ctx, ["capacity"], (driver) => `${driver.remainingKg} kg free.`),
          driverCheck(ctx, ["zone"], () => `Same ${ctx.fleet?.zone} zone.`), unk("Handover point is not documented for a route problem."), deadlineKnown(ctx)],
        views: ["drivers"], customer: "assign your delivery to another vehicle",
        steps: ["VERIFY_ROUTE_ISSUE", ["RECORD_DECISION", { label: "Record the reassigned vehicle and handover" }], message, "MONITOR_DELIVERY"], approval: "Dispatcher approval." },
      { id: "E", name: "Reschedule / escalate", summary: "Escalate when no timely feasible route exists.", kind: "escalate",
        checks: ["No timely feasible route", "Relevant SLA", "Dispatch authority"],
        evaluate: (ctx) => [!ctx.fleet?.loadKnown ? unk("Routes not checked.") : ctx.fleet.recommendedRoute ? no(`${ctx.fleet.recommendedRoute.id} is feasible.`) : ok("No candidate route meets the deadlines."), deadlineKnown(ctx), owner(ctx)],
        views: ["routes"], customer: "escalate the route problem to our dispatch team", steps: ["VERIFY_ROUTE_ISSUE", ...escalateSteps], approval: "Operator approval." },
    ],
  },
  // 13 ── Address query ────────────────────────────────────────────────────────────────────────
  addressQuery: {
    order: ["A", "B", "C", "D"],
    legacy: { clarify: "A" },
    options: [
      { id: "A", name: "Contact recipient for confirmation", summary: "Ask the recipient for the missing address detail.", kind: "investigate",
        checks: ["Available contact channel", "Order reference", "Conflicting / missing address fields"],
        evaluate: (ctx) => [contact(ctx), trackingRef(ctx), has(ctx, /unit|address|postcode|landmark|detail/) ? ok("The missing detail is identified in the report.") : unk("The missing field is not identified.")],
        views: ["provider"], customer: "confirm the missing address detail with you",
        steps: [message, ["VERIFY_ADDRESS", { label: "Record the recipient-confirmed detail" }], "CONFIRM_DELIVERY_PLAN"], approval: "Operator approval." },
      { id: "B", name: "Verify address against order source", summary: "Compare with the marketplace or order record.", kind: "investigate",
        checks: ["Marketplace / OMS / booking address", "Source timestamp", "Recipient confirmation"],
        evaluate: (ctx) => [unk("OMS / marketplace order source is not connected."), sourceTime(ctx), recipientAgreed(ctx, "Verify against the order source")],
        views: ["provider"], customer: "check your address against the order record",
        steps: [["VERIFY_ADDRESS", { label: "Verify against the order source" }], "CONFIRM_DELIVERY_PLAN", message], approval: "Operator approval." },
      { id: "C", name: "Update permitted address fields", summary: "Apply a verified correction to the fields that may change.", kind: "recovery",
        checks: ["Verified corrected address", "Current shipment stage", "Change permission"],
        evaluate: (ctx) => [has(ctx, /correct|confirmed address|new address/) ? ok("Corrected address documented.") : unk("No verified correction yet."), statusKnown(ctx), provider(ctx, "correction", "Address correction")],
        views: ["provider"], customer: "update your address details",
        steps: ["VERIFY_ADDRESS", ["REQUEST_CORRECTION", { optional: false, after: "VERIFY_ADDRESS" }], "CONFIRM_DELIVERY_PLAN", message], approval: "Operator approval." },
      { id: "D", name: "Hold / escalate until confirmed", summary: "Hold the next attempt until the address is reliably confirmed.", kind: "escalate",
        checks: ["Missing reliable confirmation", "Handling policy", "Responsible operator"],
        evaluate: (ctx) => [has(ctx, /confirmed address|recipient confirmed/) ? no("The address is already confirmed.") : ok("No reliable confirmation yet."), ok("Hold until the recipient confirms."), owner(ctx)],
        views: ["provider"], customer: "hold the delivery until your address is confirmed",
        steps: [["RECORD_DECISION", { label: "Hold the next attempt and record the follow-up" }], message, "CONFIRM_DELIVERY_PLAN"], approval: "Operator approval." },
    ],
  },
  // 14 ── Returned parcel ──────────────────────────────────────────────────────────────────────
  returned: {
    order: ["A", "B", "C", "D"],
    legacy: { "return-path": "A" },
    options: [
      { id: "A", name: "Continue return to sender", summary: "Complete the return under the merchant instruction.", kind: "recovery",
        checks: ["Valid return instruction", "Current parcel location", "Return route", "Hub / vehicle capacity"],
        evaluate: (ctx) => [merchantInstruction(ctx), lastLocation(ctx), provider(ctx, "return", "Return to sender"), noRoster("Return lane capacity")],
        views: ["provider"], customer: "return your parcel to the sender",
        steps: ["CONFIRM_RETURN_REASON", ["ARRANGE_RETURN", { optional: false, after: "CONFIRM_RETURN_REASON" }], "RETURN_OUTCOME", message], approval: "Operator approval." },
      { id: "B", name: "Review redelivery", summary: "Redeliver if the return is reversible and both parties agree.", kind: "recovery",
        checks: ["Return not irreversible", "Merchant approval", "Recipient agreement", "Delivery eligibility"],
        evaluate: (ctx) => [/^returned/.test(ctx.shipmentStatus.toLowerCase()) ? no("The parcel is already returned.") : ok("The return is not complete."), merchantInstruction(ctx),
          has(ctx, /recipient (?:agreed|confirmed|wants)/) ? ok("Recipient agreement documented.") : unk("Recipient agreement is not documented."), provider(ctx, "redelivery", "Redelivery")],
        views: ["provider"], customer: "arrange a new delivery attempt",
        steps: ["REVIEW_RETURN", ["SCHEDULE_REDELIVERY", { optional: false, after: "REVIEW_RETURN" }], "RETURN_OUTCOME", message], approval: "Merchant and recipient agreement." },
      { id: "C", name: "Redirect to approved collection point", summary: "Redirect to a pickup point when the policy allows it.", kind: "recovery",
        checks: ["Policy allows redirection", "Pickup point availability", "Route", "Recipient agreement"],
        evaluate: (ctx) => [unk("The redirection policy is not documented."), provider(ctx, "pickup", "Pickup point"), noRoster("Redirection route"), recipientAgreed(ctx, "Review return eligibility")],
        views: ["provider"], customer: "redirect your parcel to a collection point",
        steps: ["REVIEW_RETURN", ["ARRANGE_PICKUP", { optional: false, after: "REVIEW_RETURN" }], "RETURN_OUTCOME", message], approval: "Operator approval." },
      { id: "D", name: "Verify merchant handover", summary: "Confirm the merchant received the returned parcel.", kind: "investigate",
        checks: ["Return tracking", "Receiving location", "POD / handover record"],
        evaluate: (ctx) => [sourceScan(ctx), has(ctx, /merchant received|returned to sender|warehouse/) ? ok("Receiving location documented.") : unk("Receiving location is not documented."),
          ctx.source?.proofOfDelivery ? ok(ctx.source.proofOfDelivery) : unk("No handover record is returned.")],
        views: ["evidence"], customer: "confirm the merchant received the return",
        steps: [["VERIFY_FACTS", { label: "Verify the return tracking and merchant handover" }], "RETURN_OUTCOME", message], approval: "Operator approval." },
    ],
  },
  // 15 ── Delivery refused ─────────────────────────────────────────────────────────────────────
  refused: {
    order: ["B", "A", "C", "D"],
    legacy: { "merchant-instruction": "B", "await-instruction": "D" },
    options: [
      { id: "A", name: "Confirm refusal reason", summary: "Confirm a credible refusal event and the recipient's reason.", kind: "investigate",
        checks: ["Credible refusal event", "Recipient feedback", "Delivery attempt record"],
        evaluate: (ctx) => [/refus/i.test(ctx.source?.reason ?? "") || has(ctx, /refus/) ? ok(ctx.source?.reason ?? "Refusal reported.") : unk("No refusal event is recorded."),
          has(ctx, /changed|no longer|damage|charge|fee|reason/) ? ok("Recipient's reason documented.") : unk("Recipient feedback is not documented."), sourceScan(ctx)],
        views: ["evidence"], customer: "confirm why the delivery was refused",
        steps: ["CONFIRM_RETURN_REASON", ["RECORD_DECISION", { label: "Record the confirmed reason and next instruction" }], message], approval: "Operator approval." },
      { id: "B", name: "Return to sender", summary: "Return the parcel under the merchant instruction.", kind: "recovery",
        checks: ["Merchant instructions", "Return policy", "Return route", "Capacity"],
        evaluate: (ctx) => [merchantInstruction(ctx), ok("Refused parcels return under the merchant instruction."), provider(ctx, "return", "Return to sender"), noRoster("Return lane capacity")],
        uses: (ctx) => ctx.providerOptions.filter(({ capability }) => capability === "return").map(({ id }) => id), views: ["provider"], customer: "return the parcel to the sender",
        steps: ["CONFIRM_RETURN_REASON", "REVIEW_RETURN", ["ARRANGE_RETURN", { optional: false, after: "REVIEW_RETURN" }], "RETURN_OUTCOME", message], approval: "Merchant instruction and operator approval." },
      { id: "C", name: "Offer eligible redelivery", summary: "Redeliver if the recipient reconsiders and the merchant agrees.", kind: "recovery",
        checks: ["Recipient reconsiders", "Merchant approval", "Attempt eligibility", "Available delivery slot"],
        evaluate: (ctx) => [has(ctx, /reconsider|now accept|wants the parcel/) ? ok("Recipient reconsidered.") : unk("The recipient has not reconsidered."), merchantInstruction(ctx),
          /^(returned|returned to sender)$/i.test(ctx.shipmentStatus) ? no("The parcel is already returned.") : ok("No return completed yet."), provider(ctx, "redelivery", "Redelivery")],
        views: ["provider"], customer: "offer a new delivery if you would like the parcel",
        steps: ["CONFIRM_RETURN_REASON", ["SCHEDULE_REDELIVERY", { optional: false, after: "CONFIRM_RETURN_REASON" }], "RETURN_OUTCOME", message], approval: "Merchant and recipient agreement." },
      { id: "D", name: "Hold / request merchant instructions", summary: "Hold the parcel while the merchant decides.", kind: "reschedule",
        checks: ["Storage availability", "Handling policy", "Merchant contact / authority"],
        evaluate: (ctx) => [noRoster("Storage space"), ok("Hold refused parcels pending the merchant instruction."), has(ctx, /merchant|seller/) ? ok("Merchant documented.") : unk("Merchant contact is not documented.")],
        views: ["provider"], customer: "hold your parcel while we contact the merchant",
        steps: ["CONFIRM_RETURN_REASON", ["REVIEW_RETURN", { label: "Obtain the merchant instruction" }], "RETURN_OUTCOME", message], approval: "Operator approval." },
    ],
  },
  // 16 ── Routine enquiry ──────────────────────────────────────────────────────────────────────
  enquiry: {
    order: ["B", "A", "D", "C"],
    legacy: { answer: "B" },
    options: [
      { id: "A", name: "Verify tracking / shipment status", summary: "Check the tracking record before answering.", kind: "investigate",
        checks: ["Valid tracking reference", "Current status", "Source timestamp"],
        evaluate: (ctx) => [trackingRef(ctx), statusKnown(ctx), sourceTime(ctx)],
        views: ["evidence"], customer: "check your shipment status", steps: ["REVIEW_TRACKING", "RECORD_GUIDANCE", message], approval: "Operator approval." },
      { id: "B", name: "Provide verified status update", summary: "Answer with confirmed facts through an approved message.", kind: "recovery",
        checks: ["Confirmed facts", "Appropriate recipient / channel", "Message approval"],
        evaluate: (ctx) => [ctx.source ? ok(`${ctx.source.event} · ${ctx.source.facility}.`) : statusKnown(ctx), contact(ctx), ok("Drafts are approved before external compose.")],
        views: ["evidence"], customer: "send you a verified status update", steps: ["RECORD_GUIDANCE", "APPROVE_MESSAGE"], approval: "Message approval before sending." },
      { id: "C", name: "Escalate newly discovered issue", summary: "Open the right workflow if the enquiry reveals an incident.", kind: "escalate",
        checks: ["New verified incident evidence", "Applicable category", "Responsible team"],
        evaluate: (ctx) => [ctx.secondary.length ? ok(`Signals: ${list(ctx.secondary)}.`) : no("No new incident signal is documented."), ctx.secondary.length ? ok(ctx.secondary[0]) : unk("No category applies."), owner(ctx)],
        views: ["evidence"], customer: "escalate the issue you raised",
        steps: [["RECORD_DECISION", { label: "Record the new issue and its category" }], "ESCALATE_INCIDENT", message], approval: "Operator approval." },
      { id: "D", name: "Close enquiry", summary: "Close once the answer is recorded and nothing is outstanding.", kind: "reschedule",
        checks: ["Answer provided / recorded", "No outstanding follow-up"],
        evaluate: (ctx) => [ctx.draftApproved || done(ctx, "APPROVE_MESSAGE") ? ok("Answer approved.") : no("No answer is recorded yet."), ctx.secondary.length ? no(`Follow-up needed: ${list(ctx.secondary)}.`) : ok("Nothing outstanding.")],
        views: ["evidence"], customer: "close your enquiry", steps: ["RECORD_GUIDANCE", "CONFIRM_OUTCOME"], approval: "Operator approval." },
    ],
  },
  // 17 ── Damaged packaging ────────────────────────────────────────────────────────────────────
  packaging: {
    order: ["A", "C", "B", "D"],
    legacy: { cosmetic: "A", "contents-suspected": "C" },
    options: [
      { id: "A", name: "Inspect external packaging", summary: "Record the packaging and seal condition.", kind: "investigate",
        checks: ["Photos", "Seal condition", "Parcel ID", "Inspection staff"],
        evaluate: (ctx) => [photos(ctx), has(ctx, /seal|torn|scuff|dent|mark/) ? ok("Packaging condition described.") : unk("Seal condition not described."), trackingRef(ctx), noRoster("Inspection staff")],
        views: ["evidence"], customer: "inspect the packaging",
        steps: [["REVIEW_EVIDENCE", { label: "Inspect the external packaging" }], "RECORD_GUIDANCE", message], approval: "Operator approval." },
      { id: "B", name: "Repack parcel", summary: "Repack when the item is verified intact and repacking is allowed.", kind: "recovery",
        checks: ["Item condition verified", "Repacking allowed", "Suitable materials", "Handling staff"],
        evaluate: (ctx) => [has(ctx, /intact|undamaged|cosmetic/) ? ok("Contents reported intact.") : unk("Item condition is not verified."), unk("Repacking permission is not documented."), noRoster("Packing materials"), noRoster("Handling staff")],
        views: ["evidence"], customer: "repack your parcel", steps: [["RECORD_DECISION", { label: "Record the repack" }], "MONITOR_DELIVERY", message], approval: "Operator approval." },
      { id: "C", name: "Hold for content inspection", summary: "Hold the parcel when internal damage is suspected.", kind: "investigate",
        checks: ["Suspected internal damage", "Inspection capability", "Safe storage"],
        evaluate: (ctx) => [has(ctx, /broken|crack|leak|rattl|contents damaged/) && !has(ctx, /intact/) ? ok("Internal damage suspected.") : no("No internal damage is suspected."), noRoster("Inspection capability"), noRoster("Storage space")],
        views: ["evidence"], customer: "hold your parcel for a content inspection",
        steps: [["REQUEST_EVIDENCE", { label: "Request photos and hold for content inspection" }], ["CONFIRM_OUTCOME", { label: "Record the content inspection result" }], message], approval: "Operator approval." },
      { id: "D", name: "Escalate to damaged item investigation", summary: "Move to the damaged-item workflow when content damage is credible.", kind: "escalate",
        checks: ["Verified or credible content damage evidence", "Inspection result"],
        evaluate: (ctx) => [photos(ctx).status === "PASS" && has(ctx, /broken|crack|leak|damaged item|contents damaged/) ? ok("Credible content damage.") : unk("Content damage is not evidenced."),
          done(ctx, "CONFIRM_OUTCOME", "REVIEW_EVIDENCE") ? ok("Inspection recorded.") : unk("No inspection result yet.")],
        views: ["evidence"], customer: "investigate possible damage to the contents", steps: ["REVIEW_EVIDENCE", ["REVIEW_CLAIM", { optional: false }], message], approval: "Operator approval." },
    ],
  },
  // 18 ── Other / unknown ──────────────────────────────────────────────────────────────────────
  other: {
    order: ["A", "B", "C", "D"],
    legacy: {},
    options: [
      { id: "A", name: "Request missing evidence", summary: "Ask the reporter for the fields needed to classify the case.", kind: "case",
        checks: ["Original incident description", "Required missing fields", "Source / reporter"],
        evaluate: (ctx) => [ctx.text.trim().length > 12 ? ok("Description recorded.") : unk("The description is too short."), ok(ctx.caseChecks.length ? ctx.caseChecks.join(" ") : "Category and supporting evidence."),
          ctx.intakeSource ? ok(ctx.intakeSource) : unk("The reporter is not recorded.")],
        views: ["evidence"], customer: "request the information we need", caseAction: { action: "REQUEST_INFORMATION", label: "Record evidence request" },
        steps: ["REQUEST_INFORMATION"], approval: "Operator records the request." },
      { id: "B", name: "Assign manual reviewer", summary: "Assign an operations reviewer to classify the case.", kind: "case",
        checks: ["Responsible team", "Reviewer permission", "Incident reference"],
        evaluate: (ctx) => [owner(ctx), ok("Operations staff can review unclassified cases."), ok(ctx.incidentNumber)],
        views: ["evidence"], customer: "assign a reviewer to your case", caseAction: { action: "ASSIGN", label: "Assign reviewer" }, steps: [], approval: "Operator approval." },
      { id: "C", name: "Reclassify incident", summary: "Move the case to the category its evidence supports.", kind: "case",
        checks: ["Verified root cause", "Correct category", "Supporting evidence"],
        evaluate: (ctx) => [ctx.suggestedCategory ? ok(`The description matches ${ctx.suggestedCategory}.`) : unk("No single category matches the description."),
          ctx.suggestedCategory ? ok(ctx.suggestedCategory) : unk("Choose the category after review."), ctx.source || ctx.evidenceCount ? ok("Supporting record on file.") : unk("No supporting record yet.")],
        views: ["evidence"], customer: "move your case to the right team", caseAction: { action: "RECLASSIFY", label: "Reclassify" }, steps: [], approval: "Operator approval. Rebuilds the plan." },
      { id: "D", name: "Escalate unclassified case", summary: "Escalate a risky case that cannot be classified.", kind: "case",
        checks: ["Confirmed risk", "Applicable escalation policy", "Authorised owner"],
        evaluate: (ctx) => [ctx.priority === "HIGH" || ctx.slaRisk === "AT_RISK" || has(ctx, /urgent|safety|hazard/) ? ok("Risk documented.") : unk("No confirmed risk is documented."), ok("Escalate unclassified cases with a confirmed risk."), owner(ctx)],
        views: ["evidence"], customer: "escalate your case", caseAction: { action: "ESCALATE", label: "Escalate case" }, steps: [], approval: "Operator approval." },
    ],
  },
};

function exhausted(ctx: OptionContext) {
  return /attempts? exhausted|limit reached|final attempt/.test(`${ctx.text} ${ctx.source?.reason ?? ""}`.toLowerCase());
}

// ---------------------------------------------------------------------------------------------
// Root cause, plan conditions and assessment
// ---------------------------------------------------------------------------------------------
export function rootCauseOf(text: string, reason?: string | null): RootCauseKey {
  const value = `${reason || ""} ${text}`.toLowerCase();
  if (/road closure|road closed|closure|blocked road/.test(value)) return "road-closure";
  if (/linehaul|route disrupt/.test(value)) return "route-disruption";
  if (/breakdown|broke down|engine fault|vehicle fault|out of service/.test(value)) return "breakdown";
  if (/driver (?:is )?(?:unavailable|absent|sick)|no driver|driver shortage/.test(value)) return "driver";
  if (/backlog|sorting|hub congestion|hub delay/.test(value)) return "hub";
  if (/traffic|congestion|\bjam\b/.test(value)) return "traffic";
  if (/weather|flood|storm|heavy rain/.test(value)) return "weather";
  if (/recipient (?:was |is )?(?:unavailable|not (?:home|available))|not home|nobody home/.test(value)) return "recipient";
  return "unknown";
}

export function categoryOptions(categoryKey: CategoryKey) {
  return registry[categoryKey];
}

/** The plan condition for an operator-chosen option, stored as "opt:X". */
export function optionCondition(categoryKey: CategoryKey, saved?: string | null): MatrixCondition | undefined {
  if (!saved?.startsWith("opt:")) return undefined;
  const option = registry[categoryKey]?.options.find(({ id }) => `opt:${id}` === saved);
  if (!option || option.caseAction) return undefined;
  return { id: saved, label: `Option ${option.id} · ${option.name}`, strategy: option.name, steps: planSteps(...option.steps) };
}

/** The option a stored plan condition corresponds to: an "opt:X" choice or a legacy action-matrix row. */
export function optionForCondition(categoryKey: CategoryKey, conditionId?: string | null) {
  if (!conditionId) return null;
  if (conditionId.startsWith("opt:")) return conditionId.slice(4);
  return registry[categoryKey]?.legacy[conditionId] ?? null;
}

export type OptionAssessment = {
  id: string;
  conditionId: string;
  name: string;
  summary: string;
  kind: OptionKind;
  status: OptionStatus;
  checks: CheckResult[];
  reason: string;
  impact: string | null;
  resources: string[];
  steps: { id: string; label: string; phase: string; optional: boolean; after: string | null }[];
  views: ResourceView[];
  approval: string;
  customer: string;
  caseAction: OptionDefinition["caseAction"] | null;
  recommended: boolean;
  /** Readiness: a rule-based score (0–100) computed from the checks above; null when the option was not evaluated. */
  score: OptionScore;
};

export type OptionScore = { value: number | null; parts: { label: string; points: number; max: number }[] };

const notScored: OptionScore = { value: null, parts: [] };

/**
 * Readiness, a rule-based score. It is derived only from the evaluated checks and the playbook order, never from an AI estimate.
 * Feasible 60–100 (60 for passing every required check, up to +25 playbook preference, up to +15 verified evidence);
 * requires verification 25–55; ineligible or no feasible option 0–20. A feasible option therefore always outscores the rest.
 */
export function scoreOption(checks: CheckResult[], status: OptionStatus, position: number, count: number): OptionScore {
  if (status === "UNKNOWN") return notScored;
  const required = checks.filter(({ advisory }) => !advisory);
  const passed = required.filter(({ status: value }) => value === "PASS").length;
  const passRatio = required.length ? passed / required.length : 1;
  if (status === "INELIGIBLE" || status === "NO_FEASIBLE_OPTION") {
    const points = Math.round(20 * passRatio);
    return { value: points, parts: [{ label: `Required checks passed (${passed} of ${required.length}); a check failed`, points, max: 20 }] };
  }
  if (status === "REQUIRES_VERIFICATION") {
    const points = Math.round(30 * passRatio);
    return { value: 25 + points, parts: [{ label: "Needs verification", points: 25, max: 25 }, { label: `Required checks passed (${passed} of ${required.length})`, points, max: 30 }] };
  }
  const preference = count > 1 ? Math.round(25 * (count - 1 - position) / (count - 1)) : 25;
  const verified = checks.length ? checks.filter(({ status: value }) => value === "PASS").length : 0;
  const evidence = checks.length ? Math.round(15 * verified / checks.length) : 15;
  return {
    value: 60 + preference + evidence,
    parts: [
      { label: `All ${required.length} required checks passed`, points: 60, max: 60 },
      { label: `Playbook preference (${position + 1} of ${count})`, points: preference, max: 25 },
      { label: `Evidence verified (${verified} of ${checks.length} checks)`, points: evidence, max: 15 },
    ],
  };
}

export type RecoveryOptionSet = {
  rootCause: { key: RootCauseKey; label: string };
  options: OptionAssessment[];
  hidden: { id: string; name: string; reason: string }[];
  recommendedId: string | null;
  outcome: "RECOMMENDED" | OptionStatus;
  summary: string;
};

function optionStatus(checks: CheckResult[]): OptionStatus {
  const fails = checks.filter(({ status }) => status === "FAIL");
  if (fails.length) return fails.every(({ search }) => search) ? "NO_FEASIBLE_OPTION" : "INELIGIBLE";
  return checks.some(({ status, advisory }) => status === "UNKNOWN" && !advisory) ? "REQUIRES_VERIFICATION" : "FEASIBLE";
}

const stepView = (option: OptionDefinition) => planSteps(...option.steps).map(({ id, label, phase, optional, after }) => ({ id, label, phase, optional: Boolean(optional), after: after ?? null }));

function applicable(categoryKey: CategoryKey, cause: RootCauseKey) {
  const definition = registry[categoryKey];
  const shown = definition.options.filter(({ causes }) => !causes || categoryKey !== "delay" || causes.includes(cause));
  const hidden = definition.options.filter((option) => !shown.includes(option))
    .map(({ id, name, notApplicable }) => ({ id, name, reason: `${notApplicable ?? "Not applicable."} Verified cause: ${rootCauseLabels[cause]}.` }));
  return { definition, shown, hidden };
}

/** Evaluates every applicable option for the incident and picks the best verified one. */
export function assessRecoveryOptions(ctx: OptionContext): RecoveryOptionSet {
  const cause = rootCauseOf(ctx.causeText, ctx.source?.reason);
  const { definition, shown, hidden } = applicable(ctx.categoryKey, cause);
  const gate: CheckResult[] = ctx.caseChecks.length && ctx.categoryKey !== "other"
    ? [{ label: "Case facts complete", status: "UNKNOWN", detail: ctx.caseChecks.join(" ") }] : [];
  const evaluated = shown.map((option): OptionAssessment => {
    const outcomes = option.evaluate(ctx);
    const checks = [...gate, ...option.checks.map((label, index) => ({ label, ...(outcomes[index] ?? unk("Not evaluated.")) }))];
    const status = optionStatus(checks);
    const blocking = checks.filter(({ status: value, advisory }) => value === "FAIL" || value === "UNKNOWN" && !advisory);
    return {
      id: option.id, conditionId: `opt:${option.id}`, name: option.name, summary: option.summary, kind: option.kind, status, checks,
      reason: status === "FEASIBLE" ? `All ${checks.filter(({ advisory }) => !advisory).length} required checks passed.` : blocking.map(({ label, detail }) => `${label}: ${detail}`).join(" "),
      impact: option.impact?.(ctx) ?? null, resources: option.uses?.(ctx) ?? [], steps: stepView(option), views: option.views,
      approval: option.approval, customer: option.customer, caseAction: option.caseAction ?? null, recommended: false, score: notScored,
    };
  });
  const rank = (id: string) => {
    const index = definition.order.indexOf(id as OptionDefinition["id"]);
    return index < 0 ? Number.MAX_SAFE_INTEGER : index;
  };
  const byPreference = [...evaluated].sort((a, b) => rank(a.id) - rank(b.id));
  for (const option of evaluated) option.score = scoreOption(option.checks, option.status, byPreference.indexOf(option), evaluated.length);
  const scoreOf = (option: OptionAssessment) => option.score.value ?? -1;
  // The recommendation is the verified option with the highest score; playbook preference breaks ties.
  const feasible = evaluated.filter(({ status }) => status === "FEASIBLE").sort((a, b) => scoreOf(b) - scoreOf(a) || rank(a.id) - rank(b.id));
  const best = feasible[0];
  if (best) {
    best.recommended = true;
    const others = feasible.slice(1);
    best.reason = `${best.reason} Highest readiness (${best.score.value}/100) among verified options for this ${categoryLabel(ctx.categoryKey)}${others.length ? `, ahead of ${list(others.map(({ id, name, score }) => `${id} ${name} (${score.value})`))}` : ""}.`;
  }
  const pending = evaluated.some(({ status }) => status === "REQUIRES_VERIFICATION");
  const outcome = best ? "RECOMMENDED" : pending ? "REQUIRES_VERIFICATION" : "NO_FEASIBLE_OPTION";
  const summary = best ? `Recommended: ${best.id} · ${best.name}.`
    : pending ? "No option is verified yet. Complete or refresh the missing evidence before approving a recovery."
      : "Every applicable option was checked and none passed. Replan, reschedule or escalate.";
  return { rootCause: { key: cause, label: rootCauseLabels[cause] }, options: evaluated.sort((a, b) => a.id.localeCompare(b.id)), hidden, recommendedId: best?.id ?? null, outcome, summary };
}

/** Option cards when operational evidence could not be loaded: every option is UNKNOWN and nothing can be approved. */
export function unevaluatedOptions(categoryKey: CategoryKey, causeText: string, reason?: string | null): RecoveryOptionSet {
  const cause = rootCauseOf(causeText, reason);
  const { shown, hidden } = applicable(categoryKey, cause);
  return {
    rootCause: { key: cause, label: rootCauseLabels[cause] }, hidden, recommendedId: null, outcome: "UNKNOWN",
    summary: "Operational evidence could not be loaded. Feasibility is unknown, which is not the same as no feasible option.",
    options: shown.map((option) => ({
      id: option.id, conditionId: `opt:${option.id}`, name: option.name, summary: option.summary, kind: option.kind, status: "UNKNOWN",
      checks: option.checks.map((label) => ({ label, status: "UNKNOWN", detail: "Not evaluated: operational evidence is unavailable." })),
      reason: "Retry operational evidence or investigate manually. Resource-dependent execution is blocked.", impact: null, resources: [],
      steps: stepView(option), views: option.views, approval: option.approval, customer: option.customer, caseAction: option.caseAction ?? null, recommended: false,
      score: notScored,
    })),
  };
}

const categoryLabels: Record<CategoryKey, string> = {
  delay: "delay", breakdown: "vehicle breakdown", driver: "driver absence", capacity: "capacity shortage", hub: "hub congestion", sla: "SLA escalation",
  missing: "missing parcel", damaged: "damaged item", failed: "failed delivery", wrongDelivery: "wrong delivery", wrongAddress: "wrong address", route: "route problem",
  addressQuery: "address query", returned: "returned parcel", refused: "refused delivery", enquiry: "enquiry", packaging: "packaging report", other: "unclassified case",
};
const categoryLabel = (key: CategoryKey) => categoryLabels[key];

export type IncidentAssessment = {
  happened: string;
  cause: string;
  impact: string;
  shipments: string | null;
  sla: string;
  confidence: { level: "High" | "Medium" | "Low"; verified: string[]; missing: string[] };
};

/** Category-specific, evidence-based summary for the AI Incident Assessment. */
export function incidentAssessment(ctx: OptionContext, evidence: { label: string; met: boolean }[], description: string): IncidentAssessment {
  const fleet = ctx.fleet;
  const loads = fleet?.loadKnown ? `${plural(fleet.shipments.length, "shipment")} · ${fleet.requiredKg} kg: ${list(fleet.shipments.map(({ trackingId }) => trackingId))}` : null;
  const src = ctx.source;
  const deadline = deadlineKnown(ctx);
  const late = fleet?.currentRoutes.flatMap(({ arrivals }) => arrivals).filter(({ meets }) => meets === false) ?? [];
  const cause = rootCauseOf(ctx.causeText, src?.reason);
  const verifiedCause = src?.reason ? `${src.reason} (tracking source).` : cause === "unknown" ? "Not confirmed. Requires investigation." : `${rootCauseLabels[cause]} (reported, not source-confirmed).`;
  const sla = deadline.status === "PASS" ? `${deadline.detail}${late.length ? ` Current plan misses ${list(late.map(({ trackingId }) => trackingId))}.` : fleet?.breachPredicted === false && fleet.loadKnown ? " Current plan meets it." : ""}` : "No delivery commitment or SLA is documented.";
  let happened = description;
  let impact = "";
  switch (ctx.categoryKey) {
    case "breakdown":
    case "capacity":
    case "driver": {
      const vehicles = [...new Set(fleet?.shipments.map(({ trackingId }) => trackingId) ?? [])];
      happened = `${description}${fleet?.loadKnown ? ` The fleet record links ${plural(vehicles.length, "shipment")} to the affected ${ctx.categoryKey === "driver" ? "assignment" : "vehicle"}.` : ""}`;
      impact = !fleet?.loadKnown ? "Dispatch impact is unknown until the affected load is verified."
        : `${fleet.requiredKg} kg must move${fleet.transfer ? ` at ${fleet.transfer.name}, ${fleet.transfer.transferBay}${fleet.transfer.windowStart ? ` (${time(fleet.transfer.windowStart)}–${time(fleet.transfer.windowEnd)} MYT)` : ""}` : ""}. ${fleet.replacement ? `${fleet.replacement.id} / ${fleet.replacement.vehicleId} can take the full load.` : "No single eligible vehicle can take the full load."}`;
      break;
    }
    case "delay":
    case "route":
      happened = src ? `${ctx.trackingId}: ${src.event} at ${src.facility}. ${description}` : description;
      impact = !fleet?.loadKnown ? "Route impact is unknown: no shipment is linked in the fleet record."
        : `${list(fleet.currentRoutes.map(({ id }) => id))} is the current route. ${fleet.recommendedRoute ? `${fleet.recommendedRoute.id} is a verified alternative.` : "No verified alternative route meets every deadline."}`;
      break;
    case "missing":
      happened = src ? `Last verified scan: ${src.event} at ${src.facility}. No later scan is recorded, so custody after ${src.facility} is unconfirmed.` : `${description} No tracking-source scan is available.`;
      impact = ctx.investigation ? `Investigation: ${ctx.investigation.investigator} at ${ctx.investigation.hub.name}. Next expected scan: ${ctx.investigation.expectedNext}.` : "An investigation owner and search location must be assigned. Loss is not confirmed.";
      break;
    case "damaged":
    case "packaging":
      impact = `${ctx.evidenceCount ? `${plural(ctx.evidenceCount, "evidence file")} on file.` : "Photos or an inspection report are outstanding."} Claims or compensation need a separate authorised decision.`;
      break;
    case "hub":
      impact = ctx.hubQueue ? `${ctx.hubQueue.hub.name}: ${ctx.hubQueue.backlog} queued, ${ctx.hubQueue.priorityCount} priority parcels, ${ctx.hubQueue.availableSlots} reserve slots.` : "Hub capacity and backlog are not verified.";
      break;
    case "sla":
      impact = ctx.service ? `${ctx.service.policyId}: ${ctx.service.rule}` : "No applicable SLA policy is linked.";
      break;
    case "failed":
    case "wrongAddress":
    case "addressQuery":
    case "wrongDelivery":
    case "returned":
    case "refused":
      happened = src ? `${src.event} at ${src.facility}: ${src.reason}. ${description}` : description;
      impact = ctx.providerOptions.length ? `Provider options on record: ${list(ctx.providerOptions.map(({ id }) => id))}.` : "No provider option is documented for this shipment.";
      if (src?.proofOfDelivery) impact = `${src.proofOfDelivery} ${impact}`;
      break;
    default:
      impact = ctx.caseChecks.length ? ctx.caseChecks.join(" ") : "Customer-facing only. No operational exception is documented.";
  }
  const missing = [...evidence.filter(({ met }) => !met).map(({ label }) => label), ...(fleet?.unknowns ?? []), ...ctx.caseChecks];
  const verified = evidence.filter(({ met }) => met).map(({ label }) => label);
  const level = ctx.caseChecks.length || missing.length > 2 ? "Low" : missing.length ? "Medium" : "High";
  return { happened, cause: verifiedCause, impact, shipments: loads, sla, confidence: { level, verified, missing: [...new Set(missing)] } };
}

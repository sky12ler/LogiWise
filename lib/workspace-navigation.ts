import { Activity, ArrowLeftRight, BadgeDollarSign, Box, ClipboardCheck, ClipboardList, Home, MapPin, PackageSearch, Route, ShieldCheck, Timer, Truck, Warehouse, Wrench } from "lucide-react";

export type WorkspaceRole = "SME" | "LOGISTICS";
export type WorkspaceView = "overview" | "orders" | "shipping-decisions" | "shipments" | "activity" | "incident-queue" | "recovery-plans" | "audit" | "fleet";
/** Queue filters live in the URL so Overview links, chips, dropdowns, Refresh and Back always agree. */
export type QueueFilters = { filter?: string; stage?: string; category?: string; cause?: string; q?: string };
export type WorkspaceRoute = QueueFilters & { view: WorkspaceView; feature?: string; record?: string };
export const queueFilterKeys = ["filter", "stage", "category", "cause", "q"] as const;
/** Picks only the queue filters from a route, for carrying them across navigation. */
export const queueFiltersOf = (route: WorkspaceRoute): QueueFilters => Object.fromEntries(queueFilterKeys.flatMap((key) => route[key] ? [[key, route[key]]] : []));
type Destination = { id: WorkspaceView; label: string; icon: typeof Home };
export const destinations: Record<WorkspaceRole, Destination[]> = {
  SME: [
    { id: "overview", label: "Overview", icon: Home },
    { id: "orders", label: "Orders & Attention", icon: Box },
    { id: "shipping-decisions", label: "Shipping Decisions", icon: ClipboardList },
    { id: "shipments", label: "Shipments & Tracking", icon: Truck },
    { id: "activity", label: "Activity & History", icon: Activity },
  ],
  LOGISTICS: [
    { id: "overview", label: "Overview", icon: Home },
    { id: "incident-queue", label: "Incident Queue", icon: ClipboardList },
    { id: "recovery-plans", label: "Recovery Plans", icon: Route },
    { id: "audit", label: "Audit Report", icon: ClipboardCheck },
    { id: "fleet", label: "Fleet & Resources", icon: Truck },
    { id: "activity", label: "Activity & History", icon: Activity },
  ],
};

type FeatureGroup = "Delivery" | "Driver & Fleet" | "Parcel" | "Hub & Capacity" | "Escalation" | "Cost vs Profit" | "Delivery Problems";
type SellerSource = "BUSINESS_DEMO" | "TRADEOFF_DEMO" | "SOURCE_DEMO" | "LIFECYCLE_DEMO";
type IncidentSource = "PLAYBOOK_DEMO" | "OPS_DEMO";
type Fixture = { reference: string } & ({ source: SellerSource } | { source: IncidentSource });
type FeatureInput = {
  id: string; label: string; description: string; outcome: string; icon: typeof Home;
  target: string; fixture: Fixture;
  orderScope?: "booked"; categories?: readonly string[]; group?: FeatureGroup;
};
export type WorkspaceFeature = FeatureInput & {
  role: WorkspaceRole; destination: WorkspaceView; context: "order" | "incident";
  helpTopic: string; tourTarget: string;
};

function feature(role: WorkspaceRole, input: FeatureInput): WorkspaceFeature {
  return {
    ...input, role, destination: role === "SME" ? "shipping-decisions" : "recovery-plans",
    context: role === "SME" ? "order" : "incident", helpTopic: input.id, tourTarget: `feature-${input.id}`,
  };
}

export const features: WorkspaceFeature[] = [
  feature("SME", { group: "Cost vs Profit", id: "courier-comparison", label: "Compare Couriers", icon: Truck, description: "Compare shipping prices, estimates, restrictions and contribution before choosing a service.", outcome: "Verified options and the reasons other services are excluded.", target: "courier-options", fixture: { source: "BUSINESS_DEMO", reference: "HM-PROMISE-02" } }),
  feature("SME", { group: "Cost vs Profit", id: "promise-profit", label: "Promise vs Profit", icon: ArrowLeftRight, description: "See what it costs to protect a customer commitment.", outcome: "The RM27 to RM20 contribution trade-off against a RM22 target.", target: "promise-tradeoff", fixture: { source: "TRADEOFF_DEMO", reference: "HM-V6-PROMISE" } }),
  feature("SME", { group: "Cost vs Profit", id: "shipping-verification", label: "Shipping Verification", icon: ShieldCheck, description: "Resolve missing or conflicting order, parcel, quotation and booking evidence.", outcome: "Find the mismatch between recorded and quoted parcel weight.", target: "shipping-verification", fixture: { source: "SOURCE_DEMO", reference: "HM-SRC-WEIGHT" } }),
  feature("SME", { group: "Cost vs Profit", id: "contribution", label: "Per-Order Profitability", icon: BadgeDollarSign, description: "See revenue, direct costs, shipping, contribution and margin for an order.", outcome: "A verified contribution below the seller’s threshold.", target: "seller-profitability", fixture: { source: "SOURCE_DEMO", reference: "HM-SRC-LOSS" } }),
  feature("SME", { group: "Delivery Problems", id: "tracking-exceptions", label: "Delivery Exception Resolution", icon: MapPin, description: "Resolve a delivery exception: approve the courier action, track the response, update the customer and verify the outcome.", outcome: "A booked order with a recorded synthetic delivery delay.", target: "seller-operations", orderScope: "booked", fixture: { source: "LIFECYCLE_DEMO", reference: "HM-V6-TRACKING" } }),
  feature("LOGISTICS", { id: "delivery-delay", label: "Delivery Delay", icon: Timer, group: "Delivery", categories: ["Delay"], description: "Assess a confirmed delay against the delivery commitment.", outcome: "See the source event, route constraints and revised ETA options.", target: "logistics-plan", fixture: { source: "PLAYBOOK_DEMO", reference: "ST-SAMPLE-DELAY" } }),
  feature("LOGISTICS", { id: "vehicle-breakdown", label: "Vehicle Breakdown", icon: Wrench, group: "Driver & Fleet", categories: ["Vehicle breakdown"], description: "Plan recovery for an unavailable vehicle and its assigned shipments.", outcome: "LOG-01: transfer 80 kg at HUB-P1 to DRV-012 / VH-12 on RT-07, see why DRV-018, DRV-023 and RT-08 are rejected, then accept and approve.", target: "logistics-plan", fixture: { source: "PLAYBOOK_DEMO", reference: "LOG-01" } }),
  feature("LOGISTICS", { id: "driver-reassignment", label: "Driver Reassignment", icon: Truck, group: "Driver & Fleet", categories: ["Vehicle breakdown", "Driver unavailable", "Capacity shortage"], description: "Check available drivers, capacity, duty time and transfer location.", outcome: "See an eligible driver and the reasons other candidates were excluded.", target: "logistics-driver", fixture: { source: "PLAYBOOK_DEMO", reference: "ST-SAMPLE-DRIVER" } }),
  feature("LOGISTICS", { id: "rerouting", label: "Rerouting", icon: Route, group: "Driver & Fleet", categories: ["Delay", "Vehicle breakdown", "Driver unavailable", "Wrong address", "Wrong delivery"], description: "Compare the current route and feasible alternatives.", outcome: "See verified stops, distance, time and delivery impact.", target: "logistics-route", fixture: { source: "PLAYBOOK_DEMO", reference: "ST-SAMPLE-DELAY" } }),
  feature("LOGISTICS", { id: "missing-parcel", label: "Missing Parcel", icon: PackageSearch, group: "Parcel", categories: ["Missing parcel"], description: "Use scan and handover evidence to plan a parcel investigation.", outcome: "Identify the last known hub, tracing owner and escalation threshold.", target: "logistics-plan", fixture: { source: "PLAYBOOK_DEMO", reference: "ST-SAMPLE-TRACE" } }),
  feature("LOGISTICS", { id: "damaged-parcel", label: "Damaged Parcel", icon: Box, group: "Parcel", categories: ["Damaged item", "Damaged parcel"], description: "Gather evidence and plan inspection, claims review and customer updates.", outcome: "Find the evidence and claims steps supported by a crushed-carton report.", target: "logistics-plan", fixture: { source: "PLAYBOOK_DEMO", reference: "ST-SAMPLE-DAMAGE" } }),
  feature("LOGISTICS", { id: "failed-delivery", label: "Failed Delivery", icon: MapPin, group: "Delivery", categories: ["Failed delivery"], description: "Verify the attempted delivery and evaluate the next supported action.", outcome: "Review a documented failed attempt and eligible redelivery or pickup.", target: "logistics-plan", fixture: { source: "PLAYBOOK_DEMO", reference: "ST-INC-RED-09" } }),
  feature("LOGISTICS", { id: "wrong-address", label: "Wrong Address / Wrong Delivery", icon: MapPin, group: "Delivery", categories: ["Wrong address", "Wrong delivery"], description: "Check the reported location and correct the handover plan where supported.", outcome: "Review verified correction and delivery evidence.", target: "logistics-plan", fixture: { source: "PLAYBOOK_DEMO", reference: "ST-INC-ADR-51" } }),
  feature("LOGISTICS", { id: "return-refusal", label: "Return / Refusal", icon: ArrowLeftRight, group: "Parcel", categories: ["Delivery refused", "Returned parcel"], description: "Review why the delivery was refused and whether return is authorised.", outcome: "See the documented merchant return path and dependencies.", target: "logistics-plan", fixture: { source: "PLAYBOOK_DEMO", reference: "ST-SAMPLE-RETURN" } }),
  feature("LOGISTICS", { id: "hub-congestion", label: "Hub Congestion", icon: Warehouse, group: "Hub & Capacity", categories: ["Hub congestion"], description: "Compare sorting backlog and available processing capacity.", outcome: "Review the Subang reserve lane and its verified priority slots.", target: "logistics-hub", fixture: { source: "OPS_DEMO", reference: "ST-OPS-HUB-01" } }),
  feature("LOGISTICS", { id: "capacity-shortage", label: "Capacity Shortage", icon: Truck, group: "Hub & Capacity", categories: ["Capacity shortage", "Vehicle breakdown"], description: "Find resource capacity for the affected parcels and flag uncovered load.", outcome: "Review an actual synthetic load and replacement allocation.", target: "logistics-driver", fixture: { source: "OPS_DEMO", reference: "ST-OPS-CAP-01" } }),
  feature("LOGISTICS", { id: "sla-escalation", label: "SLA Escalation", icon: Timer, group: "Escalation", categories: ["SLA escalation"], description: "Check the service commitment and documented escalation policy.", outcome: "Find the service owner and the applicable escalation rule.", target: "logistics-plan", fixture: { source: "OPS_DEMO", reference: "ST-OPS-SLA-01" } }),
  feature("LOGISTICS", { id: "no-feasible-recovery", label: "No Feasible Recovery", icon: ShieldCheck, group: "Escalation", categories: ["Capacity shortage", "Vehicle breakdown", "Driver unavailable", "Delay"], description: "Understand why an operational recovery is blocked.", outcome: "See why the available vehicles cannot carry a 170 kg load.", target: "logistics-feasibility", fixture: { source: "PLAYBOOK_DEMO", reference: "ST-SAMPLE-CAPACITY" } }),
];

export function getFeature(role: WorkspaceRole, id?: string) {
  return features.find((entry) => entry.role === role && entry.id === id);
}

export function featureRoute(feature: WorkspaceFeature, record?: string): WorkspaceRoute {
  return { view: feature.destination, feature: feature.id, record };
}

export function workspaceHref(role: WorkspaceRole, route: WorkspaceRoute) {
  const query = new URLSearchParams({ role: role.toLowerCase() });
  if (route.view !== "overview") query.set("view", route.view);
  if (route.feature) query.set("feature", route.feature);
  if (route.record) query.set("record", route.record);
  for (const key of queueFilterKeys) if (route[key]) query.set(key, route[key]!);
  return `?${query}`;
}

export function readWorkspaceRoute(role: WorkspaceRole, query: URLSearchParams): WorkspaceRoute {
  const view = destinations[role].find(({ id }) => id === query.get("view"))?.id ?? "overview";
  const feature = getFeature(role, query.get("feature") ?? undefined);
  return {
    view, feature: feature?.destination === view ? feature.id : undefined,
    record: ["orders", "shipping-decisions", "shipments", "incident-queue", "recovery-plans"].includes(view) ? query.get("record")?.slice(0, 128) : undefined,
    ...Object.fromEntries(queueFilterKeys.flatMap((key) => { const value = query.get(key)?.trim().slice(0, key === "q" ? 100 : 60); return value ? [[key, value]] : []; })),
  };
}

export type WorkspaceNavigation = {
  /** `replace` updates the URL in place (no new Back step, no focus move) — used while typing in a filter. */
  route: WorkspaceRoute; navigate: (route: WorkspaceRoute, options?: { replace?: boolean }) => void;
  example?: { feature: string; request: number };
};

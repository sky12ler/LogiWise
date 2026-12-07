import { Activity, ArrowLeftRight, BadgeDollarSign, Box, Boxes, CalendarClock, ClipboardCheck, ClipboardList, Home, MapPin, MessageSquare, PackageOpen, PackageSearch, Route, ShieldCheck, Siren, Store, Truck, Undo2, UserCog, Warehouse } from "lucide-react";
import { methodCategories, type MethodGroup, type RecoveryMethodId } from "./recovery-methods";

export type WorkspaceRole = "SME" | "LOGISTICS";
export type WorkspaceView = "overview" | "orders" | "shipping-decisions" | "shipments" | "activity" | "incident-queue" | "recovery-plans" | "audit" | "fleet";
/** Queue filters live in the URL so Overview links, chips, dropdowns, Refresh and Back always agree. */
export type QueueFilters = { filter?: string; stage?: string; category?: string; cause?: string; q?: string };
/** `fleetCase` is the case whose load the Fleet & Resources page checks (URL `case`). */
export type WorkspaceRoute = QueueFilters & { view: WorkspaceView; feature?: string; record?: string; fleetCase?: string };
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
    { id: "fleet", label: "Fleet & Resources", icon: Truck },
    { id: "audit", label: "Audit Report", icon: ClipboardCheck },
    { id: "activity", label: "Activity & History", icon: Activity },
  ],
};

type FeatureGroup = MethodGroup | "Cost vs Profit" | "Delivery Problems";
type SellerSource = "BUSINESS_DEMO" | "TRADEOFF_DEMO" | "SOURCE_DEMO" | "LIFECYCLE_DEMO";
type IncidentSource = "PLAYBOOK_DEMO" | "OPS_DEMO";
type Fixture = { reference: string } & ({ source: SellerSource } | { source: IncidentSource });
type FeatureInput = {
  id: string; label: string; description: string; outcome: string; icon: typeof Home;
  /** A demo case to open with Try Example; omitted when no demo exists, and the button is hidden. */
  target: string; fixture?: Fixture;
  orderScope?: "booked"; categories?: readonly string[]; group?: FeatureGroup;
  /** Seller situations (lib/sme-conditions.ts ids 1–18) this feature handles, listed on its card. */
  situations?: readonly number[];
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
  feature("SME", { group: "Cost vs Profit", id: "courier-comparison", situations: [5, 6, 11], label: "Compare Couriers", icon: Truck, description: "Compare shipping prices, estimates, restrictions and contribution before choosing a service.", outcome: "Verified options and the reasons other services are excluded.", target: "courier-options", fixture: { source: "BUSINESS_DEMO", reference: "HM-PROMISE-02" } }),
  feature("SME", { group: "Cost vs Profit", id: "promise-profit", situations: [7, 8, 9], label: "Promise vs Profit", icon: ArrowLeftRight, description: "See what it costs to protect a customer commitment.", outcome: "The RM27 to RM20 contribution trade-off against a RM22 target.", target: "promise-tradeoff", fixture: { source: "TRADEOFF_DEMO", reference: "HM-V6-PROMISE" } }),
  feature("SME", { group: "Cost vs Profit", id: "shipping-verification", situations: [1, 2, 3, 4], label: "Shipping Verification", icon: ShieldCheck, description: "Resolve missing or conflicting order, parcel, quotation and booking evidence.", outcome: "Find the mismatch between recorded and quoted parcel weight.", target: "shipping-verification", fixture: { source: "SOURCE_DEMO", reference: "HM-SRC-WEIGHT" } }),
  feature("SME", { group: "Cost vs Profit", id: "contribution", situations: [8, 10], label: "Per-Order Profitability", icon: BadgeDollarSign, description: "See revenue, direct costs, shipping, contribution and margin for an order.", outcome: "A verified contribution below the seller’s threshold.", target: "seller-profitability", fixture: { source: "SOURCE_DEMO", reference: "HM-SRC-LOSS" } }),
  feature("SME", { group: "Delivery Problems", id: "tracking-exceptions", situations: [12, 13, 14, 15, 16, 17, 18], label: "Delivery Exception Resolution", icon: MapPin, description: "Resolve a delivery exception: approve the courier action, track the response, update the customer and verify the outcome.", outcome: "A booked order with a recorded synthetic delivery delay.", target: "seller-operations", orderScope: "booked", fixture: { source: "LIFECYCLE_DEMO", reference: "HM-V6-TRACKING" } }),
  // Logistics: one card per recovery METHOD. Each card covers the matching options of every incident category (lib/recovery-methods.ts).
  method("driver-reassignment", { label: "Driver / vehicle reassignment", icon: UserCog, group: "Fleet & route", description: "Move the work to another driver or vehicle that fits the load, duty time and zone.", outcome: "Compare eligible drivers and vehicles against the load before approving.", target: "logistics-driver", fixture: { source: "PLAYBOOK_DEMO", reference: "ST-SAMPLE-DRIVER" } }),
  method("load-transfer", { label: "Load transfer & split", icon: Boxes, group: "Fleet & route", description: "Transfer a whole load to a replacement vehicle, or split it across vehicles when none can carry it all.", outcome: "See which shipments each vehicle can cover and what stays uncovered.", target: "logistics-driver", fixture: { source: "PLAYBOOK_DEMO", reference: "LOG-01" } }),
  method("rerouting", { label: "Rerouting", icon: Route, group: "Fleet & route", description: "Send the shipments by a verified alternative route or change the stop order.", outcome: "Compare route time, distance and limits against the current route.", target: "logistics-route", fixture: { source: "PLAYBOOK_DEMO", reference: "ST-SAMPLE-DELAY" } }),
  method("reschedule-redelivery", { label: "Reschedule & redelivery", icon: CalendarClock, group: "Fleet & route", description: "Book a new dispatch or delivery attempt, or retrieve and deliver a misdelivered parcel correctly.", outcome: "See the documented redelivery or rescheduling path for the case.", target: "logistics-plan", fixture: { source: "PLAYBOOK_DEMO", reference: "ST-INC-RED-09" } }),
  method("hub-processing", { label: "Hub processing", icon: Warehouse, group: "Fleet & route", description: "Clear a hub backlog with priority sorting, extra resources or another hub.", outcome: "Review the backlog and the verified priority processing capacity.", target: "logistics-hub", fixture: { source: "OPS_DEMO", reference: "ST-OPS-HUB-01" } }),
  method("address-correction", { label: "Address correction & intercept", icon: MapPin, group: "Delivery & address", description: "Confirm and correct the delivery address, or intercept the parcel before delivery.", outcome: "Check the address against the order source before changing it.", target: "logistics-plan", fixture: { source: "PLAYBOOK_DEMO", reference: "ST-INC-ADR-51" } }),
  method("hold-collection", { label: "Hold & collection point", icon: Store, group: "Delivery & address", description: "Hold the parcel at a hub or redirect it to an approved collection point.", outcome: "See the hold or collection option and what must be confirmed first.", target: "logistics-plan", fixture: { source: "PLAYBOOK_DEMO", reference: "ST-INC-ADR-51" } }),
  method("return-to-sender", { label: "Return to sender", icon: Undo2, group: "Delivery & address", description: "Return the parcel to the merchant or coordinate a replacement.", outcome: "See whether a return is authorised by the merchant instructions.", target: "logistics-plan", fixture: { source: "PLAYBOOK_DEMO", reference: "ST-SAMPLE-RETURN" } }),
  method("trace-investigate", { label: "Trace & investigate", icon: PackageSearch, group: "Parcel issues", description: "Trace the parcel from its last scan and verify handover or proof of delivery.", outcome: "Follow the trace from the last confirmed scan.", target: "logistics-plan", fixture: { source: "PLAYBOOK_DEMO", reference: "ST-SAMPLE-TRACE" } }),
  method("inspect-repack", { label: "Inspect & repack", icon: PackageOpen, group: "Parcel issues", description: "Inspect a damaged parcel, hold it for inspection, or repack it and continue.", outcome: "Review the damage evidence before deciding to repack or hold.", target: "logistics-plan", fixture: { source: "PLAYBOOK_DEMO", reference: "ST-SAMPLE-DAMAGE" } }),
  method("claims", { label: "Claims & compensation", icon: BadgeDollarSign, group: "Parcel issues", description: "Open a claims review for loss, damage or a wrong delivery.", outcome: "Claims are referred for review; compensation is never decided automatically.", target: "logistics-plan", fixture: { source: "PLAYBOOK_DEMO", reference: "ST-SAMPLE-DAMAGE" } }),
  method("escalation", { label: "Escalation", icon: Siren, group: "Escalation & review", description: "Escalate to the responsible owner when no verified recovery is possible or the SLA is at risk.", outcome: "Find the escalation owner and the applicable policy.", target: "logistics-plan", fixture: { source: "OPS_DEMO", reference: "ST-OPS-SLA-01" } }),
  method("customer-update", { label: "Customer status update", icon: MessageSquare, group: "Escalation & review", description: "Give the customer a verified status update and close a routine enquiry.", outcome: "Only verified tracking facts are shared with the customer.", target: "logistics-plan" }),
  method("manual-review", { label: "Manual review", icon: ClipboardCheck, group: "Escalation & review", description: "Request missing evidence, assign a reviewer or reclassify an unclear case.", outcome: "Find what evidence is missing before any recovery is chosen.", target: "logistics-plan", fixture: { source: "PLAYBOOK_DEMO", reference: "ST-SAMPLE-REVIEW" } }),
];

function method(id: RecoveryMethodId, input: Omit<FeatureInput, "id" | "categories">): WorkspaceFeature {
  return feature("LOGISTICS", { ...input, id, categories: methodCategories(id) });
}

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
  if (route.fleetCase) query.set("case", route.fleetCase);
  return `?${query}`;
}

export function readWorkspaceRoute(role: WorkspaceRole, query: URLSearchParams): WorkspaceRoute {
  const view = destinations[role].find(({ id }) => id === query.get("view"))?.id ?? "overview";
  const feature = getFeature(role, query.get("feature") ?? undefined);
  return {
    view, feature: feature?.destination === view ? feature.id : undefined,
    record: ["orders", "shipping-decisions", "shipments", "incident-queue", "recovery-plans"].includes(view) ? query.get("record")?.slice(0, 128) : undefined,
    fleetCase: view === "fleet" ? query.get("case")?.slice(0, 128) || undefined : undefined,
    ...Object.fromEntries(queueFilterKeys.flatMap((key) => { const value = query.get(key)?.trim().slice(0, key === "q" ? 100 : 60); return value ? [[key, value]] : []; })),
  };
}

export type WorkspaceNavigation = {
  /** `replace` updates the URL in place (no new Back step, no focus move) — used while typing in a filter. */
  route: WorkspaceRoute; navigate: (route: WorkspaceRoute, options?: { replace?: boolean }) => void;
  example?: { feature: string; request: number };
};

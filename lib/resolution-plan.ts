import { playbookResources } from "./operational-sources";

export type RecoveryCapability = "tracking" | "pod" | "route" | "driver" | "eta" | "redelivery" | "pickup" | "intercept" | "correction" | "return" | "hub-priority";
type Step = {
  id: string;
  label: string;
  systems?: string[];
  mode?: "demo" | "draft" | "source";
  optional?: boolean;
  after?: string;
  capability?: RecoveryCapability;
};

const customerUpdate: Step = {
  id: "APPROVE_MESSAGE", label: "Review customer update", systems: ["CRM", "Gmail", "WhatsApp"], mode: "draft",
};

const paths = {
  enquiry: {
    title: "Routine enquiry or cosmetic packaging",
    steps: [{ id: "RECORD_GUIDANCE", label: "Record source guidance or packaging feedback" }, customerUpdate],
  },
  delay: {
    title: "Delivery delay",
    steps: [
      { id: "REVIEW_TRACKING", label: "Review latest confirmed tracking event", systems: ["Tracking API"] },
      { id: "REFRESH_TRACKING", label: "Refresh demo tracking", mode: "source", capability: "tracking", optional: true },
      { id: "REROUTE", label: "Review route alternatives", systems: ["TMS"], mode: "demo", capability: "route", optional: true, after: "REVIEW_TRACKING" },
      { id: "REASSIGN_DRIVER", label: "Review driver reassignment", systems: ["Fleet"], mode: "demo", capability: "driver", optional: true, after: "REVIEW_TRACKING" },
      { id: "UPDATE_ETA", label: "Request updated ETA", systems: ["OMS", "CRM"], mode: "demo", capability: "eta", optional: true, after: "REVIEW_TRACKING" },
      { id: "NOTIFY_STAFF", label: "Record staff notification", systems: ["OMS"] },
      customerUpdate,
      { id: "MONITOR_DELIVERY", label: "Record a verified delivery update", systems: ["Tracking API"] },
    ],
  },
  missing: {
    title: "Missing parcel",
    steps: [
      { id: "TRACE_PARCEL", label: "Record parcel trace findings", systems: ["Tracking API"] },
      { id: "REFRESH_TRACKING", label: "Retrieve demo scan history", mode: "source", capability: "tracking", optional: true },
      { id: "CHECK_LAST_SCAN", label: "Verify last scan or hub", systems: ["Tracking API"] },
      { id: "CHECK_POD", label: "Check proof of delivery", mode: "source", capability: "pod", optional: true },
      { id: "START_INVESTIGATION", label: "Record investigation details", systems: ["OMS"] },
      { id: "OPEN_CLAIMS_REVIEW", label: "Open claims review", optional: true, after: "START_INVESTIGATION" },
      { ...customerUpdate, optional: true, after: "START_INVESTIGATION" },
      { id: "RECOVERY_REVIEW", label: "Record recovery or escalation outcome", systems: ["OMS"] },
    ],
  },
  damaged: {
    title: "Damaged parcel",
    steps: [
      { id: "REVIEW_EVIDENCE", label: "Record evidence request or inspection", systems: ["CRM"] },
      { id: "START_INSPECTION", label: "Start parcel inspection", optional: true, after: "REVIEW_EVIDENCE" },
      { id: "REVIEW_CLAIM", label: "Document hold or claim review", systems: ["OMS", "CRM"] },
      { id: "CLAIM_POLICY_REVIEW", label: "Refer replacement or compensation for policy review", optional: true, after: "REVIEW_CLAIM" },
      customerUpdate,
      { id: "CLAIM_OUTCOME", label: "Record independently authorised outcome", systems: ["CRM"] },
    ],
  },
  failed: {
    title: "Failed delivery attempt",
    steps: [
      { id: "VERIFY_ADDRESS", label: "Review failure reason and verify recipient instructions", systems: ["OMS", "Tracking API"] },
      { id: "REVIEW_RECOVERY", label: "Review rescheduling, pickup or recovery", systems: ["TMS", "Fleet"] },
      { id: "SCHEDULE_REDELIVERY", label: "Schedule eligible demo redelivery", mode: "demo", capability: "redelivery", optional: true, after: "REVIEW_RECOVERY" },
      { id: "ARRANGE_PICKUP", label: "Arrange demo pickup", mode: "demo", capability: "pickup", optional: true, after: "REVIEW_RECOVERY" },
      { id: "CONFIRM_DELIVERY_PLAN", label: "Record confirmed delivery plan", systems: ["OMS"] },
      customerUpdate,
    ],
  },
  breakdown: {
    title: "Driver unavailability or vehicle breakdown",
    steps: [
      { id: "IDENTIFY_LOAD", label: "Verify affected SwiftTrack shipments", systems: ["Fleet"] },
      { id: "CHECK_CAPACITY", label: "Review available driver capacity and zone", systems: ["Fleet"] },
      { id: "REASSIGN_DRIVER", label: "Dispatch an eligible demo driver", systems: ["Fleet"], mode: "demo", capability: "driver" },
      { id: "REROUTE", label: "Choose a compatible demo route", systems: ["TMS"], mode: "demo", capability: "route", optional: true, after: "REASSIGN_DRIVER" },
      { id: "UPDATE_ETA", label: "Recalculate ETA from demo route", systems: ["OMS"], mode: "demo", capability: "eta", optional: true, after: "REASSIGN_DRIVER" },
      { ...customerUpdate, optional: true, after: "CHECK_CAPACITY" },
      { id: "MONITOR_RECOVERY", label: "Record recovery progress", optional: true, after: "CHECK_CAPACITY" },
    ],
  },
  address: {
    title: "Wrong address or route problem",
    steps: [
      { id: "VERIFY_ADDRESS", label: "Verify corrected address or proof of delivery", systems: ["OMS", "Tracking API"] },
      { id: "REVIEW_RECOVERY", label: "Review compatible route alternatives", systems: ["TMS"] },
      { id: "REROUTE", label: "Approve eligible demo dispatch route", systems: ["TMS"], mode: "demo", capability: "route", optional: true, after: "REVIEW_RECOVERY" },
      { id: "REQUEST_CORRECTION", label: "Record demo address correction", mode: "demo", capability: "correction", optional: true, after: "VERIFY_ADDRESS" },
      { id: "REQUEST_INTERCEPT", label: "Request demo intercept", mode: "demo", capability: "intercept", optional: true, after: "VERIFY_ADDRESS" },
      { id: "CONFIRM_DELIVERY_PLAN", label: "Record the corrected dispatch plan", systems: ["OMS"] },
      customerUpdate,
    ],
  },
  wrongDelivery: {
    title: "Wrong delivery investigation",
    steps: [
      { id: "VERIFY_ADDRESS", label: "Verify delivery record and reported destination discrepancy", systems: ["OMS", "Tracking API"] },
      { id: "CHECK_POD", label: "Retrieve documented proof of delivery", mode: "source", capability: "pod", optional: true },
      { id: "WRONG_DELIVERY_INVESTIGATION", label: "Open and assign a wrong-delivery investigation", systems: ["OMS"] },
      { id: "REVIEW_RECOVERY", label: "Compare verified retrieval and claims options", systems: ["OMS", "CRM"] },
      customerUpdate,
      { id: "CONFIRM_DELIVERY_PLAN", label: "Record the independently confirmed outcome" },
    ],
  },
  hub: {
    title: "Hub congestion and sorting backlog",
    steps: [
      { id: "VERIFY_HUB_QUEUE", label: "Verify the current backlog and reserve lane", systems: ["WMS"] },
      { id: "PRIORITISE_HUB_QUEUE", label: "Approve the eligible priority processing allocation", systems: ["WMS"], mode: "demo", capability: "hub-priority" },
      { id: "MONITOR_HUB_QUEUE", label: "Record the next verified processing count", systems: ["WMS"] },
      customerUpdate,
    ],
  },
  sla: {
    title: "Documented SLA escalation",
    steps: [
      { id: "VERIFY_SLA_POLICY", label: "Verify the applicable policy and commitment", systems: ["OMS"] },
      { id: "RECORD_SLA_ESCALATION", label: "Approve escalation to the verified service owner", systems: ["OMS"], mode: "demo" },
      { id: "MONITOR_SLA", label: "Record the next verified SLA or delivery outcome", systems: ["OMS"] },
      customerUpdate,
    ],
  },
  returned: {
    title: "Parcel return or delivery refused",
    steps: [
      { id: "CONFIRM_RETURN_REASON", label: "Confirm the return or refusal reason" },
      { id: "REVIEW_RETURN", label: "Review return eligibility and merchant instructions" },
      { id: "ARRANGE_RETURN", label: "Arrange eligible demo return to sender", mode: "demo", capability: "return", optional: true, after: "REVIEW_RETURN" },
      { id: "SCHEDULE_REDELIVERY", label: "Request eligible demo redelivery", mode: "demo", capability: "redelivery", optional: true, after: "REVIEW_RETURN" },
      { ...customerUpdate, optional: true, after: "REVIEW_RETURN" },
      { id: "RETURN_OUTCOME", label: "Record verified return outcome" },
    ],
  },
  review: {
    title: "Manual evidence review",
    steps: [
      { id: "REQUEST_INFORMATION", label: "Request missing incident information" },
      { id: "REFRESH_SOURCE", label: "Record the latest available source findings", optional: true },
    ],
  },
} satisfies Record<string, { title: string; steps: Step[] }>;

const categoryPaths: Record<string, keyof typeof paths> = {
  delay: "delay", "delivery delay": "delay",
  "missing parcel": "missing", "lost parcel": "missing",
  "damaged item": "damaged", "damaged parcel": "damaged", damage: "damaged",
  "failed delivery": "failed", "failed delivery attempt": "failed", "wrong delivery": "wrongDelivery", "address query": "address", "wrong address": "address", "route problem": "address",
  "driver unavailable": "breakdown", "vehicle breakdown": "breakdown", "driver breakdown": "breakdown", "capacity shortage": "breakdown",
  "hub congestion": "hub", "sorting backlog": "hub", "sla escalation": "sla",
  "returned parcel": "returned", "delivery refused": "returned", "parcel return": "returned",
  "routine enquiry": "enquiry", "damaged packaging": "enquiry",
};

export const incidentCategories = ["Delay", "Vehicle breakdown", "Driver unavailable", "Capacity shortage", "Hub congestion", "SLA escalation", "Missing parcel", "Damaged item", "Failed delivery", "Wrong delivery", "Wrong address", "Route problem", "Address query", "Returned parcel", "Delivery refused", "Routine enquiry", "Damaged packaging", "Other"] as const;
export const resolutionStepIds = new Set<string>(Object.values(paths).flatMap(({ steps }) => (steps as Step[]).map(({ id }) => id)));

type CaseInput = {
  category: string;
  trackingId: string;
  description: string;
  shipmentStatus: string;
  requiresReview: boolean;
  reviewReason: string | null;
  sourceReference?: string | null;
  slaHours?: number | null;
};

export function buildResolutionPlan(incident: CaseInput) {
  const category = incident.category.trim().toLowerCase();
  const path = Object.hasOwn(categoryPaths, category) ? paths[categoryPaths[category]] : undefined;
  const operational = playbookResources(category, incident.trackingId);
  const missing = [
    !incident.trackingId.trim() && (!incident.sourceReference || /without (?:a )?tracking|no tracking (?:id|reference)|tracking (?:id|reference) (?:missing|unavailable)/i.test(incident.description)) && "tracking reference",
    !incident.description.trim() && "issue summary",
    (!incident.shipmentStatus.trim() || /^(unknown|not provided)$/i.test(incident.shipmentStatus.trim())) && "shipment status",
  ].filter(Boolean);
  const checks = [...new Set([
    ...(!path ? ["The reported category has no configured resolution path."] : []),
    ...(missing.length ? [`Supply the missing ${missing.join(", ")}.`] : []),
    ...(/conflicting proof of delivery|contradictory delivery records/i.test(incident.description) ? ["Verify the conflicting delivery evidence before choosing a recovery action."] : []),
    ...(path === paths.hub && !operational.hubQueue ? ["Retrieve verified hub capacity and workload policy before approving an allocation."] : []),
    ...(path === paths.sla && (!operational.service || incident.slaHours == null) ? ["An applicable SLA policy and documented time remaining are required."] : []),
    ...(incident.requiresReview ? [incident.reviewReason || "An operator must verify this case."] : []),
  ])];
  return {
    key: path ? `v3:${path.title}` : "",
    acceptedKey: path ? `v2:${path === paths.failed || path === paths.wrongDelivery ? "Failed or wrong delivery" : path.title}` : "",
    previousKey: path === paths.wrongDelivery ? "v3:Wrong address or route problem" : "",
    title: checks.length ? paths.review.title : path?.title || paths.review.title,
    checks,
    steps: (checks.length ? paths.review.steps : path?.steps || paths.review.steps) as Step[],
    conditionalSteps: (path?.steps || []) as Step[],
  };
}

export const manualReviewSteps = new Set(paths.review.steps.map(({ id }) => id));

export function resolutionProgress(
  plan: ReturnType<typeof buildResolutionPlan>,
  actions: { actionType: string; details: string; approvalState: string }[],
) {
  // Actions are ordered newest first by the caller.
  const approvalIndex = actions.findIndex(({ actionType }) => ["APPROVE_PLAN", "RECLASSIFY", "EDIT_CASE", "REOPEN"].includes(actionType));
  const approval = actions[approvalIndex];
  const approved = Boolean(plan.key && !plan.checks.length && approval?.actionType === "APPROVE_PLAN" && approval.approvalState === "APPROVED"
    && [plan.key, plan.acceptedKey, plan.previousKey].some((key) => key && approval.details.startsWith(`${key}\n`)));
  const current = approved ? actions.slice(0, approvalIndex) : [];
  const completed = new Set(current.map(({ actionType }) => actionType));
  const latestMessage = current.find(({ actionType }) => ["DRAFT_MESSAGE", "GENERATE_DRAFT", "SAVE_COMMUNICATION", "APPROVE_MESSAGE"].includes(actionType));
  if (latestMessage && latestMessage.actionType !== "APPROVE_MESSAGE") {
    completed.delete("APPROVE_MESSAGE");
  }
  const next = plan.steps.find(({ id, optional }) => !optional && !completed.has(id));
  return { approved, completed, next };
}

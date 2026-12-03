type Step = {
  id: string;
  label: string;
  systems?: string[];
  mode?: "demo" | "draft";
  optional?: boolean;
  after?: string;
};

const customerUpdate: Step = {
  id: "APPROVE_MESSAGE", label: "Review customer update", systems: ["CRM", "Gmail", "WhatsApp"], mode: "draft",
};

const paths = {
  delay: {
    title: "Delivery delay",
    steps: [
      { id: "REVIEW_TRACKING", label: "Review latest confirmed tracking event", systems: ["Tracking API"] },
      { id: "REROUTE", label: "Review route option", systems: ["TMS"], mode: "demo", optional: true, after: "REVIEW_TRACKING" },
      { id: "REASSIGN_DRIVER", label: "Review driver reassignment", systems: ["Fleet"], mode: "demo", optional: true, after: "REVIEW_TRACKING" },
      { id: "UPDATE_ETA", label: "Review revised ETA", systems: ["OMS", "CRM"], mode: "demo", optional: true, after: "REVIEW_TRACKING" },
      { id: "NOTIFY_STAFF", label: "Record staff notification", systems: ["OMS"] },
      customerUpdate,
      { id: "MONITOR_DELIVERY", label: "Record a verified delivery update", systems: ["Tracking API"] },
    ],
  },
  missing: {
    title: "Missing parcel",
    steps: [
      { id: "TRACE_PARCEL", label: "Record parcel trace findings", systems: ["Tracking API"] },
      { id: "CHECK_LAST_SCAN", label: "Verify last scan or hub", systems: ["Tracking API"] },
      { id: "START_INVESTIGATION", label: "Record investigation details", systems: ["OMS"] },
      { id: "RECOVERY_REVIEW", label: "Record recovery or escalation outcome", systems: ["OMS"] },
    ],
  },
  damaged: {
    title: "Damaged parcel",
    steps: [
      { id: "REVIEW_EVIDENCE", label: "Record evidence request or inspection", systems: ["CRM"] },
      { id: "REVIEW_CLAIM", label: "Document hold or claim review", systems: ["OMS", "CRM"] },
      customerUpdate,
      { id: "CLAIM_OUTCOME", label: "Record replacement, refund or claim decision", systems: ["CRM"] },
    ],
  },
  failed: {
    title: "Failed or wrong delivery",
    steps: [
      { id: "VERIFY_ADDRESS", label: "Verify address or proof of delivery", systems: ["OMS", "Tracking API"] },
      { id: "REVIEW_RECOVERY", label: "Review rescheduling, pickup or recovery", systems: ["TMS", "Fleet"] },
      { id: "CONFIRM_DELIVERY_PLAN", label: "Record confirmed delivery plan", systems: ["OMS"] },
      customerUpdate,
    ],
  },
  breakdown: {
    title: "Driver unavailability or vehicle breakdown",
    steps: [
      { id: "IDENTIFY_LOAD", label: "Verify affected SwiftTrack shipments", systems: ["Fleet"] },
      { id: "CHECK_CAPACITY", label: "Review available driver capacity and zone", systems: ["Fleet"] },
      { id: "REASSIGN_DRIVER", label: "Dispatch an eligible demo driver", systems: ["Fleet"], mode: "demo" },
      { id: "REROUTE", label: "Choose a compatible demo route", systems: ["TMS"], mode: "demo", optional: true, after: "REASSIGN_DRIVER" },
      { id: "UPDATE_ETA", label: "Recalculate ETA from demo route", systems: ["OMS"], mode: "demo", optional: true, after: "REASSIGN_DRIVER" },
    ],
  },
  address: {
    title: "Wrong address or route problem",
    steps: [
      { id: "VERIFY_ADDRESS", label: "Verify corrected address or proof of delivery", systems: ["OMS", "Tracking API"] },
      { id: "REVIEW_RECOVERY", label: "Review compatible route alternatives", systems: ["TMS"] },
      { id: "REROUTE", label: "Approve demo dispatch route", systems: ["TMS"], mode: "demo", optional: true, after: "REVIEW_RECOVERY" },
      { id: "CONFIRM_DELIVERY_PLAN", label: "Record the corrected dispatch plan", systems: ["OMS"] },
      customerUpdate,
    ],
  },
} satisfies Record<string, { title: string; steps: Step[] }>;

const categoryPaths: Record<string, keyof typeof paths> = {
  delay: "delay", "delivery delay": "delay",
  "missing parcel": "missing", "lost parcel": "missing",
  "damaged item": "damaged", "damaged parcel": "damaged", damage: "damaged",
  "failed delivery": "failed", "failed delivery attempt": "failed", "wrong delivery": "failed", "address query": "address", "wrong address": "address", "route problem": "address",
  "driver unavailable": "breakdown", "vehicle breakdown": "breakdown", "driver breakdown": "breakdown",
};

export const incidentCategories = ["Delay", "Vehicle breakdown", "Driver unavailable", "Missing parcel", "Damaged item", "Failed delivery", "Wrong delivery", "Wrong address", "Route problem", "Address query", "Other"] as const;
export const resolutionStepIds = new Set<string>(Object.values(paths).flatMap(({ steps }) => (steps as Step[]).map(({ id }) => id)));

type CaseInput = {
  category: string;
  trackingId: string;
  description: string;
  shipmentStatus: string;
  requiresReview: boolean;
  reviewReason: string | null;
};

export function buildResolutionPlan(incident: CaseInput) {
  const category = incident.category.trim().toLowerCase();
  const path = Object.hasOwn(categoryPaths, category) ? paths[categoryPaths[category]] : undefined;
  const missing = [
    !incident.trackingId.trim() && "tracking reference",
    !incident.description.trim() && "issue summary",
    !incident.shipmentStatus.trim() && "shipment status",
  ].filter(Boolean);
  const checks = [...new Set([
    ...(!path ? ["The reported category has no configured resolution path."] : []),
    ...(missing.length ? [`Supply the missing ${missing.join(", ")}.`] : []),
    ...(incident.requiresReview ? [incident.reviewReason || "An operator must verify this case."] : []),
  ])];
  return {
    key: path ? `v2:${path.title}` : "",
    title: path?.title || "Manual assessment",
    checks,
    steps: (path?.steps || []) as Step[],
  };
}

export function resolutionProgress(
  plan: ReturnType<typeof buildResolutionPlan>,
  actions: { actionType: string; details: string; approvalState: string }[],
) {
  // Actions are ordered newest first by the caller.
  const approvalIndex = actions.findIndex(({ actionType }) => actionType === "APPROVE_PLAN" || actionType === "RECLASSIFY");
  const approval = actions[approvalIndex];
  const approved = Boolean(plan.key && !plan.checks.length && approval?.approvalState === "APPROVED" && approval.details.startsWith(`${plan.key}\n`));
  const current = approved ? actions.slice(0, approvalIndex) : [];
  const completed = new Set(current.map(({ actionType }) => actionType));
  if (current.find(({ actionType }) => ["DRAFT_MESSAGE", "APPROVE_MESSAGE"].includes(actionType))?.actionType === "DRAFT_MESSAGE") {
    completed.delete("APPROVE_MESSAGE");
  }
  const next = plan.steps.find(({ id, optional }) => !optional && !completed.has(id));
  return { approved, completed, next };
}

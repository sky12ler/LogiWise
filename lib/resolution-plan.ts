type Step = {
  id: string;
  label: string;
  systems?: string[];
  mode?: "demo" | "draft";
  optional?: boolean;
};

const customerUpdate: Step = {
  id: "APPROVE_MESSAGE", label: "Review customer update", systems: ["CRM", "Gmail", "WhatsApp"], mode: "draft",
};

const paths = {
  delay: {
    title: "Delivery delay",
    steps: [
      { id: "REROUTE", label: "Review route option", systems: ["TMS"], mode: "demo" },
      { id: "REASSIGN_DRIVER", label: "Review driver reassignment", systems: ["Fleet"], mode: "demo", optional: true },
      { id: "UPDATE_ETA", label: "Review revised ETA", systems: ["OMS", "CRM"], mode: "demo" },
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
} satisfies Record<string, { title: string; steps: Step[] }>;

const categoryPaths: Record<string, keyof typeof paths> = {
  delay: "delay", "delivery delay": "delay",
  "missing parcel": "missing", "lost parcel": "missing",
  "damaged item": "damaged", "damaged parcel": "damaged", damage: "damaged",
  "failed delivery": "failed", "wrong delivery": "failed", "address query": "failed",
};

export const incidentCategories = ["Delay", "Missing parcel", "Damaged item", "Failed delivery", "Wrong delivery", "Address query", "Other"] as const;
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
    key: path ? `v1:${path.title}` : "",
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
  const completed = new Set(approved ? actions.slice(0, approvalIndex).map(({ actionType }) => actionType) : []);
  const next = plan.steps.find(({ id, optional }) => !optional && !completed.has(id));
  return { approved, completed, next };
}

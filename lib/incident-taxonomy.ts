import type { ActionKey, FeasibilityItemKey } from "./action-registry";

export type RecoveryCapability = "tracking" | "pod" | "route" | "driver" | "eta" | "redelivery" | "pickup" | "intercept" | "correction" | "return" | "hub-priority" | "transfer" | "split";
export type StepPhase = "verify" | "execute" | "communicate" | "monitor";
export type FeasibilityState = "READY_FOR_APPROVAL" | "REQUIRES_REVERIFICATION" | "INELIGIBLE" | "NO_FEASIBLE_OPTION" | "REQUIRES_REVIEW" | "REVALIDATION_REQUIRED";

export type PlanStep = {
  id: string;
  label: string;
  phase: StepPhase;
  action?: ActionKey;
  systems?: string[];
  mode?: "demo" | "draft" | "source";
  optional?: boolean;
  after?: string;
  capability?: RecoveryCapability;
};

/** Facts used to choose a row of a category's action matrix. Fleet and time facts exist only on the server. */
export type ConditionFacts = {
  text: string;
  status: string;
  capabilities: RecoveryCapability[];
  providerCapabilities: RecoveryCapability[];
  proofOfDelivery: boolean;
  evidenceOnFile: boolean;
  fleet?: { loadKnown: boolean; fresh: boolean; fullReplacement: boolean; routeFeasible: boolean; currentRouteFeasible: boolean; partial: boolean; breachPredicted: boolean };
  hub?: { verified: boolean; fits: boolean } | null;
  service?: { verified: boolean; thresholdMet: boolean } | null;
};

export type MatrixCondition = {
  id: string;
  label: string;
  strategy: string;
  state?: FeasibilityState;
  needs?: ("fleet" | "time")[];
  when?: (facts: ConditionFacts) => boolean;
  default?: boolean;
  steps: PlanStep[];
};

export type EvidenceFacts = {
  text: string;
  trackingSupplied: boolean;
  statusKnown: boolean;
  sourceRecord: boolean;
  evidenceOnFile: boolean;
  customerImpact: boolean;
  slaSupplied: boolean;
  proofOfDelivery: boolean;
};

export type CategoryKey =
  | "delay" | "breakdown" | "driver" | "capacity" | "hub" | "sla" | "missing" | "damaged" | "failed"
  | "wrongDelivery" | "wrongAddress" | "route" | "addressQuery" | "returned" | "refused" | "enquiry" | "packaging" | "other";

export type CategoryDefinition = {
  key: CategoryKey;
  label: string;
  aliases: string[];
  triggers: string[];
  requiredEvidence: { label: string; met: (facts: EvidenceFacts) => boolean }[];
  rootCauses: [label: string, pattern: RegExp][];
  feasibility: FeasibilityItemKey[];
  conditions: MatrixCondition[];
  decisions: { approve: string; reject: string; replan: string };
  monitoring: string;
  closure: string;
};

// ---------------------------------------------------------------------------------------------
// Shared step definitions. A playbook row lists step IDs and may override optional/after.
// ---------------------------------------------------------------------------------------------
const stepCatalogue = {
  REVIEW_TRACKING: { label: "Review the latest confirmed tracking event", phase: "verify", systems: ["Tracking API"] },
  REFRESH_TRACKING: { label: "Refresh demo tracking", phase: "verify", mode: "source", capability: "tracking", optional: true },
  NOTIFY_STAFF: { label: "Record staff notification", phase: "communicate", systems: ["OMS"] },
  MONITOR_DELIVERY: { label: "Record a verified delivery update", phase: "monitor", systems: ["Tracking API"] },
  IDENTIFY_LOAD: { label: "Verify the affected shipments and load", phase: "verify", systems: ["Fleet"] },
  REFRESH_SOURCE: { label: "Record the latest available source findings", phase: "verify", optional: true },
  PREPARE_TRANSFER: { label: "Prepare the load transfer at the hub", phase: "execute", action: "transfer-shipment", systems: ["Fleet", "WMS"], mode: "demo", capability: "transfer" },
  REASSIGN_DRIVER: { label: "Execute the approved driver assignment", phase: "execute", action: "reassign-driver", systems: ["Fleet"], mode: "demo", capability: "driver" },
  ALLOCATE_CAPACITY: { label: "Allocate the load to the approved vehicle", phase: "execute", action: "allocate-capacity", systems: ["Fleet"], mode: "demo", capability: "driver" },
  SPLIT_LOAD: { label: "Allocate the covered shipments to the partial option", phase: "execute", action: "split-load", systems: ["Fleet"], mode: "demo", capability: "split" },
  REROUTE: { label: "Execute the approved route", phase: "execute", action: "reroute", systems: ["TMS"], mode: "demo", capability: "route" },
  UPDATE_ETA: { label: "Recalculate ETA from the route", phase: "execute", action: "update-eta", systems: ["OMS"], mode: "demo", capability: "eta" },
  ESCALATE_INCIDENT: { label: "Escalate to the responsible owner", phase: "execute", action: "escalate", systems: ["OMS"] },
  MONITOR_RECOVERY: { label: "Monitor handover and delivery progress", phase: "monitor", systems: ["Fleet", "Tracking API"] },
  TRACE_PARCEL: { label: "Record parcel trace findings", phase: "verify", action: "trace-parcel", systems: ["Tracking API"] },
  CHECK_LAST_SCAN: { label: "Verify the last scan or hub", phase: "verify", systems: ["Tracking API"] },
  CHECK_POD: { label: "Check proof of delivery", phase: "verify", mode: "source", capability: "pod", optional: true },
  START_INVESTIGATION: { label: "Open the investigation with an owner", phase: "execute", action: "trace-parcel", systems: ["OMS"] },
  OPEN_CLAIMS_REVIEW: { label: "Open claims review", phase: "execute", action: "open-claims", optional: true },
  RECOVERY_REVIEW: { label: "Record the recovery or escalation outcome", phase: "monitor", systems: ["OMS"] },
  REVIEW_EVIDENCE: { label: "Review the damage evidence or inspection", phase: "verify", systems: ["CRM"] },
  REQUEST_EVIDENCE: { label: "Request photos and an inspection report", phase: "verify", systems: ["CRM"] },
  START_INSPECTION: { label: "Start parcel inspection", phase: "verify", optional: true },
  REVIEW_CLAIM: { label: "Document the hold or claims review", phase: "execute", action: "open-claims", systems: ["OMS", "CRM"] },
  CLAIM_POLICY_REVIEW: { label: "Refer replacement or compensation for policy review", phase: "execute", action: "open-claims", optional: true },
  CLAIM_OUTCOME: { label: "Record the independently authorised outcome", phase: "monitor", systems: ["CRM"] },
  VERIFY_ADDRESS: { label: "Verify the delivery address and recipient instructions", phase: "verify", systems: ["OMS", "Tracking API"] },
  REVIEW_RECOVERY: { label: "Compare the documented recovery options", phase: "verify", systems: ["TMS", "Fleet"] },
  SCHEDULE_REDELIVERY: { label: "Schedule an eligible demo redelivery", phase: "execute", action: "schedule-redelivery", mode: "demo", capability: "redelivery", optional: true },
  ARRANGE_PICKUP: { label: "Arrange a demo pickup", phase: "execute", action: "schedule-redelivery", mode: "demo", capability: "pickup", optional: true },
  CONFIRM_DELIVERY_PLAN: { label: "Record the confirmed delivery outcome", phase: "monitor", systems: ["OMS"] },
  REQUEST_CORRECTION: { label: "Record the demo address correction", phase: "execute", action: "intercept-correct", mode: "demo", capability: "correction", optional: true },
  REQUEST_INTERCEPT: { label: "Request a demo intercept", phase: "execute", action: "intercept-correct", mode: "demo", capability: "intercept", optional: true },
  WRONG_DELIVERY_INVESTIGATION: { label: "Open and assign a wrong-delivery investigation", phase: "execute", action: "trace-parcel", systems: ["OMS"] },
  VERIFY_ROUTE_ISSUE: { label: "Verify the reported route problem", phase: "verify", systems: ["TMS"] },
  VERIFY_HUB_QUEUE: { label: "Verify the backlog and reserve lane", phase: "verify", systems: ["WMS"] },
  PRIORITISE_HUB_QUEUE: { label: "Execute the priority processing allocation", phase: "execute", action: "prioritise-hub", systems: ["WMS"], mode: "demo", capability: "hub-priority" },
  MONITOR_HUB_QUEUE: { label: "Record the next verified processing count", phase: "monitor", systems: ["WMS"] },
  VERIFY_SLA_POLICY: { label: "Verify the applicable policy and commitment", phase: "verify", systems: ["OMS"] },
  RECORD_SLA_ESCALATION: { label: "Escalate to the verified service owner", phase: "execute", action: "escalate", systems: ["OMS"], mode: "demo" },
  MONITOR_SLA: { label: "Record the next verified SLA or delivery outcome", phase: "monitor", systems: ["OMS"] },
  CONFIRM_RETURN_REASON: { label: "Confirm the return or refusal reason", phase: "verify" },
  REVIEW_RETURN: { label: "Review return eligibility and merchant instructions", phase: "verify" },
  ARRANGE_RETURN: { label: "Arrange an eligible demo return to sender", phase: "execute", action: "arrange-return", mode: "demo", capability: "return", optional: true },
  RETURN_OUTCOME: { label: "Record the verified return outcome", phase: "monitor" },
  RECORD_GUIDANCE: { label: "Record the source guidance or packaging feedback", phase: "communicate" },
  APPROVE_MESSAGE: { label: "Review the customer update", phase: "communicate", action: "customer-update", systems: ["CRM", "Gmail", "WhatsApp"], mode: "draft" },
  REQUEST_INFORMATION: { label: "Request the missing incident information", phase: "verify" },
  // Generic operator-recorded steps. Recovery options override the label with the specific decision or check.
  VERIFY_FACTS: { label: "Verify the documented facts", phase: "verify" },
  RECORD_DECISION: { label: "Record the operator decision", phase: "execute" },
  CONFIRM_OUTCOME: { label: "Record the verified outcome", phase: "monitor" },
} satisfies Record<string, Omit<PlanStep, "id">>;

export type StepId = keyof typeof stepCatalogue;
export type StepRef = StepId | [StepId, Partial<Pick<PlanStep, "optional" | "after" | "label">>];
const steps = (...refs: StepRef[]): PlanStep[] => refs.map((ref) => {
  const [id, override] = Array.isArray(ref) ? ref : [ref, {}];
  return { id, ...stepCatalogue[id], ...override } as PlanStep;
});
export const planSteps = steps;
/** Every step the server can record, including the steps used only by recovery options. */
export const catalogueSteps = steps(...(Object.keys(stepCatalogue) as StepId[]));

export const reviewSteps = steps("REQUEST_INFORMATION", "REFRESH_SOURCE");

// ---------------------------------------------------------------------------------------------
// Reusable evidence predicates and fleet condition rows.
// ---------------------------------------------------------------------------------------------
const has = (pattern: RegExp) => (facts: EvidenceFacts) => pattern.test(facts.text);
const tracking = { label: "Tracking or shipment reference", met: (f: EvidenceFacts) => f.trackingSupplied };
const shipmentStatus = { label: "Current shipment status", met: (f: EvidenceFacts) => f.statusKnown };
const sourceScan = { label: "Latest provider scan", met: (f: EvidenceFacts) => f.sourceRecord };
const commitment = { label: "Delivery commitment or SLA", met: (f: EvidenceFacts) => f.slaSupplied || /deadline|commitment|appointment|by \d/.test(f.text) };
const customerImpact = { label: "Documented customer impact", met: (f: EvidenceFacts) => f.customerImpact };
const photos = { label: "Photos or inspection report", met: (f: EvidenceFacts) => f.evidenceOnFile || /photo|inspection report|evidence supplied/.test(f.text) };
const affectedLoad = { label: "Affected shipments and load weight", met: has(/\d+\s?kg|shipments?|load|parcels/) };

const noLoad: MatrixCondition = {
  id: "load-unverified", label: "Affected load not verified", needs: ["fleet"], state: "REQUIRES_REVERIFICATION",
  when: (f) => !f.fleet?.loadKnown, strategy: "Verify the affected shipments before choosing resources",
  steps: steps("IDENTIFY_LOAD", ["ESCALATE_INCIDENT", { optional: true, after: "IDENTIFY_LOAD" }], ["APPROVE_MESSAGE", { optional: true }]),
};
const staleFleet: MatrixCondition = {
  id: "evidence-stale", label: "Dispatch or location evidence is stale", needs: ["fleet"], state: "REQUIRES_REVERIFICATION",
  when: (f) => Boolean(f.fleet?.loadKnown && !f.fleet.fresh), strategy: "Re-verify dispatch evidence before committing resources",
  steps: steps("IDENTIFY_LOAD", "REFRESH_SOURCE", ["APPROVE_MESSAGE", { optional: true }]),
};
const noFeasible = (strategy: string): MatrixCondition => ({
  id: "no-feasible", label: "No verified feasible resource", needs: ["fleet"], state: "NO_FEASIBLE_OPTION",
  strategy, steps: steps("ESCALATE_INCIDENT", "APPROVE_MESSAGE", "MONITOR_RECOVERY"),
});

const decisionsForResources = {
  approve: "Approve only when the selected driver, vehicle and route are Eligible. The server re-checks the fleet at approval and before each execution step.",
  reject: "Reject the plan when the selection or evidence is wrong. The incident stays open and a new plan can be accepted.",
  replan: "Replan when a resource changes after approval. Executed assignments stay recorded. Only pending steps are rebuilt.",
};
const decisionsForCase = {
  approve: "Approve when the required evidence is recorded and the chosen option is documented as available.",
  reject: "Reject the plan when the evidence does not support it. The incident stays open.",
  replan: "Replan when new evidence changes the condition. Recorded results stay in history.",
};

export const categoryDefinitions: CategoryDefinition[] = [
  {
    key: "delay", label: "Delay", aliases: ["delay", "delivery delay", "delayed delivery"],
    triggers: ["The latest scan or ETA is later than the commitment", "The shipment is held, stuck or still in transit after its estimate"],
    requiredEvidence: [tracking, sourceScan, { label: "Delay reason", met: has(/closure|weather|disrupt|backlog|breakdown|linehaul|held|stuck|reason/) }, commitment],
    rootCauses: [["Road closure on the assigned route", /road closure|closure/], ["Linehaul or route disruption", /linehaul|route disrupt/], ["Hub backlog", /backlog|congest/], ["Weather", /weather|flood|storm/], ["Vehicle or driver issue", /breakdown|driver/]],
    feasibility: ["route", "window", "communication"],
    conditions: [
      { id: "evidence-stale", label: "Location evidence is stale", needs: ["fleet"], state: "REQUIRES_REVERIFICATION", when: (f) => Boolean(f.fleet?.loadKnown && !f.fleet.fresh),
        strategy: "Re-verify the current location before changing the route", steps: steps("REVIEW_TRACKING", "REFRESH_TRACKING", "NOTIFY_STAFF", "APPROVE_MESSAGE") },
      { id: "breach-reroute", label: "SLA breach predicted and a feasible route exists", needs: ["fleet", "time"], when: (f) => Boolean(f.fleet?.breachPredicted && f.fleet.routeFeasible),
        strategy: "Reroute to protect the delivery commitment", steps: steps("REVIEW_TRACKING", "REFRESH_TRACKING", ["REROUTE", { after: "REVIEW_TRACKING" }], ["UPDATE_ETA", { after: "REROUTE" }], "NOTIFY_STAFF", "APPROVE_MESSAGE", "MONITOR_DELIVERY") },
      { id: "breach-no-route", label: "SLA breach predicted and no feasible route", needs: ["fleet", "time"], state: "NO_FEASIBLE_OPTION", when: (f) => Boolean(f.fleet?.breachPredicted),
        strategy: "Escalate the predicted breach and update the ETA", steps: steps("REVIEW_TRACKING", "REFRESH_TRACKING", "ESCALATE_INCIDENT", ["UPDATE_ETA", { optional: true }], "APPROVE_MESSAGE", "MONITOR_DELIVERY") },
      { id: "monitor-eta", label: "No SLA breach predicted", default: true,
        strategy: "Confirm the delay and keep the customer informed", steps: steps("REVIEW_TRACKING", "REFRESH_TRACKING", ["UPDATE_ETA", { optional: true, after: "REVIEW_TRACKING" }], "NOTIFY_STAFF", "APPROVE_MESSAGE", "MONITOR_DELIVERY") },
    ],
    decisions: decisionsForResources,
    monitoring: "Next verified tracking event or an ETA exception.", closure: "Verified delivery, or an approved revised plan with the customer informed.",
  },
  {
    key: "breakdown", label: "Vehicle breakdown", aliases: ["vehicle breakdown", "driver breakdown", "van breakdown"],
    triggers: ["The assigned vehicle is out of service", "The vehicle's active load needs another vehicle"],
    requiredEvidence: [{ label: "Out-of-service vehicle ID", met: has(/van|vehicle|vh-|st-van/) }, affectedLoad, { label: "Fresh transfer location", met: (f) => f.sourceRecord || /hub|depot|bay/.test(f.text) }, commitment],
    rootCauses: [["Mechanical failure", /mechanical|engine|broke down|breakdown|out of service/], ["Accident", /accident|collision/], ["Tyre or electrical fault", /tyre|tire|battery|electrical/]],
    feasibility: ["driver", "vehicle", "transfer", "route", "window", "hub", "communication"],
    conditions: [
      noLoad, staleFleet,
      { id: "full-reroute", label: "Full replacement and feasible route", needs: ["fleet"], when: (f) => Boolean(f.fleet?.fullReplacement && f.fleet.routeFeasible), default: true,
        strategy: "Transfer the load, reassign the driver and reroute", steps: steps("PREPARE_TRANSFER", ["REASSIGN_DRIVER", { after: "PREPARE_TRANSFER" }], ["REROUTE", { after: "REASSIGN_DRIVER" }], ["UPDATE_ETA", { after: "REROUTE" }], "APPROVE_MESSAGE", "MONITOR_RECOVERY") },
      { id: "full-current-route", label: "Full replacement on the current route", needs: ["fleet"], when: (f) => Boolean(f.fleet?.fullReplacement && f.fleet.currentRouteFeasible),
        strategy: "Transfer the load and reassign the driver on the current route", steps: steps("PREPARE_TRANSFER", ["REASSIGN_DRIVER", { after: "PREPARE_TRANSFER" }], ["UPDATE_ETA", { after: "REASSIGN_DRIVER" }], "APPROVE_MESSAGE", "MONITOR_RECOVERY") },
      { id: "partial-capacity", label: "Only partial capacity available", needs: ["fleet"], state: "NO_FEASIBLE_OPTION", when: (f) => Boolean(f.fleet?.partial),
        strategy: "Split the load and escalate the uncovered shipments", steps: steps("SPLIT_LOAD", "ESCALATE_INCIDENT", "APPROVE_MESSAGE", "MONITOR_RECOVERY") },
      noFeasible("Escalate: no verified replacement for the load"),
    ],
    decisions: decisionsForResources,
    monitoring: "Fleet assignment acknowledgement, handover scan and each shipment's arrival.", closure: "Every affected shipment delivered or explicitly escalated.",
  },
  {
    key: "driver", label: "Driver unavailable", aliases: ["driver unavailable", "driver absent"],
    triggers: ["The assigned driver cannot start or finish the route", "The vehicle is available but has no driver"],
    requiredEvidence: [{ label: "Unavailable driver ID or assignment", met: has(/driver|assignment/) }, affectedLoad, { label: "Roster and duty evidence", met: (f) => f.sourceRecord || /duty|roster|shift/.test(f.text) }],
    rootCauses: [["Sickness or absence", /sick|absent|leave/], ["Duty hours exhausted", /duty|hours|shift/], ["Licence or qualification issue", /licen[cs]e|qualif/]],
    feasibility: ["driver", "vehicle", "window", "communication"],
    conditions: [
      noLoad, staleFleet,
      { id: "reassign", label: "Eligible replacement driver", needs: ["fleet"], when: (f) => Boolean(f.fleet?.fullReplacement), default: true,
        strategy: "Reassign an eligible driver to the held assignment", steps: steps("REASSIGN_DRIVER", ["UPDATE_ETA", { after: "REASSIGN_DRIVER" }], "APPROVE_MESSAGE", "MONITOR_RECOVERY") },
      noFeasible("Escalate: no eligible replacement driver"),
    ],
    decisions: decisionsForResources,
    monitoring: "Driver acknowledgement and the first scan on the reassigned route.", closure: "Assignment confirmed and each shipment delivered or escalated.",
  },
  {
    key: "capacity", label: "Capacity shortage", aliases: ["capacity shortage", "vehicle capacity"],
    triggers: ["The load exceeds the available vehicle capacity", "An assigned vehicle became unavailable and the load must be reallocated"],
    requiredEvidence: [affectedLoad, { label: "Vehicle limits and current loads", met: (f) => f.sourceRecord || /kg|capacity|payload/.test(f.text) }],
    rootCauses: [["Vehicle unavailable", /unavailable|out of service/], ["Volume surge", /surge|peak|volume/], ["Overbooked route", /overbook|over capacity/]],
    feasibility: ["driver", "vehicle", "transfer", "window", "communication"],
    conditions: [
      noLoad, staleFleet,
      { id: "allocate", label: "One vehicle can carry the whole load", needs: ["fleet"], when: (f) => Boolean(f.fleet?.fullReplacement), default: true,
        strategy: "Allocate the whole load to one verified vehicle", steps: steps("PREPARE_TRANSFER", ["ALLOCATE_CAPACITY", { after: "PREPARE_TRANSFER" }], ["UPDATE_ETA", { optional: true, after: "ALLOCATE_CAPACITY" }], "APPROVE_MESSAGE", "MONITOR_RECOVERY") },
      { id: "split", label: "Only partial capacity available", needs: ["fleet"], state: "NO_FEASIBLE_OPTION", when: (f) => Boolean(f.fleet?.partial),
        strategy: "Split the load and escalate the uncovered shipments", steps: steps("SPLIT_LOAD", "ESCALATE_INCIDENT", "APPROVE_MESSAGE", "MONITOR_RECOVERY") },
      noFeasible("Escalate: no verified capacity for the load"),
    ],
    decisions: decisionsForResources,
    monitoring: "Fleet allocation acknowledgement and the next handover scan.", closure: "Every shipment covered or explicitly escalated.",
  },
  {
    key: "hub", label: "Hub congestion", aliases: ["hub congestion", "sorting backlog"],
    triggers: ["The sorting backlog exceeds normal processing", "Priority parcels are waiting in a general queue"],
    requiredEvidence: [{ label: "Verified backlog count", met: has(/backlog|queue/) }, { label: "Reserve lane and priority policy", met: has(/reserve|priority|lane/) }],
    rootCauses: [["Volume surge", /surge|peak|volume/], ["Staff shortage", /staff/], ["Equipment fault", /conveyor|scanner|equipment/], ["Inbound backlog", /backlog|intake/]],
    feasibility: ["hub", "communication"],
    conditions: [
      { id: "priority-lane", label: "Reserve lane has enough slots", when: (f) => f.hub?.fits !== false, default: true,
        strategy: "Move documented priority parcels to the reserve lane", steps: steps("VERIFY_HUB_QUEUE", "PRIORITISE_HUB_QUEUE", "MONITOR_HUB_QUEUE", "APPROVE_MESSAGE") },
      { id: "lane-full", label: "Reserve lane is too small", state: "NO_FEASIBLE_OPTION", when: (f) => f.hub?.fits === false,
        strategy: "Escalate the backlog to the hub supervisor", steps: steps("VERIFY_HUB_QUEUE", "ESCALATE_INCIDENT", "MONITOR_HUB_QUEUE", "APPROVE_MESSAGE") },
    ],
    decisions: decisionsForCase,
    monitoring: "WMS queue acceptance and the next processing count.", closure: "The affected queue has cleared.",
  },
  {
    key: "sla", label: "SLA escalation", aliases: ["sla escalation", "impact escalation"],
    triggers: ["A documented commitment is close to breach", "The customer escalates a service commitment"],
    requiredEvidence: [{ label: "Applicable SLA policy", met: (f) => f.sourceRecord || /policy|commitment/.test(f.text) }, commitment, shipmentStatus, customerImpact],
    rootCauses: [["Upstream delay", /delay|held/], ["Priority commitment at risk", /priority|commitment/]],
    feasibility: ["window", "communication"],
    conditions: [
      { id: "threshold-met", label: "Escalation threshold met", needs: ["time"], when: (f) => Boolean(f.service?.thresholdMet), default: true,
        strategy: "Escalate to the verified service owner", steps: steps("VERIFY_SLA_POLICY", "RECORD_SLA_ESCALATION", "MONITOR_SLA", "APPROVE_MESSAGE") },
      { id: "watch", label: "Escalation threshold not yet met", needs: ["time"],
        strategy: "Watch the commitment until the threshold", steps: steps("VERIFY_SLA_POLICY", "MONITOR_SLA", "APPROVE_MESSAGE") },
    ],
    decisions: decisionsForCase,
    monitoring: "Next source confirmation or the service deadline.", closure: "Verified delivery or the escalation owner's disposition.",
  },
  {
    key: "missing", label: "Missing parcel", aliases: ["missing parcel", "lost parcel"],
    triggers: ["No scan after the last confirmed handover", "The customer reports non-receipt without proof of delivery"],
    requiredEvidence: [tracking, { label: "Last confirmed scan and time", met: (f) => f.sourceRecord }, { label: "Handover log or proof of delivery", met: (f) => f.proofOfDelivery || /handover|manifest/.test(f.text) }],
    rootCauses: [["Missed transfer scan", /transfer|scan/], ["Mis-sort at hub", /sort|hub/], ["Theft", /theft|stolen/], ["Unrecorded delivery", /deliver/]],
    feasibility: ["hub", "claims", "communication"],
    conditions: [
      { id: "pod-recorded", label: "Proof of delivery recorded", when: (f) => f.proofOfDelivery,
        strategy: "Contest the recorded delivery and investigate the handover", steps: steps("TRACE_PARCEL", ["CHECK_POD", { optional: false }], "START_INVESTIGATION", ["OPEN_CLAIMS_REVIEW", { after: "START_INVESTIGATION" }], ["APPROVE_MESSAGE", { optional: true, after: "START_INVESTIGATION" }], "RECOVERY_REVIEW") },
      { id: "trace", label: "Last scan known, no proof of delivery", default: true,
        strategy: "Trace from the last confirmed scan", steps: steps("TRACE_PARCEL", "REFRESH_TRACKING", "CHECK_LAST_SCAN", "CHECK_POD", "START_INVESTIGATION", ["OPEN_CLAIMS_REVIEW", { after: "START_INVESTIGATION" }], ["APPROVE_MESSAGE", { optional: true, after: "START_INVESTIGATION" }], "RECOVERY_REVIEW") },
    ],
    decisions: decisionsForCase,
    monitoring: "Next facility search result or verified scan.", closure: "Confirmed recovery, handover or an authorised claims referral.",
  },
  {
    key: "damaged", label: "Damaged item", aliases: ["damaged item", "damaged parcel", "damage"],
    triggers: ["The contents are reported broken or damaged", "An inspection finds damage to the item"],
    requiredEvidence: [photos, { label: "Declared value and claims terms", met: has(/value|rm\s?\d|claim/) }, shipmentStatus],
    rootCauses: [["Handling damage", /crush|drop|handling/], ["Insufficient packaging", /packag/], ["Damage in transit", /transit|broken|crack/]],
    feasibility: ["claims", "communication"],
    conditions: [
      { id: "evidence-on-file", label: "Damage evidence on file", when: (f) => f.evidenceOnFile, default: true,
        strategy: "Review the evidence and open a claims review", steps: steps("REVIEW_EVIDENCE", ["START_INSPECTION", { after: "REVIEW_EVIDENCE" }], "REVIEW_CLAIM", ["CLAIM_POLICY_REVIEW", { after: "REVIEW_CLAIM" }], "APPROVE_MESSAGE", "CLAIM_OUTCOME") },
      { id: "evidence-outstanding", label: "Damage evidence outstanding",
        strategy: "Request photos and inspection before any claims decision", steps: steps("REQUEST_EVIDENCE", ["START_INSPECTION", { after: "REQUEST_EVIDENCE" }], "APPROVE_MESSAGE", ["REVIEW_CLAIM", { optional: true, after: "REQUEST_EVIDENCE" }], "CLAIM_OUTCOME") },
    ],
    decisions: decisionsForCase,
    monitoring: "Inspection outcome or an independently approved claim decision.", closure: "Authorised outcome documented. Compensation needs a separate decision.",
  },
  {
    key: "failed", label: "Failed delivery", aliases: ["failed delivery", "failed delivery attempt", "repeat failed delivery"],
    triggers: ["A delivery attempt failed and the parcel returned to the hub", "The recipient was unavailable or refused access"],
    requiredEvidence: [{ label: "Attempt history", met: (f) => f.sourceRecord || /attempt/.test(f.text) }, { label: "Recipient instructions", met: has(/recipient|instruction|address/) }, { label: "Provider retry entitlement", met: (f) => f.sourceRecord }],
    rootCauses: [["Recipient unavailable", /unavailable|not home|absent/], ["Address incomplete", /address|unit/], ["Access refused", /access|refus/]],
    feasibility: ["redelivery", "return", "communication"],
    conditions: [
      { id: "attempts-exhausted", label: "Attempt limit reached", when: (f) => /attempts? exhausted|limit reached|final attempt/.test(f.text),
        strategy: "Obtain merchant instructions before return or escalation", steps: steps("VERIFY_ADDRESS", ["REVIEW_RECOVERY", { label: "Obtain the merchant instruction" }], ["ARRANGE_RETURN", { after: "REVIEW_RECOVERY" }], ["ESCALATE_INCIDENT", { optional: true, after: "REVIEW_RECOVERY" }], "APPROVE_MESSAGE", "CONFIRM_DELIVERY_PLAN") },
      { id: "attempt-remaining", label: "An attempt remains", default: true,
        strategy: "Book an eligible redelivery or pickup", steps: steps("VERIFY_ADDRESS", ["REVIEW_RECOVERY", { label: "Review rescheduling or pickup options" }], ["SCHEDULE_REDELIVERY", { after: "REVIEW_RECOVERY" }], ["ARRANGE_PICKUP", { after: "REVIEW_RECOVERY" }], "CONFIRM_DELIVERY_PLAN", "APPROVE_MESSAGE") },
    ],
    decisions: decisionsForCase,
    monitoring: "Carrier schedule confirmation and the next attempt scan.", closure: "Outcome of an allowed delivery or pickup attempt confirmed.",
  },
  {
    key: "wrongDelivery", label: "Wrong delivery", aliases: ["wrong delivery", "conflicting proof of delivery"],
    triggers: ["Proof of delivery shows a different recipient or unit", "The customer reports a delivery they did not receive"],
    requiredEvidence: [{ label: "Proof of delivery", met: (f) => f.proofOfDelivery }, { label: "Reported correct destination", met: has(/unit|address|recipient/) }, tracking],
    rootCauses: [["Wrong unit or recipient", /unit|neighbour|recipient/], ["Driver handover error", /handover|driver/]],
    feasibility: ["claims", "redelivery", "communication"],
    conditions: [
      { id: "pod-recorded", label: "Proof of delivery recorded", default: true,
        strategy: "Investigate the recorded handover and retrieve the parcel", steps: steps("VERIFY_ADDRESS", "CHECK_POD", "WRONG_DELIVERY_INVESTIGATION", "REVIEW_RECOVERY", "APPROVE_MESSAGE", "CONFIRM_DELIVERY_PLAN") },
    ],
    decisions: decisionsForCase,
    monitoring: "Retrieval confirmation or investigation outcome.", closure: "Parcel retrieved and redelivered, or a claims referral authorised.",
  },
  {
    key: "wrongAddress", label: "Wrong address", aliases: ["wrong address", "incorrect postcode"],
    triggers: ["The recorded address or postcode is wrong", "The recipient supplies a corrected address"],
    requiredEvidence: [{ label: "Recipient-supplied correction", met: has(/correct|postcode|address/) }, { label: "Carrier lock status", met: (f) => f.statusKnown }],
    rootCauses: [["Customer entry error", /customer|entered|typo/], ["Postcode discrepancy", /postcode/], ["Unit missing", /unit/]],
    feasibility: ["route", "redelivery", "communication"],
    conditions: [
      { id: "locked", label: "Address locked or out for delivery", when: (f) => /address locked|out for delivery/.test(f.status),
        strategy: "Request an intercept, since the record is locked", steps: steps("VERIFY_ADDRESS", ["REQUEST_INTERCEPT", { after: "VERIFY_ADDRESS" }], ["ESCALATE_INCIDENT", { optional: true, after: "VERIFY_ADDRESS" }], "APPROVE_MESSAGE", "CONFIRM_DELIVERY_PLAN") },
      { id: "correctable", label: "Correction allowed before dispatch", default: true,
        strategy: "Correct the address before dispatch", steps: steps("VERIFY_ADDRESS", ["REQUEST_CORRECTION", { after: "VERIFY_ADDRESS" }], ["REQUEST_INTERCEPT", { after: "VERIFY_ADDRESS" }], ["REROUTE", { optional: true, after: "VERIFY_ADDRESS" }], "CONFIRM_DELIVERY_PLAN", "APPROVE_MESSAGE") },
    ],
    decisions: decisionsForCase,
    monitoring: "Carrier correction confirmation.", closure: "Accepted correction and a delivery to the verified address.",
  },
  {
    key: "route", label: "Route problem", aliases: ["route problem", "route issue"],
    triggers: ["The planned route is blocked or restricted", "The route cannot meet the delivery window"],
    requiredEvidence: [{ label: "Reported route restriction", met: has(/route|road|closure|restrict/) }, affectedLoad, commitment],
    rootCauses: [["Road closure", /closure/], ["Access restriction", /restrict|access/], ["Planning error", /plan/]],
    feasibility: ["route", "window", "communication"],
    conditions: [
      { id: "reroute", label: "Feasible alternative route", needs: ["fleet"], when: (f) => Boolean(f.fleet?.routeFeasible), default: true,
        strategy: "Move the shipments to a feasible route", steps: steps("VERIFY_ROUTE_ISSUE", ["REROUTE", { after: "VERIFY_ROUTE_ISSUE" }], ["UPDATE_ETA", { after: "REROUTE" }], "APPROVE_MESSAGE", "MONITOR_DELIVERY") },
      { id: "no-route", label: "No feasible alternative route", needs: ["fleet"], state: "NO_FEASIBLE_OPTION",
        strategy: "Escalate: no verified alternative route", steps: steps("VERIFY_ROUTE_ISSUE", "ESCALATE_INCIDENT", "APPROVE_MESSAGE", "MONITOR_DELIVERY") },
    ],
    decisions: decisionsForResources,
    monitoring: "First scan on the new route.", closure: "Shipments delivered on the approved route.",
  },
  {
    key: "addressQuery", label: "Address query", aliases: ["address query", "address clarification"],
    triggers: ["The address is incomplete", "The carrier asks for a detail before the next attempt"],
    requiredEvidence: [{ label: "Missing address detail", met: has(/unit|address|postcode|detail/) }, shipmentStatus],
    rootCauses: [["Unit number missing", /unit/], ["Landmark or access detail missing", /landmark|access|gate/]],
    feasibility: ["communication"],
    conditions: [
      { id: "clarify", label: "Recipient can supply the detail", default: true,
        strategy: "Confirm the missing detail with the recipient", steps: steps(["VERIFY_ADDRESS", { label: "Request and verify the missing address detail" }], ["REQUEST_CORRECTION", { after: "VERIFY_ADDRESS" }], "APPROVE_MESSAGE", "CONFIRM_DELIVERY_PLAN") },
    ],
    decisions: decisionsForCase,
    monitoring: "Recipient reply and the next attempt scan.", closure: "Detail confirmed and the next attempt recorded.",
  },
  {
    key: "returned", label: "Returned parcel", aliases: ["returned parcel", "parcel return"],
    triggers: ["The parcel is returning or has returned to sender", "The return reason must be confirmed"],
    requiredEvidence: [{ label: "Return reason", met: has(/return|refus|reason/) }, { label: "Current depot location", met: (f) => f.sourceRecord }, { label: "Merchant instruction", met: has(/merchant|instruction/) }],
    rootCauses: [["Recipient refusal", /refus/], ["Undeliverable address", /address|undeliverable/], ["Attempts exhausted", /attempt/]],
    feasibility: ["return", "redelivery", "communication"],
    conditions: [
      { id: "return-path", label: "Return or redelivery to decide", default: true,
        strategy: "Confirm the reason and follow the merchant instruction", steps: steps("CONFIRM_RETURN_REASON", "REVIEW_RETURN", ["ARRANGE_RETURN", { after: "REVIEW_RETURN" }], ["SCHEDULE_REDELIVERY", { label: "Request an eligible demo redelivery", after: "REVIEW_RETURN" }], ["APPROVE_MESSAGE", { optional: true, after: "REVIEW_RETURN" }], "RETURN_OUTCOME") },
    ],
    decisions: decisionsForCase,
    monitoring: "Return receipt scan or a confirmed redelivery plan.", closure: "Return receipt verified or the approved alternative outcome.",
  },
  {
    key: "refused", label: "Delivery refused", aliases: ["delivery refused", "refused delivery"],
    triggers: ["The recipient refused the delivery", "The merchant must decide on return or redelivery"],
    requiredEvidence: [{ label: "Refusal reason", met: has(/refus|reason/) }, { label: "Merchant instruction", met: has(/merchant|instruction/) }],
    rootCauses: [["Changed mind", /changed|no longer/], ["Damaged on arrival", /damage/], ["Unexpected charge", /charge|fee|cod/]],
    feasibility: ["return", "redelivery", "communication"],
    conditions: [
      { id: "merchant-instruction", label: "Merchant return instruction recorded", when: (f) => f.capabilities.includes("return"), default: true,
        strategy: "Arrange the merchant return", steps: steps("CONFIRM_RETURN_REASON", "REVIEW_RETURN", ["ARRANGE_RETURN", { after: "REVIEW_RETURN" }], ["APPROVE_MESSAGE", { optional: true, after: "REVIEW_RETURN" }], "RETURN_OUTCOME") },
      { id: "await-instruction", label: "No merchant instruction yet",
        strategy: "Hold the parcel and obtain the merchant instruction", steps: steps("CONFIRM_RETURN_REASON", ["REVIEW_RETURN", { label: "Obtain the merchant instruction" }], ["SCHEDULE_REDELIVERY", { label: "Request an eligible demo redelivery", after: "REVIEW_RETURN" }], ["APPROVE_MESSAGE", { optional: true, after: "REVIEW_RETURN" }], "RETURN_OUTCOME") },
    ],
    decisions: decisionsForCase,
    monitoring: "Return receipt scan or redelivery confirmation.", closure: "Return receipt verified or the approved alternative outcome.",
  },
  {
    key: "enquiry", label: "Routine enquiry", aliases: ["routine enquiry", "delivery status enquiry"],
    triggers: ["The customer asks a question without a delivery exception"],
    requiredEvidence: [{ label: "Customer question", met: has(/ask|how|enquir|question|status/) }],
    rootCauses: [["Information request", /./]],
    feasibility: ["communication"],
    conditions: [{ id: "answer", label: "No delivery exception", default: true, strategy: "Answer from the documented source", steps: steps("RECORD_GUIDANCE", "APPROVE_MESSAGE") }],
    decisions: decisionsForCase,
    monitoring: "Customer acknowledgement.", closure: "Answer sent with the documented source.",
  },
  {
    key: "packaging", label: "Damaged packaging", aliases: ["damaged packaging"],
    triggers: ["The outer packaging is marked or torn", "The customer reports the contents"],
    requiredEvidence: [{ label: "Contents condition", met: has(/intact|contents|item/) }, photos],
    rootCauses: [["Handling wear", /scuff|mark|torn|dent/], ["Packaging quality", /packag/]],
    feasibility: ["claims", "communication"],
    conditions: [
      { id: "contents-suspected", label: "Contents damage suspected", when: (f) => !/(?:item|contents|product) (?:is |are )?intact|cosmetic/.test(f.text) && /broken|crack|leak|damaged item|contents damaged/.test(f.text),
        strategy: "Treat as possible item damage and collect evidence", steps: steps("REQUEST_EVIDENCE", ["REVIEW_CLAIM", { optional: true, after: "REQUEST_EVIDENCE" }], "APPROVE_MESSAGE") },
      { id: "cosmetic", label: "Contents intact", default: true, strategy: "Record packaging feedback", steps: steps("RECORD_GUIDANCE", "APPROVE_MESSAGE") },
    ],
    decisions: decisionsForCase,
    monitoring: "Customer acknowledgement.", closure: "Feedback recorded and the customer answered.",
  },
  {
    key: "other", label: "Other", aliases: ["other"],
    triggers: ["The report does not match a configured category"],
    requiredEvidence: [tracking, shipmentStatus, { label: "What happened", met: (f) => f.text.trim().length > 12 }],
    rootCauses: [],
    feasibility: [],
    conditions: [],
    decisions: { approve: "No plan can be approved until the case is classified.", reject: "Not applicable.", replan: "Correct the category to build a plan." },
    monitoring: "Next evidence submission.", closure: "Correct the missing facts before any operational step.",
  },
];

export const incidentCategories = categoryDefinitions.map(({ label }) => label) as readonly string[];

const byAlias = new Map(categoryDefinitions.flatMap((definition) => definition.aliases.map((alias) => [alias, definition] as const)));

export function categoryDefinition(category: string) {
  const definition = byAlias.get(category.trim().toLowerCase());
  return definition && definition.key !== "other" ? definition : undefined;
}

export const allPlanSteps = categoryDefinitions.flatMap(({ conditions }) => conditions.flatMap((condition) => condition.steps));

/**
 * Picks the action-matrix row. Conditions that need fleet or time facts are skipped when those facts are absent,
 * so the browser and tests fall back to the documented default row.
 */
export function selectCondition(definition: CategoryDefinition, facts?: ConditionFacts, saved?: string | null) {
  if (saved) {
    const stored = definition.conditions.find(({ id }) => id === saved);
    if (stored) return stored;
  }
  if (facts) {
    const matched = definition.conditions.find((condition) => {
      if (condition.needs?.includes("fleet") && !facts.fleet) return false;
      if (condition.needs?.includes("time") && facts.service === undefined && !facts.fleet) return false;
      return condition.when ? condition.when(facts) : !condition.default;
    });
    if (matched) return matched;
  }
  return definition.conditions.find((condition) => condition.default) ?? definition.conditions[definition.conditions.length - 1];
}

// ---------------------------------------------------------------------------------------------
// Classification: primary category, secondary impacts, root cause and required evidence.
// ---------------------------------------------------------------------------------------------
const secondaryRules: [string, RegExp, CategoryKey[]][] = [
  ["Delay", /\bdelay(?:ed)?\b|\blate\b|\bheld\b|\bstuck\b|interrupt|still in transit/, ["delay", "sla", "enquiry", "packaging"]],
  ["Damaged item", /broken|shattered|crushed|smashed|contents damaged|leak/, ["damaged", "packaging"]],
  ["Missing parcel", /location (?:is |remains )?unknown|no (?:confirmed )?(?:scan|delivery)|not (?:been )?received|nonreceipt/, ["missing", "wrongDelivery"]],
  ["Hub congestion", /backlog|congest/, ["hub"]],
  ["Capacity shortage", /payload|over capacity|no candidate with enough|exceeds? (?:the )?capacity/, ["capacity"]],
];

export type ClassificationInput = {
  category: string;
  description: string;
  shipmentStatus: string;
  customerImpact?: string | null;
  trackingId: string;
  slaHours?: number | null;
  sourceReason?: string | null;
  evidence: EvidenceFacts;
};

export function classifyIncident(input: ClassificationInput) {
  const definition = categoryDefinition(input.category);
  const key = definition?.key ?? "other";
  const text = `${input.description} ${input.customerImpact || ""} ${input.shipmentStatus}`.toLowerCase();
  const secondary = secondaryRules.filter(([, pattern, exclude]) => !exclude.includes(key) && pattern.test(text)).map(([label]) => label);
  if (input.slaHours != null && input.slaHours <= 8 && key !== "sla") secondary.push("SLA escalation");
  const causeText = `${input.sourceReason || ""} ${text}`.toLowerCase();
  const cause = definition?.rootCauses.find(([, pattern]) => pattern.test(causeText));
  const evidence = (definition ?? categoryDefinitions.find(({ key: entry }) => entry === "other")!).requiredEvidence
    .map(({ label, met }) => ({ label, met: met(input.evidence) }));
  return {
    primary: definition?.label ?? "Other",
    key,
    secondary: [...new Set(secondary)],
    rootCause: cause ? { label: cause[0], basis: input.sourceReason ? "Synthetic source reason" : "Reported description", confirmed: Boolean(input.sourceReason) }
      : { label: "Unconfirmed: requires investigation", basis: "No matching documented cause", confirmed: false },
    evidence,
    triggers: definition?.triggers ?? [],
  };
}

// Single-match intake classifier for reports filed as "Other". Kept deliberately strict.
const intakeSignals: [RegExp, string][] = [
  [/hub congestion|sorting backlog/i, "Hub congestion"],
  [/capacity shortage/i, "Capacity shortage"],
  [/sla escalation/i, "SLA escalation"],
  [/vehicle breakdown|van broke down/i, "Vehicle breakdown"],
  [/driver unavailable/i, "Driver unavailable"],
  [/parcel damaged|crushed|broken item|item inside parcel broken/i, "Damaged item"],
  [/missing parcel|parcel missing|lost parcel/i, "Missing parcel"],
  [/wrong address|incorrect postcode/i, "Wrong address"],
  [/failed delivery|recipient unavailable/i, "Failed delivery"],
  [/delivery refused|returned parcel|parcel return/i, "Delivery refused"],
  [/\bdelayed\b|\bdelay\b/i, "Delay"],
];

export function classifyReportedCategory(description: string) {
  const matches = intakeSignals.filter(([pattern]) => pattern.test(description));
  return matches.length === 1 ? matches[0][1] : "Other";
}

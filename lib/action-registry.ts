// Every recovery action that can change an operational record. Steps in a playbook point at one of
// these entries, so preconditions, inputs and confirmation evidence are defined once.

export type FeasibilityItemKey = "driver" | "vehicle" | "transfer" | "route" | "window" | "hub" | "redelivery" | "claims" | "return" | "communication";

export type ActionKey =
  | "reassign-driver" | "reroute" | "transfer-shipment" | "allocate-capacity" | "split-load" | "update-eta"
  | "prioritise-hub" | "schedule-redelivery" | "intercept-correct" | "trace-parcel" | "open-claims"
  | "arrange-return" | "escalate" | "customer-update" | "resolve";

export type ActionDefinition = {
  label: string;
  inputs: string[];
  preconditions: string[];
  /** Feasibility checklist items that must not be Ineligible (or blocking Requires Verification) before execution. */
  requires: FeasibilityItemKey[];
  expected: string;
  evidence: string;
  /** Operational actions change a shipment, resource or case owner. Their results survive a replan. */
  operational: boolean;
};

export const actionRegistry: Record<ActionKey, ActionDefinition> = {
  "reassign-driver": {
    label: "Reassign driver",
    inputs: ["Approved driver ID", "Approved vehicle ID", "Affected shipment IDs"],
    preconditions: ["Driver and vehicle available", "Remaining payload covers the load", "Remaining duty covers transfer and route", "Handling qualification verified"],
    requires: ["driver", "vehicle"],
    expected: "Shipments assigned to the approved driver and vehicle in the fleet record.",
    evidence: "Fleet assignment receipt and the next handover scan.",
    operational: true,
  },
  reroute: {
    label: "Reroute",
    inputs: ["Approved route ID", "Affected shipment IDs"],
    preconditions: ["Route available in the load zone", "Load within route payload limit", "Every shipment arrives before its delivery deadline"],
    requires: ["route", "window"],
    expected: "Shipments moved to the approved route with a recalculated arrival time.",
    evidence: "TMS route confirmation with stop sequence and arrival estimates.",
    operational: true,
  },
  "transfer-shipment": {
    label: "Transfer shipment",
    inputs: ["Transfer hub and bay", "Load (kg) and shipment IDs", "Handover window", "Handling minutes"],
    preconditions: ["Transfer point evidence is fresh", "Receiving driver reaches the hub inside the handover window"],
    requires: ["transfer", "driver"],
    expected: "Transfer prepared at the hub for the receiving driver.",
    evidence: "Transfer register entry, then the physical handover scan.",
    operational: true,
  },
  "allocate-capacity": {
    label: "Allocate capacity",
    inputs: ["Approved driver and vehicle", "Affected shipment IDs"],
    preconditions: ["One available vehicle can carry the whole load", "Driver duty and qualification verified"],
    requires: ["driver", "vehicle"],
    expected: "The whole load allocated to one verified vehicle.",
    evidence: "Fleet allocation receipt and handover scan.",
    operational: true,
  },
  "split-load": {
    label: "Split load",
    inputs: ["Partial driver and vehicle", "Covered shipment IDs", "Uncovered shipment IDs"],
    preconditions: ["Partial option has free payload for the covered shipments", "Uncovered shipments are escalated"],
    requires: [], // The full-load checks are expected to fail here; the server re-checks the partial option before executing.
    expected: "Covered shipments allocated. Uncovered shipments listed for escalation.",
    evidence: "Fleet allocation receipt for the covered shipments.",
    operational: true,
  },
  "update-eta": {
    label: "Update ETA",
    inputs: ["Current route", "Affected shipment IDs"],
    preconditions: ["Fresh dispatch location", "Route duration documented"],
    requires: ["window"],
    expected: "Estimated arrival recalculated for each shipment.",
    evidence: "Saved ETA per shipment from the route duration.",
    operational: true,
  },
  "prioritise-hub": {
    label: "Prioritise hub queue",
    inputs: ["Source queue", "Destination priority queue", "Priority parcel count"],
    preconditions: ["Verified backlog", "Reserve slots cover the priority parcels", "Documented priority policy"],
    requires: ["hub"],
    expected: "Priority parcels moved to the reserve lane.",
    evidence: "WMS acceptance receipt, then the next processing count.",
    operational: true,
  },
  "schedule-redelivery": {
    label: "Schedule redelivery",
    inputs: ["Provider slot or pickup point", "Recipient instructions"],
    preconditions: ["An attempt remains", "Provider slot is documented", "Address not locked"],
    requires: ["redelivery"],
    expected: "Redelivery or pickup booked with the provider.",
    evidence: "Provider booking reference and next attempt scan.",
    operational: true,
  },
  "intercept-correct": {
    label: "Intercept or correct address",
    inputs: ["Recipient-verified address", "Provider option"],
    preconditions: ["Record unlocked before dispatch", "Correction supplied by the recipient"],
    requires: [],
    expected: "Address correction or intercept request accepted by the provider.",
    evidence: "Provider acceptance of the correction or intercept.",
    operational: true,
  },
  "trace-parcel": {
    label: "Trace parcel",
    inputs: ["Last confirmed scan", "Handover log", "Investigator"],
    preconditions: ["Tracking reference supplied"],
    requires: [],
    expected: "Investigation opened with an owner and next expected scan.",
    evidence: "Investigation record and facility search result.",
    operational: false,
  },
  "open-claims": {
    label: "Open claims review",
    inputs: ["Photos or inspection report", "Declared value", "Claims terms"],
    preconditions: ["Damage or loss evidence on file"],
    requires: ["claims"],
    expected: "Claims review opened. No compensation is promised.",
    evidence: "Claims reference and the authorised decision.",
    operational: false,
  },
  "arrange-return": {
    label: "Arrange return",
    inputs: ["Return lane", "Merchant instruction"],
    preconditions: ["Merchant return instruction recorded", "Shipment not already returned"],
    requires: ["return"],
    expected: "Return to sender scheduled.",
    evidence: "Return booking and the receipt scan at the merchant.",
    operational: true,
  },
  escalate: {
    label: "Escalate incident",
    inputs: ["Escalation owner", "Reason and uncovered items"],
    preconditions: ["Documented reason for escalation"],
    requires: [],
    expected: "Case assigned to the escalation owner.",
    evidence: "Assignment record and owner acknowledgement.",
    operational: true,
  },
  "customer-update": {
    label: "Customer update",
    inputs: ["Approved message", "Verified recipient"],
    preconditions: ["Message uses only verified case facts"],
    requires: ["communication"],
    expected: "Customer message approved. Sending stays a separate step.",
    evidence: "Approved draft and the external send record.",
    operational: false,
  },
  resolve: {
    label: "Resolve case",
    inputs: ["Resolution notes"],
    preconditions: ["Every required step recorded", "Closure criteria met"],
    requires: [],
    expected: "Case closed with the verified outcome.",
    evidence: "Closure record in case history.",
    operational: false,
  },
};

export const actionKeys = Object.keys(actionRegistry) as ActionKey[];

type ChecklistEntry = { key: FeasibilityItemKey; label: string; status: "ELIGIBLE" | "INELIGIBLE" | "REQUIRES_VERIFICATION"; blocking: boolean; reasons: string[] };

/** Returns the reasons an action cannot run under the current feasibility checklist. Empty means it can run. */
export function actionBlockers(key: ActionKey, checklist: ChecklistEntry[]) {
  return actionRegistry[key].requires.flatMap((item) => {
    const entry = checklist.find((check) => check.key === item);
    if (!entry) return [];
    if (entry.status === "INELIGIBLE" || entry.status === "REQUIRES_VERIFICATION" && entry.blocking) {
      return [`${entry.label}: ${entry.reasons[0] ?? (entry.status === "INELIGIBLE" ? "Ineligible" : "Requires verification")}`];
    }
    return [];
  });
}

import { categoryDefinitions, type CategoryKey } from "./incident-taxonomy";
import { categoryOptions, rootCauseOf } from "./recovery-options";

/**
 * Recovery Plans groups the per-category recovery options (lib/recovery-options.ts) by recovery METHOD,
 * so one card covers e.g. every "reassign a driver or vehicle" option across all incident categories.
 * Every option name in the registry must map to exactly one method (enforced by tests/recovery-methods.test.ts).
 */
export type MethodGroup = "Fleet & route" | "Delivery & address" | "Parcel issues" | "Escalation & review";
export type RecoveryMethodId =
  | "driver-reassignment" | "load-transfer" | "rerouting" | "reschedule-redelivery" | "hub-processing"
  | "address-correction" | "hold-collection" | "return-to-sender"
  | "trace-investigate" | "inspect-repack" | "claims"
  | "escalation" | "customer-update" | "manual-review";

export const methodGroups: MethodGroup[] = ["Fleet & route", "Delivery & address", "Parcel issues", "Escalation & review"];

export const methodOptionNames: Record<RecoveryMethodId, string[]> = {
  "driver-reassignment": ["Reassign driver / vehicle", "Replace vehicle", "Reassign driver", "Reassign replacement driver", "Transfer assignment to another team",
    "Allocate spare vehicle", "Reallocate existing fleet", "Reassign route to another vehicle"],
  "load-transfer": ["Transfer entire load", "Split load across vehicles", "Split shipments"],
  rerouting: ["Reroute delivery", "Reroute assigned vehicle", "Adjust stop sequence", "Compare alternative routes", "Reroute to correct address"],
  "reschedule-redelivery": ["Continue / reschedule delivery", "Reschedule dispatch", "Reschedule lower-priority loads", "Reschedule processing", "Schedule redelivery",
    "Offer eligible redelivery", "Review redelivery", "Retrieve misdelivered parcel", "Arrange correct delivery"],
  "hub-processing": ["Expedite hub processing", "Priority sorting", "Allocate additional hub resources", "Transfer to alternative hub"],
  "address-correction": ["Correct address / delivery instructions", "Correct delivery address", "Intercept parcel", "Update permitted address fields",
    "Contact recipient for confirmation", "Verify address against order source"],
  "hold-collection": ["Arrange pickup point collection", "Hold at hub / arrange collection", "Redirect to approved collection point", "Hold / request merchant instructions"],
  "return-to-sender": ["Return to sender", "Continue return to sender", "Return / replacement coordination"],
  "trace-investigate": ["Trace from last scan", "Search last known hub / vehicle", "Investigate handover / POD", "Verify proof of delivery", "Verify merchant handover",
    "Confirm refusal reason", "Verify tracking / shipment status", "Request updated recovery ETA"],
  "inspect-repack": ["Inspect parcel", "Isolate / hold shipment", "Repack / continue delivery", "Repack parcel", "Inspect external packaging", "Hold for content inspection"],
  claims: ["Open claims review", "Claims / compensation review", "Claims / replacement review"],
  escalation: ["Escalate / request updated ETA", "Reschedule / escalate", "Escalate staffing shortage", "Escalate capacity shortage", "Escalate hub bottleneck",
    "Assign escalation owner", "Escalate to supervisor / account team", "Escalate investigation", "Escalate repeated failure", "Escalate address issue",
    "Hold / escalate until confirmed", "Escalate newly discovered issue", "Escalate to damaged item investigation", "Activate urgent recovery plan"],
  "customer-update": ["Provide verified status update", "Close enquiry"],
  "manual-review": ["Request missing evidence", "Assign manual reviewer", "Reclassify incident", "Escalate unclassified case"],
};

const methodByName = new Map(Object.entries(methodOptionNames).flatMap(([method, names]) => names.map((name) => [name, method as RecoveryMethodId])));

export function methodOfOption(name: string): RecoveryMethodId | undefined {
  return methodByName.get(name);
}

/** The options of one category that belong to a method. */
export function methodOptions(method: RecoveryMethodId, categoryKey: CategoryKey) {
  return (categoryOptions(categoryKey)?.options ?? []).filter(({ name }) => methodByName.get(name) === method);
}

/** Incident category labels that offer at least one option of this method. */
export function methodCategories(method: RecoveryMethodId) {
  return categoryDefinitions.filter(({ key }) => methodOptions(method, key).length > 0).map(({ label }) => label);
}

type MethodCase = { category: string; description: string; customerImpact?: string | null; shipmentStatus: string; analysis?: { plan: { condition: { id: string } | null } } };

/**
 * Whether a case's category offers this method for its root cause. Delay options are limited to the causes they apply to,
 * using the same report-text detection as the queue's Root cause filter.
 */
export function caseCanUse(method: RecoveryMethodId, incident: MethodCase, categoryKey: CategoryKey | undefined) {
  if (!categoryKey) return method === "manual-review";
  const cause = rootCauseOf(`${incident.description} ${incident.customerImpact || ""} ${incident.shipmentStatus}`);
  return methodOptions(method, categoryKey).some((option) => !option.causes || option.causes.includes(cause));
}

/** Whether the operator has already chosen an option of this method as the case's plan (stored as "opt:X"). */
export function caseChose(method: RecoveryMethodId, incident: MethodCase, categoryKey: CategoryKey | undefined) {
  const id = incident.analysis?.plan.condition?.id;
  if (!categoryKey || !id?.startsWith("opt:")) return false;
  return methodOptions(method, categoryKey).some((option) => `opt:${option.id}` === id);
}

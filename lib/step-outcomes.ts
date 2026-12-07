/**
 * Ready-made answers for the manual execution steps, so an operator records what they verified with one click
 * instead of typing a note. The chosen text is what gets saved as the step's result (the server still requires
 * a non-empty value and re-checks the step). An answer ending in "…" asks for a short detail before saving.
 * Steps whose result is a specific fact (a slot, a storage location) have no list and keep the text box.
 */
const byLabel: Record<string, string[]> = {
  "Request the updated recovery ETA from the dispatcher": ["ETA requested from the dispatcher", "Updated ETA received from the dispatcher…"],
  "Assign and record the physical search": ["Search assigned – parcel found", "Search assigned – parcel not found"],
  "Investigate the recorded handover": ["Handover matches the proof of delivery", "Handover does not match the proof of delivery…"],
  "Inspect the external packaging": ["Packaging damaged – contents intact", "Packaging damaged – contents may be damaged"],
  "Request and verify the missing address detail": ["Missing detail received and verified", "Recipient has not replied yet"],
  "Record the recipient-confirmed detail": ["Recipient confirmed the detail…"],
  "Verify against the order source": ["Matches the order source", "Differs from the order source…"],
  "Obtain the merchant instruction": ["Merchant: return to sender", "Merchant: redeliver", "Merchant: hold at hub"],
  "Review rescheduling or pickup options": ["Redelivery chosen", "Pickup point chosen", "Return to sender chosen"],
  "Compare the documented recovery options": ["Retrieve and redeliver", "Refer to claims review"],
  "Record the verified route comparison": ["Alternative route is better", "Current route remains best"],
  "Record the inspection result": ["Contents intact", "Contents damaged"],
  "Record the content inspection result": ["Contents intact", "Contents damaged"],
  "Record the hold release or next decision": ["Hold released – continue delivery", "Keep on hold…"],
  "Record the verified outcome": ["Outcome verified – resolved", "Not resolved…"],
  "Record the verified delivery location": ["Matches the proof-of-delivery address", "Delivered to a different address…", "Location not found"],
};

const byStep: Record<string, string[]> = {
  REVIEW_TRACKING: ["Latest scan confirms the delay", "Parcel is on schedule", "No recent scan – location unverified"],
  NOTIFY_STAFF: ["Dispatcher notified", "Hub team notified", "Dispatcher and hub team notified"],
  MONITOR_DELIVERY: ["Delivered – confirmed by tracking", "In transit on the revised schedule", "New problem reported…"],
  ESCALATE_INCIDENT: ["No verified recovery is available", "SLA is at risk", "Uncovered shipments need a decision"],
  VERIFY_HUB_QUEUE: ["Backlog and reserve lane confirmed", "Backlog already cleared", "Backlog figures could not be verified…"],
  MONITOR_HUB_QUEUE: ["Backlog cleared", "Backlog reducing", "Still backed up…"],
  MONITOR_RECOVERY: ["Handover completed", "Delivered – confirmed by tracking", "Handover delayed…", "Problem reported…"],
  IDENTIFY_LOAD: ["Affected shipments and load confirmed", "Load differs from the record…"],
  REFRESH_SOURCE: ["Source checked – no change", "Source shows new information…"],
  VERIFY_FACTS: ["Verified", "Could not verify…"],
  VERIFY_SLA_POLICY: ["Escalation threshold met", "Threshold not yet met", "Applicable policy not found…"],
  MONITOR_SLA: ["Recovered within SLA", "SLA breached", "Still at risk"],
  TRACE_PARCEL: ["Located at a hub", "Located on a vehicle", "Not located"],
  START_INVESTIGATION: ["Investigation opened and owner assigned"],
  OPEN_CLAIMS_REVIEW: ["Claims review opened"],
  RECOVERY_REVIEW: ["Parcel recovered", "Not recovered – escalated", "Not recovered – claim opened"],
  CHECK_LAST_SCAN: ["Last scan at a hub confirmed", "Last scan on a vehicle confirmed", "Last scan is unclear…"],
  CLAIM_OUTCOME: ["Replacement authorised", "Refund authorised", "Claim rejected", "Awaiting the authoriser's decision"],
  REVIEW_EVIDENCE: ["Damage confirmed by the evidence", "Damage not confirmed", "Evidence is insufficient…"],
  START_INSPECTION: ["Inspection started"],
  REVIEW_CLAIM: ["Parcel held for review", "Claims review opened"],
  CLAIM_POLICY_REVIEW: ["Referred for replacement review", "Referred for compensation review"],
  REQUEST_EVIDENCE: ["Photos and inspection report requested", "Photos received", "Customer has not responded"],
  VERIFY_ADDRESS: ["Address is correct as recorded", "Address corrected with the recipient…", "Recipient unreachable"],
  CONFIRM_DELIVERY_PLAN: ["Delivered", "Collected from the pickup point", "Held at hub", "Delivery failed again…"],
  CONFIRM_RETURN_REASON: ["Customer refused", "Wrong item", "Damaged on arrival", "Not ordered", "Recipient unavailable"],
  RETURN_OUTCOME: ["Returned to the merchant", "Return in transit", "Redelivered to the customer"],
  WRONG_DELIVERY_INVESTIGATION: ["Investigation opened and owner assigned"],
  VERIFY_ROUTE_ISSUE: ["Road closure confirmed", "Route restriction confirmed", "Route issue not confirmed"],
  REVIEW_RETURN: ["Return authorised by the merchant", "Merchant requested redelivery", "On hold – awaiting the merchant"],
  RECORD_GUIDANCE: ["Verified status shared with the customer", "Packaging feedback recorded", "Redirected to the right team"],
  REQUEST_INFORMATION: ["Missing information requested", "Information received"],
};

export function stepOutcomes(step: { id: string; label: string }): string[] | undefined {
  return byLabel[step.label] ?? byStep[step.id];
}

/** An answer ending in "…" needs a short detail typed before it is saved. */
export const needsDetail = (answer: string) => answer.endsWith("…");

export type ConditionId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18;
export type ConditionCategory = "Order & Source Verification" | "Shipping & Business Decisions" | "Booking & Dispatch" | "Tracking & Post-Dispatch Exceptions";
export type SellerChoice = "ACCEPT" | "REJECT" | "REPLAN" | "HOLD";

export type SmeCondition = {
  id: ConditionId; category: ConditionCategory; title: string;
  action: string; verify: string; onAccept: string; onReject: string; completes: string;
  /** Actions in the order log that count as submitting the accepted action. */
  submits: string[];
};

const A = "Order & Source Verification", B = "Shipping & Business Decisions", C = "Booking & Dispatch", D = "Tracking & Post-Dispatch Exceptions";
const condition = (id: ConditionId, category: ConditionCategory, title: string, action: string, verify: string, onAccept: string, onReject: string, completes: string, submits: string[]): SmeCondition =>
  ({ id, category, title, action, verify, onAccept, onReject, completes, submits });

export const smeConditions: Record<ConditionId, SmeCondition> = {
  1: condition(1, A, "Missing order information", "Correct the order, then reverify", "Required fields are complete and values are valid", "Open the correction form, save and reverify", "Stays in Requires Review until other evidence is supplied", "Every blocking field passes verification", ["EDIT"]),
  2: condition(2, A, "Conflicting order sources", "Compare source values, correct the conflict and reanalyse", "Source ID, timestamp, trusted version and seller confirmation", "Confirm the correct source, save the correction and reanalyse", "Name another authoritative source or escalate; shipping stays blocked", "The source conflict is resolved and reverified", ["EDIT", "REFRESH_QUOTE"]),
  3: condition(3, A, "Expired or stale quotation", "Refresh the quote and compare updated rates", "Quote reference, validity, provider response and service", "Request a new quote, verify it and update the analysis", "The old quote is kept as history only, never as a booking basis", "A fresh quote passes verification", ["REFRESH_QUOTE"]),
  4: condition(4, A, "Charge or quotation discrepancy", "Verify charges and request a correction or dispute", "Quoted items, accepted total and actual charge evidence", "Submit a charge review request", "Amend the dispute evidence or request a recheck", "The courier response and adjusted amount are recorded", ["ESCALATE", "REFRESH_QUOTE"]),
  5: condition(5, B, "No courier selected", "Get rates, compare couriers and select a service", "Destination, weight, size, coverage, price, ETA and restrictions", "Save the eligible courier as a shipping decision, then approve booking", "Choose another eligible option or change the priority", "Selection → approval → booking acknowledgement → tracking", ["PROPOSE_DECISION", "SELECT_SERVICE"]),
  6: condition(6, B, "Courier service ineligible", "Compare eligible alternatives, then change service or hold", "Each candidate's restrictions, coverage and the order state", "Select an eligible replacement and recalculate cost and ETA", "Hold the order or ask the provider to verify; ineligible booking stays blocked", "Replacement quote verified, selected and booked", ["PROPOSE_DECISION", "SELECT_SERVICE", "HOLD"]),
  7: condition(7, B, "Delivery promise at risk", "Compare a faster service, review the promise, update the customer or hold", "ETA source, promise date, feasible couriers and contribution", "Use a faster eligible service, or request an authorised promise change", "Keep the risk visible and choose hold or another alternative", "Promise risk cleared by an approved service or customer agreement", ["PROPOSE_DECISION", "REQUEST_COMMITMENT", "REVISE_COMMITMENT"]),
  8: condition(8, B, "Contribution below target", "Compare alternatives and review a documented exception", "Revenue, complete direct costs, shipping and the seller threshold", "Approve a documented financial exception or pick an option that meets the target", "Reject the loss-making option and compare couriers or costs again", "Threshold exception or revised contribution is approved", ["PROPOSE_DECISION", "APPROVE_BUDGET_EXCEPTION"]),
  9: condition(9, B, "Shipping budget exceeded", "Compare rates, approve a budget exception or select an alternative", "Total charge, budget, seller authority and profit impact", "Approve the budget exception, then reverify other limits", "Select a cheaper eligible courier or hold", "Approved exception and final shipping charge are recorded", ["APPROVE_BUDGET_EXCEPTION", "PROPOSE_DECISION"]),
  10: condition(10, B, "Missing financial evidence", "Complete cost data, recalculate and reanalyse", "Cost sources and whether every required cost is entered", "Complete the costs and recalculate contribution", "Financial conclusions stay unapproved until the data arrives", "Costs are complete and contribution is recalculated", ["EDIT", "RECALCULATE"]),
  11: condition(11, C, "Booking ready", "Approve the shipping decision, submit booking and verify confirmation", "Quote freshness, service, shipping readiness and approval", "Submit the booking request and wait for provider acknowledgement", "The order is kept and no external action is triggered", "Booking confirmation, AWB and tracking are recorded", ["APPROVE_DECISION", "BOOK"]),
  12: condition(12, C, "Booking pending or inconsistent", "Check booking status, verify the provider or escalate", "Booking reference, request ID, provider acknowledgement and duplicate risk", "Check the existing booking and wait for the result", "Request a manual review; a second booking is never created blindly", "Provider status is confirmed or failed", ["CONFIRM_BOOKING", "CHECK_BOOKING", "VERIFY_BOOKING"]),
  13: condition(13, C, "Pickup delay or missed handover", "Request an updated pickup, request ETA and notify the customer", "Booking reference, pickup evidence, provider response and promise risk", "Request a pickup update and wait for the courier", "Request an alternative pickup or escalate", "Pickup acknowledgement and an actual pickup event", ["REQUEST_COURIER"]),
  14: condition(14, D, "Delivery delay or stale tracking", "Refresh tracking, request ETA and update the customer", "Latest scan, ETA, promise and courier response", "Request an ETA and customer update, then keep monitoring", "Add evidence or request a different handling option", "Courier reply, new ETA and delivery outcome", ["REQUEST_COURIER", "REFRESH_TRACKING"]),
  15: condition(15, D, "Failed delivery or address issue", "Verify the reason, request redelivery, address review or pickup", "Failed attempts, recipient confirmation and carrier policy", "Request a feasible redelivery, pickup or address review", "Switch to pickup or a return review", "Recipient agreement, courier acknowledgement, new attempt and POD", ["REQUEST_COURIER"]),
  16: condition(16, D, "Missing or damaged parcel", "Open a parcel trace or damage inspection, then a claims review", "Last scan, POD, photos and claim eligibility", "Open the trace, inspection or claims review", "Change the scope or add evidence", "Case ID, investigation and claim decision", ["REQUEST_COURIER"]),
  17: condition(17, D, "Return or delivery refusal", "Request a return review and track RTS or an eligible redelivery", "Return reason, merchant policy and recipient instructions", "Request an RTS review or compliant redelivery and wait for confirmation", "Request new instructions from the merchant or customer", "Return reference, scans and merchant handover", ["REQUEST_COURIER"]),
  18: condition(18, D, "Unexpected charge or tracking conflict", "Dispute the charge or request status clarification", "Invoice, original quote, provider event and source time", "Open a charge review or tracking clarification", "Fetch the invoice and latest sources again", "Case reference, correction and provider response", ["REQUEST_COURIER"]),
};

type LoggedAction = { action: string; detail: string; createdAt: string };
const pattern = /^(ACCEPT|REJECT|REPLAN|HOLD) · Condition (\d+)(?: · ([\s\S]*))?$/;

export function sellerDecisionDetail(choice: SellerChoice, id: ConditionId, reason = "") {
  return `${choice} · Condition ${id}${reason.trim() ? ` · ${reason.trim()}` : ""}`;
}

export function latestSellerDecision(actions: LoggedAction[], id: ConditionId) {
  for (const entry of [...actions].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    if (entry.action !== "SELLER_DECISION") continue;
    const match = pattern.exec(entry.detail);
    if (match && Number(match[2]) === id) return { choice: match[1] as SellerChoice, reason: match[3] ?? "", createdAt: entry.createdAt };
  }
  return undefined;
}

export const timelineStages = ["Issue detected", "AI recommendation", "Seller decision", "Action submitted", "Awaiting / monitoring", "Resolved / escalated"] as const;

export type TimelineInput = {
  condition: ConditionId; actions: LoggedAction[]; escalated: boolean; held: boolean;
  /** An accepted proposal is already recorded (e.g. a pending shipping decision or a courier request). */
  implicitAccept: boolean; waiting: boolean;
};

export function conditionTimeline({ condition, actions, escalated, held, implicitAccept, waiting }: TimelineInput) {
  const spec = smeConditions[condition];
  const seller = latestSellerDecision(actions, condition);
  const since = seller?.createdAt ?? "";
  const submitted = actions.some(({ action, createdAt }) => spec.submits.includes(action) && createdAt >= since && (seller?.choice ?? "ACCEPT") === "ACCEPT");
  const choice: SellerChoice | undefined = seller?.choice ?? (held ? "HOLD" : implicitAccept ? "ACCEPT" : undefined);
  const accepted = choice === "ACCEPT";
  // Number of completed stages; the next stage is the current one.
  const reached = escalated ? 6 : !choice ? 2 : !accepted ? 3 : submitted || waiting ? 4 : 3;
  return { spec, seller, choice, reached, submitted: accepted && (submitted || waiting), waiting: accepted && waiting, escalated };
}

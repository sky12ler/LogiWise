import { courierRequestActions } from "./shipment-lifecycle";
import { latestSellerDecision, type ConditionId } from "./sme-conditions";

export type DecisionStatus = "Proposed" | "Accepted" | "Rejected" | "Replanning" | "Approved" | "On hold" | "Not required";
export type ExecutionStatus = "Not Started" | "Submitted" | "Pending Confirmation" | "Confirmed" | "Failed";
export type ResolutionStatus = "Needs Attention" | "Monitoring" | "Resolved" | "Escalated";

export type QueueOrder = {
  courier: string | null;
  bookingState: string;
  financialReview: boolean;
  held?: boolean;
  manuallyEscalated?: boolean;
  decisions: { kind: string; state: string; createdAt: string }[];
  actions?: { action: string; detail: string; createdAt: string }[];
  analysis: {
    check: { issues: { code: string }[] };
    problems: { code: string }[];
    business: { promise: { status: string }; financial: { belowThreshold: boolean; contribution: number | null; minimumContribution?: number | null } };
    best: { business: { financial: { contribution: number | null; belowThreshold: boolean } } } | null;
    options: { suitability: string }[];
    lifecycle: { status: string; issues: { code: string; kind?: keyof typeof courierRequestActions }[]; requests: { kind: string; state: string }[] };
    priority: { attention: boolean };
  };
};

export type QueuePhase = "BEFORE_BOOKING" | "DURING_SHIPPING" | "PROBLEM_RESOLUTION";
export const phaseLabels: Record<QueuePhase, string> = { BEFORE_BOOKING: "Before Booking", DURING_SHIPPING: "During Shipping", PROBLEM_RESOLUTION: "Problem Resolution" };
/** Courier-reported incidents that need a corrective decision. Booking, pickup and tracking risks stay in During Shipping. */
const incidentCodes = new Set(["DELAY", "ETA_PASSED", "FAILED_ATTEMPT", "REPEATED_FAILURE", "ADDRESS", "DAMAGE", "TRACE_REQUIRED", "RETURNED", "CHARGE_MISMATCH", "COURIER_CASE_OPEN"]);

export type QueueRow = {
  phase: QueuePhase;
  condition: ConditionId | null;
  issue: string; impact: string; feasibility: string; next: string; stage: 2 | 3;
  decision: DecisionStatus; execution: ExecutionStatus; resolution: ResolutionStatus;
};

const sourceConflicts = ["SOURCE_DESTINATION_CONFLICT", "SOURCE_PROMISE_CONFLICT", "OMS_WEIGHT_CONFLICT", "SOURCE_PARCEL_CONFLICT", "QUOTED_WEIGHT_CONFLICT", "SOURCE_QUOTE_TOTAL_CONFLICT", "BOOKING_COURIER_CONFLICT", "TRACKING_REFERENCE_CONFLICT"];
export const isBooked = (state: string) => !["NOT_BOOKED", "COURIER_SELECTED"].includes(state);
const operational = (kind: string) => kind === "KEEP_SERVICE" || kind === "SELECT_SERVICE";

type Case = Pick<QueueRow, "condition" | "issue" | "impact" | "feasibility" | "next" | "stage">;

// Every label below is plain language: a seller with no logistics training should understand each one.
const waitingForBooking: Omit<Case, "stage"> = { condition: 12, issue: "Waiting for booking confirmation", impact: "Don't book again until the courier confirms", feasibility: "Courier hasn't confirmed yet", next: "Check booking" };

function deliveryCase(order: QueueOrder): Case | undefined {
  const { lifecycle } = order.analysis;
  const issue = lifecycle.issues.find(({ code }) => code !== "COURIER_CASE_OPEN") ?? lifecycle.issues[0];
  if (!issue) return undefined;
  const request = issue.kind ? lifecycle.requests.find(({ kind }) => kind === issue.kind) : undefined;
  const response = request?.state === "CONFIRMED" ? "Courier replied · check the result" : request ? "Waiting for the courier's reply" : "Courier not contacted yet";
  const ask = (action: string) => request ? "Check courier reply" : action;
  const cases: Record<string, [ConditionId, string, string, string, string]> = {
    UNCONFIRMED_BOOKING: [12, waitingForBooking.issue, waitingForBooking.impact, waitingForBooking.feasibility, waitingForBooking.next],
    PICKUP_DELAY: [13, "Courier missed the pickup", "Parcel may leave late", response, ask("Ask for a new pickup time")],
    PICKUP_WINDOW: [13, "Courier missed the pickup", "Parcel may leave late", response, ask("Ask for a new pickup time")],
    DELAY: [14, "Courier delay", "May arrive after the promised date", response, ask("Ask for a new delivery date")],
    DELIVERY_PROMISE: [14, "Will arrive after the promised date", "Customer may be unhappy", response, ask("Ask for a new delivery date")],
    ETA_PASSED: [14, "Delivery is overdue", "Customer is still waiting", response, ask("Ask for a new delivery date")],
    STALE_SCAN: [14, "No tracking update", "Not sure where the parcel is", response, ask("Ask the courier for an update")],
    FAILED_ATTEMPT: [15, "Delivery attempt failed", "Customer didn't receive it", response, ask("Ask to deliver again")],
    REPEATED_FAILURE: [15, "Delivery failed again", "Parcel may be sent back", response, "Choose a delivery option"],
    ADDRESS: [15, "Problem with the address", "Delivery may fail", response, ask("Ask the courier to check the address")],
    DAMAGE: [16, "Parcel damaged", "You may need to make a claim", request ? response : "Photos or proof needed", ask("Ask for a damage check")],
    TRACE_REQUIRED: [16, "Parcel missing", "Parcel may be lost", response, ask("Ask the courier to find it")],
    RETURNED: [17, "Parcel being sent back", "Customer didn't get the order", "Return is on the way", "Watch the return"],
    CHARGE_MISMATCH: [18, "Charged more than quoted", "You earn less on this order", response, ask("Dispute the charge")],
    CONFLICT: [18, "Tracking is unclear", "Not sure where the parcel is", response, ask("Ask the courier for an update")],
    COURIER_CASE_OPEN: [14, "Waiting for the courier", "Problem not solved yet", "Waiting for the courier's reply", "Check courier reply"],
  };
  const [condition, title, impact, feasibility, next] = cases[issue.code]
    ?? [14, issue.code.toLowerCase().replaceAll("_", " "), "Delivery problem", response, issue.kind ? courierRequestActions[issue.kind] : "Check with the courier"];
  return { condition, issue: title, impact, feasibility, next, stage: 3 };
}

function planningCase(order: QueueOrder): Case {
  const { check, problems, business, best, options } = order.analysis;
  const codes = new Set([...check.issues.map(({ code }) => code), ...problems.map(({ code }) => code)]);
  const pending = order.decisions.some(({ state, kind }) => state === "PENDING_APPROVAL" && operational(kind));
  const compared = options.length > 0;
  const verified = options.filter(({ suitability }) => suitability === "VERIFIED").length;
  const notChecked = "Prices not checked yet";
  if (codes.has("ORDER_COMPLETENESS")) return { condition: 1, issue: "Order details missing", impact: "Can't ship until it's fixed", feasibility: "Fix the details first", next: "Fix order details", stage: 2 };
  if ([...codes].some((code) => sourceConflicts.includes(code))) {
    const weight = [...codes].some((code) => code.includes("WEIGHT"));
    return { condition: 2, issue: "Order details don't match", impact: "Shipping info may be wrong", feasibility: "Fix the details first", next: weight ? "Check parcel weight" : "Check order details", stage: 2 };
  }
  if (codes.has("SOURCE_RELIABILITY")) return { condition: 3, issue: "Shipping price expired", impact: "The price may have changed", feasibility: "Get a new price first", next: "Get new price", stage: 2 };
  if (codes.has("CHARGE_DISCREPANCY")) return { condition: 4, issue: "Charges don't add up", impact: "The total doesn't match the charges", feasibility: "Courier needs to check it", next: "Check charges", stage: 2 };
  if (codes.has("BOOKING_INCONSISTENCY")) return { ...waitingForBooking, stage: 3 };
  if (pending) return { condition: 11, issue: "Your choice needs confirming", impact: "Not booked yet", feasibility: "Ready to book", next: "Confirm and book", stage: 3 };
  if (order.financialReview) return { condition: 11, issue: "Price changed after you approved", impact: "The approved price is out of date", feasibility: "Choose again", next: "Choose courier again", stage: 2 };
  if (!order.courier || codes.has("COURIER_REQUIRED")) return { condition: 5, issue: "No courier chosen", impact: "Shipping not planned yet",
    feasibility: !compared ? notChecked : verified ? "Couriers available" : "No courier can take it", next: "Choose courier", stage: 2 };
  if (codes.has("SERVICE_ELIGIBILITY")) return { condition: 6, issue: "Courier can't take this parcel", impact: "Parcel can't ship this way", feasibility: !compared ? notChecked : verified ? "Other couriers available" : "No other courier found", next: "Choose another courier", stage: 2 };
  if (codes.has("DEADLINE_CONFLICT") || ["CONFLICT", "AT_RISK"].includes(business.promise.status)) {
    const meetsBoth = best && !best.business.financial.belowThreshold;
    return { condition: 7, issue: "Will arrive late", impact: business.financial.belowThreshold ? "Late and below your profit target" : "May miss the promised date",
      feasibility: !compared ? notChecked : !best ? "No courier arrives on time" : meetsBoth ? "A faster courier fits" : "Faster courier lowers profit",
      next: "Fix late delivery", stage: 2 };
  }
  if (business.financial.belowThreshold) return { condition: 8, issue: "Low profit", impact: "Below your profit target", feasibility: verified ? "A cheaper courier may help" : "Accept it or change the plan", next: "Review profit", stage: 2 };
  if (codes.has("BUDGET_CONFLICT")) return { condition: 9, issue: "Over budget", impact: "Shipping costs more than your budget", feasibility: verified ? "Cheaper courier available" : "Approve the extra cost or change", next: "Review cost", stage: 2 };
  if (codes.has("FINANCIAL_EVIDENCE")) return { condition: 10, issue: "Costs missing", impact: "Profit can't be worked out", feasibility: "Add the costs first", next: "Add costs", stage: 2 };
  return { condition: 11, issue: "Ready to ship", impact: "No problems found", feasibility: "All checks passed", next: "Book courier", stage: 3 };
}

function decisionStatus(order: QueueOrder, condition: ConditionId | null, needsDecision: boolean): DecisionStatus {
  if (order.financialReview) return "Replanning";
  const seller = condition ? latestSellerDecision(order.actions ?? [], condition) : undefined;
  const latest = order.decisions.filter(({ kind }) => operational(kind)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const recorded = latest?.state === "PENDING_APPROVAL" ? "Accepted" as const
    : latest && ["CONFIRMED", "EXECUTING"].includes(latest.state) ? "Approved" as const
      : latest && ["REQUIRES_REVIEW", "FAILED"].includes(latest.state) ? "Rejected" as const : undefined;
  if (seller && (!latest || seller.createdAt >= latest.createdAt)) {
    return seller.choice === "REJECT" ? "Rejected" : seller.choice === "REPLAN" ? "Replanning" : seller.choice === "HOLD" ? "On hold" : recorded === "Approved" ? "Approved" : "Accepted";
  }
  if (order.held) return "On hold";
  if (recorded) return recorded;
  return needsDecision ? "Proposed" : "Not required";
}

function executionStatus(order: QueueOrder): ExecutionStatus {
  const requests = order.analysis.lifecycle.requests;
  if (requests.some(({ state }) => state === "EXECUTION_PENDING")) return "Submitted";
  if (requests.some(({ state }) => state === "FAILED")) return "Failed";
  if (order.bookingState === "BOOKING_PENDING") return "Pending Confirmation";
  if (isBooked(order.bookingState)) return "Confirmed";
  return "Not Started";
}

export function sellerQueueRow(order: QueueOrder): QueueRow {
  const booked = isBooked(order.bookingState);
  const row: Case = (booked ? deliveryCase(order) : undefined) ?? (booked
    ? { condition: null, issue: order.analysis.lifecycle.status === "Delivered" ? "Delivered" : "On its way", impact: "No delivery problem", feasibility: "Tracking is up to date", next: "View shipment", stage: 3 }
    : planningCase(order));
  const needsDecision = !booked && row.stage === 2;
  const execution = executionStatus(order);
  const decision = decisionStatus(order, row.condition, needsDecision);
  const delivered = order.analysis.lifecycle.status === "Delivered";
  const resolution: ResolutionStatus = order.manuallyEscalated ? "Escalated"
    : delivered && !order.analysis.lifecycle.issues.length ? "Resolved"
      : ["Rejected", "On hold"].includes(decision) ? "Needs Attention"
        : execution === "Submitted" || (booked && !order.analysis.priority.attention) ? "Monitoring"
          : order.analysis.priority.attention || needsDecision ? "Needs Attention" : "Monitoring";
  const primary = order.analysis.lifecycle.issues.find(({ code }) => code !== "COURIER_CASE_OPEN") ?? order.analysis.lifecycle.issues[0];
  const phase: QueuePhase = !booked ? "BEFORE_BOOKING" : primary && incidentCodes.has(primary.code) ? "PROBLEM_RESOLUTION" : "DURING_SHIPPING";
  return { ...row, phase, decision, execution, resolution };
}

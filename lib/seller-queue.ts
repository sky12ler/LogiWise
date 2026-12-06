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

export type QueueRow = {
  condition: ConditionId | null;
  issue: string; impact: string; feasibility: string; next: string; stage: 2 | 3;
  decision: DecisionStatus; execution: ExecutionStatus; resolution: ResolutionStatus;
};

const sourceConflicts = ["SOURCE_DESTINATION_CONFLICT", "SOURCE_PROMISE_CONFLICT", "OMS_WEIGHT_CONFLICT", "SOURCE_PARCEL_CONFLICT", "QUOTED_WEIGHT_CONFLICT", "SOURCE_QUOTE_TOTAL_CONFLICT", "BOOKING_COURIER_CONFLICT", "TRACKING_REFERENCE_CONFLICT"];
export const isBooked = (state: string) => !["NOT_BOOKED", "COURIER_SELECTED"].includes(state);
const operational = (kind: string) => kind === "KEEP_SERVICE" || kind === "SELECT_SERVICE";

type Case = Pick<QueueRow, "condition" | "issue" | "impact" | "feasibility" | "next" | "stage">;

function deliveryCase(order: QueueOrder): Case | undefined {
  const { lifecycle } = order.analysis;
  const issue = lifecycle.issues.find(({ code }) => code !== "COURIER_CASE_OPEN") ?? lifecycle.issues[0];
  if (!issue) return undefined;
  const request = issue.kind ? lifecycle.requests.find(({ kind }) => kind === issue.kind) : undefined;
  const response = request?.state === "CONFIRMED" ? "Courier acknowledged · verify outcome" : request ? "Courier response pending" : "Courier response required";
  const ask = (action: string) => request ? "Check courier response" : action;
  const cases: Record<string, [ConditionId, string, string, string, string]> = {
    UNCONFIRMED_BOOKING: [12, "Booking pending", "Duplicate booking risk", "Provider unconfirmed", "Check booking"],
    PICKUP_DELAY: [13, "Missed pickup", "Dispatch may be late", response, ask("Request pickup window")],
    PICKUP_WINDOW: [13, "Missed pickup", "Dispatch may be late", response, ask("Request pickup window")],
    DELAY: [14, "Delivery delay", "Customer promise risk", response, ask("Request ETA")],
    DELIVERY_PROMISE: [14, "Delivery delay", "Customer promise risk", response, ask("Request ETA")],
    ETA_PASSED: [14, "Delivery delay", "Customer promise risk", response, ask("Request ETA")],
    STALE_SCAN: [14, "Tracking overdue", "Delivery status unverified", response, ask("Request clarification")],
    FAILED_ATTEMPT: [15, "Failed delivery", "Customer not reached", response, ask("Request redelivery")],
    REPEATED_FAILURE: [15, "Repeated failed delivery", "Unfulfilled delivery risk", response, "Confirm delivery options"],
    ADDRESS: [15, "Address issue", "Delivery may fail", response, ask("Request address review")],
    DAMAGE: [16, "Damage report", "Possible claims exposure", request ? response : "Evidence incomplete", ask("Request inspection")],
    TRACE_REQUIRED: [16, "Parcel trace", "Possible lost parcel", response, ask("Open trace")],
    RETURNED: [17, "Returned parcel", "Unfulfilled delivery", "Return in progress", "Monitor return"],
    CHARGE_MISMATCH: [18, "Unexpected charge", "Contribution reduced", response, ask("Dispute charge")],
    CONFLICT: [18, "Tracking unclear", "Delivery status unverified", response, ask("Request clarification")],
    COURIER_CASE_OPEN: [14, "Courier case open", "Resolution pending", "Courier response pending", "Check courier response"],
  };
  const [condition, title, impact, feasibility, next] = cases[issue.code]
    ?? [14, issue.code.toLowerCase().replaceAll("_", " "), "Delivery problem", response, issue.kind ? courierRequestActions[issue.kind] : "Check courier status"];
  return { condition, issue: title, impact, feasibility, next, stage: 3 };
}

function planningCase(order: QueueOrder): Case {
  const { check, problems, business, best, options } = order.analysis;
  const codes = new Set([...check.issues.map(({ code }) => code), ...problems.map(({ code }) => code)]);
  const pending = order.decisions.some(({ state, kind }) => state === "PENDING_APPROVAL" && operational(kind));
  const compared = options.length > 0;
  const verified = options.filter(({ suitability }) => suitability === "VERIFIED").length;
  if (codes.has("ORDER_COMPLETENESS")) return { condition: 1, issue: "Missing order data", impact: "Shipping cannot be verified", feasibility: "Requires correction", next: "Complete order details", stage: 2 };
  if ([...codes].some((code) => sourceConflicts.includes(code))) {
    const weight = [...codes].some((code) => code.includes("WEIGHT"));
    return { condition: 2, issue: "Source conflict", impact: "Invalid shipping evidence", feasibility: "Requires correction", next: weight ? "Verify weight" : "Verify order data", stage: 2 };
  }
  if (codes.has("SOURCE_RELIABILITY")) return { condition: 3, issue: "Expired quote", impact: "Price unverified", feasibility: "Fresh quote required", next: "Refresh quote", stage: 2 };
  if (codes.has("CHARGE_DISCREPANCY")) return { condition: 4, issue: "Charge discrepancy", impact: "Quoted total does not match its charges", feasibility: "Charge review required", next: "Verify charges", stage: 2 };
  if (codes.has("BOOKING_INCONSISTENCY")) return { condition: 12, issue: "Booking pending", impact: "Duplicate booking risk", feasibility: "Provider unconfirmed", next: "Check booking", stage: 3 };
  if (pending) return { condition: 11, issue: "Decision awaiting approval", impact: "Shipping not yet booked", feasibility: "Ready to approve", next: "Approve decision", stage: 3 };
  if (order.financialReview) return { condition: 11, issue: "Quote changed after approval", impact: "Approved cost no longer valid", feasibility: "Reapproval required", next: "Review new decision", stage: 2 };
  if (!order.courier || codes.has("COURIER_REQUIRED")) return { condition: 5, issue: "No courier", impact: "Shipping not planned",
    feasibility: !compared ? "Compare to check quotes" : verified ? "Suitable quotes available" : "No eligible quote", next: "Compare couriers", stage: 2 };
  if (codes.has("SERVICE_ELIGIBILITY")) return { condition: 6, issue: "Service ineligible", impact: "Parcel cannot ship on this service", feasibility: verified ? "Eligible option available" : "Compare to check options", next: "Compare alternatives", stage: 2 };
  if (codes.has("DEADLINE_CONFLICT") || ["CONFLICT", "AT_RISK"].includes(business.promise.status)) {
    const meetsBoth = best && !best.business.financial.belowThreshold;
    return { condition: 7, issue: "Promise vs profit", impact: business.financial.belowThreshold ? "Deadline and contribution conflict" : "Customer promise at risk",
      feasibility: !compared ? "Compare to check options" : !best ? "No option meets the promise" : meetsBoth ? "Faster option fits both" : "No option meets both",
      next: "Review trade-off", stage: 2 };
  }
  if (business.financial.belowThreshold) return { condition: 8, issue: "Low contribution", impact: "Below contribution target", feasibility: verified ? "Compare alternatives" : "Exception or replan needed", next: "Review exception", stage: 2 };
  if (codes.has("BUDGET_CONFLICT")) return { condition: 9, issue: "Over budget", impact: "Shipping cost exceeds budget", feasibility: verified ? "Cheaper option available" : "Budget exception needed", next: "Review budget", stage: 2 };
  if (codes.has("FINANCIAL_EVIDENCE")) return { condition: 10, issue: "Missing cost data", impact: "Contribution unverified", feasibility: "Requires correction", next: "Confirm order costs", stage: 2 };
  return { condition: 11, issue: "Ready to book", impact: "No conflict found", feasibility: "Verified", next: "Request booking", stage: 3 };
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
    ? { condition: null, issue: order.analysis.lifecycle.status === "Delivered" ? "Delivered" : "On track", impact: "No delivery problem", feasibility: "Tracking", next: "Monitor shipment", stage: 3 }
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
  return { ...row, decision, execution, resolution };
}

/**
 * One audit-event shape for both workspaces (workspaceType SME or LOGISTICS).
 * SME records orders, profit, courier decisions, customer promise and booking.
 * Logistics records incidents, priority, resources and recovery.
 */
export type AuditWorkspace = "SME" | "LOGISTICS";
export type AuditResultTone = "green" | "orange" | "red" | "blue" | "slate";
export type AuditEntry = {
  id: string; workspaceType: AuditWorkspace; at: string; ref: string; refId: string;
  event: string; by: string; result: string; tone: AuditResultTone; what: string; why: string; evidence: string; source: string;
  /** The recorded action code (or SCAN_<kind> for a courier scan), so a screen can pick the entries for one step. */
  action?: string;
};

// [event name, why it happened]
const smeEvents: Record<string, [string, string]> = {
  IMPORT: ["Order imported", "A new order arrived from the shop or a demo source."],
  RECONCILE_SOURCE: ["Order re-synced", "The marketplace or OMS sent newer order details."],
  EDIT: ["Order details corrected", "Missing or conflicting order details were fixed by the seller."],
  REFRESH_QUOTE: ["Price refreshed", "The courier price was out of date or needed checking."],
  SIMULATE_QUOTE_CHANGE: ["Price change simulated", "Demo: shows what happens when the courier price changes."],
  COMPARE: ["Couriers compared", "The seller compared couriers against the delivery promise and profit."],
  RECALCULATE: ["Profit recalculated", "Costs or price changed, so the profit was worked out again."],
  SELECT_SERVICE: ["Courier selected", "The seller picked a courier service."],
  PROPOSE_DECISION: ["Shipping decision proposed", "A courier option passed the checks and was proposed."],
  APPROVE_DECISION: ["Shipping decision approved", "The seller approved the courier choice."],
  SELLER_DECISION: ["Seller decision recorded", "The seller accepted, rejected or replanned the recommendation."],
  APPROVE_BUDGET_EXCEPTION: ["Financial exception approved", "Shipping costs more than the budget and the seller approved it."],
  REVISE_COMMITMENT: ["Delivery promise changed", "No courier could make the original date, so the customer agreed a new one."],
  REQUEST_COMMITMENT: ["Promise change requested", "The promise comes from the marketplace, so a change was requested for review."],
  ACCEPT_SOURCE_COMMITMENT: ["Marketplace promise accepted", "The seller accepted the marketplace delivery date."],
  APPROVE_READINESS: ["Shipping approved", "All checks passed and the seller approved shipping."],
  HOLD: ["Order put on hold", "The seller paused the order. Nothing is booked while on hold."],
  RELEASE: ["Order resumed", "The seller took the order off hold."],
  BOOK: ["Demo booking submitted", "The seller confirmed the courier and price."],
  CONFIRM_BOOKING: ["Booking status checked", "The courier had not confirmed the booking yet."],
  CHECK_BOOKING: ["Booking status checked", "Checked the booking before any retry, to avoid paying twice."],
  VERIFY_BOOKING: ["Booking reference recorded", "The booking was confirmed in the courier's own system."],
  CANCEL_BOOKING: ["Booking cancelled", "The seller cancelled before pickup."],
  REFRESH_TRACKING: ["Tracking refreshed", "The seller asked the courier for the latest scan."],
  REQUEST_COURIER: ["Courier request sent", "A delivery problem was flagged and the seller asked the courier to act."],
  CHECK_COURIER_REQUEST: ["Courier replied", "The seller checked for the courier's answer."],
  NOTE_EVIDENCE: ["Evidence added", "The seller added proof or a customer confirmation to the case."],
  REPORT_NOT_RECEIVED: ["Customer disputed delivery", "Tracking says delivered but the customer says it never arrived."],
  ESCALATE: ["Sent for review", "The problem needs a person to follow up."],
  CLEAR_REVIEW: ["Review cleared", "The review was finished and the order can continue."],
  DRAFT_CUSTOMER: ["Customer update drafted", "The customer needs to know about a change or problem."],
  SAVE_DRAFT: ["Customer update edited", "The seller changed the customer message."],
  APPROVE_COMMUNICATION: ["Customer message saved and approved", "The seller approved the customer message before it was sent or shared."],
  OPEN_COMMUNICATION: ["Opened in WhatsApp", "The seller opened the approved message in WhatsApp. Sending is not confirmed."],
  CUSTOMER_TOLD: ["Customer update marked done", "The seller confirmed the customer was told about this problem."],
  SEND_GMAIL: ["Sent via Gmail", "A signed-in Gmail user sent the approved customer draft to the demo receiver."],
};

const mockActions = new Set(["CONFIRM_BOOKING", "CHECK_COURIER_REQUEST", "REFRESH_TRACKING"]);

// Order import details are stored as codes ("LIFECYCLE_DEMO · ATTENTION_REQUIRED"); say them in words.
const importWords: Record<string, string> = {
  DEMO_API: "Demo shop", BUSINESS_DEMO: "Demo order", RISK_DEMO: "Demo order", TRADEOFF_DEMO: "Demo order", LIFECYCLE_DEMO: "Demo shipping case",
  SOURCE_DEMO: "Demo order", SAMPLE: "Sample order", CSV: "CSV upload", MANUAL: "Entered by hand",
  ATTENTION_REQUIRED: "needs attention", REQUIRES_REVIEW: "needs review", READY_FOR_DISPATCH_REVIEW: "ready to ship",
};
const importDetail = (detail: string) => detail.split(" · ").map((part) => importWords[part] ?? part.toLowerCase().replaceAll("_", " ")).join(" · ");
/** Records saved before the wording change still say "mock"; the screen says "demo" or just "courier". */
export const plainWording = (text: string) => text.replace(/mock provider response pending/gi, "waiting for the courier's reply")
  .replace(/\bMock courier acknowledged\b/g, "Courier acknowledged").replace(/Resolution remains subject to later evidence\./g, "The problem is solved only when tracking confirms it.")
  .replace(/\bMock carrier\b/g, "Courier").replace(/\bmock carrier\b/g, "courier");

export function resultOf(outcome: string, action = ""): [string, AuditResultTone] {
  if (action === "BOOK") return ["Pending confirmation", "orange"];
  if (action === "CONFIRM_BOOKING" && outcome === "SIMULATED_SUCCESS") return ["Confirmed", "green"];
  if (action === "SELLER_DECISION" || action.startsWith("APPROVE")) return ["Approved", "green"];
  if (outcome === "EXECUTION_PENDING") return ["Pending · waiting for courier", "orange"];
  if (outcome === "REQUIRES_REVIEW" || outcome === "BLOCKED_REVALIDATION") return ["Review required", "red"];
  if (action === "SEND_GMAIL" && outcome === "API_ACCEPTED") return ["Sent via Gmail", "green"];
  if (action === "SEND_GMAIL" && outcome === "UNKNOWN") return ["Check Gmail Sent", "orange"];
  if (outcome.includes("FAIL") || outcome === "REJECTED") return ["Failed", "red"];
  if (outcome === "SIMULATED_SUCCESS") return ["Done", "green"];
  if (outcome === "PENDING_APPROVAL" || outcome === "PENDING") return ["Awaiting approval", "orange"];
  return ["Done", "green"];
}

type SmeOrderLike = {
  id: string; orderNumber: string;
  actions: { id: string; action: string; detail: string; actor: string; createdAt: string; approved?: boolean; outcome?: string }[];
  analysis: { lifecycle: { events: { id: string; kind: string; description: string; source: string; occurredAt: string }[] } };
};

export function smeAuditEntries(orders: SmeOrderLike[]): AuditEntry[] {
  return orders.flatMap((order) => [
    ...order.actions.filter(({ action }) => action !== "REFRESH_TRACKING").map((entry): AuditEntry => {
      const [event, why] = smeEvents[entry.action] ?? [entry.action.toLowerCase().replaceAll("_", " "), "Seller action on this order."];
      const [result, tone] = resultOf(entry.outcome ?? "SUCCESS", entry.action);
      const mock = mockActions.has(entry.action) || entry.action === "BOOK" || entry.action === "REQUEST_COURIER";
      const by = entry.action === "SEND_GMAIL" ? entry.actor : mockActions.has(entry.action) ? "Courier API (automatic · demo)" : entry.approved ? "Seller (authorised)" : entry.actor.includes("seller") ? "Seller" : entry.actor;
      return { id: entry.id, workspaceType: "SME", at: entry.createdAt, ref: order.orderNumber, refId: order.id, action: entry.action,
        event: entry.action === "CONFIRM_BOOKING" && tone === "green" ? "Demo booking confirmed" : event, by, result, tone,
        what: entry.action === "IMPORT" ? importDetail(entry.detail) : plainWording(entry.detail || event), why, evidence: plainWording(entry.detail || "No extra detail recorded."),
        source: mock ? "Courier API · demo data" : "LogiWise record" };
    }),
    // Courier scans arrive without a seller click (or from the demo fixtures), so they are listed on their own.
    ...order.analysis.lifecycle.events.map((scan): AuditEntry => {
      const customer = scan.source.startsWith("Customer");
      const problem = !["PICKED_UP", "IN_TRANSIT", "DELIVERED"].includes(scan.kind);
      return { id: `scan-${scan.id}`, workspaceType: "SME", at: scan.occurredAt, ref: order.orderNumber, refId: order.id, action: `SCAN_${scan.kind}`,
        event: customer ? "Customer report recorded" : `Courier update: ${scan.kind.toLowerCase().replaceAll("_", " ")}`,
        by: customer ? "Seller (customer report)" : "Courier API (automatic · demo)", result: problem ? "Review required" : scan.kind === "DELIVERED" ? "Delivered" : "Recorded",
        tone: problem ? "red" : "green", what: scan.description, why: customer ? "The customer contacted the seller." : "The courier sent a tracking event.",
        evidence: `${scan.kind} · ${scan.source}`, source: customer ? "Customer report" : "Courier API · demo data" };
    }),
  ]).sort((a, b) => b.at.localeCompare(a.at));
}

type IncidentLike = { id: string; incidentNumber: string; actions: { actionType: string; details: string; createdAt?: string | null; simulated?: boolean; approvalState?: string }[] };

export function logisticsAuditEntries(incidents: IncidentLike[]): AuditEntry[] {
  return incidents.flatMap((incident) => incident.actions.map((entry, index): AuditEntry => {
    const details = entry.details.replace(/^v\d+:[^\n]+\n/, "");
    const [result, tone] = resultOf(entry.approvalState === "APPROVED" ? "SUCCESS" : entry.approvalState ?? "SUCCESS", entry.actionType);
    const event = entry.actionType === "SEND_GMAIL" ? "Sent via Gmail" : entry.actionType.toLowerCase().replaceAll("_", " ");
    return { id: `${incident.id}-${index}`, workspaceType: "LOGISTICS", at: entry.createdAt ?? "", ref: incident.incidentNumber, refId: incident.id,
      event: event.charAt(0).toUpperCase() + event.slice(1), by: entry.actionType === "SEND_GMAIL" ? "Signed-in Gmail user" : entry.simulated ? "Operations system (demo)" : "Dispatcher",
      result: result, tone, what: details.split("\n")[0] || event,
      why: "Recorded while handling this incident (priority, resources, route or recovery).", evidence: details || "No extra detail recorded.",
      source: entry.simulated ? "Demo source" : "LogiWise record" };
  })).sort((a, b) => b.at.localeCompare(a.at));
}

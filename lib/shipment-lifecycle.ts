import { mockCarrier } from "./carrier-adapter";

export const courierRequestActions = {
  "pickup-window": "Request an updated pickup window",
  eta: "Request a confirmed ETA",
  redelivery: "Request redelivery",
  "address-review": "Request an address correction review",
  trace: "Open a parcel trace",
  "claims-review": "Request a damage inspection",
  "return-review": "Verify the return and available options",
  "charge-review": "Dispute the quoted charge",
  "status-review": "Request tracking clarification",
} as const;

type CourierRequestKind = keyof typeof courierRequestActions;
const problems: Record<string, [string, CourierRequestKind, string]> = {
  PICKUP_DELAY: ["Missed pickup window", "pickup-window", "The parcel may miss dispatch and the promised delivery window."],
  DELAY: ["Delivery delay reported", "eta", "The customer may receive the parcel later than expected."],
  FAILED_ATTEMPT: ["Delivery attempt failed", "redelivery", "Recipient instructions or a supported retry are needed."],
  ADDRESS: ["Address discrepancy", "address-review", "The carrier must verify the address and whether it can still be changed."],
  DAMAGE: ["Damage reported", "claims-review", "Collect photos of the item and packaging before a claim decision."],
  TRACE_REQUIRED: ["Parcel trace requested", "trace", "Confirm the last recorded handover and the missing scan. Loss remains unverified."],
  RETURNED: ["Return to sender", "return-review", "Confirm the return reason and any permitted merchant follow-up."],
  CHARGE_MISMATCH: ["Unexpected charge", "charge-review", "Compare the invoice against the accepted quote before disputing the fee."],
  CONFLICT: ["Conflicting tracking statuses", "status-review", "Ask the provider to verify the latest shipment state."],
};

type LifecycleOrder = {
  bookingState: string;
  bookingReference: string | null;
  providerTrackingId: string | null;
  requests: { reference: string; status: string; trackingId: string | null; confirmedAt: Date | null; pickupBy: Date | null; expectedDelivery: Date | null; amountSen: number | null }[];
  trackingEvents: { id: string; kind: string; description: string; source: string; occurredAt: Date }[];
  courierRequests: { id: string; reference: string; kind: string; state: string; createdAt: Date }[];
};

export function shipmentLifecycle(order: LifecycleOrder, promise: { date: string | null }, now = new Date()) {
  const booking = order.requests[0];
  const trackingId = booking?.trackingId || order.providerTrackingId;
  const current = order.trackingEvents[0];
  const delivered = current?.kind === "DELIVERED";
  const pickedUp = order.trackingEvents.some(({ kind }) => kind === "PICKED_UP");
  const status = delivered ? "Delivered" : current?.kind === "RETURNED" ? "Returned to sender"
    : current?.kind === "CONFLICT" ? "Requires tracking verification" : pickedUp ? "In transit"
      : order.bookingState === "BOOKING_PENDING" ? "Pending courier confirmation"
        : booking?.confirmedAt ? "Awaiting pickup" : trackingId ? "Imported tracking reference" : "Tracking unavailable";
  const issues: { code: string; title: string; severity: "HIGH" | "REVIEW"; evidence: string; impact: string; kind?: CourierRequestKind }[] = [];
  if (order.bookingState === "BOOKING_PENDING") issues.push({ code: "UNCONFIRMED_BOOKING", title: "Booking confirmation pending", severity: "REVIEW",
    evidence: booking?.reference || "Imported booking has no verified confirmation.", impact: "Avoid duplicate bookings while the courier response is unresolved." });
  const issue = current && problems[current.kind];
  if (issue) issues.push({ code: current.kind, title: issue[0], severity: current.kind === "CONFLICT" ? "REVIEW" : "HIGH", kind: issue[1], evidence: current.description, impact: issue[2] });
  if (!pickedUp && !issue && booking?.pickupBy && now > booking.pickupBy) issues.push({ code: "PICKUP_WINDOW", title: "Pickup commitment passed", severity: "HIGH", evidence: `Pickup cutoff ${booking.pickupBy.toISOString()}. No pickup event has been recorded.`, impact: "Dispatch could be late.", kind: "pickup-window" });
  if (pickedUp && !delivered && !issue && current && now.getTime() - current.occurredAt.getTime() > 48 * 3_600_000) issues.push({
    code: "STALE_SCAN", title: "Tracking update overdue", severity: "REVIEW", evidence: `Last scan ${current.occurredAt.toISOString()}. Courier updates are older than the demo 48-hour review threshold.`,
    impact: "Confirm the shipment location with the courier.", kind: "status-review",
  });
  if (!delivered && status !== "Returned to sender" && booking?.expectedDelivery && promise.date
    && booking.expectedDelivery > new Date(`${promise.date}T23:59:59+08:00`)) issues.push({ code: "DELIVERY_PROMISE", title: "Expected arrival misses the commitment", severity: "HIGH",
      evidence: `Mock carrier estimate ${booking.expectedDelivery.toISOString()} falls after ${promise.date}.`, impact: "Prepare a customer update based on the verified estimate.", kind: "eta" });
  if (!delivered && status !== "Returned to sender" && booking?.expectedDelivery && now > booking.expectedDelivery && current?.kind !== "DELAY") issues.push({
    code: "ETA_PASSED", title: "Expected delivery passed", severity: "HIGH", evidence: `The recorded estimate ended at ${booking.expectedDelivery.toISOString()} without a confirmed delivery event.`,
    impact: "Verify the latest delivery state and a replacement estimate with the courier.", kind: "eta",
  });
  const attempts = order.trackingEvents.filter(({ kind }) => kind === "FAILED_ATTEMPT").length;
  if (attempts >= 2) issues.push({ code: "REPEATED_FAILURE", title: "Repeated failed attempts", severity: "HIGH", evidence: `${attempts} attempt events recorded.`, impact: "Ask the courier which delivery options remain.", kind: "status-review" });
  const available = [...new Set(issues.flatMap(({ kind }) => kind && mockCarrier.capabilities.includes(kind) && !(kind === "redelivery" && attempts >= 2) ? [kind] : []))];
  const requests = order.courierRequests.map((request) => ({ ...request, createdAt: request.createdAt.toISOString() }));
  if (requests.some(({ state }) => state === "EXECUTION_PENDING")) issues.push({ code: "COURIER_CASE_OPEN", title: "Courier response pending", severity: "REVIEW", evidence: "A local courier request is awaiting a response.", impact: "Check the saved request reference before sending another request." });
  return {
    status, trackingId, bookingReference: order.bookingReference || booking?.reference || null,
    simulated: Boolean(booking?.confirmedAt), amountSen: booking?.amountSen ?? null,
    confirmedAt: booking?.confirmedAt?.toISOString() || null, pickupBy: booking?.pickupBy?.toISOString() || null,
    expectedDelivery: booking?.expectedDelivery?.toISOString() || null, issues, available, requests,
    events: order.trackingEvents.map((event) => ({ ...event, occurredAt: event.occurredAt.toISOString() })),
    lastUpdated: current?.occurredAt.toISOString() || booking?.confirmedAt?.toISOString() || null,
  };
}

export type ShipmentLifecycle = ReturnType<typeof shipmentLifecycle>;

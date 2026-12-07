/**
 * During Shipping cases SME-D01 to D07 (from the "SMEs queue table add cases" list).
 * Maps each delivery issue code to the case, its queue button and what the seller can ask the courier.
 */
export type ShippingCaseId = "SME-D01" | "SME-D02" | "SME-D03" | "SME-D04" | "SME-D05" | "SME-D06" | "SME-D07";

export const shippingCases: Record<ShippingCaseId, { label: string; title: string; next: string[] }> = {
  "SME-D01": { label: "Check booking status", title: "Booking sent, courier hasn't confirmed",
    next: ["Confirmed: tracking starts", "Failed: choose a courier again", "No answer yet: stays pending. Don't book again"] },
  "SME-D02": { label: "Request pickup update", title: "Courier missed the pickup",
    next: ["Courier confirms a new pickup time", "Watch for the pickup scan"] },
  "SME-D03": { label: "Review delay resolution", title: "Parcel will arrive late",
    next: ["Courier confirms the new date", "Check it against the promise", "Watch until delivered"] },
  "SME-D04": { label: "Verify latest tracking", title: "Tracking stopped updating",
    next: ["Wait for the courier's reply", "Mark as delayed or lost only once the courier confirms it"] },
  "SME-D05": { label: "Review redelivery", title: "Delivery attempt failed",
    next: ["Courier confirms the next try, a pickup point or a return", "Watch the next attempt"] },
  "SME-D06": { label: "Review damage case", title: "Parcel reported damaged",
    next: ["Courier inspects the parcel", "Record the result. Compensation is never approved automatically"] },
  "SME-D07": { label: "Investigate delivery status", title: "Customer says it didn't arrive",
    next: ["Courier investigates", "Verified result", "Resolve with the customer or send for review"] },
};

const byIssue: Record<string, ShippingCaseId> = {
  UNCONFIRMED_BOOKING: "SME-D01", PICKUP_DELAY: "SME-D02", PICKUP_WINDOW: "SME-D02",
  DELAY: "SME-D03", DELIVERY_PROMISE: "SME-D03", ETA_PASSED: "SME-D03",
  STALE_SCAN: "SME-D04", CONFLICT: "SME-D04", FAILED_ATTEMPT: "SME-D05", REPEATED_FAILURE: "SME-D05",
  DAMAGE: "SME-D06", DISPUTED: "SME-D07",
};

export const shippingCaseFor = (code: string | undefined) => code ? byIssue[code] : undefined;

/** Plain-language button text for each courier request. */
export const askCourier: Record<string, string> = {
  "pickup-window": "Request new pickup", "drop-off": "Ask about drop-off at a branch", eta: "Request updated delivery date",
  redelivery: "Request redelivery", "address-review": "Ask the courier to check the address", trace: "Open parcel trace",
  "claims-review": "Request inspection", claim: "Open claims review", "return-review": "Ask about a return",
  "charge-review": "Dispute the charge", "status-review": "Ask the courier to confirm the status", "pod-request": "Request proof of delivery",
};

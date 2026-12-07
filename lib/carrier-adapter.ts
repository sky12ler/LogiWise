export type TrackingKind = "PICKED_UP" | "IN_TRANSIT" | "DELIVERED" | "PICKUP_DELAY" | "DELAY" | "FAILED_ATTEMPT" | "ADDRESS" | "DAMAGE" | "TRACE_REQUIRED" | "RETURNED" | "CHARGE_MISMATCH" | "CONFLICT" | "DISPUTED" | "RETURN_RECEIVED";

export type CarrierEvent = { eventKey: string; kind: TrackingKind; description: string; source: string; occurredAt: Date };
type BookingReceipt = { status: "CONFIRMED"; trackingId: string; confirmedAt: Date; pickupBy: Date; expectedDelivery: Date }
  | { status: "UNCERTAIN"; detail: string };

export interface CarrierAdapter {
  source: string;
  simulated: boolean;
  capabilities: readonly string[];
  verifyBooking(input: { reference: string; requestedAt: Date; maxDays: number; now: Date; timeout: boolean }): BookingReceipt;
  /** resumed: the courier answered a request, so the journey carries on after the problem. latestKey is the newest saved event. */
  nextEvent(input: { reference: string; confirmedAt: Date; step: number; scenario: string; now: Date; resumed?: boolean; latest?: { kind: string; eventKey: string } }): CarrierEvent | null;
}

const scenarios: Record<string, [TrackingKind, string]> = {
  "HM-LIFE-DELAY": ["DELAY", "The mock courier reports a trunk-route delay. A revised arrival is not yet confirmed."],
  "HM-LIFE-PICKUP": ["PICKUP_DELAY", "The mock courier missed the agreed pickup window. A replacement window is pending."],
  "HM-LIFE-FAILED": ["FAILED_ATTEMPT", "The mock courier recorded an attempted delivery. The recipient was unavailable."],
  "HM-LIFE-ADDRESS": ["ADDRESS", "The mock courier flagged an incomplete destination unit number."],
  "HM-LIFE-DAMAGE": ["DAMAGE", "The mock courier reported damaged outer packaging. Contents are uninspected."],
  "HM-LIFE-TRACE": ["TRACE_REQUIRED", "The mock courier requested a trace after the next expected facility scan was not recorded."],
  "HM-LIFE-RETURN": ["RETURNED", "The mock courier recorded return to sender after the shipment was refused."],
  "HM-LIFE-CHARGE": ["CHARGE_MISMATCH", "The mock invoice shows a RM3.00 fee absent from the accepted quote."],
  "HM-LIFE-CONFLICT": ["CONFLICT", "The mock courier supplied conflicting facility and delivery statuses. Delivery cannot be confirmed."],
};

export const mockCarrier: CarrierAdapter = {
  source: "LogiWise synthetic courier adapter",
  simulated: true,
  capabilities: ["booking", "tracking", "demo-label", "pickup-window", "drop-off", "eta", "redelivery", "address-review", "trace", "claims-review", "claim", "return-review", "charge-review", "status-review", "pod-request"],
  verifyBooking({ reference, requestedAt, maxDays, now, timeout }) {
    if (timeout) return { status: "UNCERTAIN", detail: "Mock carrier lookup timed out. Keep the existing request reference and verify before retrying." };
    return { status: "CONFIRMED", trackingId: `LW-${reference}`, confirmedAt: now,
      pickupBy: new Date(requestedAt.getTime() + 24 * 3_600_000),
      expectedDelivery: new Date(requestedAt.getTime() + maxDays * 86_400_000) };
  },
  nextEvent({ reference, confirmedAt, step, scenario, now, resumed, latest }) {
    const automatic: [TrackingKind, string][] = [["PICKED_UP", "The mock courier collected the parcel."],
      ["IN_TRANSIT", "The mock courier recorded a transfer scan."], ["DELIVERED", "The mock courier recorded delivery at the destination."]];
    const simulated = scenarios[scenario];
    // Pre-booked case fixtures already hold their history; new scans only come after the courier replies.
    const path = scenario in shippingCaseFixtures ? (shippingCaseFixtures[scenario].pending ? automatic : []) : scenario === "HM-LIFE-PICKUP" && simulated ? [simulated] : simulated
      ? [...automatic.slice(0, 2), simulated, ...(scenario === "HM-LIFE-FAILED" ? [simulated] : [])] : automatic;
    const occurredAt = new Date(Math.max(confirmedAt.getTime(), now.getTime()));
    const event = path[step];
    if (event) return { eventKey: `${reference}:${step + 1}`, kind: event[0], description: event[1], source: this.source, occurredAt };
    if (!resumed || latest?.kind === "DELIVERED" || latest?.kind === "RETURN_RECEIVED") return null;
    const after = latest?.eventKey.includes(":resume") ?? false;
    const [kind, description]: [TrackingKind, string] = latest?.kind === "RETURNED" ? ["RETURN_RECEIVED", "The returned parcel arrived back at your address."]
      : latest?.kind === "DISPUTED"
      ? ["DELIVERED", "Courier investigation: proof of delivery checked. The parcel was handed to the recipient (signature and doorstep photo on file)."]
      : !latest || latest.kind === "PICKUP_DELAY" ? ["PICKED_UP", "The courier collected the parcel at the new pickup time."]
        : latest.kind === "PICKED_UP" ? ["IN_TRANSIT", "The courier recorded a transfer scan."]
          : latest.kind === "IN_TRANSIT" && after ? ["DELIVERED", "The courier recorded delivery at the destination."]
            : ["IN_TRANSIT", "The courier replied and confirmed the parcel is moving again. New scan recorded."];
    return { eventKey: `${reference}:resume-${step + 1}`, kind, description, source: this.source, occurredAt };
  },
};

type Fixture = { pending?: boolean; pickupHoursAgo?: number; events: [TrackingKind, string, number][] };
/** Ready-made shipments for the During Shipping cases (SME-D01 to D07). Hours are counted back from import time. */
export const shippingCaseFixtures: Record<string, Fixture> = {
  "HM-D01-PENDING": { pending: true, events: [] },
  "HM-D02-PICKUP": { pickupHoursAgo: 5, events: [] },
  "HM-D03-DELAY": { events: [["PICKED_UP", "The courier collected the parcel.", 40], ["IN_TRANSIT", "Transfer scan at Ipoh hub.", 30],
    ["DELAY", "The courier reports a trunk-route delay. The parcel will miss the planned arrival date.", 2]] },
  "HM-D04-STALE": { events: [["PICKED_UP", "The courier collected the parcel.", 90], ["IN_TRANSIT", "Transfer scan at Shah Alam hub.", 70]] },
  "HM-D05-FAILED": { events: [["PICKED_UP", "The courier collected the parcel.", 50], ["IN_TRANSIT", "Out for delivery.", 8],
    ["FAILED_ATTEMPT", "Delivery attempt 1 of 2 failed: recipient not at home. Card left at the door.", 4]] },
  "HM-D06-DAMAGE": { events: [["PICKED_UP", "The courier collected the parcel.", 50], ["IN_TRANSIT", "Transfer scan at Shah Alam hub.", 30],
    ["DAMAGE", "Hub staff reported a crushed outer box and a wet corner. Contents not checked yet.", 3]] },
  "HM-D07-DISPUTE": { events: [["PICKED_UP", "The courier collected the parcel.", 60], ["IN_TRANSIT", "Out for delivery.", 30],
    ["DELIVERED", "The courier recorded delivery at the destination.", 26], ["DISPUTED", "Customer report: the parcel was not received. The customer checked with neighbours and building security.", 2]] },
};

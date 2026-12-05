export type TrackingKind = "PICKED_UP" | "IN_TRANSIT" | "DELIVERED" | "PICKUP_DELAY" | "DELAY" | "FAILED_ATTEMPT" | "ADDRESS" | "DAMAGE" | "TRACE_REQUIRED" | "RETURNED" | "CHARGE_MISMATCH" | "CONFLICT";

export type CarrierEvent = { eventKey: string; kind: TrackingKind; description: string; source: string; occurredAt: Date };
type BookingReceipt = { status: "CONFIRMED"; trackingId: string; confirmedAt: Date; pickupBy: Date; expectedDelivery: Date }
  | { status: "UNCERTAIN"; detail: string };

export interface CarrierAdapter {
  source: string;
  simulated: boolean;
  capabilities: readonly string[];
  verifyBooking(input: { reference: string; requestedAt: Date; maxDays: number; now: Date; timeout: boolean }): BookingReceipt;
  nextEvent(input: { reference: string; confirmedAt: Date; step: number; scenario: string; now: Date }): CarrierEvent | null;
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
  capabilities: ["booking", "tracking", "demo-label", "pickup-window", "eta", "redelivery", "address-review", "trace", "claims-review", "return-review", "charge-review", "status-review"],
  verifyBooking({ reference, requestedAt, maxDays, now, timeout }) {
    if (timeout) return { status: "UNCERTAIN", detail: "Mock carrier lookup timed out. Keep the existing request reference and verify before retrying." };
    return { status: "CONFIRMED", trackingId: `LW-${reference}`, confirmedAt: now,
      pickupBy: new Date(requestedAt.getTime() + 24 * 3_600_000),
      expectedDelivery: new Date(requestedAt.getTime() + (maxDays + 1) * 86_400_000) };
  },
  nextEvent({ reference, confirmedAt, step, scenario, now }) {
    const automatic: [TrackingKind, string][] = [["PICKED_UP", "The mock courier collected the parcel."],
      ["IN_TRANSIT", "The mock courier recorded a transfer scan."], ["DELIVERED", "The mock courier recorded delivery at the destination."]];
    const simulated = scenarios[scenario];
    const path = scenario === "HM-LIFE-PICKUP" && simulated ? [simulated] : simulated
      ? [...automatic.slice(0, 2), simulated, ...(scenario === "HM-LIFE-FAILED" ? [simulated] : [])] : automatic;
    const event = path[step];
    if (!event) return null;
    return { eventKey: `${reference}:${step + 1}`, kind: event[0], description: event[1], source: this.source,
      occurredAt: new Date(Math.max(confirmedAt.getTime(), now.getTime())) };
  },
};

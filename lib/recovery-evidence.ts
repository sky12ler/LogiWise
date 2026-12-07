import type { RecoveryCapability } from "./incident-taxonomy";
import { playbookResources } from "./operational-sources";

type SourceRecord = {
  event: string;
  facility: string;
  reason: string;
  proofOfDelivery?: string;
  permissions?: RecoveryCapability[];
};

const demoSource: Record<string, SourceRecord> = {
  "ST-MY-884103": { event: "Held at transit hub", facility: "Shah Alam", reason: "Linehaul route disrupted", permissions: ["route", "eta"] },
  "ST-DELAY-311": { event: "Held at transit hub", facility: "Shah Alam", reason: "Road closure on assigned route", permissions: ["route", "eta"] },
  "ST-OPS-STALE-01": { event: "Last known at transit hub", facility: "Subang hub", reason: "Dispatch reported a delay but the location evidence requires refresh", permissions: ["route", "eta"] },
  "ST-MY-884086": { event: "Collected", facility: "Puchong depot", reason: "No later transfer scan in demo records" },
  "ST-MISS-311": { event: "Transferred from origin", facility: "Subang hub", reason: "Destination scan absent from demo records" },
  "ST-RED-0900": { event: "Attempt failed; parcel at hub", facility: "Petaling Jaya hub", reason: "Recipient unavailable; one demo attempt remains", permissions: ["redelivery", "pickup"] },
  "ST-RED-EXHAUSTED": { event: "Final attempt failed; parcel at hub", facility: "Petaling Jaya hub", reason: "Documented mock delivery attempt limit reached. Obtain merchant instructions." },
  "ST-ADR-0510": { event: "Held for address review", facility: "Shah Alam", reason: "Postcode discrepancy; record unlocked before dispatch", permissions: ["correction", "intercept", "route"] },
  "ST-MY-884019": { event: "Delivered", facility: "Petaling Jaya", reason: "Delivery was reported to a different unit", proofOfDelivery: "Demo proof records a handover at unit B-12." },
  "ST-RTN-311": { event: "Held for return at depot", facility: "Subang hub", reason: "Recipient refused delivery; merchant return instruction recorded", permissions: ["return"] },
};

export function sourceEvidence(trackingId: string) {
  const source = Object.hasOwn(demoSource, trackingId) ? demoSource[trackingId] : null;
  return source ? { ...source, retrievedFrom: "SwiftTrack synthetic tracking record", eventAt: "2026-12-03T03:30:00.000Z" } : null;
}

export function documentedCapabilities(incident: { trackingId: string; category?: string; shipmentStatus?: string }) {
  const source = sourceEvidence(incident.trackingId);
  const status = (incident.shipmentStatus || "").trim().toLowerCase();
  const terminal = /^(delivered|returned|returned to sender|resolved|cancelled)$/.test(status);
  const limits: { capabilities: RecoveryCapability[]; source: ReturnType<typeof sourceEvidence> } = { capabilities: [], source };
  if (source) limits.capabilities.push("tracking", "pod");
  if (terminal) return limits;
  if (source?.permissions) limits.capabilities.push(...source.permissions);
  if (/breakdown|driver unavailable|capacity shortage/i.test(incident.category || "")) limits.capabilities.push("driver", "route", "eta", "transfer", "split");
  if (/route problem|wrong address/i.test(incident.category || "")) limits.capabilities.push("route", "eta");
  if (playbookResources(incident.category || "", incident.trackingId).hubQueue) limits.capabilities.push("hub-priority");
  if (/attempts exhausted|return in progress|return scheduled|redelivery scheduled|pickup scheduled/.test(status)) {
    limits.capabilities = limits.capabilities.filter((item) => !["redelivery", "pickup", "return"].includes(item));
  }
  if (/address locked|out for delivery/.test(status)) limits.capabilities = limits.capabilities.filter((item) => item !== "correction");
  return limits;
}

export function providerCaseOptions(incident: Parameters<typeof documentedCapabilities>[0]) {
  const { capabilities } = documentedCapabilities(incident);
  const recorded = incident.trackingId === "ST-RED-0900" ? [
    { id: "ST-SLOT-RED-01", capability: "redelivery", detail: "Next supported weekday dispatch slot, 09:00–13:00 MYT. One mock attempt remains." },
    { id: "ST-PICK-PJ-01", capability: "pickup", detail: "Petaling Jaya hub service desk. Verify recipient instructions and collection identity." },
  ] : incident.trackingId === "ST-RTN-311" ? [
    { id: "ST-RETURN-SUB-01", capability: "return", detail: "Subang hub return lane under the recorded demo merchant instructions." },
  ] : incident.trackingId === "ST-ADR-0510" ? [
    { id: "ST-ADDR-REVIEW-01", capability: "correction", detail: "Pre-dispatch address review. Supply the recipient-verified correction." },
    { id: "ST-INT-SHA-01", capability: "intercept", detail: "Shah Alam pre-dispatch carrier review. No physical intercept is assumed." },
  ] : [];
  return recorded.filter((option) => capabilities.includes(option.capability as RecoveryCapability));
}

const operationMap = {
  SCHEDULE_REDELIVERY: { capability: "redelivery", status: "Redelivery scheduled (demo)", label: "Redelivery scheduled" },
  ARRANGE_PICKUP: { capability: "pickup", status: "Pickup scheduled (demo)", label: "Pickup scheduled" },
  ARRANGE_RETURN: { capability: "return", status: "Return scheduled (demo)", label: "Return to sender scheduled" },
  REQUEST_CORRECTION: { capability: "correction", status: "Address correction recorded (demo)", label: "Address correction recorded" },
  REQUEST_INTERCEPT: { capability: "intercept", status: "Intercept requested (demo)", label: "Intercept request recorded" },
} as const;

export function executeDemoCaseOperation(incident: Parameters<typeof documentedCapabilities>[0], action: string, value: string) {
  if (!Object.hasOwn(operationMap, action)) return null;
  const operation = operationMap[action as keyof typeof operationMap];
  if (!documentedCapabilities(incident).capabilities.includes(operation.capability)) return { error: "The documented shipment state or provider permission does not support this demo operation." } as const;
  const option = providerCaseOptions(incident).find(({ capability }) => capability === operation.capability);
  if (!option) return { error: "No verified provider option was found for this operation." } as const;
  if (/^ST-(?:SLOT|PICK|RETURN|ADDR|INT)-[A-Z0-9-]+$/.test(value) && value !== option.id) return { error: "The selected provider option is unavailable for this case." } as const;
  const instructions = value === option.id ? "" : ` Operator instructions: ${value}`;
  return { status: operation.status, detail: `${operation.label} for ${incident.trackingId} in the demo records. ${option.id} · ${option.detail}${instructions}` } as const;
}

export type RecoveryDecision = { stage: "proposed" | "approved" | "in-progress" | "completed"; strategy: string } | null;

/** Customer wording for the recovery decision. It never states that an action happened before it is recorded. */
export function decisionSentence(decision: RecoveryDecision) {
  if (!decision) return "";
  return decision.stage === "proposed" ? ` We are reviewing a recovery option to ${decision.strategy}. We will confirm once it is approved.`
    : decision.stage === "approved" ? ` We have approved a plan to ${decision.strategy}. Our team is preparing to carry it out, and we will confirm once it is under way.`
      : decision.stage === "in-progress" ? ` Our team has started work to ${decision.strategy}. We will confirm the updated delivery details once they are verified.`
        : ` The recovery steps to ${decision.strategy} are recorded, and we are now monitoring the delivery.`;
}

export function customerReply(category: string, reference: string, facts: { shipmentStatus?: string; trackingSupplied?: boolean; eta?: Date | null; synthetic?: boolean; decision?: RecoveryDecision } = {}) {
  const details = /missing|lost/i.test(category) ? "We received your report that the parcel has not arrived. Its location is still under review. We will check the last available scan and handover records."
    : /damage/i.test(category) ? "Thank you for reporting the damage. Please retain the packaging and share photos of the item and its packaging, if available. We will review the evidence and advise you on the claims process."
      : /failed/i.test(category) ? "We received a report of a failed delivery attempt. Please confirm your delivery address and availability. We will check which redelivery or pickup options are available before confirming a new arrangement."
        : /address|wrong/i.test(category) ? "We will check the address and delivery evidence. Please confirm the correct delivery instructions so we can review any recovery options."
          : /return|refused/i.test(category) ? "We will verify the reported return and check available options. Please share any relevant instructions for our review."
            : /delay|breakdown|driver/i.test(category) ? "We received a report of a delivery delay and will check the latest shipment information."
              : "We will review your enquiry and follow up with the information available for this case.";
  const status = facts.shipmentStatus?.trim();
  const reported = status && !/^(unknown|not provided)$/i.test(status) ? ` The case records the shipment status as “${status}”.` : "";
  const eta = facts.eta ? ` The ${facts.synthetic ? "demo " : ""}record estimates arrival on ${new Intl.DateTimeFormat("en-MY", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kuala_Lumpur" }).format(facts.eta)}.` : "";
  return `Dear customer,\n\nWe are following up on ${facts.trackingSupplied === false ? "case" : "shipment"} ${reference}. ${details}${reported}${eta}${decisionSentence(facts.decision ?? null)}\n\nThank you for your patience.\nSwiftTrack Logistics Support`;
}

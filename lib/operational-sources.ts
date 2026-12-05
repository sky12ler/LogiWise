const hubs = {
  "ST-HUB-SHA-01": { id: "ST-HUB-SHA-01", name: "Shah Alam depot", latitude: 3.0738, longitude: 101.5183, transferBay: "Bay 2", team: "SwiftTrack Shah Alam dispatch" },
  "ST-HUB-SUB-01": { id: "ST-HUB-SUB-01", name: "Subang hub", latitude: 3.0655, longitude: 101.5976, transferBay: "Bay 4", team: "SwiftTrack Subang scan and handover team" },
} as const;

export const routeSpecifications: Record<string, { distanceKm: number; minutes: number; maxPayloadKg: number; maxVehicleCapacityKg: number; stops: string[]; road: string; costSen: number | null }> = {
  "ST-RTE-10": { distanceKm: 31, minutes: 360, maxPayloadKg: 200, maxVehicleCapacityKg: 220, stops: ["Shah Alam depot", "Subang hub", "Petaling Jaya delivery zone"], road: "Synthetic metro trunk corridor", costSen: null },
  "ST-RTE-11": { distanceKm: 25, minutes: 230, maxPayloadKg: 100, maxVehicleCapacityKg: 120, stops: ["Shah Alam depot", "Subang hub, Bay 4", "Petaling Jaya delivery zone"], road: "Synthetic Subang bypass corridor", costSen: null },
  "ST-RTE-12": { distanceKm: 18, minutes: 180, maxPayloadKg: 120, maxVehicleCapacityKg: 160, stops: ["Johor Bahru dispatch", "Johor Bahru delivery zone"], road: "Synthetic southern local corridor", costSen: null },
  "ST-RTE-13": { distanceKm: 34, minutes: 490, maxPayloadKg: 12, maxVehicleCapacityKg: 80, stops: ["Shah Alam depot", "Restricted service road", "Petaling Jaya delivery zone"], road: "Synthetic restricted-access corridor", costSen: null },
};

const dutyMinutes: Record<string, number> = { "ST-DR-12": 540, "ST-DR-15": 480, "ST-DR-18": 0, "ST-DR-21": 0 };
const qualifications: Record<string, string> = {
  "ST-DR-12": "Domestic parcel handling", "ST-DR-15": "Domestic parcel handling",
  "ST-DR-18": "Domestic parcel handling", "ST-DR-21": "Domestic parcel handling",
};
const travelToTransfer: Record<string, number> = { "ST-DR-12": 15, "ST-DR-15": 22, "ST-DR-18": 180, "ST-DR-21": 20 };

export function fleetOperationalSource(trackingId: string, vehicleId: string | null | undefined, now: Date) {
  const atSubang = ["ST-DELAY-311", "ST-MY-884103", "ST-ADR-0510", "ST-DRIVER-311", "ST-OPS-STALE-01"].includes(trackingId);
  const atShahAlam = ["ST-VAN-07", "ST-VAN-99", "ST-VAN-03"].includes(vehicleId || "");
  const hub = atSubang ? hubs["ST-HUB-SUB-01"] : atShahAlam ? hubs["ST-HUB-SHA-01"] : null;
  return hub ? { ...hub, observedAt: new Date(now.getTime() - (trackingId === "ST-OPS-STALE-01" ? 3_600_000 : 0)).toISOString(),
    fresh: trackingId !== "ST-OPS-STALE-01", source: "SwiftTrack synthetic GPS and transfer register", transferMinutes: 25,
    dutyMinutes, qualifications, travelToTransfer } : null;
}

const support = {
  delay: { owner: "SwiftTrack dispatch desk", evidence: ["Latest provider scan", "Timestamped delay reason", "Confirmed delivery commitment"], monitor: "Next verified tracking event or an ETA exception", closure: "Record verified delivery or an approved revised plan." },
  missing: { owner: "SwiftTrack tracing team", evidence: ["Last confirmed scan and time", "Dispatch manifest and handover log", "Next expected facility scan or proof of delivery"], monitor: "Next facility search result or verified scan", closure: "Record a confirmed recovery, handover or authorised claims referral." },
  damage: { owner: "SwiftTrack claims and inspections", evidence: ["Parcel and packaging photos", "Handling scan or inspection report", "Declared item value and applicable claims terms"], monitor: "Inspection outcome or independently approved claim decision", closure: "Document the authorised outcome. Compensation requires a separately authorised decision." },
  failed: { owner: "SwiftTrack last-mile dispatch", evidence: ["Attempt history", "Recipient instructions", "Provider retry entitlement and slot"], monitor: "Carrier schedule confirmation and next attempt scan", closure: "Confirm the outcome of an allowed delivery or pickup attempt." },
  address: { owner: "SwiftTrack address verification", evidence: ["Corrected address supplied by the recipient", "Current carrier lock status", "Current location or proof of delivery"], monitor: "Carrier correction confirmation or proof-of-delivery investigation", closure: "Record accepted correction, parcel retrieval or escalation outcome." },
  returned: { owner: "SwiftTrack returns desk", evidence: ["Refusal/return reason", "Current depot location", "Merchant policy and instructions"], monitor: "Return receipt scan or confirmed redelivery plan", closure: "Verify the return receipt or the approved alternate outcome." },
  hub: { owner: "SwiftTrack Subang sort supervisor", evidence: ["Verified backlog", "Capacity and priority rules", "Route and transfer acceptance"], monitor: "WMS queue acceptance and the next processing count", closure: "Verify the affected queue has cleared before closure." },
  capacity: { owner: "SwiftTrack dispatcher", evidence: ["Current load and vehicle limits", "Driver availability, qualification and duty", "Transfer location"], monitor: "Fleet assignment acknowledgement and next handover scan", closure: "Verify every shipment is covered or explicitly escalated." },
  sla: { owner: "SwiftTrack service escalation desk", evidence: ["Applicable policy and service commitment", "Recorded priority and supplied remaining hours", "Verified present shipment status"], monitor: "Next source confirmation or service deadline", closure: "Record verified delivery or the escalation owner’s authorised disposition." },
  review: { owner: "SwiftTrack operations reviewer", evidence: ["Source identifier", "Current operational status", "Missing or conflicting source evidence"], monitor: "Next evidence submission", closure: "Correct the missing facts before approving operational execution." },
} as const;

export function playbookResources(category: string, trackingId: string) {
  const key: keyof typeof support = /hub congestion|backlog/i.test(category) ? "hub" : /breakdown|capacity|driver/i.test(category) ? "capacity"
    : /sla|impact escalation/i.test(category) ? "sla" : /delay/i.test(category) ? "delay" : /missing|lost/i.test(category) ? "missing"
      : /damaged item|damaged parcel/i.test(category) ? "damage" : /failed/i.test(category) ? "failed"
        : /address|wrong delivery|route/i.test(category) ? "address" : /return|refused/i.test(category) ? "returned" : "review";
  const investigation = trackingId === "ST-MISS-311" ? {
    hub: hubs["ST-HUB-SUB-01"], expectedNext: "Destination facility intake", investigator: "Demo Aina Rahman · ST-OPS-01",
    task: "Check the origin-transfer manifest and physically search the outbound cage for this tracking ID.",
  } : trackingId === "ST-MY-884086" ? {
    hub: { id: "ST-HUB-PCH-01", name: "Puchong depot", team: "SwiftTrack Puchong inbound" }, expectedNext: "Origin transfer scan",
    investigator: "Demo Farah Hassan · ST-OPS-03", task: "Check the unloading register and reconcile the collection scan with the cage handover.",
  } : null;
  const hubQueue = trackingId === "ST-OPS-HUB-01" ? {
    hub: hubs["ST-HUB-SUB-01"], backlog: 84, priorityCount: 12, availableSlots: 16, queueId: "ST-SUB-BACKLOG-A",
    destinationQueue: "ST-SUB-PRIORITY-04", supervisor: "Demo Daniel Lim · ST-OPS-02",
    policy: "ST-WMS-P1: up to 16 documented priority parcels may move to the staffed reserve lane at the same hub.",
  } : null;
  const service = trackingId === "ST-OPS-SLA-01" ? {
    policyId: "ST-SLA-P1", rule: "Escalate when a documented priority commitment has four hours or less remaining.",
    owner: "Demo Farah Hassan · ST-OPS-03", response: "Next dispatcher review before the documented commitment.",
  } : null;
  return { key, ...support[key], investigation, hubQueue, service };
}

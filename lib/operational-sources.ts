const hubs = {
  "ST-HUB-SHA-01": { id: "ST-HUB-SHA-01", name: "Shah Alam depot", latitude: 3.0738, longitude: 101.5183, transferBay: "Bay 2", team: "SwiftTrack Shah Alam dispatch" },
  "ST-HUB-SUB-01": { id: "ST-HUB-SUB-01", name: "Subang hub", latitude: 3.0655, longitude: 101.5976, transferBay: "Bay 4", team: "SwiftTrack Subang scan and handover team" },
  "HUB-P1": { id: "HUB-P1", name: "HUB-P1 Prai transfer hub", latitude: 5.3833, longitude: 100.3833, transferBay: "Bay 1", team: "SwiftTrack Prai transfer desk" },
} as const;

export type RouteSpecification = {
  distanceKm: number; minutes: number; maxPayloadKg: number; maxVehicleCapacityKg: number; stops: string[]; road: string; costSen: number | null;
  /** Driving minutes from departure to each shipment's drop, when the stop sequence is documented. */
  drops?: Record<string, number>;
};

export const routeSpecifications: Record<string, RouteSpecification> = {
  "ST-RTE-10": { distanceKm: 31, minutes: 360, maxPayloadKg: 200, maxVehicleCapacityKg: 220, stops: ["Shah Alam depot", "Subang hub", "Petaling Jaya delivery zone"], road: "Synthetic metro trunk corridor", costSen: null },
  "ST-RTE-11": { distanceKm: 25, minutes: 230, maxPayloadKg: 100, maxVehicleCapacityKg: 120, stops: ["Shah Alam depot", "Subang hub, Bay 4", "Petaling Jaya delivery zone"], road: "Synthetic Subang bypass corridor", costSen: null },
  "ST-RTE-12": { distanceKm: 18, minutes: 180, maxPayloadKg: 120, maxVehicleCapacityKg: 160, stops: ["Johor Bahru dispatch", "Johor Bahru delivery zone"], road: "Synthetic southern local corridor", costSen: null },
  "ST-RTE-13": { distanceKm: 34, minutes: 490, maxPayloadKg: 12, maxVehicleCapacityKg: 80, stops: ["Shah Alam depot", "Restricted service road", "Petaling Jaya delivery zone"], road: "Synthetic restricted-access corridor", costSen: null },
  "RT-05": { distanceKm: 38, minutes: 100, maxPayloadKg: 150, maxVehicleCapacityKg: 160, stops: ["Butterworth depot", "SH-101 · Bayan Lepas", "SH-102 · Gelugor", "SH-103 · George Town"], road: "Synthetic Penang Bridge corridor (original VH-09 route)", costSen: null, drops: { "SH-101": 45, "SH-102": 75, "SH-103": 100 } },
  "RT-07": { distanceKm: 42, minutes: 95, maxPayloadKg: 150, maxVehicleCapacityKg: 160, stops: ["HUB-P1 Bay 1", "SH-101 · Bayan Lepas", "SH-102 · Gelugor", "SH-103 · George Town"], road: "Synthetic second-link corridor", costSen: null, drops: { "SH-101": 35, "SH-102": 65, "SH-103": 95 } },
  "RT-08": { distanceKm: 34, minutes: 85, maxPayloadKg: 150, maxVehicleCapacityKg: 160, stops: ["HUB-P1 Bay 1", "SH-103 · George Town", "SH-102 · Gelugor", "SH-101 · Bayan Lepas"], road: "Synthetic Penang Bridge corridor", costSen: null, drops: { "SH-103": 25, "SH-102": 50, "SH-101": 85 } },
  "RT-09": { distanceKm: 47, minutes: 115, maxPayloadKg: 150, maxVehicleCapacityKg: 160, stops: ["HUB-P1 Bay 1", "SH-101 · Bayan Lepas", "SH-103 · George Town", "SH-102 · Gelugor"], road: "Synthetic coastal corridor", costSen: null, drops: { "SH-101": 55, "SH-103": 85, "SH-102": 115 } },
};

// LOG-01: synthetic Penang breakdown used to demonstrate candidate comparison and revalidation.
// The scenario runs on a fixed synthetic clock so eligibility does not depend on the time of the demo.
export const log01 = {
  clock: "2026-12-07T05:50:00.000Z", // 13:50 MYT
  zone: "Penang",
  brokenVehicle: "VH-09",
  vehicles: [
    { id: "VH-09", registration: "DEMO P09", capacityKg: 120, available: false },
    { id: "VH-12", registration: "DEMO P12", capacityKg: 130, available: true },
    { id: "VH-18", registration: "DEMO P18", capacityKg: 65, available: true },
    { id: "VH-23", registration: "DEMO P23", capacityKg: 110, available: true },
  ],
  drivers: [
    { id: "DRV-012", name: "Demo Aisyah", zone: "Penang", vehicleId: "VH-12", available: true },
    { id: "DRV-018", name: "Demo Kumar", zone: "Penang", vehicleId: "VH-18", available: true },
    { id: "DRV-023", name: "Demo Wei Ling", zone: "Penang", vehicleId: "VH-23", available: true },
  ],
  routes: [
    { id: "RT-05", name: "Butterworth → Bayan Lepas → George Town", zone: "Penang", etaHours: 2, available: true },
    { id: "RT-07", name: "HUB-P1 → second link → island drops", zone: "Penang", etaHours: 2, available: true },
    { id: "RT-08", name: "HUB-P1 → Penang Bridge → island drops", zone: "Penang", etaHours: 2, available: true },
    { id: "RT-09", name: "HUB-P1 → coastal road → island drops", zone: "Penang", etaHours: 2, available: true },
  ],
  shipments: [
    { id: "LOG-S101", trackingId: "SH-101", weightKg: 35, vehicleId: "VH-09", routeId: "RT-05" },
    { id: "LOG-S102", trackingId: "SH-102", weightKg: 25, vehicleId: "VH-09", routeId: "RT-05" },
    { id: "LOG-S103", trackingId: "SH-103", weightKg: 20, vehicleId: "VH-09", routeId: "RT-05" },
  ],
  deadlines: { "SH-101": "2026-12-07T08:30:00.000Z", "SH-102": "2026-12-07T10:00:00.000Z", "SH-103": "2026-12-07T10:30:00.000Z" } as Record<string, string>,
  transfer: { windowStart: "2026-12-07T06:30:00.000Z", windowEnd: "2026-12-07T07:00:00.000Z", handlingMinutes: 15, serviceMinutesPerDrop: 15 },
  dutyMinutes: { "DRV-012": 240, "DRV-018": 300, "DRV-023": 0 } as Record<string, number>,
  onDuty: { "DRV-012": true, "DRV-018": true, "DRV-023": false } as Record<string, boolean>,
  qualifications: { "DRV-012": "Domestic parcel handling", "DRV-018": "Domestic parcel handling", "DRV-023": "Domestic parcel handling" } as Record<string, string>,
  travelToTransfer: { "DRV-012": 20, "DRV-018": 15, "DRV-023": 30 } as Record<string, number>,
  unknowns: [
    "The physical handover scan at HUB-P1 is not yet recorded.",
    "Live traffic on the selected route after 13:50 is unverified.",
    "SH-101 recipient availability at the delivery address is unconfirmed.",
  ],
  incident: {
    incidentNumber: "LOG-01", trackingId: "SH-101", category: "Vehicle breakdown",
    description: "Van VH-09 broke down on RT-05 with 3 shipments (80 kg). The load must transfer at HUB-P1 to a replacement driver.",
    shipmentStatus: "Held at HUB-P1", customerImpact: "SH-101 must be delivered by 16:30 MYT", affectedVehicleId: "VH-09", slaHours: 3,
  },
};
const log01Tracking = new Set(log01.shipments.map(({ trackingId }) => trackingId));

const dutyMinutes: Record<string, number> = { "ST-DR-12": 540, "ST-DR-15": 480, "ST-DR-18": 0, "ST-DR-21": 0 };
const qualifications: Record<string, string> = {
  "ST-DR-12": "Domestic parcel handling", "ST-DR-15": "Domestic parcel handling",
  "ST-DR-18": "Domestic parcel handling", "ST-DR-21": "Domestic parcel handling",
};
const travelToTransfer: Record<string, number> = { "ST-DR-12": 15, "ST-DR-15": 22, "ST-DR-18": 180, "ST-DR-21": 20 };

export function fleetOperationalSource(trackingId: string, vehicleId: string | null | undefined, now: Date) {
  if (vehicleId === log01.brokenVehicle || log01Tracking.has(trackingId)) {
    return { ...hubs["HUB-P1"], observedAt: log01.clock, fresh: true, source: "SwiftTrack synthetic Penang dispatch register (scenario clock 13:50 MYT)",
      transferMinutes: log01.transfer.handlingMinutes, dutyMinutes: log01.dutyMinutes, qualifications: log01.qualifications, travelToTransfer: log01.travelToTransfer,
      onDuty: log01.onDuty as Record<string, boolean> | undefined, clock: log01.clock as string | undefined, deadlines: log01.deadlines as Record<string, string> | undefined,
      windowStart: log01.transfer.windowStart as string | undefined, windowEnd: log01.transfer.windowEnd as string | undefined,
      serviceMinutesPerDrop: log01.transfer.serviceMinutesPerDrop as number | undefined, unknowns: log01.unknowns as string[] | undefined };
  }
  const atSubang = ["ST-DELAY-311", "ST-MY-884103", "ST-ADR-0510", "ST-DRIVER-311", "ST-OPS-STALE-01"].includes(trackingId);
  const atShahAlam = ["ST-VAN-07", "ST-VAN-99", "ST-VAN-03"].includes(vehicleId || "");
  const hub = atSubang ? hubs["ST-HUB-SUB-01"] : atShahAlam ? hubs["ST-HUB-SHA-01"] : null;
  return hub ? { ...hub, observedAt: new Date(now.getTime() - (trackingId === "ST-OPS-STALE-01" ? 3_600_000 : 0)).toISOString(),
    fresh: trackingId !== "ST-OPS-STALE-01", source: "SwiftTrack synthetic GPS and transfer register", transferMinutes: 25,
    dutyMinutes, qualifications, travelToTransfer, onDuty: undefined, clock: undefined, deadlines: undefined, windowStart: undefined, windowEnd: undefined,
    serviceMinutesPerDrop: undefined, unknowns: undefined } : null;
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

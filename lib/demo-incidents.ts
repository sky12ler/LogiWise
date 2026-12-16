import { breakdownVehicle } from "./demo-fleet";
import { referenceIncidentRows } from "./incident-document";
import { log01 } from "./operational-sources";

// Synthetic SwiftTrack incidents loaded from Developer / Demo Test Data. Moved here from the incidents route so the
// demo reset can rebuild them from the same fixtures.
export const demoIncidents = [
  { incidentNumber: "ST-INC-BRK-07", trackingId: "ST-BRK-0701", category: "Vehicle breakdown", description: "Demo van ST-VAN-07 is out of service. Its active load needs dispatcher review.", shipmentStatus: "Held", customerImpact: "Two shipments on the affected route", affectedVehicleId: breakdownVehicle, slaHours: 5 },
  { incidentNumber: "ST-INC-ADR-51", trackingId: "ST-ADR-0510", category: "Wrong address", description: "Customer reported a different delivery postcode. Verify the corrected address with the recipient.", shipmentStatus: "Pending", slaHours: 15 },
  { incidentNumber: "ST-INC-RED-09", trackingId: "ST-RED-0900", category: "Failed delivery", description: "Recipient was unavailable during the documented delivery attempt.", shipmentStatus: "Returned to hub" },
];
export const playbookSamples = [
  log01.incident,
  { incidentNumber: "ST-SAMPLE-DELAY", trackingId: "ST-DELAY-311", category: "Delay", description: "The synthetic tracking source records a road closure delaying the assigned route.", shipmentStatus: "Held at hub", slaHours: 5 },
  { incidentNumber: "ST-SAMPLE-TRACE", trackingId: "ST-MISS-311", category: "Missing parcel", description: "The destination scan has not been recorded. The parcel location remains unknown.", shipmentStatus: "In transit" },
  { incidentNumber: "ST-SAMPLE-DAMAGE", trackingId: "ST-DMG-311", category: "Damaged item", description: "Recipient reported a crushed carton. Request photos before claims evaluation.", shipmentStatus: "Held for inspection" },
  { incidentNumber: "ST-SAMPLE-CAPACITY", trackingId: "ST-BRK-9901", category: "Vehicle breakdown", description: "A 170 kg payload needs a replacement vehicle. The demo fleet has no candidate with enough space.", shipmentStatus: "Held", affectedVehicleId: "ST-VAN-99", slaHours: 3 },
  { incidentNumber: "ST-SAMPLE-DRIVER", trackingId: "ST-DRIVER-311", category: "Driver unavailable", description: "A demo assignment is held because its original driver is unavailable. Review the replacement capacity.", shipmentStatus: "Held for dispatch", slaHours: 8 },
  { incidentNumber: "ST-SAMPLE-RETURN", trackingId: "ST-RTN-311", category: "Delivery refused", description: "Recipient refused the delivery. The demo merchant instruction allows a return.", shipmentStatus: "Held for return" },
  { incidentNumber: "ST-SAMPLE-REVIEW", trackingId: "ST-UNK-311", category: "Other", description: "The submitted notes do not establish what happened. Request the original dispatch record.", shipmentStatus: "Unknown" },
];
export const damageSample = { incidentNumber: "ST-SAMPLE-REPORTED-DAMAGE", category: "Damaged item", description: "Item inside parcel broken." };
export const operationsSamples = [
  { incidentNumber: "ST-OPS-HUB-01", trackingId: "ST-OPS-HUB-01", category: "Hub congestion", description: "Verified Subang intake backlog and reserve lane require supervisor review.", shipmentStatus: "Held for sort" },
  { incidentNumber: "ST-OPS-CAP-01", trackingId: "ST-OPS-CAP-01", category: "Capacity shortage", description: "Two domestic parcels are held after the assigned van became unavailable.", shipmentStatus: "Held for dispatcher review", affectedVehicleId: "ST-VAN-03" },
  { incidentNumber: "ST-OPS-SLA-01", trackingId: "ST-OPS-SLA-01", category: "SLA escalation", description: "Documented priority service commitment requires service-owner review.", shipmentStatus: "Held pending source review", slaHours: 3 },
  { incidentNumber: "ST-OPS-ATTEMPTS-01", trackingId: "ST-RED-EXHAUSTED", category: "Failed delivery", description: "The confirmed retry limit has been reached; parcel remains at the depot.", shipmentStatus: "Attempts exhausted" },
  { incidentNumber: "ST-OPS-STALE-01", trackingId: "ST-OPS-STALE-01", category: "Delay", description: "Dispatch reported a delay and the location snapshot is stale.", shipmentStatus: "Held at hub", slaHours: 6 },
];

/** Demo sources accepted by POST /api/incidents. They import synthetic fixtures, never request rows. */
export const demoIncidentSources = ["DEMO_API", "PLAYBOOK_DEMO", "SAMPLE", "REFERENCE_DEMO", "DAMAGE_DEMO", "OPS_DEMO", "EVENT_DEMO"];

export function demoIncidentCandidates(source: string): unknown[] {
  return source === "OPS_DEMO" ? operationsSamples : source === "EVENT_DEMO" ? operationsSamples.slice(0, 1)
    : source === "REFERENCE_DEMO" ? referenceIncidentRows : source === "DAMAGE_DEMO" ? [damageSample]
      : source === "SAMPLE" ? playbookSamples.slice(0, 1)
        : source === "PLAYBOOK_DEMO" ? [...playbookSamples, ...demoIncidents] : demoIncidents;
}

/** Every synthetic fixture by incident number, with the demo source that imports it. */
export function demoIncidentFixtures() {
  const fixtures = new Map<string, { source: string; row: Record<string, unknown> }>();
  for (const source of ["PLAYBOOK_DEMO", "REFERENCE_DEMO", "DAMAGE_DEMO", "OPS_DEMO"]) {
    for (const row of demoIncidentCandidates(source) as Record<string, unknown>[]) {
      if (typeof row.incidentNumber === "string" && !fixtures.has(row.incidentNumber.toUpperCase())) fixtures.set(row.incidentNumber.toUpperCase(), { source, row });
    }
  }
  return fixtures;
}

import type { QuoteInput } from "./types";

export const demoQuotes: QuoteInput[] = [
  { courier: "J&T Express", baseCost: 226, fuelSurcharge: 12, insurance: 7, quotedTotal: 245, minDays: 2, maxDays: 4 },
  { courier: "DHL eCommerce", baseCost: 288, fuelSurcharge: 18, insurance: 12, quotedTotal: 318, minDays: 1, maxDays: 2 },
  { courier: "Pos Malaysia", baseCost: 246, fuelSurcharge: 14, insurance: 8, quotedTotal: 268, minDays: 4, maxDays: 6 },
  { courier: "Ninja Van", baseCost: 251, fuelSurcharge: 13, insurance: 6, quotedTotal: 270, minDays: 3, maxDays: 5 },
];

export const demoIncidentInputs = [
  { trackingId: "ST-MY-884103", category: "Delay", description: "Parcel held at Shah Alam transit hub after linehaul delay.", shipmentStatus: "In transit", customerImpact: "Customer waiting for launch inventory", slaHours: 5 },
  { trackingId: "ST-MY-884086", category: "Missing parcel", description: "No depot scan recorded after pickup and parcel location is unknown.", shipmentStatus: "Exception", customerImpact: "Replacement requested by customer", slaHours: 7 },
  { trackingId: "ST-MY-884052", category: "Damaged item", description: "Outer carton crushed and product casing appears broken.", shipmentStatus: "Held at depot", customerImpact: "Customer supplied photo evidence", slaHours: 20 },
  { trackingId: "ST-MY-884019", category: "Wrong delivery", description: "Parcel delivered to an incorrect unit in the same building.", shipmentStatus: "Delivered", customerImpact: "Customer has not received parcel", slaHours: 30 },
  { trackingId: "ST-MY-883997", category: "Address query", description: "Unit number needs confirmation before next delivery attempt.", shipmentStatus: "Pending", customerImpact: "Low impact", slaHours: 48 },
];

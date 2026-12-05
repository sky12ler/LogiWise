export type DemoRole = "SME" | "LOGISTICS" | "ADMIN";

export type QuoteInput = {
  courier: string;
  baseCost: number;
  fuelSurcharge?: number;
  insurance?: number;
  quotedTotal?: number;
  minDays?: number;
  maxDays?: number;
  restrictions?: string | null;
};

export type ShipmentInput = {
  origin: string;
  destination: string;
  weightKg: number;
  lengthCm?: number;
  widthCm?: number;
  heightCm?: number;
  budget?: number;
  deadlineDays?: number;
  serviceType: string;
};

export type AnalysedQuote = QuoteInput & {
  calculatedTotal: number;
  eligible: boolean;
  risk: string;
  reason: string;
  inconsistentTotal: boolean;
};

export type IncidentInput = {
  trackingId: string;
  category: string;
  description: string;
  shipmentStatus: string;
  customerImpact?: string;
  slaHours?: number;
  sourceReference?: string | null;
};

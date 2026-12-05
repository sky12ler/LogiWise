import { z } from "zod";

export const shipmentSchema = z.object({
  origin: z.string().trim().min(2),
  destination: z.string().trim().min(2),
  weightKg: z.coerce.number().positive().max(1000),
  lengthCm: z.coerce.number().positive().max(500).optional(),
  widthCm: z.coerce.number().positive().max(500).optional(),
  heightCm: z.coerce.number().positive().max(500).optional(),
  budget: z.coerce.number().positive().optional(),
  deadlineDays: z.coerce.number().int().positive().max(90).optional(),
  serviceType: z.string().default("Standard"),
  source: z.enum(["MANUAL", "DEMO_API", "PDF"]).default("MANUAL"),
});

export const incidentSchema = z.object({
  incidentNumber: z.string().trim().max(80).optional(),
  evidenceNote: z.string().trim().max(2000).optional(),
  affectedVehicleId: z.string().trim().max(40).optional(),
  trackingId: z.string().trim().max(100).default(""),
  category: z.string().trim().max(100).default("Other"),
  description: z.string().trim().max(2000).default(""),
  shipmentStatus: z.string().trim().max(120).default(""),
  customerImpact: z.string().trim().optional(),
  slaHours: z.preprocess((value) => value === "" || value == null ? undefined : value, z.coerce.number().int().nonnegative().optional()),
}).refine((row) => row.trackingId.length >= 3 || Boolean(row.incidentNumber)
  || (row.category.length >= 2 && row.category !== "Other" && row.description.length >= 8), {
  message: "Supply an incident ID, a tracking ID, or a category and description.",
});

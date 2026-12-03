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
  trackingId: z.string().trim().min(3),
  category: z.string().trim().min(2),
  description: z.string().trim().min(8),
  shipmentStatus: z.string().trim().min(2),
  customerImpact: z.string().trim().optional(),
  slaHours: z.coerce.number().int().positive().optional(),
});

import { PrismaClient } from "@logiwise/prisma";
import { demoIncidentInputs, demoQuotes } from "./mock-data";
import { analyseQuotes, prioritiseIncident } from "./rules";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient; seedReady?: Promise<void> };
export const db = globalForPrisma.prisma || new PrismaClient();
globalForPrisma.prisma = db;

async function seedDemoData() {
  await db.$transaction(async (tx) => {
    if (await tx.organisation.count()) return;
    const sme = await tx.organisation.create({ data: { name: "HappyMart Store", type: "SME" } });
    const logistics = await tx.organisation.create({ data: { name: "SwiftTrack Logistics", type: "LOGISTICS" } });
    const shipment = { origin: "Kuala Lumpur, MY", destination: "Singapore, SG", weightKg: 10, lengthCm: 50, widthCm: 40, heightCm: 30, budget: 300, deadlineDays: 4, serviceType: "Standard" };
    const analysis = analyseQuotes(shipment, demoQuotes);
    await tx.shipment.create({
      data: {
        reference: "SHP-DEMO-001", organisationId: sme.id, ...shipment, status: "COMPARED", source: "DEMO_API",
        quotations: { create: analysis.quotes.map((q) => ({ courier: q.courier, baseCost: q.baseCost, fuelSurcharge: q.fuelSurcharge || 0, insurance: q.insurance || 0, quotedTotal: q.quotedTotal, calculatedTotal: q.calculatedTotal, minDays: q.minDays, maxDays: q.maxDays, restrictions: q.restrictions, eligible: q.eligible, risk: q.risk, reason: q.reason })) },
        recommendation: { create: { courier: analysis.recommendation.courier, savings: analysis.recommendation.savings, status: analysis.recommendation.status, explanation: analysis.recommendation.explanation } },
      },
    });
    for (let i = 0; i < demoIncidentInputs.length; i++) {
      const input = demoIncidentInputs[i];
      const result = prioritiseIncident(input);
      await tx.incident.create({ data: { incidentNumber: `INC-${1045 - i * 3}`, organisationId: logistics.id, ...input, ...result, communications: { create: { recipient: "customer@example.com", channel: "EMAIL", message: `Dear customer, we are reviewing the ${input.category.toLowerCase()} affecting shipment ${input.trackingId}. We will share a verified update as soon as it is available.` } } } });
    }
    await tx.auditEvent.create({ data: { action: "DEMO_DATA_SEEDED", demoRole: "ADMIN", entityType: "SYSTEM", entityId: "logiwise", outcome: "SUCCESS" } });
  });
}

export function ensureSeeded() {
  globalForPrisma.seedReady ??= seedDemoData().catch((error: unknown) => {
    globalForPrisma.seedReady = undefined;
    throw error;
  });
  return globalForPrisma.seedReady;
}

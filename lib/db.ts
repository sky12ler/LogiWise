import { PrismaClient } from "@logiwise/prisma";
import { PrismaLibSQL } from "@prisma/adapter-libsql/web";
import { demoIncidentInputs, demoQuotes } from "./mock-data";
import { analyseQuotes, prioritiseIncident } from "./rules";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient; seedReady?: Promise<void> };
const hostedUrl = process.env.TURSO_DATABASE_URL?.trim();
const hostedToken = process.env.TURSO_AUTH_TOKEN?.trim();
const useHostedDatabase = process.env.VERCEL === "1" || Boolean(hostedUrl || hostedToken);
const validHostedUrl = hostedUrl && /^(libsql|https?):\/\/[^\s]+$/.test(hostedUrl);
const hostedConfigReady = Boolean(validHostedUrl && hostedToken);

function createDatabase() {
  if (hostedUrl && hostedToken && validHostedUrl) {
    return new PrismaClient({
      adapter: new PrismaLibSQL({ url: hostedUrl, authToken: hostedToken }),
      // Demo imports and first startup perform several writes over a hosted connection.
      transactionOptions: { maxWait: 10_000, timeout: 30_000 },
    });
  }
  return new PrismaClient();
}

export const db = globalForPrisma.prisma ?? createDatabase();
globalForPrisma.prisma = db;

class HostedDatabaseConfigurationError extends Error {}

export function databaseUnavailable(operation: string, problem: unknown) {
  const rawCode = typeof problem === "object" && problem && "code" in problem ? problem.code : undefined;
  const code = typeof rawCode === "string" && /^[A-Z0-9_]+$/.test(rawCode) ? rawCode : undefined;
  const missingSchema = code === "P2021" || code === "P2022" || problem instanceof Error && /no such (table|column)/i.test(problem.message);
  const configurationMissing = problem instanceof HostedDatabaseConfigurationError;
  console.error("LogiWise workspace database request failed", {
    operation, reason: configurationMissing ? "HOSTED_CONFIG_REQUIRED" : missingSchema ? "SCHEMA_REQUIRED" : code || "DATABASE_ERROR",
  });
  const error = configurationMissing ? "The hosted LogiWise database is not configured. Ask the deployment owner to set up the database connection."
    : missingSchema ? "The LogiWise database is missing its schema. Ask the deployment owner to initialise the database."
      : "LogiWise could not load data from the database. If retrying fails, ask the deployment owner to check the runtime logs.";
  return Response.json({ error }, { status: 503 });
}

/** The starter incidents INC-1045, INC-1042, … created on first start. The demo reset rebuilds them the same way. */
export const seedIncidentNumbers = demoIncidentInputs.map((_, i) => `INC-${1045 - i * 3}`);
export function seedIncidentData(i: number, organisationId: string) {
  const input = demoIncidentInputs[i];
  const result = prioritiseIncident(input);
  return { incidentNumber: seedIncidentNumbers[i], organisationId, ...input, ...result, communications: { create: { recipient: "customer@example.com", channel: "EMAIL", message: `Dear customer,\n\nWe are reviewing the ${input.category.toLowerCase()} affecting shipment ${input.trackingId}. We will share a verified update as soon as it is available.` } } };
}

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
    for (let i = 0; i < demoIncidentInputs.length; i++) await tx.incident.create({ data: seedIncidentData(i, logistics.id) });
    await tx.auditEvent.create({ data: { action: "DEMO_DATA_SEEDED", demoRole: "ADMIN", entityType: "SYSTEM", entityId: "logiwise", outcome: "SUCCESS" } });
  });
}

export function ensureSeeded() {
  if (useHostedDatabase && !hostedConfigReady) return Promise.reject(new HostedDatabaseConfigurationError());
  globalForPrisma.seedReady ??= seedDemoData().catch((error: unknown) => {
    globalForPrisma.seedReady = undefined;
    throw error;
  });
  return globalForPrisma.seedReady;
}

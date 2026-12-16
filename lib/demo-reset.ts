import type { Prisma } from "@logiwise/prisma";
import { demoIncidentInputs } from "./mock-data";
import { seedIncidentData, seedIncidentNumbers } from "./db";
import { resetDemoFleet } from "./demo-fleet";
import { demoIncidentFixtures } from "./demo-incidents";
import { importIncidents } from "./incident-intake";
import { demoOrderCandidates, demoOrderSources, importOrderRows, type DemoOrderSource } from "./sme-orders";

// Developer / Demo Test Data → Reset demo data.
// Only records that are certainly synthetic are rebuilt: a demo source plus a fixture with the same number.
// Anything typed in or imported from CSV or PDF is never touched; anything uncertain is left alone and reported.
// Everything runs in the caller's transaction, so a failure leaves the old data in place.

export type ResetScope = "SME" | "LOGISTICS";
export type ResetLeft = { number: string; reason: string };
export type ResetReport = { scope: ResetScope; rebuilt: string[]; left: ResetLeft[]; userRecords: number; fleet?: Awaited<ReturnType<typeof resetDemoFleet>> };

/** A synthetic record could not be rebuilt (for example a user record now uses its tracking ID). The transaction rolls back. */
export class ResetConflict extends Error {}

const userSourceLabel = (source: string | null) => source === "CSV" || source === "CSV import" ? "imported from CSV"
  : source === "MANUAL" || source === "Manual entry" ? "typed in" : source ? `imported from ${source}` : "from an unknown source";

/** The fixture row for one demo order, if the source really produces that order number. */
export function orderFixture(source: string, orderNumber: string) {
  if (!(demoOrderSources as readonly string[]).includes(source)) return null;
  const rows = demoOrderCandidates(source as DemoOrderSource, orderNumber) ?? [];
  return rows.find((row) => Boolean(row) && typeof row === "object" && (row as { orderNumber?: unknown }).orderNumber === orderNumber) ?? null;
}

type OrderRecord = { id: string; orderNumber: string; source: string; createdAt: Date };
/** Splits SME orders into synthetic ones to rebuild, uncertain ones to leave and report, and user records. */
export function planOrderReset<T extends OrderRecord>(orders: T[], hasFixture: (source: string, orderNumber: string) => boolean = (source, number) => Boolean(orderFixture(source, number))) {
  const reset: T[] = [];
  const left: ResetLeft[] = [];
  let userRecords = 0;
  const demoNumbers = new Set(demoOrderSources.flatMap((source) => (demoOrderCandidates(source) ?? []).map((row) => (row as { orderNumber?: string }).orderNumber ?? "")));
  for (const order of [...orders].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    const demoSource = (demoOrderSources as readonly string[]).includes(order.source);
    if (demoSource && hasFixture(order.source, order.orderNumber)) reset.push(order);
    else if (demoSource) left.push({ number: order.orderNumber, reason: `Demo source ${order.source} has no fixture with this number, so it cannot be told apart from a user record.` });
    else if (demoNumbers.has(order.orderNumber) || /^HM-(V6|RISK|SRC|LIFE|D\d|PROMISE|TRADEOFF)-/.test(order.orderNumber)) {
      left.push({ number: order.orderNumber, reason: `Uses a demo order number but was ${userSourceLabel(order.source)}, so it is not changed.` });
    } else userRecords++;
  }
  return { reset, left, userRecords };
}

type IncidentRecord = { id: string; incidentNumber: string; intakeSource: string | null; createdAt: Date; evidences: { mimeType: string }[] };
/** Splits incidents the same way. Seed cases have no intake source; demo imports are marked "Synthetic demo". */
export function planIncidentReset<T extends IncidentRecord>(incidents: T[], fixtureNumbers: Set<string> = new Set(demoIncidentFixtures().keys()), seeds: string[] = seedIncidentNumbers) {
  const reset: T[] = [];
  const left: ResetLeft[] = [];
  let userRecords = 0;
  for (const incident of [...incidents].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    const number = incident.incidentNumber;
    const fixture = fixtureNumbers.has(number) || seeds.includes(number);
    const synthetic = incident.intakeSource === "Synthetic demo" ? fixtureNumbers.has(number) : incident.intakeSource === null && seeds.includes(number);
    const uploads = incident.evidences.filter(({ mimeType }) => mimeType !== "text/plain").length;
    if (synthetic && uploads) left.push({ number, reason: `Has ${uploads} uploaded evidence file${uploads === 1 ? "" : "s"}; left unchanged so they are not lost.` });
    else if (synthetic) reset.push(incident);
    else if (incident.intakeSource === "Synthetic demo") left.push({ number, reason: "Marked as synthetic demo data but has no matching fixture." });
    else if (incident.intakeSource === null) left.push({ number, reason: "No intake source is recorded, so it cannot be confirmed as demo data." });
    else if (fixture) left.push({ number, reason: `Uses a demo incident number but was ${userSourceLabel(incident.intakeSource)}, so it is not changed.` });
    else userRecords++;
  }
  return { reset, left, userRecords };
}

async function resetOrders(tx: Prisma.TransactionClient, organisationId: string): Promise<ResetReport> {
  const orders = await tx.smeOrder.findMany({ where: { organisationId }, select: { id: true, orderNumber: true, source: true, createdAt: true } });
  const plan = planOrderReset(orders);
  const ids = plan.reset.map(({ id }) => id);
  // SmeBooking does not cascade, so it goes first; the cascading children are removed explicitly as well.
  await tx.smeBooking.deleteMany({ where: { orderId: { in: ids } } });
  await tx.smeDecision.deleteMany({ where: { orderId: { in: ids } } });
  await tx.shippingException.deleteMany({ where: { orderId: { in: ids } } });
  await tx.smeAction.deleteMany({ where: { orderId: { in: ids } } });
  await tx.smeTrackingEvent.deleteMany({ where: { orderId: { in: ids } } });
  await tx.smeCourierRequest.deleteMany({ where: { orderId: { in: ids } } });
  await tx.smeOrder.deleteMany({ where: { id: { in: ids }, organisationId } });
  const rebuilt: string[] = [];
  for (const order of plan.reset) {
    const result = await importOrderRows(tx, organisationId, order.source as DemoOrderSource, [orderFixture(order.source, order.orderNumber)], false, order.orderNumber);
    const row = result.rows[0];
    if (row?.status !== "IMPORTED") throw new ResetConflict(`${order.orderNumber} could not be rebuilt (${row?.status ?? "no result"}${row?.note ? `: ${row.note}` : ""}).`);
    rebuilt.push(order.orderNumber);
  }
  return { scope: "SME", rebuilt, left: plan.left, userRecords: plan.userRecords };
}

async function resetIncidents(tx: Prisma.TransactionClient, organisationId: string): Promise<ResetReport> {
  const incidents = await tx.incident.findMany({ where: { organisationId }, select: { id: true, incidentNumber: true, intakeSource: true, createdAt: true, evidences: { select: { mimeType: true } } } });
  const plan = planIncidentReset(incidents);
  const ids = plan.reset.map(({ id }) => id);
  await tx.incidentEvidence.deleteMany({ where: { incidentId: { in: ids } } });
  await tx.incidentAssignment.deleteMany({ where: { incidentId: { in: ids } } });
  await tx.incidentAction.deleteMany({ where: { incidentId: { in: ids } } });
  await tx.recoveryPlan.deleteMany({ where: { incidentId: { in: ids } } });
  await tx.customerCommunicationDraft.deleteMany({ where: { incidentId: { in: ids } } });
  await tx.incident.deleteMany({ where: { id: { in: ids }, organisationId } });
  // The fleet goes back to its fixture values first, because rebuilt cases are evaluated against it.
  const fleet = await resetDemoFleet(tx, organisationId);
  const fixtures = demoIncidentFixtures();
  const rebuilt: string[] = [];
  for (const incident of plan.reset) {
    const seed = seedIncidentNumbers.indexOf(incident.incidentNumber);
    if (seed >= 0 && seed < demoIncidentInputs.length) {
      await tx.incident.create({ data: seedIncidentData(seed, organisationId) });
      rebuilt.push(incident.incidentNumber);
      continue;
    }
    const fixture = fixtures.get(incident.incidentNumber)!;
    const result = await importIncidents(tx, organisationId, [fixture.row], {
      sync: true, preview: false, rowsImport: false, referenceSource: fixture.source === "REFERENCE_DEMO", document: null,
    });
    const row = result.rows[0];
    if (row?.status !== "IMPORTED") throw new ResetConflict(`${incident.incidentNumber} could not be rebuilt (${row?.status ?? "no result"}${row?.note ? `: ${row.note}` : ""}).`);
    rebuilt.push(incident.incidentNumber);
  }
  return { scope: "LOGISTICS", rebuilt, left: plan.left, userRecords: plan.userRecords, fleet };
}

/** Rebuilds the synthetic records of one workspace and records RESET_DEMO_DATA in the audit history (which is kept). */
export async function resetDemoData(tx: Prisma.TransactionClient, scope: ResetScope) {
  const organisation = await tx.organisation.findFirstOrThrow({ where: scope === "SME" ? { type: "SME", name: "HappyMart Store" } : { type: "LOGISTICS", name: "SwiftTrack Logistics" } });
  const report = scope === "SME" ? await resetOrders(tx, organisation.id) : await resetIncidents(tx, organisation.id);
  await tx.auditEvent.create({ data: {
    action: "RESET_DEMO_DATA", demoRole: scope, entityType: "SYSTEM", entityId: organisation.id, outcome: "SUCCESS",
    newState: JSON.stringify({ rebuilt: report.rebuilt, left: report.left, userRecords: report.userRecords }),
  } });
  return report;
}

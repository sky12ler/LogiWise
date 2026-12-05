import { z } from "zod";
import { db } from "@/lib/db";
import type { TrackingKind } from "@/lib/carrier-adapter";

const states = {
  COLLECTED: "PICKED_UP", LINEHAUL: "IN_TRANSIT", DELIVERED: "DELIVERED", PICKUP_MISSED: "PICKUP_DELAY",
  DELAYED: "DELAY", ATTEMPT_FAILED: "FAILED_ATTEMPT", ADDRESS_REVIEW: "ADDRESS", DAMAGE_REPORTED: "DAMAGE",
  TRACE_OPENED: "TRACE_REQUIRED", RETURNED: "RETURNED", INVOICE_REVIEW: "CHARGE_MISMATCH", CONFLICT: "CONFLICT",
} as const satisfies Record<string, TrackingKind>;

const input = z.object({
  simulated: z.literal(true), trackingId: z.string().trim().min(1).max(160),
  providerEventId: z.string().trim().regex(/^[a-z0-9][a-z0-9_-]{0,79}$/i),
  status: z.enum(Object.keys(states) as [keyof typeof states, ...(keyof typeof states)[]]),
  occurredAt: z.iso.datetime({ offset: true }),
  description: z.string().trim().min(2).max(500),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const payload = input.safeParse(await request.json().catch(() => null));
  if (!payload.success) return Response.json({ error: "Provide a valid synthetic courier tracking event." }, { status: 400 });
  const parsed = payload.data;
  const now = new Date();
  const occurredAt = new Date(parsed.occurredAt);
  if (occurredAt.getTime() > now.getTime() + 60_000) return Response.json({ error: "The event has an unverified future timestamp." }, { status: 400 });

  const result = await db.$transaction(async (tx) => {
    const order = await tx.smeOrder.findFirst({
      where: { id, organisation: { type: "SME", name: "HappyMart Store" } },
      include: { trackingEvents: { orderBy: [{ occurredAt: "desc" }, { eventKey: "desc" }], take: 1 } },
    });
    if (!order) return { status: 404, error: "Order unavailable in this workspace." } as const;
    if (!order.bookingReference || order.providerTrackingId !== parsed.trackingId || !["BOOKED", "HANDED_OVER", "DISPATCHED"].includes(order.bookingState)) {
      return { status: 409, error: "Tracking evidence must match the confirmed booking and saved tracking number." } as const;
    }
    const kind = states[parsed.status];
    const eventKey = `WEBHOOK:${parsed.providerEventId}`;
    const source = "Synthetic courier webhook · operator-supplied evidence";
    const prior = await tx.smeTrackingEvent.findUnique({ where: { orderId_eventKey: { orderId: id, eventKey } } });
    if (prior && prior.kind === kind && prior.occurredAt.getTime() === occurredAt.getTime() && prior.description === parsed.description) return { status: 200, event: prior } as const;
    const latest = order.trackingEvents[0];
    const isLater = !latest || occurredAt.getTime() > latest.occurredAt.getTime();
    const contradictsDelivery = isLater && latest?.kind === "DELIVERED" && ["PICKED_UP", "IN_TRANSIT", "FAILED_ATTEMPT"].includes(kind);
    const conflicting = Boolean(prior || contradictsDelivery || kind === "CONFLICT");
    const event = conflicting
      ? await tx.smeTrackingEvent.upsert({ where: { orderId_eventKey: { orderId: id, eventKey: `${eventKey}:CONFLICT` } }, update: {}, create: {
        orderId: id, eventKey: `${eventKey}:CONFLICT`, kind: "CONFLICT", description: "The synthetic webhook conflicts with recorded tracking evidence. Verify the latest provider status.",
        occurredAt: now, source,
      } })
      : await tx.smeTrackingEvent.create({ data: { orderId: id, eventKey, kind, description: parsed.description, occurredAt, source } });
    const bookingState = !conflicting && isLater && (kind === "IN_TRANSIT" || kind === "DELIVERED") ? "DISPATCHED"
      : !conflicting && isLater && kind === "PICKED_UP" && order.bookingState === "BOOKED" ? "HANDED_OVER" : order.bookingState;
    await tx.smeOrder.update({ where: { id }, data: { bookingState, actions: { create: {
      action: "INGEST_TRACKING", detail: event.description, actor: "Synthetic courier webhook", approved: false, outcome: conflicting ? "REQUIRES_REVIEW" : "SIMULATED_SUCCESS",
    } } } });
    await tx.auditEvent.create({ data: { action: "INGEST_TRACKING", demoRole: "SME", entityType: "SME_ORDER", entityId: id, outcome: conflicting ? "REQUIRES_REVIEW" : "SIMULATED_SUCCESS",
      newState: JSON.stringify({ eventKey: event.eventKey, source, kind: event.kind, occurredAt: event.occurredAt }),
    } });
    return conflicting ? { status: 409, error: "Conflicting evidence was recorded for review." } as const : { status: 201, event } as const;
  });
  return Response.json(result, { status: result.status });
}

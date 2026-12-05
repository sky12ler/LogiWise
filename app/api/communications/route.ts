import { createHash } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { communicationAction, communicationDetails, composeAdapters } from "@/lib/customer-communication";

const target = z.object({ workspace: z.enum(["SME", "LOGISTICS"]), id: z.string().min(1).max(128) });

export async function POST(request: Request) {
  const input = await request.json().catch(() => null);
  const scope = target.safeParse(input);
  const parsed = communicationAction.safeParse(input);
  if (!scope.success || !parsed.success) return Response.json({ error: "Provide a valid draft, subject and internationally formatted recipient details." }, { status: 400 });
  const { workspace, id } = scope.data;
  const operation = parsed.data;
  const seller = workspace === "SME";
  const actor = seller ? "HappyMart Store demo seller" : "SwiftTrack Logistics demo operator";
  const entityType = seller ? "SME_ORDER" : "INCIDENT";
  const result = await db.$transaction(async (tx) => {
    const order = seller ? await tx.smeOrder.findFirst({
      where: { id, organisation: { type: "SME", name: "HappyMart Store" } },
      include: { trackingEvents: { select: { eventKey: true }, orderBy: [{ occurredAt: "desc" }, { eventKey: "desc" }], take: 1 } },
    }) : null;
    const incident = !seller ? await tx.incident.findFirst({
      where: { id, organisation: { type: "LOGISTICS", name: "SwiftTrack Logistics" } },
      include: { communications: { orderBy: [{ updatedAt: "desc" }, { id: "desc" }], take: 1 } },
    }) : null;
    if (!order && !incident) return { error: "This record is unavailable in the selected workspace.", status: 404 } as const;
    const draft = incident?.communications[0];
    const subject = order ? `Shipping update for ${order.orderNumber}` : `Delivery update for ${incident?.incidentNumber}`;
    let details = communicationDetails(order?.communication ?? draft?.communication, subject);
    let message = order?.customerDraft || draft?.message || "";
    const context = order ? [order.bookingState, order.bookingReference, order.destination, order.sourceEvidence, order.business, order.trackingEvents[0]?.eventKey]
      : [incident?.category, incident?.trackingId, incident?.description, incident?.shipmentStatus, incident?.status];
    const fingerprint = () => createHash("sha256").update(JSON.stringify([message, details.subject, details.email, details.phone, details.verifiedAt, context])).digest("hex");

    if (operation.operation === "SAVE") {
      if (incident?.status === "RESOLVED") return { error: "Reopen this case before changing its draft.", status: 409 } as const;
      if (operation.verified && !operation.email && !operation.phone) return { error: "Add a destination before verifying the recipient.", status: 409 } as const;
      details = { email: operation.email, phone: operation.phone, subject: operation.subject,
        verifiedAt: operation.verified ? new Date().toISOString() : null, approvedFingerprint: null, lastOpened: null };
      message = operation.message;
    } else if (!message.trim()) return { error: "Save a message before approving it.", status: 409 } as const;

    if (operation.operation === "APPROVE") {
      if (!details.verifiedAt || !details.email && !details.phone) return { error: "Verify the intended recipient before approving external compose.", status: 409 } as const;
      details = { ...details, approvedFingerprint: fingerprint(), lastOpened: null };
    }
    if (operation.operation === "AUTHORISE_OPEN" || operation.operation === "OPENED") {
      const expected = fingerprint();
      if (!details.verifiedAt || details.approvedFingerprint !== expected) return { error: "The draft or case evidence changed. Verify and approve it before opening a provider.", status: 409 } as const;
      const url = composeAdapters[operation.channel].compose({ ...details, message });
      if (!url) return { error: "Add and verify a recipient for this channel.", status: 409 } as const;
      if (operation.operation === "AUTHORISE_OPEN") return { url, fingerprint: expected } as const;
      if (operation.fingerprint !== expected) return { error: "This draft approval is no longer current.", status: 409 } as const;
      details = { ...details, lastOpened: { channel: operation.channel, at: new Date().toISOString() } };
    }

    const type = operation.operation === "SAVE" ? "SAVE_COMMUNICATION" : operation.operation === "APPROVE" ? "APPROVE_COMMUNICATION" : "OPEN_COMMUNICATION";
    const detail = operation.operation === "OPENED" ? `Opened ${operation.channel} compose. Provider sending and delivery remain unverified.`
      : operation.operation === "APPROVE" ? "Verified recipient and reviewed message approved for external compose." : "Saved local draft and recipient evidence.";
    if (order) {
      await tx.smeOrder.update({ where: { id }, data: { communication: details, customerDraft: message,
        actions: { create: { action: type, detail, actor, approved: operation.operation === "APPROVE", outcome: operation.operation === "OPENED" ? "OPENED_EXTERNALLY" : "SUCCESS" } },
      } });
    } else {
      const fields = { communication: details, message, approvalState: details.approvedFingerprint ? "APPROVED" : "DRAFT" };
      if (draft) await tx.customerCommunicationDraft.update({ where: { id: draft.id }, data: fields });
      else await tx.customerCommunicationDraft.create({ data: { ...fields, incidentId: id, recipient: details.email || details.phone || "Unverified", channel: "EMAIL" } });
      await tx.incidentAction.create({ data: { incidentId: id, actionType: type, details: detail,
        approvalState: operation.operation === "APPROVE" ? "APPROVED" : "NOT_REQUIRED" } });
    }
    if (operation.operation === "APPROVE") {
      await tx.approvalRecord.create({ data: { entityType, entityId: id, action: type, approvedBy: actor, state: "APPROVED" } });
    }
    await tx.auditEvent.create({ data: { action: type, demoRole: workspace, entityType, entityId: id,
      outcome: operation.operation === "OPENED" ? "OPENED_EXTERNALLY" : operation.operation === "APPROVE" ? "APPROVED_NOT_SENT" : "SUCCESS", newState: detail } });
    return { details, message } as const;
  });
  return "error" in result ? Response.json({ error: result.error }, { status: result.status }) : Response.json(result);
}

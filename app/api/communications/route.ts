import { createHash } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { communicationAction, communicationDetails, composeAdapters, type Communication } from "@/lib/customer-communication";
import { disconnectGmail, getGmailSession, gmailAccessToken, gmailAllowedSenders, gmailConfig, gmailDemoRecipient, gmailSameOrigin, gmailWorkspace, sendGmailMessage } from "@/lib/gmail-connection";

const target = z.object({ workspace: gmailWorkspace, id: z.string().min(1).max(128) });
const noStore = { "Cache-Control": "no-store" };
const failure = (error: string, status: number, extra: Record<string, unknown> = {}) => Response.json({ error, ...extra }, { status, headers: noStore });
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
/** A send still marked in progress after this long is treated as unconfirmed. */
const pendingWindowMs = 60_000;

/**
 * One request per draft button. Each saves the draft and approves it; SEND_GMAIL then sends it from the signed-in
 * Gmail and OPEN_WHATSAPP returns the WhatsApp compose link. Nothing has to be approved in a separate step first.
 */
export async function POST(request: Request) {
  const input = await request.json().catch(() => null);
  const scope = target.safeParse(input);
  if (!scope.success) return failure("This draft is unavailable.", 400);
  const parsed = communicationAction.safeParse(input);
  if (!parsed.success) return failure(parsed.error.issues[0]?.message || "Check the draft and try again.", 400);
  const { workspace, id } = scope.data;
  const operation = parsed.data;
  const seller = workspace === "SME";
  const entityType = seller ? "SME_ORDER" : "INCIDENT";
  const actor = seller ? "HappyMart Store demo seller" : "SwiftTrack Logistics demo operator";

  if (operation.operation === "OPEN_WHATSAPP" && (!operation.phone || !operation.verified)) {
    return failure(!operation.phone ? "Add a WhatsApp number first." : "Tick “I checked the destination” before opening WhatsApp.", 409);
  }

  // Gmail sending is the only action that needs a sign-in.
  let gmail: { config: NonNullable<ReturnType<typeof gmailConfig>>; sender: string; token: string; to: string } | null = null;
  if (operation.operation === "SEND_GMAIL") {
    const config = gmailConfig();
    if (!config) return failure("Gmail sending is not set up on this server.", 503);
    if (!gmailSameOrigin(request, config)) return failure("Gmail sending must start in LogiWise.", 403);
    const session = await getGmailSession(config);
    if (!session) return failure("Connect Gmail before sending.", 401);
    if (!gmailAllowedSenders(workspace).includes(session.email)) return failure(`${session.email} is not allowed to send from the ${seller ? "SME" : "Logistics"} workspace.`, 403);
    // SME: the Demo recipient box decides, blank means the demo receiver. Logistics: always the demo receiver.
    const to = seller && operation.email ? operation.email.toLowerCase() : gmailDemoRecipient();
    if (!to) return failure(seller ? "Enter a recipient email. No demo receiver is set on this server." : "No demo receiver is set, so Gmail sending is off.", 503);
    const token = await gmailAccessToken(config, session);
    if (!token) {
      await disconnectGmail(config);
      return failure("Your Gmail connection expired. Connect Gmail again before sending.", 401);
    }
    gmail = { config, sender: session.email, token, to };
  }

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
    if (incident?.status === "RESOLVED") return { error: "Reopen this case before changing or sending its draft.", status: 409 } as const;
    const draft = incident?.communications[0];
    const subject = order ? `Shipping update for ${order.orderNumber}` : `Delivery update for ${incident?.incidentNumber}`;
    const previous = communicationDetails(order?.communication ?? draft?.communication, subject);
    const message = operation.message;
    const context = order ? [order.bookingState, order.bookingReference, order.destination, order.sourceEvidence, order.business, order.trackingEvents[0]?.eventKey]
      : [incident?.category, incident?.trackingId, incident?.description, incident?.shipmentStatus, incident?.status];

    // Save. A ticked check keeps its original time while the destination is unchanged, so re-saving does not alter the approval.
    const sameDestination = previous.email === operation.email && previous.phone === operation.phone;
    const verifiedAt = operation.verified ? sameDestination && previous.verifiedAt ? previous.verifiedAt : new Date().toISOString() : null;
    let details: Communication = { email: operation.email, phone: operation.phone, subject: operation.subject, verifiedAt,
      approvedFingerprint: null, lastOpened: null, gmailSend: previous.gmailSend ?? null };
    // Approve the exact saved content.
    details.approvedFingerprint = hash([message, details.subject, details.email, details.phone, details.verifiedAt, context]);

    let type = "APPROVE_COMMUNICATION";
    let detail = "Saved and approved the customer message.";
    let reply: Record<string, unknown> = {};
    let submission: { key: string; draftId: string | null } | null = null;

    if (operation.operation === "OPEN_WHATSAPP") {
      const url = composeAdapters.WHATSAPP.compose({ ...details, message });
      if (!url) return { error: "Check the WhatsApp number.", status: 409 } as const;
      details = { ...details, lastOpened: { channel: "WHATSAPP", at: new Date().toISOString() } };
      type = "OPEN_COMMUNICATION";
      detail = "Saved, approved and opened in WhatsApp. Sending is not confirmed.";
      reply = { url };
    }
    if (operation.operation === "SEND_GMAIL" && gmail) {
      const key = hash([gmail.to, details.subject, message]);
      const last = previous.gmailSend?.fingerprint === key ? previous.gmailSend : null;
      if (last?.state === "PENDING" && Date.now() - Date.parse(last.at) < pendingWindowMs) return { error: "This email is being sent right now.", status: 409 } as const;
      // The same email again: ask the user first instead of sending a duplicate.
      if (last && last.state !== "FAILED" && !operation.resend) {
        return { error: "This exact email was already sent.", status: 409, extra: { code: "ALREADY_SENT", sentAt: last.at, to: last.to, confirmed: last.state === "API_ACCEPTED" } } as const;
      }
      details = { ...details, gmailSend: { fingerprint: key, approval: details.approvedFingerprint, state: "PENDING", sender: gmail.sender, to: gmail.to, messageId: null, at: new Date().toISOString() } };
      submission = { key, draftId: draft?.id ?? null };
      detail = `Saved and approved the customer message for sending to ${gmail.to}.`;
    }

    if (order) {
      // Only one request can claim the draft: the update matches only if nobody changed it since it was read.
      const claimed = await tx.smeOrder.updateMany({ where: { id, updatedAt: order.updatedAt }, data: { communication: details, customerDraft: message } });
      if (!claimed.count) return { error: "This draft changed in another tab. Try again.", status: 409 } as const;
      await tx.smeAction.create({ data: { orderId: id, action: type, detail, actor, approved: true, outcome: type === "OPEN_COMMUNICATION" ? "OPENED_EXTERNALLY" : "SUCCESS" } });
    } else {
      const fields = { communication: details, message, approvalState: "APPROVED", ...(submission ? { deliveryState: "API_SUBMISSION_PENDING" } : {}) };
      if (draft) {
        const claimed = await tx.customerCommunicationDraft.updateMany({ where: { id: draft.id, updatedAt: draft.updatedAt }, data: fields });
        if (!claimed.count) return { error: "This draft changed in another tab. Try again.", status: 409 } as const;
      } else {
        const created = await tx.customerCommunicationDraft.create({ data: { ...fields, incidentId: id, recipient: details.email || details.phone || "Unverified", channel: "EMAIL" } });
        if (submission) submission = { ...submission, draftId: created.id };
      }
      // Recorded as a saved message so the recovery plan asks for its customer-update step to be reviewed again.
      await tx.incidentAction.create({ data: { incidentId: id, actionType: "SAVE_COMMUNICATION", details: detail, approvalState: "APPROVED" } });
    }
    await tx.approvalRecord.create({ data: { entityType, entityId: id, action: "APPROVE_COMMUNICATION", approvedBy: actor, state: "APPROVED" } });
    await tx.auditEvent.create({ data: { action: type, demoRole: workspace, entityType, entityId: id,
      outcome: type === "OPEN_COMMUNICATION" ? "OPENED_EXTERNALLY" : submission ? "APPROVED_SENDING" : "APPROVED_NOT_SENT", newState: detail } });
    return { details, message, reply, submission } as const;
  }).catch((error: unknown) => {
    console.error("LogiWise could not save the customer draft.", error instanceof Error ? error.message : "");
    return { error: "The draft could not be saved. Try again.", status: 409 } as const;
  });

  if (result.error !== undefined) return failure(result.error, result.status, "extra" in result && result.extra ? result.extra : {});
  const { details, message, reply, submission } = result;
  if (!submission || !gmail) return Response.json({ details, message, ...reply }, { headers: noStore });

  const { sender, to } = gmail;
  const delivery = await sendGmailMessage(gmail.token, sender, to, details.subject, message);
  const messageId = delivery.state === "API_ACCEPTED" ? delivery.messageId : null;
  const detail = delivery.state === "API_ACCEPTED" ? `Sent via Gmail from ${sender} to ${to}. Gmail message ID ${messageId}. Inbox delivery is not confirmed.`
    : delivery.state === "FAILED" ? `Gmail rejected the email from ${sender} to ${to}.`
      : `Gmail did not confirm the email from ${sender} to ${to}. Check Gmail Sent before trying again.`;
  let recorded: Communication = details;
  try {
    await db.$transaction(async (tx) => {
      const current = seller ? (await tx.smeOrder.findUnique({ where: { id }, select: { communication: true } }))?.communication
        : submission.draftId ? (await tx.customerCommunicationDraft.findUnique({ where: { id: submission.draftId }, select: { communication: true } }))?.communication : null;
      const latest = communicationDetails(current, details.subject);
      const reservation = latest.gmailSend;
      if (reservation && reservation.fingerprint === submission.key) {
        const next: Communication = { ...latest, gmailSend: { ...reservation, state: delivery.state, messageId, at: new Date().toISOString() } };
        if (seller) await tx.smeOrder.update({ where: { id }, data: { communication: next } });
        else if (submission.draftId) await tx.customerCommunicationDraft.update({ where: { id: submission.draftId }, data: { communication: next, deliveryState: delivery.state } });
        recorded = next;
      }
      await tx.auditEvent.create({ data: { action: "SEND_GMAIL", demoRole: workspace, entityType, entityId: id, outcome: delivery.state, newState: detail } });
      if (seller) await tx.smeAction.create({ data: { orderId: id, action: "SEND_GMAIL", detail, actor: `Gmail: ${sender}`, approved: true, outcome: delivery.state } });
      else await tx.incidentAction.create({ data: { incidentId: id, actionType: "SEND_GMAIL", details: detail, approvalState: delivery.state } });
    });
  } catch {
    console.error("LogiWise could not record the Gmail send result.");
    return failure("LogiWise could not record the send. Check Gmail Sent before taking further action.", 502, { details, message });
  }
  if (delivery.state === "API_ACCEPTED") return Response.json({ state: delivery.state, to, details: recorded, message }, { headers: noStore });
  if (delivery.reconnect) await disconnectGmail(gmail.config);
  return failure(delivery.reconnect ? "Your Gmail connection expired. Connect Gmail again before trying again." : detail, delivery.reconnect ? 401 : 502, { details: recorded, message });
}

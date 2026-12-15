import { createHash } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { communicationAction, communicationDetails, composeAdapters, type Communication } from "@/lib/customer-communication";
import { disconnectGmail, getGmailSession, gmailAccessToken, gmailAllowedSenders, gmailConfig, gmailDemoRecipient, gmailSameOrigin, gmailWorkspace, sendGmailMessage } from "@/lib/gmail-connection";

const target = z.object({ workspace: gmailWorkspace, id: z.string().min(1).max(128) });
const noStore = { "Cache-Control": "no-store" };
const failure = (error: string, status: number) => Response.json({ error }, { status, headers: noStore });

export async function POST(request: Request) {
  const input = await request.json().catch(() => null);
  const scope = target.safeParse(input);
  const parsed = communicationAction.safeParse(input);
  if (!scope.success || !parsed.success) return Response.json({ error: "Provide a valid draft, subject and internationally formatted recipient details." }, { status: 400 });
  const { workspace, id } = scope.data;
  const operation = parsed.data;
  const seller = workspace === "SME";
  const entityType = seller ? "SME_ORDER" : "INCIDENT";
  const sending = operation.operation === "SEND_GMAIL";

  // Gmail sending is the only step that needs a sign-in. Every other draft step works without one.
  let gmail: { config: NonNullable<ReturnType<typeof gmailConfig>>; sender: string; token: string; to: string } | null = null;
  if (sending) {
    const config = gmailConfig();
    if (!config || !gmailSameOrigin(request, config)) return failure("Gmail sending must start in LogiWise.", 403);
    const session = await getGmailSession(config);
    if (!session) return failure("Sign in with Gmail (top right) before sending.", 401);
    if (!gmailAllowedSenders(workspace).includes(session.email)) return failure(`${session.email} is not allowed to send from the ${seller ? "SME" : "Logistics"} workspace.`, 403);
    const to = gmailDemoRecipient();
    if (!to) return failure("No demo receiver is set, so Gmail sending is off. Set GOOGLE_GMAIL_DEMO_RECIPIENT.", 503);
    const token = await gmailAccessToken(config, session);
    if (!token) {
      await disconnectGmail(config);
      return failure("Your Gmail sign-in expired. Sign in again before sending.", 401);
    }
    gmail = { config, sender: session.email, token, to };
  }

  const actor = seller ? "HappyMart Store demo seller" : "SwiftTrack Logistics demo operator";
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
    if (operation.operation === "SEND_GMAIL" && gmail) {
      const expected = fingerprint();
      if (incident?.status === "RESOLVED" || !details.verifiedAt || details.approvedFingerprint !== expected || operation.fingerprint !== expected) {
        return { error: "Approve the unchanged draft before sending it with Gmail.", status: 409 } as const;
      }
      // Duplicate guard: the send status is kept with the approved draft, so the same approval is sent once.
      const previous = details.gmailSend?.fingerprint === expected ? details.gmailSend : null;
      if (previous?.state === "API_ACCEPTED") return { alreadySent: true, details } as const;
      if (previous && previous.state !== "FAILED") {
        return { error: "Gmail may already have this email. Check Gmail Sent. To send again, save and reapprove the draft.", status: 409 } as const;
      }
      const reserved: Communication = { ...details, gmailSend: { fingerprint: expected, state: "PENDING", sender: gmail.sender, to: gmail.to, messageId: null, at: new Date().toISOString() } };
      // Only one request can claim the draft: the update matches only if nobody changed it since it was read.
      const claimed = order ? await tx.smeOrder.updateMany({ where: { id, updatedAt: order.updatedAt }, data: { communication: reserved } })
        : draft ? await tx.customerCommunicationDraft.updateMany({ where: { id: draft.id, updatedAt: draft.updatedAt }, data: { communication: reserved, deliveryState: "API_SUBMISSION_PENDING" } })
          : { count: 0 };
      if (!claimed.count) return { error: "This draft changed or is already being sent. Refresh it and try again.", status: 409 } as const;
      return { submission: { fingerprint: expected, subject: details.subject, message, draftId: draft?.id ?? null } } as const;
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
      : operation.operation === "APPROVE" ? "Verified recipient and reviewed message approved." : "Saved local draft and recipient evidence.";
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
  }).catch((error: unknown) => {
    if (!sending) throw error;
    console.error("LogiWise could not reserve the Gmail draft.");
    return { error: "The Gmail send could not be started. Refresh the draft and check its current status.", status: 409 } as const;
  });

  if (result.error) return failure(result.error, result.status);
  if (result.alreadySent) return Response.json({ state: "API_ACCEPTED", details: result.details }, { headers: noStore });
  if (result.submission && gmail) {
    const { fingerprint, subject, message, draftId } = result.submission;
    const { sender, to } = gmail;
    const delivery = await sendGmailMessage(gmail.token, sender, to, subject, message);
    const messageId = delivery.state === "API_ACCEPTED" ? delivery.messageId : null;
    const detail = delivery.state === "API_ACCEPTED" ? `Sent via Gmail from ${sender} to the demo receiver ${to}. Gmail message ID ${messageId}. Inbox delivery is not confirmed.`
      : delivery.state === "FAILED" ? `Gmail rejected the email from ${sender} to ${to}.`
        : `Gmail did not confirm the email from ${sender} to ${to}. Check Gmail Sent before trying again.`;
    let recorded: Communication | null = null;
    try {
      await db.$transaction(async (tx) => {
        const current = seller ? (await tx.smeOrder.findUnique({ where: { id }, select: { communication: true } }))?.communication
          : draftId ? (await tx.customerCommunicationDraft.findUnique({ where: { id: draftId }, select: { communication: true } }))?.communication : null;
        const latest = communicationDetails(current, subject);
        const reservation = latest.gmailSend;
        if (reservation && reservation.fingerprint === fingerprint) {
          const next: Communication = { ...latest, gmailSend: { ...reservation, state: delivery.state, messageId, at: new Date().toISOString() } };
          if (seller) await tx.smeOrder.update({ where: { id }, data: { communication: next } });
          else if (draftId) await tx.customerCommunicationDraft.update({ where: { id: draftId }, data: { communication: next, deliveryState: delivery.state } });
          recorded = next;
        }
        await tx.auditEvent.create({ data: { action: "SEND_GMAIL", demoRole: workspace, entityType, entityId: id, outcome: delivery.state, newState: detail } });
        if (seller) await tx.smeAction.create({ data: { orderId: id, action: "SEND_GMAIL", detail, actor: `Gmail: ${sender}`, approved: true, outcome: delivery.state } });
        else await tx.incidentAction.create({ data: { incidentId: id, actionType: "SEND_GMAIL", details: detail, approvalState: delivery.state } });
      });
    } catch {
      console.error("LogiWise could not record the Gmail send result.");
      return failure("LogiWise could not record the send. Check Gmail Sent before taking further action.", 502);
    }
    if (delivery.state === "API_ACCEPTED") return Response.json({ state: delivery.state, details: recorded }, { headers: noStore });
    if (delivery.reconnect) await disconnectGmail(gmail.config);
    return failure(delivery.reconnect ? "Your Gmail sign-in expired. Sign in again before trying again." : detail, delivery.reconnect ? 401 : 502);
  }
  return Response.json(result, { headers: noStore });
}

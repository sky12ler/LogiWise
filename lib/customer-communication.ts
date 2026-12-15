import { z } from "zod";

export const channelId = z.enum(["WHATSAPP", "GMAIL"]);
const email = z.email().max(254);
const phone = z.string().trim().transform((value) => value.replace(/[\s()-]/g, ""))
  .pipe(z.string().regex(/^\+[1-9]\d{7,14}$/, "Use an international number beginning with + and its country code."));
export const savedCommunication = z.object({
  email: email.nullable(), phone: phone.nullable(), subject: z.string().trim().min(1).max(140),
  verifiedAt: z.iso.datetime().nullable(), approvedFingerprint: z.string().nullable(),
  // The last Gmail send of an approved draft. It stops the same approval being sent twice.
  gmailSend: z.object({ fingerprint: z.string(), state: z.enum(["PENDING", "API_ACCEPTED", "FAILED", "UNKNOWN"]),
    sender: email, to: email, messageId: z.string().nullable(), at: z.iso.datetime() }).nullable().optional(),
  lastOpened: z.object({ channel: channelId, at: z.iso.datetime() }).nullable(),
});
export type Communication = z.infer<typeof savedCommunication>;
export type Channel = z.infer<typeof channelId>;

export function communicationDetails(value: unknown, subject: string): Communication {
  const parsed = savedCommunication.safeParse(value);
  return parsed.success ? parsed.data : { email: null, phone: null, subject, verifiedAt: null, approvedFingerprint: null, lastOpened: null };
}

export const communicationAction = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("SAVE"), subject: savedCommunication.shape.subject,
    email: z.preprocess((value) => value === "" ? null : value, email.nullable()),
    phone: z.preprocess((value) => value === "" ? null : value, phone.nullable()),
    message: z.string().trim().min(1).max(4000), verified: z.boolean() }),
  z.object({ operation: z.literal("APPROVE"), approved: z.literal(true) }),
  z.object({ operation: z.literal("AUTHORISE_OPEN"), channel: channelId }),
  z.object({ operation: z.literal("OPENED"), channel: channelId, fingerprint: z.string().length(64) }),
  z.object({ operation: z.literal("SEND_GMAIL"), fingerprint: z.string().regex(/^[a-f0-9]{64}$/) }),
]);

type ComposeInput = { subject: string; message: string; email: string | null; phone: string | null };
export interface CommunicationAdapter {
  compose(input: ComposeInput): string | null;
}

export const composeAdapters: Record<Channel, CommunicationAdapter> = {
  WHATSAPP: {
    compose({ phone, message }) {
      const verified = savedCommunication.shape.phone.safeParse(phone);
      return verified.success && verified.data ? `https://wa.me/${verified.data.slice(1)}?text=${encodeURIComponent(message)}` : null;
    },
  },
  GMAIL: {
    compose({ email: recipient, subject, message }) {
      if (!email.safeParse(recipient).success || !recipient) return null;
      const url = new URL("https://mail.google.com/mail/");
      url.search = new URLSearchParams({ view: "cm", fs: "1", to: recipient, su: subject, body: message }).toString();
      return url.toString();
    },
  },
};

export type DeliveryState = "DRAFT" | "AWAITING_APPROVAL" | "APPROVED" | "OPENED_EXTERNALLY" | "API_SUBMISSION_PENDING" | "API_ACCEPTED" | "SENT" | "DELIVERED" | "FAILED";

export interface AuthorisedDeliveryAdapter {
  submit(approvedMessage: ComposeInput, idempotencyKey: string): Promise<{ state: "API_ACCEPTED" | "SENT" | "DELIVERED" | "FAILED"; providerReference?: string }>;
}

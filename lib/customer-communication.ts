import { z } from "zod";

export const channelId = z.enum(["WHATSAPP", "GMAIL"]);
const email = z.email().max(254);
const phone = z.string().trim().transform((value) => value.replace(/[\s()-]/g, ""))
  .pipe(z.string().regex(/^\+[1-9]\d{7,14}$/, "Use an international number beginning with + and its country code."));
export const savedCommunication = z.object({
  email: email.nullable(), phone: phone.nullable(), subject: z.string().trim().min(1).max(140),
  verifiedAt: z.iso.datetime().nullable(), approvedFingerprint: z.string().nullable(),
  // The last Gmail send. fingerprint identifies the exact email (receiver, subject, message) so an identical resend asks first;
  // approval is the approved draft it came from. An unreadable value is dropped rather than discarding the whole draft.
  gmailSend: z.object({ fingerprint: z.string(), approval: z.string().nullable().optional(), state: z.enum(["PENDING", "API_ACCEPTED", "FAILED", "UNKNOWN"]),
    sender: email, to: email, messageId: z.string().nullable(), at: z.iso.datetime() }).nullable().optional().catch(null),
  lastOpened: z.object({ channel: channelId, at: z.iso.datetime() }).nullable(),
});
export type Communication = z.infer<typeof savedCommunication>;
export type Channel = z.infer<typeof channelId>;

export function communicationDetails(value: unknown, subject: string): Communication {
  const parsed = savedCommunication.safeParse(value);
  return parsed.success ? parsed.data : { email: null, phone: null, subject, verifiedAt: null, approvedFingerprint: null, lastOpened: null };
}

const blank = (value: unknown) => typeof value === "string" && !value.trim() ? null : value;
/** Every draft button sends the whole draft, so one click saves, approves and (for send or WhatsApp) acts. */
const draftFields = {
  subject: z.string({ error: "Add a subject." }).trim().min(1, "Add a subject.").max(140, "Keep the subject under 140 characters."),
  email: z.preprocess(blank, z.email("Enter a valid email address.").max(254).nullable()),
  phone: z.preprocess(blank, phone.nullable()),
  message: z.string({ error: "Write or generate a message first." }).trim().min(1, "Write or generate a message first.").max(4000, "Keep the message under 4,000 characters."),
  verified: z.boolean(),
};
export const communicationAction = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("SAVE_APPROVE"), ...draftFields }),
  z.object({ operation: z.literal("SEND_GMAIL"), ...draftFields, resend: z.boolean().optional() }),
  z.object({ operation: z.literal("OPEN_WHATSAPP"), ...draftFields }),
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

type LoggedAction = { action: string; outcome?: string | null; createdAt: string | Date };
const at = (value: string | Date) => new Date(value).getTime();

/**
 * The SME "Tell the customer" step since the latest booking. It is done only when the seller clicked Done
 * (CUSTOMER_TOLD); a send is reported but never finishes the step on its own.
 */
export function customerUpdateState<T extends LoggedAction>(actions: T[]) {
  const booked = Math.max(0, ...actions.filter(({ action }) => action === "BOOK").map(({ createdAt }) => at(createdAt)));
  const since = actions.filter(({ createdAt }) => at(createdAt) >= booked).sort((a, b) => at(b.createdAt) - at(a.createdAt));
  return {
    done: since.some(({ action }) => action === "CUSTOMER_TOLD"),
    lastSent: since.find(({ action, outcome }) => action === "SEND_GMAIL" && outcome === "API_ACCEPTED" || action === "OPEN_COMMUNICATION"),
  };
}

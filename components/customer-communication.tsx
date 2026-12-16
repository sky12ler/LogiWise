"use client";

import { LoaderCircle, Mail, MessageCircle, Phone, Sparkles, CheckCircle2, CircleCheckBig, Copy } from "lucide-react";
import { createContext, useContext, useState, type ReactNode } from "react";
import { communicationDetails, type Communication } from "@/lib/customer-communication";
import type { DraftNotice } from "@/lib/customer-email-draft";
import { markGmailSignedOut, requestGmailSignIn, useGmailStatus } from "./gmail-sign-in";
import { Badge, Button } from "./ui";

type DraftFields = { subject: string; email: string; phone: string; message: string; verified: boolean };
type Running = "generate" | "approve" | "send" | "whatsapp" | "copy" | "done";
/** SME booked orders: the Done button that finishes the "Tell the customer" step. */
export type FinishStep = { done: boolean; sent: boolean; run: (sent: boolean) => Promise<boolean>; close: () => void };
type Reply = { ok: boolean; status: number; body: Record<string, unknown> | null };

function toFields(details: Communication, message: string): DraftFields {
  return { subject: details.subject, email: details.email || "", phone: details.phone || "", message, verified: Boolean(details.verifiedAt) };
}

const DraftCache = createContext<Map<string, DraftFields> | null>(null);

export function DraftWorkspace({ children }: { children: ReactNode }) {
  const [drafts] = useState(() => new Map<string, DraftFields>());
  return <DraftCache.Provider value={drafts}>{children}</DraftCache.Provider>;
}

/** "AI draft: check before sending" or "Standard template used", with the reason the AI draft was not used. */
export function DraftSourceNote({ draft }: { draft: DraftNotice }) {
  const reason = draft.reason === "REJECTED" ? `The AI draft failed a safety check: ${draft.detail?.[0] ?? ""}`
    : draft.reason === "AI_OFF" ? "Live AI is off." : draft.reason === "RATE_LIMITED" ? draft.detail?.[0]
      : draft.reason === "TIMEOUT" ? "The AI draft took too long." : draft.reason ? "The AI draft was unavailable." : "";
  return <div role="status" className={`rounded-lg border p-2 text-sm ${draft.source === "AI" ? "border-amber-300 bg-amber-50 text-amber-900" : "border-slate-200 bg-slate-50 text-slate-700"}`}>
    <b>{draft.notice}</b>{reason ? <span className="block text-xs">{reason}</span> : null}
  </div>;
}

const time = (value: string) => new Date(value).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/**
 * Three actions, never greyed out: Generate reply, Save & approve, and Send email (which saves, approves and sends in one
 * click). Each is one request; the page reloads its lists in the background without locking the panel.
 */
export function CustomerCommunicationPanel({ workspace, id, initialDetails, initialMessage, subject, busy, readonly, generate, onChanged, finish }: {
  workspace: "SME" | "LOGISTICS"; id: string; initialDetails: unknown; initialMessage: string; subject: string;
  busy: boolean; readonly?: boolean; generate: (clarification?: boolean) => Promise<{ details: unknown; message: string; draft?: DraftNotice } | undefined>; onChanged?: () => Promise<unknown>;
  finish?: FinishStep;
}) {
  const cache = useContext(DraftCache);
  const cacheKey = `${workspace}:${id}`;
  const seller = workspace === "SME";
  const incoming = communicationDetails(initialDetails, subject);
  const incomingKey = JSON.stringify([incoming, initialMessage]);
  const [source, setSource] = useState(incomingKey);
  const [details, setDetails] = useState(incoming);
  const [saved, setSaved] = useState(initialMessage);
  const [fields, setFields] = useState(() => cache?.get(cacheKey) ?? toFields(incoming, initialMessage));
  const [status, setStatus] = useState<{ error?: string; message?: string }>({});
  const [running, setRunning] = useState<Running | null>(null);
  // Where the last generated reply came from: an AI draft to check, or the standard template.
  const [draftSource, setDraftSource] = useState<DraftNotice | null>(null);
  const gmail = useGmailStatus();
  const dirty = JSON.stringify(fields) !== JSON.stringify(toFields(details, saved));
  if (source !== incomingKey) {
    setSource(incomingKey);
    setDetails(incoming);
    setSaved(initialMessage);
    if (!dirty) setFields(toFields(incoming, initialMessage));
  }
  const demo = gmail?.demoRecipient ?? null;
  // SME: a filled-in Demo recipient receives the email, blank means the demo receiver. Logistics: always the demo receiver.
  const sendTo = seller ? fields.email.trim() || demo : demo;
  const lastSend = details.gmailSend?.state === "API_ACCEPTED" ? details.gmailSend : null;
  const sentNow = Boolean(lastSend && lastSend.approval && lastSend.approval === details.approvedFingerprint && !dirty);

  const patch = (name: keyof DraftFields, value: string | boolean) => {
    // The destination check is about the WhatsApp number, so only a new number clears it.
    const next = { ...fields, [name]: value, ...(name === "phone" ? { verified: false } : {}) };
    if (JSON.stringify(next) === JSON.stringify(toFields(details, saved))) cache?.delete(cacheKey);
    else cache?.set(cacheKey, next);
    setFields(next);
  };
  const missing = () => !fields.message.trim() ? "Write or generate a message first." : !fields.subject.trim() ? "Add a subject." : null;
  /** Runs one action. A second click while it runs is ignored instead of greying the buttons out. */
  const start = (kind: Running, task: () => Promise<void>) => {
    if (running) return;
    if (busy) { setStatus({ error: "LogiWise is finishing another action. Try again in a moment." }); return; }
    setStatus({}); setRunning(kind);
    void task().catch((error: unknown) => setStatus({ error: error instanceof Error ? error.message : "The request failed. Try again." }))
      .finally(() => setRunning(null));
  };
  async function post(action: Record<string, unknown>): Promise<Reply> {
    const response = await fetch("/api/communications", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ workspace, id, subject: fields.subject, email: fields.email, phone: fields.phone, message: fields.message, verified: fields.verified, ...action }) });
    return { ok: response.ok, status: response.status, body: await response.json().catch(() => null) };
  }
  const apply = (body: Record<string, unknown> | null) => {
    if (!body?.details || typeof body.message !== "string") return;
    const next = communicationDetails(body.details, subject);
    cache?.delete(cacheKey);
    setDetails(next); setSaved(body.message); setFields(toFields(next, body.message));
    void onChanged?.(); // Background reload: the panel does not wait for it.
  };
  const fail = (reply: Reply): never => { throw new Error(String(reply.body?.error || "The request failed. Try again.")); };

  const generateReply = () => {
    if (dirty && !window.confirm("Replace your unsaved changes with a newly generated reply?")) return;
    start("generate", async () => {
      const current = await generate();
      if (!current) return;
      const generated = communicationDetails(current.details, subject);
      cache?.delete(cacheKey);
      // Keep any recipient details typed but not saved yet.
      setFields({ ...toFields(generated, current.message), email: fields.email, phone: fields.phone, verified: fields.verified });
      setSaved(current.message);
      setDetails(generated);
      setDraftSource(current.draft ?? null);
      setStatus({ message: "Reply generated. Edit it if needed, then save & approve or send." });
    });
  };
  const saveApprove = () => {
    const problem = missing();
    if (problem) { setStatus({ error: problem }); return; }
    start("approve", async () => {
      const reply = await post({ operation: "SAVE_APPROVE" });
      if (!reply.ok) fail(reply);
      apply(reply.body);
      setStatus({ message: "Saved and approved." });
    });
  };
  const send = () => {
    const problem = missing();
    if (problem) { setStatus({ error: problem }); return; }
    if (!gmail?.available) { setStatus({ error: "Gmail sending is not set up on this server." }); return; }
    if (!sendTo) { setStatus({ error: "Enter a recipient email." }); return; }
    if (!gmail.account) {
      // Save first so nothing typed is lost while signing in, then open the sign-in pop-up.
      start("send", async () => {
        const reply = await post({ operation: "SAVE_APPROVE" });
        if (!reply.ok) fail(reply);
        apply(reply.body);
        requestGmailSignIn();
        setStatus({ message: "Draft saved. Sign in with Gmail, then click Send email again." });
      });
      return;
    }
    if (!window.confirm(`Send “${fields.subject}” from ${gmail.account} to ${sendTo}?`)) return;
    start("send", async () => {
      let reply = await post({ operation: "SEND_GMAIL" });
      if (reply.status === 409 && reply.body?.code === "ALREADY_SENT") {
        const when = typeof reply.body.sentAt === "string" ? ` at ${time(reply.body.sentAt)}` : "";
        const question = reply.body.confirmed ? `This exact email was already sent to ${reply.body.to}${when}. Send it again?`
          : `Gmail did not confirm an earlier send of this exact email${when}. Check Gmail Sent first. Send it again anyway?`;
        if (!window.confirm(question)) { setStatus({ message: "Not sent again." }); return; }
        reply = await post({ operation: "SEND_GMAIL", resend: true });
      }
      if (reply.status === 401) { markGmailSignedOut(); requestGmailSignIn(); }
      if (reply.body?.details) apply(reply.body);
      if (!reply.ok) fail(reply);
      setStatus({ message: `Sent to ${reply.body?.to ?? sendTo}. If it is not in the inbox, check the spam folder.` });
    });
  };
  const openWhatsApp = () => {
    const problem = missing() || (!fields.phone.trim() ? "Add a WhatsApp number first." : !fields.verified ? "Tick “I checked the destination” before opening WhatsApp." : null);
    if (problem) { setStatus({ error: problem }); return; }
    if (running || busy) return;
    // Open the tab during the click so the browser does not block it, then point it at WhatsApp.
    const popup = window.open("about:blank", "_blank");
    if (!popup) { setStatus({ error: "Allow pop-ups for LogiWise to open WhatsApp." }); return; }
    popup.opener = null;
    start("whatsapp", async () => {
      const reply = await post({ operation: "OPEN_WHATSAPP" });
      if (!reply.ok || typeof reply.body?.url !== "string") { popup.close(); fail(reply); }
      popup.location.replace(String(reply.body?.url));
      apply(reply.body);
      setStatus({ message: "Saved, approved and opened in WhatsApp. Sending is not confirmed." });
    });
  };
  const copy = () => start("copy", async () => {
    if (!fields.message.trim()) throw new Error("There is no message to copy.");
    await navigator.clipboard.writeText(fields.message);
    setStatus({ message: "Message copied." });
  });
  const markDone = () => {
    if (!finish || running) return;
    if (finish.done) { finish.close(); return; }
    const sent = finish.sent || Boolean(lastSend) || Boolean(details.lastOpened);
    if (!sent && !window.confirm("Nothing has been sent to the customer yet. Mark this step done anyway (for example, you told them by phone)?")) return;
    start("done", async () => {
      if (await finish.run(sent)) setStatus({ message: "Step done." });
    });
  };
  const label = (kind: Running, idle: string, active: string) => running === kind
    ? <><LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />{active}</> : idle;

  return <section className="space-y-3 rounded-xl border border-slate-200 bg-surface p-4" aria-label="Customer communication" aria-busy={Boolean(running)}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 data-tour={seller ? "seller-communication" : "logistics-communication"} className="font-black">Customer Response Draft</h4>
      <Badge tone={sentNow || details.approvedFingerprint && !dirty ? "green" : "slate"}>
        {sentNow ? "Sent via Gmail" : details.approvedFingerprint && !dirty ? "Approved" : dirty ? "Unsaved changes" : "Draft"}
      </Badge>
    </div>
    {draftSource && <DraftSourceNote draft={draftSource} />}
    <label className="block"><span className="label">Subject</span><input className="field" maxLength={140} value={fields.subject} readOnly={readonly} onChange={(event) => patch("subject", event.target.value)} /></label>
    <label className="block"><span className="label">Message</span><textarea className="field min-h-40" value={fields.message} maxLength={4000} readOnly={readonly} onChange={(event) => patch("message", event.target.value)} /></label>
    <div className="grid gap-2 sm:grid-cols-2">
      <label><span className="label">{seller ? "Demo recipient" : "Verified email"}</span>
        <input className="field" type="email" placeholder={seller ? demo || "Recipient email" : "Recipient email"} value={fields.email} readOnly={readonly} onChange={(event) => patch("email", event.target.value)} />
        {!readonly && <span className="mt-1 block text-xs text-slate-600">{seller
          ? demo ? <>Leave blank to send to <strong>{demo}</strong>. A filled-in address receives the email.</> : "Send email goes to this address."
          : demo ? <>Demo: Send email always goes to <strong>{demo}</strong>.</> : "Recorded with the draft."}</span>}
      </label>
      <label><span className="label">Verified WhatsApp number</span><input className="field" type="tel" placeholder="+60…" value={fields.phone} readOnly={readonly} onChange={(event) => patch("phone", event.target.value)} /></label>
    </div>
    {!readonly && <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={fields.verified} onChange={(event) => patch("verified", event.target.checked)} />
      I checked the destination against the customer’s recorded contact details.</label>}
    <div className="flex flex-wrap gap-2">
      {!readonly && <Button variant="secondary" onClick={generateReply}>{label("generate", "", "Generating…") || <><Sparkles aria-hidden="true" size={17} /> Generate reply</>}</Button>}
      <Button variant="secondary" onClick={copy}><Copy aria-hidden="true" size={17} /> Copy message</Button>
      {!readonly && <>
        <Button variant="secondary" onClick={saveApprove}>{label("approve", "", "Saving…") || <><CheckCircle2 aria-hidden="true" size={17} /> Save &amp; approve</>}</Button>
        <Button variant="secondary" onClick={openWhatsApp}>{label("whatsapp", "", "Opening…") ||
          <><span aria-hidden="true" className="relative inline-flex text-emerald-700"><MessageCircle size={19} /><Phone size={9} className="absolute left-[5px] top-[4px]" /></span> Open in WhatsApp</>}</Button>
        <Button onClick={send}>{label("send", "", "Sending…") || <><Mail aria-hidden="true" size={18} /> Send email</>}</Button>
      </>}
    </div>
    {finish && !readonly && <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3">
      <Button variant={finish.done ? "secondary" : "primary"} onClick={markDone}>{label("done", "", "Saving…") || <><CircleCheckBig aria-hidden="true" size={18} /> {finish.done ? "Done ✓" : "Done"}</>}</Button>
      <span className="text-xs text-slate-600">{finish.done ? "This step is done. Click to close." : "Click Done when the customer has been told. This finishes the “Tell the customer” step."}</span>
    </div>}
    {!readonly && <p className="text-xs text-slate-600">{gmail?.available
      ? gmail.account ? <>Send email saves, approves and sends from <strong>{gmail.account}</strong> in one click.</> : "Send email asks you to sign in with Gmail first."
      : "Gmail sending is not set up on this server. Save & approve, Copy message and WhatsApp still work."}
      {lastSend ? ` Last sent to ${lastSend.to} on ${time(lastSend.at)}.` : ""}</p>}
    {readonly && <p className="text-xs text-slate-600">This case is resolved, so its draft is read-only.</p>}
    {status.error && <p role="alert" className="text-sm text-red-800">{status.error}</p>}
    {status.message && <p role="status" className="text-sm">{status.message}</p>}
  </section>;
}

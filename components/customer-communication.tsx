"use client";

import { Mail, MessageCircle, Phone } from "lucide-react";
import { createContext, useContext, useState, type ReactNode } from "react";
import { communicationDetails, type Channel, type Communication } from "@/lib/customer-communication";
import { Badge, Button } from "./ui";

type DraftFields = { subject: string; email: string; phone: string; message: string; verified: boolean };

function toFields(details: Communication, message: string): DraftFields {
  return { subject: details.subject, email: details.email || "", phone: details.phone || "", message, verified: Boolean(details.verifiedAt) };
}

const DraftCache = createContext<Map<string, DraftFields> | null>(null);

export function DraftWorkspace({ children }: { children: ReactNode }) {
  const [drafts] = useState(() => new Map<string, DraftFields>());
  return <DraftCache.Provider value={drafts}>{children}</DraftCache.Provider>;
}

export function CustomerCommunicationPanel({ workspace, id, initialDetails, initialMessage, subject, busy, readonly, generate, onChanged }: {
  workspace: "SME" | "LOGISTICS"; id: string; initialDetails: unknown; initialMessage: string; subject: string;
  busy: boolean; readonly?: boolean; generate: (clarification?: boolean) => Promise<{ details: unknown; message: string } | undefined>; onChanged?: () => Promise<unknown>;
}) {
  const cache = useContext(DraftCache);
  const cacheKey = `${workspace}:${id}`;
  const incoming = communicationDetails(initialDetails, subject);
  const incomingKey = JSON.stringify([incoming, initialMessage]);
  const [source, setSource] = useState(incomingKey);
  const [details, setDetails] = useState(incoming);
  const [saved, setSaved] = useState(initialMessage);
  const [fields, setFields] = useState(() => cache?.get(cacheKey) ?? toFields(incoming, initialMessage));
  const [status, setStatus] = useState<{ error?: string; message?: string }>({});
  const [working, setWorking] = useState(false);
  const dirty = JSON.stringify(fields) !== JSON.stringify(toFields(details, saved));
  if (source !== incomingKey) {
    setSource(incomingKey);
    setDetails(incoming);
    setSaved(initialMessage);
    if (!dirty) setFields(toFields(incoming, initialMessage));
  }
  const disabled = busy || working;
  const patch = (name: keyof DraftFields, value: string | boolean) => {
    const next = { ...fields, [name]: value, ...(["phone", "email"].includes(name) ? { verified: false } : {}) };
    if (JSON.stringify(next) === JSON.stringify(toFields(details, saved))) cache?.delete(cacheKey);
    else cache?.set(cacheKey, next);
    setFields(next);
  };
  const regenerate = async (clarification?: boolean) => {
    if (dirty && !window.confirm("Replace unsaved message changes with a generated draft?")) return;
    await perform(async () => {
      const current = await generate(clarification);
      if (!current) return;
      const generated = communicationDetails(current.details, subject);
      cache?.delete(cacheKey);
      setFields(toFields(generated, current.message));
      setSaved(current.message);
      setDetails(generated);
      setStatus({ message: "Draft generated and saved." });
    });
  };
  async function call<T>(action: Record<string, unknown>) {
    const response = await fetch("/api/communications", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ workspace, id, ...action }),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok || !body) throw new Error(body?.error || "The draft request could not be completed.");
    return body as T;
  }
  const perform = async (operation: () => Promise<void>) => {
    setStatus({}); setWorking(true);
    try { await operation(); }
    catch (error) { setStatus({ error: error instanceof Error ? error.message : "The draft request failed." }); }
    finally { setWorking(false); }
  };
  const persist = (action: Record<string, unknown>, message: string) => perform(async () => {
    const response = await call<{ details: Communication; message: string }>(action);
    cache?.delete(cacheKey);
    setDetails(response.details); setSaved(response.message); setFields(toFields(response.details, response.message));
    setStatus({ message });
    await onChanged?.();
  });
  function open(channel: Channel) {
    const popup = window.open("about:blank", "_blank");
    if (!popup) { setStatus({ error: "Allow pop-ups for LogiWise to open an external draft." }); return; }
    popup.opener = null;
    void perform(async () => {
      let navigated = false;
      try {
        const result = await call<{ url: string; fingerprint: string }>({ operation: "AUTHORISE_OPEN", channel });
        if (popup.closed) throw new Error("The compose tab was closed before it could open.");
        popup.location.replace(result.url);
        navigated = true;
        const opened = await call<{ details: Communication }>({ operation: "OPENED", channel, fingerprint: result.fingerprint });
        setDetails(opened.details);
        setStatus({ message: "Opened externally. Sending and delivery remain unverified." });
        await onChanged?.();
      } catch (error) {
        if (!navigated) popup.close();
        throw error;
      }
    });
  }
  return <section className="space-y-3 rounded-xl border border-slate-200 bg-surface p-4" aria-label="Customer communication">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 data-tour={workspace === "SME" ? "seller-communication" : "logistics-communication"} className="font-black">Customer Response Draft</h4>
      <Badge tone={details.approvedFingerprint && !dirty ? "green" : "slate"}>
        {details.lastOpened && !dirty ? "Opened externally" : details.approvedFingerprint && !dirty ? "Approved · unsent" : "Local draft · unsent"}
      </Badge>
    </div>
    {!readonly && <div className="flex flex-wrap gap-2"><Button variant="secondary" disabled={disabled} onClick={() => regenerate()}>Generate or refresh draft</Button>
      {workspace === "SME" && <Button variant="ghost" disabled={disabled} onClick={() => regenerate(true)}>Request customer clarification</Button>}</div>}
    <label className="block"><span className="label">Subject</span><input className="field" maxLength={140} value={fields.subject} readOnly={readonly} onChange={(event) => patch("subject", event.target.value)} /></label>
    <label className="block"><span className="label">Message</span><textarea className="field min-h-28" value={fields.message} maxLength={4000} readOnly={readonly} onChange={(event) => patch("message", event.target.value)} /></label>
    <div className="grid gap-2 sm:grid-cols-2">
      <label><span className="label">Verified email</span><input className="field" type="email" placeholder="Recipient email" value={fields.email} readOnly={readonly} onChange={(event) => patch("email", event.target.value)} /></label>
      <label><span className="label">Verified WhatsApp number</span><input className="field" type="tel" placeholder="+60…" value={fields.phone} readOnly={readonly} onChange={(event) => patch("phone", event.target.value)} /></label>
    </div>
    {!readonly && <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={fields.verified} onChange={(event) => patch("verified", event.target.checked)} />
      I checked the destination against the customer’s recorded contact details.</label>}
    <div className="flex flex-wrap gap-2">
      {!readonly && <><Button variant="secondary" disabled={disabled || !dirty || !fields.message.trim() || !fields.subject.trim()} onClick={() => persist({ operation: "SAVE", ...fields }, "Draft saved.")}>Save draft</Button>
        <Button disabled={disabled || dirty || !details.verifiedAt || !saved} onClick={() => {
          if (window.confirm("Approve this message and verified recipient for external compose?")) void persist({ operation: "APPROVE", approved: true }, "Draft approved. Sending remains unverified.");
        }}>{details.approvedFingerprint ? "Reapprove message" : "Approve message"}</Button></>}
      <Button variant="secondary" disabled={!fields.message.trim()} onClick={() => perform(async () => {
        await navigator.clipboard.writeText(fields.message);
        setStatus({ message: "Message copied." });
      })}>Copy message</Button>
      <Button variant="secondary" disabled={disabled || dirty || !details.approvedFingerprint || !details.phone} onClick={() => open("WHATSAPP")}>
        <span aria-hidden="true" className="relative inline-flex text-emerald-700"><MessageCircle size={19} /><Phone size={9} className="absolute left-[5px] top-[4px]" /></span> Open in WhatsApp
      </Button>
      <Button variant="secondary" disabled={disabled || dirty || !details.approvedFingerprint || !details.email} onClick={() => open("GMAIL")}>
        <Mail aria-hidden="true" size={18} className="text-red-600" /> Open in Gmail
      </Button>
    </div>
    <p className="text-xs text-slate-600">Compose requires an approved draft and a verified recipient for that channel.</p>
    {status.error && <p role="alert" className="text-sm text-red-800">{status.error}</p>}
    {status.message && <p role="status" className="text-sm">{status.message}</p>}
  </section>;
}

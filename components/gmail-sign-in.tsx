"use client";

import { Mail, X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "./ui";

/** Optional Gmail sign-in. LogiWise works without it; it only enables "Send email" on approved customer drafts. */
export type GmailStatus = { available: boolean; account: string | null; workspace: "SME" | "LOGISTICS" | null; expiresAt: string | null; demoRecipient: string | null };

let status: GmailStatus | null = null;
let request: Promise<void> | null = null;
const listeners = new Set<() => void>();
const publish = (next: GmailStatus | null) => { status = next; listeners.forEach((listener) => listener()); };
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export function refreshGmailStatus() {
  request ??= fetch("/api/gmail/connection", { cache: "no-store" })
    .then(async (response) => { if (response.ok) publish(await response.json() as GmailStatus); })
    .catch(() => { /* Sign-in stays hidden if the status cannot be loaded; the rest of LogiWise is unaffected. */ })
    .finally(() => { request = null; });
  return request;
}

const openRequests = new Set<() => void>();
/** Opens the header sign-in pop-up, for example when Send email is clicked while signed out. */
export function requestGmailSignIn() {
  openRequests.forEach((open) => open());
  return openRequests.size > 0;
}

export function markGmailSignedOut() {
  if (status) publish({ ...status, account: null, workspace: null, expiresAt: null });
}

export function useGmailStatus() {
  const current = useSyncExternalStore(subscribe, () => status, () => null);
  useEffect(() => { if (!status) void refreshGmailStatus(); }, []);
  return current;
}

const notices: Record<string, string> = {
  connected: "Gmail connected. You can now send approved customer drafts.",
  cancelled: "Connecting Gmail was cancelled. You can keep using LogiWise without it.",
  "account-unavailable": "This Google account is not allowed to send from LogiWise.",
  "permission-required": "Google did not grant the Gmail permission. Try connecting again.",
  "connection-failed": "LogiWise could not connect to Gmail. Try again.",
};

const choices = [
  { workspace: "SME" as const, label: "Connect as SME", note: "For online sellers. Send approved delivery updates to your shoppers from your Gmail." },
  { workspace: "LOGISTICS" as const, label: "Connect as Logistics", note: "For delivery teams. Send approved incident updates to customers from your Gmail." },
];

export function GmailSignIn() {
  const gmail = useGmailStatus();
  const [open, setOpen] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const url = new URL(window.location.href);
    const result = url.searchParams.get("gmail");
    if (!result) return;
    url.searchParams.delete("gmail");
    window.history.replaceState(window.history.state, "", url);
    // Reading the address after Google sends the user back is a one-off sync with the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (Object.hasOwn(notices, result)) setNotice(result);
  }, []);
  useEffect(() => {
    const open = () => setOpen(true);
    openRequests.add(open);
    return () => { openRequests.delete(open); };
  }, []);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);

  if (!gmail?.available) return null;
  const close = () => { setOpen(false); setError(""); };
  const signIn = async (workspace: "SME" | "LOGISTICS") => {
    setWorking(true); setError("");
    try {
      const response = await fetch("/api/gmail/connection", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspace, returnTo: `${window.location.pathname}${window.location.search}` }) });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.url) throw new Error(body?.error || "Could not start connecting Gmail.");
      window.location.assign(body.url);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Could not start connecting Gmail.");
      setWorking(false);
    }
  };
  const signOut = async () => {
    setWorking(true); setError("");
    try {
      const response = await fetch("/api/gmail/connection", { method: "DELETE" });
      if (!response.ok) throw new Error("Could not disconnect. Try again.");
      markGmailSignedOut();
      close();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Could not disconnect.");
    } finally {
      setWorking(false);
    }
  };
  const until = gmail.expiresAt ? new Date(gmail.expiresAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : null;

  return <>
    <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog"
      title={gmail.account ? `Gmail connected: ${gmail.account}` : "Connect Gmail to send approved customer drafts (optional)"}
      className="inline-flex min-h-11 max-w-[14rem] items-center gap-2 rounded-lg border border-slate-200 px-3 text-sm font-bold text-slate-700 hover:bg-slate-100 hover:text-navy-950">
      {gmail.account ? <><span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" /><span className="truncate">{gmail.account}</span></>
        : <><Mail aria-hidden="true" className="h-4 w-4 shrink-0" /><span className="hidden min-[450px]:inline">Connect Gmail</span></>}
    </button>
    <dialog ref={dialog} aria-labelledby="gmail-sign-in-title" className="guide-modal" onClose={close}
      onCancel={(event) => { event.preventDefault(); close(); }}>
      <div className="flex items-center justify-between gap-2">
        <h2 id="gmail-sign-in-title" className="text-xl font-black">{gmail.account ? "Gmail connected" : "Connect Gmail (optional)"}</h2>
        <button type="button" aria-label="Close" onClick={close} className="grid h-11 w-11 shrink-0 place-items-center rounded-lg hover:bg-blue-50"><X size={20} aria-hidden="true" /></button>
      </div>
      {gmail.account ? <div className="mt-2 space-y-4">
        <p className="text-sm text-slate-700">Connected as <strong>{gmail.account}</strong>{until ? ` until ${until}` : ""}. Approved customer drafts can be sent from this Gmail.</p>
        {gmail.demoRecipient && <p className="rounded-xl border border-orange-100 bg-orange-50 p-3 text-sm text-slate-700">Demo: every email goes to <strong>{gmail.demoRecipient}</strong>.</p>}
        <div className="flex flex-wrap gap-2"><Button variant="secondary" disabled={working} onClick={signOut}>Disconnect</Button><Button variant="ghost" onClick={close}>Close</Button></div>
      </div> : <div className="mt-2 space-y-4">
        <p className="text-sm text-slate-700">You don&apos;t need Gmail to use LogiWise. Connect it only to send approved customer drafts from your own Gmail. The connection lasts 8 hours. You can disconnect at any time.</p>
        {choices.map(({ workspace, label, note }) => <div key={workspace} className="rounded-xl border border-slate-200 p-3">
          <Button className="min-h-11" disabled={working} onClick={() => signIn(workspace)}><Mail aria-hidden="true" size={18} /> {label}</Button>
          <p className="mt-2 text-sm text-slate-600">{note}</p>
        </div>)}
        <Button variant="ghost" onClick={close}>Not now</Button>
      </div>}
      {error && <p role="alert" className="mt-3 text-sm text-red-800">{error}</p>}
    </dialog>
    {notice && <div className="fixed inset-x-4 bottom-5 z-50 mx-auto flex max-w-md items-center gap-3 rounded-xl border border-slate-200 bg-surface p-4 shadow-lg">
      <p role={notice === "connected" ? "status" : "alert"} className="text-sm">{notices[notice]}</p>
      <Button variant="ghost" onClick={() => setNotice(null)}>Dismiss</Button>
    </div>}
  </>;
}

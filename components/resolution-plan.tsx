"use client";

import { useEffect, useState, type ReactNode } from "react";
import { CheckCircle2, LoaderCircle, Mail, Sparkles } from "lucide-react";
import { communicationDetails } from "@/lib/customer-communication";
import { markGmailSignedOut, requestGmailSignIn, useGmailStatus } from "./gmail-sign-in";
import { needsDetail, stepOutcomes } from "@/lib/step-outcomes";
import { buildResolutionPlan, manualReviewSteps, resolutionProgress, type RecoveryCapability } from "@/lib/resolution-plan";
import { Badge, Button } from "./ui";
import type { IncidentAnalysis } from "@/lib/incident-analysis";
import type { DetailedRecovery } from "@/lib/detailed-recovery";
import type { DraftNotice } from "@/lib/customer-email-draft";
import { DraftSourceNote } from "./customer-communication";

export type PlanIncident = Omit<Parameters<typeof buildResolutionPlan>[0], "evidences"> & {
  incidentNumber: string;
  id: string;
  status: string;
  slaRisk: string;
  slaHours: number | null;
  actions: Array<Parameters<typeof resolutionProgress>[1][number] & { id?: string; createdAt?: string; planVersion?: number | null; simulated?: boolean; actionKey?: string | null; approvalState?: string }>;
  communications: { message: string; approvalState: string; deliveryState: string; communication?: unknown }[];
  evidences?: { id: string; note: string | null; fileName: string; mimeType: string }[];
  analysis?: IncidentAnalysis;
};

export type FleetView = {
  requiredKg: number;
  zone: string | null;
  shipments: { id: string; trackingId: string; weightKg: number; route: string; driverId: string | null; estimatedArrival: string | null }[];
  drivers: { id: string; name: string; registration: string; remainingKg: number; eligible: boolean }[];
  routes: { id: string; name: string; etaHours: number }[];
  capabilities: RecoveryCapability[];
  source: { event: string; facility: string; reason: string; eventAt: string; retrievedFrom: string } | null;
};

/**
 * The approved plan's operational steps, executed one at a time in dependency order. Each step goes through the
 * server, which re-checks the approved resources and records the adapter's actual response in Action History.
 */
export function ExecutionSteps({ incident, busy, onAction, detailed }: {
  incident: PlanIncident;
  busy: boolean;
  onAction: (action: string, value: string, requireApproval?: boolean, confirmed?: boolean) => Promise<unknown>;
  detailed?: DetailedRecovery;
}) {
  const plan = incident.analysis?.plan ?? buildResolutionPlan(incident);
  const { approved, completed, next } = resolutionProgress(plan, incident.actions);
  const [stepNotes, setStepNotes] = useState<Record<string, string>>({});
  /** The answer that is waiting for a typed detail ("Other…" or an answer ending in "…"), per step. */
  const [detailFor, setDetailFor] = useState<Record<string, string>>({});
  const [fleetAttempt, setFleetAttempt] = useState(0);
  const [fleetQuery, setFleetQuery] = useState<{ revision: string; fleet?: FleetView; error?: string }>();
  const draft = incident.communications[0];
  const closed = incident.status === "RESOLVED";
  const hasFleetSteps = plan.steps.some((step) => step.capability);
  const revision = `${incident.id}:${incident.actions.length}:${fleetAttempt}`;
  useEffect(() => {
    if (!hasFleetSteps) return;
    const controller = new AbortController();
    fetch(`/api/fleet?case=${encodeURIComponent(incident.id)}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Fleet information is unavailable.");
        const fleet: FleetView = await response.json();
        if (!controller.signal.aborted) setFleetQuery({ revision, fleet });
      })
      .catch(() => { if (!controller.signal.aborted) setFleetQuery({ revision, error: "Fleet information is unavailable. Try again to check current capability." }); });
    return () => controller.abort();
  }, [hasFleetSteps, incident.id, revision]);
  const currentFleet = fleetQuery?.revision === revision ? fleetQuery : undefined;
  const fleet = currentFleet?.fleet;
  const unavailable = next?.capability && fleet && !fleet.capabilities.includes(next.capability);
  const selection = detailed?.feasibility.selection;
  // Verification steps may be recorded before approval while the evidence needs reverification.
  const reverify = !approved && detailed?.feasibility.state === "REQUIRES_REVERIFICATION";
  const started = plan.steps.some(({ id, phase }) => phase === "execute" && completed.has(id));

  if (!approved && !plan.checks.length && !reverify) return null;
  const rows = plan.steps.map((step) => {
    const done = completed.has(step.id);
    const safeManual = plan.checks.length > 0 && manualReviewSteps.has(step.id) || reverify && step.phase === "verify";
    const available = !step.capability || fleet?.capabilities.includes(step.capability);
    const enabled = !closed && !!available && (safeManual || approved && (!done || step.mode === "source") && (step.optional ? !step.after || completed.has(step.after) : next?.id === step.id));
    return { step, done, enabled };
  });
  return <div className="space-y-2">
    {hasFleetSteps && !fleet && <div role={currentFleet?.error ? "alert" : "status"} className="decision-warning">
      <p>{currentFleet?.error || "Checking current fleet and provider capability…"}</p>
      {currentFleet?.error && <Button className="mt-2" variant="secondary" onClick={() => setFleetAttempt((attempt) => attempt + 1)}>Retry fleet evidence</Button>}
    </div>}
    {unavailable && !closed && detailed?.feasibility.state !== "REVALIDATION_REQUIRED" && <div className="rounded-xl bg-orange-50 p-3 text-sm"><p className="font-semibold">No supported option for {next?.label.toLowerCase()}.</p><Button className="mt-2" variant="secondary" disabled={busy || incident.status === "ESCALATED"} onClick={() => onAction("ESCALATE", "No compatible option in the verified demo dataset. Dispatcher review requested.", true)}>Escalate to dispatcher</Button></div>}
    <StepTimeline rows={rows} incident={incident} />
    <ol className="space-y-2">{rows.filter(({ enabled }) => enabled).map(({ step, done, enabled }) => {
      // An optional step that is open alongside the main current step (e.g. the customer update) folds to one line until opened.
      const folded = Boolean(step.optional) && rows.some((row) => row.enabled && !row.step.optional);
      const approvedTarget = ["REASSIGN_DRIVER", "ALLOCATE_CAPACITY"].includes(step.id) ? selection?.driverId ?? undefined
        : step.id === "REROUTE" ? selection?.routeId ?? undefined : step.id === "SPLIT_LOAD" ? detailed?.candidates.partial[0]?.driverId : undefined;
      const fixedTarget = approvedTarget ? approvedTarget : step.id === "PRIORITISE_HUB_QUEUE" ? detailed?.recommended.hubQueue?.destinationQueue
        : step.id === "RECORD_SLA_ESCALATION" ? detailed?.recommended.service?.policyId
          : step.id !== "REQUEST_CORRECTION" ? detailed?.candidates.providerOptions.find(({ capability }) => capability === step.capability)?.id : undefined;
      const recommendedTarget = step.id === "REASSIGN_DRIVER" ? fleet?.drivers.find(({ id, eligible }) => eligible && id === detailed?.recommended.replacement?.id)?.id
        : step.id === "REROUTE" ? fleet?.routes.find(({ id }) => id === detailed?.recommended.route?.id)?.id : undefined;
      const transfer = detailed?.feasibility.transfer;
      const value = stepNotes[step.id] ?? (step.mode === "draft" ? draft?.message ?? "" : step.id === "PREPARE_TRANSFER" && transfer ? `Transfer at ${transfer.name}, ${transfer.transferBay}.` : fixedTarget || recommendedTarget || "");
      const applicableTarget = approvedTarget ? true : step.id === "REASSIGN_DRIVER" ? fleet?.drivers.some(({ id, eligible }) => eligible && id === value)
        : step.id === "REROUTE" ? fleet?.routes.some(({ id }) => id === value) : true;
      const demoValue = step.id === "UPDATE_ETA" ? "RECALCULATE" : step.mode === "source" ? "REFRESH" : value;
      const recorded = done ? incident.actions.find(({ actionType }) => actionType === step.id) : undefined;
      const failed = !done && incident.actions.find(({ actionType }) => actionType === `${step.id}_FAILED`);
      const firstWork = !started && step.phase === "execute";
      // Plain manual steps get one-click answers; steps with a target, a source, a draft or a demo adapter keep their own control.
      const answers = !step.mode && !fixedTarget && !["REASSIGN_DRIVER", "REROUTE", "UPDATE_ETA"].includes(step.id) ? stepOutcomes(step) : undefined;
      return <li key={step.id} className="rounded-xl border border-slate-200 bg-surface p-3">
        <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
          {done && <CheckCircle2 aria-label="Recorded" className="h-4 w-4 text-emerald-700" />}
          {step.label}
          {step.optional && <Badge>Optional</Badge>}
          {step.mode === "demo" && <Badge tone="orange">Demo adapter</Badge>}
          {step.mode === "draft" && <Badge>Draft only</Badge>}
          {done && <Badge tone="green">Confirmed</Badge>}
          {failed && <Badge tone="red">Failed</Badge>}
        </div>
        {recorded && <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-600">{recorded.details.replace(/^v\d+:[^\n]+\n/, "")}</p>}
        {failed && <p className="mt-1 text-sm text-red-800">{failed.details}</p>}
        {step.mode === "draft" && <p className="mt-1 text-sm text-slate-600">Send email here, or use the Customer Response Draft for WhatsApp · {draft?.approvalState === "APPROVED" ? "Approved draft" : "Pending draft"}</p>}
        {enabled && <Fold folded={folded} label={step.mode === "draft" ? "Open the customer update" : "Open this optional step"}><div className="mt-3">
          {(step.id === "REASSIGN_DRIVER" || step.id === "REROUTE") && !approvedTarget ? <>
            <p className="mb-2 text-sm"><b>Affected demo shipments:</b> {fleet?.shipments.map(({ trackingId }) => trackingId).join(", ")} · {fleet?.requiredKg} kg</p>
            <label className="label" htmlFor={`step-${step.id}`}>{step.id === "REASSIGN_DRIVER" ? "Eligible driver" : "Compatible route"}</label>
            <select id={`step-${step.id}`} className="field" value={value} onChange={(event) => setStepNotes((notes) => ({ ...notes, [step.id]: event.target.value }))}>
              <option value="">Choose a demo option</option>
              {step.id === "REASSIGN_DRIVER" ? fleet?.drivers.filter(({ eligible }) => eligible).map((driver) => <option key={driver.id} value={driver.id}>{driver.name} · {driver.remainingKg} kg free</option>) : fleet?.routes.map((route) => <option key={route.id} value={route.id}>{route.name} · {route.etaHours} hours</option>)}
            </select>
          </> : fixedTarget ? <p className="text-sm">{approvedTarget ? "Approved target" : "Authorised target"}: <b>{fixedTarget}</b>. The server re-checks this exact target before execution and blocks it if it is no longer eligible.</p>
            : step.id === "UPDATE_ETA" || step.mode === "source" ? <p className="text-sm">{step.mode === "source" ? "Read the synthetic source and record its result." : "Calculate a demo ETA from the saved route durations."}</p>
            : answers ? <AnswerPicker step={step} answers={answers} busy={busy} pending={detailFor[step.id]} first={firstWork}
              choose={(answer) => setDetailFor((current) => ({ ...current, [step.id]: answer }))}
              cancel={() => setDetailFor(({ [step.id]: discarded, ...rest }) => { void discarded; return rest; })}
              record={async (result) => {
                if (!window.confirm(`Record "${result}" for ${step.label.toLowerCase()} on ${incident.incidentNumber}?`)) return;
                await onAction(step.id, result, true, true);
                setDetailFor(({ [step.id]: discarded, ...rest }) => { void discarded; return rest; });
              }} /> : <>
            <label className="label" htmlFor={`step-${step.id}`}>{step.mode === "draft" ? "Customer draft" : "Finding or decision"}</label>
            <textarea id={`step-${step.id}`} className="field min-h-20" maxLength={4000} value={value} placeholder="Record the verified details and evidence source." onChange={(event) => setStepNotes((notes) => ({ ...notes, [step.id]: event.target.value }))} />
            {step.mode === "draft" && <DraftStepActions incident={incident} stepId={step.id} message={value} busy={busy} onAction={onAction}
              reset={() => setStepNotes(({ [step.id]: discarded, ...rest }) => { void discarded; return rest; })} />}
          </>}
          {!answers && step.mode !== "draft" && <Button className="mt-2" variant={firstWork ? "primary" : "secondary"} disabled={busy || !demoValue.trim() || !applicableTarget} onClick={() => onAction(step.id, demoValue, true)}>
            {firstWork ? "Start work · " : ""}{step.mode === "demo" ? "Run via demo adapter" : "Record step"}
          </Button>}
        </div></Fold>}
      </li>;
    })}</ol>
  </div>;
}

function Fold({ folded, label, children }: { folded: boolean; label: string; children: ReactNode }) {
  return folded ? <details className="mt-2"><summary className="cursor-pointer text-sm font-semibold text-brand-600">{label}</summary>{children}</details> : <>{children}</>;
}

type Running = "generate" | "approve" | "send";

/**
 * The customer-update step: Generate reply, Save & approve, and Send email, the same three actions as the Customer
 * Response Draft. Never greyed out: a second click while one runs is ignored. Send email sends from the signed-in Gmail
 * to the demo receiver, then records the step as approved.
 */
function DraftStepActions({ incident, stepId, message, busy, onAction, reset }: {
  incident: PlanIncident; stepId: string; message: string; busy: boolean; reset: () => void;
  onAction: (action: string, value: string, requireApproval?: boolean, confirmed?: boolean) => Promise<unknown>;
}) {
  const [running, setRunning] = useState<Running | null>(null);
  const [status, setStatus] = useState<{ error?: string; message?: string }>({});
  const gmail = useGmailStatus();
  const draft = incident.communications[0];
  const details = communicationDetails(draft?.communication, `Delivery update for ${incident.incidentNumber}`);
  const start = (kind: Running, task: () => Promise<void>) => {
    if (running) return;
    if (busy) { setStatus({ error: "LogiWise is finishing another action. Try again in a moment." }); return; }
    setStatus({}); setRunning(kind);
    void task().catch((error: unknown) => setStatus({ error: error instanceof Error ? error.message : "The request failed. Try again." }))
      .finally(() => setRunning(null));
  };
  const empty = () => { if (message.trim()) return false; setStatus({ error: "Write or generate a message first." }); return true; };
  const [draftSource, setDraftSource] = useState<DraftNotice | null>(null);
  const generate = () => start("generate", async () => {
    reset();
    const updated = await onAction("GENERATE_DRAFT", "Generate from case evidence") as { draft?: DraftNotice } | undefined;
    setDraftSource(updated?.draft ?? null);
  });
  const saveApprove = () => { if (!empty()) start("approve", async () => { await onAction(stepId, message, true, true); }); };
  const post = async (resend?: boolean) => {
    const response = await fetch("/api/communications", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ operation: "SEND_GMAIL", workspace: "LOGISTICS", id: incident.id, subject: details.subject, email: details.email || "",
        phone: details.phone || "", message, verified: Boolean(details.verifiedAt), ...(resend ? { resend: true } : {}) }) });
    return { ok: response.ok, status: response.status, body: await response.json().catch(() => null) as Record<string, unknown> | null };
  };
  const send = () => {
    if (empty()) return;
    if (!gmail?.available) { setStatus({ error: "Gmail sending is not set up on this server. Use Save & approve instead." }); return; }
    if (!gmail.account) {
      // Keep the text through the Google sign-in page, without completing the step yet.
      start("send", async () => {
        await onAction("DRAFT_MESSAGE", message);
        requestGmailSignIn();
        setStatus({ message: "Draft saved. Connect Gmail, then click Send email again." });
      });
      return;
    }
    const to = gmail.demoRecipient;
    if (!to) { setStatus({ error: "No demo receiver is set on this server." }); return; }
    if (!window.confirm(`Send “${details.subject}” from ${gmail.account} to ${to}?`)) return;
    start("send", async () => {
      let reply = await post();
      if (reply.status === 409 && reply.body?.code === "ALREADY_SENT") {
        const when = typeof reply.body.sentAt === "string" ? ` at ${new Date(reply.body.sentAt).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` : "";
        const question = reply.body.confirmed ? `This exact email was already sent to ${reply.body.to}${when}. Send it again?`
          : `Gmail did not confirm an earlier send of this exact email${when}. Check Gmail Sent first. Send it again anyway?`;
        if (!window.confirm(question)) { setStatus({ message: "Not sent again." }); return; }
        reply = await post(true);
      }
      if (reply.status === 401) { markGmailSignedOut(); requestGmailSignIn(); }
      if (!reply.ok) throw new Error(String(reply.body?.error || "The email was not sent. Try again."));
      setStatus({ message: `Sent to ${reply.body?.to ?? to}. Recording the step…` });
      // Record the step after the send so it stays approved with the sent text.
      const recorded = await onAction(stepId, message, true, true);
      setStatus(recorded ? { message: `Sent to ${reply.body?.to ?? to} and approved. If it is not in the inbox, check the spam folder.` }
        : { error: `Sent to ${reply.body?.to ?? to}, but the step was not recorded. Click Save & approve to record it.` });
    });
  };
  const label = (kind: Running, active: string, idle: ReactNode) => running === kind
    ? <><LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />{active}</> : idle;
  return <div className="mt-2 space-y-2" aria-busy={Boolean(running)}>
    {draftSource && <DraftSourceNote draft={draftSource} />}
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="secondary" onClick={generate}>{label("generate", "Generating…", <><Sparkles aria-hidden="true" size={17} /> Generate reply</>)}</Button>
      <Button variant="secondary" onClick={saveApprove}>{label("approve", "Saving…", <><CheckCircle2 aria-hidden="true" size={17} /> Save &amp; approve</>)}</Button>
      <Button onClick={send}>{label("send", "Sending…", <><Mail aria-hidden="true" size={18} /> Send email</>)}</Button>
    </div>
    <p className="text-xs text-slate-600">{gmail?.available
      ? gmail.account ? <>Send email saves, approves and sends from <strong>{gmail.account}</strong> to <strong>{gmail.demoRecipient}</strong>.</> : "Send email asks you to sign in with Gmail first."
      : "Gmail sending is not set up on this server. Save & approve still works."}</p>
    {status.error && <p role="alert" className="text-sm text-red-800">{status.error}</p>}
    {status.message && <p role="status" className="text-sm">{status.message}</p>}
  </div>;
}

type StepRow = { step: ReturnType<typeof buildResolutionPlan>["steps"][number]; done: boolean; enabled: boolean };
const phaseLabels: Record<string, string> = { verify: "Check", execute: "Act", communicate: "Tell", monitor: "Close" };
const stripVersion = (details: string) => details.replace(/^v\d+:[^\n]+\n/, "");

/** Every step of the plan at a glance: what is done (with its recorded result), what is open now, and what comes next. */
function StepTimeline({ rows, incident }: { rows: StepRow[]; incident: PlanIncident }) {
  const required = rows.filter(({ step }) => !step.optional);
  const doneCount = required.filter(({ done }) => done).length;
  return <section aria-label="Execution steps" className="rounded-xl border border-slate-200 p-3">
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
      {/* Optional steps don't count towards progress, so say so next to the count. */}
      <p className="text-sm font-black">{doneCount} of {required.length} required steps done{rows.length > required.length && <span className="ml-1 font-semibold text-slate-500">· {rows.length - required.length} optional</span>}</p>
      <div className="h-2 w-40 max-w-full rounded-full bg-slate-200" role="progressbar" aria-valuemin={0} aria-valuemax={required.length} aria-valuenow={doneCount} aria-label="Execution progress">
        <div className="h-2 rounded-full bg-emerald-600" style={{ width: `${required.length ? (doneCount / required.length) * 100 : 0}%` }} />
      </div>
    </div>
    <ol className="space-y-0">{rows.map(({ step, done, enabled }, index) => {
      const recorded = done ? incident.actions.find(({ actionType }) => actionType === step.id) : undefined;
      // Only a required step is "Now"; an optional step that can run is "Available", so there is one clear next step.
      const state = done ? "done" : enabled ? step.optional ? "available" : "now" : "next";
      return <li key={step.id} className="relative flex gap-3 pb-3 last:pb-0" aria-current={state === "now" ? "step" : undefined}>
        {index < rows.length - 1 && <span aria-hidden="true" className={`absolute left-[11px] top-6 h-[calc(100%-1.25rem)] w-0.5 ${done ? "bg-emerald-600" : "bg-slate-200"}`} />}
        <span aria-hidden="true" className={`z-10 grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-black ${state === "done" ? "bg-emerald-600 text-white" : state === "now" ? "bg-brand-500 text-white ring-4 ring-orange-100" : state === "available" ? "border-2 border-brand-500 bg-surface text-brand-600" : "border-2 border-slate-300 bg-surface text-slate-500"}`}>
          {state === "done" ? "✓" : index + 1}
        </span>
        <div className="min-w-0 flex-1">
          <p className={`text-sm ${state === "now" ? "font-black" : "font-semibold"} ${state === "next" ? "text-slate-500" : ""}`}>
            {step.label}
            <span className="ml-2 text-xs font-semibold text-slate-500">{phaseLabels[step.phase] ?? step.phase}{step.optional ? " · optional" : ""}{step.mode === "demo" ? " · demo system" : ""}</span>
            {state === "now" && <span className="ml-2 rounded bg-orange-100 px-1.5 py-0.5 text-xs font-bold text-orange-800">Now</span>}
            {state === "available" && <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-bold text-slate-700">Available</span>}
          </p>
          {recorded && <p className="line-clamp-2 break-words text-sm text-slate-600" title={stripVersion(recorded.details)}>{stripVersion(recorded.details)}</p>}
        </div>
      </li>;
    })}</ol>
  </section>;
}

/** One-click answers for a manual step. "Other…" and answers ending in "…" ask for a short detail first. */
function AnswerPicker({ step, answers, busy, pending, first, choose, cancel, record }: {
  step: StepRow["step"]; answers: string[]; busy: boolean; pending?: string; first: boolean;
  choose: (answer: string) => void; cancel: () => void; record: (result: string) => Promise<void>;
}) {
  const [detail, setDetail] = useState("");
  const other = pending === "Other…";
  return <div className="space-y-2">
    <p className="text-sm font-semibold">{first ? "Start work · " : ""}Choose what you found:</p>
    <div className="flex flex-wrap gap-2" role="group" aria-label={`Answers for ${step.label}`}>
      {[...answers, "Other…"].map((answer) => <Button key={answer} variant={pending === answer ? "primary" : "secondary"} disabled={busy}
        onClick={() => { setDetail(""); if (answer === "Other…" || needsDetail(answer)) choose(answer); else void record(answer); }}>{answer}</Button>)}
    </div>
    {pending && <div className="space-y-2 rounded-xl bg-slate-50 p-3">
      <label className="label" htmlFor={`detail-${step.id}`}>{other ? "Describe what you found" : `${pending.replace(/…$/, "")}: add the detail`}</label>
      <textarea id={`detail-${step.id}`} className="field min-h-16" maxLength={3800} value={detail} onChange={(event) => setDetail(event.target.value)} autoFocus />
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy || !detail.trim()} onClick={() => void record(other ? detail.trim() : `${pending.replace(/…$/, "")}: ${detail.trim()}`)}>Record step</Button>
        <Button variant="ghost" onClick={cancel}>Cancel</Button>
      </div>
    </div>}
  </div>;
}

"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, CheckCircle2, ChevronDown, CircleHelp, CircleX, Flag, Gauge, ListChecks, MessageSquareText, Paperclip, RefreshCw, ShieldAlert, UserRoundCheck } from "lucide-react";
import type { BootstrapData } from "./logiwise-app";
import type { DetailedRecovery } from "@/lib/detailed-recovery";
import { actionRegistry, type ActionKey } from "@/lib/action-registry";
import { incidentCategories, resolutionProgress } from "@/lib/resolution-plan";
import { incidentPriorityRank } from "@/lib/incident-analysis";
import { optionStatusLabels, unevaluatedOptions, type OptionAssessment, type OptionStatus, type RecoveryOptionSet } from "@/lib/recovery-options";
import type { CategoryKey } from "@/lib/incident-taxonomy";
import { sourceEvidence } from "@/lib/recovery-evidence";
import { getFeature } from "@/lib/workspace-navigation";
import { formatDate } from "@/lib/utils";
import { Badge, Button, FactStrip, focusSection, PriorityBadge, priorityName, priorityTone, StatusTile } from "./ui";
import { HeaderContext } from "./header-context";
import { WorkflowSteps } from "./workflow-steps";
import { ContextHelp } from "./context-help";
import { ResourcePanels, useRecoveryDetails } from "./detailed-recovery";
import { CandidateComparison, ClassificationGrid, DriverAvailabilityDemo, FeasibilityPanel, PriorityBreakdown } from "./recovery-lifecycle";
import { ExecutionSteps } from "./resolution-plan";
import { CustomerCommunicationPanel } from "./customer-communication";
import { Overlay } from "./promise-profit";
import { AiCategorySuggestion, CaseAnalysisButton, CaseAnalysisResult, useCaseAnalysis } from "./ai-insight";
import { AiConfidenceBadge, AiConfidenceDetails, useAiConfidence, type ConfidenceState } from "./ai-confidence";
import { classifierTrigger } from "@/lib/agents/classifier-trigger";
import type { DraftNotice } from "@/lib/customer-email-draft";
import { formatDeadline, slaStatus } from "@/lib/sla";
import { isStaffMember, staffMembers } from "@/lib/staff";
import { useNow } from "./use-now";

type Incident = BootstrapData["incidents"][number];
type Recovery = DetailedRecovery & { changed?: boolean };
/** confirmed: the operator already confirmed this decision in the page, so the dashboard does not ask again. */
export type IncidentActions = (name: string, value: string, protectedAction?: boolean, confirmed?: boolean) => Promise<Incident | undefined>;

const label = (value: string) => value.toLowerCase().replaceAll("_", " ").replace(/^./, (char) => char.toUpperCase());
const scoreTone = (value: number | null) => value === null ? "slate" : value >= 60 ? "green" : value >= 25 ? "orange" : "red";
const statusTone: Record<OptionStatus, "green" | "orange" | "red" | "slate"> = {
  FEASIBLE: "green", REQUIRES_VERIFICATION: "orange", INELIGIBLE: "red", NO_FEASIBLE_OPTION: "red", UNKNOWN: "slate",
};
const lifecycle = ["Select", "Review", "Approve", "Start work", "Track", "Monitor", "Resolve"];

export function IncidentDetail({ incident, busy, action, attach, refresh, back, error, notice, featureId }: {
  incident: Incident; busy: boolean; action: IncidentActions; attach: (file: File) => void; refresh: () => Promise<unknown>;
  back: () => void; error: string; notice: string; featureId?: string;
}) {
  const recovery = useRecoveryDetails(incident.id, `${incident.updatedAt}:${incident.actions.length}:${incident.actions[0]?.createdAt || ""}`);
  const detail = recovery.plan;
  const resolved = incident.status === "RESOLVED";
  const { plan } = incident.analysis;
  const progress = resolutionProgress(plan, incident.actions);
  // The plan endpoint re-evaluates and persists derived fields (priority, feasibility); refresh the queue when they change.
  const changedPlan = detail?.changed ? detail : null;
  const refreshRef = useRef(refresh);
  useEffect(() => { refreshRef.current = refresh; }, [refresh]);
  useEffect(() => { if (changedPlan) void refreshRef.current(); }, [changedPlan]);
  const target = getFeature("LOGISTICS", featureId)?.target;
  const hasPlan = Boolean(detail);
  useEffect(() => { if (hasPlan && target) focusSection(target); }, [hasPlan, target]);

  const categoryKey = plan.categoryKey as CategoryKey;
  const source = sourceEvidence(incident.trackingId);
  // Without operational evidence every option stays UNKNOWN: a failed request is never "no feasible option".
  const options: RecoveryOptionSet = detail?.recovery ?? unevaluatedOptions(categoryKey, `${incident.description} ${incident.customerImpact || ""}`, source?.reason);
  const active = detail?.lifecycle.active ?? null;
  const activeOption = active ? detail?.recovery.planOptionId ?? null : null;
  const rejected = useMemo(() => new Set(incident.actions.flatMap(({ actionType, details }) => {
    const match = actionType === "REJECT_PLAN" ? /Rejected option ([A-E])\b/.exec(details) : null;
    return match ? [match[1]] : [];
  })), [incident.actions]);
  const [chosen, setChosen] = useState<string | null>(null);
  const fallback = activeOption ?? options.recommendedId ?? options.options.find(({ id }) => !rejected.has(id))?.id ?? options.options[0]?.id ?? null;
  const selectedId = chosen && options.options.some(({ id }) => id === chosen) ? chosen : fallback;
  // AI Confidence for whichever option is open on the right, not only the recommended one.
  const confidence = useAiConfidence(incident.id, String(incident.updatedAt), !resolved && Boolean(detail?.recovery) && Boolean(selectedId), selectedId);
  const [editingFacts, setEditingFacts] = useState(false);
  const [drafting, setDrafting] = useState(false);

  const shipmentCount = detail?.identification.shipmentIds.length;
  const stage = resolved || incident.status === "ESCALATED" || progress.approved ? 3 : 2;
  const demo = /demo|synthetic|sample/i.test(incident.analysis.source) || /^(ST-|LOG-)/.test(incident.incidentNumber);
  const rootCause = detail?.classification.rootCause;
  const editFacts = () => { setEditingFacts(true); focusSection("case-facts-form"); };
  const now = useNow();
  const sla = slaStatus(incident, now);

  return <div className="min-w-0 space-y-4" aria-busy={busy}>
    <div className="flex flex-wrap gap-2"><Button variant="ghost" onClick={back}><ArrowLeft aria-hidden="true" className="h-4 w-4" /> Back to queue</Button></div>
    <HeaderContext targetId="incident-title"><span className="truncate text-sm font-black">{incident.incidentNumber}<span className="hidden sm:inline"> · {incident.category}</span></span><span className="shrink-0 whitespace-nowrap"><PriorityBadge value={incident.analysis.priority} /></span></HeaderContext>

    {/* 1. Incident header */}
    <header className="space-y-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 id="incident-title" tabIndex={-1} className="decision-anchor break-words text-xl font-black sm:text-2xl">{incident.incidentNumber} · {incident.category}</h3>
          {/* The data source sits on the subtitle line instead of floating alone under the button. */}
          <p className="flex flex-wrap items-center gap-2 text-sm text-slate-600"><span>{rootCause ? `${rootCause.label}${rootCause.confirmed ? "" : " (unconfirmed)"}` : options.rootCause.label}{detail?.classification.condition ? ` · ${detail.classification.condition.label}` : ""}</span>
            <Badge tone={demo ? "orange" : "blue"}>{demo ? "Demo data" : "Live record"}</Badge></p>
        </div>
        {/* Customer response draft: opens over the page, the same way as the seller's customer draft. */}
        <Button data-tour="logistics-communication" variant="secondary" onClick={() => setDrafting(true)}>
          <MessageSquareText aria-hidden="true" className="h-4 w-4 shrink-0" />Contact customer{incident.communications[0]?.message && <span className="ml-1 text-xs font-semibold text-slate-500">· saved</span>}
        </Button>
      </div>
      {drafting && <Overlay labelId="incident-draft-title" title={`Customer communication · ${incident.incidentNumber}`} close={() => setDrafting(false)}>
        <CustomerCommunicationPanel workspace="LOGISTICS" id={incident.id} busy={busy} readonly={resolved}
          initialDetails={incident.communications[0]?.communication} initialMessage={incident.communications[0]?.message || ""}
          subject={`Delivery update for ${incident.incidentNumber}`} onChanged={refresh}
          generate={async () => {
            const updated = await action("GENERATE_DRAFT", "Generate from documented case evidence and the current recovery decision");
            const saved = updated?.communications[0];
            return saved ? { details: saved.communication, message: saved.message, draft: (updated as { draft?: DraftNotice }).draft } : undefined;
          }} />
      </Overlay>}
      {/* Same layout as the SME order page: priority and status as two tiles, everything else as small tiles below. */}
      <div className="space-y-2">
        <div className="grid gap-2 sm:grid-cols-2">
          <StatusTile title="Priority" icon={Flag} tone={priorityTone(incident.analysis.priority)} value={priorityName(incident.analysis.priority)}
            detail={sla.state === "NONE" ? "No SLA" : <span title={sla.deadline ? `Deadline ${formatDeadline(sla.deadline)} (${incident.slaHours} h SLA)` : undefined}
              className={sla.breached || sla.atRisk ? "font-semibold text-red-700" : undefined}>{sla.label} · {sla.detail}</span>} />
          <StatusTile title="Status" icon={ListChecks} value={label(incident.status)}
            tone={incident.status === "RESOLVED" ? "green" : incident.status === "ESCALATED" ? "red" : incident.status === "OPEN" ? "orange" : "blue"} />
        </div>
        <FactStrip facts={[
          ["Shipments", shipmentCount ? `${shipmentCount} verified` : "Unverified"],
          ["Tracking", incident.trackingId || "Not supplied"],
          ["SLA deadline", sla.deadline ? formatDeadline(sla.deadline) : "No SLA"],
          ["Person responsible", incident.assignedStaff || "Not assigned yet"],
        ]} />
      </div>
      <WorkflowSteps labels={["Import / Sync", "Analyse & Plan", "Approve, Execute & Monitor"]} current={stage} />
    </header>
    {(error || notice) && <p role={error ? "alert" : "status"} className={`rounded-xl p-3 text-sm ${error ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800"}`}>{error || notice}</p>}

    {/* 2. AI incident assessment */}
    {/* Includes the "AI suggestions" button (Nova: explains the rule result and suggests a working order; never changes priority or steps). */}
    <Assessment key={incident.id} incident={incident} detail={detail} busy={busy} resolved={resolved} attach={attach} editFacts={editFacts} action={action}
      aiUrl={resolved ? undefined : `/api/incidents/${incident.id}/ai-analysis`} />

    {/* Evidence failure: assessment stays, feasibility is UNKNOWN, resource-dependent execution is blocked. */}
    {!detail && <div role={recovery.error ? "alert" : "status"} className="decision-warning">
      <p className="font-semibold">{recovery.error ? recovery.error : "Loading recovery options and operational evidence…"}</p>
      {recovery.error && <>
        <p className="mt-1">Resource feasibility is unknown, not infeasible. Approval and resource-dependent steps stay blocked until the evidence loads.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button variant="secondary" data-tour="logistics-retry" onClick={recovery.retry}><RefreshCw aria-hidden="true" className="h-4 w-4" /> Retry operational evidence</Button>
          {!resolved && <Button variant="ghost" onClick={editFacts}>Investigate manually</Button>}
          {!resolved && incident.status !== "ESCALATED" && <Button variant="ghost" disabled={busy} onClick={() => action("ESCALATE", `Operational evidence unavailable (${recovery.error}). Escalated for manual investigation.`, true)}>Escalate</Button>}
        </div>
      </>}
    </div>}

    {/* 3. Recommended recovery strategy */}
    <section id="recovery-approval" tabIndex={-1} aria-labelledby="logistics-plan" className="decision-anchor space-y-3 rounded-xl border-2 border-brand-500 bg-surface p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><p className="text-xs font-black uppercase tracking-wider text-brand-600">Your next step</p><div className="flex flex-wrap items-center"><h4 id="logistics-plan" tabIndex={-1} data-tour="logistics-plan" className="decision-anchor mt-1 text-xl font-black">Recommended recovery strategy</h4><ContextHelp term="recovery" /></div></div>
        {/* "Recommended: …" below already says a recommendation exists; the badge only shows when there is none. */}
        {options.outcome !== "RECOMMENDED" && <Badge tone={statusTone[options.outcome as OptionStatus] ?? "slate"}>{optionStatusLabels[options.outcome as OptionStatus]}</Badge>}
      </div>
      <p className="text-sm">{options.summary} <span className="text-slate-600">Root cause used for option selection: {options.rootCause.label}.</span></p>
      {/* Options as a short list on the left; the chosen option's full detail on the right. Nothing expands in place, so the
          page doesn't jump while comparing options. Stacked on narrow screens. */}
      <div className="grid gap-3 lg:grid-cols-[17rem_minmax(0,1fr)] lg:items-start">
        <ul className="space-y-2 lg:sticky lg:top-24" aria-label="Recovery options">{options.options.map((option) => {
          const current = option.id === selectedId;
          return <li key={option.id}><button type="button" aria-pressed={current} aria-controls={`option-${option.id}`} onClick={() => setChosen(option.id)}
            className={`w-full rounded-xl border-2 p-3 text-left text-sm transition ${current ? "border-brand-500 bg-orange-50" : "border-slate-200 bg-surface hover:border-slate-300"}`}>
            <span className="flex items-start gap-2">
              <span aria-hidden="true" className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border-2 ${current ? "border-brand-500" : "border-slate-300"}`}>{current && <span className="h-2 w-2 rounded-full bg-brand-500" />}</span>
              <span className="min-w-0 flex-1">
                <b className="block break-words leading-snug">Option {option.id} · {option.name}</b>
                <span className="mt-1 flex flex-wrap gap-1">{option.recommended && <Badge tone="blue">Recommended</Badge>}<Badge tone={statusTone[option.status]}>{optionStatusLabels[option.status]}</Badge>
                  {option.id === activeOption && <Badge tone="green">Active plan</Badge>}{rejected.has(option.id) && option.id !== activeOption && <Badge tone="red">Rejected</Badge>}</span>
                <span className="mt-1 line-clamp-2 block text-slate-600">{option.summary}</span>
              </span>
            </span>
          </button></li>;
        })}</ul>
        {/* Right panel: the chosen option, then its resource and recovery feasibility (which follows the selection). */}
        <div className="min-w-0 space-y-3">
          {((option) => option && <OptionCard key={option.id} option={option} confidence={confidence} expanded panel select={() => undefined}
            incident={incident} detail={detail} busy={busy} action={action} retry={recovery.retry} editFacts={editFacts}
            isActive={option.id === activeOption} otherActive={Boolean(active) && option.id !== activeOption} wasRejected={rejected.has(option.id)}
            alternatives={options.options.filter(({ id, status }) => id !== option.id && status === "FEASIBLE")}
            chooseAlternative={(id) => { setChosen(id); focusSection(`option-${id}`); }} />)(options.options.find(({ id }) => id === selectedId))}
          <Feasibility detail={detail} option={options.options.find(({ id }) => id === selectedId)} isActive={selectedId === activeOption} refresh={() => { recovery.retry(); return refresh(); }} />
        </div>
      </div>
      {options.hidden.length > 0 && <details className="text-sm"><summary className="cursor-pointer font-semibold">Options not applicable to this root cause ({options.hidden.length})</summary>
        <ul className="mt-1 list-disc pl-5">{options.hidden.map((entry) => <li key={entry.id}><b>{entry.id} · {entry.name}:</b> {entry.reason}</li>)}</ul>
      </details>}
    </section>

    {/* 6. Evidence and sources */}
    <details className="rounded-xl border border-slate-200 p-4">
      <summary className="cursor-pointer font-bold">Evidence and sources</summary>
      <div className="mt-2 rounded-xl bg-slate-50 p-3 text-sm"><b>Shipment:</b> {incident.shipmentStatus || "Not supplied"} · <b>Person responsible:</b> {incident.assignedStaff || "Not assigned yet"} · <b>Source:</b> {incident.analysis.source}
        <p className="mt-2">{source ? `${source.event} · ${source.facility} · ${source.reason} · ${source.retrievedFrom}` : "There is no matching synthetic tracking record."}</p>
        {source?.proofOfDelivery && <p className="mt-1"><b>Demo proof of delivery:</b> {source.proofOfDelivery}</p>}
        {incident.evidences?.map((entry) => entry.note ? <p className="mt-1" key={entry.id}>{entry.note}</p> : <p key={entry.id}><a className="font-semibold underline" href={`/api/incidents/${incident.id}/evidence?file=${entry.id}`}>{entry.fileName}</a></p>)}
        {!resolved && <label className="upload-control mt-2"><Paperclip aria-hidden="true" className="h-4 w-4 shrink-0" />Attach evidence<input type="file" accept=".pdf,.png,.jpg,.jpeg" className="sr-only" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; if (file) attach(file); event.target.value = ""; }} /></label>}
      </div>
      {detail && <div className="mt-2 space-y-2 text-sm"><ClassificationGrid plan={detail} /></div>}
      {!resolved && <Button className="mt-2" variant="secondary" onClick={editFacts}>Edit documented facts</Button>}
    </details>
    {!resolved && editingFacts && <section id="case-facts-form" tabIndex={-1} className="decision-anchor rounded-xl border border-slate-200 p-4">
      <h4 className="font-black">Edit documented facts</h4><form className="mt-3 space-y-2" onSubmit={(event) => { event.preventDefault(); const fields = Object.fromEntries(new FormData(event.currentTarget)); void action("EDIT_CASE", JSON.stringify({ ...fields, slaHours: fields.slaHours ? Number(fields.slaHours) : null }), true); }}>
        <label><span className="label">Tracking ID</span><input className="field" name="trackingId" defaultValue={incident.trackingId} /></label>
        <label><span className="label">Description</span><textarea required className="field" name="description" defaultValue={incident.description} /></label>
        <label><span className="label">Shipment status</span><input required className="field" name="shipmentStatus" defaultValue={incident.shipmentStatus} /></label>
        <label><span className="label">Customer impact</span><input className="field" name="customerImpact" defaultValue={incident.customerImpact || ""} /></label>
        <label><span className="label">SLA hours</span><input className="field" name="slaHours" type="number" min="0" defaultValue={incident.slaHours ?? ""} /></label>
        <div className="flex flex-wrap gap-2"><Button type="submit" disabled={busy} variant="secondary">Save evidence corrections</Button><Button type="button" variant="ghost" onClick={() => { setEditingFacts(false); focusSection("incident-title"); }}>Close editor</Button></div>
      </form></section>}
    <CaseControls incident={incident} busy={busy} action={action} />

    {/* 7. Action history */}
    <ActionHistory incident={incident} detail={detail} />
  </div>;
}

function Assessment({ incident, detail, busy, resolved, attach, editFacts, action, aiUrl }: {
  incident: Incident; detail?: Recovery; busy: boolean; resolved: boolean; attach: (file: File) => void; editFacts: () => void; action: IncidentActions; aiUrl?: string;
}) {
  const ai = useCaseAnalysis(aiUrl ?? "");
  const { evidence, review, priorityReason, sla } = incident.analysis;
  const assessment = detail?.assessment;
  const attachmentNeeded = review.length > 0 || /damaged|missing parcel/i.test(incident.category);
  const [category, setCategory] = useState("");
  const aiClassify = classifierTrigger(incident);
  const rows: [string, string][] = assessment ? [
    ["What happened", assessment.happened], ["Root cause", assessment.cause], ["Operational impact", assessment.impact],
    ...(assessment.shipments ? [["Affected shipments", assessment.shipments] as [string, string]] : []), ["SLA risk", assessment.sla], ["Why this priority", priorityReason],
  ] : [["What happened", evidence.issue], ["Customer impact", evidence.customerImpact], ["SLA risk", sla], ["Why this priority", priorityReason]];
  const confidence = assessment?.confidence;
  const missingBox = Boolean(confidence?.missing.length);
  const attachButton = <label className="upload-control"><Paperclip aria-hidden="true" className="h-4 w-4 shrink-0" />Attach evidence<input type="file" accept=".pdf,.png,.jpg,.jpeg" className="sr-only" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; if (file) attach(file); event.target.value = ""; }} /></label>;
  return <section className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm" aria-labelledby="assessment-title">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 id="assessment-title" data-tour="logistics-assessment" className="flex items-center gap-2 text-lg font-black"><ShieldAlert aria-hidden="true" className="h-5 w-5 shrink-0 text-brand-600" /> AI analysis</h4>
      <div className="flex flex-wrap items-center gap-2">
        {confidence && <Badge tone={confidence.level === "High" ? "green" : confidence.level === "Medium" ? "orange" : "red"}>Evidence level: {confidence.level}</Badge>}
        {review.length > 0 && <><Badge tone="red">Requires verification</Badge><ContextHelp term="review" /></>}
        {aiUrl && <CaseAnalysisButton analysis={ai} label="AI suggestions" />}
      </div>
    </div>
    {/* One compact box with a divider between findings (label left, value right; stacked on phones), so rows are clearly separate
        without making the page longer. */}
    <dl className="mt-3 divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-surface">
      {rows.map(([term, value]) => <div key={term} className="grid gap-x-4 gap-y-0.5 px-3 py-2 sm:grid-cols-[10rem_minmax(0,1fr)]">
        <dt className="pt-px text-xs font-semibold uppercase tracking-wide text-slate-500 sm:leading-5">{term}</dt><dd className="break-words leading-snug">{value}</dd></div>)}
    </dl>
    {confidence && (confidence.verified.length > 0 || confidence.missing.length > 0) && <div className="mt-2 grid gap-2 sm:grid-cols-2">
      {confidence.verified.length > 0 && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2"><p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">Verified</p><ul className="mt-0.5 list-disc pl-5">{confidence.verified.map((item) => <li key={item}>{item}</li>)}</ul></div>}
      {confidence.missing.length > 0 && <div className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-2"><p className="text-xs font-semibold uppercase tracking-wide text-orange-800">Missing or unverified</p><ul className="mt-0.5 list-disc pl-5 text-orange-900">{confidence.missing.map((item) => <li key={item}>{item}</li>)}</ul>
        {/* The evidence upload sits with the list of what is missing, since that is what it supplies. */}
        {!resolved && attachmentNeeded && <div className="mt-2 flex justify-end">{attachButton}</div>}</div>}
    </div>}
    {(ai.state.result || ai.state.fallback || ai.state.error) && <div className="mt-3 rounded-xl border border-purple-200 bg-purple-50 p-3">
      <p className="flex flex-wrap items-center gap-2 font-black text-purple-900">AI suggestions <Badge tone="purple">Suggestion only</Badge></p>
      <CaseAnalysisResult analysis={ai} />
    </div>}
    {!confidence && review.length > 0 && <ul className="mt-2 list-disc pl-5 text-orange-900">{review.map((item) => <li key={item}>{item}</li>)}</ul>}
    {/* Expandable sections on the left, the actions on the right of the same row (they wrap below on narrow screens). */}
    <div className="mt-2 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div className="min-w-0 flex-1">
        {detail && <details className="mt-2"><summary className="cursor-pointer font-semibold">Priority score breakdown</summary><div className="mt-2 bg-surface"><PriorityBreakdown plan={detail} /></div></details>}
        {!resolved && <details className="mt-2"><summary className="cursor-pointer font-semibold">Correct incident category</summary>
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <label><span className="label">Category</span><select className="field" value={category} onChange={(event) => setCategory(event.target.value)}><option value="">Choose…</option>{incidentCategories.filter((item) => item !== incident.category && item !== "Other").map((item) => <option key={item}>{item}</option>)}</select></label>
          <Button variant="secondary" disabled={busy || !category} onClick={() => action("RECLASSIFY", category, true)}>Reclassify</Button>
        </div>
        <p className="mt-1 text-xs text-slate-600">Reclassifying supersedes any active plan and re-evaluates the options for the new category.</p>
        </details>}
      </div>
      {!resolved && (review.length > 0 || (attachmentNeeded && !missingBox)) && <div className="flex flex-wrap justify-end gap-2">
        {review.length > 0 && <Button variant="secondary" onClick={editFacts}>Correct case facts</Button>}
        {attachmentNeeded && !missingBox && attachButton}
      </div>}
    </div>
    {aiClassify && <AiCategorySuggestion key={incident.id} incidentId={incident.id} current={incident.category} busy={busy} apply={(next) => void action("RECLASSIFY", next, true)} />}
  </section>;
}

function CheckIcon({ status }: { status: string }) {
  const Icon = status === "PASS" ? CheckCircle2 : status === "FAIL" ? CircleX : CircleHelp;
  return <Icon aria-label={status === "PASS" ? "Passed" : status === "FAIL" ? "Failed" : "Unknown"} className={`mt-0.5 h-4 w-4 shrink-0 ${status === "PASS" ? "text-emerald-700" : status === "FAIL" ? "text-red-700" : "text-orange-700"}`} />;
}

function ChangePlan({ collapsed, children }: { collapsed: boolean; children: ReactNode }) {
  return collapsed ? <details className="rounded-lg border border-slate-200 p-3"><summary className="cursor-pointer font-semibold">Change this plan (replan, hold or reject)</summary><div className="mt-2 space-y-3">{children}</div></details>
    : <>{children}</>;
}

function OptionHeader({ panel, expanded, select, controls, children }: { panel?: boolean; expanded: boolean; select: () => void; controls: string; children: ReactNode }) {
  const style = "flex w-full items-start gap-3 p-3 text-left";
  return panel ? <div className={style}>{children}</div>
    : <button type="button" aria-expanded={expanded} aria-controls={controls} onClick={select} className={style}>{children}</button>;
}

function OptionCard({ option, confidence, expanded, panel, select, incident, detail, busy, action, retry, editFacts, isActive, otherActive, wasRejected, alternatives, chooseAlternative }: {
  option: OptionAssessment; confidence: ConfidenceState | null; expanded: boolean; panel?: boolean; select: () => void; incident: Incident; detail?: Recovery; busy: boolean; action: IncidentActions;
  retry: () => void; editFacts: () => void; isActive: boolean; otherActive: boolean; wasRejected: boolean; alternatives: OptionAssessment[]; chooseAlternative: (id: string) => void;
}) {
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const [driverId, setDriverId] = useState("");
  const [routeId, setRouteId] = useState("");
  // The person responsible is chosen by the operator: the current owner is preselected only if they are on the staff list.
  const [owner, setOwner] = useState<string>(isStaffMember(incident.assignedStaff) ? incident.assignedStaff : "");
  const resolved = incident.status === "RESOLVED";
  const life = detail?.lifecycle;
  const activeVersion = isActive ? life?.active : null;
  const approved = Boolean(activeVersion && activeVersion.status === "APPROVED");
  const accepted = Boolean(activeVersion && activeVersion.status === "ACCEPTED");
  const progress = resolutionProgress(incident.analysis.plan, incident.actions);
  const started = (life?.completed ?? []).some((id) => detail?.execution.find((step) => step.id === id)?.phase === "execute");
  const next = detail?.recovery.next;
  const isCase = option.kind === "case";
  const stageIndex = resolved && isActive ? 6 : !isActive ? (expanded ? 1 : 0) : !approved ? (accepted ? 2 : 1)
    : life?.executionStatus === "MONITORING" || next?.phase === "monitor" ? 5 : started ? 4 : 3;
  const compact = isActive && activeVersion ? approved ? next ? `Approved · Next: ${next.label}` : "Approved · all steps recorded" : "Accepted · awaiting approval"
    : wasRejected ? "Rejected previously" : null;

  // Server-side rules decide; these mirror them so the operator sees why an action is unavailable.
  const approveBlock = resolved ? "The case is resolved." : !detail ? "Operational evidence has not loaded. Feasibility is unknown."
    : isCase ? "Case actions are recorded directly, not approved as a recovery plan."
      : otherActive ? `Plan v${life?.active?.version} for another option is active. Replan or reject it first.`
        : accepted ? (life?.buttons.approve.enabled ? "" : life?.buttons.approve.reason || "Approval is blocked.")
          : approved ? "" : option.status !== "FEASIBLE" ? `${optionStatusLabels[option.status]}: ${option.reason}` : "";
  const uses = (view: string) => option.views.includes(view as never);
  const eligibleDrivers = detail && !activeVersion && (uses("drivers") || uses("transfer")) ? detail.candidates.drivers.filter(({ status }) => status === "ELIGIBLE") : [];
  const eligibleRoutes = detail && !activeVersion && uses("routes") ? detail.candidates.routes.filter(({ status }) => status === "ELIGIBLE") : [];
  const selection = detail?.feasibility.selection;

  const approve = async () => {
    if (!owner) return;
    const text = note.trim() || `Reviewed the evidence and approved option ${option.id} · ${option.name}.`;
    if (!window.confirm(`Approve option ${option.id} (${option.name}) for ${incident.incidentNumber} with ${owner} as the person responsible? The server re-checks feasibility. No work starts until you start it.`)) return;
    if (!accepted) {
      const override = { ...(driverId && driverId !== selection?.driverId ? { driverId } : {}), ...(routeId && routeId !== selection?.routeId ? { routeId } : {}) };
      const done = await action("ACCEPT_PLAN", JSON.stringify({ note: text, optionId: option.id, ...override }), true, true);
      if (!done) return;
    }
    await action("APPROVE_PLAN", JSON.stringify({ note: text, owner }), true, true);
  };
  const reject = () => action("REJECT_PLAN", JSON.stringify({ reason: reason.trim(), optionId: option.id }), true).then((done) => {
    if (done) { setReason(""); const alternative = alternatives.find(({ id }) => id !== option.id); if (alternative) chooseAlternative(alternative.id); }
  });
  const replan = () => isActive && activeVersion
    ? action("REPLAN", reason.trim() || `Replan requested from option ${option.id}.`, true)
    : alternatives[0] ? chooseAlternative(alternatives[0].id) : retry();
  const hold = () => action("ESCALATE", reason.trim() || note.trim() || `Held for dispatcher review on option ${option.id} · ${option.name}: ${option.status === "FEASIBLE" ? "operator decision" : option.reason}`, true);
  const caseAction = () => {
    if (!option.caseAction) return;
    const { action: key } = option.caseAction;
    if (key === "RECLASSIFY") return focusSection("assessment-title");
    if (key === "ASSIGN") return focusSection("case-controls");
    if (key === "ESCALATE") return hold();
    return action("REQUEST_INFORMATION", note.trim() || "Requested the missing incident information from the reporter.", true);
  };

  return <article id={`option-${option.id}`} tabIndex={-1} className={`decision-anchor rounded-xl border bg-surface text-sm ${expanded ? "border-brand-500 shadow-sm" : "border-slate-200"}`}>
    {/* In the detail panel the header is plain (no toggle); as a list card it expands and collapses. */}
    <OptionHeader panel={panel} expanded={expanded} select={select} controls={`option-${option.id}-detail`}>
      {!panel && <span aria-hidden="true" className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 ${expanded ? "border-brand-500" : "border-slate-300"}`}>{expanded && <span className="h-2.5 w-2.5 rounded-full bg-brand-500" />}</span>}
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-1.5">
          <b className="break-words">Option {option.id} · {option.name}</b>
          {option.recommended && <Badge tone="blue">Recommended</Badge>}
          <Badge tone={statusTone[option.status]}>{optionStatusLabels[option.status]}</Badge>
          <Badge tone={scoreTone(option.score.value)}>{option.score.value === null ? "Not scored" : `Readiness ${option.score.value}/100`}</Badge>
          {/* In the panel the AI Confidence box below carries the same badge. */}
          {confidence && !panel && <AiConfidenceBadge state={confidence} />}
          {compact &&<Badge tone={wasRejected && !isActive ? "red" : "green"}>{compact}</Badge>}
        </span>
        <span className="mt-1 block text-slate-700">{option.summary}</span>
        {option.impact && <span className="mt-1 block"><b>Impact:</b> {option.impact}</span>}
        {option.resources.length > 0 && <span className="mt-1 block"><b>Key resources:</b> {option.resources.join(" · ")}</span>}
        <span className="mt-1 block text-slate-600"><b>{option.status === "FEASIBLE" ? "Why" : "Why not"}:</b> {option.reason}</span>
        {option.score.value !== null && (panel
          ? <details className="mt-1 text-xs text-slate-600"><summary className="cursor-pointer font-semibold">Readiness breakdown</summary><p className="mt-1">{option.score.parts.map(({ label, points, max }) => `${label} ${points}/${max}`).join(" + ")} = {option.score.value}/100 · rule-based, not an AI estimate</p></details>
          : <span className="mt-1 block text-xs text-slate-600">
          <b>Readiness:</b> {option.score.parts.map(({ label, points, max }) => `${label} ${points}/${max}`).join(" + ")} = {option.score.value}/100 · rule-based, not an AI estimate
        </span>)}
      </span>
      {!panel && <ChevronDown aria-hidden="true" className={`mt-1 h-4 w-4 shrink-0 transition ${expanded ? "rotate-180" : ""}`} />}
    </OptionHeader>
    {expanded && <div id={`option-${option.id}-detail`} className="space-y-3 border-t p-3">
      {confidence && <AiConfidenceDetails state={confidence} />}
      <ol className="flex flex-wrap gap-1 text-xs" aria-label="Option lifecycle">{lifecycle.map((step, index) => <li key={step}>
        <span className={`inline-block rounded-full px-2 py-1 font-semibold ${index < stageIndex ? "bg-emerald-100 text-emerald-800" : index === stageIndex ? "bg-blue-100 text-blue-800" : "bg-slate-100 text-slate-500"}`}>{index + 1}. {step}</span>
      </li>)}</ol>
      {/* One column: the checks summary first, then the folded list of actions, so nothing floats in a half-empty column. */}
      <div className="space-y-2">
        <div className="space-y-1">
          <p><b>Checks:</b> {option.checks.filter(({ status }) => status === "PASS").length} of {option.checks.length} passed{option.checks.some(({ status }) => status === "FAIL") ? `, ${option.checks.filter(({ status }) => status === "FAIL").length} failed` : ""}{option.checks.some(({ status }) => status === "UNKNOWN") ? `, ${option.checks.filter(({ status }) => status === "UNKNOWN").length} unknown` : ""}</p>
          {option.checks.some(({ status, advisory }) => status !== "PASS" && !advisory) && <div><p className="font-semibold">Constraints and missing evidence</p>
            <ul className="list-disc pl-5">{option.checks.filter(({ status, advisory }) => status !== "PASS" && !advisory).map((check) => <li key={check.label}><b>{check.label}:</b> {check.detail}</li>)}</ul></div>}
          {/* Once approved, approval and the next action are settled and Execution below shows the next step, so only the checks line stays. */}
          {!approved && <p><b>Approval:</b> {option.approval}</p>}
          {!approved && <p><b>Next action:</b> {option.status === "FEASIBLE" ? "Ready for approval. Approval does not start work." : "Not ready: resolve the items above first."}</p>}
          {approved && !next && <p><b>Next action:</b> All plan steps are recorded; review the outcome and resolve.</p>}
        </div>
        <details open={!(isActive && approved)}><summary className="cursor-pointer font-semibold">Operational actions ({option.steps.length})</summary>
          <ol className="mt-1 list-decimal space-y-0.5 pl-5">{option.steps.map((step) => <li key={step.id}>{step.label}{step.optional ? " (conditional)" : ""} <span className="text-xs text-slate-500">· {step.phase}</span></li>)}</ol>
        </details>
      </div>

      {!resolved && !approved && !isCase && <div className="space-y-2">
        {(eligibleDrivers.length > 1 || eligibleRoutes.length > 1) && option.status === "FEASIBLE" && !otherActive && <div className="grid gap-2 sm:grid-cols-2">
          {eligibleDrivers.length > 1 && <label><span className="label">Driver (eligible only)</span><select className="field" value={driverId || selection?.driverId || ""} onChange={(event) => setDriverId(event.target.value)}>
            {eligibleDrivers.map((driver) => <option key={driver.id} value={driver.id}>{driver.id} · {driver.vehicleId} · {driver.remainingKg} kg free</option>)}</select></label>}
          {eligibleRoutes.length > 1 && <label><span className="label">Route (eligible only)</span><select className="field" value={routeId || selection?.routeId || ""} onChange={(event) => setRouteId(event.target.value)}>
            {eligibleRoutes.map((route) => <option key={route.id} value={route.id}>{route.id} · {route.spec?.minutes ?? "?"} min</option>)}</select></label>}
        </div>}
        <label className="block sm:max-w-xs"><span className="label">Person responsible (required to approve)</span>
          <select className="field" value={owner} onChange={(event) => setOwner(event.target.value)} aria-describedby={owner ? undefined : `owner-${option.id}-hint`}>
            <option value="">Choose a person</option>
            {staffMembers.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
          {!owner && <span id={`owner-${option.id}-hint`} className="mt-0.5 block text-xs text-slate-600">Choose who is responsible for this plan before approving.</span>}
        </label>
        <label className="block"><span className="label">Decision note (optional)</span><textarea className="field min-h-16" maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Why this option is the right decision" /></label>
      </div>}
      {/* Before approval these are the decision; after approval they are exceptions, so they fold away under one line. */}
      <ChangePlan collapsed={approved}>
      {!resolved && <label className="block"><span className="label">Reason (required to reject; used for replan or hold)</span><input className="field" maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="e.g. Customer prefers pickup; driver no longer available" /></label>}

      {!resolved && <div className="flex flex-wrap gap-2">
        {isCase && option.caseAction ? <Button disabled={busy} onClick={caseAction}>{option.caseAction.label}</Button>
          : !approved && <Button data-tour={option.recommended || isActive ? "logistics-actions" : undefined} disabled={busy || Boolean(approveBlock) || !owner}
            title={approveBlock || (!owner ? "Choose the person responsible first." : undefined)} onClick={approve}>Approve selected plan</Button>}
        {!isCase && <Button variant="secondary" disabled={busy || !reason.trim() || approved || otherActive || life?.buttons.reject.enabled === false}
          title={approved ? "An approved plan is replanned, not rejected." : otherActive ? "Another option's plan is active." : life?.buttons.reject.enabled === false ? life.buttons.reject.reason : !reason.trim() ? "Enter a reason first." : undefined} onClick={reject}>Reject option</Button>}
        <Button variant="secondary" disabled={busy} onClick={replan}>{isActive && activeVersion ? "Replan" : "Choose alternative"}</Button>
        <Button variant="secondary" disabled={busy || incident.status === "ESCALATED"} onClick={hold}>Hold / escalate</Button>
        {(option.status === "REQUIRES_VERIFICATION" || option.status === "UNKNOWN") && <Button variant="ghost" onClick={retry}><RefreshCw aria-hidden="true" className="h-4 w-4" /> Verify / refresh evidence</Button>}
        {(option.status === "REQUIRES_VERIFICATION" || option.status === "UNKNOWN") && incident.analysis.review.length > 0 && <Button variant="ghost" onClick={editFacts}>Complete case facts</Button>}
      </div>}
      {!resolved && approveBlock && !isCase && !approved && <p className="text-xs text-slate-600">Approval unavailable: {approveBlock}</p>}
      {!resolved && <p className="text-xs text-slate-600">Reject records the reason, keeps the incident open and does not undo confirmed operations. Replan refreshes the evidence, creates a new plan version and requires fresh approval; executed steps stay recorded.{alternatives.length ? ` Feasible alternatives: ${alternatives.map(({ id, name }) => `${id} ${name}`).join(", ")}.` : ""}</p>}
      </ChangePlan>

      {isActive && (approved || progress.approved) && <div className="space-y-2">
        <p className="font-semibold">Execution</p>
        <ExecutionSteps key={incident.category} incident={incident} busy={busy} onAction={action} detailed={detail} />
        {!progress.next && <ResolvePanel incident={incident} busy={busy} action={action} />}
      </div>}
      {!isActive && !approved && incident.analysis.plan.checks.length > 0 && <details><summary className="cursor-pointer font-semibold">Execution steps of the current plan</summary><div className="mt-2">
        <ExecutionSteps key={incident.category} incident={incident} busy={busy} onAction={action} detailed={detail} /></div></details>}
    </div>}
  </article>;
}

function ResolvePanel({ incident, busy, action }: { incident: Incident; busy: boolean; action: IncidentActions }) {
  const [notes, setNotes] = useState(incident.resolutionNotes || "");
  if (incident.status === "RESOLVED") return null;
  return <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
    <label className="block"><span className="label">Verified outcome</span><textarea className="field min-h-16" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Record the confirmed delivery or closure evidence" /></label>
    <Button className="mt-2" disabled={busy || !notes.trim()} onClick={() => action("RESOLVE", notes, true)}>Resolve incident</Button>
  </div>;
}

function Feasibility({ detail, option, isActive, refresh }: { detail?: Recovery; option?: OptionAssessment; isActive: boolean; refresh: () => Promise<unknown> }) {
  // Always starts collapsed to one summary line (checks passed + status badge); open it for the full list.
  const passed = option?.checks.filter(({ status }) => status === "PASS").length ?? 0;
  return <details className="group rounded-xl border border-slate-200 p-4 text-sm">
    <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
      <h4 id="feasibility-title" className="flex items-center gap-2 text-lg font-black"><ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 -rotate-90 transition group-open:rotate-0" /><Gauge aria-hidden="true" className="h-5 w-5 shrink-0 text-brand-600" /> Resource &amp; recovery feasibility</h4>
      {option && <span className="flex flex-wrap items-center gap-2"><span className="text-slate-600">{passed} of {option.checks.length} checks passed</span><Badge tone={statusTone[option.status]}>Option {option.id} · {optionStatusLabels[option.status]}</Badge></span>}
    </summary>
    <div className="mt-3 space-y-3">
    {!option ? <p>No recovery option applies until the case facts are complete.</p> : <>
      <p className="text-slate-600">Checks for <b>Option {option.id} · {option.name}</b>. Unknown means the evidence is missing, not that the option failed.</p>
      <ul className="divide-y rounded-lg border">{option.checks.map((check) => <li key={check.label} className="flex gap-2 p-2">
        <CheckIcon status={check.status} />
        <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><b>{check.label}</b>
          <Badge tone={check.status === "PASS" ? "green" : check.status === "FAIL" ? "red" : "orange"}>{check.status === "PASS" ? "Pass" : check.status === "FAIL" ? check.search ? "None found" : "Fail" : check.advisory ? "Confirmed at execution" : "Unknown"}</Badge></div>
          <p className="break-words text-slate-700">{check.detail}</p></div>
      </li>)}</ul>
    </>}
    {detail && option && <>
      <CandidateComparison plan={detail} show={{ drivers: option.views.includes("drivers") || option.views.includes("transfer"), routes: option.views.includes("routes") }} />
      <ResourcePanels plan={detail} views={option.views} />
      {isActive ? <FeasibilityPanel plan={detail} /> : <details><summary className="cursor-pointer font-semibold">Current plan feasibility checklist</summary><div className="mt-2"><FeasibilityPanel plan={detail} /></div></details>}
      <DriverAvailabilityDemo plan={detail} onChanged={refresh} />
    </>}
    {!detail && <p id="logistics-feasibility" data-tour="logistics-feasibility" className="decision-warning">Feasibility: UNKNOWN. Operational evidence is unavailable, so no resource is shown and resource-dependent execution is blocked.</p>}
    </div>
  </details>;
}

function CaseControls({ incident, busy, action }: { incident: Incident; busy: boolean; action: IncidentActions }) {
  const [staff, setStaff] = useState(incident.assignedStaff || "Aina Rahman");
  const [priority, setPriority] = useState(incident.analysis.priority);
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState(incident.resolutionNotes || "");
  const resolved = incident.status === "RESOLVED";
  return <details id="case-controls" tabIndex={-1} className="decision-anchor rounded-xl border border-slate-200 p-4 text-sm">
    <summary className="cursor-pointer font-bold">Assignment, priority and case notes</summary>
    <div className="mt-2 space-y-3">
      <div className="flex flex-wrap items-end gap-2"><label><span className="label">Person responsible</span><select className="field" value={staff} onChange={(event) => setStaff(event.target.value)}>{[...new Set([staff, "Aina Rahman", "Daniel Lim", "Farah Hassan"])].map((name) => <option key={name}>{name}</option>)}</select></label><Button disabled={busy || resolved} variant="secondary" onClick={() => action("ASSIGN", staff, true)}><UserRoundCheck className="h-4 w-4" /> Assign</Button></div>
      <div className="flex flex-wrap items-end gap-2"><label><span className="label">Case priority</span><select className="field" value={priority} onChange={(event) => setPriority(event.target.value)}>{Object.keys(incidentPriorityRank).map((item) => <option key={item} value={item}>{label(item)}</option>)}</select></label><label className="min-w-0 flex-1"><span className="label">Priority reason</span><input className="field" value={reason} onChange={(event) => setReason(event.target.value)} /></label><Button disabled={busy || resolved || !reason.trim() || incident.analysis.plan.checks.length > 0} variant="secondary" onClick={() => action("PRIORITY", `${priority}\n${reason}`, true)}>Save priority</Button></div>
      <label className="block"><span className="label">Case notes</span><textarea className="field min-h-16" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Record verified facts" /></label>
      <div className="flex flex-wrap gap-2"><Button disabled={busy || !notes.trim()} variant="secondary" onClick={() => action("NOTES", notes)}>Save notes</Button>{resolved && <Button variant="secondary" disabled={busy || !notes.trim()} onClick={() => action("REOPEN", notes, true)}>Reopen with reason</Button>}</div>
    </div>
  </details>;
}

const historyLabels: Record<string, string> = {
  ACCEPT_PLAN: "Option selected and accepted", APPROVE_PLAN: "Plan approved", REJECT_PLAN: "Option rejected", REPLAN: "Replanned", REVALIDATION_FAILED: "Execution blocked by revalidation",
  ESCALATE: "Held / escalated", RESOLVE: "Resolved", REOPEN: "Reopened", GENERATE_DRAFT: "Customer draft generated", DRAFT_MESSAGE: "Customer draft saved", APPROVE_DRAFT: "Customer draft approved",
  EDIT_CASE: "Case facts corrected", RECLASSIFY: "Category corrected", ASSIGN: "Assigned", PRIORITY: "Priority changed", NOTES: "Notes saved", STATUS: "Status changed",
};
const stepKey = (id: string) => id.replace(/_FAILED$/, "");

function ActionHistory({ incident, detail }: { incident: Incident; detail?: Recovery }) {
  const steps = new Map((detail?.execution ?? []).map((step) => [step.id, step]));
  const versions = detail?.lifecycle.versions ?? [];
  const entries = [...incident.actions].sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  const pending = (detail?.execution ?? []).filter(({ state }) => state !== "Confirmed" && state !== "Closed");
  return <details className="rounded-xl border border-slate-200 p-4 text-sm">
    <summary className="cursor-pointer font-bold">Action history ({entries.length + 2})</summary>
    <ol className="mt-2 divide-y">
      {entries.map((entry, index) => {
        const failed = /_FAILED$/.test(entry.actionType) || entry.actionType === "REVALIDATION_FAILED";
        const step = steps.get(stepKey(entry.actionType));
        const key = (entry.actionKey ?? step?.action?.key) as ActionKey | undefined;
        const evidence = key && actionRegistry[key] ? actionRegistry[key].evidence : null;
        const lifecycleAction = ["ACCEPT_PLAN", "APPROVE_PLAN", "REJECT_PLAN", "REPLAN"].includes(entry.actionType);
        const title = historyLabels[entry.actionType] ?? (step ? `${failed ? "Step failed" : "Step completed"}: ${step.label}` : label(entry.actionType));
        const mode = entry.simulated ? "Demo system (simulated)" : step ? "Recorded by operator" : lifecycleAction ? "Decision" : "Case record";
        return <li key={entry.id ?? `${entry.actionType}-${index}`} className="py-2">
          <div className="flex flex-wrap items-center gap-1.5"><b>{title}</b>
            <Badge tone={failed ? "red" : entry.approvalState === "PENDING" ? "orange" : "green"}>{failed ? "Failed / blocked" : entry.approvalState === "PENDING" ? "Pending" : "Recorded"}</Badge>
            {entry.planVersion != null && <Badge tone="blue">Plan v{entry.planVersion}</Badge>}
            <Badge>{mode}</Badge>
          </div>
          <p className="text-xs text-slate-500">{entry.createdAt ? formatDate(entry.createdAt) : "Time not recorded"} · Actor: {entry.actionType === "REVALIDATION_FAILED" ? "Server revalidation" : "Logistics demo operator"}</p>
          <p className={`break-words ${failed ? "text-red-800" : ""}`}>{entry.details.replace(/^v\d+:[^\n]+\n/, "")}</p>
          {evidence && <p className="text-xs text-slate-600">Evidence reference: {evidence}</p>}
        </li>;
      })}
      <li className="py-2"><b>Analysed</b> <Badge>System</Badge><p className="text-xs text-slate-500">{formatDate(incident.analysis.analysedAt)} · {incident.analysis.provider} analysis</p><p>{incident.analysis.next}</p></li>
      <li className="py-2"><b>Detected / imported</b> <Badge>System</Badge><p className="text-xs text-slate-500">{formatDate(incident.createdAt)} · {incident.analysis.source}</p></li>
    </ol>
    {pending.length > 0 && <div className="mt-2 rounded-lg bg-slate-50 p-2"><p className="font-semibold">Pending steps</p>
      <ul className="list-disc pl-5">{pending.map((step) => <li key={step.id}>{step.label} · {step.state}{step.blockers.length ? ` · ${step.blockers.join(" ")}` : ""}</li>)}</ul></div>}
    {versions.length > 0 && <div className="mt-2"><p className="font-semibold">Plan versions</p>
      <ul className="divide-y">{versions.map((version) => <li key={version.id} className="py-1"><b>v{version.version}</b> · {label(version.status)} · {version.strategy}
        {version.decisionReason && <span className="block text-slate-600">{version.decisionReason}</span>}
        <span className="block text-xs text-slate-500">{[version.acceptedAt && `Accepted ${formatDate(version.acceptedAt)}`, version.approvedAt && `Approved ${formatDate(version.approvedAt)}`, version.closedAt && `Closed ${formatDate(version.closedAt)}`].filter(Boolean).join(" · ")}</span></li>)}</ul></div>}
  </details>;
}

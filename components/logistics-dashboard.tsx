"use client";

import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock3, FileUp, RefreshCw, Truck, UserRoundCheck } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { parseCsv } from "@/lib/csv";
import { guideSampleEvent, type GuideSampleRequest } from "@/lib/workspace-guide";
import { ContextHelp } from "./context-help";
import { incidentCategories, resolutionProgress } from "@/lib/resolution-plan";
import { incidentPriorityRank, rankIncidents } from "@/lib/incident-analysis";
import { formatDate } from "@/lib/utils";
import type { BootstrapData } from "./logiwise-app";
import { FleetSummary, ResolutionPlan, type FleetView } from "./resolution-plan";
import { Badge, Button, Empty, focusSection } from "./ui";
import { WorkflowSteps } from "./workflow-steps";
import { sourceEvidence } from "@/lib/recovery-evidence";
import { RecoveryDetails, useRecoveryDetails } from "./detailed-recovery";
import { CustomerCommunicationPanel } from "./customer-communication";
import { useAssistantRecord } from "./assistant-workspace";

type Incident = BootstrapData["incidents"][number];
type ImportReport = { imported: number; duplicate: number; invalid: number; incidents: { id: string }[]; rows: { row: number; status: string; note: string; incidentNumber?: string; priority?: string }[] };
type IncidentActions = (name: string, value: string, protectedAction?: boolean) => Promise<Incident | undefined>;
const priorities = Object.keys(incidentPriorityRank);
const categories = [...incidentCategories];
const label = (value: string) => value.toLowerCase().replaceAll("_", " ").replace(/^./, (char) => char.toUpperCase());
const priorityOf = (incident: Incident) => incident.analysis.priority;

async function json<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || "The service could not complete the request.");
  return data;
}

export function LogisticsDashboard({ data, refresh }: { data: BootstrapData; refresh: () => Promise<BootstrapData | undefined> }) {
  const [selectedId, setSelectedId] = useState("");
  const [stage, setStage] = useState(1);
  const [showCase, setShowCase] = useState(false);
  const [search, setSearch] = useState("");
  const [priority, setPriority] = useState("ALL");
  const [status, setStatus] = useState("ALL");
  const [batch, setBatch] = useState<string[]>([]);
  const [sort, setSort] = useState("priority");
  const [manual, setManual] = useState(false);
  const [intakeCategory, setIntakeCategory] = useState("Delay");
  const [preview, setPreview] = useState<{ rows?: unknown[]; file?: File; report: ImportReport }>();
  const [report, setReport] = useState<ImportReport>();
  const [fleet, setFleet] = useState<FleetView>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const week = useMemo(() => {
    const end = new Date();
    end.setUTCHours(0, 0, 0, 0);
    return Array.from({ length: 7 }, (_, index) => {
      const key = new Date(end.getTime() - (6 - index) * 86400000).toISOString().slice(0, 10);
      return {
        day: key.slice(5),
        imported: data.incidents.filter((incident) => incident.createdAt.slice(0, 10) === key).length,
        resolved: data.incidents.filter((incident) => incident.actions.some((action) => action.actionType === "RESOLVE" && action.createdAt?.slice(0, 10) === key)).length,
      };
    });
  }, [data.incidents]);

  const queue = useMemo(() => rankIncidents(data.incidents.filter((incident) => !batch.length || batch.includes(incident.incidentNumber))), [data.incidents, batch]);
  const ranks = useMemo(() => new Map(queue.map((incident, index) => [incident.id, index + 1])), [queue]);
  const incidents = useMemo(() => {
    const filtered = queue.filter((incident) => {
    const keyword = `${incident.incidentNumber} ${incident.trackingId} ${incident.category} ${incident.assignedStaff || ""}`.toLowerCase();
      return keyword.includes(search.trim().toLowerCase()) && (priority === "ALL" || priorityOf(incident) === priority) && (status === "ALL" || incident.status === status);
    });
    return sort === "updated" ? filtered.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) : filtered;
  }, [queue, search, priority, status, sort]);
  const selected = data.incidents.find((incident) => incident.id === selectedId);
  const assistantCase = showCase ? selected : undefined;
  useAssistantRecord(assistantCase?.id, assistantCase?.incidentNumber);
  const pick = (id: string) => {
    setSelectedId(id);
    setStage(2);
    setShowCase(true);
    setFleet(undefined);
    setError("");
    setNotice("");
    focusSection("incident-title");
  };
  useEffect(() => {
    const navigate = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      if (id === "incident-queue" || id === "overview") {
        setShowCase(false);
        setStage(id === "overview" ? 1 : 2);
        focusSection(id);
      }
    };
    window.addEventListener("logiwise-navigation", navigate);
    return () => window.removeEventListener("logiwise-navigation", navigate);
  }, []);

  const run = async (work: () => Promise<void>) => {
    setBusy(true); setError(""); setNotice("");
    try { await work(); } catch (problem) { setError(problem instanceof Error ? problem.message : "Action failed."); }
    finally { setBusy(false); }
  };
  const sendIncidents = (payload: unknown, signal?: AbortSignal) => json<ImportReport>("/api/incidents", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), signal,
  });
  const openGuideSample = useEffectEvent(async ({ role, signal, respond }: GuideSampleRequest) => {
    if (role !== "LOGISTICS" || signal.aborted) return;
    if (busy) { respond({ error: "An incident action is in progress. Retry the sample when it finishes." }); return; }
    const findBreakdown = (workspace?: BootstrapData) => workspace?.incidents.find(({ incidentNumber }) => incidentNumber === "ST-INC-BRK-07");
    setBusy(true);
    try {
      let incident = findBreakdown(data);
      if (!incident) {
        await sendIncidents({ source: "PLAYBOOK_DEMO" }, signal);
        if (!signal.aborted) incident = findBreakdown(await refresh());
      }
      if (signal.aborted) return;
      if (!incident) { respond({ error: "The synthetic breakdown case is unavailable. Retry or select an incident from the queue." }); return; }
      pick(incident.id);
      respond({});
    } catch {
      if (!signal.aborted) respond({ error: "The sample incident could not be loaded. Retry or select an existing incident." });
    } finally {
      setBusy(false);
    }
  });
  useEffect(() => {
    const sample = (event: Event) => { void openGuideSample((event as CustomEvent<GuideSampleRequest>).detail); };
    window.addEventListener(guideSampleEvent, sample);
    return () => window.removeEventListener(guideSampleEvent, sample);
  }, []);

  const sendPdf = (file: File, isPreview: boolean) => {
    const body = new FormData();
    body.set("file", file);
    body.set("preview", String(isPreview));
    return json<ImportReport>("/api/incidents", { method: "POST", body });
  };
  const submit = (payload: { source?: string; file?: File; rows?: unknown[] } | Record<string, FormDataEntryValue>) => run(async () => {
    const result = payload.file instanceof File ? await sendPdf(payload.file, false) : await sendIncidents(payload);
    setReport(result); setPreview(undefined);
    if (result.incidents.length) {
      await refresh();
      setManual(false); setSearch(""); setPriority("ALL"); setStatus("ALL");
      const batchImport = payload.file instanceof File || Array.isArray(payload.rows) || ["PLAYBOOK_DEMO", "REFERENCE_DEMO", "OPS_DEMO"].includes(String(payload.source || ""));
      setBatch(batchImport ? result.rows.flatMap((row) => row.incidentNumber ? [row.incidentNumber] : []) : []);
      if (!batchImport) pick(result.incidents[0].id);
      else { setSelectedId(""); setShowCase(false); setStage(2); focusSection("incident-queue"); }
    }
    setNotice(`${result.imported} imported · ${result.duplicate} duplicate · ${result.invalid} invalid`);
  });
  const previewFile = (file: File) => run(async () => {
    if (!/\.csv$/i.test(file.name) || file.size > 1024 * 1024) throw new Error("Choose a CSV file up to 1 MB.");
    const parsed = parseCsv(await file.text(), []);
    const rows = parsed.map(({ values, error }) => error ? { incidentNumber: values.incidentNumber } : values);
    const result = await sendIncidents({ rows, preview: true });
    setPreview({ rows, report: { ...result, rows: result.rows.map((row, i) => ({ ...row, note: parsed[i]?.error || row.note })) } });
  });
  const previewPdf = (file: File) => run(async () => setPreview({ file, report: await sendPdf(file, true) }));
  const action: IncidentActions = async (name, value, protectedAction = false) => {
    if (!selected) return;
    if (!value.trim()) { setError("Enter a finding or reason."); return; }
    const specific = ["REASSIGN_DRIVER", "REROUTE", "PRIORITISE_HUB_QUEUE", "RECORD_SLA_ESCALATION", "SCHEDULE_REDELIVERY", "ARRANGE_PICKUP", "ARRANGE_RETURN"].includes(name);
    if (protectedAction && !window.confirm(`Confirm ${label(name).toLowerCase()} for ${selected.incidentNumber}${specific ? ` using ${value}` : ""}?`)) return;
    let updated: Incident | undefined;
    await run(async () => {
      try {
        updated = await json<Incident>(`/api/incidents/${selected.id}`, {
          method: "PATCH", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: name, value, approved: protectedAction }),
        });
      } catch (problem) {
        await refresh();
        throw problem;
      }
      await refresh();
      setNotice("Case history and audit trail updated.");
    });
    return updated;
  };

  const attach = (file: File) => run(async () => {
    if (!selected) return;
    const body = new FormData();
    body.set("file", file);
    await json(`/api/incidents/${selected.id}/evidence`, { method: "POST", body });
    await refresh();
    setNotice("Evidence attached to the case.");
  });
  const pending = data.incidents.filter((incident) => {
    if (incident.status === "RESOLVED") return false;
    const progress = resolutionProgress(incident.analysis.plan, incident.actions);
    return !progress.approved || Boolean(progress.next);
  }).length;
  return <div className="mx-auto max-w-[1500px] space-y-5">
    <header id="overview" data-tour="logistics-overview" tabIndex={-1} className="decision-anchor">
      <p className="text-sm font-semibold text-slate-600">SwiftTrack Logistics · Demo Mode</p>
      <h2 className="text-2xl font-black sm:text-3xl">Delivery Exception Management</h2>
    </header>
    <WorkflowSteps labels={["Import / Sync", "Analyse & Plan", "Approve, Execute & Monitor"]} current={stage} canAct={Boolean(showCase && selected)} choose={(step) => {
      if (step === 1) { setShowCase(false); setStage(1); focusSection("single-incident"); }
      else if (selected && showCase) { setStage(step); focusSection(step === 3 ? "recovery-approval" : "incident-title"); }
      else { setStage(2); focusSection("incident-queue"); }
    }} />
    <section className={`grid grid-cols-2 gap-3 xl:grid-cols-4 ${showCase && selected ? "hidden xl:grid" : ""}`} aria-label="Operations summary">
      {[
        ["Open incidents", data.incidents.filter((i) => i.status !== "RESOLVED").length, AlertTriangle],
        ["High priority", data.incidents.filter((i) => priorityOf(i) === "HIGH" && i.status !== "RESOLVED").length, AlertTriangle],
        ["SLA at risk", data.incidents.filter((i) => i.slaRisk === "AT_RISK" && i.status !== "RESOLVED").length, Clock3],
        ["Recovery actions pending", pending, CheckCircle2],
      ].map(([title, value, Icon]) => {
        const MetricIcon = Icon as typeof AlertTriangle;
        return <div className="card flex min-w-0 items-start gap-2 p-3 sm:p-4" key={String(title)}><MetricIcon aria-hidden="true" className="mt-1 hidden h-5 w-5 shrink-0 text-brand-600 sm:block" /><div><p className="text-sm font-semibold text-slate-600">{String(title)}</p><p className="text-2xl font-black">{String(value)}</p></div></div>;
      })}
    </section>
    {!(showCase && selected) && (error || notice) && <p role={error ? "alert" : "status"} className={`rounded-xl border p-3 text-sm font-semibold ${error ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>{error || notice}</p>}
    {!(showCase && selected) && <section id="single-incident" data-tour="logistics-import" tabIndex={-1} className="card decision-anchor space-y-3 p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-2" id="batch-import">
        <Button disabled={busy} variant="secondary" onClick={() => submit({ source: "PLAYBOOK_DEMO" })}><RefreshCw className="h-4 w-4" /> Sync demo incidents</Button>
        <Button disabled={busy} variant="secondary" onClick={() => setManual(!manual)}>Add single incident</Button>
      </div>
      <details className="text-sm"><summary className="cursor-pointer font-semibold">Import files or load sample incidents</summary>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button disabled={busy} variant="secondary" onClick={() => submit({ source: "SAMPLE" })}>Try a sample incident</Button>
          <Button disabled={busy} variant="secondary" onClick={() => submit({ source: "REFERENCE_DEMO" })}>Load PartyRock 10-case queue</Button>
          <Button disabled={busy} variant="secondary" onClick={() => submit({ source: "DAMAGE_DEMO" })}>Try reported damage</Button>
          <Button disabled={busy} variant="secondary" onClick={() => submit({ source: "OPS_DEMO" })}>Load advanced recovery demos</Button>
          <label className="upload-control"><FileUp className="h-4 w-4" /> Import incident CSV<input className="sr-only" disabled={busy} type="file" accept=".csv,text/csv" onChange={(event) => { const file = event.target.files?.[0]; if (file) void previewFile(file); event.target.value = ""; }} /></label>
          <label className="upload-control"><FileUp className="h-4 w-4" /> Import incident PDF<input className="sr-only" disabled={busy} type="file" accept=".pdf,application/pdf" onChange={(event) => { const file = event.target.files?.[0]; if (file) void previewPdf(file); event.target.value = ""; }} /></label>
        </div>
      </details>
      {manual && <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); const payload = Object.fromEntries(new FormData(event.currentTarget)); void submit(payload); }}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Input name="incidentNumber" title="Incident ID (optional)" /><Input name="trackingId" title="Shipment / tracking ID (if known)" />
          <label><span className="label">Issue type</span><select name="category" className="field" value={intakeCategory} onChange={(event) => setIntakeCategory(event.target.value)}>{categories.map((value) => <option key={value}>{value}</option>)}</select></label>
          <Input name="shipmentStatus" title="Current shipment status (if known)" /><Input name="customerImpact" title="Customer impact (optional)" />
          <Input name="slaHours" title="SLA hours remaining (optional)" type="number" />
          <label className="sm:col-span-2"><span className="label">Incident description</span><textarea name="description" className="field min-h-20" required minLength={8} /></label>
          <label><span className="label">Evidence or source note (optional)</span><textarea name="evidenceNote" className="field min-h-20" maxLength={2000} /></label>
          {["Vehicle breakdown", "Driver unavailable"].includes(intakeCategory) && <label><span className="label">Affected SwiftTrack vehicle</span><select name="affectedVehicleId" className="field"><option value="">Use tracking ID only</option><option value="ST-VAN-07">DEMO V07 · available breakdown case</option></select></label>}
        </div>
        <div className="flex gap-2"><Button type="submit" loading={busy}>Analyse incident</Button><Button type="button" variant="secondary" onClick={() => setManual(false)}>Cancel</Button></div>
      </form>}
      {(preview || report && stage === 1) && <div className="rounded-xl bg-slate-50 p-4"><h4 className="font-bold">{preview ? "Batch import preview" : "Import report"}</h4>
        <ul className="my-2 max-h-52 overflow-auto text-sm">{(preview?.report.rows || report?.rows)?.map((row) => <li className="border-b py-1" key={row.row}>Record {row.row} · {label(row.status)} · {row.note}</li>)}</ul>
        <div className="flex gap-2">{preview && <Button disabled={busy} onClick={() => submit({ rows: preview.rows, file: preview.file })}>Confirm import</Button>}<Button variant="secondary" onClick={() => { setPreview(undefined); setReport(undefined); }}>Close report</Button></div>
      </div>}
    </section>}
    <div className={showCase && selected ? "decision-layout" : ""}>
      <section id="incident-queue" tabIndex={-1} aria-labelledby="incident-queue-title" className={`card h-fit min-w-0 decision-anchor ${showCase && selected ? "hidden xl:block" : ""}`}>
        <div className="space-y-3 border-b p-4"><h3 id="incident-queue-title" data-tour="logistics-queue" className="text-xl font-black">AI-Prioritised Incident Queue</h3>
          <div className="flex flex-wrap gap-2"><input className="field w-auto max-w-full" aria-label="Search cases" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search cases" /><select className="field w-auto" aria-label="Filter priority" value={priority} onChange={(event) => setPriority(event.target.value)}><option value="ALL">All priorities</option>{priorities.map((item) => <option key={item}>{item}</option>)}</select><select className="field w-auto" aria-label="Filter status" value={status} onChange={(event) => setStatus(event.target.value)}><option value="ALL">All statuses</option>{["OPEN", "IN_PROGRESS", "ESCALATED", "RESOLVED"].map((item) => <option key={item} value={item}>{label(item)}</option>)}</select><select className="field w-auto" aria-label="Sort incidents" value={sort} onChange={(event) => setSort(event.target.value)}><option value="priority">Priority order</option><option value="updated">Recently updated</option></select></div>
          <div className="flex flex-wrap items-center gap-2" aria-label="Priority queue counts"><Badge>Total {incidents.length}</Badge>{priorities.map((item) => <Badge key={item} tone={item === "HIGH" ? "red" : item === "MEDIUM" ? "orange" : item === "LOW" ? "green" : "purple"}>{item === "REQUIRES_REVIEW" ? "Review" : label(item)} {incidents.filter((entry) => priorityOf(entry) === item).length}</Badge>)}
            {batch.length > 0 && <button className="text-sm font-bold underline" onClick={() => setBatch([])}>Show all cases</button>}
          </div>
        </div>
        {incidents.length ? <ul className="divide-y p-2">{incidents.map((item) => <li key={item.id}>
          <button type="button" aria-current={showCase && selectedId === item.id ? "true" : undefined} disabled={busy} className="decision-row" onClick={() => pick(item.id)}>
            <span className="flex flex-wrap items-center justify-between gap-2"><strong>{ranks.get(item.id)} · {item.incidentNumber}</strong><Priority value={priorityOf(item)} /></span>
            <span className="block text-sm text-slate-600">{item.category} · {label(item.status)}</span>
            <span className="block text-sm text-slate-600">{item.affectedVehicleId ? "Affected load listed in recovery plan" : item.trackingId ? `Tracking case ${item.trackingId}` : "Affected shipments unverified"}</span>
            <span className="block text-sm">{item.analysis.priorityReason}</span>
            <span className="block text-sm font-semibold text-orange-900">{item.analysis.plan.title}</span>
          </button>
        </li>)}</ul> : <div className="p-4"><Empty>{data.incidents.length ? "No incidents match these filters." : "Load demo incidents or import a CSV or PDF to begin."}</Empty></div>}
      </section>
      {showCase && selected && <section id="case-management" className="card min-w-0 decision-anchor p-3 sm:p-5" aria-labelledby="incident-title">
        <IncidentDetails key={selected.id} incident={selected} busy={busy} action={action} attach={attach} refresh={refresh} stage={stage}
          error={error} notice={notice} advance={() => { setStage(3); focusSection("recovery-approval"); }} back={() => { setStage(2); setShowCase(false); focusSection("incident-queue"); }} />
      </section>}
    </div>
    <details id="case-history" className="card scroll-mt-24 p-5"><summary className="cursor-pointer font-black">Case history</summary>
      <ul className="mt-3 divide-y">{data.incidents.filter((item) => item.actions.length).slice(0, 10).map((item) => <li key={item.id} className="py-2"><Button variant="ghost" onClick={() => pick(item.id)}>{item.incidentNumber} · {item.category}</Button> <span className="text-sm text-slate-600">{label(item.actions[0].actionType)}</span></li>)}</ul>
    </details>
    <details id="driver-fleet" className="card scroll-mt-24 p-5"><summary className="cursor-pointer font-black">Team & drivers</summary>
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-xl font-black">SwiftTrack demo fleet</h3><Button disabled={busy} variant="secondary" onClick={() => run(async () => setFleet(await json(selected ? `/api/fleet?case=${encodeURIComponent(selected.id)}` : "/api/fleet")))}><Truck className="h-4 w-4" /> Load fleet for selected case</Button></div>
      <div className="mt-3">{fleet ? <FleetSummary fleet={fleet} /> : <p className="text-sm text-slate-600">View affected shipments, driver availability, and remaining payload for the selected case.</p>}</div>
    </details>
    <details className="card scroll-mt-24 p-5" id="analytics"><summary className="cursor-pointer font-black">Analytics · Case activity</summary><p className="mb-4 text-sm text-slate-600">Persisted imports and resolutions over the last seven days (UTC).</p><div className="h-56"><ResponsiveContainer width="100%" height="100%"><AreaChart data={week}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="day" /><YAxis allowDecimals={false} /><Tooltip /><Area dataKey="imported" stroke="#ff6417" fill="#ff6417" fillOpacity={0.15} /><Area dataKey="resolved" stroke="#059669" fill="#059669" fillOpacity={0.12} /></AreaChart></ResponsiveContainer></div></details>
    <details className="card scroll-mt-24 p-5" id="settings"><summary className="cursor-pointer font-black">Settings & integrations</summary><p className="text-sm text-slate-600">SwiftTrack Logistics · Operations demo role · Local SQLite persistence · Live customer messaging disconnected</p></details>
  </div>;
}

function Input({ name, title, required, type = "text" }: { name: string; title: string; required?: boolean; type?: string }) {
  return <label><span className="label">{title}</span><input name={name} className="field" type={type} required={required} min={type === "number" ? 0 : undefined} /></label>;
}

function Priority({ value }: { value: string }) {
  return <Badge tone={value === "HIGH" ? "red" : value === "MEDIUM" ? "orange" : value === "LOW" ? "green" : "purple"}>{label(value)}</Badge>;
}

function IncidentDetails({ incident, busy, action, stage, advance, back, attach, refresh, error, notice }: {
  incident: Incident; busy: boolean; action: IncidentActions; stage: number;
  advance: () => void; back: () => void; attach: (file: File) => void; refresh: () => Promise<unknown>; error: string; notice: string;
}) {
  const [staff, setStaff] = useState(incident.assignedStaff || "Aina Rahman");
  const [priority, setPriority] = useState(incident.analysis.priority);
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState(incident.resolutionNotes || "");
  const resolved = incident.status === "RESOLVED";
  const { plan, evidence, review, sla, priorityReason } = incident.analysis;
  const { approved, next } = resolutionProgress(plan, incident.actions);
  const source = sourceEvidence(incident.trackingId);
  const recovery = useRecoveryDetails(incident.id, `${incident.updatedAt}:${incident.actions.length}:${incident.actions[0]?.createdAt || ""}`);
  const [editingFacts, setEditingFacts] = useState(false);
  const shipmentCount = recovery.plan?.identification.shipmentIds.length;
  const attachmentNeeded = review.length > 0 || /damaged|missing parcel/i.test(incident.category);
  return <div className="space-y-4" aria-busy={busy}>
    <Button variant="ghost" onClick={back}>Back to incident queue</Button>
    <header className="flex flex-wrap items-start justify-between gap-2">
      <div><h3 id="incident-title" tabIndex={-1} className="decision-anchor text-xl font-black sm:text-2xl">{incident.incidentNumber} · {incident.category}</h3>
        <p className="text-sm text-slate-600">{label(incident.status)} · {shipmentCount == null || shipmentCount === 0 ? "Affected shipment count unverified" : `${shipmentCount} affected shipment${shipmentCount === 1 ? "" : "s"}`}</p></div>
      <Priority value={priorityOf(incident)} />
    </header>
    {(error || notice) && <p role={error ? "alert" : "status"} className={`rounded-xl p-3 text-sm ${error ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800"}`}>{error || notice}</p>}
    <section className="rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2"><h4 data-tour="logistics-assessment" className="text-base font-black">AI Incident Assessment</h4>
        <Badge tone={resolved || approved ? "green" : review.length ? "red" : "orange"}>{resolved ? "Resolved" : approved ? next ? "Approved · action pending" : "Approved · steps recorded" : review.length ? "Requires verification" : "Awaiting approval"}</Badge>{review.length > 0 && <ContextHelp term="review" />}
      </div>
      <p className="mt-2 font-semibold">{evidence.issue}</p>
      <p className="mt-1">{priorityReason}</p>
      <p className="mt-1">{evidence.customerImpact} {sla}</p>
      <p className="mt-1"><b>Verified case evidence:</b> {evidence.shipmentStatus} · {incident.analysis.source} · {evidence.supportingRecords} supporting entries.</p>
      {review.length > 0 && <ul className="mt-2 list-disc pl-5 text-orange-900">{review.map((item) => <li key={item}>{item}</li>)}</ul>}
      {!resolved && attachmentNeeded && <div className="mt-2 flex flex-wrap gap-2">
        {review.length > 0 && <Button variant="secondary" onClick={() => { setEditingFacts(true); focusSection("case-facts-form"); }}>Correct case facts</Button>}
        <label className="upload-control">Attach evidence<input type="file" accept=".pdf,.png,.jpg,.jpeg" className="sr-only" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; if (file) attach(file); event.target.value = ""; }} /></label>
      </div>}
    </section>
    {stage === 3 && <div id="recovery-approval" tabIndex={-1} className="decision-anchor">
      <ResolutionPlan key={incident.category} incident={incident} busy={busy} onAction={action} detailed={recovery.plan} />
    </div>}
    <RecoveryDetails {...recovery} stage={stage} strategy={plan.title} busy={busy} advance={stage === 2 ? advance : undefined}
      conditionalSteps={plan.checks.length ? plan.conditionalSteps.filter(({ optional }) => !optional).map(({ label }) => label) : []} />
    <CustomerCommunicationPanel workspace="LOGISTICS" id={incident.id} busy={busy} readonly={resolved}
      initialDetails={incident.communications[0]?.communication} initialMessage={incident.communications[0]?.message || ""}
      subject={`Delivery update for ${incident.incidentNumber}`} onChanged={refresh}
      generate={async () => {
        const saved = (await action("GENERATE_DRAFT", "Generate from documented case evidence"))?.communications[0];
        return saved ? { details: saved.communication, message: saved.message } : undefined;
      }} />
    <details className="rounded-xl border p-3">
      <summary className="cursor-pointer font-bold">Evidence and sources</summary>
      <div className="rounded-xl bg-slate-50 p-3 text-sm"><b>Shipment:</b> {incident.shipmentStatus || "Not supplied"} · <b>Assignee:</b> {incident.assignedStaff || "Unassigned"}<p className="mt-2">{source ? `${source.event} · ${source.facility} · ${source.reason} · ${source.retrievedFrom}` : "There is no matching synthetic tracking record."}</p>
        {source?.proofOfDelivery && <p className="mt-1"><b>Demo proof of delivery:</b> {source.proofOfDelivery}</p>}
        {incident.evidences?.map((entry) => entry.note ? <p className="mt-1" key={entry.id}>{entry.note}</p> : <p key={entry.id}><a className="font-semibold underline" href={`/api/incidents/${incident.id}/evidence?file=${entry.id}`}>{entry.fileName}</a></p>)}
        {!resolved && !attachmentNeeded && <label className="upload-control mt-2">Attach evidence<input type="file" accept=".pdf,.png,.jpg,.jpeg" className="sr-only" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; if (file) attach(file); event.target.value = ""; }} /></label>}
      </div>
      {!resolved && <Button className="mt-2" variant="secondary" onClick={() => { setEditingFacts(true); focusSection("case-facts-form"); }}>Edit documented facts</Button>}
    </details>
    {!resolved && editingFacts && <section id="case-facts-form" tabIndex={-1} className="decision-anchor rounded-xl border p-3">
        <h4 className="font-black">Edit documented facts</h4><form className="mt-3 space-y-2" onSubmit={(event) => { event.preventDefault(); const fields = Object.fromEntries(new FormData(event.currentTarget)); void action("EDIT_CASE", JSON.stringify({ ...fields, slaHours: fields.slaHours ? Number(fields.slaHours) : null }), true); }}>
          <label><span className="label">Tracking ID</span><input className="field" name="trackingId" defaultValue={incident.trackingId} /></label>
          <label><span className="label">Description</span><textarea required className="field" name="description" defaultValue={incident.description} /></label>
          <label><span className="label">Shipment status</span><input required className="field" name="shipmentStatus" defaultValue={incident.shipmentStatus} /></label>
          <label><span className="label">Customer impact</span><input className="field" name="customerImpact" defaultValue={incident.customerImpact || ""} /></label>
          <label><span className="label">SLA hours</span><input className="field" name="slaHours" type="number" min="0" defaultValue={incident.slaHours ?? ""} /></label>
          <div className="flex flex-wrap gap-2"><Button type="submit" disabled={busy} variant="secondary">Save evidence corrections</Button><Button type="button" variant="ghost" onClick={() => { setEditingFacts(false); focusSection("incident-title"); }}>Close editor</Button></div>
        </form></section>}
    {stage === 3 && <section className="space-y-3 rounded-xl border p-3"><h4 className="font-black">Assignment, escalation and case status</h4>
      <div className="flex flex-wrap items-end gap-2"><label><span className="label">Assign staff</span><select className="field" value={staff} onChange={(event) => setStaff(event.target.value)}>{[...new Set([staff, "Aina Rahman", "Daniel Lim", "Farah Hassan"])].map((name) => <option key={name}>{name}</option>)}</select></label><Button disabled={busy || resolved} variant="secondary" onClick={() => action("ASSIGN", staff, true)}><UserRoundCheck className="h-4 w-4" /> Assign</Button></div>
      <div className="flex flex-wrap items-end gap-2"><label><span className="label">Case priority</span><select className="field" value={priority} onChange={(event) => setPriority(event.target.value)}>{priorities.map((item) => <option key={item} value={item}>{label(item)}</option>)}</select></label><label className="flex-1"><span className="label">Priority reason</span><input className="field" value={reason} onChange={(event) => setReason(event.target.value)} /></label><Button disabled={busy || resolved || !reason.trim() || plan.checks.length > 0} variant="secondary" onClick={() => action("PRIORITY", `${priority}\n${reason}`, true)}>Save priority</Button></div>
      <label><span className="label">Resolution notes</span><textarea className="field min-h-20" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Record verified facts and the outcome" /></label>
      <div className="flex flex-wrap gap-2"><Button disabled={busy || !notes.trim()} variant="secondary" onClick={() => action("NOTES", notes)}>Save notes</Button><Button disabled={busy || resolved} variant="secondary" onClick={() => action("STATUS", "IN_PROGRESS")}>Set in progress</Button><Button disabled={busy || resolved} variant="secondary" onClick={() => action("ESCALATE", notes.trim() || "Escalated by operations reviewer", true)}>Escalate</Button><Button disabled={busy || resolved || !notes.trim()} onClick={() => action("RESOLVE", notes, true)}>Mark resolved</Button>{resolved && <Button variant="secondary" disabled={busy || !notes.trim()} onClick={() => action("REOPEN", notes, true)}>Reopen with reason</Button>}</div>
    </section>}
    <details className="rounded-xl border p-3"><summary className="cursor-pointer font-bold">Action history</summary>{incident.actions.length ? <ul className="mt-2 max-h-60 divide-y overflow-auto text-sm">{incident.actions.map((entry, index) => <li className="py-2" key={`${entry.actionType}-${index}`}><b>{label(entry.actionType)}</b>{entry.createdAt && <> · {formatDate(entry.createdAt)}</>}<p className="break-words">{entry.details.replace(/^v\d+:[^\n]+\n/, "")}</p></li>)}</ul> : <p className="mt-2 text-sm text-slate-600">No recovery actions recorded.</p>}</details>
  </div>;
}

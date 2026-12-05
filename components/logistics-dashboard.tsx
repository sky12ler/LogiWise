"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock3, FileUp, RefreshCw, Truck, UserRoundCheck } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { parseCsv } from "@/lib/csv";
import { incidentCategories } from "@/lib/resolution-plan";
import { incidentPriorityRank, rankIncidents } from "@/lib/incident-analysis";
import { formatDate } from "@/lib/utils";
import type { BootstrapData } from "./logiwise-app";
import { FleetSummary, ResolutionPlan, type FleetView } from "./resolution-plan";
import { Badge, Button, Empty } from "./ui";
import { WorkflowSteps } from "./workflow-steps";
import { sourceEvidence } from "@/lib/recovery-evidence";
import { malaysiaDate } from "@/lib/order-business";
import { useAssistantRecord } from "./assistant-workspace";

type Incident = BootstrapData["incidents"][number];
type ImportReport = { imported: number; duplicate: number; invalid: number; incidents: { id: string }[]; rows: { row: number; status: string; note: string; incidentNumber?: string; priority?: string }[] };
type IncidentActions = (name: string, value: string, protectedAction?: boolean) => Promise<void>;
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

export function LogisticsDashboard({ data, refresh }: { data: BootstrapData; refresh: () => Promise<void> }) {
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
  const selected = data.incidents.find((incident) => incident.id === selectedId) || incidents[0];
  const assistantCase = stage > 1 && showCase && selected?.id === selectedId ? selected : undefined;
  useAssistantRecord(assistantCase?.id, assistantCase?.incidentNumber);
  const pick = (id: string) => { setSelectedId(id); setStage(2); setShowCase(true); setFleet(undefined); };
  useEffect(() => {
    const navigate = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      if (id === "incident-queue" || id === "overview") {
        setShowCase(false);
        setStage(id === "overview" ? 1 : 2);
        requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView());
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
  const sendIncidents = (payload: unknown) => json<ImportReport>("/api/incidents", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
  });
  const sendPdf = (file: File, isPreview: boolean) => {
    const body = new FormData();
    body.set("file", file);
    body.set("preview", String(isPreview));
    return json<ImportReport>("/api/incidents", { method: "POST", body });
  };
  const submit = (payload: { source?: string; file?: File; rows?: unknown[] } | Record<string, FormDataEntryValue>) => run(async () => {
    const result = payload.file instanceof File ? await sendPdf(payload.file, false) : await sendIncidents(payload);
    setReport(result); setPreview(undefined);
    setNotice(`${result.imported} imported · ${result.duplicate} duplicate · ${result.invalid} invalid`);
    if (result.incidents.length) {
      await refresh();
      setManual(false); setSearch(""); setPriority("ALL"); setStatus("ALL");
      const batchImport = payload.file instanceof File || Array.isArray(payload.rows) || payload.source === "REFERENCE_DEMO";
      setBatch(batchImport ? result.rows.flatMap((row) => row.incidentNumber ? [row.incidentNumber] : []) : []);
      if (!batchImport) pick(result.incidents[0].id);
      else { setSelectedId(""); setShowCase(false); setStage(2); requestAnimationFrame(() => document.getElementById("incident-queue")?.scrollIntoView()); }
    }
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
    if (protectedAction && !window.confirm(`Confirm ${label(name).toLowerCase()} for ${selected.incidentNumber}?`)) return;
    await run(async () => {
      try {
        await json(`/api/incidents/${selected.id}`, {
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
  };

  const attach = (file: File) => run(async () => {
    if (!selected) return;
    const body = new FormData();
    body.set("file", file);
    await json(`/api/incidents/${selected.id}/evidence`, { method: "POST", body });
    await refresh();
    setNotice("Evidence attached to the case.");
  });
  const today = malaysiaDate(new Date());
  return <div className="mx-auto max-w-[1500px] space-y-5">
    <header id="overview" className="scroll-mt-24">
      <p className="font-bold text-brand-600">SwiftTrack Logistics · Demo Mode</p>
      <h2 className="mt-1 text-3xl font-black">Delivery Exception Management</h2>
      <p className="mt-2 text-slate-600">Identify urgent incidents, review evidence-backed recovery plans and coordinate resolution.</p>
    </header>
    <WorkflowSteps labels={["Bring In Incidents", "Review Priority & Recovery Plan", "Approve & Track Resolution"]} current={stage} choose={(step) => {
      if (step === 3 && !selected) return;
      setStage(step); if (step > 1 && selected) setShowCase(true);
      if (step === 1) { setShowCase(false); document.getElementById("single-incident")?.scrollIntoView(); }
    }} />
    <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      {[
        ["Open incidents", data.incidents.filter((i) => i.status !== "RESOLVED").length, AlertTriangle],
        ["High priority", data.incidents.filter((i) => priorityOf(i) === "HIGH" && i.status !== "RESOLVED").length, AlertTriangle],
        ["SLA at risk", data.incidents.filter((i) => i.slaRisk === "AT_RISK" && i.status !== "RESOLVED").length, Clock3],
        ["Resolved today", data.incidents.filter((i) => i.status === "RESOLVED" && i.actions.some((action) => action.actionType === "RESOLVE" && action.createdAt && malaysiaDate(new Date(action.createdAt)) === today)).length, CheckCircle2],
      ].map(([title, value, Icon]) => {
        const MetricIcon = Icon as typeof AlertTriangle;
        return <div className="card p-4" key={String(title)}><MetricIcon className="mb-2 h-5 w-5 text-brand-600" /><p className="text-sm font-semibold text-slate-600">{String(title)}</p><p className="text-3xl font-black">{String(value)}</p></div>;
      })}
    </section>
    {(error || notice) && <p role={error ? "alert" : "status"} className={`rounded-xl border p-3 text-sm font-semibold ${error ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>{error || notice}</p>}
    <section className={`card scroll-mt-24 space-y-4 p-5 ${stage > 1 && !manual && !preview ? "hidden" : ""}`} id="single-incident">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><p className="text-sm font-bold text-brand-600">Step 1 of 3</p><h3 className="text-xl font-black">Bring in incidents</h3></div>
        <div className="flex flex-wrap gap-2" id="batch-import">
          <Button disabled={busy} onClick={() => submit({ source: "SAMPLE" })}>Try a sample incident</Button>
          <Button disabled={busy} variant="secondary" onClick={() => submit({ source: "PLAYBOOK_DEMO" })}><RefreshCw className="h-4 w-4" /> Sync demo incidents</Button>
          <Button disabled={busy} variant="secondary" onClick={() => submit({ source: "REFERENCE_DEMO" })}>Load PartyRock 10-case queue</Button>
          <Button disabled={busy} variant="secondary" onClick={() => submit({ source: "DAMAGE_DEMO" })}>Try reported damage</Button>
          <Button disabled={busy} variant="secondary" onClick={() => setManual(!manual)}>Add single incident</Button>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm font-bold"><FileUp className="h-4 w-4" /> Import incident CSV<input className="sr-only" disabled={busy} type="file" accept=".csv,text/csv" onChange={(event) => { const file = event.target.files?.[0]; if (file) void previewFile(file); event.target.value = ""; }} /></label>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm font-bold"><FileUp className="h-4 w-4" /> Import incident PDF<input className="sr-only" disabled={busy} type="file" accept=".pdf,application/pdf" onChange={(event) => { const file = event.target.files?.[0]; if (file) void previewPdf(file); event.target.value = ""; }} /></label>
        </div>
      </div>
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
      {(preview || report) && <div className="rounded-xl bg-slate-50 p-4"><h4 className="font-bold">{preview ? "Batch import preview" : "Import report"}</h4>
        <ul className="my-2 max-h-52 overflow-auto text-sm">{(preview?.report.rows || report?.rows)?.map((row) => <li className="border-b py-1" key={row.row}>Record {row.row} · {label(row.status)} · {row.note}</li>)}</ul>
        <div className="flex gap-2">{preview && <Button disabled={busy} onClick={() => submit({ rows: preview.rows, file: preview.file })}>Confirm import</Button>}<Button variant="secondary" onClick={() => { setPreview(undefined); setReport(undefined); }}>Close report</Button></div>
      </div>}
    </section>
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(360px,1fr)]">
      <section id="incident-queue" className={`card h-fit scroll-mt-24 overflow-hidden ${showCase && stage > 1 ? "hidden xl:block" : ""}`}>
        <div className="space-y-3 border-b p-4"><h3 className="text-xl font-black">AI-Prioritised Incident Queue</h3>
          <div className="flex flex-wrap gap-2"><input className="field w-auto max-w-full" aria-label="Search cases" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search cases" /><select className="field w-auto" aria-label="Filter priority" value={priority} onChange={(event) => setPriority(event.target.value)}><option value="ALL">All priorities</option>{priorities.map((item) => <option key={item}>{item}</option>)}</select><select className="field w-auto" aria-label="Filter status" value={status} onChange={(event) => setStatus(event.target.value)}><option value="ALL">All statuses</option>{["OPEN", "IN_PROGRESS", "ESCALATED", "RESOLVED"].map((item) => <option key={item} value={item}>{label(item)}</option>)}</select><select className="field w-auto" aria-label="Sort incidents" value={sort} onChange={(event) => setSort(event.target.value)}><option value="priority">Priority order</option><option value="updated">Recently updated</option></select></div>
          <div className="flex flex-wrap items-center gap-2" aria-label="Priority queue counts"><Badge>Total {incidents.length}</Badge>{priorities.map((item) => <Badge key={item} tone={item === "HIGH" ? "red" : item === "MEDIUM" ? "orange" : item === "LOW" ? "green" : "purple"}>{item === "REQUIRES_REVIEW" ? "Review" : label(item)} {incidents.filter((entry) => priorityOf(entry) === item).length}</Badge>)}
            {batch.length > 0 && <button className="text-sm font-bold underline" onClick={() => setBatch([])}>Show all cases</button>}
          </div>
        </div>
        {incidents.length ? <>
        <ul className="divide-y xl:hidden">{incidents.map((item) => <li key={item.id}>
          <button type="button" className={`block min-h-16 w-full p-4 text-left ${selectedId === item.id ? "bg-orange-50" : ""}`} onClick={() => pick(item.id)}>
            <span className="flex flex-wrap items-center justify-between gap-2"><strong>#{ranks.get(item.id)} · {item.incidentNumber}</strong><Priority value={priorityOf(item)} /></span>
            <span className="mt-1 block text-sm">{item.category} · {label(item.status)} · {item.slaRisk === "UNKNOWN" ? "SLA not supplied" : label(item.slaRisk)}</span>
            <span className="mt-1 block text-sm">{item.analysis.priorityReason}</span>
            <span className="mt-1 block text-sm text-slate-600">{item.analysis.next}</span>
          </button>
        </li>)}</ul>
        <div className="hidden overflow-auto xl:block"><table className="w-full min-w-[550px] text-left text-sm"><thead className="bg-slate-50"><tr>{["Rank", "Incident ID", "Priority", "Reason", "Next Action"].map((title) => <th scope="col" className="px-3 py-2" key={title}>{title}</th>)}</tr></thead><tbody>{incidents.map((item) => <tr key={item.id} className={`border-b align-top ${selected?.id === item.id ? "bg-orange-50" : ""}`}>
          <td className="p-3">{ranks.get(item.id)}</td><td className="p-3"><button className="font-bold text-brand-600 underline underline-offset-2" onClick={() => pick(item.id)}>{item.incidentNumber}</button><p className="mt-1 text-xs">{item.category} · {label(item.status)}</p></td><td className="p-3"><Priority value={priorityOf(item)} /></td><td className="p-3">{item.analysis.priorityReason}</td><td className="p-3">{item.analysis.next}<details className="mt-1 text-xs"><summary className="cursor-pointer font-semibold">Case facts</summary><p>{item.analysis.sla} {item.assignedStaff || "Unassigned"} · {formatDate(item.updatedAt)} · {item.analysis.evidence.supportingRecords} evidence entries</p></details></td>
        </tr>)}</tbody></table></div></> : <div className="p-4"><Empty>No incidents match these filters.</Empty></div>}
      </section>
      <section id="case-management" className={`card min-w-0 scroll-mt-24 p-4 ${showCase ? "" : "hidden xl:block"}`}>
        {selected && stage > 1 ? <IncidentDetails key={selected.id} incident={selected} busy={busy} action={action} attach={attach} stage={stage} advance={() => setStage(3)} back={() => { setStage(2); setShowCase(false); }} />
          : <Empty>Choose a case from the queue to review its recovery plan.</Empty>}
      </section>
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

function IncidentDetails({ incident, busy, action, stage, advance, back, attach }: {
  incident: Incident; busy: boolean; action: IncidentActions; stage: number;
  advance: () => void; back: () => void; attach: (file: File) => void;
}) {
  const [staff, setStaff] = useState(incident.assignedStaff || "Aina Rahman");
  const [priority, setPriority] = useState(incident.analysis.priority);
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState(incident.resolutionNotes || "");
  const resolved = incident.status === "RESOLVED";
  const [tab, setTab] = useState<"analysis" | "details" | "history">("analysis");
  const { plan, evidence, next, review, sla, priorityReason } = incident.analysis;
  const source = sourceEvidence(incident.trackingId);
  return <div className="space-y-4">
    <Button className="xl:hidden" variant="ghost" onClick={back}>Back to incident queue</Button>
    <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-sm font-bold text-brand-600">Selected case</p><h3 className="text-xl font-black">{incident.incidentNumber} · {incident.category}</h3><p className="text-sm text-slate-600">Updated {formatDate(incident.updatedAt)}</p></div><Priority value={priorityOf(incident)} /></div>
    <div className="flex flex-wrap gap-1 border-b pb-2" aria-label="Case sections">
      {([["analysis", "Analysis"], ["details", "Incident details"], ["history", "Action history"]] as const).map(([key, name]) => <Button key={key} variant={tab === key ? "secondary" : "ghost"} aria-pressed={tab === key} onClick={() => setTab(key)}>{name}</Button>)}
    </div>
    {tab === "analysis" && <>
      <div className="rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm">
        <h4 className="text-base font-black">Incident Priority &amp; Resolution</h4>
        <p className="mt-2"><b>Issue:</b> {evidence.issue}</p>
        <p className="mt-2"><b>Why:</b> {priorityReason}</p>
        <p className="mt-2"><b>Next action:</b> {next}</p>
        <details className="mt-2" open={review.length ? true : undefined}><summary className="cursor-pointer font-semibold">Escalation and evidence</summary>
          <div className="mt-2 space-y-1">
            <p><b>Shipment status:</b> {evidence.shipmentStatus}</p><p><b>Customer impact:</b> {evidence.customerImpact}</p><p>{sla}</p>
            <p>{incident.analysis.source}{incident.analysis.sourceTimestamp ? ` · reported ${incident.analysis.sourceTimestamp}` : ""} · {evidence.supportingRecords} supporting entries{evidence.trackingSupplied ? "" : " · tracking reference unverified"}</p>
            {review.length ? <ul className="list-disc pl-5 text-orange-900">{review.map((item) => <li key={item}>{item}</li>)}</ul>
              : <p>Follow the documented recovery path. Escalate if new evidence shows greater impact or no feasible action.</p>}
          </div>
        </details>
        {!resolved && <div className="mt-3"><p className="font-semibold">Next actions in {plan.title.toLowerCase()}</p>
          <ol className="mt-1 list-decimal space-y-1 pl-5">{plan.steps.filter(({ optional }) => !optional).map(({ id, label }) => <li key={id}>{label}</li>)}</ol>
          {plan.checks.length > 0 && plan.conditionalSteps.length > 0 && <details className="mt-2"><summary className="cursor-pointer font-semibold">Recovery after evidence review</summary><ol className="list-decimal pl-5">{plan.conditionalSteps.filter(({ optional }) => !optional).map(({ id, label }) => <li key={id}>{label}</li>)}</ol></details>}
        </div>}
      </div>
      {stage < 3 ? <div className="flex flex-wrap gap-2"><Button onClick={advance}>Review recovery plan</Button><Button variant="secondary" onClick={() => setTab("details")}>View evidence</Button></div>
        : <ResolutionPlan key={incident.category} incident={incident} busy={busy} onAction={action} />}
      <CustomerResponseDraft incident={incident} busy={busy} choosing={stage === 3} action={action} />
    </>}
    {tab === "details" && <>
      <div className="rounded-xl bg-slate-50 p-3 text-sm"><b>Shipment:</b> {incident.shipmentStatus || "Not supplied"} · <b>Assignee:</b> {incident.assignedStaff || "Unassigned"}<p className="mt-2">{source ? `${source.event} · ${source.facility} · ${source.reason} · ${source.retrievedFrom}` : "There is no matching synthetic tracking record."}</p>
        {source?.proofOfDelivery && <p className="mt-1"><b>Demo proof of delivery:</b> {source.proofOfDelivery}</p>}
        {incident.evidences?.map((entry) => entry.note ? <p className="mt-1" key={entry.id}>{entry.note}</p> : <p key={entry.id}><a className="font-semibold underline" href={`/api/incidents/${incident.id}/evidence?file=${entry.id}`}>{entry.fileName}</a></p>)}
        {!resolved && <label className="mt-2 inline-flex cursor-pointer rounded-lg border bg-white px-3 py-2 font-bold">Attach evidence<input type="file" accept=".pdf,.png,.jpg,.jpeg" className="sr-only" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; if (file) attach(file); event.target.value = ""; }} /></label>}
      </div>
      {!resolved && <details className="rounded-xl border p-3"><summary className="cursor-pointer font-bold">Edit documented facts</summary>
        <form className="mt-3 space-y-2" onSubmit={(event) => { event.preventDefault(); const fields = Object.fromEntries(new FormData(event.currentTarget)); void action("EDIT_CASE", JSON.stringify({ ...fields, slaHours: fields.slaHours ? Number(fields.slaHours) : null }), true); }}>
          <label><span className="label">Tracking ID</span><input className="field" name="trackingId" defaultValue={incident.trackingId} /></label>
          <label><span className="label">Description</span><textarea required className="field" name="description" defaultValue={incident.description} /></label>
          <label><span className="label">Shipment status</span><input required className="field" name="shipmentStatus" defaultValue={incident.shipmentStatus} /></label>
          <label><span className="label">Customer impact</span><input className="field" name="customerImpact" defaultValue={incident.customerImpact || ""} /></label>
          <label><span className="label">SLA hours</span><input className="field" name="slaHours" type="number" min="0" defaultValue={incident.slaHours ?? ""} /></label>
          <Button type="submit" disabled={busy} variant="secondary">Save evidence corrections</Button>
        </form>
      </details>}
    </>}
    {stage === 3 && tab !== "history" && <details className="space-y-3 rounded-xl border p-3"><summary className="cursor-pointer font-bold">Assignment, escalation & case status</summary>
      <div className="flex flex-wrap items-end gap-2"><label><span className="label">Assign staff</span><select className="field" value={staff} onChange={(event) => setStaff(event.target.value)}>{[...new Set([staff, "Aina Rahman", "Daniel Lim", "Farah Hassan"])].map((name) => <option key={name}>{name}</option>)}</select></label><Button disabled={busy || resolved} variant="secondary" onClick={() => action("ASSIGN", staff, true)}><UserRoundCheck className="h-4 w-4" /> Assign</Button></div>
      <div className="flex flex-wrap items-end gap-2"><label><span className="label">Case priority</span><select className="field" value={priority} onChange={(event) => setPriority(event.target.value)}>{priorities.map((item) => <option key={item} value={item}>{label(item)}</option>)}</select></label><label className="flex-1"><span className="label">Priority reason</span><input className="field" value={reason} onChange={(event) => setReason(event.target.value)} /></label><Button disabled={busy || resolved || !reason.trim() || plan.checks.length > 0} variant="secondary" onClick={() => action("PRIORITY", `${priority}\n${reason}`, true)}>Save priority</Button></div>
      <label><span className="label">Resolution notes</span><textarea className="field min-h-20" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Record verified facts and the outcome" /></label>
      <div className="flex flex-wrap gap-2"><Button disabled={busy || !notes.trim()} variant="secondary" onClick={() => action("NOTES", notes)}>Save notes</Button><Button disabled={busy || resolved} variant="secondary" onClick={() => action("STATUS", "IN_PROGRESS")}>Set in progress</Button><Button disabled={busy || resolved} variant="secondary" onClick={() => action("ESCALATE", notes.trim() || "Escalated by operations reviewer", true)}>Escalate</Button><Button disabled={busy || resolved || !notes.trim()} onClick={() => action("RESOLVE", notes, true)}>Mark resolved</Button>{resolved && <Button variant="secondary" disabled={busy || !notes.trim()} onClick={() => action("REOPEN", notes, true)}>Reopen with reason</Button>}</div>
    </details>}
    {tab === "history" && <div className="border-t pt-4"><h4 className="font-bold">Case history</h4>{incident.actions.length ? <ul className="mt-2 max-h-60 divide-y overflow-auto text-sm">{incident.actions.map((entry, index) => <li className="py-2" key={`${entry.actionType}-${index}`}><b>{label(entry.actionType)}</b>{entry.createdAt && <> · {formatDate(entry.createdAt)}</>}<p className="break-words">{entry.details.replace(/^v\d+:[^\n]+\n/, "")}</p></li>)}</ul> : <p className="mt-2 text-sm text-slate-600">No recovery actions recorded.</p>}</div>}
  </div>;
}

function CustomerResponseDraft({ incident, busy, choosing, action }: { incident: Incident; busy: boolean; choosing: boolean; action: IncidentActions }) {
  const draft = incident.communications[0];
  const [edit, setEdit] = useState<{ message: string; original: string }>();
  const [notice, setNotice] = useState("");
  const saved = draft?.message || "";
  const value = edit?.original === saved ? edit.message : saved;
  const closed = incident.status === "RESOLVED";
  return <section className="space-y-2 rounded-xl border border-slate-200 p-4" aria-label="Customer Response Draft">
    <div className="flex flex-wrap justify-between gap-2"><h4 className="font-black">Customer Response Draft</h4><Badge tone={draft?.approvalState === "APPROVED" ? "green" : "slate"}>{draft?.approvalState === "APPROVED" ? "Approved · unsent" : "Local draft · unsent"}</Badge></div>
    <textarea className="field min-h-36" aria-label="Edit customer draft" value={value} readOnly={closed}
      maxLength={4000} onChange={(event) => setEdit({ original: saved, message: event.target.value })} />
    <div className="flex flex-wrap gap-2">
      {!closed && <><Button variant="secondary" disabled={busy} onClick={async () => { await action("GENERATE_DRAFT", "Generate from documented case evidence"); setEdit(undefined); }}>Regenerate Draft</Button>
        <Button variant="secondary" disabled={busy || !value.trim() || value === saved} onClick={() => action("DRAFT_MESSAGE", value)}>Save Draft</Button>
        {choosing && <Button disabled={busy || !value.trim()} onClick={() => action("APPROVE_DRAFT", value, true)}>Approve Message</Button>}</>}
      <Button variant="secondary" disabled={!value.trim()} onClick={async () => {
        try { await navigator.clipboard.writeText(value); setNotice("Message copied."); }
        catch { setNotice("Select the draft text to copy it."); }
      }}>Copy Message</Button>
    </div>
    <p className="text-sm text-slate-600">Gmail and WhatsApp sending are disconnected.</p>
    {notice && <p role="status" className="text-sm">{notice}</p>}
  </section>;
}

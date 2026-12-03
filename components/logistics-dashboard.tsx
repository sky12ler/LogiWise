"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Bot, CheckCircle2, Clock3, FileUp, RefreshCw, Truck, UserRoundCheck } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { parseCsv } from "@/lib/csv";
import { buildResolutionPlan, incidentCategories, resolutionProgress } from "@/lib/resolution-plan";
import { formatDate } from "@/lib/utils";
import type { BootstrapData } from "./logiwise-app";
import { FleetSummary, ResolutionPlan, type FleetView } from "./resolution-plan";
import { Badge, Button, Empty } from "./ui";

type Incident = BootstrapData["incidents"][number];
type ImportReport = { imported: number; duplicate: number; invalid: number; incidents: { id: string }[]; rows: { row: number; status: string; note: string }[] };
type IncidentActions = (name: string, value: string, protectedAction?: boolean) => Promise<void>;
const priorityRank: Record<string, number> = { HIGH: 0, REQUIRES_REVIEW: 1, MEDIUM: 2, LOW: 3 };
const categories = [...incidentCategories];
const label = (value: string) => value.toLowerCase().replaceAll("_", " ").replace(/^./, (char) => char.toUpperCase());
const priorityOf = (incident: Incident) => buildResolutionPlan(incident).checks.length ? "REQUIRES_REVIEW" : incident.priority;

function nextAction(incident: Incident) {
  if (incident.status === "RESOLVED") return "Resolved";
  const plan = buildResolutionPlan(incident);
  if (plan.checks.length) return "Review case information";
  const { approved, next } = resolutionProgress(plan, incident.actions);
  return approved ? next?.label || "Review outcome and close case" : `Review ${plan.title.toLowerCase()} plan`;
}

async function json<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || "The service could not complete the request.");
  return data;
}

export function LogisticsDashboard({ data, refresh }: { data: BootstrapData; refresh: () => Promise<void> }) {
  const [selectedId, setSelectedId] = useState("");
  const [search, setSearch] = useState("");
  const [priority, setPriority] = useState("ALL");
  const [sort, setSort] = useState("priority");
  const [manual, setManual] = useState(false);
  const [intakeCategory, setIntakeCategory] = useState("Delay");
  const [preview, setPreview] = useState<{ rows: unknown[]; report: ImportReport }>();
  const [report, setReport] = useState<ImportReport>();
  const [fleet, setFleet] = useState<FleetView>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [answer, setAnswer] = useState("");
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

  const incidents = useMemo(() => data.incidents.filter((incident) => {
    const keyword = `${incident.incidentNumber} ${incident.trackingId} ${incident.category} ${incident.assignedStaff || ""}`.toLowerCase();
    return keyword.includes(search.trim().toLowerCase()) && (priority === "ALL" || priorityOf(incident) === priority);
  }).sort((a, b) => sort === "updated" ? b.updatedAt.localeCompare(a.updatedAt) : (priorityRank[priorityOf(a)] ?? 99) - (priorityRank[priorityOf(b)] ?? 99) || b.updatedAt.localeCompare(a.updatedAt)), [data.incidents, search, priority, sort]);
  const selected = incidents.find((incident) => incident.id === selectedId) || incidents[0];

  const run = async (work: () => Promise<void>) => {
    setBusy(true); setError(""); setNotice("");
    try { await work(); } catch (problem) { setError(problem instanceof Error ? problem.message : "Action failed."); }
    finally { setBusy(false); }
  };
  const sendIncidents = (payload: unknown) => json<ImportReport>("/api/incidents", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
  });
  const submit = (payload: unknown) => run(async () => {
    const result = await sendIncidents(payload);
    setReport(result); setPreview(undefined);
    setNotice(`${result.imported} imported · ${result.duplicate} duplicate · ${result.invalid} invalid`);
    if (result.imported) {
      await refresh();
      setManual(false); setSearch(""); setPriority("ALL");
      setSelectedId(result.incidents[0].id);
    }
  });
  const previewFile = (file: File) => run(async () => {
    if (!/\.csv$/i.test(file.name) || file.size > 1024 * 1024) throw new Error("Choose a CSV file up to 1 MB.");
    const parsed = parseCsv(await file.text(), ["trackingId", "category", "description", "shipmentStatus"]);
    const rows = parsed.map(({ values, error }) => error ? { ...values, trackingId: "" } : values);
    const result = await sendIncidents({ rows, preview: true });
    setPreview({ rows, report: { ...result, rows: result.rows.map((row, i) => ({ ...row, note: parsed[i]?.error || row.note })) } });
  });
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

  return <div className="mx-auto max-w-[1600px] space-y-5">
    <header id="overview" className="scroll-mt-24">
      <p className="font-bold text-brand-600">SwiftTrack Logistics · Demo Mode</p>
      <h2 className="mt-1 text-3xl font-black">Delivery recovery operations</h2>
      <p className="mt-2 text-slate-600">Import incidents, prioritise cases, and recover with approved action plans.</p>
    </header>
    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {[
        ["Open incidents", data.incidents.filter((i) => i.status !== "RESOLVED").length, AlertTriangle],
        ["High priority", data.incidents.filter((i) => priorityOf(i) === "HIGH" && i.status !== "RESOLVED").length, AlertTriangle],
        ["Supplied SLA at risk", data.incidents.filter((i) => i.slaRisk === "AT_RISK" && i.status !== "RESOLVED").length, Clock3],
        ["Resolved", data.incidents.filter((i) => i.status === "RESOLVED").length, CheckCircle2],
      ].map(([title, value, Icon]) => {
        const MetricIcon = Icon as typeof AlertTriangle;
        return <div className="card p-4" key={String(title)}><MetricIcon className="mb-2 h-5 w-5 text-brand-600" /><p className="text-sm font-semibold text-slate-600">{String(title)}</p><p className="text-3xl font-black">{String(value)}</p></div>;
      })}
    </section>
    {(error || notice) && <p role={error ? "alert" : "status"} className={`rounded-xl border p-3 text-sm font-semibold ${error ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>{error || notice}</p>}
    <section className="card scroll-mt-24 space-y-4 p-5" id="single-incident">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-xl font-black">Import incidents</h3>
        <div className="flex flex-wrap gap-2" id="batch-import">
          <Button disabled={busy} onClick={() => submit({ source: "DEMO_API" })}><RefreshCw className="h-4 w-4" /> Sync demo incidents</Button>
          <Button disabled={busy} variant="secondary" onClick={() => setManual(!manual)}>Add single incident</Button>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm font-bold"><FileUp className="h-4 w-4" /> Import incident CSV<input className="sr-only" disabled={busy} type="file" accept=".csv,text/csv" onChange={(event) => { const file = event.target.files?.[0]; if (file) void previewFile(file); event.target.value = ""; }} /></label>
        </div>
      </div>
      {manual && <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); const payload = Object.fromEntries(new FormData(event.currentTarget)); void submit(payload); }}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Input name="incidentNumber" title="Incident ID (optional)" /><Input name="trackingId" title="Shipment / tracking ID" required />
          <label><span className="label">Issue type</span><select name="category" className="field" value={intakeCategory} onChange={(event) => setIntakeCategory(event.target.value)}>{categories.map((value) => <option key={value}>{value}</option>)}</select></label>
          <Input name="shipmentStatus" title="Current shipment status" required /><Input name="customerImpact" title="Customer impact (optional)" />
          <Input name="slaHours" title="SLA hours remaining (optional)" type="number" />
          <label className="sm:col-span-2"><span className="label">Incident description</span><textarea name="description" className="field min-h-20" required minLength={8} /></label>
          <label><span className="label">Evidence or source note (optional)</span><textarea name="evidenceNote" className="field min-h-20" maxLength={2000} /></label>
          {["Vehicle breakdown", "Driver unavailable"].includes(intakeCategory) && <label><span className="label">Affected SwiftTrack vehicle</span><select name="affectedVehicleId" className="field"><option value="">Use tracking ID only</option><option value="ST-VAN-07">DEMO V07 · available breakdown case</option></select></label>}
        </div>
        <div className="flex gap-2"><Button type="submit" loading={busy}>Validate and create case</Button><Button type="button" variant="secondary" onClick={() => setManual(false)}>Cancel</Button></div>
      </form>}
      {(preview || report) && <div className="rounded-xl bg-slate-50 p-4"><h4 className="font-bold">{preview ? "Batch import preview" : "Import report"}</h4>
        <ul className="my-2 max-h-52 overflow-auto text-sm">{(preview?.report.rows || report?.rows)?.map((row) => <li className="border-b py-1" key={row.row}>Record {row.row} · {label(row.status)} · {row.note}</li>)}</ul>
        <div className="flex gap-2">{preview && <Button disabled={busy} onClick={() => submit({ rows: preview.rows })}>Confirm import</Button>}<Button variant="secondary" onClick={() => { setPreview(undefined); setReport(undefined); }}>Close report</Button></div>
      </div>}
    </section>
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(360px,1fr)]">
      <section id="incident-queue" className="card h-fit scroll-mt-24 overflow-hidden">
        <div className="space-y-3 border-b p-4"><h3 className="text-xl font-black">Prioritised incident queue</h3>
          <div className="flex flex-wrap gap-2"><input className="field w-auto" aria-label="Search cases" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search cases" /><select className="field w-auto" aria-label="Filter priority" value={priority} onChange={(event) => setPriority(event.target.value)}><option value="ALL">All priorities</option>{Object.keys(priorityRank).map((item) => <option key={item}>{item}</option>)}</select><select className="field w-auto" aria-label="Sort incidents" value={sort} onChange={(event) => setSort(event.target.value)}><option value="priority">Priority order</option><option value="updated">Recently updated</option></select></div>
          <p className="text-sm text-slate-600">{incidents.filter((item) => priorityOf(item) === "HIGH" && item.status !== "RESOLVED").length} urgent open cases in this view. Assign an operator from the selected case.</p>
        </div>
        {incidents.length ? <div className="overflow-auto"><table className="w-full min-w-[620px] text-left text-sm"><thead className="bg-slate-50"><tr>{["Incident", "Issue", "Priority", "SLA risk", "Assigned to", "Status", "Next action"].map((title) => <th className="px-3 py-2" key={title}>{title}</th>)}</tr></thead><tbody>{incidents.map((item) => <tr key={item.id} className={`border-b ${selected?.id === item.id ? "bg-orange-50" : ""}`}>
          <td className="p-3"><button className="font-bold text-brand-600 underline underline-offset-2" onClick={() => setSelectedId(item.id)}>{item.incidentNumber}</button><p className="text-xs text-slate-600">{item.trackingId}</p></td><td className="p-3">{item.category}</td><td className="p-3"><Priority value={priorityOf(item)} /></td><td className="p-3">{item.slaRisk === "UNKNOWN" ? "Not supplied" : label(item.slaRisk)}</td><td className="p-3">{item.assignedStaff || "Unassigned"}</td><td className="p-3">{label(item.status)}</td><td className="p-3">{nextAction(item)}</td>
        </tr>)}</tbody></table></div> : <div className="p-4"><Empty>No incidents match these filters.</Empty></div>}
      </section>
      <section id="case-management" className="card scroll-mt-24 p-4">{selected ? <IncidentDetails key={selected.id} incident={selected} busy={busy} action={action} /> : <Empty>Select a case to review its recovery plan.</Empty>}</section>
    </div>
    <section id="driver-fleet" className="card scroll-mt-24 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-xl font-black">SwiftTrack demo fleet</h3><Button disabled={busy} variant="secondary" onClick={() => run(async () => setFleet(await json(selected ? `/api/fleet?case=${encodeURIComponent(selected.id)}` : "/api/fleet")))}><Truck className="h-4 w-4" /> Load fleet for selected case</Button></div>
      <div className="mt-3">{fleet ? <FleetSummary fleet={fleet} /> : <p className="text-sm text-slate-600">View affected shipments, driver availability, and remaining payload for the selected case.</p>}</div>
    </section>
    <section className="card scroll-mt-24 p-5" id="incident-assistant"><h3 className="text-xl font-black">Incident assistant</h3><p className="text-sm text-slate-600">Deterministic guidance from the selected case and its recorded recovery plan.</p>
      <form className="mt-3 flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); const question = new FormData(event.currentTarget).get("question"); void run(async () => { const result = await json<{ answer: string }>("/api/assistant", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ context: "LOGISTICS", question, selected: selected ? { id: selected.id } : undefined }) }); setAnswer(result.answer); }); }}>
        <input name="question" className="field max-w-sm" aria-label="Incident assistant question" required minLength={2} placeholder="Why is this case prioritised?" /><Button type="submit" disabled={busy}><Bot className="h-4 w-4" /> Ask</Button>
      </form>{answer && <p className="mt-3 rounded-xl bg-slate-50 p-3 text-sm">{answer}</p>}
    </section>
    <section className="card scroll-mt-24 p-5" id="analytics"><h3 className="text-xl font-black">Case activity</h3><p className="mb-4 text-sm text-slate-600">Persisted imports and resolutions over the last seven days (UTC).</p><div className="h-56"><ResponsiveContainer width="100%" height="100%"><AreaChart data={week}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="day" /><YAxis allowDecimals={false} /><Tooltip /><Area dataKey="imported" stroke="#ff6417" fill="#ff6417" fillOpacity={0.15} /><Area dataKey="resolved" stroke="#059669" fill="#059669" fillOpacity={0.12} /></AreaChart></ResponsiveContainer></div></section>
    <section className="card scroll-mt-24 p-5" id="settings"><h3 className="text-xl font-black">Workspace settings</h3><p className="text-sm text-slate-600">SwiftTrack Logistics · Operations demo role · Local SQLite persistence · Live customer messaging disconnected</p></section>
  </div>;
}

function Input({ name, title, required, type = "text" }: { name: string; title: string; required?: boolean; type?: string }) {
  return <label><span className="label">{title}</span><input name={name} className="field" type={type} required={required} min={type === "number" ? 0 : undefined} /></label>;
}

function Priority({ value }: { value: string }) {
  return <Badge tone={value === "HIGH" ? "red" : value === "MEDIUM" ? "orange" : value === "LOW" ? "green" : "purple"}>{label(value)}</Badge>;
}

function IncidentDetails({ incident, busy, action }: { incident: Incident; busy: boolean; action: IncidentActions }) {
  const [staff, setStaff] = useState(incident.assignedStaff || "Aina Rahman");
  const [priority, setPriority] = useState(incident.priority);
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState(incident.resolutionNotes || "");
  const resolved = incident.status === "RESOLVED";
  return <div className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-sm font-bold text-brand-600">Selected case</p><h3 className="text-xl font-black">{incident.incidentNumber} · {incident.category}</h3><p className="text-sm text-slate-600">Updated {formatDate(incident.updatedAt)}</p></div><Priority value={priorityOf(incident)} /></div>
    <div className="rounded-xl bg-slate-50 p-3 text-sm"><p className="font-bold">Issue summary</p><p className="mt-1">{incident.description}</p><p className="mt-2"><b>Shipment:</b> {incident.shipmentStatus} · <b>Assignee:</b> {incident.assignedStaff || "Unassigned"}</p><p><b>Customer impact:</b> {incident.customerImpact || "Not supplied"}</p><p><b>Priority evidence:</b> {incident.priorityReason}</p>{incident.evidences?.map(({ id, note }) => <p key={id}><b>Supporting note:</b> {note}</p>)}</div>
    <div className="scroll-mt-24" id="recovery-actions"><ResolutionPlan key={incident.category} incident={incident} busy={busy} onAction={action} /></div>
    <div className="space-y-3 border-t pt-4">
      <div className="flex flex-wrap items-end gap-2"><label><span className="label">Assign staff</span><select className="field" value={staff} onChange={(event) => setStaff(event.target.value)}>{[...new Set([staff, "Aina Rahman", "Daniel Lim", "Farah Hassan"])].map((name) => <option key={name}>{name}</option>)}</select></label><Button disabled={busy || resolved} variant="secondary" onClick={() => action("ASSIGN", staff, true)}><UserRoundCheck className="h-4 w-4" /> Assign</Button></div>
      <div className="flex flex-wrap items-end gap-2"><label><span className="label">Case priority</span><select className="field" value={priority} onChange={(event) => setPriority(event.target.value)}>{Object.keys(priorityRank).map((item) => <option key={item} value={item}>{label(item)}</option>)}</select></label><label className="flex-1"><span className="label">Priority reason</span><input className="field" value={reason} onChange={(event) => setReason(event.target.value)} /></label><Button disabled={busy || resolved || !reason.trim()} variant="secondary" onClick={() => action("PRIORITY", `${priority}\n${reason}`, true)}>Save priority</Button></div>
      <label><span className="label">Resolution notes</span><textarea className="field min-h-20" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Record verified facts and the outcome" /></label>
      <div className="flex flex-wrap gap-2"><Button disabled={busy || !notes.trim()} variant="secondary" onClick={() => action("NOTES", notes)}>Save notes</Button><Button disabled={busy || resolved} variant="secondary" onClick={() => action("STATUS", "IN_PROGRESS")}>Set in progress</Button><Button disabled={busy || resolved} variant="secondary" onClick={() => action("ESCALATE", "Escalated by operations reviewer")}>Escalate</Button><Button disabled={busy || resolved || !notes.trim()} onClick={() => action("RESOLVE", notes, true)}>Mark resolved</Button></div>
    </div>
    <div className="border-t pt-4"><h4 className="font-bold">Case history</h4>{incident.actions.length ? <ul className="mt-2 max-h-60 divide-y overflow-auto text-sm">{incident.actions.map((entry, index) => <li className="py-2" key={`${entry.actionType}-${index}`}><b>{label(entry.actionType)}</b>{entry.createdAt && <> · {formatDate(entry.createdAt)}</>}<p className="break-words">{entry.details.replace(/^v\d+:[^\n]+\n/, "")}</p></li>)}</ul> : <p className="mt-2 text-sm text-slate-600">No recovery actions recorded.</p>}</div>
  </div>;
}

"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useMemo, useState } from "react";
import { AlertTriangle, Bot, CheckCircle2, Clock3, FileUp, Search, Send, ShieldAlert, UserRoundCheck } from "lucide-react";
import { buildResolutionPlan, incidentCategories, resolutionProgress } from "@/lib/resolution-plan";
import { ResolutionPlan } from "./resolution-plan";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { BootstrapData } from "./logiwise-app";
import { Badge, Button, Empty } from "./ui";
import { formatDate } from "@/lib/utils";

const initial = { trackingId: "", category: "Delay", description: "", shipmentStatus: "In transit", customerImpact: "", slaHours: "" };
const categories = [...incidentCategories];

function queueRecommendation(incident: Parameters<typeof buildResolutionPlan>[0] & {
  status: string;
  actions: Parameters<typeof resolutionProgress>[1];
}) {
  if (incident.status === "RESOLVED") return "Resolved";
  const plan = buildResolutionPlan(incident);
  if (plan.checks.length) return "Review case information";
  const { approved, next } = resolutionProgress(plan, incident.actions);
  return approved ? next?.label || "Review outcome and close case" : `Review ${plan.title.toLowerCase()} plan`;
}

export function LogisticsDashboard({ data, refresh }: { data: BootstrapData; refresh: () => Promise<void> }) {
  const [selectedId, setSelectedId] = useState(data.incidents[0]?.id || "");
  const [search, setSearch] = useState(""); const [priority, setPriority] = useState("ALL"); const [sort, setSort] = useState("priority");
  const [form, setForm] = useState(initial); const [showCreate, setShowCreate] = useState(false); const [preview, setPreview] = useState<any[]>([]);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [notice, setNotice] = useState("");
  const [question, setQuestion] = useState(""); const [answer, setAnswer] = useState("Select an incident and ask why it is prioritised. Live AI is not enabled.");
  const incidents = useMemo(() => {
    const rank: Record<string, number> = { HIGH: 0, REQUIRES_REVIEW: 1, MEDIUM: 2, LOW: 3 };
    return data.incidents.map((incident) => ({
      ...incident,
      priority: buildResolutionPlan(incident).checks.length ? "REQUIRES_REVIEW" : incident.priority,
    })).filter((i) => `${i.incidentNumber} ${i.trackingId} ${i.category} ${i.assignedStaff || ""}`.toLowerCase().includes(search.toLowerCase()) && (priority === "ALL" || i.priority === priority)).sort((a, b) => sort === "updated" ? +new Date(b.updatedAt) - +new Date(a.updatedAt) : rank[a.priority] - rank[b.priority]);
  }, [data.incidents, search, priority, sort]);
  const selected = data.incidents.find((i) => i.id === selectedId) || incidents[0];
  const submitIncident = async (items: any = form) => { setBusy(true); setError(""); setNotice(""); const payload = Array.isArray(items) ? items : { ...items, slaHours: Number(items.slaHours) || undefined }; const res = await fetch("/api/incidents", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }); const result = await res.json(); if (!res.ok && !result.imported) setError(result.error || `Imported 0; duplicate ${result.duplicate || 0}; invalid ${result.invalid || 0}.`); else { setNotice(`Imported ${result.imported}; skipped ${result.skipped}; duplicates ${result.duplicate}; invalid ${result.invalid}.`); setForm(initial); setPreview([]); setShowCreate(false); await refresh(); if (result.incidents?.[0]) setSelectedId(result.incidents[0].id); } setBusy(false); };
  const parseCsv = (file?: File) => { if (!file) return; if (file.size > 2 * 1024 * 1024) { setError("CSV must be 2 MB or smaller."); return; } const reader = new FileReader(); reader.onload = () => { const lines = String(reader.result).trim().split(/\r?\n/); const headers = lines.shift()?.split(",").map((h) => h.trim()) || []; const required = ["trackingId", "category", "description", "shipmentStatus"]; if (required.some((h) => !headers.includes(h))) { setError(`CSV headers required: ${required.join(", ")}`); return; } const rows = lines.slice(0, 100).map((line) => { const values = line.split(",").map((v) => v.trim()); return Object.fromEntries(headers.map((h, i) => [h, values[i] || ""])); }); setPreview(rows); setError(""); }; reader.readAsText(file); };
  const action = async (actionName: string, value: string, protectedAction = false) => {
    if (!selected) return;
    setError("");
    setNotice("");
    if (!value.trim()) {
      setError("Enter the details to save.");
      return;
    }
    if (protectedAction && !window.confirm(`Confirm ${actionName.toLowerCase().replaceAll("_", " ")} for ${selected.incidentNumber}?`)) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/incidents/${selected.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: actionName, value, approved: protectedAction }),
      });
      const result = await res.json();
      if (!res.ok) {
        setError(result.error || "Could not save the action.");
        return;
      }
      setNotice("Case history and audit trail updated.");
      await refresh();
    } catch {
      setError("Could not save the action. Refresh the case before trying again.");
    } finally {
      setBusy(false);
    }
  };
  const ask = async () => { if (!question.trim()) return; const res = await fetch("/api/assistant", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ context: "LOGISTICS", question, selected }) }); const result = await res.json(); setAnswer(result.answer || result.error); setQuestion(""); };
  const chart = [{ day: "Mon", open: 18, resolved: 9 }, { day: "Tue", open: 25, resolved: 13 }, { day: "Wed", open: 22, resolved: 17 }, { day: "Thu", open: 28, resolved: 18 }, { day: "Fri", open: data.incidents.filter(i => i.status !== "RESOLVED").length + 20, resolved: data.incidents.filter(i => i.status === "RESOLVED").length + 19 }];

  return <div className="mx-auto max-w-[1600px] space-y-5">
    <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-end"><div><p className="text-sm font-bold text-brand-600">SwiftTrack Logistics</p><h2 className="text-2xl font-black sm:text-3xl">Delivery exception workspace</h2><p className="mt-1 text-sm text-slate-500">Bring in cases, apply validated priority rules, and track approved actions.</p></div><div className="flex flex-wrap gap-2"><Badge tone="orange">Incident API · Demo sync</Badge><Button variant="secondary" onClick={() => setShowCreate(!showCreate)}><AlertTriangle className="h-4 w-4" /> Add single incident</Button><label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl bg-brand-500 px-4 py-2 text-sm font-bold text-white"><FileUp className="h-4 w-4" /> Import CSV<input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => parseCsv(e.target.files?.[0])} /></label></div></div>
    {(error || notice) && <div className={`rounded-xl border p-3 text-sm font-semibold ${error ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}>{error || notice}</div>}
    {showCreate && <section className="card p-5"><div className="mb-4"><h3 className="text-lg font-black">Manual single incident</h3><p className="text-sm text-slate-500">Priority is calculated after validation. SLA risk is only assessed when SLA hours are supplied.</p></div><div className="grid gap-4 md:grid-cols-3"><Input label="Tracking / reference ID" value={form.trackingId} onChange={(v) => setForm({ ...form, trackingId: v })} /><Select label="Incident category" value={form.category} options={categories} onChange={(v) => setForm({ ...form, category: v })} /><Input label="Current shipment status" value={form.shipmentStatus} onChange={(v) => setForm({ ...form, shipmentStatus: v })} /><label className="md:col-span-2"><span className="label">Incident description</span><textarea className="field min-h-24" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label><div className="space-y-4"><Input label="Customer impact (optional)" value={form.customerImpact} onChange={(v) => setForm({ ...form, customerImpact: v })} /><Input label="SLA remaining hours (optional)" type="number" value={form.slaHours} onChange={(v) => setForm({ ...form, slaHours: v })} /></div></div><div className="mt-4 flex gap-2"><Button loading={busy} onClick={() => submitIncident()}><ShieldAlert className="h-4 w-4" /> Validate & create case</Button><Button variant="ghost" onClick={() => setShowCreate(false)}>Cancel</Button></div></section>}
    {preview.length > 0 && <section className="card border-2 border-blue-200 p-5"><div className="flex flex-col justify-between gap-3 sm:flex-row"><div><h3 className="text-lg font-black">Batch import preview</h3><p className="text-sm text-slate-500">{preview.length} record(s) parsed locally. Nothing is stored until you confirm.</p></div><div className="flex gap-2"><Button onClick={() => submitIncident(preview)} loading={busy}>Confirm import</Button><Button variant="ghost" onClick={() => setPreview([])}>Discard</Button></div></div><div className="mt-4 max-h-52 overflow-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b text-xs uppercase text-slate-500"><th className="p-2">Tracking</th><th className="p-2">Category</th><th className="p-2">Description</th><th className="p-2">Status</th></tr></thead><tbody>{preview.slice(0, 8).map((r, i) => <tr key={i} className="border-b"><td className="p-2 font-bold">{r.trackingId}</td><td className="p-2">{r.category}</td><td className="p-2">{r.description}</td><td className="p-2">{r.shipmentStatus}</td></tr>)}</tbody></table></div></section>}
    <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"><Metric label="Open incidents" value={data.incidents.filter(i => i.status !== "RESOLVED").length} icon={AlertTriangle} tone="blue" /><Metric label="High priority" value={data.incidents.filter(i => i.priority === "HIGH").length} icon={ShieldAlert} tone="red" /><Metric label="Supplied SLA at risk" value={data.incidents.filter(i => i.slaRisk === "AT_RISK").length} icon={Clock3} tone="orange" /><Metric label="Resolved" value={data.incidents.filter(i => i.status === "RESOLVED").length} icon={CheckCircle2} tone="green" /></section>
    <div className="grid gap-5 2xl:grid-cols-[minmax(0,1.4fr)_minmax(420px,.8fr)_340px]">
      <section className="card overflow-hidden"><div className="border-b border-slate-200 p-4"><div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center"><div><p className="text-xs font-black uppercase tracking-wider text-brand-600">AI prioritised · independently validated</p><h3 className="text-lg font-black">Live incident queue</h3></div><div className="flex flex-wrap gap-2"><label className="relative"><Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" /><input className="field pl-9" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search cases…" /></label><select className="field w-auto" value={priority} onChange={(e) => setPriority(e.target.value)}><option value="ALL">All priorities</option><option>HIGH</option><option>MEDIUM</option><option>LOW</option><option>REQUIRES_REVIEW</option></select><select className="field w-auto" value={sort} onChange={(e) => setSort(e.target.value)}><option value="priority">Priority order</option><option value="updated">Recently updated</option></select></div></div></div>
        <div className="max-h-[610px] overflow-auto">{incidents.length ? <table className="desktop-table w-full text-left text-sm"><thead className="sticky top-0 bg-slate-50"><tr className="border-b text-xs uppercase tracking-wider text-slate-500"><th className="p-3">Incident</th><th className="p-3">Issue</th><th className="p-3">Priority</th><th className="p-3">SLA risk</th><th className="p-3">Assigned</th><th className="p-3">Status</th><th className="p-3">Next action</th></tr></thead><tbody>{incidents.map((i) => <tr key={i.id} onClick={() => setSelectedId(i.id)} className={`cursor-pointer border-b border-slate-100 transition hover:bg-orange-50/50 ${selected?.id === i.id ? "bg-orange-50" : ""}`}><td className="p-3"><p className="font-black">{i.incidentNumber}</p><p className="text-xs text-slate-500">{i.trackingId}</p></td><td className="p-3 font-semibold">{i.category}</td><td className="p-3"><Priority value={buildResolutionPlan(i).checks.length ? "REQUIRES_REVIEW" : i.priority} /></td><td className="p-3"><Badge tone={i.slaRisk === "AT_RISK" ? "red" : i.slaRisk === "ON_TRACK" ? "green" : "slate"}>{i.slaRisk === "UNKNOWN" ? "Not supplied" : i.slaRisk.replace("_", " ")}</Badge></td><td className="p-3">{i.assignedStaff || "Unassigned"}</td><td className="p-3"><Badge tone={i.status === "RESOLVED" ? "green" : i.status === "ESCALATED" ? "red" : "blue"}>{i.status}</Badge></td><td className="max-w-56 p-3 text-xs text-slate-600">{queueRecommendation(i)}</td></tr>)}</tbody></table> : <div className="p-5"><Empty>No incidents match these filters.</Empty></div>}</div>
      </section>
      <section className="card h-fit overflow-hidden">
        <div className="border-b border-slate-200 bg-gradient-to-r from-orange-50 to-white p-4">
          {selected ? <div className="flex flex-wrap items-start justify-between gap-2">
            <div><p className="text-xs font-bold text-slate-500">Selected case</p><h3 className="text-xl font-black">{selected.incidentNumber} · {selected.category}</h3><p className="text-xs text-slate-500">Updated {formatDate(selected.updatedAt)}</p></div>
            <Priority value={buildResolutionPlan(selected).checks.length ? "REQUIRES_REVIEW" : selected.priority} />
          </div> : <h3 className="font-black">Select a case</h3>}
        </div>
        {selected && <div key={selected.id} className="space-y-4 p-4">
          <div className="rounded-xl bg-slate-50 p-3 text-sm">
            <p className="font-bold">Issue summary</p>
            <p className="mt-1 leading-6">{selected.description}</p>
            <p className="mt-2"><b>Shipment status:</b> {selected.shipmentStatus}</p>
            <p><b>Customer impact:</b> {selected.customerImpact || "Not supplied"}</p>
            <p><b>Assignee:</b> {selected.assignedStaff || "Unassigned"}</p>
            <p className="mt-2 text-slate-600">{selected.priorityReason}</p>
          </div>
          <ResolutionPlan key={selected.category} incident={selected} busy={busy} onAction={action} />
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => action("ASSIGN", "Aina Rahman", true)} variant="secondary"><UserRoundCheck className="h-4 w-4" /> Assign Aina</Button>
            <Button disabled={busy || selected.status === "RESOLVED"} onClick={() => action("ESCALATE", "Escalated by operations reviewer")} variant="secondary"><ShieldAlert className="h-4 w-4" /> Escalate</Button>
          </div>
          <label><span className="label">Resolution notes</span><textarea id="resolution-notes" className="field min-h-20" defaultValue={selected.resolutionNotes || ""} placeholder="Record verified facts and outcome…" /></label>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => action("NOTES", (document.getElementById("resolution-notes") as HTMLTextAreaElement)?.value || "")}>Save notes</Button>
            <Button disabled={busy || selected.status === "RESOLVED"} variant="secondary" onClick={() => action("STATUS", "IN_PROGRESS")}>Set in progress</Button>
            <Button disabled={busy || selected.status === "RESOLVED"} onClick={() => action("RESOLVE", (document.getElementById("resolution-notes") as HTMLTextAreaElement)?.value || "", true)}><CheckCircle2 className="h-4 w-4" /> Mark resolved</Button>
          </div>
        </div>}
      </section>
      <aside className="card flex h-fit flex-col overflow-hidden 2xl:sticky 2xl:top-24"><div className="border-b p-4"><div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-500 text-white"><Bot className="h-5 w-5" /></span><div><h3 className="font-black">Incident Assistant</h3><p className="text-xs text-emerald-600">● Deterministic guidance</p></div></div></div><div className="p-4"><div className="rounded-2xl bg-slate-100 p-3 text-sm leading-6">{answer}</div><div className="mt-3 flex gap-2"><input className="field" value={question} onChange={(e) => setQuestion(e.target.value)} onKeyDown={(e) => e.key === "Enter" && ask()} placeholder="Ask about this case…" /><button onClick={ask} className="grid h-10 w-11 place-items-center rounded-xl bg-brand-500 text-white"><Send className="h-4 w-4" /></button></div><button className="mt-3 text-left text-xs font-bold text-brand-600" onClick={() => setQuestion("Why is this incident this priority?")}>Why is this case prioritised?</button></div></aside>
    </div>
    <section className="card p-5"><div className="mb-4"><h3 className="text-lg font-black">Incident trend</h3><p className="text-sm text-slate-500">Illustrative weekly trend; current totals are linked to persisted cases.</p></div><div className="h-64"><ResponsiveContainer width="100%" height="100%"><AreaChart data={chart}><defs><linearGradient id="open" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#ff6417" stopOpacity={.35}/><stop offset="95%" stopColor="#ff6417" stopOpacity={0}/></linearGradient></defs><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="day" tickLine={false} axisLine={false} /><YAxis tickLine={false} axisLine={false} /><Tooltip /><Area type="monotone" dataKey="open" stroke="#ff6417" strokeWidth={3} fill="url(#open)" /><Area type="monotone" dataKey="resolved" stroke="#10b981" strokeWidth={3} fill="transparent" /></AreaChart></ResponsiveContainer></div></section>
  </div>;
}

function Input({ label, value, onChange, type = "text" }: { label: string; value: string; onChange: (v: string) => void; type?: string }) { return <label><span className="label">{label}</span><input className="field" type={type} min={type === "number" ? "1" : undefined} value={value} onChange={(e) => onChange(e.target.value)} /></label>; }
function Select({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (v: string) => void }) { return <label><span className="label">{label}</span><select className="field" value={value} onChange={(e) => onChange(e.target.value)}>{options.map((o) => <option key={o}>{o}</option>)}</select></label>; }
function Priority({ value }: { value: string }) { return <Badge tone={value === "HIGH" ? "red" : value === "MEDIUM" ? "orange" : value === "LOW" ? "green" : "purple"}>{value.replace("_", " ")}</Badge>; }
function Metric({ label, value, icon: Icon, tone }: { label: string; value: number; icon: any; tone: string }) { const color: Record<string, string> = { blue: "bg-blue-50 text-blue-700", red: "bg-red-50 text-red-700", orange: "bg-orange-50 text-orange-700", green: "bg-emerald-50 text-emerald-700" }; return <div className="metric flex items-center justify-between"><div><p className="text-sm font-semibold text-slate-500">{label}</p><p className="mt-1 text-3xl font-black">{value}</p></div><span className={`grid h-12 w-12 place-items-center rounded-2xl ${color[tone]}`}><Icon className="h-6 w-6" /></span></div>; }

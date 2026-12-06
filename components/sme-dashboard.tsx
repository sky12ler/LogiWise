"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from "react";
import { AlertTriangle, Bot, Check, CheckCircle2, CircleDollarSign, Cloud, FileText, PackageCheck, PackagePlus, Send, ShieldCheck, Sparkles, Truck, Upload } from "lucide-react";
import type { BootstrapData } from "./logiwise-app";
import { Badge, Button, Empty } from "./ui";
import { formatDate, formatMoney } from "@/lib/utils";

const initialForm = { origin: "Kuala Lumpur, MY", destination: "Singapore, SG", weightKg: "10", lengthCm: "50", widthCm: "40", heightCm: "30", budget: "300", deadlineDays: "4", serviceType: "Standard", source: "MANUAL" };

export function SmeDashboard({ data, refresh }: { data: BootstrapData; refresh: () => Promise<void> }) {
  const [form, setForm] = useState(initialForm);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pdf, setPdf] = useState<any>(null);
  const [question, setQuestion] = useState("");
  const [chat, setChat] = useState<Array<{ role: string; text: string }>>([{ role: "assistant", text: "I can explain verified courier comparisons and booking status. Live AI is not enabled; guidance is deterministic." }]);
  const selected = data.shipments[0];
  const recommendation = selected?.recommendation;
  const eligible = selected?.quotations?.filter((q: any) => q.eligible).length || 0;
  const totalSpend = data.bookings.reduce((sum, b) => sum + b.amount, 0);
  const update = (key: string, value: string) => setForm((f) => ({ ...f, [key]: value }));

  const compare = async (source = form.source) => {
    setBusy(true); setError(""); setMessage("");
    const payload = { ...form, source, weightKg: Number(form.weightKg), lengthCm: Number(form.lengthCm) || undefined, widthCm: Number(form.widthCm) || undefined, heightCm: Number(form.heightCm) || undefined, budget: Number(form.budget) || undefined, deadlineDays: Number(form.deadlineDays) || undefined };
    const res = await fetch("/api/shipments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const result = await res.json();
    if (!res.ok) setError(result.error || "Comparison failed."); else { setMessage(`${result.reference} analysed and saved.`); await refresh(); }
    setBusy(false);
  };
  const uploadPdf = async (file?: File) => {
    if (!file) return; setBusy(true); setError("");
    const body = new FormData(); body.append("file", file);
    const res = await fetch("/api/upload/pdf", { method: "POST", body }); const result = await res.json();
    if (!res.ok) setError(result.error); else setPdf(result); setBusy(false);
  };
  const book = async () => {
    if (!selected || !recommendation?.courier) return;
    if (!window.confirm(`Approve a simulated booking request with ${recommendation.courier}? No live courier request will be sent.`)) return;
    setBusy(true); setError("");
    const res = await fetch("/api/bookings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ shipmentId: selected.id, courier: recommendation.courier, approved: true }) });
    const result = await res.json(); if (!res.ok) setError(result.error); else { setMessage(`Demo booking ${result.bookingNumber} created and persisted.`); await refresh(); } setBusy(false);
  };
  const ask = async () => {
    if (!question.trim()) return; const text = question; setQuestion(""); setChat((c) => [...c, { role: "user", text }]);
    const res = await fetch("/api/assistant", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ context: "SME", question: text, selected }) }); const result = await res.json(); setChat((c) => [...c, { role: "assistant", text: result.answer || result.error }]);
  };

  return <div className="mx-auto max-w-[1500px] space-y-5">
    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><div><p className="text-sm font-bold text-brand-600">HappyMart Store</p><h2 className="text-2xl font-black sm:text-3xl">Shipping command centre</h2><p className="mt-1 text-sm text-slate-500">Compare couriers using verified rules, then create a tracked demo booking.</p></div><Badge tone="orange"><Cloud className="h-3.5 w-3.5" /> Courier API: Demo data</Badge></div>
    {(error || message) && <div className={`rounded-xl border p-3 text-sm font-semibold ${error ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}>{error || message}</div>}
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-5">
        <div className="card overflow-hidden"><div className="grid grid-cols-3 border-b border-slate-200 bg-slate-50">{[["1", "Shipment details"], ["2", "Compare & verify"], ["3", "Take action"]].map(([n, label], i) => <div key={n} className={`flex items-center justify-center gap-2 px-3 py-4 text-xs font-bold sm:text-sm ${i === (selected?.bookings?.length ? 2 : selected ? 1 : 0) ? "bg-orange-50 text-brand-600" : "text-slate-500"}`}><span className={`grid h-7 w-7 place-items-center rounded-full ${i === (selected?.bookings?.length ? 2 : selected ? 1 : 0) ? "bg-brand-500 text-white" : "bg-slate-200"}`}>{n}</span><span className="hidden sm:block">{label}</span></div>)}</div>
          <div className="p-5"><div className="mb-5 flex flex-wrap gap-3"><Button variant={form.source === "DEMO_API" ? "primary" : "secondary"} onClick={() => { update("source", "DEMO_API"); compare("DEMO_API"); }}><Cloud className="h-4 w-4" /> Connect Courier API <span className="text-[10px] opacity-75">DEMO</span></Button><label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-surface px-4 py-2 text-sm font-bold hover:border-brand-500"><Upload className="h-4 w-4" /> Upload quotation PDF<input type="file" accept="application/pdf" className="hidden" onChange={(e) => uploadPdf(e.target.files?.[0])} /></label></div>
            {pdf && <div className="mb-5 rounded-xl border border-blue-200 bg-blue-50 p-4"><div className="flex items-start justify-between gap-3"><div><p className="font-bold text-blue-900"><FileText className="mr-2 inline h-4 w-4" />{pdf.fileName} · {pdf.pageCount} page(s)</p><p className="mt-1 text-sm text-blue-800">{pdf.notice}</p></div><Badge tone={pdf.missing.length ? "orange" : "green"}>{pdf.confidence}</Badge></div>{pdf.missing.length > 0 && <p className="mt-2 text-sm font-semibold text-orange-700">Missing or uncertain: {pdf.missing.join(", ")}</p>}<details className="mt-3 text-sm"><summary className="cursor-pointer font-bold">View extracted text</summary><pre className="mt-2 max-h-36 overflow-auto whitespace-pre-wrap rounded-lg bg-surface p-3 text-xs">{pdf.text || "No text found."}</pre></details></div>}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"><Field label="Origin" value={form.origin} onChange={(v) => update("origin", v)} /><Field label="Destination" value={form.destination} onChange={(v) => update("destination", v)} /><Field label="Weight (kg)" type="number" value={form.weightKg} onChange={(v) => update("weightKg", v)} /><Field label="Budget (RM)" type="number" value={form.budget} onChange={(v) => update("budget", v)} /><Field label="Length (cm)" type="number" value={form.lengthCm} onChange={(v) => update("lengthCm", v)} /><Field label="Width (cm)" type="number" value={form.widthCm} onChange={(v) => update("widthCm", v)} /><Field label="Height (cm)" type="number" value={form.heightCm} onChange={(v) => update("heightCm", v)} /><Field label="Deadline (days)" type="number" value={form.deadlineDays} onChange={(v) => update("deadlineDays", v)} /></div><Button className="mt-5 w-full sm:w-auto" loading={busy} onClick={() => compare("MANUAL")}><Sparkles className="h-4 w-4" /> Compare & verify couriers</Button>
          </div>
        </div>
        <section className="card p-5"><div className="mb-4 flex flex-wrap items-center justify-between gap-2"><div><p className="text-xs font-black uppercase tracking-wider text-brand-600">Latest saved comparison</p><h3 className="text-xl font-black">{selected?.reference || "No comparison yet"}</h3></div>{selected && <Badge tone="blue">{eligible} eligible option{eligible === 1 ? "" : "s"}</Badge>}</div>
          {!selected ? <Empty>Enter shipment details to create a persistent comparison.</Empty> : <><div className="mb-4 grid gap-3 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-4"><div><span className="text-slate-500">Route</span><p className="font-bold">{selected.origin} → {selected.destination}</p></div><div><span className="text-slate-500">Parcel</span><p className="font-bold">{selected.weightKg} kg</p></div><div><span className="text-slate-500">Budget</span><p className="font-bold">{formatMoney(selected.budget)}</p></div><div><span className="text-slate-500">Deadline</span><p className="font-bold">{selected.deadlineDays ? `${selected.deadlineDays} days` : "Not supplied"}</p></div></div>
            <div className="overflow-x-auto"><table className="desktop-table w-full text-left text-sm"><thead><tr className="border-b border-slate-200 text-xs uppercase tracking-wider text-slate-500"><th className="px-3 py-3">Courier</th><th className="px-3 py-3">Calculated total</th><th className="px-3 py-3">ETA</th><th className="px-3 py-3">Eligibility</th><th className="px-3 py-3">Verification</th></tr></thead><tbody>{selected.quotations.map((q: any) => <tr key={q.id} className={`border-b border-slate-100 ${q.courier === recommendation?.courier ? "bg-emerald-50/60" : ""}`}><td className="px-3 py-3 font-bold">{q.courier}</td><td className="px-3 py-3 font-bold">{formatMoney(q.calculatedTotal)}</td><td className="px-3 py-3">{q.minDays ?? "?"}–{q.maxDays ?? "?"} days</td><td className="px-3 py-3"><Badge tone={q.eligible ? "green" : "red"}>{q.eligible ? <Check className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}{q.eligible ? "Eligible" : "Excluded"}</Badge></td><td className="max-w-xs px-3 py-3 text-xs text-slate-600">{q.reason}</td></tr>)}</tbody></table></div>
          </>}
        </section>
        {selected && <section className={`card border-2 p-5 ${recommendation?.status === "RECOMMENDED" ? "border-orange-200 bg-gradient-to-r from-orange-50 to-surface" : "border-red-200 bg-red-50"}`}><div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-center"><div><p className="text-xs font-black uppercase tracking-wider text-brand-600">Best courier recommendation</p><h3 className="mt-1 text-2xl font-black">{recommendation?.courier || "No Suitable Courier / Requires Review"}</h3><p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">{recommendation?.explanation}</p></div><div className="flex flex-wrap items-center gap-3">{recommendation?.courier && <div className="rounded-xl bg-surface px-5 py-3 text-center shadow-sm"><p className="text-xs font-bold text-slate-500">Potential savings</p><p className="text-xl font-black text-brand-600">{formatMoney(recommendation.savings)}</p></div>}<Button onClick={book} loading={busy} disabled={!recommendation?.courier || selected.bookings?.length > 0}><Truck className="h-4 w-4" />{selected.bookings?.length ? "Booking requested" : "Create demo booking"}</Button></div></div><p className="mt-4 flex items-center gap-2 text-xs font-semibold text-slate-500"><ShieldCheck className="h-4 w-4 text-emerald-600" /> Advisory recommendation. Booking requires confirmation and does not contact a live courier.</p></section>}
      </div>
      <aside className="card flex h-fit min-h-[520px] flex-col overflow-hidden xl:sticky xl:top-24"><div className="border-b border-slate-200 p-4"><div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-500 text-white"><Bot className="h-5 w-5" /></span><div><h3 className="font-black">Shipping Assistant</h3><p className="text-xs font-semibold text-emerald-600">● Deterministic demo guidance</p></div></div></div><div className="max-h-[430px] flex-1 space-y-3 overflow-y-auto p-4">{chat.map((m, i) => <div key={i} className={`rounded-2xl p-3 text-sm leading-6 ${m.role === "user" ? "ml-8 bg-orange-50" : "mr-4 bg-slate-100"}`}>{m.text}</div>)}</div><div className="border-t border-slate-200 p-3"><div className="mb-2 flex gap-2 overflow-x-auto"><button onClick={() => setQuestion("Why is this courier recommended?")} className="whitespace-nowrap rounded-full border px-3 py-1 text-xs font-semibold">Explain recommendation</button><button onClick={() => setQuestion("How can I reduce shipping cost?")} className="whitespace-nowrap rounded-full border px-3 py-1 text-xs font-semibold">Reduce cost</button></div><div className="flex gap-2"><input className="field" value={question} onChange={(e) => setQuestion(e.target.value)} onKeyDown={(e) => e.key === "Enter" && ask()} placeholder="Ask a shipping question…" /><button onClick={ask} aria-label="Send" className="grid h-10 w-11 place-items-center rounded-xl bg-brand-500 text-white"><Send className="h-4 w-4" /></button></div></div></aside>
    </div>
    <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"><Metric icon={CircleDollarSign} label="Demo booking value" value={formatMoney(totalSpend)} sub="Persisted booking requests" /><Metric icon={PackagePlus} label="Saved comparisons" value={String(data.shipments.length)} sub="Across all demo sessions" /><Metric icon={PackageCheck} label="Booking requests" value={String(data.bookings.length)} sub="Simulated, approval recorded" /><Metric icon={CheckCircle2} label="Latest verified options" value={String(eligible)} sub={selected ? `Updated ${formatDate(selected.updatedAt)}` : "No comparison"} /></section>
  </div>;
}

function Field({ label, value, onChange, type = "text" }: { label: string; value: string; onChange: (v: string) => void; type?: string }) { return <label><span className="label">{label}</span><input className="field" type={type} min={type === "number" ? "0" : undefined} value={value} onChange={(e) => onChange(e.target.value)} /></label>; }
function Metric({ icon: Icon, label, value, sub }: { icon: any; label: string; value: string; sub: string }) { return <div className="metric"><div className="flex items-start justify-between"><div><p className="text-sm font-semibold text-slate-500">{label}</p><p className="mt-1 text-2xl font-black">{value}</p></div><span className="grid h-10 w-10 place-items-center rounded-xl bg-orange-50 text-brand-600"><Icon className="h-5 w-5" /></span></div><p className="mt-3 text-xs text-slate-500">{sub}</p></div>; }

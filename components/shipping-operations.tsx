"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ClipboardCheck, FileUp, PackageCheck, Plus, RefreshCw, Search, ShieldAlert, X } from "lucide-react";
import { parseCsv } from "@/lib/csv";
import { bookingStates, canChangeService, demoServices, isHandedOver, parcelCategories, quoteSchema } from "@/lib/shipping-readiness";
import type { ShippingIssue } from "@/lib/shipping-readiness";
import { moneyMYR, readBusiness, type BusinessAssessment } from "@/lib/order-business";
import { formatMoney } from "@/lib/utils";
import { BusinessFields, DecisionBrief, PromiseBadge, type QuoteOption, type SellerDecision } from "./promise-profit";
import { Badge, Button, Empty } from "./ui";

type Order = {
  id: string; orderNumber: string; recipient: string | null; destination: string | null; postcode: string | null;
  parcelCategory: string | null; weightKg: number | null; lengthCm: number | null; widthCm: number | null; heightCm: number | null;
  requiredBy: string | null; budget: number | null; courier: string | null; serviceCode: string | null;
  bookingState: string; bookingReference: string | null; quote: unknown; readiness: string; held: boolean; readinessApprovedAt: string | null;
  source: string; sourceReference: string; retrievedAt: string;
  exceptions: ShippingIssue[];
  actions: { id: string; action: string; detail: string; actor: string; createdAt: string }[];
  requests: { reference: string; status: string }[];
  business: unknown;
  businessAssessment: BusinessAssessment & { fasterReducesContribution: boolean };
  financialReview: boolean;
  customerDraft: string | null;
  decisions: SellerDecision[];
};
type ImportResult = { row: number; orderNumber?: string; status: string; note?: string };
const names: Record<string, string> = {
  READY_FOR_DISPATCH_REVIEW: "Ready for dispatch review", ATTENTION_REQUIRED: "Attention required", REQUIRES_REVIEW: "Requires review",
};
const day = (value: string) => value ? new Intl.DateTimeFormat("en-MY", { timeZone: "Asia/Kuala_Lumpur", dateStyle: "medium" }).format(new Date(value)) : "Not supplied";
const dateField = (value: string | null) => value ? new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kuala_Lumpur" }).format(new Date(value)) : "";
const label = (value: string) => value.toLowerCase().replaceAll("_", " ").replace(/^./, (char) => char.toUpperCase());
const formFields = [
  ["orderNumber", "Order ID"], ["recipient", "Recipient"], ["destination", "Destination"], ["postcode", "Postcode"],
  ["weightKg", "Weight (kg)"], ["lengthCm", "Length (cm)"], ["widthCm", "Width (cm)"], ["heightCm", "Height (cm)"],
  ["requiredBy", "Required delivery date"], ["budget", "Budget (RM)"],
] as const;

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || "The service is unavailable. Refresh before retrying.");
  return data;
}

function OrderForm({ order, save, busy, cancel }: { order?: Order; save: (fields: Record<string, string>) => void; busy: boolean; cancel: () => void }) {
  return <form className="space-y-4" onSubmit={(event) => {
    event.preventDefault();
    save(Object.fromEntries(Array.from(new FormData(event.currentTarget), ([key, val]) => [key, String(val)])));
  }}>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {formFields.filter(([key]) => !order || key !== "orderNumber").map(([key, title]) =>
        <label key={key}><span className="label">{title}</span><input className="field" name={key} required={key === "orderNumber"} type={key === "requiredBy" ? "date" : "text"} defaultValue={key === "requiredBy" ? dateField(order?.requiredBy ?? null) : String(order?.[key] ?? "")} /></label>,
      )}
      <label><span className="label">Parcel category</span><select className="field" name="parcelCategory" defaultValue={order?.parcelCategory || ""}><option value="">Choose category</option>{parcelCategories.map((value) => <option key={value}>{value}</option>)}</select></label>
      {!order && <>
        <label><span className="label">Existing demo service</span><select className="field" name="serviceCode"><option value="">None or supplied separately</option>{demoServices.map((service) => <option key={service.code} value={service.code}>{service.courier} · {service.service}</option>)}</select></label>
        <label><span className="label">External courier (optional)</span><input name="courier" className="field" /></label>
        <label><span className="label">Booking state</span><select className="field" name="bookingState">{bookingStates.map((state) => <option key={state} value={state}>{label(state)}</option>)}</select></label>
        <label><span className="label">Booking confirmation reference</span><input name="bookingReference" className="field" /></label>
      </>}
    </div>
    <BusinessFields value={order?.business} />
    <div className="flex flex-wrap gap-2"><Button type="submit" loading={busy}>{order ? "Save corrections" : "Create and verify order"}</Button><Button type="button" variant="secondary" onClick={cancel}>Cancel</Button></div>
  </form>;
}

export function ShippingOperations() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [active, setActive] = useState("");
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [sorting, setSorting] = useState("new");
  const [businessFilter, setBusinessFilter] = useState("");
  const [bookingFilter, setBookingFilter] = useState("");
  const [csv, setCsv] = useState<{ rows: Record<string, string>[]; report: ImportResult[] } | null>(null);
  const [pdf, setPdf] = useState<{ fileName: string; text: string; missing: string[] } | null>(null);
  const [reply, setReply] = useState("");
  const order = orders.find(({ id }) => id === active);

  const loadOrders = async () => setOrders(await request<Order[]>("/api/orders"));
  useEffect(() => {
    void request<Order[]>("/api/orders").then(setOrders).catch((problem: Error) => setError(problem.message)).finally(() => setLoading(false));
  }, []);
  const run = async (work: () => Promise<void>) => {
    setBusy(true); setError(""); setNotice("");
    try { await work(); } catch (problem) { setError(problem instanceof Error ? problem.message : "Action failed."); }
    finally { setBusy(false); }
  };
  const sendImport = (source: string, rows: unknown[] = [], preview = false) =>
    request<{ imported: number; rows: ImportResult[] }>("/api/orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source, rows, preview }) });
  const importOrders = (source: string, rows: unknown[] = []) => run(async () => {
    const result = await sendImport(source, rows);
    if (source === "MANUAL" && !result.imported) throw new Error(result.rows[0]?.note || "This order ID already exists.");
    await loadOrders();
    setAdding(false);
    if (source === "CSV") setCsv({ rows: [], report: result.rows });
    setNotice(`${result.imported} imported · ${result.rows.filter((row) => row.status === "DUPLICATE").length} duplicates · ${result.rows.filter((row) => row.status === "INVALID").length} invalid`);
  });
  const previewCsv = (file: File) => run(async () => {
    if (!/\.csv$/i.test(file.name) || file.size > 1024 * 1024) throw new Error("Choose a CSV file up to 1 MB.");
    const parsed = parseCsv(await file.text(), ["orderNumber"]);
    const rows = parsed.map(({ values, error }) => error ? { ...values, orderNumber: "" } : values);
    const result = await sendImport("CSV", rows, true);
    setCsv({ rows, report: result.rows.map((item, index) => ({ ...item, note: parsed[index]?.error || item.note })) });
  });
  const uploadPdf = (file: File) => run(async () => {
    const body = new FormData();
    body.set("file", file);
    setPdf(await request("/api/upload/pdf", { method: "POST", body }));
  });
  const runAction = async (action: string, value?: string, fields?: Record<string, string>) => {
    if (!order) return;
    const approved = ["SELECT_SERVICE", "REVISE_COMMITMENT", "HOLD", "RELEASE", "APPROVE_READINESS", "BOOK", "VERIFY_BOOKING", "ESCALATE", "APPROVE_BUDGET_EXCEPTION", "APPROVE_DECISION"].includes(action);
    if (approved && !window.confirm(`Confirm ${label(action).toLowerCase()} for ${order.orderNumber}?`)) return;
    let result: { order: Order; options?: QuoteOption[] } | undefined;
    await run(async () => {
      try {
        const updated = await request<{ order: Order; options?: QuoteOption[] }>(`/api/orders/${order.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, value, fields, approved }) });
        result = updated;
        setOrders((current) => current.map((item) => item.id === order.id ? updated.order : item));
      } catch (problem) {
        await loadOrders().catch(() => undefined);
        throw problem;
      }
      setNotice(action === "BOOK" ? "Demo booking request saved. Provider confirmation is pending." : `${label(action)} saved.`);
    });
    return result;
  };

  const shown = useMemo(() => orders.filter((item) => {
    const searchable = `${item.orderNumber} ${item.recipient || ""} ${item.courier || ""} ${item.destination || ""}`.toLowerCase();
    return searchable.includes(search.trim().toLowerCase()) && (!filter || filter === item.readiness)
      && (!bookingFilter || bookingFilter === item.bookingState) && matchesBusinessFilter(item, businessFilter);
  }).sort((a, b) => sorting === "order" ? a.orderNumber.localeCompare(b.orderNumber) : sorting === "readiness" ? b.exceptions.length - a.exceptions.length : sorting === "impact" ? ["NORMAL", "MEDIUM", "HIGH"].indexOf(b.businessAssessment.priority) - ["NORMAL", "MEDIUM", "HIGH"].indexOf(a.businessAssessment.priority) : 0), [orders, filter, search, sorting, bookingFilter, businessFilter]);
  const latest = orders.flatMap((item) => item.actions.map((entry) => ({ ...entry, orderNumber: item.orderNumber }))).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 8);
  const includedContribution = orders.filter((item) => item.businessAssessment.financial.completeness === "COMPLETE");
  const counts = [
    ["Imported orders", orders.length], ["Ready for review", orders.filter((item) => item.readiness === "READY_FOR_DISPATCH_REVIEW").length],
    ["Attention required", orders.filter((item) => item.readiness === "ATTENTION_REQUIRED").length], ["Requires review", orders.filter((item) => item.readiness === "REQUIRES_REVIEW").length],
    ["Pending seller decisions", orders.filter(needsSellerDecision).length],
    ["Estimated contribution", moneyMYR(includedContribution.length ? includedContribution.reduce((sum, item) => sum + (item.businessAssessment.financial.contribution ?? 0), 0) : null)],
  ] as const;
  const metrics = [
    ["Confirmed promise conflicts", "confirmed"], ["Faster shipping reduces contribution", "costs-more"],
    ["Below contribution threshold", "threshold"], ["Orders needing seller decisions", "decision"],
  ] as const;

  return <div className="mx-auto max-w-[1500px] space-y-5">
    <header id="overview" className="scroll-mt-24">
      <p className="font-bold text-brand-600">HappyMart Store · Demo Mode</p>
      <h2 className="mt-1 text-3xl font-black">Shipping Promise &amp; Profit Protection</h2>
      <p className="mt-2 text-slate-600">Import orders, verify delivery promises and contribution, then approve corrective decisions.</p>
    </header>
    <div id="shipping-readiness" className="grid scroll-mt-24 gap-3 sm:grid-cols-3 xl:grid-cols-6">{counts.map(([name, count]) => <div className="card p-4" key={name}><p className="text-sm font-semibold text-slate-600">{name}</p><p className="mt-2 text-2xl font-black">{loading ? "…" : count}</p>{name === "Estimated contribution" && <p className="mt-1 text-xs text-slate-600">{includedContribution.length} complete · {orders.length - includedContribution.length} excluded</p>}</div>)}</div>
    <section className="card scroll-mt-24 p-5" id="promise-profit">
      <h3 className="text-xl font-black">Shipping Promise &amp; Profit Protection Summary</h3>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{metrics.map(([title, key]) => <a key={key} href="#exception-center" onClick={() => { setBusinessFilter(key); setFilter(""); setBookingFilter(""); setSearch(""); }} className="rounded-xl border border-orange-100 bg-orange-50 p-4 text-navy-950 transition hover:border-brand-500"><span className="block text-sm font-semibold">{title}</span><span className="mt-2 block text-2xl font-black">{orders.filter((item) => matchesBusinessFilter(item, key)).length}</span></a>)}</div>
    </section>
    {(error || notice) && <div role={error ? "alert" : "status"} className={`rounded-xl border p-3 text-sm font-semibold ${error ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>{error || notice}</div>}
    <section id="orders" className="card scroll-mt-24 space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h3 className="text-xl font-black">Import orders</h3><p className="text-sm text-slate-600">Keep existing courier choices and booking states when importing.</p></div>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => importOrders("DEMO_API")}><RefreshCw className="h-4 w-4" /> Sync Demo Orders</Button>
          <Button disabled={busy} variant="secondary" onClick={() => importOrders("BUSINESS_DEMO")}>Load promise and profit demos</Button>
          <Button disabled={busy} variant="secondary" onClick={() => setAdding(!adding)}><Plus className="h-4 w-4" /> Quick order</Button>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm font-bold"><FileUp className="h-4 w-4" /> Upload order CSV<input className="sr-only" type="file" accept=".csv,text/csv" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; if (file) void previewCsv(file); event.target.value = ""; }} /></label>
        </div>
      </div>
      {adding && <OrderForm save={(fields) => importOrders("MANUAL", [fields])} busy={busy} cancel={() => setAdding(false)} />}
      {csv && <div className="space-y-2 rounded-xl bg-slate-50 p-4"><h4 className="font-bold">{csv.rows.length ? "Order import preview" : "Order import results"}</h4><ul className="max-h-48 overflow-auto text-sm">{csv.report.map((item) => <li className="border-b py-1" key={item.row}>{item.orderNumber || `Record ${item.row}`} · {label(item.status)} · {item.note}</li>)}</ul><div className="flex gap-2">{csv.rows.length > 0 && <Button disabled={busy} onClick={() => importOrders("CSV", csv.rows)}>Confirm import</Button>}<Button variant="secondary" onClick={() => setCsv(null)}>Close report</Button></div></div>}
      <div id="exception-center" className="flex scroll-mt-24 flex-wrap items-center gap-3 border-t pt-4">
        <label className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-slate-500" /><input className="field pl-9" aria-label="Search orders" placeholder="Search order, courier or recipient" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <select className="field w-auto" aria-label="Readiness filter" value={filter} onChange={(event) => setFilter(event.target.value)}><option value="">All readiness states</option>{Object.entries(names).map(([value, title]) => <option key={value} value={value}>{title}</option>)}</select>
        <select className="field w-auto" aria-label="Business filter" value={businessFilter} onChange={(event) => setBusinessFilter(event.target.value)}><option value="">All business states</option><option value="selected">Courier selected</option><option value="unselected">Courier unselected</option><option value="promise">Promise conflict or risk</option><option value="confirmed">Confirmed conflict</option><option value="costs-more">Faster shipping reduces contribution</option><option value="threshold">Below contribution threshold</option><option value="missing">Missing profitability data</option><option value="decision">Pending seller decision</option></select>
        <select className="field w-auto" aria-label="Booking state filter" value={bookingFilter} onChange={(event) => setBookingFilter(event.target.value)}><option value="">All booking states</option>{bookingStates.map((state) => <option key={state} value={state}>{label(state)}</option>)}</select>
        <select className="field w-auto" aria-label="Sort orders" value={sorting} onChange={(event) => setSorting(event.target.value)}><option value="new">Newest first</option><option value="order">Order ID</option><option value="readiness">Most exceptions</option><option value="impact">Business priority</option></select>
      </div>
      {loading ? <Empty>Loading orders…</Empty> : !shown.length ? <Empty>{orders.length ? "No orders match these filters." : "Sync demo orders or create a quick order to begin."}</Empty> :
        <div className="overflow-x-auto"><table className="w-full min-w-[940px] text-left text-sm"><thead className="bg-slate-50"><tr>{["Order ID", "Courier / booking", "Commitment", "Contribution", "Shipping readiness", "Promise status", "Financial risk", "Recommended action"].map((title) => <th className="px-3 py-3 font-bold" key={title}>{title}</th>)}</tr></thead>
          <tbody>{shown.map((item) => <tr className="border-b border-slate-100" key={item.id}>
            <td className="p-3"><button className="font-bold text-brand-600 underline underline-offset-4" onClick={() => setActive(item.id)}>{item.orderNumber}</button><p className="text-slate-600">{item.recipient || "—"}</p></td>
            <td className="p-3">{item.courier || "Unselected"}<p className="text-slate-600">{label(item.bookingState)}</p></td>
            <td className="p-3">{item.businessAssessment.promise.date || "—"}</td>
            <td className="p-3 font-semibold">{moneyMYR(item.businessAssessment.financial.contribution)}</td>
            <td className="p-3"><Readiness value={item.readiness} />{item.held && <Badge tone="orange">On hold</Badge>}</td>
            <td className="p-3"><PromiseBadge status={item.businessAssessment.promise.status} /></td>
            <td className="p-3">{item.financialReview ? <Badge tone="red">Reapproval needed</Badge> : item.businessAssessment.financial.belowThreshold ? <Badge tone="orange">Below threshold</Badge> : item.businessAssessment.financial.completeness !== "COMPLETE" ? <Badge>Unverified</Badge> : <Badge tone="green">Verified</Badge>}</td>
            <td className="p-3">{item.financialReview ? "Review updated quote" : item.exceptions[0]?.recommendation || (item.businessAssessment.financial.belowThreshold ? "Review contribution trade-off" : needsSellerDecision(item) ? "Review pending decision" : "Review order for dispatch")}</td>
          </tr>)}</tbody></table></div>}
    </section>
    <section id="shipping-decisions" className="card scroll-mt-24 p-5">
      <h3 className="text-xl font-black">Quotation evidence</h3><p className="mt-1 text-sm text-slate-600">Optional PDF text extraction for checking supplied quotations. Courier selection is available inside an order.</p>
      <label className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm font-bold"><FileUp className="h-4 w-4" /> Review quotation PDF<input className="sr-only" type="file" accept="application/pdf" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadPdf(file); event.target.value = ""; }} /></label>
      {pdf && <details open className="mt-4"><summary className="cursor-pointer font-bold">{pdf.fileName}{pdf.missing.length ? ` · Missing or uncertain: ${pdf.missing.join(", ")}` : ""}</summary><pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap bg-slate-50 p-3 text-sm">{pdf.text || "No selectable text found."}</pre></details>}
    </section>
    <section id="action-center" className="card scroll-mt-24 p-5"><h3 className="text-xl font-black">Resolution planner</h3><p className="mt-1 text-sm text-slate-600">Open a decision brief to approve a trade-off or correct its evidence.</p><div className="mt-2 flex flex-wrap gap-2">{orders.filter(needsSellerDecision).slice(0, 12).map((item) => <Button key={item.id} variant="secondary" onClick={() => setActive(item.id)}>{item.orderNumber}</Button>)}</div><h4 className="mt-5 font-bold">Recent shipping actions</h4>{latest.length ? <ul className="mt-2 divide-y text-sm">{latest.map((entry) => <li className="py-2" key={entry.id}>{entry.orderNumber} · {label(entry.action)} · {entry.actor} · {day(entry.createdAt)}</li>)}</ul> : <p className="mt-2 text-slate-600">Actions appear here after an order is imported.</p>}</section>
    <section id="shipments" className="card scroll-mt-24 p-5"><h3 className="text-xl font-black">Booking and shipment records</h3><ul className="mt-2 divide-y text-sm">{orders.filter((item) => !canChangeService(item.bookingState)).map((item) => <li key={item.id} className="py-2"><button className="font-bold text-brand-600" onClick={() => setActive(item.id)}>{item.orderNumber}</button> · {label(item.bookingState)} · {item.bookingReference || "Confirmation unavailable"}</li>)}</ul></section>
    <section id="shipping-assistant" className="card scroll-mt-24 p-5"><h3 className="text-xl font-black">Shipping assistant</h3><p className="text-sm text-slate-600">Deterministic guidance based on verified order records.</p><form className="mt-3 flex flex-wrap items-center gap-2" onSubmit={(event) => { event.preventDefault(); const data = new FormData(event.currentTarget); const item = orders.find(({ id }) => id === data.get("order")); void run(async () => { const result = await request<{ answer: string }>("/api/assistant", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ context: "SME", question: data.get("question"), selected: item ? { orderId: item.id } : undefined }) }); setReply(result.answer); }); }}><select className="field w-auto" name="order" aria-label="Assistant order"><option value="">General guidance</option>{orders.map((item) => <option key={item.id} value={item.id}>{item.orderNumber}</option>)}</select><input name="question" className="field max-w-sm" aria-label="Shipping question" required minLength={2} placeholder="What should I correct before dispatch?" /><Button type="submit" disabled={busy}>Ask</Button></form>{reply && <p className="mt-3 rounded-xl bg-slate-50 p-3 text-sm">{reply}</p>}</section>
    <section id="analytics" className="card scroll-mt-24 p-5"><h3 className="text-xl font-black">Readiness breakdown</h3>{Object.entries(names).map(([key, title]) => { const count = orders.filter((item) => item.readiness === key).length; return <div key={key} className="mt-3 grid grid-cols-[minmax(0,13rem)_1fr_auto] items-center gap-2 text-sm"><span>{title}</span><meter aria-label={title} min={0} max={Math.max(1, orders.length)} value={count} className="w-full" /><b>{count}</b></div>; })}</section>
    <section id="integrations" className="card scroll-mt-24 p-5"><h3 className="text-xl font-black">Integrations</h3><p className="mt-1 text-slate-600">Order sync and courier quotations use synthetic demo sources. Live courier booking and tracking are disconnected.</p></section>
    <section id="settings" className="card scroll-mt-24 p-5"><h3 className="text-xl font-black">Workspace settings</h3><p className="mt-1 text-slate-600">HappyMart Store · MYR · Malaysia time · Seller demo role</p></section>
    {order && <OrderDrawer key={order.id} order={order} close={() => setActive("")} runAction={runAction} busy={busy} error={error} notice={notice} />}
  </div>;
}

function needsSellerDecision(order: Order) {
  const open = order.decisions.some(({ state, kind }) => state === "PENDING_APPROVAL" || (kind === "REVISE_COMMITMENT" && state === "REQUIRES_REVIEW"));
  const confirmed = order.decisions.some(({ state, kind }) => state === "CONFIRMED" && kind !== "REVISE_COMMITMENT");
  return !order.courier || order.financialReview || open || !confirmed && (
    ["CONFLICT", "AT_RISK"].includes(order.businessAssessment.promise.status) || order.businessAssessment.financial.belowThreshold
  );
}

function matchesBusinessFilter(order: Order, filter: string) {
  const { promise, financial, fasterReducesContribution } = order.businessAssessment;
  switch (filter) {
    case "selected": return Boolean(order.courier);
    case "unselected": return !order.courier;
    case "promise": return ["CONFLICT", "AT_RISK"].includes(promise.status);
    case "confirmed": return promise.status === "CONFLICT";
    case "costs-more": return fasterReducesContribution;
    case "threshold": return financial.belowThreshold;
    case "missing": return financial.completeness !== "COMPLETE";
    case "decision": return needsSellerDecision(order);
    default: return true;
  }
}

function Readiness({ value }: { value: string }) {
  return <Badge tone={value === "READY_FOR_DISPATCH_REVIEW" ? "green" : value === "REQUIRES_REVIEW" ? "red" : "orange"}>{names[value] || value}</Badge>;
}

function OrderDrawer({ order, close, busy, error, notice, runAction }: {
  order: Order; close: () => void; busy: boolean; error: string; notice: string;
  runAction: (action: string, value?: string, fields?: Record<string, string>) => Promise<{ order: Order; options?: QuoteOption[] } | undefined>;
}) {
  const [editing, setEditing] = useState(false);
  const [options, setOptions] = useState<QuoteOption[]>([]);
  const [reason, setReason] = useState("");
  const [date, setDate] = useState("");
  const [bookingEvidence, setBookingEvidence] = useState("");
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.showModal();
    return () => {
      dialog.close();
      document.body.style.overflow = originalOverflow;
    };
  }, []);
  const stored = quoteSchema.safeParse(order.quote);
  const quote = stored.success ? stored.data : null;
  const locked = isHandedOver(order.bookingState);
  const ready = order.readiness === "READY_FOR_DISPATCH_REVIEW";
  const marketplace = readBusiness(order.business)?.commitmentType === "MARKETPLACE";
  return createPortal(<dialog
    ref={dialogRef}
    aria-labelledby="order-title"
    className="fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-none w-full max-w-3xl overflow-auto bg-white p-5 text-navy-950 shadow-2xl backdrop:bg-slate-950/40 sm:p-7"
    onCancel={(event) => { event.preventDefault(); close(); }}
    onClick={(event) => {
      if (event.target === event.currentTarget && event.clientX < event.currentTarget.getBoundingClientRect().left) close();
    }}
  >
      <header className="mb-5 flex items-start justify-between gap-2"><div><p className="font-bold text-brand-600">Verify and act</p><h3 id="order-title" className="text-2xl font-black">{order.orderNumber} · {order.recipient || "Order detail"}</h3></div><Button autoFocus variant="ghost" aria-label="Close order" onClick={close}><X className="h-5 w-5" /></Button></header>
      <div className="mb-4 flex flex-wrap gap-2"><Readiness value={order.readiness} /><Badge tone="blue">{label(order.bookingState)}</Badge>{order.held && <Badge tone="orange">On hold</Badge>}{order.readinessApprovedAt && <Badge tone="green">Readiness approved</Badge>}</div>
      {(error || notice) && <p role={error ? "alert" : "status"} className={`mb-4 rounded-xl p-3 text-sm ${error ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800"}`}>{error || notice}</p>}
      <DecisionBrief order={order} busy={busy} options={options} locked={locked} canSelect={canChangeService(order.bookingState)}
        compare={async () => { const result = await runAction("COMPARE"); if (result?.options) setOptions(result.options); }}
        act={async (action, value) => { const result = await runAction(action, value); if (result && action === "APPROVE_DECISION") setOptions([]); return result; }} />
      <dl className="mb-4 grid gap-3 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-2">{[
        ["Destination", [order.destination, order.postcode].filter(Boolean).join(" ")], ["Parcel", `${order.weightKg ?? "?"} kg · ${[order.lengthCm, order.widthCm, order.heightCm].join(" × ")} cm · ${order.parcelCategory || "Category missing"}`],
        ["Delivery commitment", order.businessAssessment.promise.date || "None"], ["Budget", formatMoney(order.budget)],
        ["Courier", quote ? `${quote.courier} · ${quote.service}` : order.courier], ["Booking reference", order.bookingReference],
        ["Order provenance", `${label(order.source)} · ${order.sourceReference} · ${day(order.retrievedAt)}`],
        ["Quotation provenance", quote ? `${quote.source} · ${quote.reference} · retrieved ${day(quote.retrievedAt)} · valid until ${day(quote.expiresAt)}` : "Unverified"],
        ["Verified quotation", quote && !order.exceptions.some((item) => ["SOURCE_RELIABILITY", "CHARGE_DISCREPANCY"].includes(item.code)) ? `${formatMoney(quote.total)} · ${quote.minDays}–${quote.maxDays} days` : "Requires verified evidence"],
      ].map(([key, val]) => <div key={key}><dt className="font-bold">{key}</dt><dd>{val || "Not supplied"}</dd></div>)}</dl>
      {editing && <OrderForm order={order} busy={busy} cancel={() => setEditing(false)} save={async (fields) => { if (await runAction("EDIT", undefined, fields)) { setEditing(false); setOptions([]); } }} />}
      <section className="my-5 space-y-3"><h4 className="flex items-center gap-2 text-lg font-black"><ShieldAlert className="h-5 w-5 text-brand-600" /> Shipping exceptions</h4>
        {order.exceptions.length ? order.exceptions.map((issue, i) => <div className="rounded-xl border border-slate-200 p-3" key={`${issue.code}-${i}`}><div className="flex flex-wrap gap-2"><b>{label(issue.code)}</b><Badge tone={issue.severity === "REVIEW" ? "red" : "orange"}>{issue.severity === "REVIEW" ? "Verify information" : "Blocking issue"}</Badge></div><p className="mt-1 text-sm">{issue.evidence}</p><p className="mt-1 text-sm font-semibold">{issue.recommendation}</p></div>) : <p className="text-sm">No blocking issue found in the verified information. Review the order before dispatch.</p>}
      </section>
      <section className="space-y-3 border-t pt-4"><h4 className="flex items-center gap-2 text-lg font-black"><ClipboardCheck className="h-5 w-5 text-brand-600" /> Corrective actions</h4>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy || locked} variant="secondary" onClick={() => setEditing(!editing)}>Edit order / correct address or parcel</Button>
          <Button disabled={busy || !order.serviceCode || locked} variant="secondary" onClick={() => runAction("REFRESH_QUOTE")}>Refresh demo quotation</Button>
          {order.source === "BUSINESS_DEMO" && <Button disabled={busy || !order.serviceCode || !canChangeService(order.bookingState)} variant="secondary" onClick={async () => { if (await runAction("SIMULATE_QUOTE_CHANGE")) setOptions([]); }}>Simulate RM3 rate increase</Button>}
          <Button disabled={busy || locked || (order.held && !ready)} variant="secondary" onClick={() => runAction(order.held ? "RELEASE" : "HOLD")}>{order.held ? "Release hold" : "Hold order"}</Button>
          <Button disabled={busy || locked || !ready || order.held || Boolean(order.readinessApprovedAt)} onClick={() => runAction("APPROVE_READINESS")}><PackageCheck className="h-4 w-4" /> Approve readiness</Button>
          <Button disabled={busy || !ready || order.held || order.financialReview || order.bookingState !== "COURIER_SELECTED"} onClick={() => runAction("BOOK")}>Create demo booking request</Button>
        </div>
        {marketplace ? <p className="text-sm text-slate-600">Marketplace commitments stay in force while an authorised revision request is reviewed.</p> : <div className="flex flex-wrap items-end gap-2"><label><span className="label">Revised delivery commitment</span><input type="date" className="field" value={date} onChange={(event) => setDate(event.target.value)} /></label><Button variant="secondary" disabled={busy || locked || !date} onClick={async () => { if (await runAction("REVISE_COMMITMENT", date)) setOptions([]); }}>Save revised commitment</Button></div>}
        {order.bookingState === "BOOKING_PENDING" && order.requests.length > 0 && <p className="rounded-xl bg-orange-50 p-3 text-sm">Local demo request {order.requests[0].reference} is pending. Check the original booking source before taking any further action.</p>}
        {["BOOKING_PENDING", "BOOKED"].includes(order.bookingState) && !order.requests.length && order.exceptions.some(({ code }) => code === "BOOKING_INCONSISTENCY") && <div className="flex flex-wrap items-end gap-2"><label><span className="label">Source booking confirmation</span><input className="field" value={bookingEvidence} onChange={(event) => setBookingEvidence(event.target.value)} /></label><Button variant="secondary" disabled={busy || !bookingEvidence.trim()} onClick={() => runAction("VERIFY_BOOKING", bookingEvidence)}>Record confirmation</Button></div>}
        <div className="flex flex-wrap items-end gap-2"><label className="flex-1"><span className="label">Reason for review or budget exception</span><input className="field" value={reason} onChange={(event) => setReason(event.target.value)} /></label><Button variant="secondary" disabled={busy || !reason.trim()} onClick={() => runAction("ESCALATE", reason)}>Escalate for review</Button>{order.exceptions.some((item) => item.code === "BUDGET_CONFLICT") && <Button variant="secondary" disabled={busy || !reason.trim()} onClick={() => runAction("APPROVE_BUDGET_EXCEPTION", reason)}>Approve budget exception</Button>}</div>
      </section>
      <section className="mt-5 border-t pt-4"><h4 className="text-lg font-black">Action history</h4><ul className="mt-2 divide-y">{order.actions.map((item) => <li key={item.id} className="py-2 text-sm"><b>{label(item.action)}</b> · {item.actor} · {new Date(item.createdAt).toLocaleString("en-MY", { timeZone: "Asia/Kuala_Lumpur" })}<p>{item.detail}</p></li>)}</ul></section>
  </dialog>, document.body);
}

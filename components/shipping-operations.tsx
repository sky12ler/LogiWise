"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ClipboardCheck, FileUp, PackageCheck, Plus, RefreshCw, Search, ShieldAlert, X } from "lucide-react";
import { parseCsv } from "@/lib/csv";
import { bookingStates, canChangeService, demoServices, isHandedOver, parcelCategories, quoteSchema } from "@/lib/shipping-readiness";
import type { ShippingIssue } from "@/lib/shipping-readiness";
import { moneyMYR, readBusiness, type BusinessAssessment } from "@/lib/order-business";
import { formatMoney } from "@/lib/utils";
import { BusinessFields, DecisionBrief, PromiseBadge, type QuoteOption, type SellerDecision } from "./promise-profit";
import { Badge, Button, Empty } from "./ui";
import { WorkflowSteps } from "./workflow-steps";
import { useAssistantDialogHost, useAssistantRecord } from "./assistant-workspace";
import type { OrderAnalysis } from "@/lib/sme-orders";
import type { quotationReview } from "@/lib/quotation-reviews";
import { EvidenceFields, QuotationOutput, verificationLabels } from "./shipping-output";
import { MarketBenchmark, ShipmentBoard, ShipmentDetail } from "./shipment-lifecycle";

type Order = {
  id: string; orderNumber: string; recipient: string | null; destination: string | null; postcode: string | null;
  origin: string | null; servicePreference: string | null; analysis: OrderAnalysis; updatedAt: string; communication: unknown;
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
  ["orderNumber", "Order ID"], ["recipient", "Recipient"], ["origin", "Origin"], ["destination", "Destination"], ["postcode", "Postcode"], ["servicePreference", "Service preference"],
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
        <label><span className="label">Existing tracking number</span><input name="providerTrackingId" className="field" /></label>
        <details className="sm:col-span-2"><summary className="cursor-pointer text-sm font-bold">Imported source references</summary>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <label><span className="label">Source platform</span><input name="sourcePlatform" className="field" placeholder="Marketplace or order system" /></label>
            <label><span className="label">External order ID</span><input name="externalOrderId" className="field" /></label>
            <label><span className="label">OMS parcel reference</span><input name="omsReference" className="field" /></label>
            <label><span className="label">OMS weight (kg)</span><input name="omsWeightKg" inputMode="decimal" className="field" /></label>
          </div>
        </details>
      </>}
    </div>
    <BusinessFields value={order?.business} />
    <div className="flex flex-wrap gap-2"><Button type="submit" loading={busy}>{order ? "Save corrections" : "Check shipping & profit risks"}</Button><Button type="button" variant="secondary" onClick={cancel}>Cancel</Button></div>
  </form>;
}

export function ShippingOperations() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [active, setActive] = useState("");
  const [stage, setStage] = useState(1);
  const reviewOrder = (id: string, step?: number) => {
    const selected = orders.find((item) => item.id === id);
    setActive(id);
    setStage(step ?? (selected && !canChangeService(selected.bookingState) && selected.analysis.lifecycle.issues.length ? 3 : 2));
  };
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [sorting, setSorting] = useState("new");
  const [businessFilter, setBusinessFilter] = useState("");
  const [bookingFilter, setBookingFilter] = useState("");
  const [csv, setCsv] = useState<{ rows: Record<string, string>[]; report: ImportResult[] } | null>(null);
  const [pdf, setPdf] = useState<ReturnType<typeof quotationReview> | null>(null);
  const [quoteHistory, setQuoteHistory] = useState<{ id: string; fileName: string; createdAt: string }[]>([]);
  const order = orders.find(({ id }) => id === active);
  useAssistantRecord(order?.id || pdf?.analysis.id, order?.orderNumber || pdf?.analysis.shipment.reference || pdf?.fileName, !order && pdf ? "quotation" : undefined);

  const loadOrders = async () => {
    const loaded = await request<Order[]>("/api/orders");
    setOrders(loaded);
    return loaded;
  };
  useEffect(() => {
    void request<Order[]>("/api/orders").then(setOrders).catch((problem: Error) => setError(problem.message)).finally(() => setLoading(false));
    void request<typeof quoteHistory>("/api/upload/pdf").then(setQuoteHistory).catch(() => undefined);
    const selectSection = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      if (id === "orders" || id === "exception-center" || id === "shipments") {
        setActive(""); setStage(id === "orders" ? 1 : id === "shipments" ? 2 : 3); setFilter(""); setBookingFilter(""); setSearch(""); setBusinessFilter(id === "exception-center" ? "attention" : "");
        if (id === "exception-center") requestAnimationFrame(() => document.getElementById("shipments")?.scrollIntoView({ block: "start" }));
      }
    };
    window.addEventListener("logiwise-navigation", selectSection);
    return () => window.removeEventListener("logiwise-navigation", selectSection);
  }, []);
  const run = async (work: () => Promise<void>) => {
    setBusy(true); setError(""); setNotice("");
    try { await work(); } catch (problem) { setError(problem instanceof Error ? problem.message : "Action failed."); }
    finally { setBusy(false); }
  };
  const sendImport = (source: string, rows: unknown[] = [], preview = false) =>
    request<{ imported: number; updated: number; rows: ImportResult[] }>("/api/orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source, rows, preview }) });
  const importOrders = (source: string, rows: unknown[] = []) => run(async () => {
    const result = await sendImport(source, rows);
    if (source === "MANUAL" && !result.imported && !result.updated) throw new Error(result.rows[0]?.note || "This order ID already exists.");
    const loaded = await loadOrders();
    if (["SAMPLE", "MANUAL", "TRADEOFF_DEMO"].includes(source)) {
      const sample = loaded.find((item) => item.orderNumber === result.rows[0]?.orderNumber);
      if (sample) reviewOrder(sample.id);
    }
    setAdding(false);
    if (source === "CSV") setCsv({ rows: [], report: result.rows });
    setNotice(`${result.imported} imported · ${result.updated} updated · ${result.rows.filter((row) => row.status === "DUPLICATE").length} duplicates · ${result.rows.filter((row) => row.status === "INVALID").length} invalid`);
  });
  const previewCsv = (file: File) => run(async () => {
    if (!/\.csv$/i.test(file.name) || file.size > 1024 * 1024) throw new Error("Choose a CSV file up to 1 MB.");
    const parsed = parseCsv(await file.text(), ["orderNumber"]);
    const rows = parsed.map(({ values, error }) => error ? { ...values, orderNumber: "" } : values);
    const result = await sendImport("CSV", rows, true);
    setCsv({ rows, report: result.rows.map((item, index) => ({ ...item, note: parsed[index]?.error || item.note })) });
  });
  const showQuotation = (review: ReturnType<typeof quotationReview>) => {
    setPdf(review); setActive(""); setStage(2);
    requestAnimationFrame(() => document.getElementById("shipping-decisions")?.scrollIntoView({ block: "start" }));
  };
  const loadQuotationHistory = async () => setQuoteHistory(await request("/api/upload/pdf"));
  const uploadPdf = (document: File | "complete" | "incomplete" | "conflicting") => run(async () => {
    const body = new FormData();
    if (typeof document === "string") body.set("demo", document); else body.set("file", document);
    showQuotation(await request("/api/upload/pdf", { method: "POST", body }));
    await loadQuotationHistory();
  });
  const clarify = (fields: FormData) => run(async () => {
    if (!pdf) return;
    const data = Object.fromEntries([...fields].filter(([, value]) => typeof value === "string" && value.trim()));
    showQuotation(await request(`/api/upload/pdf?id=${encodeURIComponent(pdf.analysis.id)}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
    }));
    await loadQuotationHistory();
  });
  const importTrackingDemo = (selected: Order) => run(async () => {
    const { lifecycle } = selected.analysis;
    if (!lifecycle.trackingId) return;
    try {
      await request(`/api/orders/${encodeURIComponent(selected.id)}/events`, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ simulated: true, trackingId: lifecycle.trackingId, providerEventId: "demo-delay-report",
          status: "DELAYED", occurredAt: selected.retrievedAt, description: "Synthetic carrier webhook reports a delay. A replacement ETA is unverified." }) });
      setNotice("Synthetic tracking evidence imported.");
    } finally { await loadOrders(); }
  });
  const runAction = async (action: string, value?: string, fields?: Record<string, string>) => {
    if (!order) return;
    const approved = ["SELECT_SERVICE", "REVISE_COMMITMENT", "ACCEPT_SOURCE_COMMITMENT", "HOLD", "RELEASE", "APPROVE_READINESS", "BOOK", "VERIFY_BOOKING", "REQUEST_COURIER", "ESCALATE", "APPROVE_BUDGET_EXCEPTION", "APPROVE_DECISION"].includes(action);
    if (approved && !window.confirm(`Confirm ${label(action).toLowerCase()} for ${order.orderNumber}${action === "ACCEPT_SOURCE_COMMITMENT" ? ` using marketplace date ${value}` : ""}?`)) return;
    let result: { order: Order; options?: QuoteOption[] } | undefined;
    await run(async () => {
      try {
        const updated = await request<{ order: Order; options?: QuoteOption[] }>(`/api/orders/${order.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, value, fields, approved }) });
        result = updated;
        setOrders((current) => current.map((item) => item.id === order.id ? updated.order : item));
        if (action === "BOOK" || action === "CONFIRM_BOOKING") setStage(3);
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
  const metrics = [
    ["Orders Needing Attention", "attention"], ["Delivery Promises at Risk", "promise"],
    ["Profitability Risks", "threshold"], ["Pending Decisions", "decision"],
  ] as const;
  return <div className="mx-auto max-w-[1500px] space-y-5">
    <header id="overview" className="scroll-mt-24">
      <p className="font-bold text-brand-600">HappyMart Store · Demo Mode</p>
      <h2 className="mt-1 text-3xl font-black">Shipping Promise &amp; Profit Protection</h2>
      <p className="mt-2 text-slate-600">Spot shipping problems early, protect customer commitments and make smarter order decisions.</p>
    </header>
    <WorkflowSteps labels={["Import & Verify", "Review Risks & Decisions", "Approve, Act & Monitor"]} current={stage} choose={(step) => {
      setStage(step);
      if (step > 1 && !order) requestAnimationFrame(() => document.getElementById("shipments")?.scrollIntoView({ block: "start" }));
    }} />
    <section aria-label="Shipping promise and profit summary" id="promise-profit" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      {metrics.map(([title, key]) => <a key={key} href="#exception-center" onClick={() => { setActive(""); setStage(1); setBusinessFilter(key); setFilter(""); setBookingFilter(""); setSearch(""); }} className="card border-blue-100 p-4 hover:border-brand-500"><span className="block text-sm font-semibold text-slate-600">{title}</span><span className="mt-1 block text-2xl font-black">{loading ? "…" : orders.filter((item) => matchesBusinessFilter(item, key)).length}</span></a>)}
    </section>
    {!order && <div className="flex flex-wrap items-center gap-2">
      <Button onClick={() => { setStage(3); requestAnimationFrame(() => document.getElementById("shipments")?.scrollIntoView({ block: "start" })); }}>Review Orders Needing Attention</Button>
      <Button variant="secondary" onClick={() => { setStage(1); document.getElementById("orders")?.scrollIntoView({ block: "start" }); }}>Import Orders</Button>
      <Button variant="ghost" disabled={busy} onClick={() => run(async () => { await loadOrders(); setNotice("Shipping readiness and source checks refreshed."); })}>Check Shipping Readiness</Button>
      <Button variant="ghost" onClick={() => { setStage(1); setAdding(true); document.getElementById("orders")?.scrollIntoView({ block: "start" }); }}>Plan New Shipment</Button>
    </div>}
    <div hidden={Boolean(order)}><ShipmentBoard orders={orders} open={reviewOrder} attentionView={stage !== 2} /></div>
    {!order && (error || notice) && <div role={error ? "alert" : "status"} className={`rounded-xl border p-3 text-sm font-semibold ${error ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>{error || notice}</div>}
    <div className={order ? "grid items-start gap-5 xl:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]" : ""}>
    <section id="orders" className="card min-w-0 scroll-mt-24 space-y-4 p-5">
      {order ? <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-xl font-black">My orders</h3><Button variant="secondary" onClick={() => { setActive(""); setStage(1); setAdding(true); }}>Add another order</Button></div> : <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><p className="text-sm font-bold text-brand-600">Step 1 of 3</p><h3 className="text-xl font-black">Add your order</h3><p className="text-sm text-slate-600">Start with a sample, an existing order or a CSV import.</p></div>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} variant="secondary" onClick={() => importOrders("SAMPLE")}>Try a sample order</Button>
          <Button disabled={busy} variant="secondary" onClick={() => importOrders("DEMO_API")}><RefreshCw className="h-4 w-4" /> Sync demo store orders</Button>
          <Button disabled={busy} variant="secondary" onClick={() => setAdding(!adding)}><Plus className="h-4 w-4" /> Quick order</Button>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm font-bold"><FileUp className="h-4 w-4" /> Upload order CSV<input className="sr-only" type="file" accept=".csv,text/csv" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; if (file) void previewCsv(file); event.target.value = ""; }} /></label>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm font-bold"><FileUp className="h-4 w-4" /> Upload quotation PDF<input className="sr-only" type="file" accept=".pdf,application/pdf" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadPdf(file); event.target.value = ""; }} /></label>
        </div>
      </div>
      <details className="text-sm"><summary className="cursor-pointer font-semibold">More sample scenarios</summary><div className="mt-2 flex flex-wrap gap-2">
        <Button disabled={busy} variant="secondary" onClick={() => importOrders("BUSINESS_DEMO")}>Load promise and profit demos</Button>
        <Button disabled={busy} variant="secondary" onClick={() => importOrders("RISK_DEMO")}>Load shipping risk demos</Button>
        <Button disabled={busy} variant="secondary" onClick={() => uploadPdf("complete")}>Try PartyRock quotation</Button>
        <Button disabled={busy} variant="secondary" onClick={() => uploadPdf("incomplete")}>Try missing-budget quotation</Button>
        <Button disabled={busy} variant="secondary" onClick={() => importOrders("TRADEOFF_DEMO")}>Try RM7 contribution trade-off</Button>
        <Button disabled={busy} variant="secondary" onClick={() => importOrders("LIFECYCLE_DEMO")}>Load shipping lifecycle demos</Button>
        <Button disabled={busy} variant="secondary" onClick={() => importOrders("SOURCE_DEMO")}>Load source verification demos</Button>
      </div></details>
      {adding && <OrderForm save={(fields) => importOrders("MANUAL", [fields])} busy={busy} cancel={() => setAdding(false)} />}
      {csv && <div className="space-y-2 rounded-xl bg-slate-50 p-4"><h4 className="font-bold">{csv.rows.length ? "Order import preview" : "Order import results"}</h4><ul className="max-h-48 overflow-auto text-sm">{csv.report.map((item) => <li className="border-b py-1" key={item.row}>{item.orderNumber || `Record ${item.row}`} · {label(item.status)} · {item.note}</li>)}</ul><div className="flex gap-2">{csv.rows.length > 0 && <Button disabled={busy} onClick={() => importOrders("CSV", csv.rows)}>Confirm import</Button>}<Button variant="secondary" onClick={() => setCsv(null)}>Close report</Button></div></div>}
      </>}
      <div id="exception-center" className="flex scroll-mt-24 flex-wrap items-center gap-3 border-t pt-4">
        <label className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-slate-500" /><input className="field pl-9" aria-label="Search orders" placeholder="Search order, courier or recipient" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <select className="field w-auto" aria-label="Readiness filter" value={filter} onChange={(event) => setFilter(event.target.value)}><option value="">All readiness states</option>{Object.entries(names).map(([value, title]) => <option key={value} value={value}>{title}</option>)}</select>
        <select className="field w-auto" aria-label="Business filter" value={businessFilter} onChange={(event) => setBusinessFilter(event.target.value)}><option value="">All business states</option><option value="attention">Orders needing attention</option><option value="selected">Courier selected</option><option value="unselected">Courier unselected</option><option value="promise">Promise conflict or risk</option><option value="confirmed">Confirmed conflict</option><option value="costs-more">Faster shipping reduces contribution</option><option value="threshold">Below contribution threshold</option><option value="missing">Missing profitability data</option><option value="decision">Pending seller decision</option></select>
        <select className="field w-auto" aria-label="Booking state filter" value={bookingFilter} onChange={(event) => setBookingFilter(event.target.value)}><option value="">All booking states</option>{bookingStates.map((state) => <option key={state} value={state}>{label(state)}</option>)}</select>
        <select className="field w-auto" aria-label="Sort orders" value={sorting} onChange={(event) => setSorting(event.target.value)}><option value="new">Newest first</option><option value="order">Order ID</option><option value="readiness">Most exceptions</option><option value="impact">Business priority</option></select>
      </div>
      {loading ? <Empty>Loading orders…</Empty> : !shown.length ? <Empty>{orders.length ? "No orders match these filters." : "Sync demo orders or create a quick order to begin."}</Empty> :
        <>
        <ul className={`divide-y ${order ? "" : "xl:hidden"}`}>{shown.map((item) => <li key={item.id}>
          <button type="button" className={`min-h-16 w-full rounded-xl p-3 text-left ${order?.id === item.id ? "bg-orange-50" : "hover:bg-blue-50"}`} onClick={() => reviewOrder(item.id)}>
            <span className="flex flex-wrap items-center justify-between gap-2"><strong>{item.orderNumber}</strong><Readiness value={item.readiness} /></span>
            <span className="mt-1 block text-sm">{item.courier || "Courier unselected"} · {moneyMYR(item.businessAssessment.financial.contribution)}</span>
            <span className="mt-1 block text-sm text-slate-600">{item.exceptions[0]?.recommendation || (item.businessAssessment.financial.belowThreshold ? "Review contribution" : "Review order")}</span>
          </button>
        </li>)}</ul>
        <div className={`overflow-x-auto ${order ? "hidden" : "hidden xl:block"}`}><table className="w-full min-w-[940px] text-left text-sm"><thead className="bg-slate-50"><tr>{["Order ID", "Courier / booking", "Commitment", "Contribution", "Shipping readiness", "Promise status", "Financial risk", "Recommended action"].map((title) => <th className="px-3 py-3 font-bold" key={title}>{title}</th>)}</tr></thead>
          <tbody>{shown.map((item) => <tr className="border-b border-slate-100" key={item.id}>
            <td className="p-3"><button className="font-bold text-brand-600 underline underline-offset-4" onClick={() => reviewOrder(item.id)}>{item.orderNumber}</button><p className="text-slate-600">{item.recipient || "—"}</p></td>
            <td className="p-3">{item.courier || "Unselected"}<p className="text-slate-600">{label(item.bookingState)}</p></td>
            <td className="p-3">{item.businessAssessment.promise.date || "—"}</td>
            <td className="p-3 font-semibold">{moneyMYR(item.businessAssessment.financial.contribution)}</td>
            <td className="p-3"><Readiness value={item.readiness} />{item.held && <Badge tone="orange">On hold</Badge>}</td>
            <td className="p-3"><PromiseBadge status={item.businessAssessment.promise.status} /></td>
            <td className="p-3">{item.financialReview ? <Badge tone="red">Reapproval needed</Badge> : item.businessAssessment.financial.belowThreshold ? <Badge tone="orange">Below threshold</Badge> : item.businessAssessment.financial.completeness !== "COMPLETE" ? <Badge>Unverified</Badge> : <Badge tone="green">Verified</Badge>}</td>
            <td className="p-3">{item.financialReview ? "Review updated quote" : item.exceptions[0]?.recommendation || (item.businessAssessment.financial.belowThreshold ? "Review contribution trade-off" : needsSellerDecision(item) ? "Review pending decision" : "Review order for dispatch")}</td>
          </tr>)}</tbody></table></div></>}
    </section>
    <div id="seller-detail-panel" className={order ? "hidden min-w-0 xl:block" : "hidden"} />
    </div>
    {pdf && !order && <section id="shipping-decisions" className="card scroll-mt-24 space-y-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="break-words text-xl font-black">Quotation analysis</h3><Button variant="ghost" onClick={() => { setPdf(null); setStage(1); }}>Close quotation</Button></div>
      <QuotationOutput analysis={pdf.analysis} busy={busy} clarify={clarify} />
      <details className="text-sm"><summary className="cursor-pointer font-bold">Extracted source text</summary><pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap break-words bg-slate-50 p-3">{pdf.text || "No selectable text found."}</pre></details>
    </section>}
    {quoteHistory.length > 0 && <details className="card p-5"><summary className="cursor-pointer font-black">Quotation history</summary><ul className="mt-2 divide-y">
      {quoteHistory.map((entry) => <li key={entry.id} className="py-2 text-sm"><button className="font-bold text-brand-600 underline" disabled={busy} onClick={() => run(async () => showQuotation(await request(`/api/upload/pdf?id=${encodeURIComponent(entry.id)}`)))}>{entry.fileName}</button> · {day(entry.createdAt)}</li>)}
    </ul></details>}
    <details id="action-center" className="card scroll-mt-24 p-5"><summary className="cursor-pointer font-black">Order and decision history</summary><p className="mt-1 text-sm text-slate-600">Open a decision brief to approve a trade-off or correct its evidence.</p><div className="mt-2 flex flex-wrap gap-2">{orders.filter(needsSellerDecision).slice(0, 12).map((item) => <Button key={item.id} variant="secondary" onClick={() => reviewOrder(item.id)}>{item.orderNumber}</Button>)}</div><h4 className="mt-5 font-bold">Recent shipping actions</h4>{latest.length ? <ul className="mt-2 divide-y text-sm">{latest.map((entry) => <li className="py-2" key={entry.id}>{entry.orderNumber} · {label(entry.action)} · {entry.actor} · {day(entry.createdAt)}</li>)}</ul> : <p className="mt-2 text-slate-600">Actions appear here after an order is imported.</p>}</details>
    <details id="analytics" className="card scroll-mt-24 p-5"><summary className="cursor-pointer font-black">Shipping analytics</summary><p className="my-3 text-sm">Estimated contribution from {includedContribution.length} complete orders · {moneyMYR(includedContribution.length ? includedContribution.reduce((sum, item) => sum + (item.businessAssessment.financial.contribution ?? 0), 0) : null)}</p>{Object.entries(names).map(([key, title]) => { const count = orders.filter((item) => item.readiness === key).length; return <div key={key} className="mt-3 grid grid-cols-[minmax(0,13rem)_1fr_auto] items-center gap-2 text-sm"><span>{title}</span><meter aria-label={title} min={0} max={Math.max(1, orders.length)} value={count} className="w-full" /><b>{count}</b></div>; })}</details>
    <details id="integrations" className="card scroll-mt-24 p-5"><summary className="cursor-pointer font-black">Integrations</summary><p className="mt-1 text-slate-600">Order sync and courier quotations use synthetic demo sources. Live courier booking and tracking are disconnected.</p></details>
    <details id="settings" className="card scroll-mt-24 p-5"><summary className="cursor-pointer font-black">Workspace settings</summary><p className="mt-1 text-slate-600">HappyMart Store · MYR · Malaysia time · Seller demo role</p></details>
    {order && <OrderDrawer key={order.id} order={order} stage={stage} changeStage={setStage} close={() => setActive("")} runAction={runAction} refresh={loadOrders}
      importTracking={() => importTrackingDemo(order)} busy={busy} error={error} notice={notice} />}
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
    case "attention": return order.analysis.priority.attention;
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

function OrderDrawer({ order, close, busy, error, notice, runAction, refresh, importTracking, stage, changeStage }: {
  order: Order; close: () => void; busy: boolean; error: string; notice: string; stage: number; changeStage: (stage: number) => void;
  runAction: (action: string, value?: string, fields?: Record<string, string>) => Promise<{ order: Order; options?: QuoteOption[] } | undefined>;
  refresh: () => Promise<unknown>;
  importTracking: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [reason, setReason] = useState("");
  const [date, setDate] = useState("");
  const [bookingEvidence, setBookingEvidence] = useState("");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const setAssistantHost = useAssistantDialogHost();
  const bindDialog = useCallback((dialog: HTMLDialogElement | null) => {
    dialogRef.current = dialog;
    setAssistantHost(dialog);
  }, [setAssistantHost]);
  const [desktop, setDesktop] = useState(() => window.matchMedia("(min-width: 1280px)").matches);
  useEffect(() => {
    const query = window.matchMedia("(min-width: 1280px)");
    const resize = (event: MediaQueryListEvent) => setDesktop(event.matches);
    query.addEventListener("change", resize);
    return () => query.removeEventListener("change", resize);
  }, []);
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
  }, [desktop]);
  const stored = quoteSchema.safeParse(order.quote);
  const quote = stored.success ? stored.data : null;
  const locked = isHandedOver(order.bookingState);
  const choosing = stage === 3;
  const advance = () => changeStage(3);
  const ready = order.readiness === "READY_FOR_DISPATCH_REVIEW";
  const marketplace = readBusiness(order.business)?.commitmentType === "MARKETPLACE";
  const bookingCheck = order.actions.find((entry) => entry.action === "CHECK_BOOKING");
  const content = <>
      <header className="mb-5 flex items-start justify-between gap-2"><div><p className="font-bold text-brand-600">Step {stage} of 3 · {["Import & Verify", "Review Risks & Decisions", "Approve, Act & Monitor"][stage - 1]}</p><h3 id="order-title" className="text-2xl font-black">{order.orderNumber} · {order.recipient || "Order detail"}</h3></div><Button autoFocus variant="ghost" aria-label="Back to my orders" onClick={close}><X className="h-5 w-5" /> Back</Button></header>
      <div className="mb-4 flex flex-wrap gap-2">{canChangeService(order.bookingState) && <Readiness value={order.readiness} />}<Badge tone="blue">{label(order.bookingState)}</Badge>{order.held && <Badge tone="orange">On hold</Badge>}{canChangeService(order.bookingState) && order.readinessApprovedAt && <Badge tone="green">Readiness approved</Badge>}</div>
      {(error || notice) && <p role={error ? "alert" : "status"} className={`mb-4 rounded-xl p-3 text-sm ${error ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800"}`}>{error || notice}</p>}
      <div className="mb-4 flex flex-wrap gap-2" aria-label="Shipment workflow stages">
        {["Import & Verify", "Review Risks & Decisions", "Approve, Act & Monitor"].map((name, index) => <Button key={name} variant={stage === index + 1 ? "secondary" : "ghost"} aria-pressed={stage === index + 1} onClick={() => changeStage(index + 1)}>{name}</Button>)}
      </div>
      {stage >= 2 && !canChangeService(order.bookingState) && <ShipmentDetail id={order.id} lifecycle={order.analysis.lifecycle} commitment={order.analysis.business.promise.date} busy={busy}
        mockRequest={order.requests.some(({ reference }) => reference.startsWith("DEMO-"))} action={(name, value) => { void runAction(name, value); }}
        importTracking={order.bookingReference && order.analysis.lifecycle.trackingId && !order.analysis.lifecycle.simulated ? importTracking : undefined} />}
      <section className="my-4 space-y-3 rounded-xl border border-blue-100 bg-blue-50 p-4">
      <div className="flex flex-wrap justify-between gap-2"><h4 className="font-black">Shipment Details &amp; Validation</h4><Badge tone={order.analysis.verification === "VERIFIED" ? "green" : "orange"}>{verificationLabels[order.analysis.verification]}</Badge></div>
      <EvidenceFields fields={[
        ["Origin", order.origin], ["Destination", [order.destination, order.postcode].filter(Boolean).join(" ") || null],
        ["Weight", order.weightKg === null ? null : `${order.weightKg} kg`], ["Dimensions", [order.lengthCm, order.widthCm, order.heightCm].map((entry) => entry ?? "unsupplied").join(" × ") + " cm"], ["Parcel type", order.parcelCategory],
        ["Service preference", order.servicePreference],
        ["Delivery commitment", order.businessAssessment.promise.date || "None"], ["Budget", formatMoney(order.budget)],
        ["Booking status", label(order.bookingState)],
        ["Courier", quote ? `${quote.courier} · ${quote.service}` : order.courier], ["Booking reference", order.bookingReference],
        ["Order provenance", `${label(order.source)} · ${order.sourceReference} · ${day(order.retrievedAt)}`],
      ]} />
      <details><summary className="cursor-pointer text-sm font-bold">View quotation evidence</summary><div className="mt-2"><EvidenceFields fields={[
        ["Quotation provenance", quote ? `${quote.source} · ${quote.reference} · retrieved ${day(quote.retrievedAt)} · valid until ${day(quote.expiresAt)}` : "Unverified"],
        ["Base price", quote ? formatMoney(quote.base) : null], ["Additional fees", quote ? formatMoney(quote.surcharge) : null],
        ["Stated total", quote ? formatMoney(quote.total) : null], ["Restrictions", quote ? `${quote.maxWeight} kg · ${quote.maxSide} cm per side · ${quote.categories.join(", ")} · ${quote.regions.join(" / ")}` : null],
        ["Verified quotation", quote && !order.exceptions.some((item) => ["SOURCE_RELIABILITY", "CHARGE_DISCREPANCY"].includes(item.code)) ? `${formatMoney(quote.total)} · ${quote.minDays}–${quote.maxDays} days` : "Requires verified evidence"],
      ]} /></div></details></section>
      <section className="my-4 rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm">
        <div className="flex flex-wrap justify-between gap-2"><h4 className="font-black">Shipping Verification Result</h4><Readiness value={order.readiness} /></div>
        {order.analysis.sourceVerification.findings.length ? <ul className="mt-2 space-y-2">
          {order.analysis.sourceVerification.findings.map((item) => <li key={item.code} className="rounded-lg border bg-white p-3">
            <p className="font-bold">{label(item.code)}</p><p>{item.evidence}</p>
            <p className="mt-1 text-xs text-slate-600">{item.source} · {item.timestamp ? day(item.timestamp) : "Source time not supplied"}</p>
            <p className="mt-1">{item.recommendation}</p><p className="mt-1 text-xs font-semibold">Blocked: {item.blocked.join(", ")}</p>
            {item.correction === "EDIT" && !locked && <Button className="mt-2" variant="secondary" onClick={() => setEditing(true)}>Correct order</Button>}
            {item.correction === "REFRESH_QUOTE" && order.serviceCode && !locked && <Button className="mt-2" variant="secondary" disabled={busy} onClick={() => runAction("REFRESH_QUOTE")}>Refresh verified quotation</Button>}
            {item.correction === "CHECK_BOOKING" && <Button className="mt-2" variant="secondary" disabled={busy} onClick={() => runAction("CHECK_BOOKING")}>Check booking evidence</Button>}
            {item.code === "SOURCE_PROMISE_CONFLICT" && order.analysis.sourceVerification.marketplaceDate && order.analysis.business.promise.type === "MARKETPLACE" &&
              <Button className="mt-2" variant="secondary" disabled={busy} onClick={() => runAction("ACCEPT_SOURCE_COMMITMENT", order.analysis.sourceVerification.marketplaceDate ?? undefined)}>Confirm verified marketplace date</Button>}
          </li>)}</ul> : <p className="mt-2">Available source checks found no conflicting order, quote or tracking references.</p>}
        <details className="mt-2"><summary className="cursor-pointer font-semibold">Relevant evidence and source policy</summary>
          <ul className="mt-2 list-disc pl-5">{order.analysis.sourceVerification.provenance.map((source) => <li key={`${source.source}-${source.reference}`}>{source.source} · {source.reference} · {source.timestamp ? day(source.timestamp) : "Timestamp not supplied"}</li>)}</ul>
          <p className="mt-2">{order.analysis.sourceVerification.policy}</p>
          {order.analysis.lineItems.length > 0 && <ul className="mt-2 list-disc pl-5">{order.analysis.lineItems.map((item, index) => <li key={`${item.sku}-${index}`}>{item.sku} · {item.quantity} unit(s)</li>)}</ul>}
        </details>
      </section>
      {order.analysis.priority.attention && <section className="my-4 rounded-xl border border-orange-200 bg-orange-50 p-4 text-sm">
        <h4 className="font-black">Shipping Resolution Planner</h4>
        <p className="mt-2 font-semibold">{order.analysis.resolution.problem}</p>
        <p>{order.analysis.resolution.next}</p>
        <details className="mt-2"><summary className="cursor-pointer font-semibold">Evidence, impact, approval and follow-up</summary>
          <div className="mt-2 space-y-1"><p>{order.analysis.resolution.evidence}</p><p>{order.analysis.resolution.source} · {day(order.analysis.resolution.observedAt)}</p>
            <p>{order.analysis.resolution.customerImpact}</p><p>{order.analysis.resolution.financialImpact || "Review the contribution calculation for known financial impact."}</p>
            {order.analysis.resolution.viableOptions.length > 0 && <p>Verified service options: {order.analysis.resolution.viableOptions.join(", ")}</p>}
            <p>{order.analysis.resolution.approval} {order.analysis.resolution.executor}</p><p>Latest record: {order.analysis.resolution.outcome}</p>
            <p>Follow-up: {order.analysis.resolution.followUp}</p></div></details>
      </section>}
      {editing && <OrderForm order={order} busy={busy} cancel={() => setEditing(false)} save={async (fields) => { if (await runAction("EDIT", undefined, fields)) setEditing(false); }} />}
      <section className="my-5 space-y-3"><h4 className="flex items-center gap-2 text-lg font-black"><ShieldAlert className="h-5 w-5 text-brand-600" /> AI Shipping Problems &amp; Risk Analysis</h4>
        {order.analysis.problems.map((issue, i) => <div className="rounded-xl border border-slate-200 p-3" key={`${issue.code}-${i}`}><div className="flex flex-wrap gap-2"><b className="first-letter:uppercase">{issue.title}</b><Badge tone={issue.severity === "REVIEW" ? "red" : "orange"}>{issue.severity === "REVIEW" ? "Requires verification" : issue.severity === "ADVISORY" ? "Documented risk" : "Verified conflict"}</Badge></div><p className="mt-1 text-sm">{issue.evidence}</p><p className="mt-1 text-sm font-semibold">{issue.correction}</p>
          <details className="mt-2 text-sm"><summary className="cursor-pointer font-semibold">Impact and corrective action</summary><p className="mt-2">{issue.customerImpact}</p>{issue.financialImpact && <p className="mt-1">{issue.financialImpact}</p>}
          {!locked && <div className="mt-2 flex flex-wrap gap-2">
            {issue.code === "ORDER_COMPLETENESS" && <Button variant="secondary" disabled={busy} onClick={() => setEditing(true)}>Correct order details</Button>}
            {issue.code === "FINANCIAL_EVIDENCE" && <Button variant="secondary" disabled={busy} onClick={() => setEditing(true)}>Correct order costs</Button>}
            {issue.financialImpact && issue.code !== "FINANCIAL_EVIDENCE" && <a className="inline-flex items-center px-2 font-semibold underline" href="#decision-brief">View financial impact</a>}
            {["SOURCE_RELIABILITY", "CHARGE_DISCREPANCY"].includes(issue.code) && order.serviceCode && <Button variant="secondary" disabled={busy} onClick={() => runAction("REFRESH_QUOTE")}>Refresh demo quotation</Button>}
            {["DEADLINE_CONFLICT", "SERVICE_ELIGIBILITY", "BUDGET_CONFLICT", "COURIER_REQUIRED"].includes(issue.code) && canChangeService(order.bookingState) && <Button variant="secondary" disabled={busy} onClick={() => { advance(); void runAction("COMPARE"); }}>Review alternatives</Button>}
            {issue.code === "DEADLINE_CONFLICT" && !order.held && <Button variant="secondary" disabled={busy} onClick={() => { advance(); void runAction("HOLD"); }}>Hold order</Button>}
            {issue.code === "BOOKING_INCONSISTENCY" && <Button variant="secondary" disabled={busy} onClick={() => runAction("CHECK_BOOKING")}>Check recorded booking status</Button>}
          </div>}</details></div>)}
        {!order.analysis.problems.length && <p className="text-sm">No shipping or contribution issue found in the documented evidence.</p>}
      </section>
      <DecisionBrief order={order} choosing={choosing} busy={busy} locked={locked} canSelect={canChangeService(order.bookingState)}
        compare={() => { void runAction("COMPARE"); }} act={runAction} onCommunicationChange={refresh} />
      <MarketBenchmark benchmark={order.analysis.benchmark} />
      {stage === 3 && order.bookingState === "COURIER_SELECTED" && <section className="my-4 rounded-xl border border-orange-200 bg-orange-50 p-4 text-sm">
        <h4 className="font-black">Review and approve mock booking</h4>
        <p className="my-2">{quote ? `${quote.courier} · ${quote.service} · ${formatMoney(quote.total)} · ${quote.minDays}–${quote.maxDays} days` : "Verify the current quotation before booking."}</p>
        <Button disabled={busy || !ready || order.held || order.financialReview || !quote} onClick={() => runAction("BOOK")}>Approve and request mock booking</Button>
      </section>}
      {!choosing && <Button className="mb-4" onClick={advance}>Continue to approvals and actions</Button>}
      {choosing && <details className="space-y-3 rounded-xl border p-4"><summary className="cursor-pointer font-bold">Correct, hold, or book</summary><h4 className="flex items-center gap-2 text-lg font-black"><ClipboardCheck className="h-5 w-5 text-brand-600" /> Corrective actions</h4>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy || locked} variant="secondary" onClick={() => setEditing(!editing)}>Edit order / correct address or parcel</Button>
          <Button disabled={busy || !order.serviceCode || locked} variant="secondary" onClick={() => runAction("REFRESH_QUOTE")}>Refresh demo quotation</Button>
          {order.source === "BUSINESS_DEMO" && <Button disabled={busy || !order.serviceCode || !canChangeService(order.bookingState)} variant="secondary" onClick={() => runAction("SIMULATE_QUOTE_CHANGE")}>Simulate RM3 rate increase</Button>}
          <Button disabled={busy || locked || (order.held && !ready)} variant="secondary" onClick={() => runAction(order.held ? "RELEASE" : "HOLD")}>{order.held ? "Release hold" : "Hold order"}</Button>
          <Button disabled={busy || locked || !ready || order.held || Boolean(order.readinessApprovedAt)} onClick={() => runAction("APPROVE_READINESS")}><PackageCheck className="h-4 w-4" /> Approve readiness</Button>
          {!canChangeService(order.bookingState) && <Button disabled={busy} variant="secondary" onClick={() => runAction("CHECK_BOOKING")}>Check recorded booking status</Button>}
        </div>
        {marketplace ? <p className="text-sm text-slate-600">Marketplace commitments stay in force while an authorised revision request is reviewed.</p> : <div className="flex flex-wrap items-end gap-2"><label><span className="label">Revised delivery commitment</span><input type="date" className="field" value={date} onChange={(event) => setDate(event.target.value)} /></label><Button variant="secondary" disabled={busy || locked || !date} onClick={() => runAction("REVISE_COMMITMENT", date)}>Save revised commitment</Button></div>}
        {order.bookingState === "BOOKING_PENDING" && order.requests.length > 0 && <p className="rounded-xl bg-orange-50 p-3 text-sm">Local demo request {order.requests[0].reference} is pending. Check the original booking source before taking any further action.</p>}
        {bookingCheck && <p className="rounded-xl bg-blue-50 p-3 text-sm">{bookingCheck.detail}</p>}
        {["BOOKING_PENDING", "BOOKED"].includes(order.bookingState) && !order.requests.length && order.exceptions.some(({ code }) => code === "BOOKING_INCONSISTENCY") && <div className="flex flex-wrap items-end gap-2"><label><span className="label">Source booking confirmation</span><input className="field" value={bookingEvidence} onChange={(event) => setBookingEvidence(event.target.value)} /></label><Button variant="secondary" disabled={busy || !bookingEvidence.trim()} onClick={() => runAction("VERIFY_BOOKING", bookingEvidence)}>Record confirmation</Button></div>}
        <div className="flex flex-wrap items-end gap-2"><label className="flex-1"><span className="label">Reason for review or budget exception</span><input className="field" value={reason} onChange={(event) => setReason(event.target.value)} /></label><Button variant="secondary" disabled={busy || !reason.trim()} onClick={() => runAction("ESCALATE", reason)}>Escalate for review</Button>{order.exceptions.some((item) => item.code === "BUDGET_CONFLICT") && <Button variant="secondary" disabled={busy || !reason.trim()} onClick={() => runAction("APPROVE_BUDGET_EXCEPTION", reason)}>Approve budget exception</Button>}</div>
      </details>}
      <details className="mt-5 border-t pt-4"><summary className="cursor-pointer font-bold">Action history</summary><ul className="mt-2 divide-y">{order.actions.map((item) => <li key={item.id} className="py-2 text-sm"><b>{label(item.action)}</b> · {item.actor} · {new Date(item.createdAt).toLocaleString("en-MY", { timeZone: "Asia/Kuala_Lumpur" })}<p>{item.detail}</p></li>)}</ul></details>
  </>;
  const panel = desktop ? document.getElementById("seller-detail-panel") : null;
  if (panel) return createPortal(<article aria-labelledby="order-title" className="card min-w-0 border-blue-100 p-5">{content}</article>, panel);
  return createPortal(<dialog
    ref={bindDialog}
    aria-labelledby="order-title"
    className="fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-none w-full max-w-3xl overflow-auto bg-white p-5 pb-24 text-navy-950 shadow-2xl backdrop:bg-slate-950/40 sm:p-7 sm:pb-24"
    onCancel={(event) => { event.preventDefault(); close(); }}
    onClick={(event) => {
      if (event.target === event.currentTarget && event.clientX < event.currentTarget.getBoundingClientRect().left) close();
    }}
  >
    {content}
  </dialog>, document.body);
}

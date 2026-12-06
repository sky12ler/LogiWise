"use client";

import { useEffect, useMemo, useState } from "react";
import { ClipboardCheck, FileUp, PackageCheck, Plus, RefreshCw, Search, ShieldAlert } from "lucide-react";
import { parseCsv } from "@/lib/csv";
import { destinations, getFeature, type WorkspaceNavigation } from "@/lib/workspace-navigation";
import { FeatureExplorer, FeatureTabs, FilterChips, useFeatureExample } from "./workspace-features";
import { ContextHelp } from "./context-help";
import { bookingStates, canChangeService, demoServices, isHandedOver, parcelCategories, quoteSchema } from "@/lib/shipping-readiness";
import type { ShippingIssue } from "@/lib/shipping-readiness";
import { moneyMYR, readBusiness, type BusinessAssessment } from "@/lib/order-business";
import { formatMoney } from "@/lib/utils";
import { BusinessFields, DecisionBrief, type QuoteOption, type SellerDecision } from "./promise-profit";
import { compareBusinessPriority } from "@/lib/business-priority";
import { Badge, Button, Empty, focusSection } from "./ui";
import { WorkflowSteps } from "./workflow-steps";
import { useAssistantRecord } from "./assistant-workspace";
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

export function ShippingOperations({ navigation }: { navigation: WorkspaceNavigation }) {
  const { route, navigate } = navigation;
  const feature = getFeature("SME", route.feature);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [workflow, setWorkflow] = useState<{ record: string; stage: number }>();
  const stage = workflow && workflow.record === route.record ? workflow.stage : 2;
  const setStage = (value: number) => {
    if (route.record) setWorkflow({ record: route.record, stage: value });
  };
  const reviewOrder = (id: string, step = 2, fromShipment = false) => {
    setError("");
    setNotice("");
    setWorkflow({ record: id, stage: step });
    navigate(fromShipment ? { view: "shipments", record: id } : { view: "orders", filter: route.filter, record: id });
    focusSection("order-title");
  };
  const [adding, setAdding] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [sorting, setSorting] = useState("impact");
  const businessFilter = route.view === "orders" ? route.filter || "" : "";
  const [bookingFilter, setBookingFilter] = useState("");
  const [csv, setCsv] = useState<{ rows: Record<string, string>[]; report: ImportResult[] } | null>(null);
  const [pdf, setPdf] = useState<ReturnType<typeof quotationReview> | null>(null);
  const [quoteHistory, setQuoteHistory] = useState<{ id: string; fileName: string; createdAt: string }[]>([]);
  const order = orders.find(({ id }) => id === route.record);
  const shownPdf = route.view === "shipping-decisions" && route.filter === "quotation" ? pdf : null;
  useAssistantRecord(order?.id || shownPdf?.analysis.id, order?.orderNumber || shownPdf?.analysis.shipment.reference || shownPdf?.fileName, !order && shownPdf ? "quotation" : undefined);

  const loadOrders = async (signal?: AbortSignal) => {
    const loaded = await request<Order[]>("/api/orders", { signal });
    setOrders(loaded);
    setLoadError("");
    return loaded;
  };
  useEffect(() => {
    const controller = new AbortController();
    void request<Order[]>("/api/orders", { signal: controller.signal })
      .then(setOrders)
      .catch((problem: Error) => { if (!controller.signal.aborted) setLoadError(problem.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    void request<typeof quoteHistory>("/api/upload/pdf", { signal: controller.signal }).then(setQuoteHistory).catch(() => undefined);
    return () => controller.abort();
  }, []);
  const run = async (work: () => Promise<void>) => {
    setBusy(true); setError(""); setNotice("");
    try { await work(); } catch (problem) { setError(problem instanceof Error ? problem.message : "Action failed."); }
    finally { setBusy(false); }
  };
  const sendImport = (source: string, rows: unknown[] = [], preview = false, signal?: AbortSignal, example?: string) =>
    request<{ imported: number; updated: number; rows: ImportResult[] }>("/api/orders", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source, rows, preview, example }), signal,
    });
  const examples = useFeatureExample("SME", navigation, async ({ fixture }, signal) => {
    const matching = (list: Order[]) => list.find(({ orderNumber, source }) => orderNumber === fixture.reference && source === fixture.source);
    let sample = matching(orders);
    if (!sample) {
      await sendImport(fixture.source, [], false, signal, fixture.reference);
      sample = matching(await loadOrders(signal));
    }
    if (!sample) throw new Error("The saved example could not be opened. Its reference may belong to a different record.");
    setError("");
    setNotice("");
    setWorkflow({ record: sample.id, stage: 2 });
    return sample.id;
  });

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
    setPdf(review); navigate({ view: "shipping-decisions", filter: "quotation" });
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
      setNotice(action === "BOOK" ? "Demo booking request saved. Provider confirmation is pending."
        : action === "COMPARE" ? "Courier comparison refreshed and saved." : `${label(action)} saved.`);
    });
    return result;
  };

  const shown = useMemo(() => orders.filter((item) => {
    const searchable = `${item.orderNumber} ${item.recipient || ""} ${item.courier || ""} ${item.destination || ""}`.toLowerCase();
    return searchable.includes(search.trim().toLowerCase()) && (!filter || filter === item.readiness)
      && (!bookingFilter || bookingFilter === item.bookingState) && matchesBusinessFilter(item, businessFilter);
  }).sort((a, b) => sorting === "order" ? a.orderNumber.localeCompare(b.orderNumber) : sorting === "readiness" ? b.exceptions.length - a.exceptions.length : sorting === "impact" ? compareBusinessPriority(a.analysis.priority, b.analysis.priority) || a.orderNumber.localeCompare(b.orderNumber) : 0), [orders, filter, search, sorting, bookingFilter, businessFilter]);
  const latest = orders.flatMap((item) => item.actions.map((entry) => ({ ...entry, orderNumber: item.orderNumber, orderId: item.id }))).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const decisions = orders.flatMap((item) => item.decisions.filter(({ kind }) => kind !== "COMPARISON").map((decision) => ({ ...decision, orderId: item.id, orderNumber: item.orderNumber }))).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const includedContribution = orders.filter((item) => item.businessAssessment.financial.completeness === "COMPLETE");
  const metrics = [
    ["Orders Needing Attention", "attention"], ["Customer Promises at Risk", "promise"],
    ["Profitability Risks", "threshold"], ["Pending Decisions", "decision"],
  ] as const;
  const chips = [
    ["", "All Orders"], ["attention", "Needs Attention"], ["promise", "Promise Risk"],
    ["threshold", "Profit Risk"], ["review", "Requires Review"], ["booked", "Booked"],
  ] as const;
  const urgent = orders.filter(({ analysis }) => analysis.priority.attention).sort((a, b) => compareBusinessPriority(a.analysis.priority, b.analysis.priority)).slice(0, 3);
  const goToOrders = (value = "") => navigate({ view: "orders", filter: value });
  const viewTitle = destinations.SME.find(({ id }) => id === route.view)?.label;
  return <div className="mx-auto max-w-[1500px] space-y-5">
    <header className="space-y-1">
      <p className="text-sm font-semibold text-slate-600">HappyMart Store · Demo Mode</p>
      <h2 className="text-2xl font-black sm:text-3xl">{route.view === "overview" ? "Shipping Promise & Profit Protection" : viewTitle}</h2>
    </header>
    {route.view === "overview" && <>
      <section aria-label="Shipping promise and profit summary" data-tour="seller-overview" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {metrics.map(([title, key]) => <button type="button" key={key} onClick={() => goToOrders(key)} className="card min-w-0 p-3 text-left hover:border-brand-500 sm:p-4">
          <span className="block text-sm font-semibold text-slate-600">{title}</span>
          <strong className="mt-1 block text-2xl">{loading || loadError ? "—" : orders.filter((item) => matchesBusinessFilter(item, key)).length}</strong>
        </button>)}
      </section>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => goToOrders("attention")}>Review Orders Needing Attention</Button>
        <Button data-tour="explore-shipping-decisions" variant="secondary" onClick={() => navigate({ view: "shipping-decisions" })}>Explore Features</Button>
        <Button variant="ghost" onClick={() => { setAdding(true); goToOrders(); }}>Import or create an order</Button>
      </div>
      <section className="card space-y-2 p-4"><h3 className="font-black">Priority orders</h3>
        {urgent.length ? <ul className="divide-y">{urgent.map((item) => <li key={item.id}><button type="button" className="decision-row" onClick={() => reviewOrder(item.id)}><strong>{item.orderNumber}</strong><span className="block text-sm">{item.analysis.priority.next}</span></button></li>)}</ul>
          : !loading && !loadError && <p className="text-sm text-slate-600">{orders.length ? "No orders need attention." : "Import existing orders or open an example in Shipping Decisions."}</p>}
      </section>
    </>}
    {loadError && route.view !== "orders" && <div role="alert" className="decision-warning">{loadError} <Button variant="secondary" disabled={busy} onClick={() => run(async () => { await loadOrders(); })}>Retry loading orders</Button></div>}
    {route.record && !order && !loading && !loadError && <Empty>This order is unavailable in the seller workspace. <Button variant="secondary" onClick={() => goToOrders()}>Back to Orders</Button></Empty>}
    {!order && (error || notice) && <div role={error ? "alert" : "status"} className={`rounded-xl border p-3 text-sm font-semibold ${error ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>{error || notice}</div>}
    {route.view === "orders" && !order && <section id="orders" data-tour="seller-import" tabIndex={-1} className="card scroll-mt-24 space-y-3 p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={busy} onClick={() => setAdding(!adding)}><Plus className="h-4 w-4" /> Quick order</Button>
        <label className="upload-control"><FileUp className="h-4 w-4" /> Upload order CSV<input className="sr-only" type="file" accept=".csv,text/csv" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; if (file) void previewCsv(file); event.target.value = ""; }} /></label>
        <label className="upload-control"><FileUp className="h-4 w-4" /> Upload quotation PDF<input className="sr-only" type="file" accept=".pdf,application/pdf" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadPdf(file); event.target.value = ""; }} /></label>
      </div>
      <details className="text-sm"><summary className="cursor-pointer font-semibold">Developer / Demo Test Data</summary><div className="mt-2 flex flex-wrap gap-2">
        <Button disabled={busy} variant="secondary" onClick={() => importOrders("DEMO_API")}><RefreshCw className="h-4 w-4" /> Sync demo store orders</Button>
        <Button disabled={busy} variant="secondary" onClick={() => importOrders("SAMPLE")}>Try a sample order</Button>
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
    </section>}
    {route.view === "shipments" && !order && !loadError && (loading ? <p role="status">Loading shipments…</p> : <ShipmentBoard orders={orders} open={(id, step) => reviewOrder(id, step, true)} />)}
    {route.view === "shipping-decisions" && !shownPdf && (order ? <FeatureTabs role="SME" {...navigation} booked={!canChangeService(order.bookingState)} /> : <FeatureExplorer role="SME" navigation={navigation} examples={examples}
      choices={(item) => orders.filter((record) => item.orderScope !== "booked" || !canChangeService(record.bookingState)).map((record) => ({
        id: record.id, reference: record.orderNumber, summary: `${record.courier || "Courier unselected"} · ${label(record.bookingState)}`,
      }))} />)}
    {route.view === "orders" && !order && <section className="card min-w-0 space-y-3 p-3 sm:p-4" aria-labelledby="seller-queue">
      <h3 id="seller-queue" data-tour="seller-queue" tabIndex={-1} className="decision-anchor text-xl font-black">Business Priority Queue</h3>
      <FilterChips label="Filter orders" value={businessFilter} options={chips.map(([key, title]) => [key, title, orders.filter((item) => matchesBusinessFilter(item, key)).length])}
        choose={goToOrders} />
      <div className="flex flex-wrap items-center gap-2">
        {(search || filter || businessFilter || bookingFilter) && <Button variant="ghost" onClick={() => { setSearch(""); setFilter(""); setBookingFilter(""); goToOrders(""); }}>Clear filters</Button>}
        <label className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-slate-500" /><input className="field pl-9" aria-label="Search orders" placeholder="Search order, courier or recipient" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <select className="field w-auto" aria-label="Readiness filter" value={filter} onChange={(event) => setFilter(event.target.value)}><option value="">All readiness states</option>{Object.entries(names).map(([value, title]) => <option key={value} value={value}>{title}</option>)}</select>
        <select className="field w-auto" aria-label="Business filter" value={businessFilter} onChange={(event) => goToOrders(event.target.value)}><option value="">All business states</option><option value="attention">Orders needing attention</option><option value="selected">Courier selected</option><option value="unselected">Courier unselected</option><option value="promise">Promise conflict or risk</option><option value="confirmed">Confirmed conflict</option><option value="costs-more">Faster shipping reduces contribution</option><option value="threshold">Below contribution threshold</option><option value="missing">Missing profitability data</option><option value="decision">Pending seller decision</option><option value="review">Requires review</option><option value="booked">Booked</option></select>
        <select className="field w-auto" aria-label="Booking state filter" value={bookingFilter} onChange={(event) => setBookingFilter(event.target.value)}><option value="">All booking states</option>{bookingStates.map((state) => <option key={state} value={state}>{label(state)}</option>)}</select>
        <select className="field w-auto" aria-label="Sort orders" value={sorting} onChange={(event) => setSorting(event.target.value)}><option value="new">Newest first</option><option value="order">Order ID</option><option value="readiness">Most exceptions</option><option value="impact">Business priority</option></select>
      </div>
      {loading ? <p role="status">Loading orders…</p> : loadError ? <div role="alert" className="decision-warning"><p>{loadError}</p><Button className="mt-2" variant="secondary" disabled={busy} onClick={() => run(async () => { try { await loadOrders(); } catch (problem) { setLoadError(problem instanceof Error ? problem.message : "The order service is unavailable."); } })}>Retry loading orders</Button></div> : !shown.length ? <Empty>{!orders.length ? "Start by trying a sample order or importing your existing orders." : businessFilter === "attention" && !orders.some((item) => item.analysis.priority.attention) ? "No orders need attention." : "No orders match these filters."}</Empty> :
        <ul className="divide-y divide-slate-200">{shown.map((item) => {
          const priority = item.analysis.priority;
          return <li key={item.id}><button type="button" className="decision-row" disabled={busy} onClick={() => reviewOrder(item.id)}>
            <span className="flex flex-wrap items-center justify-between gap-2"><strong className="text-navy-950">{item.orderNumber}</strong><BusinessPriority value={priority.priority} /></span>
            <span className="block text-sm text-slate-600">{item.courier || "Courier unselected"} · {label(item.bookingState)}{priority.attention ? ` · ${priority.status}` : ""}</span>
            <span className="block font-semibold">{item.analysis.lifecycle.issues[0]?.title || item.analysis.problems[0]?.title || (priority.attention ? "Seller decision pending" : "Ready for routine review")}</span>
            <span className="block text-sm text-slate-700">{moneyMYR(priority.financialImpact)} contribution · Promise {priority.commitment || "unverified"}</span>
            <span className="block text-sm text-orange-900">{priority.next}</span>
          </button></li>;
        })}</ul>}
    </section>}
    {order && <OrderDecision key={order.id} order={order} stage={stage} changeStage={setStage} featureId={feature?.id}
      close={() => navigate({ view: route.view, feature: route.feature, filter: route.filter })} runAction={runAction} refresh={loadOrders}
      importTracking={() => importTrackingDemo(order)} busy={busy} error={error} notice={notice} />}
    {shownPdf && <section id="shipping-decisions" className="card scroll-mt-24 space-y-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="break-words text-xl font-black">Quotation analysis</h3><Button variant="ghost" onClick={() => { setPdf(null); navigate({ view: "shipping-decisions" }); }}>Close quotation</Button></div>
      <QuotationOutput analysis={shownPdf.analysis} busy={busy} clarify={clarify} />
      <details className="text-sm"><summary className="cursor-pointer font-bold">Extracted source text</summary><pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap break-words bg-slate-50 p-3">{shownPdf.text || "No selectable text found."}</pre></details>
    </section>}
    {route.view === "activity" && <>
    {quoteHistory.length > 0 && <details className="card p-5"><summary className="cursor-pointer font-black">Quotation history</summary><ul className="mt-2 divide-y">
      {quoteHistory.map((entry) => <li key={entry.id} className="py-2 text-sm"><button className="font-bold text-brand-600 underline" disabled={busy} onClick={() => run(async () => showQuotation(await request(`/api/upload/pdf?id=${encodeURIComponent(entry.id)}`)))}>{entry.fileName}</button> · {day(entry.createdAt)}</li>)}
    </ul></details>}
    <section className="card space-y-3 p-4" aria-label="Order activity">
      <h3 className="font-black text-lg">Order activity and audit history</h3>
      {latest.length ? <ul className="divide-y">{latest.slice(0, 60).map((entry) => <li className="py-3 text-sm" key={entry.id}>
        <button type="button" className="font-bold underline" onClick={() => reviewOrder(entry.orderId)}>{entry.orderNumber}</button> · {label(entry.action)} · {entry.actor} · {day(entry.createdAt)}
        <p className="mt-1 break-words text-slate-600">{entry.detail}</p>
      </li>)}</ul> : <Empty>Saved order actions, bookings, courier requests and communications appear here.</Empty>}
    </section>
    {decisions.length > 0 && <details className="card p-4"><summary className="cursor-pointer font-bold">Seller decisions</summary><ul className="mt-2 divide-y">
      {decisions.slice(0, 40).map((entry) => <li key={entry.id} className="py-2 text-sm"><button className="font-bold underline" onClick={() => reviewOrder(entry.orderId)}>{entry.orderNumber}</button> · {label(entry.kind)} · {label(entry.state)} · {day(entry.createdAt)} {entry.outcome}</li>)}
    </ul></details>}
    <details id="analytics" className="card scroll-mt-24 p-5"><summary className="cursor-pointer font-black">Shipping analytics</summary><p className="my-3 text-sm">Estimated contribution from {includedContribution.length} complete orders · {moneyMYR(includedContribution.length ? includedContribution.reduce((sum, item) => sum + (item.businessAssessment.financial.contribution ?? 0), 0) : null)}</p>{Object.entries(names).map(([key, title]) => { const count = orders.filter((item) => item.readiness === key).length; return <div key={key} className="mt-3 grid grid-cols-[minmax(0,13rem)_1fr_auto] items-center gap-2 text-sm"><span>{title}</span><meter aria-label={title} min={0} max={Math.max(1, orders.length)} value={count} className="w-full" /><b>{count}</b></div>; })}</details>
    <details id="integrations" className="card scroll-mt-24 p-5"><summary className="cursor-pointer font-black">Integrations</summary><p className="mt-1 text-slate-600">Order sync and courier quotations use synthetic demo sources. Live courier booking and tracking are disconnected.</p></details>
    <details id="settings" className="card scroll-mt-24 p-5"><summary className="cursor-pointer font-black">Workspace settings</summary><p className="mt-1 text-slate-600">HappyMart Store · MYR · Malaysia time · Seller demo role</p></details>
    </>}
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
    case "review": return order.readiness === "REQUIRES_REVIEW" || order.analysis.priority.priority === "REQUIRES_REVIEW";
    case "booked": return ["BOOKED", "HANDED_OVER", "DISPATCHED"].includes(order.bookingState);
    case "missing": return financial.completeness !== "COMPLETE";
    case "decision": return needsSellerDecision(order);
    default: return true;
  }
}

function Readiness({ value, help = false }: { value: string; help?: boolean }) {
  return <><Badge tone={value === "READY_FOR_DISPATCH_REVIEW" ? "green" : value === "REQUIRES_REVIEW" ? "red" : "orange"}>{names[value] || value}</Badge>{help && value === "REQUIRES_REVIEW" && <ContextHelp term="review" />}</>;
}

function OrderDecision({ order, close, busy, error, notice, runAction, refresh, importTracking, stage, changeStage, featureId }: {
  order: Order; close: () => void; busy: boolean; error: string; notice: string; stage: number; changeStage: (stage: number) => void; featureId?: string;
  runAction: (action: string, value?: string, fields?: Record<string, string>) => Promise<{ order: Order; options?: QuoteOption[] } | undefined>;
  refresh: () => Promise<unknown>;
  importTracking: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [reason, setReason] = useState("");
  const [date, setDate] = useState("");
  const [bookingEvidence, setBookingEvidence] = useState("");
  const [comparing, setComparing] = useState(false);
  const stored = quoteSchema.safeParse(order.quote);
  const quote = stored.success ? stored.data : null;
  const locked = isHandedOver(order.bookingState);
  const choosing = stage === 3;
  const advance = () => { changeStage(3); focusSection("seller-actions"); };
  const ready = order.readiness === "READY_FOR_DISPATCH_REVIEW";
  const marketplace = readBusiness(order.business)?.commitmentType === "MARKETPLACE";
  const bookingCheck = order.actions.find((entry) => entry.action === "CHECK_BOOKING");
  const needsCorrection = order.analysis.problems.some(({ code }) => ["ORDER_COMPLETENESS", "FINANCIAL_EVIDENCE"].includes(code)) || order.analysis.sourceVerification.findings.some(({ correction }) => correction === "EDIT");
  const changeable = canChangeService(order.bookingState);
  const compare = async () => {
    if (!changeable || busy || comparing) return;
    setComparing(true);
    try {
      const result = await runAction("COMPARE");
      if (result?.order.analysis.options.length) focusSection("courier-options");
    } finally {
      setComparing(false);
    }
  };
  const openEditor = () => { setEditing(true); focusSection("order-correction"); };
  const refreshQuote = !locked && Boolean(order.serviceCode) && order.analysis.sourceVerification.findings.some(({ correction }) => correction === "REFRESH_QUOTE");
  const correction = needsCorrection && !locked ? { label: "Fix order information", action: openEditor }
    : refreshQuote ? { label: "Refresh verified quotation", action: () => { void runAction("REFRESH_QUOTE"); } }
      : undefined;
  const sample = getFeature("SME", featureId)?.fixture;
  const isExample = sample?.reference === order.orderNumber && sample.source === order.source;
  return <article aria-labelledby="order-title" aria-busy={busy} className="card min-w-0 p-3 sm:p-5">
      <Button variant="ghost" className="mb-2" onClick={close}>Back to List</Button>
      <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div><h3 id="order-title" tabIndex={-1} className="decision-anchor text-xl font-black sm:text-2xl">{order.orderNumber} · {order.recipient || "Order detail"}</h3>
          <p className="mt-1 break-words text-sm text-slate-600">{order.analysis.sourceVerification.provenance[0]?.source || label(order.source)} · {order.courier || "Courier unselected"}</p>
        </div>
        <BusinessPriority value={order.analysis.priority.priority} />
      </header>
      <div className="mb-3 flex flex-wrap gap-2">{isExample && <Badge tone="orange">Synthetic order example</Badge>}<Readiness value={order.readiness} help /><Badge tone="blue">{label(order.bookingState)}</Badge>{order.held && <Badge tone="orange">On hold</Badge>}{changeable && order.readinessApprovedAt && <Badge tone="green">Readiness approved</Badge>}</div>
      <WorkflowSteps labels={["Import & Verify", "Review Risks & Decisions", "Approve, Act & Monitor"]} current={stage} />
      {stage === 3 && <Button variant="ghost" onClick={() => { changeStage(2); focusSection("order-title"); }}>Review decision</Button>}
      {(error || notice) && <p role={error ? "alert" : "status"} className={`mb-4 rounded-xl p-3 text-sm ${error ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800"}`}>{error || notice}</p>}
      {!changeable && <div id="seller-operations" tabIndex={-1} className="decision-anchor mt-4"><ShipmentDetail id={order.id} lifecycle={order.analysis.lifecycle} commitment={order.analysis.business.promise.date} busy={busy}
        execute={choosing} mockRequest={order.requests.some(({ reference }) => reference.startsWith("DEMO-"))} action={(name, value) => { void runAction(name, value); }}
        importTracking={order.bookingReference && order.analysis.lifecycle.trackingId && !order.analysis.lifecycle.simulated ? importTracking : undefined} /></div>}
      <DecisionBrief order={order} choosing={choosing} busy={busy} locked={locked} canSelect={changeable}
        compare={compare} comparing={comparing} savedQuote={quote} featureId={featureId} act={runAction} onCommunicationChange={refresh}
        approve={advance} correction={correction} />
      {editing && <section id="order-correction" tabIndex={-1} className="decision-anchor my-4"><OrderForm order={order} busy={busy} cancel={() => setEditing(false)} save={async (fields) => { if (await runAction("EDIT", undefined, fields)) { setEditing(false); focusSection("order-title"); } }} /></section>}
      <details className="my-4 space-y-3 rounded-xl border border-blue-100 bg-blue-50 p-4">
      <summary className="cursor-pointer font-bold">Shipment details and source quotation</summary>
      <p><Badge tone={order.analysis.verification === "VERIFIED" ? "green" : "orange"}>{verificationLabels[order.analysis.verification]}</Badge></p>
      <EvidenceFields fields={[
        ["Origin", order.origin], ["Destination", [order.destination, order.postcode].filter(Boolean).join(" ") || null],
        ["Weight", order.weightKg === null ? null : `${order.weightKg} kg`], ["Dimensions", [order.lengthCm, order.widthCm, order.heightCm].map((entry) => entry ?? "unsupplied").join(" × ") + " cm"], ["Parcel type", order.parcelCategory],
        ["Service preference", order.servicePreference],
        ["Delivery commitment", order.businessAssessment.promise.date || "None"], ["Budget", formatMoney(order.budget)],
        ["Booking status", label(order.bookingState)],
        ["Courier", quote ? `${quote.courier} · ${quote.service}` : order.courier], ["Booking reference", order.bookingReference],
        ["Order provenance", `${label(order.source)} · ${order.sourceReference} · ${day(order.retrievedAt)}`],
      ]} />
      <div className="mt-2 border-t pt-2"><EvidenceFields fields={[
        ["Quotation provenance", quote ? `${quote.source} · ${quote.reference} · retrieved ${day(quote.retrievedAt)} · valid until ${day(quote.expiresAt)}` : "Unverified"],
        ["Base price", quote ? formatMoney(quote.base) : null], ["Additional fees", quote ? formatMoney(quote.surcharge) : null],
        ["Stated total", quote ? formatMoney(quote.total) : null], ["Restrictions", quote ? `${quote.maxWeight} kg · ${quote.maxSide} cm per side · ${quote.categories.join(", ")} · ${quote.regions.join(" / ")}` : null],
        ["Verified quotation", quote && !order.exceptions.some((item) => ["SOURCE_RELIABILITY", "CHARGE_DISCREPANCY"].includes(item.code)) ? `${formatMoney(quote.total)} · ${quote.minDays}–${quote.maxDays} days` : "Requires verified evidence"],
      ]} /></div></details>
      <section id="shipping-verification" tabIndex={-1} className="decision-anchor my-4 rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm">
        <div className="flex flex-wrap justify-between gap-2"><h4 className="font-black">Shipping Verification Result</h4><Readiness value={order.readiness} /></div>
        {order.analysis.sourceVerification.findings.length ? <ul className="mt-2 space-y-2">
          {order.analysis.sourceVerification.findings.map((item) => <li key={item.code} className="rounded-lg border bg-white p-3">
            <p className="font-bold">{label(item.code)}</p><p>{item.evidence}</p>
            <p className="mt-1 text-xs text-slate-600">{item.source} · {item.timestamp ? day(item.timestamp) : "Source time not supplied"}</p>
            <p className="mt-1">{item.recommendation}</p><p className="mt-1 text-xs font-semibold">Blocked: {item.blocked.join(", ")}</p>
            {item.correction === "EDIT" && !locked && <Button className="mt-2" variant="secondary" onClick={openEditor}>Correct order</Button>}
            {item.correction === "REFRESH_QUOTE" && order.serviceCode && !locked && <Button className="mt-2" variant="secondary" disabled={busy} onClick={() => runAction("REFRESH_QUOTE")}>Refresh verified quotation</Button>}
            {item.correction === "CHECK_BOOKING" && <Button className="mt-2" variant="secondary" disabled={busy} onClick={() => runAction("CHECK_BOOKING")}>Check booking evidence</Button>}
            {item.code === "SOURCE_PROMISE_CONFLICT" && order.analysis.sourceVerification.marketplaceDate && order.analysis.business.promise.type === "MARKETPLACE" &&
              (choosing ? <Button className="mt-2" variant="secondary" disabled={busy} onClick={() => runAction("ACCEPT_SOURCE_COMMITMENT", order.analysis.sourceVerification.marketplaceDate ?? undefined)}>Confirm verified marketplace date</Button>
                : <p className="mt-1 font-semibold">Seller approval required for the verified marketplace date.</p>)}
          </li>)}</ul> : <p className="mt-2">Available source checks found no conflicting order, quote or tracking references.</p>}
        <details className="mt-2"><summary className="cursor-pointer font-semibold">Relevant evidence and source policy</summary>
          <ul className="mt-2 list-disc pl-5">{order.analysis.sourceVerification.provenance.map((source) => <li key={`${source.source}-${source.reference}`}>{source.source} · {source.reference} · {source.timestamp ? day(source.timestamp) : "Timestamp not supplied"}</li>)}</ul>
          <p className="mt-2">{order.analysis.sourceVerification.policy}</p>
          {order.analysis.lineItems.length > 0 && <ul className="mt-2 list-disc pl-5">{order.analysis.lineItems.map((item, index) => <li key={`${item.sku}-${index}`}>{item.sku} · {item.quantity} unit(s)</li>)}</ul>}
        </details>
      </section>
      <section className="my-5 space-y-3"><h4 className="flex items-center gap-2 text-lg font-black"><ShieldAlert className="h-5 w-5 text-brand-600" /> AI Shipping Problems &amp; Risk Analysis</h4>
        {order.analysis.problems.map((issue, i) => <div className="rounded-xl border border-slate-200 p-3" key={`${issue.code}-${i}`}><div className="flex flex-wrap gap-2"><b className="first-letter:uppercase">{issue.title}</b><Badge tone={issue.severity === "REVIEW" ? "red" : "orange"}>{issue.severity === "REVIEW" ? "Requires verification" : issue.severity === "ADVISORY" ? "Documented risk" : "Verified conflict"}</Badge></div><p className="mt-1 text-sm">{issue.evidence}</p><p className="mt-1 text-sm font-semibold">{issue.correction}</p>
          <div className="mt-2 text-sm"><p>{issue.customerImpact}</p>{issue.financialImpact && <p className="mt-1">{issue.financialImpact}</p>}
          {!locked && <div className="mt-2 flex flex-wrap gap-2">
            {issue.code === "ORDER_COMPLETENESS" && <Button variant="secondary" disabled={busy} onClick={openEditor}>Correct order details</Button>}
            {issue.code === "FINANCIAL_EVIDENCE" && <Button variant="secondary" disabled={busy} onClick={openEditor}>Correct order costs</Button>}
            {issue.financialImpact && issue.code !== "FINANCIAL_EVIDENCE" && <a className="inline-flex items-center px-2 font-semibold underline" href="#decision-brief">View financial impact</a>}
            {["SOURCE_RELIABILITY", "CHARGE_DISCREPANCY"].includes(issue.code) && order.serviceCode && <Button variant="secondary" disabled={busy} onClick={() => runAction("REFRESH_QUOTE")}>Refresh demo quotation</Button>}
            {choosing && issue.code === "DEADLINE_CONFLICT" && !order.held && <Button variant="secondary" disabled={busy} onClick={() => runAction("HOLD")}>Hold order</Button>}
            {issue.code === "BOOKING_INCONSISTENCY" && <Button variant="secondary" disabled={busy} onClick={() => runAction("CHECK_BOOKING")}>Check recorded booking status</Button>}
          </div>}</div></div>)}
        {!order.analysis.problems.length && <p className="text-sm">No shipping or contribution issue found in the documented evidence.</p>}
      </section>
      <MarketBenchmark benchmark={order.analysis.benchmark} />
      {choosing && changeable && <div id="seller-operations" tabIndex={-1} className="decision-anchor" />}
      {stage === 3 && order.bookingState === "COURIER_SELECTED" && <section className="my-4 rounded-xl border border-orange-200 bg-orange-50 p-4 text-sm">
        <h4 className="font-black">Review and approve mock booking</h4>
        <p className="my-2">{quote ? `${quote.courier} · ${quote.service} · ${formatMoney(quote.total)} · ${quote.minDays}–${quote.maxDays} days` : "Verify the current quotation before booking."}</p>
        <Button disabled={busy || !ready || order.held || order.financialReview || !quote} onClick={() => runAction("BOOK")}>Approve and request mock booking</Button>
      </section>}
      {choosing && <section className="space-y-3 rounded-xl border p-4"><h4 className="flex items-center gap-2 text-lg font-black"><ClipboardCheck className="h-5 w-5 text-brand-600" /> Corrective actions</h4>
        <div className="flex flex-wrap gap-2">
          {!locked && <Button disabled={busy} variant="secondary" onClick={openEditor}>Edit order / correct address or parcel</Button>}
          {changeable && order.serviceCode && <Button disabled={busy} variant="secondary" onClick={() => runAction("REFRESH_QUOTE")}>Refresh demo quotation</Button>}
          {order.source === "BUSINESS_DEMO" && changeable && order.serviceCode && <Button disabled={busy} variant="secondary" onClick={() => runAction("SIMULATE_QUOTE_CHANGE")}>Simulate RM3 rate increase</Button>}
          {changeable && (order.held || order.analysis.priority.attention) && <Button disabled={busy || (order.held && !ready)} variant="secondary" onClick={() => runAction(order.held ? "RELEASE" : "HOLD")}>{order.held ? "Release hold" : "Hold order"}</Button>}
          {changeable && ready && !order.held && !order.readinessApprovedAt && <Button disabled={busy} onClick={() => runAction("APPROVE_READINESS")}><PackageCheck className="h-4 w-4" /> Approve readiness</Button>}
          {!canChangeService(order.bookingState) && <Button disabled={busy} variant="secondary" onClick={() => runAction("CHECK_BOOKING")}>Check recorded booking status</Button>}
        </div>
        {!locked && (marketplace ? <p className="text-sm text-slate-600">Marketplace commitments stay in force while an authorised revision request is reviewed.</p> : <div className="flex flex-wrap items-end gap-2"><label><span className="label">Revised delivery commitment</span><input type="date" className="field" value={date} onChange={(event) => setDate(event.target.value)} /></label><Button variant="secondary" disabled={busy || locked || !date} onClick={() => runAction("REVISE_COMMITMENT", date)}>Save revised commitment</Button></div>)}
        {order.bookingState === "BOOKING_PENDING" && order.requests.length > 0 && <p className="rounded-xl bg-orange-50 p-3 text-sm">Local demo request {order.requests[0].reference} is pending. Check the original booking source before taking any further action.</p>}
        {bookingCheck && <p className="rounded-xl bg-blue-50 p-3 text-sm">{bookingCheck.detail}</p>}
        {["BOOKING_PENDING", "BOOKED"].includes(order.bookingState) && !order.requests.length && order.exceptions.some(({ code }) => code === "BOOKING_INCONSISTENCY") && <div className="flex flex-wrap items-end gap-2"><label><span className="label">Source booking confirmation</span><input className="field" value={bookingEvidence} onChange={(event) => setBookingEvidence(event.target.value)} /></label><Button variant="secondary" disabled={busy || !bookingEvidence.trim()} onClick={() => runAction("VERIFY_BOOKING", bookingEvidence)}>Record confirmation</Button></div>}
        <div className="flex flex-wrap items-end gap-2"><label className="flex-1"><span className="label">Reason for review or budget exception</span><input className="field" value={reason} onChange={(event) => setReason(event.target.value)} /></label><Button variant="secondary" disabled={busy || !reason.trim()} onClick={() => runAction("ESCALATE", reason)}>Escalate for review</Button>{order.exceptions.some((item) => item.code === "BUDGET_CONFLICT") && <Button variant="secondary" disabled={busy || !reason.trim()} onClick={() => runAction("APPROVE_BUDGET_EXCEPTION", reason)}>Approve budget exception</Button>}</div>
      </section>}
      <details className="mt-5 border-t pt-4"><summary className="cursor-pointer font-bold">Action history</summary><ul className="mt-2 divide-y">{order.actions.map((item) => <li key={item.id} className="py-2 text-sm"><b>{label(item.action)}</b> · {item.actor} · {new Date(item.createdAt).toLocaleString("en-MY", { timeZone: "Asia/Kuala_Lumpur" })}<p>{item.detail}</p></li>)}</ul></details>
  </article>;
}

function BusinessPriority({ value }: { value: OrderAnalysis["priority"]["priority"] }) {
  return <Badge tone={value === "HIGH" ? "red" : value === "MEDIUM" ? "orange" : value === "REQUIRES_REVIEW" ? "purple" : "green"}>{label(value)}</Badge>;
}

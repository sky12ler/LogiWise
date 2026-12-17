"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowLeft, ClipboardList, FileWarning, FileSpreadsheet, FileText, Flag, FlaskConical, ListChecks, PackageCheck, PencilLine, RefreshCw, RotateCcw, Truck, UserRoundCheck } from "lucide-react";
import { parseCsv } from "@/lib/csv";
import { getFeature, type WorkspaceNavigation } from "@/lib/workspace-navigation";
import { FeatureExplorer, FeatureTabs, FilterChips, useFeatureExample } from "./workspace-features";
import { bookingStates, canChangeService, demoServices, isHandedOver, parcelCategories, quoteSchema } from "@/lib/shipping-readiness";
import type { ShippingIssue } from "@/lib/shipping-readiness";
import { moneyMYR, readBusiness, type BusinessAssessment } from "@/lib/order-business";
import { formatMoney } from "@/lib/utils";
import { AiAnalysis, BusinessFields, CustomerDraftDialog, DecisionBrief, Overlay, type QuoteOption, type SellerDecision } from "./promise-profit";
import { compareBusinessPriority } from "@/lib/business-priority";
import type { DraftNotice } from "@/lib/customer-email-draft";
import { phaseLabels, sellerQueueRow, type QueuePhase } from "@/lib/seller-queue";
import { relativeTime } from "./incident-table";
import { Badge, Button, Empty, focusSection, HeroMetric, Pager, SortTh, sortRows, usePaged, useSort, IssueRow, issueIcon, MetricCard, PriorityBadge, priorityName, priorityTone, SearchField, StatusTile, FactStrip, ViewAll, type Urgency } from "./ui";
import { AddMenu } from "./add-menu";
import { formatDate, formatDay } from "@/lib/utils";
import { HeaderContext } from "./header-context";
import { pruneRecent, rememberRecent } from "./recent-records";
import { useAssistantRecord } from "./assistant-workspace";
import type { OrderAnalysis } from "@/lib/sme-orders";
import type { quotationReview } from "@/lib/quotation-reviews";
import { AiReadingReview, EvidenceFields, QuotationOutput, verificationLabels } from "./shipping-output";
import { ShipmentBoard } from "./shipment-lifecycle";
import { NextStep } from "./next-step";
import { AuditTable } from "./audit-table";
import { smeAuditEntries } from "@/lib/audit-trail";

type Order = {
  id: string; orderNumber: string; recipient: string | null; destination: string | null; postcode: string | null;
  origin: string | null; servicePreference: string | null; analysis: OrderAnalysis; updatedAt: string; communication: unknown;
  parcelCategory: string | null; weightKg: number | null; lengthCm: number | null; widthCm: number | null; heightCm: number | null;
  requiredBy: string | null; budget: number | null; courier: string | null; serviceCode: string | null;
  bookingState: string; bookingReference: string | null; quote: unknown; readiness: string; held: boolean; readinessApprovedAt: string | null;
  source: string; sourceReference: string; retrievedAt: string;
  exceptions: ShippingIssue[];
  actions: { id: string; action: string; detail: string; actor: string; createdAt: string; approved?: boolean; outcome?: string }[];
  requests: { reference: string; status: string; createdAt: string }[];
  business: unknown;
  businessAssessment: BusinessAssessment & { fasterReducesContribution: boolean };
  financialReview: boolean;
  manuallyEscalated?: boolean;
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
/** Example values, so a seller can see the expected format. Shapes match the demo data and the checks (postcode = 5 digits). */
const formExamples: Partial<Record<(typeof formFields)[number][0], string>> = {
  orderNumber: "e.g. HM-3006", recipient: "e.g. Aina", origin: "e.g. Ipoh", destination: "e.g. Shah Alam", postcode: "e.g. 40000 (5 digits)",
  servicePreference: "e.g. Standard or Express", weightKg: "e.g. 2.5", lengthCm: "e.g. 30", widthCm: "e.g. 20", heightCm: "e.g. 15", budget: "e.g. 35.00",
};
const numericFields = new Set(["weightKg", "lengthCm", "widthCm", "heightCm", "budget"]);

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
        <label key={key}><span className="label">{title}</span><input className="field" name={key} required={key === "orderNumber"} type={key === "requiredBy" ? "date" : "text"} placeholder={formExamples[key]} inputMode={numericFields.has(key) ? "decimal" : undefined} defaultValue={key === "requiredBy" ? dateField(order?.requiredBy ?? null) : String(order?.[key] ?? "")} /></label>,
      )}
      <label><span className="label">Parcel category</span><select className="field" name="parcelCategory" defaultValue={order?.parcelCategory || ""}><option value="">Choose category</option>{parcelCategories.map((value) => <option key={value}>{value}</option>)}</select></label>
      {!order && <>
        <label><span className="label">Existing demo service</span><select className="field" name="serviceCode"><option value="">None or supplied separately</option>{demoServices.map((service) => <option key={service.code} value={service.code}>{service.courier} · {service.service}</option>)}</select></label>
        <label><span className="label">External courier (optional)</span><input name="courier" className="field" placeholder="e.g. J&T Express" /></label>
        <label><span className="label">Booking state</span><select className="field" name="bookingState">{bookingStates.map((state) => <option key={state} value={state}>{label(state)}</option>)}</select></label>
        <label><span className="label">Booking confirmation reference</span><input name="bookingReference" className="field" placeholder="e.g. CONF-12345 (if already booked)" /></label>
        <label><span className="label">Existing tracking number</span><input name="providerTrackingId" className="field" placeholder="e.g. MY1234567890 (if any)" /></label>
        <details className="sm:col-span-2"><summary className="cursor-pointer text-sm font-bold">Imported source references</summary>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <label><span className="label">Source platform</span><input name="sourcePlatform" className="field" placeholder="e.g. Shopee, Lazada or own website" /></label>
            <label><span className="label">External order ID</span><input name="externalOrderId" className="field" placeholder="e.g. 240612ABCD" /></label>
            <label><span className="label">OMS parcel reference</span><input name="omsReference" className="field" placeholder="e.g. PKG-0042" /></label>
            <label><span className="label">OMS weight (kg)</span><input name="omsWeightKg" inputMode="decimal" className="field" placeholder="e.g. 2.5" /></label>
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
  // An order always opens under Orders & Attention, even from Shipments & Tracking, so the sidebar shows where the order lives.
  const reviewOrder = (id: string, step = 2, fromShipment = false) => {
    setError("");
    setNotice("");
    setWorkflow({ record: id, stage: step });
    navigate({ view: "orders", filter: fromShipment ? "" : route.filter, record: id });
    focusSection("order-title", { scroll: false });
  };
  const [adding, setAdding] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [priorityChip, setPriorityChip] = useState("ALL");
  const [demoTools, setDemoTools] = useState(false);
  const businessFilter = route.view === "orders" ? route.filter || "" : "";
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
    if (!fixture) throw new Error("This feature has no demo example.");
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
  const resetDemo = () => {
    if (!window.confirm("Reset demo data?\n\nThis rebuilds the synthetic HappyMart demo orders that are in your list now (demo store, sample, promise and profit, shipping risk, trade-off, lifecycle and source verification demos) with fresh dates and quotes. Their courier choices, bookings, tracking events, decisions and customer drafts are removed. Deliberate test faults, such as the expired quote on HM-RISK-EXPIRED, come back as designed.\n\nOrders you typed in or imported from CSV, and uploaded quotation PDFs, are not changed. Audit history is kept. Reset can run once a minute.")) return;
    void run(async () => {
      const result = await request<{ rebuilt: string[]; left: { number: string; reason: string }[]; userRecords: number }>("/api/demo/reset", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scope: "SME" }),
      });
      await loadOrders();
      setCsv({ rows: [], report: [...result.rebuilt.map((orderNumber) => ({ orderNumber, status: "REBUILT", note: "Fresh synthetic copy" })),
        ...result.left.map(({ number, reason }) => ({ orderNumber: number, status: "LEFT_UNCHANGED", note: reason }))].map((item, index) => ({ ...item, row: index + 1 })) });
      setNotice(`Demo data reset · ${result.rebuilt.length} rebuilt · ${result.left.length} left unchanged · ${result.userRecords} added or imported order${result.userRecords === 1 ? "" : "s"} not touched`);
    });
  };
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
  // The seller accepts the AI-read values (they now go to the rules), or throws the reading away.
  const confirmReading = () => run(async () => {
    if (!pdf) return;
    showQuotation(await request(`/api/upload/pdf?id=${encodeURIComponent(pdf.analysis.id)}&action=confirm`, { method: "PATCH" }));
    await loadQuotationHistory();
  });
  const discardReading = () => run(async () => {
    if (!pdf) return;
    await request(`/api/upload/pdf?id=${encodeURIComponent(pdf.analysis.id)}`, { method: "DELETE" });
    setPdf(null); navigate({ view: "orders" });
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
  const runAction = async (action: string, value?: string, fields?: Record<string, string>, options: { confirmed?: boolean } = {}) => {
    if (!order) return;
    const approved = ["SELECT_SERVICE", "REVISE_COMMITMENT", "ACCEPT_SOURCE_COMMITMENT", "HOLD", "RELEASE", "APPROVE_READINESS", "BOOK", "VERIFY_BOOKING", "REQUEST_COURIER", "ESCALATE", "APPROVE_BUDGET_EXCEPTION", "APPROVE_DECISION", "CANCEL_BOOKING"].includes(action) || Boolean(fields?.override);
    if (approved && !options.confirmed && !window.confirm(`Confirm ${label(action).toLowerCase()} for ${order.orderNumber}${action === "ACCEPT_SOURCE_COMMITMENT" ? ` using marketplace date ${value}` : ""}?`)) return;
    let result: { order: Order; options?: QuoteOption[]; draft?: DraftNotice } | undefined;
    await run(async () => {
      try {
        const updated = await request<{ order: Order; options?: QuoteOption[]; draft?: DraftNotice }>(`/api/orders/${order.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, value, fields, approved }) });
        result = updated;
        setOrders((current) => current.map((item) => item.id === order.id ? updated.order : item));
        if (action === "BOOK" || action === "CONFIRM_BOOKING") setStage(3);
      } catch (problem) {
        await loadOrders().catch(() => undefined);
        throw problem;
      }
      setNotice(action === "BOOK" ? "Demo booking request saved. Provider confirmation is pending."
        : action === "COMPARE" ? "Courier comparison refreshed and saved."
          : action === "CONFIRM_BOOKING" ? "Booking confirmed by the courier (demo)."
            : action === "CANCEL_BOOKING" ? "Booking cancelled. The order is back to Before Booking."
              : action === "SELLER_DECISION" ? "Decision recorded."
                : action === "HOLD" ? "Order put on hold." : action === "RELEASE" ? "Order resumed."
                  : actionNotices[action] ?? `${label(action)} saved.`);
    });
    return result;
  };

  const queueRows = useMemo(() => orders.map((item) => ({ item, row: sellerQueueRow(item) })), [orders]);
  // Sidebar "Recently opened": remember the order being viewed, and forget orders that no longer exist (e.g. after a demo reset).
  const openedIssue = order ? queueRows.find(({ item }) => item.id === order.id)?.row.issue : undefined;
  useEffect(() => {
    if (order) rememberRecent("SME", { id: order.id, label: order.orderNumber, detail: openedIssue });
  }, [order?.id, order?.orderNumber, openedIssue]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!loading && !loadError) pruneRecent("SME", (id) => orders.some((item) => item.id === id));
  }, [orders, loading, loadError]);
  const phase = phaseKeys.find(([, key]) => key === businessFilter)?.[0];
  const extraFilter = phase ? "" : businessFilter;
  const inPhase = queueRows.filter(({ item, row }) => (!phase || row.phase === phase) && (!extraFilter || matchesBusinessFilter(item, extraFilter)));
  const matchesChip = ({ item, row }: (typeof queueRows)[number], chip: string) => chip === "ALL" ? true
    : chip === "ATTENTION" ? row.resolution === "Needs Attention" : item.analysis.priority.priority === chip;
  const shown = inPhase.filter((entry) => matchesChip(entry, priorityChip)).filter(({ item, row }) => {
    const searchable = `${item.orderNumber} ${item.recipient || ""} ${item.courier || ""} ${item.destination || ""} ${item.analysis.lifecycle.trackingId || ""} ${row.issue}`.toLowerCase();
    return searchable.includes(search.trim().toLowerCase());
  }).sort((a, b) => compareBusinessPriority(a.item.analysis.priority, b.item.analysis.priority) || a.item.orderNumber.localeCompare(b.item.orderNumber));
  // 15 orders a page (30 or 50 from the Rows menu); back to page 1 when the stage, chip, search or filter changes.
  // Sortable like the incident table; # stays the priority rank whatever the sort.
  const orderSort = useSort("rank", ["updated"]);
  const orderRank = new Map(shown.map(({ item }, index) => [item.id, index + 1]));
  const sortedOrders = sortRows(shown, orderSort.sort, ({ item }, key) => key === "order" ? item.orderNumber
    : key === "priority" ? priorityOrder.indexOf(item.analysis.priority.priority) : key === "deadline" ? (daysLeft(item.analysis.priority.commitment) ?? Number.POSITIVE_INFINITY)
      : key === "updated" ? item.updatedAt : orderRank.get(item.id) ?? 0);
  const paged = usePaged(sortedOrders, `${phase}|${priorityChip}|${search}|${extraFilter}|${orderSort.sort.key}${orderSort.sort.dir}`);
  const decisions = orders.flatMap((item) => item.decisions.filter(({ kind }) => kind !== "COMPARISON").map((decision) => ({ ...decision, orderId: item.id, orderNumber: item.orderNumber }))).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const includedContribution = orders.filter((item) => item.businessAssessment.financial.completeness === "COMPLETE");
  const pillars = phaseKeys.map(([key, filterKey]) => {
    const rows = queueRows.filter(({ row }) => row.phase === key);
    return { key, title: phaseLabels[key], count: rows.filter(({ row }) => row.resolution === "Needs Attention").length,
      total: rows.length, go: () => goToOrders(filterKey) };
  });
  const attentionCount = queueRows.filter(({ row }) => row.resolution === "Needs Attention").length;
  const decisionCount = orders.filter(needsSellerDecision).length;
  const unknown = loading || Boolean(loadError);
  const urgent = queueRows.filter(({ row }) => row.resolution === "Needs Attention").sort((a, b) => compareBusinessPriority(a.item.analysis.priority, b.item.analysis.priority)).slice(0, 5);
  const goToOrders = (value = "") => navigate({ view: "orders", filter: value });
  return <div className="mx-auto max-w-[1500px] space-y-5">
    {/* The top bar already names the current page, so only the Overview keeps its own heading. */}
    {route.view === "overview" && <header className="space-y-1">
      <p className="text-sm font-semibold text-slate-600">HappyMart Store · Demo Mode</p>
      <h2 className="text-2xl font-black sm:text-3xl">Shipping Promise & Profit Protection</h2>
    </header>}
    {route.view === "overview" && <>
      <section aria-label="Shipping promise and profit summary" data-tour="seller-overview" className="grid gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <HeroMetric title="Orders needing attention" value={unknown ? null : attentionCount} total={unknown ? null : orders.length} unit="orders" icon={AlertTriangle}
          label={unknown ? "Orders needing attention. Open the list" : `Orders needing attention: ${attentionCount} out of ${orders.length} orders. Open the list`} onClick={() => goToOrders("attention")}
          stages={pillars.map(({ key, title, count, total, go }) => ({ key, title, count: unknown ? null : count, total, detail: unknown ? undefined : `of ${total} orders`,
            icon: key === "BEFORE_BOOKING" ? ClipboardList : Truck, onClick: go,
            label: unknown ? `${title}. Open the list` : `${title}: ${count} of ${total} orders need attention. Open the list` }))} />
        {/* Three cards stacked beside the main figure, like the Logistics overview, so the column is filled rather than one card stretched tall. */}
        <div className="grid gap-3">
          <MetricCard title="Waiting for your decision" value={unknown ? "—" : decisionCount} detail={unknown ? undefined : "orders need your approval or choice"} icon={UserRoundCheck} onClick={() => goToOrders("decision")} />
          <MetricCard title="High priority" value={unknown ? "—" : orders.filter((order) => matchesBusinessFilter(order, "high")).length} detail={unknown ? undefined : "orders to handle first"} icon={AlertTriangle} onClick={() => goToOrders("high")} />
          <MetricCard title="Missing information" value={unknown ? "—" : orders.filter((order) => matchesBusinessFilter(order, "missing-info")).length} detail={unknown ? undefined : "orders to complete before deciding"} icon={FileWarning} onClick={() => goToOrders("missing-info")} />
        </div>
      </section>
      <section className="card space-y-2 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2"><h3 className="text-lg font-black">Priority orders</h3>{attentionCount > 0 && <ViewAll count={attentionCount} onClick={() => goToOrders("attention")} />}</div>
        {urgent.length ? <ul className="divide-y">{urgent.map(({ item, row }) => <li key={item.id}><button type="button" className="decision-row" onClick={() => reviewOrder(item.id, row.stage)}>
          <IssueRow icon={issueIcon(row.issue)} title={row.issue}
            reference={<><b className="font-bold text-navy-950">{item.orderNumber}</b>{item.recipient && ` · ${item.recipient}`}</>}
            impact={<>{row.impact}{item.analysis.priority.financialImpact !== null && <span className="text-slate-600"> · {moneyMYR(item.analysis.priority.financialImpact)} at stake</span>}</>}
            urgency={(() => { const deadline = deadlineChip(item.analysis.priority.commitment); return deadline ? <Badge tone={deadline.tone}>{deadline.text}</Badge> : <PriorityBadge value={item.analysis.priority.priority} />; })()}
            />
        </button></li>)}</ul>
          : !loading && !loadError && <p className="text-sm text-slate-600">{orders.length ? "No orders need attention." : "Import existing orders or open an example in Shipping Decisions."}</p>}
      </section>
      {/* Hidden for now: these only redirect (Add / Import and the sidebar already cover them) and sit below the fold.
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => { setAdding(true); goToOrders(); focusSection("orders"); }}>Import or create an order</Button>
        <Button data-tour="explore-shipping-decisions" variant="ghost" onClick={() => navigate({ view: "shipping-decisions" })}>Explore Shipping Decisions</Button>
      </div>
      */}
    </>}
    {loadError && route.view !== "orders" && <div role="alert" className="decision-warning">{loadError} <Button variant="secondary" disabled={busy} onClick={() => run(async () => { await loadOrders(); })}>Retry loading orders</Button></div>}
    {route.record && !order && !loading && !loadError && <Empty>This order is unavailable in the seller workspace. <Button variant="secondary" onClick={() => goToOrders()}>Back to Orders</Button></Empty>}
    {!order && (error || notice) && <div role={error ? "alert" : "status"} className={`rounded-xl border p-3 text-sm font-semibold ${error ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>{error || notice}</div>}
    {route.view === "orders" && !order && (demoTools || csv) && <section id="orders" tabIndex={-1} className="card decision-anchor space-y-3 p-3 sm:p-4">
      {demoTools && <div className="text-sm"><div className="flex items-center justify-between gap-2"><h4 className="font-bold">Developer / Demo Test Data</h4><Button variant="ghost" onClick={() => setDemoTools(false)}>Close</Button></div>
        <div className="mt-2 flex flex-wrap gap-2">
        <Button disabled={busy} variant="secondary" onClick={() => importOrders("DEMO_API")}><RefreshCw className="h-4 w-4" /> Sync demo store orders</Button>
        <Button disabled={busy} variant="secondary" onClick={() => importOrders("SAMPLE")}>Try a sample order</Button>
        <Button disabled={busy} variant="secondary" onClick={() => importOrders("BUSINESS_DEMO")}>Load promise and profit demos</Button>
        <Button disabled={busy} variant="secondary" onClick={() => importOrders("RISK_DEMO")}>Load shipping risk demos</Button>
        <Button disabled={busy} variant="secondary" onClick={() => uploadPdf("complete")}>Try PartyRock quotation</Button>
        <Button disabled={busy} variant="secondary" onClick={() => uploadPdf("incomplete")}>Try missing-budget quotation</Button>
        <Button disabled={busy} variant="secondary" onClick={() => importOrders("TRADEOFF_DEMO")}>Try RM7 contribution trade-off</Button>
        <Button disabled={busy} variant="secondary" onClick={() => importOrders("LIFECYCLE_DEMO")}>Load shipping lifecycle demos</Button>
        <Button disabled={busy} variant="secondary" onClick={() => importOrders("SOURCE_DEMO")}>Load source verification demos</Button>
        <Button disabled={busy} variant="secondary" onClick={resetDemo}><RotateCcw aria-hidden="true" className="h-4 w-4" /> Reset demo data</Button>
      </div><p className="mt-1 text-xs text-slate-600">Reset rebuilds only the synthetic demo orders. Orders you added or imported stay as they are.</p></div>}
      {csv && <div className="space-y-2 rounded-xl bg-slate-50 p-4"><h4 className="font-bold">{csv.rows.length ? "Order import preview" : "Order import results"}</h4><ul className="max-h-48 overflow-auto text-sm">{csv.report.map((item) => <li className="border-b py-1" key={item.row}>{item.orderNumber || `Record ${item.row}`} · {label(item.status)} · {item.note}</li>)}</ul><div className="flex gap-2">{csv.rows.length > 0 && <Button disabled={busy} onClick={() => importOrders("CSV", csv.rows)}>Confirm import</Button>}<Button variant="secondary" onClick={() => setCsv(null)}>Close report</Button></div></div>}
    </section>}
    {adding && <Overlay labelId="quick-order-title" title="Quick order" className="form-modal" close={() => { setAdding(false); setError(""); }}>
      <p className="mb-3 text-sm text-slate-600">Type in one order. Only Order ID is required; LogiWise flags anything missing after you check it.</p>
      {error && <p role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-800">{error}</p>}
      <OrderForm save={(fields) => importOrders("MANUAL", [fields])} busy={busy} cancel={() => { setAdding(false); setError(""); }} />
    </Overlay>}
    {route.view === "shipments" && !order && !loadError && (loading ? <p role="status">Loading shipments…</p> : <ShipmentBoard orders={orders} open={(id, step) => reviewOrder(id, step, true)} />)}
    {route.view === "shipping-decisions" && !shownPdf && (order ? <FeatureTabs role="SME" {...navigation} booked={!canChangeService(order.bookingState)} /> : <FeatureExplorer role="SME" navigation={navigation} examples={examples}
      choices={(item) => orders.filter((record) => item.orderScope !== "booked" || !canChangeService(record.bookingState)).map((record) => ({
        id: record.id, reference: record.orderNumber, summary: `${record.courier || "Courier unselected"} · ${label(record.bookingState)}`,
      }))} />)}
    {route.view === "orders" && !order && <section className="card min-w-0 space-y-3 p-3 sm:p-4" aria-labelledby="seller-queue">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="seller-queue" data-tour="seller-queue" tabIndex={-1} className="decision-anchor"><span className="text-2xl font-black tabular-nums text-navy-950 sm:text-3xl">{shown.length}</span> <span className="text-base font-bold text-slate-600">order{shown.length === 1 ? "" : "s"}</span></h3>
        <div data-tour="seller-import"><AddMenu busy={busy} items={[
          { label: "Quick order", hint: "Type in one order by hand", icon: PencilLine, onSelect: () => { setError(""); setAdding(true); } },
          { label: "Upload order CSV", hint: "Import many orders from a spreadsheet", icon: FileSpreadsheet, accept: ".csv,text/csv", onFile: (file) => void previewCsv(file) },
          { label: "Upload quotation", hint: "PDF or photo of a courier quote", icon: FileText, accept: ".pdf,application/pdf,.png,.jpg,.jpeg,image/png,image/jpeg", onFile: (file) => void uploadPdf(file) },
          { label: "Demo data…", hint: "Load or reset sample orders", icon: FlaskConical, divider: true, onSelect: () => { setDemoTools(true); focusSection("orders"); } },
        ]} /></div>
      </div>
      <div className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-100 p-1" role="tablist" aria-label="Shipping stage">
        {([["", "", "All stages"], ...phaseKeys.map(([key, filterKey]) => [key, filterKey, phaseLabels[key]])] as [string, string, string][]).map(([key, filterKey, title]) => {
          const active = (phase ?? "") === key && (key !== "" || !extraFilter);
          return <button type="button" role="tab" key={title} aria-selected={active} onClick={() => goToOrders(filterKey)}
            className={`min-h-11 rounded-xl px-3 py-2 text-sm font-bold ${active ? "bg-surface text-navy-950 shadow-sm" : "text-slate-600 hover:text-navy-950"}`}>
            {title} <span className="tabular-nums text-slate-500">{queueRows.filter(({ row }) => !key || row.phase === key).length}</span></button>;
        })}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <FilterChips label="Filter by priority" value={priorityChip} options={([["ALL", "All"], ["ATTENTION", "Needs attention"], ["HIGH", "High"], ["MEDIUM", "Medium"], ["LOW", "Low"], ["REQUIRES_REVIEW", "Missing info"]] as const)
          .map(([chip, title]) => [chip, title, inPhase.filter((entry) => matchesChip(entry, chip)).length])} choose={setPriorityChip} />
        <SearchField label="Search orders" placeholder="Search order, customer, courier, tracking or issue" value={search} onChange={setSearch} />
      </div>
      {extraFilter && <p className="flex flex-wrap items-center gap-2 text-sm">Showing: <Badge tone="blue">{filterNames[extraFilter] || extraFilter}</Badge><Button variant="ghost" className="min-h-9 px-3 py-1" onClick={() => goToOrders("")}>Clear</Button></p>}
      {loading ? <p role="status">Loading orders…</p> : loadError ? <div role="alert" className="decision-warning"><p>{loadError}</p><Button className="mt-2" variant="secondary" disabled={busy} onClick={() => run(async () => { try { await loadOrders(); } catch (problem) { setLoadError(problem instanceof Error ? problem.message : "The order service is unavailable."); } })}>Retry loading orders</Button></div> : !shown.length ? <Empty>{!orders.length ? "Start by trying a sample order or importing your existing orders." : search ? "No orders match this search." : priorityChip === "ATTENTION" ? "No orders in this stage need attention." : "No orders match these filters."}</Empty> :
        <><div id={paged.anchorId} className="scroll-mt-24" /><ul className="divide-y divide-slate-200 md:hidden" aria-label="Orders">{paged.visible.map(({ item, row }) => <li key={item.id}>
          <button type="button" disabled={busy} className="block w-full space-y-1 py-3 text-left" onClick={() => reviewOrder(item.id, row.stage)}>
            <span className="flex items-start justify-between gap-2"><b className="text-navy-950">{orderRank.get(item.id)} · {item.orderNumber}</b><PriorityBadge value={item.analysis.priority.priority} /></span>
            <span className="block text-sm"><b>{row.issue}</b> · {row.impact}</span>
            <OrderFacts item={item} />
            <span className="flex flex-wrap items-center justify-between gap-2 pt-1"><Badge tone={statusTone(row.resolution)}>{statusText[row.resolution]}</Badge><span className="rounded-xl border border-slate-200 px-3 py-1.5 text-sm font-bold">{row.next} →</span></span>
          </button></li>)}</ul>
        {/* Same foundation as the Logistics incident table: a numbered rank, then the record, the problem, priority, a deadline
            column (the SLA there), two status badges, the next step, and who/when. Same header style, spacing and width steps,
            and no inner scroll box. */}
        <div className="hidden overflow-x-auto md:block"><table className="w-full min-w-[900px] table-fixed border-separate border-spacing-0 text-left text-sm">
          <thead><tr>
            {([["#", "rank", "w-[60px] min-[1800px]:w-[64px]"], ["Order", "order", "w-[145px] 2xl:w-[170px] min-[1800px]:w-[190px]"], ["Problem", undefined, "w-[170px] 2xl:w-[230px] min-[1800px]:w-[260px]"],
              ["Priority", "priority", "w-[92px] min-[1800px]:w-[100px]"], ["Deadline", "deadline", "w-[112px] 2xl:w-[160px] min-[1800px]:w-[165px]"], ["Status", undefined, "w-[120px] 2xl:w-[165px]"], ["Next step", undefined, ""],
              ["Courier · updated", "updated", "w-[112px] 2xl:w-[150px] min-[1800px]:w-[165px]"]] as const).map(([title, key, width]) =>
              <SortTh key={title} title={title} sortKey={key} sort={orderSort.sort} by={orderSort.by} className={width} />)}
          </tr></thead>
          <tbody>{paged.visible.map(({ item, row }) => {
            const priority = item.analysis.priority;
            const due = deadlineChip(priority.commitment);
            const open = () => reviewOrder(item.id, row.stage);
            const second = row.decision !== "Not required" && row.phase === "BEFORE_BOOKING" ? row.decision : row.execution;
            return <tr key={item.id} tabIndex={0} aria-label={`Open ${item.orderNumber}`} className="cursor-pointer align-top outline-none hover:bg-brand-50/60 focus-visible:bg-brand-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500 [&>td]:border-b [&>td]:px-2.5 [&>td]:py-3" onClick={open}
              onKeyDown={(event) => { if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); open(); } }}>
              <td><span className="font-bold tabular-nums">{orderRank.get(item.id)}</span></td>
              <td><p className="break-words font-bold text-slate-900">{item.orderNumber}</p><p className="break-words text-xs text-slate-600">{item.recipient || "Customer not recorded"}</p>
                <p className="text-xs text-slate-600">{phaseLabels[row.phase]}</p></td>
              <td><p className="font-semibold">{row.issue}</p><p className="text-xs text-slate-600">{row.impact}</p></td>
              <td><PriorityBadge value={priority.priority} /></td>
              <td>{due ? <p className={`font-semibold tabular-nums ${due.tone === "red" ? "text-red-700" : due.tone === "orange" ? "text-orange-800" : ""}`}>{due.text}</p> : <p className="text-slate-500">No date</p>}
                {priority.commitment && <p className="text-xs text-slate-600">Promised {formatDay(priority.commitment)}</p>}</td>
              <td><div className="flex flex-col items-start gap-1 2xl:whitespace-nowrap"><Badge tone={statusTone(row.resolution)}>{statusText[row.resolution]}</Badge>
                <Badge tone={statusTone(second)}>{statusText[second] ?? second}</Badge></div></td>
              <td><p className="font-semibold">{row.next}</p><p className="line-clamp-2 text-xs text-slate-600">{row.feasibility}</p></td>
              <td><p className="break-words font-semibold">{item.courier || "No courier"}</p><p className="text-xs text-slate-600" title={new Date(item.updatedAt).toLocaleString("en-MY", { timeZone: "Asia/Kuala_Lumpur" })}>{relativeTime(item.updatedAt)}</p></td>
            </tr>;
          })}</tbody>
        </table></div>
        <Pager {...paged.pager} /></>}
    </section>}
    {order && <OrderDecision key={order.id} order={order} stage={stage} changeStage={setStage} featureId={feature?.id}
      close={() => navigate({ view: route.view, feature: route.feature, filter: route.filter })} runAction={runAction} refresh={loadOrders}
      importTracking={() => importTrackingDemo(order)} busy={busy} error={error} notice={notice} />}
    {shownPdf && <section id="shipping-decisions" className="card scroll-mt-24 space-y-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="break-words text-xl font-black">Quotation analysis</h3><Button variant="ghost" onClick={() => { setPdf(null); navigate({ view: "shipping-decisions" }); }}>Close quotation</Button></div>
      {shownPdf.ai && !shownPdf.ai.confirmedAt ? <AiReadingReview reading={shownPdf.ai} busy={busy} confirm={confirmReading} discard={discardReading} /> : <>
        {shownPdf.ai && <p className="text-sm text-slate-600"><Badge tone="purple">Read by AI</Badge> Values read by AI and confirmed by you{shownPdf.ai.confirmedAt ? ` on ${formatDate(shownPdf.ai.confirmedAt)}` : ""}. The checks below are LogiWise rules.</p>}
        <QuotationOutput analysis={shownPdf.analysis} busy={busy} clarify={clarify} />
        {shownPdf.ai && <details className="text-sm"><summary className="cursor-pointer font-bold">Where each value came from</summary><div className="mt-2"><AiReadingReview reading={shownPdf.ai} busy readOnly /></div></details>}
        <details className="text-sm"><summary className="cursor-pointer font-bold">{shownPdf.ai ? "Values passed to the rules" : "Extracted source text"}</summary><pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap break-words bg-slate-50 p-3">{shownPdf.text || "No selectable text found."}</pre></details>
      </>}
    </section>}
    {route.view === "activity" && <>
    {quoteHistory.length > 0 && <details className="card p-5"><summary className="cursor-pointer font-black">Quotation history</summary><ul className="mt-2 divide-y">
      {quoteHistory.map((entry) => <li key={entry.id} className="py-2 text-sm"><button className="font-bold text-brand-600 underline" disabled={busy} onClick={() => run(async () => showQuotation(await request(`/api/upload/pdf?id=${encodeURIComponent(entry.id)}`)))}>{entry.fileName}</button> · {day(entry.createdAt)}</li>)}
    </ul></details>}
    <AuditTable refLabel="Order ID" rows={smeAuditEntries(orders).map((entry) => ({ ...entry, open: () => reviewOrder(entry.refId) }))}
      emptyText="Saved order actions, bookings, courier requests and communications appear here." />
    {decisions.length > 0 && <details className="card p-4"><summary className="cursor-pointer font-bold">Seller decisions</summary><ul className="mt-2 divide-y">
      {decisions.slice(0, 40).map((entry) => <li key={entry.id} className="py-2 text-sm"><button className="font-bold underline" onClick={() => reviewOrder(entry.orderId)}>{entry.orderNumber}</button> · {label(entry.kind)} · {label(entry.state)} · {day(entry.createdAt)} {entry.outcome}</li>)}
    </ul></details>}
    <details id="analytics" className="card scroll-mt-24 p-5"><summary className="cursor-pointer font-black">Analytics · Order readiness</summary><p className="my-3 text-sm">Estimated contribution from {includedContribution.length} complete orders · {moneyMYR(includedContribution.length ? includedContribution.reduce((sum, item) => sum + (item.businessAssessment.financial.contribution ?? 0), 0) : null)}</p>{Object.entries(names).map(([key, title]) => { const count = orders.filter((item) => item.readiness === key).length; return <div key={key} className="mt-3 grid grid-cols-[minmax(0,13rem)_1fr_auto] items-center gap-2 text-sm"><span>{title}</span><meter aria-label={title} min={0} max={Math.max(1, orders.length)} value={count} className="w-full" /><b>{count}</b></div>; })}</details>
    <details id="settings" className="card scroll-mt-24 p-5"><summary className="cursor-pointer font-black">Settings & integrations</summary><p className="mt-1 text-sm text-slate-600">HappyMart Store · MYR · Malaysia time · Seller demo role · Order sync and courier quotations use synthetic demo sources; live courier booking and tracking are disconnected</p></details>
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
    case "attention": return sellerQueueRow(order).resolution === "Needs Attention";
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
    // Same as the list's "High" and "Missing info" priority chips, so the Overview cards and the list show the same numbers.
    case "high": return order.analysis.priority.priority === "HIGH";
    case "missing-info": return order.analysis.priority.priority === "REQUIRES_REVIEW";
    case "open": return order.decisions.some(({ state }) => state === "PENDING_APPROVAL") || order.analysis.lifecycle.requests.some(({ state }) => state === "EXECUTION_PENDING");
    default: return true;
  }
}

function OrderDecision({ order, close, busy, error, notice, runAction, refresh, importTracking, featureId }: {
  order: Order; close: () => void; busy: boolean; error: string; notice: string; stage: number; changeStage: (stage: number) => void; featureId?: string;
  runAction: (action: string, value?: string, fields?: Record<string, string>, options?: { confirmed?: boolean }) => Promise<{ order: Order; options?: QuoteOption[] } | undefined>;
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
  const ready = order.readiness === "READY_FOR_DISPATCH_REVIEW";
  const marketplace = readBusiness(order.business)?.commitmentType === "MARKETPLACE";
  const bookingCheck = order.actions.find((entry) => entry.action === "CHECK_BOOKING");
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
  const sample = getFeature("SME", featureId)?.fixture;
  const isExample = sample?.reference === order.orderNumber && sample.source === order.source;
  const [compareSignal, setCompareSignal] = useState(0);
  const [chosen, setChosen] = useState<string | null>(null);
  const row = sellerQueueRow(order);
  const openCompare = () => { setCompareSignal((value) => value + 1); if (!order.analysis.options.length) void compare(); };
  const act = (action: string, value?: string, confirmed?: boolean, fields?: Record<string, string>) => runAction(action, value, fields, { confirmed });
  const customerUpdate = <CustomerDraftDialog order={order} busy={busy} act={runAction} onCommunicationChange={refresh} choosing label="Write customer update" tour={false} />;
  const brief = <DecisionBrief order={order} busy={busy} canSelect={changeable} compare={compare} comparing={comparing} savedQuote={quote} featureId={featureId}
    compareSignal={compareSignal} onCompareHandled={() => setCompareSignal(0)} onChoose={(code) => { setChosen(code); focusSection("seller-recommendation"); }} />;
  const deadline = deadlineChip(order.analysis.priority.commitment);
  return <article aria-labelledby="order-title" aria-busy={busy} className="card min-w-0 p-3 sm:p-5">
      <Button variant="ghost" className="mb-2" onClick={close}><ArrowLeft aria-hidden="true" className="h-4 w-4" /> Back to list</Button>
      {/* Once the title scrolls away, the order name stays visible in the app header. */}
      <HeaderContext targetId="order-title"><span className="truncate text-sm font-black"><span className="sm:hidden">{order.orderNumber}</span><span className="hidden sm:inline">{order.orderNumber} · {order.recipient || "Order detail"}</span></span><span className="shrink-0 whitespace-nowrap"><PriorityBadge value={order.analysis.priority.priority} /></span></HeaderContext>
      <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div><h3 id="order-title" tabIndex={-1} className="decision-anchor text-xl font-black sm:text-2xl">{order.orderNumber} · {order.recipient || "Order detail"}</h3>
          <p className="mt-1 break-words text-sm text-slate-600">{((source) => /^[A-Z_]+$/.test(source) ? label(source) : source)(order.analysis.sourceVerification.provenance[0]?.source || order.source)} · {order.courier || "No courier yet"}</p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <CustomerDraftDialog order={order} busy={busy} act={runAction} onCommunicationChange={refresh} choosing={!changeable} />
          {(isExample || order.held) && <span className="flex flex-wrap justify-end gap-1">{isExample && <Badge tone="orange">Synthetic order example</Badge>}{order.held && <Badge tone="orange">On hold</Badge>}</span>}
        </div>
      </header>
      {/* Like the Overview: what matters most (priority and status) as two tiles, everything else on one line below. */}
      <div className="mb-3 space-y-2">
        <div className="grid gap-2 sm:grid-cols-2">
          <StatusTile title="Priority" icon={Flag} tone={priorityTone(order.analysis.priority.priority)} value={priorityName(order.analysis.priority.priority)}
            detail={deadline ? <span className={deadline.tone === "red" ? "font-semibold text-red-700" : deadline.tone === "orange" ? "font-semibold text-orange-700" : undefined}>{deadline.text}</span> : undefined} />
          <StatusTile title="Status" icon={ListChecks} tone={statusTone(row.resolution)} value={statusText[row.resolution]} detail={<>Next: <span className="font-semibold text-navy-950">{row.next}</span></>} />
        </div>
        <FactStrip facts={[
          ["Stage", `${phaseLabels[row.phase]} · ${statusText[row.execution] ?? row.execution}`],
          ["Courier", order.courier || "Not chosen"],
          ["Promised by", formatDay(order.analysis.priority.commitment) || "Not recorded"],
          // Left out when the amount is unknown: "Unavailable" tells the seller nothing.
          ...(order.analysis.priority.financialImpact === null ? [] : [["At stake", moneyMYR(order.analysis.priority.financialImpact)] as [string, string]]),
        ]} />
      </div>
      {(error || notice) && <p role={error ? "alert" : "status"} className={`mb-4 rounded-xl p-3 text-sm ${error ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800"}`}>{error || notice}</p>}
      <AiAnalysis key={order.id} analysis={order.analysis} booked={!changeable} aiUrl={`/api/orders/${order.id}/ai-analysis`} />
      <NextStep order={order} row={row} busy={busy} act={act} openEditor={openEditor} openCompare={openCompare} chosen={chosen} clearChosen={() => setChosen(null)} customerUpdate={customerUpdate} />
      {changeable ? brief : <details className="my-4 rounded-xl border border-slate-200 bg-surface p-4"><summary className="cursor-pointer font-bold">Original shipping decision and profitability</summary>{brief}</details>}
      {editing && <section id="order-correction" tabIndex={-1} className="decision-anchor my-4"><OrderForm order={order} busy={busy} cancel={() => setEditing(false)} save={async (fields) => { if (await runAction("EDIT", undefined, fields)) { setEditing(false); focusSection("order-title"); } }} /></section>}
      <details className="my-4 space-y-3 rounded-xl border border-slate-200 bg-surface p-4" open={featureId === "shipping-verification" ? true : undefined}>
      <summary className="cursor-pointer font-bold">Shipment details and source quotation</summary>
      <div className="mt-4">
      <p><Badge tone={order.analysis.verification === "VERIFIED" ? "green" : "orange"}>{verificationLabels[order.analysis.verification]}</Badge></p>
      <EvidenceFields fields={[
        ["Origin", order.origin], ["Destination", [order.destination, order.postcode].filter(Boolean).join(" ") || null],
        ["Weight", order.weightKg === null ? null : `${order.weightKg} kg`], ["Dimensions", [order.lengthCm, order.widthCm, order.heightCm].map((entry) => entry ?? "unsupplied").join(" × ") + " cm"], ["Parcel type", order.parcelCategory],
        ["Service preference", order.servicePreference],
        ["Delivery commitment", formatDay(order.businessAssessment.promise.date) || "None"], ["Budget", formatMoney(order.budget)],
        ["Booking status", label(order.bookingState)],
        ["Courier", quote ? `${quote.courier} · ${quote.service}` : order.courier], ["Booking reference", order.bookingReference],
        ["Order provenance", `${label(order.source)} · ${order.sourceReference} · ${day(order.retrievedAt)}`],
      ]} />
      <div className="mt-2 border-t pt-2"><EvidenceFields fields={[
        ["Quotation provenance", quote ? `${quote.source} · ${quote.reference} · retrieved ${day(quote.retrievedAt)} · valid until ${day(quote.expiresAt)}` : "Unverified"],
        ["Base price", quote ? formatMoney(quote.base) : null], ["Additional fees", quote ? formatMoney(quote.surcharge) : null],
        ["Stated total", quote ? formatMoney(quote.total) : null], ["Restrictions", quote ? `${quote.maxWeight} kg · ${quote.maxSide} cm per side · ${quote.categories.join(", ")} · ${quote.regions.join(" / ")}` : null],
        ["Verified quotation", quote && !order.exceptions.some((item) => ["SOURCE_RELIABILITY", "CHARGE_DISCREPANCY"].includes(item.code)) ? `${formatMoney(quote.total)} · ${quote.minDays}–${quote.maxDays} days` : "Requires verified evidence"],
      ]} /></div>
      </div>
      </details>
      <details className="my-4 space-y-3 rounded-xl border border-slate-200 p-4"><summary className="cursor-pointer font-bold">Advanced options</summary><div className="mt-3 space-y-3">
        <div className="flex flex-wrap gap-2">
          {!locked && <Button disabled={busy} variant="secondary" onClick={openEditor}>Edit order / correct address or parcel</Button>}
          {changeable && order.serviceCode && <Button disabled={busy} variant="secondary" onClick={() => runAction("REFRESH_QUOTE")}>Refresh demo quotation</Button>}
          {order.source === "BUSINESS_DEMO" && changeable && order.serviceCode && <Button disabled={busy} variant="secondary" onClick={() => runAction("SIMULATE_QUOTE_CHANGE")}>Simulate RM3 rate increase</Button>}
          {changeable && (order.held || order.analysis.priority.attention) && <Button disabled={busy || (order.held && !ready)} variant="secondary" onClick={() => runAction(order.held ? "RELEASE" : "HOLD")}>{order.held ? "Release hold" : "Hold order"}</Button>}
          {changeable && ready && !order.held && !order.readinessApprovedAt && <Button disabled={busy} onClick={() => runAction("APPROVE_READINESS")}><PackageCheck className="h-4 w-4" /> Approve readiness</Button>}
          {!canChangeService(order.bookingState) && <Button disabled={busy} variant="secondary" onClick={() => runAction("CHECK_BOOKING")}>Check recorded booking status</Button>}
          {order.bookingReference && order.analysis.lifecycle.trackingId && !order.analysis.lifecycle.simulated && <Button disabled={busy} variant="secondary" onClick={importTracking}>Simulate a courier delay (demo)</Button>}
        </div>
        {!locked && (marketplace ? <p className="text-sm text-slate-600">Marketplace commitments stay in force while an authorised revision request is reviewed.</p> : <div className="flex flex-wrap items-end gap-2"><label><span className="label">Revised delivery commitment</span><input type="date" className="field" value={date} onChange={(event) => setDate(event.target.value)} /></label><Button variant="secondary" disabled={busy || locked || !date} onClick={() => runAction("REVISE_COMMITMENT", date)}>Save revised commitment</Button></div>)}
        {order.bookingState === "BOOKING_PENDING" && order.requests.length > 0 && <p className="rounded-xl bg-orange-50 p-3 text-sm">Local demo request {order.requests[0].reference} is pending. Check the original booking source before taking any further action.</p>}
        {bookingCheck && <p className="rounded-xl bg-blue-50 p-3 text-sm">{bookingCheck.detail}</p>}
        {["BOOKING_PENDING", "BOOKED"].includes(order.bookingState) && !order.requests.length && order.exceptions.some(({ code }) => code === "BOOKING_INCONSISTENCY") && <div className="flex flex-wrap items-end gap-2"><label><span className="label">Source booking confirmation</span><input className="field" value={bookingEvidence} onChange={(event) => setBookingEvidence(event.target.value)} /></label><Button variant="secondary" disabled={busy || !bookingEvidence.trim()} onClick={() => runAction("VERIFY_BOOKING", bookingEvidence)}>Record confirmation</Button></div>}
        <div className="flex flex-wrap items-end gap-2"><label className="flex-1"><span className="label">Reason for review or budget exception</span><input className="field" value={reason} onChange={(event) => setReason(event.target.value)} /></label><Button variant="secondary" disabled={busy || !reason.trim()} onClick={() => runAction("ESCALATE", reason)}>Escalate for review</Button>{order.exceptions.some((item) => item.code === "BUDGET_CONFLICT") && <Button variant="secondary" disabled={busy || !reason.trim()} onClick={() => runAction("APPROVE_BUDGET_EXCEPTION", reason)}>Approve budget exception</Button>}</div>
        {changeable && <Button disabled={busy} variant="secondary" onClick={() => runAction("RECALCULATE")}>Recalculate and revalidate</Button>}
      </div></details>
  </article>;
}

const phaseKeys: [QueuePhase, string, string][] = [
  ["BEFORE_BOOKING", "before-booking", "Verify the order, choose a courier and approve a decision that protects the customer promise and contribution."],
  ["DURING_SHIPPING", "during-shipping", "Booking, pickup and tracking. Delays, failed deliveries, damage and returns are flagged here with the next step to fix them."],
];
const filterNames: Record<string, string> = {
  attention: "Orders needing attention", decision: "Pending seller decision", open: "Open resolutions", promise: "Promise conflict or risk",
  threshold: "Below contribution threshold", review: "Requires review", booked: "Booked", missing: "Missing profitability data",
  high: "High priority", "missing-info": "Missing information",
};

/** What the seller sees after each action, in plain words. */
const actionNotices: Record<string, string> = {
  CLEAR_REVIEW: "Review cleared. You can continue with this order.",
  REFRESH_TRACKING: "Tracking updated.", REFRESH_QUOTE: "New price received.", EDIT: "Order details saved.", PROPOSE_DECISION: "Courier choice saved.",
  APPROVE_DECISION: "Courier changed. Nothing is booked yet: book it when you're ready.", REQUEST_COURIER: "Request sent to the courier.", CHECK_COURIER_REQUEST: "Checked for the courier's reply.",
  ESCALATE: "Sent for review.", APPROVE_BUDGET_EXCEPTION: "Extra shipping cost approved.", RECALCULATE: "Order checked again.", CHECK_BOOKING: "Booking status checked.",
  SAVE_DRAFT: "Customer message saved.", REVISE_COMMITMENT: "New delivery date saved.", APPROVE_READINESS: "Order marked ready to ship.", VERIFY_BOOKING: "Booking confirmation recorded.",
  SIMULATE_QUOTE_CHANGE: "Demo: shipping price raised by RM3.",
};

const priorityOrder = ["HIGH", "MEDIUM", "LOW", "REQUIRES_REVIEW"];
/** Whole days from today to the promised date (negative when overdue), or null when there is no date. */
function daysLeft(commitment: string | null | undefined) {
  const date = commitment ? new Date(`${commitment.slice(0, 10)}T00:00:00`) : null;
  if (!date || Number.isNaN(date.getTime())) return null;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return Math.round((date.getTime() - today.getTime()) / 86_400_000);
}

/** Days from today to the promised date, as a chip: the detail that makes someone act now. */
function deadlineChip(commitment: string | null | undefined): Urgency | null {
  const date = commitment ? new Date(`${commitment.slice(0, 10)}T00:00:00`) : null;
  if (!date || Number.isNaN(date.getTime())) return null;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const days = Math.round((date.getTime() - today.getTime()) / 86_400_000);
  if (days < 0) return { text: `Overdue ${-days} day${days === -1 ? "" : "s"}`, tone: "red" };
  if (days === 0) return { text: "Due today", tone: "red" };
  return { text: `Due in ${days} day${days === 1 ? "" : "s"}`, tone: days <= 2 ? "orange" : "slate" };
}

function orderFacts(item: Order) {
  const { commitment, financialImpact } = item.analysis.priority;
  return [commitment && `Promised by ${formatDay(commitment)}`, financialImpact !== null && `${moneyMYR(financialImpact)} at stake`].filter((fact): fact is string => Boolean(fact));
}

function OrderFacts({ item }: { item: Order }) {
  const facts = orderFacts(item);
  return facts.length ? <span className="mt-1 block text-xs text-slate-600">{facts.join(" · ")}</span> : null;
}

/** Plain words for the queue statuses, so a seller with no training can read them. */
const statusText: Record<string, string> = {
  Proposed: "Waiting for you", Accepted: "Agreed", Rejected: "Not followed", Replanning: "Choosing again", Approved: "Agreed", "On hold": "On hold", "Not required": "Nothing needed",
  "Not Started": "Not booked", Submitted: "Asked courier", "Pending Confirmation": "Waiting for courier", Confirmed: "Booked", Failed: "Failed",
  "Needs Attention": "Needs you", Monitoring: "Being watched", Resolved: "Done", Escalated: "Sent for review",
};

function statusTone(value: string) {
  return ["Approved", "Confirmed", "Resolved"].includes(value) ? "green" as const
    : ["Rejected", "Failed", "Escalated", "Needs Attention", "Replanning"].includes(value) ? "red" as const
      : ["Proposed", "Accepted", "Submitted", "Pending Confirmation", "Monitoring"].includes(value) ? "orange" as const : "slate" as const;
}

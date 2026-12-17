"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ClipboardCheck, MessageSquareText, ShieldAlert, X } from "lucide-react";
import { adjustmentFields, commitmentTypes, moneyFields, moneyMYR, promiseNeedsReview, readBusiness, type BusinessAssessment } from "@/lib/order-business";
import { canChangeService, quoteSchema, type ShippingQuote } from "@/lib/shipping-readiness";
import { customerUpdateState } from "@/lib/customer-communication";
import { z } from "zod";
import type { OrderAnalysis, OrderQuoteOption } from "@/lib/sme-orders";
import type { DraftNotice } from "@/lib/customer-email-draft";
import { CourierComparison, EvidenceFields } from "./shipping-output";
import { ContextHelp } from "./context-help";
import { CustomerCommunicationPanel, type FinishStep } from "./customer-communication";
import { Badge, Button } from "./ui";
import { formatDay } from "@/lib/utils";
import { CaseAnalysisButton, CaseAnalysisResult, useCaseAnalysis } from "./ai-insight";

export type QuoteOption = OrderQuoteOption;
export type SellerDecision = {
  id: string; state: string; kind: string; outcome: string | null; createdAt: string;
  evidence: { quote?: ShippingQuote; previousCost?: number | null; nextCost?: number; previousContribution?: number | null; nextContribution?: number | null; promise?: string; reviewedAt?: string; options?: unknown };
};
const amount = (value: number | null | undefined) => value == null ? "" : (value / 100).toFixed(2);
const margin = (value: number | null) => value === null ? "Unavailable" : `${value.toFixed(2)}%`;
const signed = (value: number) => `${value > 0 ? "+" : ""}${moneyMYR(value)}`;
const promiseLabels: Record<string, string> = { COMPATIBLE: "Estimate fits", AT_RISK: "Potential conflict", CONFLICT: "Confirmed conflict", UNVERIFIED: "Cannot verify" };
const commitmentLabels: Record<string, string> = { SELLER: "Seller promise", MARKETPLACE: "Marketplace commitment", REQUEST: "Customer request", LEGACY: "Existing delivery requirement" };

export const decisionPromiseLabels = promiseLabels;

export function PromiseBadge({ status }: { status: string }) {
  return <Badge tone={status === "COMPATIBLE" ? "green" : status === "CONFLICT" ? "red" : status === "AT_RISK" ? "orange" : "slate"}>{promiseLabels[status] || "Cannot verify"}</Badge>;
}

/** Example amounts (MYR) for the order economics form, so the expected format is clear. */
const moneyExamples: Record<(typeof moneyFields)[number][0] | (typeof adjustmentFields)[number][0], string> = {
  sellingPrice: "49.90", discount: "5.00", customerShipping: "6.00", productCost: "20.00", packagingCost: "1.50", marketplaceFees: "3.00",
  paymentFees: "1.00", otherCosts: "0.50", sellerShipping: "8.00", minimumContribution: "10.00",
  refund: "0.00", shippingSurcharge: "2.00", maximumShippingIncrease: "5.00", highValueOrderThreshold: "200.00",
};

export function BusinessFields({ value }: { value?: unknown }) {
  const data = readBusiness(value);
  return <details className="rounded-xl border p-4">
    <summary className="cursor-pointer font-bold">Order economics / advanced details</summary>
    <p className="my-3 text-sm text-slate-600">Leave unknown amounts blank. Enter 0 only when you can confirm a fee, discount or cost does not apply.</p>
    <input type="hidden" name="businessForm" value="1" />
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <label><span className="label">Customer-promised date</span><input name="promisedBy" className="field" type="date" defaultValue={data?.promisedBy || ""} /></label>
      <label><span className="label">Dispatch by</span><input name="dispatchBy" className="field" type="date" defaultValue={data?.dispatchBy || ""} /></label>
      <label><span className="label">Commitment type</span><select name="commitmentType" className="field" defaultValue={data?.commitmentType || ""}><option value="">Unspecified</option>{commitmentTypes.map((type) => <option key={type} value={type}>{commitmentLabels[type]}</option>)}</select></label>
      <label><span className="label">Commitment source</span><input name="commitmentSource" className="field" defaultValue={data?.commitmentSource || ""} placeholder="e.g. Order confirmation or marketplace SLA" /></label>
      <label><span className="label">Order source / platform</span><input name="platform" className="field" defaultValue={data?.platform || ""} placeholder="e.g. Shopee" /></label>
      <label><span className="label">Delivery conditions to verify</span><input name="deliveryConditions" className="field" defaultValue={data?.deliveryConditions || ""} placeholder="e.g. Office hours only, call before delivery" /></label>
      <label><span className="label">Currency</span><input name="currency" className="field" maxLength={3} defaultValue={data?.currency || "MYR"} placeholder="e.g. MYR" /></label>
      {moneyFields.map(([name, text]) => <label key={name}><span className="label">{text}</span><input className="field" name={name} inputMode="decimal" defaultValue={amount(data?.[name])} placeholder={`e.g. ${moneyExamples[name]}`} /></label>)}
      <label><span className="label">Recorded revenue basis</span><select className="field" name="revenueBasis" defaultValue={data?.revenueBasis || "GROSS"}>
        <option value="GROSS">Gross item revenue</option><option value="NET_AFTER_ADJUSTMENTS">Already net of discounts and refunds</option></select></label>
      <label><span className="label">Refund treatment</span><select className="field" name="refundTreatment" defaultValue={data?.refundTreatment || ""}>
        <option value="">No refund information supplied</option><option value="NONE">Confirmed none</option><option value="ADDITIONAL">Deduct a documented refund</option></select></label>
      <label><span className="label">Recorded shipping cost basis</span><select className="field" name="shippingCostBasis" defaultValue={data?.shippingCostBasis || "TOTAL"}>
        <option value="TOTAL">Total or verified quote</option><option value="BASE_PLUS_SURCHARGE">Base plus separate surcharge</option></select></label>
      {adjustmentFields.map(([name, text]) => <label key={name}><span className="label">{text}</span><input className="field" name={name} inputMode="decimal" defaultValue={amount(data?.[name])} placeholder={`e.g. ${moneyExamples[name]}`} /></label>)}
      <label><span className="label">Minimum contribution margin (%)</span><input name="minimumMargin" className="field" inputMode="decimal" defaultValue={amount(data?.minimumMargin)} placeholder="e.g. 15" /></label>
      <label><span className="label">Seller priority</span><select className="field" name="priority" defaultValue={data?.priority || "NORMAL"}><option value="NORMAL">Normal</option><option value="TIME_CRITICAL">Time-critical</option></select></label>
      <label><span className="label">High-priority shortfall (MYR)</span><input name="financialPriorityThreshold" className="field" inputMode="decimal" defaultValue={amount(data?.financialPriorityThreshold)} placeholder="e.g. 20.00 (default)" /></label>
    </div>
  </details>;
}

type DecisionOrder = {
  id: string; orderNumber: string; courier: string | null; bookingState: string; business: unknown; businessAssessment: BusinessAssessment;
  communication: unknown; updatedAt: string; actions?: { action: string; outcome?: string | null; createdAt: string }[];
  financialReview: boolean; decisions: SellerDecision[]; customerDraft: string | null; analysis: OrderAnalysis;
};
export function Overlay({ title, labelId, close, children, className = "draft-modal" }: { title: ReactNode; labelId: string; close: () => void; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} aria-labelledby={labelId} className={`guide-modal ${className}`} onCancel={(event) => { event.preventDefault(); close(); }}>
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 id={labelId} className="text-xl font-black">{title}</h2>
      <button type="button" aria-label="Close" onClick={close} className="grid h-11 w-11 shrink-0 place-items-center rounded-lg hover:bg-blue-50"><X size={20} aria-hidden="true" /></button>
    </div>
    {children}
  </dialog>;
}

type DraftAction = (action: string, value?: string) => Promise<{ order: { communication: unknown; customerDraft: string | null }; draft?: DraftNotice } | undefined>;

export function CustomerDraftDialog({ order, busy, act, onCommunicationChange, choosing, label = "Contact customer", tour = true }: {
  order: DecisionOrder; busy: boolean; act: DraftAction; onCommunicationChange?: () => Promise<unknown>; choosing: boolean; label?: string; tour?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [revision, setRevision] = useState("");
  const { business: { promise }, priority, lifecycle } = order.analysis;
  const needsCommunication = Boolean(order.customerDraft || priority.attention || lifecycle.issues.length || promiseNeedsReview(promise));
  if (!choosing && !needsCommunication) return null;
  // Booked orders have a "Tell the customer" step: the panel's Done button finishes it.
  const update = customerUpdateState(order.actions ?? []);
  const finish: FinishStep | undefined = canChangeService(order.bookingState) ? undefined : {
    done: update.done, sent: Boolean(update.lastSent), close: () => setOpen(false),
    run: async (sent) => {
      if (!await act("CUSTOMER_TOLD", sent ? undefined : "no email or WhatsApp recorded")) return false;
      setOpen(false);
      // Bring the next step into view once the page shows it as current.
      window.setTimeout(() => document.querySelector("#seller-operations [aria-current='step']")?.scrollIntoView({ behavior: "smooth", block: "center" }), 300);
      return true;
    },
  };
  return <>
    <Button data-tour={tour ? "seller-communication" : undefined} variant="secondary" onClick={() => setOpen(true)}>
      <MessageSquareText aria-hidden="true" className="h-4 w-4 shrink-0" />{label}{order.customerDraft && <span className="ml-1 text-xs font-semibold text-slate-500">· saved</span>}
    </Button>
    {open && <Overlay labelId="customer-draft-title" title={`Customer communication · ${order.orderNumber}`} close={() => setOpen(false)}>
      <div className="space-y-3"><CustomerCommunicationPanel workspace="SME" id={order.id} busy={busy} initialDetails={order.communication}
        initialMessage={order.customerDraft || ""} subject={`Shipping update for ${order.orderNumber}`} onChanged={onCommunicationChange} finish={finish}
        generate={async (clarify) => {
          const result = await act("DRAFT_CUSTOMER", clarify ? "CLARIFICATION" : undefined);
          const saved = result?.order;
          return saved?.customerDraft ? { details: saved.communication, message: saved.customerDraft, draft: result?.draft } : undefined;
        }} />
      {choosing && (promiseNeedsReview(promise) || promise.type === "MARKETPLACE") && <div className="rounded-xl border bg-surface p-3">
        <label className="block"><span className="label">Proposed commitment revision and reason</span><textarea className="field" value={revision} onChange={(event) => setRevision(event.target.value)} /></label>
        <Button className="mt-2" disabled={busy || !revision.trim()} variant="secondary" onClick={async () => { if (await act("REQUEST_COMMITMENT", revision)) setRevision(""); }}>Request authorised revision</Button>
      </div>}</div>
    </Overlay>}
  </>;
}

const plainTitles: Record<string, string> = {
  DEADLINE_CONFLICT: "The parcel will arrive later than promised", PROMISE_RISK: "The parcel may arrive late",
  BUDGET_CONFLICT: "Shipping costs more than your budget", CHARGE_DISCREPANCY: "The shipping charges don't add up",
  ORDER_COMPLETENESS: "Some order details are missing", SERVICE_ELIGIBILITY: "This courier can't take this parcel",
  SOURCE_RELIABILITY: "The order details don't match between sources", CONTRIBUTION_THRESHOLD: "Profit is below your target",
  UPGRADE_COST: "A faster courier earns you less", FINANCIAL_EVIDENCE: "Some costs are missing, so profit is unknown",
};

/** The AI's read of the order, shown first on every order page: the numbered issues found, and an "AI suggestions" button
 * that asks Nova for a plain-language summary, risks and a suggested order, shown inside the same box. */
export function AiAnalysis({ analysis, booked, aiUrl }: { analysis: OrderAnalysis; booked: boolean; aiUrl: string }) {
  const { business: { dispatchSoon, majorLoss }, lifecycle } = analysis;
  const ai = useCaseAnalysis(aiUrl);
  // The promise problem already explains the faster-service cost; don't repeat it as a second card.
  const promiseCard = analysis.problems.some(({ code }) => code === "DEADLINE_CONFLICT" || code === "PROMISE_RISK");
  const findings: { key: string; title: string; detail: string; serious: boolean }[] = booked
    ? lifecycle.issues.map((issue, index) => ({ key: `${issue.code}-${index}`, title: issue.title, detail: issue.impact, serious: true }))
    : analysis.problems.filter(({ code }) => !(promiseCard && code === "UPGRADE_COST"))
      .map((issue, index) => ({ key: `${issue.code}-${index}`, title: plainTitles[issue.code] ?? issue.title, detail: issue.evidence, serious: issue.severity !== "ADVISORY" }));
  // "Ship soon" only applies before booking; a booked parcel is already on its way.
  const urgency = [!booked && dispatchSoon && "it needs to ship soon", majorLoss && "the money at stake is large"].filter(Boolean).join(" and ");
  const note = !findings.length
    ? booked ? `No delivery problem found. The parcel is ${lifecycle.status.toLowerCase()} and LogiWise keeps watching the tracking.` : "No problem found. This order can be shipped as planned."
    : urgency ? `Handle this order first because ${urgency}.` : "";
  const count = findings.length === 1 ? "1 issue found" : `${findings.length} issues found`;
  return <section aria-labelledby="ai-risk-title" className="my-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm sm:p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 id="ai-risk-title" className="flex items-center gap-2 text-lg font-black"><ShieldAlert className="h-5 w-5 shrink-0 text-brand-600" aria-hidden="true" />
        AI analysis <span className="font-bold text-slate-500">– {findings.length ? count : "no issues found"}</span></h4>
      <CaseAnalysisButton analysis={ai} label="AI suggestions" />
    </div>
    {findings.length > 0 && <ol className="mt-3 space-y-2">{findings.map((finding, index) =>
      <li key={finding.key} className="flex gap-3 rounded-xl border border-slate-200 bg-surface p-3">
        <span aria-hidden="true" className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-black ${finding.serious ? "bg-orange-100 text-orange-700" : "bg-slate-100 text-slate-700"}`}>{index + 1}</span>
        <div className="min-w-0"><p className="font-bold first-letter:uppercase">{finding.title}</p><p className="mt-0.5 text-slate-700">{finding.detail}</p></div>
      </li>)}</ol>}
    {note && <p className="mt-2 text-slate-600">{note}</p>}
    {(ai.state.result || ai.state.fallback || ai.state.error) && <div className="mt-3 rounded-xl border border-purple-200 bg-purple-50 p-3">
      <p className="flex flex-wrap items-center gap-2 font-black text-purple-900">AI suggestions <Badge tone="purple">Suggestion only</Badge></p>
      <CaseAnalysisResult analysis={ai} />
    </div>}
  </section>;
}

export function DecisionBrief({ order, busy, compare, comparing, savedQuote, canSelect, featureId, compareSignal = 0, onCompareHandled, onChoose }: {
  order: DecisionOrder; busy: boolean; compare: () => Promise<void>; comparing: boolean; savedQuote: ShippingQuote | null; canSelect: boolean;
  featureId?: string;
  compareSignal?: number;
  onCompareHandled?: () => void;
  onChoose?: (code: string) => void;
}) {
  const { business: { financial, promise }, options } = order.analysis;
  const info = readBusiness(order.business);
  const [showOptions, setShowOptions] = useState(featureId === "courier-comparison" || featureId === "promise-profit");
  const optionsOpen = showOptions || compareSignal > 0;
  const closeOptions = () => { setShowOptions(false); onCompareHandled?.(); };
  const previouslyApproved = order.financialReview ? order.decisions.find(({ evidence }) => evidence.reviewedAt)?.evidence : undefined;
  const { lifecycle } = order.analysis;
  const recommendedCode = order.analysis.best?.code;
  const currentCode = order.analysis.currentServiceCode;
  const visibleOptions = canSelect ? options : [];
  const savedOptions = !canSelect ? order.decisions.find(({ kind, evidence }) => kind === "COMPARISON" && Array.isArray(evidence?.options))?.evidence.options : undefined;
  const economicsFields: [string, string][] = [
    ["Recorded revenue", moneyMYR(financial.revenue)],
    ...moneyFields.map(([key, title]): [string, string] => [title, moneyMYR(info?.[key] ?? null)]),
    ["Verified shipping expenditure", moneyMYR(financial.shipping)],
    ["Total documented direct costs", moneyMYR(financial.recordedCosts)],
  ];
  return <section id="decision-brief" className="my-5 space-y-3">
    {canSelect && optionsOpen && <Overlay labelId="courier-options-title" title={<>Courier options {visibleOptions.length > 0 && <span className="ml-1 text-sm font-semibold text-slate-500">({visibleOptions.length})</span>}</>} close={closeOptions}>
      {comparing || !visibleOptions.length ? <p role="status" className="text-sm text-slate-600">{comparing ? "Getting the latest prices…" : "No prices yet."} {!comparing && <Button variant="secondary" disabled={busy} onClick={() => void compare()}>Get prices</Button>}</p>
      : <div id="courier-options" tabIndex={-1} className="space-y-3"><p className="text-sm text-slate-600">Pick a courier to review it before booking. Couriers marked Excluded break a delivery promise or another rule.</p>
        <p className="text-sm text-slate-600">The recommendation is only advice: <b>you decide</b>. If you pick a courier that fails a check, we&apos;ll show the risk and ask why.</p>
        {visibleOptions.length > 0 && !visibleOptions.some(({ suitability }) => suitability === "VERIFIED") && <p role="note" className="rounded-xl bg-orange-50 p-3 text-sm font-semibold text-orange-900">No courier passes every check. You can still choose one and accept the risk, or close this and agree a new delivery date with the customer.</p>}<CourierComparison mode="order" rows={visibleOptions.map((option) => {
        const alternative = option.business.financial;
        const change = alternative.contribution !== null && financial.contribution !== null && order.courier ? alternative.contribution - financial.contribution : null;
        const marginChange = alternative.margin !== null && financial.margin !== null && order.courier ? alternative.margin - financial.margin : null;
        const { quote } = option;
        return { ...option, courier: quote.courier, service: quote.service, minDays: quote.minDays, risks: [...new Set(option.risks)],
          order: {
            contribution: <>{moneyMYR(alternative.contribution)}{change !== null && <span className="block text-sm">{signed(change)} vs current</span>}</>,
            label: option.code === currentCode ? "Current service" : option.code === recommendedCode ? "Recommended" : undefined,
          },
          action: !onChoose ? undefined : option.choosable
            ? <Button variant={option.suitability === "VERIFIED" ? "secondary" : "ghost"} className="min-h-9 px-3 py-1" disabled={busy} onClick={() => { closeOptions(); onChoose(quote.code); }}>{option.suitability === "VERIFIED" ? "Choose" : "Choose anyway"}</Button>
            : <span className="text-xs text-slate-600">Can&apos;t be chosen: this courier can&apos;t carry this parcel</span>,
          details: <EvidenceFields fields={[
            ...quoteEvidence(quote),
            ["Promise", option.business.promise.evidence],
            ["Seller contribution target", alternative.contributionGap !== null ? `${signed(alternative.contributionGap)} vs target` : null],
            ["Seller margin target", alternative.marginGap !== null ? `${alternative.marginGap.toFixed(2)} percentage points vs target` : null],
            ["Margin change", marginChange === null ? null : `${marginChange > 0 ? "+" : ""}${marginChange.toFixed(2)} percentage points`],
          ]} />,
        };
      })} />
      </div>}
    </Overlay>}
    <h4 className="flex items-center gap-2 pt-2 text-lg font-black"><ClipboardCheck className="h-5 w-5 shrink-0 text-brand-600" /> Delivery promise and profit</h4>
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="rounded-xl border border-slate-200 bg-surface p-4"><div className="flex flex-wrap items-center"><p className="font-bold">Customer promise</p><ContextHelp term="promise" /></div><div className="my-2"><PromiseBadge status={promise.status} /></div><p className="text-sm">{formatDay(promise.date) || "Date unavailable"}{promise.type ? ` · ${commitmentLabels[promise.type]}` : ""}{promise.source ? ` · ${promise.source}` : ""}</p>
        <p className="mt-1 text-sm">Current ETA {promise.latest ? [promise.earliest, promise.latest].filter(Boolean).join(" to ") : lifecycle.expectedDelivery ? new Date(lifecycle.expectedDelivery).toLocaleString("en-MY", { timeZone: "Asia/Kuala_Lumpur" }) : "not verified"}</p><p className="mt-2 text-sm text-slate-700">{promise.evidence}</p>
        {info?.deliveryConditions && <p className="mt-1 text-sm">Conditions to verify: {info.deliveryConditions}</p>}
      </div>
      <div id="seller-profitability" tabIndex={-1} className="decision-anchor rounded-xl border border-slate-200 bg-surface p-4"><div className="flex flex-wrap items-center"><p data-tour="seller-impact" className="font-bold">Estimated contribution</p><ContextHelp term="contribution" /></div>
        {financial.completeness === "COMPLETE" ? <><p className="mt-1 text-2xl font-black">{moneyMYR(financial.contribution)}</p><p className="text-sm">Margin {margin(financial.margin)} · revenue {moneyMYR(financial.revenue)} · direct costs {moneyMYR(financial.recordedCosts)}</p></>
          : <><p className="mt-2 font-bold">Profitability Cannot Be Verified</p><p className="text-sm">{financial.completeness === "PARTIAL" ? "Partial evidence recorded. " : ""}{financial.missing.length > 0 && `Missing: ${financial.missing.join(", ")}.`}</p></>}
        {financial.problems.map((problem) => <p className="mt-1 text-sm text-red-800" key={problem}>{problem}</p>)}
        {financial.belowThreshold && <p className="mt-2 text-sm font-semibold text-red-800">Below your recorded contribution or margin threshold.</p>}
        {info?.minimumContribution != null && <p className="text-sm">Minimum contribution {moneyMYR(info.minimumContribution)}</p>}
        {info?.minimumMargin != null && <p className="text-sm">Minimum margin {margin(info.minimumMargin / 100)}</p>}
        {financial.contributionGap !== null && <p className="text-sm">Difference from contribution target {signed(financial.contributionGap)}</p>}
      </div>
    </div>
    {previouslyApproved && <p className="rounded-xl border border-orange-200 bg-surface p-3 text-sm">Previously approved shipping {moneyMYR(previouslyApproved.nextCost ?? null)} · current shipping {moneyMYR(financial.shipping)}{previouslyApproved.nextContribution != null && financial.contribution != null ? ` · contribution change ${signed(financial.contribution - previouslyApproved.nextContribution)}` : ""}.</p>}
    <details className="rounded-xl border border-slate-200 bg-surface p-4" open={featureId === "contribution" ? true : undefined}>
      <summary className="cursor-pointer font-black">More details: courier and costs</summary>
      <div className="mt-3 space-y-3 text-sm">
        {order.courier && <section><h5 className="font-black">{canSelect ? "Current courier" : "Booked courier and saved price"}</h5>
          <p>{order.courier}{savedQuote && ` · ${savedQuote.service}`}{savedQuote ? ` · ${moneyMYR(Math.round(savedQuote.total * 100))} · ${savedQuote.minDays}–${savedQuote.maxDays} days · ${savedQuote.reference}` : " · no saved price"}</p></section>}
        {Array.isArray(savedOptions) && <section><h5 className="font-black">Saved courier comparison</h5><SavedComparison options={savedOptions} /></section>}
        <section><h5 className="font-black">Costs and source evidence</h5><EvidenceFields fields={economicsFields} /></section>
      </div>
    </details>
  </section>;
}

function quoteEvidence(quote: ShippingQuote): [string, string][] {
  return [
    ["Base price", moneyMYR(Math.round(quote.base * 100))],
    ["Additional fees", moneyMYR(Math.round(quote.surcharge * 100))],
    ["Eligible parcel limits", `${quote.maxWeight} kg · ${quote.maxSide} cm per side · ${quote.categories.join(", ")}`],
    ["Coverage", quote.regions.join(" / ")],
    ["Source", `${quote.source} · ${quote.reference}`],
    ["Validity", new Date(quote.expiresAt).toLocaleString("en-MY", { timeZone: "Asia/Kuala_Lumpur" })],
  ];
}

const savedOption = z.object({
  quote: quoteSchema,
  suitability: z.enum(["VERIFIED", "UNCERTAIN", "INELIGIBLE"]),
  risks: z.array(z.string()),
  business: z.object({ financial: z.object({ contribution: z.number().nullable() }) }).optional(),
});

function SavedComparison({ options }: { options: unknown[] }) {
  const rows = options.flatMap((option) => {
    const parsed = savedOption.safeParse(option);
    if (!parsed.success) return [];
    const { quote, suitability, risks, business } = parsed.data;
    return [{
      code: quote.code, courier: quote.courier, service: quote.service, cost: Math.round(quote.total * 100),
      minDays: quote.minDays, days: quote.maxDays, suitability, risks: [...new Set(risks)],
      order: { contribution: moneyMYR(business?.financial.contribution ?? null) },
      details: <EvidenceFields fields={quoteEvidence(quote)} />,
    }];
  });
  return rows.length ? <CourierComparison mode="history" rows={rows} /> : null;
}

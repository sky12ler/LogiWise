"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ClipboardCheck, MessageSquareText, ShieldAlert, Truck, X } from "lucide-react";
import { adjustmentFields, commitmentTypes, moneyFields, moneyMYR, promiseNeedsReview, readBusiness, type BusinessAssessment } from "@/lib/order-business";
import { quoteSchema, type ShippingQuote } from "@/lib/shipping-readiness";
import { z } from "zod";
import type { OrderAnalysis, OrderQuoteOption } from "@/lib/sme-orders";
import { orderRecommendation } from "@/lib/shipping-output";
import { CourierComparison, EvidenceFields } from "./shipping-output";
import { ContextHelp } from "./context-help";
import { CustomerCommunicationPanel } from "./customer-communication";
import { Badge, Button } from "./ui";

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
      <label><span className="label">Commitment source</span><input name="commitmentSource" className="field" defaultValue={data?.commitmentSource || ""} placeholder="Order confirmation or marketplace SLA" /></label>
      <label><span className="label">Order source / platform</span><input name="platform" className="field" defaultValue={data?.platform || ""} /></label>
      <label><span className="label">Delivery conditions to verify</span><input name="deliveryConditions" className="field" defaultValue={data?.deliveryConditions || ""} /></label>
      <label><span className="label">Currency</span><input name="currency" className="field" maxLength={3} defaultValue={data?.currency || "MYR"} /></label>
      {moneyFields.map(([name, text]) => <label key={name}><span className="label">{text}</span><input className="field" name={name} inputMode="decimal" defaultValue={amount(data?.[name])} /></label>)}
      <label><span className="label">Recorded revenue basis</span><select className="field" name="revenueBasis" defaultValue={data?.revenueBasis || "GROSS"}>
        <option value="GROSS">Gross item revenue</option><option value="NET_AFTER_ADJUSTMENTS">Already net of discounts and refunds</option></select></label>
      <label><span className="label">Refund treatment</span><select className="field" name="refundTreatment" defaultValue={data?.refundTreatment || ""}>
        <option value="">No refund information supplied</option><option value="NONE">Confirmed none</option><option value="ADDITIONAL">Deduct a documented refund</option></select></label>
      <label><span className="label">Recorded shipping cost basis</span><select className="field" name="shippingCostBasis" defaultValue={data?.shippingCostBasis || "TOTAL"}>
        <option value="TOTAL">Total or verified quote</option><option value="BASE_PLUS_SURCHARGE">Base plus separate surcharge</option></select></label>
      {adjustmentFields.map(([name, text]) => <label key={name}><span className="label">{text}</span><input className="field" name={name} inputMode="decimal" defaultValue={amount(data?.[name])} /></label>)}
      <label><span className="label">Minimum contribution margin (%)</span><input name="minimumMargin" className="field" inputMode="decimal" defaultValue={amount(data?.minimumMargin)} /></label>
      <label><span className="label">Seller priority</span><select className="field" name="priority" defaultValue={data?.priority || "NORMAL"}><option value="NORMAL">Normal</option><option value="TIME_CRITICAL">Time-critical</option></select></label>
      <label><span className="label">High-priority shortfall (MYR)</span><input name="financialPriorityThreshold" className="field" inputMode="decimal" defaultValue={amount(data?.financialPriorityThreshold)} placeholder="Default 20.00" /></label>
    </div>
  </details>;
}

type DecisionOrder = {
  id: string; orderNumber: string; courier: string | null; bookingState: string; business: unknown; businessAssessment: BusinessAssessment;
  communication: unknown; updatedAt: string;
  financialReview: boolean; decisions: SellerDecision[]; customerDraft: string | null; analysis: OrderAnalysis;
};
function Overlay({ title, labelId, close, children }: { title: ReactNode; labelId: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} aria-labelledby={labelId} className="guide-modal draft-modal" onCancel={(event) => { event.preventDefault(); close(); }}>
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 id={labelId} className="text-xl font-black">{title}</h2>
      <button type="button" aria-label="Close" onClick={close} className="grid h-11 w-11 shrink-0 place-items-center rounded-lg hover:bg-blue-50"><X size={20} aria-hidden="true" /></button>
    </div>
    {children}
  </dialog>;
}

type DraftAction = (action: string, value?: string) => Promise<{ order: { communication: unknown; customerDraft: string | null } } | undefined>;

export function CustomerDraftDialog({ order, busy, act, onCommunicationChange, choosing, label = "Customer draft", tour = true }: {
  order: DecisionOrder; busy: boolean; act: DraftAction; onCommunicationChange?: () => Promise<unknown>; choosing: boolean; label?: string; tour?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [revision, setRevision] = useState("");
  const { business: { promise }, priority, lifecycle } = order.analysis;
  const needsCommunication = Boolean(order.customerDraft || priority.attention || lifecycle.issues.length || promiseNeedsReview(promise));
  if (!choosing && !needsCommunication) return null;
  return <>
    <Button data-tour={tour ? "seller-communication" : undefined} variant="secondary" onClick={() => setOpen(true)}>
      <MessageSquareText aria-hidden="true" className="h-4 w-4 shrink-0" />{label}{order.customerDraft && <span className="ml-1 text-xs font-semibold text-slate-500">· saved</span>}
    </Button>
    {open && <Overlay labelId="customer-draft-title" title={`Customer communication · ${order.orderNumber}`} close={() => setOpen(false)}>
      <div className="space-y-3"><CustomerCommunicationPanel workspace="SME" id={order.id} busy={busy} initialDetails={order.communication}
        initialMessage={order.customerDraft || ""} subject={`Shipping update for ${order.orderNumber}`} onChanged={onCommunicationChange}
        generate={async (clarify) => {
          const saved = (await act("DRAFT_CUSTOMER", clarify ? "CLARIFICATION" : undefined))?.order;
          return saved?.customerDraft ? { details: saved.communication, message: saved.customerDraft } : undefined;
        }} />
      {choosing && (promiseNeedsReview(promise) || promise.type === "MARKETPLACE") && <div className="rounded-xl border bg-white p-3">
        <label className="block"><span className="label">Proposed commitment revision and reason</span><textarea className="field" value={revision} onChange={(event) => setRevision(event.target.value)} /></label>
        <Button className="mt-2" disabled={busy || !revision.trim()} variant="secondary" onClick={async () => { if (await act("REQUEST_COMMITMENT", revision)) setRevision(""); }}>Request authorised revision</Button>
      </div>}</div>
    </Overlay>}
  </>;
}

export function DecisionBrief({ order, busy, compare, comparing, savedQuote, canSelect, locked, act, approve, correction, featureId, compareSignal = 0, onCompareHandled }: {
  order: DecisionOrder; busy: boolean; compare: () => Promise<void>; comparing: boolean; savedQuote: ShippingQuote | null; canSelect: boolean; locked: boolean;
  act: DraftAction;
  featureId?: string;
  compareSignal?: number;
  onCompareHandled?: () => void;
  approve?: () => void;
  correction?: { label: string; action: () => void };
}) {
  const { business: { financial, promise, dispatchSoon, majorLoss }, options, check } = order.analysis;
  const info = readBusiness(order.business);
  const [showOptions, setShowOptions] = useState(featureId === "courier-comparison" || featureId === "promise-profit");
  const optionsOpen = showOptions || compareSignal > 0;
  const closeOptions = () => { setShowOptions(false); onCompareHandled?.(); };
  const pending = order.decisions.find((decision) => decision.state === "PENDING_APPROVAL");
  const previouslyApproved = order.financialReview ? order.decisions.find(({ evidence }) => evidence.reviewedAt)?.evidence : undefined;
  const currentBlocked = check.issues.length > 0 || promiseNeedsReview(promise) || financial.problems.length > 0;
  const recommendation = orderRecommendation(order.analysis, order.courier);
  const { lifecycle } = order.analysis;
  // The promise card already carries the faster-service trade-off; avoid repeating it as a second card.
  const promiseCard = order.analysis.problems.some(({ code }) => code === "DEADLINE_CONFLICT" || code === "PROMISE_RISK");
  const problems = order.analysis.problems.filter(({ code }) => !(promiseCard && code === "UPGRADE_COST"));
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
  const best = order.analysis.best;
  const switchTo = canSelect && !pending && best && best.code !== currentCode && (currentBlocked || !order.courier) ? best : undefined;
  const choose = async (code: string) => {
    if (!await act("PROPOSE_DECISION", code)) return;
    closeOptions();
    approve?.();
  };
  const canContinue = Boolean(pending || switchTo || !currentBlocked || !canSelect);
  return <section id="decision-brief" className="my-5 space-y-3">
    <section aria-labelledby="ai-risk-title" className="space-y-3">
      <h4 id="ai-risk-title" className="flex items-center gap-2 text-lg font-black"><ShieldAlert className="h-5 w-5 shrink-0 text-brand-600" /> AI Shipping Problems &amp; Risk Analysis</h4>
      {problems.length ? problems.map((issue, index) => <article className={`rounded-2xl border p-4 text-sm ${issue.severity === "ADVISORY" ? "border-slate-200 bg-white" : "border-orange-200 bg-orange-50/60"}`} key={`${issue.code}-${index}`}>
        <div className="flex flex-wrap items-center gap-2"><h5 className="font-black first-letter:uppercase">{issue.title}</h5><Badge tone={issue.severity === "REVIEW" ? "red" : "orange"}>{issue.severity === "REVIEW" ? "Requires verification" : issue.severity === "ADVISORY" ? "Documented risk" : "Verified conflict"}</Badge></div>
        <p className="mt-1">{issue.evidence}</p>
      </article>) : <p className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm">No shipping or contribution issue found in the documented evidence.</p>}
    </section>
    {visibleOptions.length > 0 && optionsOpen && <Overlay labelId="courier-options-title" title={<>Compare courier options <span className="ml-1 text-sm font-semibold text-slate-500">({visibleOptions.length})</span></>} close={closeOptions}>
      <div id="courier-options" tabIndex={-1} className="space-y-3"><CourierComparison mode="order" rows={visibleOptions.map((option) => {
        const alternative = option.business.financial;
        const change = alternative.contribution !== null && financial.contribution !== null && order.courier ? alternative.contribution - financial.contribution : null;
        const marginChange = alternative.margin !== null && financial.margin !== null && order.courier ? alternative.margin - financial.margin : null;
        const { quote } = option;
        return { ...option, courier: quote.courier, service: quote.service, minDays: quote.minDays, risks: [...new Set(option.risks)],
          order: {
            contribution: <>{moneyMYR(alternative.contribution)}{change !== null && <span className="block text-sm">{signed(change)} vs current</span>}</>,
            label: option.code === currentCode ? "Current service · comparison quote" : option.code === recommendedCode ? "Recommended" : undefined,
          },
          action: !pending && option.suitability === "VERIFIED" && option.code !== currentCode ? <Button variant="secondary" disabled={busy} onClick={() => choose(quote.code)}>Choose this service</Button> : undefined,
          details: <EvidenceFields fields={[
            ...quoteEvidence(quote),
            ["Promise", option.business.promise.evidence],
            ["Seller contribution target", alternative.contributionGap !== null ? `${signed(alternative.contributionGap)} vs target` : null],
            ["Seller margin target", alternative.marginGap !== null ? `${alternative.marginGap.toFixed(2)} percentage points vs target` : null],
            ["Margin change", marginChange === null ? null : `${marginChange > 0 ? "+" : ""}${marginChange.toFixed(2)} percentage points`],
          ]} />,
        };
      })} />
      </div>
    </Overlay>}
    {order.courier && <section className="rounded-xl border border-slate-200 bg-white p-3 text-sm">
      <h4 className="font-black">{canSelect ? "Current courier selection" : "Existing courier and saved quotation"}</h4>
      <p className="mt-1 font-semibold">{order.courier}{savedQuote && ` · ${savedQuote.service}`}</p>
      {savedQuote ? <p>{moneyMYR(Math.round(savedQuote.total * 100))} · {savedQuote.minDays}–{savedQuote.maxDays} days · {savedQuote.source} · {savedQuote.reference}</p>
        : <p>No structured quotation was saved for this courier.</p>}
      {!canSelect && <p className="mt-1 text-slate-600">{order.bookingState === "BOOKING_PENDING" ? "Booking confirmation pending. Review the recorded request before taking further action." : "The saved booking remains in effect."}</p>}
    </section>}
    <header className="pt-2 flex flex-wrap items-center justify-between gap-2">
      <h4 className="flex items-center gap-2 text-lg font-black"><ClipboardCheck className="h-5 w-5 shrink-0 text-brand-600" /> Decision summary</h4>
      <div className="flex gap-2">{order.financialReview && <Badge tone="red">Reapproval required</Badge>}{pending && <Badge tone="orange">Awaiting seller approval</Badge>}</div>
    </header>
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="rounded-2xl border border-slate-200 bg-white p-4"><div className="flex flex-wrap items-center"><p className="font-bold">Customer promise</p><ContextHelp term="promise" /></div><div className="my-2"><PromiseBadge status={promise.status} /></div><p className="text-sm">{promise.date || "Date unavailable"}{promise.type ? ` · ${commitmentLabels[promise.type]}` : ""}{promise.source ? ` · ${promise.source}` : ""}</p>
        <p className="mt-1 text-sm">Current ETA {promise.latest ? [promise.earliest, promise.latest].filter(Boolean).join(" to ") : lifecycle.expectedDelivery ? new Date(lifecycle.expectedDelivery).toLocaleString("en-MY", { timeZone: "Asia/Kuala_Lumpur" }) : "not verified"}</p><p className="mt-2 text-sm text-slate-700">{promise.evidence}</p>
        {info?.deliveryConditions && <p className="mt-1 text-sm">Conditions to verify: {info.deliveryConditions}</p>}
      </div>
      <div id="seller-profitability" tabIndex={-1} className="decision-anchor rounded-2xl border border-slate-200 bg-white p-4"><div className="flex flex-wrap items-center"><p data-tour="seller-impact" className="font-bold">Estimated contribution</p><ContextHelp term="contribution" /></div>
        {financial.completeness === "COMPLETE" ? <><p className="mt-1 text-2xl font-black">{moneyMYR(financial.contribution)}</p><p className="text-sm">Margin {margin(financial.margin)} · revenue {moneyMYR(financial.revenue)} · direct costs {moneyMYR(financial.recordedCosts)}</p></>
          : <><p className="mt-2 font-bold">Profitability Cannot Be Verified</p><p className="text-sm">{financial.completeness === "PARTIAL" ? "Partial evidence recorded. " : ""}{financial.missing.length > 0 && `Missing: ${financial.missing.join(", ")}.`}</p></>}
        {financial.problems.map((problem) => <p className="mt-1 text-sm text-red-800" key={problem}>{problem}</p>)}
        {financial.belowThreshold && <p className="mt-2 text-sm font-semibold text-red-800">Below your recorded contribution or margin threshold.</p>}
        {info?.minimumContribution != null && <p className="text-sm">Minimum contribution {moneyMYR(info.minimumContribution)}</p>}
        {info?.minimumMargin != null && <p className="text-sm">Minimum margin {margin(info.minimumMargin / 100)}</p>}
        {financial.contributionGap !== null && <p className="text-sm">Difference from contribution target {signed(financial.contributionGap)}</p>}
        {financial.marginGap !== null && <p className="text-sm">Difference from margin target {financial.marginGap.toFixed(2)} percentage points</p>}
      </div>
    </div>
    <p className="text-sm text-slate-700">{dispatchSoon || majorLoss ? `Priority evidence: ${[dispatchSoon && "dispatch is due soon", majorLoss && "recorded shortfall reaches the seller’s financial priority threshold"].filter(Boolean).join("; ")}.` : "Priority reflects documented promise and financial conflicts. Unknown cost data is flagged for verification."}</p>
    {previouslyApproved && <p className="rounded-xl border border-orange-200 bg-white p-3 text-sm">Previously approved shipping {moneyMYR(previouslyApproved.nextCost ?? null)} · current shipping {moneyMYR(financial.shipping)}{previouslyApproved.nextContribution != null && financial.contribution != null ? ` · contribution change ${signed(financial.contribution - previouslyApproved.nextContribution)}` : ""}.</p>}
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <p className="text-xs font-black uppercase tracking-wider text-slate-500">Recommended next step</p>
      <h4 id="seller-recommendation" tabIndex={-1} data-tour="seller-recommendation" className="decision-anchor mt-1 text-xl font-black">{recommendation.summary}</h4>
      {canSelect && recommendation.alternative && <p className="mt-2 text-sm">{recommendation.alternative}</p>}
      <PromiseProfitTradeoff order={order} />
      <div className="decision-cta mt-3 flex flex-wrap gap-2">
        {approve && canContinue && <Button data-tour="seller-actions" disabled={busy || locked} onClick={switchTo ? () => choose(switchTo.code) : approve}>
          {pending ? "Review pending approval" : switchTo ? `Use ${switchTo.quote.courier} · ${switchTo.quote.service} and continue` : order.courier ? "Keep current service and continue" : "Continue to approval"}
        </Button>}
        {correction && <Button variant={canContinue ? "secondary" : "primary"} disabled={busy} onClick={correction.action}>{correction.label}</Button>}
        {canSelect && <Button data-tour="seller-compare" disabled={busy || locked || comparing} loading={comparing} aria-busy={comparing} variant="secondary" onClick={async () => { setShowOptions(true); await compare(); }}>
          <Truck aria-hidden="true" className="h-4 w-4 shrink-0" />{comparing ? "Comparing couriers…" : visibleOptions.length ? `Compare ${visibleOptions.length} options` : order.courier ? "Compare alternatives" : "Compare couriers"}
        </Button>}
      </div>
      {comparing && <p role="status" className="mt-2 text-sm text-slate-600">Checking the latest saved quotations…</p>}
    </section>
    {Array.isArray(savedOptions) && <details className="rounded-2xl border border-slate-200 bg-white p-4"><summary className="cursor-pointer font-black">Saved courier comparison</summary><div className="mt-4"><SavedComparison options={savedOptions} /></div></details>}
    <details className="rounded-2xl border border-slate-200 bg-white p-4" open={featureId === "contribution" ? true : undefined}><summary className="cursor-pointer font-black">Financial details and source evidence</summary><div className="mt-3"><EvidenceFields fields={economicsFields} /></div></details>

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

function PromiseProfitTradeoff({ order }: { order: DecisionOrder }) {
  const { best, options, currentServiceCode, business } = order.analysis;
  const baseline = order.courier ? business : best?.business;
  const baselineCode = order.courier ? currentServiceCode : best?.code;
  const alternative = options.find((option) => option.suitability === "VERIFIED" && option.code !== baselineCode &&
    (option.business.promise.status !== baseline?.promise.status || option.business.promise.latest !== baseline?.promise.latest ||
      option.business.financial.contribution !== baseline?.financial.contribution));
  if (!baseline || !alternative) return null;

  const difference = alternative.business.financial.contribution !== null && baseline.financial.contribution !== null
    ? alternative.business.financial.contribution - baseline.financial.contribution : null;
  const baselineName = order.courier ? "Current service" : `${best?.quote.courier} · ${best?.quote.service}`;
  const optionLabel = alternative.code === best?.code ? "Recommended alternative" : "Verified alternative";
  const target = readBusiness(order.business)?.minimumContribution;
  const fits = (status: string) => status === "COMPATIBLE" ? "on time" : status === "CONFLICT" ? "late" : status === "AT_RISK" ? "may be late" : "unverified";
  return <div id="promise-tradeoff" tabIndex={-1} data-tour="seller-tradeoff" className="decision-anchor mt-3 grid gap-2 text-sm sm:grid-cols-2" aria-label="Customer Promise vs Profit Trade-off">
    <div className="rounded-lg bg-slate-50 p-2">
      <p className="font-bold">{baselineName}</p>
      <p>Arrives {baseline.promise.latest || "unverified"} ({fits(baseline.promise.status)}) · {moneyMYR(baseline.financial.contribution)} contribution</p>
    </div>
    <div className="rounded-lg bg-orange-50 p-2">
      <p className="font-bold">{optionLabel}: {alternative.quote.courier} · {alternative.quote.service}</p>
      <p>Arrives {alternative.business.promise.latest || `in ${alternative.quote.minDays}–${alternative.days} days`} ({fits(alternative.business.promise.status)}) · {moneyMYR(alternative.business.financial.contribution)} contribution{difference !== null && ` (${signed(difference)})`}</p>
      {target != null && alternative.business.financial.contributionGap != null && alternative.business.financial.contributionGap < 0 && <p className="text-red-800">Below the {moneyMYR(target)} minimum contribution.</p>}
    </div>
  </div>;
}

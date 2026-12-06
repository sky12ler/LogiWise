"use client";

import { useState } from "react";
import { Calculator, ClipboardCheck, ShieldCheck, Truck } from "lucide-react";
import { adjustmentFields, commitmentTypes, moneyFields, moneyMYR, promiseNeedsReview, readBusiness, type BusinessAssessment } from "@/lib/order-business";
import { quoteSchema, type ShippingQuote } from "@/lib/shipping-readiness";
import { z } from "zod";
import type { OrderAnalysis, OrderQuoteOption } from "@/lib/sme-orders";
import { orderRecommendation } from "@/lib/shipping-output";
import { CourierComparison, EvidenceFields } from "./shipping-output";
import { ContextHelp } from "./context-help";
import { CustomerCommunicationPanel } from "./customer-communication";
import { Badge, Button, focusSection } from "./ui";

export type QuoteOption = OrderQuoteOption;
export type SellerDecision = {
  id: string; state: string; kind: string; outcome: string | null; createdAt: string;
  evidence: { quote?: ShippingQuote; previousCost?: number | null; nextCost?: number; previousContribution?: number | null; nextContribution?: number | null; promise?: string; reviewedAt?: string; options?: unknown };
};
const label = (value: string) => value.toLowerCase().replaceAll("_", " ").replace(/^./, (char) => char.toUpperCase());
const amount = (value: number | null | undefined) => value == null ? "" : (value / 100).toFixed(2);
const margin = (value: number | null) => value === null ? "Unavailable" : `${value.toFixed(2)}%`;
const signed = (value: number) => `${value > 0 ? "+" : ""}${moneyMYR(value)}`;
const promiseLabels: Record<string, string> = { COMPATIBLE: "Estimate fits", AT_RISK: "Potential conflict", CONFLICT: "Confirmed conflict", UNVERIFIED: "Cannot verify" };
const commitmentLabels: Record<string, string> = { SELLER: "Seller promise", MARKETPLACE: "Marketplace commitment", REQUEST: "Customer request", LEGACY: "Existing delivery requirement" };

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
export function DecisionBrief({ order, busy, compare, comparing, savedQuote, canSelect, locked, act, onCommunicationChange, approve, correction, featureId, choosing = true }: {
  order: DecisionOrder; busy: boolean; compare: () => Promise<void>; comparing: boolean; savedQuote: ShippingQuote | null; canSelect: boolean; locked: boolean;
  act: (action: string, value?: string) => Promise<{ order: { communication: unknown; customerDraft: string | null } } | undefined>;
  onCommunicationChange?: () => Promise<unknown>;
  choosing?: boolean;
  featureId?: string;
  approve?: () => void;
  correction?: { label: string; action: () => void };
}) {
  const { business: { financial, promise, dispatchSoon, majorLoss }, options, check } = order.analysis;
  const info = readBusiness(order.business);
  const [revision, setRevision] = useState("");
  const pending = order.decisions.find((decision) => decision.state === "PENDING_APPROVAL");
  const previouslyApproved = order.financialReview ? order.decisions.find(({ evidence }) => evidence.reviewedAt)?.evidence : undefined;
  const currentBlocked = check.issues.length > 0 || promiseNeedsReview(promise) || financial.problems.length > 0;
  const recommendation = orderRecommendation(order.analysis, order.courier);
  const { lifecycle, resolution, priority: businessPriority, problems } = order.analysis;
  const issue = lifecycle.issues[0] || problems[0];
  const needsCommunication = Boolean(order.customerDraft || businessPriority.attention || lifecycle.issues.length || promiseNeedsReview(promise));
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
  const canProposeKeeping = canSelect && Boolean(order.courier) && !currentBlocked;
  return <section id="decision-brief" className="my-5 space-y-4 rounded-2xl border border-orange-200 bg-orange-50/70 p-4 sm:p-5">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="flex items-center gap-2 text-lg font-black"><ClipboardCheck className="h-5 w-5 shrink-0 text-brand-600" /> Shipping Decision Brief</h4>
      <div className="flex gap-2">{order.financialReview && <Badge tone="red">Reapproval required</Badge>}{pending && <Badge tone="orange">Awaiting seller approval</Badge>}</div>
    </header>
    <div className="decision-warning">
      <p className="font-bold first-letter:uppercase">{issue?.title || (businessPriority.attention ? resolution.problem : "No confirmed issue in the documented evidence")}</p>
      <p className="mt-1">{issue?.evidence || resolution.evidence}</p>
      {businessPriority.reasons[0] && businessPriority.reasons[0] !== issue?.evidence && <p className="mt-1">{businessPriority.reasons[0]}</p>}
    </div>
    <section className="rounded-xl border border-orange-200 bg-white p-3">
      <h4 id="seller-recommendation" tabIndex={-1} data-tour="seller-recommendation" className="decision-anchor font-black">Recommended decision</h4>
      <p className="mt-1 text-sm">{recommendation.summary}</p>
      {canSelect && recommendation.alternative && <p className="mt-2 text-sm">{recommendation.alternative}</p>}
      {businessPriority.next !== recommendation.summary && <p className="mt-2 text-sm"><b>Next:</b> {businessPriority.next}</p>}
      {canSelect && order.analysis.best?.risks.length ? <p className="mt-1 text-sm"><b>Constraints:</b> {order.analysis.best.risks.join(" ")}</p> : null}
      <div className="decision-cta mt-3 flex flex-wrap gap-2">
        {canSelect && <Button data-tour="seller-compare" disabled={busy || locked || comparing} loading={comparing} aria-busy={comparing} variant={order.courier ? "secondary" : "primary"} onClick={compare}>
          <Truck aria-hidden="true" className="h-4 w-4 shrink-0" />{comparing ? "Comparing couriers…" : order.courier ? "Compare Alternatives" : "Compare Couriers"}
        </Button>}
        {!choosing && correction && <Button variant={!order.courier && canSelect ? "secondary" : "primary"} disabled={busy} onClick={correction.action}>{correction.label}</Button>}
        {!choosing && approve && <Button data-tour="seller-actions" variant={correction || !order.courier && canSelect ? "secondary" : "primary"} disabled={busy} onClick={approve}>{pending ? "Review pending approval" : "Review approvals and actions"}</Button>}
      </div>
      {comparing && <p role="status" className="mt-2 text-sm">Checking quotations and updating the saved comparison…</p>}
    </section>
    {order.courier && <section className="rounded-xl border border-slate-200 bg-white p-3 text-sm">
      <h4 className="font-black">{canSelect ? "Current courier selection" : "Existing courier and saved quotation"}</h4>
      <p className="mt-1 font-semibold">{order.courier}{savedQuote && ` · ${savedQuote.service}`}</p>
      {savedQuote ? <p>{moneyMYR(Math.round(savedQuote.total * 100))} · {savedQuote.minDays}–{savedQuote.maxDays} days · {savedQuote.source} · {savedQuote.reference}</p>
        : <p>No structured quotation was saved for this courier.</p>}
      {!canSelect && <p className="mt-1 text-slate-600">{order.bookingState === "BOOKING_PENDING" ? "Booking confirmation pending. Review the recorded request before taking further action." : "The saved booking remains in effect."}</p>}
    </section>}
    {visibleOptions.length > 0 && <div id="courier-options" tabIndex={-1} className="decision-anchor space-y-3">
      <CourierComparison mode="order" rows={visibleOptions.map((option) => {
        const alternative = option.business.financial;
        const change = alternative.contribution !== null && financial.contribution !== null && order.courier ? alternative.contribution - financial.contribution : null;
        const marginChange = alternative.margin !== null && financial.margin !== null && order.courier ? alternative.margin - financial.margin : null;
        const { quote } = option;
        return { ...option, courier: quote.courier, service: quote.service, minDays: quote.minDays, risks: [...new Set(option.risks)],
          order: {
            contribution: <>{moneyMYR(alternative.contribution)}{change !== null && <span className="block text-sm">{signed(change)} vs current</span>}</>,
            label: option.code === currentCode ? "Current service · comparison quote" : option.code === recommendedCode ? "Recommended" : undefined,
          },
          action: choosing && option.suitability === "VERIFIED" && option.code !== currentCode ? <Button variant="secondary" disabled={busy} onClick={() => act("PROPOSE_DECISION", quote.code)}>Review and request approval</Button> : undefined,
          details: <EvidenceFields fields={[
            ...quoteEvidence(quote),
            ["Promise", option.business.promise.evidence],
            ["Seller contribution target", alternative.contributionGap !== null ? `${signed(alternative.contributionGap)} vs target` : null],
            ["Seller margin target", alternative.marginGap !== null ? `${alternative.marginGap.toFixed(2)} percentage points vs target` : null],
            ["Margin change", marginChange === null ? null : `${marginChange > 0 ? "+" : ""}${marginChange.toFixed(2)} percentage points`],
          ]} />,
        };
      })} />
      <PromiseProfitTradeoff order={order} />
    </div>}
    {Array.isArray(savedOptions) && <SavedComparison options={savedOptions} />}
    {canSelect && !visibleOptions.length && <p className="text-sm text-slate-700">
      {order.courier ? "Use Compare Alternatives to check other services while keeping the current selection." : "Use Compare Couriers to check which services match this order."}
    </p>}
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="rounded-xl bg-white p-3"><div className="flex flex-wrap items-center"><p className="font-bold">Customer promise</p><ContextHelp term="promise" /></div><div className="my-2"><PromiseBadge status={promise.status} /></div><p className="text-sm">{promise.date || "Date unavailable"}{promise.type ? ` · ${commitmentLabels[promise.type]}` : ""}{promise.source ? ` · ${promise.source}` : ""}</p>
        <p className="mt-1 text-sm">Current ETA {promise.latest ? [promise.earliest, promise.latest].filter(Boolean).join(" to ") : lifecycle.expectedDelivery ? new Date(lifecycle.expectedDelivery).toLocaleString("en-MY", { timeZone: "Asia/Kuala_Lumpur" }) : "not verified"}</p><p className="mt-2 text-sm text-slate-700">{promise.evidence}</p>
        {info?.deliveryConditions && <p className="mt-1 text-sm">Conditions to verify: {info.deliveryConditions}</p>}
      </div>
      <div id="seller-profitability" tabIndex={-1} className="decision-anchor rounded-xl bg-white p-3"><div className="flex flex-wrap items-center"><p data-tour="seller-impact" className="font-bold">Per-Order Profitability Analysis</p><ContextHelp term="contribution" /></div>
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
    {featureId === "contribution" || financial.belowThreshold ? <section className="rounded-xl border border-orange-200 bg-white p-3"><h4 className="mb-2 font-bold">Order economics and source evidence</h4><EvidenceFields fields={economicsFields} /></section> : <details className="rounded-xl border border-orange-200 bg-white p-3"><summary className="cursor-pointer font-bold">Order economics and source evidence</summary><div className="mt-3"><EvidenceFields fields={economicsFields} /></div></details>}

    {choosing && <div className="flex flex-wrap gap-2">
      {canProposeKeeping && <Button disabled={busy || locked} variant="secondary" onClick={() => act("PROPOSE_DECISION", "KEEP_SERVICE")}>Propose keeping current service</Button>}
      <Button disabled={busy} variant="secondary" onClick={() => act("RECALCULATE")}><Calculator className="h-4 w-4" /> Recalculate and revalidate</Button>
    </div>}
    <section className="rounded-xl border border-slate-200 bg-white p-3 text-sm">
      <h4 className="font-black">Corrective action sequence</h4>
      <ol className="mt-2 list-decimal space-y-1 pl-5">
        <li><b>Verify:</b> {resolution.evidence} {resolution.source}</li>
        <li><b>Decide:</b> {resolution.next} {resolution.viableOptions.length ? `Verified options: ${resolution.viableOptions.join(", ")}.` : ""}</li>
        <li><b>Approve:</b> {resolution.approval}</li>
        <li><b>Act:</b> {resolution.executor} {resolution.outcome}</li>
        <li><b>Follow up:</b> {resolution.followUp}</li>
      </ol>
      <p className="mt-2">{resolution.customerImpact} {resolution.financialImpact}</p>
    </section>
    {choosing && <section id="seller-actions" tabIndex={-1} className="decision-anchor rounded-xl border border-orange-200 bg-white p-3 space-y-2">
    <h4 data-tour="seller-actions" className="font-black">Approvals and actions</h4>
    {!pending && <div className="flex flex-wrap gap-2">
      {canSelect && !order.courier && recommendedCode && <Button disabled={busy} onClick={() => act("PROPOSE_DECISION", recommendedCode)}>Review recommended courier</Button>}
      {visibleOptions.some(({ code, suitability }) => code !== currentCode && suitability === "VERIFIED") && <Button variant="secondary" onClick={() => focusSection("courier-options")}>Choose alternative</Button>}
      <Button variant="secondary" onClick={() => focusSection("seller-operations")}>{canSelect ? "Dispatch and booking controls" : "Booking, tracking and follow-up"}</Button>
    </div>}
    {choosing && pending && <section className="rounded-xl border-2 border-brand-500 bg-white p-4" aria-label="Pending approval">
      <div className="flex justify-between gap-2"><h5 className="font-black">Seller approval</h5><Badge tone="orange">Pending approval</Badge></div>
      <p className="mt-2 text-sm">{pending.evidence.quote?.courier} · {pending.evidence.quote?.service} · proposed cost {moneyMYR(pending.evidence.nextCost ?? null)}.</p>
      <p className="text-sm">Expected contribution {moneyMYR(pending.evidence.nextContribution ?? null)}{pending.evidence.previousContribution != null && pending.evidence.nextContribution != null ? ` (${signed(pending.evidence.nextContribution - pending.evidence.previousContribution)} vs current)` : ""} · {promiseLabels[pending.evidence.promise || ""] || "Commitment unverified"}.</p>
      <p className="text-sm">This approves the local shipping decision. Booking requires a separate request.</p>
      <Button className="mt-3" disabled={busy} onClick={() => act("APPROVE_DECISION", pending.id)}><ShieldCheck className="h-4 w-4" />{pending.evidence.previousCost != null && (pending.evidence.nextCost ?? 0) > pending.evidence.previousCost ? "Approve increased shipping cost" : "Approve shipping decision"}</Button>
    </section>}
    </section>}
    {(choosing || needsCommunication) && <div id="customer-update" tabIndex={-1} className="decision-anchor space-y-2">
      <CustomerCommunicationPanel workspace="SME" id={order.id} busy={busy} initialDetails={order.communication}
        initialMessage={order.customerDraft || ""} subject={`Shipping update for ${order.orderNumber}`} onChanged={onCommunicationChange}
        generate={async (clarify) => {
          const saved = (await act("DRAFT_CUSTOMER", clarify ? "CLARIFICATION" : undefined))?.order;
          return saved?.customerDraft ? { details: saved.communication, message: saved.customerDraft } : undefined;
        }} />
      {choosing && (promiseNeedsReview(promise) || promise.type === "MARKETPLACE") && <div className="rounded-xl border bg-white p-3">
        <label className="block"><span className="label">Proposed commitment revision and reason</span><textarea className="field" value={revision} onChange={(event) => setRevision(event.target.value)} /></label>
        <Button className="mt-2" disabled={busy || !revision.trim()} variant="secondary" onClick={async () => { if (await act("REQUEST_COMMITMENT", revision)) setRevision(""); }}>Request authorised revision</Button>
      </div>}
    </div>}
    {order.decisions.length > 0 && <details className="rounded-xl border bg-white p-3"><summary className="cursor-pointer font-bold">Seller decision history</summary><ul className="divide-y">{order.decisions.map((decision) => <li className="py-2 text-sm" key={decision.id}><strong>{label(decision.kind)}</strong> · {label(decision.state)} · {new Date(decision.createdAt).toLocaleString("en-MY", { timeZone: "Asia/Kuala_Lumpur" })}<p>{decision.outcome || "Awaiting seller decision"}</p></li>)}</ul></details>}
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
  return <section id="promise-tradeoff" tabIndex={-1} className="decision-anchor space-y-2 rounded-xl border border-orange-200 bg-white p-3 text-sm" aria-label="Customer Promise vs Profit Trade-off">
    <h4 data-tour="seller-tradeoff" className="font-black">Customer Promise vs Profit Trade-off</h4>
    <p>Customer commitment {baseline.promise.date || "unverified"}</p>
    {target != null && <p>Minimum contribution {moneyMYR(target)}{alternative.business.financial.contributionGap != null && alternative.business.financial.contributionGap < 0 && " · alternative falls below target"}</p>}
    <div className="grid gap-2 sm:grid-cols-2">
      <div className="rounded-lg bg-slate-50 p-2">
        <p className="font-bold">{baselineName}</p>
        <PromiseBadge status={baseline.promise.status} />
        <p>Estimated delivery {baseline.promise.latest || "unverified"} · {moneyMYR(baseline.financial.contribution)} contribution</p>
      </div>
      <div className="rounded-lg bg-orange-50 p-2">
        <p className="font-bold">{optionLabel}: {alternative.quote.courier} · {alternative.quote.service}</p>
        <PromiseBadge status={alternative.business.promise.status} />
        <p>Estimated delivery {alternative.business.promise.latest || `${alternative.quote.minDays}–${alternative.days} transit days`} · {moneyMYR(alternative.business.financial.contribution)} contribution</p>
      </div>
    </div>
    <p>{difference === null ? "The contribution difference is unverified." : `${signed(difference)} estimated contribution compared with the first option.`} Changing service requires seller approval.</p>
  </section>;
}

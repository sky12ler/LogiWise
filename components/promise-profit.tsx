"use client";

import { useState } from "react";
import { Calculator, ClipboardCheck, ShieldCheck } from "lucide-react";
import { adjustmentFields, commitmentTypes, moneyFields, moneyMYR, promiseNeedsReview, readBusiness, type BusinessAssessment } from "@/lib/order-business";
import type { ShippingQuote } from "@/lib/shipping-readiness";
import type { OrderAnalysis, OrderQuoteOption } from "@/lib/sme-orders";
import { orderRecommendation } from "@/lib/shipping-output";
import { CourierComparison, EvidenceFields } from "./shipping-output";
import { CustomerCommunicationPanel } from "./customer-communication";
import { Badge, Button } from "./ui";

export type QuoteOption = OrderQuoteOption;
export type SellerDecision = {
  id: string; state: string; kind: string; outcome: string | null; createdAt: string;
  evidence: { quote?: ShippingQuote; previousCost?: number | null; nextCost?: number; previousContribution?: number | null; nextContribution?: number | null; promise?: string; reviewedAt?: string };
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
export function DecisionBrief({ order, busy, compare, canSelect, locked, act, onCommunicationChange, choosing = true }: {
  order: DecisionOrder; busy: boolean; compare: () => void; canSelect: boolean; locked: boolean;
  act: (action: string, value?: string) => Promise<unknown>;
  onCommunicationChange?: () => Promise<unknown>;
  choosing?: boolean;
}) {
  const { business: { financial, promise, priority, dispatchSoon, majorLoss }, options, check } = order.analysis;
  const info = readBusiness(order.business);
  const [revision, setRevision] = useState("");
  const pending = order.decisions.find((decision) => decision.state === "PENDING_APPROVAL");
  const previouslyApproved = order.financialReview ? order.decisions.find(({ evidence }) => evidence.reviewedAt)?.evidence : undefined;
  const currentBlocked = check.issues.length > 0 || promiseNeedsReview(promise) || financial.problems.length > 0;
  const recommendation = orderRecommendation(order.analysis, order.courier);
  return <section id="decision-brief" className="my-5 space-y-4 rounded-2xl border border-orange-200 bg-orange-50/70 p-4 sm:p-5">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="flex items-center gap-2 text-lg font-black"><ClipboardCheck className="h-5 w-5 text-brand-600" /> Shipping Promise &amp; Profit Decision Brief</h4>
      <div className="flex gap-2"><Badge tone={priority === "HIGH" ? "red" : priority === "MEDIUM" ? "orange" : "slate"}>{label(priority)} priority</Badge>{order.financialReview && <Badge tone="red">Reapproval required</Badge>}</div>
    </header>
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="rounded-xl bg-white p-3"><p className="font-bold">Customer promise</p><div className="my-2"><PromiseBadge status={promise.status} /></div><p className="text-sm">{promise.date || "Date unavailable"}{promise.type ? ` · ${commitmentLabels[promise.type]}` : ""}{promise.source ? ` · ${promise.source}` : ""}</p>
        {promise.latest && <p className="mt-1 text-sm">Documented ETA {promise.earliest} to {promise.latest}</p>}<p className="mt-2 text-sm text-slate-700">{promise.evidence}</p>
        {info?.deliveryConditions && <p className="mt-1 text-sm">Conditions to verify: {info.deliveryConditions}</p>}
      </div>
      <div className="rounded-xl bg-white p-3"><p className="font-bold">Per-Order Profitability Analysis</p>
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
    <details className="rounded-xl border border-orange-200 bg-white p-3"><summary className="cursor-pointer font-bold">Order economics and source evidence</summary><div className="mt-3"><EvidenceFields fields={[
      ["Recorded revenue", moneyMYR(financial.revenue)], ...moneyFields.map(([key, title]): [string, string] => [title, moneyMYR(info?.[key] ?? null)]),
      ...adjustmentFields.map(([key, title]): [string, string] => [title, moneyMYR(info?.[key] ?? null)]),
      ["Revenue basis", info?.revenueBasis === "NET_AFTER_ADJUSTMENTS" ? "Already net of discounts and refunds" : "Gross item revenue less applicable recorded deductions"],
      ["Verified shipping expenditure", moneyMYR(financial.shipping)], ["Total documented direct costs", moneyMYR(financial.recordedCosts)],
    ]} /></div></details>
    <section className="rounded-xl border border-orange-200 bg-white p-3">
      <h4 className="font-black">{order.courier ? "Recommended Corrective Decision" : "Best Shipping Decision / Courier Recommendation"}</h4>
      <p className="mt-1 text-sm">{recommendation.summary}</p>
      {recommendation.alternative && <p className="mt-2 text-sm">{recommendation.alternative}</p>}
      <p className="mt-2 text-sm"><b>Next step:</b> {recommendation.next}</p>
      {order.analysis.best?.risks.length ? <p className="mt-2 text-sm"><b>Watch out:</b> {order.analysis.best.risks.join(" ")}</p> : null}
      {choosing && !order.courier && canSelect && order.analysis.best && <Button className="mt-3" variant="secondary" disabled={busy} onClick={() => act("PROPOSE_DECISION", order.analysis.best?.code)}>Review recommended courier</Button>}
    </section>
    {options.some(({ suitability }) => suitability === "VERIFIED") && <section className="space-y-2">
      <h4 className="font-black">Shipping Promise vs Profit Decision Comparison</h4>
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-xl border bg-white p-3 text-sm"><p className="font-bold">Current arrangement</p><p>{order.courier || "Courier unselected"}</p>
          <p>Shipping {moneyMYR(financial.shipping)}</p><p>Contribution {moneyMYR(financial.contribution)} · {margin(financial.margin)}</p><PromiseBadge status={promise.status} /></div>
        {options.filter(({ suitability, code }) => suitability === "VERIFIED" && code !== order.analysis.currentServiceCode).slice(0, 2).map((option) => {
          const potential = option.business.financial;
          const difference = potential.contribution === null || financial.contribution === null ? null : potential.contribution - financial.contribution;
          return <div className="rounded-xl border bg-white p-3 text-sm" key={option.code}><p className="font-bold">{option.quote.courier} · {option.quote.service}</p>
            <p>Shipping {moneyMYR(option.cost)} · {option.quote.minDays}–{option.days} days</p><p>Contribution {moneyMYR(potential.contribution)} · {margin(potential.margin)}</p>
            {difference !== null && <p>{signed(difference)} contribution vs current</p>}
            {potential.contributionGap !== null && <p>{signed(potential.contributionGap)} vs target</p>}
            <p className="my-1"><PromiseBadge status={option.business.promise.status} /></p><p>Seller approval required before changing service.</p>
          </div>;
        })}
      </div>
    </section>}
    <div className="flex flex-wrap gap-2">
      {canSelect && <Button disabled={busy || locked} variant="secondary" onClick={compare}>Review financial trade-off</Button>}
      {choosing && <>
      <Button disabled={busy || locked || !order.courier || currentBlocked} variant="secondary" onClick={() => act("PROPOSE_DECISION", "KEEP_SERVICE")}>Propose keeping current service</Button>
      <Button disabled={busy} variant="secondary" onClick={() => act("RECALCULATE")}><Calculator className="h-4 w-4" /> Recalculate and revalidate</Button>
      </>}
    </div>
    {options.length > 0 && <CourierComparison rows={options.map((option) => {
      const alternative = option.business.financial;
      const change = alternative.contribution !== null && financial.contribution !== null ? alternative.contribution - financial.contribution : null;
      const marginChange = alternative.margin !== null && financial.margin !== null ? alternative.margin - financial.margin : null;
      const { quote } = option;
      return { ...option, courier: quote.courier, service: quote.service, minDays: quote.minDays, details: <>
        <EvidenceFields fields={[
          ["Base price", moneyMYR(Math.round(quote.base * 100))], ["Additional fees", moneyMYR(Math.round(quote.surcharge * 100))],
          ["Eligible parcel limits", `${quote.maxWeight} kg · ${quote.maxSide} cm per side · ${quote.categories.join(", ")}`],
          ["Coverage", quote.regions.join(" / ")], ["Source", `${quote.source} · ${quote.reference}`],
          ["Validity", new Date(quote.expiresAt).toLocaleString("en-MY", { timeZone: "Asia/Kuala_Lumpur" })], ["Promise", option.business.promise.evidence],
          ["Estimated contribution", moneyMYR(alternative.contribution)], ["Contribution change", change === null ? null : signed(change)],
          ["Margin change", marginChange === null ? null : `${marginChange > 0 ? "+" : ""}${marginChange.toFixed(2)} percentage points`],
        ]} />
        {choosing && option.suitability === "VERIFIED" && canSelect && <Button className="mt-2" variant="secondary" disabled={busy} onClick={() => act("PROPOSE_DECISION", quote.code)}>Review and request approval</Button>}
      </> };
    })} />}
    {choosing && <>
    {pending && <section className="rounded-xl border-2 border-brand-500 bg-white p-4" aria-label="Pending approval">
      <div className="flex justify-between gap-2"><h5 className="font-black">Seller approval</h5><Badge tone="orange">Pending approval</Badge></div>
      <p className="mt-2 text-sm">{pending.evidence.quote?.courier} · {pending.evidence.quote?.service} · proposed cost {moneyMYR(pending.evidence.nextCost ?? null)}.</p>
      <p className="text-sm">Expected contribution {moneyMYR(pending.evidence.nextContribution ?? null)}{pending.evidence.previousContribution != null && pending.evidence.nextContribution != null ? ` (${signed(pending.evidence.nextContribution - pending.evidence.previousContribution)} vs current)` : ""} · {promiseLabels[pending.evidence.promise || ""] || "Commitment unverified"}.</p>
      <p className="text-sm">This approves the local shipping decision. Booking requires a separate request.</p>
      <Button className="mt-3" disabled={busy} onClick={() => act("APPROVE_DECISION", pending.id)}><ShieldCheck className="h-4 w-4" />{pending.evidence.previousCost != null && (pending.evidence.nextCost ?? 0) > pending.evidence.previousCost ? "Approve increased shipping cost" : "Approve shipping decision"}</Button>
    </section>}
    <details className="rounded-xl border bg-white p-3"><summary className="cursor-pointer font-bold">Customer message and commitment request</summary>
      <div className="mt-3"><CustomerCommunicationPanel key={order.updatedAt} workspace="SME" id={order.id} busy={busy} initialDetails={order.communication}
        initialMessage={order.customerDraft || ""} subject={`Shipping update for ${order.orderNumber}`} onChanged={onCommunicationChange}
        generate={(clarify) => act("DRAFT_CUSTOMER", clarify ? "CLARIFICATION" : undefined)} /></div>
      <label className="mt-3 block"><span className="label">Proposed commitment revision and reason</span><textarea className="field" value={revision} onChange={(event) => setRevision(event.target.value)} /></label>
      <Button className="mt-2" disabled={busy || !revision.trim()} variant="secondary" onClick={async () => { if (await act("REQUEST_COMMITMENT", revision)) setRevision(""); }}>Request authorised revision</Button>
    </details>
    {order.decisions.length > 0 && <details className="rounded-xl border bg-white p-3"><summary className="cursor-pointer font-bold">Seller decision history</summary><ul className="divide-y">{order.decisions.map((decision) => <li className="py-2 text-sm" key={decision.id}><strong>{label(decision.kind)}</strong> · {label(decision.state)} · {new Date(decision.createdAt).toLocaleString("en-MY", { timeZone: "Asia/Kuala_Lumpur" })}<p>{decision.outcome || "Awaiting seller decision"}</p></li>)}</ul></details>}</>}
  </section>;
}

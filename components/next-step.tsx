"use client";

import { useState, type ReactNode } from "react";
import { CheckCircle2, Truck } from "lucide-react";
import { moneyMYR } from "@/lib/order-business";
import { quoteSchema } from "@/lib/shipping-readiness";
import type { OrderAnalysis } from "@/lib/sme-orders";
import type { QueueRow } from "@/lib/seller-queue";
import { latestSellerDecision, smeConditions, sellerDecisionDetail, type SellerChoice } from "@/lib/sme-conditions";
import { formatDate } from "@/lib/utils";
import { EvidenceFields } from "./shipping-output";
import { Badge, Button } from "./ui";

type Act = (action: string, value?: string, confirmed?: boolean) => Promise<{ order: StepOrder } | undefined>;
export type StepOrder = {
  id: string; orderNumber: string; courier: string | null; bookingState: string; held: boolean; quote: unknown;
  customerDraft: string | null; business: unknown; analysis: OrderAnalysis;
  requests: { reference: string }[];
  actions: { action: string; detail: string; createdAt: string }[];
  decisions: { id: string; state: string; kind: string; outcome: string | null; createdAt: string; evidence: { quote?: { code: string; courier: string; service: string } } }[];
};
type Plan = { code: string | null; name: string; price: number | null; arrives: string | null; status: string; contribution: number | null; change: number | null };

const headlines: Record<number, string> = {
  1: "Some order details are missing", 2: "Order details don't match between your sources", 3: "The shipping price has expired",
  4: "The shipping charges don't add up", 5: "No courier chosen yet", 6: "This courier can't take this parcel",
  7: "This order will arrive late", 8: "This order earns less than your target", 9: "Shipping costs more than your budget",
  10: "Some costs are missing, so profit is unknown", 11: "Ready to ship",
};
const problemHeadlines: Record<string, string> = {
  UNCONFIRMED_BOOKING: "Waiting for the courier to confirm your booking", PICKUP_DELAY: "The courier missed the pickup", PICKUP_WINDOW: "The courier missed the pickup",
  DELAY: "The courier reported a delay", DELIVERY_PROMISE: "The parcel is expected after the promised date", ETA_PASSED: "The expected delivery date has passed",
  STALE_SCAN: "No tracking update for over 2 days", FAILED_ATTEMPT: "A delivery attempt failed", REPEATED_FAILURE: "Delivery failed more than once",
  ADDRESS: "There is a problem with the address", DAMAGE: "The parcel was reported damaged", TRACE_REQUIRED: "The parcel can't be found",
  RETURNED: "The parcel is being returned to you", CHARGE_MISMATCH: "The courier charged more than quoted", CONFLICT: "Tracking shows conflicting updates",
  COURIER_CASE_OPEN: "Waiting for the courier's reply",
};
const askCourier: Record<string, string> = {
  "pickup-window": "Ask for a new pickup time", eta: "Ask for a new delivery date", redelivery: "Ask the courier to deliver again",
  "address-review": "Ask the courier to check the address", trace: "Ask the courier to find the parcel", "claims-review": "Ask for a damage inspection",
  "return-review": "Ask about the return", "charge-review": "Dispute the charge", "status-review": "Ask the courier to confirm the status",
};
const fits = (status: string) => status === "COMPATIBLE" ? "on time" : status === "CONFLICT" ? "late" : status === "AT_RISK" ? "may be late" : "date not confirmed";
const signed = (value: number) => `${value > 0 ? "+" : ""}${moneyMYR(value)}`;
const quickReasons = ["Customer agreed to wait", "Too expensive", "I'll handle it myself"];

export function NextStep({ order, row, busy, act, openEditor, openCompare, chosen, clearChosen, customerUpdate }: {
  order: StepOrder; row: QueueRow; busy: boolean; act: Act; openEditor: () => void; openCompare: () => void;
  chosen: string | null; clearChosen: () => void; customerUpdate: ReactNode;
}) {
  const [review, setReview] = useState<Plan | null>(null);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState("");
  const [working, setWorking] = useState(false);
  const { analysis } = order;
  const condition = row.condition;
  const spec = condition ? smeConditions[condition] : undefined;
  const seller = condition ? latestSellerDecision(order.actions, condition) : undefined;
  const declined = seller?.choice === "REJECT" ? seller : undefined;
  const pending = order.decisions.find(({ state }) => state === "PENDING_APPROVAL");
  const lifecycle = analysis.lifecycle;
  const booked = row.phase !== "BEFORE_BOOKING";
  const current = quoteSchema.safeParse(order.quote);
  const disabled = busy || working;

  const plan = (code: string | null): Plan | null => {
    const option = code ? analysis.options.find((entry) => entry.code === code) : undefined;
    if (option) {
      const contribution = option.business.financial.contribution;
      return { code: option.code, name: `${option.quote.courier} · ${option.quote.service}`, price: Math.round(option.quote.total * 100),
        arrives: option.business.promise.latest, status: option.business.promise.status, contribution,
        change: contribution !== null && analysis.business.financial.contribution !== null && order.courier ? contribution - analysis.business.financial.contribution : null };
    }
    if (code || !current.success) return null;
    return { code: null, name: `${current.data.courier} · ${current.data.service}`, price: Math.round(current.data.total * 100),
      arrives: analysis.business.promise.latest, status: analysis.business.promise.status, contribution: analysis.business.financial.contribution, change: null };
  };
  const best = analysis.best;
  const pendingCode = pending?.evidence.quote?.code;
  const recommended = chosen ? plan(chosen) : pendingCode ? plan(pendingCode)
    : best && best.code !== analysis.currentServiceCode ? plan(best.code)
      : condition === 11 || condition === 8 || condition === 9 ? plan(null) : null;

  const record = (choice: SellerChoice, why?: string) => condition ? act("SELLER_DECISION", sellerDecisionDetail(choice, condition, why)) : Promise.resolve(undefined);
  const guard = async (work: () => Promise<void>) => { setWorking(true); setProblem(""); try { await work(); } finally { setWorking(false); } };

  const book = (target: Plan) => guard(async () => {
    if (target.code && target.code !== analysis.currentServiceCode) {
      let decision = order.decisions.find(({ state, evidence }) => state === "PENDING_APPROVAL" && evidence.quote?.code === target.code)?.id;
      if (!decision) {
        const proposed = await act("PROPOSE_DECISION", target.code);
        if (!proposed) return;
        const saved = proposed.order.decisions.find(({ state, evidence }) => state === "PENDING_APPROVAL" && evidence.quote?.code === target.code);
        if (!saved) {
          setProblem(proposed.order.decisions[0]?.outcome || "This option no longer passes the checks. Compare the options again.");
          return;
        }
        decision = saved.id;
      }
      if (!await act("APPROVE_DECISION", decision, true)) return;
    } else if (pending) {
      if (!await act("APPROVE_DECISION", pending.id, true)) return;
    }
    if (condition === 9) await act("APPROVE_BUDGET_EXCEPTION", "Seller approved the verified shipping cost above the recorded budget.", true);
    const bookedResult = await act("BOOK", undefined, true);
    if (!bookedResult) return;
    if (bookedResult.order.requests.some(({ reference }) => reference.startsWith("DEMO-"))) await act("CONFIRM_BOOKING");
    setReview(null);
    clearChosen();
  });
  const decline = (choice: SellerChoice, why = "") => guard(async () => {
    if (choice === "HOLD" && !await act("HOLD", undefined, true)) return;
    await record(choice, why);
    setDeclining(false);
    setReason("");
  });
  const changeMind = () => guard(async () => {
    if (order.held) await act("RELEASE", undefined, true);
    await record("REPLAN", "Seller reopened the decision");
  });

  // ---------- Before booking ----------
  if (!booked) {
    const courierDecision = condition !== null && [5, 6, 7, 8, 9, 11].includes(condition);
    const fix = condition === 1 || condition === 2 || condition === 10 ? { label: "Fix order details", run: openEditor }
      : condition === 3 ? { label: "Get a new price", run: () => guard(async () => { await act("REFRESH_QUOTE"); }) }
        : condition === 4 ? { label: "Ask the courier to check the price", run: () => guard(async () => { await act("ESCALATE", "Charge discrepancy: check the quoted items against the accepted total.", true); }) }
          : undefined;
    const reasonText = condition === 7 && recommended ? `${recommended.name} arrives ${recommended.arrives ? `by ${recommended.arrives}` : "faster"}, ${fits(recommended.status)} for the customer.`
      : condition === 7 ? "None of the available couriers arrives on time. Compare the options or agree a new date with the customer." : row.impact + ".";
    return <section id="seller-recommendation" tabIndex={-1} data-tour="seller-recommendation" aria-labelledby="next-step-title" className="decision-anchor my-4 space-y-4 rounded-2xl border-2 border-brand-500 bg-surface p-4 shadow-sm sm:p-5">
      <Journey phase={0} />
      <div>
        <p className="text-xs font-black uppercase tracking-wider text-brand-600">Your next step</p>
        <h4 id="next-step-title" className="mt-1 text-xl font-black">{condition ? headlines[condition] : row.issue}</h4>
        <p className="mt-1 text-slate-700">{condition === 7 ? `Customer was promised ${analysis.business.promise.date || "a date that is not recorded"}, but ${order.courier || "the current courier"} arrives ${analysis.business.promise.latest ? `by ${analysis.business.promise.latest}` : "later"}.` : row.impact + "."}</p>
      </div>

      {order.held ? <div className="rounded-xl bg-slate-50 p-3 text-sm"><p><b>This order is on hold.</b> Nothing will be booked until you resume it.</p>
        <Button className="mt-2" disabled={disabled} onClick={changeMind}>Resume this order</Button></div>
      : declined ? <div className="space-y-2 rounded-xl bg-slate-50 p-3 text-sm">
        <p><b>You chose not to follow the recommendation</b>{declined.reason && ` — ${declined.reason}`}. This order stays on your attention list until the problem is solved.</p>
        {condition === 7 && <p>Let the customer know the new delivery date.</p>}
        <div className="flex flex-wrap gap-2">{condition === 7 && customerUpdate}<Button variant="secondary" disabled={disabled} onClick={changeMind}>Change my mind</Button></div>
      </div>
      : review ? <ConfirmPanel plan={review} busy={disabled} budget={condition === 9} confirm={() => book(review)} back={() => setReview(null)} />
      : <>
        {courierDecision && recommended && <div id="promise-tradeoff" tabIndex={-1} data-tour="seller-tradeoff" className="decision-anchor rounded-xl bg-orange-50 p-3">
          <p className="text-sm font-bold text-orange-900">{chosen ? "Your choice" : pendingCode ? "You picked" : "We recommend"}</p>
          <p className="text-lg font-black">{recommended.name}</p>
          <PlanFacts plan={recommended} />
          {condition === 7 && <p className="mt-1 text-sm">{reasonText}</p>}
        </div>}
        {fix && <p className="rounded-xl bg-orange-50 p-3 text-sm">{spec?.action}.</p>}
        <div className="flex flex-wrap gap-2">
          {courierDecision && recommended && <Button data-tour="seller-actions" disabled={disabled} onClick={() => setReview(recommended)}>Book {recommended.name}</Button>}
          {courierDecision && !recommended && <Button data-tour="seller-actions" disabled={disabled} onClick={openCompare}><Truck className="h-4 w-4" aria-hidden="true" />Compare couriers</Button>}
          {fix && <Button data-tour="seller-actions" disabled={disabled} onClick={fix.run}>{fix.label}</Button>}
          {courierDecision && recommended && <Button data-tour="seller-compare" variant="secondary" disabled={disabled} onClick={openCompare}>See other options</Button>}
          <Button variant="ghost" disabled={disabled} onClick={() => setDeclining(!declining)}>Other choices</Button>
        </div>
        {declining && <OtherChoices busy={disabled} reason={reason} setReason={setReason} keepLabel={condition === 7 ? `Keep ${order.courier || "current courier"} (arrives late)` : "Don't follow this advice"}
          keep={(why) => decline("REJECT", why)} hold={() => decline("HOLD", "Seller put the order on hold")} />}
      </>}
      {problem && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{problem}</p>}
      {spec && <WhyDetails spec={spec} />}
    </section>;
  }

  // ---------- During shipping / problem resolution ----------
  const issue = lifecycle.issues.find(({ code }) => code !== "COURIER_CASE_OPEN") ?? lifecycle.issues[0];
  const request = issue?.kind ? lifecycle.requests.find(({ kind }) => kind === issue.kind) : lifecycle.requests[0];
  const pickedUp = lifecycle.events.some(({ kind }) => ["PICKED_UP", "IN_TRANSIT", "DELIVERED"].includes(kind));
  const cancellable = ["BOOKING_PENDING", "BOOKED"].includes(order.bookingState) && !pickedUp && order.requests.length > 0;
  const delivered = lifecycle.status === "Delivered";
  const pendingBooking = order.bookingState === "BOOKING_PENDING";
  const demoBooking = order.requests.some(({ reference }) => reference.startsWith("DEMO-"));
  const canAsk = Boolean(issue?.kind && lifecycle.simulated && lifecycle.available.includes(issue.kind));
  const journey = pendingBooking ? 1 : delivered ? 4 : pickedUp ? 3 : 2;
  const cancel = () => guard(async () => { await act("CANCEL_BOOKING", undefined, true); });
  const refresh = () => guard(async () => { await act("REFRESH_TRACKING"); });
  const incident = issue && !pendingBooking;
  const steps = incident ? [
    { title: issue.kind ? askCourier[issue.kind] : "Check with the courier", done: request?.state === "CONFIRMED", body: !request
      ? canAsk ? <Button disabled={disabled} onClick={() => guard(async () => { await act("REQUEST_COURIER", issue.kind!, true); })}>{askCourier[issue.kind!]}</Button>
        : <p>Contact {order.courier || "the courier"} through its own support channel. This courier isn&apos;t connected to LogiWise for direct requests.</p>
      : request.state === "CONFIRMED" ? <p>The courier replied to request {request.reference}.</p>
        : <><p>Request {request.reference} sent. Waiting for the courier to reply.</p><Button className="mt-2" variant="secondary" disabled={disabled} onClick={() => guard(async () => { await act("CHECK_COURIER_REQUEST", request.reference); })}>Check for a reply</Button></> },
    { title: "Tell the customer", done: Boolean(order.customerDraft), body: <div>{customerUpdate}</div> },
    { title: "Confirm it's solved", done: delivered, body: <><p>{lifecycle.events[0] ? `Latest update: ${lifecycle.events[0].description}` : "No tracking update yet."}</p>
      {lifecycle.simulated && <Button className="mt-2" variant="secondary" disabled={disabled} onClick={refresh}>Refresh tracking</Button>}</> },
  ] : [];
  const active = steps.findIndex(({ done }) => !done);
  return <section id="seller-operations" tabIndex={-1} aria-labelledby="next-step-title" className={`decision-anchor my-4 space-y-4 rounded-2xl border-2 bg-surface p-4 shadow-sm sm:p-5 ${incident ? "border-brand-500" : "border-emerald-500"}`}>
    <Journey phase={journey} />
    <div>
      <p className={`text-xs font-black uppercase tracking-wider ${incident || pendingBooking ? "text-brand-600" : "text-emerald-700"}`}>{incident ? "Problem to solve" : pendingBooking ? "Your next step" : "Shipment status"}</p>
      <h4 id="next-step-title" className="mt-1 text-xl font-black">{issue ? problemHeadlines[issue.code] ?? issue.title : delivered ? "Delivered" : "On its way"}</h4>
      <p className="mt-1 text-slate-700">{[lifecycle.expectedDelivery && `Expected ${formatDate(lifecycle.expectedDelivery)}`, analysis.business.promise.date && `promised ${analysis.business.promise.date}`, lifecycle.trackingId && `tracking ${lifecycle.trackingId}`].filter(Boolean).join(" · ") || "Tracking details will appear once the courier confirms."}</p>
      {incident && <p className="mt-1 text-sm text-slate-600">{issue.impact}</p>}
    </div>
    {pendingBooking && <div className="flex flex-wrap gap-2">
      {demoBooking ? <Button disabled={disabled} onClick={() => guard(async () => { await act("CONFIRM_BOOKING"); })}>Check now</Button>
        : <p className="text-sm">Confirm the booking in the courier&apos;s system, then record its reference under Advanced options.</p>}
    </div>}
    {incident && <ol className="space-y-2">{steps.map((step, index) => <li key={step.title} className={`rounded-xl border p-3 ${index === active ? "border-brand-500" : "border-slate-200 bg-slate-50"}`}>
      <div className="flex items-center gap-2">{step.done ? <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-hidden="true" /> : <span className={`grid h-6 w-6 place-items-center rounded-full text-xs font-black ${index === active ? "bg-brand-600 text-white" : "bg-slate-200"}`}>{index + 1}</span>}
        <b>{step.title}</b>{step.done && <span className="sr-only">done</span>}</div>
      <div className="mt-2 pl-8 text-sm">{step.body}</div>
    </li>)}</ol>}
    {!incident && !pendingBooking && <div className="flex flex-wrap gap-2">
      {lifecycle.simulated && !delivered && <Button variant="secondary" disabled={disabled} onClick={refresh}>Refresh tracking</Button>}
      {customerUpdate}
    </div>}
    {cancellable && <div className="flex flex-wrap items-center gap-2 border-t pt-3 text-sm"><span className="text-slate-600">Booked the wrong courier? You can cancel until the parcel is picked up.</span>
      <Button variant="ghost" disabled={disabled} onClick={cancel}>Cancel booking</Button></div>}
    {problem && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{problem}</p>}
    {spec && <WhyDetails spec={spec} />}
    <details className="text-sm"><summary className="cursor-pointer font-bold">Booking details and tracking history</summary>
      <div className="mt-2"><EvidenceFields fields={[
        ["Booking", lifecycle.bookingReference], ["Tracking", lifecycle.trackingId], ["Confirmed price", moneyMYR(lifecycle.amountSen)],
        ["Expected delivery", lifecycle.expectedDelivery ? formatDate(lifecycle.expectedDelivery) : null], ["Pickup by", lifecycle.pickupBy ? formatDate(lifecycle.pickupBy) : null],
      ]} /></div>
      {lifecycle.events.length > 0 && <ol className="mt-2 divide-y">{lifecycle.events.map((event) => <li key={event.id} className="py-2"><b>{formatDate(event.occurredAt)}</b> · {event.description}</li>)}</ol>}
      {lifecycle.simulated && <a className="mt-2 inline-block font-bold underline" href={`/api/orders/${encodeURIComponent(order.id)}/label`}>Download demo shipping label</a>}
    </details>
  </section>;
}

function Journey({ phase }: { phase: number }) {
  const steps = ["Choose courier", "Booking sent", "Booked", "Picked up", "Delivered"];
  return <ol className="flex flex-wrap gap-1 text-xs font-bold" aria-label="Order progress">{steps.map((step, index) =>
    <li key={step} aria-current={index === phase ? "step" : undefined} className={`rounded-full px-3 py-1 ${index < phase ? "bg-emerald-50 text-emerald-800" : index === phase ? "bg-brand-500 text-white" : "bg-slate-100 text-slate-500"}`}>
      {index < phase ? "✓ " : ""}{step}</li>)}</ol>;
}

function PlanFacts({ plan }: { plan: Plan }) {
  return <dl className="mt-1 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
    <div><dt className="text-slate-600">Price</dt><dd className="font-bold">{moneyMYR(plan.price)}</dd></div>
    <div><dt className="text-slate-600">Arrives</dt><dd className="font-bold">{plan.arrives ? `by ${plan.arrives}` : "Not confirmed"} · {fits(plan.status)}</dd></div>
    <div><dt className="text-slate-600">Your profit</dt><dd className="font-bold">{moneyMYR(plan.contribution)}{plan.change !== null && plan.change !== 0 && <span className={plan.change < 0 ? "text-red-700" : "text-emerald-700"}> ({signed(plan.change)})</span>}</dd></div>
  </dl>;
}

function ConfirmPanel({ plan, busy, budget, confirm, back }: { plan: Plan; busy: boolean; budget: boolean; confirm: () => void; back: () => void }) {
  return <div className="space-y-3 rounded-xl border border-brand-500 bg-orange-50 p-4" role="group" aria-labelledby="confirm-title">
    <h5 id="confirm-title" className="font-black">Check and confirm</h5>
    <p className="text-lg font-black">{plan.name}</p>
    <PlanFacts plan={plan} />
    <p className="text-sm text-slate-700">{budget ? "This approves the cost above your budget and books the parcel. " : "This approves the choice and books the parcel with the courier (demo). "}You can cancel until the parcel is picked up.</p>
    <div className="flex flex-wrap gap-2"><Button disabled={busy} loading={busy} onClick={confirm}>Confirm and book</Button><Button variant="secondary" disabled={busy} onClick={back}>Back</Button></div>
  </div>;
}

function OtherChoices({ busy, reason, setReason, keepLabel, keep, hold }: {
  busy: boolean; reason: string; setReason: (value: string) => void; keepLabel: string; keep: (why: string) => void; hold: () => void;
}) {
  return <div className="space-y-3 rounded-xl border border-slate-200 p-3 text-sm">
    <div><p className="font-bold">{keepLabel}</p><p className="text-slate-600">Tell us why so the decision is on record. The order stays on your attention list.</p>
      <div className="mt-2 flex flex-wrap gap-2">{quickReasons.map((text) => <Button key={text} variant={reason === text ? "primary" : "secondary"} className="min-h-9 px-3 py-1" onClick={() => setReason(text)}>{text}</Button>)}</div>
      <input className="field mt-2" placeholder="Or write your own reason" value={quickReasons.includes(reason) ? "" : reason} maxLength={300} onChange={(event) => setReason(event.target.value)} />
      <Button className="mt-2" variant="secondary" disabled={busy || !reason.trim()} onClick={() => keep(reason)}>Save my decision</Button></div>
    <div className="border-t pt-3"><p className="font-bold">Not ready yet?</p><p className="text-slate-600">Put the order on hold. Nothing is booked until you resume it.</p>
      <Button className="mt-2" variant="secondary" disabled={busy} onClick={hold}>Put on hold</Button></div>
  </div>;
}

function WhyDetails({ spec }: { spec: (typeof smeConditions)[keyof typeof smeConditions] }) {
  return <details className="text-sm text-slate-700"><summary className="cursor-pointer font-bold text-navy-950">Why we recommend this</summary>
    <dl className="mt-2 grid gap-2 sm:grid-cols-3">
      <div><dt className="font-bold">What we checked</dt><dd>{spec.verify}</dd></div>
      <div><dt className="font-bold">Recommended action</dt><dd>{spec.action}</dd></div>
      <div><dt className="font-bold">Solved when</dt><dd>{spec.completes}</dd></div>
    </dl>
    <p className="mt-2 text-xs text-slate-500">Condition {spec.id} · {spec.category} <Badge>{spec.title}</Badge></p>
  </details>;
}

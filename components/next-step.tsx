"use client";

import { useState, type ReactNode } from "react";
import { CheckCircle2, Sparkles, Truck } from "lucide-react";
import { moneyMYR, readBusiness } from "@/lib/order-business";
import { quoteSchema } from "@/lib/shipping-readiness";
import type { OrderAnalysis } from "@/lib/sme-orders";
import type { QueueRow } from "@/lib/seller-queue";
import { askCourier, shippingCaseFor, shippingCases, type ShippingCaseId } from "@/lib/shipping-cases";
import { latestSellerDecision, smeConditions, sellerDecisionDetail, type SellerChoice } from "@/lib/sme-conditions";
import { formatDate, formatDay } from "@/lib/utils";
/** "1 day", "2 days": the noun in singular or plural to match the count. */
const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;
import { customerUpdateState } from "@/lib/customer-communication";
import { EvidenceFields } from "./shipping-output";
import { smeAuditEntries, type AuditEntry } from "@/lib/audit-trail";
import { OrderTimeline, StepRecord } from "./order-timeline";
import { Badge, Button } from "./ui";

type Act = (action: string, value?: string, confirmed?: boolean, fields?: Record<string, string>) => Promise<{ order: StepOrder } | undefined>;
export type StepOrder = {
  id: string; orderNumber: string; courier: string | null; bookingState: string; held: boolean; quote: unknown;
  customerDraft: string | null; business: unknown; analysis: OrderAnalysis; manuallyEscalated?: boolean; financialReview?: boolean;
  requests: { reference: string; status?: string; createdAt?: string }[];
  recipient?: string | null; destination?: string | null; postcode?: string | null; parcelCategory?: string | null; weightKg?: number | null;
  actions: { action: string; detail: string; createdAt: string; id?: string; actor?: string; outcome?: string; approved?: boolean }[];
  decisions: { id: string; state: string; kind: string; outcome: string | null; createdAt: string; evidence: { quote?: { code: string; courier: string; service: string }; override?: { reason: string } } }[];
};
type Plan = { code: string | null; name: string; price: number | null; arrives: string | null; status: string; contribution: number | null; change: number | null; risks: string[] };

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
  COURIER_CASE_OPEN: "Waiting for the courier's reply", DISPUTED: "Tracking says delivered, but the customer didn't get it",
};
const fits = (status: string) => status === "COMPATIBLE" ? "on time" : status === "CONFLICT" ? "late" : status === "AT_RISK" ? "may be late" : "date not confirmed";
const signed = (value: number) => `${value > 0 ? "+" : ""}${moneyMYR(value)}`;
const overrideReasons = ["Customer prefers this courier", "Cheaper for me", "Customer agreed to wait"];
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
  const [overrideReason, setOverrideReason] = useState("");
  const [seenChoice, setSeenChoice] = useState<string | null>(null);
  const { analysis } = order;
  // Suggest the earliest date the current courier can make when no courier arrives on time.
  const [newDate, setNewDate] = useState(analysis.business.promise.latest ?? "");
  const [now] = useState(() => Date.now());
  const [tomorrow] = useState(() => new Date(now + 86_400_000).toISOString().slice(0, 10));
  const condition = row.condition;
  const spec = condition ? smeConditions[condition] : undefined;
  const seller = condition ? latestSellerDecision(order.actions, condition) : undefined;
  const declined = seller?.choice === "REJECT" ? seller : undefined;
  const pending = order.decisions.find(({ state }) => state === "PENDING_APPROVAL");
  const lifecycle = analysis.lifecycle;
  const booked = row.phase !== "BEFORE_BOOKING";
  const current = quoteSchema.safeParse(order.quote);
  const disabled = busy || working;
  // Every recorded action and courier scan for this order (same records as Activity & History), newest first.
  const entries = smeAuditEntries([{ ...order, actions: order.actions.map((entry, index) => ({ ...entry, id: entry.id ?? `${entry.action}-${index}`, actor: entry.actor ?? "seller" })) }]);

  const plan = (code: string | null): Plan | null => {
    const option = code ? analysis.options.find((entry) => entry.code === code) : undefined;
    if (option) {
      const contribution = option.business.financial.contribution;
      return { code: option.code, name: `${option.quote.courier} · ${option.quote.service}`, price: Math.round(option.quote.total * 100),
        arrives: option.business.promise.latest, status: option.business.promise.status, contribution,
        change: contribution !== null && analysis.business.financial.contribution !== null && order.courier ? contribution - analysis.business.financial.contribution : null,
        risks: option.suitability === "VERIFIED" ? [] : [...new Set(option.risks)] };
    }
    if (code || !current.success) return null;
    return { code: null, name: `${current.data.courier} · ${current.data.service}`, price: Math.round(current.data.total * 100),
      arrives: analysis.business.promise.latest, status: analysis.business.promise.status, contribution: analysis.business.financial.contribution, change: null, risks: [] };
  };
  const best = analysis.best;
  const pendingCode = pending?.evidence.quote?.code;
  // The seller knowingly picked the current (late) courier: don't push the faster one again, go to agreeing a new date.
  const overridden = order.decisions.find(({ state, evidence }) => ["EXECUTING", "CONFIRMED"].includes(state) && evidence.quote?.code === analysis.currentServiceCode)?.evidence.override;
  const recommended = chosen ? plan(chosen) : pendingCode ? plan(pendingCode)
    : condition === 7 && overridden ? null
    : best && best.code !== analysis.currentServiceCode ? plan(best.code)
      : condition === 11 || condition === 8 || condition === 9 ? plan(null) : null;
  // Picking a courier that passes every check goes straight to "Check and confirm": choose, then book.
  if (chosen !== seenChoice) {
    setSeenChoice(chosen);
    const picked = chosen ? plan(chosen) : null;
    if (picked && !picked.risks.length && row.phase === "BEFORE_BOOKING") setReview(picked);
  }

  const record = (choice: SellerChoice, why?: string) => condition ? act("SELLER_DECISION", sellerDecisionDetail(choice, condition, why)) : Promise.resolve(undefined);
  const guard = async (work: () => Promise<void>) => { setWorking(true); setProblem(""); try { await work(); } finally { setWorking(false); } };

  // Fixing a problem and booking are separate steps: switching only changes the courier, nothing is booked.
  const changesCourier = (target: Plan | null) => Boolean(target && (target.code ? target.code !== analysis.currentServiceCode : pending));
  const applyChoice = async (target: Plan) => {
    if (target.code && target.code !== analysis.currentServiceCode) {
      let decision = order.decisions.find(({ state, evidence }) => state === "PENDING_APPROVAL" && evidence.quote?.code === target.code)?.id;
      if (!decision) {
        // A courier the checks flagged is still the seller's call: send their reason as an override.
        const proposed = await act("PROPOSE_DECISION", target.code, Boolean(target.risks.length), target.risks.length ? { override: overrideReason } : undefined);
        if (!proposed) return false;
        const saved = proposed.order.decisions.find(({ state, evidence }) => state === "PENDING_APPROVAL" && evidence.quote?.code === target.code);
        if (!saved) {
          setProblem(proposed.order.decisions[0]?.outcome || "This option no longer passes the checks. Compare the options again.");
          return false;
        }
        decision = saved.id;
      }
      return Boolean(await act("APPROVE_DECISION", decision, true));
    }
    if (pending) return Boolean(await act("APPROVE_DECISION", pending.id, true));
    // The promise or price changed after the courier was approved: re-approve the same courier before booking.
    if (order.financialReview) {
      const kept = await act("PROPOSE_DECISION", "KEEP_SERVICE");
      const saved = kept?.order.decisions.find(({ state }) => state === "PENDING_APPROVAL");
      if (!saved) {
        if (kept) setProblem(kept.order.decisions[0]?.outcome || "This courier no longer passes the checks. Compare the options again.");
        return false;
      }
      return Boolean(await act("APPROVE_DECISION", saved.id, true));
    }
    return true;
  };
  const switchTo = (target: Plan) => guard(async () => { if (await applyChoice(target)) clearChosen(); });
  const book = (target: Plan) => guard(async () => {
    if (!await applyChoice(target)) return;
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
    // Each problem follows the steps in its row of the 18-condition table: do the fix, it gets checked, then book.
    const since = seller?.createdAt ?? "";
    const did = (...names: string[]) => order.actions.some(({ action, createdAt }) => names.includes(action) && createdAt >= since);
    const switching = changesCourier(recommended);
    const currentPlan = plan(null);
    const reasonText = condition === 7 && recommended ? `${recommended.name} arrives ${recommended.arrives ? `by ${recommended.arrives}` : "faster"}, ${fits(recommended.status)} for the customer.`
      : condition === 7 ? "None of the available couriers arrives on time. Compare the options or agree a new date with the customer." : "";
    const refreshQuote = () => guard(async () => { await act("REFRESH_QUOTE"); });
    const marketplace = readBusiness(order.business)?.commitmentType === "MARKETPLACE";
    const saveDate = () => guard(async () => {
      if (marketplace) await act("REQUEST_COMMITMENT", `Customer agreed to a new delivery date of ${newDate}.`);
      else await act("REVISE_COMMITMENT", newDate, true);
    });
    const clearReview = () => guard(async () => { await act("CLEAR_REVIEW", "Seller confirmed the review is done."); });
    const underReview = condition === null && analysis.check.issues.some(({ code }) => code === "MANUAL_REVIEW");
    const askCharges = () => guard(async () => { await act("ESCALATE", "Charge discrepancy: check the quoted items against the accepted total.", true); });
    const acceptProfit = () => guard(async () => { await record("ACCEPT", "Seller accepted the lower profit"); });
    const approveExtra = () => guard(async () => { await act("APPROVE_BUDGET_EXCEPTION", "Seller approved the verified shipping cost above the recorded budget.", true); });
    const choiceBox = recommended && <div id="promise-tradeoff" tabIndex={-1} data-tour="seller-tradeoff" className="decision-anchor rounded-xl bg-orange-50 p-3">
      <p className="text-sm font-bold text-orange-900">{chosen ? "Your choice" : pendingCode ? "You picked" : "We recommend"}</p>
      <p className="text-lg font-black">{recommended.name}</p>
      <PlanFacts plan={recommended} />
      {reasonText && <p className="mt-1 text-sm">{reasonText}</p>}
      {switching && recommended.risks.length > 0 && <p className="mt-1 text-sm text-slate-700">This only changes the courier. Nothing is booked yet: you book it in the next step.</p>}
      {switching && recommended.risks.length > 0 && <div className="mt-2 space-y-2 rounded-lg border border-red-200 bg-surface p-2 text-sm">
        <p className="font-bold text-red-800">This courier fails a check. You can still choose it:</p>
        <ul className="list-disc pl-5">{recommended.risks.map((risk) => <li key={risk}>{risk}</li>)}</ul>
        <p className="text-slate-700">If it arrives late, you&apos;ll agree a new date with the customer before booking.</p>
        <div className="flex flex-wrap gap-2">{overrideReasons.map((text) => <Button key={text} variant={overrideReason === text ? "primary" : "secondary"} className="min-h-9 px-3 py-1" onClick={() => setOverrideReason(text)}>{text}</Button>)}</div>
        <input className="field" placeholder="Or write your own reason" maxLength={300} value={overrideReasons.includes(overrideReason) ? "" : overrideReason} onChange={(event) => setOverrideReason(event.target.value)} />
      </div>}
    </div>;
    const currentBox = currentPlan && <div className="rounded-xl bg-orange-50 p-3"><p className="text-sm font-bold text-orange-900">Current courier</p><p className="text-lg font-black">{currentPlan.name}</p><PlanFacts plan={currentPlan} /></div>;
    // A courier that passes every check is switched and booked in one go; a flagged one is switched first, then the date is sorted out.
    const risky = switching && Boolean(recommended?.risks.length);
    const primary = recommended ? risky
      ? <Button data-tour="seller-actions" disabled={disabled || !overrideReason.trim()} loading={working} onClick={() => switchTo(recommended)}>Switch anyway to {recommended.name}</Button>
      : <Button data-tour="seller-actions" disabled={disabled} onClick={() => setReview(recommended)}>Book {recommended.name}</Button>
      : <Button data-tour="seller-actions" disabled={disabled} onClick={openCompare}><Truck className="h-4 w-4" aria-hidden="true" />Compare couriers</Button>;
    const others = recommended && <Button data-tour="seller-compare" variant="secondary" disabled={disabled} onClick={openCompare}>See other options</Button>;
    const choose = <div className="space-y-2">{choiceBox}<div className="flex flex-wrap gap-2">{primary}{others}</div></div>;
    const doThis = (text: string, label: string, run: () => void) => <div className="space-y-2"><p>{text}</p>
      <Button data-tour="seller-actions" disabled={disabled} loading={working} onClick={run}>{label}</Button></div>;
    // Decide between a cheaper courier and keeping the current one with an exception (conditions 8 and 9).
    const tradeOff = (keepLabel: string, keep: () => void) => <div className="space-y-2">{switching ? choiceBox : currentBox}
      <div className="flex flex-wrap gap-2">{switching && primary}<Button data-tour={switching ? undefined : "seller-actions"} variant={switching ? "secondary" : "primary"} disabled={disabled} loading={working} onClick={keep}>{keepLabel}</Button>{others}</div></div>;
    const later = (title: string, hint: string): FlowStep => ({ title, hint });
    const bookLater = later("Book the courier", "Once the problem is fixed, you check the courier and price once and we book it.");
    const afterChoose = risky || !recommended ? bookLater : later("Courier confirms the booking", "In the demo this takes a few seconds.");
    const recheck = later("We check the order again", "This happens automatically when you save. The problem disappears once everything is correct.");
    const steps: FlowStep[] = underReview ? [{ title: "Finish the review", body: doThis("You sent this order for a review, so booking is paused. When the check is done, continue here.", "Review done: continue", clearReview) }, bookLater]
      : condition === 1 ? [{ title: "Fill in the missing details", body: doThis("Open the order, fill in the empty fields and save.", "Fix order details", openEditor) }, recheck, bookLater]
      : condition === 2 ? [{ title: "Keep the correct details", body: doThis("Your order sources show different values. Open the order, keep the right value and save.", row.next, openEditor) }, recheck, bookLater]
      : condition === 3 ? [{ title: "Get a new price", body: doThis("The courier price has expired. Ask for today's price.", "Get a new price", refreshQuote) },
        later("Check the new price", "We compare it with your budget and delivery date. The old price is kept only as history."), bookLater]
      : condition === 4 ? [{ title: "Ask the courier to check the charges", done: did("ESCALATE") || Boolean(order.manuallyEscalated), body: doThis("The listed charges don't add up to the total. Ask the courier to check them.", "Ask the courier to check", askCharges) },
        { title: "Get the corrected price", hint: "After the courier replies, get the updated price.", body: doThis("Once the courier has replied, get the corrected price.", "Get the corrected price", refreshQuote) }, bookLater]
      : condition === 5 ? [{ title: "Choose and book a courier", body: choose }, afterChoose]
      : condition === 6 ? [{ title: "Book a courier that can take it", body: choose }, afterChoose]
      : condition === 7 && !recommended ? [{ title: overridden ? "You chose a later courier: agree a new date with the customer" : "No courier arrives in time: agree a new date with the customer", body: <div className="space-y-3">
          <p>{overridden ? "You kept a courier that can't" : "None of the couriers can"} deliver by <b>{formatDay(analysis.business.promise.date) || "the promised date"}</b>{analysis.business.promise.latest && <>. With {order.courier || "the current courier"} it arrives by <b>{analysis.business.promise.latest}</b></>}. Ask the customer if a later date is OK.</p>
          <div className="flex flex-wrap gap-2">{customerUpdate}<Button variant="secondary" disabled={disabled} onClick={openCompare}><Truck className="h-4 w-4" aria-hidden="true" />See all couriers</Button></div>
          <div className="flex flex-wrap items-end gap-2 rounded-xl bg-orange-50 p-3">
            <label><span className="label">{marketplace ? "New date you want to request" : "New date the customer agreed to"}</span>
              <input type="date" className="field" min={tomorrow} value={newDate} onChange={(event) => setNewDate(event.target.value)} /></label>
            <Button data-tour="seller-actions" disabled={disabled || !newDate || newDate < tomorrow} loading={working} onClick={saveDate}>{marketplace ? "Request a date change" : "Save new date"}</Button>
          </div>
          {marketplace && <p className="text-slate-600">This date comes from the marketplace, so it can&apos;t be changed here. Your request is saved for review.</p>}
        </div> }, bookLater]
      : condition === 7 ? [{ title: risky ? "Switch to the courier you picked" : "Book a faster courier", body: choose }, afterChoose,
        later("Tell the customer if the date changes", "If the parcel will still be late, send the customer a short update.")]
      : condition === 8 ? [{ title: switching ? "Pick a cheaper courier, or accept the lower profit" : "Accept the lower profit?", done: seller?.choice === "ACCEPT", body: tradeOff("Accept the lower profit", acceptProfit) },
        { title: "Book the courier", hint: bookLater.hint, body: currentPlan ? <Button data-tour="seller-actions" disabled={disabled} onClick={() => setReview(currentPlan)}>Book {currentPlan.name}</Button> : choose }]
      : condition === 9 ? [{ title: switching ? "Pick a cheaper courier, or approve the extra cost" : "Approve the extra cost?", body: tradeOff("Approve the extra cost", approveExtra) }, bookLater]
      : condition === 10 ? [{ title: "Add the missing costs", body: doThis("Enter your product and other costs so we can work out your profit.", "Add costs", openEditor) },
        later("We work out your profit again", "Your profit is recalculated as soon as you save."), bookLater]
      : [{ title: switching ? "Confirm your courier" : "Check and book", body: choose },
        later("Courier confirms the booking", "In the demo this takes a few seconds."), later("Hand over the parcel", "Tracking appears here after pickup.")];
    return <section id="seller-recommendation" tabIndex={-1} data-tour="seller-recommendation" aria-labelledby="next-step-title" className="decision-anchor my-4 space-y-4 rounded-xl border-2 border-brand-500 bg-surface p-4 shadow-sm sm:p-5">
      <Journey phase={0} />
      <div>
        <p className="text-xs font-black uppercase tracking-wider text-brand-600">Your next step</p>
        <h4 id="next-step-title" className="mt-1 text-xl font-black">{condition ? headlines[condition] : row.issue}</h4>
        <p className="mt-1 text-slate-700">{condition === 7 ? `Customer was promised ${formatDay(analysis.business.promise.date) || "a date that is not recorded"}, but ${order.courier || "the current courier"} arrives ${analysis.business.promise.latest ? `by ${analysis.business.promise.latest}` : "later"}.` : row.impact + "."}</p>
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
        <OrderTimeline entries={entries} title="What's been done on this order" />
        <FlowSteps steps={steps} />
        <Button variant="ghost" disabled={disabled} onClick={() => setDeclining(!declining)}>Other choices</Button>
        {declining && <OtherChoices busy={disabled} reason={reason} setReason={setReason} keepLabel={condition === 7 ? `Keep ${order.courier || "current courier"} (arrives late)` : "Don't follow this advice"}
          keep={(why) => decline("REJECT", why)} hold={() => decline("HOLD", "Seller put the order on hold")} />}
      </>}
      {problem && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{problem}</p>}
      {condition && condition !== 11 && <AiIdeas key={`${order.id}-${condition}`} orderId={order.id} condition={condition} />}
      {spec && <WhyDetails spec={spec} />}
    </section>;
  }

  // ---------- During shipping: cases SME-D01 to D07 ----------
  const issue = lifecycle.issues.find(({ code }) => code !== "COURIER_CASE_OPEN") ?? lifecycle.issues[0];
  const caseId = shippingCaseFor(issue?.code);
  const shipCase = caseId ? shippingCases[caseId] : undefined;
  const kinds = issue?.kind ? [issue.kind, ...(issue.also ?? [])] : [];
  const sent = lifecycle.requests.filter(({ kind }) => kinds.includes(kind as never));
  const answered = sent.some(({ state }) => state === "CONFIRMED");
  const pickedUp = lifecycle.events.some(({ kind }) => ["PICKED_UP", "IN_TRANSIT", "DELIVERED"].includes(kind));
  const cancellable = ["BOOKING_PENDING", "BOOKED"].includes(order.bookingState) && !pickedUp && order.requests.length > 0;
  const delivered = lifecycle.status === "Delivered" || lifecycle.status === "Returned to you";
  const pendingBooking = order.bookingState === "BOOKING_PENDING";
  const demoBooking = order.requests.some(({ reference }) => reference.startsWith("DEMO-"));
  const journey = pendingBooking ? 1 : delivered || issue?.code === "DISPUTED" ? 4 : pickedUp ? 3 : 2;
  const cancel = () => guard(async () => { await act("CANCEL_BOOKING", undefined, true); });
  const refresh = () => guard(async () => { await act("REFRESH_TRACKING"); });
  const ask = (kind: string) => guard(async () => { await act("REQUEST_COURIER", kind, true); });
  const note = (text: string) => guard(async () => { await act("NOTE_EVIDENCE", text); });
  const escalate = (why: string) => guard(async () => { await act("ESCALATE", why, true); });
  const incident = issue && !pendingBooking;
  const noted = (prefix: string) => order.actions.some(({ action, detail }) => action === "NOTE_EVIDENCE" && detail.startsWith(prefix));
  const latest = lifecycle.events[0];
  // What was done for each step since the booking, oldest first, so a finished step still shows what happened.
  const bookedAt = order.actions.filter(({ action }) => action === "BOOK").map(({ createdAt }) => createdAt).sort().at(-1) ?? "";
  const logFor = (match: (entry: AuditEntry) => boolean) => entries.filter((entry) => entry.at >= bookedAt && match(entry)).reverse();
  const actionIs = (...names: string[]) => (entry: AuditEntry) => names.includes(entry.action ?? "");
  // The step finishes only when the seller clicks Done in the customer draft. Sending is shown but does not finish it.
  const { done: told, lastSent } = customerUpdateState(order.actions);
  const sentAt = lastSent && new Date(lastSent.createdAt).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  const noteStarts = (prefix: string) => (entry: AuditEntry) => entry.action === "NOTE_EVIDENCE" && entry.what.startsWith(prefix);
  const askButtons = kinds.filter((kind) => !sent.some((entry) => entry.kind === kind));
  const courierStep: FlowStep = { title: caseId === "SME-D07" ? "Ask the courier to investigate" : caseId === "SME-D06" ? "Ask for an inspection or claim" : issue?.kind ? askCourier[issue.kind] : "Check with the courier",
    done: answered, log: logFor(actionIs("REQUEST_COURIER", "CHECK_COURIER_REQUEST")), body: <div className="space-y-2">
      {sent.map((entry) => <div key={entry.reference} className="rounded-lg bg-slate-50 p-2">
        <p><b>{askCourier[entry.kind] ?? entry.kind}</b> · {entry.reference} · {entry.state === "CONFIRMED" ? "courier replied" : "waiting for the courier"}</p>
        {entry.state !== "CONFIRMED" && <Button className="mt-1 min-h-9 px-3 py-1" variant="secondary" disabled={disabled} onClick={() => guard(async () => { await act("CHECK_COURIER_REQUEST", entry.reference); })}>Check for a reply</Button>}
      </div>)}
      {lifecycle.simulated ? <div className="flex flex-wrap gap-2">
        {caseId === "SME-D04" && <Button variant={sent.length ? "secondary" : "primary"} disabled={disabled} onClick={refresh}>Refresh tracking</Button>}
        {askButtons.map((kind, index) => <Button key={kind} variant={index === 0 && !sent.length && caseId !== "SME-D04" ? "primary" : "secondary"} disabled={disabled} onClick={() => ask(kind)}>{askCourier[kind] ?? kind}</Button>)}
      </div> : <p>Contact {order.courier || "the courier"} through its own support channel. This courier isn&apos;t connected to LogiWise for direct requests.</p>}
    </div> };
  const extraSteps: FlowStep[] = caseId === "SME-D05" ? [{ title: "Confirm the customer will be available", done: noted("Recipient"), log: logFor(noteStarts("Recipient")), body: <div className="space-y-2">
      <p>Check with {order.recipient || "the customer"} before asking for another try, so the next attempt doesn&apos;t fail too.</p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={disabled} onClick={() => note("Recipient confirmed they will be home for the next delivery attempt.")}>Customer will be home</Button>
        <Button variant="secondary" disabled={disabled} onClick={() => note("Recipient prefers to collect the parcel from a pickup point.")}>Customer prefers a pickup point</Button>
      </div></div> }]
    : caseId === "SME-D06" ? [{ title: "Add photos of the damage", done: noted("Photo"), log: logFor(noteStarts("Photo")), body: <div className="space-y-2">
      <p>Take photos of the box and the item. The courier needs them for the inspection and any claim.</p>
      <label className="inline-block"><span className="sr-only">Choose damage photos</span>
        <input type="file" accept="image/*" multiple disabled={disabled} className="text-sm" onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          if (files.length) note(`Photo evidence added: ${files.map(({ name, size }) => `${name} (${Math.max(1, Math.round(size / 1024))} KB)`).join(", ")}.`);
          event.target.value = "";
        }} /></label>
      <p className="text-xs text-slate-500">Demo: only the file names are saved to the case record.</p></div> }]
    : [];
  const steps: FlowStep[] = incident ? [...extraSteps, courierStep,
    { title: caseId === "SME-D07" ? "Prepare a message for the customer" : "Tell the customer", done: told,
      log: logFor((entry) => ["DRAFT_CUSTOMER", "SAVE_DRAFT", "APPROVE_COMMUNICATION", "OPEN_COMMUNICATION", "SEND_GMAIL", "CUSTOMER_TOLD"].includes(entry.action ?? "")),
      body: <div className="space-y-2">
        <p className="text-slate-600">{lastSent ? <>{lastSent.action === "SEND_GMAIL" ? "Email sent" : "Opened in WhatsApp"} on {sentAt}. Open the draft and click <b>Done</b> when the customer has been told.</>
          : order.customerDraft ? "Draft not sent yet. Open it, send it, then click Done in the draft." : "Write the customer a short update, send it, then click Done in the draft."}</p>
        <div className="flex flex-wrap gap-2">{customerUpdate}</div>
      </div> },
    // The courier scans are already in "What's been done" and the latest one in "What we know", so this step lists none of them.
    { title: caseId === "SME-D07" ? "Record the verified result" : "Confirm it's solved", done: delivered, log: [], body: <div className="space-y-2">
      {!latest && <p>No tracking update yet.</p>}
      {answered ? <p className="text-slate-700">The courier replied. Refresh tracking to get the result.</p> : <p className="text-slate-600">Refresh after the courier replies.</p>}
      {lifecycle.simulated && <Button variant="secondary" disabled={disabled} onClick={refresh}>Refresh tracking</Button>}</div> },
  ] : [];
  return <section id="seller-operations" tabIndex={-1} aria-labelledby="next-step-title" className={`decision-anchor my-4 space-y-4 rounded-xl border-2 bg-surface p-4 shadow-sm sm:p-5 ${incident || pendingBooking ? "border-brand-500" : "border-emerald-500"}`}>
    <Journey phase={journey} />
    <div>
      <p className={`text-xs font-black uppercase tracking-wider ${incident || pendingBooking ? "text-brand-600" : "text-emerald-700"}`}>{incident ? "Problem to solve" : pendingBooking ? "Your next step" : "Shipment status"}{caseId && <span className="ml-2 font-bold normal-case tracking-normal text-slate-500">Case {caseId}</span>}</p>
      <h4 id="next-step-title" className="mt-1 text-xl font-black">{issue ? problemHeadlines[issue.code] ?? issue.title : delivered ? "Delivered" : "On its way"}</h4>
      {/* Each fact gets its own small label and a divider, so the line can be scanned. The impact sentence is left out:
          the AI analysis above and "What we know" below already say it. */}
      {((facts) => facts.length
        ? <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:flex sm:flex-wrap sm:gap-x-0">{facts.map(([term, value]) => <div key={term} className="min-w-0 last:col-span-2 sm:border-l sm:border-slate-200 sm:px-3 sm:first:border-l-0 sm:first:pl-0">
            <dt className="text-xs font-semibold text-slate-500">{term}</dt><dd className="font-semibold text-navy-950 [overflow-wrap:anywhere]">{value}</dd></div>)}</dl>
        : <p className="mt-1 text-slate-700">Tracking details will appear once the courier confirms.</p>)(([
        // Expected and promised dates are listed once, in "What we know" (case orders) or here (other booked orders).
        ...(caseId ? [] : [["Expected", lifecycle.expectedDelivery && formatDate(lifecycle.expectedDelivery)], ["Promised", formatDay(analysis.business.promise.date)]]),
        ["Tracking", lifecycle.trackingId],
      ] as [string, string | null | undefined][]).filter((fact): fact is [string, string] => Boolean(fact[1])))}
    </div>
    {caseId && <CaseEvidence caseId={caseId} order={order} lifecycle={lifecycle} promise={analysis.business.promise.date} now={now} />}
    {pendingBooking && <div className="space-y-2 text-sm">
      {demoBooking ? <div className="flex flex-wrap gap-2">
        <Button disabled={disabled} loading={working} onClick={() => guard(async () => { await act("CONFIRM_BOOKING"); })}>Refresh booking status</Button>
        {!order.manuallyEscalated && <Button variant="secondary" disabled={disabled} onClick={() => escalate("Booking still not confirmed by the courier: marked for manual review.")}>Mark for manual review</Button>}
      </div> : <p>Confirm the booking in the courier&apos;s system, then record its reference under Advanced options.</p>}
      <p className="text-slate-600">Contact courier: call or message {order.courier || "the courier"} with the request ID above. <b>Don&apos;t book again</b> while this one is unanswered, or you may pay twice.</p>
      {order.manuallyEscalated && <p className="rounded-xl bg-slate-50 p-3"><b>Marked for manual review.</b> Keep checking the status. Nothing new is booked.</p>}
    </div>}
    <OrderTimeline entries={entries} title="What's been done on this order" />
    {incident && <FlowSteps steps={steps} showAll />}
    {shipCase && <div className="text-sm"><p className="font-bold">What happens next</p>
      <ol className="mt-1 flex flex-wrap items-center gap-1 text-slate-700">{shipCase.next.map((text, index) => <li key={text} className="flex items-center gap-1">{index > 0 && <span aria-hidden="true">→</span>}<span className="rounded-full bg-slate-100 px-2 py-0.5">{text}</span></li>)}</ol></div>}
    {order.manuallyEscalated && !pendingBooking && <div className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 p-3 text-sm"><p><b>Sent for review.</b> The case is marked for follow-up.</p>
      <Button variant="secondary" className="min-h-9 px-3 py-1" disabled={disabled} onClick={() => guard(async () => { await act("CLEAR_REVIEW", "Seller confirmed the delivery review is done."); })}>Review done</Button></div>}
    {incident && (order.manuallyEscalated ? null
      : <div className="flex flex-wrap items-center gap-2 text-sm"><span className="text-slate-600">Courier not helping?</span>
        <Button variant="ghost" disabled={disabled} onClick={() => escalate(`Seller sent the delivery problem (${issue.code.toLowerCase().replaceAll("_", " ")}) for review.`)}>Send for review</Button></div>)}
    {!incident && !pendingBooking && <div className="flex flex-wrap gap-2">
      {lifecycle.simulated && !delivered && <Button variant="secondary" disabled={disabled} onClick={refresh}>Refresh tracking</Button>}
      {customerUpdate}
    </div>}
    {delivered && !issue && <NotReceived busy={disabled} report={(text) => guard(async () => { await act("REPORT_NOT_RECEIVED", text); })} />}
    {cancellable && <div className="flex flex-wrap items-center gap-2 border-t pt-3 text-sm"><span className="text-slate-600">Booked the wrong courier? You can cancel until the parcel is picked up.</span>
      <Button variant="ghost" disabled={disabled} onClick={cancel}>Cancel booking</Button></div>}
    {problem && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{problem}</p>}
    {(incident || pendingBooking) && condition && <AiIdeas key={`${order.id}-${condition}`} orderId={order.id} condition={condition} />}
    {spec && <WhyDetails spec={spec} />}
    <details className="text-sm"><summary className="cursor-pointer font-bold">Booking details</summary>
      <div className="mt-2"><EvidenceFields fields={[
        ["Booking", lifecycle.bookingReference], ["Tracking", lifecycle.trackingId], ["Confirmed price", moneyMYR(lifecycle.amountSen)],
        ["Expected delivery", lifecycle.expectedDelivery ? formatDate(lifecycle.expectedDelivery) : null], ["Pickup by", lifecycle.pickupBy ? formatDate(lifecycle.pickupBy) : null],
      ]} /></div>
      {lifecycle.simulated && <a className="mt-2 inline-block font-bold underline" href={`/api/orders/${encodeURIComponent(order.id)}/label`}>Download demo shipping label</a>}
    </details>
  </section>;
}

type Lifecycle = OrderAnalysis["lifecycle"];
const hoursAgo = (iso: string | null | undefined, now: number) => iso ? Math.max(0, Math.round((now - new Date(iso).getTime()) / 3_600_000)) : null;
const ago = (hours: number | null) => hours === null ? null : hours >= 48 ? `${Math.floor(hours / 24)} days ago` : `${hours} hours ago`;

/** "What we know" for each shipping case: the evidence the seller needs before acting. */
function CaseEvidence({ caseId, order, lifecycle, promise, now }: { caseId: ShippingCaseId; order: StepOrder; lifecycle: Lifecycle; promise: string | null; now: number }) {
  const latest = lifecycle.events[0];
  const scan = lifecycle.events.find(({ source }) => !source.startsWith("Customer"));
  const request = order.requests[0];
  const late = lifecycle.expectedDelivery && promise ? Math.ceil((new Date(lifecycle.expectedDelivery).getTime() - new Date(`${promise}T23:59:59+08:00`).getTime()) / 86_400_000) : null;
  const attempts = lifecycle.events.filter(({ kind }) => kind === "FAILED_ATTEMPT").length;
  const damage = lifecycle.events.find(({ kind }) => kind === "DAMAGE");
  const claimBy = damage ? formatDate(new Date(new Date(damage.occurredAt).getTime() + 7 * 86_400_000).toISOString()) : null;
  const deliveredEvent = lifecycle.events.find(({ kind }) => kind === "DELIVERED");
  const pod = lifecycle.requests.find(({ kind }) => kind === "pod-request");
  const has = (kind: string) => (lifecycle.available as string[]).includes(kind);
  const rows: [string, ReactNode][] = caseId === "SME-D01" ? [
    ["Request ID", request?.reference ?? "None"], ["Courier", order.courier ?? "Not set"], ["Sent at", request?.createdAt ? formatDate(request.createdAt) : "Unknown"],
    ["Booking reference", lifecycle.bookingReference && lifecycle.confirmedAt ? lifecycle.bookingReference : "Not issued yet"],
    ["Courier status", request?.status === "REQUIRES_REVIEW" ? "Last check got no answer: still unknown" : "No reply yet"],
  ] : caseId === "SME-D02" ? [
    ["Pickup was due", lifecycle.pickupBy ? formatDate(lifecycle.pickupBy) : "Not recorded"], ["Now", formatDate(new Date(now).toISOString())],
    ["Latest scan", latest ? latest.description : "No scan: parcel still with you"], ["Courier", order.courier ?? "Not set"],
    ["New pickup possible?", has("pickup-window") ? "Yes, you can request one" : "Ask the courier"], ["Drop-off at a branch?", has("drop-off") ? "Ask the courier" : "Not offered"],
    ["Delivery promise", late !== null && late > 0 ? <span className="text-red-700">At risk: expected {plural(late, "day")} after the promise</span> : "Still on time if collected today"],
  ] : caseId === "SME-D03" ? [
    ["Latest courier update", latest?.description ?? "None"], ["Last scan", scan ? `${formatDate(scan.occurredAt)} (${ago(hoursAgo(scan.occurredAt, now))})` : "None"],
    ["Expected delivery", lifecycle.expectedDelivery ? formatDate(lifecycle.expectedDelivery) : "Not confirmed"], ["Promised to customer", formatDay(promise) ?? "Not recorded"],
    ["Impact", late !== null && late > 0 ? <span className="text-red-700">About {plural(late, "day")} late for {order.recipient || "the customer"}</span> : "Delay reported, new date not confirmed"],
  ] : caseId === "SME-D04" ? [
    ["Last confirmed scan", scan ? `${scan.description} · ${formatDate(scan.occurredAt)}` : "None"], ["Time since update", ago(hoursAgo(scan?.occurredAt, now)) ?? "Unknown"],
    ["Courier", order.courier ?? "Not set"], ["Tracking ID", lifecycle.trackingId ?? "None"],
    ["Status", <span key="s" className="font-bold">Unverified. Not delivered, and not confirmed lost.</span>],
  ] : caseId === "SME-D05" ? [
    ["Why it failed", lifecycle.events.find(({ kind }) => kind === "FAILED_ATTEMPT")?.description ?? latest?.description ?? "Not given"],
    ["Attempts", `${attempts} of 2`], ["Courier policy (demo)", "2 delivery tries, then a pickup point or return to you"],
    ["Recipient", [order.recipient, order.destination, order.postcode].filter(Boolean).join(", ") || "Not recorded"],
    ["Tries left", attempts >= 2 ? <span className="text-red-700">None: choose a pickup point or a return</span> : `${2 - attempts}`],
    ["Recipient agreed?", order.actions.some(({ action, detail }) => action === "NOTE_EVIDENCE" && detail.startsWith("Recipient")) ? "Yes" : "Not yet"],
  ] : caseId === "SME-D06" ? [
    ["Reported damage", damage?.description ?? "Not described"], ["Item", [order.parcelCategory, order.weightKg && `${order.weightKg} kg`].filter(Boolean).join(" · ") || "Not recorded"],
    ["Tracking", lifecycle.trackingId ?? "None"], ["Photos", order.actions.filter(({ action, detail }) => action === "NOTE_EVIDENCE" && detail.startsWith("Photo")).length ? "Added" : <span className="text-red-700">None yet</span>],
    ["Claims policy (demo)", "Report within 7 days of the damage scan"], ["Claim deadline", claimBy ?? "Unknown"],
    ["Documents needed", "Photos of the box and item, order invoice"], ["Who decides compensation", "The courier. LogiWise never approves it automatically."],
  ] : [
    ["Courier says", deliveredEvent ? `Delivered · ${formatDate(deliveredEvent.occurredAt)}` : "No delivery scan"], ["Customer says", latest?.kind === "DISPUTED" ? latest.description.replace(/^Customer report: /, "") : "No report"],
    ["Proof of delivery", pod?.state === "CONFIRMED" ? "Courier replied: refresh tracking to see it" : pod ? "Requested, waiting" : <span className="text-red-700">Not checked yet</span>],
    ["Delivery address", [order.destination, order.postcode].filter(Boolean).join(", ") || "Not recorded"],
  ];
  return <div className="rounded-xl border-2 border-slate-300 p-3 text-sm">
    <p className="font-bold">What we know</p>
    {/* Each fact sits in its own tile, with a small label above the value, so one fact's text can't be read as part of the next. */}
    <dl className="mt-2 grid gap-2 sm:grid-cols-2">{rows.map(([term, value]) => <div key={term} className="min-w-0 rounded-lg bg-slate-50 px-3 py-2.5">
      <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{term}</dt><dd className="mt-1 break-words font-semibold leading-snug">{value}</dd></div>)}</dl>
  </div>;
}

/** D07 starts here: the courier says delivered, but the customer says otherwise. */
function NotReceived({ busy, report }: { busy: boolean; report: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("The customer says the parcel was not received.");
  return <div className="border-t pt-3 text-sm">
    {!open ? <Button variant="ghost" disabled={busy} onClick={() => setOpen(true)}>Customer says it didn&apos;t arrive?</Button>
      : <div className="space-y-2"><label className="block"><span className="label">What did the customer say?</span>
        <input className="field" maxLength={300} value={text} onChange={(event) => setText(event.target.value)} /></label>
        <div className="flex flex-wrap gap-2"><Button disabled={busy || !text.trim()} onClick={() => report(text.trim())}>Report and investigate</Button><Button variant="secondary" disabled={busy} onClick={() => setOpen(false)}>Cancel</Button></div></div>}
  </div>;
}

type FlowStep = { title: string; done?: boolean; body?: ReactNode; hint?: string; log?: AuditEntry[] };

/** Numbered steps. The current step shows its action; later steps say what will happen. showAll opens every unfinished step. */
function FlowSteps({ steps, showAll = false }: { steps: FlowStep[]; showAll?: boolean }) {
  const active = steps.findIndex(({ done }) => !done);
  return <ol className="space-y-2" aria-label="Steps to fix this">{steps.map((step, index) => {
    const current = index === active;
    const open = !step.done && step.body && (current || showAll);
    return <li key={step.title} aria-current={current ? "step" : undefined} className={`rounded-xl border-2 p-3 ${current ? "border-brand-500" : "border-slate-300 bg-slate-50"}`}>
      <div className="flex items-center gap-2">{step.done ? <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
        : <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-black ${current ? "bg-brand-600 text-white" : "bg-slate-200"}`}>{index + 1}</span>}
        <b className={!current && !step.done ? "text-slate-600" : undefined}>{step.title}</b>{step.done && <span className="sr-only">done</span>}</div>
      {step.log && <StepRecord entries={step.log} />}
      {open ? <div className="mt-2 pl-8 text-sm">{step.body}</div> : !step.done && step.hint ? <p className="mt-1 pl-8 text-sm text-slate-600">{step.hint}</p> : null}
    </li>;
  })}</ol>;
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
  return <div className="space-y-3 rounded-xl border-2 border-brand-500 bg-orange-50 p-4" role="group" aria-labelledby="confirm-title">
    <h5 id="confirm-title" className="font-black">Check and confirm</h5>
    <p className="text-lg font-black">{plan.name}</p>
    <PlanFacts plan={plan} />
    <p className="text-sm text-slate-700">{budget ? "This approves the cost above your budget and books the parcel. " : "This books the parcel with the courier (demo). "}You can cancel until the parcel is picked up.</p>
    <div className="flex flex-wrap gap-2"><Button disabled={busy} loading={busy} onClick={confirm}>Confirm and book</Button><Button variant="secondary" disabled={busy} onClick={back}>Back</Button></div>
  </div>;
}

function OtherChoices({ busy, reason, setReason, keepLabel, keep, hold }: {
  busy: boolean; reason: string; setReason: (value: string) => void; keepLabel: string; keep: (why: string) => void; hold: () => void;
}) {
  return <div className="space-y-3 rounded-xl border-2 border-slate-300 p-3 text-sm">
    <div><p className="font-bold">{keepLabel}</p><p className="text-slate-600">Tell us why so the decision is on record. The order stays on your attention list.</p>
      <div className="mt-2 flex flex-wrap gap-2">{quickReasons.map((text) => <Button key={text} variant={reason === text ? "primary" : "secondary"} className="min-h-9 px-3 py-1" onClick={() => setReason(text)}>{text}</Button>)}</div>
      <input className="field mt-2" placeholder="Or write your own reason" value={quickReasons.includes(reason) ? "" : reason} maxLength={300} onChange={(event) => setReason(event.target.value)} />
      <Button className="mt-2" variant="secondary" disabled={busy || !reason.trim()} onClick={() => keep(reason)}>Save my decision</Button></div>
    <div className="border-t pt-3"><p className="font-bold">Not ready yet?</p><p className="text-slate-600">Put the order on hold. Nothing is booked until you resume it.</p>
      <Button className="mt-2" variant="secondary" disabled={busy} onClick={hold}>Put on hold</Button></div>
  </div>;
}

/** Asks the shipping assistant (Claude on Amazon Bedrock when configured) for ideas to solve this problem. */
function AiIdeas({ orderId, condition }: { orderId: string; condition: number }) {
  const [state, setState] = useState<{ loading: boolean; answer?: string; live?: boolean; error?: string }>({ loading: false });
  const ask = async () => {
    setState({ loading: true });
    try {
      const response = await fetch("/api/assistant", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ context: "SME", question: "Give me ideas to solve this problem", selected: { orderId }, ideas: condition }) });
      const result = await response.json() as { answer?: string; liveAI?: boolean; error?: string };
      setState(result.answer ? { loading: false, answer: result.answer, live: result.liveAI } : { loading: false, error: result.error || "No ideas right now. Try again." });
    } catch {
      setState({ loading: false, error: "Couldn't reach the assistant. Try again." });
    }
  };
  // A small line like "Courier not helping?", not a big purple box: the AI analysis box at the top is the main AI entry.
  // The purple box appears only once there is an answer.
  return <div className="text-sm">
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-slate-600">Not sure what to do?</span>
      <Button variant="ghost" disabled={state.loading} loading={state.loading} onClick={ask}>
        {!state.loading && <Sparkles className="h-4 w-4 text-purple-700" aria-hidden="true" />}{state.answer ? "Ask AI again" : "Ask AI for ideas"}</Button>
    </div>
    {state.answer && <div className="mt-2 rounded-xl border border-purple-200 bg-purple-50 p-3" aria-live="polite">
      <p className="whitespace-pre-line text-slate-800">{state.answer}</p>
      <p className="mt-1 text-xs text-slate-500">{state.live ? "Suggested by AI from this order's details. Check before acting: nothing has been done yet." : "Built-in suggestions (live AI is off). Nothing has been done yet."}</p>
    </div>}
    {state.error && <p role="alert" className="mt-2 text-red-800">{state.error}</p>}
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

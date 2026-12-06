"use client";

import { useState, type ReactNode } from "react";
import { moneyMYR } from "@/lib/order-business";
import { courierRequestActions, type ShipmentLifecycle } from "@/lib/shipment-lifecycle";
import type { OrderAnalysis } from "@/lib/sme-orders";
import { formatDate } from "@/lib/utils";
import { Badge, Button } from "./ui";
import { EvidenceFields } from "./shipping-output";
import { compareBusinessPriority } from "@/lib/business-priority";

type TrackedOrder = { id: string; orderNumber: string; bookingState: string; courier: string | null; analysis: OrderAnalysis };

export function ShipmentBoard({ orders, open }: { orders: TrackedOrder[]; open: (id: string, stage: number) => void }) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("EXCEPTIONS");
  const shipments = orders.filter(({ bookingState }) => !["NOT_BOOKED", "COURIER_SELECTED"].includes(bookingState));
  const exceptions = shipments.filter(({ analysis }) => analysis.lifecycle.issues.length > 0);
  const waiting = shipments.filter(({ analysis: { lifecycle } }) => lifecycle.requests.some(({ state }) => state === "EXECUTION_PENDING"));
  const rows = (filter === "EXCEPTIONS" ? exceptions : filter === "WAITING" ? waiting : shipments).filter((order) => {
    const { trackingId, status } = order.analysis.lifecycle;
    return (["ALL", "EXCEPTIONS", "WAITING"].includes(filter) || status === filter)
      && `${order.orderNumber} ${trackingId || ""} ${order.courier || ""}`.toLowerCase().includes(search.trim().toLowerCase());
  }).sort((a, b) => compareBusinessPriority(a.analysis.priority, b.analysis.priority) || a.orderNumber.localeCompare(b.orderNumber));
  const metrics: [string, number, string][] = [
    ["Delivery exceptions", exceptions.length, "EXCEPTIONS"], ["Awaiting courier response", waiting.length, "WAITING"],
    ["In transit", shipments.filter(({ analysis }) => analysis.lifecycle.status === "In transit").length, "In transit"],
    ["All shipments", shipments.length, "ALL"],
  ];
  return <section id="shipments" tabIndex={-1} className="card min-w-0 scroll-mt-24 space-y-4 p-4 sm:p-5">
    <div><h3 className="text-xl font-black">Delivery exceptions</h3>
      <p className="text-sm text-slate-600">Booked shipments ranked by business impact: delivery promise, contribution at stake and courier evidence.</p></div>
    <div className="grid grid-cols-2 gap-2 xl:grid-cols-4">{metrics.map(([name, count, key]) => <button type="button" key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}
      className={`rounded-xl p-3 text-left text-sm ${filter === key ? "bg-brand-50 ring-2 ring-brand-500" : "bg-blue-50"}`}><p>{name}</p><strong className="text-xl">{count}</strong></button>)}</div>
    <input className="field max-w-sm" aria-label="Search shipment records" placeholder="Order, tracking, or courier" value={search} onChange={(event) => setSearch(event.target.value)} />
    {rows.length ? <ul className="divide-y border-y">{rows.map((order) => {
      const { lifecycle, priority } = order.analysis;
      const issue = lifecycle.issues[0];
      return <li key={order.id}><button type="button" className="decision-row" onClick={() => open(order.id, 3)}>
        <span className="flex flex-wrap items-center justify-between gap-2"><strong>{order.orderNumber}</strong>
          <span className="flex gap-1">{issue && <Badge tone={issue.severity === "HIGH" ? "red" : "orange"}>{issue.title}</Badge>}<Badge tone={priority.priority === "HIGH" ? "red" : priority.priority === "LOW" ? "green" : "orange"}>{priority.priority.replaceAll("_", " ")}</Badge></span></span>
        <span className="block text-sm text-slate-600">{order.courier || "Courier"} · {lifecycle.status}{lifecycle.trackingId ? ` · ${lifecycle.trackingId}` : ""}{lifecycle.lastUpdated ? ` · ${formatDate(lifecycle.lastUpdated)}` : ""}</span>
        {issue && <span className="block text-sm">{issue.evidence}</span>}
        <span className="block text-sm text-slate-700">Promise {priority.commitment || "unverified"} · {moneyMYR(priority.financialImpact)} contribution</span>
        {issue && <span className="block text-sm font-semibold text-orange-900">Next: {issue.kind ? courierRequestActions[issue.kind] : "Check the recorded booking status"}</span>}
      </button></li>;
    })}</ul> : <p className="text-sm text-slate-600">{filter === "EXCEPTIONS" ? "No delivery exceptions. Booked shipments are tracking normally." : "No shipments match this view."}</p>}
  </section>;
}

type StepState = { title: string; done: boolean; body: ReactNode };

export function ResolutionFlow({ id, lifecycle, commitment, contribution, busy, action, mockRequest, importTracking, customerUpdate, customerDone }: {
  id: string; lifecycle: ShipmentLifecycle; commitment: string | null; contribution: number | null; busy: boolean;
  action: (name: string, value?: string) => void; mockRequest: boolean; importTracking?: () => void; customerUpdate: ReactNode; customerDone: boolean;
}) {
  const issue = lifecycle.issues.find(({ code }) => code !== "COURIER_CASE_OPEN") ?? lifecycle.issues[0];
  const request = issue?.kind ? lifecycle.requests.find(({ kind }) => kind === issue.kind) : lifecycle.requests[0];
  const delivered = lifecycle.status === "Delivered";
  const pendingBooking = issue?.code === "UNCONFIRMED_BOOKING";
  const canRequest = Boolean(issue?.kind && lifecycle.simulated && lifecycle.available.includes(issue.kind));
  const steps: StepState[] = issue ? [
    { title: "Problem identified", done: true, body: <>
      <p><b>{issue.title}.</b> {issue.evidence}</p>
      <p className="mt-1">{issue.impact}</p>
      <p className="mt-1 text-slate-600">Business impact: customer promise {commitment || "unverified"} · {moneyMYR(contribution)} contribution on this order.</p>
    </> },
    pendingBooking ? { title: "Confirm the booking", done: lifecycle.simulated, body: mockRequest
      ? <><p>The booking request has no courier confirmation yet.</p><Button className="mt-2" disabled={busy} onClick={() => action("CONFIRM_BOOKING")}>Check booking confirmation</Button></>
      : <p>Record the courier&apos;s confirmation reference under More actions.</p> }
      : { title: "Approve courier action", done: Boolean(request), body: request
        ? <p>{issue.kind ? courierRequestActions[issue.kind] : "Courier request"} sent · {request.reference}</p>
        : canRequest ? <><p>Recommended: {courierRequestActions[issue.kind!]}. You approve before LogiWise sends it.</p>
          <Button className="mt-2" disabled={busy} onClick={() => action("REQUEST_COURIER", issue.kind!)}>{courierRequestActions[issue.kind!]}</Button></>
          : <p>{issue.kind ? `${courierRequestActions[issue.kind]} through the courier's own channel.` : "Check the recorded status with the courier."} This courier is not connected for direct requests.</p> },
    ...pendingBooking ? [] : [{ title: "Courier response", done: request?.state === "CONFIRMED", body: !request ? <p className="text-slate-600">Waiting for the courier action above.</p>
      : request.state === "CONFIRMED" ? <p>Courier acknowledged {request.reference}. Resolution is confirmed by the next tracking evidence.</p>
        : <><p>Awaiting the courier&apos;s response to {request.reference}.</p><Button className="mt-2" variant="secondary" disabled={busy} onClick={() => action("CHECK_COURIER_REQUEST", request.reference)}>Check courier response</Button></> }],
    { title: "Update the customer", done: customerDone, body: <><p>Tell the customer what happened and the next verified date.</p><div className="mt-2">{customerUpdate}</div></> },
    { title: "Verify the outcome", done: delivered, body: <>
      <p>{lifecycle.events[0] ? `Latest: ${formatDate(lifecycle.events[0].occurredAt)} · ${lifecycle.events[0].description}` : "No carrier tracking event recorded yet."}</p>
      {lifecycle.simulated && <Button className="mt-2" variant="secondary" disabled={busy} onClick={() => action("REFRESH_TRACKING")}>Refresh tracking</Button>}
    </> },
  ] : [];
  const active = steps.findIndex(({ done }) => !done);
  return <section id="seller-operations" tabIndex={-1} className="decision-anchor my-4 space-y-3" aria-labelledby="resolution-title">
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 id="resolution-title" className="text-lg font-black">{issue ? "Delivery problem resolution" : "Shipment on track"}</h4><Badge tone={issue ? "orange" : "green"}>{lifecycle.status}</Badge>
      </div>
      <p className="mt-1 text-sm text-slate-700">{[lifecycle.bookingReference && `Booking ${lifecycle.bookingReference}`, lifecycle.trackingId && `Tracking ${lifecycle.trackingId}`,
        lifecycle.expectedDelivery && `Expected ${formatDate(lifecycle.expectedDelivery)}`, `Promise ${commitment || "unverified"}`].filter(Boolean).join(" · ")}</p>
      {!issue && <>
        <p className="mt-2 text-sm">{lifecycle.events[0] ? `Latest: ${formatDate(lifecycle.events[0].occurredAt)} · ${lifecycle.events[0].description}` : "No carrier tracking event recorded yet."}</p>
        {lifecycle.simulated && !delivered && <Button className="mt-2" variant="secondary" disabled={busy} onClick={() => action("REFRESH_TRACKING")}>Refresh tracking</Button>}
      </>}
    </div>
    {issue && <ol className="space-y-2">{steps.map((step, index) => <li key={step.title} className={`rounded-xl border p-4 ${index === active ? "border-brand-500 bg-white shadow-sm" : "border-slate-200 bg-slate-50"}`}>
      <div className="flex items-center gap-3">
        <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-sm font-black ${step.done ? "bg-emerald-600 text-white" : index === active ? "bg-brand-600 text-white" : "bg-slate-200 text-slate-600"}`}>{step.done ? "✓" : index + 1}</span>
        <h5 className="font-black">{step.title}</h5>
      </div>
      <div className="mt-2 pl-10 text-sm">{step.body}</div>
    </li>)}</ol>}
    {lifecycle.issues.length > 1 && <p className="text-sm text-slate-600">Also detected: {lifecycle.issues.filter((entry) => entry !== issue).map(({ title }) => title).join(" · ")}</p>}
    <details className="rounded-xl border border-slate-200 bg-white p-4 text-sm"><summary className="cursor-pointer font-bold">Booking details and tracking history</summary>
      <div className="mt-3"><EvidenceFields fields={[
        ["Booking", lifecycle.bookingReference], ["Tracking", lifecycle.trackingId],
        ["Confirmed price", moneyMYR(lifecycle.amountSen)], ["Expected delivery", lifecycle.expectedDelivery ? formatDate(lifecycle.expectedDelivery) : null],
        ["Pickup commitment", lifecycle.pickupBy ? formatDate(lifecycle.pickupBy) : null], ["Customer commitment", commitment],
      ]} /></div>
      {lifecycle.events.length > 0 && <ol className="mt-2 divide-y">{lifecycle.events.map((event) => <li key={event.id} className="py-2"><b>{formatDate(event.occurredAt)}</b> · {event.description} <span className="text-slate-600">· {event.source}</span></li>)}</ol>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {lifecycle.simulated && <><Badge tone="orange">Synthetic courier evidence</Badge><a className="font-bold underline" href={`/api/orders/${encodeURIComponent(id)}/label`}>Download demo shipping label</a></>}
        {importTracking && <Button variant="ghost" disabled={busy} onClick={importTracking}>Import synthetic tracking event</Button>}
      </div>
    </details>
  </section>;
}

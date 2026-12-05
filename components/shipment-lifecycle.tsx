"use client";

import { useState } from "react";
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
  const [filter, setFilter] = useState("ALL");
  const [sort, setSort] = useState("PRIORITY");
  const [reviewList, setReviewList] = useState<string[]>([]);
  const [priorityFilter, setPriorityFilter] = useState("");
  const shipments = orders.filter(({ bookingState }) => !["NOT_BOOKED", "COURIER_SELECTED"].includes(bookingState));
  const attention = orders.filter(({ analysis }) => analysis.priority.attention);
  const priorityRanks = new Map([...attention].sort((a, b) => compareBusinessPriority(a.analysis.priority, b.analysis.priority)
    || a.orderNumber.localeCompare(b.orderNumber)).map(({ id }, index) => [id, index + 1]));
  const rows = (filter === "ATTENTION" ? attention : shipments).filter((order) => {
    const { trackingId, status } = order.analysis.lifecycle;
    return (filter === "ALL" || filter === "ATTENTION" || status === filter)
      && (filter !== "ATTENTION" || !priorityFilter || order.analysis.priority.priority === priorityFilter)
      && `${order.orderNumber} ${trackingId || ""} ${order.courier || ""} ${order.analysis.sourceVerification.provenance[0]?.source || ""}`.toLowerCase().includes(search.trim().toLowerCase());
  }).sort((a, b) => {
    return (sort === "PRIORITY" ? compareBusinessPriority(a.analysis.priority, b.analysis.priority) || a.orderNumber.localeCompare(b.orderNumber) : 0)
      || (b.analysis.lifecycle.lastUpdated || b.analysis.analysedAt).localeCompare(a.analysis.lifecycle.lastUpdated || a.analysis.analysedAt);
  });
  const metrics = [["Total shipments", shipments.length], ...["Awaiting pickup", "In transit", "Delivered"].map((status) => [status, shipments.filter(({ analysis }) => analysis.lifecycle.status === status).length]),
    ["Orders needing attention", attention.length], ["Pending courier responses", orders.filter(({ analysis: { lifecycle } }) =>
      lifecycle.status === "Pending courier confirmation" || lifecycle.requests.some(({ state }) => state === "EXECUTION_PENDING")).length]];
  return <section id="shipments" tabIndex={-1} className="card min-w-0 scroll-mt-24 space-y-4 p-4 sm:p-5">
    <h3 className="text-xl font-black">{filter === "ATTENTION" ? "Orders Needing Attention — Business Priority Queue" : "My Shipments"}</h3>
    {filter !== "ATTENTION" && <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">{metrics.map(([name, count]) => <div key={name} className="rounded-xl bg-blue-50 p-3 text-sm"><p>{name}</p><strong className="text-xl">{count}</strong></div>)}</div>}
    <div className="flex flex-wrap gap-2">
      <input className="field w-auto max-w-full" aria-label="Search shipment records" placeholder="Order, tracking, or courier" value={search} onChange={(event) => setSearch(event.target.value)} />
      <select className="field w-auto" aria-label="Shipment attention filter" value={filter} onChange={(event) => setFilter(event.target.value)}>
        <option value="ALL">All shipments</option><option value="ATTENTION">Needs attention</option>
        {["Awaiting pickup", "In transit", "Delivered", "Pending courier confirmation"].map((status) => <option key={status}>{status}</option>)}
      </select>
      {filter === "ATTENTION" && <select className="field w-auto" aria-label="Filter by business priority" value={priorityFilter} onChange={(event) => setPriorityFilter(event.target.value)}>
        <option value="">All priorities</option>{["HIGH", "MEDIUM", "LOW", "REQUIRES_REVIEW"].map((priority) => <option key={priority} value={priority}>{priority.replaceAll("_", " ")}</option>)}</select>}
      <select className="field w-auto" aria-label="Sort shipment records" value={sort} onChange={(event) => setSort(event.target.value)}><option value="PRIORITY">Priority</option><option value="UPDATED">Last updated</option></select>
      {reviewList.length > 0 && <Button variant="secondary" onClick={() => {
        const next = reviewList[0]; setReviewList((current) => current.slice(1)); open(next, 2);
      }}>Review next selected ({reviewList.length})</Button>}
    </div>
    {rows.length ? <ul className="divide-y border-y">{rows.map((order) => {
      const lifecycle = order.analysis.lifecycle;
      const issue = lifecycle.issues[0];
      const readiness = order.analysis.problems[0];
      const business = order.analysis.priority;
      return <li key={order.id} className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm">
        <div className="min-w-0 flex-1 basis-56"><div className="flex items-center gap-2">
          {filter === "ATTENTION" && <input type="checkbox" aria-label={`Select ${order.orderNumber} for review`} checked={reviewList.includes(order.id)} onChange={(event) => {
            const checked = event.target.checked;
            setReviewList((current) => checked ? [...current, order.id] : current.filter((id) => id !== order.id));
          }} />}
          <button className="font-bold text-brand-600 underline" onClick={() => open(order.id, 2)}>{filter === "ATTENTION" ? `#${priorityRanks.get(order.id)} · ` : ""}{order.orderNumber}</button></div>
          <p className="mt-1 break-words">{lifecycle.status}{lifecycle.trackingId ? ` · ${lifecycle.trackingId}` : ""}{lifecycle.lastUpdated ? ` · ${formatDate(lifecycle.lastUpdated)}` : ""}</p>
          {filter === "ATTENTION" && <><p className="mt-1">{order.analysis.sourceVerification.provenance[0]?.source} · {order.courier || "Courier unselected"} · Promise {business.commitment || "unverified"}</p>
            <p>Estimated contribution {moneyMYR(business.financialImpact)} · {business.evidence}</p>
            {business.reasons[0] && <p className="mt-1">{business.reasons[0]}</p>}</>}
          {issue && <p className="mt-1">{issue.evidence} {issue.impact}</p>}</div>
        <div className="space-y-1 text-sm">{filter === "ATTENTION" ? <Badge tone={business.priority === "HIGH" ? "red" : business.priority === "REQUIRES_REVIEW" ? "purple" : "orange"}>{business.priority.replaceAll("_", " ")}</Badge>
          : issue ? <Badge tone={issue.severity === "HIGH" ? "red" : "orange"}>{issue.title}</Badge> : null}
          {filter === "ATTENTION" && <p>{issue?.title || readiness?.title || "Seller decision"} · {business.status} · {business.owner}</p>}
          <p>{filter === "ATTENTION" ? business.next : issue?.kind ? courierRequestActions[issue.kind] : issue ? "Check recorded status" : ""}</p></div>
      </li>;
    })}</ul> : <p className="text-sm text-slate-600">No records match this view.</p>}
  </section>;
}

export function ShipmentDetail({ id, lifecycle, commitment, busy, action, mockRequest, importTracking, execute = true }: {
  id: string; lifecycle: ShipmentLifecycle; commitment: string | null; busy: boolean; action: (name: string, value?: string) => void; mockRequest: boolean;
  importTracking?: () => void; execute?: boolean;
}) {
  return <section className="my-4 space-y-3 rounded-xl border border-blue-100 bg-blue-50 p-4">
    <header className="flex flex-wrap justify-between gap-2"><h4 className="font-black">{lifecycle.issues.length ? "Shipping Problem Resolution Brief" : "Booking & Tracking Timeline"}</h4><Badge tone="blue">{lifecycle.status}</Badge></header>
    <EvidenceFields fields={[
      ["Booking", lifecycle.bookingReference], ["Tracking", lifecycle.trackingId],
      ["Confirmed price", moneyMYR(lifecycle.amountSen)], ["Expected delivery", lifecycle.expectedDelivery ? formatDate(lifecycle.expectedDelivery) : null],
      ["Pickup commitment", lifecycle.pickupBy ? formatDate(lifecycle.pickupBy) : null], ["Customer commitment", commitment],
    ]} />
    {execute && mockRequest && !lifecycle.simulated && <Button disabled={busy} onClick={() => action("CONFIRM_BOOKING")}>Check mock booking confirmation</Button>}
    {execute && importTracking && <Button variant="secondary" disabled={busy} onClick={importTracking}>Import synthetic tracking event</Button>}
    {lifecycle.simulated && <div className="flex flex-wrap items-center gap-2"><Badge tone="orange">Synthetic courier evidence</Badge>
      {execute && <Button variant="secondary" disabled={busy} onClick={() => action("REFRESH_TRACKING")}>Refresh demo tracking</Button>}
      <a className="text-sm font-bold underline" href={`/api/orders/${encodeURIComponent(id)}/label`}>Download demo shipping label</a>
    </div>}
    {lifecycle.issues.map((issue) => <article key={issue.code} className="rounded-xl border bg-white p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2"><b>{issue.title}</b><Badge tone={issue.severity === "HIGH" ? "red" : "orange"}>{issue.severity === "HIGH" ? "Attention" : "Verify evidence"}</Badge></div>
      <p className="mt-1">{issue.evidence}</p><p className="mt-1">{issue.impact}</p>
      {issue.kind && lifecycle.simulated && lifecycle.available.includes(issue.kind) && (execute ? <Button className="mt-2" variant="secondary" disabled={busy} onClick={() => action("REQUEST_COURIER", issue.kind!)}>{courierRequestActions[issue.kind]}</Button> : <p className="mt-1 font-semibold">{courierRequestActions[issue.kind]} · Approval required</p>)}
    </article>)}
    {lifecycle.requests.length > 0 && <section><h5 className="text-sm font-bold">Courier requests and follow-up</h5><ul className="divide-y">{lifecycle.requests.map((request) =>
      <li className="space-y-1 py-2 text-sm" key={request.id}><p><b>{request.reference}</b> · {request.state === "CONFIRMED" ? "Mock acknowledgement recorded" : "Awaiting mock provider response"}</p>
        {execute && request.state !== "CONFIRMED" && <Button variant="ghost" disabled={busy} onClick={() => action("CHECK_COURIER_REQUEST", request.reference)}>Check request status</Button>}</li>)}</ul></section>}
    <div className="rounded-xl border bg-white p-3 text-sm">
      <h5 className="font-bold">Latest tracking event</h5>
      {lifecycle.events[0] ? <p className="mt-1 break-words">{formatDate(lifecycle.events[0].occurredAt)} · {lifecycle.events[0].description} · {lifecycle.events[0].source}</p> : <p className="mt-1">A carrier tracking event has yet to be recorded.</p>}
    </div>
    {lifecycle.events.length > 1 && <details><summary className="cursor-pointer text-sm font-bold">Earlier tracking events</summary>
      <ol className="divide-y">{lifecycle.events.slice(1).map((event) => <li key={event.id} className="py-2 text-sm"><b>{formatDate(event.occurredAt)}</b><p>{event.description}</p><p className="text-sm text-slate-600">{event.source}</p></li>)}</ol>
    </details>}
  </section>;
}

export function MarketBenchmark({ benchmark }: { benchmark: OrderAnalysis["benchmark"] }) {
  return <details className="my-4 rounded-xl border p-3"><summary className="cursor-pointer font-bold">Shipping Market Rate Benchmark</summary>
    {!benchmark ? <p className="mt-2 text-sm">Insufficient Comparable Market Data.</p> : <div className="mt-2 space-y-2">
      <p className="text-sm">{benchmark.scope}</p><EvidenceFields fields={[
        ["Quoted price", moneyMYR(benchmark.quoted)], ["Lowest comparable", moneyMYR(benchmark.lowest)], ["Median comparable", moneyMYR(benchmark.median)],
        ["Highest comparable", moneyMYR(benchmark.highest)], ["Comparable quotations", benchmark.count], ["Difference from median", `${moneyMYR(benchmark.difference)} · ${benchmark.percent.toFixed(1)}%`],
      ]} /><ul className="text-xs text-slate-600">{benchmark.samples.map((sample) => <li key={sample.id}>{sample.source} · {moneyMYR(sample.cost)} · {formatDate(sample.observedAt)}</li>)}</ul>
      <p className="text-xs text-slate-600">These synthetic samples cover the documented lane and parcel only.</p>
    </div>}</details>;
}

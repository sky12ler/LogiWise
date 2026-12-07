"use client";

import { useState } from "react";
import { moneyMYR } from "@/lib/order-business";
import { sellerQueueRow, type QueueOrder } from "@/lib/seller-queue";
import type { OrderAnalysis } from "@/lib/sme-orders";
import { formatDate } from "@/lib/utils";
import { Badge } from "./ui";
import { FilterChips } from "./workspace-features";
import { compareBusinessPriority } from "@/lib/business-priority";

type TrackedOrder = Omit<QueueOrder, "analysis"> & { id: string; orderNumber: string; bookingState: string; courier: string | null; analysis: OrderAnalysis };
// Courier evidence carries machine timestamps; show them the way the rest of the page does.
const readable = (text: string) => text.replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g, (iso) => formatDate(iso));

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
    <div className="flex flex-wrap items-center gap-2">
      <FilterChips label="Filter shipments" value={filter} options={metrics.map(([name, count, key]) => [key, name, count] as const)} choose={setFilter} />
      <input className="field ml-auto max-w-sm" aria-label="Search shipment records" placeholder="Order, tracking, or courier" value={search} onChange={(event) => setSearch(event.target.value)} />
    </div>
    {rows.length ? <ul className="divide-y border-y">{rows.map((order) => {
      const { lifecycle, priority } = order.analysis;
      const issue = lifecycle.issues.find(({ code }) => code !== "COURIER_CASE_OPEN") ?? lifecycle.issues[0];
      const row = sellerQueueRow(order);
      return <li key={order.id}><button type="button" className="decision-row" onClick={() => open(order.id, 3)}>
        <span className="flex flex-wrap items-center justify-between gap-2"><strong>{order.orderNumber}</strong>
          <span className="flex gap-1">{issue && <Badge tone={issue.severity === "HIGH" ? "red" : "orange"}>{issue.title}</Badge>}<Badge tone={priority.priority === "HIGH" ? "red" : priority.priority === "LOW" ? "green" : "orange"}>{priority.priority.replaceAll("_", " ")}</Badge></span></span>
        <span className="block text-sm text-slate-600">{order.courier || "Courier"} · {lifecycle.status}{lifecycle.trackingId ? ` · ${lifecycle.trackingId}` : ""}{lifecycle.lastUpdated ? ` · ${formatDate(lifecycle.lastUpdated)}` : ""}</span>
        {issue && <span className="block text-sm">{readable(issue.evidence)}</span>}
        <span className="block text-sm text-slate-700">Promise {priority.commitment || "unverified"} · {moneyMYR(priority.financialImpact)} contribution</span>
        {issue && <span className="block text-sm font-semibold text-orange-900">Next: {row.next}</span>}
      </button></li>;
    })}</ul> : <p className="text-sm text-slate-600">{filter === "EXCEPTIONS" ? "No delivery exceptions. Booked shipments are tracking normally." : "No shipments match this view."}</p>}
  </section>;
}

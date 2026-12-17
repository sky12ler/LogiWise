"use client";

import { Fragment, useMemo, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { sellerQueueRow, type QueueOrder } from "@/lib/seller-queue";
import type { OrderAnalysis } from "@/lib/sme-orders";
import { smeAuditEntries } from "@/lib/audit-trail";
import { formatDate, formatDay } from "@/lib/utils";
import { Badge, Button, Pager, PriorityBadge, SearchField, SortTh, sortRows, usePaged, useSort } from "./ui";
import { FilterChips } from "./workspace-features";
import { OrderTimeline } from "./order-timeline";
import { compareBusinessPriority } from "@/lib/business-priority";

type TrackedOrder = Omit<QueueOrder, "analysis"> & {
  id: string; orderNumber: string; bookingState: string; courier: string | null; recipient?: string | null; analysis: OrderAnalysis;
  actions: { id: string; action: string; detail: string; actor: string; createdAt: string; approved?: boolean; outcome?: string }[];
};
// Courier evidence carries machine timestamps; show them the way the rest of the page does.
const readable = (text: string) => text.replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g, (iso) => formatDate(iso));
const when = (value: string) => new Intl.DateTimeFormat("en-MY", { timeZone: "Asia/Kuala_Lumpur", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(value));
const progressSteps = ["Booking sent", "Booked", "Picked up", "In transit", "Delivered"];

/** Where the parcel is in its journey, from the booking state and the courier's own scans. */
function progressOf(order: TrackedOrder) {
  const { events, status } = order.analysis.lifecycle;
  const seen = (kind: string) => events.some((event) => event.kind === kind);
  if (status === "Delivered" || seen("DELIVERED")) return 4;
  if (seen("IN_TRANSIT") || status === "In transit") return 3;
  if (seen("PICKED_UP")) return 2;
  return order.bookingState === "BOOKING_PENDING" ? 0 : 1;
}

function Progress({ order }: { order: TrackedOrder }) {
  const step = progressOf(order);
  const returned = /return/i.test(order.analysis.lifecycle.status);
  return <div aria-label={`Progress: ${returned ? order.analysis.lifecycle.status : progressSteps[step]}`}>
    <div className="flex items-center gap-0.5" aria-hidden="true">{progressSteps.map((name, index) =>
      <span key={name} title={name} className={`h-1.5 flex-1 rounded-full ${returned ? "bg-slate-400" : index <= step ? index === 4 ? "bg-emerald-600" : "bg-brand-500" : "bg-slate-200"}`} />)}</div>
    <p className="mt-1 text-xs font-semibold text-slate-600">{returned ? order.analysis.lifecycle.status : `${step + 1}/5 · ${progressSteps[step]}`}</p>
  </div>;
}

export function ShipmentBoard({ orders, open }: { orders: TrackedOrder[]; open: (id: string, stage: number) => void }) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("ALL");
  const [expanded, setExpanded] = useState<string[]>([]);
  const shipments = useMemo(() => orders.filter(({ bookingState }) => !["NOT_BOOKED", "COURIER_SELECTED"].includes(bookingState)), [orders]);
  const timelines = useMemo(() => new Map(shipments.map((order) => [order.id, smeAuditEntries([order])])), [shipments]);
  const exceptions = shipments.filter(({ analysis }) => analysis.lifecycle.issues.length > 0);
  const waiting = shipments.filter(({ analysis: { lifecycle } }) => lifecycle.requests.some(({ state }) => state === "EXECUTION_PENDING"));
  const delivered = shipments.filter((order) => progressOf(order) === 4);
  const rows = (filter === "EXCEPTIONS" ? exceptions : filter === "WAITING" ? waiting : filter === "DELIVERED" ? delivered
    : filter === "MOVING" ? shipments.filter((order) => progressOf(order) < 4 && !order.analysis.lifecycle.issues.length) : shipments).filter((order) =>
    `${order.orderNumber} ${order.analysis.lifecycle.trackingId || ""} ${order.courier || ""} ${order.recipient || ""}`.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => Number(b.analysis.lifecycle.issues.length > 0) - Number(a.analysis.lifecycle.issues.length > 0)
      || compareBusinessPriority(a.analysis.priority, b.analysis.priority) || a.orderNumber.localeCompare(b.orderNumber));
  const metrics: [string, number, string][] = [
    ["All shipments", shipments.length, "ALL"], ["Problems", exceptions.length, "EXCEPTIONS"], ["Waiting for courier", waiting.length, "WAITING"],
    ["On the way", shipments.filter((order) => progressOf(order) < 4 && !order.analysis.lifecycle.issues.length).length, "MOVING"], ["Delivered", delivered.length, "DELIVERED"],
  ];
  // 15 shipments a page, like the other tables; back to page 1 when the filter or search changes.
  // Sortable like the other tables; # stays the default rank (problems first, then priority).
  const shipmentSort = useSort("rank", ["last"]);
  const rank = new Map(rows.map((order, index) => [order.id, index + 1]));
  const sorted = sortRows(rows, shipmentSort.sort, (order, key) => key === "order" ? order.orderNumber : key === "progress" ? progressOf(order)
    : key === "last" ? (timelines.get(order.id)?.[0]?.at ?? "") : rank.get(order.id) ?? 0);
  const paged = usePaged(sorted, `${filter}|${search}|${shipmentSort.sort.key}${shipmentSort.sort.dir}`);
  const toggle = (id: string) => setExpanded((ids) => ids.includes(id) ? ids.filter((entry) => entry !== id) : [...ids, id]);

  return <section id="shipments" tabIndex={-1} className="card min-w-0 scroll-mt-24 space-y-4 p-4 sm:p-5">
    <h3><span className="text-2xl font-black tabular-nums text-navy-950 sm:text-3xl">{shipments.length}</span> <span className="text-base font-bold text-slate-600">shipment{shipments.length === 1 ? "" : "s"}</span></h3>
    <div className="flex flex-wrap items-center gap-2">
      <FilterChips label="Filter shipments" value={filter} options={metrics.map(([name, count, key]) => [key, name, count] as const)} choose={setFilter} />
      <SearchField label="Search shipment records" placeholder="Search order, tracking, courier or customer" value={search} onChange={setSearch} />
    </div>
    {!rows.length ? <p className="text-sm text-slate-600">{filter === "EXCEPTIONS" ? "No delivery problems. Booked shipments are tracking normally." : "No shipments match this view."}</p> : <>
      {/* Desktop table: the same foundation as the order and incident tables (a numbered first column with the timeline toggle,
          the same header style, spacing and width steps, and paging), with fewer columns. */}
      <div id={paged.anchorId} className="hidden scroll-mt-24 overflow-x-auto md:block">
        <table className="w-full min-w-[900px] table-fixed border-separate border-spacing-0 text-left text-sm">
          <thead><tr>
            {([["#", "rank", "w-[72px]"], ["Order", "order", "w-[145px] 2xl:w-[170px] min-[1800px]:w-[190px]"], ["Courier / tracking", undefined, "w-[140px] 2xl:w-[160px] min-[1800px]:w-[180px]"],
              ["Progress", "progress", "w-[125px] 2xl:w-[140px]"], ["Status", undefined, "w-[150px] 2xl:w-[180px] min-[1800px]:w-[200px]"], ["Next step", undefined, ""], ["Last action", "last", "w-[140px] 2xl:w-[170px] min-[1800px]:w-[190px]"]] as const).map(([title, key, width]) =>
              <SortTh key={title} title={title} sortKey={key} sort={shipmentSort.sort} by={shipmentSort.by} className={width} />)}
          </tr></thead>
          <tbody>{paged.visible.map((order) => {
            const { lifecycle, priority } = order.analysis;
            const issue = lifecycle.issues.find(({ code }) => code !== "COURIER_CASE_OPEN") ?? lifecycle.issues[0];
            const timeline = timelines.get(order.id) ?? [];
            const last = timeline[0];
            const isOpen = expanded.includes(order.id);
            return <Fragment key={order.id}>
              <tr tabIndex={0} aria-label={`Open ${order.orderNumber}`} className={`cursor-pointer align-top outline-none hover:bg-brand-50/60 focus-visible:bg-brand-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500 [&>td]:border-b [&>td]:px-2.5 [&>td]:py-3 ${isOpen ? "bg-slate-50" : ""}`}
                onClick={() => open(order.id, 3)} onKeyDown={(event) => { if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); open(order.id, 3); } }}>
                <td><div className="flex items-center gap-1">
                  <button type="button" aria-expanded={isOpen} aria-label={`${isOpen ? "Hide" : "Show"} timeline for ${order.orderNumber}`} className="rounded p-0.5 hover:bg-slate-200"
                    onClick={(event) => { event.stopPropagation(); toggle(order.id); }} onKeyDown={(event) => event.stopPropagation()}>
                    {isOpen ? <ChevronDown aria-hidden="true" className="h-4 w-4" /> : <ChevronRight aria-hidden="true" className="h-4 w-4" />}</button>
                  <span className="font-bold tabular-nums">{rank.get(order.id)}</span></div></td>
                <td><p className="break-words font-bold text-slate-900">{order.orderNumber}</p><p className="break-words text-xs text-slate-600">{order.recipient || "Customer not recorded"}</p>
                  <div className="mt-1"><PriorityBadge value={priority.priority} /></div></td>
                <td><p className="font-semibold">{order.courier || "Courier"}</p><p className="break-words text-xs text-slate-600">{lifecycle.trackingId || "No tracking yet"}</p></td>
                <td><Progress order={order} /></td>
                <td><p className="font-semibold">{lifecycle.status}</p>
                  {issue && <div className="mt-1"><Badge tone={issue.severity === "HIGH" ? "red" : "orange"}>{issue.title}</Badge></div>}
                  {lifecycle.expectedDelivery && <p className="mt-1 text-xs text-slate-600">Expected {formatDate(lifecycle.expectedDelivery)}</p>}
                  {priority.commitment && <p className="text-xs text-slate-600">Promised {formatDay(priority.commitment)}</p>}</td>
                <td><p className={issue ? "font-semibold text-orange-900" : "text-slate-700"}>{issue ? sellerQueueRow(order).next : progressOf(order) === 4 ? "Nothing to do" : "Watch the tracking"}</p>
                  {/* One short line of evidence (full text on hover). */}
                  {issue && <p className="line-clamp-2 text-xs text-slate-600" title={readable(issue.evidence)}>{readable(issue.evidence)}</p>}</td>
                <td>{last ? <><p className="font-semibold">{last.event}</p><p className="text-xs text-slate-600">{when(last.at)}</p></> : <span className="text-slate-400">—</span>}</td>
              </tr>
              {isOpen && <tr className="bg-slate-50"><td className="border-b" /><td colSpan={6} className="border-b p-3"><OrderTimeline entries={timeline} title={`Timeline for ${order.orderNumber}`} /></td></tr>}
            </Fragment>;
          })}</tbody>
        </table>
      </div>
      {/* Phone cards */}
      <ul className="divide-y border-y md:hidden">{paged.visible.map((order) => {
        const { lifecycle } = order.analysis;
        const issue = lifecycle.issues.find(({ code }) => code !== "COURIER_CASE_OPEN") ?? lifecycle.issues[0];
        const timeline = timelines.get(order.id) ?? [];
        const isOpen = expanded.includes(order.id);
        return <li key={order.id} className="space-y-2 py-3">
          <button type="button" className="w-full space-y-1.5 text-left" onClick={() => open(order.id, 3)}>
            <span className="flex flex-wrap items-center justify-between gap-2"><b>{order.orderNumber}</b>{issue && <Badge tone={issue.severity === "HIGH" ? "red" : "orange"}>{issue.title}</Badge>}</span>
            <span className="block text-xs text-slate-600">{order.courier || "Courier"} · {lifecycle.trackingId || "No tracking yet"} · {lifecycle.status}</span>
            <Progress order={order} />
            <span className={`block text-sm ${issue ? "font-semibold text-orange-900" : "text-slate-700"}`}>Next: {issue ? sellerQueueRow(order).next : progressOf(order) === 4 ? "Nothing to do" : "Watch the tracking"}</span>
            {timeline[0] && <span className="block text-xs text-slate-500">Last: {timeline[0].event} · {timeline[0].by} · {when(timeline[0].at)}</span>}
          </button>
          <Button variant="ghost" className="min-h-9 px-3 py-1" aria-expanded={isOpen} onClick={() => toggle(order.id)}>{isOpen ? "Hide timeline" : `Show timeline (${timeline.length})`}</Button>
          {isOpen && <OrderTimeline entries={timeline} title={`Timeline for ${order.orderNumber}`} />}
        </li>;
      })}</ul>
      <Pager {...paged.pager} />
    </>}
  </section>;
}

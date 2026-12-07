"use client";

import { Fragment, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Badge, Empty } from "./ui";

export type AuditTone = "green" | "orange" | "red" | "blue" | "slate";
export type AuditRow = {
  id: string; at: string; ref: string; event: string; by: string; result: string; tone: AuditTone;
  what: string; why: string; evidence: string; source: string; open?: () => void;
};

const when = (value: string) => value ? new Intl.DateTimeFormat("en-MY", { timeZone: "Asia/Kuala_Lumpur", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(value)) : "—";
const filters = [["ALL", "All"], ["REVIEW", "Needs review"], ["PENDING", "Pending"], ["DONE", "Done"]] as const;
const matches = (row: AuditRow, filter: (typeof filters)[number][0]) => filter === "ALL" || (filter === "REVIEW" ? row.tone === "red" || row.tone === "orange" && /review/i.test(row.result)
  : filter === "PENDING" ? /pending|waiting|sent/i.test(row.result) : row.tone === "green");

/** Audit table for Activity & History. Click a row to see what happened, why, the evidence, who did it and the result. */
export function AuditTable({ rows, refLabel, emptyText }: { rows: AuditRow[]; refLabel: string; emptyText: string }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [filter, setFilter] = useState<(typeof filters)[number][0]>("ALL");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(40);
  const search = query.trim().toLowerCase();
  const shown = rows.filter((row) => matches(row, filter) && (!search || `${row.ref} ${row.event} ${row.by} ${row.result} ${row.what}`.toLowerCase().includes(search)));
  return <section className="card space-y-3 p-4" aria-label="Audit table">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h3 className="text-lg font-black">Audit trail</h3><p className="text-sm text-slate-600">Every change, decision and courier update, newest first. Click a row for details.</p></div>
      <label className="w-full sm:w-64"><span className="sr-only">Search the audit trail</span>
        <input className="field" placeholder={`Search ${refLabel.toLowerCase()}, event or person`} value={query} onChange={(event) => { setQuery(event.target.value); setLimit(40); }} /></label>
    </div>
    <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by result">{filters.map(([key, text]) =>
      <button key={key} type="button" aria-pressed={filter === key} onClick={() => { setFilter(key); setLimit(40); }}
        className={`rounded-full px-3 py-1 text-sm font-bold ${filter === key ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-700"}`}>{text}</button>)}</div>
    {!shown.length ? <Empty>{rows.length ? "Nothing matches this filter." : emptyText}</Empty> : <>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[44rem] text-left text-sm">
          <thead><tr className="border-b text-xs uppercase tracking-wider text-slate-500">
            <th className="w-8 p-2"><span className="sr-only">Expand</span></th><th className="p-2">Date / time</th><th className="p-2">{refLabel}</th><th className="p-2">Event</th><th className="p-2">Performed by</th><th className="p-2">Result</th>
          </tr></thead>
          <tbody>{shown.slice(0, limit).map((row) => {
            const open = openId === row.id;
            return <Fragment key={row.id}>
              <tr className={`cursor-pointer border-b border-slate-100 hover:bg-slate-50 ${open ? "bg-slate-50" : ""}`} onClick={() => setOpenId(open ? null : row.id)}>
                <td className="p-2"><button type="button" aria-expanded={open} aria-label={`${open ? "Hide" : "Show"} details for ${row.event} on ${row.ref}`} className="grid place-items-center" onClick={(event) => { event.stopPropagation(); setOpenId(open ? null : row.id); }}>
                  {open ? <ChevronDown className="h-4 w-4" aria-hidden="true" /> : <ChevronRight className="h-4 w-4" aria-hidden="true" />}</button></td>
                <td className="whitespace-nowrap p-2 text-slate-600">{when(row.at)}</td>
                <td className="whitespace-nowrap p-2 font-bold">{row.ref}</td>
                <td className="p-2 font-semibold">{row.event}</td>
                <td className="p-2">{row.by}</td>
                <td className="p-2"><Badge tone={row.tone}>{row.result}</Badge></td>
              </tr>
              {open && <tr className="border-b border-slate-200 bg-slate-50"><td /><td colSpan={5} className="p-3">
                <dl className="grid gap-3 text-sm sm:grid-cols-2">
                  <div><dt className="font-bold">What happened?</dt><dd className="break-words">{row.what}</dd></div>
                  <div><dt className="font-bold">Why?</dt><dd>{row.why}</dd></div>
                  <div><dt className="font-bold">Evidence</dt><dd className="break-words">{row.evidence}</dd></div>
                  <div><dt className="font-bold">Who?</dt><dd>{row.by}</dd></div>
                  <div><dt className="font-bold">Result</dt><dd>{row.result} · {row.source}</dd></div>
                  {row.open && <div className="flex items-end"><button type="button" className="font-bold text-brand-600 underline" onClick={row.open}>Open {row.ref}</button></div>}
                </dl>
              </td></tr>}
            </Fragment>;
          })}</tbody>
        </table>
      </div>
      {shown.length > limit && <button type="button" className="text-sm font-bold text-brand-600 underline" onClick={() => setLimit(limit + 40)}>Show more ({shown.length - limit} older)</button>}
    </>}
  </section>;
}

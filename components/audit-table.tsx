"use client";

import { Fragment, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Badge, Empty, Pager, SearchField, usePaged } from "./ui";
import { FilterChips } from "./workspace-features";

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
  const search = query.trim().toLowerCase();
  const searched = rows.filter((row) => !search || `${row.ref} ${row.event} ${row.by} ${row.result} ${row.what}`.toLowerCase().includes(search));
  const shown = searched.filter((row) => matches(row, filter));
  // Paged like the other tables (15 a page by default) instead of one long list.
  const paged = usePaged(shown, `${filter}|${search}`);
  return <section className="card space-y-3 p-4" aria-label="Audit table">
    <h3 className="text-lg font-black">Audit trail</h3>
    {/* Same order as the other tables: title, filter chips, then search on its own row. */}
    <FilterChips label="Filter by result" value={filter} options={filters.map(([key, text]): [string, string, number] => [key, text, searched.filter((row) => matches(row, key)).length])}
      choose={(key) => setFilter(key as (typeof filters)[number][0])} />
    <div className="flex"><SearchField label="Search the audit trail" placeholder={`Search ${refLabel.toLowerCase()}, event or person`} value={query} onChange={setQuery} /></div>
    {!shown.length ? <Empty>{rows.length ? "Nothing matches this filter." : emptyText}</Empty> : <>
      <div id={paged.anchorId} className="scroll-mt-24 overflow-x-auto">
        <table className="w-full min-w-[44rem] border-separate border-spacing-0 text-left text-sm">
          <thead><tr className="[&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:border-b [&>th]:bg-slate-50 [&>th]:px-2 [&>th]:py-2 [&>th]:text-xs [&>th]:font-bold [&>th]:uppercase [&>th]:tracking-wide [&>th]:text-slate-600">
            <th scope="col" className="w-8"><span className="sr-only">Expand</span></th><th scope="col">Date / time</th><th scope="col">{refLabel}</th><th scope="col">Event</th><th scope="col">Performed by</th><th scope="col">Result</th>
          </tr></thead>
          <tbody>{paged.visible.map((row) => {
            const open = openId === row.id;
            return <Fragment key={row.id}>
              <tr className={`cursor-pointer hover:bg-slate-50 [&>td]:border-b [&>td]:border-slate-100 ${open ? "bg-slate-50" : ""}`} onClick={() => setOpenId(open ? null : row.id)}>
                <td className="p-2"><button type="button" aria-expanded={open} aria-label={`${open ? "Hide" : "Show"} details for ${row.event} on ${row.ref}`} className="grid place-items-center" onClick={(event) => { event.stopPropagation(); setOpenId(open ? null : row.id); }}>
                  {open ? <ChevronDown className="h-4 w-4" aria-hidden="true" /> : <ChevronRight className="h-4 w-4" aria-hidden="true" />}</button></td>
                <td className="whitespace-nowrap p-2 text-slate-600">{when(row.at)}</td>
                <td className="whitespace-nowrap p-2 font-bold">{row.ref}</td>
                <td className="p-2 font-semibold">{row.event}</td>
                <td className="p-2">{row.by}</td>
                <td className="p-2"><Badge tone={row.tone}>{row.result}</Badge></td>
              </tr>
              {open && <tr className="bg-slate-50 [&>td]:border-b [&>td]:border-slate-200"><td /><td colSpan={5} className="p-3">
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
      <Pager {...paged.pager} />
    </>}
  </section>;
}

"use client";

import { useState } from "react";
import type { AuditEntry } from "@/lib/audit-trail";
import { Badge } from "./ui";

const when = (value: string) => value ? new Intl.DateTimeFormat("en-MY", { timeZone: "Asia/Kuala_Lumpur", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(value)) : "—";
const dot: Record<AuditEntry["tone"], string> = { green: "bg-emerald-600", orange: "bg-orange-500", red: "bg-red-600", blue: "bg-blue-600", slate: "bg-slate-400" };

/**
 * Horizontal timeline of one order: every seller action and every courier scan, oldest on the left,
 * with who did it and the result. Built from the same records as Activity & History. Scrolls sideways when long.
 * `entries` arrive newest first (as smeAuditEntries returns them).
 */
export function OrderTimeline({ entries, title = "Timeline" }: { entries: AuditEntry[]; title?: string }) {
  // Only the latest four fit across the card without cutting one off; the earlier ones open on request.
  const [all, setAll] = useState(false);
  const hidden = all ? 0 : Math.max(0, entries.length - 4);
  const ordered = [...entries].reverse().slice(hidden);
  return <section aria-label={title} className="rounded-xl border-2 border-slate-300 p-3 text-sm">
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
      <p className="font-bold">{title} <span className="font-normal text-slate-500">· {entries.length} record{entries.length === 1 ? "" : "s"}, oldest first</span></p>
      {(hidden > 0 || all) && entries.length > 4 && <button type="button" className="text-sm font-bold text-brand-600 hover:underline" aria-expanded={all} onClick={() => setAll(!all)}>
        {all ? "Show latest 4" : `Show ${hidden} earlier`}</button>}
    </div>
    {!entries.length ? <p className="text-slate-600">Nothing has been recorded for this order yet.</p>
      // Phones: a vertical list. Wider screens: a horizontal track whose steps stretch to fill the card and scroll sideways only
      // when they don't fit. The padding keeps the dots' rings from being clipped by the scroll area.
      : <div className="overflow-x-auto p-1 pb-2" tabIndex={0} aria-label={`${title}, scroll sideways`}>
        <ol className="flex flex-col sm:flex-row">{ordered.map((entry, index) => <li key={entry.id} className="relative flex gap-3 sm:block sm:min-w-[13rem] sm:flex-1 sm:pr-3">
          <div className="flex flex-col items-center pt-1 sm:flex-row sm:pt-0" aria-hidden="true">
            <span className={`z-10 h-3 w-3 shrink-0 rounded-full ring-2 ring-surface ${dot[entry.tone]}`} />
            {index < ordered.length - 1 && <span className="mt-1 w-0.5 flex-1 bg-slate-200 sm:mt-0 sm:h-0.5 sm:w-auto" />}
          </div>
          <div className={`min-w-0 space-y-0.5 sm:mt-2 sm:pr-1 ${index < ordered.length - 1 ? "pb-4 sm:pb-0" : ""}`}>
            <p className="text-xs font-semibold text-slate-500">{when(entry.at)}</p>
            <p className="font-bold leading-snug">{entry.event}</p>
            <Badge tone={entry.tone}>{entry.result}</Badge>
            {entry.what && entry.what !== entry.event && <p className="line-clamp-3 break-words text-slate-700" title={entry.what}>{entry.what}</p>}
            <p className="text-xs text-slate-500">By {entry.by}</p>
          </div>
        </li>)}</ol>
      </div>}
  </section>;
}

/** Records under a step, as a small vertical timeline (dot, line, what happened, then when and by whom). The latest is highlighted. */
export function StepRecord({ entries }: { entries: AuditEntry[] }) {
  if (!entries.length) return null;
  return <ol className="mt-2 pl-8 text-sm">{entries.map((entry, index) => {
    const last = index === entries.length - 1;
    return <li key={entry.id} className="relative flex gap-3">
      <div className="flex flex-col items-center pt-1.5" aria-hidden="true">
        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${last ? "bg-emerald-500 ring-4 ring-emerald-500/20" : "bg-slate-300"}`} />
        {!last && <span className="mt-1 w-0.5 flex-1 bg-slate-200" />}
      </div>
      <div className={`min-w-0 ${last ? "" : "pb-3"}`}>
        <p className={`break-words ${last ? "font-semibold text-navy-950" : "text-slate-700"}`}>{entry.what && entry.what !== entry.event ? entry.what : entry.event}</p>
        <p className="mt-0.5 text-xs text-slate-500">{when(entry.at)} · {entry.by}</p>
      </div>
    </li>;
  })}</ol>;
}

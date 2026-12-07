"use client";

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
  const ordered = [...entries].reverse();
  return <section aria-label={title} className="rounded-xl border border-slate-200 p-3 text-sm">
    <p className="mb-2 font-bold">{title} <span className="font-normal text-slate-500">· {entries.length} record{entries.length === 1 ? "" : "s"}, oldest first</span></p>
    {!entries.length ? <p className="text-slate-600">Nothing has been recorded for this order yet.</p>
      : <div className="overflow-x-auto pb-1" tabIndex={0} aria-label={`${title}, scroll sideways`}>
        <ol className="flex min-w-max">{ordered.map((entry, index) => <li key={entry.id} className="relative w-56 shrink-0 pr-3">
          <div className="flex items-center" aria-hidden="true">
            <span className={`z-10 h-3 w-3 shrink-0 rounded-full ring-2 ring-white ${dot[entry.tone]}`} />
            {index < ordered.length - 1 && <span className="h-0.5 flex-1 bg-slate-200" />}
          </div>
          <div className="mt-2 space-y-0.5 pr-1">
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

/** Compact record lines under a finished step: what was done, when and by whom. */
export function StepRecord({ entries }: { entries: AuditEntry[] }) {
  if (!entries.length) return null;
  return <ul className="mt-1 space-y-0.5 pl-8 text-sm text-slate-700">{entries.map((entry) => <li key={entry.id} className="break-words">
    <span className="text-xs font-semibold text-slate-500">{when(entry.at)}</span> · {entry.what && entry.what !== entry.event ? entry.what : entry.event}
    <span className="text-xs text-slate-500"> · {entry.by}</span>
  </li>)}</ul>;
}

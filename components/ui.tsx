import * as React from "react";
import { AlertTriangle, ArrowDown, ArrowRight, ArrowUp, ArrowUpDown, ChevronRight, CircleDollarSign, Clock, FileWarning, LoaderCircle, MapPinOff, PackageSearch, PackageX, ScanSearch, Search, Truck, Undo2, UserX } from "lucide-react";
import { cn } from "@/lib/utils";

export function Button({ className, variant = "primary", loading, children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger"; loading?: boolean }) {
  const styles = { primary: "bg-brand-500 text-white hover:bg-brand-600", secondary: "border border-slate-200 bg-surface text-navy-950 hover:border-brand-500 hover:text-brand-600", ghost: "border border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-slate-100 hover:text-navy-950", danger: "bg-red-600 text-white hover:bg-red-700 dark:hover:bg-red-500" };
  return <button className={cn("inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-50", styles[variant], className)} disabled={loading || props.disabled} {...props}>{loading && <LoaderCircle className="h-4 w-4 animate-spin" />}{children}</button>;
}

export function Badge({ children, tone = "slate" }: { children: React.ReactNode; tone?: "green" | "orange" | "red" | "blue" | "slate" | "purple" }) {
  return <span className={cn("chip", badgeTones[tone])}>{children}</span>;
}

type Tone = "green" | "orange" | "red" | "blue" | "slate" | "purple";
const badgeTones: Record<Tone, string> = { green: "bg-emerald-50 text-emerald-700", orange: "bg-orange-50 text-orange-700", red: "bg-red-50 text-red-700", blue: "bg-blue-50 text-blue-700", slate: "bg-slate-100 text-slate-700", purple: "bg-purple-50 text-purple-700" };
const tileAccents: Record<Tone, string> = { green: "border-l-emerald-500", orange: "border-l-brand-500", red: "border-l-red-500", blue: "border-l-blue-500", slate: "border-l-slate-400", purple: "border-l-purple-500" };
const tileText: Record<Tone, string> = { green: "text-emerald-700", orange: "text-orange-700", red: "text-red-700", blue: "text-blue-700", slate: "text-navy-950", purple: "text-purple-700" };

/** A record's headline state (e.g. Priority, Status): coloured edge and icon, large value, one supporting line. */
export function StatusTile({ title, value, tone, detail, icon: Icon }: { title: string; value: React.ReactNode; tone: Tone; detail?: React.ReactNode; icon: IconType }) {
  return <div className={cn("card flex min-w-0 items-start gap-3 border-l-4 p-3 sm:p-4", tileAccents[tone])}>
    <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl", badgeTones[tone])}><Icon aria-hidden className="h-5 w-5" /></span>
    <div className="min-w-0"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</p>
      <p className={cn("text-xl font-black leading-tight sm:text-2xl", tileText[tone])}>{value}</p>
      {detail && <p className="mt-0.5 text-sm text-slate-600">{detail}</p>}</div>
  </div>;
}

/** Secondary facts under the StatusTiles: one small tile each, spread evenly across the row (two columns on phones). */
export function FactStrip({ facts }: { facts: [string, React.ReactNode][] }) {
  return <dl className={cn("grid grid-cols-2 gap-2 text-sm", facts.length === 4 ? "lg:grid-cols-4" : facts.length === 3 ? "sm:grid-cols-3" : "sm:grid-cols-3 lg:grid-cols-6")}>
    {facts.map(([term, value]) => <div key={term} className="min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
      <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{term}</dt><dd className="mt-1 break-words font-bold leading-snug">{value}</dd></div>)}
  </dl>;
}

/** Moves keyboard focus to a section and scrolls it into view. With scroll: false only focus moves: used when a record opens,
 * because navigation already starts the new page at the very top (scrolling to the title would hide "Back to list"). */
export function focusSection(id: string, { scroll = true }: { scroll?: boolean } = {}) {
  requestAnimationFrame(() => {
    const target = document.getElementById(id);
    if (!target) return;
    target.focus({ preventScroll: true });
    if (scroll) target.scrollIntoView({ block: "start" });
  });
}

export function Empty({ children }: { children: React.ReactNode }) { return <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">{children}</div>; }

/** Priority badge shared by both workspaces: one colour and one name per priority. */
export const priorityTone = (value: string) => value === "HIGH" ? "red" as const : value === "MEDIUM" ? "orange" as const : value === "LOW" ? "green" as const : "purple" as const;
export const priorityName = (value: string) => value === "REQUIRES_REVIEW" ? "Missing info" : value.charAt(0) + value.slice(1).toLowerCase();
export function PriorityBadge({ value }: { value: string }) { return <Badge tone={priorityTone(value)}>{priorityName(value)}</Badge>; }

type IconType = React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;

/** One icon per kind of problem, so rows can be told apart without reading. Matched on the problem text. */
const issueIcons: [RegExp, IconType][] = [
  [/damag/i, PackageX],
  [/not received|missing|lost/i, PackageSearch],
  [/failed|address|wrong delivery/i, MapPinOff],
  [/tracking|update/i, ScanSearch],
  [/sent back|return/i, Undo2],
  [/price|charge|profit|budget|cost/i, CircleDollarSign],
  [/driver/i, UserX],
  [/late|delay|overdue|promised|pickup|waiting/i, Clock],
  [/details|review/i, FileWarning],
  [/courier|vehicle|breakdown/i, Truck],
];
export const issueIcon = (issue: string): IconType => issueIcons.find(([pattern]) => pattern.test(issue))?.[1] ?? AlertTriangle;

export type Urgency = { text: string; tone: "red" | "orange" | "slate" };

/**
 * One case in an Overview priority list. The problem is the headline; the order or incident number sits beside it, smaller.
 * Render inside a row button (it uses spans only).
 */
export function IssueRow({ icon: Icon, title, reference, impact, urgency, action }: {
  icon: IconType; title: string; reference: React.ReactNode; impact?: React.ReactNode; urgency?: React.ReactNode; action?: string;
}) {
  return <span className="flex flex-wrap items-start gap-3 sm:flex-nowrap">
    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-orange-50 text-brand-600"><Icon aria-hidden className="h-5 w-5" /></span>
    <span className="min-w-0 flex-1 basis-[calc(100%-3.25rem)] space-y-0.5 sm:basis-auto">
      <span className="block"><strong className="mr-2 text-base font-black">{title}</strong><span className="inline-block text-sm text-slate-600">{reference}</span></span>
      {impact && <span className="block text-sm text-slate-700">{impact}</span>}
    </span>
    {(urgency || action) && <span className="flex w-full flex-wrap items-center justify-between gap-2 pl-[3.25rem] sm:w-auto sm:shrink-0 sm:flex-col sm:items-end sm:pl-0">
      {urgency}
      {action && <span className="inline-flex items-center gap-1 rounded-lg border border-brand-500 px-2.5 py-1 text-xs font-bold text-brand-600">{action}<ArrowRight aria-hidden className="h-3.5 w-3.5" /></span>}
    </span>}
  </span>;
}

export type HeroStage = { key: string; title: string; count: number | null; total?: number; detail?: string; icon?: IconType; label: string; onClick: () => void };

/** The one number an Overview leads with, out of the total, with its breakdown by stage underneath. */
export function HeroMetric({ title, value, total, unit, icon: Icon, label, onClick, stages, stageColumns = "grid-cols-2", tour }: {
  title: string; value: number | null; total: number | null; unit: string; icon: IconType; label: string; onClick: () => void;
  stages: HeroStage[]; stageColumns?: string; tour?: string;
}) {
  const known = value !== null && total !== null;
  // "6 out of 6" with a full bar says nothing, so the share is only shown when it is a part of the total.
  const share = known && total > 0 && value < total;
  return <div className="card flex flex-col gap-4 border-l-4 border-l-brand-500 p-4 sm:p-5" data-tour={tour}>
    <button type="button" onClick={onClick} className="group flex w-full items-start gap-3 rounded-xl text-left" aria-label={label}>
      <Icon aria-hidden className="mt-1 h-6 w-6 shrink-0 text-brand-600" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold uppercase tracking-wide text-slate-600">{title}</span>
        <span className="mt-1 flex flex-wrap items-baseline gap-x-2">
          <span className="text-5xl font-black tabular-nums text-brand-600">{known ? value : "—"}</span>
          {share && <span className="text-base font-semibold text-slate-600">out of {total} {unit}</span>}
        </span>
        {share && <span aria-hidden="true" className="mt-3 block h-2 overflow-hidden rounded-full bg-slate-200">
          <span className="block h-full rounded-full bg-brand-500" style={{ width: `${Math.round(value / total * 100)}%` }} />
        </span>}
      </span>
      <span className="mt-1 hidden items-center gap-1 text-sm font-bold text-brand-600 group-hover:underline sm:flex">Review <ChevronRight aria-hidden="true" className="h-4 w-4" /></span>
    </button>
    {/* The stage tiles grow to fill the card's height (it matches the column of cards beside it), with a large count and,
        when the stage has a total, a small bar of how many of its orders need attention. */}
    <div className="flex flex-1 flex-col border-t border-slate-200 pt-3">
      <p className="mb-2 text-xs font-semibold text-slate-500">By stage</p>
      <div className={cn("grid flex-1 auto-rows-fr gap-2", stageColumns)}>
        {stages.map(({ key, title: name, count, total: stageTotal, detail, icon: StageIcon, label: stageLabel, onClick: open }) => {
          const empty = count === 0;
          return <button key={key} type="button" onClick={open} disabled={empty} aria-label={stageLabel}
            className="flex min-w-0 flex-col justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-left transition hover:border-brand-500 disabled:cursor-default disabled:hover:border-slate-200 sm:p-4">
            <span className="flex w-full items-start gap-2">
              {StageIcon && <StageIcon aria-hidden className="mt-0.5 hidden h-5 w-5 shrink-0 text-slate-500 sm:block" />}
              <span className={cn("min-w-0 flex-1 text-sm font-bold leading-snug", empty && "text-slate-500")}>{name}</span>
              {!empty && <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-400" />}
            </span>
            <span className="block w-full">
              <span className="flex flex-wrap items-baseline gap-x-1.5"><b className={cn("text-3xl font-black tabular-nums", empty ? "text-slate-400" : "text-navy-950")}>{count ?? "—"}</b>
                {detail && <span className="text-sm text-slate-600">{detail}</span>}</span>
              {count !== null && stageTotal ? <span aria-hidden="true" className="mt-2 block h-1.5 overflow-hidden rounded-full bg-slate-200">
                <span className="block h-full rounded-full bg-brand-500" style={{ width: `${Math.round(count / stageTotal * 100)}%` }} /></span> : null}
            </span>
          </button>;
        })}
      </div>
    </div>
  </div>;
}

export type FolderTab = { key: string; label: string; active: boolean; onClick: () => void; tour?: string };

/**
 * Folder-style tabs: the active tab joins the panel below it (same background, no bottom border, orange top edge);
 * the others sit a little lower and greyer, like folder tabs behind it. Scrolls sideways on small screens.
 * Put the content in a <FolderPanel> directly underneath.
 */
export function FolderTabs({ label, tabs }: { label: string; tabs: FolderTab[] }) {
  return <nav aria-label={label} className="-mb-px flex items-end gap-1 overflow-x-auto px-1 pt-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
    {tabs.map(({ key, label: text, active, onClick, tour }) => <button key={key} type="button" data-tour={tour} aria-current={active ? "page" : undefined} onClick={onClick}
      className={cn("relative shrink-0 whitespace-nowrap rounded-t-xl border px-3 text-[13px] font-bold transition 2xl:px-4 2xl:text-sm",
        active
          ? "z-10 border-slate-200 border-b-surface border-t-4 border-t-brand-500 bg-surface pb-3 pt-2.5 text-navy-950"
          : "mt-2 border-slate-200 border-b-slate-200 bg-slate-100 py-2 text-slate-600 hover:bg-slate-200 hover:text-navy-950")}>
      {text}
    </button>)}
  </nav>;
}

/** The body of a folder whose tabs are a <FolderTabs> directly above it. */
export function FolderPanel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("rounded-b-2xl rounded-tr-2xl border border-slate-200 bg-surface p-3 sm:p-4", className)}>{children}</div>;
}

/** Clickable summary number on an Overview page. */
export function MetricCard({ title, value, detail, icon: Icon, onClick, tour }: {
  title: string; value: React.ReactNode; detail?: string; icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>; onClick: () => void; tour?: string;
}) {
  return <button type="button" onClick={onClick} data-tour={tour} aria-label={`${title}: ${value}${detail ? `, ${detail}` : ""}. Open the list`}
    className="card flex min-w-0 items-start gap-2 p-3 text-left transition hover:border-brand-500 hover:shadow-md sm:p-4">
    <Icon aria-hidden className="mt-1 hidden h-5 w-5 shrink-0 text-brand-600 sm:block" />
    <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-slate-600">{title}</span><span className="block text-2xl font-black tabular-nums">{value}</span>
      {detail && <span className="block text-xs text-slate-500">{detail}</span>}</span>
    <ChevronRight aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 text-slate-400" />
  </button>;
}

/** A figure that only informs (no list to open): same look as MetricCard, without the arrow. */
export function StatCard({ title, value, detail, icon: Icon }: {
  title: string; value: React.ReactNode; detail?: string; icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
}) {
  return <div className="card flex min-w-0 items-start gap-2 p-3 sm:p-4">
    <Icon aria-hidden className="mt-1 hidden h-5 w-5 shrink-0 text-brand-600 sm:block" />
    <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-slate-600">{title}</p><p className="text-2xl font-black tabular-nums">{value}</p>
      {detail && <p className="text-xs text-slate-500">{detail}</p>}</div>
  </div>;
}

/** Key facts under a record's title (order or incident). */
export function FactGrid({ facts }: { facts: [string, React.ReactNode][] }) {
  return <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3 lg:grid-cols-6">
    {facts.map(([term, value]) => <div key={term} className="min-w-0 rounded-lg bg-slate-50 p-2"><dt className="text-xs font-semibold uppercase text-slate-500">{term}</dt><dd className="mt-0.5 break-words font-semibold">{value}</dd></div>)}
  </dl>;
}

/** "View all" link in a panel header. */
export function ViewAll({ count, onClick }: { count?: number; onClick: () => void }) {
  return <button type="button" className="text-base font-bold text-brand-600 hover:underline" onClick={onClick}>View all{count !== undefined ? ` ${count}` : ""} →</button>;
}

/** Search box used above every list: magnifier icon, right-aligned in its toolbar. */
export function SearchField({ label, placeholder, value, onChange }: { label: string; placeholder: string; value: string; onChange: (value: string) => void }) {
  return <label className="relative ml-auto w-full flex-1 basis-full sm:w-auto sm:min-w-64 sm:max-w-sm sm:basis-0"><Search className="absolute left-3 top-3 h-4 w-4 text-slate-500" aria-hidden="true" />
    <input className="field pl-9" type="search" aria-label={label} placeholder={placeholder} value={value} onChange={(event) => onChange(event.target.value)} /></label>;
}

/**
 * Paging for long tables: 15 rows a page by default, 30 or 50 from the "Rows" menu. The page goes back to 1 when
 * `resetKey` changes (a new filter or search). Moving to another page brings the table's top back into view only when
 * it has scrolled off the screen, so short pages don't jump.
 */
export const pageSizes = [15, 30, 50] as const;
export function usePaged<T>(rows: T[], resetKey: string) {
  const [size, setSize] = React.useState<number>(pageSizes[0]);
  const [page, setPage] = React.useState(0);
  const [key, setKey] = React.useState(resetKey);
  // The table's top is found by id when the page changes (no ref is read while rendering).
  const anchorId = React.useId();
  if (key !== resetKey) { setKey(resetKey); setPage(0); }
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(page, pages - 1);
  const go = (next: number) => {
    setPage(next);
    const top = document.getElementById(anchorId);
    if (top && top.getBoundingClientRect().top < 0) top.scrollIntoView({ block: "start" });
  };
  return {
    anchorId, visible: rows.slice(current * size, current * size + size), offset: current * size,
    pager: { total: rows.length, size, page: current, pages, go, resize: (value: number) => { setSize(value); setPage(0); } },
  };
}

export function Pager({ total, size, page, pages, go, resize }: ReturnType<typeof usePaged>["pager"]) {
  if (total <= pageSizes[0]) return total ? <p className="border-t px-1 pt-3 text-sm text-slate-600">Showing all {total}</p> : null;
  return <div className="flex flex-wrap items-center justify-between gap-2 border-t px-1 pt-3 text-sm">
    <p className="text-slate-600">Showing {page * size + 1}–{Math.min(total, (page + 1) * size)} of {total}</p>
    <div className="flex flex-wrap items-center gap-2">
      <label className="flex items-center gap-2 text-slate-600">Rows
        <select className="field w-auto py-1" value={size} onChange={(event) => resize(Number(event.target.value))}>{pageSizes.map((value) => <option key={value} value={value}>{value}</option>)}</select>
      </label>
      <Button variant="secondary" className="min-h-9 px-3 py-1" disabled={page === 0} onClick={() => go(page - 1)}>Previous</Button>
      <span className="tabular-nums">Page {page + 1} of {pages}</span>
      <Button variant="secondary" className="min-h-9 px-3 py-1" disabled={page >= pages - 1} onClick={() => go(page + 1)}>Next</Button>
    </div>
  </div>;
}

/**
 * Sortable table header, the same look as the Logistics incident table: an arrow icon, orange on the active column.
 * Clicking the active column flips the direction; a new column starts ascending, or descending for `newestFirst` keys.
 */
export type SortState = { key: string; dir: 1 | -1 };
export function useSort(initial = "rank", newestFirst: readonly string[] = []) {
  const [sort, setSort] = React.useState<SortState>({ key: initial, dir: 1 });
  const by = (key: string) => setSort((state) => state.key === key ? { key, dir: state.dir === 1 ? -1 : 1 } : { key, dir: newestFirst.includes(key) ? -1 : 1 });
  return { sort, by };
}
export function sortRows<T>(rows: T[], sort: SortState, value: (row: T, key: string) => number | string) {
  return [...rows].map((row, index) => ({ row, index })).sort((a, b) => {
    const [x, y] = [value(a.row, sort.key), value(b.row, sort.key)];
    const order = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
    return order * sort.dir || a.index - b.index;
  }).map(({ row }) => row);
}
export function SortTh({ title, sortKey, sort, by, className = "" }: { title: string; sortKey?: string; sort: SortState; by: (key: string) => void; className?: string }) {
  const active = sortKey !== undefined && sort.key === sortKey;
  const Icon = !active ? ArrowUpDown : sort.dir === 1 ? ArrowUp : ArrowDown;
  return <th scope="col" aria-sort={active ? (sort.dir === 1 ? "ascending" : "descending") : undefined} className={cn("sticky top-0 z-10 bg-slate-50 px-2.5 py-2 text-left text-xs font-bold uppercase text-slate-600", className)}>
    {sortKey ? <button type="button" className="inline-flex items-center gap-1 uppercase hover:text-slate-900" onClick={() => by(sortKey)}>{title}<Icon aria-hidden="true" className={cn("h-3.5 w-3.5", active ? "text-brand-600" : "text-slate-400")} /></button> : title}
  </th>;
}

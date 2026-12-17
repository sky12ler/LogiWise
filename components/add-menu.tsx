"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Plus, type LucideIcon } from "lucide-react";
import { Button } from "./ui";

/** Every item has an icon and a one-line hint, so each reads as an action. `divider` starts a separate group (e.g. demo tools). */
type ItemBase = { label: string; hint: string; icon: LucideIcon; divider?: boolean };
export type AddMenuItem = (ItemBase & { onSelect: () => void }) | (ItemBase & { accept: string; onFile: (file: File) => void });

/** "Add / Import" button used by both queues: one primary button, the ways to add records in a menu. */
export function AddMenu({ items, busy }: { items: AddMenuItem[]; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("mousedown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);
  const row = "flex w-full cursor-pointer items-start gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-slate-100 focus-visible:bg-slate-100";
  const body = ({ label, hint, icon: Icon }: AddMenuItem) => <>
    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-orange-50 text-brand-600"><Icon aria-hidden="true" className="h-4 w-4" /></span>
    <span className="min-w-0"><span className="block font-semibold">{label}</span><span className="block text-xs text-slate-600">{hint}</span></span>
  </>;
  return <div className="relative" ref={box}>
    <Button disabled={busy} aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen(!open)}><Plus aria-hidden="true" className="h-4 w-4" /> Add / Import <ChevronDown aria-hidden="true" className="h-4 w-4" /></Button>
    {open && <div role="menu" className="absolute right-0 z-20 mt-1 w-72 rounded-xl border bg-surface p-1 text-sm shadow-lg">
      {items.map((item) => <div key={item.label} className={item.divider ? "mt-1 border-t border-slate-200 pt-1" : undefined}>
        {"onFile" in item
          ? <label role="menuitem" className={row}>{body(item)}
            <input className="sr-only" disabled={busy} type="file" accept={item.accept} onChange={(event) => { const file = event.target.files?.[0]; setOpen(false); if (file) item.onFile(file); event.target.value = ""; }} /></label>
          : <button type="button" role="menuitem" className={row} onClick={() => { setOpen(false); item.onSelect(); }}>{body(item)}</button>}
      </div>)}
    </div>}
  </div>;
}

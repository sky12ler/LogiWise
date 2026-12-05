"use client";

import { CircleHelp } from "lucide-react";
import { useId, useState } from "react";
import { helpTerms } from "@/lib/workspace-guide";

export function ContextHelp({ term }: { term: keyof typeof helpTerms }) {
  const [label, explanation] = helpTerms[term];
  const [open, setOpen] = useState(false);
  const explanationId = useId();
  return <span className="inline-flex max-w-full flex-wrap items-center gap-1 align-middle"
    onKeyDown={(event) => { if (event.key === "Escape" && open) { event.stopPropagation(); setOpen(false); } }}>
    <button type="button" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-600 hover:bg-blue-100"
      aria-label={`Help: ${label}`} aria-expanded={open} aria-controls={explanationId} onClick={() => setOpen(!open)}>
      <CircleHelp aria-hidden="true" size={16} />
    </button>
    <span id={explanationId} hidden={!open} className="max-w-72 rounded-lg border border-blue-100 bg-blue-50 p-2 text-sm font-normal text-slate-800">
      {explanation}
    </span>
  </span>;
}

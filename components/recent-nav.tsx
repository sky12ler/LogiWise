"use client";

import { createElement, useEffect, useId, useRef, useState } from "react";
import { ChevronRight, History } from "lucide-react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { issueIcon } from "./ui";
import { useRecent } from "./recent-records";

/**
 * "Recently visited" sidebar item. On desktop it opens a menu beside the sidebar; on small screens (sidebar is a drawer) it opens below.
 * Lists the last orders or incidents the user opened, so they can jump straight back.
 */
export function RecentNav({ workspace, activeId, href, open, itemClass }: {
  workspace: "SME" | "LOGISTICS"; activeId?: string; href: (id: string) => string; open: (id: string) => void; itemClass: string;
}) {
  const recent = useRecent(workspace);
  const [menu, setMenu] = useState<{ top: number; left: number } | "inline" | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const outside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!panel.current?.contains(target) && !trigger.current?.contains(target)) close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault(); // keep the mobile drawer open; only this menu closes
      close();
      trigger.current?.focus();
    };
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", escape);
    window.addEventListener("resize", close);
    return () => { document.removeEventListener("mousedown", outside); document.removeEventListener("keydown", escape); window.removeEventListener("resize", close); };
  }, [menu]);

  const toggle = () => {
    if (menu) { setMenu(null); return; }
    const rect = trigger.current?.getBoundingClientRect();
    if (!rect || !window.matchMedia("(min-width: 1024px)").matches) { setMenu("inline"); return; }
    // Beside the sidebar, top-aligned with the item; kept inside the window.
    const height = Math.min(window.innerHeight - 16, 72 + Math.max(recent.length, 1) * 52);
    setMenu({ left: rect.right + 12, top: Math.max(8, Math.min(rect.top - 8, window.innerHeight - height - 8)) });
  };

  const list = <div ref={panel} id={menuId} role="menu" aria-label="Recently visited"
    className={cn("rounded-xl border border-slate-200 bg-surface p-1.5 text-sm shadow-lg",
      menu && menu !== "inline" ? "fixed z-[70] w-72" : "mt-1")}
    style={menu && menu !== "inline" ? { top: menu.top, left: menu.left } : undefined}>
    <p className="px-2 pb-1 pt-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">Recently visited</p>
    {recent.length ? <>
      {recent.map(({ id, label, detail }) => {
        const current = id === activeId;
        return <a key={id} role="menuitem" href={href(id)} aria-current={current ? "page" : undefined} onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          setMenu(null);
          open(id);
        }} className={cn("flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-slate-100", current && "bg-orange-50")}>
          {createElement(issueIcon(detail ?? ""), { "aria-hidden": true, className: cn("h-4 w-4 shrink-0", current ? "text-brand-600" : "text-slate-500") })}
          <span className="min-w-0 flex-1">
            <span className={cn("block truncate font-bold", current ? "text-brand-600" : "text-navy-950")}>{label}</span>
            {detail && <span className="block truncate text-xs text-slate-600">{detail}</span>}
          </span>
        </a>;
      })}
    </> : <p className="px-2 pb-2 text-xs text-slate-600">{workspace === "SME" ? "Orders" : "Incidents"} you open will appear here.</p>}
  </div>;

  // Sub-item of Orders & Attention / Incident Queue: indented, with a guide line, slightly smaller than a main item.
  return <div className="ml-5 border-l border-slate-200 pl-2">
    <button ref={trigger} type="button" aria-haspopup="menu" aria-expanded={Boolean(menu)} aria-controls={menu ? menuId : undefined} onClick={toggle}
      className={cn(itemClass, "min-h-10 px-2 py-2 text-[13px]", menu && "bg-slate-100 text-navy-950")}>
      <History className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="flex-1 text-left">Recently visited</span>
      <ChevronRight aria-hidden="true" className={cn("h-4 w-4 shrink-0 text-slate-400 transition-transform", menu === "inline" && "rotate-90")} />
    </button>
    {/* The sidebar has a CSS transform, which traps position:fixed; render the desktop menu on <body> so it can sit beside the sidebar. */}
    {menu === "inline" ? list : menu ? createPortal(list, document.body) : null}
  </div>;
}

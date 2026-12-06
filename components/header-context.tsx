"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

const slotId = "header-context";
const noop = () => () => {};

/** Empty slot in the middle of the app header; pages fill it with HeaderContext. */
export function HeaderContextSlot() {
  return <div id={slotId} className="flex min-w-0 flex-1 justify-center px-2" />;
}

/**
 * Shows a compact title in the app header once the page's own title (targetId) has scrolled
 * out of view, so the reader always knows which record they are looking at. Click to scroll back.
 */
export function HeaderContext({ targetId, children }: { targetId: string; children: ReactNode }) {
  const slot = useSyncExternalStore(noop, () => document.getElementById(slotId), () => null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const target = document.getElementById(targetId);
    if (!target) return;
    // The app header is 4rem tall: treat the title as hidden once it slides under it.
    const observer = new IntersectionObserver(([entry]) => setVisible(!entry.isIntersecting && entry.boundingClientRect.top < 64), { rootMargin: "-64px 0px 0px 0px" });
    observer.observe(target);
    return () => observer.disconnect();
  }, [targetId]);
  if (!slot) return null;
  return createPortal(<button type="button" aria-hidden={!visible} tabIndex={visible ? 0 : -1} title="Back to the top of this record"
    onClick={() => document.getElementById(targetId)?.scrollIntoView({ behavior: "smooth", block: "start" })}
    className={cn("flex min-w-0 max-w-full items-center gap-2 rounded-xl px-3 py-1.5 transition duration-200 hover:bg-slate-100",
      visible ? "translate-y-0 opacity-100" : "pointer-events-none -translate-y-1 opacity-0")}>{children}</button>, slot);
}

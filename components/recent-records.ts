"use client";

import { useSyncExternalStore } from "react";

/** A record the user opened recently: an SME order or a logistics incident. Shown in the sidebar for a quick way back. */
export type RecentRecord = { id: string; label: string; detail?: string; at?: number };
type Workspace = "SME" | "LOGISTICS";

const limit = 5;
/** Entries drop off on their own this long after they were last opened, so the list needs no "clear" button. */
export const recentLifetimeMs = 15 * 60_000;
const key = (workspace: Workspace) => `logiwise-recent-${workspace.toLowerCase()}`;
const listeners = new Set<() => void>();
const cache = new Map<Workspace, { raw: string | null; list: RecentRecord[] }>();
const empty: RecentRecord[] = [];

function read(workspace: Workspace): RecentRecord[] {
  let raw: string | null = null;
  try { raw = localStorage.getItem(key(workspace)); } catch { return empty; }
  const cached = cache.get(workspace);
  if (cached && cached.raw === raw) return cached.list;
  let list: RecentRecord[] = empty;
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) list = parsed.filter((item): item is RecentRecord => typeof item?.id === "string" && typeof item?.label === "string" && typeof item?.at === "number").slice(0, limit);
  } catch { list = empty; }
  cache.set(workspace, { raw, list });
  return list;
}

function write(workspace: Workspace, list: RecentRecord[]) {
  try { localStorage.setItem(key(workspace), JSON.stringify(list)); } catch { /* storage full or blocked: the list is a convenience only */ }
  listeners.forEach((notify) => notify());
}

const fresh = (list: RecentRecord[], now = Date.now()) => list.filter(({ at }) => at !== undefined && now - at < recentLifetimeMs);

/** Put a record at the top of the recent list (deduplicated, newest first, at most 5), restarting its lifetime. */
export function rememberRecent(workspace: Workspace, record: Omit<RecentRecord, "at">) {
  const current = fresh(read(workspace));
  write(workspace, [{ ...record, at: Date.now() }, ...current.filter(({ id }) => id !== record.id)].slice(0, limit));
}

/** Remove entries whose lifetime has passed. */
function expire() {
  for (const workspace of ["SME", "LOGISTICS"] as const) {
    const current = read(workspace);
    if (fresh(current).length !== current.length) write(workspace, fresh(current));
  }
}

/** Drop records that no longer exist (e.g. after a demo reset). */
export function pruneRecent(workspace: Workspace, exists: (id: string) => boolean) {
  const current = read(workspace);
  const kept = current.filter(({ id }) => exists(id));
  if (kept.length !== current.length) write(workspace, kept);
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  const storage = (event: StorageEvent) => { if (event.key?.startsWith("logiwise-recent-")) notify(); };
  window.addEventListener("storage", storage);
  expire();
  const timer = window.setInterval(expire, 30_000);
  return () => { listeners.delete(notify); window.removeEventListener("storage", storage); window.clearInterval(timer); };
}

/** The recent list for a workspace. Empty on the server and on first render, so hydration matches. */
export function useRecent(workspace: Workspace): RecentRecord[] {
  return useSyncExternalStore(subscribe, () => read(workspace), () => empty);
}

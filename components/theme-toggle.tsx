"use client";

import { useEffect, useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";

type Theme = "light" | "dark";
const key = "logiwise-theme";
const listeners = new Set<() => void>();
const current = (): Theme => document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const apply = (theme: Theme) => { document.documentElement.setAttribute("data-theme", theme); listeners.forEach((listener) => listener()); };

/** Moon switches to dark mode, sun back to light. Until the user picks one, the theme follows the system setting. */
export function ThemeToggle({ withLabel = false }: { withLabel?: boolean }) {
  const theme = useSyncExternalStore(subscribe, current, () => "light" as Theme);
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const follow = () => { if (!localStorage.getItem(key)) apply(media.matches ? "dark" : "light"); };
    media.addEventListener("change", follow);
    return () => media.removeEventListener("change", follow);
  }, []);
  const next: Theme = theme === "dark" ? "light" : "dark";
  const label = next === "dark" ? "Switch to dark mode" : "Switch to light mode";
  const pick = () => { try { localStorage.setItem(key, next); } catch { /* storage unavailable: still switch for this visit */ } apply(next); };
  if (withLabel) return <button type="button" onClick={pick} aria-label={label}
    className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-bold text-slate-600 hover:bg-slate-100 hover:text-navy-950">
    {theme === "dark" ? <Sun className="h-5 w-5 shrink-0" aria-hidden="true" /> : <Moon className="h-5 w-5 shrink-0" aria-hidden="true" />}{theme === "dark" ? "Light mode" : "Dark mode"}
  </button>;
  return <button type="button" title={label} aria-label={label} onClick={() => { try { localStorage.setItem(key, next); } catch { /* storage unavailable: still switch for this visit */ } apply(next); }}
    className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-slate-700 hover:bg-slate-100 hover:text-navy-950">
    {theme === "dark" ? <Sun className="h-5 w-5" aria-hidden="true" /> : <Moon className="h-5 w-5" aria-hidden="true" />}
  </button>;
}

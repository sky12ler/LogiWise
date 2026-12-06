import * as React from "react";
import { LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";

export function Button({ className, variant = "primary", loading, children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger"; loading?: boolean }) {
  const styles = { primary: "bg-brand-500 text-white hover:bg-brand-600", secondary: "border border-slate-200 bg-surface text-navy-950 hover:border-brand-500 hover:text-brand-600", ghost: "border border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-slate-100 hover:text-navy-950", danger: "bg-red-600 text-white hover:bg-red-700 dark:hover:bg-red-500" };
  return <button className={cn("inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-50", styles[variant], className)} disabled={loading || props.disabled} {...props}>{loading && <LoaderCircle className="h-4 w-4 animate-spin" />}{children}</button>;
}

export function Badge({ children, tone = "slate" }: { children: React.ReactNode; tone?: "green" | "orange" | "red" | "blue" | "slate" | "purple" }) {
  const tones = { green: "bg-emerald-50 text-emerald-700", orange: "bg-orange-50 text-orange-700", red: "bg-red-50 text-red-700", blue: "bg-blue-50 text-blue-700", slate: "bg-slate-100 text-slate-700", purple: "bg-purple-50 text-purple-700" };
  return <span className={cn("chip", tones[tone])}>{children}</span>;
}

export function focusSection(id: string) {
  requestAnimationFrame(() => {
    const target = document.getElementById(id);
    if (!target) return;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "start" });
  });
}

export function Empty({ children }: { children: React.ReactNode }) { return <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">{children}</div>; }

"use client";
/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/set-state-in-effect */

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, BarChart3, Bot, Box, Building2, ClipboardList, FileClock, Gauge, History, Home, LogOut, Menu, PackageSearch, Route, Settings, ShieldCheck, ShoppingBag, Truck, X } from "lucide-react";
import type { DemoRole } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Logo } from "./logo";
import { RoleSelector } from "./role-selector";
import { ShippingOperations } from "./shipping-operations";
import { LogisticsDashboard } from "./logistics-dashboard";
import { AdminDashboard } from "./admin-dashboard";
import type { PlanIncident } from "./resolution-plan";

export type BootstrapData = {
  organisations: Array<{ id: string; name: string; type: string }>;
  shipments: Array<Record<string, any>>;
  incidents: Array<PlanIncident & {
    id: string;
    createdAt: string;
    updatedAt: string;
    priority: string;
    priorityReason: string;
    customerImpact: string | null;
    assignedStaff: string | null;
    resolutionNotes: string | null;
  }>;
  bookings: Array<Record<string, any>>;
  audits: Array<Record<string, any>>;
  approvals: Array<Record<string, any>>;
  integrations: Record<string, string>;
  orderSummary: { total: number; ready: number; attention: number; review: number; bookings: number };
};

const nav = {
  SME: [["Overview", Home, "overview"], ["Orders", Box, "orders"], ["Shipping Readiness", ShieldCheck, "shipping-readiness"], ["Promise & Profit Analysis", Gauge, "promise-profit"], ["Exception Center", AlertTriangle, "exception-center"], ["Resolution Planner", History, "action-center"], ["Shipping Decisions", Truck, "shipping-decisions"], ["Shipments", PackageSearch, "shipments"], ["Shipping Assistant", Bot, "shipping-assistant"], ["Analytics", BarChart3, "analytics"], ["Integrations", Building2, "integrations"], ["Settings", Settings, "settings"]],
  LOGISTICS: [["Overview", Home, "overview"], ["Incident Queue", ClipboardList, "incident-queue"], ["Single Incident", AlertTriangle, "single-incident"], ["Batch Import", FileClock, "batch-import"], ["Case Management", FileClock, "case-management"], ["Driver & Fleet", Route, "driver-fleet"], ["Recovery Actions", ShieldCheck, "recovery-actions"], ["Incident Assistant", Bot, "incident-assistant"], ["Analytics", BarChart3, "analytics"], ["Settings", Settings, "settings"]],
  ADMIN: [["Overview", Gauge, "overview"], ["Orders & Incidents", Box, "summaries"], ["Audit Log", History, "audit-log"], ["Integrations", Building2, "integrations"], ["Configuration", Settings, "settings"]],
} as const;
const roleUrls = { SME: "sme", LOGISTICS: "logistics", ADMIN: "admin" } as const;

export function LogiWiseApp() {
  const [role, setRole] = useState<DemoRole | null>(null);
  const [ready, setReady] = useState(false);
  const [data, setData] = useState<BootstrapData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [mobileNav, setMobileNav] = useState(false);
  const [section, setSection] = useState("overview");

  useEffect(() => {
    const url = new URL(window.location.href);
    const saved = localStorage.getItem("logiwise-demo-role");
    const direct = (Object.keys(roleUrls) as DemoRole[]).find((key) => roleUrls[key] === url.searchParams.get("role"));
    const next = direct || (Object.keys(roleUrls) as DemoRole[]).find((key) => key === saved);
    if (next) { setRole(next); localStorage.setItem("logiwise-demo-role", next); }
    setReady(true);
  }, []);
  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/bootstrap?role=${role === "LOGISTICS" ? "logistics" : "admin"}`, { cache: "no-store" });
      if (!response.ok) throw new Error("Could not load workspace data.");
      setData(await response.json());
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Could not load workspace.");
    } finally {
      setLoading(false);
    }
  }, [role]);
  useEffect(() => { if (role && role !== "SME") refresh(); }, [role, refresh]);
  const selectRole = (next: DemoRole) => {
    localStorage.setItem("logiwise-demo-role", next);
    window.history.replaceState(null, "", `?role=${roleUrls[next]}`);
    setRole(next); setSection("overview"); setMobileNav(false);
  };
  if (!ready) return null;
  if (!role) return <RoleSelector onSelect={selectRole} />;
  const org = role === "SME" ? "HappyMart Store" : role === "LOGISTICS" ? "SwiftTrack Logistics" : "LogiWise Admin";
  const title = role === "SME" ? "AI Shipping Promise & Profit Protection" : role === "LOGISTICS" ? "AI Delivery Exception & Recovery Management" : "System Operations";

  return <div className="min-h-screen bg-[#f5f7fb]">
    <aside className={cn("fixed inset-y-0 left-0 z-50 flex w-64 flex-col overflow-y-auto border-r border-slate-200 bg-white p-4 transition-transform lg:translate-x-0", mobileNav ? "translate-x-0" : "-translate-x-full")}>
      <div className="mb-7 flex items-center justify-between"><Logo /><button className="lg:hidden" onClick={() => setMobileNav(false)} aria-label="Close navigation"><X /></button></div>
      <div className="mb-5 rounded-xl border border-orange-100 bg-orange-50 p-3"><p className="text-xs font-black uppercase tracking-wider text-brand-600">Demo Mode</p><p className="mt-1 text-xs leading-5 text-slate-600">Navigation only. Not production authentication.</p></div>
      <nav className="space-y-1">{nav[role].map(([label, Icon, id]) => <a href={`#${id}`} key={label} onClick={() => { setSection(id); setMobileNav(false); }} className={cn("flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition", section === id ? "bg-brand-500 text-white shadow-lg shadow-orange-100" : "text-slate-600 hover:bg-slate-100 hover:text-navy-950")}><Icon className="h-4.5 w-4.5" />{label}</a>)}</nav>
      <div className="mt-auto pt-5">
        <button onClick={() => { localStorage.removeItem("logiwise-demo-role"); window.history.replaceState(null, "", window.location.pathname); setRole(null); setData(null); setMobileNav(false); }} className="flex w-full items-center gap-3 rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-bold text-slate-600 hover:border-brand-500 hover:text-brand-600"><LogOut className="h-4 w-4" /> Switch role</button>
      </div>
    </aside>
    {mobileNav && <button className="fixed inset-0 z-40 bg-navy-950/30 lg:hidden" onClick={() => setMobileNav(false)} aria-label="Close overlay" />}
    <div className="lg:pl-64">
      <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6">
        <div className="flex items-center gap-3"><button className="lg:hidden" onClick={() => setMobileNav(true)} aria-label="Open navigation"><Menu /></button><div><h1 className="text-base font-black text-navy-950 sm:text-lg">{title}</h1><p className="hidden text-xs text-slate-500 sm:block">{role === "SME" ? "Compare, decide and ship with confidence" : role === "LOGISTICS" ? "Prioritise and resolve delivery exceptions" : "Operational health and responsible AI controls"}</p></div></div>
        <div className="flex shrink-0 items-center gap-2 border-l border-slate-200 pl-3">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-navy-950 text-white">{role === "SME" ? <ShoppingBag className="h-4 w-4" /> : role === "LOGISTICS" ? <Truck className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}</span>
          <div><p className="hidden text-sm font-bold sm:block">{org}</p><p className="text-xs text-slate-500">{role} demo role</p></div>
        </div>
      </header>
      <main className="p-4 sm:p-6 lg:p-7">
        {role === "SME" ? <ShippingOperations /> : <>
          {error && <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">{error} <button onClick={refresh} className="underline">Retry</button></div>}
          {loading && !data ? <div className="grid min-h-[65vh] place-items-center"><div className="text-center"><PackageSearch className="mx-auto mb-3 h-9 w-9 animate-pulse text-brand-500" /><p className="font-bold">Loading workspace…</p></div></div> : data && (role === "LOGISTICS" ? <LogisticsDashboard data={data} refresh={refresh} /> : <AdminDashboard data={data} />)}
        </>}
      </main>
    </div>
  </div>;
}

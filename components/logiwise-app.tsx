"use client";
/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/set-state-in-effect */

import { useEffect, useState } from "react";
import { AlertTriangle, BarChart3, Bell, Bot, Box, Building2, ChevronDown, CircleHelp, ClipboardList, FileClock, Gauge, History, Home, LogOut, Menu, PackageSearch, Route, Settings, ShieldCheck, ShoppingBag, Truck, Users, X } from "lucide-react";
import type { DemoRole } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Logo } from "./logo";
import { RoleSelector } from "./role-selector";
import { SmeDashboard } from "./sme-dashboard";
import { LogisticsDashboard } from "./logistics-dashboard";
import { AdminDashboard } from "./admin-dashboard";
import type { PlanIncident } from "./resolution-plan";

export type BootstrapData = {
  organisations: Array<{ id: string; name: string; type: string }>;
  shipments: Array<Record<string, any>>;
  incidents: Array<PlanIncident & {
    id: string;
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
};

const nav = {
  SME: [["Dashboard", Home], ["Plan Shipment", Truck], ["Shipments", Box], ["Tracking", PackageSearch], ["Shipping Assistant", Bot], ["History", History], ["Analytics", BarChart3], ["Settings", Settings]],
  LOGISTICS: [["Dashboard", Home], ["Incident Queue", ClipboardList], ["Single Incident", AlertTriangle], ["Cases", FileClock], ["Routes & Fleet", Route], ["Assignments", Users], ["Incident Assistant", Bot], ["Analytics", BarChart3], ["Settings", Settings]],
  ADMIN: [["Overview", Gauge], ["Shipments", Box], ["Incidents", AlertTriangle], ["AI History", Bot], ["Audit Log", History], ["Integrations", Building2], ["Configuration", Settings]],
} as const;

export function LogiWiseApp() {
  const [role, setRole] = useState<DemoRole | null>(null);
  const [ready, setReady] = useState(false);
  const [data, setData] = useState<BootstrapData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [mobileNav, setMobileNav] = useState(false);

  useEffect(() => { const saved = localStorage.getItem("logiwise-demo-role") as DemoRole | null; if (saved && ["SME", "LOGISTICS", "ADMIN"].includes(saved)) setRole(saved); setReady(true); }, []);
  const refresh = async () => { setLoading(true); setError(""); try { const res = await fetch("/api/bootstrap", { cache: "no-store" }); if (!res.ok) throw new Error("Could not load workspace data."); setData(await res.json()); } catch (e) { setError(e instanceof Error ? e.message : "Could not load workspace."); } finally { setLoading(false); } };
  useEffect(() => { if (role) refresh(); }, [role]);
  const selectRole = (next: DemoRole) => { localStorage.setItem("logiwise-demo-role", next); setRole(next); setMobileNav(false); };
  if (!ready) return null;
  if (!role) return <RoleSelector onSelect={selectRole} />;
  const org = role === "SME" ? "HappyMart Store" : role === "LOGISTICS" ? "SwiftTrack Logistics" : "LogiWise Admin";
  const title = role === "SME" ? "SME Shipping Optimisation" : role === "LOGISTICS" ? "Delivery Exception Management" : "System Operations";

  return <div className="min-h-screen bg-[#f5f7fb]">
    <aside className={cn("fixed inset-y-0 left-0 z-50 flex w-64 flex-col overflow-y-auto border-r border-slate-200 bg-white p-4 transition-transform lg:translate-x-0", mobileNav ? "translate-x-0" : "-translate-x-full")}>
      <div className="mb-7 flex items-center justify-between"><Logo /><button className="lg:hidden" onClick={() => setMobileNav(false)} aria-label="Close navigation"><X /></button></div>
      <div className="mb-5 rounded-xl border border-orange-100 bg-orange-50 p-3"><p className="text-xs font-black uppercase tracking-wider text-brand-600">Demo Mode</p><p className="mt-1 text-xs leading-5 text-slate-600">Navigation only. Not production authentication.</p></div>
      <nav className="space-y-1">{nav[role].map(([label, Icon], index) => <button key={label} className={cn("flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition", index === 0 ? "bg-brand-500 text-white shadow-lg shadow-orange-100" : "text-slate-600 hover:bg-slate-100 hover:text-navy-950")}><Icon className="h-4.5 w-4.5" />{label}</button>)}</nav>
      <div className="mt-auto pt-5">
        <button onClick={() => { localStorage.removeItem("logiwise-demo-role"); setRole(null); setData(null); }} className="flex w-full items-center gap-3 rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-bold text-slate-600 hover:border-brand-500 hover:text-brand-600"><LogOut className="h-4 w-4" /> Switch role</button>
      </div>
    </aside>
    {mobileNav && <button className="fixed inset-0 z-40 bg-navy-950/30 lg:hidden" onClick={() => setMobileNav(false)} aria-label="Close overlay" />}
    <div className="lg:pl-64">
      <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6">
        <div className="flex items-center gap-3"><button className="lg:hidden" onClick={() => setMobileNav(true)} aria-label="Open navigation"><Menu /></button><div><h1 className="text-base font-black text-navy-950 sm:text-lg">{title}</h1><p className="hidden text-xs text-slate-500 sm:block">{role === "SME" ? "Compare, decide and ship with confidence" : role === "LOGISTICS" ? "Prioritise and resolve delivery exceptions" : "Operational health and responsible AI controls"}</p></div></div>
        <div className="flex items-center gap-2"><button className="relative hidden rounded-xl p-2 text-slate-600 hover:bg-slate-100 sm:block"><Bell className="h-5 w-5" /><span className="absolute right-2 top-1.5 h-2 w-2 rounded-full bg-brand-500" /></button><button className="hidden rounded-xl p-2 text-slate-600 hover:bg-slate-100 sm:block"><CircleHelp className="h-5 w-5" /></button><div className="ml-1 flex items-center gap-2 border-l border-slate-200 pl-3"><span className="grid h-9 w-9 place-items-center rounded-xl bg-navy-950 text-white">{role === "SME" ? <ShoppingBag className="h-4 w-4" /> : role === "LOGISTICS" ? <Truck className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}</span><div className="hidden sm:block"><p className="text-sm font-bold">{org}</p><p className="text-xs text-slate-500">{role} demo role</p></div><ChevronDown className="h-4 w-4 text-slate-400" /></div></div>
      </header>
      <main className="p-4 sm:p-6 lg:p-7">{error && <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">{error} <button onClick={refresh} className="underline">Retry</button></div>}{loading && !data ? <div className="grid min-h-[65vh] place-items-center"><div className="text-center"><PackageSearch className="mx-auto mb-3 h-9 w-9 animate-pulse text-brand-500" /><p className="font-bold">Loading persisted demo data…</p></div></div> : data && (role === "SME" ? <SmeDashboard data={data} refresh={refresh} /> : role === "LOGISTICS" ? <LogisticsDashboard data={data} refresh={refresh} /> : <AdminDashboard data={data} />)}</main>
    </div>
  </div>;
}

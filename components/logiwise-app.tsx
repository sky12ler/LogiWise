"use client";
/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/set-state-in-effect */

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Box, Building2, ClipboardList, Gauge, History, Home, LogOut, Menu, PackageSearch, Route, Settings, ShieldCheck, ShoppingBag, Truck, X } from "lucide-react";
import type { DemoRole } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Logo } from "./logo";
import { RoleSelector } from "./role-selector";
import { ShippingOperations } from "./shipping-operations";
import { LogisticsDashboard } from "./logistics-dashboard";
import { AdminDashboard } from "./admin-dashboard";
import { AssistantWorkspaceShell } from "./assistant-workspace";
import { DraftWorkspace } from "./customer-communication";
import { WorkspaceHelp } from "./workspace-help";
import type { PlanIncident } from "./resolution-plan";
import type { IncidentAnalysis } from "@/lib/incident-analysis";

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
    affectedVehicleId?: string | null;
    assignedStaff: string | null;
    resolutionNotes: string | null;
    analysis: IncidentAnalysis;
  }>;
  bookings: Array<Record<string, any>>;
  audits: Array<Record<string, any>>;
  approvals: Array<Record<string, any>>;
  integrations: Record<string, string>;
  orderSummary: { total: number; ready: number; attention: number; review: number; bookings: number };
};

const nav = {
  SME: [["Overview", Home, "overview"], ["My Orders", Box, "orders"], ["My Shipments", Truck, "shipments"], ["Orders Needing Attention", AlertTriangle, "exception-center"], ["History", History, "action-center"]],
  LOGISTICS: [["Overview", Home, "overview"], ["Incident Queue", ClipboardList, "incident-queue"], ["Case History", History, "case-history"], ["Team & Drivers", Route, "driver-fleet"]],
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
      const body = await response.json().catch(() => null);
      if (!response.ok || !body) throw new Error(body?.error || "Could not load workspace data.");
      const loaded: BootstrapData = body;
      setData(loaded);
      return loaded;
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
  const title = role === "SME" ? "Seller workspace" : role === "LOGISTICS" ? "Operations workspace" : "System Operations";
  const switchRole = () => {
    localStorage.removeItem("logiwise-demo-role");
    window.history.replaceState(null, "", window.location.pathname);
    setRole(null); setData(null); setMobileNav(false);
  };
  const navigate = (id: string) => {
    setSection(id); setMobileNav(false);
    const target = document.getElementById(id);
    if (target instanceof HTMLDetailsElement) target.open = true;
    window.dispatchEvent(new CustomEvent("logiwise-navigation", { detail: id }));
  };

  const workspace = <div className="min-h-screen bg-[#f5f7fb]">
    <aside className={cn("fixed inset-y-0 left-0 z-50 flex w-56 flex-col overflow-y-auto border-r border-blue-100 bg-white p-4 transition-transform lg:translate-x-0 lg:transition-none", mobileNav ? "visible translate-x-0" : "invisible -translate-x-full lg:visible")}>
      <div className="mb-7 flex items-center justify-between"><Logo /><button className="lg:hidden" onClick={() => setMobileNav(false)} aria-label="Close navigation"><X /></button></div>
      <div className="mb-5 rounded-xl border border-orange-100 bg-orange-50 p-3"><p className="text-xs font-black uppercase tracking-wider text-brand-600">Demo Mode</p><p className="mt-1 text-xs leading-5 text-slate-600">Navigation only. Not production authentication.</p></div>
      <nav className="space-y-1" aria-label="Workspace">{nav[role].map(([label, Icon, id]) => <a href={`#${id}`} key={label} onClick={() => navigate(id)} aria-current={section === id ? "location" : undefined} className={cn("flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition", section === id ? "bg-brand-500 text-white shadow-lg shadow-orange-100" : "text-slate-600 hover:bg-slate-100 hover:text-navy-950")}><Icon className="h-5 w-5 shrink-0" />{label}</a>)}</nav>
      {role !== "ADMIN" && <details className="mt-auto pt-6 text-sm"><summary className="cursor-pointer font-semibold">Workspace tools</summary><div className="mt-2 space-y-1">
        {(role === "SME" ? [["Analytics", "analytics"], ["Settings & integrations", "integrations"]] : [["Analytics", "analytics"], ["Settings & integrations", "settings"]]).map(([label, id]) => <a className="block rounded-lg px-3 py-2 hover:bg-blue-50" href={`#${id}`} key={id} onClick={() => navigate(id)}>{label}</a>)}
      </div></details>}
    </aside>
    {mobileNav && <button className="fixed inset-0 z-40 bg-navy-950/30 lg:hidden" onClick={() => setMobileNav(false)} aria-label="Close overlay" />}
    <div className="min-w-0 lg:pl-56">
      <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3"><button className="grid h-11 w-11 shrink-0 place-items-center lg:hidden" onClick={() => setMobileNav(true)} aria-label="Open navigation" aria-expanded={mobileNav}><Menu /></button><div className="min-w-0"><h1 className="text-sm font-black text-navy-950 sm:text-lg">{title}</h1><p className="hidden text-xs text-slate-500 sm:block">{role === "SME" ? "Compare, decide and ship with confidence" : role === "LOGISTICS" ? "Prioritise and resolve delivery exceptions" : "Operational health and responsible AI controls"}</p></div></div>
        <div className="flex shrink-0 items-center gap-1.5 border-l border-slate-200 pl-2 sm:gap-2 sm:pl-3">
          <span className="hidden h-9 w-9 place-items-center rounded-xl bg-navy-950 text-white sm:grid">{role === "SME" ? <ShoppingBag className="h-4 w-4" /> : role === "LOGISTICS" ? <Truck className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}</span>
          <div className="hidden sm:block"><p className="text-sm font-bold">{org}</p><p className="text-xs text-slate-500">{role} demo role</p></div>
          {role !== "ADMIN" && <WorkspaceHelp key={role} role={role} navigate={navigate} />}
          <button type="button" onClick={switchRole} aria-label="Switch Role" className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-xs font-bold text-slate-700 hover:bg-blue-50 sm:ml-1 sm:text-sm"><LogOut className="h-4 w-4 shrink-0" /><span className="hidden min-[450px]:inline">Switch Role</span></button>
        </div>
      </header>
      <main className={cn("p-4 sm:p-6 lg:p-7", role !== "ADMIN" && "workspace-with-assistant pb-24 sm:pb-24 lg:pb-24")}>
        {role === "SME" ? <ShippingOperations /> : <>
          {error && <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">{error} <button onClick={refresh} className="underline">Retry</button></div>}
          {loading && !data ? <div role="status" className="grid min-h-[65vh] place-items-center"><div className="text-center"><PackageSearch className="mx-auto mb-3 h-9 w-9 animate-pulse text-brand-500" /><p className="font-bold">Loading workspace…</p></div></div> : data && (role === "LOGISTICS" ? <LogisticsDashboard data={data} refresh={refresh} /> : <AdminDashboard data={data} />)}
        </>}
      </main>
    </div>
  </div>;
  return role === "ADMIN" ? workspace : <AssistantWorkspaceShell key={role} role={role}><DraftWorkspace>{workspace}</DraftWorkspace></AssistantWorkspaceShell>;
}

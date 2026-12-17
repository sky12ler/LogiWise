"use client";
/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/set-state-in-effect */

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeftRight, Box, CircleHelp, Building2, Gauge, History, Menu, PackageSearch, Settings, ShieldCheck, ShoppingBag, Truck } from "lucide-react";
import type { DemoRole } from "@/lib/types";
import { cn } from "@/lib/utils";
import { destinations, featureRoute, readWorkspaceRoute, workspaceHref, type WorkspaceFeature, type WorkspaceRoute } from "@/lib/workspace-navigation";
import { Logo } from "./logo";
import { RecentNav } from "./recent-nav";
import { ThemeToggle } from "./theme-toggle";
import { GmailSignIn } from "./gmail-sign-in";
import { HeaderContextSlot } from "./header-context";
import { RoleSelector } from "./role-selector";
import { ShippingOperations } from "./shipping-operations";
import { LogisticsDashboard } from "./logistics-dashboard";
import { AdminDashboard } from "./admin-dashboard";
import { AssistantWorkspaceShell } from "./assistant-workspace";
import { DraftWorkspace } from "./customer-communication";
import { openWorkspaceHelp, WorkspaceHelp } from "./workspace-help";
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
    recoveryShipmentIds?: unknown;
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

const adminNav = [["Overview", Gauge, "overview"], ["Orders & Incidents", Box, "summaries"], ["Audit Log", History, "audit-log"], ["Integrations", Building2, "integrations"], ["Configuration", Settings, "settings"]] as const;
const roleUrls = { SME: "sme", LOGISTICS: "logistics", ADMIN: "admin" } as const;

export function LogiWiseApp() {
  const [role, setRole] = useState<DemoRole | null>(null);
  const [ready, setReady] = useState(false);
  const [loaded, setData] = useState<{ role: DemoRole | null; data: BootstrapData } | null>(null);
  const data = loaded?.role === role ? loaded?.data : null;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [mobileNav, setMobileNav] = useState(false);
  const [section, setSection] = useState("overview");
  const [route, setRoute] = useState<WorkspaceRoute>({ view: "overview" });
  const [example, setExample] = useState<{ feature: string; request: number }>();
  const loadId = useRef(0);
  const menuButton = useRef<HTMLButtonElement>(null);
  const sidebar = useRef<HTMLElement>(null);
  const closeMenu = useCallback(() => {
    setMobileNav(false);
    menuButton.current?.focus();
  }, []);
  useEffect(() => {
    if (!mobileNav) return;
    sidebar.current?.querySelector<HTMLElement>("#workspace-navigation a")?.focus();
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        closeMenu();
      }
    };
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [closeMenu, mobileNav]);

  useEffect(() => {
    const read = (fromHistory = false) => {
      const query = new URL(window.location.href).searchParams;
      const saved = fromHistory ? null : localStorage.getItem("logiwise-demo-role");
      const direct = (Object.keys(roleUrls) as DemoRole[]).find((key) => roleUrls[key] === query.get("role"));
      const next = direct || (Object.keys(roleUrls) as DemoRole[]).find((key) => key === saved) || null;
      setRole(next);
      if (next) localStorage.setItem("logiwise-demo-role", next);
      if (next && next !== "ADMIN") setRoute(readWorkspaceRoute(next, query));
      setExample(undefined);
      setMobileNav(false);
      setReady(true);
    };
    read();
    const restore = () => read(true);
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  const refresh = useCallback(async () => {
    const request = ++loadId.current;
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/bootstrap?role=${role === "LOGISTICS" ? "logistics" : "admin"}`, { cache: "no-store" });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body) throw new Error(body?.error || "Could not load workspace data.");
      const loaded: BootstrapData = body;
      if (loadId.current !== request) return;
      setData({ role, data: loaded });
      return loaded;
    } catch (problem) {
      if (loadId.current === request) setError(problem instanceof Error ? problem.message : "Could not load workspace.");
    } finally {
      if (loadId.current === request) setLoading(false);
    }
  }, [role]);
  const invalidateLoad = useCallback(() => { loadId.current++; }, []);
  useEffect(() => {
    setData(null);
    setError("");
    if (role && role !== "SME") void refresh();
    return invalidateLoad;
  }, [role, refresh, invalidateLoad]);
  const selectRole = (next: DemoRole) => {
    localStorage.setItem("logiwise-demo-role", next);
    window.history.pushState(null, "", `?role=${roleUrls[next]}`);
    setRole(next); setRoute({ view: "overview" }); setSection("overview"); setMobileNav(false);
  };
  if (!ready) return null;
  if (!role) return <RoleSelector onSelect={selectRole} />;
  const org = role === "SME" ? "HappyMart Store" : role === "LOGISTICS" ? "SwiftTrack Logistics" : "LogiWise Admin";
  const title = role === "SME" ? "Seller workspace" : role === "LOGISTICS" ? "Operations workspace" : "System Operations";
  const switchRole = () => {
    localStorage.removeItem("logiwise-demo-role");
    window.history.pushState(null, "", window.location.pathname);
    setRole(null); setData(null); setMobileNav(false); setExample(undefined);
  };
  const navigate = (next: WorkspaceRoute, options?: { replace?: boolean }) => {
    if (role === "ADMIN") return;
    const href = workspaceHref(role, next);
    if (options?.replace) {
      if (window.location.search !== href) window.history.replaceState(null, "", href);
      setRoute(next);
      return;
    }
    if (window.location.search !== href) window.history.pushState(null, "", href);
    const newPage = next.view !== route.view || next.record !== route.record;
    setRoute(next);
    setExample(undefined);
    setMobileNav(false);
    // On a new page, screen readers hear its name and it starts at the very top; a filter or tab change on the same page keeps
    // the scroll position. (Scrolling the hidden page-name marker into view used to leave the page slightly scrolled down,
    // under the sticky top bar, and pulled the page up on every filter click.)
    requestAnimationFrame(() => {
      if (!newPage) return;
      document.getElementById("workspace-destination")?.focus({ preventScroll: true });
      window.scrollTo({ top: 0 });
    });
  };
  const tryExample = (feature: WorkspaceFeature) => {
    if (feature.role !== role) return;
    navigate(featureRoute(feature));
    setExample({ feature: feature.id, request: Date.now() });
  };
  const navigation = { route, navigate, example };
  const nav = role === "ADMIN" ? adminNav.map(([label, icon, id]) => ({ label, icon, id })) : destinations[role];
  const navStyle = (active: boolean) => cn("flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition",
    active ? "bg-brand-500 text-ink shadow-lg shadow-orange-100" : "text-slate-600 hover:bg-slate-100 hover:text-navy-950");

  const workspace = <div className="min-h-screen bg-page">
    <aside ref={sidebar} className={cn("fixed inset-y-0 left-0 z-50 flex w-60 flex-col overflow-y-auto border-r border-blue-100 bg-surface p-4 transition-transform lg:translate-x-0 lg:transition-none", mobileNav ? "visible translate-x-0" : "invisible -translate-x-full lg:visible")}>
      <div className="mb-7 flex justify-center"><Logo /></div>
      <div className="mb-5 rounded-xl border border-orange-100 bg-orange-50 p-3"><p className="text-xs font-black uppercase tracking-wider text-brand-600">Demo Mode</p><p className="mt-1 text-xs leading-5 text-slate-600">Navigation only. Not production authentication.</p></div>
      <nav id="workspace-navigation" className="space-y-1" aria-label="Workspace">{nav.map(({ label, icon: Icon, id }) => {
        const active = role === "ADMIN" ? section === id : route.view === id;
        const href = role === "ADMIN" ? `#${id}` : workspaceHref(role, { view: id as WorkspaceRoute["view"] });
        const link = <a href={href} key={id} data-tour={`nav-${id}`} aria-current={active ? "page" : undefined} className={navStyle(active)} onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          if (role === "ADMIN") { setSection(id); setMobileNav(false); return; }
          event.preventDefault();
          navigate({ view: id as WorkspaceRoute["view"] });
        }}><Icon className="h-5 w-5 shrink-0" aria-hidden="true" />{label}</a>;
        // "Recently visited" sits under the list it belongs to: Orders & Attention (SME) or Incident Queue (Logistics).
        const recentView = role === "SME" ? "orders" : role === "LOGISTICS" ? "incident-queue" : undefined;
        if (role === "ADMIN" || id !== recentView) return link;
        return <div key={id} className="space-y-1">{link}<RecentNav workspace={role} activeId={route.record} itemClass={navStyle(false)}
          href={(record) => workspaceHref(role, { view: recentView, record })} open={(record) => navigate({ view: recentView, record })} /></div>;
      })}</nav>
      <div className="mt-auto space-y-1 border-t border-slate-200 pt-3">
        {role !== "ADMIN" && <button type="button" aria-haspopup="dialog" onClick={() => { setMobileNav(false); openWorkspaceHelp(); }}
          className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-bold text-slate-600 hover:bg-slate-100 hover:text-navy-950"><CircleHelp className="h-5 w-5 shrink-0" aria-hidden="true" />Help &amp; guided tour</button>}
        <ThemeToggle withLabel />
      </div>
    </aside>
    {role !== "ADMIN" && <WorkspaceHelp key={role} role={role} navigation={navigation} tryExample={tryExample} />}
    {mobileNav && <button className="fixed inset-0 z-40 bg-ink/50 lg:hidden" onClick={closeMenu} aria-label="Close overlay" />}
    <div className="min-w-0 lg:pl-60">
      <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-slate-200 bg-surface/95 px-4 backdrop-blur sm:px-6">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3"><button ref={menuButton} type="button" className="grid h-11 w-11 shrink-0 place-items-center lg:hidden" onClick={() => setMobileNav(true)} aria-label="Open navigation" aria-controls="workspace-navigation" aria-expanded={mobileNav}><Menu /></button><h1 className="min-w-0 truncate text-sm font-black text-navy-950 sm:text-lg">{role === "ADMIN" ? title : nav.find(({ id }) => id === route.view)?.label ?? title}</h1></div>
        <HeaderContextSlot />
        <div className="flex shrink-0 items-center gap-1.5 border-l border-slate-200 pl-2 sm:gap-2 sm:pl-3"><GmailSignIn />
          <button type="button" onClick={switchRole} aria-label={`${org}, ${role === "SME" ? "SME" : role === "LOGISTICS" ? "Logistics" : "Admin"} demo role. Switch role`} title="Switch role"
            className="group inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 py-1 pl-1 pr-2 text-left hover:border-brand-500 hover:bg-slate-100 sm:ml-1">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-ink text-white dark:bg-slate-200 dark:text-ink">{role === "SME" ? <ShoppingBag className="h-4 w-4" /> : role === "LOGISTICS" ? <Truck className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}</span>
            <span className="hidden min-w-0 sm:block"><span className="block truncate text-sm font-bold">{org}</span><span className="block text-xs text-slate-500">{role === "SME" ? "SME" : role === "LOGISTICS" ? "Logistics" : "Admin"} demo role · <span className="font-semibold text-brand-600 group-hover:underline">Switch</span></span></span>
            <ArrowLeftRight aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-500 group-hover:text-brand-600" />
          </button>
        </div>
      </header>
      <main className={cn("p-4 sm:p-6 lg:p-7", role !== "ADMIN" && "workspace-with-assistant pb-24 sm:pb-24 lg:pb-24")}>
        {role !== "ADMIN" && <p id="workspace-destination" tabIndex={-1} className="sr-only">{nav.find(({ id }) => id === route.view)?.label}</p>}
        {role === "SME" ? <ShippingOperations navigation={navigation} /> : <>
          {error && <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">{error} <button onClick={refresh} className="underline">Retry</button></div>}
          {loading && !data ? <div role="status" className="grid min-h-[65vh] place-items-center"><div className="text-center"><PackageSearch className="mx-auto mb-3 h-9 w-9 animate-pulse text-brand-500" /><p className="font-bold">Loading workspace…</p></div></div> : data && (role === "LOGISTICS" ? <LogisticsDashboard data={data} refresh={refresh} navigation={navigation} /> : <AdminDashboard data={data} />)}
        </>}
      </main>
    </div>
  </div>;
  return role === "ADMIN" ? workspace : <AssistantWorkspaceShell key={role} role={role}><DraftWorkspace>{workspace}</DraftWorkspace></AssistantWorkspaceShell>;
}

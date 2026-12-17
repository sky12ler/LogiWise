"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { featureRoute, features, getFeature, type WorkspaceFeature, type WorkspaceNavigation, type WorkspaceRole } from "@/lib/workspace-navigation";
import { methodGroups } from "@/lib/recovery-methods";
import { smeConditions } from "@/lib/sme-conditions";
import { Badge, Button, Empty, FolderPanel, FolderTabs, focusSection, type FolderTab } from "./ui";

export function useFeatureExample(role: WorkspaceRole, navigation: WorkspaceNavigation, resolve: (feature: WorkspaceFeature, signal: AbortSignal) => Promise<string>) {
  const inFlight = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<{ feature: string; error?: string }>();
  const launch = async (feature: WorkspaceFeature) => {
    if (inFlight.current) return;
    const controller = new AbortController();
    inFlight.current = controller;
    const start = window.location.href;
    const wasOnFeature = navigation.route.view === feature.destination && navigation.route.feature === feature.id;
    setProgress({ feature: feature.id });
    try {
      const record = await resolve(feature, controller.signal);
      if (!controller.signal.aborted && window.location.href === start) {
        navigation.navigate(featureRoute(feature, record));
        focusSection(feature.target);
      }
      setProgress(undefined);
    } catch (problem) {
      if (!controller.signal.aborted) {
        if (window.location.href === start && !wasOnFeature) navigation.navigate(featureRoute(feature));
        setProgress({ feature: feature.id, error: problem instanceof Error ? problem.message : "The example could not be loaded." });
      }
    } finally {
      if (inFlight.current === controller) inFlight.current = null;
    }
  };
  const openRequestedExample = useEffectEvent((id: string) => {
    const feature = getFeature(role, id);
    if (feature) void launch(feature);
  });
  useEffect(() => {
    const request = navigation.example;
    if (!request) return;
    const frame = requestAnimationFrame(() => openRequestedExample(request.feature));
    return () => cancelAnimationFrame(frame);
  }, [navigation.example]);
  useEffect(() => () => inFlight.current?.abort(), []);
  return { launch, progress };
}

type RecordChoice = { id: string; reference: string; summary: string };
type ExampleControls = ReturnType<typeof useFeatureExample>;

/** The folder tabs for Shipping Decisions (SME: every feature) or Recovery Plans (Logistics: All, then the chosen method). */
export function featureTabs({ role, route, navigate, booked }: { role: WorkspaceRole; booked?: boolean } & WorkspaceNavigation): FolderTab[] {
  const all: FolderTab = { key: "all", label: `All ${role === "SME" ? "features" : "recovery methods"}`, active: !route.feature, onClick: () => navigate({ view: route.view }) };
  if (role === "LOGISTICS") {
    const chosen = getFeature(role, route.feature);
    return chosen ? [all, { key: chosen.id, label: chosen.label, active: true, onClick: () => undefined }] : [all];
  }
  return [all, ...features.filter((item) => item.role === role).map((item): FolderTab => ({
    key: item.id, label: item.label, tour: item.tourTarget, active: route.feature === item.id,
    onClick: () => {
      const record = item.orderScope === "booked" && !booked ? undefined : route.record;
      navigate(featureRoute(item, record));
      if (record) focusSection(item.target);
    },
  }))];
}

/** Folder tabs on their own (an order or incident is open, so its detail follows instead of a panel). */
export function FeatureTabs(props: { role: WorkspaceRole; booked?: boolean } & WorkspaceNavigation) {
  return <div className="border-b border-slate-200"><FolderTabs label={props.role === "SME" ? "Shipping decision features" : "Recovery methods"} tabs={featureTabs(props)} /></div>;
}

export function FeatureExplorer({ role, navigation, examples, choices, stats }: {
  role: WorkspaceRole; navigation: WorkspaceNavigation; examples: ExampleControls; choices: (feature: WorkspaceFeature) => RecordChoice[];
  /** Logistics: open cases that can use the method, and cases whose chosen plan already uses it. */
  stats?: (feature: WorkspaceFeature) => { canUse: number; chose: number };
}) {
  const [group, setGroup] = useState("");
  const [picking, setPicking] = useState("");
  const selected = getFeature(role, navigation.route.feature);
  const visible = selected ? [selected] : features.filter((item) => item.role === role && (!group || item.group === group));
  const noun = role === "SME" ? "Order" : "Incident";
  const available = selected && picking === selected.id ? choices(selected) : [];
  const choose = (feature: WorkspaceFeature) => {
    if (selected?.id !== feature.id) navigation.navigate(featureRoute(feature));
    setPicking(feature.id);
    focusSection("feature-record-picker");
  };
  // Logistics with no method open: the method groups are the folder tabs (All, then each group).
  const tabs: FolderTab[] = role === "LOGISTICS" && !selected
    ? [{ key: "all", label: "All recovery methods", active: !group, onClick: () => setGroup("") },
      ...methodGroups.map((item): FolderTab => ({ key: item, label: item, active: group === item, onClick: () => setGroup(item) }))]
    : featureTabs({ role, ...navigation });
  return <div className="space-y-4">
    <div>
    <FolderTabs label={role === "SME" ? "Shipping decision features" : "Recovery methods"} tabs={tabs} />
    <FolderPanel>
    <div className={selected ? "" : "grid gap-3 sm:grid-cols-2 xl:grid-cols-3"}>
      {visible.map((feature) => {
        const Icon = feature.icon;
        const progress = examples.progress?.feature === feature.id ? examples.progress : undefined;
        const count = stats?.(feature);
        return <section key={feature.id} className="card flex min-w-0 flex-col gap-3 p-4" aria-label={feature.label}>
          <div className="flex items-start gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-50 text-navy-950"><Icon size={19} aria-hidden="true" /></span>
            <div className="min-w-0"><h3 className="font-black">{selected ? feature.label : <button type="button" className="text-left underline-offset-4 hover:underline" onClick={() => navigation.navigate(featureRoute(feature))}>{feature.label}</button>}</h3>
              {feature.group && <Badge>{feature.group}</Badge>}
            </div>
          </div>
          {/* One description per card; the second line (outcome) repeated it in other words. */}
          <p className="text-sm text-slate-700">{feature.description}</p>
          {feature.situations && <div className="space-y-1">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-600">Handles these situations</p>
            <ul className="flex flex-wrap gap-1" aria-label={`Situations handled by ${feature.label}`}>{feature.situations.map((id) => <li key={id} className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700">{smeConditions[id as keyof typeof smeConditions]?.title ?? `Situation ${id}`}</li>)}</ul>
          </div>}
          {role === "LOGISTICS" && feature.categories && <div className="space-y-1">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-600">Used for</p>
            <ul className="flex flex-wrap gap-1" aria-label={`Incident types that use ${feature.label}`}>{feature.categories.map((item) => <li key={item} className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700">{item}</li>)}</ul>
          </div>}
          {count && <p className="text-sm"><b className="tabular-nums">{count.canUse}</b> open case{count.canUse === 1 ? "" : "s"} can use this · <b className="tabular-nums">{count.chose}</b> already chose it</p>}
          {/* Two buttons side by side in every card, the same in both workspaces. */}
          <div className="mt-auto grid grid-cols-2 gap-2">
            {feature.fixture && <Button data-tour={`example-${feature.id}`} className="w-full px-3" disabled={Boolean(examples.progress && !examples.progress.error)} onClick={() => examples.launch(feature)}>
              {progress && !progress.error ? "Opening example…" : progress?.error ? "Retry Example" : "Try Example"}
            </Button>}
            <Button variant="secondary" className={`w-full px-3 ${feature.fixture ? "" : "col-span-2"}`} onClick={() => choose(feature)}>{count ? `View cases (${count.canUse})` : `Choose ${noun.toLowerCase()}`}</Button>
          </div>
          {progress?.error && <p role="alert" className="text-sm font-semibold text-red-800">{progress.error}</p>}
          {progress && !progress.error && <p role="status" className="text-sm text-slate-600">Finding the saved example and loading its analysis.</p>}
        </section>;
      })}
    </div>
    </FolderPanel>
    </div>
    {selected && picking === selected.id && <section id="feature-record-picker" tabIndex={-1} className="decision-anchor card p-4">
      <h3 className="font-black">{stats ? `Open cases that can use ${selected.label}` : `Choose a matching ${noun.toLowerCase()}`}</h3>
      {available.length ? <ul className="mt-2 divide-y">{available.map((record) => <li key={record.id}>
        <button type="button" className="decision-row" onClick={() => {
          navigation.navigate(featureRoute(selected, record.id));
          focusSection(selected.target);
        }}><strong>{record.reference}</strong><span className="block text-sm text-slate-600">{record.summary}</span></button>
      </li>)}</ul> : <Empty>No saved {noun.toLowerCase()} matches this {stats ? "recovery method" : "feature"}. Try the synthetic example or import a relevant record.</Empty>}
    </section>}
  </div>;
}

export function FilterChips({ label, value, options, choose }: {
  label: string; value: string; options: Array<[string, string, number]>; choose: (filter: string) => void;
}) {
  return <div className="no-scrollbar flex gap-2 overflow-x-auto sm:flex-wrap sm:overflow-visible" aria-label={label}>
    {/* Compact so a full set fits on one line; a filter with nothing in it is greyed out (still clickable).
        On a phone the chips stay on one line and scroll sideways instead of wrapping into four rows. */}
    {options.map(([filter, title, count]) => <Button key={filter} variant={filter === value ? "primary" : "secondary"} aria-pressed={filter === value} onClick={() => choose(filter)}
      className={`min-h-10 shrink-0 whitespace-nowrap px-3 py-1.5 text-sm ${count === 0 && filter !== value ? "text-slate-400 shadow-none" : ""}`}>{title} <span className="tabular-nums">{count}</span></Button>)}
  </div>;
}

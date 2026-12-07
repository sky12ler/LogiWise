"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { featureRoute, features, getFeature, type WorkspaceFeature, type WorkspaceNavigation, type WorkspaceRole } from "@/lib/workspace-navigation";
import { methodGroups } from "@/lib/recovery-methods";
import { smeConditions } from "@/lib/sme-conditions";
import { Badge, Button, Empty, focusSection } from "./ui";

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

export function FeatureTabs({ role, route, navigate, booked }: { role: WorkspaceRole; booked?: boolean } & WorkspaceNavigation) {
  return <div className="flex flex-wrap gap-2" aria-label={role === "SME" ? "Shipping decision features" : "Recovery methods"}>
    <Button variant={route.feature ? "secondary" : "primary"} aria-pressed={!route.feature} onClick={() => navigate({ view: route.view })}>All {role === "SME" ? "features" : "recovery methods"}</Button>
    {role === "SME" && features.filter((item) => item.role === role).map((item) => <Button key={item.id}
      data-tour={item.tourTarget} variant={route.feature === item.id ? "primary" : "secondary"} aria-pressed={route.feature === item.id}
      onClick={() => {
        const record = item.orderScope === "booked" && !booked ? undefined : route.record;
        navigate(featureRoute(item, record));
        if (record) focusSection(item.target);
      }}>{item.label}</Button>)}
  </div>;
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
  return <div className="space-y-4">
    <FeatureTabs role={role} {...navigation} />
    {role === "LOGISTICS" && !selected && <div className="flex flex-wrap gap-2" aria-label="Filter recovery methods">
      <Button variant={!group ? "primary" : "secondary"} aria-pressed={!group} onClick={() => setGroup("")}>All</Button>
      {methodGroups.map((item) => <Button key={item} variant={group === item ? "primary" : "secondary"} aria-pressed={group === item} onClick={() => setGroup(item)}>{item}</Button>)}
    </div>}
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
          <p className="text-sm text-slate-700">{feature.description}</p>
          <p className="text-sm text-slate-600">{feature.outcome}</p>
          {feature.situations && <div className="space-y-1">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-600">Handles these situations</p>
            <ul className="flex flex-wrap gap-1" aria-label={`Situations handled by ${feature.label}`}>{feature.situations.map((id) => <li key={id} className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700">{smeConditions[id as keyof typeof smeConditions]?.title ?? `Situation ${id}`}</li>)}</ul>
          </div>}
          {role === "LOGISTICS" && feature.categories && <div className="space-y-1">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-600">Used for</p>
            <ul className="flex flex-wrap gap-1" aria-label={`Incident types that use ${feature.label}`}>{feature.categories.map((item) => <li key={item} className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700">{item}</li>)}</ul>
          </div>}
          {count && <p className="text-sm"><b className="tabular-nums">{count.canUse}</b> open case{count.canUse === 1 ? "" : "s"} can use this · <b className="tabular-nums">{count.chose}</b> already chose it</p>}
          <div className="mt-auto flex flex-wrap gap-2">
            {feature.fixture && <Button data-tour={`example-${feature.id}`} disabled={Boolean(examples.progress && !examples.progress.error)} onClick={() => examples.launch(feature)}>
              {progress && !progress.error ? "Opening example…" : progress?.error ? "Retry Example" : "Try Example"}
            </Button>}
            <Button variant="secondary" onClick={() => choose(feature)}>{count ? `View cases (${count.canUse})` : `Use Existing ${noun}`}</Button>
          </div>
          {progress?.error && <p role="alert" className="text-sm font-semibold text-red-800">{progress.error}</p>}
          {progress && !progress.error && <p role="status" className="text-sm text-slate-600">Finding the saved example and loading its analysis.</p>}
        </section>;
      })}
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
  return <div className="flex flex-wrap gap-2" aria-label={label}>
    {options.map(([filter, title, count]) => <Button key={filter} variant={filter === value ? "primary" : "secondary"} aria-pressed={filter === value} onClick={() => choose(filter)}>{title} <span className="tabular-nums">{count}</span></Button>)}
  </div>;
}

"use client";

import { BookOpen, CircleHelp, Search, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { helpTopics, type GuideRole } from "@/lib/workspace-guide";
import { featureRoute, getFeature, type WorkspaceFeature, type WorkspaceNavigation } from "@/lib/workspace-navigation";
import { GuidedTour } from "./guided-tour";
import { Button } from "./ui";

type Panel = "welcome" | "help" | "tour" | null;
const preferenceKey = (role: GuideRole) => `logiwise-onboarding-v2:${role}`;

function initialPanel(role: GuideRole): Panel {
  try {
    return localStorage.getItem(preferenceKey(role)) || sessionStorage.getItem(preferenceKey(role)) ? null : "welcome";
  } catch {
    return "welcome";
  }
}

export function WorkspaceHelp({ role, navigation, tryExample }: { role: GuideRole; navigation: WorkspaceNavigation; tryExample: (feature: WorkspaceFeature) => void }) {
  const [panel, setPanel] = useState<Panel>(() => initialPanel(role));
  const helpButton = useRef<HTMLButtonElement>(null);
  const remember = (preference: "completed" | "skipped" | "dismissed" | "later" | "started") => {
    try {
      const storage = preference === "later" || preference === "started" ? sessionStorage : localStorage;
      if (preference === "skipped" && storage.getItem(preferenceKey(role)) === "completed") return;
      storage.setItem(preferenceKey(role), preference);
    } catch {
      // The current workspace remains usable when browser storage is disabled.
    }
  };
  const showTour = () => { remember("started"); setPanel("tour"); };
  const close = () => {
    setPanel(null);
    requestAnimationFrame(() => helpButton.current?.focus({ preventScroll: true }));
  };
  const dismissWelcome = (preference: "later" | "dismissed") => { remember(preference); close(); };

  return <>
    <button ref={helpButton} type="button" aria-haspopup="dialog" aria-label="Help" onClick={() => setPanel("help")}
      className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm font-bold text-navy-950 hover:bg-blue-50">
      <CircleHelp size={17} aria-hidden="true" /> Help
    </button>
    {panel === "welcome" && <HelpDialog title="Welcome to LogiWise!" close={() => dismissWelcome("later")}>
      <p className="text-slate-700">Would you like a quick guided tour to learn how this workspace works?</p>
      <div className="mt-5 flex flex-wrap gap-2">
        <Button data-help-initial onClick={showTour}>Start Tour</Button>
        <Button variant="secondary" onClick={() => dismissWelcome("later")}>Maybe Later</Button>
        <Button variant="ghost" onClick={() => dismissWelcome("dismissed")}>Don&apos;t Show Again</Button>
      </div>
    </HelpDialog>}
    {panel === "help" && <HelpDialog title="LogiWise Help Center" close={close} wide>
      <HelpTopics role={role} restart={showTour} openFeature={(feature) => {
        setPanel(null);
        navigation.navigate(featureRoute(feature));
      }} openExample={(feature) => {
        setPanel(null);
        tryExample(feature);
      }} />
    </HelpDialog>}
    {panel === "tour" && <GuidedTour role={role} navigation={navigation} tryExample={tryExample} onClose={(completed) => {
      remember(completed ? "completed" : "skipped");
      close();
    }} />}
  </>;
}

function HelpDialog({ title, children, close, wide }: { title: string; children: ReactNode; close: () => void; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const dismiss = () => { ref.current?.close(); close(); };
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    dialog.querySelector<HTMLElement>("[data-help-initial]")?.focus({ preventScroll: true });
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} aria-labelledby="workspace-help-title"
    className={`guide-modal ${wide ? "guide-help-center" : ""}`}
    onCancel={(event) => { event.preventDefault(); dismiss(); }}
    onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); dismiss(); } }}>
    <div className="flex items-center justify-between gap-2">
      <h2 id="workspace-help-title" className="text-xl font-black">{title}</h2>
      <button type="button" aria-label="Close help dialog" onClick={dismiss} className="grid h-11 w-11 shrink-0 place-items-center rounded-lg hover:bg-blue-50"><X size={20} aria-hidden="true" /></button>
    </div>
    {children}
  </dialog>;
}

function HelpTopics({ role, restart, openFeature, openExample }: {
  role: GuideRole; restart: () => void; openFeature: (feature: WorkspaceFeature) => void; openExample: (feature: WorkspaceFeature) => void;
}) {
  const [query, setQuery] = useState("");
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const sections = helpTopics.map(({ category, topics }) => ({ category, topics: topics.filter(([title, text]) =>
    words.every((word) => `${category} ${title} ${text}`.toLowerCase().includes(word))) })).filter(({ topics }) => topics.length);
  return <div className="mt-2 space-y-4">
    <div className="flex flex-wrap items-center gap-2"><Button variant="secondary" onClick={restart}>Restart Guided Tour</Button>
      <a className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-bold underline underline-offset-2" href="/docs/logiwise-v6-team-user-manual.pdf" target="_blank" rel="noopener noreferrer">
        <BookOpen aria-hidden="true" size={17} /> Team User Manual (PDF)
      </a>
    </div>
    <label className="relative block">
      <span className="sr-only">Search help topics</span><Search className="absolute left-3 top-3.5 text-slate-500" size={17} aria-hidden="true" />
      <input data-help-initial className="field pl-9" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search help topics" />
    </label>
    {words.length > 0 && <p role="status" className="text-sm text-slate-600">{sections.reduce((count, { topics }) => count + topics.length, 0)} matching topics</p>}
    {sections.length ? sections.map(({ category, topics }) => <section key={category} className="rounded-xl border border-slate-200 p-3">
      <h3 className="font-black">{category}</h3>
      {topics.map(([title, text, id]) => {
        const feature = getFeature(role, id);
        return <details key={title} className="border-b border-slate-100 last:border-0">
          <summary className="cursor-pointer py-2.5 text-sm font-bold">{title}</summary>
          <p className="pb-3 text-sm leading-relaxed text-slate-700">{text}</p>
          {feature && <div className="flex flex-wrap gap-2 pb-3">
            <Button variant="secondary" onClick={() => openFeature(feature)}>Open feature</Button>
            <Button variant="ghost" onClick={() => openExample(feature)}>Try related example</Button>
          </div>}
        </details>;
      })}
    </section>) : <p className="rounded-xl bg-slate-50 p-3 text-sm">No topics match your search. Try a feature name such as courier, driver or approval.</p>}
  </div>;
}

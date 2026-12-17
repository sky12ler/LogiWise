"use client";

import { BookOpen, Search, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { helpTopics, type GuideRole } from "@/lib/workspace-guide";
import { featureRoute, getFeature, type WorkspaceFeature, type WorkspaceNavigation } from "@/lib/workspace-navigation";
import { GuidedTour } from "./guided-tour";
import { Button } from "./ui";

type Panel = "welcome" | "help" | "tour" | null;
const openers = new Set<() => void>();
/** Opens the Help Center from anywhere (the sidebar button). The dialogs and the tour dock stay outside the sidebar. */
export function openWorkspaceHelp() { openers.forEach((open) => open()); }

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
  const returnFocus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const open = () => { returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; setPanel("help"); };
    openers.add(open);
    return () => { openers.delete(open); };
  }, []);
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
    requestAnimationFrame(() => returnFocus.current?.focus({ preventScroll: true }));
  };
  const dismissWelcome = (preference: "later" | "dismissed") => { remember(preference); close(); };

  return <>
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
    // Like the AI chat: a click on the blurred backdrop (outside the dialog box) closes it.
    onClick={(event) => {
      if (event.target !== event.currentTarget) return;
      const box = event.currentTarget.getBoundingClientRect();
      const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
      if (!inside) dismiss();
    }}
    onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); dismiss(); } }}>
    <div className="flex items-center justify-between gap-2">
      <h2 id="workspace-help-title" className="text-xl font-black">{title}</h2>
      <button type="button" aria-label="Close help dialog" onClick={dismiss} className="grid h-11 w-11 shrink-0 place-items-center rounded-lg hover:bg-blue-50"><X size={20} aria-hidden="true" /></button>
    </div>
    {children}
  </dialog>;
}

/**
 * Wide two-pane layout, so the help fits on one screen instead of one long scroll: categories on the left (only this
 * workspace's own category, not the other role's), the chosen category's topics on the right as cards with their text
 * shown. A search looks across every category.
 */
function HelpTopics({ role, restart, openFeature, openExample }: {
  role: GuideRole; restart: () => void; openFeature: (feature: WorkspaceFeature) => void; openExample: (feature: WorkspaceFeature) => void;
}) {
  const [query, setQuery] = useState("");
  const other = role === "SME" ? "Logistics" : "SME";
  const categories = helpTopics.filter(({ category }) => category !== other);
  const [chosen, setChosen] = useState(categories[0]?.category ?? "");
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const sections = words.length
    ? categories.map(({ category, topics }) => ({ category, topics: topics.filter(([title, text]) =>
      words.every((word) => `${category} ${title} ${text}`.toLowerCase().includes(word))) })).filter(({ topics }) => topics.length)
    : categories.filter(({ category }) => category === chosen);
  const found = sections.reduce((count, { topics }) => count + topics.length, 0);
  return <div className="mt-3 flex min-h-0 flex-1 flex-col gap-3">
    <div className="flex flex-wrap items-center gap-2">
      <label className="relative min-w-[14rem] flex-1">
        <span className="sr-only">Search help topics</span><Search className="absolute left-3 top-3.5 text-slate-500" size={17} aria-hidden="true" />
        <input data-help-initial className="field pl-9" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search help topics" />
      </label>
      <Button variant="secondary" onClick={restart}>Restart Guided Tour</Button>
      <a className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-bold underline underline-offset-2" href="/docs/logiwise-v6-team-user-manual.pdf" target="_blank" rel="noopener noreferrer">
        <BookOpen aria-hidden="true" size={17} /> User Manual (PDF)
      </a>
    </div>
    <div className="grid min-h-0 flex-1 gap-3 md:grid-cols-[13rem_minmax(0,1fr)]">
      <nav aria-label="Help categories" className="flex gap-1 overflow-x-auto md:flex-col md:overflow-y-auto">
        {categories.map(({ category, topics }) => {
          const current = !words.length && category === chosen;
          return <button key={category} type="button" aria-pressed={current} onClick={() => { setQuery(""); setChosen(category); }}
            className={`flex shrink-0 items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm font-bold transition ${current ? "bg-brand-500 text-white" : "text-slate-700 hover:bg-slate-100"}`}>
            {category}<span className={`tabular-nums text-xs ${current ? "text-white" : "text-slate-500"}`}>{topics.length}</span>
          </button>;
        })}
      </nav>
      <div className="min-h-0 min-w-0 space-y-3 overflow-y-auto overscroll-contain pr-1">
        {words.length > 0 && <p role="status" className="text-sm text-slate-600">{found} matching topic{found === 1 ? "" : "s"}</p>}
        {sections.length ? sections.map(({ category, topics }) => <section key={category} aria-label={category}>
          {words.length > 0 && <h3 className="mb-2 font-black">{category}</h3>}
          <ul className="grid gap-2 lg:grid-cols-2">{topics.map(([title, text, id]) => {
            const feature = getFeature(role, id);
            return <li key={title} className="flex flex-col gap-1 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
              <p className="font-bold">{title}</p>
              <p className="leading-relaxed text-slate-700">{text}</p>
              {/* Real buttons with a border, so they read as buttons before any hover. */}
              {feature && <div className="mt-auto flex flex-wrap gap-2 pt-1">
                <Button variant="secondary" className="min-h-9 px-3 py-1" onClick={() => openFeature(feature)}>Open feature</Button>
                <Button variant="secondary" className="min-h-9 px-3 py-1" onClick={() => openExample(feature)}>Try example</Button>
              </div>}
            </li>;
          })}</ul>
        </section>) : <p className="rounded-xl bg-slate-50 p-3 text-sm">No topics match your search. Try a feature name such as courier, driver or approval.</p>}
      </div>
    </div>
  </div>;
}

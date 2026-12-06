"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { guideExample, guideSteps, type GuideRole } from "@/lib/workspace-guide";
import { featureRoute, getFeature, type WorkspaceFeature, type WorkspaceNavigation } from "@/lib/workspace-navigation";
import { Button } from "./ui";

function findTarget(name?: string) {
  if (!name) return undefined;
  const target = document.querySelector<HTMLElement>(`[data-tour="${name}"]`);
  return target && target.getClientRects().length > 0 && getComputedStyle(target).visibility !== "hidden" ? target : undefined;
}

export function GuidedTour({ role, onClose, navigation, tryExample }: {
  role: GuideRole; onClose: (completed: boolean) => void; navigation: WorkspaceNavigation; tryExample: (feature: WorkspaceFeature) => void;
}) {
  const steps = guideSteps[role];
  const [index, setIndex] = useState(0);
  const [targetPresent, setTargetPresent] = useState(false);
  const [targetDisabled, setTargetDisabled] = useState(false);
  const [relatedPresent, setRelatedPresent] = useState(false);
  const [showRelated, setShowRelated] = useState(false);
  const [retryPresent, setRetryPresent] = useState(false);
  const [dock, setDock] = useState<"top" | "bottom">("bottom");
  const step = steps[index];
  const feature = getFeature(role, guideExample[role]);
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const last = index === steps.length - 1;
  const goToStep = useEffectEvent(() => {
    if (step.view) {
      if (navigation.route.view !== step.view) navigation.navigate({ view: step.view });
    } else if (step.sample && feature && (navigation.route.view !== feature.destination ||
        !navigation.route.record && navigation.route.feature !== feature.id)) {
      navigation.navigate(featureRoute(feature));
    }
  });
  useEffect(() => { goToStep(); }, [index]);

  useEffect(() => {
    let target: HTMLElement | undefined;
    let frame = 0;
    let recenter = false;
    const update = () => {
      const primary = findTarget(step.target);
      const related = findTarget(step.related);
      const candidate = (showRelated ? related || primary : primary || related);
      if (target !== candidate) {
        target?.removeAttribute("data-guide-highlight");
        target = candidate;
        target?.setAttribute("data-guide-highlight", "");
        recenter = true;
      }
      if (recenter) target?.scrollIntoView({ block: "center", inline: "nearest" });
      recenter = false;
      setTargetPresent(Boolean(candidate));
      setTargetDisabled(Boolean(primary?.matches(":disabled, [aria-disabled='true']")));
      setRelatedPresent(Boolean(related));
      setRetryPresent(role === "LOGISTICS" && Boolean(findTarget("logistics-retry")));
      const rect = target?.getBoundingClientRect();
      const panelHeight = panel.current?.offsetHeight || 0;
      setDock(rect && rect.bottom + panelHeight + 16 > window.innerHeight && rect.top > panelHeight + 72 ? "top" : "bottom");
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    const viewportResize = () => { recenter = true; schedule(); };
    const mutation = new MutationObserver(schedule);
    const resize = new ResizeObserver(schedule);
    mutation.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "open", "class", "disabled"] });
    if (panel.current) resize.observe(panel.current);
    window.addEventListener("resize", viewportResize);
    window.addEventListener("scroll", schedule, { passive: true });
    update();
    heading.current?.focus({ preventScroll: true });
    return () => {
      mutation.disconnect();
      resize.disconnect();
      window.removeEventListener("resize", viewportResize);
      window.removeEventListener("scroll", schedule);
      cancelAnimationFrame(frame);
      target?.removeAttribute("data-guide-highlight");
    };
  }, [step, role, showRelated]);

  useEffect(() => {
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && !document.querySelector("dialog:modal") &&
        !(event.target instanceof Element && event.target.closest(".logiwise-chat-panel"))) onClose(false);
    };
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [onClose]);

  const changeStep = (index: number) => {
    setShowRelated(false);
    setIndex(index);
  };
  const showExampleButton = step.sample && feature && !navigation.route.record && !targetPresent;
  return createPortal(<section ref={panel} role="dialog" aria-modal="false" aria-labelledby="tour-title" aria-describedby="tour-description"
    className="guide-dock" data-dock={dock}>
    <div className="guide-dock-content">
      <p className="text-sm font-semibold text-orange-800">Guided tour · {index + 1} of {steps.length}</p>
      <h2 id="tour-title" ref={heading} tabIndex={-1} className="text-lg font-black">{step.title}</h2>
      <p id="tour-description" className="mt-1 text-sm text-slate-700">{step.text}</p>
      {!targetPresent && !step.view && <p className="mt-2 text-sm text-slate-700">{step.missing || "This highlight appears when its example or supporting evidence loads. You can continue at any time."}</p>}
      {targetDisabled && <p role="status" className="mt-2 text-sm">Check the progress shown in the workspace. You can continue at any time.</p>}
      <div className="mt-1 flex flex-wrap gap-1">
        {showExampleButton && <Button variant="secondary" onClick={() => {
          const control = findTarget(`example-${feature.id}`);
          if (control) control.click();
          else tryExample(feature);
        }}>Try Example</Button>}
        {step.sample && retryPresent && <Button variant="secondary" onClick={() => findTarget("logistics-retry")?.click()}>Retry operational evidence</Button>}
        {targetPresent && relatedPresent && !step.view && <Button variant="ghost" onClick={() => setShowRelated(!showRelated)}>
          {showRelated ? "Show main highlight" : "Show related evidence"}
        </Button>}
      </div>
    </div>
    <div className="guide-dock-controls">
      <Button variant="ghost" onClick={() => onClose(false)}>Skip Tour</Button>
      <div className="flex gap-1">
        <Button variant="secondary" disabled={index === 0} onClick={() => changeStep(index - 1)}>Back</Button>
        <Button onClick={() => last ? onClose(true) : changeStep(index + 1)}>{last ? "Finish" : "Next"}</Button>
      </div>
    </div>
  </section>, document.body);
}

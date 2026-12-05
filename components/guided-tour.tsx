"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { guideSampleEvent, guideSteps, type GuideRole, type GuideSampleRequest } from "@/lib/workspace-guide";
import { Button } from "./ui";

function findTarget(name?: string) {
  if (!name) return undefined;
  const target = document.querySelector<HTMLElement>(`[data-tour="${name}"]`);
  return target && target.getClientRects().length > 0 && getComputedStyle(target).visibility !== "hidden" ? target : undefined;
}

export function GuidedTour({ role, onClose, navigate }: {
  role: GuideRole; onClose: (completed: boolean) => void; navigate: (id: string) => void;
}) {
  const steps = guideSteps[role];
  const [index, setIndex] = useState(0);
  const [targetPresent, setTargetPresent] = useState(false);
  const [targetDisabled, setTargetDisabled] = useState(false);
  const [relatedPresent, setRelatedPresent] = useState(false);
  const [showRelated, setShowRelated] = useState(false);
  const [retryPresent, setRetryPresent] = useState(false);
  const [dock, setDock] = useState<"top" | "bottom">("bottom");
  const [samplePending, setSamplePending] = useState(false);
  const [sampleError, setSampleError] = useState("");
  const step = steps[index];
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const sampleRequest = useRef<AbortController | null>(null);
  const last = index === steps.length - 1;

  useEffect(() => {
    let target: HTMLElement | undefined;
    let frame = 0;
    let recenter = false;
    const update = () => {
      const primary = findTarget(step.target);
      const related = findTarget(step.related);
      const candidate = showRelated && related ? related : primary;
      if (target !== candidate) {
        target?.removeAttribute("data-guide-highlight");
        target = candidate;
        target?.setAttribute("data-guide-highlight", "");
        recenter = true;
      }
      if (recenter) target?.scrollIntoView({ block: "center", inline: "nearest" });
      recenter = false;
      setTargetPresent(Boolean(primary));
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

  useEffect(() => () => sampleRequest.current?.abort(), []);
  useEffect(() => {
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && !document.querySelector("dialog:modal") &&
        !(event.target instanceof Element && event.target.closest(".logiwise-chat-panel"))) onClose(false);
    };
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [onClose]);

  const changeStep = (value: number) => {
    sampleRequest.current?.abort();
    setSamplePending(false);
    setSampleError("");
    setShowRelated(false);
    setIndex(value);
  };

  const openSample = () => {
    sampleRequest.current?.abort();
    const request = new AbortController();
    const message = role === "SME" ? "The sample order is unavailable. You can choose an unbooked order from the queue." : "The breakdown example is unavailable. You can retry or select another incident.";
    sampleRequest.current = request;
    setSampleError("");
    setSamplePending(true);
    const timer = window.setTimeout(() => {
      setSamplePending(false);
      setSampleError(message);
      request.abort();
    }, 12000);
    request.signal.addEventListener("abort", () => window.clearTimeout(timer), { once: true });
    window.dispatchEvent(new CustomEvent<GuideSampleRequest>(guideSampleEvent, {
      detail: {
        role, signal: request.signal, respond: ({ error }) => {
          if (request.signal.aborted) return;
          request.abort();
          setSamplePending(false);
          setSampleError(error || "");
        },
      },
    }));
  };

  const openWorkspaceSection = () => {
    if (step.open === "import") navigate(role === "SME" ? "orders" : "overview");
    else navigate(role === "SME" ? "exception-center" : "incident-queue");
  };
  const sampleLabel = role === "SME" ? "Open sample unbooked order" : "Open sample breakdown";
  return createPortal(<section ref={panel} role="dialog" aria-modal="false" aria-labelledby="tour-title" aria-describedby="tour-description"
    className="guide-dock" data-dock={dock}>
    <div className="guide-dock-content">
      <p className="text-sm font-semibold text-orange-800">Guided tour · {index + 1} of {steps.length}</p>
      <h2 id="tour-title" ref={heading} tabIndex={-1} className="text-lg font-black">{step.title}</h2>
      <p id="tour-description" className="mt-1 text-sm text-slate-700">{step.text}</p>
      {!targetPresent && step.missing && <p className="mt-2 text-sm text-slate-700">{step.missing}</p>}
      {targetDisabled && <p role="status" className="mt-2 text-sm">This control is temporarily unavailable. Check the status shown in the workspace or continue the tour.</p>}
      {sampleError && <p role="alert" className="mt-2 text-sm font-semibold text-red-800">{sampleError}</p>}
      {samplePending && <p role="status" className="mt-2 text-sm">Opening sample records…</p>}
      <div className="mt-1 flex flex-wrap gap-1">
        {!targetPresent && step.open && <Button variant="secondary" onClick={openWorkspaceSection}>{step.open === "import" ? "Open import tools" : "Open priority queue"}</Button>}
        {!targetPresent && step.sample && <Button variant="secondary" disabled={samplePending} onClick={openSample}>{sampleError ? "Retry sample" : sampleLabel}</Button>}
        {!targetPresent && step.sample && retryPresent && <Button variant="secondary" onClick={() => findTarget("logistics-retry")?.click()}>Retry recovery data</Button>}
        {relatedPresent && <Button variant="ghost" onClick={() => setShowRelated(!showRelated)}>
          {showRelated ? "Show main control" : step.target === "seller-compare" ? "Show comparison results" : step.target === "logistics-resources" ? "Show feasibility" : "Show customer draft"}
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

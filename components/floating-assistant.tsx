"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Bot, LoaderCircle, Maximize2, MessageCircle, Minimize2, Minus, Send, Sparkles, X } from "lucide-react";
import { earlierQuestions, type AssistantProvider, type AssistantRecord, type AssistantTurn, type AssistantWorkspace } from "@/lib/assistant-types";

const copy = {
  SME: {
    title: "LogiWise Shipping Assistant",
    greeting: "Ask about order readiness, delivery promises, courier options, or estimated contribution. You can ask in English, Bahasa Melayu or 中文.",
    record: "Order",
  },
  LOGISTICS: {
    title: "LogiWise Logistics Assistant",
    greeting: "Ask about incident priority, SLA risk, or the next recovery action. You can ask in English, Bahasa Melayu or 中文.",
    record: "Incident",
  },
};

const providerLabel: Record<AssistantProvider, string> = {
  "deterministic-demo": "Deterministic demo",
  "amazon-bedrock": "Amazon Bedrock",
};

function isProvider(value: unknown): value is AssistantProvider {
  return value === "deterministic-demo" || value === "amazon-bedrock";
}

export function FloatingAssistant({ role, record }: {
  role: AssistantWorkspace;
  record?: AssistantRecord;
}) {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState("");
  const [turns, setTurns] = useState<AssistantTurn[]>([]);
  const [pending, setPending] = useState<number>();
  const [failure, setFailure] = useState<{ turn: AssistantTurn; message: string }>();
  const [provider, setProvider] = useState<AssistantProvider>();
  const request = useRef<AbortController>(null);
  const nextId = useRef(0);
  const launcher = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const history = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const id = useId();
  const workspace = copy[role];

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/assistant", { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((result) => { if (isProvider(result?.provider)) setProvider(result.provider); })
      .catch(() => {});
    return () => {
      controller.abort();
      request.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const compact = window.matchMedia("(max-width: 639px)").matches;
    (compact ? closeButton.current : composer.current)?.focus({ preventScroll: true });
    const viewport = window.visualViewport;
    const update = () => {
      if (!viewport) return;
      panel.current?.style.setProperty("--chat-viewport-height", `${viewport.height}px`);
      panel.current?.style.setProperty("--chat-viewport-top", `${viewport.offsetTop}px`);
      panel.current?.style.setProperty("--chat-viewport-width", `${viewport.width}px`);
      panel.current?.style.setProperty("--chat-viewport-left", `${viewport.offsetLeft}px`);
    };
    update();
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update);
    return () => {
      viewport?.removeEventListener("resize", update);
      viewport?.removeEventListener("scroll", update);
    };
  }, [open]);

  useEffect(() => {
    if (open && history.current) history.current.scrollTop = history.current.scrollHeight;
  }, [open, turns, pending, failure]);

  const close = () => {
    setOpen(false);
    setExpanded(false);
    requestAnimationFrame(() => launcher.current?.focus({ preventScroll: true }));
  };

  async function ask(turn: AssistantTurn) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(turn.id);
    setFailure(undefined);
    try {
      const response = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          context: role,
          question: turn.question,
          selected: turn.record && (turn.record.kind === "quotation" ? { quotationId: turn.record.id }
            : role === "SME" ? { orderId: turn.record.id } : { id: turn.record.id }),
          previousQuestions: earlierQuestions(turns, turn),
        }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || typeof result?.answer !== "string" || !isProvider(result.provider)) {
        throw new Error(result?.error || "Could not reach the assistant. Try again.");
      }
      setProvider(result.provider);
      setTurns((current) => current.map((item) => item.id === turn.id
        ? { ...item, reply: { answer: result.answer, provider: result.provider, blocked: result.blocked === true } }
        : item));
    } catch (error) {
      if (!controller.signal.aborted) setFailure({
        turn,
        message: error instanceof Error && !(error instanceof TypeError) ? error.message : "Could not reach the assistant. Try again.",
      });
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setPending(undefined);
    }
  }

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const question = draft.trim();
    if (question.length < 2 || request.current) return;
    const turn = { id: ++nextId.current, question, record };
    setDraft("");
    setTurns((current) => [...current, turn]);
    void ask(turn);
  }

  const widget = <div onKeyDown={(event) => {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      if (expanded) setExpanded(false);
      else close();
    }
  }}>
    <button ref={launcher} type="button" aria-label={open ? "Minimise LogiWise AI Assistant" : "Open LogiWise AI Assistant"}
      aria-controls={open ? id : undefined} aria-expanded={open} onClick={open ? close : () => setOpen(true)}
      className="logiwise-chat-launcher fixed z-[60] grid h-14 w-14 place-items-center rounded-full bg-brand-500 text-ink shadow-lg shadow-orange-950/20 transition hover:bg-orange-400 motion-safe:hover:-translate-y-1">
      {open ? <Minus aria-hidden="true" /> : <>
        {/* A chat bubble with "AI" inside, plus a sparkle badge, so the button reads as "AI assistant" at a glance. */}
        <span aria-hidden="true" className="relative grid place-items-center">
          <MessageCircle size={34} strokeWidth={2.25} />
          <span className="absolute inset-0 grid place-items-center pb-px text-[11px] font-black leading-none tracking-tight">AI</span>
        </span>
        <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 grid h-5 w-5 place-items-center rounded-full bg-white text-brand-600 shadow ring-2 ring-brand-500">
          <Sparkles size={12} strokeWidth={2.5} />
        </span>
      </>}
    </button>
    {open && expanded && <div aria-hidden="true" onClick={() => setExpanded(false)}
      className="logiwise-chat-backdrop overlay-backdrop fixed inset-0 z-[60]" />}
    {open && <section ref={panel} id={id} role="region" aria-labelledby={`${id}-title`}
      className={`logiwise-chat-panel${expanded ? " is-expanded" : ""} fixed z-[61] flex min-w-0 flex-col overflow-hidden border border-slate-200 bg-surface text-navy-950 shadow-2xl`}>
      <header className="logiwise-chat-header flex shrink-0 items-center gap-2 bg-ink px-4 py-3 text-white dark:bg-slate-200">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-500 text-ink"><Bot size={20} aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <h2 id={`${id}-title`} className="text-sm font-bold sm:text-base">{workspace.title}</h2>
          {provider && <p className="text-xs text-slate-300 dark:text-slate-700">{providerLabel[provider]}</p>}
        </div>
        <button type="button" className="hidden h-11 w-11 shrink-0 place-items-center rounded-lg hover:bg-white/15 sm:grid"
          aria-label={expanded ? "Shrink assistant" : "Expand assistant"} title={expanded ? "Shrink" : "Expand"}
          aria-pressed={expanded} onClick={() => setExpanded((value) => !value)}>
          {expanded ? <Minimize2 size={18} aria-hidden="true" /> : <Maximize2 size={18} aria-hidden="true" />}
        </button>
        <button ref={closeButton} type="button" className="grid h-11 w-11 shrink-0 place-items-center rounded-lg hover:bg-white/15" aria-label="Close assistant" onClick={close}><X size={20} aria-hidden="true" /></button>
      </header>
      {record && <p className="shrink-0 break-words border-b border-orange-100 bg-orange-50 px-4 py-2 text-xs font-semibold">{record.kind === "quotation" ? "Quotation" : workspace.record} {record.reference}</p>}
      <div ref={history} role="log" aria-label="Conversation" className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain bg-slate-50 p-4 text-sm">
        <p className="w-fit max-w-[90%] rounded-2xl rounded-tl-sm border border-slate-200 bg-surface px-3 py-2 leading-relaxed">{workspace.greeting}</p>
        {turns.map((turn) => <div key={turn.id} className="space-y-2">
          <div className="ml-auto w-fit max-w-[90%] rounded-2xl rounded-tr-sm bg-orange-100 px-3 py-2">
            {turn.record && <p className="mb-1 break-words text-xs font-bold text-slate-600">{turn.record.kind === "quotation" ? "Quotation" : workspace.record} {turn.record.reference}</p>}
            <p className="whitespace-pre-wrap break-words leading-relaxed">{turn.question}</p>
          </div>
          {turn.reply && <div className="w-fit max-w-[90%] rounded-2xl rounded-tl-sm border border-slate-200 bg-surface px-3 py-2">
            <p className="mb-1 text-xs font-semibold text-slate-600">{providerLabel[turn.reply.provider]}</p>
            <p className="whitespace-pre-wrap break-words leading-relaxed">{turn.reply.answer}</p>
          </div>}
        </div>)}
        {pending !== undefined && <p role="status" className="flex items-center gap-2 text-slate-600"><LoaderCircle size={16} className="motion-safe:animate-spin" aria-hidden="true" /> Getting a response…</p>}
        {failure && <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-red-800">
          <p role="alert">{failure.message}</p>
          <button type="button" className="min-h-11 font-bold underline" onClick={() => void ask(failure.turn)}>Retry message</button>
        </div>}
      </div>
      <p className="logiwise-chat-disclaimer shrink-0 border-t border-slate-200 bg-surface px-4 py-1.5 text-xs text-slate-600">Answers are written by AI and may be wrong. Check before acting.</p>
      <form className="logiwise-chat-form flex shrink-0 items-end gap-2 border-t border-slate-200 p-3" onSubmit={send}>
        <textarea ref={composer} className="min-h-11 min-w-0 flex-1 resize-none rounded-xl border border-slate-300 px-3 py-2 text-base"
          rows={2} maxLength={1000} value={draft} onChange={(event) => setDraft(event.target.value)} aria-label="Message LogiWise"
          placeholder="Ask a question…" onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }} />
        <button type="submit" aria-label="Send message" disabled={pending !== undefined || draft.trim().length < 2}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-500 text-ink enabled:hover:bg-orange-400 disabled:opacity-45"><Send size={19} aria-hidden="true" /></button>
      </form>
    </section>}
  </div>;

  return widget;
}

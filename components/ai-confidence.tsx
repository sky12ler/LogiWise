"use client";

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import type { SourceResult } from "@/lib/agents/recommendation-check";
import type { ConfidenceOutcome } from "@/lib/ai-confidence";
import { Badge, Button } from "./ui";

export type ConfidenceState = { loading: boolean; outcome?: ConfidenceOutcome; retry: () => void };

/** Asks for AI Confidence after the page has loaded. Enabled only while the case is open and has a recommended option. */
/** Checks `optionId`, or the recommended option when it is null. Each option is checked when it is first shown. */
export function useAiConfidence(id: string, updatedAt: string, enabled: boolean, optionId: string | null = null): ConfidenceState | null {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ revision: string; outcome?: ConfidenceOutcome }>();
  const revision = `${id}:${optionId ?? ""}:${updatedAt}:${attempt}`;
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    async function load() {
      let outcome: ConfidenceOutcome | undefined = { status: "NOT_CHECKED", message: "The AI check is unavailable. Try again." };
      try {
        const response = await fetch(`/api/incidents/${encodeURIComponent(id)}/ai-confidence${optionId ? `?option=${encodeURIComponent(optionId)}` : ""}`, { method: "POST", signal: controller.signal });
        const body = await response.json().catch(() => null);
        if (response.ok && body?.status === "OK") outcome = { status: "OK", confidence: body.confidence };
        else if (response.ok && body?.status === "NOT_CHECKED") outcome = { status: "NOT_CHECKED", message: body.message };
        else if (response.ok && body?.status === "NOT_NEEDED") outcome = undefined;
      } catch { /* The message above is shown. */ }
      if (!controller.signal.aborted) setResult({ revision, outcome });
    }
    void load();
    return () => controller.abort();
  }, [id, optionId, revision, enabled]);
  if (!enabled) return null;
  const current = result?.revision === revision ? result : undefined;
  if (current && !current.outcome) return null;
  return { loading: !current, outcome: current?.outcome, retry: () => setAttempt((value) => value + 1) };
}

const levelTone = { High: "green", Medium: "orange", Low: "red" } as const;

export function AiConfidenceBadge({ state }: { state: ConfidenceState }) {
  const { outcome } = state;
  if (!outcome) return <Badge tone="purple">AI Confidence: checking…</Badge>;
  if (outcome.status === "NOT_CHECKED") return <Badge>AI Confidence: not checked</Badge>;
  const { level, agree, total, lowBecause } = outcome.confidence;
  return <Badge tone={levelTone[level]}>AI Confidence: {level} · {lowBecause === "CONFLICT" ? "a record conflicts" : `${agree} of ${total} sources agree`}</Badge>;
}

const resultLabel = { AGREES: "Agrees", CONFLICTS: "Conflicts", UNCLEAR: "Not clear", NO_RECORD: "No record" } as const;
const resultTone = { AGREES: "green", CONFLICTS: "red", UNCLEAR: "orange", NO_RECORD: "slate" } as const;
const conflictsFirst = (a: SourceResult, b: SourceResult) => Number(b.result === "CONFLICTS") - Number(a.result === "CONFLICTS");

export function AiConfidenceDetails({ state }: { state: ConfidenceState }) {
  const { outcome } = state;
  return <section className="rounded-lg border border-purple-200 bg-purple-50 p-3" aria-labelledby="ai-confidence-title" aria-live="polite" aria-busy={state.loading}>
    {/* Title and status on the left; "Try again" on the right, like the "AI suggestions" button in the AI analysis box. */}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2"><h5 id="ai-confidence-title" className="font-black text-purple-900">AI Confidence</h5><AiConfidenceBadge state={state} /></div>
      {outcome?.status === "NOT_CHECKED" && <Button variant="secondary" className="min-h-9 shrink-0 px-3 py-1" onClick={state.retry}><RefreshCw aria-hidden="true" className="h-4 w-4" />Try again</Button>}
    </div>
    {!outcome && <p className="mt-1 text-slate-700">A second AI model is comparing this option with the records…</p>}
    {outcome?.status === "NOT_CHECKED" && <p className="mt-1 text-slate-700">{outcome.message}</p>}
    {outcome?.status === "OK" && <>
      {outcome.confidence.lowBecause === "CONFLICT" && <p role="alert" className="mt-2 rounded-lg border border-red-300 bg-red-50 p-2 font-semibold text-red-900">A record conflicts with this option. Check this before you approve.</p>}
      {outcome.confidence.lowBecause === "FEW_RECORDS" && <p className="mt-1 text-orange-900">Not enough records to confirm this option. No conflict was found.</p>}
      <ul className="mt-2 space-y-2">{[...outcome.confidence.sources].sort(conflictsFirst).map((source) => <li key={source.id} className="break-words">
        <span className="flex flex-wrap items-center gap-2"><b>{source.title}</b><Badge tone={resultTone[source.result]}>{resultLabel[source.result]}</Badge></span>
        {source.reason && <span className="block text-slate-800">{source.reason}</span>}
        {source.result === "CONFLICTS" && source.quote && <q className="block text-red-900">{source.quote}</q>}
      </li>)}</ul>
      {outcome.confidence.open > 0 && <p className="mt-2 text-orange-900">{outcome.confidence.open} {outcome.confidence.open === 1 ? "fact is" : "facts are"} still missing or unverified. See AI Incident Assessment.</p>}
      {outcome.confidence.traitRemoved && <p className="mt-2 text-slate-700">A sentence about a person&apos;s gender, race, religion, age, nationality or language, or a customer&apos;s wish about who drives, was left out of this check. LogiWise does not use these.</p>}
      <p className="mt-2 text-xs text-slate-600">A second AI model compared this option with the records. It can be wrong. It does not change the recommendation, and you decide.</p>
    </>}
  </section>;
}

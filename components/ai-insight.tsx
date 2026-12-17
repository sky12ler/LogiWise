"use client";

import { useState } from "react";
import { Sparkles } from "lucide-react";
import type { CaseAnalysisResult } from "@/lib/agents/case-analysis";
import type { ClassifierResult } from "@/lib/agents/incident-classifier";
import { Badge, Button } from "./ui";

type Confidence = "HIGH" | "MEDIUM" | "LOW";
const confidenceTone = (value: Confidence) => value === "HIGH" ? "green" : value === "MEDIUM" ? "orange" : "red";
const confidenceLabel = (value: Confidence) => value.charAt(0) + value.slice(1).toLowerCase();

type State<T> = { loading: boolean; result?: T; fallback?: string; error?: string };

async function post<T>(url: string): Promise<{ ok: true; data: T } | { ok: false; message: string }> {
  try {
    const response = await fetch(url, { method: "POST" });
    const data = await response.json().catch(() => null) as (T & { status?: string; message?: string; error?: string }) | null;
    if (!response.ok || !data) return { ok: false, message: data?.error || "AI analysis is unavailable right now." };
    return { ok: true, data };
  } catch {
    return { ok: false, message: "Couldn't reach the server. Try again." };
  }
}

/** Runs the Nova case analysis for one record. Shared by the standalone panel and the order page's AI analysis box. */
export function useCaseAnalysis(url: string) {
  const [state, setState] = useState<State<CaseAnalysisResult>>({ loading: false });
  const run = async () => {
    setState({ loading: true });
    const reply = await post<{ status: string; analysis?: CaseAnalysisResult; message?: string }>(url);
    if (!reply.ok) return setState({ loading: false, error: reply.message });
    setState(reply.data.status === "OK" && reply.data.analysis ? { loading: false, result: reply.data.analysis } : { loading: false, fallback: reply.data.message || "Showing the rule-based result." });
  };
  return { state, run };
}
export type CaseAnalysis = ReturnType<typeof useCaseAnalysis>;

export function CaseAnalysisButton({ analysis: { state, run }, label = "Run AI analysis" }: { analysis: CaseAnalysis; label?: string }) {
  return <Button variant="secondary" className="min-h-9 shrink-0 px-3 py-1" disabled={state.loading} loading={state.loading} onClick={run}>
    {!state.loading && <Sparkles className="h-4 w-4 text-purple-700" aria-hidden="true" />}{state.result || state.fallback ? "Run again" : label}</Button>;
}

/** The AI's reply: summary, why this priority, risks, suggested order, missing information. Nothing until it has run. */
export function CaseAnalysisResult({ analysis: { state } }: { analysis: CaseAnalysis }) {
  const { result } = state;
  return <>
    {result && <div className="mt-2 space-y-2" aria-live="polite">
      <p className="text-slate-800">{result.summary}</p>
      {result.priorityExplanation && <div><p className="font-semibold">Why this priority</p><p className="text-slate-800">{result.priorityExplanation}</p></div>}
      {result.risks.length > 0 && <div><p className="font-semibold">Risks</p><ul className="list-disc pl-5">{result.risks.map((risk) => <li key={risk}>{risk}</li>)}</ul></div>}
      {result.suggestedOrder.length > 0 && <div><p className="font-semibold">Suggested order for the plan steps</p><ol className="list-decimal pl-5">{result.suggestedOrder.map(({ id, label }) => <li key={id}>{label}</li>)}</ol></div>}
      {result.missingInformation.length > 0 && <div><p className="font-semibold text-orange-900">Missing information</p><ul className="list-disc pl-5 text-orange-900">{result.missingInformation.map((item) => <li key={item}>{item}</li>)}</ul></div>}
      {result.adjustments.length > 0 && <ul className="list-disc pl-5 text-xs text-slate-600">{result.adjustments.map((note) => <li key={note}>{note}</li>)}</ul>}
      <p className="text-xs text-slate-500">Suggested by AI from this record. Priority and steps come from the rules. Nothing has been done yet.</p>
    </div>}
    {state.fallback && <p role="status" className="mt-2 text-slate-700">{state.fallback}</p>}
    {state.error && <p role="alert" className="mt-2 text-red-800">{state.error}</p>}
  </>;
}

/** AI explanation and suggested working order. The rule-based plan above stays the one that runs. */
export function AiCaseAnalysis({ url, title = "AI analysis and action plan" }: { url: string; title?: string }) {
  const analysis = useCaseAnalysis(url);
  const { state } = analysis;
  return <section className="my-4 rounded-xl border border-purple-200 bg-purple-50 p-3 text-sm sm:p-4" aria-labelledby="ai-case-title">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2"><h4 id="ai-case-title" className="text-base font-black text-purple-900">{title}</h4><Badge tone="purple">AI suggestion</Badge></div>
      <CaseAnalysisButton analysis={analysis} />
    </div>
    {!state.result && !state.fallback && !state.error && <p className="mt-1 text-slate-700">Get a plain-language summary, the risks, and a suggested order for the rule-based steps.</p>}
    <CaseAnalysisResult analysis={analysis} />
  </section>;
}

type ClassifyReply = { status: string; suggestion?: ClassifierResult; applicable?: boolean; message?: string };

/** AI category suggestion for an unclassified or conflicting incident. Applying it uses the approved RECLASSIFY action. */
export function AiCategorySuggestion({ incidentId, current, busy, apply }: { incidentId: string; current: string; busy: boolean; apply: (category: string) => void }) {
  const [state, setState] = useState<State<ClassifyReply>>({ loading: false });
  const run = async () => {
    setState({ loading: true });
    const reply = await post<ClassifyReply>(`/api/incidents/${incidentId}/ai-classify`);
    if (!reply.ok) return setState({ loading: false, error: reply.message });
    setState(reply.data.status === "OK" ? { loading: false, result: reply.data } : { loading: false, fallback: reply.data.message || "No AI suggestion is needed for this case." });
  };
  const suggestion = state.result?.suggestion;
  return <div className="mt-2 rounded-lg border border-purple-200 bg-surface p-2">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="font-semibold text-purple-900">The rules could not confirm this category. <Badge tone="purple">AI suggestion</Badge></p>
      <Button variant="secondary" className="min-h-9 px-3 py-1" disabled={state.loading} loading={state.loading} onClick={run}>
        {!state.loading && <Sparkles className="h-4 w-4" aria-hidden="true" />}{state.result ? "Ask again" : "Suggest a category"}</Button>
    </div>
    {suggestion && <div className="mt-2 space-y-1" aria-live="polite">
      <p><span className="font-semibold">{suggestion.category}</span> <Badge tone={confidenceTone(suggestion.confidence)}>Category match: {confidenceLabel(suggestion.confidence)}</Badge></p>
      <p className="text-slate-700">{suggestion.reason}</p>
      {suggestion.evidence.length > 0 && <ul className="list-disc pl-5 text-slate-700">{suggestion.evidence.map((quote) => <li key={quote}>&ldquo;{quote}&rdquo;</li>)}</ul>}
      {suggestion.secondaryImpacts.length > 0 && <p className="text-slate-700">Also affects: {suggestion.secondaryImpacts.join(", ")}</p>}
      {state.result?.applicable
        ? <Button variant="secondary" disabled={busy} onClick={() => apply(suggestion.category)}>Reclassify as {suggestion.category}</Button>
        : <p className="text-xs text-slate-600">{suggestion.category === current ? "AI agrees with the recorded category." : "Not confident enough to suggest a change. Review the case manually."}</p>}
    </div>}
    {state.fallback && <p role="status" className="mt-2 text-slate-700">{state.fallback}</p>}
    {state.error && <p role="alert" className="mt-2 text-red-800">{state.error}</p>}
  </div>;
}

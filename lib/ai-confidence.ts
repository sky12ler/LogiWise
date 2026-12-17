import { checkerConfig } from "./ai/bedrock";
import { takeAiSlot } from "./ai/rate-limit";
import { recommendationCheck, type AiConfidence, type RecommendationFacts } from "./agents/recommendation-check";
import { runAgent, type AgentDeps } from "./agents/run-agent";

/** The check runs when a case is opened, so it allows more requests than the features a person starts with a click. */
export const confidenceLimit = { requests: 20, windowMs: 60_000 };
const keepMs = 10 * 60_000;
const maxEntries = 200;
/** In memory, per server process. The AWS account allows 50 checker requests a minute for everyone together. */
const results = new Map<string, { at: number; confidence: AiConfidence }>();

export type ConfidenceOutcome = { status: "OK"; confidence: AiConfidence } | { status: "NOT_CHECKED"; message: string };

const messages = {
  AI_OFF: "Live AI is off.",
  RATE_LIMITED: "Too many AI checks right now. Try again in a minute.",
  TIMEOUT: "The AI check took too long. Try again.",
  INVALID_OUTPUT: "The AI could not check this record, or the safety filter stopped it. Compare the sources yourself.",
  MODEL_ERROR: "The AI check is busy or unavailable. Try again in a minute.",
} as const;
const notChecked = (reason: keyof typeof messages): ConfidenceOutcome => ({ status: "NOT_CHECKED", message: messages[reason] });

/** Clock times and minutes left change every minute but not the case, so they do not force a new AI call. */
const steady = (text: string | null) => text?.replace(/\d{1,2}:\d{2}|\d+(?=\s*min\b)/g, "#") ?? null;

export function factsKey(id: string, facts: RecommendationFacts) {
  const { REPORT, TRACKING, RESOURCES, DEADLINE } = facts.sources;
  return JSON.stringify([id, facts.option, facts.open, REPORT, TRACKING, steady(RESOURCES), steady(DEADLINE)]);
}

/** Read-only: nothing is saved in the database. */
export async function aiConfidence(id: string, facts: RecommendationFacts, client: string, signal: AbortSignal, deps: AgentDeps = {}, now = Date.now()): Promise<ConfidenceOutcome> {
  const config = deps.config === undefined ? checkerConfig() : deps.config;
  if (!config) return notChecked("AI_OFF");
  const key = factsKey(id, facts);
  const saved = results.get(key);
  if (saved && now - saved.at < keepMs) return { status: "OK", confidence: saved.confidence };
  if (takeAiSlot(`confidence:${client}`, now, confidenceLimit)) return notChecked("RATE_LIMITED");
  const outcome = await runAgent(recommendationCheck, facts, signal, { ...deps, config });
  if (outcome.status !== "OK") return notChecked(outcome.reason);
  if (results.size >= maxEntries) results.clear();
  results.set(key, { at: now, confidence: outcome.result });
  return { status: "OK", confidence: outcome.result };
}

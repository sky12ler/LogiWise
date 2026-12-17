import { checkerConfig } from "./ai/bedrock";
import { takeAiSlot } from "./ai/rate-limit";
import { recommendationCheck, withoutTraits, type AiConfidence, type RecommendationFacts } from "./agents/recommendation-check";
import { runAgent, type AgentDeps } from "./agents/run-agent";

/** The check runs when a case is opened, so it allows more requests than the features a person starts with a click. */
export const confidenceLimit = { requests: 20, windowMs: 60_000 };
const keepMs = 10 * 60_000;
const maxEntries = 200;
/** The second check must also finish before API Gateway ends the request at 29 seconds. */
const secondCheckMs = 10_000;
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
const steady = (text: string | null) => text?.replace(/\d{1,2}:\d{2}|\d+(?=\s*(?:min|h|days?)\b)/g, "#") ?? null;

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
  const first = await runAgent(recommendationCheck, facts, signal, { ...deps, config });
  if (first.status !== "OK") return notChecked(first.reason);
  let { confidence } = first.result;
  // A sentence about a personal trait must not lower the level. Unless there is also a real conflict, check again without it.
  const cleaned = confidence.lowBecause === "CONFLICT" ? null : withoutTraits(facts, first.result.traits);
  if (cleaned) {
    const second = await runAgent({ ...recommendationCheck, timeoutMs: secondCheckMs }, cleaned, signal, { ...deps, config });
    if (second.status !== "OK") return notChecked(second.reason);
    confidence = { ...second.result.confidence, traitRemoved: true };
  }
  if (results.size >= maxEntries) results.clear();
  results.set(key, { at: now, confidence });
  return { status: "OK", confidence };
}

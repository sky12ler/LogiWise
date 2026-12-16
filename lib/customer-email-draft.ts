import { bedrockConfig } from "./ai/bedrock";
import { takeAiSlot } from "./ai/rate-limit";
import { customerEmail, draftNotices, type EmailFacts } from "./agents/customer-email";
import { runAgent, type AgentDeps } from "./agents/run-agent";

/**
 * Generate reply: asks Bedrock for an email body before the database transaction starts. The caller re-builds the
 * facts inside its transaction and saves the AI body only if they are unchanged; otherwise it uses the template.
 */
export type TemplateReason = "AI_OFF" | "RATE_LIMITED" | "TIMEOUT" | "INVALID_OUTPUT" | "MODEL_ERROR" | "REJECTED";
export type EmailDraftOutcome =
  | { source: "AI"; body: string; facts: EmailFacts }
  | { source: "TEMPLATE"; reason: TemplateReason; detail: string[] };

/** What the page shows after Generate reply. */
export type DraftNotice = { source: "AI" | "TEMPLATE"; notice: string; reason?: TemplateReason; detail?: string[] };

export const templateDraft = (reason: TemplateReason, detail: string[] = []): EmailDraftOutcome => ({ source: "TEMPLATE", reason, detail });

export function draftNotice(outcome: EmailDraftOutcome): DraftNotice {
  return outcome.source === "AI" ? { source: "AI", notice: draftNotices.AI }
    : { source: "TEMPLATE", notice: draftNotices.TEMPLATE, reason: outcome.reason, detail: outcome.detail };
}

export async function draftCustomerEmail(facts: EmailFacts, client: string, signal: AbortSignal, deps: AgentDeps = {}): Promise<EmailDraftOutcome> {
  const config = deps.config === undefined ? bedrockConfig() : deps.config;
  if (!config) return templateDraft("AI_OFF", ["Live AI is off."]);
  // The same per-client AI limit as chat and analysis, with its own key.
  const wait = takeAiSlot(`email:${client}`);
  if (wait) return templateDraft("RATE_LIMITED", [`The AI limit was reached. Try again in ${wait} seconds for an AI draft.`]);
  const outcome = await runAgent(customerEmail, facts, signal, { ...deps, config });
  if (outcome.status !== "OK") return templateDraft(outcome.reason, [outcome.message]);
  if (!outcome.result.ok) {
    console.info("LogiWise AI", { agent: customerEmail.name, outcome: "REJECTED", reasons: outcome.result.reasons.length });
    return templateDraft("REJECTED", outcome.result.reasons);
  }
  return { source: "AI", body: outcome.result.body, facts };
}

/** True when the facts re-built inside the transaction match the ones the AI draft was written from. */
export const sameFacts = (a: EmailFacts, b: EmailFacts) => JSON.stringify(a) === JSON.stringify(b);

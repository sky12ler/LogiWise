import { z } from "zod";
import { bedrockConfig, converse as liveConverse, type Attachment, type BedrockConfig, type Converse } from "../ai/bedrock";

/**
 * An AI agent: one prompt, one output schema, and a finalize step that removes anything the rules do not allow.
 * Agents only suggest. They never write to the database, change a priority band, or run an action.
 */
export type AgentDefinition<Input, Raw, Final> = {
  name: string;
  version: string;
  description: string;
  schema: z.ZodType<Raw>;
  maxTokens: number;
  temperature: number;
  timeoutMs: number;
  system: (input: Input) => string;
  user: (input: Input) => string;
  /** Files sent with the question, such as an uploaded quotation. */
  attachments?: (input: Input) => Attachment[];
  finalize: (raw: Raw, input: Input) => Final;
};

export type AgentMeta = { agent: string; version: string; modelId: string; latencyMs: number; inputTokens?: number; outputTokens?: number };

export type AgentOutcome<Final> =
  | { status: "OK"; result: Final; meta: AgentMeta }
  | { status: "UNAVAILABLE"; reason: "AI_OFF" | "TIMEOUT" | "INVALID_OUTPUT" | "MODEL_ERROR"; message: string };

export type AgentDeps = { config?: BedrockConfig | null; converse?: Converse };

/** JSON Schema for the Bedrock tool. Bedrock does not need the $schema marker. */
export function toolSchema(schema: z.ZodType) {
  const json = z.toJSONSchema(schema) as Record<string, unknown>;
  delete json.$schema;
  return json;
}

const messages = {
  AI_OFF: "Live AI is off. Showing the rule-based result.",
  TIMEOUT: "AI analysis took too long. Showing the rule-based result.",
  INVALID_OUTPUT: "AI returned an unusable answer. Showing the rule-based result.",
  MODEL_ERROR: "AI analysis is unavailable right now. Showing the rule-based result.",
} as const;

function log(entry: Record<string, unknown>) {
  // Metadata only: never log record text or model output.
  console.info("LogiWise AI", entry);
}

export async function runAgent<Input, Raw, Final>(
  agent: AgentDefinition<Input, Raw, Final>, input: Input, signal: AbortSignal, deps: AgentDeps = {},
): Promise<AgentOutcome<Final>> {
  const config = deps.config === undefined ? bedrockConfig() : deps.config;
  if (!config) return { status: "UNAVAILABLE", reason: "AI_OFF", message: messages.AI_OFF };
  const call = deps.converse ?? liveConverse;
  const base = { agent: agent.name, version: agent.version, modelId: config.modelId };
  let response;
  try {
    response = await call(config, {
      system: agent.system(input), user: agent.user(input), attachments: agent.attachments?.(input),
      maxTokens: agent.maxTokens, temperature: agent.temperature, timeoutMs: agent.timeoutMs, signal,
      tool: { name: agent.name, description: agent.description, schema: toolSchema(agent.schema) },
    });
  } catch (problem) {
    const timeout = problem instanceof Error && (problem.name === "TimeoutError" || problem.name === "AbortError");
    const reason = timeout ? "TIMEOUT" : "MODEL_ERROR";
    log({ ...base, outcome: reason, error: problem instanceof Error ? problem.name : "Unknown" });
    return { status: "UNAVAILABLE", reason, message: messages[reason] };
  }
  // The backup model may have answered instead of the main one.
  const meta: AgentMeta = { ...base, modelId: response.modelId ?? config.modelId, latencyMs: response.latencyMs, inputTokens: response.usage.inputTokens, outputTokens: response.usage.outputTokens };
  const parsed = agent.schema.safeParse(response.toolInput);
  if (!parsed.success) {
    log({ ...meta, outcome: "INVALID_OUTPUT", issues: parsed.error.issues.length });
    return { status: "UNAVAILABLE", reason: "INVALID_OUTPUT", message: messages.INVALID_OUTPUT };
  }
  log({ ...meta, outcome: "OK" });
  return { status: "OK", result: agent.finalize(parsed.data, input), meta };
}

/** Shared helpers for finalize steps. */
export const clip = (value: string, max: number) => value.trim().length > max ? `${value.trim().slice(0, max - 1).trimEnd()}…` : value.trim();
export const clipList = (values: string[], count: number, max: number) =>
  [...new Set(values.map((value) => clip(value, max)).filter(Boolean))].slice(0, count);

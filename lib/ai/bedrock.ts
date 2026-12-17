import { BedrockRuntimeClient, ConverseCommand, type ConverseCommandInput } from "@aws-sdk/client-bedrock-runtime";

/** Bedrock settings from the environment. Null means live AI is off and callers use their rule-based result. */
export type BedrockConfig = {
  modelId: string;
  region: string;
  /** Used when the main model is down or too slow. Not set: no switch. */
  backupModelId?: string;
};

function bedrockRegion() {
  // BEDROCK_REGION first: on Lambda AWS_REGION is reserved and names the function's own region.
  return process.env.BEDROCK_REGION?.trim() || process.env.AWS_REGION?.trim() || process.env.AWS_DEFAULT_REGION?.trim();
}

export function bedrockConfig(): BedrockConfig | null {
  if (process.env.AI_PROVIDER !== "bedrock") return null;
  const modelId = process.env.BEDROCK_MODEL_ID?.trim();
  const region = bedrockRegion();
  if (!modelId || !region) return null;
  const backupModelId = process.env.BEDROCK_BACKUP_MODEL_ID?.trim();
  return { modelId, region, ...(backupModelId && backupModelId !== modelId ? { backupModelId } : {}) };
}

/**
 * The second model that checks a recommendation (AI Confidence). It has no backup on purpose: the main model
 * gave false alarms in our tests, so the page shows "not checked" instead. Null means the check is off.
 */
export function checkerConfig(): BedrockConfig | null {
  if (process.env.AI_PROVIDER !== "bedrock") return null;
  const modelId = process.env.BEDROCK_CHECKER_MODEL_ID?.trim();
  const region = bedrockRegion();
  return modelId && region ? { modelId, region } : null;
}

function guardrailConfig() {
  const guardrailIdentifier = process.env.BEDROCK_GUARDRAIL_ID?.trim();
  const guardrailVersion = process.env.BEDROCK_GUARDRAIL_VERSION?.trim();
  if (Boolean(guardrailIdentifier) !== Boolean(guardrailVersion)) throw new Error("Incomplete Bedrock Guardrail configuration");
  return guardrailIdentifier && guardrailVersion ? { guardrailIdentifier, guardrailVersion } : undefined;
}

// One client per region, reused across requests. Credentials come from the default AWS chain
// (AWS_PROFILE locally, the instance or Lambda role when deployed).
const clients = new Map<string, BedrockRuntimeClient>();
function client(region: string) {
  let existing = clients.get(region);
  if (!existing) {
    existing = new BedrockRuntimeClient({ region, maxAttempts: 2 });
    clients.set(region, existing);
  }
  return existing;
}

/** A file the model reads with the question. PDFs are read as text plus their images; images are read visually. */
export type Attachment =
  | { kind: "document"; format: "pdf"; bytes: Uint8Array }
  | { kind: "image"; format: "png" | "jpeg"; bytes: Uint8Array };

export type ConverseRequest = {
  system: string;
  user: string;
  attachments?: Attachment[];
  maxTokens: number;
  temperature: number;
  timeoutMs: number;
  signal: AbortSignal;
  /** When set, the model must answer by calling this tool, which gives JSON matching the schema. */
  tool?: { name: string; description: string; schema: Record<string, unknown> };
};

export type ConverseResult = {
  text: string;
  toolInput: unknown;
  usage: { inputTokens?: number; outputTokens?: number };
  latencyMs: number;
  /** True when the Guardrail stopped the request or the reply; the text is then the Guardrail's blocked message. */
  blocked?: boolean;
  /** The model that answered: the main model, or the backup. */
  modelId?: string;
};

export type Converse = (config: BedrockConfig, request: ConverseRequest) => Promise<ConverseResult>;

/** One call to one model. request.timeoutMs is the time this call may take. */
const callModel: Converse = async (config, request) => {
  const started = Date.now();
  const guardrail = guardrailConfig();
  const input: ConverseCommandInput = {
    modelId: config.modelId,
    system: [{ text: request.system }],
    messages: [{ role: "user", content: [
      // Bedrock requires a fixed, plain document name; the uploaded file name is never sent to the model.
      ...(request.attachments ?? []).map((file, index) => file.kind === "document"
        ? { document: { format: file.format, name: `document ${index + 1}`, source: { bytes: file.bytes } } }
        : { image: { format: file.format, source: { bytes: file.bytes } } }),
      { text: request.user },
    ] }],
    inferenceConfig: { maxTokens: request.maxTokens, temperature: request.temperature },
    ...(request.tool ? {
      toolConfig: {
        tools: [{ toolSpec: { name: request.tool.name, description: request.tool.description, inputSchema: { json: request.tool.schema as never } } }],
        toolChoice: { tool: { name: request.tool.name } },
      },
    } : {}),
    ...(guardrail ? { guardrailConfig: guardrail } : {}),
  };
  const response = await client(config.region).send(new ConverseCommand(input), {
    abortSignal: AbortSignal.any([request.signal, AbortSignal.timeout(request.timeoutMs)]),
  });
  const content = response.output?.message?.content ?? [];
  return {
    text: content.flatMap((block) => block.text ?? []).join("\n").trim(),
    toolInput: content.find((block) => block.toolUse)?.toolUse?.input,
    usage: { inputTokens: response.usage?.inputTokens, outputTokens: response.usage?.outputTokens },
    latencyMs: Date.now() - started,
    blocked: response.stopReason === "guardrail_intervened",
    modelId: config.modelId,
  };
};

/** After a failure the backup is used first for this long, so users do not wait for a model that is down. */
export const primaryPauseMs = 60_000;
/** The main model's share of the time limit. The rest is kept for the backup. */
const primaryShare = 0.6;
/** Below this limit there is no room for two calls, so the main model keeps all the time. */
const minimumSplitMs = 10_000;
/** Below this the backup would not finish, so it is not called. */
const minimumBackupMs = 3_000;

const serviceErrors = new Set([
  "ThrottlingException", "ServiceUnavailableException", "InternalServerException", "ModelTimeoutException", "ModelNotReadyException",
  "ModelErrorException", "AccessDeniedException", "ResourceNotFoundException",
]);
const connectionErrors = new Set(["ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "ETIMEDOUT", "EAI_AGAIN", "EPIPE"]);

/**
 * Why to switch to the backup, or null when switching cannot help: a request Bedrock calls invalid would fail there too.
 * A Guardrail block is a normal answer, not an error, so it never gets here.
 */
export function switchReason(problem: unknown): string | null {
  if (!(problem instanceof Error)) return null;
  if (problem.name === "TimeoutError" || problem.name === "AbortError") return "TIMEOUT";
  if (serviceErrors.has(problem.name)) return problem.name;
  const code = (problem as Error & { code?: unknown }).code;
  return typeof code === "string" && connectionErrors.has(code) ? code : null;
}

/** Adds the backup model to a single-model call. Both calls use the same request, Guardrail and limits. */
export function withBackupModel(call: Converse, now: () => number = Date.now): Converse {
  // Per main model, in this server process.
  const pausedUntil = new Map<string, number>();
  return async (config, request) => {
    const { backupModelId } = config;
    if (!backupModelId) return call(config, request);
    const started = now();
    const backup = (reason: string, timeoutMs: number) => {
      // Metadata only: never log record text or model output.
      console.info("LogiWise AI backup model", { from: config.modelId, to: backupModelId, reason });
      return call({ modelId: backupModelId, region: config.region }, { ...request, timeoutMs });
    };
    if (started < (pausedUntil.get(config.modelId) ?? 0)) return backup("PAUSED", request.timeoutMs);
    const split = request.timeoutMs >= minimumSplitMs;
    try {
      return await call(config, { ...request, timeoutMs: split ? Math.round(request.timeoutMs * primaryShare) : request.timeoutMs });
    } catch (problem) {
      const reason = request.signal.aborted ? null : switchReason(problem);
      if (!reason) throw problem;
      // A short retry that runs out of time does not show that the model is down.
      if (split || reason !== "TIMEOUT") pausedUntil.set(config.modelId, now() + primaryPauseMs);
      const remaining = request.timeoutMs - (now() - started);
      if (remaining < minimumBackupMs) throw problem;
      return backup(reason, remaining);
    }
  };
}

export const converse: Converse = withBackupModel(callModel);

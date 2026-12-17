import { BedrockRuntimeClient, ConverseCommand, type ConverseCommandInput } from "@aws-sdk/client-bedrock-runtime";

/** Bedrock settings from the environment. Null means live AI is off and callers use their rule-based result. */
export type BedrockConfig = { modelId: string; region: string };

export function bedrockConfig(): BedrockConfig | null {
  if (process.env.AI_PROVIDER !== "bedrock") return null;
  const modelId = process.env.BEDROCK_MODEL_ID?.trim();
  // BEDROCK_REGION first: on Lambda AWS_REGION is reserved and names the function's own region.
  const region = process.env.BEDROCK_REGION?.trim() || process.env.AWS_REGION?.trim() || process.env.AWS_DEFAULT_REGION?.trim();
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
};

export type Converse = (config: BedrockConfig, request: ConverseRequest) => Promise<ConverseResult>;

export const converse: Converse = async (config, request) => {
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
  };
};

import { beforeEach, describe, expect, it, vi } from "vitest";

const send = vi.fn();
vi.mock("@aws-sdk/client-bedrock-runtime", () => ({
  BedrockRuntimeClient: class { send = send; },
  ConverseCommand: class { constructor(public input: Record<string, unknown>) {} },
}));
const { bedrockConfig, checkerConfig, converse: liveConverse, primaryPauseMs, switchReason, withBackupModel } = await import("../lib/ai/bedrock");
type Call = Parameters<typeof withBackupModel>[0];
type Request = Parameters<Call>[1];

const nova = "nova", haiku = "haiku";
const config = { modelId: nova, region: "ap-southeast-1", backupModelId: haiku };
const request = (changes: Partial<Request> = {}): Request =>
  ({ system: "s", user: "u", maxTokens: 100, temperature: 0.2, timeoutMs: 20_000, signal: new AbortController().signal, ...changes });
const failure = (name: string, code?: string) => Object.assign(new Error("PRIVATE RECORD TEXT"), { name, code });
const answer = (modelId: string) => ({ text: "ok", toolInput: undefined, usage: {}, latencyMs: 1, modelId });

/** Nova fails with the given problem after some time; Haiku answers unless it has a problem too. */
function setup(novaProblem: (() => Error) | null, options: { takesMs?: number; haikuProblem?: Error } = {}) {
  let clock = 1_000_000;
  const call = vi.fn<Call>(async ({ modelId }) => {
    if (modelId === nova && novaProblem) { clock += options.takesMs ?? 0; throw novaProblem(); }
    if (modelId === haiku && options.haikuProblem) throw options.haikuProblem;
    return answer(modelId);
  });
  return { call, converse: withBackupModel(call, () => clock), wait: (ms: number) => { clock += ms; }, models: () => call.mock.calls.map(([{ modelId }]) => modelId) };
}

let info: ReturnType<typeof vi.spyOn>;
beforeEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); send.mockReset(); info = vi.spyOn(console, "info").mockImplementation(() => {}); });

describe("backup model", () => {
  it("uses only Nova when it works", async () => {
    const { converse, models } = setup(null);
    expect((await converse(config, request())).modelId).toBe(nova);
    expect(models()).toEqual([nova]);
  });

  it.each(["ThrottlingException", "ServiceUnavailableException", "InternalServerException", "ModelTimeoutException", "ModelNotReadyException",
    "ModelErrorException", "AccessDeniedException", "ResourceNotFoundException", "TimeoutError", "AbortError"])("switches on %s", async (name) => {
    const { converse, models } = setup(() => failure(name));
    expect((await converse(config, request())).modelId).toBe(haiku);
    expect(models()).toEqual([nova, haiku]);
  });

  it("switches on a connection error", async () => {
    const { converse } = setup(() => failure("Error", "ECONNRESET"));
    expect((await converse(config, request())).modelId).toBe(haiku);
  });

  it("does not switch on an invalid request or an unknown error", async () => {
    for (const problem of [failure("ValidationException"), failure("Error")]) {
      const { converse, models } = setup(() => problem);
      await expect(converse(config, request())).rejects.toBe(problem);
      expect(models()).toEqual([nova]);
    }
    expect(switchReason("text")).toBeNull();
  });

  it("does not switch when the user cancelled", async () => {
    const controller = new AbortController();
    const { converse, models } = setup(() => { controller.abort(); return failure("AbortError"); });
    await expect(converse(config, request({ signal: controller.signal }))).rejects.toThrow();
    expect(models()).toEqual([nova]);
  });

  it("does not switch when the Guardrail blocked the text", async () => {
    const call = vi.fn<Call>(async () => ({ ...answer(nova), blocked: true }));
    expect((await withBackupModel(call)(config, request())).blocked).toBe(true);
    expect(call).toHaveBeenCalledTimes(1);
  });

  it("keeps both calls inside the time limit", async () => {
    const { converse, call } = setup(() => failure("TimeoutError"), { takesMs: 12_000 });
    await converse(config, request());
    expect(call.mock.calls.map(([, { timeoutMs }]) => timeoutMs)).toEqual([12_000, 8_000]);
  });

  it("does not call Haiku with less than 3 seconds left", async () => {
    const { converse, models } = setup(() => failure("InternalServerException"), { takesMs: 18_000 });
    await expect(converse(config, request())).rejects.toThrow();
    expect(models()).toEqual([nova]);
  });

  it("gives Nova all of a short limit, and one slow short call does not pause Nova", async () => {
    const { converse, call, models } = setup(() => failure("TimeoutError"), { takesMs: 5_000 });
    await expect(converse(config, request({ timeoutMs: 5_000 }))).rejects.toThrow();
    expect(call.mock.calls[0][1].timeoutMs).toBe(5_000);
    await expect(converse(config, request({ timeoutMs: 5_000 }))).rejects.toThrow();
    expect(models()).toEqual([nova, nova]);
  });

  it("uses Haiku first for 60 seconds with the full time, then tries Nova again", async () => {
    const { converse, call, models, wait } = setup(() => failure("ServiceUnavailableException"));
    await converse(config, request());
    await converse(config, request());
    expect(models()).toEqual([nova, haiku, haiku]);
    expect(call.mock.calls[2][1].timeoutMs).toBe(20_000);
    wait(primaryPauseMs);
    await converse(config, request());
    expect(models().slice(3)).toEqual([nova, haiku]);
  });

  it("fails when both models fail, so the caller shows the rule-based result", async () => {
    const haikuProblem = failure("ThrottlingException");
    const { converse, models } = setup(() => failure("ServiceUnavailableException"), { haikuProblem });
    await expect(converse(config, request())).rejects.toBe(haikuProblem);
    await expect(converse(config, request())).rejects.toBe(haikuProblem);
    expect(models()).toEqual([nova, haiku, haiku]);
  });

  it("works as before when no backup is set", async () => {
    const { converse, call, models } = setup(() => failure("ServiceUnavailableException"));
    await expect(converse({ modelId: nova, region: "r" }, request())).rejects.toThrow();
    expect(models()).toEqual([nova]);
    expect(call.mock.calls[0][1].timeoutMs).toBe(20_000);
  });

  it("logs the models and the reason, never the record or the error text", async () => {
    const { converse } = setup(() => failure("ServiceUnavailableException"));
    await converse(config, request({ user: "PRIVATE RECORD TEXT" }));
    expect(info).toHaveBeenCalledWith("LogiWise AI backup model", { from: nova, to: haiku, reason: "ServiceUnavailableException" });
    expect(JSON.stringify(info.mock.calls)).not.toContain("PRIVATE");
  });

  it("sends the same prompt, limits and Guardrail to both models", async () => {
    vi.stubEnv("BEDROCK_GUARDRAIL_ID", "guard");
    vi.stubEnv("BEDROCK_GUARDRAIL_VERSION", "1");
    send.mockRejectedValueOnce(failure("AccessDeniedException"))
      .mockResolvedValueOnce({ output: { message: { content: [{ text: "Hello" }] } }, stopReason: "end_turn" });
    const result = await liveConverse(config, request());
    expect(result).toMatchObject({ text: "Hello", modelId: haiku, blocked: false });
    const [first, second] = send.mock.calls.map(([command]) => command.input);
    expect(first).toMatchObject({ modelId: nova, guardrailConfig: { guardrailIdentifier: "guard", guardrailVersion: "1" } });
    expect(second).toEqual({ ...first, modelId: haiku });
  });
});

describe("model settings", () => {
  const set = (values: Record<string, string>) => { for (const [key, value] of Object.entries(values)) vi.stubEnv(key, value); };
  it("reads the backup and the checker model", () => {
    set({ AI_PROVIDER: "bedrock", BEDROCK_REGION: "ap-southeast-1", BEDROCK_MODEL_ID: nova, BEDROCK_BACKUP_MODEL_ID: haiku, BEDROCK_CHECKER_MODEL_ID: haiku });
    expect(bedrockConfig()).toEqual(config);
    expect(checkerConfig()).toEqual({ modelId: haiku, region: "ap-southeast-1" });
  });
  it("has no backup when it is empty or the same model, and no checker when AI is off", () => {
    set({ AI_PROVIDER: "bedrock", BEDROCK_REGION: "r", BEDROCK_MODEL_ID: nova, BEDROCK_BACKUP_MODEL_ID: " ", BEDROCK_CHECKER_MODEL_ID: "" });
    expect(bedrockConfig()).toEqual({ modelId: nova, region: "r" });
    expect(checkerConfig()).toBeNull();
    set({ BEDROCK_BACKUP_MODEL_ID: nova });
    expect(bedrockConfig()).not.toHaveProperty("backupModelId");
    set({ AI_PROVIDER: "", BEDROCK_CHECKER_MODEL_ID: haiku });
    expect(checkerConfig()).toBeNull();
  });
});

import { describe, expect, it, vi } from "vitest";
import type { Converse, ConverseResult } from "../lib/ai/bedrock";
import { aiLimit, clientKey, takeAiSlot } from "../lib/ai/rate-limit";
import { caseAnalysis, mentionedBands, type CaseAnalysisInput } from "../lib/agents/case-analysis";
import { classifierTrigger, incidentClassifier, type ClassifierInput } from "../lib/agents/incident-classifier";
import { runAgent, toolSchema } from "../lib/agents/run-agent";

const config = { modelId: "test-model", region: "ap-southeast-1" };
const signal = new AbortController().signal;
const reply = (toolInput: unknown): ConverseResult => ({ text: "", toolInput, usage: { inputTokens: 10, outputTokens: 5 }, latencyMs: 3 });
const quiet = () => vi.spyOn(console, "info").mockImplementation(() => {});

const openCase = { category: "Other", description: "The van broke down near Klang with 3 parcels on board.", shipmentStatus: "In transit", customerImpact: null, status: "OPEN" };

describe("classifier trigger", () => {
  it("runs for cases filed as Other", () => {
    expect(classifierTrigger(openCase)?.trigger).toBe("UNCLASSIFIED");
  });
  it("runs when the description signals a different category than the recorded one", () => {
    expect(classifierTrigger({ ...openCase, category: "Delay", description: "Parcel missing after the hub scan." })).toMatchObject({ trigger: "CONFLICT", ruleSignal: "Missing parcel" });
  });
  it("does not run when the rules agree or the case is resolved", () => {
    expect(classifierTrigger({ ...openCase, category: "Vehicle breakdown" })).toBeNull();
    expect(classifierTrigger({ ...openCase, status: "RESOLVED" })).toBeNull();
  });
});

describe("classifier finalize", () => {
  const input: ClassifierInput = { ...openCase, trigger: "UNCLASSIFIED" };
  it("keeps only quotes that appear in the incident and drops the primary from secondary impacts", () => {
    const result = incidentClassifier.finalize({ category: "Vehicle breakdown", confidence: "HIGH", reason: "Van broke down.", evidence: ["van broke down", "engine fire"], secondaryImpacts: ["Delay", "Vehicle breakdown", "Other"] }, input);
    expect(result.evidence).toEqual(["van broke down"]);
    expect(result.secondaryImpacts).toEqual(["Delay"]);
    expect(result.confidence).toBe("HIGH");
  });
  it("lowers confidence when no quote supports the category", () => {
    const result = incidentClassifier.finalize({ category: "Hub congestion", confidence: "HIGH", reason: "Backlog.", evidence: ["sorting backlog"], secondaryImpacts: [] }, input);
    expect(result.confidence).toBe("LOW");
  });
});

const caseInput: CaseAnalysisInput = {
  workspace: "LOGISTICS", reference: "LOG-01",
  rulePriority: { band: "HIGH", score: 72, reasons: ["SLA at risk"] },
  facts: { category: "Vehicle breakdown" },
  steps: [{ id: "IDENTIFY_LOAD", label: "Verify the affected shipments and load" }, { id: "REASSIGN_DRIVER", label: "Execute the approved driver assignment" }],
  missing: [],
};
const rawCase = { summary: "Van down.", priorityExplanation: "SLA is at risk, so this is HIGH priority.", risks: ["Late delivery"], suggestedOrder: ["IDENTIFY_LOAD", "CALL_POLICE", "REASSIGN_DRIVER", "IDENTIFY_LOAD"], missingInformation: [], confidence: "MEDIUM" as const };

describe("case analysis finalize", () => {
  it("removes step IDs that the rule plan does not contain", () => {
    const result = caseAnalysis.finalize(rawCase, caseInput);
    expect(result.suggestedOrder.map(({ id }) => id)).toEqual(["IDENTIFY_LOAD", "REASSIGN_DRIVER"]);
    expect(result.adjustments).toHaveLength(1);
  });
  it("keeps an explanation that agrees with the rule band and drops one that contradicts it", () => {
    expect(caseAnalysis.finalize(rawCase, caseInput).priorityExplanation).toContain("HIGH priority");
    const contradicting = caseAnalysis.finalize({ ...rawCase, priorityExplanation: "Only one parcel, so the priority is low." }, caseInput);
    expect(contradicting.priorityExplanation).toBeNull();
    expect(contradicting.adjustments.some((note) => note.includes("different band"))).toBe(true);
  });
  it("does not treat other uses of high or low as a priority band", () => {
    expect(mentionedBands("Contribution is low and the cost is high.")).toEqual([]);
    expect(mentionedBands("A medium-priority case; priority is high")).toEqual(["MEDIUM", "HIGH"]);
  });
});

describe("runAgent", () => {
  it("returns AI_OFF without calling the model when Bedrock is not configured", async () => {
    const call = vi.fn<Converse>();
    const outcome = await runAgent(caseAnalysis, caseInput, signal, { config: null, converse: call });
    expect(outcome).toMatchObject({ status: "UNAVAILABLE", reason: "AI_OFF" });
    expect(call).not.toHaveBeenCalled();
  });
  it("forces the agent tool and returns the finalized result", async () => {
    const spy = quiet();
    const call = vi.fn<Converse>().mockResolvedValue(reply(rawCase));
    const outcome = await runAgent(caseAnalysis, caseInput, signal, { config, converse: call });
    expect(outcome.status).toBe("OK");
    if (outcome.status === "OK") {
      expect(outcome.result.suggestedOrder).toHaveLength(2);
      expect(outcome.meta).toMatchObject({ agent: "analyse_case", modelId: "test-model", inputTokens: 10 });
    }
    const request = call.mock.calls[0][1];
    expect(request.tool?.name).toBe("analyse_case");
    expect(request.tool?.schema).not.toHaveProperty("$schema");
    spy.mockRestore();
  });
  it("falls back when the model output does not match the schema", async () => {
    const spy = quiet();
    const outcome = await runAgent(incidentClassifier, { ...openCase, trigger: "UNCLASSIFIED" }, signal, { config, converse: async () => reply({ category: "Alien abduction" }) });
    expect(outcome).toMatchObject({ status: "UNAVAILABLE", reason: "INVALID_OUTPUT" });
    spy.mockRestore();
  });
  it("reports timeouts and model errors separately", async () => {
    const spy = quiet();
    const timeout = Object.assign(new Error("slow"), { name: "TimeoutError" });
    expect(await runAgent(caseAnalysis, caseInput, signal, { config, converse: async () => { throw timeout; } })).toMatchObject({ reason: "TIMEOUT" });
    expect(await runAgent(caseAnalysis, caseInput, signal, { config, converse: async () => { throw new Error("AccessDenied"); } })).toMatchObject({ reason: "MODEL_ERROR" });
    spy.mockRestore();
  });
});

describe("tool schemas and rate limit", () => {
  it("produces object schemas Bedrock accepts", () => {
    for (const agent of [caseAnalysis, incidentClassifier]) {
      const schema = toolSchema(agent.schema);
      expect(schema.type).toBe("object");
      expect(schema).not.toHaveProperty("$schema");
    }
  });
  it("identifies the visitor from the CloudFront header before X-Forwarded-For", () => {
    const request = (headers: Record<string, string>) => new Request("http://localhost/", { headers });
    expect(clientKey(request({ "cloudfront-viewer-address": "203.0.113.7:51544", "x-forwarded-for": "6.6.6.6" }))).toBe("203.0.113.7");
    expect(clientKey(request({ "cloudfront-viewer-address": "[2001:db8::1]:443" }))).toBe("2001:db8::1");
    expect(clientKey(request({ "x-forwarded-for": "198.51.100.2, 10.0.0.1" }))).toBe("198.51.100.2");
    expect(clientKey(request({}))).toBe("local");
  });
  it("blocks a client after the per-minute limit", () => {
    const key = `test:${Math.random()}`;
    for (let i = 0; i < aiLimit.requests; i++) expect(takeAiSlot(key, 1000)).toBe(0);
    expect(takeAiSlot(key, 1000)).toBeGreaterThan(0);
    expect(takeAiSlot(key, 1000 + aiLimit.windowMs)).toBe(0);
  });
});

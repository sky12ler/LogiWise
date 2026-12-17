import { beforeEach, describe, expect, it, vi } from "vitest";
import { earlierQuestions, type AssistantTurn } from "../lib/assistant-types";

const converse = vi.fn();
vi.mock("../lib/ai/bedrock", () => ({ bedrockConfig: () => ({ modelId: "test", region: "test" }), converse }));
const { answerAssistant } = await import("../lib/assistant-service");

const blockedMessage = "Sorry, I can't help with that request.";
const reply = (text: string, blocked = false) => ({ text, toolInput: undefined, usage: {}, latencyMs: 1, blocked });
const context = (question: string, previousQuestions: string[] = []) => ({ workspace: "SME" as const, question, previousQuestions, demoAnswer: "d", evidence: {} });

describe("a question the Guardrail blocked does not block the rest of the chat", () => {
  beforeEach(() => converse.mockReset());

  it("flags a blocked reply and does not retry or change it", async () => {
    converse.mockResolvedValueOnce(reply(blockedMessage, true));
    const result = await answerAssistant(context("I want to ship gun"), new AbortController().signal);
    expect(result).toMatchObject({ answer: blockedMessage, blocked: true, liveAI: true });
    expect(converse).toHaveBeenCalledTimes(1);
  });

  it("marks a normal reply as not blocked", async () => {
    converse.mockResolvedValueOnce(reply("You can ask about orders, couriers and delivery promises."));
    expect((await answerAssistant(context("What else can you do?"), new AbortController().signal)).blocked).toBe(false);
  });

  it("leaves blocked questions out of the earlier questions, and keeps the others", () => {
    const record = { id: "order-1", reference: "HM-V6-PROMISE" };
    const answered = (id: number, question: string, blocked = false): AssistantTurn =>
      ({ id, question, record, reply: { answer: blocked ? blockedMessage : "ok", provider: "amazon-bedrock", blocked } });
    const turns = [answered(1, "What is the delivery promise?"), answered(2, "I want to ship gun", true), answered(3, "What else can you do?")];
    const next = { id: 4, question: "Hello", record };
    expect(earlierQuestions([...turns, next], next)).toEqual(["What is the delivery promise?", "What else can you do?"]);
  });

  it("still sends at most 6 earlier questions, for the same record only", () => {
    const record = { id: "order-1", reference: "HM-1" };
    const other = { id: "order-2", reference: "HM-2" };
    const turns: AssistantTurn[] = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, question: `Question ${i + 1}`, record, reply: { answer: "ok", provider: "amazon-bedrock" } }));
    turns.push({ id: 9, question: "About another order", record: other, reply: { answer: "ok", provider: "amazon-bedrock" } });
    const next = { id: 10, question: "And now?", record };
    expect(earlierQuestions([...turns, next], next)).toEqual(["Question 3", "Question 4", "Question 5", "Question 6", "Question 7", "Question 8"]);
  });
});

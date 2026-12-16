import { beforeEach, describe, expect, it, vi } from "vitest";

// Keep the route test free of the database and Bedrock: only the rate limit is under test.
const answerAssistant = vi.fn(async () => ({ answer: "ok", provider: "deterministic-demo", liveAI: false }));
vi.mock("../lib/assistant-context", () => ({
  resolveAssistantContext: vi.fn(async () => ({ workspace: "SME", question: "q", previousQuestions: [], demoAnswer: "d" })),
}));
vi.mock("../lib/assistant-service", () => ({ answerAssistant, assistantProvider: () => "deterministic-demo" }));

const { POST } = await import("../app/api/assistant/route");
const { aiLimit } = await import("../lib/ai/rate-limit");

const ask = (client: string, question = "What is LogiWise?") => POST(new Request("http://localhost/api/assistant", {
  method: "POST", headers: { "Content-Type": "application/json", "x-forwarded-for": client },
  body: JSON.stringify({ context: "SME", question, previousQuestions: [] }),
}));

describe("chat route rate limit (check u)", () => {
  beforeEach(() => answerAssistant.mockClear());

  it("answers the first 10 messages in a minute and refuses message 11 with HTTP 429", async () => {
    const client = `198.51.100.${Math.floor(Math.random() * 200)}`;
    for (let i = 0; i < aiLimit.requests; i++) expect((await ask(client)).status).toBe(200);
    const refused = await ask(client);
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect((await refused.json()).error).toMatch(/^Too many AI requests\. Try again in \d+ seconds\.$/);
    expect(answerAssistant).toHaveBeenCalledTimes(aiLimit.requests);
  });

  it("counts each client separately", async () => {
    const busy = "203.0.113.10";
    for (let i = 0; i < aiLimit.requests; i++) await ask(busy);
    expect((await ask(busy)).status).toBe(429);
    expect((await ask("203.0.113.11")).status).toBe(200);
  });

  it("does not spend a slot on invalid input", async () => {
    const client = "192.0.2.50";
    for (let i = 0; i < 15; i++) expect((await ask(client, "")).status).toBe(400);
    expect((await ask(client)).status).toBe(200);
  });
});

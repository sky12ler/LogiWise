import { z } from "zod";
import { resolveAssistantContext } from "@/lib/assistant-context";
import { answerAssistant, assistantProvider } from "@/lib/assistant-service";
import { problemIdeas } from "@/lib/problem-ideas";
import { clientKey, rateLimited, takeAiSlot } from "@/lib/ai/rate-limit";
import type { ConditionId } from "@/lib/sme-conditions";

const question = z.string().trim().min(2).max(1000);
const recordId = z.string().min(1).max(128);
const schema = z.object({
  context: z.enum(["SME", "LOGISTICS"]),
  question,
  selected: z.object({ id: recordId.optional(), orderId: recordId.optional(), quotationId: recordId.optional() }).optional(),
  previousQuestions: z.array(question).max(6).default([]),
  /** Ask for ideas to solve one of the 18 seller problems on the selected order. */
  ideas: z.number().int().min(1).max(18).optional(),
});

export function GET() {
  return Response.json({ provider: assistantProvider() });
}

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Ask a question between 2 and 1,000 characters." }, { status: 400 });
  // Same per-client limit as the AI analysis routes, with its own key, checked before any evidence lookup or Bedrock call.
  const wait = takeAiSlot(`chat:${clientKey(request)}`);
  if (wait) return rateLimited(wait);
  const { context, question, previousQuestions, selected, ideas } = parsed.data;
  try {
    const evidence = context === "LOGISTICS" && (selected?.orderId || selected?.quotationId)
      ? null : await resolveAssistantContext(context, question, previousQuestions, selected);
    if (!evidence) return Response.json({ error: "That record is unavailable in this workspace." }, { status: 404 });
    if (ideas && context === "SME" && selected?.orderId) {
      const { problem, ideas: starters } = problemIdeas[ideas as ConditionId];
      evidence.question = `Problem on this order: ${problem}. Give the seller exactly 3 short, practical ideas to solve it, as a numbered list, one sentence each, in plain language for someone with no logistics training. Use this order's evidence. Include at least one idea beyond changing courier where it fits, such as pricing or telling the customer.`;
      evidence.evidence = { ...evidence.evidence, problem, starterIdeas: starters.join(" ") };
      evidence.demoAnswer = starters.map((idea, index) => `${index + 1}. ${idea}`).join("\n");
    }
    const reply = await answerAssistant(evidence, request.signal);
    return Response.json(reply);
  } catch (error) {
    console.error("LogiWise assistant request failed", error instanceof Error ? error.name : "Unknown error");
    return Response.json({ error: "The assistant is temporarily unavailable. Try again." }, { status: 503 });
  }
}

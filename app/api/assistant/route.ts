import { z } from "zod";
import { resolveAssistantContext } from "@/lib/assistant-context";
import { answerAssistant, assistantProvider } from "@/lib/assistant-service";

const question = z.string().trim().min(2).max(1000);
const recordId = z.string().min(1).max(128);
const schema = z.object({
  context: z.enum(["SME", "LOGISTICS"]),
  question,
  selected: z.object({ id: recordId.optional(), orderId: recordId.optional(), quotationId: recordId.optional() }).optional(),
  previousQuestions: z.array(question).max(6).default([]),
});

export function GET() {
  return Response.json({ provider: assistantProvider() });
}

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Ask a question between 2 and 1,000 characters." }, { status: 400 });
  const { context, question, previousQuestions, selected } = parsed.data;
  try {
    const evidence = context === "LOGISTICS" && (selected?.orderId || selected?.quotationId)
      ? null : await resolveAssistantContext(context, question, previousQuestions, selected);
    if (!evidence) return Response.json({ error: "That record is unavailable in this workspace." }, { status: 404 });
    const reply = await answerAssistant(evidence, request.signal);
    return Response.json(reply);
  } catch (error) {
    console.error("LogiWise assistant request failed", error instanceof Error ? error.name : "Unknown error");
    return Response.json({ error: "The assistant is temporarily unavailable. Try again." }, { status: 503 });
  }
}

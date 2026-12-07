import { databaseUnavailable } from "@/lib/db";
import { orderAnalysis } from "@/lib/sme-orders";
import { caseAnalysis, smeCaseInput } from "@/lib/agents/case-analysis";
import { loadOrder } from "@/lib/agents/load-case";
import { runAgent } from "@/lib/agents/run-agent";
import { clientKey, rateLimited, takeAiSlot } from "@/lib/ai/rate-limit";

/** AI explanation and suggested working order for a seller order. Read-only: the rule result stays authoritative. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let order;
  try {
    order = await loadOrder(id);
  } catch (problem) {
    return databaseUnavailable("order AI analysis", problem);
  }
  if (!order) return Response.json({ error: "Order not found." }, { status: 404 });
  const input = smeCaseInput(order, orderAnalysis(order));
  const rule = { priority: input.rulePriority.band, steps: input.steps };
  const wait = takeAiSlot(`analysis:${clientKey(request)}`);
  if (wait) return rateLimited(wait);
  const outcome = await runAgent(caseAnalysis, input, request.signal);
  return Response.json(outcome.status === "OK" ? { status: "OK", rule, analysis: outcome.result, meta: outcome.meta } : { ...outcome, rule });
}

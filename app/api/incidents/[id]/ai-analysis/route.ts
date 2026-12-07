import { databaseUnavailable } from "@/lib/db";
import { incidentAnalysis } from "@/lib/incident-analysis";
import { caseAnalysis, logisticsCaseInput } from "@/lib/agents/case-analysis";
import { loadIncident } from "@/lib/agents/load-case";
import { runAgent } from "@/lib/agents/run-agent";
import { clientKey, rateLimited, takeAiSlot } from "@/lib/ai/rate-limit";

/** AI explanation and suggested working order for an incident. Read-only: the rule result stays authoritative. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let incident;
  try {
    incident = await loadIncident(id);
  } catch (problem) {
    return databaseUnavailable("incident AI analysis", problem);
  }
  if (!incident) return Response.json({ error: "Incident not found." }, { status: 404 });
  const input = logisticsCaseInput(incident, incidentAnalysis(incident));
  const rule = { priority: input.rulePriority.band, steps: input.steps };
  const wait = takeAiSlot(`analysis:${clientKey(request)}`);
  if (wait) return rateLimited(wait);
  const outcome = await runAgent(caseAnalysis, input, request.signal);
  return Response.json(outcome.status === "OK" ? { status: "OK", rule, analysis: outcome.result, meta: outcome.meta } : { ...outcome, rule });
}

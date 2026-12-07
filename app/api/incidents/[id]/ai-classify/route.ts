import { databaseUnavailable } from "@/lib/db";
import { classifierTrigger, incidentClassifier } from "@/lib/agents/incident-classifier";
import { loadIncident } from "@/lib/agents/load-case";
import { runAgent } from "@/lib/agents/run-agent";
import { clientKey, rateLimited, takeAiSlot } from "@/lib/ai/rate-limit";

/**
 * Suggests a category for an incident the rules cannot place. Read-only:
 * the operator applies a suggestion through the existing RECLASSIFY action, which needs approval.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let incident;
  try {
    incident = await loadIncident(id);
  } catch (problem) {
    return databaseUnavailable("incident AI classification", problem);
  }
  if (!incident) return Response.json({ error: "Incident not found." }, { status: 404 });
  const ruleCategory = incident.category;
  const needed = classifierTrigger(incident);
  if (!needed) return Response.json({ status: "NOT_NEEDED", ruleCategory });
  const wait = takeAiSlot(`classify:${clientKey(request)}`);
  if (wait) return rateLimited(wait);
  const outcome = await runAgent(incidentClassifier, { ...incident, trigger: needed.trigger }, request.signal);
  if (outcome.status !== "OK") return Response.json({ status: outcome.status, reason: outcome.reason, message: outcome.message, ruleCategory, trigger: needed.trigger });
  const { result, meta } = outcome;
  // Offer a change only when it is a real, applicable category different from the recorded one.
  const applicable = result.category !== "Other" && result.category !== ruleCategory && result.confidence !== "LOW";
  return Response.json({ status: "OK", ruleCategory, trigger: needed.trigger, ruleSignal: needed.ruleSignal, suggestion: result, applicable, meta });
}

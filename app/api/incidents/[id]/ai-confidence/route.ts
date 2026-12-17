import { db, databaseUnavailable } from "@/lib/db";
import { recommendationFacts } from "@/lib/agents/recommendation-check";
import { loadIncident } from "@/lib/agents/load-case";
import { aiConfidence } from "@/lib/ai-confidence";
import { clientKey } from "@/lib/ai/rate-limit";
import { evaluateIncident } from "@/lib/recovery-evaluation";
import { sourceEvidence } from "@/lib/recovery-evidence";

/**
 * AI Confidence for one recovery option: the recommended one, or the option named by `?option=A`. Read-only: the
 * options are worked out again here from the records, so the page can name an option but cannot change what it says.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const optionId = new URL(request.url).searchParams.get("option");
  let facts;
  try {
    const incident = await loadIncident(id);
    if (!incident) return Response.json({ error: "Incident not found." }, { status: 404 });
    if (incident.status === "RESOLVED") return Response.json({ status: "NOT_NEEDED" });
    facts = recommendationFacts(incident, await evaluateIncident(db, incident), sourceEvidence(incident.trackingId), optionId && /^[A-Z]$/.test(optionId) ? optionId : null);
  } catch (problem) {
    return databaseUnavailable("incident AI confidence", problem);
  }
  if (!facts) return Response.json({ status: "NOT_NEEDED" });
  return Response.json(await aiConfidence(id, facts, clientKey(request), request.signal));
}

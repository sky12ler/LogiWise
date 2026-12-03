import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { buildResolutionPlan, resolutionProgress } from "@/lib/resolution-plan";

const schema = z.object({ context: z.enum(["SME", "LOGISTICS"]), question: z.string().trim().min(2), selected: z.record(z.string(), z.unknown()).optional() });

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: "Ask a complete question." }, { status: 400 });
  const { context, question, selected } = parsed.data;
  const q = question.toLowerCase();
  let answer: string;
  if (context === "SME") {
    if (q.includes("why") || q.includes("recommend")) answer = selected?.recommendation ? `The recommendation is based on independently calculated cost plus mandatory budget, deadline, restriction, and data-completeness checks. ${String((selected.recommendation as Record<string, unknown>).explanation || "")}` : "Run a comparison first so I can explain the verified recommendation.";
    else if (q.includes("cost") || q.includes("save")) answer = "Use a measured parcel weight, compare calculated totals rather than headline rates, and avoid services that fail the deadline. Consolidation can help, but confirm each courier's restrictions first.";
    else answer = "I can explain a saved comparison, eligibility checks, booking status, or ways to reduce shipping cost. Live AI chat is not enabled; this is deterministic guidance.";
  } else {
    const incident = typeof selected?.id === "string" ? await db.incident.findUnique({
      where: { id: selected.id },
      include: { actions: { orderBy: [{ createdAt: "desc" }, { id: "desc" }] } },
    }) : null;
    if (!incident) {
      answer = "Select a case to see its rule-based priority, resolution path and next action.";
    } else {
      const plan = buildResolutionPlan(incident);
      const progress = resolutionProgress(plan, incident.actions);
      if (incident.status === "RESOLVED") {
        answer = `${incident.incidentNumber} is recorded as resolved.`;
      } else if (plan.checks.length) {
        answer = `This case requires staff review. ${plan.checks.join(" ")}`;
      } else {
        const next = progress.approved ? progress.next?.label || "Review the recorded outcome and close the case" : "Review and approve the plan";
        answer = `${incident.incidentNumber} has ${incident.priority.toLowerCase()} priority. ${incident.priorityReason} Recommended path: ${plan.title}. Next step: ${next}.`;
      }
    }
  }
  return NextResponse.json({ answer, provider: "deterministic-demo", liveAI: false });
}

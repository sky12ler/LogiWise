import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { buildResolutionPlan, resolutionProgress } from "@/lib/resolution-plan";
import { verifyOrder } from "@/lib/shipping-readiness";
import { assessBusiness, moneyMYR, promiseDeadline } from "@/lib/order-business";

const schema = z.object({ context: z.enum(["SME", "LOGISTICS"]), question: z.string().trim().min(2), selected: z.record(z.string(), z.unknown()).optional() });

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: "Ask a complete question." }, { status: 400 });
  const { context, question, selected } = parsed.data;
  const q = question.toLowerCase();
  let answer: string;
  if (context === "SME") {
    const order = typeof selected?.orderId === "string" ? await db.smeOrder.findFirst({
      where: { id: selected.orderId, organisation: { type: "SME", name: "HappyMart Store" } },
      include: { exceptions: true },
    }) : null;
    if (order) {
      const stored = order.exceptions;
      const assessment = assessBusiness(order);
      const fresh = verifyOrder({ ...order, requiredBy: promiseDeadline(order) }).issues.filter(({ code }) => code === "SOURCE_RELIABILITY");
      const issues = [...stored, ...fresh.filter(({ code }) => !stored.some((issue) => issue.code === code))];
      const cost = assessment.financial.contribution === null
        ? `Profitability cannot be verified.${assessment.financial.missing.length ? ` Missing: ${assessment.financial.missing.join(", ")}.` : ""}`
        : `Estimated order contribution is ${moneyMYR(assessment.financial.contribution)}${assessment.financial.belowThreshold ? " and is below the seller’s threshold" : ""}.`;
      const next = issues.length ? issues.map(({ evidence, recommendation }) => `${evidence} Next: ${recommendation}.`).join(" ")
        : order.financialReview ? "Review the changed quotation and request reapproval before booking." : "Review the documented requirements before dispatch.";
      answer = `${order.orderNumber}: ${assessment.promise.evidence} ${cost} ${next}`;
    } else if (q.includes("why") || q.includes("recommend")) answer = selected?.recommendation ? `The recommendation is based on independently calculated cost plus mandatory budget, deadline, restriction, and data-completeness checks. ${String((selected.recommendation as Record<string, unknown>).explanation || "")}` : "Choose an order so I can explain the verified readiness checks.";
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

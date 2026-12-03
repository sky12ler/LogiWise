import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { db, ensureSeeded } from "@/lib/db";
import { buildResolutionPlan, incidentCategories, resolutionProgress, resolutionStepIds } from "@/lib/resolution-plan";
import { prioritiseIncident } from "@/lib/rules";

const caseActions = ["ASSIGN", "STATUS", "ESCALATE", "RESOLVE", "NOTES", "APPROVE_PLAN", "RECLASSIFY"];
const actionSchema = z.object({
  action: z.string().refine((action) => caseActions.includes(action) || resolutionStepIds.has(action)),
  value: z.string().trim().min(1).max(4000),
  approved: z.boolean().default(false),
});
const include = {
  communications: true,
  actions: { orderBy: [{ createdAt: "desc" }, { id: "desc" }] },
  assignments: true,
} as const satisfies Prisma.IncidentInclude;

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const parsed = actionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Choose a valid action and supply the required details." }, { status: 400 });
  const { id } = await params;
  const { action, value, approved } = parsed.data;
  const isStep = resolutionStepIds.has(action);
  const approvalRequired = isStep || ["APPROVE_PLAN", "ASSIGN", "RESOLVE", "RECLASSIFY"].includes(action);
  if (approvalRequired && !approved) return NextResponse.json({ error: "Human approval is required for this action." }, { status: 400 });
  if (action === "STATUS" && !["OPEN", "IN_PROGRESS"].includes(value)) {
    return NextResponse.json({ error: "Choose Open or In progress. Use escalation and resolution controls for those outcomes." }, { status: 400 });
  }

  await ensureSeeded();
  const result = await db.$transaction(async (tx) => {
    const previous = await tx.incident.findUnique({ where: { id }, include });
    if (!previous) return { status: 404, error: "Incident not found." } as const;
    const plan = buildResolutionPlan(previous);
    const progress = resolutionProgress(plan, previous.actions);
    const step = plan.steps.find(({ id }) => id === action);

    if (isStep || action === "APPROVE_PLAN") {
      if (previous.status === "RESOLVED") return { status: 409, error: "This case is resolved." } as const;
      if (plan.checks.length) return { status: 409, error: plan.checks.join(" ") } as const;
    }
    if (action === "APPROVE_PLAN" && progress.approved) {
      return { status: 409, error: "This resolution plan is already approved." } as const;
    }
    if (isStep) {
      if (!step) return { status: 409, error: "This action does not apply to the case’s resolution path." } as const;
      if (!progress.approved) return { status: 409, error: "Approve the resolution plan before recording actions." } as const;
      if (progress.completed.has(action)) return { status: 409, error: "This step is already recorded." } as const;
      if (!step.optional && progress.next?.id !== action) {
        return { status: 409, error: `Complete “${progress.next?.label}” first.` } as const;
      }
      if (step.optional && !progress.completed.has("REROUTE")) {
        return { status: 409, error: "Review the route before reassessing driver capacity." } as const;
      }
    }

    const data: Prisma.IncidentUpdateInput = { updatedAt: new Date() };
    if (action === "RECLASSIFY") {
      if (previous.status === "RESOLVED" || value === previous.category) {
        return { status: 409, error: "Choose a different category on an open case." } as const;
      }
      const category = incidentCategories.find((candidate) => candidate === value && candidate !== "Other");
      if (!category) return { status: 400, error: "Choose a supported incident category." } as const;
      const nextPlan = buildResolutionPlan({ ...previous, category, requiresReview: false, reviewReason: null });
      if (nextPlan.checks.length) return { status: 409, error: nextPlan.checks.join(" ") } as const;
      const analysis = prioritiseIncident({
        ...previous, category, slaHours: previous.slaHours ?? undefined, customerImpact: previous.customerImpact ?? undefined,
      });
      Object.assign(data, analysis, { category, reviewReason: null });
      if (previous.status === "ESCALATED") {
        data.priority = previous.priority;
        data.priorityReason = previous.priorityReason;
      }
      const draft = previous.communications[0];
      if (draft) {
        await tx.customerCommunicationDraft.update({
          where: { id: draft.id },
          data: {
            message: `Dear customer, we are reviewing the ${category.toLowerCase()} affecting shipment ${previous.trackingId}. We will share a verified update when it is available.`,
            approvalState: "DRAFT", deliveryState: "NOT_SENT",
          },
        });
      }
    }
    if (action === "ASSIGN") {
      data.assignedStaff = value;
      await tx.incidentAssignment.updateMany({ where: { incidentId: id, active: true }, data: { active: false } });
      await tx.incidentAssignment.create({ data: { incidentId: id, staffName: value } });
    }
    if (action === "APPROVE_PLAN" && previous.status === "OPEN") data.status = "IN_PROGRESS";
    if (action === "STATUS") data.status = value;
    if (action === "ESCALATE") {
      data.priority = "HIGH";
      data.priorityReason = "Escalated by an operations reviewer.";
      data.status = "ESCALATED";
    }
    if (action === "RESOLVE") {
      if (previous.status === "RESOLVED") return { status: 409, error: "This case is already resolved." } as const;
      data.status = "RESOLVED";
      data.resolutionNotes = value;
    }
    if (action === "NOTES") data.resolutionNotes = value;
    if (action === "APPROVE_MESSAGE") {
      const draft = previous.communications[0];
      if (!draft) return { status: 409, error: "This case has no customer draft to approve." } as const;
      await tx.customerCommunicationDraft.update({
        where: { id: draft.id },
        data: { message: value, approvalState: "APPROVED", deliveryState: "NOT_SENT" },
      });
    }

    const simulated = step?.mode === "demo";
    const details = action === "APPROVE_PLAN" ? `${plan.key}\n${value}` : value;
    await tx.incidentAction.create({
      data: { incidentId: id, actionType: action, details, simulated, approvalState: approvalRequired ? "APPROVED" : "NOT_REQUIRED" },
    });
    if (approvalRequired) {
      await tx.approvalRecord.create({
        data: { entityType: "INCIDENT", entityId: id, action, approvedBy: "Logistics demo user", state: "APPROVED" },
      });
    }
    const incident = await tx.incident.update({ where: { id }, data, include });
    await tx.auditEvent.create({
      data: {
        action, demoRole: "LOGISTICS", entityType: "INCIDENT", entityId: id,
        previousState: JSON.stringify({ status: previous.status, assignedStaff: previous.assignedStaff, priority: previous.priority }),
        newState: JSON.stringify({ status: incident.status, assignedStaff: incident.assignedStaff, priority: incident.priority, details }),
        outcome: simulated ? "SIMULATED_SUCCESS" : action === "APPROVE_MESSAGE" ? "APPROVED_NOT_SENT" : "SUCCESS",
      },
    });
    return { incident } as const;
  });
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result.incident);
}

import { NextResponse } from "next/server";
import type { Prisma } from "@logiwise/prisma";
import { z } from "zod";
import { db, ensureSeeded } from "@/lib/db";
import { buildResolutionPlan, incidentCategories, manualReviewSteps, resolutionProgress, resolutionStepIds } from "@/lib/resolution-plan";
import { assessIncidentIntake, incidentAnalysis } from "@/lib/incident-analysis";
import { ensureDemoFleet, executeDemoFleet, fleetContext } from "@/lib/demo-fleet";
import { customerReply, executeDemoCaseOperation, sourceEvidence } from "@/lib/recovery-evidence";
import { playbookResources } from "@/lib/operational-sources";
import { communicationDetails } from "@/lib/customer-communication";

const caseActions = ["ASSIGN", "STATUS", "ESCALATE", "RESOLVE", "NOTES", "APPROVE_PLAN", "RECLASSIFY", "PRIORITY", "DRAFT_MESSAGE", "EDIT_CASE", "REOPEN", "GENERATE_DRAFT", "APPROVE_DRAFT"];
const fleetActions = ["REASSIGN_DRIVER", "REROUTE", "UPDATE_ETA"];
const actionSchema = z.object({
  action: z.string().refine((action) => caseActions.includes(action) || resolutionStepIds.has(action)),
  value: z.string().trim().min(1).max(4000),
  approved: z.boolean().default(false),
});
const editSchema = z.object({
  description: z.string().trim().min(8).max(1000),
  shipmentStatus: z.string().trim().min(2).max(120),
  customerImpact: z.string().trim().max(500).optional(),
  slaHours: z.number().int().nonnegative().max(8760).nullable(),
  trackingId: z.string().trim().max(100).optional(),
});
const include = {
  communications: true,
  evidences: true,
  actions: { orderBy: [{ createdAt: "desc" }, { id: "desc" }] },
  assignments: true,
} as const satisfies Prisma.IncidentInclude;

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const parsed = actionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Choose a valid action and supply the required details." }, { status: 400 });
  const { id } = await params;
  const { action, value, approved } = parsed.data;
  const isStep = resolutionStepIds.has(action);
  const approvalRequired = isStep || ["APPROVE_PLAN", "APPROVE_DRAFT", "ASSIGN", "RESOLVE", "RECLASSIFY", "PRIORITY", "REOPEN", "EDIT_CASE", "ESCALATE"].includes(action);
  if (approvalRequired && !approved) return NextResponse.json({ error: "Human approval is required for this action." }, { status: 400 });
  if (action === "STATUS" && !["OPEN", "IN_PROGRESS"].includes(value)) {
    return NextResponse.json({ error: "Choose Open or In progress. Use escalation and resolution controls for those outcomes." }, { status: 400 });
  }

  await ensureSeeded();
  if (fleetActions.includes(action) || action === "CHECK_CAPACITY") await ensureDemoFleet();
  const result = await db.$transaction(async (tx) => {
    const previous = await tx.incident.findFirst({ where: { id, organisation: { type: "LOGISTICS", name: "SwiftTrack Logistics" } }, include });
    if (!previous) return { status: 404, error: "Incident not found." } as const;
    const plan = incidentAnalysis(previous).plan;
    const progress = resolutionProgress(plan, previous.actions);
    const step = plan.steps.find(({ id }) => id === action);
    const safeManualStep = manualReviewSteps.has(action) && plan.checks.length > 0;

    if (previous.status === "RESOLVED" && action !== "REOPEN") {
      return { status: 409, error: "Reopen this resolved case before changing it." } as const;
    }
    if ((isStep && !safeManualStep) || action === "APPROVE_PLAN") {
      if (plan.checks.length) return { status: 409, error: plan.checks.join(" ") } as const;
    }
    if (action === "APPROVE_PLAN" && progress.approved) {
      return { status: 409, error: "This resolution plan is already approved." } as const;
    }
    if (isStep && !safeManualStep) {
      if (!step) return { status: 409, error: "This action does not apply to the case’s resolution path." } as const;
      if (!progress.approved) return { status: 409, error: "Approve the resolution plan before recording actions." } as const;
      if (progress.completed.has(action) && step.mode !== "source") return { status: 409, error: "This step is already recorded." } as const;
      if (!step.optional && progress.next?.id !== action) {
        return { status: 409, error: `Complete “${progress.next?.label}” first.` } as const;
      }
      if (step.after && !progress.completed.has(step.after)) {
        return { status: 409, error: "Complete the prerequisite recovery step first." } as const;
      }
    }

    const data: Prisma.IncidentUpdateInput = { updatedAt: new Date() };
    let actionDetail = value;
    const failed = async (error: string) => {
      await tx.incidentAction.create({ data: { incidentId: id, actionType: `${action}_FAILED`, details: error, simulated: true, approvalState: "APPROVED" } });
      await tx.approvalRecord.create({ data: { entityType: "INCIDENT", entityId: id, action, approvedBy: "Logistics demo dispatcher", state: "APPROVED" } });
      await tx.auditEvent.create({ data: { action, demoRole: "LOGISTICS", entityType: "INCIDENT", entityId: id, outcome: "SIMULATED_FAILURE", newState: JSON.stringify({ option: value, error }) } });
      return { status: 409, error } as const;
    };
    if (action === "CHECK_CAPACITY") {
      const fleet = await fleetContext(tx, previous);
      data.recoveryShipmentIds = fleet.shipments.map(({ id }) => id);
      actionDetail = `${value} · Reviewed load: ${fleet.shipments.map(({ trackingId }) => trackingId).join(", ") || "no matching shipments"} · ${fleet.requiredKg} kg.`;
    }
    if (fleetActions.includes(action)) {
      const execution = await executeDemoFleet(tx, previous, action, value);
      if (execution.error) return failed(execution.error);
      data.recoveryShipmentIds = execution.ids;
      actionDetail = execution.detail;
    }
    if (action === "PRIORITISE_HUB_QUEUE" || action === "RECORD_SLA_ESCALATION") {
      const resources = playbookResources(previous.category, previous.trackingId);
      if (action === "PRIORITISE_HUB_QUEUE") {
        const queue = resources.hubQueue;
        if (!queue || value !== queue.destinationQueue || queue.priorityCount > queue.availableSlots || queue.priorityCount > queue.backlog) {
          return failed("The selected reserve lane cannot accept this verified priority allocation.");
        }
        actionDetail = `Mock WMS accepted ${queue.priorityCount} parcels from ${queue.queueId} into ${queue.destinationQueue} · receipt ${previous.incidentNumber}-WMS. Review the next processing count to verify completion.`;
      } else {
        const policy = resources.service;
        const remaining = previous.slaHours === null ? Infinity : previous.createdAt.getTime() + previous.slaHours * 3_600_000 - Date.now();
        if (!policy || value !== policy.policyId || remaining > 4 * 3_600_000) return failed("No matching verified escalation policy or applicable service threshold.");
        actionDetail = `Mock OMS assigned service escalation to ${policy.owner} under ${policy.policyId} · receipt ${previous.incidentNumber}-SLA.`;
        data.assignedStaff = policy.owner;
        await tx.incidentAssignment.updateMany({ where: { incidentId: id, active: true }, data: { active: false } });
        await tx.incidentAssignment.create({ data: { incidentId: id, staffName: policy.owner } });
        data.status = "ESCALATED";
      }
    }
    if (step?.mode === "source") {
      const record = sourceEvidence(previous.trackingId);
      if (!record) return failed("No matching synthetic tracking record was found. Request source evidence.");
      actionDetail = action === "CHECK_POD" ? record.proofOfDelivery || "The demo source returns no proof of delivery. Parcel loss is unverified."
        : `${record.event} · ${record.facility} · ${record.reason} · ${record.eventAt} · ${record.retrievedFrom}`;
    }
    const operation = executeDemoCaseOperation(previous, action, value);
    if (operation?.error) return failed(operation.error);
    if (operation?.status) {
      data.shipmentStatus = operation.status;
      data.status = "IN_PROGRESS";
      actionDetail = operation.detail;
    }
    if (action === "EDIT_CASE") {
      const edit = editSchema.safeParse(await Promise.resolve().then(() => JSON.parse(value)).catch(() => null));
      if (!edit.success) return { status: 400, error: "Provide a valid description, shipment status and SLA hours." } as const;
      const trackingId = edit.data.trackingId?.toUpperCase() ?? previous.trackingId;
      const duplicate = trackingId && trackingId !== previous.trackingId && await tx.incident.findFirst({
        where: { organisationId: previous.organisationId, trackingId, status: { not: "RESOLVED" }, id: { not: id } }, select: { id: true },
      });
      if (duplicate) return { status: 409, error: "An open case already uses this tracking ID." } as const;
      const facts = { ...edit.data, category: previous.category, trackingId, sourceReference: previous.sourceReference, slaHours: edit.data.slaHours ?? undefined };
      Object.assign(data, edit.data, assessIncidentIntake(facts), { trackingId });
      await tx.customerCommunicationDraft.updateMany({ where: { incidentId: id, deliveryState: "NOT_SENT" }, data: { approvalState: "DRAFT" } });
      actionDetail = "Updated documented case information. Review the recovery plan again.";
    }
    if (action === "REOPEN") {
      if (previous.status !== "RESOLVED") return { status: 409, error: "Only a resolved case can be reopened." } as const;
      data.status = "OPEN";
    }
    if (action === "PRIORITY") {
      const [priority, ...parts] = value.split("\n");
      const reason = parts.join("\n").trim();
      if (!["HIGH", "MEDIUM", "LOW", "REQUIRES_REVIEW"].includes(priority) || !reason) {
        return { status: 400, error: "Select a priority and record your reason." } as const;
      }
      if (buildResolutionPlan({ ...previous, requiresReview: false, reviewReason: null }).checks.length) {
        return { status: 409, error: "Resolve missing or unverified case information before changing its priority." } as const;
      }
      data.priority = priority;
      data.priorityReason = reason;
      data.requiresReview = priority === "REQUIRES_REVIEW";
      data.reviewReason = priority === "REQUIRES_REVIEW" ? reason : null;
    }
    if (action === "RECLASSIFY") {
      if (previous.status === "RESOLVED" || value === previous.category) {
        return { status: 409, error: "Choose a different category on an open case." } as const;
      }
      const category = incidentCategories.find((candidate) => candidate === value && candidate !== "Other");
      if (!category) return { status: 400, error: "Choose a supported incident category." } as const;
      const nextPlan = buildResolutionPlan({ ...previous, category, requiresReview: false, reviewReason: null });
      if (nextPlan.checks.length) return { status: 409, error: nextPlan.checks.join(" ") } as const;
      const analysis = assessIncidentIntake({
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
            message: customerReply(category, previous.trackingId || previous.incidentNumber, { shipmentStatus: previous.shipmentStatus, trackingSupplied: Boolean(previous.trackingId) }),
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
      if (!plan.checks.length) {
        data.priority = "HIGH";
        data.priorityReason = "Escalated by an operations reviewer.";
      }
      data.status = "ESCALATED";
    }
    if (action === "RESOLVE") {
      if (previous.status === "RESOLVED") return { status: 409, error: "This case is already resolved." } as const;
      if (plan.checks.length) return { status: 409, error: "Correct the missing or conflicting case information before closing it." } as const;
      if (!progress.approved || progress.next) return { status: 409, error: "Complete the approved recovery plan and record the supporting outcome before closing the case." } as const;
      data.status = "RESOLVED";
      data.resolutionNotes = value;
    }
    if (action === "NOTES") data.resolutionNotes = value;
    if (action === "GENERATE_DRAFT" || action === "DRAFT_MESSAGE") {
      const shipment = action === "GENERATE_DRAFT" && previous.trackingId ? await tx.logisticsShipment.findFirst({
        where: { trackingId: previous.trackingId, organisationId: previous.organisationId, estimatedArrival: { gt: new Date() } }, select: { estimatedArrival: true },
      }) : null;
      const message = action === "GENERATE_DRAFT" ? customerReply(previous.category, previous.trackingId || previous.incidentNumber, {
        shipmentStatus: previous.shipmentStatus, trackingSupplied: Boolean(previous.trackingId), eta: shipment?.estimatedArrival, synthetic: true,
      }) : value;
      actionDetail = message;
      const draft = previous.communications[0];
      if (draft) {
        await tx.customerCommunicationDraft.update({
          where: { id: draft.id },
          data: { message, approvalState: "DRAFT", deliveryState: "NOT_SENT",
            communication: { ...communicationDetails(draft.communication, `Delivery update for ${previous.incidentNumber}`), approvedFingerprint: null, lastOpened: null } },
        });
      } else {
        await tx.customerCommunicationDraft.create({
          data: { incidentId: id, recipient: "customer@example.com", channel: "EMAIL", message },
        });
      }
    }
    if (action === "APPROVE_MESSAGE" || action === "APPROVE_DRAFT") {
      const draft = previous.communications[0];
      if (!draft) return { status: 409, error: "This case has no customer draft to approve." } as const;
      await tx.customerCommunicationDraft.update({
        where: { id: draft.id },
        data: { message: value, approvalState: "APPROVED", deliveryState: "NOT_SENT" },
      });
    }

    const simulated = step?.mode === "demo" || step?.mode === "source";
    const details = action === "APPROVE_PLAN" ? `${plan.key}\n${value}` : actionDetail;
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
        newState: JSON.stringify({ status: incident.status, assignedStaff: incident.assignedStaff, priority: incident.priority, details, analysis: incidentAnalysis(incident) }),
        outcome: simulated ? "SIMULATED_SUCCESS" : ["APPROVE_MESSAGE", "APPROVE_DRAFT"].includes(action) ? "APPROVED_NOT_SENT" : "SUCCESS",
      },
    });
    return { incident: { ...incident, analysis: incidentAnalysis(incident) } } as const;
  });
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result.incident);
}

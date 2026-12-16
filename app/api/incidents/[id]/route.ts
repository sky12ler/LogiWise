import { NextResponse } from "next/server";
import type { Prisma } from "@logiwise/prisma";
import { z } from "zod";
import { db, ensureSeeded } from "@/lib/db";
import { buildResolutionPlan, incidentCategories, manualReviewSteps, resolutionStepIds } from "@/lib/resolution-plan";
import { assessIncidentIntake, incidentAnalysis } from "@/lib/incident-analysis";
import { ensureDemoFleet, executeDemoFleet } from "@/lib/demo-fleet";
import { customerReply, executeDemoCaseOperation, sourceEvidence } from "@/lib/recovery-evidence";
import { communicationDetails } from "@/lib/customer-communication";
import { actionBlockers } from "@/lib/action-registry";
import { evaluateIncident, persistEvaluation } from "@/lib/recovery-evaluation";
import { acceptPlan, approvePlan, closeActivePlan, rejectPlan, replanPlan } from "@/lib/plan-lifecycle";
import { slaMinutesRemaining, slaThresholdMinutes } from "@/lib/sla";
import { parseApproval } from "@/lib/staff";
import { clientKey } from "@/lib/ai/rate-limit";
import { logisticsEmailFacts, withSignOff } from "@/lib/agents/customer-email";
import { draftCustomerEmail, draftNotice, sameFacts, templateDraft, type EmailDraftOutcome } from "@/lib/customer-email-draft";
import { categoryDefinition } from "@/lib/incident-taxonomy";

const lifecycleActions = ["ACCEPT_PLAN", "APPROVE_PLAN", "REJECT_PLAN", "REPLAN"];
const caseActions = ["ASSIGN", "STATUS", "ESCALATE", "RESOLVE", "NOTES", "RECLASSIFY", "PRIORITY", "DRAFT_MESSAGE", "EDIT_CASE", "REOPEN", "GENERATE_DRAFT", "APPROVE_DRAFT", ...lifecycleActions];
const fleetActions = ["REASSIGN_DRIVER", "REROUTE", "UPDATE_ETA", "PREPARE_TRANSFER", "ALLOCATE_CAPACITY", "SPLIT_LOAD"];
const optionId = z.string().regex(/^[A-E]$/).optional();
const acceptSchema = z.object({ note: z.string().trim().max(2000).default(""), driverId: z.string().trim().max(40).optional(), routeId: z.string().trim().max(40).optional(), optionId });
const rejectSchema = z.object({ reason: z.string().trim().min(1).max(1000), optionId });
const parseJson = (value: string) => Promise.resolve().then(() => JSON.parse(value) as unknown).catch(() => null);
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

/** What the customer may be told about the recovery: the decision state only, never an outcome that is not recorded. */
function recoveryDecision(evaluation: Awaited<ReturnType<typeof evaluateIncident>>) {
  const option = evaluation.options.options.find(({ id }) => id === evaluation.plan.optionId);
  if (!option || evaluation.plan.checks.length) return null;
  const { progress, executionStatus } = evaluation;
  const stage = !progress.accepted ? null : !progress.approved ? "proposed" as const
    : executionStatus === "MONITORING" ? "completed" as const
      : [...progress.completed].some((id) => evaluation.plan.steps.some((step) => step.id === id && step.phase === "execute")) ? "in-progress" as const : "approved" as const;
  return stage ? { stage, strategy: option.customer } : null;
}

/** The customer-safe facts for the AI email. Built the same way before and inside the transaction, so a change is detected. */
async function incidentEmailFacts(client: Prisma.TransactionClient, incident: { organisationId: string; category: string; trackingId: string; incidentNumber: string; shipmentStatus: string },
  evaluation: Awaited<ReturnType<typeof evaluateIncident>>) {
  const shipment = incident.trackingId ? await client.logisticsShipment.findFirst({
    where: { trackingId: incident.trackingId, organisationId: incident.organisationId, estimatedArrival: { gt: new Date() } }, select: { estimatedArrival: true },
  }) : null;
  return logisticsEmailFacts({
    categoryKey: categoryDefinition(incident.category)?.key, trackingId: incident.trackingId, incidentNumber: incident.incidentNumber,
    shipmentStatus: incident.shipmentStatus, decision: recoveryDecision(evaluation), estimate: shipment?.estimatedArrival ?? null,
  });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const parsed = actionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Choose a valid action and supply the required details." }, { status: 400 });
  const { id } = await params;
  const { action, value, approved } = parsed.data;
  const isStep = resolutionStepIds.has(action);
  const approvalRequired = isStep || ["APPROVE_DRAFT", "ASSIGN", "RESOLVE", "RECLASSIFY", "PRIORITY", "REOPEN", "EDIT_CASE", "ESCALATE", ...lifecycleActions].includes(action);
  if (approvalRequired && !approved) return NextResponse.json({ error: "Human approval is required for this action." }, { status: 400 });
  if (action === "STATUS" && !["OPEN", "IN_PROGRESS"].includes(value)) {
    return NextResponse.json({ error: "Choose Open or In progress. Use escalation and resolution controls for those outcomes." }, { status: 400 });
  }

  await ensureSeeded();
  await ensureDemoFleet();
  // Generate reply: Bedrock writes the email before the transaction starts. Inside it, the facts are rebuilt and the
  // AI body is saved only if they are unchanged. Off, slow, failed, rate-limited or rejected drafts use the template.
  let emailDraft: EmailDraftOutcome | null = null;
  if (action === "GENERATE_DRAFT") {
    const current = await db.incident.findFirst({ where: { id, organisation: { type: "LOGISTICS", name: "SwiftTrack Logistics" } }, include });
    if (current && current.status !== "RESOLVED") {
      emailDraft = await draftCustomerEmail(await incidentEmailFacts(db, current, await evaluateIncident(db, current)), clientKey(request), request.signal);
    }
  }
  const result = await db.$transaction(async (tx) => {
    const stored = await tx.incident.findFirst({ where: { id, organisation: { type: "LOGISTICS", name: "SwiftTrack Logistics" } }, include });
    if (!stored) return { status: 404, error: "Incident not found." } as const;
    // Re-evaluate the case against current fleet and source evidence before every change.
    const evaluation = await evaluateIncident(tx, stored);
    await persistEvaluation(tx, stored, evaluation);
    const previous = { ...stored, recoveryCondition: evaluation.plan.condition?.id ?? null };
    const { plan, progress } = evaluation;
    const step = plan.steps.find(({ id }) => id === action);
    const safeManualStep = manualReviewSteps.has(action) && plan.checks.length > 0
      || Boolean(step && step.phase === "verify" && evaluation.state.state === "REQUIRES_REVERIFICATION" && !progress.approved);

    if (previous.status === "RESOLVED" && action !== "REOPEN") {
      return { status: 409, error: "Reopen this resolved case before changing it." } as const;
    }
    if ((isStep && !safeManualStep) || action === "APPROVE_PLAN" || action === "ACCEPT_PLAN") {
      if (plan.checks.length) return { status: 409, error: plan.checks.join(" ") } as const;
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
      if (step.phase === "execute" && evaluation.selectionIssues.length) {
        // The approved selection no longer passes the fleet checks: block execution and require a replan.
        const reason = `Revalidation required before ${step.label.toLowerCase()}: ${evaluation.selectionIssues.join(" ")} Replan to choose another option. Executed steps stay recorded.`;
        await tx.incidentAction.create({ data: { incidentId: id, actionType: "REVALIDATION_FAILED", details: reason, simulated: true, approvalState: "NOT_REQUIRED", planVersion: evaluation.active?.version ?? null, actionKey: step.action ?? null } });
        await tx.incident.update({ where: { id }, data: { feasibilityState: "REVALIDATION_REQUIRED" } });
        await tx.auditEvent.create({ data: { action, demoRole: "LOGISTICS", entityType: "INCIDENT", entityId: id, outcome: "BLOCKED_REVALIDATION", newState: JSON.stringify({ issues: evaluation.selectionIssues, planVersion: evaluation.active?.version }) } });
        return { status: 409, error: reason } as const;
      }
      const blockers = step.action && step.phase === "execute" ? actionBlockers(step.action, evaluation.checklist) : [];
      if (blockers.length) return { status: 409, error: `Precondition not met: ${blockers.join(" ")}` } as const;
    }

    const data: Prisma.IncidentUpdateInput = { updatedAt: new Date() };
    let actionDetail = value;
    let planVersion = evaluation.active?.version ?? null;
    const draft = action === "GENERATE_DRAFT" ? draftNotice(emailDraft ?? templateDraft("MODEL_ERROR", ["The case could not be loaded for an AI draft."])) : null;
    const failed = async (error: string) => {
      await tx.incidentAction.create({ data: { incidentId: id, actionType: `${action}_FAILED`, details: error, simulated: true, approvalState: "APPROVED" } });
      await tx.approvalRecord.create({ data: { entityType: "INCIDENT", entityId: id, action, approvedBy: "Logistics demo dispatcher", state: "APPROVED" } });
      await tx.auditEvent.create({ data: { action, demoRole: "LOGISTICS", entityType: "INCIDENT", entityId: id, outcome: "SIMULATED_FAILURE", newState: JSON.stringify({ option: value, error }) } });
      return { status: 409, error } as const;
    };
    if (lifecycleActions.includes(action)) {
      let outcome;
      // An operator-chosen recovery option is evaluated as its own plan; the server decides whether it is Feasible.
      const forOption = async (chosen?: string) => chosen && !evaluation.active ? evaluateIncident(tx, stored, { conditionId: `opt:${chosen}` }) : evaluation;
      if (action === "ACCEPT_PLAN") {
        const parsedAccept = acceptSchema.safeParse((await parseJson(value)) ?? { note: value });
        if (!parsedAccept.success) return { status: 400, error: "Provide an acceptance note and, optionally, a recovery option and an eligible driver or route." } as const;
        outcome = await acceptPlan(tx, previous, await forOption(parsedAccept.data.optionId), parsedAccept.data.note, parsedAccept.data);
      } else if (action === "APPROVE_PLAN") {
        // Approval names the person responsible; it is saved as the case owner and in the case history.
        const approval = parseApproval(value);
        if ("error" in approval) return { status: 400, error: approval.error } as const;
        outcome = await approvePlan(tx, previous, evaluation, approval.note, approval.owner);
        if (!("error" in outcome) && previous.assignedStaff !== approval.owner) {
          await tx.incidentAssignment.updateMany({ where: { incidentId: id, active: true }, data: { active: false } });
          await tx.incidentAssignment.create({ data: { incidentId: id, staffName: approval.owner } });
        }
      }
      else if (action === "REJECT_PLAN") {
        const json = await parseJson(value);
        const parsedReject = rejectSchema.safeParse(json && typeof json === "object" ? json : { reason: value });
        if (!parsedReject.success) return { status: 400, error: "Record a reason for rejecting the option." } as const;
        const { reason, optionId: rejected } = parsedReject.data;
        if (rejected && evaluation.active && evaluation.plan.optionId !== rejected) {
          return { status: 409, error: `Plan v${evaluation.active.version} is active. Reject or replan it before rejecting another option.` } as const;
        }
        outcome = await rejectPlan(tx, previous, await forOption(rejected), reason);
      }
      else outcome = await replanPlan(tx, previous, evaluation, value);
      if ("error" in outcome) return { status: outcome.status, error: outcome.error } as const;
      actionDetail = outcome.details;
      planVersion = outcome.planVersion;
      Object.assign(data, outcome.data);
    }
    if (action === "IDENTIFY_LOAD") {
      data.recoveryShipmentIds = evaluation.fleet.shipments.map(({ id }) => id);
      actionDetail = `${value} · Reviewed load: ${evaluation.fleet.shipments.map(({ trackingId }) => trackingId).join(", ") || "no matching shipments"} · ${evaluation.fleet.requiredKg} kg.`;
    }
    if (fleetActions.includes(action)) {
      const execution = await executeDemoFleet(tx, previous, action, value, evaluation.active?.selection as Parameters<typeof executeDemoFleet>[4]);
      if ("error" in execution) return failed(execution.error);
      data.recoveryShipmentIds = execution.ids;
      actionDetail = execution.detail;
    }
    if (action === "ESCALATE_INCIDENT") {
      const owner = evaluation.resources.owner;
      data.status = "ESCALATED";
      data.assignedStaff = owner;
      await tx.incidentAssignment.updateMany({ where: { incidentId: id, active: true }, data: { active: false } });
      await tx.incidentAssignment.create({ data: { incidentId: id, staffName: owner } });
      const uncovered = evaluation.fleet.partial[0]?.uncovered ?? [];
      actionDetail = `Escalated to ${owner}${uncovered.length ? ` for uncovered shipments ${uncovered.join(", ")}` : ""}. ${value}`;
    }
    if (action === "PRIORITISE_HUB_QUEUE" || action === "RECORD_SLA_ESCALATION") {
      const resources = evaluation.resources;
      if (action === "PRIORITISE_HUB_QUEUE") {
        const queue = resources.hubQueue;
        if (!queue || value !== queue.destinationQueue || queue.priorityCount > queue.availableSlots || queue.priorityCount > queue.backlog) {
          return failed("The selected reserve lane cannot accept this verified priority allocation.");
        }
        actionDetail = `Mock WMS accepted ${queue.priorityCount} parcels from ${queue.queueId} into ${queue.destinationQueue} · receipt ${previous.incidentNumber}-WMS. Review the next processing count to verify completion.`;
      } else {
        const policy = resources.service;
        const remaining = slaMinutesRemaining(previous, new Date()) ?? Infinity;
        if (!policy || value !== policy.policyId || remaining > slaThresholdMinutes.urgent) return failed("No matching verified escalation policy or applicable service threshold.");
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
      Object.assign(data, edit.data, assessIncidentIntake(facts), { trackingId, recoveryCondition: null });
      await closeActivePlan(tx, evaluation, "SUPERSEDED", "Case facts were edited.");
      await tx.customerCommunicationDraft.updateMany({ where: { incidentId: id, deliveryState: "NOT_SENT" }, data: { approvalState: "DRAFT" } });
      actionDetail = "Updated documented case information. Review the recovery plan again.";
    }
    if (action === "REOPEN") {
      if (previous.status !== "RESOLVED") return { status: 409, error: "Only a resolved case can be reopened." } as const;
      data.status = "OPEN";
      data.recoveryCondition = null;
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
      Object.assign(data, analysis, { category, reviewReason: null, recoveryCondition: null });
      await closeActivePlan(tx, evaluation, "SUPERSEDED", `Category corrected to ${category}.`);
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
    if ((action === "APPROVE_PLAN" || action === "ACCEPT_PLAN") && previous.status === "OPEN") data.status = "IN_PROGRESS";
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
      await closeActivePlan(tx, evaluation, "CLOSED", "Case resolved.");
    }
    if (action === "NOTES") data.resolutionNotes = value;
    if (action === "GENERATE_DRAFT" || action === "DRAFT_MESSAGE") {
      const shipment = action === "GENERATE_DRAFT" && previous.trackingId ? await tx.logisticsShipment.findFirst({
        where: { trackingId: previous.trackingId, organisationId: previous.organisationId, estimatedArrival: { gt: new Date() } }, select: { estimatedArrival: true },
      }) : null;
      let message = action === "GENERATE_DRAFT" ? customerReply(previous.category, previous.trackingId || previous.incidentNumber, {
        shipmentStatus: previous.shipmentStatus, trackingSupplied: Boolean(previous.trackingId), eta: shipment?.estimatedArrival, synthetic: true,
        decision: recoveryDecision(evaluation),
      }) : value;
      if (action === "GENERATE_DRAFT" && emailDraft?.source === "AI") {
        if (!sameFacts(await incidentEmailFacts(tx, previous, evaluation), emailDraft.facts)) {
          return { status: 409, error: "The case changed while the AI draft was being written. Nothing was saved. Click Generate reply again." } as const;
        }
        message = withSignOff(emailDraft.body, "SwiftTrack Logistics");
      }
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
    const details = actionDetail;
    await tx.incidentAction.create({
      data: { incidentId: id, actionType: action, details, simulated, approvalState: approvalRequired ? "APPROVED" : "NOT_REQUIRED", planVersion, actionKey: step?.action ?? null },
    });
    if (approvalRequired) {
      await tx.approvalRecord.create({
        data: { entityType: "INCIDENT", entityId: id, action, approvedBy: "Logistics demo user", state: "APPROVED" },
      });
    }
    const updated = await tx.incident.update({ where: { id }, data, include });
    // Refresh the stored execution status, strategy and feasibility state after the change.
    const incident = await persistEvaluation(tx, updated, await evaluateIncident(tx, updated))
      ? await tx.incident.findUniqueOrThrow({ where: { id }, include }) : updated;
    await tx.auditEvent.create({
      data: {
        action, demoRole: "LOGISTICS", entityType: "INCIDENT", entityId: id,
        previousState: JSON.stringify({ status: previous.status, assignedStaff: previous.assignedStaff, priority: previous.priority }),
        newState: JSON.stringify({ status: incident.status, assignedStaff: incident.assignedStaff, priority: incident.priority, details, analysis: incidentAnalysis(incident),
          ...(draft ? { draftSource: draft.source, draftReason: draft.reason ?? null } : {}) }),
        outcome: simulated ? "SIMULATED_SUCCESS" : ["APPROVE_MESSAGE", "APPROVE_DRAFT"].includes(action) ? "APPROVED_NOT_SENT" : "SUCCESS",
      },
    });
    return { incident: { ...incident, analysis: incidentAnalysis(incident) }, draft } as const;
  });
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result.draft ? { ...result.incident, draft: result.draft } : result.incident);
}

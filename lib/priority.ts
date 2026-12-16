import { formatDeadline, slaBucket, type SlaBucket } from "./sla";
import type { IncidentInput } from "./types";

// Logistics incident priority — weighted model (LOGIWISE priority spec).
// Four factors are each scored 0–3 from verified evidence and weighted 30/25/25/20:
//   Score = Σ(risk × weight) / 3, giving 0–100.  HIGH ≥ 65 · MEDIUM 35–64.99 · LOW < 35.
// Overrides to HIGH: a critical safety risk, a mandatory SLA escalation, or a confirmed urgent risk
// (a critical interruption with no timely feasible recovery). Missing or conflicting key evidence gives
// REQUIRES_REVIEW unless a HIGH is already confirmed, which stays HIGH and is marked "Evidence Incomplete".
// The category label is not an input, so one category can carry different priorities.
// The backend computes the score; a language model may only extract facts and explain the result.

export type PriorityFactorKey = "sla" | "disruption" | "shipments" | "urgency";
export type PriorityFactor = {
  key: PriorityFactorKey;
  factor: "SLA / customer promise" | "Operational disruption / financial" | "Shipment impact" | "Action urgency";
  weight: number;
  risk: 0 | 1 | 2 | 3;
  contribution: number;
  detail: string;
};

/** Verified operational evidence the server adds after intake. Each field is optional and only changes the score when supplied. */
export type PriorityContext = {
  /** Verified number of shipments affected (fleet load, queue). */
  shipmentCount?: number;
  /** A resource failure or breach has no timely feasible recovery option. */
  noFeasibleRecovery?: boolean;
  /** A verified replacement resource exists for a resource failure. */
  replacementAvailable?: boolean;
  /** The current plan predicts a deadline breach. */
  breachPredicted?: boolean;
  /** A recovery action was executed and the confirmed route or ETA meets every deadline. */
  recoveryConfirmedOnTime?: boolean;
  /** Every operational recovery step is complete. */
  recoveryComplete?: boolean;
  /** A verified hub queue or backlog is involved. */
  backlog?: boolean;
  /** The documented SLA policy threshold is met, so escalation is mandatory. */
  mandatoryEscalation?: boolean;
  /** The SLA deadline has already passed. */
  slaBreached?: boolean;
  /** Live minutes left until createdAt + slaHours (see lib/sla.ts). When supplied it replaces the stored SLA hours. */
  slaMinutesRemaining?: number | null;
  /** The live SLA deadline, quoted in the factor text. */
  slaDeadline?: Date | null;
};

export const priorityWeights: Record<PriorityFactorKey, number> = { sla: 30, disruption: 25, shipments: 25, urgency: 20 };
export const priorityThresholds = { high: 65, medium: 35 };
const labels: Record<PriorityFactorKey, PriorityFactor["factor"]> = {
  sla: "SLA / customer promise", disruption: "Operational disruption / financial", shipments: "Shipment impact", urgency: "Action urgency",
};

const safety = /injur|unsafe|hazard|fire\b|smoke|leaking unknown|chemical leak|staff safety|accident/;
const loss = /\b(?:parcel|shipment|package|item)s? (?:is |was |remains |went |has gone )?(?:missing|lost)\b|\bmissing (?:parcel|shipment|package)|\blost (?:parcel|shipment|package)|nonreceipt|not (?:been )?received|location (?:is |remains )?unknown|no (?:confirmed )?(?:delivery|handover)(?: or handover)? proof|no confirmed delivery|delivered to (?:an? )?(?:incorrect|wrong|different)|theft|stolen/;
const majorLoss = /theft|stolen|hazmat|dangerous goods|total loss|write[- ]off/;
const cosmetic = /(?:item|contents|product) (?:is |are )?intact|cosmetic|scuff/;
const contentsDamage = /broken|shattered|crushed|smashed|torn|leak|damaged|crack|dent/;
const resourceFailure = /out of service|broke(?:n)? down|breakdown|(?:driver|van|vehicle) (?:is |became |was |has been )?unavailable|original driver is unavailable|no (?:available )?(?:driver|vehicle)|replacement vehicle|payload|capacity/;
const minorDisruption = /\bdelay(?:ed|ing)?\b|\blate\b|overdue|\bstuck\b|\bheld\b|on hold|still in transit|past (?:its )?(?:estimated|eta)|backlog|congest|attempt|refus|return|address|unit number/;
const backlogText = /backlog|congest|queue/;
const promiseDeadline = /appointment|needed by|must be delivered by|deliver(?:ed)? by \d|deadline|time-sensitive|due (?:by|at) \d/;
const overdue = /overdue|past (?:its )?(?:estimated|eta)|estimated delivery was .*still in transit|was due/;
const essential = /medical|perishable|insulin|vaccine|life[- ]critical|pharma/;
const blocking = /business (?:stopped|halted)|cannot operate|replacement (?:needed|requested)|customer waiting|launch/;
const urgent = /urgent|critical|appointment|time-sensitive|business (?:stopped|halted)|last attempt|cannot operate/;
const remedy = /investigation|compensation|replacement|refund|reschedul|claim|waiting/;
const statusRequest = /status update|request(?:s)? an update|update on|asks? for an update/;
const heldStatus = /\bheld\b|on hold|pending review/;
const numberWords: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, several: 3, multiple: 3 };
const countPattern = /\b(two|three|four|five|six|several|multiple|\d+)\s+(?:shipments|parcels|orders|consignments)\b/;

const clamp = (value: number) => Math.max(0, Math.min(3, value)) as PriorityFactor["risk"];
const round1 = (value: number) => Math.round(value * 10) / 10;

export function priorityBand(score: number) {
  return score >= priorityThresholds.high ? "HIGH" : score >= priorityThresholds.medium ? "MEDIUM" : "LOW";
}

export function assessPriority(input: IncidentInput, context: PriorityContext = {}) {
  const reported = input.description.toLowerCase();
  const impact = (input.customerImpact || "").toLowerCase();
  const status = input.shipmentStatus.toLowerCase();
  const evidence = `${reported} ${impact} ${status}`;
  const live = input.slaHours !== undefined && typeof context.slaMinutesRemaining === "number";
  const slaMinutes = input.slaHours === undefined ? null : live ? context.slaMinutesRemaining! : input.slaHours * 60;
  const by = live && context.slaDeadline ? ` (deadline ${formatDeadline(context.slaDeadline)})` : "";
  // Live texts name the threshold, not the exact minutes, so stored reasons do not change every minute.
  const hoursLeft = (fallback: string) => !live ? fallback
    : slaMinutes! <= 240 ? `Under 4 SLA hours remain${by}.` : slaMinutes! <= 480 ? `Under 8 SLA hours remain${by}.` : `Under 24 SLA hours remain${by}.`;
  const slaRisk = slaMinutes === null ? "UNKNOWN" : slaMinutes <= 480 || context.slaBreached ? "AT_RISK" : "ON_TRACK";
  const incomplete = !input.description.trim() || (!input.trackingId.trim() && !input.sourceReference)
    || !input.shipmentStatus.trim() || /^(unknown|not provided)$/i.test(input.shipmentStatus.trim());

  // Shipment count: verified context first, then any count stated in the report.
  const stated = evidence.match(countPattern)?.[1];
  const count = context.shipmentCount ?? (stated ? numberWords[stated] ?? Number(stated) : null);

  // 1 · SLA / customer promise (30)
  let sla = 0;
  let slaDetail = "No SLA or customer deadline is documented.";
  if (slaMinutes !== null && slaMinutes <= 240 || context.slaBreached) { sla = 3; slaDetail = context.slaBreached ? `The SLA deadline has passed${by}.` : hoursLeft(`Only ${input.slaHours} SLA hours remain.`); }
  else if (context.breachPredicted && context.noFeasibleRecovery) { sla = 3; slaDetail = "A deadline breach is predicted and no feasible recovery exists."; }
  else if (slaMinutes !== null && slaMinutes <= 480) { sla = 2; slaDetail = hoursLeft(`${input.slaHours} SLA hours remain.`); }
  else if (promiseDeadline.test(evidence)) { sla = 2; slaDetail = "The customer has a stated delivery deadline or appointment."; }
  else if (overdue.test(evidence)) { sla = 2; slaDetail = "The shipment is past its estimated delivery date."; }
  else if (context.breachPredicted) { sla = 2; slaDetail = "A deadline breach is predicted; a feasible recovery exists."; }
  else if (slaMinutes !== null && slaMinutes <= 1440) { sla = 1; slaDetail = hoursLeft(`${input.slaHours} SLA hours remain.`); }
  else if (slaMinutes !== null) slaDetail = live ? `More than 24 SLA hours remain${by}; the commitment is not yet at risk.` : `${input.slaHours} SLA hours remain; the commitment is not yet at risk.`;

  // 2 · Operational disruption / financial (25)
  let disruption = 0;
  let disruptionDetail = "No operational disruption or financial loss is reported.";
  const resource = resourceFailure.test(reported);
  if (loss.test(evidence) || majorLoss.test(evidence)) { disruption = 3; disruptionDetail = "Evidence indicates the parcel is lost, unreceived or handed to the wrong recipient."; }
  else if (resource && context.noFeasibleRecovery) { disruption = 3; disruptionDetail = "A resource failure has no timely feasible replacement."; }
  else if (!cosmetic.test(reported) && contentsDamage.test(reported)) { disruption = 2; disruptionDetail = "Damage to the item is reported."; }
  else if (resource) { disruption = 2; disruptionDetail = context.replacementAvailable ? "A resource failure interrupts delivery; a feasible replacement exists." : "A resource failure interrupts the affected shipments."; }
  else if (context.backlog && backlogText.test(evidence)) { disruption = 2; disruptionDetail = "A verified hub backlog disrupts processing."; }
  else if (minorDisruption.test(evidence)) { disruption = 1; disruptionDetail = "A delay, hold or recoverable disruption is reported."; }
  else if (cosmetic.test(reported)) disruptionDetail = "Cosmetic packaging damage only; the contents are intact.";

  // 3 · Shipment impact (25)
  let shipments = 0;
  let shipmentsDetail = "No delivery exception is established.";
  const exception = disruption > 0 || sla > 0;
  if (essential.test(evidence)) { shipments = 3; shipmentsDetail = "Essential goods (medical or perishable) are affected."; }
  else if (count !== null && count >= 5) { shipments = 3; shipmentsDetail = `${count} shipments are affected.`; }
  else if (count !== null && count >= 2) { shipments = 2; shipmentsDetail = `${count} shipments are affected.`; }
  else if (context.backlog || backlogText.test(evidence)) { shipments = 2; shipmentsDetail = "A queue or backlog affects several shipments."; }
  else if (blocking.test(evidence)) { shipments = 2; shipmentsDetail = "The customer is without the goods or needs a replacement."; }
  else if (exception) { shipments = 1; shipmentsDetail = "One shipment has an exception."; }

  // 4 · Action urgency (20)
  let urgency = 0;
  let urgencyDetail = "No action is time-critical.";
  if (urgent.test(evidence) || slaMinutes !== null && slaMinutes <= 240) { urgency = 3; urgencyDetail = "Immediate action is needed (urgent need, appointment or under 4 SLA hours)."; }
  else if (remedy.test(impact) || slaMinutes !== null && slaMinutes <= 480) { urgency = 2; urgencyDetail = "The customer is waiting on a remedy or investigation."; }
  else if (statusRequest.test(impact) || heldStatus.test(status)) { urgency = 1; urgencyDetail = "A status update or hold review is due."; }

  // Recalculation from verified recovery evidence. Priority never changes approved or executed actions.
  if (context.recoveryComplete) {
    sla = 0; urgency = 0; disruption = Math.min(disruption, 1);
    slaDetail = "Recovery is complete; the commitment is protected."; urgencyDetail = "No further recovery action is pending.";
    if (disruption) disruptionDetail = "Residual disruption only; recovery is complete.";
  } else if (context.recoveryConfirmedOnTime && !context.noFeasibleRecovery) {
    sla = Math.min(sla, 1); urgency = Math.min(urgency, 1);
    slaDetail = "The confirmed recovery route or ETA meets every deadline."; urgencyDetail = "Monitor the confirmed recovery to completion.";
  }

  const risks: Record<PriorityFactorKey, number> = { sla, disruption, shipments, urgency };
  const details: Record<PriorityFactorKey, string> = { sla: slaDetail, disruption: disruptionDetail, shipments: shipmentsDetail, urgency: urgencyDetail };
  const factors: PriorityFactor[] = (Object.keys(priorityWeights) as PriorityFactorKey[]).map((key) => {
    const risk = clamp(risks[key]);
    return { key, factor: labels[key], weight: priorityWeights[key], risk, contribution: round1(risk * priorityWeights[key] / 3), detail: details[key] };
  });
  const score = round1(factors.reduce((sum, { risk, weight }) => sum + risk * weight, 0) / 3);

  const unsafe = safety.test(evidence);
  const confirmedUrgent = Boolean(context.noFeasibleRecovery && (resource || context.breachPredicted) && !context.recoveryComplete);
  const override = unsafe ? "Critical safety risk reported." : context.mandatoryEscalation || context.slaBreached ? "Mandatory SLA escalation threshold is met."
    : confirmedUrgent ? "Confirmed urgent risk: critical interruption with no timely feasible recovery." : null;
  const band = priorityBand(score);
  const confirmedHigh = Boolean(override) || band === "HIGH";
  // The live SLA band this result was computed in, so a stored priority can be refreshed when the band changes.
  const liveSlaBucket: SlaBucket | null = live ? slaBucket(slaMinutes) : null;

  if (incomplete && !confirmedHigh) {
    return { priority: "REQUIRES_REVIEW", priorityReason: "Verify the tracking reference, reported issue and current shipment status before routing this case.",
      slaRisk, nextAction: "Complete required incident information", requiresReview: true, factors, score, band, override: null as string | null,
      evidenceIncomplete: true, confirmedHigh: false, slaBucket: liveSlaBucket };
  }

  const priority = override ? "HIGH" : band;
  const lead = factors.filter(({ risk }) => risk > 0).sort((a, b) => b.contribution - a.contribution).slice(0, 2).map(({ detail }) => detail.replace(/\.$/, ""));
  const basis = lead.length ? `${lead.join("; ")}.` : cosmetic.test(reported)
    ? "The customer reports cosmetic packaging damage and confirms the contents are intact."
    : "The supplied report indicates limited impact and does not establish urgency.";
  const priorityReason = `${override ? `${override} ` : ""}${basis} Score ${score}/100.${incomplete ? " Evidence Incomplete." : ""}`;
  const nextAction = priority === "HIGH" ? (disruption === 3 && !resource || unsafe ? "Escalate and start tracing immediately" : "Confirm resources and protect the commitment")
    : priority === "MEDIUM" ? (disruption === 2 && !resource ? "Review evidence and assess the appropriate remedy" : "Obtain the next verified operating update")
      : "Verify status and monitor to completion";
  return { priority, priorityReason, slaRisk, nextAction, requiresReview: false, factors, score, band, override, evidenceIncomplete: incomplete, confirmedHigh, slaBucket: liveSlaBucket };
}

export type PriorityAssessment = ReturnType<typeof assessPriority>;

/** The stored breakdown behind a backend-computed priority, so lists show the same score the backend decided on. */
export type PriorityDetail = { score: number; band: string; override: string | null; evidenceIncomplete: boolean; factors: PriorityFactor[]; slaBucket?: SlaBucket | null };
export const priorityDetailOf = (assessment: PriorityAssessment): PriorityDetail => ({
  score: assessment.score, band: assessment.band, override: assessment.override, evidenceIncomplete: assessment.evidenceIncomplete, factors: assessment.factors,
  ...(assessment.slaBucket ? { slaBucket: assessment.slaBucket } : {}),
});
export function readPriorityDetail(value: unknown): PriorityDetail | null {
  if (!value || typeof value !== "object") return null;
  const detail = value as Partial<PriorityDetail>;
  return typeof detail.score === "number" && Array.isArray(detail.factors) ? detail as PriorityDetail : null;
}

const priorityPins = ["PRIORITY", "ESCALATE"];
const priorityResets = ["EDIT_CASE", "RECLASSIFY", "REOPEN"];
/** A reviewer's priority (manual change or escalation) stands until the case facts are edited, reclassified or reopened. Actions are newest first. */
export function priorityPinned(actions: { actionType: string }[]) {
  for (const { actionType } of actions) {
    if (priorityResets.includes(actionType)) return false;
    if (priorityPins.includes(actionType)) return true;
  }
  return false;
}

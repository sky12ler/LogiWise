// One SLA clock for every screen, the priority model and the chatbot evidence.
// Deadline = createdAt + slaHours. "now" is always passed in so the result is testable and every caller agrees.

export type SlaCase = { createdAt: Date | string; slaHours: number | null | undefined; status?: string };
export type SlaBucket = "NONE" | "BREACHED" | "UNDER_4H" | "UNDER_8H" | "UNDER_24H" | "OVER_24H";
export type SlaState = "NONE" | "RESOLVED" | "ACTIVE" | "OVERDUE";

/** Thresholds already used by the priority model and recovery checks (4, 8 and 24 SLA hours). */
export const slaThresholdMinutes = { urgent: 240, atRisk: 480, day: 1440 };

export function slaDeadline({ createdAt, slaHours }: Pick<SlaCase, "createdAt" | "slaHours">) {
  if (slaHours == null) return null;
  const start = new Date(createdAt).getTime();
  return Number.isFinite(start) ? new Date(start + slaHours * 3_600_000) : null;
}

/** Minutes until the SLA deadline (negative once it has passed), or null when no SLA was supplied. */
export function slaMinutesRemaining(incident: Pick<SlaCase, "createdAt" | "slaHours">, now: Date) {
  const deadline = slaDeadline(incident);
  return deadline ? (deadline.getTime() - now.getTime()) / 60_000 : null;
}

export function slaBucket(minutes: number | null): SlaBucket {
  if (minutes === null) return "NONE";
  if (minutes <= 0) return "BREACHED";
  if (minutes <= slaThresholdMinutes.urgent) return "UNDER_4H";
  if (minutes <= slaThresholdMinutes.atRisk) return "UNDER_8H";
  if (minutes <= slaThresholdMinutes.day) return "UNDER_24H";
  return "OVER_24H";
}

/** "45 min", "2 h 15 min", "1 day 3 h", "9 days". Always rounded down. */
export function formatDuration(totalMinutes: number) {
  const minutes = Math.floor(Math.abs(totalMinutes));
  if (minutes < 1) return "under 1 min";
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return rest ? `${hours} h ${rest} min` : `${hours} h`;
  }
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  return days === 1 ? (hours ? `1 day ${hours} h` : "1 day") : `${days} days`;
}

const deadlineFormat = new Intl.DateTimeFormat("en-MY", { timeZone: "Asia/Kuala_Lumpur", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
/** Malaysia time, e.g. "16 Dec, 16:20". */
export function formatDeadline(deadline: Date) {
  return deadlineFormat.format(deadline);
}

export function slaStatus(incident: SlaCase, now: Date) {
  const deadline = slaDeadline(incident);
  if (!deadline) return { state: "NONE" as SlaState, label: "No SLA", detail: "Not supplied", minutes: null, deadline: null, atRisk: false, breached: false };
  if (incident.status === "RESOLVED") {
    return { state: "RESOLVED" as SlaState, label: `${incident.slaHours} h SLA`, detail: "Resolved", minutes: null, deadline, atRisk: false, breached: false };
  }
  const minutes = (deadline.getTime() - now.getTime()) / 60_000;
  const breached = minutes <= 0;
  const atRisk = breached || minutes <= slaThresholdMinutes.atRisk;
  return {
    state: (breached ? "OVERDUE" : "ACTIVE") as SlaState,
    label: breached ? `Overdue by ${formatDuration(minutes)}` : `${formatDuration(minutes)} left`,
    detail: breached ? "SLA breached" : atRisk ? "At risk" : "On track",
    minutes, deadline, atRisk, breached,
  };
}

export type SlaStatus = ReturnType<typeof slaStatus>;

/** Live SLA facts for the priority model. Empty for resolved cases and cases without an SLA, which keeps the stored-hours behaviour. */
export function liveSlaContext(incident: SlaCase, now: Date): { slaMinutesRemaining?: number; slaDeadline?: Date; slaBreached?: boolean } {
  if (incident.status === "RESOLVED") return {};
  const deadline = slaDeadline(incident);
  if (!deadline) return {};
  const minutes = (deadline.getTime() - now.getTime()) / 60_000;
  // The existing rule: once the deadline has passed, escalation is mandatory.
  return { slaMinutesRemaining: minutes, slaDeadline: deadline, slaBreached: minutes <= 0 };
}

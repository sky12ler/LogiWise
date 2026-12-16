import { describe, expect, it } from "vitest";
import { formatDeadline, formatDuration, liveSlaContext, slaBucket, slaDeadline, slaMinutesRemaining, slaStatus } from "../lib/sla";
import { assessPriority, priorityDetailOf } from "../lib/priority";
import { incidentAnalysis, rankIncidents } from "../lib/incident-analysis";
import { slaRefreshDue } from "../lib/recovery-evaluation";

const now = new Date("2026-12-16T06:05:00Z"); // 14:05 MYT
const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3_600_000);

describe("SLA clock", () => {
  it("uses createdAt + slaHours, the same deadline as the recovery checks", () => {
    expect(slaDeadline({ createdAt: "2026-12-16T05:20:00Z", slaHours: 3 })?.toISOString()).toBe("2026-12-16T08:20:00.000Z");
    expect(slaDeadline({ createdAt: now, slaHours: null })).toBeNull();
    expect(slaMinutesRemaining({ createdAt: "2026-12-16T05:20:00Z", slaHours: 3 }, now)).toBe(135);
    expect(slaMinutesRemaining({ createdAt: now, slaHours: undefined }, now)).toBeNull();
  });

  it("formats time left and overdue time, rounded down", () => {
    expect(formatDuration(135.9)).toBe("2 h 15 min");
    expect(formatDuration(45)).toBe("45 min");
    expect(formatDuration(120)).toBe("2 h");
    expect(formatDuration(-9 * 1440 - 300)).toBe("9 days");
    expect(formatDuration(1440 + 190)).toBe("1 day 3 h");
    expect(formatDuration(0.4)).toBe("under 1 min");
    expect(formatDeadline(new Date("2026-12-16T08:20:00Z"))).toBe("16 Dec, 16:20");
  });

  it("labels the countdown, overdue cases, missing SLAs and resolved cases", () => {
    expect(slaStatus({ createdAt: "2026-12-16T05:20:00Z", slaHours: 3, status: "OPEN" }, now)).toMatchObject({ state: "ACTIVE", label: "2 h 15 min left", detail: "At risk", atRisk: true, breached: false });
    expect(slaStatus({ createdAt: hoursAgo(9 * 24 + 5), slaHours: 5, status: "IN_PROGRESS" }, now)).toMatchObject({ state: "OVERDUE", label: "Overdue by 9 days", detail: "SLA breached", atRisk: true, breached: true });
    expect(slaStatus({ createdAt: hoursAgo(1), slaHours: 24, status: "OPEN" }, now)).toMatchObject({ label: "23 h left", detail: "On track", atRisk: false });
    expect(slaStatus({ createdAt: now, slaHours: null, status: "OPEN" }, now)).toMatchObject({ state: "NONE", label: "No SLA", minutes: null, atRisk: false });
    // A resolved case is not counted down, even if it was resolved after the deadline.
    expect(slaStatus({ createdAt: hoursAgo(100), slaHours: 5, status: "RESOLVED" }, now)).toMatchObject({ state: "RESOLVED", detail: "Resolved", minutes: null, atRisk: false });
  });

  it("puts live minutes into the existing 4, 8 and 24 hour bands", () => {
    expect([null, -1, 0, 1, 240, 241, 480, 481, 1440, 1441].map(slaBucket))
      .toEqual(["NONE", "BREACHED", "BREACHED", "UNDER_4H", "UNDER_4H", "UNDER_8H", "UNDER_8H", "UNDER_24H", "UNDER_24H", "OVER_24H"]);
  });

  it("gives the priority model live facts only for open cases with an SLA", () => {
    expect(liveSlaContext({ createdAt: hoursAgo(10), slaHours: 5, status: "RESOLVED" }, now)).toEqual({});
    expect(liveSlaContext({ createdAt: now, slaHours: null, status: "OPEN" }, now)).toEqual({});
    expect(liveSlaContext({ createdAt: hoursAgo(10), slaHours: 5, status: "OPEN" }, now)).toMatchObject({ slaMinutesRemaining: -300, slaBreached: true });
  });
});

const delay = { trackingId: "ST-1", category: "Delay", description: "Parcel held at the hub after a linehaul delay.", shipmentStatus: "Held at hub" };

describe("priority with the live SLA clock", () => {
  it("keeps the stored-hours behaviour when no live clock is supplied", () => {
    const stored = assessPriority({ ...delay, slaHours: 3 });
    expect(stored.factors.find(({ key }) => key === "sla")?.detail).toBe("Only 3 SLA hours remain.");
    expect(stored.slaBucket).toBeNull();
    expect(priorityDetailOf(stored)).not.toHaveProperty("slaBucket");
  });

  it("uses the existing slaBreached rule once the deadline has passed", () => {
    const context = liveSlaContext({ createdAt: hoursAgo(30), slaHours: 24, status: "OPEN" }, now);
    const overdue = assessPriority({ ...delay, slaHours: 24 }, context);
    expect(overdue).toMatchObject({ priority: "HIGH", override: "Mandatory SLA escalation threshold is met.", slaRisk: "AT_RISK", slaBucket: "BREACHED" });
    expect(overdue.factors.find(({ key }) => key === "sla")).toMatchObject({ risk: 3, detail: "The SLA deadline has passed (deadline 16 Dec, 08:05)." });
    // The same case scored on its stored 24 hours would not be HIGH.
    expect(assessPriority({ ...delay, slaHours: 24 }).priority).not.toBe("HIGH");
  });

  it("scores live time left with stable threshold texts", () => {
    const context = liveSlaContext({ createdAt: hoursAgo(21), slaHours: 24, status: "OPEN" }, now);
    const result = assessPriority({ ...delay, slaHours: 24 }, context);
    expect(result.slaBucket).toBe("UNDER_4H");
    expect(result.factors.find(({ key }) => key === "sla")).toMatchObject({ risk: 3, detail: "Under 4 SLA hours remain (deadline 16 Dec, 17:05)." });
    expect(result.factors.find(({ key }) => key === "urgency")?.risk).toBe(3);
    expect(priorityDetailOf(result).slaBucket).toBe("UNDER_4H");
    const later = assessPriority({ ...delay, slaHours: 24 }, liveSlaContext({ createdAt: hoursAgo(21), slaHours: 24, status: "OPEN" }, new Date(now.getTime() + 60_000)));
    expect(later.priorityReason).toBe(result.priorityReason);
  });
});

const incident = (number: string, slaHours: number | null, createdAt: Date, extra: Record<string, unknown> = {}) => ({
  id: number, organisationId: "org", incidentNumber: number, ...delay, trackingId: `T-${number}`, customerImpact: null, requiresReview: false, reviewReason: null,
  status: "OPEN", priority: "MEDIUM", priorityReason: "Stored.", slaRisk: slaHours == null ? "UNKNOWN" : "ON_TRACK", slaHours, createdAt, updatedAt: createdAt, actions: [], ...extra,
});

describe("queue order and evidence use the live clock", () => {
  it("ranks equal-priority cases by live time left, not stored SLA hours", () => {
    const rows = [
      incident("B-FRESH-5H", 5, now), // 5 h left
      incident("A-OLD-48H", 48, hoursAgo(47)), // 1 h left, although its stored SLA hours are larger
      incident("C-NONE", null, now),
      incident("D-RESOLVED", 1, hoursAgo(10), { status: "RESOLVED" }),
    ].map((row) => ({ ...row, analysis: { priority: "MEDIUM", priorityScore: 50 } }));
    expect(rankIncidents(rows, now).map(({ incidentNumber }) => incidentNumber)).toEqual(["A-OLD-48H", "B-FRESH-5H", "C-NONE", "D-RESOLVED"]);
  });

  it("states the live countdown in the SLA evidence the chatbot and AI analysis read", () => {
    expect(incidentAnalysis(incident("LIVE", 3, new Date("2026-12-16T05:20:00Z")), now).sla).toBe("3 SLA hours supplied · 2 h 15 min left (deadline 16 Dec, 16:20) · At risk.");
    expect(incidentAnalysis(incident("LATE", 5, hoursAgo(9 * 24 + 5)), now).sla).toMatch(/^5 SLA hours supplied · Overdue by 9 days \(deadline .+\) · SLA breached\.$/);
    expect(incidentAnalysis(incident("NONE", null, now), now).sla).toBe("SLA not supplied.");
    expect(incidentAnalysis(incident("DONE", 5, hoursAgo(50), { status: "RESOLVED" }), now).sla).toMatch(/no longer counted down/);
  });

  it("re-evaluates a stored priority only when its live SLA band changed", () => {
    const stored = (bucket: string | null) => ({ score: 50, band: "MEDIUM", override: null, evidenceIncomplete: false, factors: [], ...(bucket ? { slaBucket: bucket } : {}) });
    const open = { status: "OPEN", slaHours: 5, createdAt: hoursAgo(10), actions: [] };
    expect(slaRefreshDue({ ...open, priorityDetail: stored(null) }, now)).toBe(true);
    expect(slaRefreshDue({ ...open, priorityDetail: stored("BREACHED") }, now)).toBe(false);
    expect(slaRefreshDue({ ...open, status: "RESOLVED", priorityDetail: stored(null) }, now)).toBe(false);
    expect(slaRefreshDue({ ...open, slaHours: null, priorityDetail: stored(null) }, now)).toBe(false);
    expect(slaRefreshDue({ ...open, actions: [{ actionType: "PRIORITY" }], priorityDetail: stored(null) }, now)).toBe(false);
  });
});

import type { CandidateStatus } from "./feasibility";

/** One entry of the feasibility check's rejected list (lib/feasibility.ts): a driver or route that is not eligible. */
export type RejectedCandidate = { kind: "driver" | "route"; id: string; label: string; status: CandidateStatus; reason: string };

const statusText: Record<CandidateStatus, string> = { ELIGIBLE: "eligible", INELIGIBLE: "ineligible", REQUIRES_VERIFICATION: "needs verification" };

/**
 * Chat evidence line listing the rejected drivers and routes with their recorded reasons, word for word.
 * Nothing is inferred: a candidate with no recorded reason says so.
 */
export function rejectedCandidatesEvidence(rejected: readonly RejectedCandidate[] | undefined, max = 8) {
  if (!rejected?.length) return "No rejected candidates are recorded.";
  const items = rejected.slice(0, max).map(({ kind, label, status, reason }) =>
    `${kind === "driver" ? "Driver" : "Route"} ${label} (${statusText[status]}): ${reason.trim().replace(/\.$/, "") || "no reason recorded"}`);
  const more = rejected.length > max ? ` ${rejected.length - max} more are not listed.` : "";
  return `Rejected candidates: ${items.join("; ")}.${more}`;
}

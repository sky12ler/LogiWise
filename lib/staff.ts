// SwiftTrack operations staff who can be made responsible for an approved recovery plan.
export const staffMembers = ["Aina Rahman", "Daniel Lim", "Farah Hassan"] as const;
export type StaffMember = (typeof staffMembers)[number];

export const isStaffMember = (value: unknown): value is StaffMember => typeof value === "string" && (staffMembers as readonly string[]).includes(value);

export const ownerRequiredError = "Choose the person responsible (Aina Rahman, Daniel Lim or Farah Hassan) before approving the plan.";

/** The approval request carries JSON { note, owner }. Plain text or an unknown owner is rejected. */
export function parseApproval(value: string): { note: string; owner: StaffMember } | { error: string } {
  let parsed: unknown;
  try { parsed = JSON.parse(value); } catch { return { error: ownerRequiredError }; }
  if (!parsed || typeof parsed !== "object") return { error: ownerRequiredError };
  const { note, owner } = parsed as { note?: unknown; owner?: unknown };
  if (!isStaffMember(owner)) return { error: ownerRequiredError };
  if (note !== undefined && (typeof note !== "string" || note.length > 2000)) return { error: "Keep the approval note under 2,000 characters." };
  return { note: (note ?? "").trim(), owner };
}

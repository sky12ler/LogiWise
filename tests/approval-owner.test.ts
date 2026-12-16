import { describe, expect, it } from "vitest";
import { displayedFeasibility } from "../lib/feasibility-display";
import { isStaffMember, ownerRequiredError, parseApproval, staffMembers } from "../lib/staff";
import { approvePlan } from "../lib/plan-lifecycle";

describe("approvePlan saves the person responsible", () => {
  it("sets assignedStaff, names the owner in the case history and snapshots it", async () => {
    const updates: { data: { snapshot: { owner?: string } } }[] = [];
    const tx = { recoveryPlan: { update: async (input: (typeof updates)[number]) => { updates.push(input); return {}; } } };
    const evaluation = {
      progress: { rejected: false }, selectionIssues: [], state: { state: "READY_FOR_APPROVAL", reason: "" },
      plan: { key: "v4:breakdown:transfer", state: "READY_FOR_APPROVAL", checks: [], condition: null, title: "Transfer the load" },
      active: { id: "plan-1", version: 2, status: "ACCEPTED", planKey: "v4:breakdown:transfer", condition: "transfer", snapshot: {} },
      options: { options: [] }, checklist: [], selection: {},
      fleet: { clock: "2026-12-07T05:50:00.000Z", scenarioClock: true, selectionReasons: [], rejected: [], alternatives: [], unknowns: [], requiredKg: 80, shipments: [], drivers: [], candidates: [] },
    };
    const result = await approvePlan(tx as never, { status: "IN_PROGRESS" } as never, evaluation as never, "Checked VH-12.", "Daniel Lim");
    expect(result).toEqual({ planVersion: 2, details: "v4:breakdown:transfer\nApproved plan v2 after re-checking the fleet and evidence. Person responsible: Daniel Lim. Checked VH-12.", data: { assignedStaff: "Daniel Lim" } });
    expect(updates[0].data.snapshot.owner).toBe("Daniel Lim");
  });
});

describe("feasibility shown once a plan is approved", () => {
  it("shows Approved instead of Ready for approval after approval", () => {
    expect(displayedFeasibility("READY_FOR_APPROVAL", true)).toBe("APPROVED");
    expect(displayedFeasibility("READY_FOR_APPROVAL", false)).toBe("READY_FOR_APPROVAL");
  });

  it("still shows real warnings on an approved or running plan", () => {
    for (const state of ["REVALIDATION_REQUIRED", "NO_FEASIBLE_OPTION", "INELIGIBLE", "REQUIRES_REVERIFICATION", "REQUIRES_REVIEW"]) {
      expect(displayedFeasibility(state, true)).toBe(state);
    }
  });
});

describe("person responsible at approval", () => {
  it("lists the three operations staff", () => {
    expect([...staffMembers]).toEqual(["Aina Rahman", "Daniel Lim", "Farah Hassan"]);
    expect(isStaffMember("Daniel Lim")).toBe(true);
    // An escalation owner label is not a staff choice, so it is not preselected.
    expect(isStaffMember("Farah Hassan · ST-OPS-03")).toBe(false);
    expect(isStaffMember(null)).toBe(false);
  });

  it("accepts a note and a valid owner", () => {
    expect(parseApproval(JSON.stringify({ note: " Checked the fleet. ", owner: "Aina Rahman" }))).toEqual({ note: "Checked the fleet.", owner: "Aina Rahman" });
    expect(parseApproval(JSON.stringify({ owner: "Farah Hassan" }))).toEqual({ note: "", owner: "Farah Hassan" });
  });

  it("rejects approval without a valid owner with a clear message", () => {
    for (const value of ["Approved without an owner.", JSON.stringify({ note: "x" }), JSON.stringify({ note: "x", owner: "" }), JSON.stringify({ note: "x", owner: "Someone Else" }), "null", "[]"]) {
      expect(parseApproval(value)).toEqual({ error: ownerRequiredError });
    }
    expect(ownerRequiredError).toBe("Choose the person responsible (Aina Rahman, Daniel Lim or Farah Hassan) before approving the plan.");
    expect(parseApproval(JSON.stringify({ note: "x".repeat(2001), owner: "Daniel Lim" }))).toHaveProperty("error");
  });
});

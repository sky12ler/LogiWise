import { describe, expect, it } from "vitest";
import { rejectedCandidatesEvidence, type RejectedCandidate } from "../lib/rejected-candidates";

const driver = (id: string, reason: string, status: RejectedCandidate["status"] = "INELIGIBLE"): RejectedCandidate =>
  ({ kind: "driver", id, label: `${id} · VH-${id.slice(-2)}`, status, reason });

describe("rejected candidates evidence for the chatbot", () => {
  it("lists each rejected driver and route with its recorded reason, word for word", () => {
    const text = rejectedCandidatesEvidence([
      driver("DRV-018", "65 kg free is less than the 80 kg load."),
      driver("DRV-023", "Off duty."),
      { kind: "route", id: "RT-08", label: "RT-08", status: "INELIGIBLE", reason: "SH-101 would arrive after its 16:30 deadline." },
    ]);
    expect(text).toBe("Rejected candidates: Driver DRV-018 · VH-18 (ineligible): 65 kg free is less than the 80 kg load; "
      + "Driver DRV-023 · VH-23 (ineligible): Off duty; Route RT-08 (ineligible): SH-101 would arrive after its 16:30 deadline.");
  });

  it("keeps 'needs verification' separate from 'ineligible'", () => {
    expect(rejectedCandidatesEvidence([driver("DRV-030", "Position is stale.", "REQUIRES_VERIFICATION")]))
      .toBe("Rejected candidates: Driver DRV-030 · VH-30 (needs verification): Position is stale.");
  });

  it("says when nothing is rejected, and never invents a reason", () => {
    expect(rejectedCandidatesEvidence([])).toBe("No rejected candidates are recorded.");
    expect(rejectedCandidatesEvidence(undefined)).toBe("No rejected candidates are recorded.");
    expect(rejectedCandidatesEvidence([driver("DRV-040", "  ")])).toBe("Rejected candidates: Driver DRV-040 · VH-40 (ineligible): no reason recorded.");
  });

  it("stays short when many candidates are rejected", () => {
    const many = Array.from({ length: 11 }, (_, i) => driver(`DRV-1${String(i).padStart(2, "0")}`, "Off duty."));
    const text = rejectedCandidatesEvidence(many);
    expect(text.match(/Driver /g)).toHaveLength(8);
    expect(text.endsWith(" 3 more are not listed.")).toBe(true);
  });
});

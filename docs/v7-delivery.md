# LogiWise V7 delivery: condition-based recovery and weighted priority

## What changed

**Classification.** Each incident has separate fields for primary category, secondary impacts, root cause or condition, recovery strategy and execution status. There are 18 categories, each with triggers and required evidence (`lib/incident-taxonomy.ts`).

**Action matrix.** Every category defines condition rows. The row is chosen from verified evidence: fleet, hub, SLA policy, provider permissions and case facts. Each row lists its own steps, so for example a breakdown can follow any of these rows:

- full replacement with a reroute;
- full replacement on the current route;
- partial capacity with a split load;
- no feasible option;
- stale evidence or an unverified load.

**Action registry.** Fifteen actions (`lib/action-registry.ts`) declare their inputs, preconditions, required feasibility items, expected result and evidence.

**Feasibility.** A ten-item checklist covers driver, vehicle, load transfer, route, delivery window, hub, redelivery, claims, return and communication. Each item is Eligible, Ineligible or Requires Verification. The plan's feasibility state controls the buttons:

- Ready for Approval
- Requires Reverification
- Ineligible
- No Verified Feasible Option
- Requires Review
- Revalidation Required

Candidate comparison lists every driver and route with per-shipment arrivals, the reason for the selection and the reason each alternative was rejected.

**Plan lifecycle.**

- **Accept** freezes the selected resources as a plan version (`RecoveryPlan`).
- **Approve** re-checks that selection.
- **Before each execution step** the server revalidates the selection. If the approved resource is no longer eligible, the step is blocked (HTTP 409, audit `BLOCKED_REVALIDATION`) and Replan is offered.
- **Reject** closes the plan, not the incident.
- **Replan** supersedes the plan and keeps executed results.
- **Editing, reclassifying or reopening** the case supersedes the active plan.

**Priority** (`lib/priority.ts`, `lib/business-priority.ts`) follows the LogiWise priority specification:

| Factor | Logistics weight | SME factor | SME weight |
| --- | --- | --- | --- |
| SLA / customer promise | 30 | Promise risk | 30 |
| Operational disruption / financial | 25 | Financial impact | 30 |
| Shipment impact / order readiness | 25 | Order readiness | 20 |
| Action urgency | 20 | Action urgency | 20 |

- **Scoring:** each factor is 0–3. Score = Σ(risk × weight) ÷ 3. HIGH ≥ 65, MEDIUM 35–64.99, LOW < 35.
- **Overrides to HIGH:**
  - Logistics: a critical safety risk, a mandatory SLA escalation, or a confirmed urgent risk (no timely feasible recovery).
  - SME: an imminent promise breach, a confirmed major loss, or a major provider issue.
- **Missing or conflicting key evidence:** REQUIRES_REVIEW, unless HIGH is already confirmed; then it stays HIGH and is marked *Evidence Incomplete*.
- **Recalculation:** the server re-scores on new fleet, route or recovery evidence:
  - a confirmed on-time reroute lowers HIGH to MEDIUM;
  - a driver becoming unavailable with no feasible option raises it to HIGH;
  - completed recovery lowers it to LOW.
- A manual priority or escalation stays until the case facts change.
- A priority change never alters plan or action state.
- A low SME score still sends a contribution shortfall to finance review (`financeReview`).

## LOG-01 walkthrough

Open Recovery Plans → Vehicle Breakdown → Try Example. The scenario runs on a fixed synthetic clock of 13:50 MYT.

1. **The breakdown.** VH-09 breaks down on RT-05 carrying SH-101, SH-102 and SH-103 (80 kg). SH-101 is due at 16:30. The transfer is at HUB-P1, Bay 1, with a 14:30–15:00 window and 15 minutes of handling.
2. **The plan.** The recommendation is DRV-012 with VH-12 (130 kg free, 240 duty minutes for a 195-minute plan) on RT-07. The arrivals are SH-101 15:20, SH-102 16:05 and SH-103 16:50.
3. **Rejected options.**
   - DRV-018 is rejected: only 65 kg is free.
   - DRV-023 is rejected: off duty.
   - RT-08 is rejected: SH-101 would arrive at 16:40, 10 minutes late.
   - RT-09 remains an eligible alternative.
4. **Priority.** 83.3 / 100, HIGH.
5. **Accept, approve, transfer.** Choose Review, Accept & Approve → Accept plan → Approve plan → prepare the transfer.
6. **Simulate the problem.** Use the scenario control *Make DRV-012 unavailable*. The driver assignment step is now blocked as Revalidation Required, and priority rises to 91.7 with the confirmed-urgent override.
7. **Replan.** Enter a reason and choose Replan. The new plan is *Split the load and escalate the uncovered shipments*: DRV-018 covers SH-101 and SH-102, and SH-103 is escalated. The completed transfer stays recorded.

## Schema

The changes are additive:

- New `Incident` columns: `rootCause`, `secondaryImpacts`, `recoveryStrategy`, `recoveryCondition`, `executionStatus` (default `NONE`) and `feasibilityState`.
- New `IncidentAction` columns: `planVersion` and `actionKey`.
- A new `RecoveryPlan` table.

**Local databases.** Run `npm run db:generate && npm run db:push` with the dev server stopped. Plans approved in V6 do not carry over to V7 plan keys, so accept and approve them again. Reloading the demo data is the simplest option.

**Hosted databases.** `npm run db:setup:hosted` initialises an empty database. It also upgrades a database that was initialised with the V6 schema (`prisma/schema.v6.prisma`), using reviewed `ALTER TABLE … ADD COLUMN` and `CREATE TABLE` statements only. Prisma's generated diff would rebuild the Incident table, so it is not used.

## Verification

- `npm run typecheck`, `npm run lint` and `npm test` all pass: 82 unit tests, including LOG-01 feasibility, the taxonomy, priority and the plan lifecycle.
- The end-to-end workflow (`tests/workflows.mjs`) passes against a fresh database. It includes the LOG-01 flow: accept, approve, transfer, driver unavailable, blocked execution, replan, split and escalate.
- The reference batch keeps its totals of HIGH 2, MEDIUM 3, LOW 4 and REVIEW 1.

The weights and thresholds are the MVP configuration from the specification, not an industry standard. Calibrate them with real cases.

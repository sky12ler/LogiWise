# LogiWise decision-first workflow refactor

## Seller workspace

The overview puts the four shipping and profitability metrics above one Business Priority Queue. Its default sort uses the verified business priority result. Each row shows the order, booking status, main issue, customer commitment, contribution and next action. The separate shipment view retains tracking filters and batch review. The import toolbar keeps file imports and sample scenarios one level away.

Selecting an existing order opens its Shipping Decision Brief directly. The brief shows the issue and its source evidence, customer promise and ETA, margin and contribution against seller targets, the recommended decision and its trade-off, applicable alternatives, and the verification-to-follow-up sequence. A suitable booked order goes straight to its existing booking and tracking information. Pending courier responses, the latest tracking event, draft communication and follow-up stay visible where needed. The third stage presents the applicable approval and execution controls.

## Logistics workspace

The operations overview shows open incidents, high priority, SLA at risk and pending recovery actions. The prioritised queue shows the case type, status, priority reason and recovery strategy. Syncing a batch returns to the queue for selection.

The selected case shows the assessed issue and customer impact, operational evidence, the recovery strategy, and the relevant driver, vehicle, route, hub or service evidence. The feasibility summary distinguishes failed eligibility, missing evidence and service errors. The full action sequence is visible with ownership, targets, dependencies, approval state and recorded results. The approval stage uses the same case and checks current execution capability. It shows confirmed mock assignments and route changes as recorded outcomes. Claims and damage cases surface their applicable evidence controls and omit unrelated fleet sections.

## Disclosures that remain

Financial line items, raw quotations, older tracking events, source references, extended resource comparisons, historical decisions, integrations and workspace analytics remain available on demand. Import choices, sample libraries and optional evidence editors have explicit controls. The default decision brief presents the evidence and actions needed to understand the case.

## Responsive design and state

Desktop keeps the queue beside the selected record. Tablet and mobile use a full-width inline detail view with a Back to Queue control. Courier comparison rows adapt to narrow cards. Queue rows and workflow buttons support keyboard focus, selected states and touch targets. The single floating assistant receives the active record. Unsaved draft edits stay with their record during workspace navigation. Approved compose links retain recipient verification and record opening separately from sending.

## Changed files

| Files | Change |
| --- | --- |
| `components/shipping-operations.tsx`, `components/promise-profit.tsx` | Seller queue, decision brief, contextual verification and approvals |
| `components/shipping-output.tsx`, `components/shipment-lifecycle.tsx` | Responsive quotation and profit comparisons, latest tracking and courier follow-up |
| `components/logistics-dashboard.tsx`, `components/detailed-recovery.tsx`, `components/resolution-plan.tsx` | Incident queue, visible recovery resources and sequence, approval and execution |
| `lib/detailed-recovery.ts` | Includes verified affected payload in the existing detailed recovery response |
| `components/customer-communication.tsx` | Keeps per-record edits and uses saved draft results |
| `components/logiwise-app.tsx`, `components/assistant-workspace.tsx`, `components/floating-assistant.tsx` | Responsive workspace shell, active record context and inline assistant mounting |
| `app/globals.css`, `components/workflow-steps.tsx`, `components/ui.tsx` | Shared responsive layout, workflow controls, focus and touch targets |
| `docs/ui-workflow-refactor.md` | Implementation and verification report |

## Verification and limits

Verification uses a clean production build and disposable SQLite databases. The existing database schema and workspace records require no migration. Operational actions use existing demo adapters. Gmail and WhatsApp compose checks use test destinations and synthetic browser windows. Unsaved draft edits stay in memory for the current workspace session. Save a draft to keep it across workspace switches or page reloads.

- `npm run build`, `npm run lint`, and all 41 unit tests passed.
- The full Phase 2, V4 and V5 API workflows passed. Coverage includes quote and PDF outputs, orders, tracking, bookings, source conflicts, profitability, role-scoped assistant responses, and recovery approvals and audit records.
- Chrome checks at 375, 768, 1280 and 1440 px covered the inline decision panels, seller source correction and approval, draft preservation, both compose links, breakdown assignment and rerouting, damage-specific controls, no feasible capacity, retry after an unavailable plan request, and the active-case assistant. Both workspaces stayed within the viewport.

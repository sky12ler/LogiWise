# LogiWise onboarding and help

## Guided tours

The native welcome dialog offers Start Tour, Maybe Later and Don't Show Again. Each workspace stores its own preference in the current browser. Choose **Help → Restart Guided Tour** to replay the current workspace tour. Maybe Later suppresses the prompt for the current tab session.

The tour uses React with native dialog and browser focus APIs, without an additional tour library. A nonmodal guide follows stable `data-tour` targets, scrolls them into view and keeps the workspace interactive. Its Back, Next, Skip Tour and Finish controls remain available when a record or evidence is missing. When requested, the tour opens existing demo records or imports the standard demo batch through the existing intake action. That path opens the review stage. Approval, booking, routing, dispatch and message sending remain user actions.

| Step | Seller | Logistics |
| --- | --- | --- |
| 1 | Seller overview and shipping promise | Operations overview and evidence-led recovery |
| 2 | Quick order, demo sync, sample and CSV/PDF intake | Demo sync, manual entry, advanced demos and CSV/PDF intake |
| 3 | Business Priority Queue and opening an order | AI-Prioritised Incident Queue and selecting an incident |
| 4 | Readiness, promise, contribution and source conflicts | Incident assessment, evidence, affected shipments and SLA |
| 5 | Compare Couriers or Compare Alternatives and their results | Detailed Recovery Plan and condition-specific strategy |
| 6 | Corrective decision, alternatives and approval boundary | Driver, vehicle, route, hub and feasibility considerations |
| 7 | Supported actions, approvals, communication and tracking | Approval, dependent execution, communication and monitoring |

## Help Center and contextual help

The header Help button opens a searchable dialog. Topics cover Getting Started, the SME User Guide, the Logistics User Guide, Customer Communication and Troubleshooting. The team PDF is available under Team User Manual. The in-app topics reflect current control names where the original demo PDF uses older labels.

Contextual explanations cover contribution margin, delivery promise risk, Requires Review, feasible drivers, recovery plans and demo execution. The buttons expose their expanded state to assistive technology, support click or tap, and close on Escape when focused. Help Center search receives initial focus and closing Help returns focus to the header button.

## Files changed for onboarding

| Files | Purpose |
| --- | --- |
| `components/workspace-help.tsx`, `components/guided-tour.tsx`, `lib/workspace-guide.ts` | Welcome and Help Center, guided tour interaction and deterministic content |
| `components/context-help.tsx` | Keyboard- and touch-operable definitions |
| `components/logiwise-app.tsx`, `app/globals.css` | Header Help, browser dialogs, responsive tour panel and highlight |
| `components/shipping-operations.tsx`, `components/logistics-dashboard.tsx` | Real overview, intake and queue targets, sample navigation and empty-state hints |
| `components/promise-profit.tsx`, `components/shipping-output.tsx` | Seller decision, profitability, comparison and action targets |
| `components/detailed-recovery.tsx`, `components/resolution-plan.tsx` | Recovery, resource, feasibility, retry and execution targets |
| `components/customer-communication.tsx` | Draft targets for both workspaces |
| `public/docs/logiwise-phase2-team-user-manual.pdf`, `docs/onboarding.md` | Supplied manual and onboarding implementation notes |

## Verification

- The production build, lint and all 41 unit tests passed. The Phase 2, V4 and V5 API workflow suites passed on disposable SQLite databases.
- Chrome exercised all 14 tour steps, welcome preferences across role swaps and reloads, replay and skip, sample failure and retry, booked-order fallback, operational evidence retry, and the lack of tour-triggered bookings or recovery actions.
- Both tours were checked at 375, 768, 1280 and 1440 px. The checks covered highlighted controls, layout overflow, keyboard focus and Escape, touch activation, help topic expansion and search, and a successful PDF response served by the app. Starting a tour made no additional assistant request.

## Limits

Help and lesson text are static. Opting to load an unavailable sample uses the existing demo intake service. Operational examples depend on the evidence and state in the selected record. If a candidate or service cannot be verified, the guide can continue without inventing a result. Browser preferences are local to each browser profile, and private browsing or cleared storage can cause the welcome to reappear.

# LogiWise V6 delivery

## What changed

The earlier sidebar scrolled to anchors on a long workspace page. The layout mixed the queue, record decision, import tools and demo controls. Finding a compatible example could require a batch import and a second search. Comparison results, feasibility evidence and approval controls were difficult to tell apart. The older tour relied on sample events and referred readers to the earlier manual.

The SME workspace now has Overview, Orders & Attention, Shipping Decisions, Shipments & Tracking and Activity & History. Logistics has Overview, Incident Queue, Recovery Plans, Fleet & Resources and Activity & History. The shared registry defines role, label, destination, record context, demo source and reference, relevant evidence target, Help topic and tour target. Current role, destination, record and queue chip can be restored from the URL. The filter chips use current workspace records, and Logistics scenario groups filter the cards. All remaining batch and diagnostic fixtures live under Developer / Demo Test Data.

Both record types open at review with a compact progress indicator. Relevant alternatives, the customer promise trade-off, profitability detail and condition-specific operational evidence are visible before approval. Booked orders surface tracking and retain their saved service and quote. Recovery shows confirmed and outstanding evidence, plus eligible and rejected resources where applicable. A record's third stage contains approval and supported follow-up. Less frequently used source detail, history and integration summaries remain in disclosures.

## Feature examples

| SME feature | Source and reference |
| --- | --- |
| Compare Couriers | Business demo, `HM-PROMISE-02` |
| Promise vs Profit | Trade-off demo, `HM-V6-PROMISE` |
| Shipping Verification | Source demo, `HM-SRC-WEIGHT` |
| Per-Order Profitability | Source demo, `HM-SRC-LOSS` |
| Corrective Decision Planner | Trade-off demo, `HM-V6-PROMISE` |
| Tracking Exceptions | Lifecycle demo, `HM-V6-TRACKING` |

| Logistics scenario | Source and reference |
| --- | --- |
| Delivery Delay | Playbook demo, `ST-SAMPLE-DELAY` |
| Vehicle Breakdown | Playbook demo, `ST-INC-BRK-07` |
| Driver Reassignment | Playbook demo, `ST-SAMPLE-DRIVER` |
| Rerouting | Playbook demo, `ST-SAMPLE-DELAY` |
| Missing Parcel | Playbook demo, `ST-SAMPLE-TRACE` |
| Damaged Parcel | Playbook demo, `ST-SAMPLE-DAMAGE` |
| Failed Delivery | Playbook demo, `ST-INC-RED-09` |
| Wrong Address / Wrong Delivery | Playbook demo, `ST-INC-ADR-51` |
| Return / Refusal | Playbook demo, `ST-SAMPLE-RETURN` |
| Hub Congestion | Operations demo, `ST-OPS-HUB-01` |
| Capacity Shortage | Operations demo, `ST-OPS-CAP-01` |
| SLA Escalation | Operations demo, `ST-OPS-SLA-01` |
| No Feasible Recovery | Playbook demo, `ST-SAMPLE-CAPACITY` |

Try Example first checks the scoped saved list for the matching source and reference. When needed it calls the existing import endpoint with a single fixture reference and waits for the saved record. A reference already claimed by another record is preserved. Matching examples are reused with their existing history. Opening the synthetic tracking example imports historical booking and tracking evidence. It does not send a booking request. The example workflow does not need Bedrock, approval or a live provider.

## Guided tour and Help

| Step | SME target | Logistics target |
| --- | --- | --- |
| 1. Overview | `seller-overview` | `logistics-overview` |
| 2. Feature discovery | `nav-shipping-decisions` | `nav-recovery-plans` |
| 3. Try an example | `example-promise-profit` | `example-vehicle-breakdown` |
| 4. Decision or strategy | `seller-tradeoff` | `logistics-plan` |
| 5. Comparison or resources | `feature-courier-comparison` | `logistics-resources` |
| 6. Approve and monitor | `seller-actions` | `logistics-actions` |

The setup uses V2 preferences per workspace. It follows real navigation and focuses matching controls as its evidence loads. Mobile discovery uses the corresponding Overview action. Searchable Help offers Open feature, Try related example, Restart Guided Tour and Team User Manual. The [seven-page V6 PDF](../public/docs/logiwise-v6-team-user-manual.pdf) is served at `/docs/logiwise-v6-team-user-manual.pdf`. The [editable HTML](logiwise-v6-team-user-manual.html) can be revised and printed to PDF using A4 paper and disabled browser headers and footers.

## File inventory

| Area | Changed files |
| --- | --- |
| Workspace shell and styling | `components/logiwise-app.tsx`, `app/globals.css`, `components/workflow-steps.tsx` |
| Registry and discovery | `lib/workspace-navigation.ts`, `components/workspace-features.tsx` |
| SME decisions and history | `components/shipping-operations.tsx`, `components/promise-profit.tsx`, `lib/sme-orders.ts`, `app/api/orders/route.ts` |
| Logistics decisions and history | `components/logistics-dashboard.tsx`, `components/detailed-recovery.tsx`, `components/fleet-resources.tsx`, `lib/demo-fleet.ts`, `app/api/incidents/route.ts` |
| Tour and Help | `components/guided-tour.tsx`, `components/workspace-help.tsx`, `lib/workspace-guide.ts` |
| Documentation | `README.md`, `docs/onboarding.md`, `docs/v6-delivery.md`, `docs/logiwise-v6-team-user-manual.html`, `public/docs/logiwise-v6-team-user-manual.pdf` |

## Verification and deployment

- `npm run lint`, `npm run typecheck`, `npm run build` and `git diff --check` passed.
- Existing 41 unit tests and Phase 2, V4 and V5 API workflow checks passed using disposable SQLite. Checks included profitability, quotes, source reconciliation, booking, tracking, incident ranking, resource feasibility, action dependencies, human approval, communications, audit and assistant workspace isolation.
- Chrome exercised all 19 feature cards, both six-step tours, both sets of destinations, browser Back, role switching, Help search and navigation, and the PDF response. Viewports covered 375, 768, 1280 and 1440 px. Additional checks covered a failed example and successful retry, repeat fixture reuse, opening an existing incident, keyboard focus and Escape, the mobile drawer and the saved seller proposal.
- Poppler rendered all seven PDF pages for visual inspection. The application returned the V6 PDF from its local production server with HTTP 200 and `application/pdf`.
- The current Vercel release returned HTTP 200 for the home page, seller orders and Logistics bootstrap. The V6 manual and fixture writes can only be verified on Vercel after the V6 release is deployed. V6 uses the existing schema. Hosted file uploads still require separate evidence storage. Live Bedrock and authorised third-party execution require configured providers.

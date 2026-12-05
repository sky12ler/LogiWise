# V5 delivery report

## Seller workflow

Import & Verify, Review Risks & Decisions, and Approve, Act & Monitor are entry points into the same order. An already-booked order can be reviewed without repeating comparison or booking. The overview uses stored orders and verified analysis to show attention, promise, contribution and decision counts. The review queue ranks confirmed urgent or material cases, evidence requiring review, and lower-impact cases using the same ranking rules as the assistant.

| Area | Working behaviour |
| --- | --- |
| Import and reconciliation | Manual and CSV imports accept a platform, external ID, observation time, and optional structured source evidence. A newer observation for the same external identity is retained as evidence and invalidates affected decisions when facts change. The active order is preserved until seller review. The existing synthetic store, PDF quotation, and imported-booking paths remain available. |
| Source-aware verification | Reports conflicting destinations, dimensions, OMS and quoted weights, marketplace promises, booking courier, tracking reference and independently totalled charges. Detects stale pre-dispatch order and OMS observations and keeps quote expiry and restrictions in the shipping rules. Eligible corrections run through the existing actions. An explicit seller approval is needed to adopt a current imported contractual date. |
| Contribution | Uses integer sen. Supports gross versus already-adjusted revenue, additional refunds, total versus itemised courier charges, contribution and margin thresholds and optional high-value and extra-cost thresholds. Includes a partial economics state when dependent inputs are missing. Known line-item unit costs and quantities can fill a missing aggregate product cost on import. |
| Promise and corrective decision | Displays the current service and verified alternatives side by side. Shows contribution and margin impact, the documented commitment and the required seller approval. The resolution planner summarises evidence, viable options, customer and financial impacts, executor, prior result and follow-up. |
| Tracking and post-booking | Existing V4 mock confirmation, label, timeline and courier support remain. A separate synthetic webhook normalises carrier states against the saved booking and tracking number, deduplicates repeat events, and records inconsistent replay or delivery evidence for review. |

Use **Load source verification demos** under **More sample scenarios** to load urgent, loss, source-conflict, and lower-impact orders. `HM-SRC-WEIGHT` compares a 2 kg OMS parcel against a quotation for 1 kg. **Refresh verified quotation** reruns the check after the physical parcel facts are consistent. **Try RM7 contribution trade-off** still demonstrates the verified RM27 versus RM20 choice.

Optional CSV fields include `sourcePlatform`, `externalOrderId`, `sourceUpdatedAt` (ISO timestamp), `omsReference`, `omsWeightKg`, `omsUpdatedAt`, `quoteWeightKg`, `quotedTotalSen`, `quotedAt`, `marketplacePromise`, `bookingCourier`, `observedTrackingId` and `lineItems`. Quote totals and unit costs named `Sen` are integer sen. `lineItems` accepts an array of objects containing `sku`, `quantity` and optional `unitCostSen`. Existing financial CSV amounts such as `sellingPrice`, `refund` and `shippingSurcharge` remain MYR values.

## Logistics and communication

The V4 detailed playbooks, scoped fleet, route candidates, dependency checks, human approval, source timestamps, synthetic outcomes and case auditing remain in the main workflow. Both roles use a shared draft editor with subject, message, verified contact, approval, copy and external compose controls. A saved approved draft can open WhatsApp or Gmail with its destination and prefilled content. Editing the draft or changing its supporting order or case context requires reapproval. An external open is recorded separately from sending and delivery.

The WhatsApp link uses the official click-to-chat format. Gmail opens a browser compose draft where the signed-in Gmail session supports it. API submission remains an extension point for an authorised delivery adapter and requires account credentials and production authentication. [WhatsApp click-to-chat format](https://faq.whatsapp.com/5913398998672934/) · [Gmail authenticated draft API](https://developers.google.com/workspace/gmail/api/guides/drafts)

## Database and providers

V5 adds nullable `sourceEvidence` and `communication` JSON columns to `SmeOrder` and a nullable `communication` column to `CustomerCommunicationDraft`. Apply `npm run db:push` without destructive flags after taking a backup. Existing records and previous V4 tracking and source tables are preserved.

Cleanly scoped deterministic checks drive money, approval gates and operational eligibility. Existing Amazon Bedrock chat and optional Guardrails remain configurable on the server. The prototype uses manual, CSV, PDF and synthetic feeds. Authorised live marketplace/OMS sync, Excel ingestion, paid courier operations, Gmail and WhatsApp API sending, and live Bedrock inference require separate infrastructure and are outside the local demo.

## V5 file inventory

- API: `app/api/communications/route.ts`, `app/api/incidents/[id]/route.ts`, `app/api/orders/[id]/events/route.ts`, `app/api/orders/route.ts`.
- UI: `components/customer-communication.tsx`, `components/logistics-dashboard.tsx`, `components/promise-profit.tsx`, `components/resolution-plan.tsx`, `components/shipment-lifecycle.tsx`, `components/shipping-operations.tsx`.
- Domain: `lib/assistant-context.ts`, `lib/business-priority.ts`, `lib/customer-communication.ts`, `lib/decision-evidence.ts`, `lib/order-business.ts`, `lib/order-source-verification.ts`, `lib/resolution-plan.ts`, `lib/shipping-readiness.ts`, `lib/sme-orders.ts`.
- Persistence, documentation and tests: `prisma/schema.prisma`, `README.md`, `docs/v5-delivery.md`, `tests/order-business.test.ts`, `tests/workflows.mjs`.

The [V4 delivery report](v4-delivery.md) covers the retained shipping and logistics files and the earlier additive tables.

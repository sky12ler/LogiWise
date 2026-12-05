# V4 delivery and integration status

## Local upgrade

V4 adds nullable provider tracking and carrier receipt fields to `SmeOrder` and `SmeBooking`. It adds `SmeTrackingEvent` and `SmeCourierRequest`, with order-scoped deduplication keys. Existing bookings have no provider tracking history until a mock confirmation is retrieved or an external booking reference is supplied. The SQLite upgrade uses `npm run db:push` without destructive flags. Restart Windows development servers before generating Prisma if they hold its engine file.

## Operational walkthrough

| Area | Implemented prototype behaviour |
| --- | --- |
| SME Plan & Book | Existing manual, CSV, synthetic store/courier and quotation PDF inputs. Manual import accepts an existing carrier booking and tracking reference. Preserves an existing selected courier. Eligible candidates may be ranked by an explicitly documented service preference. The synthetic benchmark is limited to the same lane, dimensions, service class, window, MYR basis and stated charges. |
| SME Track & Detect | Mock booking approval creates a durable request. A separate confirmation lookup returns the mock booking reference, tracking number, pickup cutoff and expected delivery. An uncertain response leaves the request pending. Confirmed mock orders can download a demo label and refresh their persisted tracking history. |
| SME Review & Resolve | Persisted shipment metrics, a searchable and sortable attention queue, sequential review of selected entries, evidence-backed carrier requests, pending and acknowledged responses, and editable local drafts. A carrier acknowledgement does not close the underlying shipping problem. |
| Logistics delay and rerouting | Scope assigned shipments, compare current and alternative route IDs, stops, zone, estimated time/distance and documented route and vehicle constraints. Reject stale telemetry or infeasible alternatives. Apply a selected route and save its synthetic ETA after dispatcher approval. |
| Logistics breakdown and capacity | Compare available drivers and vehicles using existing loads, handling qualification, duty, transfer location and travel time. Record the specific confirmed mock assignment. When an entire load cannot move, display a partial whole-parcel allocation and uncovered shipments for dispatcher review. Partial dispatch is advisory. |
| Logistics trace and claims | Show known scan, hub, investigator and required handover evidence when documented. Require inspection and policy review for damage claims. Monetary compensation requires a separate authorised provider outside the prototype. |
| Logistics doorstep and returns | Separate wrong-address correction from wrong-delivery investigation. Show documented mock redelivery, pickup, intercept and return options. Exhausted attempts and locked shipment states block unsupported requests. |
| Logistics hub congestion and SLA | Present the documented Subang processing lane, counts and supervisor. Record mock WMS acceptance after validation. Verify the supplied SLA threshold before recording the mock OMS escalation owner and case status. |
| Shared | Both dashboards render structured verified analyses and role-specific assistants reuse the same evidence. Operator actions, approvals and simulated outcomes remain distinct. Source gaps and rejected candidates remain visible. |

The synthetic fixture references `HM-LIFE-NORMAL` and `HM-LIFE-DELAY` demonstrate booking, tracking, exception and follow-up. Use **Load advanced recovery demos** for `ST-OPS-HUB-01`, `ST-OPS-CAP-01`, `ST-OPS-SLA-01`, `ST-OPS-ATTEMPTS-01` and `ST-OPS-STALE-01`. Use **Sync demo incidents** for `ST-INC-BRK-07`, the approved full-capacity demonstration.

## Provider and verification boundaries

The courier adapter exposes booking lookup and tracking operations. The fleet, routing, tracking, WMS and OMS paths use local synthetic data and controlled mutations. The incident endpoint also accepts an explicit simulated event fixture. Production integrations need authorised credentials, source mapping, a freshness policy, and provider-specific retry and acknowledgement handling. There is no live GPS, route calculation, market feed, claims payment, carrier label, pickup dispatch, email or WhatsApp delivery. Equipment, addresses, routes, timestamps and ETAs in demo scenarios are synthetic or explicitly attributed to their saved source. PDF support continues to require selectable text.

Bedrock chat retains its configurable server-side provider and optional Guardrails. Domain calculations, routing feasibility and action permission checks run independently from model output. Production tenant authentication and live AWS access are outside the local verification.

## Modified files

- **API**: `app/api/incidents/route.ts`, `app/api/incidents/[id]/route.ts`, `app/api/incidents/[id]/plan/route.ts`, `app/api/orders/route.ts`, `app/api/orders/[id]/label/route.ts`.
- **Workspace UI**: `components/logiwise-app.tsx`, `components/shipping-operations.tsx`, `components/shipment-lifecycle.tsx`, `components/logistics-dashboard.tsx`, `components/resolution-plan.tsx`, `components/detailed-recovery.tsx`.
- **Domain, adapters and assistant**: `lib/carrier-adapter.ts`, `lib/shipment-lifecycle.ts`, `lib/rate-benchmark.ts`, `lib/shipping-output.ts`, `lib/shipping-readiness.ts`, `lib/sme-orders.ts`, `lib/assistant-context.ts`, `lib/demo-fleet.ts`, `lib/operational-sources.ts`, `lib/detailed-recovery.ts`, `lib/recovery-evidence.ts`, `lib/resolution-plan.ts`, `lib/rules.ts`.
- **Persistence, tests and documentation**: `prisma/schema.prisma`, `tests/resolution-plan.test.ts`, `tests/workflows.mjs`, `README.md`, `docs/v4-delivery.md`.

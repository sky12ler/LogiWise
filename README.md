# LogiWise Phase 2 MVP

Functional full-stack prototype for Malaysian SME shipping decisions and logistics delivery-exception operations.

## Run locally

Requirements: Node.js 20.9 or newer and npm.

```powershell
npm ci
Copy-Item .env.example .env
npm run db:generate
npm run db:push
npm run db:seed
npm run dev
```

On macOS or Linux, use `cp .env.example .env` for the copy step.

Open `http://localhost:3000`. The SQLite database is stored at `prisma/dev.db`. Demo records are also seeded automatically on first API access, so an empty local database remains usable.

## Verification

```bash
npm run test
npm run typecheck
npm run lint
npm run build
```

## Implemented

- Demo role selector persisted in `localStorage`, with distinct SME, logistics, and admin workspaces.
- Prisma/SQLite models and realistic Malaysian seed records for organisations, shipments, quotations, recommendations, bookings, incidents, communications, approvals, actions, and audit events.
- Deterministic courier calculation: itemised totals, total mismatch detection, budget/deadline/restriction exclusion, best eligible option, and savings.
- Manual and demo courier inputs, server-side PDF text extraction with file validation and explicit missing-field reporting.
- Persisted, explicitly confirmed demo booking requests.
- Single incident intake plus CSV preview/confirm import, validation, duplicate counts, rule-based priority, optional SLA checks, search/filter/sort, and case selection.
- Persisted incident assignment, escalation, status, notes, resolution, customer-draft approval, and audited simulated ETA/reroute actions.
- Deterministic contextual assistants that do not claim to be Bedrock or invent external events.
- Admin metrics derived from stored records, recent audit trail, approvals, and integration status.
- Unit tests for critical recommendation and incident-priority safeguards.

## Simulated or not connected

- Courier, tracking, incident-system, fleet, route, driver, and ETA operations use structured demo data.
- Booking requests are local records and do not contact couriers.
- Gmail and WhatsApp sending are disabled; messages can be drafted and approved but are not delivered.
- The assistants provide deterministic guidance. Bedrock is planned.
- Demo role selection is navigation only, not an authentication or authorisation boundary.

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | Prisma SQLite URL; use `file:./dev.db` |
| `AI_PROVIDER` | No | Reserved server-side AI provider selector |
| `AWS_REGION` | No | Future Bedrock region |
| `BEDROCK_MODEL_ID` | No | Future Bedrock model ID |

## Planned production integrations

The Phase 2 cloud and responsible AI diagram and the 10-minute pitch deck describe the production roadmap. The local Logistics dashboard implements the intake, verification, advisory plan, staff approval, and traceability sequence. Open a case in the incident queue to see the four paths defined by the logistics condition-action mockup.

| Incident | Resolution path |
| --- | --- |
| Delivery delay | Review route, optionally review driver capacity, record demo ETA, approve a customer draft, monitor delivery |
| Missing parcel | Trace parcel, check last scan or hub, investigate, record recovery or escalation |
| Damaged parcel | Request evidence or inspect, review hold or claim, approve a customer draft, record the outcome |
| Failed or wrong delivery | Verify address or proof of delivery, review rescheduling or recovery, confirm the plan, approve a customer draft |

The incident API verifies each action against the approved path and records step evidence, approvals, and audit events in SQLite. Correcting a category invalidates approval for the previous plan. Steps that need live systems identify those dependencies. Staff can document verified findings and record demo decisions locally. Customer drafts remain unsent.

Amazon Cognito, Bedrock, S3, CloudWatch, managed database storage, courier/tracking APIs, incident systems, Gmail, WhatsApp, and production fleet/route services remain future milestones. Production authentication and organisation-level authorisation must be implemented before real operational use.

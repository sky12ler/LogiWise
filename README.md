# LogiWise Phase 2

Ship Smarter. Resolve Faster. Grow Stronger.

LogiWise runs two independent logistics workflows. HappyMart Store uses **Shipping Promise & Profit Protection** to check dispatch readiness, customer commitments and estimated order contribution. SwiftTrack Logistics manages its own incident queue and recovery actions. Admin can review summaries and audit activity for both demo organisations.

## Run locally

Use Node.js 20.9+ and npm. In PowerShell:

```powershell
npm ci
Copy-Item .env.example .env
npm run db:generate
npm run db:push
npm run db:seed
npm run dev
```

On macOS or Linux, copy with `cp .env.example .env`. For an existing checkout, keep your current `.env` and rerun `npm run db:generate`. If you are upgrading from the initial courier-comparison prototype, run `npm run db:push` to add the newer tables. If your database already has the V1 SME order workflow, apply the [V2 upgrade SQL](prisma/patches/v2-promise-profit.sql) once with `npx prisma db execute --schema prisma/schema.prisma --file prisma/patches/v2-promise-profit.sql`. The SQL adds business fields and a decision table while preserving existing rows. If the database is already on V2, skip that SQL command. Restart the local server after the update. The default database is `prisma/dev.db`.

For an existing V2 database, `npm run db:push` applies the PartyRock output schema additions. It adds the quotation review table and nullable shipment and incident source fields. Stop and restart the local app when regenerating Prisma on Windows so its query engine file can be replaced.

Open [localhost:3000](http://localhost:3000). The role picker stores your choice locally. Direct demo links use `/?role=sme`, `/?role=logistics`, and `/?role=admin`. Demo roles are navigation shortcuts. Production deployment requires authentication and tenant-level authorisation.

V4 adds the seller shipping lifecycle, detailed logistics recovery plans and two new SQLite tables. For the upgrade, scenario walkthrough and provider boundaries, see the [V4 delivery report](docs/v4-delivery.md).

V5 adds source reconciliation, seller business-priority ranking, refund-aware contribution and approved WhatsApp/Gmail compose. The [V5 delivery report](docs/v5-delivery.md) lists supported input fields, fixture scenarios, the additive schema changes and the provider boundaries.

## Run the demo on Vercel

Order and incident APIs on Vercel use a hosted libSQL database. Create a new Turso database with the **libSQL** engine and generate a token with write access. In a private, ignored `.env.local` file at the repository root, put the database URL and token in `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`. Initialise the new database once from a local checkout running Node.js 22 or newer.

```powershell
npm ci
npm run db:setup:hosted
```

The setup command applies the current Prisma schema to an empty database. Repeating it against the same schema is safe. If the target already has unrelated tables or a different LogiWise schema, the command stops so that changes can be applied through a reviewed migration.

Add the same two variables under **Project → Settings → Environment Variables** in Vercel for **Production**. Deploy this revision after the variables are saved. A connected deployment should return HTTP 200 for `/api/orders` and `/api/bootstrap?role=logistics`. A fresh seller queue accepts sample imports, and the app seeds the initial logistics demo data on first use.

Keep credentials out of Git and use synthetic demo records in this unauthenticated prototype. Existing local SQLite records stay in the local database. Logistics file attachments still use local storage and require a separate hosted storage integration. [Prisma libSQL setup](https://www.prisma.io/docs/orm/v6/overview/databases/turso) · [Vercel environment variables](https://vercel.com/docs/environment-variables/managing-environment-variables)

## Demo walkthrough

Both workspaces guide you through three numbered stages. On a phone, pick an order or case from its card and use **Back** to return. On desktop, the queue and selected record are side by side.

- **SME:** Choose **Try a sample order**, read the promise and estimated contribution, then choose **Review my options**. Use **More sample scenarios** to load expired and contradictory quotations, missing parcel details and an unsupported service. Financial calculations and decisions use the existing order and approval records.
- **Logistics:** Choose **Try a sample incident** for a documented demo route disruption. Select **Review recovery plan** to verify the tracking record and approve an available action. **Sync demo incidents** loads the full set below. The selected case has Analysis, Incident details and Action history views.

| Recovery path | Example | Expected behaviour |
| --- | --- | --- |
| Delivery delay | `ST-SAMPLE-DELAY` | Show a synthetic scan, compatible reroute and supported ETA. Hide driver reassignment when there is no capacity incident. |
| Missing parcel | `ST-SAMPLE-TRACE` | Review the last known scan and proof of delivery, then log an investigation. |
| Damaged parcel | `ST-SAMPLE-DAMAGE` | Attach evidence, record inspection and open a claims review. |
| Failed attempt | `ST-INC-RED-09` | Review the failure and recipient instructions, then approve an available demo attempt or pickup. |
| Wrong address or delivery | `ST-INC-ADR-51` | Verify instructions and offer correction or interception only when the source supports it. |
| Driver or vehicle incident | `ST-INC-BRK-07`, `ST-SAMPLE-DRIVER`, `ST-SAMPLE-CAPACITY` | Review the affected set. A compatible driver may be approved. An oversized load is directed to dispatcher review. |
| Return or refusal | `ST-SAMPLE-RETURN` | Verify the refusal and merchant instruction, then record the approved return in the demo case. |
| Insufficient information | `ST-SAMPLE-REVIEW` | Request information, assign investigation or escalate. Unsupported operational actions stay unavailable. |

Case evidence attachments support JPEG, PNG and PDF of up to 4 MB. Their metadata is saved in SQLite, and attachment bytes are stored under the ignored local `.logiwise-evidence/` directory. Keep that directory together with the SQLite database for a complete backup. Customer messages remain unsent, with draft export available. Claims actions are review records and do not initiate a payment.

1. **SME · Import → Verify → Act.** Choose **Load promise and profit demos** and open `HM-PROMISE-01`. The selected standard courier misses the commitment and leaves RM25 in estimated contribution. The eligible express service lowers it to RM17. Use **Review financial trade-off**, request approval for the express option, and approve the local decision.
2. **SME · Courier selection or missing data.** `HM-PROMISE-02` starts without a courier and compares expected margins across eligible options. `HM-PROMISE-03` shows a ready shipment whose contribution cannot be verified because product cost is missing. The original demo records are available under **Sync Demo Orders**.
3. **SME · Rate change.** Open `HM-PROMISE-04`, propose and approve keeping its current service, then choose **Simulate RM3 rate increase** under corrective actions. The old decision is flagged for review. Confirm the new cost and contribution before requesting a booking. Marketplace commitment revisions can be requested for manual review.
4. **Logistics · Import → Prioritise → Recover.** Switch role, select **Sync demo incidents**, and open `ST-INC-BRK-07`. Verify its affected shipments and approve the recovery plan. The fleet adapter rejects the 20 kg van for the 32 kg load and accepts the verified compatible driver. Optional rerouting and ETA recalculation update only SwiftTrack demo shipment records.
5. **Admin.** Check the two organisation summaries, review counts, recent approvals, and action outcomes. Failed mock executions appear alongside successful operations.

## CSV imports

CSV uploads support a preview, duplicate detection, invalid-record reporting, and confirmation before importing. Each upload supports up to 100 rows. Header names are case-sensitive.

- Orders require `orderNumber`. The shipping fields are `recipient,destination,postcode,weightKg,lengthCm,widthCm,heightCm,parcelCategory,requiredBy,budget,courier,serviceCode,bookingState,bookingReference`. Use a date in `YYYY-MM-DD` form. Incomplete shipping records with an identifiable order ID import into Requires Review.
- Optional business columns are `sellingPrice,discount,currency,customerShipping,productCost,packagingCost,marketplaceFees,paymentFees,otherCosts,sellerShipping,minimumContribution,minimumMargin,promisedBy,dispatchBy,commitmentType,commitmentSource,platform,deliveryConditions,priority,financialPriorityThreshold`. Commitment types are `SELLER`, `MARKETPLACE`, and `REQUEST`. Financial calculations currently support MYR. Leave missing amounts blank and use explicit zero for confirmed zero charges.
- Incidents require `trackingId,category,description,shipmentStatus`. Optional columns include `incidentNumber,customerImpact,slaHours,evidenceNote,affectedVehicleId`. Choose `Other` to let rules classify clear descriptions or flag ambiguous ones.
- Quotation PDF upload extracts selectable text for review. Incident PDFs, OCR, and importing PDF prices into a verified comparison are outside the local MVP.

## Verification

```powershell
npm test
npm run typecheck
npm run lint
npm run build
```

The API acceptance suite requires a fresh local database. Build first, then in one terminal run:

```powershell
$env:DATABASE_URL = 'file:./phase2-acceptance.db'
npm run db:push
npm start -- --hostname 127.0.0.1 --port 3124
```

In a second terminal, run `node tests/workflows.mjs`. The suite writes synthetic records. Use a new disposable database filename for a repeat run. The database path is set only in the first terminal.

## Integration boundaries

- `DATABASE_URL` configures the SQLite file. The orange assistant button is available throughout the seller and operations workspaces. It uses deterministic rules and persisted, workspace-scoped evidence by default. Closing the panel or navigating within a workspace preserves the current chat. Switching roles starts a new conversation.
- Synthetic quotations carry service limits, itemised charges, source references, and expiry. Local booking requests never contact a courier. External booking confirmations can be recorded from supplied references, with the seller action audited.
- SwiftTrack’s mock fleet checks shipment scope, route zone, availability, and remaining payload. Gmail and WhatsApp drafts stay local and unsent.
- Cognito, cloud storage and monitoring, and production courier, OMS, TMS, CRM and tracking integrations remain future work. The supplied cloud plan and pitch deck describe that roadmap. The two business workflows deliberately maintain separate operational records.

### PartyRock output scenarios

- **Seller.** Upload the combined quotation PDF or use **Try PartyRock quotation** under **More sample scenarios**. The original document supports a price and ETA comparison but does not document parcel eligibility. The built-in synthetic scenario supplies explicit eligibility and demonstrates the RM12 recommendation and RM3 savings. The missing-budget scenario preserves the deadline check while prompting for clarification.
- **Seller trade-off.** **Try RM7 contribution trade-off** opens the RM27 versus RM20 example. Review and approve the eligible alternative to record the lower contribution and the improved delivery fit.
- **Operations.** **Load PartyRock 10-case queue** opens the isolated imported batch with 2 high, 3 medium, 4 low and 1 review case. **Import incident PDF** also accepts the original text-based report and previews identifiable cases before saving. **Try reported damage** demonstrates safe draft generation when shipment status and tracking details are absent.
- PDF extraction supports selectable text in recognised MYR quotation rows and labelled incident sections. Scans, OCR, embedded image analysis, and arbitrary layouts require manual evidence entry. Document comparisons are advisory. Labels, pickup, live tracking confirmation, and external message delivery require provider integrations. Draft text can be copied and local approvals are audited.
- See the [output parity audit](docs/output-parity.md) for the original outputs and their existing workflow dependencies.

### Optional Amazon Bedrock chat

Set `AI_PROVIDER=bedrock`, `AWS_REGION`, and `BEDROCK_MODEL_ID` on the Next.js server. Use a Converse-compatible model or inference profile available to your account and an AWS identity with `bedrock:InvokeModel` access to it. The AWS SDK uses its standard server-side credential chain. You can also configure `BEDROCK_GUARDRAIL_ID` and `BEDROCK_GUARDRAIL_VERSION` together.

When enabled, Bedrock receives the message, recent user questions for the same record or general topic, and the selected record's server-verified evidence summary. The assistant offers guidance. The existing workflow controls remain responsible for recording approvals and actions.

## Contribution and decision evidence

The server calculates with integer sen. Estimated contribution subtracts recorded direct costs from selling revenue after discount and adds the shipping amount charged to the customer as revenue. Marketplace, payment, packaging, other fulfilment and seller-paid carrier costs must be explicit for a complete estimate. A verified current quote may supply the shipping cost. Aggregate contribution includes only complete MYR records. Zero revenue leaves the margin percentage undefined.

Shipping deadlines are compared with the documented ETA range. An estimate spanning the commitment is a potential conflict. An earliest ETA after the date is a confirmed incompatibility with that estimate. An informal customer request is advisory. The decision record binds a pending approval to the order facts and quote snapshot, then rechecks them at approval. Confirmation means the local decision was recorded. Booking and customer communication retain their own states.

## Guided workspace release

The previous dashboards exposed intake, analysis, and actions together. The guided release splits each into intake, selected-record review, then approved action. It reuses the existing order, incident, evidence, approvals, and audit tables. There is no new schema migration for this release. Previously approved case plans remain reviewable, and changing case facts or reopening a case requires a fresh plan approval.

SME checks include delivery-promise conflict, contribution or budget risk, incomplete shipping fields, service restrictions, expired or contradictory quotes, changed evidence after approval, and uncertain booking state. Missing business data remains unknown and does not stop unrelated shipping checks.

Source changes for the guided release:

- Experience: `components/role-selector.tsx`, `components/logiwise-app.tsx`, `components/workflow-steps.tsx`, `components/logistics-dashboard.tsx`, `components/resolution-plan.tsx`, `components/shipping-operations.tsx`, `components/promise-profit.tsx`.
- API routes: `app/api/bootstrap/route.ts`, `app/api/fleet/route.ts`, `app/api/incidents/route.ts`, `app/api/incidents/[id]/route.ts`, `app/api/incidents/[id]/evidence/route.ts`, `app/api/orders/route.ts`.
- Rules, adapters and fixtures: `lib/db.ts`, `lib/resolution-plan.ts`, `lib/recovery-evidence.ts`, `lib/demo-fleet.ts`, `lib/shipping-readiness.ts`, `lib/sme-orders.ts`.
- Verification and local setup: `tests/resolution-plan.test.ts`, `tests/workflows.mjs`, `.gitignore`, `README.md`.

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

Open [localhost:3000](http://localhost:3000). The role picker stores your choice locally. Direct demo links use `/?role=sme`, `/?role=logistics`, and `/?role=admin`. Demo roles are navigation shortcuts. Production deployment requires authentication and tenant-level authorisation.

## Demo walkthrough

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

- `DATABASE_URL` configures the SQLite file. The demo works without AWS credentials. The assistants use deterministic rules and persisted evidence.
- Synthetic quotations carry service limits, itemised charges, source references, and expiry. Local booking requests never contact a courier. External booking confirmations can be recorded from supplied references, with the seller action audited.
- SwiftTrack’s mock fleet checks shipment scope, route zone, availability, and remaining payload. Gmail and WhatsApp drafts stay local and unsent.
- Amazon Bedrock, Cognito, cloud storage and monitoring, and production courier, OMS, TMS, CRM and tracking integrations remain future work. The supplied cloud plan and pitch deck describe that roadmap. The two business workflows deliberately maintain separate operational records.

## Contribution and decision evidence

The server calculates with integer sen. Estimated contribution subtracts recorded direct costs from selling revenue after discount and adds the shipping amount charged to the customer as revenue. Marketplace, payment, packaging, other fulfilment and seller-paid carrier costs must be explicit for a complete estimate. A verified current quote may supply the shipping cost. Aggregate contribution includes only complete MYR records. Zero revenue leaves the margin percentage undefined.

Shipping deadlines are compared with the documented ETA range. An estimate spanning the commitment is a potential conflict. An earliest ETA after the date is a confirmed incompatibility with that estimate. An informal customer request is advisory. The decision record binds a pending approval to the order facts and quote snapshot, then rechecks them at approval. Confirmation means the local decision was recorded. Booking and customer communication retain their own states.

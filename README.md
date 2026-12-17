# LogiWise Phase 2

Ship Smarter. Resolve Faster. Grow Stronger.

LogiWise runs two independent logistics workflows. HappyMart Store uses **Shipping Promise & Profit Protection** to check dispatch readiness, customer commitments and estimated order contribution. SwiftTrack Logistics manages its own incident queue and recovery actions. Admin can review summaries and audit activity for both demo organisations.

## Why AI

Shipping quotations, orders and incident reports arrive in different formats, with unclear, missing or conflicting information. Fixed rules can calculate profit and check deadlines, but they cannot read these well. So each part does what it is good at:

- **AI (Amazon Bedrock)** reads PDF quotations, suggests an incident's category, explains cases in plain language, answers questions and drafts customer emails.
- **Business rules** calculate profit, check deadlines, courier limits and vehicle capacity, set incident priority and rank couriers.
- **A person** approves every important action.

**Why Amazon Bedrock:** it gives us a choice of models and Guardrails without running our own AI servers, and it works with AWS permissions and monitoring.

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

V7 adds condition-based incident recovery, covering 18 categories, an action matrix, a ten-item feasibility checklist, and a recovery plan that is accepted, approved, revalidated before each step and can be replanned. It also adds weighted, evidence-based priority for logistics and SME queues. The [V7 delivery report](docs/v7-delivery.md) covers the LOG-01 walkthrough and the additive schema upgrade.

## Run the demo on AWS

The public demo runs at **https://dwq7sfd64fy2i.cloudfront.net**. Since 2026-12-16 it runs on AWS Lambda behind CloudFront and API Gateway (ap-southeast-5, Malaysia). The data is in a Turso (libSQL) database in Singapore, evidence files are in a private S3 folder, and AI features call Amazon Bedrock (Nova 2 Lite, with Claude Haiku 4.5 as backup and as the AI Confidence checker) through a Bedrock Guardrail. The earlier EC2 server is stopped and kept for switching back.

```mermaid
flowchart LR
  user([User browser]) -->|HTTPS| cf["CloudFront + WAF<br/>caches /_next/static/* only"]
  cf -->|HTTPS + secret header| apigw["API Gateway REST API<br/>stage prod, 50 req/s"]
  apigw --> lambda["Lambda logiwise-live<br/>Next.js, arm64, 2048 MB"]
  lambda -->|libSQL over HTTPS| turso[("Turso logiwise-live<br/>Singapore")]
  lambda -->|Converse API| bedrock["Amazon Bedrock<br/>Nova 2 Lite, Claude Haiku 4.5<br/>+ Guardrail"]
  lambda -->|evidence files| s3[(S3 bucket<br/>evidence/ and backups/)]
  lambda -->|secrets at start| ssm[SSM Parameter Store]
  backup["Lambda logiwise-live-backup<br/>every 6 hours"] -->|read| turso
  backup -->|backups/turso-live-*.json.gz| s3
```

- CloudFront gives HTTPS and keeps the WAF (`logiwise-waf`, 300 requests per 5 minutes per IP). It adds a secret `x-origin-verify` header; the app (`proxy.ts`) refuses requests without it, so calling API Gateway directly returns 403.
- Secrets (Turso token, origin secret, Gmail settings) are SecureString parameters in SSM. `lambda/start.mjs` loads them when a Lambda environment starts; they are never in the code package or logs.
- A small warmer calls the home page 3 times in parallel every 5 minutes so visitors rarely wait for a cold start.
- The app's AWS role allows only Nova 2 Lite, Claude Haiku 4.5, the LogiWise Guardrail, the `evidence/` folder, its own SSM settings and its own logs (kept 7 days).
- Limits on Lambda: uploads of 4 MB, and 29 s per request (the quotation reader stops at 25 s).
- The app is an unauthenticated prototype: use synthetic demo records only.
- Deployment uses temporary AWS SSO credentials, with no long-lived access keys. The AWS resources are planned for removal on 31 December 2026.

**Last working version:** Git tag `lambda-live-2026-12-17-email` (live since the evening of 17 December 2026: the UI update and the customer email update; the version before it is `lambda-live-2026-12-17-confidence`, live since 1:27 pm). To roll back, check out that tag and deploy it again with the steps in [REDEPLOY.md](REDEPLOY.md); the database is not changed.

How to deploy, back up, restore and switch back to EC2: [REDEPLOY.md](REDEPLOY.md).

## V6 workspace navigation

| Workspace | Destinations |
| --- | --- |
| SME | Overview, Orders & Attention, Shipping Decisions, Shipments & Tracking, Activity & History |
| Logistics | Overview, Incident Queue, Recovery Plans, Fleet & Resources, Activity & History |

From **Shipping Decisions** or **Recovery Plans**, choose a feature and select **Use Existing Order**, **Use Existing Incident**, or **Try Example**. Try Example opens one matching synthetic record directly in the decision view. Queue filters and selected records can be reopened through the URL. **Back to List** returns to the contextual list. The record shows the three business stages, and protected actions remain in the approval stage.

For a short walkthrough, try **Promise vs Profit** to compare the RM27 and RM20 estimated order contributions against the RM22 target. Switch to Logistics and try **Vehicle Breakdown** (LOG-01): an 80 kg transfer to DRV-012 on RT-07, the rejected drivers and routes with reasons, the feasibility checklist and the weighted priority score. Then accept and approve the plan, and use the scenario control to make DRV-012 unavailable to see revalidation and Replan. The earlier batch and fixture tools are still available under **Developer / Demo Test Data**.

Use **Help → Restart Guided Tour** to replay the six steps for the current role. [V6 team user manual (PDF)](public/docs/logiwise-v6-team-user-manual.pdf) · [Editable manual](docs/logiwise-v6-team-user-manual.html) · [V6 delivery report](docs/v6-delivery.md)

Case evidence attachments support JPEG, PNG and PDF of up to 4 MB. Their metadata is saved in the database. Locally the files are stored under the ignored `.logiwise-evidence/` directory (keep it with the local database for a complete backup); on AWS they are stored in the private S3 bucket when `EVIDENCE_BUCKET` is set. Customer messages open as drafts. Claims actions produce review records.

## CSV imports

CSV uploads support a preview, duplicate detection, invalid-record reporting, and confirmation before importing. Each upload supports up to 100 rows. Header names are case-sensitive.

- Orders require `orderNumber`. The shipping fields are `recipient,destination,postcode,weightKg,lengthCm,widthCm,heightCm,parcelCategory,requiredBy,budget,courier,serviceCode,bookingState,bookingReference`. Use a date in `YYYY-MM-DD` form. Incomplete shipping records with an identifiable order ID import into Requires Review.
- Optional business columns are `sellingPrice,discount,currency,customerShipping,productCost,packagingCost,marketplaceFees,paymentFees,otherCosts,sellerShipping,minimumContribution,minimumMargin,promisedBy,dispatchBy,commitmentType,commitmentSource,platform,deliveryConditions,priority,financialPriorityThreshold`. Commitment types are `SELLER`, `MARKETPLACE`, and `REQUEST`. Financial calculations currently support MYR. Leave missing amounts blank and use explicit zero for confirmed zero charges.
- Incidents require `trackingId,category,description,shipmentStatus`. Optional columns include `incidentNumber,customerImpact,slaHours,evidenceNote,affectedVehicleId`. Choose `Other` to let rules classify clear descriptions or flag ambiguous ones.
- Quotation and supported incident PDFs require selectable text. Quotation PDF parsing generates a review and does not convert extracted prices into a verified comparison.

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
- SwiftTrack’s mock fleet checks shipment scope, route zone, availability, and remaining payload. Customer drafts stay local until an operator sends a message. The default demo opens external Gmail and WhatsApp composers.
- Cognito, cloud storage and monitoring, and production courier, OMS, TMS, CRM and tracking integrations remain future work. The supplied cloud plan and pitch deck describe that roadmap. The two business workflows deliberately maintain separate operational records.

### Optional Gmail sending through VeriCargo

Connecting Gmail is optional. Without it, LogiWise works as before, including **Open in Gmail**. The **Connect Gmail** button sits at the top right of the welcome page and of both workspaces. Its pop-up offers **Connect as SME** and **Connect as Logistics**: both sign in the same Google account, and only the note differs.

- **Google:** LogiWise reuses the VeriCargo **Web application** OAuth client and its `https://mail.google.com/` scope, unchanged. Each app address needs its callback under **Authorized redirect URIs**: `http://localhost:3000/api/auth/callback/google` locally, `https://dwq7sfd64fy2i.cloudfront.net/api/auth/callback/google` on CloudFront.
- **No database tables:** the sign-in is kept in an encrypted, HTTP-only browser cookie. It lasts 8 hours: Google's 1-hour access token is renewed silently with the offline renewal token. **Sign out** clears the cookie only. It does not revoke the Google grant, because that would also remove VeriCargo's Gmail access for the mailbox.
- **Settings** (`.env.local` locally, server `.env` in production): `GOOGLE_GMAIL_CLIENT_ID`, `GOOGLE_GMAIL_CLIENT_SECRET`, `GOOGLE_GMAIL_APP_ORIGIN` (the exact app origin, `https://` except on localhost), `GOOGLE_GMAIL_ENCRYPTION_KEY` (generate with `node -p "require('node:crypto').randomBytes(32).toString('hex')"`), `GOOGLE_GMAIL_SME_SENDERS` / `GOOGLE_GMAIL_LOGISTICS_SENDERS` (allowed sender mailboxes), and `GOOGLE_GMAIL_DEMO_RECIPIENT`.
- **Receiver:** SME sends to the **Demo recipient** box, or to `GOOGLE_GMAIL_DEMO_RECIPIENT` when the box is blank. Logistics always sends to `GOOGLE_GMAIL_DEMO_RECIPIENT`.
- **Customer Response Draft buttons** (never greyed out; a missing detail is explained when clicked), in order: **Generate reply** writes an email-style draft (SME uses the same layout as Logistics). **Copy message**. **Save & approve** saves and approves in one click. **Open in WhatsApp** needs a number and the destination check. **Send email** saves, approves and sends from the signed-in Gmail in one click, or opens the sign-in pop-up when signed out.
- **SME "Tell the customer" step:** sending does not finish it. On booked orders the draft pop-up has a **Done** button that finishes the step and moves to the next one; it asks first if nothing was sent.
- **Logistics "Review the customer update" step:** the same **Generate reply**, **Save & approve** and **Send email** buttons. Save & approve, or a successful send, records the step.
- **Duplicates:** sending the exact same email (receiver, subject and message) again asks first. Each step adds a line to the order or incident history, including "Sent via Gmail". Gmail accepting a message does not confirm it reached the inbox.

### PartyRock output scenarios

- **Seller.** Upload the combined quotation PDF or use **Try PartyRock quotation** under **More sample scenarios**. The original document supports a price and ETA comparison but does not document parcel eligibility. The built-in synthetic scenario supplies explicit eligibility and demonstrates the RM12 recommendation and RM3 savings. The missing-budget scenario preserves the deadline check while prompting for clarification.
- **Seller trade-off.** **Try RM7 contribution trade-off** opens the RM27 versus RM20 example. Review and approve the eligible alternative to record the lower contribution and the improved delivery fit.
- **Operations.** **Load PartyRock 10-case queue** opens the isolated imported batch with 2 high, 3 medium, 4 low and 1 review case. **Import incident PDF** also accepts the original text-based report and previews identifiable cases before saving. **Try reported damage** demonstrates safe draft generation when shipment status and tracking details are absent.
- PDF extraction supports selectable text in recognised MYR quotation rows and labelled incident sections. Scans, OCR, embedded image analysis, and arbitrary layouts require manual evidence entry. Document comparisons are advisory. Labels, pickup, live tracking confirmation, and external message delivery require provider integrations. Draft text can be copied and local approvals are audited.
- See the [output parity audit](docs/output-parity.md) for the original outputs and their existing workflow dependencies.

### Optional Amazon Bedrock chat

Set `AI_PROVIDER=bedrock`, `AWS_REGION`, and `BEDROCK_MODEL_ID` on the Next.js server. Use a Converse-compatible model or inference profile available to your account and an AWS identity with `bedrock:InvokeModel` access to it. The AWS SDK uses its standard server-side credential chain. You can also configure `BEDROCK_GUARDRAIL_ID` and `BEDROCK_GUARDRAIL_VERSION` together.

When enabled, Bedrock receives the message, recent user questions for the same record or general topic, and the selected record's server-verified evidence summary. The assistant offers guidance. The existing workflow controls remain responsible for recording approvals and actions.

Model: `global.amazon.nova-2-lite-v1:0`. Why: good enough on our 5 inputs, faster on 4 of 5, and about one third of the cost of Claude Haiku 4.5, which gave the better answer on 3 of 5. See [docs/model-choice.md](docs/model-choice.md).

Backup: if Nova is down, refuses access, is rate limited or takes too long, the same request goes to `global.anthropic.claude-haiku-4-5-20251001-v1:0` (`BEDROCK_BACKUP_MODEL_ID`), with the same Guardrail. After a switch, Nova is skipped for 60 seconds. The screens and logs show which model answered.

AI Confidence: a second model (`BEDROCK_CHECKER_MODEL_ID`, Claude Haiku 4.5) compares the recommended recovery option with the incident report, tracking record, fleet records and delivery deadline, and shows High, Medium or Low with the reason for each source. Code works out the level from the AI's quoted sentences. It never changes the recommendation, its Readiness score (the rule-based score, formerly called confidence) or the approval. Nova is not used here: it gave false alarms in testing.

All AI prompts and their settings: [docs/prompts.md](docs/prompts.md).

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

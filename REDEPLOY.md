# LogiWise on AWS

**Live site: https://dwq7sfd64fy2i.cloudfront.net**

Since 2026-12-16 the site runs on AWS Lambda. HTTPS through CloudFront; `http://` redirects to `https://`. No sign-in; use synthetic demo data only. The EC2 server that ran it before is **stopped, not deleted**, so the site can be switched back (see [Switch back to EC2](#switch-back-to-ec2)).

## Resources (account 632759407074)

| Resource | Name / ID | Region |
|---|---|---|
| CloudFront distribution (the website link) | `E2PFBBY6EEYF02` → `dwq7sfd64fy2i.cloudfront.net` | global |
| AWS WAF web ACL on CloudFront | `logiwise-waf`, rule `api-rate-limit` (300 requests per 5 minutes per IP) | global (us-east-1) |
| 5xx alarm → email | `logiwise-5xx` → SNS `logiwise-alerts` | us-east-1 |
| Live stack (CloudFormation / SAM) | `logiwise-lambda-live`: function `logiwise-live`, REST API `logiwise-live` (`dsx1vxv7db`), warmer `logiwise-live-warmer`, backup `logiwise-live-backup` | ap-southeast-5 |
| Test stack (no website of its own) | `logiwise-lambda-test`: function `logiwise-test`, REST API `logiwise-test` | ap-southeast-5 |
| Live database | Turso `logiwise-live` (group `logiwise`, AWS ap-southeast-1) | Singapore |
| Test database | Turso `logiwise-test` (same group) | Singapore |
| Private S3 bucket | `logiwise-deploy-632759407074-aps5`: `lambda/` code packages, `evidence/` live evidence files, `evidence-test/`, `backups/` (deleted after 30 days), `cloudfront/` saved CloudFront settings | ap-southeast-5 |
| Secrets (SSM Parameter Store, SecureString) | `/logiwise-lambda/{live,test}/TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `ORIGIN_VERIFY_SECRET`; `/logiwise/GOOGLE_GMAIL_*` (7) | ap-southeast-5 |
| Bedrock Guardrail (Standard tier) | `logiwise-guardrail`, ID `i2oz93bjc0wg`, version `1`, profile `apac.guardrail.v1:0` | ap-southeast-1 |
| Cost budget with email alerts | `logiwise`, USD 20 per month, emails at 50% and 75% | global (Billing) |
| Old EC2 server (**stopped**) | `i-05e1a7e1f6abc68f3`, disk `vol-017dbe4ee0ef0f6fe` (20 GB), no fixed IP (Elastic IP released 2026-12-16), security group `sg-04e465d60f344686e` | ap-southeast-5 |
| EC2 disk snapshots | `snap-0121854068a006ba4` (final, 2026-12-16, taken with the server stopped), `snap-0ed1e27f3bb99ffa2` (2026-12-07) | ap-southeast-5 |

**Sign-in is short-term.** The `logiwise-sandbox` profile uses AWS IAM Identity Center (SSO). Run `aws sso login --profile logiwise-sandbox` again when a command says the token has expired. The AWS CLI is at `C:\Program Files\Amazon\AWSCLIV2\aws.exe` if `aws` is not on PATH.

**Planned deletion date:** 31 December 2026

## How a request flows

1. CloudFront (with the WAF) receives the request. `/_next/static/*` (build files with content-hashed names) is cached and compressed (`CachingOptimized`). Pages and `/api/*` are never cached (`CachingDisabled`).
2. CloudFront forwards to API Gateway `https://dsx1vxv7db.execute-api.ap-southeast-5.amazonaws.com`, origin path `/prod`, HTTPS only, timeout 30 s, origin request policy `AllViewerExceptHostHeader` (API Gateway rejects a foreign `Host`). It adds the header `x-origin-verify` with the value from `/logiwise-lambda/live/ORIGIN_VERIFY_SECRET`.
3. API Gateway (stage `prod`, throttling 50 requests/s with bursts of 100, all responses passed as binary) invokes the Lambda function.
4. `logiwise-live` (Node 24, arm64, 2048 MB, timeout 30 s) runs the Next.js standalone server behind the Lambda Web Adapter layer. `proxy.ts` refuses any request without the right `x-origin-verify` header (403), so API Gateway can't be called directly. The AI rate limit (10 calls per minute per visitor) reads `CloudFront-Viewer-Address`, which CloudFront sets and visitors can't forge.

Environment of the live function (no secrets): `AI_PROVIDER=bedrock`, `BEDROCK_REGION=ap-southeast-1`, `BEDROCK_MODEL_ID=global.amazon.nova-2-lite-v1:0`, `BEDROCK_BACKUP_MODEL_ID` and `BEDROCK_CHECKER_MODEL_ID` (both `global.anthropic.claude-haiku-4-5-20251001-v1:0`), `BEDROCK_GUARDRAIL_ID=i2oz93bjc0wg`, `BEDROCK_GUARDRAIL_VERSION=1`, `EVIDENCE_BUCKET`, `EVIDENCE_PREFIX=evidence/`, and `SSM_PARAMETERS`, the list of SecureString names that `lambda/start.mjs` loads into the environment when an environment starts. `BEDROCK_REGION` is needed because Lambda reserves `AWS_REGION` for its own region.

Limits that come from API Gateway and Lambda: a request ends after 29 s (the quotation reader stops at 25 s), and uploads are limited to 4 MB.

### Permissions

- `logiwise-lambda-live-ap-southeast-5` (the app): `bedrock:InvokeModel` on Nova 2 Lite and Claude Haiku 4.5 only, `bedrock:ApplyGuardrail` on the LogiWise Guardrail and its `apac.guardrail.v1:0` profile only, `s3:GetObject/PutObject/DeleteObject` on `evidence/*` (and `ListBucket` for that prefix), `ssm:GetParameters` on its own 3 parameters and `/logiwise/GOOGLE_GMAIL_*`, and its own log group.
- `logiwise-lambda-live-warmer-…`: its own logs only.
- `logiwise-lambda-live-backup-…`: reads the 2 live Turso parameters, writes `backups/turso-live-*`, its own logs.
- Logs: CloudWatch Logs `/aws/lambda/logiwise-live`, `-warmer` and `-backup`, kept 7 days. The app logs metadata only (agent, outcome, timings), never record text, AI replies or secrets.

### Bedrock Guardrail

- Every Bedrock call from the app (chatbot, incident classification and analysis, quotation reading, customer email) passes `BEDROCK_GUARDRAIL_ID` and `BEDROCK_GUARDRAIL_VERSION` to the Converse API. The app needs both or neither; one alone stops AI with an error.
- The Guardrail is in ap-southeast-1, the same region as `BEDROCK_REGION`. Its Standard tier uses the `apac.guardrail.v1:0` cross-Region profile (ap-southeast-1, ap-southeast-2, ap-south-1, ap-northeast-1, ap-northeast-2, ap-northeast-3); the role's `ApplyGuardrail` permission covers it in those regions.
- Version 1 filters violence, misconduct, hate, sexual content and insults (input and output, medium), prompt attacks (input, medium) and profanity. It denies the topics "Illegal activities" and "Self-harm instructions", and blocks US social security and card numbers. A blocked message gets "Sorry, I can't help with that request."
- Proof that it runs: CloudWatch, region ap-southeast-1, namespace `AWS/Bedrock/Guardrails`, metric `Invocations` with dimension `GuardrailArn`.

### Gmail settings

The 7 `GOOGLE_GMAIL_*` values are SecureString parameters under `/logiwise/` (ap-southeast-5), the same ones EC2 used, so the encryption key and `GOOGLE_GMAIL_APP_ORIGIN=https://dwq7sfd64fy2i.cloudfront.net` are unchanged. The Google OAuth client must list `https://dwq7sfd64fy2i.cloudfront.net/api/auth/callback/google` as a redirect URI. After changing a value with `aws ssm put-parameter --name /logiwise/<NAME> --type SecureString --value <value> --overwrite`, redeploy (or update the function's configuration) so new environments load it.

## Data

- **Database:** Turso `logiwise-live`. It was copied from the final EC2 backup (`backups/dev-20261216-143201.db`) with `infra/copy-to-turso.ps1`, which checks every cell. EC2 stored dates as a mix of numbers and text; the copy wrote them all as ISO text (`2026-12-06T01:38:01.707+00:00`) with the same instant, so lists now sort by real time.
- **Evidence files:** `s3://logiwise-deploy-632759407074-aps5/evidence/<evidence id>` (private, AES256). The 14 older evidence records have no file (those files were never on EC2), so their downloads return 404, as before.
- **Backups:** `logiwise-live-backup` runs every 6 hours and writes `backups/turso-live-<UTC time>.json.gz` (every table's schema and rows, read in one read transaction). The bucket's rule on `backups/` deletes copies after 30 days. Run one now:
  ```powershell
  aws lambda invoke --function-name logiwise-live-backup --profile logiwise-sandbox --region ap-southeast-5 backup-result.json
  ```
- **Restore a backup** (tested on 2026-12-16 into `logiwise-test`, 0 differences):
  ```powershell
  aws s3 cp s3://logiwise-deploy-632759407074-aps5/backups/turso-live-<time>.json.gz . --profile logiwise-sandbox --region ap-southeast-5
  node infra/restore-turso-backup.mjs --backup turso-live-<time>.json.gz --out restored.db
  .\infra\copy-to-turso.ps1 -Source restored.db -Target test -Replace     # try it on test first
  .\infra\copy-to-turso.ps1 -Source restored.db -Target live -Replace     # only to replace live data on purpose
  ```
  `copy-to-turso.ps1` refuses any database other than `logiwise-<target>`, refuses a database that already has tables unless `-Replace` is given, writes in one transaction, and reads every cell back.

## Scripts (run in PowerShell from the project folder)

| Script | What it does |
|---|---|
| `infra\set-turso-secret.ps1 -Target live\|test` | Saves a Turso URL and token in SSM (the token is typed at a hidden prompt). |
| `infra\new-origin-secret.ps1 -Target live\|test` | Creates a random `ORIGIN_VERIFY_SECRET` in SSM without showing it. `-Rotate` replaces it (then redeploy and update CloudFront's header). |
| `infra\copy-to-turso.ps1 -Source <file.db> -Target live\|test [-Replace]` | Copies a SQLite file into a Turso database and checks every cell. |
| `infra\deploy-lambda.ps1 -Target live -MemorySize 2048 -WarmUrl https://dwq7sfd64fy2i.cloudfront.net/` | Uploads the package and deploys the live stack. |
| `infra\deploy-lambda.ps1 -Target test -MemorySize 2048 [-TestDistribution]` | Deploys the test stack; `-TestDistribution` adds a temporary CloudFront for testing. |
| `infra\switch-back-to-ec2.ps1 -Saved <file> [-Ec2Domain <name>]` | Points the website back to EC2. |

## Update the live app with new code

1. Check and build (Turso variables blank so the build does not touch a database):
   ```powershell
   npx tsc --noEmit; npx eslint .; npx vitest run
   $env:TURSO_DATABASE_URL=' '; $env:TURSO_AUTH_TOKEN=' '; npx next build
   node lambda/package.mjs
   ```
   `lambda/package.mjs` builds `.lambda-build/logiwise-lambda.zip` from the standalone output: Linux arm64 Prisma engine and sharp, `run.sh`, the startup wrapper and the backup function. It removes `.env` files and local evidence and refuses to package secret-looking files.
2. Try it on the test stack first: `.\infra\deploy-lambda.ps1 -Target test -MemorySize 2048 -TestDistribution`, test on the `TestUrl` it prints (it uses `logiwise-test`), then deploy again without `-TestDistribution` to delete the temporary CloudFront.
3. Deploy live: `.\infra\deploy-lambda.ps1 -Target live -MemorySize 2048 -WarmUrl https://dwq7sfd64fy2i.cloudfront.net/`
4. Check `https://dwq7sfd64fy2i.cloudfront.net/?role=sme` and `/api/orders`.

**Roll back the code:** every package stays in `s3://logiwise-deploy-632759407074-aps5/lambda/` (named after the commit and a hash). Redeploy an earlier one by checking out that commit and repeating steps 1 and 3, or run `aws cloudformation deploy` with the earlier `CodeKey`. The database is not part of a code rollback.

If the Prisma schema changes, apply the change to `logiwise-test` first, then to `logiwise-live`, before deploying the code that needs it.

## Switch back to EC2

The saved CloudFront settings from before the switch are in `cloudfront-E2PFBBY6EEYF02-ec2-20261216-223748.json` and in `s3://logiwise-deploy-632759407074-aps5/cloudfront/`.

1. Start the server: `aws ec2 start-instances --instance-ids i-05e1a7e1f6abc68f3 --profile logiwise-sandbox --region ap-southeast-5`, then wait until `aws ec2 wait instance-running ...` returns. The app starts by itself (systemd).
2. Point the website back:
   ```powershell
   .\infra\switch-back-to-ec2.ps1 -Saved cloudfront-E2PFBBY6EEYF02-ec2-20261216-223748.json
   ```
   It waits until CloudFront reports `Deployed` (3 to 5 minutes) and prints the EC2 origin. **The Elastic IP was released on 2026-12-16, so always add `-Ec2Domain`** with the address read as below.
3. EC2 has the data as it was at 2026-12-16 14:32 UTC. Anything saved on Lambda after the switch exists only in `logiwise-live`; to keep it, copy it back by hand (for example from a `turso-live` backup restored to a SQLite file and installed on the server as in the old restore steps).

**New address after every start:** after step 1 the server has a new public address. Read its name with `aws ec2 describe-instances --instance-ids i-05e1a7e1f6abc68f3 --profile logiwise-sandbox --region ap-southeast-5 --query "Reservations[0].Instances[0].PublicDnsName" --output text` and run step 2 with `-Ec2Domain <that name>`. The security group still only accepts CloudFront, and the website link does not change. The address changes again after every stop and start.

**If the server or its disk is gone:** create a volume from snapshot `snap-0121854068a006ba4`, attach it as the root disk of a new t4g.small in the same subnet with `logiwise-ec2-role` and security group `sg-04e465d60f344686e`, then use its public DNS name as above.

## Old EC2 server (stopped)

- Stopped on 2026-12-16 after the final backup and snapshot. Termination protection is on; nothing on its disk was changed or deleted.
- While stopped it costs only its 20 GB disk and the snapshots. Its Elastic IP `43.217.111.190` was released on 2026-12-16; a new public address is given at each start.
- On the disk: app in `/opt/logiwise`, data in `/opt/logiwise/prisma/dev.db`, service `logiwise` (starts on boot), `/usr/local/bin/logiwise-env` writes the Gmail settings from SSM `/logiwise/*` before each start, `logiwise-backup.timer` uploads `backups/dev-<time>.db` every 6 hours while it runs.
- Run a command on it when it is running (no SSH): `aws ssm send-command --profile logiwise-sandbox --region ap-southeast-5 --instance-ids i-05e1a7e1f6abc68f3 --document-name AWS-RunShellScript --parameters "commands=['systemctl status logiwise --no-pager']"`.
- The alarm `logiwise-reboot-on-instance-check` only acts while the server runs.

## Costs and clean-up

- Lambda, API Gateway, the warmer and the backups cost cents per month at demo traffic. Bedrock is charged per request (about USD 0.21 for the first half of December). Turso is on its own plan.
- The stopped EC2 server costs its disk (about USD 2 per month) and the snapshots.
- Remove the Lambda hosting: disable CloudFront first (or switch back), then delete the stacks `logiwise-lambda-live` and `logiwise-lambda-test` (`aws cloudformation delete-stack`), the SSM parameters, and the Turso databases.
- Remove EC2: turn off termination protection (`aws ec2 modify-instance-attribute --instance-id i-05e1a7e1f6abc68f3 --no-disable-api-termination`), terminate the instance (**deletes the disk**), delete the snapshots and the security group, remove `logiwise-ec2-role` from its instance profile and delete both.
- Remove everything else: disable and delete the CloudFront distribution, the WAF web ACL and the alarm, then empty and delete the bucket.

## New sandbox

Create the Turso databases (`logiwise-live`, `logiwise-test`) and save them with `set-turso-secret.ps1`, create the origin secrets, create the S3 bucket and the 7 Gmail parameters, then run `deploy-lambda.ps1` for test and live, and point a CloudFront distribution at the live API as described above. Change the account ID in the bucket name and in `infra/template.yaml` defaults.

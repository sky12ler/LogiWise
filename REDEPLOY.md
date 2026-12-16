# LogiWise on AWS

**Live site: https://dwq7sfd64fy2i.cloudfront.net**

HTTPS through CloudFront. `http://` redirects to `https://`. The server itself only accepts traffic from CloudFront, so the old `http://<ip>:3000` links no longer work. No sign-in; use synthetic demo data only.

## Resources (account 632759407074)

| Resource | Name / ID | Region |
|---|---|---|
| CloudFront distribution (HTTPS, caching off) | `E2PFBBY6EEYF02` → `dwq7sfd64fy2i.cloudfront.net` | global |
| EC2 instance (t4g.small, Amazon Linux 2023, 20 GB gp3) | `i-05e1a7e1f6abc68f3`, tag `Name=logiwise` | ap-southeast-5 |
| Elastic IP (fixed address, survives stop/start) | `eipalloc-0f68c161acbd098ea` = `43.217.111.190` | ap-southeast-5 |
| Security group: TCP 3000 from CloudFront prefix list `pl-09076f83e90b139d0` only, no SSH | `sg-04e465d60f344686e` (`logiwise-web`) | ap-southeast-5 |
| Private S3 bucket: deploy packages and database backups | `logiwise-deploy-632759407074-aps5` | ap-southeast-5 |
| Disk snapshot (full server restore point) | `snap-0ed1e27f3bb99ffa2` (2026-12-07, after Turso import) | ap-southeast-5 |
| IAM role and instance profile | `logiwise-ec2-role` | global |
| Bedrock Guardrail (Standard tier) | `logiwise-guardrail`, ID `i2oz93bjc0wg`, version `1`, cross-Region profile `apac.guardrail.v1:0` | ap-southeast-1 |
| Cost budget with email alerts | `logiwise`, USD 20 per month, emails at 50% and 70% of actual cost | global (Billing) |

The role allows: `bedrock:InvokeModel` on `global.amazon.nova-2-lite-v1:0` only, `bedrock:ApplyGuardrail` on the LogiWise Guardrail and its `apac.guardrail.v1:0` profile only, `s3:GetObject` on the bucket, `s3:PutObject` on `backups/*` only, reading SSM parameters under `/logiwise/` only, and `AmazonSSMManagedInstanceCore` for remote commands (no SSH key exists).

**Sign-in is short-term.** The `logiwise-sandbox` profile uses AWS IAM Identity Center (SSO). Its credentials expire after a few hours; run `aws sso login --profile logiwise-sandbox` again when a command says the token has expired. No long-term access keys exist for this account. The server does not use SSO: it uses its instance role.

**Planned deletion date:** [DELETE DATE]

CloudFront settings: origin `ec2-43-217-111-190.ap-southeast-5.compute.amazonaws.com` port 3000 over HTTP, viewer `redirect-to-https`, all methods allowed, cache policy `CachingDisabled`, origin request policy `AllViewerAndCloudFrontHeaders-2022-06`, origin timeout 60 s. The AI rate limit (10 calls per minute per visitor) reads the `CloudFront-Viewer-Address` header.

On the server: app in `/opt/logiwise`, data in `/opt/logiwise/prisma/dev.db`, service `logiwise` (systemd, starts on boot), setup log `/var/log/logiwise-setup.log`. Server `.env`:

```
DATABASE_URL="file:./dev.db"
AI_PROVIDER=bedrock
AWS_REGION=ap-southeast-1
BEDROCK_MODEL_ID=global.amazon.nova-2-lite-v1:0
BEDROCK_GUARDRAIL_ID=i2oz93bjc0wg
BEDROCK_GUARDRAIL_VERSION=1
```

There is no `AWS_PROFILE` on the server: the instance role supplies credentials.

### Bedrock Guardrail

- Every Bedrock call from the app (chatbot, incident classification and analysis, quotation reading, customer email) passes `BEDROCK_GUARDRAIL_ID` and `BEDROCK_GUARDRAIL_VERSION` to the Converse API. The app needs both or neither; one alone stops AI with an error.
- The Guardrail is in ap-southeast-1, the same region as `AWS_REGION`. Its Standard tier uses the `apac.guardrail.v1:0` cross-Region profile, which can run in ap-southeast-1, ap-southeast-2, ap-south-1, ap-northeast-1, ap-northeast-2 and ap-northeast-3. The role's `ApplyGuardrail` permission covers the profile in those regions.
- Version 1 filters violence, misconduct, hate, sexual content and insults (input and output, medium), prompt attacks (input, medium) and profanity. It denies the topics "Illegal activities" and "Self-harm instructions", and blocks US social security and card numbers. It does not mask names, so driver and customer names appear normally. A blocked message gets "Sorry, I can't help with that request."
- Proof that it runs: CloudWatch, region ap-southeast-1, namespace `AWS/Bedrock/Guardrails`, metric `Invocations` with dimension `GuardrailArn`.
- Turn it off: remove the two lines from `/opt/logiwise/.env` (a copy is kept as `.env.bak-before-guardrail`) and run `systemctl restart logiwise`.

### Gmail settings (secrets)

The 7 `GOOGLE_GMAIL_*` settings are stored encrypted in SSM Parameter Store under `/logiwise/` (ap-southeast-5, `SecureString`). They are never in the code package or `.env` above.

- `/usr/local/bin/logiwise-env` reads `/logiwise/*` and writes `/opt/logiwise/.env.production.local` (mode 600). It runs before every app start (`ExecStartPre` in `logiwise.service`); if it fails, the app starts with the previous file.
- On the server `GOOGLE_GMAIL_APP_ORIGIN` is `https://dwq7sfd64fy2i.cloudfront.net`, and `GOOGLE_GMAIL_ENCRYPTION_KEY` is a server-only key (different from the local one).
- The Google OAuth client must list `https://dwq7sfd64fy2i.cloudfront.net/api/auth/callback/google` as an authorised redirect URI.
- Change a setting: `aws ssm put-parameter --name /logiwise/<NAME> --type SecureString --value <value> --overwrite --profile logiwise-sandbox --region ap-southeast-5`, then `systemctl restart logiwise` on the server.

## Database

- The server's `prisma/dev.db` is a one-time copy of the Turso database (taken 2026-12-07: 26 incidents, 40 orders, 124 audit events). It does not sync with Turso or Vercel afterwards.
- **Backups:** `logiwise-backup.timer` runs `/usr/local/bin/logiwise-backup` every 6 hours (00:00, 06:00, 12:00, 18:00 UTC). It takes a consistent snapshot (`VACUUM INTO`) and uploads it to `s3://logiwise-deploy-632759407074-aps5/backups/dev-<UTC time>.db`. Backups older than 30 days are deleted automatically.
- Run a backup now: `systemctl start logiwise-backup.service` on the server.
- Restore a backup: download it to `/tmp/restore.db`, then `systemctl stop logiwise`, copy the current `prisma/dev.db` aside, `install -o ec2-user -g ec2-user -m 664 /tmp/restore.db /opt/logiwise/prisma/dev.db`, `systemctl start logiwise`.
- Older copies: `prisma/dev.db.bak-before-turso-20261207-143907` on the server (the data from local `dev.db`), and `prisma/turso-export.db` locally.
- Evidence attachment **files** live in `/opt/logiwise/.logiwise-evidence/`, not in the database. The 10 evidence records copied from Turso have no files (those were on Vercel's disk), so their downloads return 404. They are also not in the 6-hourly backup; the disk snapshot covers them.

## Commands

The AWS CLI is at `C:\Program Files\Amazon\AWSCLIV2\aws.exe` if `aws` is not on PATH. Add `--no-cli-pager` (or set `AWS_PAGER=""`) so commands do not wait in the pager. Sign in first:

```powershell
aws sso login --profile logiwise-sandbox
```

Run a shell command on the server (no SSH):

```powershell
aws ssm send-command --profile logiwise-sandbox --region ap-southeast-5 --instance-ids i-05e1a7e1f6abc68f3 --document-name AWS-RunShellScript --parameters "commands=['systemctl status logiwise --no-pager']"
aws ssm get-command-invocation --profile logiwise-sandbox --region ap-southeast-5 --instance-id i-05e1a7e1f6abc68f3 --command-id <id from above>
```

## Update the running app with new code

Never include `prisma/dev.db` in the package: it would overwrite the live cases.

1. Package and upload (from the project folder). Every package is also kept under `releases/` with its commit ID, so any earlier version can be restored:
   ```powershell
   $commit = git rev-parse --short HEAD
   tar -czf $env:TEMP\logiwise-code.tgz app components lib public scripts prisma/schema.prisma prisma/seed.ts package.json package-lock.json next.config.ts tsconfig.json next-env.d.ts postcss.config.mjs tailwind.config.ts eslint.config.mjs "MATERIALS/logo vertical.png"
   aws s3 cp $env:TEMP\logiwise-code.tgz s3://logiwise-deploy-632759407074-aps5/logiwise-code.tgz --profile logiwise-sandbox --region ap-southeast-5
   aws s3 cp $env:TEMP\logiwise-code.tgz s3://logiwise-deploy-632759407074-aps5/releases/logiwise-code-$commit.tgz --profile logiwise-sandbox --region ap-southeast-5
   ```
2. On the server (through `ssm send-command`):
   ```bash
   /usr/local/bin/logiwise-env
   /usr/local/bin/logiwise-backup
   aws s3 cp s3://logiwise-deploy-632759407074-aps5/logiwise-code.tgz /tmp/code.tgz --region ap-southeast-5
   tar -xzf /tmp/code.tgz -C /opt/logiwise && chown -R ec2-user:ec2-user /opt/logiwise
   sudo -u ec2-user bash -lc 'cd /opt/logiwise && export PATH=/usr/local/bin:$PATH && npm ci --no-audit --no-fund && npm run build'
   systemctl restart logiwise
   ```
   If the Prisma schema changed, run `npx prisma db push --skip-generate` before the build.

### Roll back to an earlier version

The database is not part of a code rollback: cases, orders and history stay as they are.

1. Find the version to go back to: `aws s3 ls s3://logiwise-deploy-632759407074-aps5/releases/ --profile logiwise-sandbox --region ap-southeast-5` (or use the git tag `last-working-2026-12-17`).
2. Copy it over the current package: `aws s3 cp s3://logiwise-deploy-632759407074-aps5/releases/logiwise-code-<commit>.tgz s3://logiwise-deploy-632759407074-aps5/logiwise-code.tgz --profile logiwise-sandbox --region ap-southeast-5`
3. Run step 2 of **Update the running app with new code** again (backup, extract, `npm ci`, build, restart).
4. Check that `https://dwq7sfd64fy2i.cloudfront.net/?role=sme` returns 200.

If a setting change broke the app instead, restore the saved `.env` copy (for example `.env.bak-before-guardrail`) and run `systemctl restart logiwise`.

### Server logs

The systemd journal keeps at most 7 days of logs (`/etc/systemd/journald.conf.d/logiwise.conf` sets `MaxRetentionSec=7day`). Read recent app logs with `journalctl -u logiwise --since "-1 hour" --no-pager`. The app logs metadata only (agent, outcome, timings), never record text or AI replies. No logs are sent to CloudWatch Logs.

## Turn on Gmail sign-in (optional)

The code needs no database change. CloudFront already passes cookies and query strings with caching disabled.

1. In Google Cloud Console, open the VeriCargo **Web application** OAuth client and add `https://dwq7sfd64fy2i.cloudfront.net/api/auth/callback/google` under **Authorized redirect URIs**. Do not change the scope. If the consent screen is in testing mode, the sender mailbox must be listed as a test user.
2. Add to the server `.env` (the same values as local `.env.local`, except the origin):
   ```
   GOOGLE_GMAIL_CLIENT_ID=...
   GOOGLE_GMAIL_CLIENT_SECRET=...
   GOOGLE_GMAIL_APP_ORIGIN=https://dwq7sfd64fy2i.cloudfront.net
   GOOGLE_GMAIL_ENCRYPTION_KEY=...
   GOOGLE_GMAIL_SME_SENDERS=...
   GOOGLE_GMAIL_LOGISTICS_SENDERS=...
   GOOGLE_GMAIL_DEMO_RECIPIENT=...
   ```
3. Deploy the code as in **Update the running app with new code**, then `systemctl restart logiwise` so the new settings load.
4. Open the CloudFront address, sign in with the header **Sign in** button and send one approved draft. Check the demo receiver's inbox and spam folder.

## How it was built (2026-12-07)

1. Private S3 bucket with all public access blocked; deploy package uploaded.
2. IAM role `logiwise-ec2-role` with the permissions above and an instance profile.
3. `ap-southeast-1` has no VPC in this sandbox, so the server is in `ap-southeast-5`'s default VPC `vpc-06877952000bd360d`, subnet `subnet-0e28f3484bb731f3a`.
4. `run-instances` with the `al2023-ami-kernel-default-arm64` AMI, IMDSv2 required, and a user-data script that installs Node 24.16.0, runs `npm ci` and `npm run build`, and installs the `logiwise` service. The first build failed because `components/logo.tsx` imports `MATERIALS/logo vertical.png`; the file was added to the package.
5. Turso data exported table by table (row counts and integrity verified) and swapped in for `dev.db`.
6. Elastic IP, 6-hourly S3 backups, disk snapshot, CloudFront, and the security group restricted to CloudFront.

## Staying online until the program ends

- The app restarts by itself if it crashes (systemd `Restart=always`) and starts on boot.
- EC2 auto-recovery is on (`default`): AWS moves the instance to healthy hardware if the host fails. The Elastic IP and data stay.
- CloudWatch alarm `logiwise-reboot-on-instance-check` reboots the server if the operating system stops responding for 3 minutes.
- Termination protection is on. To delete the instance on purpose, first run `aws ec2 modify-instance-attribute --instance-id i-05e1a7e1f6abc68f3 --no-disable-api-termination`.
- The sandbox lease and its USD 20 budget are the remaining limits: when either runs out, the site goes down. At about USD 0.70 per day, the budget lasts roughly 4 weeks from 2026-12-07.
- **Budget alerts (exist):** the `logiwise` cost budget (USD 20) emails the sandbox owner (the address is set in AWS Budgets) when actual cost passes 50% and 70%. The sandbox also has its own Bedrock throttling alarms (`isb-myisb-bedrock-rpm-…` and `isb-myisb-bedrock-tpm-…` in ap-southeast-1); these are managed by the sandbox, not by LogiWise.

### Not set up

- **No email alarm for the server.** The reboot alarm (`logiwise-reboot-on-instance-check`) reboots the server but notifies nobody, and there is no SNS email subscription in ap-southeast-5. Nobody is told if the site goes down.
- **No WAF.** CloudFront has no AWS WAF web ACL, so there is no rate limiting or bot blocking in front of the app. The app's own AI limit (10 calls per minute per visitor) is the only limit.
- **No CloudWatch Logs.** Server logs stay on the server for 7 days.

## Costs and clean-up

- Running: about $0.02/hour for the instance, plus the Elastic IP (about $0.005/hour, charged even while the instance is stopped), the 20 GB disk, the snapshot (a few cents), and CloudFront (pennies at demo traffic).
- Pause: `aws ec2 stop-instances --instance-ids i-05e1a7e1f6abc68f3`. The data, the IP and the CloudFront link stay the same; the site is down until you start it again.
- Remove everything: disable and delete the CloudFront distribution, terminate the instance (**deletes the disk and server data**), release the Elastic IP, delete the snapshot and the security group, empty and delete the bucket, remove the role from the instance profile, then delete both.

## New sandbox

To redeploy in a new sandbox, repeat the steps above with the new account ID in the bucket name and IAM ARNs, or paste the deployment prompt again.

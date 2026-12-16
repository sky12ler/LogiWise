# Well-Architected review: Team Mavbesa, LogiWise

Date: 2026-12-17 00:31 (UTC+8) · Commit: 7fa1343 · Account: 632759407074 · Region: ap-southeast-5 (app), ap-southeast-1 (Bedrock), us-east-1 (WAF, alarm)

## Summary

- Must items: 12 of 12 Met · Passes: Yes
- Should items: 6 of 7 Met
- Since the last review: 1 improved (O3), 0 got worse
- Live checks for 14.30: S1, S2, S3 (mentors try the app); T4 is run by the team

## Top 5 fixes

1. **T4: Record three typical uses** (Should, effort S)
   - Problem: there is no recorded result after the final update yet.
   - Fix: in the 16.15-16.30 buffer, record an order check, a plan approval and a chatbot question, with the time.
2. **O1: Alarm when the 6-hourly backup fails** (Should-level hardening, effort S)
   - Problem: `logiwise-5xx` watches website errors only; a failed `logiwise-live-backup` run tells nobody.
   - Fix: add a CloudWatch alarm on that function's `Errors` metric, sent to `logiwise-alerts`.
3. **C3: Delete the old EC2 disk and snapshots as planned** (Must item already Met, effort S)
   - Problem: the stopped server's 20 GB disk and 2 snapshots still cost about USD 2 a month.
   - Fix: delete them after judging ends on 18 December 2026, as your plan says.
4. **T3: Tag again after the final update** (Must item already Met, effort S)
   - Problem: tag `lambda-live-2026-12-16` is cfd6fb1; later commits exist (docs only so far).
   - Fix: if code changes before the lock, deploy it, test it, then create a new tag and update README.md:68.
5. **O3: Keep docs/prompts.md in step with the code** (Should already Met, effort S)
   - Problem: the file is a copy from 17 December; the code is the source.
   - Fix: when a prompt changes in `lib/`, update `docs/prompts.md` in the same commit.

Also needed to pass: none

## Safe

| ID | Level | Status | Evidence | Fix | Since last |
|---|---|---|---|---|---|
| S1 | Must | Met | CloudFront E2PFBBY6EEYF02: redirect-to-https, default and static | - | same |
| S2 | Must | Met | `bedrock.ts:79` guardrailConfig; live env i2oz93bjc0wg v1; READY, PROMPT_ATTACK on | - | same |
| S3 | Must | Met | `assistant/route.ts:8` Zod 2-1,000 chars; line 25 clear message | - | same |
| S4 | Must | Met | No AKIA, JWT, GOCSPX or private keys in history; `.gitignore` has `.env*`, `*.tmp.*` | - | same |
| S5 | Should | Met | Role: Nova 2 Lite, own guardrail, logs, plus scoped S3 and SSM | - | same |
| S6 | Should | Met | `floating-assistant.tsx:181` "Answers are written by AI and may be wrong" | - | same |
| S7 | Should | Met | SSO role, no IAM users; README.md:66 removal 31 December 2026 | - | same |

## Stable

| ID | Level | Status | Evidence | Fix | Since last |
|---|---|---|---|---|---|
| T1 | Must | Met | `bedrock.ts:82` timeout, `:27` maxAttempts 2; `run-agent.ts:39` messages | - | same |
| T2 | Must | Met | API Gateway dsx1vxv7db stage prod: 50 req/s, burst 100 | - | same |
| T3 | Must | Met | SAM `infra/template.yaml`; tag lambda-live-2026-12-16; README.md:68 rollback | Fix 4 | same |
| T4 | Should | Unknown | No screenshots or recording in the repository | Fix 1 | same |

## Cost-controlled

| ID | Level | Status | Evidence | Fix | Since last |
|---|---|---|---|---|---|
| C1 | Must | Met | Budget logiwise USD 20 monthly; email at 50% and 75% | - | same |
| C2 | Must | Met | `bedrock.ts:72` maxTokens; 350, 400, 400, 900, 2,000 per task | - | same |
| C3 | Must | Met | EC2 stopped; 0 NAT, Elastic IP, RDS, load balancer, provisioned throughput | Fix 3 | same |
| C4 | Should | Met | `docs/model-choice.md`: two models tested, decision and reason | - | same |
| C5 | Should | Met | 4 Lambda log groups at 7 days; `run-agent.ts:46` metadata only | - | same |

## Documented

| ID | Level | Status | Evidence | Fix | Since last |
|---|---|---|---|---|---|
| O1 | Must | Met | Alarm logiwise-5xx OK → SNS logiwise-alerts, email confirmed | Fix 2 | same |
| O2 | Must | Met | README: purpose, Mermaid diagram, REDEPLOY.md link; budget 75% correct | - | same |
| O3 | Should | Met | `docs/prompts.md` (5 prompts); spec in `.kiro/specs/`; recent commits 1-6 files | Fix 5 | improved |

## Unknown items: what to show us

- T4: screenshots or a short recording, with the time, of three typical uses after the final update.

## Questions for the team

- T2: the sandbox denied `lambda:GetFunctionUrlConfig`. We used your note and the template, which define no function URL.
- S5: the role also reads and writes `evidence/` in S3 and reads its own SSM settings. Be ready to explain why the app needs these.

## History

| Date | Commit | Must Met | Should Met |
|---|---|---|---|
| 2026-12-17 00:31 | 7fa1343 | 12/12 | 6/7 |
| 2026-12-16 | bf2322e | 12/12 | 5/7 |

# Well-Architected review: Team Mavbesa, LogiWise

Date: 2026-12-17 13:50 (UTC+8) · Commit: 35f4ec5 · Account: 632759407074 · Region: ap-southeast-5 (app), ap-southeast-1 (Bedrock), us-east-1 (WAF, alarm, budget)

## Summary

- Must items: 12 of 12 Met · Passes: Yes
- Should items: 6 of 7 Met
- Since the last review: 0 improved, 0 got worse
- Live checks for 14.30: S1, S2, S3 (mentors try the app); T4 is run by the team

## Top 5 fixes

1. **T4: Record three typical uses** (Should, effort S)
   - Problem: no recorded result exists after the final update (live since 13:27).
   - Fix: in the 16.15-16.30 buffer, record an order check, a plan approval and a chatbot question, with the time.
2. **O1: Alarm when the 6-hourly backup fails** (Should-level hardening, effort S)
   - Problem: `logiwise-5xx` watches website errors only. A failed `logiwise-live-backup` run tells nobody.
   - Fix: add a CloudWatch alarm on that function's `Errors` metric, sent to `logiwise-alerts`.
3. **C1: Warn earlier than 75%** (Must already Met, effort S)
   - Problem: the course says the sandbox freezes at USD 16; the 75% alert is USD 15.
   - Fix: move the second alert from 75% to 70% (USD 14) to leave more time to react.
4. **C3: Delete the old EC2 disk and snapshots as planned** (Must already Met, effort S)
   - Problem: the stopped server's 20 GB disk and 2 snapshots still cost about USD 2 a month.
   - Fix: delete them after judging ends on 18 December 2026, as your plan says.
5. **T3: Tag again after any later change** (Must already Met, effort S)
   - Problem: the tag `lambda-live-2026-12-17-confidence` is right now, but a later deploy would make it old.
   - Fix: if code changes before the lock, deploy it, test it, tag it and update README.md:67.

Also needed to pass: none

## Safe

| ID | Level | Status | Evidence | Fix | Since last |
|---|---|---|---|---|---|
| S1 | Must | Met | CloudFront E2PFBBY6EEYF02: redirect-to-https, default and static | - | same |
| S2 | Must | Met | `bedrock.ts:106`; i2oz93bjc0wg v1 READY, PROMPT_ATTACK on; 14 uses since 13:27 | - | same |
| S3 | Must | Met | `assistant/route.ts:8` Zod 2-1,000 chars; line 25 clear message | - | same |
| S4 | Must | Met | No AKIA, JWT, GOCSPX or private keys in history; `.gitignore:3`, `:33` | - | same |
| S5 | Should | Met | Inline policy only: Nova, Haiku, own guardrail, own logs, scoped S3/SSM | - | same |
| S6 | Should | Met | `floating-assistant.tsx:180` "Answers are written by AI and may be wrong" | - | same |
| S7 | Should | Met | SSO role; 0 IAM users, so 0 access keys; README.md:65 removal date | - | same |

## Stable

| ID | Level | Status | Evidence | Fix | Since last |
|---|---|---|---|---|---|
| T1 | Must | Met | `bedrock.ts:109` timeout, `:49` maxAttempts 2; `run-agent.ts:38-42` messages | - | same |
| T2 | Must | Met | dsx1vxv7db stage prod 50 req/s, burst 100; Lambda allows API Gateway only | - | same |
| T3 | Must | Met | Stack logiwise-lambda-live runs 602066c; tag lambda-live-2026-12-17-confidence; README.md:67 | Fix 5 | same |
| T4 | Should | Unknown | No screenshots or recording after the 13:27 update | Fix 1 | same |

## Cost-controlled

| ID | Level | Status | Evidence | Fix | Since last |
|---|---|---|---|---|---|
| C1 | Must | Met | Budget logiwise USD 20 monthly, no filter; email alerts 50%, 75% | Fix 3 | same |
| C2 | Must | Met | `bedrock.ts:99` maxTokens; 350, 400, 900, 400, 2,000, 900 per task | - | same |
| C3 | Must | Met | One EC2, stopped; 0 NAT, IP, RDS, LB, throughput; 15 Regions blocked | Fix 4 | same |
| C4 | Should | Met | `docs/model-choice.md:50` decision; `:54` Haiku 4.5 backup and checker | - | same |
| C5 | Should | Met | All log groups at most 7 days; live log sample: metadata only | - | same |

## Documented

| ID | Level | Status | Evidence | Fix | Since last |
|---|---|---|---|---|---|
| O1 | Must | Met | logiwise-5xx: E2PFBBY6EEYF02 5xx rate → logiwise-alerts; 1 email confirmed | Fix 2 | same |
| O2 | Must | Met | README.md:5 purpose, :46 Mermaid diagram, :69 REDEPLOY.md link | - | same |
| O3 | Should | Met | `docs/prompts.md` (6 prompts); `.kiro/specs/ai-backup-and-confidence/`; commits 1-10 files | - | same |

## Unknown items: what to show us

- T4: screenshots or a short recording, with the time, of three typical uses after the final update.

## Questions for the team

- T2: the sandbox denied `lambda:GetFunctionUrlConfig`. The function's resource policy allows only API Gateway, so there is no public function URL.
- C3, C5: 15 of 19 Regions deny `ec2:Describe*` and `logs:DescribeLogGroups` by the sandbox's organization policy, so nothing can run there. Bedrock throughput listing is denied in ap-southeast-5.
- S5: the role also calls Claude Haiku 4.5 (backup and AI Confidence), reads and writes `evidence/` in S3, and reads its own SSM settings. Be ready to explain why.
- T2: the AI limit is 10 requests a minute per visitor address (`rate-limit.ts:7`). Mentors on one Wi-Fi may share it at 14.30.

## History

| Date | Commit | Must Met | Should Met |
|---|---|---|---|
| 2026-12-17 13:50 | 35f4ec5 | 12/12 | 6/7 |
| 2026-12-17 00:31 | 7fa1343 | 12/12 | 6/7 |
| 2026-12-16 | bf2322e | 12/12 | 5/7 |

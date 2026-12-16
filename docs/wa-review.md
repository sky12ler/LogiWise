# Well-Architected review: Team: not stated, LogiWise

Date: 2026-12-16, evening (UTC+8) · Commit: bf2322e · Account: 632759407074 · Region: ap-southeast-5 (app), ap-southeast-1 (Bedrock)

## Summary

- Must items: 12 of 12 Met · Passes: Yes
- Should items: 5 of 7 Met
- Since the last review: first review
- Live checks for 14.30: S1, S2, S3 (mentors try the app); T4 is run by the team

## Top 5 fixes

1. **T4: Record three typical uses** (Should, effort S)
   - Problem: no recorded result after the final update.
   - Fix: after the last change, record order check, incident plan approval and a chatbot question, with the time.
2. **O3: Keep the current prompts in one named file** (Should, effort M)
   - Problem: `docs/prompt-before.md` says "before changes"; current prompts live in `lib/agents/*.ts`.
   - Fix: update that file (or say in it that `lib/agents/` is the source), and link it from the README.
3. **O3: Smaller commits** (Should, effort S)
   - Problem: some commits are large (3ec60e2: 23 files; merge cfd6fb1: 29 files).
   - Fix: from now on, one task per commit, as `structure.md` says.
4. **S4: Ignore temporary files that may hold data** (Should-level hardening, effort S)
   - Problem: `.gitignore` covers `.env*`, but not `*.tmp.*`, `cloudfront-*.json` or `turso-live-*.json.gz`.
   - Fix: add those three patterns to `.gitignore`.
5. **O2: Fix one wrong number in REDEPLOY.md** (Must item already Met, effort S)
   - Problem: REDEPLOY.md says budget emails at 50% and 70%; the account has 50% and 75%.
   - Fix: change 70% to 75%.

Also needed to pass: none

## Safe

| ID | Level | Status | Evidence | Fix | Since last |
|---|---|---|---|---|---|
| S1 | Must | Met | CloudFront E2PFBBY6EEYF02, redirect-to-https on all behaviours | - | first |
| S2 | Must | Met | `lib/ai/bedrock.ts` guardrailConfig; i2oz93bjc0wg v1 READY, PROMPT_ATTACK MEDIUM | - | first |
| S3 | Must | Met | `app/api/assistant/route.ts:8` Zod 2-1,000 chars, clear message | - | first |
| S4 | Must | Met | No AKIA, JWT, GOCSPX or private keys in Git history; `.env*` ignored | Fix 4 | first |
| S5 | Should | Met | Role logiwise-lambda-live: Nova 2 Lite, own guardrail, logs, scoped S3/SSM | - | first |
| S6 | Should | Met | `floating-assistant.tsx:181` "Answers are written by AI and may be wrong" | - | first |
| S7 | Should | Met | SSO role only, no IAM users; deletion date REDEPLOY.md:27 | Copy date line into README | first |

## Stable

| ID | Level | Status | Evidence | Fix | Since last |
|---|---|---|---|---|---|
| T1 | Must | Met | AbortSignal.timeout per call, maxAttempts 2, rule-based fallback messages | - | first |
| T2 | Must | Met | API Gateway dsx1vxv7db stage prod: 50 req/s, burst 100 | - | first |
| T3 | Must | Met | Tag lambda-live-2026-12-16; packages in S3 `lambda/`; REDEPLOY rollback | - | first |
| T4 | Should | Unknown | No recording or screenshots found in the repository | Fix 1 | first |

## Cost-controlled

| ID | Level | Status | Evidence | Fix | Since last |
|---|---|---|---|---|---|
| C1 | Must | Met | Budget logiwise USD 20, email at 50% and 75%, no filters | - | first |
| C2 | Must | Met | `bedrock.ts` inferenceConfig.maxTokens on every call (350/400/900/2,000) | - | first |
| C3 | Must | Met | EC2 stopped; 0 NAT, Elastic IP, RDS, load balancer, provisioned throughput | Delete EC2 disk and snapshots after event | first |
| C4 | Should | Met | `docs/model-choice.md`: Nova 2 Lite vs Haiku 4.5, decision and reason | - | first |
| C5 | Should | Met | 4 Lambda log groups at 7 days; `run-agent.ts:47` logs metadata only | - | first |

## Documented

| ID | Level | Status | Evidence | Fix | Since last |
|---|---|---|---|---|---|
| O1 | Must | Met | Alarm logiwise-5xx → SNS logiwise-alerts, email subscription confirmed | - | first |
| O2 | Must | Met | README: what it does, Mermaid diagram, link to REDEPLOY.md | Fix 5 | first |
| O3 | Should | Partial | Spec `.kiro/specs/customer-email-language`; prompts doc outdated; big commits | Fixes 2 and 3 | first |

## Unknown items: what to show us

- T4: screenshots or a recording, with the time, of three typical uses after the final update.

## Questions for the team

- [CONTEXT]: What is your team name? It is not in the repository.
- T2: the sandbox denied `lambda:GetFunctionUrlConfig`. The template defines no function URL, so we assume none exists. Please confirm.
- C3: the stopped EC2 server's 20 GB disk and 2 snapshots still cost about USD 2 a month. Do you still need them for switching back?

## History

| Date | Commit | Must Met | Should Met |
|---|---|---|---|
| 2026-12-16 | bf2322e | 12/12 | 5/7 |

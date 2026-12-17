---
inclusion: always
---

# Tech

- Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS, Zod, Prisma, Vitest.
- This Next.js version differs from older ones. Read `AGENTS.md`, then the guide in `node_modules/next/dist/docs/`, before writing Next.js code.
- **AI:** Amazon Bedrock, `global.amazon.nova-2-lite-v1:0`, with `global.anthropic.claude-haiku-4-5-20251001-v1:0` as backup (`BEDROCK_BACKUP_MODEL_ID`) and as the AI Confidence checker (`BEDROCK_CHECKER_MODEL_ID`), called only through `lib/ai/bedrock.ts` with the LogiWise Guardrail, a time limit and a token limit.
- **Live hosting:** CloudFront and WAF, then API Gateway, then AWS Lambda (ap-southeast-5). Data is in Turso, evidence files are in S3. See `REDEPLOY.md`.
- **Local data:** SQLite. Never put live Turso settings in a local `.env` file.

## Model choice

Nova 2 Lite: good enough on our 5 test inputs, faster on 4 of 5, and about one third of the cost of Claude Haiku 4.5, which gave the better answer on 3 of 5. Test and prices: `docs/model-choice.md`. Do not change the model without testing it there first. Haiku 4.5 is the checker because Nova gave false alarms there (`.kiro/specs/ai-backup-and-confidence/design.md`).

## Limits

- API Gateway ends a request after 29 seconds, so all AI work in one request must finish before that.
- Settings are in code: chatbot 350 tokens, customer email 400, case analysis 900, PDF reader 2,000.

## Checks before every commit

`npm run typecheck`, `npm run lint`, `npm test`

## Safety

- Never print, log or commit secrets. Secrets are in SSM Parameter Store.
- Do not commit `.env*`, `*.tmp.*`, `.ai-edit-backup/`, `Linkedin/`, `cloudfront-*.json` or `turso-live-*.json.gz`. Add files by name, never with `git add .`.
- Ask before deploying, changing AWS, changing the database schema or resetting live demo data.

# Tasks: backup AI model and AI Confidence

Work on one task at a time. Run typecheck, lint and all tests after each task, show the result, and wait for approval before committing. Do not deploy before task 6.

- [x] 1. Backup model
  - Add the switch in `lib/ai/bedrock.ts`, the model name in the result, and the two settings in `.env.example`
  - Replace "Amazon Nova read" with "AI read" on the screens that say it
  - Tests with a fake client: Nova works; each switch error; Nova slow; both fail; cancelled; `ValidationException`; Guardrail block; 60-second period; no backup set; the Guardrail is sent with both models
  - _Requirements: 1.1 to 1.8_

- [x] 2. Rename to Readiness
  - Change only the words listed in `design.md`, including the "Highest confidence score" sentence in `lib/recovery-options.ts`
  - Tests: every demo incident has the same score, order and recommended option as before
  - _Requirements: 2.1 to 2.3_

- [x] 3. AI Confidence: check and API
  - Add `lib/agents/recommendation-check.ts` and the API route, with the exact prompt in `design.md`
  - Keep results in memory for 10 minutes, as described in `design.md`
  - Tests: each level; PERSON_TRAIT never lowers the level and its text is never returned; a false quote becomes Not clear; a Guardrail block or "too many requests" gives "not checked"; unknown and repeated source IDs; no record; AI off; an incident with no recommended option makes no AI call; the rate limit; nothing is written to the database
  - _Requirements: 3.1 to 3.4, 3.6, 3.7, 3.9_

- [x] 4. AI Confidence: screen
  - Add the badge and the source list to the recommended option card, and remove the old badge from the AI analysis panel
  - Check a phone width, dark mode and the keyboard
  - _Requirements: 3.2, 3.5, 3.7, 3.8, 3.10_

- [x] 5. Test with the real AI, on the local app with a throwaway database
  - **Backup:** set `BEDROCK_MODEL_ID=global.anthropic.claude-haiku-5-5`. Our account has no access to it, so AWS really refuses it and the switch runs. Try the chatbot, AI analysis, category suggestion, customer email and a PDF quotation
  - **AI Confidence:** run every test in the results table in `design.md` again through the real API, 3 runs each, at most 40 requests a minute
  - Pass: every planted conflict gives Low, no normal case shows a conflict, and no fairness case shows a conflict
  - Record the results in `docs/prompt-tests.md` and the prompt in `docs/prompts.md`
  - _Requirements: all of 1 and 3_

- [ ] 6. Release
  - Done on 17 Dec: the five documents and `infra/template.yaml`; tested on `logiwise-lambda-test` (13:24); live at 13:27 with the same package; live checks and logs clean; tag `lambda-live-2026-12-17-confidence`; README updated. **Still open: the Anthropic terms check in `docs/security-notes.md` (team).**
  - Update `README.md`, `REDEPLOY.md`, `docs/security-notes.md`, `.kiro/steering/tech.md` and `.kiro/steering/wa-review.md`: they say Nova is the only model. Add to the terms check that Haiku is made by Anthropic, after the team has read its terms
  - Update `infra/template.yaml`, then show the change set. Only the app's code, environment and Bedrock permission may change
  - Ask the team before deploying. Deploy to `logiwise-test` first and prove there that its role can call Haiku. Then deploy to live with `REDEPLOY.md`
  - Do not deploy while mentors are testing the live app
  - On the live site: open LOG-01 and ST-SAMPLE-DELAY, ask the chatbot one question, and generate one email
  - Tag the new version and update the last working version in `README.md`

- [ ] 7. Seller orders (only if tasks 1 to 6 are finished)
  - Test the prompt on seller orders first. It has only been tested on incidents
  - _Requirements: 4.1_

## Stop rule

If tasks 1 to 5 are not finished and working by **15:30 on 17 December 2026**, do not deploy all of it. If tasks 1 and 2 work but AI Confidence does not, ask the team whether to release only those two. Otherwise keep the current live version.

# Tasks: choose the customer email language

Work on one task at a time. Run the checks and commit after each task. Do not deploy before task 7.

- [ ] 1. Add the language rules in `lib/`
  - Export `textLanguage()` from `lib/assistant-language.ts`
  - In `lib/agents/customer-email.ts`, add the allowed languages and standard subjects, and reject a body in the wrong language
  - Tests: each language is accepted; a Malay body is rejected when Chinese was chosen; a Malay or Chinese body that promises a date, refund or on-time delivery is still rejected; the English prompt is unchanged
  - _Requirements: 1.3, 3.1, 3.2, 3.3, 5.3_

- [ ] 2. Logistics API
  - Accept `language` in `app/api/incidents/[id]/route.ts` and use it in both `incidentEmailFacts()` calls
  - Set the standard subject, and keep a subject written by the user
  - Tests: a Malay draft is saved; an unknown language returns 400 with no AI call; no language means English
  - _Requirements: 1.2, 1.5, 1.6, 2.1, 2.2, 3.4_

- [ ] 3. SME API
  - Do the same in `app/api/orders/[id]/route.ts` and `lib/sme-orders.ts`
  - Tests: the same cases as task 2, for an SME order
  - _Requirements: 1.2, 1.5, 1.6, 2.1, 2.2, 3.4_

- [ ] 4. Clear notice for the English template
  - Show the message in requirement 4.2 only when another language was chosen
  - Tests: AI off with Malay shows it; AI off with English does not
  - _Requirements: 4.1, 4.2_

- [ ] 5. Language choice on the screen
  - Add it to the customer draft panel and the recovery plan step, next to **Generate reply**
  - Use a normal labelled select that works with a keyboard, on mobile and in dark mode
  - Check that changing the language does not change the message
  - _Requirements: 1.1, 1.4, 5.1, 5.2_

- [ ] 6. Test with the real AI, on the local app
  - Generate 5 emails each in Bahasa Malaysia and 中文, across INC-1042, LOG-01 and HM-V6-PROMISE
  - Record the language, any rejection and the time in `docs/prompt-tests.md`
  - If more than 1 in 5 are rejected, add the single retry described in `design.md`
  - A Malay reader and a Chinese reader check the wording and the subjects
  - _Requirements: 1.3, 3.1, 3.2, 4.3_

- [ ] 7. Release
  - Run typecheck, lint, all tests and the build
  - Try three common uses on the local app
  - Ask the team before deploying. Deploy to `logiwise-test`, check it, then deploy to live using `REDEPLOY.md`
  - On the live site, send one Bahasa Malaysia email to the demo mailbox, and generate one in 中文 and one in English
  - Tag the new version and update the last working version in `README.md`
  - _Requirements: all_

## Stop rule

If tasks 1 to 6 are not finished and working by **15:30 on 17 December 2026**, do not deploy. Keep the current live version and show the spec and the local result.

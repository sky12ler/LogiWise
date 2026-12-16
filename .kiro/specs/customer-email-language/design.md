# Design: choose the customer email language

## What already exists

- `lib/agents/customer-email.ts`: `EmailFacts.language` and `customerEmailPrompt()` already accept a language. The checks in `checkEmail()` already cover English, Malay and Chinese words.
- `logisticsEmailFacts()` and `smeEmailFacts()` already accept `language`, but no caller sends one, so it is always English.
- `lib/assistant-language.ts` already has the type `ReplyLanguage` ("English", "Malay", "Simplified Chinese") and a private function that finds the language of a text.

So this change passes the user's choice through. It does not add a new AI task.

## How it works

```mermaid
flowchart LR
  ui["Language choice + Generate reply"] --> api["API route checks the language"]
  api --> facts["Customer-safe facts + language"]
  facts --> ai["Bedrock writes the email"]
  ai --> check{"Safety and language checks"}
  check -->|pass| draft["AI draft in the chosen language"]
  check -->|fail| template["English template + clear notice"]
  draft --> person["Person checks, approves and sends"]
  template --> person
```

## Changes

| File | Change |
|---|---|
| `lib/assistant-language.ts` | Export `textLanguage()` so the email check can use it |
| `lib/agents/customer-email.ts` | Use `ReplyLanguage` as the type of `EmailFacts.language`. Add the list of allowed languages and the standard subjects. `checkEmail()` also rejects a body in the wrong language |
| `lib/customer-email-draft.ts` | The template notice says it is in English when another language was chosen |
| `app/api/incidents/[id]/route.ts` | Accept an optional `language`. Pass it to **both** `incidentEmailFacts()` calls. Set the standard subject |
| `app/api/orders/[id]/route.ts`, `lib/sme-orders.ts` | Accept an optional `language`. Pass it to `loadOrderEmailFacts()` and to the second check inside `applyOrderAction()`. Set the standard subject |
| `components/customer-communication.tsx` | Add the Language choice and pass it to `generate()` |
| `components/incident-detail.tsx`, `components/promise-profit.tsx` and the functions they call | Send the chosen language |
| `components/resolution-plan.tsx` | Add the same choice to its own **Generate reply** button |

## Details to get right

1. **The facts are built twice.** They are built once before the AI call and again inside the database transaction, then compared by `sameFacts()`. If only one has the language, every Malay or Chinese draft fails with "The case changed". Both must use the same language.
2. **The saved subject is kept.** `communicationDetails()` returns the old subject when one is saved. Replace it only when it exactly matches one of the standard subjects below. If the English template is used, use the English subject.
3. **Two screens have a Generate reply button.** They are the customer draft panel and the recovery plan step. Both need the choice.
4. **Language check.** The reference, company name and some English words are normal in a Malay or Chinese email, so use `textLanguage()`, which ignores record IDs, on the whole body.

## Standard subjects

| Language | Logistics | SME |
|---|---|---|
| English | Delivery update for INC-1042 | Shipping update for HM-V6-PROMISE |
| Bahasa Malaysia | Makluman penghantaran untuk INC-1042 | Makluman penghantaran untuk HM-V6-PROMISE |
| 中文 | INC-1042 的配送更新 | HM-V6-PROMISE 的配送更新 |

A Malay and a Chinese reader should check these before the demo.

## Request

`language` is optional and checked with Zod: `"English"`, `"Malay"` or `"Simplified Chinese"`. The default is `"English"`. The screen shows English, Bahasa Malaysia and 中文.

## If something goes wrong

| Problem | What the user sees |
|---|---|
| Unknown language in the request | Status 400. No AI call |
| AI off, slow or unavailable | English template and the notice in requirement 4.2 |
| Draft fails a safety or language check | English template, the notice and the reason |
| AI limit reached | English template and how long to wait, as now |

**Known risk:** Chinese and Malay emails often use words such as "尽快" or "secepat mungkin" (as soon as possible), which the checks reject. Task 6 measures how often. If more than 1 in 5 drafts are rejected, add **one** retry that gives the AI the reason. Both attempts together must finish within 25 seconds.

## Decisions

- **Choose, do not guess.** LogiWise has no recorded customer language, so a person chooses.
- **No database change.** The choice is used once per draft, so nothing needs to be moved or updated in the live database.
- **English template only.** Poor translations in a fallback are worse than a clear English notice.

## Rollback

No data changes, so go back to tag `lambda-live-2026-12-16` using "Roll back the code" in `REDEPLOY.md`.

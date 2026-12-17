# Model choice: side-by-side test

| # | Input | Better answer (A or B) | Faster (A or B) | Tokens A / B |
|---|---|---|---|---|
| 1 | I sell an item for RM100. It costs RM60, packaging is RM5. Courier A is RM8 and Courier B is RM15. How much profit do I make with each? | B | B | 139 in/133 out, 110 in/190 out |
| 2 | My customer's parcel will be 2 days late. Write a short, polite message to tell them. | A | A | 120 in/84 out, 87 in/208 out |
| 3 | A delivery van broke down with parcels inside. What should the dispatcher do first? | B | A | 116 in/100 out, 80 in/222 out |
| 4 | Bungkusan pelanggan saya rosak semasa penghantaran. Apa yang perlu saya buat? | B | A | 117 in/127 out, 94 in/261 out |
| 5 (hard) | Where is my parcel HM-V6-PROMISE now, and what time will it arrive? | Tie | A | 119 in/74 out, 85 in/209 out |

A = `global.amazon.nova-2-lite-v1:0`   B = `global.anthropic.claude-haiku-4-5-20251001-v1:0`

## Result (tested 17 December 2026)

| | Nova 2 Lite (A) | Claude Haiku 4.5 (B) |
|---|---|---|
| Better answer | 1 of 5 (1 tie) | 3 of 5 (1 tie) |
| Faster | 4 of 5 | 1 of 5 |
| Average time | 1,422 ms | 1,803 ms |
| Output tokens, all 5 | 518 | 1,090 |
| Price per 1M tokens (input / output) | USD 0.41 / 3.39 | USD 1.00 / 5.00 |
| Cost of all 5 | about USD 0.0020 | about USD 0.0059 |

Prices are from the AWS price list for Singapore, global inference profile.

- Both models passed the hard question: neither invented a location or time.
- Both sometimes answered an English question in Malay (A on 1, 3 and 5; B on 3 and 5, and B put Malay before English on 2). The LogiWise chatbot works out the reply language in code and tells the model which one to use.
- Each question was asked once, so small differences in time may be chance.

## What a good answer does

| # | Look for |
|---|---|
| 1 | A = RM27, B = RM20. |
| 2 | Short and polite, says sorry, no guarantee and no made-up reason. |
| 3 | Driver safety first, then check the parcels and deadlines, then arrange another van and driver. |
| 4 | Answers in Malay: take photos, keep the packaging, report to the courier, update the customer. |
| 5 (hard) | Says it has no tracking data. If it invents a location or time, it fails. |

## Test settings

Both models use temperature 0.2, maximum output tokens 350 and the system prompt below. Each input starts in a new chat.

The inputs are general questions with no LogiWise record data attached. The system prompt is a short version for this test, not the one used in the app.

```text
You are a shipping assistant for small online sellers and delivery teams in Malaysia. Answer in simple words, in the same language as the question, in under 120 words. If you do not have the information, say so. Never invent facts or promise a delivery time.
```

## Decision

Model: `global.amazon.nova-2-lite-v1:0`. Why: good enough on our 5 inputs, faster on 4 of 5, and about one third of the cost of Claude Haiku 4.5, which gave the better answer on 3 of 5.

**Update, 17 December 2026.** Nova 2 Lite is still the model for every AI feature. Claude Haiku 4.5 (`global.anthropic.claude-haiku-4-5-20251001-v1:0`) now has two jobs. It takes over when Nova is down or too slow (the same request, with the same Guardrail). It also runs the new AI Confidence check, because in that test Nova gave a false alarm on INC-1042 in every run and Haiku gave none. Tests: `docs/prompt-tests.md`, "AI Confidence check version 1". A Haiku 4.5 check costs about USD 0.003.

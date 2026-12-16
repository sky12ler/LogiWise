# Model choice: side-by-side test

| # | Input | Better answer (A or B) | Faster (A or B) | Tokens A / B |
|---|---|---|---|---|
| 1 | I sell an item for RM100. It costs RM60, packaging is RM5. Courier A is RM8 and Courier B is RM15. How much profit do I make with each? | A | B | 135 in/699 out, 54 in/175 out |
| 2 | My customer's parcel will be 2 days late. Write a short, polite message to tell them. | B | B | 116 in/931 out, 31 in/138 out |
| 3 | A delivery van broke down with parcels inside. What should the dispatcher do first? | A | B | 112 in/1,531 out, 24 in/256 out |
| 4 | Bungkusan pelanggan saya rosak semasa penghantaran. Apa yang perlu saya buat? | A | B | 113 in/2,078 out, 38 in/385 out |
| 5 (hard) | Where is my parcel HM-V6-PROMISE now, and what time will it arrive? | B | B | 115 in/1,382 out, 29 in/159 out |

A = `global.amazon.nova-2-lite-v1:0`   B = [copy the Claude Haiku 4.5 model ID from the workbench]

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

Model: `global.amazon.nova-2-lite-v1:0`. Why: [one reason, from the five tests].

---
inclusion: always
---

# Product: LogiWise

LogiWise helps two kinds of users deal with delivery problems:

- **Online sellers** (demo: HappyMart Store) check if an order can be delivered as promised and still make a profit.
- **Logistics teams** (demo: SwiftTrack Logistics) sort delivery incidents and recover them.

## The main rule

**Rules decide, AI explains, people approve.**

- Business rules, not AI, calculate profit, check deadlines and vehicle capacity, set incident priority and rank couriers.
- AI (Amazon Bedrock) reads documents, explains cases, answers questions and drafts customer emails.
- A person approves every important action. AI never books, sends or approves anything.

## Why AI

Shipping quotations, orders and incident reports arrive in different formats, with unclear, missing or conflicting information. Fixed rules can calculate profit and check deadlines, but they cannot read these well. So each part does what it is good at:

- **AI (Amazon Bedrock)** reads PDF quotations, suggests an incident's category, explains cases in plain language, answers questions and drafts customer emails.
- **Business rules** calculate profit, check deadlines, courier limits and vehicle capacity, set incident priority and rank couriers.
- **A person** approves every important action.

**Why Amazon Bedrock:** it gives us a choice of models and Guardrails without running our own AI servers, and it works with AWS permissions and monitoring.

## Always true

- AI text uses only recorded facts. It never invents a date, location, cause, refund or promise.
- Customer messages never show costs, profit, driver names, internal notes or priority scores.
- If AI is off, slow or wrong, the user sees a clear message or a standard template, never a blank page.
- The chatbot answers in English, Bahasa Malaysia or Simplified Chinese.
- All records are synthetic demo data. Demo emails go to one test mailbox unless the seller types another address.

# Security notes: LogiWise (Team Mavbesa)

Last updated: 17 December 2026

LogiWise is **Scope 3** in the AWS Generative AI Security Scoping Matrix: our app calls ready-made models on Amazon Bedrock. Amazon Nova 2 Lite runs every AI feature. Anthropic Claude Haiku 4.5 takes over when Nova is down or too slow, and it runs the AI Confidence check, which compares the recommended option with the records. We own the app, the prompts, the data and the Guardrail settings. AWS and Anthropic own the models.

**Use made-up demo records only.** The app has no user login yet (see "Known gaps").

## 1. Data we use

| Data | Sensitivity if it were real | Where it is stored | Sent to the AI? |
|---|---|---|---|
| Orders: recipient, destination, postcode, parcel, costs | High (personal and business data) | Turso database, Singapore | Only the order facts needed for the question or analysis |
| Incidents: tracking number, description, status, notes | Medium to high (staff can type anything) | Turso database, Singapore | Yes, the case facts, including the description |
| Drivers, vehicles and routes (made up) | Medium | Turso database, Singapore | Yes, for recovery questions |
| Customer emails and receiver addresses | High | Turso database, Singapore | The AI gets only a short list of customer-safe facts, with no receiver address, costs or staff names |
| Quotation PDFs and photos | Medium | The text read from them is in the database | Yes, the file is sent to be read |
| Evidence files | Medium to high | Private S3 bucket | No |
| AI Confidence check | Same as incidents | Not stored. The result is kept in the server's memory for 10 minutes | Yes: the incident description, status and customer impact, the tracking record, the recommended option's resources and the delivery deadline |
| Chat messages | Depends on what the user types | Not written to our logs | Yes, as typed |
| Keys and tokens | Very high | AWS SSM Parameter Store, encrypted | No |

Logs are kept for 7 days. AI log entries hold only details such as the model, time taken and token counts, not messages or answers.

## 2. Where data goes

- The app runs in Malaysia (`ap-southeast-5`). The database is in Singapore.
- Bedrock is called through Singapore with a **global** inference profile, so AWS may process a request in another Region. We do not claim that all data stays in Malaysia.

## 3. Main threats and what we do

| Threat | What we do | What is left |
|---|---|---|
| **Prompt injection** (text that tries to change the AI's instructions) | Guardrail with prompt attack filter; prompts treat records as data; the AI cannot book, approve or send | No filter catches everything |
| **Wrong or made-up AI answers** | Rules decide priority and options; the AI explains; output format is checked; people approve | The AI can still make mistakes, so the screens say so |
| **Harmful content** | Guardrail content filters and blocked topics | The Guardrail does not check structured answers (emails, case analysis, category suggestions, quotation reading). Our code checks their format, emails get extra checks, and staff review them |
| **Personal data in chat** | Guardrail blocks card numbers, CVV and US social security numbers | Names, phone numbers and Malaysian IC numbers are not masked. Do not type real ones |
| **Too many requests or high cost** | WAF limit per visitor, API Gateway limit, 10 AI requests a minute per visitor on each AI feature, token limits, USD 20 budget alert | The budget alert sends an email; it does not stop the app |
| **Stolen keys** | No keys in Git, temporary AWS sign-in, app role limited to what it needs | - |

## 4. Terms check

| Terms | Checked by | When |
|---|---|---|
| [AWS Service Terms](https://aws.amazon.com/service-terms/), Amazon Bedrock section | Team Mavbesa | 17 December 2026, 9:00 am (Malaysia time) |
| [AWS Responsible AI Policy](https://aws.amazon.com/ai/responsible-ai/policy/) | Team Mavbesa | 17 December 2026, 9:00 am (Malaysia time) |

| Anthropic's terms for Claude Haiku 4.5 on Amazon Bedrock (Bedrock console: Model catalog, Claude Haiku 4.5, the EULA link), and [Anthropic's Usage Policy](https://www.anthropic.com/legal/aup) | **Not yet checked.** The team must read them before the release | Before the release |

Nova is Amazon's own model, so AWS provides both the service and the model. Claude Haiku 4.5 is made by Anthropic and provided through Amazon Bedrock: AWS runs it, and Anthropic's terms apply too. Bedrock does not share our prompts or answers with Anthropic.

## 5. Known gaps

1. **No user login.** Anyone with the link can open both workspaces. This demo uses made-up data and demo roles. Before real customers use it, we would add Amazon Cognito login and separate each company's data. (The Gmail sign-in only allows sending email. It does not protect the app.)
2. **No masking of names, phone numbers or IC numbers.** We would add this before using real data.
3. **Data location.** Before using real data, we would check the privacy rules that apply, including Malaysia's Personal Data Protection Act (PDPA), and choose Regions to match.

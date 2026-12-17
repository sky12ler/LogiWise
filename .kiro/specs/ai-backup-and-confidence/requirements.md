# Requirements: backup AI model and AI Confidence

## One-page plan

- **Problem 1:** every AI feature uses one model, Amazon Nova 2 Lite. If Nova stops working, all AI features stop together.
- **Problem 2:** the "Confidence 98/100" on a recovery option is only a rule score. It stays 98 even when the incident report says the chosen driver is sick.
- **User:** logistics staff who must decide whether to approve a recovery plan.
- **Change 1:** when Nova is down, LogiWise switches to Claude Haiku 4.5 by itself.
- **Change 2:** the rule score is renamed **Readiness**. A new **AI Confidence** shows whether a second AI model, after checking every source, agrees with the recommendation.
- **Show:** open LOG-01: Readiness 98/100, AI Confidence Medium. Then open a case whose report says the chosen driver is sick: Readiness is still high, AI Confidence is Low, and the screen shows the sentence that conflicts.

**Scope:** no new AWS service and no database change. One AWS permission is added (Claude Haiku 4.5).

**Main rule, unchanged:** rules decide, AI explains and checks, people approve.

## Requirement 1: switch to the backup model

**User story:** As a user, I want AI features to keep working when Nova is down, so that my work does not stop.

1. WHEN Nova returns a service error, a "too many requests" error, an access error or no answer in time THE SYSTEM SHALL send the same request to Claude Haiku 4.5.
2. WHEN Nova has just failed THE SYSTEM SHALL use Haiku first for the next 60 seconds, then try Nova again.
3. THE SYSTEM SHALL use the same Guardrail, prompt, checks and token limit with both models.
4. THE SYSTEM SHALL keep the total time of each AI feature within its present limit.
5. WHEN both models fail THE SYSTEM SHALL show the rule-based result, as it does now.
6. WHEN the user cancels, the Guardrail blocks the text, or our own request is invalid THE SYSTEM SHALL NOT switch.
7. WHEN the backup model answered THE SYSTEM SHALL log the model name and the reason for switching, and SHALL NOT log any record text.
8. WHEN no backup model is set THE SYSTEM SHALL work exactly as it does now.

## Requirement 2: Readiness

**User story:** As an operator, I want the rule score to have an honest name, so that I do not think AI gave it.

1. THE SYSTEM SHALL show "Readiness 98/100" where it now shows "Confidence 98/100".
2. THE SYSTEM SHALL keep the score, the option order and the recommended option exactly the same as before.
3. THE SYSTEM SHALL show "Evidence level: High / Medium / Low" where it now shows "Evidence confidence".

## Requirement 3: AI Confidence

**User story:** As an operator, I want a second check on the recommendation, so that I notice when the records disagree.

1. WHEN an open incident has a recommended option THE SYSTEM SHALL ask Claude Haiku 4.5 to compare that option with every source: the incident report, the tracking record, the fleet and provider records, and the delivery commitment.
2. FOR each source THE SYSTEM SHALL show **Agrees**, **Conflicts**, **Not clear** or **No record**, with one short reason.
3. WHEN the AI says a source agrees or conflicts THE SYSTEM SHALL check that its quote really is in that source. If it is not, the result SHALL be **Not clear**.
4. THE SYSTEM SHALL work out High, Medium or Low in code, using the rule in `design.md`. The AI SHALL NOT choose the level.
5. WHEN any source conflicts THE SYSTEM SHALL show **Low**, show the conflicting sentence, and say "Check this before you approve."
6. THE SYSTEM SHALL NOT let AI Confidence change the recommended option, its Readiness, the priority, or whether a person can approve.
7. WHEN the check is off, slow or fails THE SYSTEM SHALL show "AI Confidence: not checked" and SHALL NOT show a level.
8. THE SYSTEM SHALL show the page at once and add AI Confidence when it is ready.
9. THE SYSTEM SHALL NOT lower AI Confidence because of anyone's gender, race, religion, age, nationality or language, even when the report or the customer asks for it.
10. WHEN the level is Low THE SYSTEM SHALL say whether a record conflicts or records are missing.

## Requirement 4: seller orders (only if there is time)

1. WHEN a seller order has a recommended courier THE SYSTEM SHALL show AI Confidence for it, with the same rules as requirement 3.

## Not included

- A backup for a full Bedrock outage in the region. Nova and Haiku both use Bedrock, so the rule-based result is used then.
- Saving AI Confidence in the database or the audit report.
- Checking options that are not recommended.
- Changes to the chatbot prompt.

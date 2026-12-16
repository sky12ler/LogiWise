# Requirements: choose the customer email language

## One-page plan

- **Problem:** customer emails are always drafted in English, but many customers in Malaysia prefer Bahasa Malaysia or Chinese. Staff must translate the email themselves.
- **User:** online sellers and logistics staff who send delivery updates to customers.
- **Change:** they choose English, Bahasa Malaysia or 中文 before clicking **Generate reply**. A person still checks, approves and sends the email.
- **Show:** open INC-1042, choose Bahasa Malaysia, generate the reply, approve it and send it to the demo mailbox.

**Scope:** Standard level. One small choice on an existing screen, with no new AWS service and no database change.

## Requirement 1: choose the language

**User story:** As a staff member, I want to choose the email language, so that my customer can read it easily.

1. WHEN the user opens a customer draft that can be edited THE SYSTEM SHALL show a **Language** choice next to **Generate reply** with English, Bahasa Malaysia and 中文.
2. WHEN the user has not chosen a language THE SYSTEM SHALL use English.
3. WHEN the user clicks **Generate reply** THE SYSTEM SHALL write the greeting and the whole message in the chosen language.
4. WHEN the user changes the language THE SYSTEM SHALL keep the current message unchanged until the user clicks **Generate reply**.
5. WHEN a request contains any other language THE SYSTEM SHALL refuse it with status 400 and SHALL NOT call the AI.
6. WHEN a request contains no language THE SYSTEM SHALL use English, so existing requests still work.

## Requirement 2: the subject matches

**User story:** As a staff member, I want the subject in the same language, so that the email looks complete.

1. WHEN a reply is generated AND the subject is still a standard LogiWise subject THE SYSTEM SHALL set the standard subject in the language of the saved message.
2. WHEN the user has written their own subject THE SYSTEM SHALL keep it.

## Requirement 3: the same safety in every language

**User story:** As a business owner, I want the same checks in every language, so that no email makes a false promise.

1. WHEN an AI draft is created in any language THE SYSTEM SHALL apply the existing checks for dates, times, amounts, promises, refunds, links and placeholders.
2. WHEN an AI draft is not in the chosen language THE SYSTEM SHALL NOT show it as the draft.
3. THE SYSTEM SHALL keep the parcel or order reference exactly as recorded in every language.
4. WHEN the recorded facts change while the draft is being written THE SYSTEM SHALL save nothing and ask the user to generate again, as it does now.

## Requirement 4: a clear message when AI cannot help

**User story:** As a staff member, I want to know when I did not get the language I chose, so that I do not send the wrong email.

1. WHEN AI is off, slow, unavailable or its draft fails a check THE SYSTEM SHALL use the standard English template.
2. WHEN the English template is used AND the user chose another language THE SYSTEM SHALL show: "Standard template used. It is in English, not the language you chose."
3. THE SYSTEM SHALL answer every **Generate reply** request within 25 seconds.

## Requirement 5: nothing else changes

**User story:** As a user, I want everything that works today to keep working.

1. THE SYSTEM SHALL require a person to approve the email before it is sent.
2. THE SYSTEM SHALL keep Gmail sign-in, sending, WhatsApp, Copy message and the demo mailbox rule unchanged.
3. WHEN English is chosen THE SYSTEM SHALL send the AI the same facts and prompt as before this change.

## Not included

- Translating the LogiWise screens.
- Remembering a language for each customer.
- Standard templates in Bahasa Malaysia or Chinese.
- Other languages.

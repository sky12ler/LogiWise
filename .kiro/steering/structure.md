---
inclusion: always
---

# Structure

| Folder | What is in it |
|---|---|
| `app/` | Pages and API routes (`app/api/...`) |
| `components/` | Screens and panels |
| `lib/` | Business rules and data access |
| `lib/agents/` | One file per AI task: prompt, settings and checks on the output |
| `lib/ai/` | The only code that calls Amazon Bedrock |
| `prisma/` | Database schema and seed data |
| `infra/`, `lambda/` | AWS template, deploy scripts and Lambda start-up |
| `tests/` | Vitest tests |
| `docs/` | `prompts.md` (all current AI prompts), `prompt-before.md` and `prompt-tests.md` (older prompts and tests), `model-choice.md` |

## Rules

- Put business rules in `lib/`, not in components.
- Each AI task has its own checks in code. A draft that fails a check is not shown.
- Check all input with Zod in the API route before using it.
- Keep changes small: one task, one commit, with a short message.
- Reuse what exists before adding a file or a package.

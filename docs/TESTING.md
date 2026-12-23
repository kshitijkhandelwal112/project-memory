# Testing

| Command | What it checks | Needs |
| --- | --- | --- |
| `npm test` | Reading and distrusting AI answers; translation of provider errors | nothing |
| `npm run test:db` | Isolation, admission, approval, limits, conflicts, live updates, deletion, through the public API | a backend |
| `npm run test:e2e` | The full lifecycle with three people in three browsers, including OCR, PDF text, export | a backend, `npx playwright install chromium` |

Start a backend with `npm run backend` (no Docker; uses [tinbase](https://github.com/tinbase/tinbase), a Supabase-compatible emulator on real Postgres) or `npx supabase start` (Docker; the genuine services). With the second one, set `SUPABASE_ANON_KEY` to the key it prints. GitHub Actions uses the genuine services.

## The scenarios from the specification

| Scenario | Where |
| --- | --- |
| A, new project | `admission.test.ts`, `lifecycle.spec.ts` A |
| B, admission | `admission.test.ts`, `lifecycle.spec.ts` B |
| C, isolation | `isolation.test.ts` (every table, function and file), `lifecycle.spec.ts` C |
| D, chat screenshots to approved memory | `workflow.test.ts`, `lifecycle.spec.ts` D (drawn screenshots, light and dark, real OCR) |
| E, roadmap edits | `lifecycle.spec.ts` E |
| F, AI suggests, owner decides | `workflow.test.ts`, `lifecycle.spec.ts` F |
| G, concurrent work | `workflow.test.ts`, `lifecycle.spec.ts` G |
| H, export | `lifecycle.spec.ts` H (opens the ZIP and compares) |
| Quota exhausted | `provider.test.ts`, `workflow.test.ts`, `lifecycle.spec.ts` |

## What the tests do not show

**The browser tests do not use a real AI model.** `tests/e2e/ai-stub.mjs` is a stand-in with fixed answers. It proves that the right material reaches the model and that answers are checked, reviewed and applied correctly. It says nothing about how well Gemma understands your group's chats. Check that by hand after deploying:

1. a chat in which a decision is made and later reversed (only the last one should count)
2. a chat that ends in disagreement (should become an open question, not a decision)
3. a Hinglish chat
4. a chat about nothing (should suggest nothing)

If the results disappoint, the instructions to edit are in `worker/ai/prompts.ts`.

`SCREENSHOTS=1 npx playwright test screenshots` renews the pictures in the README.

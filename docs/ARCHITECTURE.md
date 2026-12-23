# Architecture

Read this once and the code should hold no surprises. It assumes you know some React and SQL.

## The parts

| Part | What it is | Why this one |
| --- | --- | --- |
| Web app | React 19, TypeScript, Vite, Tailwind, React Query | Widely used and well documented |
| Database, sessions, files, live updates | [Supabase](https://supabase.com) (Postgres) | One service covers four needs, and its row level security is what makes shared hosting of private projects safe |
| AI routes and web hosting | One [Cloudflare Worker](https://developers.cloudflare.com/workers/) | Serves the static site and the API from one address, so there is one deployment and no cross-origin setup |
| Model | Workers AI, `@cf/google/gemma-4-26b-a4b-it` | See "Choosing the model" below |

There is **one** database for all projects. A project is a row, not a server.

## The one idea to understand: the database is the guard

The browser talks to Postgres directly (through Supabase's API). That sounds dangerous, and would be, if the rules lived in the React code. They live in the database:

1. **Who is asking?** Each browser has an anonymous session. Supabase signs a token with a user id in it, and inside Postgres `auth.uid()` returns that id.
2. **Which rows?** Every table has a policy: only rows whose `project_id` is in `private.my_projects()`, the projects where this user is an *active member*. To anyone else the rows do not exist.
3. **Which columns?** `GRANT`s are per column. No one may update `tasks.project_id` or `sources.body`, whatever code they run.
4. **Can records point across projects?** No. Foreign keys contain the project id: `foreign key (milestone_id, project_id) references milestones (id, project_id)`.
5. **Delicate actions** (admitting, removing, approving) have no write access at all, only functions that check the caller first.

The migrations in `supabase/migrations` are written to be read in order: schema, security, triggers, functions, proposals, storage.

## Following one discussion through the system

1. **Attach a screenshot.** `src/lib/extract.ts` reads its text *in the browser* (Tesseract). The person can correct it.
2. **Save.** `src/lib/upload.ts` creates a `sources` row, then for each file: a `files` row (the database checks the storage quota and fixes the path), the upload to the private bucket, and `finish_upload()`, which verifies that the bytes arrived.
3. **Ask AI.** The browser sends *ids*, not content, to `POST /api/ai` with its session token.
4. **Open a session.** `worker/index.ts` calls `begin_ai_session()`. That checks membership and the daily limits. If it refuses, the model is never called.
5. **Collect context.** `worker/ai/context.ts` loads the submitted sources and a compact version of the project, using the member's token, so it can only load what that member may see. Records get short labels such as `M3` or `T1`.
6. **Ask the model** through the provider interface.
7. **Distrust the answer.** `worker/ai/interpret.ts` checks each suggestion: labels must exist, dates must be real, assignees must be members, and quotes must really occur in the material. Bad items are dropped; a "decision" without a matching quote is flagged and not preselected.
8. **Store a proposal.** `complete_ai_session()` saves it. Nothing in the project has changed.
9. **Decide.** The owner calls `decide_proposal()`. In one transaction it applies the approved changes, links them to their sources, and records who decided and what was edited. If a target was changed after the suggestion was made, it asks first.
10. **Everyone sees it.** Triggers write the activity feed and a "pulse".

## Live updates

Triggers insert a row like `(project, 'tasks')` into `project_pulses`. Browsers subscribe to that table only, and refetch the named topic. The benefits: deletions work, no project content travels over the realtime channel, and there is one subscription per tab. If the connection drops, the app checks every minute.

## Two people editing the same thing

Every editable record has a `version` that a trigger increases. The app saves with "update ... where version = the one I opened". If someone was faster, zero rows match and the app says so, keeping the typed text.

## The AI provider layer

`worker/ai/provider.ts` defines the interface: `generate()` and `cost()`. There are two implementations:

- `workers-ai.ts`: Cloudflare's binding, no API key
- `openai-compatible.ts`: any server with the OpenAI chat format, for example a local Ollama, or Gemini's compatibility endpoint

Switching is configuration (`AI_PROVIDER`, `AI_MODEL`, ...). To add Claude's API, write a class with those two methods and add it to `createProvider()`.

### Choosing the model

Checked on 23 December 2026 in Cloudflare's [pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/), [limits](https://developers.cloudflare.com/workers-ai/platform/limits/), [errors](https://developers.cloudflare.com/workers-ai/platform/errors/) and [data usage](https://developers.cloudflare.com/workers-ai/platform/data-usage/) pages:

- The free allowance is **10,000 neurons per day** for the whole account, reset at 00:00 UTC. On the Workers *Free* plan, further requests fail; they are not billed.
- Some models need a paid plan. Gemma 4 26B is not marked as one of them.
- It costs 9,091 neurons per million input tokens and 27,273 per million output tokens. A typical request here (about 6,000 in, 1,200 out) is about 90 neurons, so roughly 80 to 120 requests a day. This is an estimate; `ai_sessions.neurons` records what each request cost.
- It accepts images, has a 256,000-token context, and is under the Apache 2.0 licence.
- Cloudflare says it does not train on this content, and does not keep it after answering a standard request.

The Worker asks for JSON in the prompt instead of using Workers AI's JSON mode, because this model is not on that feature's list of supported models. A malformed answer gets one repair attempt.

## Differences from the original plan

- **Cloudflare Worker with static assets instead of Cloudflare Pages.** One deployment instead of two.
- **No separate `decisions` table.** A decision is a memory entry with a date and a "replaces" link. It gets history, sources and search like everything else.
- **Approval records** are the decided rows of `proposal_changes` (who, when, original and edited values).
- **Device codes** were added. Without accounts, an owner who loses their browser would lose the project for good.

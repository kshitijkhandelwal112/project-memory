# Project Memory

**WhatsApp is for communication. Project Memory is for retaining, organising and tracking what matters.**

Groups decide things in chat, and then the chat scrolls away. Project Memory is a shared workspace that keeps them. Members add screenshots, notes and documents; AI works out what was decided, proposed or left open; the project leader approves; and the team has one searchable record, with a roadmap and tasks that follow from it.

![The landing page: a group chat with the important lines highlighted, and the record made from them](docs/images/landing.png)

| Review: nothing is official until the owner approves it | Roadmap: a timeline you can edit |
| --- | --- |
| ![Review inbox](docs/images/review.png) | ![Roadmap](docs/images/roadmap.png) |

| Overview | Assistant |
| --- | --- |
| ![Overview](docs/images/overview.png) | ![Assistant](docs/images/assistant.png) |

*The pictures show an invented demo project in a local test instance.*

## What it does

- **Projects without accounts.** Create a project, share its one Project Key, approve each person who asks to join. No email, no passwords.
- **AI that suggests and never overwrites.** Submissions become proposals with quotes from the source. The owner approves, edits or rejects each change.
- **Two kinds of memory.** The untouched originals in order of time, and the approved knowledge by topic, linked to each other and versioned.
- **Roadmap, tasks, files, decisions, search, activity**, updating live in every open browser.
- **Export everything**, including the original files, as one ZIP.

The full list, including what is *not* built yet, is in [docs/FEATURES.md](docs/FEATURES.md).

## How it works

```mermaid
flowchart LR
  subgraph Browser
    UI["React app<br/>OCR and PDF text run here"]
  end
  subgraph Cloudflare["Cloudflare (one Worker)"]
    Static["Static files"]
    API["AI routes /api/ai"]
    Model["Workers AI<br/>Gemma 4 26B"]
  end
  subgraph Supabase
    Auth["Anonymous sessions"]
    DB[("Postgres<br/>row level security")]
    Files["Private file storage"]
    Live["Realtime"]
  end
  Static --> UI
  UI -->|read and write as this member| DB
  UI --> Files
  UI --> Auth
  Live -->|"something changed"| UI
  UI -->|session token + source ids| API
  API -->|same session token| DB
  API --> Model
```

The important design choice: **the database decides who may do what.** The browser and the Worker both act with the member's own session, so neither needs a secret database key, and a mistake in either cannot open another group's project. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains this step by step.

## Run it on your computer

You need [Node.js 22 or newer](https://nodejs.org). Docker is not needed.

```bash
npm install
npm run backend            # terminal 1: a local, Supabase-compatible backend
cp .env.example .env.local # then set the two values to the ones "npm run backend" printed
npm run dev                # terminal 2: http://localhost:5173
```

Everything except AI works now. For AI you need a Cloudflare account or a local model; see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#ai-during-development).

## Put it online

It runs on the free plans of Supabase and Cloudflare. [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) has the steps (about 20 minutes, mostly creating two accounts). After that, every push to `main` that passes the tests is deployed automatically.

## Tests

```bash
npm test            # AI answer checking, provider errors
npm run test:db     # isolation, permissions, approval, limits (needs a backend)
npm run test:e2e    # several people in several browsers, from "create" to "export"
```

GitHub Actions runs all of them against the real Supabase services on every push. Details: [docs/TESTING.md](docs/TESTING.md).

## Where things are

```
src/            the web app (React, TypeScript, Tailwind)
  pages/          one file per page
  features/       parts used by several pages: record form, timeline, source view, search
  data/           every read (project.ts) and every write (actions.ts)
  lib/            text extraction, upload, export, Supabase client
worker/         the Cloudflare Worker: AI routes and the provider layer
shared/         types used by both
supabase/       database migrations, numbered in reading order
tests/          unit, database and browser tests
docs/           architecture, deployment, security, testing, data ownership
```

## Documentation

[Architecture](docs/ARCHITECTURE.md) · [Features and limitations](docs/FEATURES.md) · [Deployment](docs/DEPLOYMENT.md) · [Security](docs/SECURITY.md) · [Data ownership and backup](docs/DATA.md) · [Testing](docs/TESTING.md) · [Development checklist](docs/CHECKLIST.md)

Built by Kshitij Khandelwal with Claude, for the Claude Builder Club at BITS Pilani. MIT licence.

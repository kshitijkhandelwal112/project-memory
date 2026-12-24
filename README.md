# Project Memory

**Chats scroll away. Project Memory keeps what matters from them.**

A local-first web app that keeps the discussions, decisions, files, roadmap and tasks of each of your projects in one place. It runs entirely in your browser, with no account, no server and no API key. Claude helps through copy and paste.

**[Open the live demo](https://kshitijkhandelwal112.github.io/project-memory/)** and choose **Try the sample project**. *(Available once GitHub Pages is switched on, see [Publishing](#publishing).)*

![Dashboard of the sample project](docs/screenshots/01-dashboard.png)

*All pictures are screenshots of the running app with its built-in sample project. The team, files and dates in it are invented.*

## The problem

Student projects are decided in group chats, calls and corridors. Two weeks later nobody remembers whether the group agreed on something or only talked about it, where the PDF went, or why the deadline moved. Task managers record *what* to do, but not *why*, and notes apps do not connect a decision to the conversation it came from.

Project Memory keeps both together: every decision, task and milestone can point back to the discussion, screenshot or document behind it.

## Two-minute tour

1. On the start page, choose **Try the sample project**. It is added as a separate project, and never changes your own.
2. Look at **Memory**, **Roadmap**, **Tasks** and **Files**. Press `Ctrl K` (`⌘ K` on a Mac) and search for `hostel`: it also finds text inside a PDF.
3. Open **Ask Claude**, tick **Exam week changes the plan**, and look at the prompt.
4. Paste the prompt into Claude, or choose **Fill in an example answer** to skip that step. Then **Read the answer**, review the suggestions, and save them.
5. Open **Backup and settings** to download everything as a ZIP, or to delete the sample.

## Features

| | |
| --- | --- |
| **Projects** | As many as you like, independent of each other |
| **Memory** | Discussions, decisions, ideas, technical notes, resources and open questions, by date or by topic, with sources and attached files |
| **Files** | Screenshots, PDFs, documents and any other file, kept unchanged. Preview of images, PDFs, text files and the text of `.docx` files |
| **Roadmap** | Phases and milestones on a timeline, with dates, status, progress and order |
| **Tasks** | Deadline, priority, status and milestone |
| **Search** | Everything, including text inside PDFs and documents, filtered by category and date |
| **Claude workflow** | Writes a prompt with your project's context, then turns the answer into suggestions you review |
| **Backup** | One ZIP per project with all originals, restorable in any browser, plus Markdown and JSON exports |
| **Offline** | Opens and works without internet after the first visit |

| Memory | Roadmap |
| --- | --- |
| ![Memory, sorted by date](docs/screenshots/02-memory.png) | ![Roadmap with a timeline](docs/screenshots/03-roadmap.png) |
| **Tasks** | **Reviewing an answer** |
| ![Tasks grouped by status](docs/screenshots/04-tasks.png) | ![Suggestions with quotes and sources](docs/screenshots/06-claude-review.png) |

## The Claude workflow

**There is no AI inside this app, and it does not contact Claude.** It writes the prompt, you carry it to Claude, and it reads the answer you bring back. This works with an ordinary Claude account.

```mermaid
flowchart LR
  A["Choose a discussion<br/>or document"] --> B["App writes a prompt<br/>with project context"]
  B -->|you copy| C["Claude<br/>in your own account"]
  C -->|you paste| D["App checks the answer<br/>and lists suggestions"]
  D --> E["You edit, reject<br/>or save"]
```

![The prompt step](docs/screenshots/05-claude-prompt.png)

- Screenshots and other files without readable text are listed, so you can attach them in Claude.
- Each suggestion shows what would change, the words it is based on, and its source.
- Quotes that are not in the material are flagged. Records that already exist are pointed out. References to unknown records are left out.
- Nothing is saved until you press the button.

The app cannot check whether Claude understood a discussion correctly. That is your part. And when you paste a prompt into Claude, that text goes to Anthropic under the terms of your account, so think about what other people wrote before you share it.

## How it works

**Local-first** means that your browser holds the only copy of the data, and the app works on that copy directly.

| Part | Technology |
| --- | --- |
| Interface | React 19, TypeScript, Tailwind CSS 4, Radix UI |
| Build | Vite |
| Data and files | IndexedDB, the database built into every browser |
| Offline | Service worker |
| Reading files | PDF.js, Mammoth (`.docx`) |
| Backup | JSZip, Zod for checking what is restored |
| Tests | Vitest, Playwright, GitHub Actions |

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) follows one discussion through the code.

### Where your data is

Everything is in IndexedDB, on your device only. The app sends nothing anywhere: the finished build forbids the browser to contact other servers (Content Security Policy in `vite.config.ts`). Visitors of the public site cannot see each other's projects, and neither can its author.

It also means that nobody can recover your data for you. Your projects are gone if you clear the site data for this address, delete the browser profile, lose the device, or used a private window. Safari can also delete the data of a site you have not used for seven days of browsing. If the disk is full, the app says so and saves nothing, rather than half of something.

Browsers keep data per address. The public site and a copy on your computer therefore have separate projects; move them with a backup.

### Back up and restore

1. Open the project, go to **Backup and settings**, and choose **Download backup**.
2. Keep the ZIP outside the browser, for example in a cloud drive.
3. To restore, choose **Restore a backup** on the start page.

Restoring always adds a separate project and never replaces one. Every original file is checked against its fingerprint (SHA-256); damaged ones are named, and the rest is restored. The app reminds you when a project has no backup, or an outdated one. The ZIP is not encrypted.

## Run it yourself

You need [Node.js 22 or newer](https://nodejs.org).

```bash
git clone -b personal-mvp https://github.com/kshitijkhandelwal112/project-memory.git
cd project-memory
npm install
npm start
```

Open **http://localhost:5173**, always in the same browser and at exactly this address.

```bash
npm run dev         # for development: http://localhost:5174, with separate data
npm run lint
npm run typecheck
npm test            # unit tests: prompt, answer, backup
npx playwright install chromium   # once
npm run test:e2e    # browser tests: the whole workflow, sample project, offline, full disk
```

## Limitations

- **One person, one browser.** There is no synchronization between people or devices.
- Backups are made by hand.
- Text in screenshots is not read automatically. Claude can read them when you attach them, or you can type the text in.
- Old `.doc` files, slides and spreadsheets are stored but not previewed. PDF previews show the first 20 pages.
- Files can be up to 100 MB each.
- Edited and deleted entries have no history and no undo.
- Tested in Chromium. Firefox and Safari have not been tested.

## The earlier version, and what could come next

Project Memory began as a collaborative web service with shared projects, an owner who admits members, live updates and built-in AI. That prototype was never put online. Its code, documentation and tests are preserved on the branch [`full-stack-prototype`](https://github.com/kshitijkhandelwal112/project-memory/tree/full-stack-prototype). This version is deliberately smaller, so that one person can use it today without setting anything up.

Possible next steps, **none of which exist in this version**:

- shared projects and synchronization, based on the prototype
- an optional built-in AI connection
- text recognition for screenshots
- a history of changes, with undo

## Publishing

The app is a folder of static files. `.github/workflows/test-and-publish.yml` tests every push to `personal-mvp`, publishes it to GitHub Pages, and then runs the browser tests again on the public address. Publishing starts once it is switched on:

1. GitHub Pages needs a public repository, or a paid GitHub plan for a private one.
2. **Settings → General → Default branch**: choose `personal-mvp`. By default, GitHub lets only the default branch publish.
3. **Settings → Pages → Build and deployment → Source**: choose **GitHub Actions**.
4. **Actions → Test and publish**: open the latest run and choose **Re-run all jobs**.

If the publish job says the branch is not allowed to deploy, add `personal-mvp` under **Settings → Environments → github-pages → Deployment branches and tags**.

---

Built by Kshitij Khandelwal with Claude, for the Claude Builder Club at BITS Pilani. [MIT licence](LICENSE).

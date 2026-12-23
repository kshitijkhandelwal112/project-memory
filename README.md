# Project Memory

**Chats scroll away. Project Memory keeps what matters from them.**

A personal app for keeping the discussions, decisions, files, roadmap and tasks of each of your projects in one place. It runs in your browser, stores everything on your device, and needs no account, server or API key.

![Overview of a project](docs/images/overview.png)

| Roadmap | Reviewing Claude's answer |
| --- | --- |
| ![Roadmap with a timeline](docs/images/roadmap.png) | ![Review of suggestions from Claude](docs/images/claude-review.png) |

*The pictures show an invented demo project.*

## What it does

- **Projects:** as many as you like, separate from each other.
- **Memory:** discussions, decisions, ideas, technical notes, resources and open questions, by date or by topic. Each entry can name its source and have files attached.
- **Files:** screenshots, PDFs, Word documents and anything else, kept unchanged. Images, PDFs, text files and the text of `.docx` files can be previewed.
- **Roadmap:** phases and milestones on a timeline, with dates, status, progress and order.
- **Tasks:** deadline, priority, status and milestone.
- **Search:** across everything, including the text inside PDFs and documents, with filters for category and date (`Ctrl K` or `⌘ K`).
- **Claude, by copy and paste:** see [below](#the-claude-workflow).
- **Backup and restore:** one ZIP per project, with all original files.

## Run it

You need [Node.js 22 or newer](https://nodejs.org).

```bash
git clone -b personal-mvp https://github.com/kshitijkhandelwal112/project-memory.git
cd project-memory
npm install
npm start
```

Open **http://localhost:5173**. Next time, `npm start` is enough. After the first visit the browser keeps a copy of the app, so it also opens without internet, and even when `npm start` is not running.

Always use the same browser and exactly this address. Browsers keep data per address, so `http://127.0.0.1:5173` or another browser would show an empty app.

## How your data is stored

Everything is in **IndexedDB**, a database built into the browser, on your device only. The app sends nothing anywhere; the finished build even forbids the browser to contact other servers (see the Content Security Policy in `vite.config.ts`).

That also means nobody can recover it for you. Your projects are gone if you:

- clear the site data or browsing data (including "cookies and site data") for this address,
- delete the browser profile, or lose or reset the device,
- used a private window, which forgets everything when it closes.

Safari can also delete the data of a website that you have not used for seven days of browsing. Use Chrome, Edge or Firefox if you can, or back up often.

If the disk is full, the app says so and saves nothing, rather than half of something. **Backup and settings** shows how much space is used and lets you ask the browser to protect the data.

## Back up and restore

1. Open the project, go to **Backup and settings**, and choose **Download backup**.
2. Keep the ZIP outside the browser, for example in a cloud drive.
3. To restore, choose **Restore a backup** on the start page and pick the ZIP. This works in any browser, so it is also how you move to another computer.

Restoring adds a separate project and never replaces one. Every original file is checked against its fingerprint (SHA-256); if one is damaged, the app names it and restores the rest. The app reminds you when a project has no backup, or when it has changed and the last backup is more than a week old.

The ZIP contains `project.json` (all records), `files/` (your originals), and `memory.md` and `roadmap-and-tasks.md` for reading. It is not encrypted. Markdown and JSON can also be exported on their own.

## The Claude workflow

**There is no AI inside this app.** It writes a good prompt, you carry it to Claude, and it reads the answer you bring back. This works with an ordinary Claude subscription; no API key is involved.

1. **Ask Claude → choose material**, for example a discussion you just added. You can also ask for a first structure of a new project, or a check of the roadmap.
2. **Copy the prompt** and paste it into [Claude](https://claude.ai/new). It contains the project context, what is already recorded, and the material. If screenshots or other files without readable text belong to it, the app lists them so you can attach them in Claude.
3. **Copy Claude's answer** (a block of JSON) and paste it into the app.
4. **Review.** Each suggestion shows what would change, the words it is based on, and its source. Uncheck, edit, then save. Nothing is saved before that.

The app checks what it can: a quote that is not in the material is flagged, existing records are not added twice unless you say so, and references to unknown records are left out. It cannot check whether Claude understood the discussion correctly. That is your part.

When you paste a prompt into Claude, that text goes to Anthropic under the terms of your Claude account. Think about what other people wrote in your group chats before you share it.

## Current limitations

- One person, one browser. No sync between devices; move projects with a backup.
- Backups are made by hand.
- Text in screenshots is not read automatically. Claude can read them when you attach them, and you can type the text in under **Text for search**.
- Old `.doc` files, slides and spreadsheets are stored and can be downloaded, but not previewed. PDF previews show the first 20 pages.
- Files can be up to 100 MB each, because a backup is put together in memory.
- Edited and deleted entries have no history and no undo.
- Tested in Chromium. Firefox and Safari should work but have not been tested.

## Postponed for later

An earlier version of this project was a full web service. It is preserved, with its documentation and tests, on the branch [`full-stack-prototype`](https://github.com/kshitijkhandelwal112/project-memory/tree/full-stack-prototype). These features exist there and are not part of this version:

- shared projects, members, project keys and approval by an owner
- cloud database and file storage (Supabase), live updates
- built-in AI through an API (Cloudflare Workers AI)
- automatic text recognition in screenshots, change history

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how this version is built and where such features would plug in.

## Put it online (optional)

The app is a folder of static files, so any static host works. For GitHub Pages:

1. In the repository, open **Settings → Pages** and set **Source** to **GitHub Actions**. For a private repository this needs a paid GitHub plan; otherwise the repository has to be public.
2. Under **Settings → Secrets and variables → Actions → Variables**, add `PUBLISH_PAGES` with the value `true`.
3. If deployment is refused, allow the branch under **Settings → Environments → github-pages**.

After that, every push to `personal-mvp` that passes the tests is published. Visitors get the empty app; your projects stay in your browser. The online address has its own storage, so move projects there with a backup.

## For development

```bash
npm run dev         # http://localhost:5174, with its own separate data
npm run lint
npm run typecheck
npm test            # unit tests: prompt, answer, backup
npx playwright install chromium   # once
npm run test:e2e    # the whole workflow in a real browser
```

Built by Kshitij Khandelwal with Claude, for the Claude Builder Club at BITS Pilani. MIT licence.

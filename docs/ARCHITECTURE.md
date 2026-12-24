# How it is built

React and TypeScript, built by Vite into static files. There is no server.

```mermaid
flowchart LR
  Pages["pages/ and features/<br/>what you see"] -->|useProject| Hooks["data/hooks.tsx<br/>loads a project, reloads after changes"]
  Pages -->|saveRecord, saveEntry...| Actions["data/actions.ts<br/>every write"]
  Hooks --> Store
  Actions --> Store["data/store.ts<br/>the storage interface"]
  Store --> IDB[("data/indexeddb.ts<br/>IndexedDB")]
  Pages --> Claude["claude/<br/>prompt.ts, answer.ts"]
  Pages --> Backup["backup/<br/>ZIP and Markdown"]
```

## Where to start reading

Follow one discussion through the app:

1. **`features/entries.tsx`, `EntryDialog`**: you type a summary and add a screenshot.
2. **`data/actions.ts`, `saveEntry`**: reads the file's bytes, looks for text in it, and builds a list of changes.
3. **`data/indexeddb.ts`, `commit`**: writes the entry, the file record and the bytes in one transaction.
4. **`data/hooks.tsx`, `useStored`**: hears that something changed, reloads the project, and React redraws the page.
5. **`claude/prompt.ts`, `buildPrompt`**: turns the project and the discussion into text for Claude.
6. **`claude/answer.ts`**: `interpret` turns the answer into suggestions, `toChanges` turns the ones you chose into changes for step 3.

## The database

IndexedDB holds *object stores*, which are like tables of JavaScript objects.

| Store | Contents |
| --- | --- |
| `projects` | name, description, context, time of the last change and the last backup |
| `entries` | memory: category, title, text, date, source, attached files |
| `files` | name, type, size, description, text found inside |
| `bytes` | the original contents of the files |
| `phases`, `milestones`, `tasks` | the plan |

All types are in `data/types.ts`. Three decisions are worth understanding:

- **Bytes are separate from file records.** Opening a project loads all its records into memory, which is quick because they are only text. A file's contents are read when you open it.
- **Related changes share one transaction.** An entry and its files are saved together or not at all. Without this, a full disk could leave an entry that points to a file that was never stored. The browser test "a full disk" checks it with a real storage limit.
- **Links are ids.** `task.source_ids` lists the entries a task is based on. `deleteRecord` removes the id everywhere when an entry is deleted, so no link leads nowhere.

## The Claude workflow

A prompt must let Claude refer to existing records. Each gets a short code made of a letter and the start of its id, such as `L-3fa91c`. Claude repeats the code, and `answer.ts` finds the record again. Because the code comes from the id, an old answer still works days later, and no list of codes has to be stored.

An answer is text from outside, so nothing in it is trusted. Broken items are dropped one at a time, dates must exist, codes must match exactly one record, and quotes are searched for in the material. `tests/unit/answer.test.ts` reads like a list of these rules.

## Backup

`backup/backup.ts` has two functions that know nothing about the database: `pack` turns a project into a ZIP, `unpack` turns a ZIP into a project. `unpack` checks every record against a schema (written with Zod) and every file against its SHA-256 fingerprint, then gives everything new ids. New ids are why restoring can never overwrite an existing project.

## Offline

`sw.js` is a *service worker*, a script the browser runs between the page and the network. On the first visit it stores a copy of the app's files. Later it answers from that copy. The page itself is fetched from the server when possible, so updates arrive. Your projects have nothing to do with it; they are in IndexedDB.

## The sample project

`sample/sample.ts` builds an ordinary project out of invented records and saves it with `addProject`, the same function that restores a backup. It gets a new id, so it cannot touch other projects. The mark `sample: true` makes the app label it, and stops the backup reminder. Its two files are in `public/sample/`.

## Adding the postponed features later

- **Cloud storage or sync:** implement the `Store` interface from `data/store.ts` for a server and return it from `getStore`. Pages use only this interface. With several people, saving would also need version checks, so that two edits do not overwrite each other; the full-stack prototype shows how.
- **Built-in AI:** `buildPrompt` and `interpret` already are the two halves around a model. An API call between them would replace the copying. The key must stay on a server.
- **Members and permissions** cannot be added in the browser alone. They need a server that enforces them, as in the prototype's database rules.
- **A changed data layout:** raise `VERSION` in `indexeddb.ts` and convert old data in `onupgradeneeded`, and do the same for the backup format.

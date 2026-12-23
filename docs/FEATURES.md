# Features and limitations

## Working

| Area | What you can do |
| --- | --- |
| Projects | Create any number (10 per browser by default), switch between them, edit details, delete with files |
| Joining | One key per project, invite link, request, approve or reject, withdraw, replace the key |
| Members | Owner and member roles, remove, leave, rename, transfer ownership, device code to move to another browser |
| Permissions | Owner decides whether members edit the roadmap (default yes) and approved memory (default no) directly |
| AI set-up | Turns the first description into an overview, objectives, roadmap, tasks and open questions, as a proposal |
| AI assistant | Text, chat screenshots, PDF, DOCX, images, text and code files; separates decisions, proposals, opinions, disagreements, questions, actions and changes of plan; asks questions and accepts answers; checks the roadmap on request |
| Review | Approve, edit or reject per change or together; quotes, uncertainties, before and after; warning when the record has changed since |
| Memory | Ten sections, filter, sources, full version history, resolve, archive; members without edit rights send suggestions |
| Sources | Everything submitted, unedited, by date, with file preview and extracted text |
| Decisions | Chronological, with replaced decisions crossed out and linked |
| Roadmap | Timeline with phases, milestones, progress, people, dependencies, today, and late items; reorder with arrows |
| Tasks | Status, priority, assignee, due date, milestone, source |
| Files | Folders, categories, descriptions, search, image and PDF preview, download |
| Search | Memory, sources, text inside files, tasks, milestones (Ctrl or Cmd + K) |
| Live updates | Changes by others appear without reloading |
| Export | Full ZIP with originals; memory, roadmap and tasks separately |
| Limits | Per browser, per project and total AI limits; file and storage limits; readable messages |

## Known limitations

- **AI quality depends on a mid-sized open model.** It will misread some discussions. That is why nothing is applied without approval.
- **OCR is English only** and struggles with low-resolution screenshots, handwriting and Devanagari. "Read with AI instead" uses the vision model for such images.
- **Long material is shortened** to 60,000 characters per AI request. The result says so when it happens.
- **Scanned PDFs:** only the first 8 pages are read by OCR.
- **`.doc`, `.pptx`, `.xlsx` and ZIP** files are stored but not read.
- **Losing your browser data loses your membership**, unless you made a device code.
- **One browser per membership.** Using a phone and a laptop at once means joining twice.
- **Free plans:** 15 MB per file and 100 MB per project (our limits), 1 GB of files and 500 MB of database for the whole site (Supabase), 10,000 AI neurons a day (Cloudflare). Supabase pauses a free project after a week without activity.
- **Large projects:** each page loads its topic completely. That is fine for thousands of records, not for hundreds of thousands.
- **The full export is built in the browser**, so it needs memory for all files at once.

## Possible next steps

1. Restore a project from a backup ZIP
2. Ask questions about the project ("What did we decide about the database?")
3. Several devices per membership; optional accounts for those who want them
4. OCR for Hindi and other languages
5. CAPTCHA for new sessions
6. Drag and drop on the timeline
7. Read `.pptx` and `.xlsx`
8. A second provider class for Claude or Gemini, with its own cost control

Notifications and member-to-member chat are left out on purpose.

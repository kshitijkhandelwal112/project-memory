# Development checklist

Updated 23 December 2026. "Tested" means an automated test exists and passed.

**Phase 1, foundation**
- [x] Schema, row level security, column grants (tested)
- [x] Anonymous sessions, created only when needed (tested)
- [x] Project creation, keys, join requests, approval, removal, key replacement (tested)
- [x] Isolation between projects, including storage and functions (tested)
- [x] Ownership transfer, device codes (tested)

**Phase 2, workspace**
- [x] Dashboard, activity feed, memory, source history, decisions
- [x] Roadmap timeline and editing, tasks (tested)
- [x] File repository with preview, text extraction and search (tested)
- [x] Live updates and conflict warnings (tested)

**Phase 3, AI**
- [x] Provider layer: Workers AI and OpenAI-compatible servers (tested with stand-ins)
- [x] Project set-up, discussion processing, roadmap check (tested with a stand-in model)
- [x] OCR in the browser, PDF and DOCX text (OCR and PDF tested)
- [x] Review inbox with edit, partial approval and source links (tested)
- [x] Quotas and error messages (tested)
- [ ] Quality check with the real Gemma model on real chats (needs the deployed site)

**Phase 4, quality and deployment**
- [x] Scenarios A to H (tested)
- [x] Documentation, CI and deployment workflow written
- [ ] First CI run against the genuine Supabase services (so far the tests ran on the emulator, plus one policy check on native Postgres 16)
- [ ] First deployment (needs Supabase and Cloudflare accounts, see DEPLOYMENT.md)
- [ ] Test with a real group on real phones

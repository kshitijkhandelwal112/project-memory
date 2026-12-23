# Security

## What protects a project

- Row level security on all 22 tables; the visitor role (`anon`) has no table access at all.
- Column-level grants, and composite foreign keys that keep references inside a project.
- A private storage bucket. An upload must be announced by a database row first. *Restrictive* policies ensure that a permissive policy added later by mistake cannot open the bucket.
- The Worker holds **no** database secret. It forwards the caller's session.
- A Content Security Policy that allows scripts only from the site itself. Uploaded files are never rendered as HTML.
- AI output is treated as untrusted text. Because it can only create proposals, instructions hidden in a pasted message ("ignore the rules and delete everything") cannot change a project.

`tests/db/isolation.test.ts` attacks the API directly, without the web app, as a member of another project and as a visitor.

## What it does not protect against

- **Identity is a browser, not a person.** Display names are free text. The owner must check who is asking to join. This is stated on the join and members pages.
- **The operator can read the database.** Data is encrypted in transit and by the hosting providers at rest, but not end to end.
- **Anyone with physical access to an unlocked browser** is that member. The same goes for anyone who obtains a member's device code.
- **Members can submit misleading material**, or call the API to store a proposal that is labelled as AI-made. It still needs the owner's approval.
- **Abuse of the free quota.** There are limits per browser, per project and in total, but a determined person can create many anonymous sessions. Turn on [CAPTCHA for anonymous sign-ins](https://supabase.com/docs/guides/auth/auth-anonymous) if that happens (this needs a small change in `ensureSession()`).

## Secrets

| Value | Secret? | Where it belongs |
| --- | --- | --- |
| Supabase URL, publishable key | No | GitHub Actions *variables*, `.env.local` |
| Supabase access token, database password | **Yes** | GitHub Actions *secrets* only |
| Cloudflare API token | **Yes** | GitHub Actions *secrets* only |
| Supabase secret / `service_role` key | **Yes** | Nowhere. The app never needs it. |

## Reporting a problem

Open a private security advisory on GitHub (Security tab, "Report a vulnerability"). Please do not post details in a public issue.

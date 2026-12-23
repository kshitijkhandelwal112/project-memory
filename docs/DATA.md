# Data ownership, backup and self-hosting

**Where is the data?** In the Supabase project of whoever runs the site: text in its Postgres database, files in its private storage. Your browser keeps only your anonymous session.

**Who controls it?** The project owner decides who gets in, can export everything, and can delete the project. The operator of the site controls the database underneath, so an owner does not have *exclusive* control on a shared site. If you need that, run your own instance.

**What if the hosting disappears?** Then the hosted copy is gone. Free Supabase projects are also [paused after a week without activity](https://supabase.com/pricing); the operator can resume them from the dashboard, but should not wait too long. The free plan has no automatic backups you can rely on. Download backups.

**How do I back up a project?** Settings, "Download full backup (ZIP)". It contains:

- `project.json`: every record, including all versions of memory entries, proposals and activity
- `memory.md`, `roadmap-and-tasks.md`, `tasks.csv`: readable versions
- `files/`: the original uploads

There is no import function yet. The ZIP is a complete archive, not a one-click restore.

**What if I lose my browser's data?** A membership is tied to one browser. Clearing site data, private browsing, a lost device, or Safari's removal of data from sites you have not visited for a week all end it.

- A member asks to join again and appears as a new person.
- An owner loses ownership, and nobody else can admit people or approve changes. So: create a **device code** (Members page) and keep it in a password manager, or transfer ownership to someone else in time.
- As a last resort the operator can assign a new owner with SQL (see below).

## Run your own instance

Fork the repository and follow [DEPLOYMENT.md](DEPLOYMENT.md) with your own Supabase and Cloudflare accounts. Nothing in the code is tied to a particular account.

## For operators

Run these in the Supabase SQL editor.

```sql
-- Change the limits (one row; see the column names in 20261223000001_schema.sql)
update private.limits set ai_requests_per_user = 30, storage_per_project = 200 * 1024 * 1024;

-- Make an existing member the owner after the owner has lost access. Verify the request first.
begin;
update public.project_members set role = 'member' where project_id = 'PROJECT-ID' and role = 'owner';
update public.project_members set role = 'owner'  where project_id = 'PROJECT-ID' and id = 'MEMBER-ID';
commit;

-- Remove anonymous users who never joined anything. Members are protected by a foreign key.
delete from auth.users u where u.is_anonymous and u.created_at < now() - interval '60 days'
  and not exists (select 1 from public.project_members m where m.user_id = u.id);
```

-- ============================================================================
-- 6. STORAGE: one private bucket. Paths are "<project id>/<file id>".
--
-- An upload is only accepted when a matching public.files row already exists
-- (created by the same person, not finished yet). That row is where the quota
-- was checked, so nobody can fill the bucket by talking to storage directly.
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit)
values ('project-files', 'project-files', false, 15 * 1024 * 1024)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

create function private.can_upload(p_path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.files f
    where f.storage_path = p_path and f.uploaded_at is null and f.uploaded_by = private.my_member_id(f.project_id))
$$;

-- Is this path inside a project from the given list? Compares text, so odd paths are just "no".
create function private.path_project(p_path text) returns text
language sql immutable set search_path = '' as $$
  select split_part(p_path, '/', 1)
$$;

revoke all on function private.can_upload(text), private.path_project(text) from public;
grant execute on function private.can_upload(text), private.path_project(text) to authenticated;

create policy "project files: members read" on storage.objects for select to authenticated
  using (bucket_id = 'project-files'
         and private.path_project(name) in (select p::text from private.my_projects() p));

create policy "project files: announced uploads only" on storage.objects for insert to authenticated
  with check (bucket_id = 'project-files' and private.can_upload(name));

create policy "project files: owner deletes" on storage.objects for delete to authenticated
  using (bucket_id = 'project-files'
         and (private.path_project(name) in (select p::text from private.my_owned_projects() p) or private.can_upload(name)));

-- The policies above say "yes". Ordinary policies are combined with OR, so a careless
-- extra one ("signed-in users may read everything", as in many tutorials) would open
-- this bucket too. RESTRICTIVE policies are combined with AND: whatever else exists,
-- these must also agree.
create policy "project files: never outside the project" on storage.objects as restrictive for select to public
  using (bucket_id <> 'project-files'
         or private.path_project(name) in (select p::text from private.my_projects() p));
create policy "project files: never unannounced" on storage.objects as restrictive for insert to public
  with check (bucket_id <> 'project-files' or private.can_upload(name));
create policy "project files: never changed" on storage.objects as restrictive for update to public
  using (bucket_id <> 'project-files');
create policy "project files: never deleted by others" on storage.objects as restrictive for delete to public
  using (bucket_id <> 'project-files'
         or private.path_project(name) in (select p::text from private.my_owned_projects() p) or private.can_upload(name));

-- "to public" includes visitors without a session, who must be able to evaluate the rule (and fail it).
grant usage on schema private to anon;
grant execute on function private.my_projects(), private.my_owned_projects(), private.can_upload(text), private.path_project(text) to anon;

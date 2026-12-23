-- ============================================================================
-- 2. SECURITY: who may read and write what.
--
-- Three layers, all inside the database, so no frontend bug can bypass them:
--
--   GRANT   which operations and which COLUMNS the browser may touch at all.
--           (e.g. nobody is granted UPDATE on tasks.project_id, so a task can
--           never be moved to another project)
--   POLICY  Row Level Security: which ROWS. Always "projects I am active in".
--   TRIGGER fills in who did it. The browser never gets to say "I am member X".
--
-- Anything more delicate (joining, approving, removing people) has no direct
-- write access and goes through a function in the next file.
-- ============================================================================

-- ------------------------------------------------------------ helper functions ---
-- SECURITY DEFINER lets them read project_members without triggering its own policy.
-- "search_path = ''" forces fully qualified names, which prevents hijacking.

create function private.my_projects() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select project_id from public.project_members
  where user_id = (select auth.uid()) and status = 'active'
$$;

create function private.my_owned_projects() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select project_id from public.project_members
  where user_id = (select auth.uid()) and status = 'active' and role = 'owner'
$$;

-- My member id in a project, or null when I am not an active member.
create function private.my_member_id(p_project uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.project_members
  where project_id = p_project and user_id = (select auth.uid()) and status = 'active'
$$;

create function private.my_roadmap_projects() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.project_id from public.project_members m
  join public.projects p on p.id = m.project_id
  where m.user_id = (select auth.uid()) and m.status = 'active'
    and (m.role = 'owner' or p.members_can_edit_roadmap)
$$;

create function private.my_memory_projects() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.project_id from public.project_members m
  join public.projects p on p.id = m.project_id
  where m.user_id = (select auth.uid()) and m.status = 'active'
    and (m.role = 'owner' or p.members_can_edit_memory)
$$;

-- ------------------------------------------------- start from "nothing allowed" ---
revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;
revoke all on schema private from public;
revoke all on all tables in schema private from public;
revoke all on all functions in schema private from public;

grant usage on schema public to anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function
  private.my_projects(), private.my_owned_projects(), private.my_member_id(uuid),
  private.my_roadmap_projects(), private.my_memory_projects()
to authenticated;

do $$
declare t text;
begin
  foreach t in array array[
    'projects', 'project_members', 'project_keys', 'join_requests', 'sources', 'folders', 'files',
    'memory_entries', 'memory_revisions', 'phases', 'milestones', 'milestone_assignees',
    'milestone_dependencies', 'tasks', 'ai_sessions', 'ai_session_sources', 'proposals',
    'proposal_sources', 'proposal_changes', 'source_links', 'activity', 'project_pulses']
  loop
    execute format('alter table public.%I enable row level security', t);
    -- Reading is always "granted, then filtered by policy". The anon role
    -- (a visitor without a session) is granted nothing.
    execute format('grant select on public.%I to authenticated', t);
  end loop;

  -- The same read rule for everything that belongs to a project.
  foreach t in array array[
    'project_members', 'sources', 'folders', 'files', 'memory_entries', 'memory_revisions',
    'phases', 'milestones', 'milestone_assignees', 'milestone_dependencies', 'tasks',
    'ai_sessions', 'ai_session_sources', 'proposals', 'proposal_sources', 'proposal_changes',
    'source_links', 'activity', 'project_pulses']
  loop
    execute format(
      'create policy "members read" on public.%I for select to authenticated
         using (project_id in (select private.my_projects()))', t);
  end loop;
end $$;

-- ------------------------------------------------------------ projects and people ---
create policy "members read" on public.projects for select to authenticated
  using (id in (select private.my_projects()));

grant update (name, description, category, overview, members_can_edit_roadmap, members_can_edit_memory)
  on public.projects to authenticated;
create policy "owner updates" on public.projects for update to authenticated
  using (id in (select private.my_owned_projects()))
  with check (id in (select private.my_owned_projects()));

create policy "owner reads key" on public.project_keys for select to authenticated
  using (project_id in (select private.my_owned_projects()));

create policy "requester or owner reads" on public.join_requests for select to authenticated
  using (user_id = (select auth.uid()) or project_id in (select private.my_owned_projects()));

-- ------------------------------------------------------------- sources and files ---
grant insert (id, project_id, kind, title, description, body, url, section),
      update (title, description, section), delete
  on public.sources to authenticated;
create policy "members add" on public.sources for insert to authenticated
  with check (project_id in (select private.my_projects()));
create policy "contributor or owner edits labels" on public.sources for update to authenticated
  using (contributor_id = private.my_member_id(project_id) or project_id in (select private.my_owned_projects()))
  with check (project_id in (select private.my_projects()));
create policy "owner deletes" on public.sources for delete to authenticated
  using (project_id in (select private.my_owned_projects()));

grant insert (id, project_id, name), update (name), delete on public.folders to authenticated;
create policy "members add" on public.folders for insert to authenticated
  with check (project_id in (select private.my_projects()));
create policy "creator or owner renames" on public.folders for update to authenticated
  using (created_by = private.my_member_id(project_id) or project_id in (select private.my_owned_projects()));
create policy "creator or owner deletes" on public.folders for delete to authenticated
  using (created_by = private.my_member_id(project_id) or project_id in (select private.my_owned_projects()));

grant insert (id, project_id, source_id, folder_id, name, mime_type, size_bytes, category, description),
      update (folder_id, category, description, extracted_text, extraction_method, extraction_status), delete
  on public.files to authenticated;
create policy "members add" on public.files for insert to authenticated
  with check (project_id in (select private.my_projects()));
create policy "uploader or owner edits" on public.files for update to authenticated
  using (uploaded_by = private.my_member_id(project_id) or project_id in (select private.my_owned_projects()))
  with check (project_id in (select private.my_projects()));
-- An uploader may also clean up their own upload that never finished.
create policy "owner deletes" on public.files for delete to authenticated
  using (project_id in (select private.my_owned_projects())
         or (uploaded_at is null and uploaded_by = private.my_member_id(project_id)));

-- ------------------------------------------------------------------------ memory ---
-- No delete: entries are archived or superseded, never silently lost.
grant insert (id, project_id, category, title, body, status, decided_on, supersedes_id),
      update (category, title, body, status, decided_on)
  on public.memory_entries to authenticated;
create policy "editors add" on public.memory_entries for insert to authenticated
  with check (project_id in (select private.my_memory_projects()));
create policy "editors change" on public.memory_entries for update to authenticated
  using (project_id in (select private.my_memory_projects()))
  with check (project_id in (select private.my_memory_projects()));

grant insert (id, project_id, source_id, memory_entry_id, task_id, milestone_id), delete
  on public.source_links to authenticated;
create policy "members add" on public.source_links for insert to authenticated
  with check (project_id in (select private.my_projects()));
create policy "creator or owner removes" on public.source_links for delete to authenticated
  using (created_by = private.my_member_id(project_id) or project_id in (select private.my_owned_projects()));

-- ------------------------------------------------------------- roadmap and tasks ---
grant insert (id, project_id, title, description, position, start_date, end_date, status),
      update (title, description, position, start_date, end_date, status), delete
  on public.phases to authenticated;
grant insert (id, project_id, phase_id, title, description, position, start_date, target_date, status, progress),
      update (phase_id, title, description, position, start_date, target_date, status, progress), delete
  on public.milestones to authenticated;
grant insert (milestone_id, member_id, project_id), delete on public.milestone_assignees to authenticated;
grant insert (milestone_id, depends_on_id, project_id), delete on public.milestone_dependencies to authenticated;

do $$
declare t text;
begin
  foreach t in array array['phases', 'milestones', 'milestone_assignees', 'milestone_dependencies'] loop
    execute format('create policy "editors add" on public.%I for insert to authenticated
      with check (project_id in (select private.my_roadmap_projects()))', t);
    execute format('create policy "editors remove" on public.%I for delete to authenticated
      using (project_id in (select private.my_roadmap_projects()))', t);
  end loop;
  foreach t in array array['phases', 'milestones'] loop
    execute format('create policy "editors change" on public.%I for update to authenticated
      using (project_id in (select private.my_roadmap_projects()))
      with check (project_id in (select private.my_roadmap_projects()))', t);
  end loop;
end $$;

grant insert (id, project_id, milestone_id, title, description, assignee_id, due_date, status, priority),
      update (milestone_id, title, description, assignee_id, due_date, status, priority), delete
  on public.tasks to authenticated;
create policy "members add" on public.tasks for insert to authenticated
  with check (project_id in (select private.my_projects()));
create policy "members change" on public.tasks for update to authenticated
  using (project_id in (select private.my_projects()))
  with check (project_id in (select private.my_projects()));
create policy "creator or owner deletes" on public.tasks for delete to authenticated
  using (created_by = private.my_member_id(project_id) or project_id in (select private.my_owned_projects()));

-- ============================================================================
-- 3. TRIGGERS: bookkeeping the app cannot forget or forge.
--
--   stamp_*   fill in who did it, bump the version number
--   record_*  write memory revisions and the activity feed
--   pulse     tell other browsers that something changed
--
-- When an approved proposal is being applied, the transaction-local setting
-- "app.proposal_id" is set, so these triggers can credit the proposal.
-- ============================================================================

create function private.current_proposal() returns uuid
language sql stable set search_path = '' as $$
  select nullif(current_setting('app.proposal_id', true), '')::uuid
$$;

-- ---------------------------------------------------------------- who did it ---
create function private.require_member(p_project uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v_id uuid := private.my_member_id(p_project);
begin
  if v_id is null then
    raise exception 'You are not a member of this project.' using errcode = '42501';
  end if;
  return v_id;
end $$;

create function private.stamp_author() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_member uuid := private.require_member(new.project_id);
begin
  case tg_table_name
    when 'sources' then new.contributor_id := v_member;
    when 'memory_entries' then new.created_by := v_member; new.updated_by := v_member;
    else new.created_by := v_member;
  end case;
  return new;
end $$;

create trigger stamp_author before insert on public.sources        for each row execute function private.stamp_author();
create trigger stamp_author before insert on public.folders        for each row execute function private.stamp_author();
create trigger stamp_author before insert on public.memory_entries for each row execute function private.stamp_author();
create trigger stamp_author before insert on public.tasks          for each row execute function private.stamp_author();
create trigger stamp_author before insert on public.source_links   for each row execute function private.stamp_author();

-- A new file row reserves space and fixes the storage path. The bytes follow.
create function private.stamp_file() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_limits  private.limits;
  v_project bigint;
  v_total   bigint;
begin
  new.uploaded_by := private.require_member(new.project_id);
  new.storage_path := new.project_id || '/' || new.id;
  -- One upload at a time per project while we add things up.
  perform pg_advisory_xact_lock(hashtextextended('storage:' || new.project_id, 0));
  select * into v_limits from private.limits;
  select coalesce(sum(size_bytes), 0) into v_project from public.files where project_id = new.project_id;
  select coalesce(sum(size_bytes), 0) into v_total from public.files;
  if v_project + new.size_bytes > v_limits.storage_per_project then
    raise exception 'This project has used its file storage (% MB). Ask the owner to delete files that are no longer needed.',
      v_limits.storage_per_project / 1048576 using errcode = 'PM507';
  end if;
  if v_total + new.size_bytes > v_limits.storage_total then
    raise exception 'This Project Memory server is out of file storage. Text can still be saved.' using errcode = 'PM507';
  end if;
  return new;
end $$;
create trigger stamp_file before insert on public.files for each row execute function private.stamp_file();

-- --------------------------------------------------------- versions on update ---
create function private.stamp_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.version := old.version + 1;
  new.updated_at := now();
  return new;
end $$;
create trigger stamp_update before update on public.projects       for each row when (old.* is distinct from new.*) execute function private.stamp_update();
create trigger stamp_update before update on public.phases         for each row when (old.* is distinct from new.*) execute function private.stamp_update();
create trigger stamp_update before update on public.milestones     for each row when (old.* is distinct from new.*) execute function private.stamp_update();
create trigger stamp_update before update on public.tasks          for each row when (old.* is distinct from new.*) execute function private.stamp_update();

create function private.stamp_memory_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.version := old.version + 1;
  new.updated_at := now();
  new.updated_by := private.require_member(new.project_id);
  return new;
end $$;
create trigger stamp_update before update on public.memory_entries for each row
  when (old.title is distinct from new.title or old.body is distinct from new.body
     or old.category is distinct from new.category or old.status is distinct from new.status
     or old.decided_on is distinct from new.decided_on)
  execute function private.stamp_memory_update();

-- "Completed" and its timestamp always agree.
create function private.stamp_completion() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = 'completed' then
    if tg_op = 'INSERT' or old.status <> 'completed' then new.completed_at := now(); end if;
    if tg_table_name = 'milestones' then new.progress := 100; end if;
  else
    new.completed_at := null;
  end if;
  return new;
end $$;
create trigger stamp_completion before insert or update on public.tasks      for each row execute function private.stamp_completion();
create trigger stamp_completion before insert or update on public.milestones for each row execute function private.stamp_completion();

-- A milestone cannot (indirectly) wait for itself.
create function private.check_dependency_cycle() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (
    with recursive chain (id) as (
      select new.depends_on_id
      union
      select d.depends_on_id from public.milestone_dependencies d join chain c on d.milestone_id = c.id
    )
    select 1 from chain where id = new.milestone_id
  ) then
    raise exception 'That dependency would make a milestone wait for itself.' using errcode = 'PM400';
  end if;
  return new;
end $$;
create trigger check_dependency_cycle before insert on public.milestone_dependencies
  for each row execute function private.check_dependency_cycle();

-- ------------------------------------------------------------ activity feed ---
create function private.log_activity(
  p_project uuid, p_kind text, p_summary text,
  p_entity_type text default null, p_entity_id uuid default null, p_details jsonb default '{}'
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- While a whole project is being deleted there is nothing left to log to.
  if not exists (select 1 from public.projects where id = p_project) then return; end if;
  insert into public.activity (project_id, actor_id, kind, summary, entity_type, entity_id, proposal_id, details)
  values (p_project, private.my_member_id(p_project), p_kind, left(p_summary, 400),
          p_entity_type, p_entity_id, private.current_proposal(), p_details);
end $$;

-- Which columns changed, as {"column": [old, new]}. Long text is only named.
create function private.changed_fields(p_old jsonb, p_new jsonb, p_columns text[]) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(c,
           case when c in ('body', 'description', 'overview') then 'true'::jsonb
                else jsonb_build_array(p_old -> c, p_new -> c) end), '{}')
  from unnest(p_columns) c
  where p_old -> c is distinct from p_new -> c
$$;

create function private.record_memory() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_changes jsonb;
begin
  if tg_op = 'UPDATE' and old.version = new.version then return null; end if;
  insert into public.memory_revisions (project_id, entry_id, version, category, title, body, status, changed_by, proposal_id)
  values (new.project_id, new.id, new.version, new.category, new.title, new.body, new.status, new.updated_by, private.current_proposal());

  if tg_op = 'INSERT' then
    perform private.log_activity(new.project_id, 'memory.created', new.title, 'memory', new.id, jsonb_build_object('category', new.category));
    if new.supersedes_id is not null then
      update public.memory_entries set status = 'superseded' where id = new.supersedes_id and project_id = new.project_id;
    end if;
  else
    v_changes := private.changed_fields(to_jsonb(old), to_jsonb(new), array['title', 'body', 'category', 'status', 'decided_on']);
    perform private.log_activity(new.project_id, 'memory.updated', new.title, 'memory', new.id,
      jsonb_build_object('category', new.category, 'changes', v_changes));
  end if;
  return null;
end $$;
create trigger record_memory after insert or update on public.memory_entries for each row execute function private.record_memory();

create function private.record_task() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_changes jsonb;
begin
  if tg_op = 'INSERT' then
    perform private.log_activity(new.project_id, 'task.created', new.title, 'task', new.id);
  elsif tg_op = 'DELETE' then
    perform private.log_activity(old.project_id, 'task.deleted', old.title, 'task', old.id);
  elsif new.status = 'completed' and old.status <> 'completed' then
    perform private.log_activity(new.project_id, 'task.completed', new.title, 'task', new.id);
  else
    v_changes := private.changed_fields(to_jsonb(old), to_jsonb(new),
      array['title', 'description', 'assignee_id', 'due_date', 'status', 'priority', 'milestone_id']);
    if v_changes <> '{}' then
      perform private.log_activity(new.project_id, 'task.updated', new.title, 'task', new.id, jsonb_build_object('changes', v_changes));
    end if;
  end if;
  return null;
end $$;
create trigger record_task after insert or update or delete on public.tasks for each row execute function private.record_task();

-- Phases and milestones. Reordering alone is not worth a feed entry.
create function private.record_roadmap() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_kind    text := case tg_table_name when 'phases' then 'phase' else 'milestone' end;
  v_changes jsonb;
begin
  if tg_op = 'INSERT' then
    perform private.log_activity(new.project_id, v_kind || '.created', new.title, v_kind, new.id);
  elsif tg_op = 'DELETE' then
    perform private.log_activity(old.project_id, v_kind || '.deleted', old.title, v_kind, old.id);
  elsif new.status = 'completed' and old.status <> 'completed' then
    perform private.log_activity(new.project_id, v_kind || '.completed', new.title, v_kind, new.id);
  else
    v_changes := private.changed_fields(to_jsonb(old), to_jsonb(new),
      array['title', 'description', 'start_date', 'end_date', 'target_date', 'status', 'progress', 'phase_id']);
    if v_changes <> '{}' then
      perform private.log_activity(new.project_id, v_kind || '.updated', new.title, v_kind, new.id, jsonb_build_object('changes', v_changes));
    end if;
  end if;
  return null;
end $$;
create trigger record_roadmap after insert or update or delete on public.phases     for each row execute function private.record_roadmap();
create trigger record_roadmap after insert or update or delete on public.milestones for each row execute function private.record_roadmap();

create function private.record_project() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_changes jsonb := private.changed_fields(to_jsonb(old), to_jsonb(new),
  array['name', 'description', 'category', 'overview', 'members_can_edit_roadmap', 'members_can_edit_memory']);
begin
  if v_changes <> '{}' then
    perform private.log_activity(new.id, 'project.updated', new.name, 'project', new.id, jsonb_build_object('changes', v_changes));
  end if;
  return null;
end $$;
create trigger record_project after update on public.projects for each row execute function private.record_project();

create function private.record_source() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform private.log_activity(new.project_id, 'source.added', new.title, 'source', new.id, jsonb_build_object('kind', new.kind));
  else
    perform private.log_activity(old.project_id, 'source.deleted', old.title, 'source', old.id);
  end if;
  return null;
end $$;
create trigger record_source after insert or delete on public.sources for each row execute function private.record_source();

create function private.record_file() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if old.uploaded_at is null and new.uploaded_at is not null then
      perform private.log_activity(new.project_id, 'file.uploaded', new.name, 'file', new.id, jsonb_build_object('source_id', new.source_id));
    end if;
  elsif old.uploaded_at is not null then
    perform private.log_activity(old.project_id, 'file.deleted', old.name, 'file', old.id);
  end if;
  return null;
end $$;
create trigger record_file after update or delete on public.files for each row execute function private.record_file();

-- -------------------------------------------------------------------- pulses ---
create function private.pulse(p_project uuid, p_topic text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.projects where id = p_project) then return; end if;
  insert into public.project_pulses (project_id, topic) values (p_project, p_topic);
  -- Pulses are only useful for seconds. Tidy up now and then.
  if random() < 0.02 then
    delete from public.project_pulses where id in (
      select id from public.project_pulses
      where project_id = p_project and created_at < now() - interval '1 hour'
      limit 500 for update skip locked);
  end if;
end $$;

-- One pulse per statement and project, however many rows it touched.
create function private.pulse_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_project uuid;
begin
  for v_project in select distinct project_id from changed loop
    perform private.pulse(v_project, tg_argv[0]);
  end loop;
  return null;
end $$;

create function private.pulse_project() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.pulse(new.id, 'project');
  return null;
end $$;
create trigger pulse_project after update on public.projects for each row execute function private.pulse_project();

do $$
declare r record;
begin
  for r in select * from (values
      ('project_members', 'members'), ('join_requests', 'members'), ('project_keys', 'members'),
      ('sources', 'sources'), ('files', 'files'), ('folders', 'files'),
      ('memory_entries', 'memory'), ('source_links', 'links'),
      ('phases', 'roadmap'), ('milestones', 'roadmap'),
      ('milestone_assignees', 'roadmap'), ('milestone_dependencies', 'roadmap'),
      ('tasks', 'tasks'), ('ai_sessions', 'ai'),
      ('proposals', 'proposals'), ('proposal_changes', 'proposals'), ('activity', 'activity')
    ) as v (tbl, topic)
  loop
    execute format('create trigger pulse_insert after insert on public.%I referencing new table as changed
                    for each statement execute function private.pulse_changed(%L)', r.tbl, r.topic);
    execute format('create trigger pulse_update after update on public.%I referencing new table as changed
                    for each statement execute function private.pulse_changed(%L)', r.tbl, r.topic);
    execute format('create trigger pulse_delete after delete on public.%I referencing old table as changed
                    for each statement execute function private.pulse_changed(%L)', r.tbl, r.topic);
  end loop;
end $$;

-- Let Supabase Realtime watch the pulse table (it applies the same RLS policy).
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  alter publication supabase_realtime add table public.project_pulses;
end $$;

-- Trigger functions run by themselves; nobody needs to call anything here directly.
revoke all on all functions in schema private from public;

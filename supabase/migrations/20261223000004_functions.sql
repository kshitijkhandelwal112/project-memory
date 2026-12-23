-- ============================================================================
-- 4. FUNCTIONS the browser may call (supabase.rpc('...')).
--
-- These are the actions too delicate for direct table writes. Each one runs with
-- elevated rights (SECURITY DEFINER), so each one starts by checking the caller.
--
-- Error codes starting with "PM" are ours; their messages are written for people:
--   PM400 invalid request   PM404 not found   PM409 conflict
--   PM429 limit reached     PM507 out of storage
-- ============================================================================

create function private.require_owner(p_project uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v_id uuid;
begin
  select id into v_id from public.project_members
  where project_id = p_project and user_id = (select auth.uid()) and status = 'active' and role = 'owner';
  if v_id is null then
    raise exception 'Only the project owner can do this.' using errcode = '42501';
  end if;
  return v_id;
end $$;

create function private.require_session() returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Your browser session is missing. Reload the page.' using errcode = '42501';
  end if;
  return (select auth.uid());
end $$;

-- Random text in an alphabet without look-alikes (no I, L, O, U). 5 bits per character.
-- gen_random_uuid() uses the operating system's secure generator. Bytes 6 and 8 of a
-- UUID contain fixed bits, so they are skipped.
create function private.random_code(p_length integer) returns text
language plpgsql volatile set search_path = '' as $$
declare
  c_alphabet constant text := '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  v_code  text := '';
  v_bytes bytea;
begin
  while length(v_code) < p_length loop
    v_bytes := uuid_send(gen_random_uuid());
    for i in 0..15 loop
      continue when i in (6, 8) or length(v_code) = p_length;
      v_code := v_code || substr(c_alphabet, (get_byte(v_bytes, i) & 31) + 1, 1);
    end loop;
  end loop;
  return v_code;
end $$;

-- PM-XXXX-XXXX-XXXX-XXXX: 80 random bits. Guessing one is not realistic.
create function private.new_project_key() returns text
language sql volatile set search_path = '' as $$
  select 'PM-' || regexp_replace(private.random_code(16), '(.{4})(?=.)', '\1-', 'g')
$$;

-- Accept keys however people paste them: lower case, spaces, missing dashes.
create function private.normalise_code(p_code text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(translate(upper(coalesce(p_code, '')), 'OIL', '011'), '[^0-9A-Z]', '', 'g')
$$;

-- ------------------------------------------------------------- project lifecycle ---
create function public.create_project(
  p_name text, p_display_name text, p_description text default '',
  p_category text default '', p_context text default ''
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user    uuid := private.require_session();
  v_project uuid;
  v_source  uuid;
  v_key     text := private.new_project_key();
begin
  if (select count(*) from public.project_members where user_id = v_user and role = 'owner' and status = 'active')
     >= (select projects_per_user from private.limits) then
    raise exception 'This browser already owns the maximum number of projects.' using errcode = 'PM429';
  end if;

  insert into public.projects (name, description, category)
  values (btrim(p_name), btrim(coalesce(p_description, '')), btrim(coalesce(p_category, '')))
  returning id into v_project;
  insert into public.project_members (project_id, user_id, display_name, role)
  values (v_project, v_user, btrim(p_display_name), 'owner');
  insert into public.project_keys (project_id, key) values (v_project, v_key);
  perform private.log_activity(v_project, 'project.created', btrim(p_name), 'project', v_project);

  -- The leader's description is the project's first source record.
  if length(btrim(coalesce(p_context, ''))) > 0 then
    insert into public.sources (project_id, contributor_id, kind, title, body)
    values (v_project, private.my_member_id(v_project), 'text', 'Initial project description', p_context)
    returning id into v_source;
  end if;
  return jsonb_build_object('project_id', v_project, 'key', v_key, 'source_id', v_source);
end $$;

create function public.delete_project(p_project uuid, p_confirm_name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_owner(p_project);
  if btrim(p_confirm_name) is distinct from (select btrim(name) from public.projects where id = p_project) then
    raise exception 'The name does not match, so nothing was deleted.' using errcode = 'PM400';
  end if;
  -- Files must go through the Storage API first, otherwise their bytes would be orphaned.
  if exists (select 1 from storage.objects where bucket_id = 'project-files' and name like p_project || '/%') then
    raise exception 'Some files are still stored. Delete them first, then delete the project.' using errcode = 'PM409';
  end if;
  delete from public.projects where id = p_project;
end $$;

-- -------------------------------------------------------------------- admission ---
create function public.request_to_join(p_key text, p_display_name text, p_message text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user    uuid := private.require_session();
  v_project uuid;
  v_name    text;
  v_request uuid;
begin
  select p.id, p.name into v_project, v_name
  from public.project_keys k join public.projects p on p.id = k.project_id
  where private.normalise_code(k.key) = private.normalise_code(p_key);
  if v_project is null then
    raise exception 'No project uses this key. Check it for typos, or ask the leader whether the key was replaced.' using errcode = 'PM404';
  end if;
  if private.my_member_id(v_project) is not null then
    return jsonb_build_object('status', 'member', 'project_id', v_project, 'project_name', v_name);
  end if;
  if (select count(*) from public.join_requests where user_id = v_user and status = 'pending') >= 10
     or (select count(*) from public.join_requests where project_id = v_project and status = 'pending') >= 100 then
    raise exception 'Too many requests are waiting. Try again after some have been answered.' using errcode = 'PM429';
  end if;

  insert into public.join_requests (project_id, user_id, display_name, message)
  values (v_project, v_user, btrim(p_display_name), btrim(coalesce(p_message, '')))
  on conflict (project_id, user_id) where status = 'pending'
    do update set display_name = excluded.display_name, message = excluded.message
  returning id into v_request;
  return jsonb_build_object('status', 'pending', 'request_id', v_request, 'project_name', v_name);
end $$;

-- What the requester may know while waiting: the project's name and the answer.
create function public.my_join_requests()
returns table (id uuid, project_id uuid, project_name text, display_name text, status text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.id, case when r.status = 'approved' then r.project_id end, p.name, r.display_name, r.status, r.created_at
  from public.join_requests r join public.projects p on p.id = r.project_id
  where r.user_id = (select auth.uid()) and r.created_at > now() - interval '30 days'
  order by r.created_at desc limit 20
$$;

create function public.cancel_join_request(p_request uuid) returns void
language sql security definer set search_path = '' as $$
  update public.join_requests set status = 'cancelled', decided_at = now()
  where id = p_request and user_id = (select auth.uid()) and status = 'pending'
$$;

create function public.decide_join_request(p_request uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_request public.join_requests;
  v_owner   uuid;
  v_member  uuid;
begin
  select * into v_request from public.join_requests where id = p_request for update;
  if v_request.id is null then
    raise exception 'That request no longer exists.' using errcode = 'PM404';
  end if;
  v_owner := private.require_owner(v_request.project_id);
  if v_request.status <> 'pending' then
    raise exception 'That request was already answered or withdrawn.' using errcode = 'PM409';
  end if;
  update public.join_requests set status = case when p_approve then 'approved' else 'rejected' end,
    decided_at = now(), decided_by = v_owner where id = p_request;
  if p_approve then
    insert into public.project_members (project_id, user_id, display_name)
    values (v_request.project_id, v_request.user_id, v_request.display_name)
    on conflict (project_id, user_id) do update  -- someone who was removed earlier comes back
      set status = 'active', removed_at = null, joined_at = now(), display_name = excluded.display_name
    returning id into v_member;
    perform private.log_activity(v_request.project_id, 'member.joined', v_request.display_name, 'member', v_member);
  end if;
end $$;

create function public.rotate_project_key(p_project uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_key text := private.new_project_key();
begin
  perform private.require_owner(p_project);
  update public.project_keys set key = v_key, rotated_at = now() where project_id = p_project;
  perform private.log_activity(p_project, 'key.rotated', 'Project key replaced');
  return v_key;
end $$;

-- ----------------------------------------------------------------------- members ---
create function public.remove_member(p_member uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_member public.project_members;
begin
  select * into v_member from public.project_members where id = p_member for update;
  perform private.require_owner(v_member.project_id);
  if v_member.role = 'owner' then
    raise exception 'The owner cannot be removed. Transfer ownership first.' using errcode = 'PM400';
  end if;
  if v_member.status = 'active' then
    perform private.log_activity(v_member.project_id, 'member.removed', v_member.display_name, 'member', v_member.id);
    update public.project_members set status = 'removed', removed_at = now() where id = p_member;
    delete from private.recovery_codes where member_id = p_member;
  end if;
end $$;

create function public.leave_project(p_project uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_member public.project_members;
begin
  select * into v_member from public.project_members where id = private.require_member(p_project) for update;
  if v_member.role = 'owner' then
    raise exception 'Transfer ownership before leaving, or delete the project.' using errcode = 'PM400';
  end if;
  perform private.log_activity(p_project, 'member.left', v_member.display_name, 'member', v_member.id);
  update public.project_members set status = 'removed', removed_at = now() where id = v_member.id;
  delete from private.recovery_codes where member_id = v_member.id;
end $$;

create function public.rename_me(p_project uuid, p_display_name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.project_members set display_name = btrim(p_display_name) where id = private.require_member(p_project);
end $$;

create function public.transfer_ownership(p_project uuid, p_member uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := private.require_owner(p_project);
  v_name  text;
begin
  select display_name into v_name from public.project_members
  where id = p_member and project_id = p_project and status = 'active' and role = 'member' for update;
  if v_name is null then
    raise exception 'Choose an active member of this project.' using errcode = 'PM400';
  end if;
  update public.project_members set role = 'member' where id = v_owner;
  update public.project_members set role = 'owner' where id = p_member;
  perform private.log_activity(p_project, 'owner.transferred', v_name, 'member', p_member);
end $$;

-- A membership lives in one browser. A device code lets its holder move it to another.
create function public.create_device_code(p_project uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_member uuid := private.require_member(p_project);
  v_code   text := private.random_code(24);
begin
  insert into private.recovery_codes (member_id, code_hash) values (v_member, sha256(convert_to(v_code, 'UTF8')))
  on conflict (member_id) do update set code_hash = excluded.code_hash, created_at = now();
  return 'MOVE-' || regexp_replace(v_code, '(.{4})(?=.)', '\1-', 'g');
end $$;

create function public.redeem_device_code(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_user   uuid := private.require_session();
  -- "MOVE" itself normalises to M0VE
  v_code   text := regexp_replace(private.normalise_code(p_code), '^M0VE', '');
  v_member public.project_members;
begin
  select m.* into v_member from private.recovery_codes c join public.project_members m on m.id = c.member_id
  where c.code_hash = sha256(convert_to(v_code, 'UTF8')) and m.status = 'active' for update;
  if v_member.id is null then
    raise exception 'This code is not valid. Each code works once, and making a new one cancels the old one.' using errcode = 'PM404';
  end if;
  if v_member.user_id <> v_user then
    if exists (select 1 from public.project_members where project_id = v_member.project_id and user_id = v_user) then
      raise exception 'This browser already has its own membership in that project.' using errcode = 'PM409';
    end if;
    update public.project_members set user_id = v_user where id = v_member.id;
  end if;
  delete from private.recovery_codes where member_id = v_member.id;
  perform private.log_activity(v_member.project_id, 'member.moved', v_member.display_name, 'member', v_member.id);
  return v_member.project_id;
end $$;

-- ------------------------------------------------------------------------- files ---
-- Called after the upload: checks that the bytes exist and records their real size.
create function public.finish_upload(p_file uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_file public.files;
  v_size bigint;
begin
  select * into v_file from public.files where id = p_file for update;
  if v_file.id is null or v_file.uploaded_by is distinct from private.my_member_id(v_file.project_id) then
    raise exception 'That upload was not started by you.' using errcode = '42501';
  end if;
  if v_file.uploaded_at is not null then return; end if;
  select coalesce((metadata ->> 'size')::bigint, v_file.size_bytes) into v_size
  from storage.objects where bucket_id = 'project-files' and name = v_file.storage_path;
  if not found then
    raise exception 'The file did not reach storage. Try uploading it again.' using errcode = 'PM409';
  end if;
  update public.files set uploaded_at = now(), size_bytes = v_size where id = p_file;
end $$;

-- ----------------------------------------------------------------------- roadmap ---
-- Runs with the CALLER's rights, so the normal roadmap policies apply.
create function public.reorder_roadmap(p_project uuid, p_phases uuid[] default '{}', p_milestones jsonb default '[]') returns void
language plpgsql security invoker set search_path = '' as $$
begin
  update public.phases p set position = o.n
  from unnest(p_phases) with ordinality as o (id, n)
  where p.id = o.id and p.project_id = p_project and p.position <> o.n;
  -- [{id, phase_id}] in the wanted order
  update public.milestones m set position = o.n, phase_id = nullif(o.item ->> 'phase_id', '')::uuid
  from jsonb_array_elements(p_milestones) with ordinality as o (item, n)
  where m.id = (o.item ->> 'id')::uuid and m.project_id = p_project
    and (m.position <> o.n or m.phase_id is distinct from nullif(o.item ->> 'phase_id', '')::uuid);
end $$;

-- ------------------------------------------------------------------------ search ---
-- Also caller's rights: search can only ever see what the caller can see.
create function public.search_project(p_project uuid, p_query text)
returns table (kind text, id uuid, title text, snippet text, category text, created_at timestamptz, rank real)
language sql stable security invoker set search_path = '' as $$
  with q as (
    select websearch_to_tsquery('pg_catalog.english', p_query) as ts,
           '%' || replace(replace(replace(p_query, '\', '\\'), '%', '\%'), '_', '\_') || '%' as pattern
  ), hits as (
    select 'memory' as kind, m.id, m.title, m.body as txt, m.category, m.created_at, ts_rank(m.search, q.ts) + 0.2 as rank
      from public.memory_entries m, q where m.project_id = p_project and (m.search @@ q.ts or m.title ilike q.pattern)
    union all
    select 'source', s.id, s.title, s.description || ' ' || s.body, s.kind, s.created_at, ts_rank(s.search, q.ts)
      from public.sources s, q where s.project_id = p_project and (s.search @@ q.ts or s.title ilike q.pattern)
    union all
    select 'file', f.source_id, f.name, f.extracted_text, f.category, f.created_at, ts_rank(f.search, q.ts)
      from public.files f, q where f.project_id = p_project and f.uploaded_at is not null and (f.search @@ q.ts or f.name ilike q.pattern)
    union all
    select 'task', t.id, t.title, t.description, t.status, t.created_at, 0.1
      from public.tasks t, q where t.project_id = p_project and (t.title ilike q.pattern or t.description ilike q.pattern)
    union all
    select 'milestone', m.id, m.title, m.description, m.status, m.created_at, 0.1
      from public.milestones m, q where m.project_id = p_project and (m.title ilike q.pattern or m.description ilike q.pattern)
  )
  select h.kind, h.id, h.title,
         ts_headline('pg_catalog.english', left(h.txt, 20000), q.ts, 'StartSel="", StopSel="", MaxWords=24, MinWords=10, MaxFragments=1'),
         h.category, h.created_at, h.rank::real
  from hits h, q where length(btrim(p_query)) >= 2
  order by h.rank desc, h.created_at desc limit 40
$$;

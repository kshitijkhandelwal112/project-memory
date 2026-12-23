-- ============================================================================
-- 5. PROPOSALS: the approval system, and the AI's only way in.
--
--   begin_ai_session     check membership and quota, record that AI is running
--   complete_ai_session  store the AI's answer as a PROPOSAL (never as memory)
--   fail_ai_session      record why it did not work
--   submit_proposal      the same thing, written by a person
--   decide_proposal      the owner approves / edits / rejects. The only place
--                        where a suggestion becomes part of the project.
-- ============================================================================

-- Copies suggested changes into proposal_changes, checking each one.
create function private.add_changes(p_proposal uuid, p_project uuid, p_changes jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_change  jsonb;
  v_n       integer := 0;
  v_kind    text;
  v_target  uuid;
  v_version integer;
  v_before  jsonb;
begin
  if jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes) > 80 then
    raise exception 'A proposal needs a list of at most 80 changes.' using errcode = 'PM400';
  end if;
  for v_change in select * from jsonb_array_elements(p_changes) loop
    v_n := v_n + 1;
    v_kind := v_change ->> 'kind';
    v_target := null; v_version := null; v_before := null;

    if v_kind like '%.update' then
      v_target := case when v_kind = 'project.update' then p_project else (v_change ->> 'target_id')::uuid end;
      -- "and project_id = p_project": a proposal can only point inside its own project.
      case v_kind
        when 'project.update' then
          select version, jsonb_build_object('name', name, 'description', description, 'overview', overview)
            into v_version, v_before from public.projects where id = v_target;
        when 'memory.update' then
          select version, jsonb_build_object('title', title, 'body', body, 'category', category, 'status', status)
            into v_version, v_before from public.memory_entries where id = v_target and project_id = p_project;
        when 'phase.update' then
          select version, jsonb_build_object('title', title, 'description', description, 'start_date', start_date, 'end_date', end_date, 'status', status)
            into v_version, v_before from public.phases where id = v_target and project_id = p_project;
        when 'milestone.update' then
          select version, jsonb_build_object('title', title, 'description', description, 'start_date', start_date, 'target_date', target_date, 'status', status, 'progress', progress)
            into v_version, v_before from public.milestones where id = v_target and project_id = p_project;
        when 'task.update' then
          select version, jsonb_build_object('title', title, 'description', description, 'assignee_id', assignee_id, 'due_date', due_date, 'status', status, 'priority', priority)
            into v_version, v_before from public.tasks where id = v_target and project_id = p_project;
      end case;
      if v_version is null then
        raise exception 'A change refers to something that does not exist in this project.' using errcode = 'PM400';
      end if;
    end if;

    insert into public.proposal_changes
      (proposal_id, project_id, position, kind, target_id, target_version, before, payload, reason, evidence, source_id)
    values (p_proposal, p_project, v_n, v_kind, v_target, v_version, v_before, v_change -> 'payload',
            left(coalesce(v_change ->> 'reason', ''), 1000), left(coalesce(v_change ->> 'evidence', ''), 1000),
            (v_change ->> 'source_id')::uuid);
  end loop;
  return v_n;
end $$;

-- ------------------------------------------------------------- AI session cycle ---
create function public.begin_ai_session(
  p_project uuid, p_kind text, p_instruction text, p_sources uuid[], p_model text, p_estimated_neurons numeric
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_member  uuid := private.require_member(p_project);
  v_limits  private.limits;
  v_today   date := (now() at time zone 'utc')::date;
  v_session uuid;
begin
  if p_kind = 'init' then perform private.require_owner(p_project); end if;
  select * into v_limits from private.limits;
  -- Serialise the check so parallel requests cannot slip past a limit together.
  perform pg_advisory_xact_lock(hashtextextended('ai-quota', 0));

  if (select count(*) from private.ai_usage where day = v_today and user_id = (select auth.uid())) >= v_limits.ai_requests_per_user then
    raise exception 'You have used your % AI requests for today. They reset at 00:00 UTC (05:30 IST).', v_limits.ai_requests_per_user using errcode = 'PM429';
  end if;
  if (select count(*) from private.ai_usage where day = v_today and project_id = p_project) >= v_limits.ai_requests_per_project then
    raise exception 'This project has used its % AI requests for today. They reset at 00:00 UTC (05:30 IST).', v_limits.ai_requests_per_project using errcode = 'PM429';
  end if;
  if (select coalesce(sum(neurons), 0) from private.ai_usage where day = v_today) + p_estimated_neurons > v_limits.ai_neurons_total then
    raise exception 'The free AI allowance shared by everyone on this server is used up for today. It resets at 00:00 UTC (05:30 IST). Everything else keeps working.' using errcode = 'PM429';
  end if;

  -- Sessions whose worker died would otherwise look busy forever.
  update public.ai_sessions set status = 'failed', error = 'Timed out', finished_at = now()
  where project_id = p_project and status = 'running' and created_at < now() - interval '5 minutes';

  insert into public.ai_sessions (project_id, requested_by, kind, instruction, model)
  values (p_project, v_member, p_kind, coalesce(p_instruction, ''), p_model) returning id into v_session;
  insert into public.ai_session_sources (session_id, source_id, project_id)
  select v_session, s, p_project from unnest(coalesce(p_sources, '{}')) s;
  insert into private.ai_usage (session_id, project_id, user_id, neurons)
  values (v_session, p_project, (select auth.uid()), greatest(p_estimated_neurons, 1));
  update public.sources set status = 'processing' where id = any (coalesce(p_sources, '{}')) and project_id = p_project;
  return v_session;
end $$;

-- Locks the caller's own running session, or refuses.
create function private.own_running_session(p_session uuid) returns public.ai_sessions
language plpgsql security definer set search_path = '' as $$
declare v_session public.ai_sessions;
begin
  select * into v_session from public.ai_sessions where id = p_session for update;
  if v_session.id is null or v_session.requested_by is distinct from private.my_member_id(v_session.project_id) then
    raise exception 'AI session not found.' using errcode = 'PM404';
  end if;
  if v_session.status <> 'running' then
    raise exception 'This AI session has already finished.' using errcode = 'PM409';
  end if;
  return v_session;
end $$;

create function private.close_session(p_session uuid, p_usage jsonb, p_error text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.ai_sessions set
    status = case when p_error is null then 'succeeded' else 'failed' end,
    error = left(p_error, 500), finished_at = now(),
    input_tokens = (p_usage ->> 'input_tokens')::integer,
    output_tokens = (p_usage ->> 'output_tokens')::integer,
    neurons = (p_usage ->> 'neurons')::numeric
  where id = p_session;
  update private.ai_usage set neurons = greatest((p_usage ->> 'neurons')::numeric, 0)
  where session_id = p_session and p_usage ->> 'neurons' is not null;
  update public.sources set status = case when p_error is null then 'processed' else 'failed' end
  where id in (select source_id from public.ai_session_sources where session_id = p_session);
end $$;

create function public.complete_ai_session(p_session uuid, p_result jsonb, p_usage jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_session  public.ai_sessions := private.own_running_session(p_session);
  v_proposal uuid;
begin
  insert into public.proposals (project_id, ai_session_id, origin, created_by, title, summary, points, uncertainties, questions)
  values (v_session.project_id, p_session, 'ai', v_session.requested_by,
          left(p_result ->> 'title', 200), left(coalesce(p_result ->> 'summary', ''), 2000),
          coalesce(p_result -> 'points', '[]'), coalesce(p_result -> 'uncertainties', '[]'), coalesce(p_result -> 'questions', '[]'))
  returning id into v_proposal;
  insert into public.proposal_sources (proposal_id, source_id, project_id)
  select v_proposal, source_id, project_id from public.ai_session_sources where session_id = p_session;
  if private.add_changes(v_proposal, v_session.project_id, coalesce(p_result -> 'changes', '[]')) = 0 then
    update public.proposals set status = 'noted' where id = v_proposal;
  end if;
  perform private.close_session(p_session, p_usage, null);
  perform private.log_activity(v_session.project_id, 'proposal.created', left(p_result ->> 'title', 200), 'proposal', v_proposal, '{"origin": "ai"}');
  return v_proposal;
end $$;

create function public.fail_ai_session(p_session uuid, p_error text, p_usage jsonb default '{}') returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.own_running_session(p_session);
  perform private.close_session(p_session, p_usage, coalesce(nullif(p_error, ''), 'Unknown error'));
end $$;

-- Reading one image: the text goes back to the browser, no proposal is made.
create function public.complete_vision_session(p_session uuid, p_usage jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_session public.ai_sessions := private.own_running_session(p_session);
begin
  if v_session.kind <> 'vision' then
    raise exception 'Not an image session.' using errcode = 'PM400';
  end if;
  perform private.close_session(p_session, p_usage, null);
end $$;

-- What is left of today's allowance, for the UI.
create function public.ai_allowance(p_project uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_limits private.limits;
  v_today  date := (now() at time zone 'utc')::date;
begin
  perform private.require_member(p_project);
  select * into v_limits from private.limits;
  return jsonb_build_object(
    'user_used', (select count(*) from private.ai_usage where day = v_today and user_id = (select auth.uid())),
    'user_limit', v_limits.ai_requests_per_user,
    'project_used', (select count(*) from private.ai_usage where day = v_today and project_id = p_project),
    'project_limit', v_limits.ai_requests_per_project,
    'server_percent', least(100, round(100 * (select coalesce(sum(neurons), 0) from private.ai_usage where day = v_today) / greatest(v_limits.ai_neurons_total, 1))));
end $$;

create function public.storage_usage(p_project uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_member(p_project);
  return jsonb_build_object(
    'used', (select coalesce(sum(size_bytes), 0) from public.files where project_id = p_project),
    'limit', (select storage_per_project from private.limits));
end $$;

-- ------------------------------------------------------------ people's proposals ---
create function public.submit_proposal(p_project uuid, p_title text, p_summary text, p_changes jsonb, p_sources uuid[] default '{}') returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_member   uuid := private.require_member(p_project);
  v_proposal uuid;
begin
  insert into public.proposals (project_id, origin, created_by, title, summary)
  values (p_project, 'member', v_member, btrim(p_title), coalesce(p_summary, '')) returning id into v_proposal;
  insert into public.proposal_sources (proposal_id, source_id, project_id)
  select v_proposal, s, p_project from unnest(coalesce(p_sources, '{}')) s;
  if private.add_changes(v_proposal, p_project, p_changes) = 0 then
    raise exception 'A proposal needs at least one change.' using errcode = 'PM400';
  end if;
  perform private.log_activity(p_project, 'proposal.created', btrim(p_title), 'proposal', v_proposal, '{"origin": "member"}');
  return v_proposal;
end $$;

-- ------------------------------------------------------------------- the decision ---
-- Within one proposal, a milestone may refer to a phase that does not exist yet as
-- {"phase_ref": "p1"}. This finds the real id once the phase has been approved.
create function private.resolve_ref(p_proposal uuid, p_kind text, p_ref text) returns uuid
language sql stable security definer set search_path = '' as $$
  select applied_entity_id from public.proposal_changes
  where proposal_id = p_proposal and kind = p_kind and payload ->> 'ref' = p_ref and status = 'approved'
  limit 1
$$;

create function private.apply_change(p_change public.proposal_changes) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  p         jsonb := p_change.payload;
  v_project uuid := p_change.project_id;
  v_id      uuid;
begin
  case p_change.kind
    when 'project.update' then
      update public.projects set
        name = coalesce(p ->> 'name', name),
        description = coalesce(p ->> 'description', description),
        overview = coalesce(p ->> 'overview', overview)
      where id = v_project returning id into v_id;

    when 'memory.create' then
      insert into public.memory_entries (project_id, category, title, body, decided_on, supersedes_id)
      values (v_project, p ->> 'category', btrim(p ->> 'title'), coalesce(p ->> 'body', ''),
              case when p ->> 'category' = 'decision' then coalesce(nullif(p ->> 'decided_on', '')::date, current_date) end,
              nullif(p ->> 'supersedes_id', '')::uuid)
      returning id into v_id;

    when 'memory.update' then
      update public.memory_entries set
        title = coalesce(p ->> 'title', title), body = coalesce(p ->> 'body', body),
        category = coalesce(p ->> 'category', category), status = coalesce(p ->> 'status', status)
      where id = p_change.target_id and project_id = v_project returning id into v_id;

    when 'phase.create' then
      insert into public.phases (project_id, title, description, position, start_date, end_date, status)
      values (v_project, btrim(p ->> 'title'), coalesce(p ->> 'description', ''),
              (select coalesce(max(position), 0) + 1 from public.phases where project_id = v_project),
              nullif(p ->> 'start_date', '')::date, nullif(p ->> 'end_date', '')::date, coalesce(p ->> 'status', 'upcoming'))
      returning id into v_id;

    when 'phase.update' then
      update public.phases set
        title = coalesce(p ->> 'title', title), description = coalesce(p ->> 'description', description),
        start_date = case when p ? 'start_date' then nullif(p ->> 'start_date', '')::date else start_date end,
        end_date = case when p ? 'end_date' then nullif(p ->> 'end_date', '')::date else end_date end,
        status = coalesce(p ->> 'status', status)
      where id = p_change.target_id and project_id = v_project returning id into v_id;

    when 'milestone.create' then
      insert into public.milestones (project_id, phase_id, title, description, position, start_date, target_date, status)
      values (v_project,
              coalesce(nullif(p ->> 'phase_id', '')::uuid, private.resolve_ref(p_change.proposal_id, 'phase.create', p ->> 'phase_ref')),
              btrim(p ->> 'title'), coalesce(p ->> 'description', ''),
              (select coalesce(max(position), 0) + 1 from public.milestones where project_id = v_project),
              nullif(p ->> 'start_date', '')::date, nullif(p ->> 'target_date', '')::date, coalesce(p ->> 'status', 'upcoming'))
      returning id into v_id;

    when 'milestone.update' then
      update public.milestones set
        title = coalesce(p ->> 'title', title), description = coalesce(p ->> 'description', description),
        start_date = case when p ? 'start_date' then nullif(p ->> 'start_date', '')::date else start_date end,
        target_date = case when p ? 'target_date' then nullif(p ->> 'target_date', '')::date else target_date end,
        status = coalesce(p ->> 'status', status), progress = coalesce((p ->> 'progress')::integer, progress)
      where id = p_change.target_id and project_id = v_project returning id into v_id;

    when 'task.create' then
      insert into public.tasks (project_id, milestone_id, title, description, assignee_id, due_date, status, priority)
      values (v_project,
              coalesce(nullif(p ->> 'milestone_id', '')::uuid, private.resolve_ref(p_change.proposal_id, 'milestone.create', p ->> 'milestone_ref')),
              btrim(p ->> 'title'), coalesce(p ->> 'description', ''), nullif(p ->> 'assignee_id', '')::uuid,
              nullif(p ->> 'due_date', '')::date, coalesce(p ->> 'status', 'not_started'), coalesce(p ->> 'priority', 'medium'))
      returning id into v_id;

    when 'task.update' then
      update public.tasks set
        title = coalesce(p ->> 'title', title), description = coalesce(p ->> 'description', description),
        assignee_id = case when p ? 'assignee_id' then nullif(p ->> 'assignee_id', '')::uuid else assignee_id end,
        due_date = case when p ? 'due_date' then nullif(p ->> 'due_date', '')::date else due_date end,
        status = coalesce(p ->> 'status', status), priority = coalesce(p ->> 'priority', priority)
      where id = p_change.target_id and project_id = v_project returning id into v_id;
  end case;

  if v_id is null then
    raise exception 'One of these changes refers to something that has since been deleted. Reject it and approve the rest.' using errcode = 'PM409';
  end if;

  -- Remember where it came from: the one source the change cites, or else all of them.
  if split_part(p_change.kind, '.', 1) in ('memory', 'task', 'milestone') then
    insert into public.source_links (project_id, source_id, memory_entry_id, task_id, milestone_id)
    select v_project, s.source_id,
           case when p_change.kind like 'memory.%' then v_id end,
           case when p_change.kind like 'task.%' then v_id end,
           case when p_change.kind like 'milestone.%' then v_id end
    from public.proposal_sources s
    where s.proposal_id = p_change.proposal_id and (p_change.source_id is null or s.source_id = p_change.source_id)
    on conflict do nothing;
  end if;
  return v_id;
end $$;

-- p_decisions: [{"change_id": "...", "decision": "approve" | "reject", "payload": {edited values, optional}}]
-- Changes that are not mentioned stay pending. Everything happens or nothing does.
-- Returns {"status": "..."} or {"conflicts": [change ids]} when a record was edited
-- after the suggestion was made and p_force is false.
create function public.decide_proposal(p_proposal uuid, p_decisions jsonb, p_force boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_proposal  public.proposals;
  v_owner     uuid;
  v_change    public.proposal_changes;
  v_conflicts jsonb;
  v_status    text;
  v_id        uuid;
begin
  select * into v_proposal from public.proposals where id = p_proposal for update;
  v_owner := private.require_owner(v_proposal.project_id);
  if v_proposal.status <> 'pending' then
    raise exception 'This proposal was already decided.' using errcode = 'PM409';
  end if;

  select jsonb_agg(c.id) into v_conflicts
  from public.proposal_changes c
  join jsonb_array_elements(p_decisions) d on (d ->> 'change_id')::uuid = c.id and d ->> 'decision' = 'approve'
  where c.proposal_id = p_proposal and c.status = 'pending' and c.target_id is not null
    and c.target_version is distinct from case c.kind
      when 'project.update'   then (select version from public.projects where id = c.target_id)
      when 'memory.update'    then (select version from public.memory_entries where id = c.target_id)
      when 'phase.update'     then (select version from public.phases where id = c.target_id)
      when 'milestone.update' then (select version from public.milestones where id = c.target_id)
      when 'task.update'      then (select version from public.tasks where id = c.target_id) end;
  if v_conflicts is not null and not p_force then
    return jsonb_build_object('conflicts', v_conflicts);
  end if;

  perform set_config('app.proposal_id', p_proposal::text, true);

  update public.proposal_changes c set status = 'rejected', decided_by = v_owner, decided_at = now()
  from jsonb_array_elements(p_decisions) d
  where (d ->> 'change_id')::uuid = c.id and d ->> 'decision' = 'reject' and c.proposal_id = p_proposal and c.status = 'pending';

  -- Phases before milestones before tasks, so references can be resolved.
  for v_change in
    select c.* from public.proposal_changes c
    join jsonb_array_elements(p_decisions) d on (d ->> 'change_id')::uuid = c.id and d ->> 'decision' = 'approve'
    where c.proposal_id = p_proposal and c.status = 'pending'
    order by case split_part(c.kind, '.', 1) when 'phase' then 1 when 'milestone' then 2 else 3 end, c.position
  loop
    select d -> 'payload' into v_change.original_payload
    from jsonb_array_elements(p_decisions) d where (d ->> 'change_id')::uuid = v_change.id limit 1;
    if jsonb_typeof(v_change.original_payload) = 'object' and v_change.original_payload <> v_change.payload then
      -- edited before approval: keep the suggestion, apply the edit
      update public.proposal_changes set original_payload = payload, payload = v_change.original_payload
      where id = v_change.id returning * into v_change;
    end if;
    v_id := private.apply_change(v_change);
    update public.proposal_changes set status = 'approved', applied_entity_id = v_id, decided_by = v_owner, decided_at = now()
    where id = v_change.id;
  end loop;

  select case when bool_or(status = 'pending') then 'pending'
              when bool_and(status = 'approved') then 'approved'
              when bool_and(status = 'rejected') then 'rejected'
              else 'partial' end
  into v_status from public.proposal_changes where proposal_id = p_proposal;
  update public.proposals set status = v_status,
    decided_at = case when v_status <> 'pending' then now() end,
    decided_by = case when v_status <> 'pending' then v_owner end
  where id = p_proposal;
  perform private.log_activity(v_proposal.project_id, 'proposal.decided', v_proposal.title, 'proposal', p_proposal,
    jsonb_build_object('status', v_status,
      'approved', (select count(*) from public.proposal_changes where proposal_id = p_proposal and status = 'approved'),
      'rejected', (select count(*) from public.proposal_changes where proposal_id = p_proposal and status = 'rejected')));
  perform set_config('app.proposal_id', '', true);
  return jsonb_build_object('status', v_status);
end $$;

-- ------------------------------------------------------- who may call what ---------
-- By default Postgres lets everyone execute new functions. Close that, then open the list.
revoke all on all functions in schema private from public;
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as signature from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname in (
      'create_project', 'delete_project', 'request_to_join', 'my_join_requests', 'cancel_join_request',
      'decide_join_request', 'rotate_project_key', 'remove_member', 'leave_project', 'rename_me',
      'transfer_ownership', 'create_device_code', 'redeem_device_code', 'finish_upload', 'reorder_roadmap',
      'search_project', 'begin_ai_session', 'complete_ai_session', 'fail_ai_session', 'complete_vision_session',
      'ai_allowance', 'storage_usage', 'submit_proposal', 'decide_proposal')
  loop
    execute format('revoke all on function %s from public, anon', f.signature);
    execute format('grant execute on function %s to authenticated', f.signature);
  end loop;
end $$;

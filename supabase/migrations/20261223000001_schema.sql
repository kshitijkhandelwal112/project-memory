-- ============================================================================
-- 1. SCHEMA: the tables, and nothing else.
--
-- Two ideas are used everywhere in this file:
--
--  * Every row carries a project_id. That is the "wall" between projects.
--
--  * Cross-references are COMPOSITE foreign keys, e.g.
--        foreign key (milestone_id, project_id) references milestones (id, project_id)
--    so a task in project A physically cannot point at a milestone in project B,
--    even if application code has a bug.
--
-- People are identified by their row in project_members ("member id"), not by
-- their auth user id, so history stays readable after someone is removed.
-- ============================================================================

-- Helper functions and internal tables live here. This schema is not exposed by the API.
create schema if not exists private;

-- ---------------------------------------------------------------- projects ---
create table public.projects (
  id                       uuid primary key default gen_random_uuid(),
  name                     text not null check (length(btrim(name)) between 1 and 120),
  description              text not null default '' check (length(description) <= 500),
  category                 text not null default '' check (length(category) <= 60),
  overview                 text not null default '' check (length(overview) <= 20000),
  -- What ordinary members may change directly. Otherwise they send a proposal.
  members_can_edit_roadmap boolean not null default true,
  members_can_edit_memory  boolean not null default false,
  version                  integer not null default 1,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);

create table public.project_members (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null references public.projects (id) on delete cascade,
  -- restrict: cleaning up old anonymous users must never take a project member with it
  user_id      uuid not null references auth.users (id) on delete restrict,
  display_name text not null check (length(btrim(display_name)) between 1 and 60),
  role         text not null default 'member' check (role in ('owner', 'member')),
  -- Removal is a status change, so old activity can still name the person.
  status       text not null default 'active' check (status in ('active', 'removed')),
  joined_at    timestamptz not null default now(),
  removed_at   timestamptz,
  unique (project_id, user_id),
  unique (id, project_id)
);
create unique index one_owner_per_project on public.project_members (project_id) where role = 'owner';
create index project_members_user_idx on public.project_members (user_id) where status = 'active';

-- One key per project. Separate table because only the owner may read it.
create table public.project_keys (
  project_id uuid primary key references public.projects (id) on delete cascade,
  key        text not null unique,
  rotated_at timestamptz not null default now()
);

create table public.join_requests (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null references public.projects (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  display_name text not null check (length(btrim(display_name)) between 1 and 60),
  message      text not null default '' check (length(message) <= 300),
  status       text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  created_at   timestamptz not null default now(),
  decided_at   timestamptz,
  decided_by   uuid,
  foreign key (decided_by, project_id) references public.project_members (id, project_id)
);
create unique index one_pending_request on public.join_requests (project_id, user_id) where status = 'pending';
create index join_requests_user_idx on public.join_requests (user_id);

-- ----------------------------------------------------- sources (the record) ---
-- Everything anybody submits becomes a source. The original text is never edited.
create table public.sources (
  id             uuid primary key default gen_random_uuid(),
  project_id     uuid not null references public.projects (id) on delete cascade,
  contributor_id uuid not null,
  kind           text not null check (kind in ('text', 'whatsapp', 'document', 'image', 'link', 'file')),
  title          text not null check (length(btrim(title)) between 1 and 200),
  description    text not null default '' check (length(description) <= 2000),
  body           text not null default '' check (length(body) <= 200000),
  url            text check (url is null or (length(url) <= 2000 and url ~* '^https?://')),
  section        text check (section is null or length(section) <= 40),
  status         text not null default 'stored' check (status in ('stored', 'processing', 'processed', 'failed')),
  created_at     timestamptz not null default now(),
  search         tsvector generated always as (
                   to_tsvector('pg_catalog.english', title || ' ' || description || ' ' || left(body, 200000))
                 ) stored,
  unique (id, project_id),
  foreign key (contributor_id, project_id) references public.project_members (id, project_id)
);
create index sources_project_idx on public.sources (project_id, created_at desc);
create index sources_search_idx on public.sources using gin (search);

create table public.folders (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  name       text not null check (length(btrim(name)) between 1 and 80),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  unique (id, project_id),
  unique (project_id, name),
  foreign key (created_by, project_id) references public.project_members (id, project_id)
);

create table public.files (
  id                uuid primary key default gen_random_uuid(),
  project_id        uuid not null references public.projects (id) on delete cascade,
  source_id         uuid not null,
  folder_id         uuid,
  uploaded_by       uuid not null,
  name              text not null check (length(btrim(name)) between 1 and 200),
  mime_type         text not null default 'application/octet-stream' check (length(mime_type) <= 150),
  size_bytes        bigint not null check (size_bytes >= 0),
  storage_path      text not null unique,
  category          text not null default 'other'
                    check (category in ('screenshot', 'document', 'image', 'data', 'code', 'archive', 'other')),
  description       text not null default '' check (length(description) <= 1000),
  extracted_text    text not null default '' check (length(extracted_text) <= 400000),
  extraction_method text not null default 'none' check (extraction_method in ('none', 'text', 'pdf', 'docx', 'ocr', 'vision')),
  extraction_status text not null default 'pending' check (extraction_status in ('pending', 'done', 'failed', 'unsupported')),
  created_at        timestamptz not null default now(),
  uploaded_at       timestamptz, -- null until the bytes have really arrived in storage
  search            tsvector generated always as (
                      to_tsvector('pg_catalog.english', name || ' ' || description || ' ' || left(extracted_text, 200000))
                    ) stored,
  unique (id, project_id),
  foreign key (source_id, project_id) references public.sources (id, project_id) on delete cascade,
  foreign key (folder_id, project_id) references public.folders (id, project_id) on delete set null (folder_id),
  foreign key (uploaded_by, project_id) references public.project_members (id, project_id)
);
create index files_project_idx on public.files (project_id, created_at desc);
create index files_source_idx on public.files (source_id);
create index files_search_idx on public.files using gin (search);

-- ------------------------------------------- memory (the organised knowledge) ---
create table public.memory_entries (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references public.projects (id) on delete cascade,
  category      text not null check (category in (
                  'objective', 'scope', 'decision', 'technical', 'idea', 'completed',
                  'blocker', 'resource', 'plan', 'question')),
  title         text not null check (length(btrim(title)) between 1 and 200),
  body          text not null default '' check (length(body) <= 20000),
  status        text not null default 'active' check (status in ('active', 'resolved', 'superseded', 'archived')),
  decided_on    date,
  supersedes_id uuid, -- "this decision replaces that one"
  created_by    uuid not null,
  updated_by    uuid not null,
  version       integer not null default 1,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  search        tsvector generated always as (
                  setweight(to_tsvector('pg_catalog.english', title), 'A') || to_tsvector('pg_catalog.english', body)
                ) stored,
  unique (id, project_id),
  foreign key (supersedes_id, project_id) references public.memory_entries (id, project_id) on delete set null (supersedes_id),
  foreign key (created_by, project_id) references public.project_members (id, project_id),
  foreign key (updated_by, project_id) references public.project_members (id, project_id)
);
create index memory_project_idx on public.memory_entries (project_id, category, status);
create index memory_search_idx on public.memory_entries using gin (search);

-- --------------------------------------------------------- roadmap and tasks ---
create table public.phases (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  title       text not null check (length(btrim(title)) between 1 and 160),
  description text not null default '' check (length(description) <= 4000),
  position    integer not null default 0,
  start_date  date,
  end_date    date,
  status      text not null default 'upcoming' check (status in ('upcoming', 'active', 'completed')),
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (start_date is null or end_date is null or start_date <= end_date),
  unique (id, project_id)
);
create index phases_project_idx on public.phases (project_id, position);

create table public.milestones (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null references public.projects (id) on delete cascade,
  phase_id     uuid,
  title        text not null check (length(btrim(title)) between 1 and 160),
  description  text not null default '' check (length(description) <= 4000),
  position     integer not null default 0,
  start_date   date,
  target_date  date,
  status       text not null default 'upcoming' check (status in ('upcoming', 'active', 'completed')),
  progress     integer not null default 0 check (progress between 0 and 100),
  completed_at timestamptz,
  version      integer not null default 1,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (start_date is null or target_date is null or start_date <= target_date),
  unique (id, project_id),
  foreign key (phase_id, project_id) references public.phases (id, project_id) on delete set null (phase_id)
);
create index milestones_project_idx on public.milestones (project_id, phase_id, position);

create table public.milestone_assignees (
  milestone_id uuid not null,
  member_id    uuid not null,
  project_id   uuid not null references public.projects (id) on delete cascade,
  primary key (milestone_id, member_id),
  foreign key (milestone_id, project_id) references public.milestones (id, project_id) on delete cascade,
  foreign key (member_id, project_id) references public.project_members (id, project_id)
);
create index milestone_assignees_project_idx on public.milestone_assignees (project_id);

create table public.milestone_dependencies (
  milestone_id  uuid not null,
  depends_on_id uuid not null,
  project_id    uuid not null references public.projects (id) on delete cascade,
  primary key (milestone_id, depends_on_id),
  check (milestone_id <> depends_on_id),
  foreign key (milestone_id, project_id) references public.milestones (id, project_id) on delete cascade,
  foreign key (depends_on_id, project_id) references public.milestones (id, project_id) on delete cascade
);
create index milestone_dependencies_project_idx on public.milestone_dependencies (project_id);

create table public.tasks (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null references public.projects (id) on delete cascade,
  milestone_id uuid,
  title        text not null check (length(btrim(title)) between 1 and 200),
  description  text not null default '' check (length(description) <= 8000),
  assignee_id  uuid,
  due_date     date,
  status       text not null default 'not_started' check (status in ('not_started', 'in_progress', 'completed', 'blocked')),
  priority     text not null default 'medium' check (priority in ('low', 'medium', 'high')),
  created_by   uuid not null,
  completed_at timestamptz,
  version      integer not null default 1,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (id, project_id),
  foreign key (milestone_id, project_id) references public.milestones (id, project_id) on delete set null (milestone_id),
  foreign key (assignee_id, project_id) references public.project_members (id, project_id),
  foreign key (created_by, project_id) references public.project_members (id, project_id)
);
create index tasks_project_idx on public.tasks (project_id, status, due_date);
create index tasks_milestone_idx on public.tasks (milestone_id);

-- ------------------------------------------------------ AI runs and proposals ---
create table public.ai_sessions (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references public.projects (id) on delete cascade,
  requested_by  uuid not null,
  kind          text not null check (kind in ('init', 'process', 'roadmap', 'vision')),
  instruction   text not null default '' check (length(instruction) <= 8000),
  status        text not null default 'running' check (status in ('running', 'succeeded', 'failed')),
  model         text not null default '',
  input_tokens  integer,
  output_tokens integer,
  neurons       numeric(10, 2),
  error         text,
  created_at    timestamptz not null default now(),
  finished_at   timestamptz,
  unique (id, project_id),
  foreign key (requested_by, project_id) references public.project_members (id, project_id)
);
create index ai_sessions_project_idx on public.ai_sessions (project_id, created_at desc);

create table public.ai_session_sources (
  session_id uuid not null,
  source_id  uuid not null,
  project_id uuid not null references public.projects (id) on delete cascade,
  primary key (session_id, source_id),
  foreign key (session_id, project_id) references public.ai_sessions (id, project_id) on delete cascade,
  foreign key (source_id, project_id) references public.sources (id, project_id) on delete cascade
);

-- A proposal is a bundle of suggested changes waiting for the owner.
create table public.proposals (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references public.projects (id) on delete cascade,
  ai_session_id uuid,
  origin        text not null check (origin in ('ai', 'member')),
  created_by    uuid not null,
  title         text not null check (length(btrim(title)) between 1 and 200),
  summary       text not null default '' check (length(summary) <= 2000),
  -- [{type, text, evidence, source_id}] what the discussion contained
  points        jsonb not null default '[]' check (jsonb_typeof(points) = 'array'),
  uncertainties jsonb not null default '[]' check (jsonb_typeof(uncertainties) = 'array'),
  questions     jsonb not null default '[]' check (jsonb_typeof(questions) = 'array'),
  -- 'noted' means the AI found nothing to change, so there is nothing to approve
  status        text not null default 'pending' check (status in ('pending', 'approved', 'partial', 'rejected', 'noted')),
  created_at    timestamptz not null default now(),
  decided_at    timestamptz,
  decided_by    uuid,
  unique (id, project_id),
  foreign key (ai_session_id, project_id) references public.ai_sessions (id, project_id) on delete set null (ai_session_id),
  foreign key (created_by, project_id) references public.project_members (id, project_id),
  foreign key (decided_by, project_id) references public.project_members (id, project_id)
);
create index proposals_project_idx on public.proposals (project_id, status, created_at desc);

create table public.proposal_sources (
  proposal_id uuid not null,
  source_id   uuid not null,
  project_id  uuid not null references public.projects (id) on delete cascade,
  primary key (proposal_id, source_id),
  foreign key (proposal_id, project_id) references public.proposals (id, project_id) on delete cascade,
  foreign key (source_id, project_id) references public.sources (id, project_id) on delete cascade
);

-- One row per suggested change. After a decision this is also the approval record:
-- who decided, when, whether it was edited first, and what was originally suggested.
create table public.proposal_changes (
  id                uuid primary key default gen_random_uuid(),
  proposal_id       uuid not null,
  project_id        uuid not null references public.projects (id) on delete cascade,
  position          integer not null,
  kind              text not null check (kind in (
                      'project.update', 'memory.create', 'memory.update',
                      'phase.create', 'phase.update', 'milestone.create', 'milestone.update',
                      'task.create', 'task.update')),
  target_id         uuid,     -- which record an ".update" would change
  target_version    integer,  -- its version when suggested, to detect later edits
  before            jsonb,    -- its content when suggested, so the UI can show a diff
  payload           jsonb not null check (jsonb_typeof(payload) = 'object'),
  original_payload  jsonb,    -- filled only when the owner edited before approving
  reason            text not null default '' check (length(reason) <= 1000),
  evidence          text not null default '' check (length(evidence) <= 1000),
  source_id         uuid,
  status            text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  applied_entity_id uuid,
  decided_by        uuid,
  decided_at        timestamptz,
  foreign key (proposal_id, project_id) references public.proposals (id, project_id) on delete cascade,
  foreign key (source_id, project_id) references public.sources (id, project_id) on delete set null (source_id),
  foreign key (decided_by, project_id) references public.project_members (id, project_id)
);
create index proposal_changes_proposal_idx on public.proposal_changes (proposal_id, position);
create index proposal_changes_project_idx on public.proposal_changes (project_id);

-- ----------------------------------------------------- "why does this exist?" ---
create table public.source_links (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid not null references public.projects (id) on delete cascade,
  source_id       uuid not null,
  memory_entry_id uuid,
  task_id         uuid,
  milestone_id    uuid,
  created_by      uuid not null,
  created_at      timestamptz not null default now(),
  check (num_nonnulls(memory_entry_id, task_id, milestone_id) = 1),
  unique nulls not distinct (source_id, memory_entry_id, task_id, milestone_id),
  foreign key (source_id, project_id) references public.sources (id, project_id) on delete cascade,
  foreign key (memory_entry_id, project_id) references public.memory_entries (id, project_id) on delete cascade,
  foreign key (task_id, project_id) references public.tasks (id, project_id) on delete cascade,
  foreign key (milestone_id, project_id) references public.milestones (id, project_id) on delete cascade,
  foreign key (created_by, project_id) references public.project_members (id, project_id)
);
create index source_links_project_idx on public.source_links (project_id);

-- Every version of every memory entry. Written by a trigger, never by the app.
create table public.memory_revisions (
  id          bigint generated always as identity primary key,
  project_id  uuid not null references public.projects (id) on delete cascade,
  entry_id    uuid not null,
  version     integer not null,
  category    text not null,
  title       text not null,
  body        text not null,
  status      text not null,
  changed_by  uuid not null,
  proposal_id uuid,
  created_at  timestamptz not null default now(),
  unique (entry_id, version),
  foreign key (entry_id, project_id) references public.memory_entries (id, project_id) on delete cascade,
  foreign key (proposal_id, project_id) references public.proposals (id, project_id) on delete set null (proposal_id),
  foreign key (changed_by, project_id) references public.project_members (id, project_id)
);
create index memory_revisions_project_idx on public.memory_revisions (project_id);

-- ------------------------------------------------------ activity and realtime ---
create table public.activity (
  id          bigint generated always as identity primary key,
  project_id  uuid not null references public.projects (id) on delete cascade,
  actor_id    uuid,
  kind        text not null,
  summary     text not null,
  entity_type text,
  entity_id   uuid,
  proposal_id uuid, -- set when the change came from an approved proposal
  details     jsonb not null default '{}',
  created_at  timestamptz not null default now(),
  foreign key (actor_id, project_id) references public.project_members (id, project_id),
  foreign key (proposal_id, project_id) references public.proposals (id, project_id) on delete set null (proposal_id)
);
create index activity_project_idx on public.activity (project_id, id desc);

-- "Something of kind <topic> changed in project X." Browsers subscribe to this one
-- small table and refetch the topic. No project content travels over realtime.
create table public.project_pulses (
  id         bigint generated always as identity primary key,
  project_id uuid not null references public.projects (id) on delete cascade,
  topic      text not null,
  created_at timestamptz not null default now()
);
create index project_pulses_project_idx on public.project_pulses (project_id, created_at);

-- ---------------------------------------------------------- internal tables ---
-- Limits for this deployment. One row. Change it with SQL when self-hosting.
create table private.limits (
  only_row                boolean primary key default true check (only_row),
  projects_per_user       integer not null default 10,
  storage_per_project     bigint  not null default 100 * 1024 * 1024,  -- 100 MB
  storage_total           bigint  not null default 900 * 1024 * 1024,  -- Supabase free plan: 1 GB
  ai_requests_per_user    integer not null default 20,   -- per UTC day
  ai_requests_per_project integer not null default 40,   -- per UTC day
  ai_neurons_total        integer not null default 9000  -- per UTC day; Workers AI free: 10,000
);
insert into private.limits default values;

-- AI usage ledger. No foreign keys on purpose: deleting a project must not refund usage.
create table private.ai_usage (
  session_id uuid primary key,
  day        date not null default (now() at time zone 'utc')::date,
  project_id uuid not null,
  user_id    uuid not null,
  neurons    numeric(10, 2) not null
);
create index ai_usage_day_idx on private.ai_usage (day);

-- One-time codes for moving a membership to another browser. Only a hash is stored.
create table private.recovery_codes (
  member_id  uuid primary key references public.project_members (id) on delete cascade,
  code_hash  bytea not null unique,
  created_at timestamptz not null default now()
);

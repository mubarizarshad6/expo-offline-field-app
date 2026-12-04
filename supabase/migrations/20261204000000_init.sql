-- Groundwork schema: multi-tenant field jobs with offline-safe writes.
--
-- Design rules
--  * Every table has Row Level Security. Technicians see only jobs assigned to
--    them; admins see their whole organisation; nobody sees another org.
--  * Technicians never UPDATE jobs directly. All field changes go through
--    apply_job_mutation(), which validates the transition, checks photos and
--    plan limits, and de-duplicates by the client's mutation id.
--  * JSON returned to the app is camelCase and matches src/domain/types.ts.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.orgs (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 120),
  created_at timestamptz not null default now()
);

create table public.org_members (
  org_id uuid not null references public.orgs (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('admin', 'technician')),
  display_name text not null default '',
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index org_members_user on public.org_members (user_id);

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs (id) on delete cascade,
  assignee_id uuid references auth.users (id) on delete set null,
  day date not null,
  position integer not null default 0,
  kind text not null check (kind in ('drop_off', 'install', 'repair')),
  status text not null default 'scheduled'
    check (status in ('scheduled', 'en_route', 'arrived', 'completed', 'failed', 'cancelled')),
  version integer not null default 1,
  reference text not null,
  customer_name text not null,
  customer_phone text not null default '',
  address_line text not null,
  city text not null default '',
  latitude double precision,
  longitude double precision,
  window_start time not null,
  window_end time not null,
  duration_minutes integer not null default 60 check (duration_minutes > 0),
  items text[] not null default '{}',
  office_notes text not null default '',
  failure_reason text check (failure_reason in
    ('customer_not_home', 'site_not_ready', 'access_issue', 'parts_missing', 'unsafe_conditions')),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index jobs_assignee_day on public.jobs (assignee_id, day, position);
create index jobs_org_day on public.jobs (org_id, day);

-- Append-only log of field changes. The primary key is the client-generated
-- mutation id, which makes replays after a lost response harmless.
create table public.job_events (
  id uuid primary key,
  job_id uuid not null references public.jobs (id) on delete cascade,
  org_id uuid not null references public.orgs (id) on delete cascade,
  actor_id uuid not null references auth.users (id),
  type text not null check (type in ('status', 'complete', 'fail')),
  to_status text not null,
  payload jsonb not null default '{}',
  occurred_at timestamptz not null,
  received_at timestamptz not null default now()
);
create index job_events_job on public.job_events (job_id, occurred_at);

create table public.job_photos (
  id uuid primary key,
  job_id uuid not null references public.jobs (id) on delete cascade,
  org_id uuid not null references public.orgs (id) on delete cascade,
  storage_path text not null unique,
  taken_at timestamptz not null,
  width integer,
  height integer,
  uploaded_by uuid not null references auth.users (id),
  created_at timestamptz not null default now()
);
create index job_photos_job on public.job_photos (job_id);

-- Required checklist answers per job kind. Mirrors src/domain/checklist.ts;
-- the database tests fail if the two drift apart.
create table public.checklist_questions (
  kind text not null,
  question_id text not null,
  primary key (kind, question_id)
);
insert into public.checklist_questions (kind, question_id) values
  ('drop_off', 'items_undamaged'), ('drop_off', 'site_left_clean'), ('drop_off', 'customer_walkthrough'),
  ('install', 'items_undamaged'), ('install', 'install_tested'), ('install', 'site_left_clean'), ('install', 'customer_walkthrough'),
  ('repair', 'fault_resolved'), ('repair', 'install_tested'), ('repair', 'site_left_clean'), ('repair', 'customer_walkthrough');

-- Written only by the RevenueCat webhook (service role).
create table public.entitlements (
  user_id uuid primary key references auth.users (id) on delete cascade,
  plan text not null default 'free' check (plan in ('free', 'pro')),
  expires_at timestamptz,
  source_event_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.job_reports (
  job_id uuid primary key references public.jobs (id) on delete cascade,
  org_id uuid not null references public.orgs (id) on delete cascade,
  report jsonb not null,
  model text not null,
  input_tokens integer,
  output_tokens integer,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now()
);

create table public.ai_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  count integer not null default 0,
  primary key (user_id, day)
);

create table public.app_settings (
  key text primary key,
  value text not null
);
insert into public.app_settings (key, value) values ('daily_report_limit', '25');

-- ---------------------------------------------------------------------------
-- Helpers (security definer so policies can call them without recursion)
-- ---------------------------------------------------------------------------

create function public.gw_is_member(p_org uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.org_members m where m.org_id = p_org and m.user_id = auth.uid())
$$;

create function public.gw_is_admin(p_org uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.org_members m where m.org_id = p_org and m.user_id = auth.uid() and m.role = 'admin')
$$;

create function public.gw_can_see_job(p_job uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.jobs j
    join public.org_members m on m.org_id = j.org_id and m.user_id = auth.uid()
    where j.id = p_job and (m.role = 'admin' or j.assignee_id = auth.uid())
  )
$$;

-- Same table as TRANSITIONS in src/domain/jobMachine.ts.
create function public.gw_can_transition(p_from text, p_to text) returns boolean
language sql immutable
as $$
  select (p_from, p_to) in (
    ('scheduled', 'en_route'), ('scheduled', 'arrived'), ('scheduled', 'failed'), ('scheduled', 'cancelled'),
    ('en_route', 'arrived'), ('en_route', 'failed'), ('en_route', 'cancelled'),
    ('arrived', 'completed'), ('arrived', 'failed'), ('arrived', 'cancelled')
  )
$$;

create function public.gw_is_pro(p_user uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.entitlements e
    where e.user_id = p_user and e.plan = 'pro' and (e.expires_at is null or e.expires_at > now())
  )
$$;

create function public.is_pro() returns boolean
language sql stable security definer set search_path = ''
as $$ select public.gw_is_pro(auth.uid()) $$;

create function public.gw_job_json(j public.jobs) returns jsonb
language sql stable
as $$
  select jsonb_build_object(
    'id', j.id, 'orgId', j.org_id, 'assigneeId', j.assignee_id, 'day', to_char(j.day, 'YYYY-MM-DD'),
    'position', j.position, 'kind', j.kind, 'status', j.status, 'version', j.version,
    'reference', j.reference, 'customerName', j.customer_name, 'customerPhone', j.customer_phone,
    'addressLine', j.address_line, 'city', j.city, 'latitude', j.latitude, 'longitude', j.longitude,
    'windowStart', to_char(j.window_start, 'HH24:MI'), 'windowEnd', to_char(j.window_end, 'HH24:MI'),
    'durationMinutes', j.duration_minutes, 'items', to_jsonb(j.items), 'officeNotes', j.office_notes,
    'failureReason', j.failure_reason, 'completedAt', j.completed_at, 'updatedAt', j.updated_at
  )
$$;

-- Storage paths are "<org_id>/<job_id>/<photo_id>.jpg".
create function public.gw_photo_path_allowed(p_name text) returns boolean
language plpgsql stable security definer set search_path = ''
as $$
declare
  parts text[] := string_to_array(p_name, '/');
  v_job public.jobs;
begin
  if array_length(parts, 1) <> 3 or parts[3] !~ '^[0-9a-f-]{36}\.jpg$' then
    return false;
  end if;
  select * into v_job from public.jobs where id::text = parts[2];
  if not found or v_job.org_id::text <> parts[1] then
    return false;
  end if;
  return public.gw_can_see_job(v_job.id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.orgs enable row level security;
alter table public.org_members enable row level security;
alter table public.jobs enable row level security;
alter table public.job_events enable row level security;
alter table public.job_photos enable row level security;
alter table public.checklist_questions enable row level security;
alter table public.entitlements enable row level security;
alter table public.job_reports enable row level security;
alter table public.ai_usage enable row level security;
alter table public.app_settings enable row level security;

create policy "members read their org" on public.orgs
  for select to authenticated using (public.gw_is_member(id));

create policy "members read their team" on public.org_members
  for select to authenticated using (public.gw_is_member(org_id));
create policy "admins manage their team" on public.org_members
  for all to authenticated using (public.gw_is_admin(org_id)) with check (public.gw_is_admin(org_id));

create policy "assigned technicians and admins read jobs" on public.jobs
  for select to authenticated
  using (public.gw_is_admin(org_id) or (assignee_id = auth.uid() and public.gw_is_member(org_id)));
create policy "admins create jobs" on public.jobs
  for insert to authenticated with check (public.gw_is_admin(org_id));
create policy "admins edit jobs" on public.jobs
  for update to authenticated using (public.gw_is_admin(org_id)) with check (public.gw_is_admin(org_id));
create policy "admins delete jobs" on public.jobs
  for delete to authenticated using (public.gw_is_admin(org_id));

create policy "read events of visible jobs" on public.job_events
  for select to authenticated using (public.gw_can_see_job(job_id));

create policy "read photos of visible jobs" on public.job_photos
  for select to authenticated using (public.gw_can_see_job(job_id));

create policy "anyone signed in reads the checklist" on public.checklist_questions
  for select to authenticated using (true);

create policy "users read their own plan" on public.entitlements
  for select to authenticated using (user_id = auth.uid());

create policy "read reports of visible jobs" on public.job_reports
  for select to authenticated using (public.gw_can_see_job(job_id));

-- ai_usage and app_settings: no client policies. Only the service role touches them.

-- Field changes go through apply_job_mutation, never a direct write.
revoke insert, update, delete on public.job_events, public.job_photos, public.entitlements,
  public.job_reports, public.ai_usage, public.app_settings, public.checklist_questions from anon, authenticated;
revoke all on public.orgs, public.org_members, public.jobs from anon;

-- ---------------------------------------------------------------------------
-- RPC: read the technician's day
-- ---------------------------------------------------------------------------

create function public.list_my_jobs(p_day date) returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select coalesce(jsonb_agg(public.gw_job_json(j) order by j.position), '[]'::jsonb)
  from public.jobs j
  where j.day = p_day and j.assignee_id = auth.uid()
$$;

-- ---------------------------------------------------------------------------
-- RPC: register an uploaded photo (idempotent on id)
-- ---------------------------------------------------------------------------

create function public.register_job_photo(
  p_id uuid, p_job_id uuid, p_taken_at timestamptz, p_width integer, p_height integer
) returns text
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_job public.jobs;
  v_path text;
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  select * into v_job from public.jobs where id = p_job_id;
  if not found or not public.gw_can_see_job(p_job_id) then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;

  v_path := v_job.org_id || '/' || v_job.id || '/' || p_id || '.jpg';
  if not exists (select 1 from storage.objects o where o.bucket_id = 'job-photos' and o.name = v_path) then
    raise exception 'Upload the file before registering it' using errcode = '22023';
  end if;

  insert into public.job_photos (id, job_id, org_id, storage_path, taken_at, width, height, uploaded_by)
  values (p_id, v_job.id, v_job.org_id, v_path, least(p_taken_at, now()), p_width, p_height, auth.uid())
  on conflict (id) do nothing;
  return v_path;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: apply one field change from the device's outbox
-- ---------------------------------------------------------------------------

create function public.apply_job_mutation(
  p_id uuid, p_job_id uuid, p_type text, p_payload jsonb, p_occurred_at timestamptz
) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_job public.jobs;
  v_existing public.job_events;
  v_to text;
  v_photo_ids uuid[];
  v_found integer;
  v_limit integer;
  v_missing integer;
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;

  -- Replay of a change we already have: answer with the current job.
  select * into v_existing from public.job_events where id = p_id;
  if found then
    if v_existing.job_id <> p_job_id or v_existing.actor_id <> v_uid then
      raise exception 'Mutation id reused for another job' using errcode = '22023';
    end if;
    select * into v_job from public.jobs where id = p_job_id;
    return jsonb_build_object('result', 'duplicate', 'job', public.gw_job_json(v_job));
  end if;

  select * into v_job from public.jobs where id = p_job_id for update;
  if not found or not public.gw_is_member(v_job.org_id) then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;

  if v_job.assignee_id is distinct from v_uid then
    return jsonb_build_object('result', 'conflict', 'reason', 'This job was reassigned by the office.', 'job', public.gw_job_json(v_job));
  end if;
  if v_job.status = 'cancelled' then
    return jsonb_build_object('result', 'conflict', 'reason', 'The office cancelled this job.', 'job', public.gw_job_json(v_job));
  end if;

  v_to := case p_type
    when 'status' then p_payload ->> 'to'
    when 'complete' then 'completed'
    when 'fail' then 'failed'
  end;
  if v_to is null or v_to not in ('en_route', 'arrived', 'completed', 'failed') then
    raise exception 'Unknown change' using errcode = '22023';
  end if;
  if not public.gw_can_transition(v_job.status, v_to) then
    raise exception 'Cannot move a % job to %', v_job.status, v_to using errcode = '22023';
  end if;

  if p_type in ('complete', 'fail') then
    select coalesce(array_agg(value::uuid), '{}') into v_photo_ids
    from jsonb_array_elements_text(coalesce(p_payload -> 'photoIds', '[]'::jsonb));

    select count(*) into v_found from public.job_photos where job_id = v_job.id and id = any (v_photo_ids);
    v_missing := cardinality(v_photo_ids) - v_found;
    if v_missing > 0 then
      raise exception '% photo(s) were not uploaded', v_missing using errcode = '22023';
    end if;

    v_limit := case when public.gw_is_pro(v_uid) then 20 else 4 end;
    if cardinality(v_photo_ids) > v_limit then
      raise exception 'Plan allows % photos per job', v_limit using errcode = '22023';
    end if;
  end if;

  if p_type = 'complete' then
    if cardinality(v_photo_ids) < 1 then
      raise exception 'A photo is required' using errcode = '22023';
    end if;
    if exists (
      select 1 from public.checklist_questions q
      where q.kind = v_job.kind
        and not exists (
          select 1 from jsonb_array_elements(coalesce(p_payload -> 'answers', '[]'::jsonb)) a
          where a ->> 'questionId' = q.question_id and jsonb_typeof(a -> 'answer') = 'boolean'
        )
    ) then
      raise exception 'Checklist is incomplete' using errcode = '22023';
    end if;
    if length(coalesce(p_payload ->> 'signedBy', '')) < 2 or length(coalesce(p_payload ->> 'signaturePath', '')) < 10 then
      raise exception 'A signature is required' using errcode = '22023';
    end if;
  end if;

  if p_type = 'fail' and (p_payload ->> 'reason') not in
     ('customer_not_home', 'site_not_ready', 'access_issue', 'parts_missing', 'unsafe_conditions') then
    raise exception 'Unknown failure reason' using errcode = '22023';
  end if;

  update public.jobs set
    status = v_to,
    version = version + 1,
    failure_reason = case when p_type = 'fail' then p_payload ->> 'reason' else failure_reason end,
    -- A device clock ahead of the server is clamped; offline timestamps are otherwise kept as-is.
    completed_at = case when p_type in ('complete', 'fail') then least(p_occurred_at, now()) else completed_at end,
    updated_at = now()
  where id = v_job.id
  returning * into v_job;

  insert into public.job_events (id, job_id, org_id, actor_id, type, to_status, payload, occurred_at)
  values (p_id, v_job.id, v_job.org_id, v_uid, p_type, v_to, p_payload, least(p_occurred_at, now()));

  return jsonb_build_object('result', 'applied', 'job', public.gw_job_json(v_job));
end;
$$;

-- ---------------------------------------------------------------------------
-- Service-role only: AI report quota (used by the job-report Edge Function)
-- ---------------------------------------------------------------------------

create function public.consume_report_quota(p_user uuid) returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_limit integer := coalesce((select value::integer from public.app_settings where key = 'daily_report_limit'), 25);
  v_count integer;
begin
  insert into public.ai_usage as u (user_id, day, count) values (p_user, current_date, 1)
  on conflict (user_id, day) do update set count = u.count + 1
  where u.count < v_limit
  returning u.count into v_count;
  return v_count is not null;
end;
$$;

create function public.refund_report_quota(p_user uuid) returns void
language sql volatile security definer set search_path = ''
as $$
  update public.ai_usage set count = greatest(count - 1, 0) where user_id = p_user and day = current_date
$$;

-- Store events can arrive late or twice. Only a newer event may change the plan.
create function public.apply_entitlement_event(
  p_user uuid, p_plan text, p_expires_at timestamptz, p_event_at timestamptz
) returns boolean
language sql volatile security definer set search_path = ''
as $$
  with upserted as (
    insert into public.entitlements as e (user_id, plan, expires_at, source_event_at, updated_at)
    values (p_user, p_plan, p_expires_at, p_event_at, now())
    on conflict (user_id) do update
      set plan = excluded.plan, expires_at = excluded.expires_at,
          source_event_at = excluded.source_event_at, updated_at = now()
      where e.source_event_at < excluded.source_event_at
    returning 1
  )
  select exists (select 1 from upserted)
$$;

revoke execute on function public.consume_report_quota(uuid), public.refund_report_quota(uuid),
  public.apply_entitlement_event(uuid, text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.consume_report_quota(uuid), public.refund_report_quota(uuid),
  public.apply_entitlement_event(uuid, text, timestamptz, timestamptz) to service_role;
revoke execute on function public.gw_is_pro(uuid) from public, anon, authenticated;
grant execute on function public.gw_is_pro(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Storage: private bucket, paths scoped to org and job
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public) values ('job-photos', 'job-photos', false)
on conflict (id) do nothing;

create policy "upload photos for visible jobs" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'job-photos' and public.gw_photo_path_allowed(name));

create policy "read photos for visible jobs" on storage.objects
  for select to authenticated
  using (bucket_id = 'job-photos' and public.gw_photo_path_allowed(name));

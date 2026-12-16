-- =============================================================================
-- 1020 Onboarding tracker (company console). Owner, 16 Dec 2026.
--
-- One onboarding per new institution: made when a quote is accepted (billing.customer, 1003), or started by hand for an
-- institution made another way. It carries:
--   the institution's own set-up checklist (1005, core.golive_checklist_for, every campus of a university), cached for 30 min;
--   onboarding tasks: data migration, training sessions, go-live day, the customer's sign-off (and any other), each with an
--   owner, a due date (training: a date and time and who attends), done by whom and when;
--   blockers (open / resolved), the onboarding owner (a person with the Onboarding role), the target go-live date, sign-off.
-- % done = (checklist steps done + tasks done) / (checklist steps + tasks).
-- Who: new permissions onboard.view (Owner, Admin, Onboarding, Customer success) and onboard.manage (Owner, Admin, Onboarding).
-- Customer success and Onboarding see the institutions assigned to them, the ones they own, and (Onboarding) the unclaimed ones.
-- Reached only by the console server (service role) through core.onboard_*; every change is in the console activity log.
-- Self-test: scripts/test-1020.sql. Idempotent.
-- =============================================================================
begin;

insert into console.role_perm (role, perm) values
  ('owner', 'onboard.view'), ('owner', 'onboard.manage'),
  ('admin', 'onboard.view'), ('admin', 'onboard.manage'),
  ('onboarding', 'onboard.view'), ('onboarding', 'onboard.manage'),
  ('csm', 'onboard.view')
on conflict do nothing;

create table if not exists console.onboarding (
  id              bigint generated always as identity primary key,
  customer_id     bigint unique references billing.customer(id) on delete set null,
  school_id       bigint references public.school(id) on delete set null,
  university_id   bigint references public.university(id) on delete set null,
  name            text not null check (char_length(btrim(name)) between 2 and 200),
  owner_member    bigint references console.member(id) on delete set null,
  status          text not null default 'active' check (status in ('active', 'paused', 'done')),
  target_golive   date,
  went_live_on    date,
  signed_off_on   date,
  signed_off_name text check (signed_off_name is null or char_length(signed_off_name) <= 200),
  signed_off_by   text,
  checklist       jsonb,
  checklist_at    timestamptz,
  started_by      text not null default 'system',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  done_at         timestamptz
);
create unique index if not exists onboarding_school on console.onboarding (school_id) where school_id is not null;
create unique index if not exists onboarding_uni on console.onboarding (university_id) where university_id is not null;

create table if not exists console.onboarding_task (
  id            bigint generated always as identity primary key,
  onboarding_id bigint not null references console.onboarding(id) on delete cascade,
  kind          text not null check (kind in ('data', 'training', 'golive', 'signoff', 'other')),
  title         text not null check (char_length(btrim(title)) between 2 and 200),
  owner_member  bigint references console.member(id) on delete set null,
  due_on        date,
  scheduled_at  timestamptz,                -- a training session's date and time
  audience      text check (audience is null or char_length(audience) <= 200),
  note          text check (note is null or char_length(note) <= 2000),
  sort          integer not null default 100,
  done_at       timestamptz,
  done_by       text,
  created_by    text not null default 'system',
  created_at    timestamptz not null default now()
);
create index if not exists onboarding_task_of on console.onboarding_task (onboarding_id, sort, id);

create table if not exists console.onboarding_blocker (
  id            bigint generated always as identity primary key,
  onboarding_id bigint not null references console.onboarding(id) on delete cascade,
  task_id       bigint references console.onboarding_task(id) on delete set null,
  body          text not null check (char_length(btrim(body)) between 3 and 1000),
  raised_by     text not null,
  raised_at     timestamptz not null default now(),
  resolved_at   timestamptz,
  resolved_by   text,
  resolution    text check (resolution is null or char_length(resolution) <= 1000)
);
create index if not exists onboarding_blocker_of on console.onboarding_blocker (onboarding_id) where resolved_at is null;

do $$ declare t text; begin
  foreach t in array array['onboarding', 'onboarding_task', 'onboarding_blocker'] loop
    execute format('alter table console.%I enable row level security', t);
    execute format('revoke all on console.%I from public, anon, authenticated', t);
    execute format('grant all on console.%I to service_role', t);
  end loop;
end $$;
grant usage, select on all sequences in schema console to service_role;

-- ------------------------------------------------------------ helpers
-- the usual tasks of a new institution
create or replace function console._onb_seed(p_id bigint) returns void
language sql security definer set search_path = '' as $$
  insert into console.onboarding_task (onboarding_id, kind, title, sort)
  select p_id, k, t, s from (values
    ('data', 'Data migration: students and parents', 10),
    ('data', 'Data migration: staff', 20),
    ('data', 'Data migration: fee structure and balances', 30),
    ('training', 'Training: main admin and office', 40),
    ('training', 'Training: teachers', 50),
    ('training', 'Orientation: students and parents', 60),
    ('golive', 'Go-live day', 70),
    ('signoff', 'Customer sign-off', 80)) v(k, t, s)
   where not exists (select 1 from console.onboarding_task x where x.onboarding_id = p_id)
$$;

-- the campuses of an onboarding (one school, or every campus of a university)
create or replace function console._onb_campuses(o console.onboarding) returns table (id bigint, name text)
language sql stable security definer set search_path = '' as $$
  select s.id, s.name from public.school s where s.id = o.school_id
  union all
  select s.id, s.name from public.school s where o.university_id is not null and s.university_id = o.university_id
  order by 2
$$;

-- the checklist across campuses: steps done / steps, per campus; cached on the row for 30 minutes
create or replace function console._onb_checklist(p_id bigint, p_force boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o console.onboarding; c record; g jsonb; v_done int := 0; v_total int := 0; v_list jsonb := '[]'::jsonb; d int; t int;
begin
  select * into o from console.onboarding where id = p_id;
  if o.id is null then return null; end if;
  if not p_force and o.checklist is not null and o.checklist_at > now() - interval '30 minutes' then return o.checklist; end if;
  for c in select * from console._onb_campuses(o) loop
    g := core.golive_checklist_for(c.id);
    if g is null then continue; end if;
    select count(*) filter (where (v->>'done')::boolean), count(*) into d, t
      from jsonb_each(g) e(k, v) where jsonb_typeof(v) = 'object' and v ? 'done';
    v_done := v_done + d; v_total := v_total + t;
    v_list := v_list || jsonb_build_object('id', c.id, 'name', c.name, 'done', d, 'total', t, 'steps', g);
  end loop;
  g := jsonb_build_object('done', v_done, 'total', v_total, 'campuses', v_list);
  update console.onboarding set checklist = g, checklist_at = now() where id = p_id;
  return g;
end $$;

-- may this console person see / change this onboarding?
create or replace function console._onb_sees(p_email text, o console.onboarding) returns boolean
language sql stable security definer set search_path = '' as $$
  select console._has(p_email, 'onboard.view') and (
       console._has(p_email, 'inst.all')
    or o.owner_member = (console._member(p_email)).id
    or (o.owner_member is null and console._has(p_email, 'onboard.manage'))
    or exists (select 1 from public.support_assignment a join console.member m on m.officer_id = a.officer_id
                where m.email = console._email(p_email) and m.status = 'active'
                  and ((o.school_id is not null and a.school_id = o.school_id)
                    or (o.university_id is not null and a.university_id = o.university_id)
                    or (o.school_id is not null and a.university_id = (select s.university_id from public.school s where s.id = o.school_id)))))
$$;
create or replace function console._onb_changes(p_email text, o console.onboarding) returns boolean
language sql stable security definer set search_path = '' as $$
  select console._has(p_email, 'onboard.manage') and console._onb_sees(p_email, o)
$$;

-- one row of the list
create or replace function console._onb_row(o console.onboarding) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', o.id, 'name', o.name, 'status', o.status, 'customer_id', o.customer_id, 'school_id', o.school_id, 'university_id', o.university_id,
    'live', o.went_live_on is not null, 'went_live_on', o.went_live_on, 'target_golive', o.target_golive, 'signed_off_on', o.signed_off_on,
    'owner', (select jsonb_build_object('id', m.id, 'name', m.full_name) from console.member m where m.id = o.owner_member),
    'tasks_done', t.done, 'tasks', t.total, 'tasks_overdue', t.overdue,
    'checklist_done', coalesce((o.checklist->>'done')::int, 0), 'checklist', coalesce((o.checklist->>'total')::int, 0),
    'blockers', (select count(*) from console.onboarding_blocker b where b.onboarding_id = o.id and b.resolved_at is null),
    'pct', case when t.total + coalesce((o.checklist->>'total')::int, 0) = 0 then 0
                else round(100.0 * (t.done + coalesce((o.checklist->>'done')::int, 0)) / (t.total + coalesce((o.checklist->>'total')::int, 0))) end,
    'next', (select jsonb_build_object('title', x.title, 'due_on', x.due_on, 'scheduled_at', x.scheduled_at) from console.onboarding_task x
              where x.onboarding_id = o.id and x.done_at is null order by coalesce(x.due_on, x.scheduled_at::date, 'infinity'::date), x.sort limit 1),
    'updated_at', o.updated_at)
    from (select count(*) filter (where x.done_at is not null) done, count(*) total,
                 count(*) filter (where x.done_at is null and coalesce(x.due_on, x.scheduled_at::date) < current_date) overdue
            from console.onboarding_task x where x.onboarding_id = o.id) t
$$;

-- ------------------------------------------------------------ made with the customer; went live with it
create or replace function console._onb_from_customer() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_owner bigint;
begin
  select id into v_id from console.onboarding where customer_id = new.id;
  if v_id is null then
    -- an institution already tracked by hand (made before its quote) takes the customer
    select id into v_id from console.onboarding
     where customer_id is null and ((new.school_id is not null and school_id = new.school_id) or (new.university_id is not null and university_id = new.university_id));
    if v_id is not null then update console.onboarding set customer_id = new.id where id = v_id; end if;
  end if;
  if v_id is null then
    insert into console.onboarding (customer_id, name, started_by) values (new.id, left(new.name, 200), 'quote accepted') returning id into v_id;
    perform console._onb_seed(v_id);
  end if;
  if new.live_at is not null and (tg_op = 'INSERT' or old.live_at is null) then
    -- the Onboarding person who started the account owns the onboarding, if no one does yet
    select m.id into v_owner from console.member m where m.email = console._email(new.live_by) and m.status = 'active'
       and exists (select 1 from console.member_role r where r.member_id = m.id and r.role = 'onboarding');
    update console.onboarding set school_id = coalesce(school_id, new.school_id), university_id = coalesce(university_id, new.university_id),
           went_live_on = coalesce(went_live_on, new.live_at::date), owner_member = coalesce(owner_member, v_owner), checklist_at = null, updated_at = now()
     where id = v_id;
    update console.onboarding_task set done_at = new.live_at, done_by = coalesce(new.live_by, 'system')
     where id = (select t.id from console.onboarding_task t where t.onboarding_id = v_id and t.kind = 'golive' and t.done_at is null order by t.sort, t.id limit 1);
  end if;
  return new;
end $$;
drop trigger if exists onboarding_from_customer on billing.customer;
create trigger onboarding_from_customer after insert or update of live_at on billing.customer
  for each row execute function console._onb_from_customer();

-- the customers already accepted or live
do $$ declare c billing.customer; v_id bigint; begin
  for c in select * from billing.customer where not exists (select 1 from console.onboarding o where o.customer_id = billing.customer.id) loop
    insert into console.onboarding (customer_id, school_id, university_id, name, went_live_on, started_by)
    values (c.id, c.school_id, c.university_id, left(c.name, 200), c.live_at::date, 'migration 1020')
    on conflict do nothing returning id into v_id;
    if v_id is not null then
      perform console._onb_seed(v_id);
      if c.live_at is not null then
        update console.onboarding_task set done_at = c.live_at, done_by = coalesce(c.live_by, 'system') where onboarding_id = v_id and kind = 'golive';
      end if;
    end if;
  end loop;
end $$;

-- ------------------------------------------------------------ the console's calls
create or replace function core.onboard_list(p_email text, p_status text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o console.onboarding; n int := 0;
begin
  if not console._has(p_email, 'onboard.view') then return jsonb_build_object('error', 'Not allowed.'); end if;
  -- refresh a few stale checklists per visit (each one is a handful of counts per campus)
  for o in select * from console.onboarding x where x.status <> 'done' and (x.school_id is not null or x.university_id is not null)
              and (x.checklist_at is null or x.checklist_at < now() - interval '30 minutes') order by x.checklist_at nulls first limit 8 loop
    if console._onb_sees(p_email, o) then perform console._onb_checklist(o.id, true); n := n + 1; end if;
  end loop;
  return jsonb_build_object('ok', true, 'can_manage', console._has(p_email, 'onboard.manage'),
    'rows', coalesce((select jsonb_agg(console._onb_row(x) order by (x.status = 'done'), x.target_golive nulls last, x.created_at desc)
                        from console.onboarding x
                       where console._onb_sees(p_email, x) and (p_status is null or p_status = '' or x.status = p_status)), '[]'::jsonb),
    -- institutions with no onboarding yet, that this person may start one for
    'untracked', case when console._has(p_email, 'onboard.manage') and console._has(p_email, 'inst.all') then coalesce((
        select jsonb_agg(jsonb_build_object('target', t.target, 'name', t.name) order by t.name) from (
          select 'u:' || u.id target, u.name from public.university u
           where u.status = 'active' and not exists (select 1 from console.onboarding o2 where o2.university_id = u.id)
          union all
          select 's:' || s.id, s.name from public.school s
           where s.status = 'active' and s.university_id is null and not exists (select 1 from console.onboarding o2 where o2.school_id = s.id)) t), '[]'::jsonb)
      else '[]'::jsonb end);
end $$;

create or replace function core.onboard_get(p_email text, p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o console.onboarding;
begin
  select * into o from console.onboarding where id = p_id;
  if o.id is null or not console._onb_sees(p_email, o) then return jsonb_build_object('error', 'Not found.'); end if;
  perform console._onb_checklist(o.id, false);
  select * into o from console.onboarding where id = p_id;
  return jsonb_build_object('ok', true, 'can_manage', console._onb_changes(p_email, o),
    'onboarding', console._onb_row(o) || jsonb_build_object('signed_off_name', o.signed_off_name, 'signed_off_by', o.signed_off_by,
        'started_by', o.started_by, 'created_at', o.created_at, 'checklist_detail', o.checklist, 'checklist_at', o.checklist_at,
        'institution', coalesce((select jsonb_build_object('kind', 'university', 'id', u.id, 'name', u.name, 'slug', u.slug) from public.university u where u.id = o.university_id),
                                (select jsonb_build_object('kind', 'school', 'id', s.id, 'name', s.name, 'slug', s.slug) from public.school s where s.id = o.school_id))),
    'tasks', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'kind', t.kind, 'title', t.title, 'due_on', t.due_on, 'scheduled_at', t.scheduled_at,
               'audience', t.audience, 'note', t.note, 'done_at', t.done_at, 'done_by', t.done_by,
               'owner', (select jsonb_build_object('id', m.id, 'name', m.full_name) from console.member m where m.id = t.owner_member),
               'overdue', t.done_at is null and coalesce(t.due_on, t.scheduled_at::date) < current_date) order by t.sort, t.id)
             from console.onboarding_task t where t.onboarding_id = o.id), '[]'::jsonb),
    'blockers', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'task_id', b.task_id, 'body', b.body, 'raised_by', b.raised_by, 'raised_at', b.raised_at,
               'resolved_at', b.resolved_at, 'resolved_by', b.resolved_by, 'resolution', b.resolution,
               'task', (select t.title from console.onboarding_task t where t.id = b.task_id)) order by (b.resolved_at is not null), b.raised_at desc)
             from console.onboarding_blocker b where b.onboarding_id = o.id), '[]'::jsonb),
    -- who can own it (Onboarding), and who can own a task (anyone active on the team)
    'owners', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.full_name) order by m.full_name) from console.member m
                         where m.status = 'active' and exists (select 1 from console.member_role r where r.member_id = m.id and r.role = 'onboarding')), '[]'::jsonb),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.full_name) order by m.full_name) from console.member m where m.status = 'active'), '[]'::jsonb));
end $$;

-- start tracking an institution made without a quote ('s:<school>' standalone, or 'u:<university>')
create or replace function core.onboard_start(p_email text, p_target text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_kind text := split_part(coalesce(p_target, ''), ':', 1); v_ref bigint; v_name text; v_id bigint;
begin
  if not (console._has(p_email, 'onboard.manage') and console._has(p_email, 'inst.all')) then return jsonb_build_object('error', 'Only an Owner or Admin starts tracking an institution.'); end if;
  if coalesce(p_target, '') !~ '^[su]:[0-9]{1,12}$' then return jsonb_build_object('error', 'Choose an institution.'); end if;
  v_ref := split_part(p_target, ':', 2)::bigint;
  if v_kind = 'u' then select name into v_name from public.university where id = v_ref;
  else select name into v_name from public.school where id = v_ref and university_id is null; end if;
  if v_name is null then return jsonb_build_object('error', 'Institution not found (a campus of a university is tracked with its university).'); end if;
  if exists (select 1 from console.onboarding where (v_kind = 'u' and university_id = v_ref) or (v_kind = 's' and school_id = v_ref)) then
    return jsonb_build_object('error', 'Already tracked.'); end if;
  insert into console.onboarding (school_id, university_id, name, started_by)
  values (case when v_kind = 's' then v_ref end, case when v_kind = 'u' then v_ref end, left(v_name, 200), console._email(p_email)) returning id into v_id;
  perform console._onb_seed(v_id);
  perform console._log(p_email, 'onboarding', 'started tracking', v_name, jsonb_build_object('target', p_target));
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- owner, target go-live date, status (active / paused / done)
create or replace function core.onboard_save(p_email text, p_id bigint, p_in jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o console.onboarding; v_owner bigint; v_status text := coalesce(nullif(p_in->>'status', ''), 'active'); v_target date; v_off bigint;
begin
  v_owner := nullif(p_in->>'owner', '')::bigint;
  v_target := nullif(p_in->>'target_golive', '')::date;
  select * into o from console.onboarding where id = p_id for update;
  if o.id is null or not console._onb_changes(p_email, o) then return jsonb_build_object('error', 'Not allowed.'); end if;
  if v_status not in ('active', 'paused', 'done') then return jsonb_build_object('error', 'Unknown status.'); end if;
  if v_owner is not null and not exists (select 1 from console.member m join console.member_role r on r.member_id = m.id
                                          where m.id = v_owner and m.status = 'active' and r.role = 'onboarding') then
    return jsonb_build_object('error', 'The owner must be an active member with the Onboarding role.'); end if;
  if v_status = 'done' and o.status <> 'done' and exists (select 1 from console.onboarding_task t where t.onboarding_id = o.id and t.done_at is null) then
    return jsonb_build_object('error', 'Finish or remove the open tasks first.'); end if;
  update console.onboarding set owner_member = v_owner, target_golive = v_target, status = v_status, updated_at = now(),
         done_at = case when v_status = 'done' then coalesce(done_at, now()) end
   where id = o.id;
  -- the owner gets the institution assigned, to open it in the console (as the go-live does)
  if v_owner is not null then
    select officer_id into v_off from console.member where id = v_owner;
    if v_off is not null and (o.school_id is not null or o.university_id is not null) then
      insert into public.support_assignment (officer_id, school_id, university_id)
      values (v_off, case when o.university_id is null then o.school_id end, o.university_id) on conflict do nothing;
    end if;
  end if;
  perform console._log(p_email, 'onboarding', 'changed onboarding', o.name,
    jsonb_build_object('owner', v_owner, 'target_golive', v_target, 'status', v_status));
  return jsonb_build_object('ok', true);
exception when invalid_datetime_format or invalid_text_representation then return jsonb_build_object('error', 'Check the date.');
end $$;

-- add (p_task null) or change a task
create or replace function core.onboard_task_save(p_email text, p_id bigint, p_task bigint, p_in jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o console.onboarding; v_kind text := coalesce(nullif(p_in->>'kind', ''), 'other'); v_title text := btrim(coalesce(p_in->>'title', ''));
        v_owner bigint; v_tid bigint;
begin
  v_owner := nullif(p_in->>'owner', '')::bigint;
  select * into o from console.onboarding where id = p_id;
  if o.id is null or not console._onb_changes(p_email, o) then return jsonb_build_object('error', 'Not allowed.'); end if;
  if v_kind not in ('data', 'training', 'golive', 'signoff', 'other') then return jsonb_build_object('error', 'Unknown kind of task.'); end if;
  if char_length(v_title) < 2 then return jsonb_build_object('error', 'Name the task.'); end if;
  if v_owner is not null and not exists (select 1 from console.member where id = v_owner and status = 'active') then return jsonb_build_object('error', 'Choose an active team member.'); end if;
  if p_task is null then
    insert into console.onboarding_task (onboarding_id, kind, title, owner_member, due_on, scheduled_at, audience, note, sort, created_by)
    values (o.id, v_kind, left(v_title, 200), v_owner, nullif(p_in->>'due_on', '')::date, nullif(p_in->>'scheduled_at', '')::timestamptz,
            left(nullif(btrim(p_in->>'audience'), ''), 200), left(nullif(btrim(p_in->>'note'), ''), 2000),
            coalesce((select max(sort) + 10 from console.onboarding_task where onboarding_id = o.id), 10), console._email(p_email))
    returning id into v_tid;
  else
    update console.onboarding_task set kind = v_kind, title = left(v_title, 200), owner_member = v_owner, due_on = nullif(p_in->>'due_on', '')::date,
           scheduled_at = nullif(p_in->>'scheduled_at', '')::timestamptz, audience = left(nullif(btrim(p_in->>'audience'), ''), 200),
           note = left(nullif(btrim(p_in->>'note'), ''), 2000)
     where id = p_task and onboarding_id = o.id returning id into v_tid;
    if v_tid is null then return jsonb_build_object('error', 'Task not found.'); end if;
  end if;
  update console.onboarding set updated_at = now() where id = o.id;
  perform console._log(p_email, 'onboarding', case when p_task is null then 'added task' else 'changed task' end, o.name || ': ' || v_title, p_in);
  return jsonb_build_object('ok', true, 'id', v_tid);
exception when invalid_datetime_format or invalid_text_representation or datetime_field_overflow then return jsonb_build_object('error', 'Check the date.');
end $$;

create or replace function core.onboard_task_done(p_email text, p_task bigint, p_done boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o console.onboarding; t console.onboarding_task;
begin
  select * into t from console.onboarding_task where id = p_task;
  select * into o from console.onboarding where id = t.onboarding_id;
  if t.id is null or not console._onb_changes(p_email, o) then return jsonb_build_object('error', 'Not allowed.'); end if;
  update console.onboarding_task set done_at = case when p_done then coalesce(done_at, now()) end, done_by = case when p_done then coalesce(done_by, console._email(p_email)) end
   where id = t.id;
  -- an institution tracked by hand goes live when its go-live day is ticked
  update console.onboarding set updated_at = now(),
         went_live_on = case when t.kind = 'golive' and p_done and (school_id is not null or university_id is not null) then coalesce(went_live_on, current_date) else went_live_on end
   where id = o.id;
  perform console._log(p_email, 'onboarding', case when p_done then 'task done' else 'task reopened' end, o.name || ': ' || t.title, null);
  return jsonb_build_object('ok', true);
end $$;

create or replace function core.onboard_task_remove(p_email text, p_task bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o console.onboarding; t console.onboarding_task;
begin
  select * into t from console.onboarding_task where id = p_task;
  select * into o from console.onboarding where id = t.onboarding_id;
  if t.id is null or not console._onb_changes(p_email, o) then return jsonb_build_object('error', 'Not allowed.'); end if;
  delete from console.onboarding_task where id = t.id;
  perform console._log(p_email, 'onboarding', 'removed task', o.name || ': ' || t.title, null);
  return jsonb_build_object('ok', true);
end $$;

create or replace function core.onboard_blocker_add(p_email text, p_id bigint, p_task bigint, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o console.onboarding;
begin
  select * into o from console.onboarding where id = p_id;
  -- Customer success may raise a blocker on what they can see; only Onboarding / Owner / Admin change the rest
  if o.id is null or not console._onb_sees(p_email, o) then return jsonb_build_object('error', 'Not allowed.'); end if;
  if char_length(btrim(coalesce(p_body, ''))) < 3 then return jsonb_build_object('error', 'Say what is blocking.'); end if;
  if p_task is not null and not exists (select 1 from console.onboarding_task where id = p_task and onboarding_id = o.id) then return jsonb_build_object('error', 'Task not found.'); end if;
  insert into console.onboarding_blocker (onboarding_id, task_id, body, raised_by) values (o.id, p_task, left(btrim(p_body), 1000), console._email(p_email));
  update console.onboarding set updated_at = now() where id = o.id;
  perform console._log(p_email, 'onboarding', 'raised blocker', o.name, jsonb_build_object('body', left(p_body, 300)));
  return jsonb_build_object('ok', true);
end $$;

create or replace function core.onboard_blocker_resolve(p_email text, p_blocker bigint, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o console.onboarding; b console.onboarding_blocker;
begin
  select * into b from console.onboarding_blocker where id = p_blocker;
  select * into o from console.onboarding where id = b.onboarding_id;
  if b.id is null or not console._onb_sees(p_email, o) then return jsonb_build_object('error', 'Not allowed.'); end if;
  if b.resolved_at is not null then return jsonb_build_object('error', 'Already resolved.'); end if;
  update console.onboarding_blocker set resolved_at = now(), resolved_by = console._email(p_email), resolution = left(nullif(btrim(p_note), ''), 1000) where id = b.id;
  perform console._log(p_email, 'onboarding', 'resolved blocker', o.name, jsonb_build_object('note', p_note));
  return jsonb_build_object('ok', true);
end $$;

-- the customer's sign-off: who signed, on what date; the sign-off task is done with it
create or replace function core.onboard_signoff(p_email text, p_id bigint, p_name text, p_on date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o console.onboarding;
begin
  select * into o from console.onboarding where id = p_id for update;
  if o.id is null or not console._onb_changes(p_email, o) then return jsonb_build_object('error', 'Not allowed.'); end if;
  if o.went_live_on is null then return jsonb_build_object('error', 'The institution is not live yet.'); end if;
  if char_length(btrim(coalesce(p_name, ''))) < 2 then return jsonb_build_object('error', 'Enter who signed off, with their designation.'); end if;
  if p_on is null or p_on > current_date then return jsonb_build_object('error', 'Enter the sign-off date (not in the future).'); end if;
  update console.onboarding set signed_off_on = p_on, signed_off_name = left(btrim(p_name), 200), signed_off_by = console._email(p_email), updated_at = now() where id = o.id;
  update console.onboarding_task set done_at = coalesce(done_at, now()), done_by = coalesce(done_by, console._email(p_email)) where onboarding_id = o.id and kind = 'signoff';
  perform console._log(p_email, 'onboarding', 'customer signed off', o.name, jsonb_build_object('name', p_name, 'on', p_on));
  return jsonb_build_object('ok', true);
end $$;

-- ------------------------------------------------------------ grants: the console server only
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where (n.nspname = 'console' and p.proname like '\_onb%') or (n.nspname = 'core' and p.proname like 'onboard\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

notify pgrst, 'reload schema';
commit;

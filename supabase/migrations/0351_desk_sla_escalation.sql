-- Eternity Desk, package C (0351): business hours, holidays, SLA policies and clocks, escalation, the sweeper, in-app notifications, CSAT.
-- Idempotent. Needs 0346 (roles, notify stub), 0347 (write guard) and 0349 (ticket core: ticket.team_id, ticket.confidential, ticket_type).
--
-- CLOCKS. Each ticket gets respond_due and resolve_due from the first matching active policy (by position). The clock counts
--   business minutes of the policy's business hours (none = round the clock). Waiting statuses named in the policy pause it:
--   paused_at is set, and on resume the business minutes spent paused are added to paused_minutes and the dues are recomputed from
--   the minutes still left. respond_by / resolve_by (the old columns) are kept equal to the dues so existing screens keep working.
--   Nothing matches -> the old per-priority hours in desk.settings apply, round the clock, no pause.
-- SWEEPER. desk.sweep() runs every 5 minutes (pg_cron; also callable through the secret-guarded /api/sweep route): stamps breaches,
--   fires escalation rules once per ticket and rule (desk.escalation_log), raises alerts, calls desk.statutory_sweep() (package D)
--   when it exists. Percent-elapsed escalation uses calendar time between creation and due. Organisations whose plan has ended
--   (read-only) are skipped.
begin;

-- ============================================================ 1. business hours and holidays
create table if not exists desk.business_hours (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 80),
  -- {"mon":[["09:00","17:00"]], "tue":[...], ...}; a missing or empty day is a day off
  weekly     jsonb not null default '{"mon":[["09:00","17:00"]],"tue":[["09:00","17:00"]],"wed":[["09:00","17:00"]],"thu":[["09:00","17:00"]],"fri":[["09:00","17:00"]],"sat":[["09:00","13:00"]]}'::jsonb,
  timezone   text not null default 'Asia/Kolkata',
  created_at timestamptz not null default now(),
  unique (org_id, name),
  unique (org_id, id)
);

create table if not exists desk.holiday (
  id                bigint generated always as identity primary key,
  org_id            uuid not null references core.organisation(id) on delete cascade,
  business_hours_id bigint,                 -- null = applies to every calendar of the organisation
  day               date not null,
  name              text not null check (char_length(btrim(name)) between 1 and 120),
  foreign key (org_id, business_hours_id) references desk.business_hours (org_id, id) on delete cascade
);
create unique index if not exists holiday_one on desk.holiday (org_id, coalesce(business_hours_id, 0), day);

-- ============================================================ 2. policies and escalation
create table if not exists desk.sla_policy (
  id                bigint generated always as identity primary key,
  org_id            uuid not null references core.organisation(id) on delete cascade,
  name              text not null check (char_length(btrim(name)) between 1 and 80),
  position          integer not null default 100,
  match_type_id     bigint,
  match_priority    text check (match_priority is null or match_priority in ('low', 'normal', 'high', 'urgent')),
  match_team_id     bigint,
  respond_minutes   integer not null check (respond_minutes between 1 and 129600),
  resolve_minutes   integer not null check (resolve_minutes between 1 and 259200),
  business_hours_id bigint,
  pause_on          text[] not null default array['waiting', 'waiting_on_requester', 'on_hold'],
  active            boolean not null default true,
  created_at        timestamptz not null default now(),
  unique (org_id, name),
  unique (org_id, id),
  check (resolve_minutes >= respond_minutes),
  foreign key (org_id, business_hours_id) references desk.business_hours (org_id, id) on delete set null (business_hours_id)
);
create index if not exists sla_policy_org on desk.sla_policy (org_id, position, id) where active;

create table if not exists desk.escalation_rule (
  id        bigint generated always as identity primary key,
  org_id    uuid not null references core.organisation(id) on delete cascade,
  policy_id bigint not null,
  level     integer not null default 1 check (level between 1 and 5),
  clock     text not null default 'resolve' check (clock in ('respond', 'resolve')),
  trigger   text not null check (trigger in ('pct_elapsed', 'breached')),
  pct       integer check (pct is null or pct between 1 and 200),
  to_kind   text not null check (to_kind in ('team_lead', 'team', 'user', 'role')),
  to_user   uuid references auth.users(id) on delete cascade,
  to_team   bigint,
  to_role   text check (to_role is null or to_role in ('desk_admin', 'team_lead', 'agent')),
  action    text not null default 'notify' check (action in ('notify', 'reassign', 'raise_priority')),
  active    boolean not null default true,
  foreign key (org_id, policy_id) references desk.sla_policy (org_id, id) on delete cascade,
  check (trigger <> 'pct_elapsed' or pct is not null),
  check ((to_kind = 'user') = (to_user is not null)),
  check ((to_kind = 'role') = (to_role is not null)),
  check (to_kind <> 'team' or to_team is not null)
);
create index if not exists escalation_rule_policy on desk.escalation_rule (policy_id) where active;

create table if not exists desk.escalation_log (
  ticket_id bigint not null,
  rule_id   bigint not null references desk.escalation_rule(id) on delete cascade,
  org_id    uuid not null references core.organisation(id) on delete cascade,
  fired_at  timestamptz not null default now(),
  primary key (ticket_id, rule_id),
  foreign key (org_id, ticket_id) references desk.ticket (org_id, id) on delete cascade
);

-- ============================================================ 3. notifications, csat, sweep log
create table if not exists desk.notification (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  ticket_id  bigint,
  kind       text not null check (char_length(kind) between 1 and 60),
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create index if not exists notification_user on desk.notification (user_id, created_at desc);
create index if not exists notification_unread on desk.notification (user_id) where read_at is null;

create table if not exists desk.csat (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  ticket_id  bigint not null,
  score      integer not null check (score between 1 and 5),
  comment    text check (comment is null or char_length(comment) <= 1000),
  created_at timestamptz not null default now(),
  unique (ticket_id),
  foreign key (org_id, ticket_id) references desk.ticket (org_id, id) on delete cascade
);
create index if not exists csat_org on desk.csat (org_id, created_at);

create table if not exists desk.sweep_run (
  id         bigint generated always as identity primary key,
  org_id     uuid references core.organisation(id) on delete cascade,   -- null = whole system run
  ran_at     timestamptz not null default now(),
  ms         integer not null default 0,
  breached   integer not null default 0,
  escalated  integer not null default 0,
  detail     jsonb
);
create index if not exists sweep_run_at on desk.sweep_run (ran_at desc);

-- ============================================================ 4. ticket columns
alter table desk.ticket add column if not exists respond_due           timestamptz;
alter table desk.ticket add column if not exists resolve_due           timestamptz;
alter table desk.ticket add column if not exists paused_at             timestamptz;
alter table desk.ticket add column if not exists paused_minutes        integer not null default 0;
alter table desk.ticket add column if not exists sla_policy_id         bigint;
alter table desk.ticket add column if not exists respond_breached_at   timestamptz;
alter table desk.ticket add column if not exists resolve_breached_at   timestamptz;
alter table desk.ticket add column if not exists respond_minutes_used  integer;
alter table desk.ticket add column if not exists resolve_minutes_used  integer;
alter table desk.ticket add column if not exists reopen_count          integer not null default 0;
create index if not exists ticket_sla_respond on desk.ticket (respond_due) where first_response_at is null and respond_breached_at is null and paused_at is null;
create index if not exists ticket_sla_resolve on desk.ticket (resolve_due) where resolved_at is null and resolve_breached_at is null and paused_at is null;

-- types decide whether ratings are collected for confidential cases
alter table desk.ticket_type add column if not exists csat_allowed boolean not null default false;

-- ============================================================ 5. business time arithmetic (set-based, no loops)
-- Working windows of one calendar from the day of p_from for p_days days (holidays removed).
create or replace function desk._windows(p_hours bigint, p_from timestamptz, p_days integer)
returns table (ws timestamptz, we timestamptz)
language sql stable security definer set search_path = '' as $$
  with bh as (select id, org_id, weekly, timezone from desk.business_hours where id = p_hours),
  days as (
    select d::date as d, bh.weekly, bh.timezone, bh.id, bh.org_id
    from bh, generate_series((p_from at time zone bh.timezone)::date, (p_from at time zone bh.timezone)::date + p_days, interval '1 day') d
  )
  select ((days.d + (iv ->> 0)::time) at time zone days.timezone) as ws,
         ((days.d + (iv ->> 1)::time) at time zone days.timezone) as we
  from days
  cross join lateral jsonb_array_elements(coalesce(days.weekly -> (array['sun','mon','tue','wed','thu','fri','sat'])[extract(dow from days.d)::int + 1], '[]'::jsonb)) iv
  where not exists (select 1 from desk.holiday h where h.org_id = days.org_id and h.day = days.d
                    and (h.business_hours_id is null or h.business_hours_id = days.id))
    and (iv ->> 1)::time > (iv ->> 0)::time
$$;

-- The moment p_minutes of working time after p_from. No calendar = round the clock.
create or replace function desk.add_business_minutes(p_from timestamptz, p_minutes integer, p_hours bigint)
returns timestamptz language plpgsql stable security definer set search_path = '' as $$
declare r timestamptz;
begin
  if p_from is null then return null; end if;
  if p_hours is null or coalesce(p_minutes, 0) <= 0 then return p_from + make_interval(mins => greatest(coalesce(p_minutes, 0), 0)); end if;
  select (l.s + make_interval(secs => ((p_minutes - (l.cum - l.len)) * 60)::float8)) into r
  from (select s, len, sum(len) over (order by s) as cum
        from (select greatest(ws, p_from) as s, extract(epoch from (we - greatest(ws, p_from))) / 60 as len
              from desk._windows(p_hours, p_from, 800) where we > p_from) w) l
  where l.cum >= p_minutes order by l.s limit 1;
  -- a calendar with no working time at all: fall back to round the clock
  return coalesce(r, p_from + make_interval(mins => p_minutes));
end $$;

-- Working minutes between two moments (round the clock when there is no calendar).
create or replace function desk.business_minutes_between(p_from timestamptz, p_to timestamptz, p_hours bigint)
returns integer language plpgsql stable security definer set search_path = '' as $$
declare r numeric;
begin
  if p_from is null or p_to is null or p_to <= p_from then return 0; end if;
  if p_hours is null then return floor(extract(epoch from (p_to - p_from)) / 60)::int; end if;
  select coalesce(sum(extract(epoch from (least(we, p_to) - greatest(ws, p_from))) / 60), 0) into r
  from desk._windows(p_hours, p_from, least(800, ceil(extract(epoch from (p_to - p_from)) / 86400)::int + 1))
  where we > p_from and ws < p_to;
  return floor(r)::int;
end $$;

-- ============================================================ 6. the clock trigger (named to run after the older ticket_rules trigger)
create or replace function desk._sla_match(p_org uuid, p_priority text, p_type bigint, p_team bigint)
returns desk.sla_policy language sql stable security definer set search_path = '' as $$
  select p from desk.sla_policy p
  where p.org_id = p_org and p.active
    and (p.match_priority is null or p.match_priority = p_priority)
    and (p.match_type_id is null or p.match_type_id = p_type)
    and (p.match_team_id is null or p.match_team_id = p_team)
  order by p.position, p.id limit 1
$$;

create or replace function desk.sla_clock() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  p desk.sla_policy; j jsonb; jo jsonb; v_team bigint; v_type bigint; v_oteam bigint; v_otype bigint;
  v_changed boolean; v_paused boolean; v_used integer; v_hrs bigint; v_resume boolean;
begin
  j := to_jsonb(new);
  v_team := nullif(j ->> 'team_id', '')::bigint;
  v_type := nullif(j ->> 'type_id', '')::bigint;

  if tg_op = 'INSERT' then
    p := desk._sla_match(new.org_id, new.priority, v_type, v_team);
    new.sla_policy_id := p.id;
    new.paused_at := null; new.paused_minutes := 0; new.reopen_count := 0;
    new.respond_breached_at := null; new.resolve_breached_at := null; new.respond_minutes_used := null; new.resolve_minutes_used := null;
    if p.id is not null then
      new.respond_due := desk.add_business_minutes(new.created_at, p.respond_minutes, p.business_hours_id);
      new.resolve_due := desk.add_business_minutes(new.created_at, p.resolve_minutes, p.business_hours_id);
      new.respond_by := new.respond_due; new.resolve_by := new.resolve_due;
    else
      new.respond_due := new.respond_by; new.resolve_due := new.resolve_by;
    end if;
    return new;
  end if;

  jo := to_jsonb(old);
  v_oteam := nullif(jo ->> 'team_id', '')::bigint;
  v_otype := nullif(jo ->> 'type_id', '')::bigint;
  v_changed := new.priority is distinct from old.priority or v_team is distinct from v_oteam or v_type is distinct from v_otype;

  -- the clock fields belong to this trigger and the sweeper; a signed-in user's direct edit of them is ignored
  if auth.uid() is not null then
    new.respond_due := old.respond_due; new.resolve_due := old.resolve_due; new.paused_at := old.paused_at; new.paused_minutes := old.paused_minutes;
    new.sla_policy_id := old.sla_policy_id; new.respond_breached_at := old.respond_breached_at; new.resolve_breached_at := old.resolve_breached_at;
    new.respond_minutes_used := old.respond_minutes_used; new.resolve_minutes_used := old.resolve_minutes_used; new.reopen_count := old.reopen_count;
  end if;

  if old.status in ('resolved', 'closed') and new.status not in ('resolved', 'closed') then new.reopen_count := old.reopen_count + 1; end if;

  if v_changed then
    p := desk._sla_match(new.org_id, new.priority, v_type, v_team);
    new.sla_policy_id := p.id;
  elsif new.sla_policy_id is not null then
    select * into p from desk.sla_policy where id = new.sla_policy_id;
  end if;
  v_hrs := p.business_hours_id;

  if p.id is null then
    -- no policy: the older per-priority hours (ticket_rules) stay in charge
    if v_changed or new.respond_due is null then new.respond_due := new.respond_by; new.resolve_due := new.resolve_by; end if;
    new.paused_at := null;
  else
    v_paused := new.status = any (p.pause_on) and new.status not in ('resolved', 'closed');
    v_resume := false;
    if v_paused and old.paused_at is null then
      new.paused_at := now();
    elsif not v_paused and old.paused_at is not null then
      new.paused_minutes := old.paused_minutes + desk.business_minutes_between(old.paused_at, now(), v_hrs);
      new.paused_at := null; v_resume := true;
    end if;
    -- recompute the dues from the working minutes still left
    if not v_paused and (v_changed or v_resume or (old.resolved_at is not null and new.resolved_at is null)) then
      v_used := greatest(0, desk.business_minutes_between(new.created_at, now(), v_hrs) - new.paused_minutes);
      if new.first_response_at is null then
        new.respond_due := desk.add_business_minutes(now(), greatest(0, p.respond_minutes - v_used), v_hrs);
        new.respond_by := new.respond_due;
        if new.respond_due > now() then new.respond_breached_at := null; end if;
      end if;
      if new.resolved_at is null then
        new.resolve_due := desk.add_business_minutes(now(), greatest(0, p.resolve_minutes - v_used), v_hrs);
        new.resolve_by := new.resolve_due;
        if new.resolve_due > now() then new.resolve_breached_at := null; end if;
      end if;
    end if;
  end if;

  -- working minutes taken, stamped once when the first reply or the resolution happens (reports read these)
  if new.first_response_at is not null and old.first_response_at is null then
    new.respond_minutes_used := greatest(0, desk.business_minutes_between(new.created_at, new.first_response_at, v_hrs) - new.paused_minutes);
  end if;
  if new.resolved_at is not null and old.resolved_at is null then
    new.resolve_minutes_used := greatest(0, desk.business_minutes_between(new.created_at, new.resolved_at, v_hrs) - new.paused_minutes);
  elsif new.resolved_at is null then
    new.resolve_minutes_used := null;
  end if;
  return new;
end $$;
drop trigger if exists zz_sla_clock on desk.ticket;
create trigger zz_sla_clock before insert or update on desk.ticket
  for each row execute function desk.sla_clock();

-- tickets that existed before: dues follow the old columns
update desk.ticket set respond_due = respond_by, resolve_due = resolve_by where respond_due is null and respond_by is not null;

-- ============================================================ 7. notifications
-- The in-app bell. Called from definer functions and triggers, never by users (0346 stub, filled here).
create or replace function desk.notify(p_org uuid, p_user uuid, p_ticket bigint, p_kind text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null or p_org is null then return; end if;
  -- the person must still belong to this organisation's desk
  if not exists (select 1 from desk.role_grant g where g.org_id = p_org and g.user_id = p_user)
     and not exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = p_user and m.status = 'active')
     and not exists (select 1 from desk.team t where t.org_id = p_org and t.user_id = p_user) then return; end if;
  -- the same alert for the same ticket is not repeated while the first is unread
  if exists (select 1 from desk.notification n where n.user_id = p_user and n.ticket_id is not distinct from p_ticket and n.kind = p_kind and n.read_at is null) then return; end if;
  insert into desk.notification (org_id, user_id, ticket_id, kind) values (p_org, p_user, p_ticket, left(p_kind, 60));
end $$;

-- People an escalation or alert reaches for one ticket: the team's lead, else the organisation's team leads, else its desk admins.
create or replace function desk._lead_users(p_org uuid, p_team bigint)
returns table (user_id uuid) language plpgsql stable security definer set search_path = '' as $$
begin
  if p_team is not null and to_regclass('desk.team_unit') is not null then
    return query execute 'select lead_user from desk.team_unit where org_id = $1 and id = $2 and lead_user is not null' using p_org, p_team;
    if found then return; end if;
  end if;
  return query select g.user_id from desk.role_grant g where g.org_id = p_org and g.role = 'team_lead';
  if found then return; end if;
  return query select g.user_id from desk.role_grant g where g.org_id = p_org and g.role = 'desk_admin';
end $$;

create or replace function desk.notification_read(p_ids bigint[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  update desk.notification set read_at = now() where user_id = auth.uid() and read_at is null and (p_ids is null or id = any (p_ids));
  get diagnostics n = row_count;
  return n;
end $$;

-- ============================================================ 8. csat
-- Confidential types do not collect ratings unless the type allows it (ticket_type.csat_allowed when that column exists).
create or replace function desk._csat_allowed(p_ticket bigint) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare t desk.ticket; v boolean := true; v_type bigint;
begin
  select * into t from desk.ticket where id = p_ticket;
  if not found then return false; end if;
  if coalesce((to_jsonb(t) ->> 'confidential')::boolean, false) then
    v := false;
    v_type := nullif(to_jsonb(t) ->> 'type_id', '')::bigint;
    if v_type is not null and to_regclass('desk.ticket_type') is not null
       and exists (select 1 from pg_attribute a where a.attrelid = 'desk.ticket_type'::regclass and a.attname = 'csat_allowed' and not a.attisdropped) then
      execute 'select coalesce(csat_allowed, false) from desk.ticket_type where id = $1' into v using v_type;
    end if;
  end if;
  return coalesce(v, false);
end $$;

-- Requester rating through the tracking page (server-only route, token-checked). One per ticket; resolved or closed tickets only.
create or replace function desk.csat_submit(p_token uuid, p_score integer, p_comment text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare t desk.ticket;
begin
  select * into t from desk.ticket where public_token = p_token;
  if not found then raise exception 'This link is not valid'; end if;
  if t.status not in ('resolved', 'closed') then raise exception 'You can rate a request once it is resolved'; end if;
  if p_score is null or p_score not between 1 and 5 then raise exception 'Choose 1 to 5'; end if;
  if desk._csat_allowed(t.id) is not true then raise exception 'Ratings are not collected for this request'; end if;
  insert into desk.csat (org_id, ticket_id, score, comment) values (t.org_id, t.id, p_score, nullif(btrim(left(p_comment, 1000)), ''))
  on conflict (ticket_id) do nothing;
  if not found then raise exception 'This request has already been rated'; end if;
end $$;

-- What the tracking page needs to show: may this request be rated, and has it been.
create or replace function desk.csat_state(p_token uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object(
           'eligible', t.status in ('resolved', 'closed') and desk._csat_allowed(t.id),
           'score', (select c.score from desk.csat c where c.ticket_id = t.id))
         from desk.ticket t where t.public_token = p_token), jsonb_build_object('eligible', false, 'score', null))
$$;

-- A low score (2 or less) alerts the team lead.
create or replace function desk.csat_alert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record; v_team bigint;
begin
  if new.score <= 2 then
    select nullif(to_jsonb(t) ->> 'team_id', '')::bigint into v_team from desk.ticket t where t.id = new.ticket_id;
    for r in select l.user_id from desk._lead_users(new.org_id, v_team) l loop
      perform desk.notify(new.org_id, r.user_id, new.ticket_id, 'low_csat');
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists csat_alert on desk.csat;
create trigger csat_alert after insert on desk.csat for each row execute function desk.csat_alert();

-- ============================================================ 9. the sweeper
create or replace function desk.sweep() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_start timestamptz := clock_timestamp(); n_resp integer := 0; n_res integer := 0; n_esc integer := 0; n_stat integer := 0;
  r record; u uuid; v_id bigint;
begin
  if not pg_try_advisory_xact_lock(hashtext('desk.sweep')) then return jsonb_build_object('skipped', true); end if;

  -- 1. breaches (first response, then resolution); paused tickets and read-only organisations are left alone
  for r in
    with b as (
      update desk.ticket set respond_breached_at = now()
       where id in (select id from desk.ticket where first_response_at is null and respond_breached_at is null and paused_at is null
                       and respond_due < now() and status not in ('resolved', 'closed') and desk.writable(org_id) order by respond_due limit 1000)
      returning id, org_id, assignee_id, team_id)
    select * from b loop
    n_resp := n_resp + 1;
    perform desk.notify(r.org_id, r.assignee_id, r.id, 'respond_breached');
    for u in select l.user_id from desk._lead_users(r.org_id, r.team_id) l loop perform desk.notify(r.org_id, u, r.id, 'respond_breached'); end loop;
  end loop;
  for r in
    with b as (
      update desk.ticket set resolve_breached_at = now()
       where id in (select id from desk.ticket where resolved_at is null and resolve_breached_at is null and paused_at is null
                       and resolve_due < now() and status not in ('resolved', 'closed') and desk.writable(org_id) order by resolve_due limit 1000)
      returning id, org_id, assignee_id, team_id)
    select * from b loop
    n_res := n_res + 1;
    perform desk.notify(r.org_id, r.assignee_id, r.id, 'resolve_breached');
    for u in select l.user_id from desk._lead_users(r.org_id, r.team_id) l loop perform desk.notify(r.org_id, u, r.id, 'resolve_breached'); end loop;
  end loop;

  -- 2. escalation rules, each fired once per ticket
  for r in
    select t.id as ticket_id, t.org_id, t.team_id, e.id as rule_id, e.to_kind, e.to_user, e.to_team, e.to_role, e.action
    from desk.escalation_rule e
    join desk.ticket t on t.sla_policy_id = e.policy_id and t.org_id = e.org_id
    where e.active and t.paused_at is null and t.status not in ('resolved', 'closed')
      and ((e.clock = 'respond' and t.first_response_at is null and t.respond_due is not null and
              case e.trigger when 'breached' then t.respond_breached_at is not null
                   else extract(epoch from (now() - t.created_at)) >= (e.pct / 100.0) * greatest(1, extract(epoch from (t.respond_due - t.created_at))) end)
        or (e.clock = 'resolve' and t.resolved_at is null and t.resolve_due is not null and
              case e.trigger when 'breached' then t.resolve_breached_at is not null
                   else extract(epoch from (now() - t.created_at)) >= (e.pct / 100.0) * greatest(1, extract(epoch from (t.resolve_due - t.created_at))) end))
      and not exists (select 1 from desk.escalation_log l where l.ticket_id = t.id and l.rule_id = e.id)
      and desk.writable(t.org_id)
    order by t.id limit 500
  loop
    insert into desk.escalation_log (ticket_id, rule_id, org_id) values (r.ticket_id, r.rule_id, r.org_id) on conflict do nothing;
    if not found then continue; end if;
    n_esc := n_esc + 1;
    if r.action = 'reassign' and r.to_kind = 'user' then
      update desk.ticket set assignee_id = r.to_user where id = r.ticket_id;
    elsif r.action = 'reassign' and r.to_kind = 'team_lead' then
      select l.user_id into u from desk._lead_users(r.org_id, r.team_id) l limit 1;
      if u is not null then update desk.ticket set assignee_id = u where id = r.ticket_id; end if;
    elsif r.action = 'reassign' and r.to_kind = 'team' then
      update desk.ticket set team_id = r.to_team, assignee_id = null where id = r.ticket_id;
    elsif r.action = 'raise_priority' then
      update desk.ticket set priority = case priority when 'low' then 'normal' when 'normal' then 'high' else 'urgent' end where id = r.ticket_id;
    end if;
    if r.to_kind = 'user' then
      perform desk.notify(r.org_id, r.to_user, r.ticket_id, 'escalated');
    elsif r.to_kind = 'team_lead' then
      for u in select l.user_id from desk._lead_users(r.org_id, r.team_id) l loop perform desk.notify(r.org_id, u, r.ticket_id, 'escalated'); end loop;
    elsif r.to_kind = 'role' then
      for u in select g.user_id from desk.role_grant g where g.org_id = r.org_id and g.role = r.to_role loop perform desk.notify(r.org_id, u, r.ticket_id, 'escalated'); end loop;
    elsif r.to_kind = 'team' and to_regclass('desk.team_member') is not null then
      for u in execute format('select user_id from desk.team_member where org_id = %L and team_id = %s', r.org_id, r.to_team) loop
        perform desk.notify(r.org_id, u, r.ticket_id, 'escalated');
      end loop;
    end if;
  end loop;

  -- 3. statutory stage deadlines (package D) use the same schedule
  if to_regprocedure('desk.statutory_sweep()') is not null then
    execute 'select desk.statutory_sweep()' into n_stat;
  end if;

  insert into desk.sweep_run (ms, breached, escalated, detail)
  values ((extract(epoch from (clock_timestamp() - v_start)) * 1000)::int, n_resp + n_res, n_esc,
          jsonb_build_object('respond', n_resp, 'resolve', n_res, 'statutory', coalesce(n_stat, 0)))
  returning id into v_id;
  return jsonb_build_object('run', v_id, 'respond_breached', n_resp, 'resolve_breached', n_res, 'escalated', n_esc, 'statutory', coalesce(n_stat, 0));
end $$;

-- Daily housekeeping: retention (package D), old sweep logs and read notifications.
create or replace function desk.nightly() returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from desk.sweep_run where ran_at < now() - interval '14 days';
  delete from desk.notification where read_at is not null and read_at < now() - interval '30 days';
  delete from desk.notification where created_at < now() - interval '90 days';
  if to_regprocedure('desk.retention_sweep()') is not null then perform desk.retention_sweep(); end if;
end $$;

do $c$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname in ('desk-sweep', 'desk-nightly');
    perform cron.schedule('desk-sweep', '*/5 * * * *', 'select desk.sweep();');
    perform cron.schedule('desk-nightly', '40 21 * * *', 'select desk.nightly();');
  end if;
exception when others then raise warning 'cron not set: %', sqlerrm;
end $c$;

-- ============================================================ 10. defaults an admin can load (never run by this migration)
-- Builds a working calendar and one policy per priority from the old desk.settings hours, so the older setting is not lost.
create or replace function desk.sla_install_defaults(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s desk.settings; v_hours bigint; pr text;
begin
  if not desk.has_role(p_org, 'desk_admin') then raise exception 'Only a desk admin can do this'; end if;
  if exists (select 1 from desk.sla_policy where org_id = p_org) then raise exception 'Policies already exist'; end if;
  select * into s from desk.settings where org_id = p_org;
  if not found then raise exception 'The help desk is not set up'; end if;
  insert into desk.business_hours (org_id, name) values (p_org, 'Office hours')
  on conflict (org_id, name) do update set name = excluded.name returning id into v_hours;
  foreach pr in array array['urgent', 'high', 'normal', 'low'] loop
    insert into desk.sla_policy (org_id, name, position, match_priority, respond_minutes, resolve_minutes, business_hours_id)
    values (p_org, initcap(pr) || ' priority', case pr when 'urgent' then 10 when 'high' then 20 when 'normal' then 30 else 40 end, pr,
            60 * case pr when 'urgent' then s.respond_urgent when 'high' then s.respond_high when 'normal' then s.respond_normal else s.respond_low end,
            60 * case pr when 'urgent' then s.resolve_urgent when 'high' then s.resolve_high when 'normal' then s.resolve_normal else s.resolve_low end,
            v_hours);
  end loop;
end $$;

-- ============================================================ 11. row security
alter table desk.business_hours   enable row level security;
alter table desk.holiday          enable row level security;
alter table desk.sla_policy       enable row level security;
alter table desk.escalation_rule  enable row level security;
alter table desk.escalation_log   enable row level security;
alter table desk.notification     enable row level security;
alter table desk.csat             enable row level security;
alter table desk.sweep_run        enable row level security;

do $$
declare t text;
begin
  foreach t in array array['business_hours', 'holiday', 'sla_policy', 'escalation_rule'] loop
    execute format('drop policy if exists %1$s_read on desk.%1$s', t);
    execute format('create policy %1$s_read on desk.%1$s for select to authenticated using (desk.has_role(org_id, ''agent''))', t);
    execute format('drop policy if exists %1$s_write on desk.%1$s', t);
    execute format('create policy %1$s_write on desk.%1$s for all to authenticated using (desk.has_role(org_id, ''desk_admin'')) with check (desk.has_role(org_id, ''desk_admin''))', t);
  end loop;
end $$;
drop policy if exists escalation_log_read on desk.escalation_log;
create policy escalation_log_read on desk.escalation_log for select to authenticated using (desk.has_role(org_id, 'team_lead'));
drop policy if exists notification_own on desk.notification;
create policy notification_own on desk.notification for select to authenticated using (user_id = auth.uid() and desk.has_role(org_id, 'viewer'));
-- ratings: read by people who can see the ticket (confidential tickets never leak through them)
drop policy if exists csat_read on desk.csat;
create policy csat_read on desk.csat for select to authenticated using (
  desk.has_role(org_id, 'agent')
  and exists (select 1 from desk.ticket t where t.id = csat.ticket_id and t.org_id = csat.org_id
              and desk.can_see_ticket(t.org_id, t.confidential, t.team_id, t.assignee_id, t.id)));
drop policy if exists sweep_run_read on desk.sweep_run;
create policy sweep_run_read on desk.sweep_run for select to authenticated using (desk.is_platform_owner());

-- ============================================================ 12. grants
revoke all on desk.business_hours, desk.holiday, desk.sla_policy, desk.escalation_rule, desk.escalation_log, desk.notification, desk.csat, desk.sweep_run from public, anon;
grant select on desk.business_hours, desk.holiday, desk.sla_policy, desk.escalation_rule, desk.escalation_log, desk.notification, desk.csat, desk.sweep_run to authenticated;
grant insert, update, delete on desk.business_hours, desk.holiday, desk.sla_policy, desk.escalation_rule to authenticated;
grant select, insert, update, delete on desk.business_hours, desk.holiday, desk.sla_policy, desk.escalation_rule, desk.escalation_log, desk.notification, desk.csat, desk.sweep_run to service_role;
grant usage, select on all sequences in schema desk to authenticated, service_role;

revoke execute on function desk._windows(bigint, timestamptz, integer), desk._sla_match(uuid, text, bigint, bigint), desk.sla_clock(), desk._lead_users(uuid, bigint),
  desk._csat_allowed(bigint), desk.csat_state(uuid), desk.csat_alert(), desk.sweep(), desk.nightly(), desk.csat_submit(uuid, integer, text), desk.add_business_minutes(timestamptz, integer, bigint),
  desk.business_minutes_between(timestamptz, timestamptz, bigint), desk.notification_read(bigint[]), desk.sla_install_defaults(uuid) from public, anon, authenticated;
grant execute on function desk.sweep(), desk.nightly(), desk.csat_submit(uuid, integer, text), desk.csat_state(uuid), desk._csat_allowed(bigint), desk._lead_users(uuid, bigint) to service_role;
grant execute on function desk.notification_read(bigint[]), desk.sla_install_defaults(uuid), desk.add_business_minutes(timestamptz, integer, bigint),
  desk.business_minutes_between(timestamptz, timestamptz, bigint) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;

-- Eternity Admissions, package F (1047): reports and channels. Counsellor targets and the leaderboard; funnel, cohort and source / campaign
-- (UTM) return-on-spend reports; lead scoring rules; follow-up automation (tasks, reminders, re-assignment, messages); templates and bulk
-- messages (email, SMS, WhatsApp) into an outbox; DPDP opt-out; call logging with duration and direction, and a telephony feed (IVR,
-- missed calls); lead feeds with field mapping and a review queue for aggregators, ad lead forms, landing pages and Meritto (what
-- CampusTwin's Meritto connection did, 0345); messages to applicants when their application moves; product links in the console.
-- Needs 1040-1046. Idempotent. Self-test: scripts/test-1047.sql.
-- SENDING: nothing is sent from here. Messages wait in adm.outbox: in the DEMO database they are marked "demo: not sent"; on live
-- "waiting for a sender" until the institution connects its own email / SMS / WhatsApp provider (owner decision, as every product).
begin;

-- ============================================================ 1. tables
alter table adm.lead add column if not exists opted_out_at timestamptz;
alter table adm.lead add column if not exists opted_out_by text check (opted_out_by is null or char_length(opted_out_by) <= 200);
alter table adm.activity add column if not exists duration_sec integer check (duration_sec is null or duration_sec between 0 and 86400);
alter table adm.activity add column if not exists direction text check (direction in ('out', 'in', 'missed'));
alter table adm.activity add column if not exists recording_url text check (recording_url is null or recording_url ~ '^https://[^\s]{3,600}$');
alter table adm.activity drop constraint if exists activity_kind_check;
alter table adm.activity add constraint activity_kind_check check (kind in ('call', 'whatsapp', 'sms', 'email', 'visit', 'note', 'stage', 'assign', 'merge', 'enquiry', 'system', 'task', 'message'));
alter table adm.settings add column if not exists auto_messages jsonb not null default '{"received":true,"offer":true,"waitlist":false,"accepted":true,"admitted":true,"reminder":true}'::jsonb;

create table if not exists adm.target (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  cycle_id   bigint not null references adm.cycle(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  month      date check (month is null or extract(day from month) = 1),      -- null: the whole cycle
  leads      integer check (leads is null or leads between 0 and 1000000),
  calls      integer check (calls is null or calls between 0 and 1000000),
  applications integer check (applications is null or applications between 0 and 1000000),
  admissions integer check (admissions is null or admissions between 0 and 1000000),
  unique nulls not distinct (cycle_id, user_id, month)
);
create index if not exists adm_target_org on adm.target (org_id, cycle_id);
create index if not exists adm_target_user on adm.target (user_id);

create table if not exists adm.score_rule (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  label      text not null check (char_length(btrim(label)) between 2 and 80),
  field      text not null check (field in ('source_kind', 'source', 'programme', 'city', 'state', 'last_exam_pct', 'has_entrance', 'temperature', 'has_email',
                                            'attempts', 'utm_source', 'utm_campaign', 'visited')),
  op         text not null check (op in ('is', 'is_not', 'at_least', 'at_most', 'yes')),
  value      text check (value is null or char_length(value) <= 120),
  points     integer not null check (points between -50 and 50),
  is_active  boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists adm_score_rule_org on adm.score_rule (org_id) where is_active;

create table if not exists adm.task (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  lead_id       bigint not null references adm.lead(id) on delete cascade,
  owner_id      uuid references auth.users(id) on delete set null,
  title         text not null check (char_length(btrim(title)) between 2 and 200),
  due_at        timestamptz not null,
  done_at       timestamptz,
  done_by       uuid,
  made_by_kind  text not null default 'person' check (made_by_kind in ('person', 'rule')),
  automation_id bigint,
  created_by    uuid,
  created_at    timestamptz not null default now()
);
create index if not exists adm_task_open on adm.task (org_id, owner_id, due_at) where done_at is null;
create index if not exists adm_task_lead on adm.task (lead_id);

create table if not exists adm.automation (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 2 and 80),
  trigger     text not null check (trigger in ('new_untouched', 'stage_idle', 'followup_overdue', 'applied_no_fee', 'docs_returned', 'offer_expiring')),
  stage       text check (stage in ('new', 'contacted', 'interested', 'visit_booked', 'visited', 'applied', 'offered')),
  after_hours integer not null check (after_hours between 1 and 2160),
  action      text not null check (action in ('task', 'message', 'reassign', 'cold')),
  template_id bigint,
  task_title  text check (task_title is null or char_length(task_title) <= 200),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);
create index if not exists adm_automation_org on adm.automation (org_id) where is_active;

create table if not exists adm.automation_fire (
  automation_id bigint not null references adm.automation(id) on delete cascade,
  lead_id       bigint not null references adm.lead(id) on delete cascade,
  fire_key      text not null,
  at            timestamptz not null default now(),
  primary key (automation_id, lead_id, fire_key)
);
create index if not exists adm_automation_fire_lead on adm.automation_fire (lead_id);

create table if not exists adm.template (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  channel     text not null check (channel in ('email', 'sms', 'whatsapp')),
  name        text not null check (char_length(btrim(name)) between 2 and 80),
  subject     text check (subject is null or char_length(subject) <= 200),
  body        text not null check (char_length(body) between 2 and 4000),
  dlt_id      text check (dlt_id is null or dlt_id ~ '^[0-9]{10,25}$'),          -- SMS in India: the DLT template id
  wa_name     text check (wa_name is null or wa_name ~ '^[a-z0-9_]{1,512}$'),     -- WhatsApp: the approved template name
  event       text check (event in ('received', 'offer', 'waitlist', 'accepted', 'admitted', 'reminder')),   -- sent by itself on this event
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (org_id, name)
);
create index if not exists adm_template_event on adm.template (org_id, event) where event is not null and is_active;

create table if not exists adm.outbox (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  lead_id        bigint references adm.lead(id) on delete set null,
  application_id bigint references adm.application(id) on delete set null,
  channel        text not null check (channel in ('email', 'sms', 'whatsapp')),
  to_addr        text not null check (char_length(to_addr) between 3 and 200),
  subject        text,
  body           text not null,
  template_id    bigint references adm.template(id) on delete set null,
  batch_id       uuid,
  why            text not null check (why in ('bulk', 'one', 'automation', 'event')),
  status         text not null check (status in ('demo_not_sent', 'waiting_sender', 'sent', 'failed', 'cancelled')),
  error          text,
  by_id          uuid,
  created_at     timestamptz not null default now(),
  sent_at        timestamptz
);
create index if not exists adm_outbox_org on adm.outbox (org_id, created_at desc);
create index if not exists adm_outbox_lead on adm.outbox (lead_id);
create index if not exists adm_outbox_app on adm.outbox (application_id);
create index if not exists adm_outbox_batch on adm.outbox (batch_id) where batch_id is not null;
create index if not exists adm_outbox_template on adm.outbox (template_id);

create table if not exists adm.feed (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references core.organisation(id) on delete cascade,
  name            text not null check (char_length(btrim(name)) between 2 and 80),
  kind            text not null check (kind in ('meritto', 'shiksha', 'collegedunia', 'collegedekho', 'careers360', 'google_ads', 'meta_ads', 'landing', 'telephony', 'other')),
  source_id       bigint references adm.source(id) on delete set null,
  intake_key      text not null default encode(extensions.gen_random_bytes(18), 'hex') unique,
  header_name     text check (header_name is null or header_name ~ '^[A-Za-z0-9-]{1,60}$'),
  header_hash     text,
  mapping         jsonb not null default '{}'::jsonb check (jsonb_typeof(mapping) = 'object' and pg_column_size(mapping) <= 8000),
  confirm_field   text check (confirm_field is null or char_length(confirm_field) <= 200),
  confirm_values  text[] not null default '{}',
  auto_accept     boolean not null default true,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  unique (org_id, name)
);

create table if not exists adm.feed_intake (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  feed_id       bigint not null references adm.feed(id) on delete cascade,
  external_id   text not null check (char_length(external_id) between 1 and 200),
  mapped        jsonb not null,
  payload       jsonb,                 -- the raw push (masked), removed after 30 days
  problems      text[] not null default '{}',
  status        text not null default 'new' check (status in ('new', 'accepted', 'merged', 'rejected')),
  lead_id       bigint references adm.lead(id) on delete set null,
  duplicate_of  bigint references adm.lead(id) on delete set null,
  decided_by    uuid,
  decided_at    timestamptz,
  reason        text check (reason is null or char_length(reason) <= 300),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (feed_id, external_id)
);
create index if not exists adm_feed_intake_queue on adm.feed_intake (org_id, status, created_at desc);
create index if not exists adm_feed_intake_lead on adm.feed_intake (lead_id);
create index if not exists adm_feed_intake_dup on adm.feed_intake (duplicate_of);

create table if not exists adm.feed_log (
  id       bigint generated always as identity primary key,
  org_id   uuid not null references core.organisation(id) on delete cascade,
  feed_id  bigint references adm.feed(id) on delete cascade,
  at       timestamptz not null default now(),
  outcome  text not null check (outcome in ('imported', 'queued', 'updated', 'ignored', 'rejected', 'error')),
  detail   jsonb
);
create index if not exists adm_feed_log_feed on adm.feed_log (feed_id, at desc);
create index if not exists adm_feed_log_org on adm.feed_log (org_id, at desc);

select adm.audit_attach('adm.target'), adm.attach_write_guard('adm.target');
select adm.audit_attach('adm.score_rule'), adm.attach_write_guard('adm.score_rule');
select adm.audit_attach('adm.task'), adm.attach_write_guard('adm.task');
select adm.audit_attach('adm.automation'), adm.attach_write_guard('adm.automation');
select adm.audit_attach('adm.template'), adm.attach_write_guard('adm.template');
select adm.audit_attach('adm.feed'), adm.attach_write_guard('adm.feed');
select adm.attach_write_guard('adm.outbox'), adm.attach_write_guard('adm.feed_intake');
drop trigger if exists audit_change on adm.outbox;
drop trigger if exists audit_change on adm.feed_intake;
drop trigger if exists audit_change on adm.feed_log;
drop trigger if exists write_guard on adm.feed_log;
drop trigger if exists audit_change on adm.automation_fire;

-- ============================================================ 2. lead scoring rules (the stage-based score of 1041 plus the head's rules)
create or replace function adm._rule_points(l adm.lead) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(r.points), 0)::int from adm.score_rule r
   where r.org_id = l.org_id and r.is_active and case r.field
     when 'source_kind' then ((select s.kind from adm.source s where s.id = l.source_id) is not distinct from r.value) = (r.op = 'is')
     when 'source' then (l.source_id::text = r.value) = (r.op = 'is')
     when 'programme' then (l.programme_id::text = r.value) = (r.op = 'is')
     when 'city' then (lower(coalesce(l.city, '')) = lower(r.value)) = (r.op = 'is')
     when 'state' then (lower(coalesce(l.state, '')) = lower(r.value)) = (r.op = 'is')
     when 'temperature' then (coalesce(l.temperature, '') = r.value) = (r.op = 'is')
     when 'utm_source' then (lower(coalesce(l.utm ->> 'utm_source', '')) = lower(r.value)) = (r.op = 'is')
     when 'utm_campaign' then (lower(coalesce(l.utm ->> 'utm_campaign', '')) = lower(r.value)) = (r.op = 'is')
     when 'last_exam_pct' then case r.op when 'at_least' then l.last_exam_pct >= r.value::numeric when 'at_most' then l.last_exam_pct <= r.value::numeric else false end
     when 'attempts' then case r.op when 'at_least' then l.attempts >= r.value::int when 'at_most' then l.attempts <= r.value::int else false end
     when 'has_entrance' then l.entrance_score is not null
     when 'has_email' then l.email is not null
     when 'visited' then l.stage in ('visited', 'applied', 'offered', 'admitted')
     else false end
$$;

create or replace function adm.lead_touch() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  new.score := least(100, greatest(0,
      case new.stage when 'new' then 10 when 'contacted' then 20 when 'interested' then 40 when 'visit_booked' then 55 when 'visited' then 65
                     when 'applied' then 80 when 'offered' then 90 when 'admitted' then 100 else 0 end
    + case when new.stage in ('lost', 'admitted') then 0 else
        case new.temperature when 'hot' then 15 when 'warm' then 7 else 0 end
      + case when new.programme_id is not null then 5 else 0 end
      + case when new.email is not null and new.phone is not null then 5 else 0 end
      + case when new.entrance_score is not null or new.last_exam_pct is not null then 5 else 0 end
      + adm._rule_points(new) end));
  return new;
end $$;

-- p: {id?, label, field, op, value, points, is_active}
create or replace function adm.save_score_rule(p_org uuid, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := nullif(p ->> 'id', '')::bigint;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head changes scoring rules'; end if;
  if p ->> 'field' in ('last_exam_pct', 'attempts') and coalesce(p ->> 'value', '') !~ '^\d{1,3}(\.\d{1,2})?$' then raise exception 'Enter a number'; end if;
  if v_id is null then
    insert into adm.score_rule (org_id, label, field, op, value, points, is_active)
    values (p_org, btrim(p ->> 'label'), p ->> 'field', p ->> 'op', nullif(btrim(p ->> 'value'), ''), (p ->> 'points')::int, coalesce((p ->> 'is_active')::boolean, true))
    returning id into v_id;
  else
    update adm.score_rule set label = btrim(p ->> 'label'), field = p ->> 'field', op = p ->> 'op', value = nullif(btrim(p ->> 'value'), ''), points = (p ->> 'points')::int,
           is_active = coalesce((p ->> 'is_active')::boolean, true) where id = v_id and org_id = p_org;
    if not found then raise exception 'Unknown rule'; end if;
  end if;
  return v_id;
end $$;

create or replace function adm.delete_score_rule(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head changes scoring rules'; end if;
  delete from adm.score_rule where id = p_id and org_id = p_org;
end $$;

-- Score every open enquiry of the current cycle again (after rules change). Returns how many.
create or replace function adm.rescore(p_org uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head rescores enquiries'; end if;
  perform set_config('adm.quiet', 'on', true);
  update adm.lead set score = score where org_id = p_org and cycle_id = adm._current_cycle(p_org) and merged_into is null and stage not in ('lost', 'admitted');
  get diagnostics n = row_count;
  perform set_config('adm.quiet', 'off', true);
  return n;
end $$;

-- ============================================================ 3. targets and the leaderboard
-- p: {user_id, month ('YYYY-MM-01' or empty for the cycle), leads, calls, applications, admissions}
create or replace function adm.save_target(p_org uuid, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := (p ->> 'user_id')::uuid; v_month date := nullif(p ->> 'month', '')::date;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head sets targets'; end if;
  if not exists (select 1 from adm.staff_people(p_org) s where s.user_id = v_user and ('counsellor' = any (s.roles) or 'head' = any (s.roles))) then raise exception 'Choose a counsellor'; end if;
  v_month := case when v_month is not null then date_trunc('month', v_month)::date end;
  insert into adm.target (org_id, cycle_id, user_id, month, leads, calls, applications, admissions)
  values (p_org, adm._current_cycle(p_org), v_user, v_month, nullif(p ->> 'leads', '')::int, nullif(p ->> 'calls', '')::int, nullif(p ->> 'applications', '')::int, nullif(p ->> 'admissions', '')::int)
  on conflict (cycle_id, user_id, month) do update set leads = excluded.leads, calls = excluded.calls, applications = excluded.applications, admissions = excluded.admissions;
end $$;

-- Counsellors over a period (default: this month): enquiries they own that came in, calls and connected calls they made, applications and
-- admissions from their enquiries, overdue follow-ups now, the target for the period and how much of it is done. Ranked by admissions, then
-- applications, then connected calls.
create or replace function adm.leaderboard(p_org uuid, p_from date default null, p_to date default null)
returns table (user_id uuid, name text, leads integer, calls integer, connected integer, talk_minutes integer, applied integer, admitted integer, overdue integer,
               t_leads integer, t_calls integer, t_applications integer, t_admissions integer, rank integer)
language sql stable security definer set search_path = '' as $$
  with per as (select coalesce(p_from, date_trunc('month', adm.today())::date) pf, coalesce(p_to, adm.today()) pt),
  c as (select s.user_id, s.name from adm.staff_people(p_org) s where 'counsellor' = any (s.roles) or 'head' = any (s.roles)),
  x as (
    select c.user_id, c.name,
      (select count(*) from adm.lead l, per where l.org_id = p_org and l.owner_id = c.user_id and l.merged_into is null
          and (l.created_at at time zone 'Asia/Kolkata')::date between per.pf and per.pt)::int leads,
      (select count(*) from adm.activity a, per where a.org_id = p_org and a.by_id = c.user_id and a.kind = 'call' and (a.at at time zone 'Asia/Kolkata')::date between per.pf and per.pt)::int calls,
      (select count(*) from adm.activity a, per where a.org_id = p_org and a.by_id = c.user_id and a.kind = 'call' and a.outcome = 'connected'
          and (a.at at time zone 'Asia/Kolkata')::date between per.pf and per.pt)::int connected,
      (select coalesce(sum(a.duration_sec), 0) / 60 from adm.activity a, per where a.org_id = p_org and a.by_id = c.user_id and a.kind = 'call'
          and (a.at at time zone 'Asia/Kolkata')::date between per.pf and per.pt)::int talk,
      (select count(*) from adm.application ap join adm.lead l on l.id = ap.lead_id, per where ap.org_id = p_org and l.owner_id = c.user_id
          and (ap.submitted_at at time zone 'Asia/Kolkata')::date between per.pf and per.pt)::int applied,
      (select count(*) from adm.application ap join adm.lead l on l.id = ap.lead_id, per where ap.org_id = p_org and l.owner_id = c.user_id
          and (ap.admitted_at at time zone 'Asia/Kolkata')::date between per.pf and per.pt)::int admitted,
      (select count(*) from adm.lead l where l.org_id = p_org and l.owner_id = c.user_id and l.merged_into is null and l.stage not in ('lost', 'admitted')
          and l.next_follow_up_at < now())::int overdue,
      (select tt from adm.target tt, per where tt.org_id = p_org and tt.user_id = c.user_id and tt.cycle_id = adm._current_cycle(p_org)
          and (tt.month = date_trunc('month', per.pf)::date or tt.month is null) order by tt.month nulls last limit 1) tg
    from c where adm.has_role(p_org, 'viewer'))
  select user_id, name, leads, calls, connected, talk, applied, admitted, overdue, (tg).leads, (tg).calls, (tg).applications, (tg).admissions,
         (rank() over (order by admitted desc, applied desc, connected desc))::int
    from x order by 14, name
$$;

-- ============================================================ 4. reports
-- Funnel by a dimension over enquiries that came in between two dates (default: the current cycle), with spend for sources / campaigns.
-- p_by: source | campaign | utm_source | utm_medium | utm_campaign | programme | counsellor | city | state | week
create or replace function adm.funnel_by(p_org uuid, p_by text, p_from date default null, p_to date default null)
returns table (key text, label text, leads integer, contacted integer, interested integer, visited integer, applied integer, fee_paid integer, offered integer,
               admitted integer, lost integer, cost bigint)
language plpgsql stable security definer set search_path = '' as $$
declare v_all boolean; v_progs bigint[];
begin
  if not adm.has_role(p_org, 'viewer') then return; end if;
  if p_by not in ('source', 'campaign', 'utm_source', 'utm_medium', 'utm_campaign', 'programme', 'counsellor', 'city', 'state', 'week') then raise exception 'Unknown grouping'; end if;
  v_all := p_org in (select adm.orgs_seeing_all());
  v_progs := array(select adm.my_scope_programmes());
  return query
  with l as (
    select x.*, s.name src_name, s.campaign src_campaign, s.cost src_cost,
           exists (select 1 from adm.application ap where ap.lead_id = x.id and ap.fee_status in ('paid', 'waived')) paid
      from adm.lead x left join adm.source s on s.id = x.source_id
     where x.org_id = p_org and x.merged_into is null
       and (case when p_from is null and p_to is null then x.cycle_id = adm._current_cycle(p_org)
                 else (x.created_at at time zone 'Asia/Kolkata')::date between coalesce(p_from, date '2000-01-01') and coalesce(p_to, date '2100-01-01') end)
       and (v_all or x.owner_id = auth.uid() or x.programme_id = any (v_progs))),
  k as (
    select l.*, case p_by
        when 'source' then coalesce(l.source_id::text, '-') when 'campaign' then coalesce(nullif(l.utm ->> 'utm_campaign', ''), l.src_campaign, '-')
        when 'utm_source' then coalesce(nullif(l.utm ->> 'utm_source', ''), '-') when 'utm_medium' then coalesce(nullif(l.utm ->> 'utm_medium', ''), '-')
        when 'utm_campaign' then coalesce(nullif(l.utm ->> 'utm_campaign', ''), '-') when 'programme' then coalesce(l.programme_id::text, '-')
        when 'counsellor' then coalesce(l.owner_id::text, '-') when 'city' then coalesce(initcap(l.city), '-') when 'state' then coalesce(initcap(l.state), '-')
        else to_char(date_trunc('week', l.created_at at time zone 'Asia/Kolkata'), 'YYYY-MM-DD') end g
      from l)
  select k.g, max(case p_by when 'source' then coalesce(k.src_name, 'Not set') when 'programme' then coalesce((select p.code || ' ' || p.name from adm.programme p where p.id = k.programme_id), 'Not chosen')
                    when 'counsellor' then coalesce((select coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email) from auth.users u where u.id = k.owner_id), 'Unassigned')
                    else case when k.g = '-' then 'Not set' else k.g end end)::text,
         count(*)::int, count(*) filter (where k.stage <> 'new')::int, count(*) filter (where k.stage in ('interested', 'visit_booked', 'visited', 'applied', 'offered', 'admitted'))::int,
         count(*) filter (where k.stage in ('visited', 'applied', 'offered', 'admitted'))::int, count(*) filter (where k.stage in ('applied', 'offered', 'admitted'))::int,
         count(*) filter (where k.paid)::int, count(*) filter (where k.stage in ('offered', 'admitted'))::int, count(*) filter (where k.stage = 'admitted')::int,
         count(*) filter (where k.stage = 'lost')::int,
         case when p_by = 'source' then max(k.src_cost)::bigint
              when p_by in ('campaign', 'utm_campaign') then (select sum(s.cost) from adm.source s where s.org_id = p_org and (s.campaign = k.g or s.utm_campaign = k.g))::bigint end
    from k group by k.g order by count(*) desc limit 500;
end $$;

-- Cohorts: enquiries by the week they came in, and how many had applied / been admitted within 7, 30 and 90 days.
create or replace function adm.cohorts(p_org uuid, p_weeks integer default 12)
returns table (week date, leads integer, applied_7 integer, applied_30 integer, applied_90 integer, admitted_30 integer, admitted_90 integer)
language sql stable security definer set search_path = '' as $$
  select date_trunc('week', l.created_at at time zone 'Asia/Kolkata')::date, count(*)::int,
         count(*) filter (where ap.submitted_at < l.created_at + interval '7 days')::int, count(*) filter (where ap.submitted_at < l.created_at + interval '30 days')::int,
         count(*) filter (where ap.submitted_at < l.created_at + interval '90 days')::int, count(*) filter (where ap.admitted_at < l.created_at + interval '30 days')::int,
         count(*) filter (where ap.admitted_at < l.created_at + interval '90 days')::int
    from adm.lead l left join lateral (select min(a.submitted_at) submitted_at, min(a.admitted_at) admitted_at from adm.application a where a.lead_id = l.id) ap on true
   where l.org_id = p_org and adm.has_role(p_org, 'viewer') and l.merged_into is null and l.created_at > now() - make_interval(weeks => least(greatest(p_weeks, 1), 104))
     and (p_org in (select adm.orgs_seeing_all()) or l.owner_id = auth.uid() or l.programme_id in (select adm.my_scope_programmes()))
   group by 1 order by 1 desc
$$;

-- ============================================================ 5. tasks
create or replace function adm.save_task(p_org uuid, p_lead bigint, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_owner uuid := coalesce(nullif(p ->> 'owner_id', '')::uuid, auth.uid());
begin
  if not adm.has_role(p_org, 'counsellor') or not adm._lead_ok(p_org, p_lead) then raise exception 'You cannot work on this enquiry'; end if;
  if v_owner <> auth.uid() and not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head gives tasks to others'; end if;
  insert into adm.task (org_id, lead_id, owner_id, title, due_at, created_by) values (p_org, p_lead, v_owner, btrim(p ->> 'title'), (p ->> 'due_at')::timestamptz, auth.uid())
  returning id into v_id;
  insert into adm.activity (org_id, lead_id, by_id, by_name, kind, note, next_follow_up_at) values (p_org, p_lead, auth.uid(), adm._actor_name(), 'task', 'Task: ' || btrim(p ->> 'title'), (p ->> 'due_at')::timestamptz);
  return v_id;
end $$;

create or replace function adm.done_task(p_org uuid, p_task bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare t adm.task;
begin
  select * into t from adm.task where id = p_task and org_id = p_org for update;
  if t.id is null or not (t.owner_id = auth.uid() or adm.has_role(p_org, 'head')) or not adm._lead_ok(p_org, t.lead_id) then raise exception 'You cannot close this task'; end if;
  update adm.task set done_at = now(), done_by = auth.uid() where id = t.id and done_at is null;
end $$;

create or replace function adm.my_tasks(p_org uuid, p_all boolean default false)
returns table (id bigint, lead_id bigint, lead_no text, full_name text, title text, due_at timestamptz, owner_id uuid, made_by_kind text)
language sql stable security definer set search_path = '' as $$
  select t.id, l.id, l.lead_no, l.full_name, t.title, t.due_at, t.owner_id, t.made_by_kind
    from adm.task t join adm.lead l on l.id = t.lead_id
   where t.org_id = p_org and t.done_at is null and adm.has_role(p_org, 'counsellor') and ((p_all and adm.has_role(p_org, 'head')) or t.owner_id = auth.uid())
   order by t.due_at limit 500
$$;

-- ============================================================ 6. templates, the outbox, consent
create or replace function adm._sender_state() returns text language sql stable security definer set search_path = '' as $$
  select case when adm._is_demo() then 'demo_not_sent' else 'waiting_sender' end
$$;

-- {{name}} {{first_name}} {{programme}} {{app_no}} {{offer_no}} {{institution}} {{link}} {{counsellor}}
create or replace function adm._fill(p_text text, l adm.lead, a adm.application) returns text
language sql stable security definer set search_path = '' as $$
  select replace(replace(replace(replace(replace(replace(replace(replace(coalesce(p_text, ''),
    '{{name}}', coalesce(a.full_name, l.full_name, '')), '{{first_name}}', split_part(coalesce(a.full_name, l.full_name, ''), ' ', 1)),
    '{{programme}}', coalesce((select name from adm.programme where id = coalesce(a.programme1_id, l.programme_id)), '')),
    '{{app_no}}', coalesce(a.app_no, '')), '{{offer_no}}', coalesce((select o.offer_no from adm.offer o where o.application_id = a.id order by o.id desc limit 1), '')),
    '{{institution}}', coalesce((select coalesce(s.brand_name, s.display_name) from adm.settings s where s.org_id = coalesce(l.org_id, a.org_id)), '')),
    '{{link}}', coalesce('https://admissions.campustwin.org/apply/' || (select s.public_code from adm.settings s where s.org_id = coalesce(l.org_id, a.org_id)), '')),
    '{{counsellor}}', coalesce((select coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email) from auth.users u where u.id = l.owner_id), 'the admissions office'))
$$;

-- Queue one message to one enquiry (respecting opt-out and missing addresses). Returns the outbox id or null when it cannot go.
create or replace function adm._queue(p_org uuid, p_lead bigint, p_app bigint, p_tpl adm.template, p_why text, p_batch uuid) returns bigint
language plpgsql security definer set search_path = '' as $$
declare l adm.lead; a adm.application; v_to text; v_id bigint;
begin
  select * into a from adm.application where id = p_app;
  select * into l from adm.lead where id = coalesce(p_lead, a.lead_id);
  if l.id is not null and l.opted_out_at is not null then return null; end if;
  if l.id is not null and l.consent_at is null then return null; end if;
  v_to := case p_tpl.channel when 'email' then coalesce(l.email, (select email from adm.applicant where id = a.applicant_id)) else coalesce(l.phone, a.phone) end;
  if v_to is null then return null; end if;
  insert into adm.outbox (org_id, lead_id, application_id, channel, to_addr, subject, body, template_id, batch_id, why, status, by_id)
  values (p_org, l.id, a.id, p_tpl.channel, v_to, adm._fill(p_tpl.subject, l, a), adm._fill(p_tpl.body, l, a), p_tpl.id, p_batch, p_why, adm._sender_state(), auth.uid())
  returning id into v_id;
  if l.id is not null then
    insert into adm.activity (org_id, lead_id, by_id, by_name, kind, note, detail)
    values (p_org, l.id, auth.uid(), coalesce(adm._actor_name(), 'Automation'), 'message',
            left(initcap(p_tpl.channel) || ' queued: ' || coalesce(adm._fill(p_tpl.subject, l, a), p_tpl.name) || case when adm._is_demo() then ' (demo: not sent)' else ' (sends once a provider is connected)' end, 1000),
            jsonb_build_object('outbox_id', v_id, 'template_id', p_tpl.id));
  end if;
  return v_id;
end $$;

-- p: {id?, channel, name, subject, body, dlt_id, wa_name, event, is_active}
create or replace function adm.save_template(p_org uuid, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := nullif(p ->> 'id', '')::bigint;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head changes message templates'; end if;
  if p ->> 'channel' = 'email' and char_length(btrim(coalesce(p ->> 'subject', ''))) < 2 then raise exception 'An email needs a subject'; end if;
  if p ->> 'channel' = 'sms' and char_length(coalesce(p ->> 'body', '')) > 480 then raise exception 'An SMS can be at most 480 letters'; end if;
  if nullif(p ->> 'event', '') is not null then
    update adm.template set event = null where org_id = p_org and event = p ->> 'event' and channel = p ->> 'channel' and id is distinct from v_id;
  end if;
  if v_id is null then
    insert into adm.template (org_id, channel, name, subject, body, dlt_id, wa_name, event, is_active)
    values (p_org, p ->> 'channel', btrim(p ->> 'name'), nullif(btrim(p ->> 'subject'), ''), p ->> 'body', nullif(btrim(p ->> 'dlt_id'), ''), nullif(btrim(p ->> 'wa_name'), ''),
            nullif(p ->> 'event', ''), coalesce((p ->> 'is_active')::boolean, true))
    returning id into v_id;
  else
    update adm.template set channel = p ->> 'channel', name = btrim(p ->> 'name'), subject = nullif(btrim(p ->> 'subject'), ''), body = p ->> 'body',
           dlt_id = nullif(btrim(p ->> 'dlt_id'), ''), wa_name = nullif(btrim(p ->> 'wa_name'), ''), event = nullif(p ->> 'event', ''),
           is_active = coalesce((p ->> 'is_active')::boolean, true) where id = v_id and org_id = p_org;
    if not found then raise exception 'Unknown template'; end if;
  end if;
  return v_id;
exception when unique_violation then raise exception 'A template with this name already exists';
end $$;

-- The enquiries a bulk message would reach. f: {stage[], programme_id, source_id, temperature, owner_id, city, min_score, created_from, created_to}
create or replace function adm._audience(p_org uuid, f jsonb) returns setof bigint
language sql stable security definer set search_path = '' as $$
  select l.id from adm.lead l
   where l.org_id = p_org and l.cycle_id = adm._current_cycle(p_org) and l.merged_into is null and l.opted_out_at is null and l.consent_at is not null
     and (coalesce(jsonb_array_length(f -> 'stage'), 0) = 0 or l.stage in (select jsonb_array_elements_text(f -> 'stage')))
     and (nullif(f ->> 'programme_id', '') is null or l.programme_id = (f ->> 'programme_id')::bigint)
     and (nullif(f ->> 'source_id', '') is null or l.source_id = (f ->> 'source_id')::bigint)
     and (nullif(f ->> 'temperature', '') is null or l.temperature = f ->> 'temperature')
     and (nullif(f ->> 'owner_id', '') is null or l.owner_id = (f ->> 'owner_id')::uuid)
     and (nullif(f ->> 'city', '') is null or lower(l.city) = lower(f ->> 'city'))
     and (nullif(f ->> 'min_score', '') is null or l.score >= (f ->> 'min_score')::int)
     and (nullif(f ->> 'created_from', '') is null or l.created_at >= (f ->> 'created_from')::date)
     and (nullif(f ->> 'created_to', '') is null or l.created_at < (f ->> 'created_to')::date + 1)
     and (p_org in (select adm.orgs_seeing_all()) or l.owner_id = auth.uid() or l.programme_id in (select adm.my_scope_programmes()))
$$;

create or replace function adm.audience_count(p_org uuid, f jsonb) returns integer
language sql stable security definer set search_path = '' as $$
  select case when adm.has_role(p_org, 'counsellor') then (select count(*)::int from adm._audience(p_org, f)) end
$$;

-- Bulk message (head): a template to everyone the filter finds (at most 20,000). Returns {batch, queued, skipped}.
create or replace function adm.send_bulk(p_org uuid, p_template bigint, f jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t adm.template; v_batch uuid := gen_random_uuid(); v_id bigint; n int := 0; k int := 0; l bigint;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head sends bulk messages'; end if;
  select * into t from adm.template where id = p_template and org_id = p_org and is_active;
  if t.id is null then raise exception 'Choose a template'; end if;
  if (select count(*) from adm._audience(p_org, f)) > 20000 then raise exception 'Narrow the filter: at most 20,000 at a time'; end if;
  perform set_config('adm.quiet', 'on', true);
  for l in select * from adm._audience(p_org, f) loop
    v_id := adm._queue(p_org, l, null, t, 'bulk', v_batch);
    if v_id is null then k := k + 1; else n := n + 1; end if;
  end loop;
  perform set_config('adm.quiet', 'off', true);
  perform adm._log(p_org, 'batch', 'queued', 'outbox', v_batch::text, t.name, null, null, null, jsonb_build_object('queued', n, 'skipped', k, 'filter', f));
  return jsonb_build_object('batch', v_batch, 'queued', n, 'skipped', k, 'status', adm._sender_state());
end $$;

-- One message from an enquiry's page (counsellor): a template, or free text on a channel.
create or replace function adm.send_one(p_org uuid, p_lead bigint, p_template bigint, p_channel text default null, p_subject text default null, p_body text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare t adm.template; v bigint;
begin
  if not adm.has_role(p_org, 'counsellor') or not adm._lead_ok(p_org, p_lead) then raise exception 'You cannot work on this enquiry'; end if;
  if p_template is not null then
    select * into t from adm.template where id = p_template and org_id = p_org and is_active;
    if t.id is null then raise exception 'Choose a template'; end if;
  else
    if p_channel not in ('email', 'sms', 'whatsapp') or char_length(btrim(coalesce(p_body, ''))) < 2 then raise exception 'Write the message'; end if;
    t.id := null; t.channel := p_channel; t.name := 'Message'; t.subject := nullif(btrim(p_subject), ''); t.body := p_body;
  end if;
  v := adm._queue(p_org, p_lead, null, t, 'one', null);
  if v is null then raise exception 'This enquiry cannot be messaged on % (no address, no consent, or opted out)', t.channel; end if;
  return v;
end $$;

-- DPDP: the person withdrew consent (asked on a call, by mail, or by a STOP reply). Messages stop; the record and the reason stay.
create or replace function adm.opt_out(p_org uuid, p_lead bigint, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not adm.has_role(p_org, 'counsellor') or not adm._lead_ok(p_org, p_lead) then raise exception 'You cannot work on this enquiry'; end if;
  update adm.lead set opted_out_at = now(), opted_out_by = left(coalesce(adm._actor_name(), 'office') || coalesce(': ' || nullif(btrim(p_note), ''), ''), 200) where id = p_lead and opted_out_at is null;
  update adm.outbox set status = 'cancelled' where lead_id = p_lead and status = 'waiting_sender';
  insert into adm.activity (org_id, lead_id, by_id, by_name, kind, note) values (p_org, p_lead, auth.uid(), adm._actor_name(), 'system', left('Withdrew consent to be contacted' || coalesce(': ' || nullif(btrim(p_note), ''), ''), 1000));
end $$;

create or replace function adm.outbox_list(p_org uuid, p_batch uuid default null)
returns table (id bigint, lead_id bigint, lead_no text, full_name text, channel text, to_addr text, subject text, status text, why text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select o.id, l.id, l.lead_no, l.full_name, o.channel, o.to_addr, o.subject, o.status, o.why, o.created_at
    from adm.outbox o left join adm.lead l on l.id = o.lead_id
   where o.org_id = p_org and adm.has_role(p_org, 'head') and (p_batch is null or o.batch_id = p_batch)
   order by o.id desc limit 1000
$$;

-- Messages to applicants when their application moves (settings.auto_messages; the event template of each channel).
create or replace function adm._event_message(p_app bigint, p_event text) returns void
language plpgsql security definer set search_path = '' as $$
declare a adm.application; t adm.template;
begin
  select * into a from adm.application where id = p_app;
  if a.id is null or not coalesce(((select auto_messages from adm.settings where org_id = a.org_id) ->> p_event)::boolean, false) then return; end if;
  for t in select * from adm.template where org_id = a.org_id and event = p_event and is_active loop
    perform adm._queue(a.org_id, a.lead_id, a.id, t, 'event', null);
  end loop;
end $$;

create or replace function adm.application_events() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'submitted' and old.status is distinct from 'submitted' and old.status <> 'returned' then perform adm._event_message(new.id, 'received'); end if;
  return new;
end $$;
drop trigger if exists application_events on adm.application;
create trigger application_events after update of status on adm.application for each row execute function adm.application_events();

create or replace function adm.offer_events() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' and new.status = 'offered' or tg_op = 'UPDATE' and new.status = 'offered' and old.status = 'waiting_approval' then perform adm._event_message(new.application_id, 'offer');
  elsif tg_op = 'UPDATE' and new.status = 'accepted' and old.status <> 'accepted' then perform adm._event_message(new.application_id, 'accepted');
  elsif tg_op = 'UPDATE' and new.status = 'admitted' and old.status <> 'admitted' then perform adm._event_message(new.application_id, 'admitted');
  end if;
  return new;
end $$;
drop trigger if exists offer_events on adm.offer;
create trigger offer_events after insert or update of status on adm.offer for each row execute function adm.offer_events();

create or replace function adm.merit_events() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'published' and old.status = 'draft' then
    perform adm._event_message(e.application_id, 'waitlist') from adm.merit_entry e where e.round_id = new.id and e.result = 'waitlist';
  end if;
  return new;
end $$;
drop trigger if exists merit_events on adm.round;
create trigger merit_events after update of status on adm.round for each row execute function adm.merit_events();

-- ============================================================ 7. follow-up automation
-- p: {id?, name, trigger, stage, after_hours, action, template_id, task_title, is_active}
create or replace function adm.save_automation(p_org uuid, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := nullif(p ->> 'id', '')::bigint;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head changes automation'; end if;
  if p ->> 'trigger' = 'stage_idle' and nullif(p ->> 'stage', '') is null then raise exception 'Choose the stage'; end if;
  if p ->> 'action' = 'message' and not exists (select 1 from adm.template where id = nullif(p ->> 'template_id', '')::bigint and org_id = p_org) then raise exception 'Choose the template'; end if;
  if p ->> 'action' = 'task' and char_length(btrim(coalesce(p ->> 'task_title', ''))) < 2 then raise exception 'Write the task'; end if;
  if v_id is null then
    insert into adm.automation (org_id, name, trigger, stage, after_hours, action, template_id, task_title, is_active)
    values (p_org, btrim(p ->> 'name'), p ->> 'trigger', nullif(p ->> 'stage', ''), (p ->> 'after_hours')::int, p ->> 'action', nullif(p ->> 'template_id', '')::bigint,
            nullif(btrim(p ->> 'task_title'), ''), coalesce((p ->> 'is_active')::boolean, true))
    returning id into v_id;
  else
    update adm.automation set name = btrim(p ->> 'name'), trigger = p ->> 'trigger', stage = nullif(p ->> 'stage', ''), after_hours = (p ->> 'after_hours')::int,
           action = p ->> 'action', template_id = nullif(p ->> 'template_id', '')::bigint, task_title = nullif(btrim(p ->> 'task_title'), ''),
           is_active = coalesce((p ->> 'is_active')::boolean, true) where id = v_id and org_id = p_org;
    if not found then raise exception 'Unknown rule'; end if;
  end if;
  return v_id;
end $$;

-- The enquiries one rule fires for now, with a key so it fires once per occasion.
create or replace function adm._auto_due(r adm.automation) returns table (lead_id bigint, app_id bigint, fire_key text)
language sql stable security definer set search_path = '' as $$
  select l.id, null::bigint, 'new' from adm.lead l
   where r.trigger = 'new_untouched' and l.org_id = r.org_id and l.cycle_id = adm._current_cycle(r.org_id) and l.stage = 'new' and l.last_contact_at is null
     and l.merged_into is null and l.created_at < now() - make_interval(hours => r.after_hours)
  union all
  select l.id, null, 'idle:' || l.stage || ':' || coalesce(to_char(l.last_contact_at, 'YYYYMMDDHH24MI'), '0') from adm.lead l
   where r.trigger = 'stage_idle' and l.org_id = r.org_id and l.cycle_id = adm._current_cycle(r.org_id) and l.stage = r.stage and l.merged_into is null
     and coalesce(l.last_contact_at, l.created_at) < now() - make_interval(hours => r.after_hours)
  union all
  select l.id, null, 'overdue:' || to_char(l.next_follow_up_at, 'YYYYMMDDHH24MI') from adm.lead l
   where r.trigger = 'followup_overdue' and l.org_id = r.org_id and l.stage not in ('lost', 'admitted') and l.merged_into is null
     and l.next_follow_up_at < now() - make_interval(hours => r.after_hours)
  union all
  select a.lead_id, a.id, 'nofee:' || a.id from adm.application a
   where r.trigger = 'applied_no_fee' and a.org_id = r.org_id and a.lead_id is not null and a.status in ('submitted', 'under_review', 'verified')
     and a.fee_status = 'unpaid' and adm._fee_due(a.id, 'application') > 0 and a.submitted_at < now() - make_interval(hours => r.after_hours)
  union all
  select a.lead_id, a.id, 'docs:' || max(d.id) from adm.application a join adm.application_doc d on d.application_id = a.id and d.status = 'returned'
   where r.trigger = 'docs_returned' and a.org_id = r.org_id and a.lead_id is not null and d.checked_at < now() - make_interval(hours => r.after_hours)
   group by a.lead_id, a.id
  union all
  select a.lead_id, a.id, 'expiring:' || o.id from adm.offer o join adm.application a on a.id = o.application_id
   where r.trigger = 'offer_expiring' and o.org_id = r.org_id and o.status = 'offered' and a.lead_id is not null
     and o.expires_on <= adm.today() + (r.after_hours / 24)
$$;

-- Run every active rule (the job, every 15 minutes; also from the Automation page). Returns how many actions were taken.
create or replace function adm.run_automations(p_org uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare r adm.automation; d record; t adm.template; n int := 0; v_owner uuid; l adm.lead;
begin
  if p_org is not null and not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head runs automation'; end if;
  for r in select * from adm.automation x where x.is_active and (p_org is null or x.org_id = p_org) and adm.subscribed(x.org_id) and adm.writable(x.org_id) loop
    for d in select * from adm._auto_due(r) limit 2000 loop
      continue when exists (select 1 from adm.automation_fire f where f.automation_id = r.id and f.lead_id = d.lead_id and f.fire_key = d.fire_key);
      insert into adm.automation_fire (automation_id, lead_id, fire_key) values (r.id, d.lead_id, d.fire_key);
      select * into l from adm.lead where id = d.lead_id;
      if r.action = 'task' then
        insert into adm.task (org_id, lead_id, owner_id, title, due_at, made_by_kind, automation_id) values (r.org_id, l.id, l.owner_id, r.task_title, now(), 'rule', r.id);
        insert into adm.activity (org_id, lead_id, by_name, kind, note) values (r.org_id, l.id, 'Automation: ' || r.name, 'task', 'Task: ' || r.task_title);
      elsif r.action = 'message' then
        select * into t from adm.template where id = r.template_id and is_active;
        if t.id is not null then perform adm._queue(r.org_id, l.id, d.app_id, t, 'automation', null); end if;
      elsif r.action = 'reassign' then
        v_owner := adm._auto_owner(r.org_id, l.programme_id, l.source_id);
        if v_owner is not null and v_owner is distinct from l.owner_id then
          update adm.lead set owner_id = v_owner, assigned_at = now(), next_follow_up_at = now() + interval '4 hours' where id = l.id;
          insert into adm.activity (org_id, lead_id, by_name, kind, detail) values (r.org_id, l.id, 'Automation: ' || r.name, 'assign', jsonb_build_object('from', l.owner_id, 'to', v_owner, 'auto', true));
        end if;
      elsif r.action = 'cold' then
        update adm.lead set temperature = 'cold' where id = l.id;
        insert into adm.activity (org_id, lead_id, by_name, kind, note) values (r.org_id, l.id, 'Automation: ' || r.name, 'system', 'Marked cold');
      end if;
      n := n + 1;
    end loop;
  end loop;
  -- the day-before reminder of offers (event "reminder")
  perform adm._event_message(o.application_id, 'reminder') from adm.offer o
   where o.status = 'offered' and o.expires_on = adm.today() + 1 and (p_org is null or o.org_id = p_org)
     and not exists (select 1 from adm.outbox x join adm.template t2 on t2.id = x.template_id where x.application_id = o.application_id and t2.event = 'reminder' and x.created_at > now() - interval '1 day');
  return n;
end $$;

-- ============================================================ 8. calls: logging with duration and direction, and the telephony feed
-- p as 1041's log_activity, plus duration_sec, direction (out | in | missed), recording_url
create or replace function adm.log_call(p_org uuid, p_lead bigint, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  v_id := adm.log_activity(p_org, p_lead, (p || jsonb_build_object('kind', 'call')) - 'duration_sec' - 'direction' - 'recording_url');
  perform set_config('adm.merge', 'on', true);
  update adm.activity set duration_sec = nullif(p ->> 'duration_sec', '')::int, direction = coalesce(nullif(p ->> 'direction', ''), 'out'),
         recording_url = nullif(btrim(p ->> 'recording_url'), '') where id = v_id;
  perform set_config('adm.merge', 'off', true);
  return v_id;
end $$;

-- A telephony provider (IVR, missed-call number, cloud calling) posts each call with a feed key of kind 'telephony'.
-- p: {from, to, direction (in|out|missed), duration_sec, status (answered|no_answer|busy|failed), recording_url, ref, agent_email}
create or replace function adm.call_event(p_key text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare fd adm.feed; v_phone text; l adm.lead; v_agent uuid; v_dir text := coalesce(nullif(p ->> 'direction', ''), 'in'); v_lead jsonb; v_id bigint;
begin
  select * into fd from adm.feed where intake_key = btrim(coalesce(p_key, '')) and kind = 'telephony' and is_active;
  if fd.id is null or not adm.subscribed(fd.org_id) or not adm.writable(fd.org_id) then raise exception 'Unknown or closed feed'; end if;
  v_phone := adm._norm_phone(case when v_dir = 'out' then p ->> 'to' else p ->> 'from' end);
  if coalesce(v_phone, '') !~ '^[0-9]{8,15}$' then raise exception 'No caller number'; end if;
  if exists (select 1 from adm.activity a where a.org_id = fd.org_id and a.kind = 'call' and a.detail ->> 'ref' = left(p ->> 'ref', 120) and nullif(p ->> 'ref', '') is not null) then
    return jsonb_build_object('repeat', true);
  end if;
  select u.id into v_agent from auth.users u join adm.role_grant g on g.user_id = u.id and g.org_id = fd.org_id where lower(u.email) = lower(btrim(coalesce(p ->> 'agent_email', ''))) limit 1;
  select * into l from adm.lead x where x.org_id = fd.org_id and x.cycle_id = adm._current_cycle(fd.org_id) and x.merged_into is null and (x.phone = v_phone or x.alt_phone = v_phone)
   order by (x.stage not in ('lost', 'admitted'))::int desc, x.id desc limit 1;
  if l.id is null then
    -- a new caller: an enquiry (the call itself is the consent to be called back, recorded as such)
    v_lead := adm._make_lead(fd.org_id, jsonb_build_object('full_name', 'Caller ' || right(v_phone, 4), 'phone', v_phone, 'source_id', fd.source_id, 'owner_id', v_agent,
                                   'note', case when v_dir = 'missed' then 'Missed call' else 'Phone call' end), 'webhook', 'called the institution (' || fd.name || ')', false);
    select * into l from adm.lead where id = (v_lead ->> 'id')::bigint;
  end if;
  insert into adm.activity (org_id, lead_id, by_id, by_name, kind, outcome, note, duration_sec, direction, recording_url, detail)
  values (fd.org_id, l.id, v_agent, coalesce((select coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email) from auth.users u where u.id = v_agent), fd.name), 'call',
          case when v_dir = 'missed' then 'no_answer' when p ->> 'status' in ('no_answer', 'busy') then p ->> 'status' when p ->> 'status' = 'failed' then 'no_answer' else 'connected' end,
          case when v_dir = 'missed' then 'Missed call: call back' else null end, nullif(p ->> 'duration_sec', '')::int, case when v_dir in ('in', 'out', 'missed') then v_dir else 'in' end,
          case when p ->> 'recording_url' ~ '^https://[^\s]{3,600}$' then p ->> 'recording_url' end, jsonb_build_object('ref', left(p ->> 'ref', 120), 'feed', fd.id))
  returning id into v_id;
  update adm.lead set last_contact_at = case when v_dir <> 'missed' then now() else last_contact_at end, attempts = attempts + case when v_dir = 'out' then 1 else 0 end,
         next_follow_up_at = case when v_dir = 'missed' then least(coalesce(next_follow_up_at, now() + interval '1 hour'), now() + interval '1 hour') else next_follow_up_at end
   where id = l.id;
  insert into adm.feed_log (org_id, feed_id, outcome, detail) values (fd.org_id, fd.id, 'imported', jsonb_build_object('lead', l.id, 'direction', v_dir));
  return jsonb_build_object('lead_no', l.lead_no, 'activity', v_id);
end $$;

-- ============================================================ 9. lead feeds with mapping and review (aggregators, ad lead forms, landing pages, Meritto)
create or replace function adm._path(p jsonb, p_path text) returns text language sql immutable as $$
  select case when p_path is null or p_path = '' then null else p #>> string_to_array(p_path, '.') end
$$;

create or replace function adm._mask_payload(p jsonb) returns jsonb language sql immutable as $$
  select coalesce(jsonb_object_agg(k, case when k ~* '(phone|mobile|email|aadhaar|pan|dob|birth)' and jsonb_typeof(v) = 'string' then to_jsonb(left(v #>> '{}', 2) || '***') else v end), '{}'::jsonb)
    from jsonb_each(case when jsonb_typeof(p) = 'object' then p else '{}'::jsonb end) e(k, v)
$$;

-- p: {id?, name, kind, source_id, mapping{full_name, phone, email, city, state, programme_code, external_id, utm_source, utm_campaign, note: dot paths},
--     confirm_field, confirm_values[], auto_accept, is_active, header_name, header_secret (blank = keep)}
create or replace function adm.save_feed(p_org uuid, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := nullif(p ->> 'id', '')::bigint; v_vals text[];
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head changes lead feeds'; end if;
  if nullif(p ->> 'source_id', '') is not null and not exists (select 1 from adm.source where id = (p ->> 'source_id')::bigint and org_id = p_org) then raise exception 'Unknown source'; end if;
  if jsonb_typeof(coalesce(p -> 'mapping', '{}')) <> 'object' then raise exception 'The field mapping must be a list of fields'; end if;
  select coalesce(array_agg(btrim(x)), '{}') into v_vals from jsonb_array_elements_text(coalesce(p -> 'confirm_values', '[]')) x where btrim(x) <> '';
  if v_id is null then
    insert into adm.feed (org_id, name, kind, source_id, mapping, confirm_field, confirm_values, auto_accept, is_active, header_name, header_hash)
    values (p_org, btrim(p ->> 'name'), p ->> 'kind', nullif(p ->> 'source_id', '')::bigint, coalesce(p -> 'mapping', '{}'), nullif(btrim(p ->> 'confirm_field'), ''), v_vals,
            coalesce((p ->> 'auto_accept')::boolean, true), coalesce((p ->> 'is_active')::boolean, true), nullif(btrim(p ->> 'header_name'), ''),
            case when nullif(p ->> 'header_secret', '') is not null then encode(extensions.digest(p ->> 'header_secret', 'sha256'), 'hex') end)
    returning id into v_id;
  else
    update adm.feed set name = btrim(p ->> 'name'), kind = p ->> 'kind', source_id = nullif(p ->> 'source_id', '')::bigint, mapping = coalesce(p -> 'mapping', '{}'),
           confirm_field = nullif(btrim(p ->> 'confirm_field'), ''), confirm_values = v_vals, auto_accept = coalesce((p ->> 'auto_accept')::boolean, true),
           is_active = coalesce((p ->> 'is_active')::boolean, true), header_name = nullif(btrim(p ->> 'header_name'), ''),
           header_hash = case when nullif(p ->> 'header_secret', '') is not null then encode(extensions.digest(p ->> 'header_secret', 'sha256'), 'hex')
                              when nullif(btrim(p ->> 'header_name'), '') is null then null else header_hash end
     where id = v_id and org_id = p_org;
    if not found then raise exception 'Unknown feed'; end if;
  end if;
  return v_id;
exception when unique_violation then raise exception 'A feed with this name already exists';
end $$;

create or replace function adm.feed_keys(p_org uuid) returns table (id bigint, intake_key text)
language sql stable security definer set search_path = '' as $$
  select f.id, f.intake_key from adm.feed f where f.org_id = p_org and adm.has_role(p_org, 'head')
$$;

create or replace function adm.new_feed_key(p_org uuid, p_feed bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare v text := encode(extensions.gen_random_bytes(18), 'hex');
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head changes lead feeds'; end if;
  update adm.feed set intake_key = v where id = p_feed and org_id = p_org;
  if not found then raise exception 'Unknown feed'; end if;
  return v;
end $$;

create or replace function adm._feed_accept(i adm.feed_intake, fd adm.feed, p_merge bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare r jsonb; v_lead bigint;
begin
  if p_merge is not null then
    v_lead := p_merge;
    insert into adm.activity (org_id, lead_id, by_id, by_name, kind, note, detail)
    values (i.org_id, v_lead, auth.uid(), coalesce(adm._actor_name(), fd.name), 'enquiry', left('Also came from ' || fd.name || coalesce(': ' || (i.mapped ->> 'note'), ''), 1000),
            jsonb_build_object('feed', fd.id, 'external_id', i.external_id));
  else
    r := adm._make_lead(i.org_id, jsonb_strip_nulls(jsonb_build_object('full_name', i.mapped ->> 'full_name', 'phone', i.mapped ->> 'phone', 'email', i.mapped ->> 'email',
           'city', i.mapped ->> 'city', 'state', i.mapped ->> 'state', 'programme_code', i.mapped ->> 'programme_code', 'source_id', fd.source_id,
           'note', left(coalesce(i.mapped ->> 'note', '') || ' (' || fd.name || ' ' || i.external_id || ')', 500),
           'utm', jsonb_strip_nulls(jsonb_build_object('utm_source', coalesce(i.mapped ->> 'utm_source', fd.kind), 'utm_campaign', i.mapped ->> 'utm_campaign')))),
         'webhook', left('consent recorded by ' || fd.name, 200), false);
    v_lead := (r ->> 'id')::bigint;
  end if;
  update adm.feed_intake set status = case when p_merge is null then 'accepted' else 'merged' end, lead_id = v_lead, decided_by = auth.uid(), decided_at = now(), updated_at = now()
   where id = i.id;
  return v_lead;
end $$;

-- A push from an aggregator, ad platform, landing page builder or Meritto (service role only, /api/feeds/<key>). Upserts by the
-- external id; confirmed pushes (confirm_field in confirm_values, or no rule) are imported at once (auto_accept) or wait for review.
create or replace function adm.feed_ingest(p_key text, p_headers jsonb, p_body jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare fd adm.feed; v_map jsonb := '{}'::jsonb; k text; v_ext text; v_probs text[] := '{}'; i adm.feed_intake; v_dup bigint; v_phone text; v_email text; v_lead bigint;
begin
  select * into fd from adm.feed where intake_key = btrim(coalesce(p_key, '')) and kind <> 'telephony';
  if fd.id is null then raise exception 'Unknown feed'; end if;
  if not fd.is_active or not adm.subscribed(fd.org_id) or not adm.writable(fd.org_id) then
    insert into adm.feed_log (org_id, feed_id, outcome, detail) values (fd.org_id, fd.id, 'rejected', '{"why":"feed off"}');
    raise exception 'This feed is switched off';
  end if;
  if fd.header_name is not null and coalesce(encode(extensions.digest(coalesce(p_headers ->> lower(fd.header_name), ''), 'sha256'), 'hex'), '') <> coalesce(fd.header_hash, '-') then
    insert into adm.feed_log (org_id, feed_id, outcome, detail) values (fd.org_id, fd.id, 'rejected', '{"why":"secret header"}');
    raise exception 'Wrong secret';
  end if;
  if jsonb_typeof(p_body) <> 'object' then raise exception 'Send one JSON object'; end if;
  foreach k in array array['full_name', 'phone', 'email', 'city', 'state', 'programme_code', 'external_id', 'utm_source', 'utm_campaign', 'note', 'status'] loop
    v_map := v_map || jsonb_build_object(k, left(coalesce(adm._path(p_body, fd.mapping ->> k), adm._path(p_body, k)), 300));
  end loop;
  v_map := jsonb_strip_nulls(v_map);
  if fd.confirm_field is not null and cardinality(fd.confirm_values) > 0
     and not (coalesce(adm._path(p_body, fd.confirm_field), '') = any (fd.confirm_values)) then
    insert into adm.feed_log (org_id, feed_id, outcome, detail) values (fd.org_id, fd.id, 'ignored', jsonb_build_object('status', adm._path(p_body, fd.confirm_field)));
    return jsonb_build_object('status', 'ignored');
  end if;
  v_phone := adm._norm_phone(v_map ->> 'phone'); v_email := adm._norm_email(v_map ->> 'email');
  if char_length(coalesce(v_map ->> 'full_name', '')) < 2 then v_probs := v_probs || 'No name'::text; end if;
  if coalesce(v_phone, '') !~ '^[0-9]{8,15}$' and coalesce(v_email, '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then v_probs := v_probs || 'No valid phone or email'::text; end if;
  if (v_map ->> 'programme_code') is not null and not exists (select 1 from adm.programme where org_id = fd.org_id and code = upper(v_map ->> 'programme_code')) then
    v_probs := v_probs || ('Unknown programme ' || (v_map ->> 'programme_code'))::text;
  end if;
  v_ext := coalesce(v_map ->> 'external_id', encode(extensions.digest(coalesce(v_phone, '') || '|' || coalesce(v_email, '') || '|' || coalesce(v_map ->> 'full_name', ''), 'sha256'), 'hex'));
  select x.id into v_dup from adm.lead x where x.org_id = fd.org_id and x.cycle_id = adm._current_cycle(fd.org_id) and x.merged_into is null
     and ((v_phone is not null and (x.phone = v_phone or x.alt_phone = v_phone)) or (v_email is not null and x.email = v_email)) order by x.id limit 1;
  insert into adm.feed_intake (org_id, feed_id, external_id, mapped, payload, problems, duplicate_of)
  values (fd.org_id, fd.id, left(v_ext, 200), v_map || jsonb_build_object('phone', v_phone, 'email', v_email), adm._mask_payload(p_body), v_probs, v_dup)
  on conflict (feed_id, external_id) do update set mapped = excluded.mapped, payload = excluded.payload, problems = excluded.problems,
     duplicate_of = excluded.duplicate_of, updated_at = now()
  returning * into i;
  if i.status <> 'new' then
    insert into adm.feed_log (org_id, feed_id, outcome, detail) values (fd.org_id, fd.id, 'updated', jsonb_build_object('intake', i.id));
    return jsonb_build_object('status', 'updated', 'lead_id', i.lead_id);
  end if;
  if fd.auto_accept and cardinality(v_probs) = 0 then
    v_lead := adm._feed_accept(i, fd, null);   -- a repeat of an open enquiry adds a timeline line there (1041)
    insert into adm.feed_log (org_id, feed_id, outcome, detail) values (fd.org_id, fd.id, 'imported', jsonb_build_object('intake', i.id, 'lead', v_lead));
    return jsonb_build_object('status', 'imported', 'lead_id', v_lead);
  end if;
  insert into adm.feed_log (org_id, feed_id, outcome, detail) values (fd.org_id, fd.id, 'queued', jsonb_build_object('intake', i.id, 'problems', to_jsonb(v_probs)));
  return jsonb_build_object('status', 'queued', 'problems', to_jsonb(v_probs));
end $$;

-- Review (head or counsellor): accept as a new enquiry (fixing what was wrong), merge into an existing one, or reject with a reason.
create or replace function adm.feed_decide(p_org uuid, p_intake bigint, p_action text, p jsonb default '{}'::jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare i adm.feed_intake; fd adm.feed;
begin
  if not adm.has_role(p_org, 'counsellor') then raise exception 'Only counsellors and admissions heads review lead feeds'; end if;
  select * into i from adm.feed_intake where id = p_intake and org_id = p_org for update;
  if i.id is null or i.status <> 'new' then raise exception 'This entry was already handled'; end if;
  select * into fd from adm.feed where id = i.feed_id;
  if p_action = 'reject' then
    if char_length(btrim(coalesce(p ->> 'reason', ''))) < 3 then raise exception 'Say why'; end if;
    update adm.feed_intake set status = 'rejected', reason = btrim(p ->> 'reason'), decided_by = auth.uid(), decided_at = now(), updated_at = now() where id = i.id;
    return null;
  elsif p_action = 'merge' then
    if not adm._lead_ok(p_org, nullif(p ->> 'lead_id', '')::bigint) then raise exception 'Choose the enquiry to merge into'; end if;
    return adm._feed_accept(i, fd, (p ->> 'lead_id')::bigint);
  elsif p_action = 'accept' then
    i.mapped := i.mapped || jsonb_strip_nulls(jsonb_build_object('full_name', nullif(btrim(p ->> 'full_name'), ''), 'phone', nullif(btrim(p ->> 'phone'), ''),
                  'email', nullif(btrim(p ->> 'email'), ''), 'programme_code', nullif(btrim(p ->> 'programme_code'), '')));
    return adm._feed_accept(i, fd, null);
  end if;
  raise exception 'Choose accept, merge or reject';
end $$;

-- Raw pushes are kept 30 days (masked), then removed; the outcome log 90 days.
create or replace function adm.feed_purge() returns integer
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update adm.feed_intake set payload = null where payload is not null and created_at < now() - interval '30 days';
  get diagnostics n = row_count;
  delete from adm.feed_log where at < now() - interval '90 days';
  return n;
end $$;

-- ============================================================ 10. product links (shown in the console and Settings, Linked products)
do $l$
begin
  perform core.link_register('admissions_finance_fees', 'admissions', 'finance', 'Admission fees into Finance',
    'Application and seat-acceptance fees paid online in the applicant portal become Finance receipts on the institution''s own gateway.', '{}'::jsonb, 140::smallint);
  perform core.link_register('admissions_campustwin_admit', 'admissions', 'campustwin', 'Admitted students into CampusTwin',
    'Admit makes the CampusTwin student (programme class, section, admission number, guardian, sign-in email) through CampusTwin''s own admit.', '{}'::jsonb, 141::smallint);
end $l$;

-- A link is on unless the institution switched it off (it works out of the box; Settings, Linked products can stop it).
create or replace function adm._link_ok(p_org uuid, p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from core.link_setting s where s.account_id = core.account_of_org(p_org) and s.link_key = p_key and not s.enabled)
$$;

-- the fee and admit paths respect the switches (same bodies as 1044 / 1046 with one check each)
create or replace function adm._fin_org(p_org uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v uuid := (select fin_org_id from adm.settings where org_id = p_org); n int;
begin
  if not adm._link_ok(p_org, 'admissions_finance_fees') then return null; end if;
  if v is not null and exists (select 1 from core.subscription s where s.org_id = v and s.product_code = 'finance' and s.status in ('trial', 'active', 'past_due'))
     and core.account_of_org(v) = core.account_of_org(p_org) then return v; end if;
  select count(*), min(s.org_id::text)::uuid into n, v from core.subscription s join core.organisation o on o.id = s.org_id
   where o.account_id = core.account_of_org(p_org) and s.product_code = 'finance' and s.status in ('trial', 'active', 'past_due');
  return case when n = 1 then v end;
end $$;

do $p$
declare d text := replace(pg_get_functiondef('adm.admit(uuid,jsonb)'::regprocedure), E'\r', '');
        f text := E'  if not adm.has_role(p_org, ''head'') then raise exception ''Only an admissions head admits''; end if;\n';
        r text := E'  if not adm.has_role(p_org, ''head'') then raise exception ''Only an admissions head admits''; end if;\n  if not adm._link_ok(p_org, ''admissions_campustwin_admit'') then raise exception ''Admitting into CampusTwin is switched off in Settings, Linked products''; end if;\n';
        n int;
begin
  if position('admissions_campustwin_admit' in d) > 0 then return; end if;
  n := (length(d) - length(replace(d, f, ''))) / length(f);
  if n <> 1 then raise exception 'patch anchor for adm.admit found % times', n; end if;
  execute replace(d, f, r);
end $p$;

-- The console's view of one Admissions organisation (platform owner): the numbers support needs, no personal details.
create or replace function adm.console_summary(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when adm.is_platform_owner() then jsonb_build_object(
    'cycle', (select name from adm.cycle where id = adm._current_cycle(p_org)),
    'leads', (select count(*) from adm.lead where org_id = p_org and cycle_id = adm._current_cycle(p_org) and merged_into is null),
    'open', (select count(*) from adm.lead where org_id = p_org and cycle_id = adm._current_cycle(p_org) and merged_into is null and stage not in ('lost', 'admitted')),
    'overdue', (select count(*) from adm.lead where org_id = p_org and merged_into is null and stage not in ('lost', 'admitted') and next_follow_up_at < now()),
    'applications', (select count(*) from adm.application where org_id = p_org and status <> 'draft' and cycle_id = adm._current_cycle(p_org)),
    'offers', (select count(*) from adm.offer where org_id = p_org and cycle_id = adm._current_cycle(p_org)),
    'admitted', (select count(*) from adm.application where org_id = p_org and student_id is not null and cycle_id = adm._current_cycle(p_org)),
    'sources', (select coalesce(jsonb_object_agg(coalesce(s.name, 'Not set'), n), '{}'::jsonb) from (select source_id, count(*) n from adm.lead where org_id = p_org and cycle_id = adm._current_cycle(p_org) group by source_id) g left join adm.source s on s.id = g.source_id),
    'outbox_waiting', (select count(*) from adm.outbox where org_id = p_org and status = 'waiting_sender'),
    'feeds_waiting', (select count(*) from adm.feed_intake where org_id = p_org and status = 'new')) end
$$;

-- ============================================================ 11. jobs
do $c$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('adm-automation', '*/15 * * * *', 'select adm.run_automations()');
    perform cron.schedule('adm-feed-purge', '20 21 * * *', 'select adm.feed_purge()');
  end if;
exception when others then raise notice 'admissions jobs not scheduled: %', sqlerrm;
end $c$;

-- ============================================================ 12. row security and grants
alter table adm.target enable row level security;
alter table adm.score_rule enable row level security;
alter table adm.task enable row level security;
alter table adm.automation enable row level security;
alter table adm.automation_fire enable row level security;
alter table adm.template enable row level security;
alter table adm.outbox enable row level security;
alter table adm.feed enable row level security;
alter table adm.feed_intake enable row level security;
alter table adm.feed_log enable row level security;
drop policy if exists target_read on adm.target;
create policy target_read on adm.target for select to authenticated using (adm.has_role(org_id, 'viewer'));
drop policy if exists score_rule_read on adm.score_rule;
create policy score_rule_read on adm.score_rule for select to authenticated using (adm.has_role(org_id, 'viewer'));
drop policy if exists task_read on adm.task;
create policy task_read on adm.task for select to authenticated using (lead_id in (select l.id from adm.lead l where l.id = task.lead_id));
drop policy if exists automation_read on adm.automation;
create policy automation_read on adm.automation for select to authenticated using (adm.has_role(org_id, 'head'));
drop policy if exists template_read on adm.template;
create policy template_read on adm.template for select to authenticated using (adm.has_role(org_id, 'counsellor'));
drop policy if exists outbox_read on adm.outbox;
create policy outbox_read on adm.outbox for select to authenticated using (lead_id in (select l.id from adm.lead l where l.id = outbox.lead_id) or adm.has_role(org_id, 'head'));
drop policy if exists feed_read on adm.feed;
create policy feed_read on adm.feed for select to authenticated using (adm.has_role(org_id, 'head'));
drop policy if exists feed_intake_read on adm.feed_intake;
create policy feed_intake_read on adm.feed_intake for select to authenticated using (adm.has_role(org_id, 'counsellor'));
drop policy if exists feed_log_read on adm.feed_log;
create policy feed_log_read on adm.feed_log for select to authenticated using (adm.has_role(org_id, 'head'));

revoke all on adm.target, adm.score_rule, adm.task, adm.automation, adm.automation_fire, adm.template, adm.outbox, adm.feed, adm.feed_intake, adm.feed_log from public, anon, authenticated;
grant select on adm.target, adm.score_rule, adm.task, adm.automation, adm.template, adm.outbox, adm.feed_intake, adm.feed_log to authenticated;
grant select (id, org_id, name, kind, source_id, header_name, mapping, confirm_field, confirm_values, auto_accept, is_active, created_at) on adm.feed to authenticated;
grant all on adm.target, adm.score_rule, adm.task, adm.automation, adm.automation_fire, adm.template, adm.outbox, adm.feed, adm.feed_intake, adm.feed_log to service_role;
grant usage, select on all sequences in schema adm to authenticated, service_role;

revoke execute on all functions in schema adm from public, anon;
revoke execute on function adm._rule_points(adm.lead), adm._sender_state(), adm._fill(text, adm.lead, adm.application), adm._queue(uuid, bigint, bigint, adm.template, text, uuid),
  adm._audience(uuid, jsonb), adm._event_message(bigint, text), adm.application_events(), adm.offer_events(), adm.merit_events(), adm._auto_due(adm.automation),
  adm.call_event(text, jsonb), adm._path(jsonb, text), adm._mask_payload(jsonb), adm._feed_accept(adm.feed_intake, adm.feed, bigint), adm.feed_ingest(text, jsonb, jsonb),
  adm.feed_purge(), adm._link_ok(uuid, text), adm._fin_org(uuid) from authenticated;
grant execute on function adm.call_event(text, jsonb), adm.feed_ingest(text, jsonb, jsonb), adm.feed_purge(), adm.run_automations(uuid) to service_role;
grant execute on function adm.save_score_rule(uuid, jsonb), adm.delete_score_rule(uuid, bigint), adm.rescore(uuid), adm.save_target(uuid, jsonb),
  adm.leaderboard(uuid, date, date), adm.funnel_by(uuid, text, date, date), adm.cohorts(uuid, integer), adm.save_task(uuid, bigint, jsonb), adm.done_task(uuid, bigint),
  adm.my_tasks(uuid, boolean), adm.save_template(uuid, jsonb), adm.audience_count(uuid, jsonb), adm.send_bulk(uuid, bigint, jsonb),
  adm.send_one(uuid, bigint, bigint, text, text, text), adm.opt_out(uuid, bigint, text), adm.outbox_list(uuid, uuid), adm.save_automation(uuid, jsonb),
  adm.run_automations(uuid), adm.log_call(uuid, bigint, jsonb), adm.save_feed(uuid, jsonb), adm.feed_keys(uuid), adm.new_feed_key(uuid, bigint),
  adm.feed_decide(uuid, bigint, text, jsonb), adm.console_summary(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;

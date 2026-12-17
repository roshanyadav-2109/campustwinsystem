-- Eternity Admissions (1053): automatic follow-ups (multi-step journeys). A journey starts for an enquiry on a trigger (a new enquiry,
-- optionally only from one source or campaign; a move to a stage; an application form started; an offer made; registered for an event),
-- then runs its steps in order: send a template, wait (hours, days, or until a date), give the counsellor a task, move to a stage, give it
-- to a counsellor, "if ... then go to step N, else step M" (opened, replied, applied, paid, or a field value), stop. Before every step the
-- stop rules are checked (applied, paid, withdrew consent, lost, admitted). Messages keep every sending rule of 1049 (provider, DLT
-- template, opt-out, promotional hours) plus the journey's own: sent only 09:00-20:00 India time and at most N follow-up messages a day
-- per enquiry. Per-enquiry history, pause and resume, numbers per step. The runner is the every-5-minutes job (and the office's button).
-- Needs 1049. Idempotent. Self-test: scripts/test-1053.sql.
begin;

create table if not exists adm.journey (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  name           text not null check (char_length(btrim(name)) between 2 and 80),
  trigger        text not null check (trigger in ('new_enquiry', 'stage', 'form_started', 'offer_made', 'event_registered')),
  stage          text check (stage in ('new', 'contacted', 'interested', 'visit_booked', 'visited', 'applied', 'offered')),
  source_id      bigint references adm.source(id) on delete set null,
  utm_campaign   text check (utm_campaign is null or char_length(utm_campaign) <= 120),
  stop_on        text[] not null default '{applied,opted_out,lost,admitted}' check (stop_on <@ array['applied', 'paid', 'opted_out', 'lost', 'admitted']::text[]),
  day_cap        integer not null default 2 check (day_cap between 1 and 10),
  office_hours   boolean not null default true,
  status         text not null default 'paused' check (status in ('active', 'paused')),
  created_at     timestamptz not null default now(),
  unique (org_id, name)
);
create index if not exists adm_journey_org on adm.journey (org_id, trigger) where status = 'active';
create index if not exists adm_journey_source on adm.journey (source_id);

create table if not exists adm.journey_step (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  journey_id   bigint not null references adm.journey(id) on delete cascade,
  pos          integer not null check (pos between 1 and 50),
  kind         text not null check (kind in ('send', 'wait', 'task', 'stage', 'owner', 'branch', 'stop')),
  template_id  bigint references adm.template(id) on delete set null,
  wait_hours   integer check (wait_hours is null or wait_hours between 1 and 2160),
  wait_until   date,
  task_title   text check (task_title is null or char_length(task_title) <= 200),
  stage        text check (stage in ('contacted', 'interested', 'visit_booked', 'visited', 'lost')),
  owner_id     uuid references auth.users(id) on delete set null,
  cond         jsonb check (cond is null or jsonb_typeof(cond) = 'object'),   -- {field: opened|replied|applied|paid|stage|temperature|city, value}
  then_pos     integer check (then_pos is null or then_pos between 1 and 51),
  else_pos     integer check (else_pos is null or else_pos between 1 and 51),
  unique (journey_id, pos) deferrable initially deferred
);
create index if not exists adm_journey_step_tpl on adm.journey_step (template_id);
create index if not exists adm_journey_step_owner on adm.journey_step (owner_id);

create table if not exists adm.journey_run (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  journey_id   bigint not null references adm.journey(id) on delete cascade,
  lead_id      bigint not null references adm.lead(id) on delete cascade,
  pos          integer not null default 1,
  waiting      boolean not null default false,
  status       text not null default 'running' check (status in ('running', 'paused', 'done', 'stopped')),
  next_at      timestamptz not null default now(),
  stop_reason  text check (stop_reason is null or char_length(stop_reason) <= 200),
  started_at   timestamptz not null default now(),
  ended_at     timestamptz,
  unique (journey_id, lead_id)
);
create index if not exists adm_journey_run_due on adm.journey_run (next_at) where status = 'running';
create index if not exists adm_journey_run_lead on adm.journey_run (lead_id);

create table if not exists adm.journey_log (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  run_id     bigint not null references adm.journey_run(id) on delete cascade,
  journey_id bigint not null references adm.journey(id) on delete cascade,
  step_id    bigint references adm.journey_step(id) on delete set null,
  pos        integer,
  lead_id    bigint not null references adm.lead(id) on delete cascade,
  at         timestamptz not null default now(),
  outcome    text not null check (char_length(outcome) <= 200),
  outbox_id  bigint references adm.outbox(id) on delete set null
);
create index if not exists adm_journey_log_run on adm.journey_log (run_id, at);
create index if not exists adm_journey_log_step on adm.journey_log (journey_id, step_id);
create index if not exists adm_journey_log_lead on adm.journey_log (lead_id);
create index if not exists adm_journey_log_outbox on adm.journey_log (outbox_id) where outbox_id is not null;

select adm.audit_attach('adm.journey'), adm.attach_write_guard('adm.journey');
select adm.audit_attach('adm.journey_step'), adm.attach_write_guard('adm.journey_step');
drop trigger if exists audit_change on adm.journey_run;
drop trigger if exists audit_change on adm.journey_log;
drop trigger if exists write_guard on adm.journey_log;

-- ============================================================ 1. making journeys (head)
-- p: {id?, name, trigger, stage, source_id, utm_campaign, stop_on[], day_cap, office_hours}
create or replace function adm.save_journey(p_org uuid, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := nullif(p ->> 'id', '')::bigint; v_stop text[];
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head changes automatic follow-ups'; end if;
  select coalesce(array_agg(x), '{}') into v_stop from jsonb_array_elements_text(coalesce(p -> 'stop_on', '[]'::jsonb)) x;
  if p ->> 'trigger' = 'stage' and nullif(p ->> 'stage', '') is null then raise exception 'Choose the stage that starts it'; end if;
  if nullif(p ->> 'source_id', '') is not null and not exists (select 1 from adm.source where id = (p ->> 'source_id')::bigint and org_id = p_org) then raise exception 'Unknown source'; end if;
  if v_id is null then
    insert into adm.journey (org_id, name, trigger, stage, source_id, utm_campaign, stop_on, day_cap, office_hours)
    values (p_org, btrim(p ->> 'name'), p ->> 'trigger', nullif(p ->> 'stage', ''), nullif(p ->> 'source_id', '')::bigint, nullif(btrim(p ->> 'utm_campaign'), ''), v_stop,
            coalesce(nullif(p ->> 'day_cap', '')::int, 2), coalesce((p ->> 'office_hours')::boolean, true))
    returning id into v_id;
  else
    update adm.journey set name = btrim(p ->> 'name'), trigger = p ->> 'trigger', stage = nullif(p ->> 'stage', ''), source_id = nullif(p ->> 'source_id', '')::bigint,
           utm_campaign = nullif(btrim(p ->> 'utm_campaign'), ''), stop_on = v_stop, day_cap = coalesce(nullif(p ->> 'day_cap', '')::int, 2),
           office_hours = coalesce((p ->> 'office_hours')::boolean, true)
     where id = v_id and org_id = p_org;
    if not found then raise exception 'Unknown follow-up'; end if;
  end if;
  return v_id;
exception when unique_violation then raise exception 'A follow-up with this name already exists';
end $$;

-- p: {id?, pos (blank = at the end), kind, template_id, wait_hours, wait_until, task_title, stage, owner_id, cond{field, value}, then_pos, else_pos}
create or replace function adm.save_journey_step(p_org uuid, p_journey bigint, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := nullif(p ->> 'id', '')::bigint; v_kind text := p ->> 'kind'; v_pos int; v_n int; v_field text := p -> 'cond' ->> 'field';
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head changes automatic follow-ups'; end if;
  if not exists (select 1 from adm.journey where id = p_journey and org_id = p_org) then raise exception 'Unknown follow-up'; end if;
  select count(*) into v_n from adm.journey_step where journey_id = p_journey;
  if v_kind = 'send' and not exists (select 1 from adm.template where id = nullif(p ->> 'template_id', '')::bigint and org_id = p_org) then raise exception 'Choose the message to send'; end if;
  if v_kind = 'wait' and nullif(p ->> 'wait_hours', '') is null and nullif(p ->> 'wait_until', '') is null then raise exception 'Say how long to wait, or until which date'; end if;
  if v_kind = 'task' and char_length(btrim(coalesce(p ->> 'task_title', ''))) < 2 then raise exception 'Write the task'; end if;
  if v_kind = 'stage' and nullif(p ->> 'stage', '') is null then raise exception 'Choose the stage'; end if;
  if v_kind = 'owner' and not exists (select 1 from adm.role_grant g where g.org_id = p_org and g.user_id = nullif(p ->> 'owner_id', '')::uuid and g.role in ('counsellor', 'adm_head')) then raise exception 'Choose a counsellor'; end if;
  if v_kind = 'branch' and (v_field is null or v_field not in ('opened', 'replied', 'applied', 'paid', 'stage', 'temperature', 'city')) then raise exception 'Choose what to check'; end if;
  if v_kind = 'branch' and v_field in ('stage', 'temperature', 'city') and nullif(btrim(p -> 'cond' ->> 'value'), '') is null then raise exception 'Give the value to compare with'; end if;
  if v_id is null then
    if v_n >= 50 then raise exception 'A follow-up has at most 50 steps'; end if;
    v_pos := least(greatest(coalesce(nullif(p ->> 'pos', '')::int, v_n + 1), 1), v_n + 1);
    update adm.journey_step set pos = pos + 1 where journey_id = p_journey and pos >= v_pos;
    insert into adm.journey_step (org_id, journey_id, pos, kind) values (p_org, p_journey, v_pos, v_kind) returning id into v_id;
  end if;
  update adm.journey_step set kind = v_kind, template_id = case when v_kind = 'send' then nullif(p ->> 'template_id', '')::bigint end,
         wait_hours = case when v_kind = 'wait' then nullif(p ->> 'wait_hours', '')::int end, wait_until = case when v_kind = 'wait' then nullif(p ->> 'wait_until', '')::date end,
         task_title = case when v_kind = 'task' then btrim(p ->> 'task_title') end, stage = case when v_kind = 'stage' then p ->> 'stage' end,
         owner_id = case when v_kind = 'owner' then (p ->> 'owner_id')::uuid end,
         cond = case when v_kind = 'branch' then jsonb_strip_nulls(jsonb_build_object('field', v_field, 'value', nullif(btrim(p -> 'cond' ->> 'value'), ''))) end,
         then_pos = case when v_kind = 'branch' then nullif(p ->> 'then_pos', '')::int end, else_pos = case when v_kind = 'branch' then nullif(p ->> 'else_pos', '')::int end
   where id = v_id and journey_id = p_journey;
  if not found then raise exception 'Unknown step'; end if;
  return v_id;
end $$;

create or replace function adm.delete_journey_step(p_org uuid, p_step bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare s adm.journey_step;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head changes automatic follow-ups'; end if;
  delete from adm.journey_step where id = p_step and org_id = p_org returning * into s;
  if s.id is null then raise exception 'Unknown step'; end if;
  update adm.journey_step set pos = pos - 1 where journey_id = s.journey_id and pos > s.pos;
  update adm.journey_run set pos = greatest(pos - 1, 1) where journey_id = s.journey_id and pos > s.pos and status in ('running', 'paused');
end $$;

create or replace function adm.move_journey_step(p_org uuid, p_step bigint, p_up boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare s adm.journey_step; v_to int;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head changes automatic follow-ups'; end if;
  select * into s from adm.journey_step where id = p_step and org_id = p_org;
  if s.id is null then raise exception 'Unknown step'; end if;
  v_to := s.pos + case when p_up then -1 else 1 end;
  if not exists (select 1 from adm.journey_step where journey_id = s.journey_id and pos = v_to) then return; end if;
  update adm.journey_step set pos = case when pos = s.pos then v_to else s.pos end where journey_id = s.journey_id and pos in (s.pos, v_to);
end $$;

-- Start or pause a whole journey (head). Pausing holds every enquiry where it is; starting lets them go on.
create or replace function adm.set_journey_status(p_org uuid, p_journey bigint, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head changes automatic follow-ups'; end if;
  if p_active and not exists (select 1 from adm.journey_step where journey_id = p_journey) then raise exception 'Add steps first'; end if;
  update adm.journey set status = case when p_active then 'active' else 'paused' end where id = p_journey and org_id = p_org;
  if not found then raise exception 'Unknown follow-up'; end if;
  update adm.journey_run set status = case when p_active then 'running' else 'paused' end, next_at = greatest(next_at, now())
   where journey_id = p_journey and status in ('running', 'paused');
end $$;

-- One enquiry out of a journey (counsellor, from the enquiry page)
create or replace function adm.stop_journey_run(p_org uuid, p_run bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare r adm.journey_run;
begin
  select * into r from adm.journey_run where id = p_run and org_id = p_org;
  if r.id is null or not adm.has_role(p_org, 'counsellor') or not adm._lead_ok(p_org, r.lead_id) then raise exception 'You cannot work on this enquiry'; end if;
  update adm.journey_run set status = 'stopped', ended_at = now(), stop_reason = left('Stopped by ' || coalesce(adm._actor_name(), 'the office'), 200) where id = r.id and status in ('running', 'paused');
  insert into adm.journey_log (org_id, run_id, journey_id, lead_id, outcome) values (p_org, r.id, r.journey_id, r.lead_id, 'Stopped by the office');
end $$;

-- ============================================================ 2. starting journeys on triggers
create or replace function adm._journey_enroll(p_org uuid, p_trigger text, p_lead bigint, p_value text default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare j adm.journey; l adm.lead; n int := 0;
begin
  select * into l from adm.lead where id = p_lead and org_id = p_org;
  if l.id is null or l.merged_into is not null or l.opted_out_at is not null or l.consent_at is null then return 0; end if;
  for j in select x.* from adm.journey x where x.org_id = p_org and x.status = 'active' and x.trigger = p_trigger
              and (x.trigger <> 'stage' or x.stage = p_value)
              and (x.source_id is null or x.source_id = l.source_id)
              and (x.utm_campaign is null or lower(x.utm_campaign) = lower(coalesce(l.utm ->> 'utm_campaign', ''))) loop
    insert into adm.journey_run (org_id, journey_id, lead_id) values (p_org, j.id, l.id) on conflict (journey_id, lead_id) do nothing;
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;

create or replace function adm.journey_lead_trigger() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then perform adm._journey_enroll(new.org_id, 'new_enquiry', new.id);
  elsif new.stage is distinct from old.stage then perform adm._journey_enroll(new.org_id, 'stage', new.id, new.stage);
  end if;
  return null;
end $$;
drop trigger if exists journey_lead on adm.lead;
create trigger journey_lead after insert or update of stage on adm.lead for each row execute function adm.journey_lead_trigger();

create or replace function adm.journey_app_trigger() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.lead_id is not null and tg_op = 'INSERT' then perform adm._journey_enroll(new.org_id, 'form_started', new.lead_id); end if;
  return null;
end $$;
drop trigger if exists journey_app on adm.application;
create trigger journey_app after insert on adm.application for each row execute function adm.journey_app_trigger();

create or replace function adm.journey_offer_trigger() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_lead bigint := (select lead_id from adm.application where id = new.application_id);
begin
  if v_lead is not null then perform adm._journey_enroll(new.org_id, 'offer_made', v_lead); end if;
  return null;
end $$;
drop trigger if exists journey_offer on adm.offer;
create trigger journey_offer after insert on adm.offer for each row execute function adm.journey_offer_trigger();

-- ============================================================ 3. the runner
create or replace function adm._journey_stop_why(j adm.journey, l adm.lead) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when l.id is null or l.merged_into is not null then 'Enquiry merged or removed'
    when 'opted_out' = any (j.stop_on) and l.opted_out_at is not null then 'Withdrew consent'
    when 'lost' = any (j.stop_on) and l.stage = 'lost' then 'Marked lost'
    when 'admitted' = any (j.stop_on) and l.stage = 'admitted' then 'Admitted'
    when 'applied' = any (j.stop_on) and (l.stage in ('applied', 'offered', 'admitted')
         or exists (select 1 from adm.application a where a.lead_id = l.id and a.status not in ('draft', 'withdrawn', 'rejected'))) then 'Applied'
    when 'paid' = any (j.stop_on) and exists (select 1 from adm.application a where a.lead_id = l.id and a.fee_status in ('paid', 'waived')) then 'Paid the fee'
  end
$$;

create or replace function adm._journey_cond(r adm.journey_run, c jsonb) returns boolean
language sql stable security definer set search_path = '' as $$
  select case c ->> 'field'
    when 'opened' then exists (select 1 from adm.journey_log g join adm.outbox o on o.id = g.outbox_id where g.run_id = r.id and o.read_at is not null)
    when 'replied' then exists (select 1 from adm.activity a where a.lead_id = r.lead_id and a.at > r.started_at
                                 and (a.direction = 'in' or (a.kind in ('whatsapp', 'sms', 'email') and a.by_id is not null and a.note ilike '%repl%')))
    when 'applied' then exists (select 1 from adm.application a where a.lead_id = r.lead_id and a.status not in ('draft', 'withdrawn', 'rejected'))
    when 'paid' then exists (select 1 from adm.application a where a.lead_id = r.lead_id and a.fee_status in ('paid', 'waived'))
    when 'stage' then (select l.stage from adm.lead l where l.id = r.lead_id) = c ->> 'value'
    when 'temperature' then (select l.temperature from adm.lead l where l.id = r.lead_id) is not distinct from nullif(c ->> 'value', '')
    when 'city' then lower((select coalesce(l.city, '') from adm.lead l where l.id = r.lead_id)) = lower(c ->> 'value')
    else false end
$$;

-- Runs every due enquiry until it waits or ends (at most 20 steps each, 2000 enquiries a turn). Returns the steps taken.
create or replace function adm.run_journeys(p_org uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare r adm.journey_run; j adm.journey; s adm.journey_step; l adm.lead; t adm.template; v_why text; k int; n int := 0; v_ob bigint; v_hour int; v_sent int; v_owner uuid;
begin
  if p_org is not null and not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head runs follow-ups now'; end if;
  for r in select x.* from adm.journey_run x join adm.journey jj on jj.id = x.journey_id
            where x.status = 'running' and x.next_at <= now() and jj.status = 'active' and (p_org is null or x.org_id = p_org)
              and adm.writable(x.org_id) and adm.subscribed(x.org_id)
            order by x.next_at limit 2000 for update of x skip locked loop
    select * into j from adm.journey where id = r.journey_id;
    perform set_config('adm.wok', r.org_id::text, true);
    for k in 1..20 loop
      select * into l from adm.lead where id = r.lead_id;
      v_why := adm._journey_stop_why(j, l);
      if v_why is not null then
        update adm.journey_run set status = 'stopped', ended_at = now(), stop_reason = v_why where id = r.id;
        insert into adm.journey_log (org_id, run_id, journey_id, lead_id, outcome) values (r.org_id, r.id, r.journey_id, r.lead_id, 'Stopped: ' || v_why);
        exit;
      end if;
      select * into s from adm.journey_step where journey_id = r.journey_id and pos = r.pos;
      if s.id is null then
        update adm.journey_run set status = 'done', ended_at = now() where id = r.id;
        insert into adm.journey_log (org_id, run_id, journey_id, lead_id, outcome) values (r.org_id, r.id, r.journey_id, r.lead_id, 'Finished');
        exit;
      end if;
      n := n + 1;
      if s.kind = 'wait' then
        if not r.waiting then
          r.next_at := coalesce(case when s.wait_until is not null then (s.wait_until + time '10:00') at time zone 'Asia/Kolkata' end, now() + make_interval(hours => s.wait_hours));
          update adm.journey_run set waiting = true, next_at = r.next_at where id = r.id;
          insert into adm.journey_log (org_id, run_id, journey_id, step_id, pos, lead_id, outcome)
          values (r.org_id, r.id, r.journey_id, s.id, s.pos, r.lead_id, 'Waiting until ' || to_char(r.next_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI'));
          exit;
        end if;
        r.waiting := false; r.pos := r.pos + 1;
        update adm.journey_run set waiting = false, pos = r.pos where id = r.id;
        continue;
      elsif s.kind = 'send' then
        v_hour := extract(hour from now() at time zone 'Asia/Kolkata');
        if j.office_hours and (v_hour < 9 or v_hour >= 20) then
          r.next_at := ((now() at time zone 'Asia/Kolkata')::date + case when v_hour >= 20 then 1 else 0 end + time '09:00') at time zone 'Asia/Kolkata';
          update adm.journey_run set next_at = r.next_at where id = r.id;
          exit;
        end if;
        select count(*) into v_sent from adm.outbox o where o.lead_id = r.lead_id and o.why = 'automation' and o.created_at > now() - interval '24 hours';
        if v_sent >= j.day_cap then
          update adm.journey_run set next_at = now() + interval '3 hours' where id = r.id;
          insert into adm.journey_log (org_id, run_id, journey_id, step_id, pos, lead_id, outcome) values (r.org_id, r.id, r.journey_id, s.id, s.pos, r.lead_id, 'Held: daily message limit reached');
          exit;
        end if;
        select * into t from adm.template where id = s.template_id and is_active;
        if t.id is null then
          insert into adm.journey_log (org_id, run_id, journey_id, step_id, pos, lead_id, outcome) values (r.org_id, r.id, r.journey_id, s.id, s.pos, r.lead_id, 'Skipped: the message template is gone or not in use');
        else
          v_ob := adm._queue(r.org_id, r.lead_id, null, t, 'automation', null);
          insert into adm.journey_log (org_id, run_id, journey_id, step_id, pos, lead_id, outcome, outbox_id)
          values (r.org_id, r.id, r.journey_id, s.id, s.pos, r.lead_id, case when v_ob is null then 'Not sent: no address or no consent' else initcap(t.channel) || ' made: ' || t.name end, v_ob);
        end if;
        r.pos := r.pos + 1;
      elsif s.kind = 'task' then
        v_owner := coalesce(l.owner_id, (select g.user_id from adm.role_grant g where g.org_id = r.org_id and g.role = 'adm_head' order by g.user_id limit 1));
        if v_owner is not null then
          insert into adm.task (org_id, lead_id, owner_id, title, due_at, made_by_kind) values (r.org_id, r.lead_id, v_owner, s.task_title, now() + interval '1 day', 'rule');
        end if;
        insert into adm.journey_log (org_id, run_id, journey_id, step_id, pos, lead_id, outcome) values (r.org_id, r.id, r.journey_id, s.id, s.pos, r.lead_id, 'Task: ' || s.task_title);
        r.pos := r.pos + 1;
      elsif s.kind = 'stage' then
        if l.stage not in ('applied', 'offered', 'admitted') and l.stage <> s.stage then
          update adm.lead set stage = s.stage where id = l.id;
          insert into adm.activity (org_id, lead_id, by_name, kind, note) values (r.org_id, l.id, 'Automatic follow-up', 'stage', left('Moved to ' || s.stage || ' by ' || j.name, 1000));
        end if;
        insert into adm.journey_log (org_id, run_id, journey_id, step_id, pos, lead_id, outcome) values (r.org_id, r.id, r.journey_id, s.id, s.pos, r.lead_id, 'Stage: ' || s.stage);
        r.pos := r.pos + 1;
      elsif s.kind = 'owner' then
        if s.owner_id is not null and l.owner_id is distinct from s.owner_id then
          update adm.lead set owner_id = s.owner_id, assigned_at = now() where id = l.id;
          insert into adm.activity (org_id, lead_id, by_name, kind, note) values (r.org_id, l.id, 'Automatic follow-up', 'assign', left('Given to a counsellor by ' || j.name, 1000));
        end if;
        insert into adm.journey_log (org_id, run_id, journey_id, step_id, pos, lead_id, outcome) values (r.org_id, r.id, r.journey_id, s.id, s.pos, r.lead_id, 'Given to a counsellor');
        r.pos := r.pos + 1;
      elsif s.kind = 'branch' then
        if adm._journey_cond(r, s.cond) then
          r.pos := coalesce(s.then_pos, r.pos + 1);
          insert into adm.journey_log (org_id, run_id, journey_id, step_id, pos, lead_id, outcome) values (r.org_id, r.id, r.journey_id, s.id, s.pos, r.lead_id, 'Check: yes');
        else
          r.pos := coalesce(s.else_pos, r.pos + 1);
          insert into adm.journey_log (org_id, run_id, journey_id, step_id, pos, lead_id, outcome) values (r.org_id, r.id, r.journey_id, s.id, s.pos, r.lead_id, 'Check: no');
        end if;
        if r.pos <= s.pos and k >= 20 then exit; end if;
      elsif s.kind = 'stop' then
        update adm.journey_run set status = 'done', ended_at = now() where id = r.id;
        insert into adm.journey_log (org_id, run_id, journey_id, step_id, pos, lead_id, outcome) values (r.org_id, r.id, r.journey_id, s.id, s.pos, r.lead_id, 'Finished');
        exit;
      end if;
      update adm.journey_run set pos = r.pos, next_at = now() where id = r.id;
    end loop;
  end loop;
  return n;
end $$;

-- ============================================================ 4. what the screens show
-- numbers per step: entered (enquiries that reached it), sent, delivered or read, replied (an incoming call or reply after), went on to apply
create or replace function adm.journey_stats(p_org uuid, p_journey bigint)
returns table (step_id bigint, pos integer, reached bigint, sent bigint, delivered bigint, applied bigint)
language sql stable security definer set search_path = '' as $$
  select s.id, s.pos,
         (select count(distinct g.run_id) from adm.journey_log g where g.step_id = s.id),
         (select count(*) from adm.journey_log g join adm.outbox o on o.id = g.outbox_id where g.step_id = s.id and o.status in ('sent', 'delivered', 'read')),
         (select count(*) from adm.journey_log g join adm.outbox o on o.id = g.outbox_id where g.step_id = s.id and o.status in ('delivered', 'read')),
         (select count(distinct g.run_id) from adm.journey_log g join adm.lead l on l.id = g.lead_id where g.step_id = s.id and l.stage in ('applied', 'offered', 'admitted'))
    from adm.journey_step s where s.journey_id = p_journey and s.org_id = p_org and adm.has_role(p_org, 'head')
   order by s.pos
$$;

create or replace function adm.journey_counts(p_org uuid) returns table (journey_id bigint, running bigint, done bigint, stopped bigint)
language sql stable security definer set search_path = '' as $$
  select r.journey_id, count(*) filter (where r.status in ('running', 'paused')), count(*) filter (where r.status = 'done'), count(*) filter (where r.status = 'stopped')
    from adm.journey_run r where r.org_id = p_org and adm.has_role(p_org, 'head') group by r.journey_id
$$;

-- an enquiry's journeys with their history (enquiry page)
create or replace function adm.lead_journeys(p_org uuid, p_lead bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when adm._lead_ok(p_org, p_lead) then coalesce(jsonb_agg(jsonb_build_object('run', r.id, 'journey', j.name, 'status', r.status, 'pos', r.pos, 'next_at', r.next_at,
           'stop_reason', r.stop_reason, 'log', (select coalesce(jsonb_agg(jsonb_build_object('at', g.at, 'outcome', g.outcome) order by g.at desc), '[]'::jsonb)
                                                   from (select * from adm.journey_log g where g.run_id = r.id order by g.at desc limit 30) g)) order by r.started_at desc), '[]'::jsonb) end
    from adm.journey_run r join adm.journey j on j.id = r.journey_id where r.lead_id = p_lead and r.org_id = p_org
$$;

do $c$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('adm-journeys', '*/5 * * * *', 'select adm.run_journeys()');
  end if;
exception when others then raise notice 'admissions journeys job not scheduled: %', sqlerrm;
end $c$;

alter table adm.journey enable row level security;
alter table adm.journey_step enable row level security;
alter table adm.journey_run enable row level security;
alter table adm.journey_log enable row level security;
drop policy if exists journey_read on adm.journey;
create policy journey_read on adm.journey for select to authenticated using (adm.has_role(org_id, 'head'));
drop policy if exists journey_step_read on adm.journey_step;
create policy journey_step_read on adm.journey_step for select to authenticated using (adm.has_role(org_id, 'head'));
revoke all on adm.journey, adm.journey_step, adm.journey_run, adm.journey_log from public, anon, authenticated;
grant select on adm.journey, adm.journey_step to authenticated;
grant all on adm.journey, adm.journey_step, adm.journey_run, adm.journey_log to service_role;
grant usage, select on all sequences in schema adm to authenticated, service_role;

revoke execute on all functions in schema adm from public, anon;
revoke execute on function adm._journey_enroll(uuid, text, bigint, text), adm.journey_lead_trigger(), adm.journey_app_trigger(), adm.journey_offer_trigger(),
  adm._journey_stop_why(adm.journey, adm.lead), adm._journey_cond(adm.journey_run, jsonb) from authenticated;
grant execute on function adm.save_journey(uuid, jsonb), adm.save_journey_step(uuid, bigint, jsonb), adm.delete_journey_step(uuid, bigint), adm.move_journey_step(uuid, bigint, boolean),
  adm.set_journey_status(uuid, bigint, boolean), adm.stop_journey_run(uuid, bigint), adm.run_journeys(uuid), adm.journey_stats(uuid, bigint), adm.journey_counts(uuid),
  adm.lead_journeys(uuid, bigint) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;

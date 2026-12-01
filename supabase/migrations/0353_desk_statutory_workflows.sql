-- Eternity Desk, package D (1 of 2): statutory grievance workflows.
--
-- Committees (student grievance committee, staff grievance committee, Internal Committee under the POSH Act,
-- anti-ragging committee, SC/ST cell) and their members; workflows made of steps with an owner role; the stages
-- a case moves through; signed, never-edited decisions (a decision can only be superseded); an append-only case
-- event log; and editable, effective-dated timeline rules.
--
-- Every timeline shipped here is a DEFAULT and is flagged verified = false. The institution edits it (and may mark
-- it verified once it has checked the regulation text); the screens show an "as of" date and a warning while a rule
-- is unverified. Nothing here is legal advice.
--
-- Ticket visibility for confidential cases is 0354. Templates are installed by an admin (desk.install_template),
-- never by this migration, so no data is seeded. Idempotent.

begin;

-- ------------------------------------------------------------ committees
create table if not exists desk.committee (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  name          text not null check (char_length(btrim(name)) between 1 and 150),
  kind          text not null check (kind in ('sgrc', 'staff_grievance', 'icc', 'anti_ragging', 'sc_st_cell', 'generic')),
  campus_ref    text check (campus_ref is null or char_length(campus_ref) <= 120),
  term_from     date,
  term_to       date,
  quorum        integer not null default 3 check (quorum between 1 and 25),
  public_listed boolean not null default false,       -- appears on /help/<code>/committees
  show_process  boolean not null default true,        -- the complaint process and timelines are shown there
  contact_email text check (contact_email is null or char_length(contact_email) <= 200),
  contact_phone text check (contact_phone is null or char_length(contact_phone) <= 30),
  address       text check (address is null or char_length(address) <= 400),
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  unique (org_id, name),
  unique (org_id, id),
  check (term_to is null or term_from is null or term_to >= term_from)
);

create table if not exists desk.committee_member (
  id            bigint generated always as identity primary key,
  org_id        uuid not null,
  committee_id  bigint not null,
  user_id       uuid references auth.users(id) on delete set null,   -- null = external member without a Desk login
  name          text not null check (char_length(btrim(name)) between 1 and 150),
  role          text not null check (role in ('chair', 'member', 'secretary', 'external', 'ombudsperson')),
  email         text check (email is null or char_length(email) <= 200),
  phone         text check (phone is null or char_length(phone) <= 30),
  term_from     date,
  term_to       date,
  show_public   boolean not null default false,
  conflict_note text check (conflict_note is null or char_length(conflict_note) <= 500),
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  foreign key (org_id, committee_id) references desk.committee (org_id, id) on delete cascade,
  check (term_to is null or term_from is null or term_to >= term_from)
);
create unique index if not exists committee_member_person on desk.committee_member (committee_id, user_id, role) where user_id is not null;
create index if not exists committee_member_user on desk.committee_member (user_id) where user_id is not null;

-- Nobody puts themselves on a committee: a desk admin who could would read every confidential case of it.
-- Another admin (or the chair) adds them, and the change is on the audit trail.
create or replace function desk._committee_member_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.user_id is not null and new.user_id is not distinct from auth.uid()
     and (tg_op = 'INSERT' or new.user_id is distinct from old.user_id or new.role is distinct from old.role or (new.active and not old.active)) then
    raise exception 'You cannot add yourself to a committee; another desk admin does that';
  end if;
  return new;
end $$;
drop trigger if exists committee_member_guard on desk.committee_member;
create trigger committee_member_guard before insert or update on desk.committee_member for each row execute function desk._committee_member_guard();

-- ------------------------------------------------------------ workflows
create table if not exists desk.workflow (
  id                   bigint generated always as identity primary key,
  org_id               uuid not null references core.organisation(id) on delete cascade,
  template_key         text check (template_key is null or template_key in ('ugc_sgrc', 'staff_grievance', 'icc', 'anti_ragging', 'sc_st_cell', 'generic_committee')),
  name                 text not null check (char_length(btrim(name)) between 1 and 150),
  description          text check (description is null or char_length(description) <= 1000),
  confidential         boolean not null default false,
  default_committee_id bigint,
  active               boolean not null default true,
  created_at           timestamptz not null default now(),
  unique (org_id, name),
  unique (org_id, id),
  foreign key (org_id, default_committee_id) references desk.committee (org_id, id) on delete set null (default_committee_id)
);

create table if not exists desk.workflow_step (
  id               bigint generated always as identity primary key,
  org_id           uuid not null,
  workflow_id      bigint not null,
  ord              integer not null check (ord between 1 and 50),
  step_key         text not null check (step_key ~ '^[a-z][a-z0-9_]{1,40}$'),
  name             text not null check (char_length(btrim(name)) between 1 and 150),
  owner_role       text not null check (owner_role in ('agent', 'team_lead', 'committee_member', 'ombudsperson')),
  due_days         integer check (due_days is null or due_days between 0 and 365),   -- fallback when no timeline rule applies
  due_kind         text not null default 'working' check (due_kind in ('calendar', 'working')),
  requires_decision boolean not null default false,
  allowed_outcomes text[] not null default '{}',
  next_on          jsonb not null default '{}'::jsonb,     -- {"<outcome>": "<step_key>" | "close"}; default is the next step
  is_appeal        boolean not null default false,         -- the ombudsperson sees a case only once an appeal stage exists
  is_optional      boolean not null default false,
  publish_decision boolean not null default false,         -- outcome and reasons are shown to the requester once decided
  checklist        jsonb not null default '[]'::jsonb,     -- [{"key","label","rule"?}]; rule = a statute_rule step_key that switches the item on
  note             text check (note is null or char_length(note) <= 500),
  foreign key (org_id, workflow_id) references desk.workflow (org_id, id) on delete cascade,
  unique (workflow_id, ord),
  unique (workflow_id, step_key),
  unique (org_id, id)
);

-- Timeline rules: editable, effective-dated, flagged until someone has checked the source text.
create table if not exists desk.statute_rule (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  template_key   text not null check (template_key in ('ugc_sgrc', 'staff_grievance', 'icc', 'anti_ragging', 'sc_st_cell', 'generic_committee')),
  step_key       text not null check (step_key ~ '^[a-z][a-z0-9_]{1,40}$'),
  days           integer check (days is null or days between 0 and 1095),
  kind           text not null default 'calendar' check (kind in ('calendar', 'working')),
  source_note    text check (source_note is null or char_length(source_note) <= 600),
  effective_from date not null default current_date,
  verified       boolean not null default false,
  enabled        boolean not null default true,
  updated_by     uuid,
  updated_at     timestamptz not null default now(),
  unique (org_id, template_key, step_key, effective_from)
);

-- Case-level settings.
create table if not exists desk.case_setting (
  org_id          uuid primary key references core.organisation(id) on delete cascade,
  retention_years integer not null default 5 check (retention_years between 1 and 30),
  updated_at      timestamptz not null default now()
);

-- ------------------------------------------------------------ ticket columns used by cases
-- Needs package B's 0349 (ticket confidential, team_id, type_id; ticket_type.workflow_id) and A's 0346 (has_role, can_see_ticket).
do $chk$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'desk' and table_name = 'ticket' and column_name = 'confidential') or
     not exists (select 1 from information_schema.columns where table_schema = 'desk' and table_name = 'ticket' and column_name = 'team_id') or
     not exists (select 1 from information_schema.columns where table_schema = 'desk' and table_name = 'ticket' and column_name = 'type_id') or
     not exists (select 1 from information_schema.columns where table_schema = 'desk' and table_name = 'ticket_type' and column_name = 'workflow_id') or
     to_regprocedure('desk.can_see_ticket(uuid,boolean,bigint,uuid,bigint)') is null or to_regprocedure('desk.has_role(uuid,text)') is null then
    raise exception 'Package D needs packages A (0346) and B (0349) applied first';
  end if;
end $chk$;
alter table desk.ticket add column if not exists workflow_id  bigint;
alter table desk.ticket add column if not exists committee_id bigint;
alter table desk.ticket add column if not exists redacted_at  timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'ticket_workflow_fk') then
    alter table desk.ticket add constraint ticket_workflow_fk foreign key (org_id, workflow_id) references desk.workflow (org_id, id) on delete set null (workflow_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'ticket_committee_fk') then
    alter table desk.ticket add constraint ticket_committee_fk foreign key (org_id, committee_id) references desk.committee (org_id, id) on delete set null (committee_id);
  end if;
end $$;

-- ------------------------------------------------------------ stages and events
create table if not exists desk.ticket_stage (
  id             bigint generated always as identity primary key,
  org_id         uuid not null,
  ticket_id      bigint not null,
  step_id        bigint not null,
  seq            integer not null,
  step_key       text not null,
  step_name      text not null,
  owner_role     text not null,
  is_appeal      boolean not null default false,
  publish_decision boolean not null default false,
  started_at     timestamptz not null default now(),
  due_at         timestamptz,
  rule_verified  boolean,                       -- null = no rule behind the deadline; false = an unverified default
  checklist      jsonb not null default '[]'::jsonb,   -- [{"key","label","required"}]
  checklist_done jsonb not null default '{}'::jsonb,
  present_count  integer,
  decided_by     uuid,
  decided_at     timestamptz,
  decision       text,
  reasons        text,
  signature      text,
  completed_at   timestamptz,
  overdue_at     timestamptz,
  supersedes     bigint,
  superseded_by  bigint,
  foreign key (org_id, ticket_id) references desk.ticket (org_id, id) on delete cascade,
  foreign key (org_id, step_id) references desk.workflow_step (org_id, id),
  check ((decision is null) = (decided_at is null))
);
create unique index if not exists ticket_stage_one_open on desk.ticket_stage (ticket_id) where completed_at is null;
create index if not exists ticket_stage_ticket on desk.ticket_stage (ticket_id, seq);
create index if not exists ticket_stage_due on desk.ticket_stage (due_at) where completed_at is null and overdue_at is null;

create table if not exists desk.case_event (
  id         bigint generated always as identity primary key,
  org_id     uuid not null,
  ticket_id  bigint not null,
  stage_id   bigint,
  kind       text not null check (char_length(kind) between 1 and 40),
  decision   text,                           -- the outcome (a column of its own: the audit trail masks columns named decision)
  actor_id   uuid,
  reason     text check (reason is null or char_length(reason) <= 2000),
  detail     jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  foreign key (org_id, ticket_id) references desk.ticket (org_id, id) on delete cascade
);
create index if not exists case_event_ticket on desk.case_event (ticket_id, id);

-- A member who has a conflict of interest steps back from one case and loses access to it (also in 0354).
create table if not exists desk.committee_recusal (
  id         bigint generated always as identity primary key,
  org_id     uuid not null,
  ticket_id  bigint not null,
  user_id    uuid not null references auth.users(id) on delete cascade,
  reason     text not null check (char_length(btrim(reason)) between 5 and 1000),
  created_at timestamptz not null default now(),
  foreign key (org_id, ticket_id) references desk.ticket (org_id, id) on delete cascade,
  unique (ticket_id, user_id)
);

-- Decisions are signed by a person and never edited; events are never edited. (Writes only through the functions below.)
create or replace function desk._stage_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if pg_trigger_depth() > 1 then return old; end if;   -- the ticket itself was deleted (blocked for cases by 0354)
    raise exception 'Case stages cannot be deleted';
  end if;
  if old.decision is not null and (new.decision is distinct from old.decision or new.reasons is distinct from old.reasons
     or new.decided_by is distinct from old.decided_by or new.decided_at is distinct from old.decided_at
     or new.signature is distinct from old.signature or new.completed_at is distinct from old.completed_at) then
    if coalesce(current_setting('desk.redacting', true), '') <> 'on' then
      raise exception 'A signed decision cannot be edited; it can only be superseded';
    end if;
  end if;
  if old.completed_at is not null and new.completed_at is null then raise exception 'A completed stage cannot be reopened'; end if;
  if new.ticket_id <> old.ticket_id or new.step_id <> old.step_id or new.seq <> old.seq or new.org_id <> old.org_id then
    raise exception 'These stage details cannot be changed';
  end if;
  return new;
end $$;
drop trigger if exists stage_guard on desk.ticket_stage;
create trigger stage_guard before update or delete on desk.ticket_stage for each row execute function desk._stage_guard();

create or replace function desk._event_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  if tg_op = 'UPDATE' and coalesce(current_setting('desk.redacting', true), '') = 'on' then return new; end if;
  raise exception 'The case log is append-only';
end $$;
drop trigger if exists event_guard on desk.case_event;
create trigger event_guard before update or delete on desk.case_event for each row execute function desk._event_guard();

-- ------------------------------------------------------------ helpers
-- The ticket row's visibility (0354 makes confidential tickets visible to named people only). null = no ticket = true.
create or replace function desk._ticket_visible(p_ticket bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_ticket is null or coalesce((select desk.can_see_ticket(t.org_id, t.confidential, t.team_id, t.assignee_id, t.id)
                                         from desk.ticket t where t.id = p_ticket), false)
$$;

-- Weekends are skipped for 'working' days (holiday calendars belong to the SLA package and are not applied here).
create or replace function desk._add_days(p_from timestamptz, p_days integer, p_kind text) returns timestamptz
language sql immutable set search_path = '' as $$
  select case
    when p_days is null then null
    when p_days = 0 then p_from
    when p_kind = 'calendar' then p_from + make_interval(days => p_days)
    else (select p_from + make_interval(days => k)
            from generate_series(1, p_days * 2 + 4) k
           where extract(isodow from (p_from + make_interval(days => k)) at time zone 'Asia/Kolkata') < 6
           offset p_days - 1 limit 1)
  end
$$;

-- Deadline for a step: the effective timeline rule of the workflow's template, else the step's own days.
create or replace function desk._step_due(p_wf bigint, p_step bigint, p_from timestamptz)
returns table (due_at timestamptz, verified boolean)
language plpgsql stable security definer set search_path = '' as $$
declare w desk.workflow; s desk.workflow_step; r desk.statute_rule;
begin
  select * into w from desk.workflow where id = p_wf;
  select * into s from desk.workflow_step where id = p_step;
  if w.template_key is not null then
    select * into r from desk.statute_rule where org_id = w.org_id and template_key = w.template_key and step_key = s.step_key
       and enabled and effective_from <= current_date order by effective_from desc limit 1;
  end if;
  if r.id is not null then
    return query select desk._add_days(p_from, r.days, r.kind), r.verified;
  elsif s.due_days is not null then
    return query select desk._add_days(p_from, s.due_days, s.due_kind), null::boolean;
  else
    return query select null::timestamptz, null::boolean;
  end if;
end $$;

create or replace function desk._case_log(p_ticket bigint, p_stage bigint, p_kind text, p_reason text, p_detail jsonb, p_decision text default null)
returns void language sql security definer set search_path = '' as $$
  insert into desk.case_event (org_id, ticket_id, stage_id, kind, actor_id, reason, detail, decision)
  select t.org_id, t.id, p_stage, p_kind, auth.uid(), p_reason, coalesce(p_detail, '{}'::jsonb), p_decision from desk.ticket t where t.id = p_ticket
$$;

-- In-app notice through package A's desk.notify (a contract name); quietly skipped if it is not there yet.
create or replace function desk._case_notify(p_org uuid, p_user uuid, p_ticket bigint, p_kind text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null or to_regprocedure('desk.notify(uuid,uuid,bigint,text)') is null then return; end if;
  begin
    execute 'select desk.notify($1, $2, $3, $4)' using p_org, p_user, p_ticket, p_kind;
  exception when others then null;   -- a notice must never break a decision
  end;
end $$;

-- Who is allowed to act on a stage owned by p_owner for this ticket (the caller; null-safe).
create or replace function desk._can_act(p_ticket bigint, p_owner text, p_appeal boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare t record; uid uuid := auth.uid();
begin
  if uid is null then return false; end if;
  select org_id, confidential, committee_id into t from desk.ticket where id = p_ticket;
  if not found or not desk._ticket_visible(p_ticket) then return false; end if;
  -- a confidential case is worked only by its case team (a platform break-glass reader can look, never act)
  if t.confidential and not desk._is_case_team(p_ticket) then return false; end if;
  if exists (select 1 from desk.committee_recusal r where r.ticket_id = p_ticket and r.user_id = uid) then return false; end if;
  if p_owner = 'agent' then
    return desk.role(t.org_id) = 'admin' or desk.has_role(t.org_id, 'agent') or desk.has_role(t.org_id, 'team_lead')
        or exists (select 1 from desk.committee_member m where m.user_id = uid and m.committee_id = t.committee_id and m.active and m.role in ('chair', 'secretary'));
  elsif p_owner = 'team_lead' then
    return desk.role(t.org_id) = 'admin' or desk.has_role(t.org_id, 'team_lead');
  elsif p_owner = 'committee_member' then
    return exists (select 1 from desk.committee_member m where m.user_id = uid and m.committee_id = t.committee_id and m.active
                     and m.role in ('chair', 'member', 'secretary')
                     and (m.term_from is null or m.term_from <= current_date) and (m.term_to is null or m.term_to >= current_date))
        or exists (select 1 from desk.case_member c where c.ticket_id = p_ticket and c.user_id = uid and c.removed_at is null
                     and c.capacity in ('presiding', 'member', 'secretary'));
  elsif p_owner = 'ombudsperson' then
    return coalesce(p_appeal, false) and exists (select 1 from desk.committee_member m where m.user_id = uid and m.committee_id = t.committee_id
                     and m.active and m.role = 'ombudsperson'
                     and (m.term_from is null or m.term_from <= current_date) and (m.term_to is null or m.term_to >= current_date));
  end if;
  return false;
end $$;

-- ------------------------------------------------------------ engine
create or replace function desk._stage_open(p_ticket bigint, p_step bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare s desk.workflow_step; t desk.ticket; d record; v_id bigint; v_seq int; v_check jsonb; w desk.workflow; u uuid;
begin
  select * into t from desk.ticket where id = p_ticket;
  select * into s from desk.workflow_step where id = p_step;
  select * into w from desk.workflow where id = s.workflow_id;
  select * into d from desk._step_due(s.workflow_id, p_step, now());
  -- checklist items; an item with a "rule" is required only while that rule is enabled (the anti-ragging 24 hour marker)
  select coalesce(jsonb_agg(jsonb_build_object('key', i->>'key', 'label', i->>'label',
           'required', case when i ? 'rule' then coalesce((select x.enabled from desk.statute_rule x where x.org_id = t.org_id and x.template_key = w.template_key
                                                             and x.step_key = i->>'rule' and x.effective_from <= current_date
                                                             order by x.effective_from desc limit 1), false)
                            else coalesce((i->>'required')::boolean, true) end)), '[]'::jsonb)
    into v_check from jsonb_array_elements(s.checklist) i;
  select coalesce(max(seq), 0) + 1 into v_seq from desk.ticket_stage where ticket_id = p_ticket;
  insert into desk.ticket_stage (org_id, ticket_id, step_id, seq, step_key, step_name, owner_role, is_appeal, publish_decision, due_at, rule_verified, checklist)
  values (t.org_id, p_ticket, p_step, v_seq, s.step_key, s.name, s.owner_role, s.is_appeal, s.publish_decision, d.due_at, d.verified, v_check)
  returning id into v_id;
  perform desk._case_log(p_ticket, v_id, 'stage_started', null, jsonb_build_object('step', s.step_key, 'due_at', d.due_at));
  -- tell the people who now own the step
  for u in select m.user_id from desk.committee_member m where m.committee_id = t.committee_id and m.active and m.user_id is not null
            and ((s.owner_role = 'committee_member' and m.role in ('chair', 'secretary')) or (s.owner_role = 'ombudsperson' and m.role = 'ombudsperson'))
            and not exists (select 1 from desk.committee_recusal r where r.ticket_id = p_ticket and r.user_id = m.user_id) loop
    perform desk._case_notify(t.org_id, u, p_ticket, 'stage_started');
  end loop;
  return v_id;
end $$;

-- Attach a workflow to a ticket and open its first stage. Internal (also used by the ticket trigger in 0354).
create or replace function desk._case_begin(p_ticket bigint, p_workflow bigint, p_committee bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare w desk.workflow; t desk.ticket; v_first bigint;
begin
  select * into t from desk.ticket where id = p_ticket for update;
  select * into w from desk.workflow where id = p_workflow and org_id = t.org_id and active;
  if t.id is null or w.id is null then raise exception 'Workflow not found'; end if;
  if exists (select 1 from desk.ticket_stage where ticket_id = p_ticket) then raise exception 'This case has already started'; end if;
  select id into v_first from desk.workflow_step where workflow_id = w.id order by ord limit 1;
  if v_first is null then raise exception 'This workflow has no steps'; end if;
  perform set_config('desk.case_internal', 'on', true);
  update desk.ticket set workflow_id = w.id, committee_id = coalesce(p_committee, committee_id, w.default_committee_id),
         confidential = confidential or w.confidential
   where id = p_ticket;
  perform set_config('desk.case_internal', '', true);
  perform desk._case_log(p_ticket, null, 'case_started', null, jsonb_build_object('workflow', w.name));
  return desk._stage_open(p_ticket, v_first);
end $$;

-- Start a case by hand (a ticket that did not arrive through a statutory ticket type).
create or replace function desk.case_start(p_ticket bigint, p_workflow bigint, p_committee bigint default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare t desk.ticket;
begin
  select * into t from desk.ticket where id = p_ticket;
  if t.id is null or not desk._ticket_visible(p_ticket) or desk.role(t.org_id) is null then raise exception 'Ticket not found'; end if;
  if desk.role(t.org_id) <> 'admin' and not desk.has_role(t.org_id, 'team_lead') and not desk.has_role(t.org_id, 'agent') then
    raise exception 'You cannot start a case';
  end if;
  if p_committee is not null and not exists (select 1 from desk.committee c where c.id = p_committee and c.org_id = t.org_id) then raise exception 'Committee not found'; end if;
  return desk._case_begin(p_ticket, p_workflow, p_committee);
end $$;

-- Complete a stage and open the next one. p_actor null = the requester (appeal by tracking link).
create or replace function desk._case_complete(p_stage bigint, p_outcome text, p_reasons text, p_actor uuid, p_present integer, p_checklist jsonb, p_by_requester boolean)
returns bigint language plpgsql security definer set search_path = '' as $$
declare st desk.ticket_stage; s desk.workflow_step; w desk.workflow; t desk.ticket; v_next text; v_next_id bigint; v_quorum int; i jsonb; v_sig text;
begin
  select * into st from desk.ticket_stage where id = p_stage for update;
  if st.id is null or st.completed_at is not null then raise exception 'This stage is already complete'; end if;
  select * into s from desk.workflow_step where id = st.step_id;
  select * into w from desk.workflow where id = s.workflow_id;
  select * into t from desk.ticket where id = st.ticket_id;
  if s.requires_decision then
    if coalesce(p_outcome, '') = '' or not (p_outcome = any (s.allowed_outcomes)) then raise exception 'Choose one of: %', array_to_string(s.allowed_outcomes, ', '); end if;
    if char_length(btrim(coalesce(p_reasons, ''))) < 3 then raise exception 'Reasons are required for a decision'; end if;
    if s.owner_role = 'committee_member' and t.committee_id is not null then
      select quorum into v_quorum from desk.committee where id = t.committee_id;
      if coalesce(p_present, 0) < v_quorum then raise exception 'Quorum not met: % members must be present', v_quorum; end if;
    end if;
  else
    p_outcome := coalesce(nullif(p_outcome, ''), 'completed');
  end if;
  -- required checklist items must be ticked
  for i in select * from jsonb_array_elements(st.checklist) loop
    if (i->>'required')::boolean and coalesce((p_checklist->>(i->>'key'))::boolean, false) is not true then
      raise exception 'Checklist item not done: %', i->>'label';
    end if;
  end loop;
  v_sig := encode(extensions.digest(concat_ws('|', st.ticket_id, st.id, p_outcome, coalesce(p_reasons, ''), coalesce(p_actor::text, 'requester'), now()::text), 'sha256'), 'hex');
  update desk.ticket_stage set decision = p_outcome, reasons = nullif(btrim(p_reasons), ''), decided_by = p_actor, decided_at = now(), signature = v_sig,
         completed_at = now(), present_count = p_present, checklist_done = coalesce(p_checklist, '{}'::jsonb)
   where id = p_stage;
  perform desk._case_log(st.ticket_id, p_stage, case when p_by_requester then 'requester_action' else 'decision' end, nullif(btrim(p_reasons), ''),
                         jsonb_build_object('step', st.step_key, 'signature', v_sig), p_outcome);
  -- next step: by outcome, else the next in order; 'close' ends the case
  v_next := s.next_on ->> p_outcome;
  if v_next is null then
    select step_key into v_next from desk.workflow_step where workflow_id = s.workflow_id and ord > s.ord order by ord limit 1;
  end if;
  if v_next is null or v_next = 'close' then
    update desk.ticket set status = 'closed' where id = st.ticket_id and status <> 'closed';
    perform desk._case_log(st.ticket_id, p_stage, 'case_closed', null, '{}'::jsonb, p_outcome);
    return null;
  end if;
  select id into v_next_id from desk.workflow_step where workflow_id = s.workflow_id and step_key = v_next;
  if v_next_id is null then raise exception 'Workflow step % not found', v_next; end if;
  return desk._stage_open(st.ticket_id, v_next_id);
end $$;

-- Record the decision (or completion) of the open stage. Returns the next stage id, or null when the case closed.
create or replace function desk.case_decide(p_stage bigint, p_outcome text, p_reasons text default null, p_present integer default null, p_checklist jsonb default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare st desk.ticket_stage;
begin
  select * into st from desk.ticket_stage where id = p_stage;
  if st.id is null or not desk._ticket_visible(st.ticket_id) then raise exception 'Stage not found'; end if;
  if not desk._can_act(st.ticket_id, st.owner_role, st.is_appeal) then raise exception 'This stage is not yours to decide'; end if;
  return desk._case_complete(p_stage, p_outcome, p_reasons, auth.uid(), p_present, p_checklist, false);
end $$;

-- Change a signed decision: a new signed decision is added; the old one stays on record, marked superseded. Does not move the case.
create or replace function desk.case_supersede(p_stage bigint, p_outcome text, p_reasons text, p_why text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare st desk.ticket_stage; s desk.workflow_step; v_id bigint; v_sig text; v_seq int;
begin
  select * into st from desk.ticket_stage where id = p_stage for update;
  if st.id is null or not desk._ticket_visible(st.ticket_id) then raise exception 'Stage not found'; end if;
  if st.decision is null or st.superseded_by is not null then raise exception 'Only a current signed decision can be superseded'; end if;
  if not desk._can_act(st.ticket_id, st.owner_role, st.is_appeal) then raise exception 'This decision is not yours to supersede'; end if;
  select * into s from desk.workflow_step where id = st.step_id;
  if s.requires_decision and not (p_outcome = any (s.allowed_outcomes)) then raise exception 'Choose one of: %', array_to_string(s.allowed_outcomes, ', '); end if;
  if char_length(btrim(coalesce(p_reasons, ''))) < 3 or char_length(btrim(coalesce(p_why, ''))) < 5 then raise exception 'Reasons and the reason for superseding are required'; end if;
  select coalesce(max(seq), 0) + 1 into v_seq from desk.ticket_stage where ticket_id = st.ticket_id;
  v_sig := encode(extensions.digest(concat_ws('|', st.ticket_id, st.id, p_outcome, p_reasons, auth.uid()::text, now()::text), 'sha256'), 'hex');
  insert into desk.ticket_stage (org_id, ticket_id, step_id, seq, step_key, step_name, owner_role, is_appeal, publish_decision, started_at, due_at, checklist,
                                 decided_by, decided_at, decision, reasons, signature, completed_at, supersedes)
  values (st.org_id, st.ticket_id, st.step_id, v_seq, st.step_key, st.step_name, st.owner_role, st.is_appeal, st.publish_decision, now(), null, '[]'::jsonb,
          auth.uid(), now(), p_outcome, btrim(p_reasons), v_sig, now(), st.id)
  returning id into v_id;
  update desk.ticket_stage set superseded_by = v_id where id = st.id;
  perform desk._case_log(st.ticket_id, v_id, 'decision_superseded', btrim(p_why), jsonb_build_object('step', st.step_key, 'old', st.id), p_outcome);
  return v_id;
end $$;

-- The requester appeals through the tracking link (server route only, with the service key): completes the open appeal window.
create or replace function desk.case_appeal_by_token(p_token uuid, p_reasons text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare st desk.ticket_stage; t desk.ticket;
begin
  select * into t from desk.ticket where public_token = p_token;
  if t.id is null then raise exception 'Request not found'; end if;
  select * into st from desk.ticket_stage where ticket_id = t.id and completed_at is null and step_key = 'appeal_window';
  if st.id is null then raise exception 'There is no appeal window open on this request'; end if;
  if st.due_at is not null and st.due_at < now() then raise exception 'The appeal window has closed'; end if;
  return desk._case_complete(st.id, 'appeal_filed', coalesce(nullif(btrim(p_reasons), ''), 'Appeal filed by the requester'), null, null, null, true);
end $$;

-- What the requester may see: stage names, dates, and the published decision text only. Never notes, members or internal reasons.
create or replace function desk._case_timeline(p_ticket bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'name', x.name, 'status', x.state, 'due_at', case when x.state = 'current' then x.due_at end,
      'done_at', x.done_at, 'outcome', case when x.pub then x.decision end, 'notice', case when x.pub then x.reasons end) order by x.ord, x.seq), '[]'::jsonb)
  from (
    select s.ord, 0 as seq, s.name,
           case when st.id is null then 'upcoming' when st.completed_at is null then 'current' else 'done' end as state,
           st.due_at, st.completed_at as done_at, st.decision, st.reasons, coalesce(st.publish_decision, false) and st.completed_at is not null as pub
      from desk.ticket t
      join desk.workflow_step s on s.workflow_id = t.workflow_id
      left join lateral (select * from desk.ticket_stage g where g.ticket_id = t.id and g.step_id = s.id and g.superseded_by is null order by g.seq desc limit 1) st on true
     where t.id = p_ticket
  ) x
$$;

-- By tracking link (server routes, service key only).
create or replace function desk.case_public_timeline(p_token uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select desk._case_timeline(t.id) from desk.ticket t where t.public_token = p_token
$$;

-- Package B's hook for the tracker and the requester API (their stub returned an empty list). The server (no signed-in person)
-- may ask for any ticket; a signed-in person only for a ticket they can see.
create or replace function desk._public_stages(p_ticket bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when auth.uid() is null or desk._ticket_visible(p_ticket) then desk._case_timeline(p_ticket) else '[]'::jsonb end
$$;

-- ------------------------------------------------------------ sweep (overdue stages)
-- Marks open stages past their deadline and tells the committee chair/secretary (or the people who can act). Called by package C's sweeper.
create or replace function desk.statutory_sweep() returns integer
language plpgsql security definer set search_path = '' as $$
declare n int := 0; r record; u uuid;
begin
  for r in select g.id, g.org_id, g.ticket_id, t.committee_id from desk.ticket_stage g join desk.ticket t on t.id = g.ticket_id
            where g.completed_at is null and g.overdue_at is null and g.due_at < now() order by g.due_at limit 500 loop
    update desk.ticket_stage set overdue_at = now() where id = r.id;
    perform desk._case_log(r.ticket_id, r.id, 'stage_overdue', null, '{}'::jsonb);
    for u in select m.user_id from desk.committee_member m where m.committee_id = r.committee_id and m.active and m.user_id is not null and m.role in ('chair', 'secretary') loop
      perform desk._case_notify(r.org_id, u, r.ticket_id, 'stage_overdue');
    end loop;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ------------------------------------------------------------ rules (admin edits)
-- A rule change adds a new effective-dated row (history stays). verified is the admin's own statement.
create or replace function desk.statute_rule_set(p_org uuid, p_template text, p_step text, p_days integer, p_kind text,
                                                 p_verified boolean, p_enabled boolean, p_source text, p_from date default current_date)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if desk.role(p_org) is distinct from 'admin' then raise exception 'Only a desk admin can change timelines'; end if;
  if p_kind not in ('calendar', 'working') then raise exception 'Kind must be calendar or working'; end if;
  insert into desk.statute_rule as r (org_id, template_key, step_key, days, kind, source_note, effective_from, verified, enabled, updated_by)
  values (p_org, p_template, p_step, p_days, p_kind, p_source, coalesce(p_from, current_date), coalesce(p_verified, false), coalesce(p_enabled, true), auth.uid())
  on conflict (org_id, template_key, step_key, effective_from) do update
    set days = excluded.days, kind = excluded.kind, source_note = excluded.source_note, verified = excluded.verified, enabled = excluded.enabled,
        updated_by = excluded.updated_by, updated_at = now()
  returning id into v_id;
  return v_id;
end $$;

create or replace function desk.case_setting_set(p_org uuid, p_retention integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if desk.role(p_org) is distinct from 'admin' then raise exception 'Only a desk admin can change this'; end if;
  insert into desk.case_setting (org_id, retention_years) values (p_org, p_retention)
  on conflict (org_id) do update set retention_years = excluded.retention_years, updated_at = now();
end $$;

-- ------------------------------------------------------------ templates
-- Installed by an admin, never by a migration. Safe to call again: an installed template is returned untouched.
create or replace function desk.install_template(p_org uuid, p_key text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_wf bigint; v_c bigint; v_name text; v_wname text; v_kind text; v_conf boolean; v_steps jsonb; v_rules jsonb; i jsonb; v_ord int := 0; v_ck jsonb;
  v_src text := 'Default, not verified against the regulation text. Check and edit before relying on it.';
begin
  if desk.role(p_org) is distinct from 'admin' then raise exception 'Only a desk admin can install a template'; end if;
  select id into v_wf from desk.workflow where org_id = p_org and template_key = p_key;
  if v_wf is not null then return v_wf; end if;

  -- step: key, name, owner, days, kind, decision, outcomes, next_on, appeal, optional, publish, checklist
  if p_key = 'ugc_sgrc' then
    v_name := 'Students Grievance Redressal Committee'; v_wname := 'Student grievance (UGC 2023)'; v_kind := 'sgrc'; v_conf := false;
    v_steps := '[
      {"k":"received","n":"Received and acknowledged","o":"agent","d":1,"dk":"working"},
      {"k":"hearing","n":"Committee hearing and decision","o":"committee_member","d":15,"dk":"calendar","dec":true,"out":["upheld","partly_upheld","rejected"]},
      {"k":"notify_decision","n":"Notify decision with reasons","o":"agent","d":2,"dk":"working","dec":true,"out":["notified"],"pub":true},
      {"k":"appeal_window","n":"Appeal window","o":"agent","d":30,"dk":"calendar","dec":true,"out":["appeal_filed","window_lapsed"],"next":{"window_lapsed":"close"}},
      {"k":"ombudsperson_appeal","n":"Ombudsperson appeal review","o":"ombudsperson","d":30,"dk":"calendar","dec":true,"out":["upheld","modified","dismissed"],"appeal":true,"pub":true}]'::jsonb;
  elsif p_key = 'staff_grievance' then
    v_name := 'Staff Grievance Committee'; v_wname := 'Staff grievance'; v_kind := 'staff_grievance'; v_conf := false;
    v_steps := '[
      {"k":"received","n":"Received and acknowledged","o":"agent","d":1,"dk":"working"},
      {"k":"hearing","n":"Committee hearing and decision","o":"committee_member","d":30,"dk":"calendar","dec":true,"out":["upheld","partly_upheld","rejected"]},
      {"k":"notify_decision","n":"Notify decision with reasons","o":"agent","d":2,"dk":"working","dec":true,"out":["notified"],"pub":true},
      {"k":"appeal_window","n":"Appeal window","o":"agent","d":15,"dk":"calendar","dec":true,"out":["appeal_filed","window_lapsed"],"next":{"window_lapsed":"close"}},
      {"k":"head_appeal","n":"Appeal to the head of the institution","o":"team_lead","d":30,"dk":"calendar","dec":true,"out":["upheld","modified","dismissed"],"appeal":true,"pub":true}]'::jsonb;
  elsif p_key = 'icc' then
    v_name := 'Internal Committee (POSH)'; v_wname := 'Sexual harassment complaint (Internal Committee)'; v_kind := 'icc'; v_conf := true;
    v_steps := '[
      {"k":"received","n":"Complaint received in writing","o":"committee_member","note":"A complaint is due within 3 months of the incident (extendable by 3 months). Warn only; the committee decides."},
      {"k":"copy_respondent","n":"Copy of complaint to respondent","o":"committee_member","d":7,"dk":"working","dec":true,"out":["sent"]},
      {"k":"reply","n":"Respondent reply","o":"committee_member","d":10,"dk":"working","dec":true,"out":["reply_received","no_reply"]},
      {"k":"conciliation","n":"Conciliation (only if the complainant asks)","o":"committee_member","dec":true,"out":["settled","declined","not_attempted"],"optional":true,"next":{"settled":"close"}},
      {"k":"inquiry","n":"Inquiry","o":"committee_member","d":90,"dk":"calendar","dec":true,"out":["completed"]},
      {"k":"report","n":"Inquiry report","o":"committee_member","d":10,"dk":"calendar","dec":true,"out":["established","not_established"]},
      {"k":"employer_action","n":"Employer action on the report","o":"team_lead","d":60,"dk":"calendar","dec":true,"out":["action_taken","no_action_needed"]}]'::jsonb;
  elsif p_key = 'anti_ragging' then
    v_name := 'Anti-Ragging Committee'; v_wname := 'Ragging complaint'; v_kind := 'anti_ragging'; v_conf := true;
    v_steps := '[
      {"k":"received","n":"Received (anyone may complain; anonymous allowed)","o":"agent"},
      {"k":"squad_action","n":"Anti-Ragging Squad action recorded","o":"committee_member","dec":true,"out":["action_recorded"],"note":"Record any interim protective measure in the case notes."},
      {"k":"committee_decision","n":"Anti-Ragging Committee decision","o":"committee_member","d":7,"dk":"calendar","dec":true,"out":["action_taken","no_action_needed"]},
      {"k":"report_authorities","n":"Report to the head and authorities","o":"agent","dec":true,"out":["reported"],
        "ck":[{"key":"head","label":"Head of the institution informed","required":true},{"key":"authorities","label":"Authorities informed as the regulations require","required":true},
              {"key":"fir","label":"FIR lodged within the configured time (marker)","rule":"fir_marker"}]}]'::jsonb;
  elsif p_key = 'sc_st_cell' then
    v_name := 'SC/ST Cell'; v_wname := 'SC/ST cell complaint'; v_kind := 'sc_st_cell'; v_conf := true;
    v_steps := '[
      {"k":"received","n":"Received and acknowledged","o":"agent","d":1,"dk":"working"},
      {"k":"review","n":"Cell review and decision","o":"committee_member","d":15,"dk":"calendar","dec":true,"out":["upheld","partly_upheld","rejected","referred"]},
      {"k":"notify_decision","n":"Notify decision with reasons","o":"agent","d":2,"dk":"working","dec":true,"out":["notified"],"pub":true}]'::jsonb;
  elsif p_key = 'generic_committee' then
    v_name := 'Grievance Committee'; v_wname := 'Committee case'; v_kind := 'generic'; v_conf := false;
    v_steps := '[
      {"k":"received","n":"Received and acknowledged","o":"agent","d":1,"dk":"working"},
      {"k":"review","n":"Committee review and decision","o":"committee_member","d":15,"dk":"calendar","dec":true,"out":["upheld","partly_upheld","rejected","referred"]},
      {"k":"notify_decision","n":"Notify decision with reasons","o":"agent","d":2,"dk":"working","dec":true,"out":["notified"],"pub":true}]'::jsonb;
  else
    raise exception 'Unknown template %', p_key;
  end if;

  select id into v_c from desk.committee where org_id = p_org and name = v_name;
  if v_c is null then
    insert into desk.committee (org_id, name, kind) values (p_org, v_name, v_kind) returning id into v_c;
  end if;
  insert into desk.workflow (org_id, template_key, name, confidential, default_committee_id) values (p_org, p_key, v_wname, v_conf, v_c) returning id into v_wf;
  for i in select * from jsonb_array_elements(v_steps) loop
    v_ord := v_ord + 1;
    insert into desk.workflow_step (org_id, workflow_id, ord, step_key, name, owner_role, due_days, due_kind, requires_decision, allowed_outcomes, next_on,
                                    is_appeal, is_optional, publish_decision, checklist, note)
    values (p_org, v_wf, v_ord, i->>'k', i->>'n', i->>'o', (i->>'d')::int, coalesce(i->>'dk', 'working'), coalesce((i->>'dec')::boolean, false),
            coalesce((select array_agg(x) from jsonb_array_elements_text(i->'out') x), '{}'), coalesce(i->'next', '{}'::jsonb),
            coalesce((i->>'appeal')::boolean, false), coalesce((i->>'optional')::boolean, false), coalesce((i->>'pub')::boolean, false),
            coalesce(i->'ck', '[]'::jsonb), i->>'note');
    if (i->>'d') is not null then
      insert into desk.statute_rule (org_id, template_key, step_key, days, kind, source_note, verified, enabled)
      values (p_org, p_key, i->>'k', (i->>'d')::int, coalesce(i->>'dk', 'working'), v_src, false, true)
      on conflict do nothing;
    end if;
  end loop;
  if p_key = 'icc' then
    insert into desk.statute_rule (org_id, template_key, step_key, days, kind, source_note, verified, enabled)
    values (p_org, 'icc', 'filing_limit', 90, 'calendar', 'Complaint within 3 months of the incident, extendable by 3 months (law-firm summaries of the POSH Act). Warning only. Check the Act text.', false, true)
    on conflict do nothing;
  elsif p_key = 'anti_ragging' then
    insert into desk.statute_rule (org_id, template_key, step_key, days, kind, source_note, verified, enabled)
    values (p_org, 'anti_ragging', 'fir_marker', 1, 'calendar', 'FIR within 24 hours: not confirmed from the regulation. Off until your counsel confirms it; switching it on makes the FIR checklist item required.', false, false)
    on conflict do nothing;
  end if;
  insert into desk.case_setting (org_id) values (p_org) on conflict do nothing;
  return v_wf;
end $$;

-- ------------------------------------------------------------ public committee disclosure (server routes, service key only)
create or replace function desk.public_committees(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('institution', s.display_name, 'committees', coalesce((
    select jsonb_agg(jsonb_build_object(
      'name', c.name, 'kind', c.kind, 'campus', c.campus_ref, 'email', c.contact_email, 'phone', c.contact_phone, 'address', c.address,
      'term_from', c.term_from, 'term_to', c.term_to,
      'members', (select coalesce(jsonb_agg(jsonb_build_object('name', m.name, 'role', m.role, 'email', m.email, 'phone', m.phone) order by m.role, m.name), '[]'::jsonb)
                    from desk.committee_member m where m.committee_id = c.id and m.active and m.show_public),
      'process', case when c.show_process then (
         select jsonb_agg(jsonb_build_object('step', x.name, 'days', r.days, 'kind', r.kind, 'verified', r.verified, 'as_of', r.effective_from) order by x.ord)
           from desk.workflow w join desk.workflow_step x on x.workflow_id = w.id
           left join lateral (select * from desk.statute_rule q where q.org_id = w.org_id and q.template_key = w.template_key and q.step_key = x.step_key
                                 and q.enabled and q.effective_from <= current_date order by q.effective_from desc limit 1) r on true
          where w.default_committee_id = c.id and w.active) end) order by c.name)
    from desk.committee c where c.org_id = s.org_id and c.active and c.public_listed), '[]'::jsonb))
  from desk.settings s where s.public_code = p_code
$$;

-- ------------------------------------------------------------ row security
alter table desk.committee        enable row level security;
alter table desk.committee_member enable row level security;
alter table desk.workflow         enable row level security;
alter table desk.workflow_step    enable row level security;
alter table desk.statute_rule     enable row level security;
alter table desk.case_setting     enable row level security;
alter table desk.ticket_stage     enable row level security;
alter table desk.case_event       enable row level security;
alter table desk.committee_recusal enable row level security;

do $$
declare t text;
begin
  -- configuration: every desk user reads, only a desk admin writes (directly; rules and settings also have functions)
  foreach t in array array['committee', 'committee_member', 'workflow', 'workflow_step'] loop
    execute format('drop policy if exists %1$s_read on desk.%1$s', t);
    execute format('create policy %1$s_read on desk.%1$s for select to authenticated using (desk.role(org_id) is not null)', t);
    execute format('drop policy if exists %1$s_write on desk.%1$s', t);
    execute format('create policy %1$s_write on desk.%1$s for all to authenticated using (desk.role(org_id) = ''admin'') with check (desk.role(org_id) = ''admin'')', t);
  end loop;
  foreach t in array array['statute_rule', 'case_setting'] loop
    execute format('drop policy if exists %1$s_read on desk.%1$s', t);
    execute format('create policy %1$s_read on desk.%1$s for select to authenticated using (desk.role(org_id) is not null)', t);
  end loop;
  -- case data: read only (writes through functions); who can read a confidential case is added in 0354
  foreach t in array array['ticket_stage', 'case_event', 'committee_recusal'] loop
    execute format('drop policy if exists %1$s_read on desk.%1$s', t);
    execute format('create policy %1$s_read on desk.%1$s for select to authenticated using (desk.role(org_id) is not null and desk._ticket_visible(ticket_id))', t);
  end loop;
end $$;

revoke all on desk.committee, desk.committee_member, desk.workflow, desk.workflow_step, desk.statute_rule, desk.case_setting,
            desk.ticket_stage, desk.case_event, desk.committee_recusal from public, anon;
grant select on desk.committee, desk.committee_member, desk.workflow, desk.workflow_step, desk.statute_rule, desk.case_setting,
                desk.ticket_stage, desk.case_event, desk.committee_recusal to authenticated;
grant insert, update, delete on desk.committee, desk.committee_member, desk.workflow, desk.workflow_step to authenticated;
grant all on desk.committee, desk.committee_member, desk.workflow, desk.workflow_step, desk.statute_rule, desk.case_setting,
             desk.ticket_stage, desk.case_event, desk.committee_recusal to service_role;

-- functions: helpers are internal; the engine is for signed-in users; token and public ones for the server only
revoke all on function desk._ticket_visible(bigint), desk._add_days(timestamptz, integer, text), desk._step_due(bigint, bigint, timestamptz),
  desk._case_log(bigint, bigint, text, text, jsonb, text), desk._case_notify(uuid, uuid, bigint, text), desk._can_act(bigint, text, boolean),
  desk._stage_open(bigint, bigint), desk._case_begin(bigint, bigint, bigint), desk._case_complete(bigint, text, text, uuid, integer, jsonb, boolean),
  desk._stage_guard(), desk._event_guard(), desk._committee_member_guard(), desk._case_timeline(bigint), desk.statutory_sweep(), desk.case_appeal_by_token(uuid, text), desk.case_public_timeline(uuid), desk.public_committees(text)
  from public, anon, authenticated;
-- row policies call these two as the signed-in user
grant execute on function desk._ticket_visible(bigint) to authenticated;
grant execute on function desk.statutory_sweep(), desk.case_appeal_by_token(uuid, text), desk.case_public_timeline(uuid), desk.public_committees(text) to service_role;
revoke all on function desk.case_start(bigint, bigint, bigint), desk.case_decide(bigint, text, text, integer, jsonb), desk.case_supersede(bigint, text, text, text),
  desk.statute_rule_set(uuid, text, text, integer, text, boolean, boolean, text, date), desk.case_setting_set(uuid, integer), desk.install_template(uuid, text) from public, anon;
grant execute on function desk.case_start(bigint, bigint, bigint), desk.case_decide(bigint, text, text, integer, jsonb), desk.case_supersede(bigint, text, text, text),
  desk.statute_rule_set(uuid, text, text, integer, text, boolean, boolean, text, date), desk.case_setting_set(uuid, integer), desk.install_template(uuid, text) to authenticated;

notify pgrst, 'reload schema';
commit;

-- 0905 Student and parent grievances (owner, 9-10 Dec): raised in CampusTwin, handled in Eternity Desk, routed to the cell that
-- deals with it, moved up automatically when a stage deadline passes.
--
-- Built on what Desk already has (no second ticket system):
--   * a grievance is a desk.ticket of a ticket type with kind 'grievance'; types, forms, teams, committees, the reply thread,
--     the private tracking link (/t/<token>), reopen window (desk.settings.reopen_days) and files are Desk's own;
--   * confidential cells are desk.committee rows: a confidential ticket is visible only to its committee's members (0354/0653
--     restrictive row rules, desk._is_case_team), never to other Desk staff, desk admins or a head of department;
--   * ordinary cells are desk.team_unit rows (normal Desk visibility; team scoping is the organisation's own setting).
-- New here:
--   ticket_type.grievance_key / editions / stage_days / committee_id / route_by
--     grievance_key  the ready-made type it came from (never seeded twice); editions = school | college | university (null = all);
--     stage_days     days before an unresolved case moves up (default 7, 1-90, the institution edits it per type);
--     committee_id   confidential types go to this committee (set on the ticket when it is made);
--     route_by       'department' (college/university: the student's head of department, when that person is in the Heads of
--                    department team) or 'class_teacher' (school: the class teacher of the student's section, when in the Class
--                    teachers team). Otherwise the type's own team (Academic office). Never for anonymous cases.
--   team_unit.grievance_key, committee.grievance_key  the ready-made cells (renaming keeps them).
--   desk.grievance_setting  per Desk organisation: ready-made sets installed (editions), parents of college/university students
--                           allowed (off by default; schools always take parents).
--   desk.grievance_chain    the levels above the cell, per edition: college = Dean and Registrar, SGRC; university = the same
--                           plus the Ombudsperson; school = Principal, Management. The institution changes or removes levels.
--   desk.grievance_case     one row per grievance ticket: level, stage deadline, pause while waiting on the student, and the
--                           path shown to the student ("With the cell" ... "Moved up to ..."). No person data.
--   desk.grievance_sweep()  every five minutes (pg_cron, never on the sandbox: migrate.sh switches jobs off there): queued
--     installs first, then cases past their stage deadline:
--     ordinary case past its deadline -> the next level's team (unassigned), an internal note on the case, that team told;
--       at the top of the chain -> marked overdue once, team lead and desk admins told.
--     confidential (committee) case -> it never leaves its committee. Past the first deadline the committee chair and secretary
--       are told (they are on the case); past the second, the institution's main admin (and owners) get a notice that "a
--       confidential case is overdue" with NO ticket and no detail. Nobody outside the committee can open it.
--   CampusTwin (students; parents in schools, and in colleges/universities only when the institution allows):
--     public.grievance_home / grievance_new / grievance_get / grievance_reply. The campus's Desk is the CONFIRMED campus link
--     (core.campus_link, product desk); no link = "not set up". Anonymous: the case is made with the person's identity
--     removed from the transaction (no person reference, no anon_link, no audit actor, no IP, no rate counter per person); only
--     the private tracking link is returned, once.
--   Seeding: when a campus is linked to a Desk organisation (trigger on core.campus_link) the edition is queued
--     (desk.grievance_seed_queue) and installed by the same job within five minutes (outside the link's own transaction, so a
--     link never fails or slows because of it, and nothing is installed on the sandbox); once now, directly, for every linked
--     Desk organisation; desk.grievance_install(org) lets a desk admin install at once or add back missing ready-made types.
-- Self-test: scripts/test-0905.sql. Idempotent.
begin;

-- ------------------------------------------------------------ 1. columns
alter table desk.ticket_type add column if not exists grievance_key text;
alter table desk.ticket_type add column if not exists editions text[];
alter table desk.ticket_type add column if not exists stage_days integer not null default 7;
alter table desk.ticket_type add column if not exists committee_id bigint;
alter table desk.ticket_type add column if not exists route_by text;
alter table desk.team_unit add column if not exists grievance_key text;
alter table desk.committee add column if not exists grievance_key text;
do $c$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'desk.ticket_type'::regclass and conname = 'ticket_type_grv_ck') then
    alter table desk.ticket_type add constraint ticket_type_grv_ck check (
      (grievance_key is null or grievance_key ~ '^[a-z][a-z0-9_]{1,39}$')
      and (editions is null or (cardinality(editions) between 1 and 3 and editions <@ array['school', 'college', 'university']::text[]))
      and stage_days between 1 and 90
      and (route_by is null or route_by in ('department', 'class_teacher')));
    alter table desk.ticket_type add constraint ticket_type_committee_fk foreign key (org_id, committee_id) references desk.committee (org_id, id) on delete set null (committee_id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'desk.team_unit'::regclass and conname = 'team_unit_grv_ck') then
    alter table desk.team_unit add constraint team_unit_grv_ck check (grievance_key is null or grievance_key ~ '^[a-z][a-z0-9_]{1,39}$');
    alter table desk.committee add constraint committee_grv_ck check (grievance_key is null or grievance_key ~ '^[a-z][a-z0-9_]{1,39}$');
  end if;
end $c$;
create unique index if not exists ticket_type_grv_key on desk.ticket_type (org_id, grievance_key) where grievance_key is not null;
create unique index if not exists team_unit_grv_key on desk.team_unit (org_id, grievance_key) where grievance_key is not null;
create unique index if not exists committee_grv_key on desk.committee (org_id, grievance_key) where grievance_key is not null;

-- ------------------------------------------------------------ 2. tables
create table if not exists desk.grievance_setting (
  org_id            uuid primary key references core.organisation(id) on delete cascade,
  editions          text[] not null default '{}',          -- ready-made sets installed (an edition is never seeded twice)
  parents_higher_ed boolean not null default false,       -- parents of college / university students may raise grievances
  updated_by        uuid,
  updated_at        timestamptz not null default now()
);

create table if not exists desk.grievance_chain (
  org_id   uuid not null references core.organisation(id) on delete cascade,
  edition  text not null check (edition in ('school', 'college', 'university')),
  level    smallint not null check (level between 2 and 6),
  team_id  bigint not null,
  primary key (org_id, edition, level),
  foreign key (org_id, team_id) references desk.team_unit (org_id, id) on delete cascade
);

create table if not exists desk.grievance_case (
  ticket_id  bigint primary key,
  org_id     uuid not null,
  edition    text not null check (edition in ('school', 'college', 'university')),
  filed_by   text not null check (filed_by in ('student', 'parent')),
  level      smallint not null default 1 check (level between 1 and 6),
  stage_due  timestamptz,
  paused_at  timestamptz,
  overdue_at timestamptz,
  path       jsonb not null default '[]'::jsonb check (jsonb_typeof(path) = 'array'),   -- [{name, at}] where the case has been
  created_at timestamptz not null default now(),
  foreign key (org_id, ticket_id) references desk.ticket (org_id, id) on delete cascade
);
create index if not exists grievance_case_due on desk.grievance_case (stage_due) where stage_due is not null;

-- ready-made sets waiting to be installed (a campus was just linked); worked by desk.grievance_sweep
create table if not exists desk.grievance_seed_queue (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  edition    text not null check (edition in ('school', 'college', 'university')),
  queued_at  timestamptz not null default now(),
  attempts   integer not null default 0,
  last_error text,
  primary key (org_id, edition)
);
alter table desk.grievance_seed_queue enable row level security;
revoke all on desk.grievance_seed_queue from public, anon, authenticated;
grant all on desk.grievance_seed_queue to service_role;
create index if not exists grievance_case_org on desk.grievance_case (org_id);

alter table desk.grievance_setting enable row level security;
alter table desk.grievance_chain   enable row level security;
alter table desk.grievance_case    enable row level security;
do $p$
declare t text;
begin
  foreach t in array array['grievance_setting', 'grievance_chain', 'grievance_case'] loop
    execute format('drop policy if exists %1$s_org on desk.%1$s', t);
    execute format('create policy %1$s_org on desk.%1$s as restrictive for all to authenticated using (desk.role(org_id) is not null)', t);
  end loop;
end $p$;
drop policy if exists grievance_setting_read on desk.grievance_setting;
create policy grievance_setting_read on desk.grievance_setting for select to authenticated using (desk.has_role(org_id, 'viewer'));
drop policy if exists grievance_chain_read on desk.grievance_chain;
create policy grievance_chain_read on desk.grievance_chain for select to authenticated using (desk.has_role(org_id, 'viewer'));
drop policy if exists grievance_case_read on desk.grievance_case;
create policy grievance_case_read on desk.grievance_case for select to authenticated using (desk._ticket_visible(ticket_id));
revoke all on desk.grievance_setting, desk.grievance_chain, desk.grievance_case from public, anon, authenticated;
grant select on desk.grievance_setting, desk.grievance_chain, desk.grievance_case to authenticated;
grant all on desk.grievance_setting, desk.grievance_chain, desk.grievance_case to service_role;

-- ------------------------------------------------------------ 3. helpers
create or replace function desk._school_edition(p_school bigint) returns text
language sql stable security definer set search_path = '' as $$
  select case when s.university_id is not null or s.institution_type = 'university' then 'university'
              when s.institution_type = 'college' then 'college' else 'school' end
    from public.school s where s.id = p_school
$$;

-- an internal note on the case, written by the system
create or replace function desk._grv_note(p_ticket bigint, p_body text) returns void
language sql security definer set search_path = '' as $$
  insert into desk.message (org_id, ticket_id, author_kind, author_user_id, author_name, body, internal, via)
  select t.org_id, t.id, 'agent', null, 'Automatic', left(p_body, 2000), true, 'system' from desk.ticket t where t.id = p_ticket
$$;

-- where the case has been, for the student's tracker and CampusTwin: [{name, status, due_at, done_at}]
create or replace function desk._grievance_stages(p_ticket bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'name', e ->> 'name',
      'status', case when o < x.n or t.status in ('resolved', 'closed') then 'done' else 'current' end,
      'due_at', case when o = x.n and t.status not in ('resolved', 'closed') then g.stage_due end,
      'done_at', case when o < x.n then (g.path -> (o::int) ->> 'at')::timestamptz when t.status in ('resolved', 'closed') then coalesce(t.resolved_at, t.closed_at) end)
      order by o), '[]'::jsonb)
  from desk.grievance_case g
  join desk.ticket t on t.id = g.ticket_id
  cross join lateral (select jsonb_array_length(g.path) n) x
  cross join lateral jsonb_array_elements(g.path) with ordinality p(e, o)
  where g.ticket_id = p_ticket
$$;

-- the word the student sees: Received, With the cell, Moved up, Waiting on you, Resolved, Closed
create or replace function desk._grievance_label(p_ticket bigint) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when t.status = 'closed' then 'Closed'
    when t.status = 'resolved' then 'Resolved'
    when t.status = 'waiting' then 'Waiting on you'
    when g.level > 1 then 'Moved up'
    when t.status = 'open' and t.assignee_id is null and t.first_response_at is null then 'Received'
    else 'With the cell' end
  from desk.ticket t left join desk.grievance_case g on g.ticket_id = t.id where t.id = p_ticket
$$;

-- Package B's tracker hook (0353 version kept): statutory stages, else the grievance path.
create or replace function desk._public_stages(p_ticket bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when auth.uid() is not null and not desk._ticket_visible(p_ticket) then '[]'::jsonb
              when exists (select 1 from desk.ticket t where t.id = p_ticket and t.workflow_id is null)
                   and exists (select 1 from desk.grievance_case g where g.ticket_id = p_ticket) then desk._grievance_stages(p_ticket)
              else desk._case_timeline(p_ticket) end
$$;

-- ------------------------------------------------------------ 4. the ready-made set
-- Cells, committees, forms, types and the chain for one edition. Automatic installs (campus link) skip an edition already
-- installed, so a type the institution removed does not come back; p_force (an admin's "add back") re-adds missing ones.
create or replace function desk._grievance_seed(p_org uuid, p_edition text, p_force boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_done text[]; v_he boolean := p_edition in ('college', 'university');
  v_teams jsonb; v_comms jsonb; v_types jsonb; v_chain jsonb; x jsonb; f jsonb;
  v_team bigint; v_comm bigint; v_form bigint; v_type bigint; v_name text; i int; v_sort int := 0;
  n_team int := 0; n_comm int := 0; n_type int := 0;
  v_common jsonb := '[{"key":"student_ref","label":"Student ID","kind":"student_ref"},{"key":"class_section","label":"Class","kind":"text"},{"key":"happened_on","label":"When did it happen","kind":"date"}]';
begin
  if p_edition is null or p_edition not in ('school', 'college', 'university') then raise exception 'Unknown edition'; end if;
  if not exists (select 1 from core.organisation o where o.id = p_org) then raise exception 'Organisation not found'; end if;
  insert into desk.grievance_setting (org_id) values (p_org) on conflict (org_id) do nothing;
  select gs.editions into v_done from desk.grievance_setting gs where gs.org_id = p_org for update;
  if p_edition = any (v_done) and not coalesce(p_force, false) then
    return jsonb_build_object('teams', 0, 'committees', 0, 'types', 0, 'skipped', true);
  end if;
  -- the help desk must be set up to take cases (the same rows as desk.setup)
  insert into desk.settings (org_id, display_name) select o.id, left(o.name, 200) from core.organisation o where o.id = p_org on conflict (org_id) do nothing;
  if found then
    insert into desk.category (org_id, name)
    select p_org, c from unnest(array['Fees and payments', 'Academics', 'Admissions', 'Transport', 'Login and technical', 'Facilities', 'Other']) c
    on conflict (org_id, name) do nothing;
  end if;

  if v_he then
    v_teams := '[["hod","Heads of department"],["academic","Academic office"],["exam","Examination cell"],["accounts","Accounts office"],
                 ["warden","Hostel warden"],["transport","Transport office"],["facilities","Facilities"],["dean","Dean and Registrar"],
                 ["sgrc","Student Grievance Redressal Committee (SGRC)"]]';
    if p_edition = 'university' then v_teams := v_teams || '[["ombudsperson","Ombudsperson"]]'::jsonb; end if;
    v_comms := '[["anti_ragging","anti_ragging","Anti-Ragging Committee"],["icc","icc","Internal Complaints Committee"],
                 ["sc_st","sc_st_cell","SC/ST and Equal Opportunity Cell"]]';
    v_types := '[
      {"k":"he_teaching","n":"Teaching, classes or attendance","d":"Classes not held, teaching, attendance marked wrong.","team":"academic","route":"department","x":[{"key":"subject_name","label":"Subject or teacher","kind":"text"}]},
      {"k":"he_exam","n":"Exams, marks or results","d":"Marks, results, re-evaluation, hall tickets.","team":"exam","x":[{"key":"exam","label":"Exam or subject","kind":"text"}]},
      {"k":"he_fees","n":"Fees, scholarship or refund","d":"Fee amounts, receipts, scholarships, refunds.","team":"accounts","x":[{"key":"receipt","label":"Receipt number or amount","kind":"text"}]},
      {"k":"he_hostel","n":"Hostel or mess","d":"Rooms, food, water, safety in the hostel.","team":"warden","x":[{"key":"room","label":"Hostel and room","kind":"text"}]},
      {"k":"transport","n":"Transport","d":"Bus routes, timings, behaviour on the bus.","team":"transport","x":[{"key":"route","label":"Route or stop","kind":"text"}]},
      {"k":"he_facilities","n":"Library, labs, IT or buildings","d":"Books, equipment, internet, classrooms, toilets.","team":"facilities","x":[{"key":"place","label":"Where","kind":"text"}]},
      {"k":"he_ragging","n":"Ragging","d":"Goes only to the Anti-Ragging Committee. You can file it without your name.","comm":"anti_ragging","conf":true,"anon":true,"media":true,"pri":"urgent","x":[{"key":"place","label":"Where did it happen","kind":"text"}]},
      {"k":"he_harassment","n":"Sexual harassment","d":"Goes only to the Internal Complaints Committee.","comm":"icc","conf":true,"media":true,"pri":"high","x":[{"key":"place","label":"Where did it happen","kind":"text"}]},
      {"k":"he_discrimination","n":"Caste or other discrimination","d":"Goes only to the SC/ST and Equal Opportunity Cell.","comm":"sc_st","conf":true,"pri":"high","x":[{"key":"place","label":"Where did it happen","kind":"text"}]},
      {"k":"he_other","n":"Something else","d":"Anything not listed. Goes to the Student Grievance Redressal Committee.","team":"sgrc","x":[]}]';
    v_chain := case when p_edition = 'university' then '[[2,"dean"],[3,"sgrc"],[4,"ombudsperson"]]' else '[[2,"dean"],[3,"sgrc"]]' end;
  else
    v_teams := '[["class_teacher","Class teachers"],["academic","Academic office"],["exam_school","Exam in-charge"],["office","School office"],
                 ["transport","Transport office"],["principal","Principal"],["management","Management"]]';
    v_comms := '[["principal_counsellor","generic","Principal and counsellor"],["principal_conf","generic","Principal (confidential cases)"]]';
    v_types := '[
      {"k":"sc_teaching","n":"Teaching or classes","d":"Classes, teaching, homework, attendance.","team":"academic","route":"class_teacher","x":[{"key":"subject_name","label":"Subject or teacher","kind":"text"}]},
      {"k":"sc_exam","n":"Exams or marks","d":"Marks, report cards, exam papers.","team":"exam_school","x":[{"key":"exam","label":"Exam or subject","kind":"text"}]},
      {"k":"sc_fees","n":"Fees","d":"Fee amounts, receipts, refunds.","team":"office","x":[{"key":"receipt","label":"Receipt number or amount","kind":"text"}]},
      {"k":"transport","n":"Transport","d":"Bus routes, timings, behaviour on the bus.","team":"transport","x":[{"key":"route","label":"Route or stop","kind":"text"}]},
      {"k":"sc_facilities","n":"Facilities","d":"Classrooms, toilets, water, playground, library.","team":"office","x":[{"key":"place","label":"Where","kind":"text"}]},
      {"k":"sc_bullying","n":"Bullying or safety","d":"Goes only to the principal and the counsellor. You can file it without your name.","comm":"principal_counsellor","conf":true,"anon":true,"media":true,"pri":"high","x":[{"key":"place","label":"Where did it happen","kind":"text"}]},
      {"k":"sc_harassment","n":"Sexual harassment","d":"Goes only to the principal.","comm":"principal_conf","conf":true,"media":true,"pri":"urgent","x":[{"key":"place","label":"Where did it happen","kind":"text"}]},
      {"k":"sc_discrimination","n":"Discrimination","d":"Unfair treatment because of caste, religion, gender or anything else.","team":"principal","x":[]},
      {"k":"sc_other","n":"Something else","d":"Anything not listed. Goes to the principal.","team":"principal","x":[]}]';
    v_chain := '[[2,"principal"],[3,"management"]]';
  end if;

  -- cells (ordinary): a same-named team that is not yet a cell is taken over rather than duplicated
  for x in select * from jsonb_array_elements(v_teams) loop
    if exists (select 1 from desk.team_unit tu where tu.org_id = p_org and tu.grievance_key = x ->> 0) then continue; end if;
    select tu.id into v_team from desk.team_unit tu where tu.org_id = p_org and lower(tu.name) = lower(x ->> 1) and tu.grievance_key is null limit 1;
    if v_team is not null then
      update desk.team_unit set grievance_key = x ->> 0, active = true where id = v_team;
    else
      v_name := x ->> 1;
      if exists (select 1 from desk.team_unit tu where tu.org_id = p_org and tu.name = v_name) then v_name := left(v_name, 85) || ' (grievances)'; end if;
      insert into desk.team_unit (org_id, name, grievance_key) values (p_org, v_name, x ->> 0);
      n_team := n_team + 1;
    end if;
  end loop;

  -- cells (confidential): committees; an existing statutory committee of the same kind is used
  for x in select * from jsonb_array_elements(v_comms) loop
    if exists (select 1 from desk.committee c where c.org_id = p_org and c.grievance_key = x ->> 0) then continue; end if;
    v_comm := null;
    if x ->> 1 <> 'generic' then
      select c.id into v_comm from desk.committee c where c.org_id = p_org and c.kind = x ->> 1 and c.active and c.grievance_key is null order by c.id limit 1;
    end if;
    if v_comm is null then
      select c.id into v_comm from desk.committee c where c.org_id = p_org and lower(c.name) = lower(x ->> 2) and c.grievance_key is null limit 1;
    end if;
    if v_comm is not null then
      update desk.committee set grievance_key = x ->> 0 where id = v_comm;
    else
      v_name := x ->> 2;
      if exists (select 1 from desk.committee c where c.org_id = p_org and c.name = v_name) then v_name := left(v_name, 130) || ' (grievances)'; end if;
      insert into desk.committee (org_id, name, kind, grievance_key) values (p_org, v_name, x ->> 1, x ->> 0);
      n_comm := n_comm + 1;
    end if;
  end loop;

  -- types (with their forms)
  for x in select * from jsonb_array_elements(v_types) loop
    v_sort := v_sort + 10;
    select ty.id into v_type from desk.ticket_type ty where ty.org_id = p_org and ty.grievance_key = x ->> 'k';
    if v_type is not null then
      -- a type shared by two editions (Transport; college and university) learns the new edition
      update desk.ticket_type set editions = array_append(editions, p_edition)
       where id = v_type and editions is not null and not (p_edition = any (editions));
      continue;
    end if;
    v_name := x ->> 'n';
    if exists (select 1 from desk.ticket_type ty where ty.org_id = p_org and ty.name = v_name) then v_name := left(v_name, 85) || ' (grievance)'; end if;
    insert into desk.form (org_id, name) values (p_org, left(v_name || ' (grievance form)', 120)) on conflict (org_id, name) do nothing;
    select fm.id into v_form from desk.form fm where fm.org_id = p_org and fm.name = left(v_name || ' (grievance form)', 120);
    i := 0;
    for f in select * from jsonb_array_elements(v_common || (x -> 'x')) loop
      i := i + 10;
      insert into desk.form_field (org_id, form_id, key, label, kind, required, sort)
      values (p_org, v_form, f ->> 'key', f ->> 'label', f ->> 'kind', false, i) on conflict (form_id, key) do nothing;
    end loop;
    v_team := (select tu.id from desk.team_unit tu where tu.org_id = p_org and tu.grievance_key = x ->> 'team');
    v_comm := (select c.id from desk.committee c where c.org_id = p_org and c.grievance_key = x ->> 'comm');
    insert into desk.ticket_type (org_id, name, kind, description, audience, confidential, anonymous_allowed, allow_media, form_id,
                                  default_team_id, committee_id, default_priority, public, sort, grievance_key, editions, stage_days, route_by)
    values (p_org, v_name, 'grievance', x ->> 'd', 'anyone', coalesce((x ->> 'conf')::boolean, false), coalesce((x ->> 'anon')::boolean, false),
            coalesce((x ->> 'media')::boolean, false), v_form, case when x ? 'comm' then null else v_team end, v_comm,
            coalesce(x ->> 'pri', 'normal'), false, 500 + v_sort, x ->> 'k',
            case when x ->> 'k' like 'he\_%' then array['college', 'university'] else array[p_edition] end, 7, x ->> 'route');
    n_type := n_type + 1;
  end loop;

  -- the levels above the cell
  for x in select * from jsonb_array_elements(v_chain) loop
    insert into desk.grievance_chain (org_id, edition, level, team_id)
    select p_org, p_edition, (x ->> 0)::smallint, tu.id from desk.team_unit tu where tu.org_id = p_org and tu.grievance_key = x ->> 1
    on conflict (org_id, edition, level) do nothing;
  end loop;

  update desk.grievance_setting set editions = array_append(editions, p_edition), updated_at = now()
   where org_id = p_org and not (p_edition = any (editions));
  return jsonb_build_object('teams', n_team, 'committees', n_comm, 'types', n_type);
end $$;

-- a campus linked to a Desk organisation queues the ready-made set of its edition (installed by desk.grievance_sweep)
create or replace function desk._grievance_on_link() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_ed text;
begin
  if new.product = 'desk' and new.confirmed then
    v_ed := desk._school_edition(new.school_id);
    if v_ed is not null and not exists (select 1 from desk.grievance_setting gs where gs.org_id = new.target_org and v_ed = any (gs.editions)) then
      insert into desk.grievance_seed_queue (org_id, edition) values (new.target_org, v_ed) on conflict (org_id, edition) do nothing;
    end if;
  end if;
  return null;
end $$;
drop trigger if exists grievance_seed on core.campus_link;
create trigger grievance_seed after insert or update of target_org, confirmed on core.campus_link
  for each row execute function desk._grievance_on_link();

-- ------------------------------------------------------------ 5. tickets of a grievance type
-- A type with a committee sends its tickets to that committee (the case team; confidential types are seen only there).
create or replace function desk._grievance_route() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_comm bigint;
begin
  if new.type_id is not null and new.committee_id is null then
    select ty.committee_id into v_comm from desk.ticket_type ty where ty.org_id = new.org_id and ty.id = new.type_id;
    if v_comm is not null then new.committee_id := v_comm; end if;
  end if;
  return new;
end $$;
drop trigger if exists zz_grievance_route on desk.ticket;
create trigger zz_grievance_route before insert on desk.ticket for each row execute function desk._grievance_route();

-- The stage clock stops while the case waits on the student, and starts again when a closed case is reopened.
create or replace function desk._grievance_clock() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_days int;
begin
  if new.status is not distinct from old.status or not exists (select 1 from desk.grievance_case gc where gc.ticket_id = new.id) then return null; end if;
  if new.status = 'waiting' then
    update desk.grievance_case set paused_at = coalesce(paused_at, now()) where ticket_id = new.id;
  elsif old.status = 'waiting' then
    update desk.grievance_case set stage_due = stage_due + (now() - paused_at), paused_at = null where ticket_id = new.id and paused_at is not null;
  end if;
  if old.status in ('resolved', 'closed') and new.status not in ('resolved', 'closed') then
    select ty.stage_days into v_days from desk.ticket_type ty where ty.org_id = new.org_id and ty.id = new.type_id;
    update desk.grievance_case set stage_due = now() + make_interval(days => coalesce(v_days, 7)), overdue_at = null, paused_at = null where ticket_id = new.id;
  end if;
  return null;
end $$;
drop trigger if exists zz_grievance_clock on desk.ticket;
create trigger zz_grievance_clock after update of status on desk.ticket for each row execute function desk._grievance_clock();

-- ------------------------------------------------------------ 6. moving up (hourly)
create or replace function desk.grievance_sweep() returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; q record; n int := 0; v_pos int; v_cur int; v_lvl int; v_team bigint; v_tname text; u uuid; v_main uuid; v_backup uuid;
begin
  if not pg_try_advisory_xact_lock(hashtext('desk.grievance_sweep')) then return 0; end if;
  -- ready-made sets for campuses linked since the last run
  for q in select sq.org_id, sq.edition from desk.grievance_seed_queue sq where sq.attempts < 5 order by sq.queued_at limit 20 loop
    begin
      perform desk._grievance_seed(q.org_id, q.edition, false);
      delete from desk.grievance_seed_queue where org_id = q.org_id and edition = q.edition;
    exception when others then
      update desk.grievance_seed_queue set attempts = attempts + 1, last_error = left(sqlerrm, 300) where org_id = q.org_id and edition = q.edition;
    end;
  end loop;
  for r in
    select gc.ticket_id, gc.org_id, gc.edition, gc.level, tk.team_id, tk.committee_id, tk.confidential, tk.workflow_id, coalesce(ty.stage_days, 7) as days,
           (select tu.name from desk.team_unit tu where tu.id = tk.team_id) as team_name
      from desk.grievance_case gc
      join desk.ticket tk on tk.id = gc.ticket_id
      left join desk.ticket_type ty on ty.id = tk.type_id and ty.org_id = tk.org_id
     where gc.stage_due < now() and gc.paused_at is null and tk.status not in ('resolved', 'closed', 'waiting') and tk.merged_into is null
       and desk.writable(gc.org_id)
     order by gc.stage_due limit 300
  loop
    n := n + 1;
    if r.confidential or r.committee_id is not null or r.workflow_id is not null then
      -- a committee case never leaves its committee
      if r.level <= 1 then
        for u in select distinct m.user_id from desk.committee_member m
                  where m.committee_id = r.committee_id and m.active and m.user_id is not null and m.role in ('chair', 'secretary') loop
          perform desk.notify(r.org_id, u, r.ticket_id, 'grievance_overdue');
        end loop;
        perform desk._grv_note(r.ticket_id, format('Not resolved within %s days. The committee chair has been told.', r.days));
        update desk.grievance_case set level = 2, stage_due = now() + make_interval(days => r.days),
               path = path || jsonb_build_array(jsonb_build_object('name', 'Raised with the committee chair', 'at', now()))
         where ticket_id = r.ticket_id;
      else
        -- the head of the institution learns only that a confidential case is overdue: no ticket, no detail
        select a.main_admin_user_id, a.backup_admin_user_id into v_main, v_backup from core.institution_account a where a.id = core.account_of_org(r.org_id);
        for u in select z from unnest(array[v_main, v_backup]) z where z is not null
                 union select m.user_id from core.membership m where m.org_id = r.org_id and m.role = 'owner' and m.status = 'active' loop
          perform desk.notify(r.org_id, u, null, 'grievance_conf_overdue');
        end loop;
        perform desk._grv_note(r.ticket_id, 'Still not resolved. The head of the institution has been told that a confidential case is overdue (no details of the case were shared).');
        update desk.grievance_case set level = greatest(level, 3), stage_due = null, overdue_at = now(),
               path = path || jsonb_build_array(jsonb_build_object('name', 'Raised with the head of the institution', 'at', now()))
         where ticket_id = r.ticket_id;
      end if;
      continue;
    end if;
    -- an ordinary case goes to the next level above where it is now
    select c.level into v_pos from desk.grievance_chain c where c.org_id = r.org_id and c.edition = r.edition and c.team_id = r.team_id order by c.level desc limit 1;
    v_cur := greatest(r.level, coalesce(v_pos, 1));
    v_team := null;
    select c.level, c.team_id, tu.name into v_lvl, v_team, v_tname
      from desk.grievance_chain c join desk.team_unit tu on tu.id = c.team_id and tu.org_id = c.org_id and tu.active
     where c.org_id = r.org_id and c.edition = r.edition and c.level > v_cur and c.team_id is distinct from r.team_id
     order by c.level limit 1;
    if v_team is not null then
      update desk.ticket set team_id = v_team, assignee_id = null where id = r.ticket_id;
      perform desk._grv_note(r.ticket_id, format('Not resolved within %s days with %s. Moved up to %s automatically.', r.days, coalesce(r.team_name, 'the first team'), v_tname));
      update desk.grievance_case set level = v_lvl, stage_due = now() + make_interval(days => r.days), overdue_at = null,
             path = path || jsonb_build_array(jsonb_build_object('name', 'Moved up to ' || v_tname, 'at', now()))
       where ticket_id = r.ticket_id;
      for u in (select tm.user_id from desk.team_member tm where tm.team_id = v_team limit 30)
               union (select tu.lead_user from desk.team_unit tu where tu.id = v_team and tu.lead_user is not null) loop
        perform desk.notify(r.org_id, u, r.ticket_id, 'grievance_moved_up');
      end loop;
    else
      perform desk._grv_note(r.ticket_id, format('Not resolved within %s days and there is no higher level to move it to. Marked overdue.', r.days));
      update desk.grievance_case set stage_due = null, overdue_at = now() where ticket_id = r.ticket_id;
      for u in (select l.user_id from desk._lead_users(r.org_id, r.team_id) l)
               union (select g.user_id from desk.role_grant g where g.org_id = r.org_id and g.role = 'desk_admin') loop
        perform desk.notify(r.org_id, u, r.ticket_id, 'grievance_overdue');
      end loop;
    end if;
  end loop;
  return n;
end $$;

do $c$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'desk-grievance-sweep';
    perform cron.schedule('desk-grievance-sweep', '*/5 * * * *', 'select desk.grievance_sweep();');
  end if;
exception when others then raise warning 'cron not set: %', sqlerrm;
end $c$;

-- ------------------------------------------------------------ 7. CampusTwin: the signed-in student or parent
create or replace function desk._grv_me(out me_kind text, out me_ref text, out me_name text, out me_email text, out me_student bigint, out me_guardian bigint,
                                        out me_school bigint, out me_school_name text, out me_edition text, out me_org uuid, out me_parents_ok boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint; v_stu bigint; v_gd bigint; v_acc uuid; v_org uuid; s record;
begin
  if auth.uid() is null or app.second_step_pending() or core.link_is_platform_owner() then return; end if;
  v_school := public.current_school_id();
  if v_school is null then return; end if;
  select x.id, x.name, x.org_id, x.university_id, x.institution_type into s from public.school x where x.id = v_school;
  v_stu := app.me_student();
  if v_stu is not null and exists (select 1 from public.student st where st.id = v_stu and st.school_id = v_school) then
    me_kind := 'student'; me_student := v_stu; me_ref := 'campustwin:student:' || v_stu;
    select st.full_name into me_name from public.student st where st.id = v_stu;
  else
    v_gd := app.my_guardian_id();
    if v_gd is not null and exists (select 1 from public.guardian gd where gd.id = v_gd and gd.school_id = v_school) then
      me_kind := 'parent'; me_guardian := v_gd; me_ref := 'campustwin:guardian:' || v_gd;
      select gd.full_name into me_name from public.guardian gd where gd.id = v_gd;
    end if;
  end if;
  if me_kind is null then return; end if;
  select u.email into me_email from auth.users u where u.id = auth.uid();
  me_school := v_school; me_school_name := s.name;
  me_edition := case when s.university_id is not null or s.institution_type = 'university' then 'university'
                     when s.institution_type = 'college' then 'college' else 'school' end;
  v_acc := core.account_of_org(s.org_id);
  if v_acc is not null then v_org := core.campus_org_pref(v_acc, 'desk', v_school); end if;     -- the confirmed link only
  if v_org is not null and desk.subscribed(v_org) then me_org := v_org; end if;
  -- students always; parents in schools, and in colleges / universities only when the institution allows
  me_parents_ok := me_kind = 'student' or me_edition = 'school' or coalesce((select gs.parents_higher_ed from desk.grievance_setting gs where gs.org_id = me_org), false);
end $$;

-- grievance types this person may use here
create or replace function desk._grv_types(p_org uuid, p_edition text, p_kind text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', ty.id, 'name', ty.name, 'description', ty.description, 'confidential', ty.confidential, 'anonymous_allowed', ty.anonymous_allowed,
    'allow_media', ty.allow_media, 'stage_days', ty.stage_days,
    'fields', coalesce((select jsonb_agg(jsonb_build_object('key', f.key, 'label', f.label, 'kind', f.kind, 'required', f.required, 'options', f.options, 'help', f.help) order by f.sort, f.id)
                          from desk.form_field f where f.form_id = ty.form_id and f.active and f.kind not in ('file', 'student_ref') and f.key <> 'class_section'), '[]'::jsonb))
    order by ty.sort, ty.name), '[]'::jsonb)
  from desk.ticket_type ty
  where ty.org_id = p_org and ty.active and ty.kind = 'grievance' and (ty.editions is null or p_edition = any (ty.editions)) and ty.audience in ('anyone', p_kind)
$$;

create or replace function public.grievance_home() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c record; v_types jsonb;
begin
  select * into c from desk._grv_me();
  if c.me_kind is null then return jsonb_build_object('can', false); end if;
  if c.me_org is null then return jsonb_build_object('can', true, 'on', false, 'kind', c.me_kind); end if;
  if not c.me_parents_ok then return jsonb_build_object('can', true, 'on', false, 'kind', c.me_kind, 'reason', 'parents'); end if;
  v_types := desk._grv_types(c.me_org, c.me_edition, c.me_kind);
  if jsonb_array_length(v_types) = 0 then return jsonb_build_object('can', true, 'on', false, 'kind', c.me_kind); end if;
  return jsonb_build_object('can', true, 'on', true, 'kind', c.me_kind, 'edition', c.me_edition, 'writable', desk.writable(c.me_org),
    'reopen_days', coalesce((select s.reopen_days from desk.settings s where s.org_id = c.me_org), 7),
    'types', v_types,
    'children', case when c.me_kind = 'parent' then coalesce((
        select jsonb_agg(jsonb_build_object('id', st.id, 'name', st.full_name) order by st.full_name)
          from public.guardian_student gs join public.student st on st.id = gs.student_id
         where gs.guardian_id = c.me_guardian and st.school_id = c.me_school and coalesce(st.status, 'active') = 'active'), '[]'::jsonb) end,
    'rows', coalesce((
        select jsonb_agg(jsonb_build_object('ref', t.ref, 'subject', t.subject, 'type', ty.name, 'status', t.status, 'label', desk._grievance_label(t.id),
                                            'created_at', t.created_at, 'updated_at', t.updated_at) order by t.created_at desc, t.id desc)
          from (select x.* from desk.ticket x join desk.grievance_case gc on gc.ticket_id = x.id
                 where x.org_id = c.me_org and x.requester_person_ref = c.me_ref and x.merged_into is null
                 order by x.created_at desc, x.id desc limit 50) t
          left join desk.ticket_type ty on ty.id = t.type_id and ty.org_id = t.org_id), '[]'::jsonb));
end $$;

-- p_in: {type_id, subject, description, answers {key: value}, anonymous, student_id (a parent's child)}; p_idem: one-time key from the form.
-- Returns {ref, anonymous, token (anonymous only: the private tracking link, shown once)}.
create or replace function public.grievance_new(p_in jsonb, p_idem text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c record; ty desk.ticket_type; v_anon boolean; v_stu bigint; v_answers jsonb; r jsonb; v_tid bigint; tk desk.ticket;
  v_sec bigint; v_year bigint; v_class text; v_no text; v_staff bigint; v_user uuid; v_team bigint; v_dept bigint; v_cell text; u uuid; v_dup desk.ticket;
begin
  select * into c from desk._grv_me();
  if c.me_kind is null then raise exception 'Only students and parents can raise grievances here'; end if;
  if c.me_org is null then raise exception 'Your institution has not set up grievances yet'; end if;
  if not c.me_parents_ok then raise exception 'Your institution takes grievances from students only'; end if;
  if p_idem is null or char_length(p_idem) not between 8 and 100 then raise exception 'Please reload the page and try again'; end if;
  if jsonb_typeof(p_in) is distinct from 'object' then raise exception 'Fill in the form'; end if;
  v_anon := coalesce((p_in ->> 'anonymous')::boolean, false);
  select * into ty from desk.ticket_type x where x.org_id = c.me_org and x.id = nullif(p_in ->> 'type_id', '')::bigint and x.active and x.kind = 'grievance'
     and (x.editions is null or c.me_edition = any (x.editions)) and x.audience in ('anyone', c.me_kind);
  if ty.id is null then raise exception 'Choose what your grievance is about'; end if;
  if v_anon and not ty.anonymous_allowed then raise exception 'This kind of grievance cannot be filed without your name'; end if;
  if nullif(btrim(p_in ->> 'subject'), '') is null then raise exception 'Add a short subject'; end if;
  if nullif(btrim(p_in ->> 'description'), '') is null then raise exception 'Say what happened'; end if;
  -- a double submit makes one case
  select * into v_dup from desk.ticket x where x.org_id = c.me_org and x.source_product = 'campustwin' and x.source_ref = 'grv:' || p_idem;
  if v_dup.id is not null then
    return jsonb_build_object('ref', v_dup.ref, 'anonymous', v_dup.anonymous, 'token', case when v_dup.anonymous then v_dup.public_token end);
  end if;
  v_answers := case when jsonb_typeof(p_in -> 'answers') = 'object' then (p_in -> 'answers') - 'student_ref' - 'class_section' else '{}'::jsonb end;

  if not v_anon then
    if not desk.rate_hit('grv:' || c.me_ref, 5, 3600) then raise exception 'You have raised several grievances in the last hour. Please wait a little.'; end if;
    -- the student it is about (a parent picks the child; one child is picked for them)
    if c.me_kind = 'student' then v_stu := c.me_student;
    else
      v_stu := nullif(p_in ->> 'student_id', '')::bigint;
      if v_stu is null then
        select min(gs.student_id) into v_stu from public.guardian_student gs join public.student st on st.id = gs.student_id
         where gs.guardian_id = c.me_guardian and st.school_id = c.me_school having count(*) = 1;
      end if;
      if v_stu is null or not exists (select 1 from public.guardian_student gs join public.student st on st.id = gs.student_id
                                       where gs.guardian_id = c.me_guardian and gs.student_id = v_stu and st.school_id = c.me_school) then
        raise exception 'Choose which child this is about';
      end if;
    end if;
    select coalesce(st.university_reg_no, st.admission_no) into v_no from public.student st where st.id = v_stu;
    select e.section_id, e.academic_year_id, btrim(coalesce(cl.name, '') || ' ' || coalesce(sc.name, '')) into v_sec, v_year, v_class
      from public.student_enrollment e join public.section sc on sc.id = e.section_id left join public.class cl on cl.id = sc.class_id
     where e.student_id = v_stu and e.status = 'active' order by e.academic_year_id desc, e.id desc limit 1;
    if v_no is not null then v_answers := v_answers || jsonb_build_object('student_ref', left(v_no, 40)); end if;
    if nullif(v_class, '') is not null then v_answers := v_answers || jsonb_build_object('class_section', left(v_class, 300)); end if;
  else
    -- per campus, never per person (a per-person counter would tie the case to the login)
    if not desk.rate_hit('grv-anon:' || c.me_school, 30, 3600) then raise exception 'Many grievances were filed here in the last hour. Please try again a little later.'; end if;
    -- from here on the case is made with no trace of who is signed in: no person, no audit actor, no address or device
    perform set_config('request.jwt.claims', '', true);
    perform set_config('request.jwt.claim.sub', '', true);
    perform set_config('request.headers', '{}', true);
  end if;

  r := desk._create_ticket(c.me_org, jsonb_build_object(
         'source', 'api', 'source_product', 'campustwin', 'source_ref', 'grv:' || p_idem, 'type_id', ty.id, 'kind', 'grievance',
         'subject', left(btrim(p_in ->> 'subject'), 200), 'description', left(btrim(p_in ->> 'description'), 8000),
         'answers', v_answers, 'anonymous', v_anon, 'campus_ref', left(c.me_school_name, 100),
         'requester', case when v_anon then jsonb_build_object('kind', c.me_kind)
                           else jsonb_build_object('name', coalesce(c.me_name, 'Requester'), 'email', c.me_email, 'person_ref', c.me_ref, 'kind', c.me_kind, 'verified', true) end), null);
  v_tid := (r ->> 'id')::bigint;
  update desk.ticket set campus_id = c.me_school where id = v_tid and campus_id is distinct from c.me_school;

  -- the student's own head of department / class teacher, when that person handles grievances in Desk (named cases only)
  if not v_anon and ty.route_by is not null and v_sec is not null then
    if ty.route_by = 'department' then
      select p.department_id into v_dept from public.section sc join public.class cl on cl.id = sc.class_id join public.programme p on p.id = cl.programme_id
       where sc.id = v_sec;
      select sp.staff_id into v_staff from public.staff_position sp join public.position_title pt on pt.id = sp.title_id
       where sp.department_id = v_dept and pt.access_type = 'dept_head' and sp.school_id = c.me_school
         and sp.starts_on <= (now() at time zone 'Asia/Kolkata')::date and (sp.ends_on is null or sp.ends_on >= (now() at time zone 'Asia/Kolkata')::date)
       order by sp.acting, sp.starts_on desc limit 1;
      v_cell := 'hod';
    else
      select ta.staff_id into v_staff from public.teacher_allotment ta where ta.section_id = v_sec and ta.academic_year_id = v_year and ta.is_class_teacher limit 1;
      v_cell := 'class_teacher';
    end if;
    if v_staff is not null then
      select pm.user_id into v_user from public.person_membership pm where pm.staff_id = v_staff and pm.user_id is not null order by pm.id limit 1;
      select tm.team_id into v_team from desk.team_member tm join desk.team_unit tu on tu.id = tm.team_id
       where tu.org_id = c.me_org and tu.grievance_key = v_cell and tu.active and tm.user_id = v_user limit 1;
      if v_team is not null then update desk.ticket set team_id = v_team, assignee_id = v_user where id = v_tid; end if;
    end if;
  end if;

  select * into tk from desk.ticket where id = v_tid;
  insert into desk.grievance_case (ticket_id, org_id, edition, filed_by, stage_due, path)
  values (tk.id, tk.org_id, c.me_edition, c.me_kind, now() + make_interval(days => ty.stage_days),
          jsonb_build_array(jsonb_build_object('name', coalesce((select cm.name from desk.committee cm where cm.id = tk.committee_id),
                                                                (select tu.name from desk.team_unit tu where tu.id = tk.team_id), 'The institution'), 'at', now())))
  on conflict (ticket_id) do nothing;
  -- tell the cell (Desk tells a team lead itself; committee members and the team's members are told here)
  for u in (select m.user_id from desk.committee_member m where m.committee_id = tk.committee_id and m.active and m.user_id is not null and m.role in ('chair', 'member', 'secretary'))
           union (select tm.user_id from desk.team_member tm where tm.team_id = tk.team_id and tk.committee_id is null limit 30) loop
    if u is distinct from tk.assignee_id then perform desk.notify(tk.org_id, u, tk.id, 'new_in_queue'); end if;
  end loop;
  return jsonb_build_object('ref', tk.ref, 'anonymous', tk.anonymous, 'token', case when tk.anonymous then tk.public_token end);
end $$;

-- one of the person's own named grievances (anonymous ones are reachable only through their private link)
create or replace function desk._grv_mine(p_ref text) returns desk.ticket
language plpgsql stable security definer set search_path = '' as $$
declare c record; t desk.ticket;
begin
  select * into c from desk._grv_me();
  if c.me_kind is null or c.me_org is null then return null; end if;
  select x.* into t from desk.ticket x join desk.grievance_case gc on gc.ticket_id = x.id
   where x.org_id = c.me_org and x.ref = desk.ref_normalize(p_ref) and x.requester_person_ref = c.me_ref and x.merged_into is null;
  return t;
end $$;

create or replace function public.grievance_get(p_ref text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t desk.ticket; g desk.grievance_case;
begin
  t := desk._grv_mine(p_ref);
  if t.id is null then return null; end if;
  select * into g from desk.grievance_case where ticket_id = t.id;
  return (desk.track_get(t.public_token) - 'org' - 'stages' - 'timeline') || jsonb_build_object(
    'label', desk._grievance_label(t.id), 'level', g.level, 'stage_due', case when t.status in ('resolved', 'closed') then null else g.stage_due end,
    'stages', desk._grievance_stages(t.id), 'token', t.public_token);
end $$;

-- a reply (on a resolved case inside the reopen window it reopens the case). Returns null when done, else a message.
create or replace function public.grievance_reply(p_ref text, p_body text) returns text
language plpgsql security definer set search_path = '' as $$
declare t desk.ticket;
begin
  t := desk._grv_mine(p_ref);
  if t.id is null then return 'Grievance not found.'; end if;
  if nullif(btrim(p_body), '') is null then return 'Write your message.'; end if;
  if not desk.rate_hit('grv-reply:' || t.requester_person_ref, 30, 3600) then return 'Too many messages just now. Please wait a little.'; end if;
  perform desk.track_reply(t.public_token, left(btrim(p_body), 8000), null);
  return null;
exception when others then
  return sqlerrm;
end $$;

-- ------------------------------------------------------------ 8. Desk: settings
create or replace function desk.grievance_config(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not desk.has_role(p_org, 'viewer') then null else jsonb_build_object(
    'editions', coalesce((select gs.editions from desk.grievance_setting gs where gs.org_id = p_org), '{}'),
    'served', coalesce((select jsonb_agg(distinct desk._school_edition(x)) from unnest(core.org_served_campuses(p_org, 'desk')) x), '[]'::jsonb),
    'parents_higher_ed', coalesce((select gs.parents_higher_ed from desk.grievance_setting gs where gs.org_id = p_org), false),
    'pending', exists (select 1 from desk.grievance_seed_queue sq where sq.org_id = p_org),
    'chain', coalesce((select jsonb_agg(jsonb_build_object('edition', c.edition, 'level', c.level, 'team_id', c.team_id, 'team', tu.name) order by c.edition, c.level)
                         from desk.grievance_chain c join desk.team_unit tu on tu.id = c.team_id where c.org_id = p_org), '[]'::jsonb),
    'types', coalesce((select jsonb_agg(jsonb_build_object('id', ty.id, 'name', ty.name, 'active', ty.active, 'confidential', ty.confidential,
                                  'anonymous_allowed', ty.anonymous_allowed, 'stage_days', ty.stage_days, 'editions', ty.editions,
                                  'team', (select tu.name from desk.team_unit tu where tu.id = ty.default_team_id),
                                  'committee', (select cm.name from desk.committee cm where cm.id = ty.committee_id),
                                  'route_by', ty.route_by) order by ty.sort, ty.name)
                         from desk.ticket_type ty where ty.org_id = p_org and ty.kind = 'grievance'), '[]'::jsonb),
    'open', (select count(*) from desk.grievance_case gc join desk.ticket t on t.id = gc.ticket_id
              where gc.org_id = p_org and t.status not in ('resolved', 'closed') and desk._ticket_visible(t.id)),
    'overdue', (select count(*) from desk.grievance_case gc join desk.ticket t on t.id = gc.ticket_id
                 where gc.org_id = p_org and t.status not in ('resolved', 'closed') and gc.overdue_at is not null and desk._ticket_visible(t.id))) end
$$;

create or replace function desk.grievance_chain_set(p_org uuid, p_edition text, p_level integer, p_team bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not desk.has_role(p_org, 'desk_admin') then raise exception 'Only a desk admin can change this'; end if;
  if p_edition not in ('school', 'college', 'university') then raise exception 'Choose school, college or university'; end if;
  if p_level is null or p_level not between 2 and 6 then raise exception 'Levels go from 2 to 6'; end if;
  if p_team is null then
    delete from desk.grievance_chain where org_id = p_org and edition = p_edition and level = p_level;
    return;
  end if;
  if not exists (select 1 from desk.team_unit tu where tu.org_id = p_org and tu.id = p_team and tu.active) then raise exception 'That team does not exist'; end if;
  insert into desk.grievance_chain (org_id, edition, level, team_id) values (p_org, p_edition, p_level, p_team)
  on conflict (org_id, edition, level) do update set team_id = excluded.team_id;
end $$;

create or replace function desk.grievance_settings_set(p_org uuid, p_parents_higher_ed boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not desk.has_role(p_org, 'desk_admin') then raise exception 'Only a desk admin can change this'; end if;
  insert into desk.grievance_setting (org_id, parents_higher_ed, updated_by) values (p_org, coalesce(p_parents_higher_ed, false), auth.uid())
  on conflict (org_id) do update set parents_higher_ed = excluded.parents_higher_ed, updated_by = excluded.updated_by, updated_at = now();
end $$;

-- a desk admin installs (or adds back) the ready-made set for every edition of the campuses this help desk serves
create or replace function desk.grievance_install(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_ed text; r jsonb; n_team int := 0; n_comm int := 0; n_type int := 0;
begin
  if not desk.has_role(p_org, 'desk_admin') then raise exception 'Only a desk admin can install the grievance set'; end if;
  if cardinality(core.org_served_campuses(p_org, 'desk')) = 0 then
    raise exception 'Link this help desk to a campus first (Settings, Campus links), so the right set for a school, college or university is used';
  end if;
  for v_ed in select distinct desk._school_edition(x) from unnest(core.org_served_campuses(p_org, 'desk')) x loop
    r := desk._grievance_seed(p_org, v_ed, true);
    n_team := n_team + (r ->> 'teams')::int; n_comm := n_comm + (r ->> 'committees')::int; n_type := n_type + (r ->> 'types')::int;
  end loop;
  return jsonb_build_object('teams', n_team, 'committees', n_comm, 'types', n_type);
end $$;

-- ------------------------------------------------------------ 9. row rules on the new ticket table, grants
select desk.cover_ticket_tables();

revoke all on function desk._school_edition(bigint), desk._grv_note(bigint, text), desk._grievance_stages(bigint), desk._grievance_label(bigint),
  desk._grievance_seed(uuid, text, boolean), desk._grievance_on_link(), desk._grievance_route(), desk._grievance_clock(), desk.grievance_sweep(),
  desk._grv_me(), desk._grv_types(uuid, text, text), desk._grv_mine(text) from public, anon, authenticated;
grant execute on function desk.grievance_sweep() to service_role;
revoke all on function desk._public_stages(bigint) from public, anon;
grant execute on function desk._public_stages(bigint) to authenticated, service_role;
revoke all on function desk.grievance_config(uuid), desk.grievance_chain_set(uuid, text, integer, bigint), desk.grievance_settings_set(uuid, boolean),
  desk.grievance_install(uuid) from public, anon;
grant execute on function desk.grievance_config(uuid), desk.grievance_chain_set(uuid, text, integer, bigint), desk.grievance_settings_set(uuid, boolean),
  desk.grievance_install(uuid) to authenticated, service_role;
revoke all on function public.grievance_home(), public.grievance_new(jsonb, text), public.grievance_get(text), public.grievance_reply(text, text) from public, anon;
grant execute on function public.grievance_home(), public.grievance_new(jsonb, text), public.grievance_get(text), public.grievance_reply(text, text) to authenticated;

-- ------------------------------------------------------------ 10. every Desk organisation linked to a campus today
do $b$
declare r record;
begin
  for r in select l.target_org, l.school_id from core.campus_link l where l.product = 'desk' and l.confirmed order by l.set_at, l.school_id loop
    perform desk._grievance_seed(r.target_org, desk._school_edition(r.school_id), false);
  end loop;
end $b$;

notify pgrst, 'reload schema';
commit;

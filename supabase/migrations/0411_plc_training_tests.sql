-- 0411: Eternity Placement, package E (2/3): training programmes and mock tests.
--   plc.training / training_session / enrolment / training_attendance / training_certificate
--     programmes (aptitude, soft skills, coding, interview prep, company specific), sessions with a rotating QR code for attendance,
--     enrolment with capacity and waitlist, manual or QR attendance, certificates with a public verify token (/t/<token>).
--   plc.question_bank / test / test_question / test_attempt
--     mock tests: the answer key never leaves the database for students (column grants + definer functions), questions and
--     options shuffled by a per-attempt seed, server-side timer (answers after the deadline are refused), auto-finish by pg_cron,
--     negative marking, topic-wise analysis, opt-in leaderboard. Practice only: no proctoring.
--   Reports: test summary, per-question correct rate, training report (placement rate of trained vs untrained, descriptive only).
-- Needs 0400 (A) and 0402 (B). Idempotent.
begin;

create temp table _e2_before on commit drop as select oid from pg_proc where pronamespace = 'plc'::regnamespace;

-- ------------------------------------------------------------------ helpers (own names)
-- office may manage training and tests: tpo_head or coordinator (owner included by has_role)
create or replace function plc._e_manage(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(plc.has_role(p_org, 'owner') or plc.has_role(p_org, 'tpo_head') or plc.has_role(p_org, 'coordinator'), false)
$$;
-- any office role (viewer, faculty coordinator too): read-only screens
create or replace function plc._e_office(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select plc.role(p_org) is not null
$$;

-- ------------------------------------------------------------------ training
create table if not exists plc.training (
  id                 bigint generated always as identity primary key,
  org_id             uuid not null references core.organisation(id) on delete cascade,
  name               text not null check (char_length(btrim(name)) between 1 and 120),
  kind               text not null check (kind in ('aptitude', 'soft_skills', 'coding', 'interview_prep', 'company_specific', 'other')),
  company_id         bigint,
  trainer            text check (trainer is null or char_length(trainer) <= 120),
  description        text check (description is null or char_length(description) <= 4000),
  mode               text not null default 'in_person' check (mode in ('in_person', 'online', 'hybrid')),
  venue_or_link      text check (venue_or_link is null or char_length(venue_or_link) <= 300),
  starts_on          date,
  ends_on            date,
  schedule           text check (schedule is null or char_length(schedule) <= 300),
  capacity           integer check (capacity is null or capacity between 1 and 10000),
  audience           jsonb not null default '{}'::jsonb check (jsonb_typeof(audience) = 'object'),
  min_attendance_pct integer not null default 75 check (min_attendance_pct between 0 and 100),
  certificate        boolean not null default true,
  self_enrol         boolean not null default true,
  status             text not null default 'planned' check (status in ('planned', 'open', 'ongoing', 'completed', 'cancelled')),
  created_by         uuid default auth.uid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check (ends_on is null or starts_on is null or ends_on >= starts_on),
  unique (org_id, id)
);
create index if not exists plc_training_org on plc.training (org_id, status, starts_on desc);

create table if not exists plc.training_session (
  id          bigint generated always as identity primary key,
  org_id      uuid not null,
  training_id bigint not null,
  starts_at   timestamptz not null,
  ends_at     timestamptz not null,
  topic       text check (topic is null or char_length(topic) <= 200),
  qr_code     text unique,
  qr_until    timestamptz,
  created_at  timestamptz not null default now(),
  check (ends_at > starts_at),
  unique (org_id, id),
  foreign key (org_id, training_id) references plc.training (org_id, id) on delete cascade
);
create index if not exists plc_training_session_t on plc.training_session (training_id, starts_at);

create table if not exists plc.enrolment (
  id          bigint generated always as identity primary key,
  org_id      uuid not null,
  training_id bigint not null,
  student_id  bigint not null,
  status      text not null default 'enrolled' check (status in ('enrolled', 'waitlisted', 'withdrawn', 'completed')),
  by_office   boolean not null default false,
  enrolled_at timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (training_id, student_id),
  foreign key (org_id, training_id) references plc.training (org_id, id) on delete cascade,
  foreign key (student_id) references plc.student (id) on delete cascade
);
create index if not exists plc_enrolment_student on plc.enrolment (org_id, student_id);

create table if not exists plc.training_attendance (
  org_id     uuid not null,
  session_id bigint not null,
  student_id bigint not null,
  present    boolean not null default true,
  how        text not null default 'manual' check (how in ('manual', 'qr')),
  marked_by  uuid default auth.uid(),
  at         timestamptz not null default now(),
  primary key (session_id, student_id),
  foreign key (org_id, session_id) references plc.training_session (org_id, id) on delete cascade,
  foreign key (student_id) references plc.student (id) on delete cascade
);
create index if not exists plc_training_att_student on plc.training_attendance (org_id, student_id);

create table if not exists plc.training_certificate (
  id          bigint generated always as identity primary key,
  org_id      uuid not null,
  training_id bigint not null,
  student_id  bigint not null,
  token       text not null unique default encode(extensions.gen_random_bytes(16), 'hex'),
  attendance_pct integer,
  issued_at   timestamptz not null default now(),
  revoked_at  timestamptz,
  revoked_reason text check (revoked_reason is null or char_length(revoked_reason) <= 300),
  unique (training_id, student_id),
  foreign key (org_id, training_id) references plc.training (org_id, id) on delete cascade,
  foreign key (student_id) references plc.student (id) on delete cascade
);

-- ------------------------------------------------------------------ question bank and tests
create table if not exists plc.question_bank (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  topic       text not null check (char_length(btrim(topic)) between 1 and 60),
  kind        text not null default 'single' check (kind in ('single', 'multi', 'numeric', 'true_false')),
  body        text not null check (char_length(btrim(body)) between 1 and 4000),
  options     jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) <= 8),
  answer      jsonb not null,
  explanation text check (explanation is null or char_length(explanation) <= 2000),
  marks       numeric(5,2) not null default 1 check (marks > 0 and marks <= 100),
  difficulty  text not null default 'medium' check (difficulty in ('easy', 'medium', 'hard')),
  active      boolean not null default true,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (org_id, id)
);
create index if not exists plc_qb_org on plc.question_bank (org_id, topic) where active;

create table if not exists plc.test (
  id               bigint generated always as identity primary key,
  org_id           uuid not null references core.organisation(id) on delete cascade,
  title            text not null check (char_length(btrim(title)) between 1 and 120),
  kind             text not null default 'aptitude' check (kind in ('aptitude', 'technical', 'verbal', 'coding_mcq', 'company_specific', 'mixed')),
  description      text check (description is null or char_length(description) <= 2000),
  training_id      bigint,
  duration_min     integer not null default 30 check (duration_min between 1 and 300),
  negative_marking numeric(4,2) not null default 0 check (negative_marking between 0 and 1),
  pass_mark        numeric(6,2) check (pass_mark is null or pass_mark >= 0),
  opens_at         timestamptz,
  closes_at        timestamptz,
  max_attempts     integer not null default 1 check (max_attempts between 1 and 10),
  shuffle          boolean not null default true,
  leaderboard      boolean not null default false,
  show_key_after_close boolean not null default true,
  audience         jsonb not null default '{}'::jsonb check (jsonb_typeof(audience) = 'object'),
  status           text not null default 'draft' check (status in ('draft', 'published', 'closed')),
  created_by       uuid default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (closes_at is null or opens_at is null or closes_at > opens_at),
  unique (org_id, id),
  foreign key (org_id, training_id) references plc.training (org_id, id) on delete set null (training_id)
);
create index if not exists plc_test_org on plc.test (org_id, status, opens_at desc);

create table if not exists plc.test_question (
  org_id      uuid not null,
  test_id     bigint not null,
  question_id bigint not null,
  seq         integer not null check (seq between 1 and 500),
  primary key (test_id, question_id),
  foreign key (org_id, test_id) references plc.test (org_id, id) on delete cascade,
  foreign key (org_id, question_id) references plc.question_bank (org_id, id) on delete restrict
);

create table if not exists plc.test_attempt (
  id           bigint generated always as identity primary key,
  org_id       uuid not null,
  test_id      bigint not null,
  student_id   bigint not null,
  attempt_no   integer not null default 1,
  seed         integer not null default (floor(random() * 2000000000))::int,
  started_at   timestamptz not null default now(),
  deadline_at  timestamptz not null,
  submitted_at timestamptz,
  status       text not null default 'in_progress' check (status in ('in_progress', 'submitted', 'timed_out')),
  answers      jsonb not null default '{}'::jsonb check (jsonb_typeof(answers) = 'object' and pg_column_size(answers) <= 65536),
  score        numeric(8,2),
  max_score    numeric(8,2),
  correct      integer,
  wrong        integer,
  skipped      integer,
  passed       boolean,
  by_topic     jsonb,
  marked       jsonb,
  on_board     boolean not null default false,
  unique (test_id, student_id, attempt_no),
  foreign key (org_id, test_id) references plc.test (org_id, id) on delete cascade,
  foreign key (student_id) references plc.student (id) on delete cascade
);
create index if not exists plc_attempt_student on plc.test_attempt (org_id, student_id, test_id);
create index if not exists plc_attempt_open on plc.test_attempt (deadline_at) where status = 'in_progress';
create unique index if not exists plc_attempt_one_open on plc.test_attempt (test_id, student_id) where status = 'in_progress';

-- ------------------------------------------------------------------ row security and grants
alter table plc.training enable row level security;
alter table plc.training_session enable row level security;
alter table plc.enrolment enable row level security;
alter table plc.training_attendance enable row level security;
alter table plc.training_certificate enable row level security;
alter table plc.question_bank enable row level security;
alter table plc.test enable row level security;
alter table plc.test_question enable row level security;
alter table plc.test_attempt enable row level security;

drop policy if exists training_read on plc.training;
create policy training_read on plc.training for select to authenticated
  using (plc._e_office(org_id) or (status <> 'planned' and status <> 'cancelled' and plc.my_student(org_id) is not null)
         or exists (select 1 from plc.enrolment e where e.training_id = training.id and e.student_id = plc.my_student(training.org_id)));
drop policy if exists training_session_read on plc.training_session;
create policy training_session_read on plc.training_session for select to authenticated
  using (plc._e_office(org_id) or exists (select 1 from plc.enrolment e where e.training_id = training_session.training_id and e.student_id = plc.my_student(org_id) and e.status in ('enrolled', 'completed')));
drop policy if exists enrolment_read on plc.enrolment;
create policy enrolment_read on plc.enrolment for select to authenticated
  using (student_id = plc.my_student(org_id) or (plc._e_office(org_id) and plc._stu_visible(org_id, student_id)));
drop policy if exists training_attendance_read on plc.training_attendance;
create policy training_attendance_read on plc.training_attendance for select to authenticated
  using (student_id = plc.my_student(org_id) or (plc._e_office(org_id) and plc._stu_visible(org_id, student_id)));
drop policy if exists training_certificate_read on plc.training_certificate;
create policy training_certificate_read on plc.training_certificate for select to authenticated
  using (student_id = plc.my_student(org_id) or (plc._e_office(org_id) and plc._stu_visible(org_id, student_id)));
drop policy if exists question_bank_read on plc.question_bank;
create policy question_bank_read on plc.question_bank for select to authenticated using (plc._e_manage(org_id));
drop policy if exists test_read on plc.test;
create policy test_read on plc.test for select to authenticated
  using (plc._e_office(org_id) or (status <> 'draft' and plc.my_student(org_id) is not null));
drop policy if exists test_question_read on plc.test_question;
create policy test_question_read on plc.test_question for select to authenticated using (plc._e_manage(org_id));
drop policy if exists test_attempt_read on plc.test_attempt;
create policy test_attempt_read on plc.test_attempt for select to authenticated
  using (student_id = plc.my_student(org_id) or (plc._e_office(org_id) and plc._stu_visible(org_id, student_id)));

revoke all on plc.training, plc.training_session, plc.enrolment, plc.training_attendance, plc.training_certificate,
              plc.question_bank, plc.test, plc.test_question, plc.test_attempt from public, anon, authenticated;
grant select on plc.training, plc.enrolment, plc.training_attendance, plc.test to authenticated;
grant select (id, org_id, training_id, starts_at, ends_at, topic, created_at) on plc.training_session to authenticated;   -- QR codes only through the office function
grant select (id, org_id, training_id, student_id, attendance_pct, issued_at, revoked_at, revoked_reason, token) on plc.training_certificate to authenticated;
-- the answer key and explanation are never selectable; the office edits them through qb_get / qb_save
grant select (id, org_id, topic, kind, body, options, marks, difficulty, active, created_at, updated_at) on plc.question_bank to authenticated;
grant select on plc.test_question to authenticated;
-- answers jsonb is the student's own answers (no key); scores appear after submission
grant select (id, org_id, test_id, student_id, attempt_no, started_at, deadline_at, submitted_at, status, score, max_score, correct, wrong, skipped, passed, by_topic, on_board) on plc.test_attempt to authenticated;
grant select, insert, update, delete on plc.training, plc.training_session, plc.enrolment, plc.training_attendance, plc.training_certificate,
              plc.question_bank, plc.test, plc.test_question, plc.test_attempt to service_role;
grant usage, select on all sequences in schema plc to service_role;

-- ------------------------------------------------------------------ audience: {"programmes":[..], "branches":[..], "batch_years":[..], "campuses":[..]}; empty = all students
create or replace function plc._e_in_audience(p_aud jsonb, p_student bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from plc.student s where s.id = p_student
    and (coalesce(jsonb_array_length(p_aud -> 'programmes'), 0) = 0 or p_aud -> 'programmes' ? s.programme)
    and (coalesce(jsonb_array_length(p_aud -> 'branches'), 0) = 0 or p_aud -> 'branches' ? s.branch)
    and (coalesce(jsonb_array_length(p_aud -> 'campuses'), 0) = 0 or p_aud -> 'campuses' ? s.campus)
    and (coalesce(jsonb_array_length(p_aud -> 'batch_years'), 0) = 0 or p_aud -> 'batch_years' @> to_jsonb(s.batch_year)))
$$;

create or replace function plc._e_audience(p jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'programmes', (select jsonb_agg(distinct btrim(x)) from jsonb_array_elements_text(case when jsonb_typeof(p -> 'programmes') = 'array' then p -> 'programmes' end) x where btrim(x) <> ''),
    'branches',   (select jsonb_agg(distinct btrim(x)) from jsonb_array_elements_text(case when jsonb_typeof(p -> 'branches') = 'array' then p -> 'branches' end) x where btrim(x) <> ''),
    'campuses',   (select jsonb_agg(distinct btrim(x)) from jsonb_array_elements_text(case when jsonb_typeof(p -> 'campuses') = 'array' then p -> 'campuses' end) x where btrim(x) <> ''),
    'batch_years',(select jsonb_agg(distinct x::int) from jsonb_array_elements_text(case when jsonb_typeof(p -> 'batch_years') = 'array' then p -> 'batch_years' end) x where x ~ '^[0-9]{4}$')))
$$;

-- ------------------------------------------------------------------ training: office
create or replace function plc.training_save(p_org uuid, p_id bigint, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not plc._e_manage(p_org) then raise exception 'Only the placement office can manage training'; end if;
  if p_id is null then
    insert into plc.training (org_id, name, kind, company_id, trainer, description, mode, venue_or_link, starts_on, ends_on, schedule, capacity, audience, min_attendance_pct, certificate, self_enrol, status)
    values (p_org, btrim(p ->> 'name'), coalesce(nullif(p ->> 'kind', ''), 'aptitude'), nullif(p ->> 'company_id', '')::bigint, nullif(btrim(p ->> 'trainer'), ''),
            nullif(btrim(p ->> 'description'), ''), coalesce(nullif(p ->> 'mode', ''), 'in_person'), nullif(btrim(p ->> 'venue_or_link'), ''),
            nullif(p ->> 'starts_on', '')::date, nullif(p ->> 'ends_on', '')::date, nullif(btrim(p ->> 'schedule'), ''), nullif(p ->> 'capacity', '')::int,
            plc._e_audience(coalesce(p -> 'audience', '{}')), coalesce(nullif(p ->> 'min_attendance_pct', '')::int, 75),
            coalesce((p ->> 'certificate')::boolean, true), coalesce((p ->> 'self_enrol')::boolean, true), coalesce(nullif(p ->> 'status', ''), 'planned'))
    returning id into v_id;
  else
    update plc.training t set name = btrim(p ->> 'name'), kind = coalesce(nullif(p ->> 'kind', ''), t.kind), company_id = nullif(p ->> 'company_id', '')::bigint,
           trainer = nullif(btrim(p ->> 'trainer'), ''), description = nullif(btrim(p ->> 'description'), ''), mode = coalesce(nullif(p ->> 'mode', ''), t.mode),
           venue_or_link = nullif(btrim(p ->> 'venue_or_link'), ''), starts_on = nullif(p ->> 'starts_on', '')::date, ends_on = nullif(p ->> 'ends_on', '')::date,
           schedule = nullif(btrim(p ->> 'schedule'), ''), capacity = nullif(p ->> 'capacity', '')::int, audience = plc._e_audience(coalesce(p -> 'audience', '{}')),
           min_attendance_pct = coalesce(nullif(p ->> 'min_attendance_pct', '')::int, t.min_attendance_pct), certificate = coalesce((p ->> 'certificate')::boolean, t.certificate),
           self_enrol = coalesce((p ->> 'self_enrol')::boolean, t.self_enrol), status = coalesce(nullif(p ->> 'status', ''), t.status), updated_at = now()
     where t.org_id = p_org and t.id = p_id returning t.id into v_id;
    if v_id is null then raise exception 'Training not found'; end if;
  end if;
  if (p ->> 'company_id') is not null and nullif(p ->> 'company_id', '') is not null
     and not exists (select 1 from plc.company c where c.org_id = p_org and c.id = (p ->> 'company_id')::bigint) then
    raise exception 'Company not found';
  end if;
  return v_id;
end $$;

create or replace function plc.training_session_save(p_org uuid, p_training bigint, p_id bigint, p_starts timestamptz, p_ends timestamptz, p_topic text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not plc._e_manage(p_org) then raise exception 'Only the placement office can manage training'; end if;
  if not exists (select 1 from plc.training t where t.org_id = p_org and t.id = p_training) then raise exception 'Training not found'; end if;
  if p_starts is null or p_ends is null or p_ends <= p_starts then raise exception 'The session must end after it starts'; end if;
  if p_id is null then
    insert into plc.training_session (org_id, training_id, starts_at, ends_at, topic) values (p_org, p_training, p_starts, p_ends, nullif(btrim(p_topic), '')) returning id into v_id;
  else
    update plc.training_session set starts_at = p_starts, ends_at = p_ends, topic = nullif(btrim(p_topic), '') where org_id = p_org and id = p_id and training_id = p_training returning id into v_id;
    if v_id is null then raise exception 'Session not found'; end if;
  end if;
  return v_id;
end $$;

create or replace function plc.training_session_remove(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not plc._e_manage(p_org) then raise exception 'Only the placement office can manage training'; end if;
  delete from plc.training_session where org_id = p_org and id = p_id;
  if not found then raise exception 'Session not found'; end if;
end $$;

-- A fresh QR code for one session, valid for p_minutes (default 15). Shown on the office screen; students scan it.
create or replace function plc.training_session_qr(p_org uuid, p_id bigint, p_minutes integer default 15) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_code text := encode(extensions.gen_random_bytes(12), 'hex'); v_until timestamptz := now() + make_interval(mins => least(greatest(coalesce(p_minutes, 15), 2), 240));
begin
  if not plc._e_manage(p_org) then raise exception 'Only the placement office can open attendance'; end if;
  update plc.training_session set qr_code = v_code, qr_until = v_until where org_id = p_org and id = p_id;
  if not found then raise exception 'Session not found'; end if;
  return jsonb_build_object('code', v_code, 'until', v_until);
end $$;

-- Enrol students (office): set-based, honours capacity (extra students are waitlisted).
create or replace function plc.training_enrol(p_org uuid, p_training bigint, p_students bigint[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t plc.training; v_taken integer; v_added integer := 0; v_wait integer := 0;
begin
  if not plc._e_manage(p_org) then raise exception 'Only the placement office can enrol students'; end if;
  select * into t from plc.training where org_id = p_org and id = p_training for update;
  if t.id is null then raise exception 'Training not found'; end if;
  if t.status in ('completed', 'cancelled') then raise exception 'This training is closed'; end if;
  select count(*) into v_taken from plc.enrolment e where e.training_id = p_training and e.status in ('enrolled', 'completed');
  with c as (
    select s.id, row_number() over (order by s.id) rn from plc.student s
     where s.org_id = p_org and s.id = any (p_students) and plc._stu_visible(p_org, s.id)
       and not exists (select 1 from plc.enrolment e where e.training_id = p_training and e.student_id = s.id and e.status <> 'withdrawn')),
  ins as (
    insert into plc.enrolment (org_id, training_id, student_id, status, by_office)
    select p_org, p_training, c.id, case when t.capacity is null or v_taken + c.rn <= t.capacity then 'enrolled' else 'waitlisted' end, true from c
    on conflict (training_id, student_id) do update set status = excluded.status, by_office = true, updated_at = now(), enrolled_at = now()
    returning status)
  select count(*) filter (where status = 'enrolled'), count(*) filter (where status = 'waitlisted') into v_added, v_wait from ins;
  return jsonb_build_object('enrolled', v_added, 'waitlisted', v_wait);
end $$;

-- Student enrols or withdraws. A seat freed by a withdrawal goes to the first waitlisted student.
create or replace function plc.training_join(p_org uuid, p_training bigint, p_join boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := plc.my_student(p_org); t plc.training; v_taken integer; v_status text; v_next bigint;
begin
  if v_me is null then raise exception 'Only a student can enrol'; end if;
  select * into t from plc.training where org_id = p_org and id = p_training for update;
  if t.id is null or t.status in ('planned', 'cancelled') then raise exception 'Training not found'; end if;
  if coalesce(p_join, false) then
    if t.status = 'completed' then raise exception 'This training is over'; end if;
    if not t.self_enrol then raise exception 'The placement office enrols students for this training'; end if;
    if not plc._e_in_audience(t.audience, v_me) then raise exception 'This training is not open to your programme or batch'; end if;
    select count(*) into v_taken from plc.enrolment e where e.training_id = p_training and e.status in ('enrolled', 'completed');
    v_status := case when t.capacity is null or v_taken < t.capacity then 'enrolled' else 'waitlisted' end;
    insert into plc.enrolment (org_id, training_id, student_id, status) values (p_org, p_training, v_me, v_status)
    on conflict (training_id, student_id) do update set status = case when plc.enrolment.status in ('enrolled', 'waitlisted', 'completed') then plc.enrolment.status else excluded.status end, updated_at = now()
    returning status into v_status;
    return v_status;
  end if;
  update plc.enrolment set status = 'withdrawn', updated_at = now() where training_id = p_training and student_id = v_me and status in ('enrolled', 'waitlisted') returning id into v_next;
  if v_next is null then raise exception 'You are not enrolled'; end if;
  if t.capacity is not null then
    select e.id into v_next from plc.enrolment e where e.training_id = p_training and e.status = 'waitlisted' order by e.enrolled_at, e.id limit 1;
    if v_next is not null and (select count(*) from plc.enrolment e where e.training_id = p_training and e.status in ('enrolled', 'completed')) < t.capacity then
      update plc.enrolment set status = 'enrolled', updated_at = now() where id = v_next;
      perform plc.notify(p_org, (select st.user_id from plc.enrolment e join plc.student st on st.id = e.student_id where e.id = v_next), 'training_seat', 'training:' || p_training);
    end if;
  end if;
  return 'withdrawn';
end $$;

-- Office marks attendance for one session (set-based): the listed students present, the other enrolled students absent.
create or replace function plc.training_attendance_mark(p_org uuid, p_session bigint, p_present bigint[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_t bigint; v_n integer;
begin
  if not plc._e_manage(p_org) then raise exception 'Only the placement office can mark attendance'; end if;
  select training_id into v_t from plc.training_session where org_id = p_org and id = p_session;
  if v_t is null then raise exception 'Session not found'; end if;
  insert into plc.training_attendance (org_id, session_id, student_id, present, how)
  select p_org, p_session, e.student_id, e.student_id = any (coalesce(p_present, '{}')), 'manual'
    from plc.enrolment e where e.training_id = v_t and e.status in ('enrolled', 'completed')
  on conflict (session_id, student_id) do update set present = excluded.present, how = case when plc.training_attendance.how = 'qr' and excluded.present then 'qr' else 'manual' end,
     marked_by = auth.uid(), at = now()
  where plc.training_attendance.present is distinct from excluded.present;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- Student scans the session QR: marked present when the code is live and they are enrolled.
create or replace function plc.training_checkin(p_org uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := plc.my_student(p_org); s plc.training_session; v_name text;
begin
  if v_me is null then raise exception 'Only a student can check in'; end if;
  if p_code is null or p_code !~ '^[0-9a-f]{24}$' then raise exception 'This code is not valid'; end if;
  select * into s from plc.training_session where org_id = p_org and qr_code = p_code;
  if s.id is null or s.qr_until < now() then raise exception 'This code has expired; ask for a new one'; end if;
  if not exists (select 1 from plc.enrolment e where e.training_id = s.training_id and e.student_id = v_me and e.status in ('enrolled', 'completed')) then
    raise exception 'You are not enrolled in this training'; end if;
  insert into plc.training_attendance (org_id, session_id, student_id, present, how, marked_by) values (p_org, s.id, v_me, true, 'qr', auth.uid())
  on conflict (session_id, student_id) do update set present = true, how = 'qr', at = now(), marked_by = auth.uid();
  select name into v_name from plc.training where id = s.training_id;
  return jsonb_build_object('training', v_name, 'session', coalesce(s.topic, to_char(s.starts_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI')));
end $$;

-- Close a training: enrolled students meeting the minimum attendance become completed and (if the training gives one) get a certificate.
create or replace function plc.training_complete(p_org uuid, p_training bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t plc.training; v_sessions integer; v_done integer := 0; v_cert integer := 0;
begin
  if not plc._e_manage(p_org) then raise exception 'Only the placement office can complete training'; end if;
  select * into t from plc.training where org_id = p_org and id = p_training for update;
  if t.id is null then raise exception 'Training not found'; end if;
  if t.status = 'cancelled' then raise exception 'This training was cancelled'; end if;
  select count(*) into v_sessions from plc.training_session where training_id = p_training and starts_at <= now();
  drop table if exists _tc;
  create temp table _tc on commit drop as
    select e.student_id, case when v_sessions = 0 then 100 else (100 * count(a.session_id) filter (where a.present) / v_sessions)::int end pct
      from plc.enrolment e left join plc.training_attendance a on a.student_id = e.student_id and a.session_id in (select id from plc.training_session where training_id = p_training)
     where e.training_id = p_training and e.status in ('enrolled', 'completed') group by e.student_id;
  update plc.enrolment e set status = 'completed', updated_at = now() from _tc c where e.training_id = p_training and e.student_id = c.student_id and c.pct >= t.min_attendance_pct and e.status <> 'completed';
  get diagnostics v_done = row_count;
  if t.certificate then
    insert into plc.training_certificate (org_id, training_id, student_id, attendance_pct)
    select p_org, p_training, c.student_id, c.pct from _tc c where c.pct >= t.min_attendance_pct
    on conflict (training_id, student_id) do nothing;
    get diagnostics v_cert = row_count;
  end if;
  update plc.training set status = 'completed', updated_at = now() where id = p_training and status <> 'completed';
  return jsonb_build_object('completed', v_done, 'certificates', v_cert, 'sessions', v_sessions);
end $$;

create or replace function plc.training_certificate_revoke(p_org uuid, p_id bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not plc._e_manage(p_org) then raise exception 'Only the placement office can revoke certificates'; end if;
  if nullif(btrim(p_reason), '') is null then raise exception 'Give a reason'; end if;
  update plc.training_certificate set revoked_at = now(), revoked_reason = left(btrim(p_reason), 300) where org_id = p_org and id = p_id and revoked_at is null;
  if not found then raise exception 'Certificate not found or already revoked'; end if;
end $$;

-- Public check of a certificate (/t/<token>): name, training, institution, date, valid. Nothing else.
create or replace function plc.training_certificate_verify(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when p_token !~ '^[0-9a-f]{32}$' then null else (
    select jsonb_build_object('student', s.full_name, 'training', t.name, 'kind', t.kind, 'institution', o.name, 'issued_at', c.issued_at,
                              'valid', c.revoked_at is null, 'revoked_reason', case when c.revoked_at is not null then 'Revoked by the institution' end)
      from plc.training_certificate c join plc.training t on t.id = c.training_id join plc.student s on s.id = c.student_id join core.organisation o on o.id = c.org_id
     where c.token = p_token) end
$$;

-- ------------------------------------------------------------------ question bank: office
-- answer: single -> [index], multi -> [index, ...], true_false -> [0|1] (options True/False), numeric -> {"value": n, "tolerance": t}
create or replace function plc._e_answer_ok(p_kind text, p_options jsonb, p_answer jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case p_kind
    when 'single' then jsonb_typeof(p_answer) = 'array' and jsonb_array_length(p_answer) = 1 and jsonb_array_length(p_options) between 2 and 8
      and (p_answer ->> 0) ~ '^[0-9]$' and (p_answer ->> 0)::int < jsonb_array_length(p_options)
    when 'true_false' then jsonb_typeof(p_answer) = 'array' and jsonb_array_length(p_answer) = 1 and (p_answer ->> 0) in ('0', '1')
    when 'multi' then jsonb_typeof(p_answer) = 'array' and jsonb_array_length(p_answer) between 1 and 8 and jsonb_array_length(p_options) between 2 and 8
      and not exists (select 1 from jsonb_array_elements_text(p_answer) a where a !~ '^[0-9]$' or a::int >= jsonb_array_length(p_options))
    when 'numeric' then jsonb_typeof(p_answer) = 'object' and jsonb_typeof(p_answer -> 'value') = 'number'
      and (p_answer -> 'tolerance' is null or jsonb_typeof(p_answer -> 'tolerance') = 'number')
    else false end
$$;

create or replace function plc.qb_save(p_org uuid, p_id bigint, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_kind text := coalesce(nullif(p ->> 'kind', ''), 'single');
        v_opt jsonb := case when v_kind = 'true_false' then '["True","False"]'::jsonb when v_kind = 'numeric' then '[]'::jsonb
                            else coalesce((select jsonb_agg(btrim(x) order by o) from jsonb_array_elements_text(coalesce(p -> 'options', '[]')) with ordinality z(x, o) where btrim(x) <> ''), '[]') end;
begin
  if not plc._e_manage(p_org) then raise exception 'Only the placement office can edit questions'; end if;
  if not plc._e_answer_ok(v_kind, v_opt, p -> 'answer') then raise exception 'The answer does not match the question type and options'; end if;
  if exists (select 1 from jsonb_array_elements_text(v_opt) x where char_length(x) > 500) then raise exception 'An option is longer than 500 characters'; end if;
  if p_id is null then
    insert into plc.question_bank (org_id, topic, kind, body, options, answer, explanation, marks, difficulty)
    values (p_org, btrim(p ->> 'topic'), v_kind, btrim(p ->> 'body'), v_opt, p -> 'answer', nullif(btrim(p ->> 'explanation'), ''),
            coalesce(nullif(p ->> 'marks', '')::numeric, 1), coalesce(nullif(p ->> 'difficulty', ''), 'medium')) returning id into v_id;
  else
    -- a question already answered in a test keeps its type (old scores stay explainable); text and key may be corrected
    if exists (select 1 from plc.question_bank q where q.id = p_id and q.org_id = p_org and q.kind <> v_kind)
       and exists (select 1 from plc.test_question tq join plc.test_attempt a on a.test_id = tq.test_id where tq.question_id = p_id) then
      raise exception 'This question has been answered in a test; its type cannot change (make a new question)'; end if;
    update plc.question_bank set topic = btrim(p ->> 'topic'), kind = v_kind, body = btrim(p ->> 'body'), options = v_opt, answer = p -> 'answer',
           explanation = nullif(btrim(p ->> 'explanation'), ''), marks = coalesce(nullif(p ->> 'marks', '')::numeric, marks),
           difficulty = coalesce(nullif(p ->> 'difficulty', ''), difficulty), active = coalesce((p ->> 'active')::boolean, active), updated_at = now()
     where org_id = p_org and id = p_id returning id into v_id;
    if v_id is null then raise exception 'Question not found'; end if;
  end if;
  return v_id;
end $$;

-- The office's full view of one question, including the key.
create or replace function plc.qb_get(p_org uuid, p_id bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when plc._e_manage(p_org) then (select to_jsonb(q) - 'org_id' from plc.question_bank q where q.org_id = p_org and q.id = p_id) end
$$;

-- CSV import (rows already parsed): topic, kind, body, options (array), answer (array or numeric object), marks, difficulty, explanation.
-- Set-based; bad rows come back with their row number and reason, good rows are inserted.
create or replace function plc.qb_import(p_org uuid, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_ok integer; v_bad jsonb;
begin
  if not plc._e_manage(p_org) then raise exception 'Only the placement office can import questions'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then raise exception 'Send at most 500 rows at a time'; end if;
  drop table if exists _qi;
  create temp table _qi on commit drop as
    select o::int rn, nullif(btrim(r ->> 'topic'), '') topic, coalesce(nullif(lower(btrim(r ->> 'kind')), ''), 'single') kind, nullif(btrim(r ->> 'body'), '') body,
           case when lower(btrim(r ->> 'kind')) = 'true_false' then '["True","False"]'::jsonb
                when jsonb_typeof(r -> 'options') = 'array' then (select coalesce(jsonb_agg(btrim(x) order by i), '[]') from jsonb_array_elements_text(r -> 'options') with ordinality z(x, i) where btrim(x) <> '')
                else '[]'::jsonb end opts,
           r -> 'answer' ans, nullif(btrim(r ->> 'explanation'), '') expl,
           case when (r ->> 'marks') ~ '^[0-9]+(\.[0-9]+)?$' then (r ->> 'marks')::numeric end marks,
           coalesce(nullif(lower(btrim(r ->> 'difficulty')), ''), 'medium') diff
      from jsonb_array_elements(p_rows) with ordinality t(r, o);
  select coalesce(jsonb_agg(jsonb_build_object('row', rn, 'reason', why) order by rn), '[]') into v_bad from (
    select rn, case when topic is null then 'Topic is missing' when body is null then 'Question text is missing'
                    when kind not in ('single', 'multi', 'numeric', 'true_false') then 'Type must be single, multi, numeric or true_false'
                    when diff not in ('easy', 'medium', 'hard') then 'Difficulty must be easy, medium or hard'
                    when char_length(topic) > 60 or char_length(body) > 4000 then 'Text is too long'
                    when not plc._e_answer_ok(kind, opts, ans) then 'The answer does not match the type and options' end why
      from _qi) b where why is not null;
  insert into plc.question_bank (org_id, topic, kind, body, options, answer, explanation, marks, difficulty)
  select p_org, topic, kind, body, case when kind = 'numeric' then '[]'::jsonb else opts end, ans, expl, coalesce(least(marks, 100), 1), diff from _qi
   where topic is not null and body is not null and kind in ('single', 'multi', 'numeric', 'true_false') and diff in ('easy', 'medium', 'hard')
     and char_length(topic) <= 60 and char_length(body) <= 4000 and plc._e_answer_ok(kind, opts, ans);
  get diagnostics v_ok = row_count;
  return jsonb_build_object('added', v_ok, 'rejected', v_bad);
end $$;

-- ------------------------------------------------------------------ tests: office
create or replace function plc.test_save(p_org uuid, p_id bigint, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_status text;
begin
  if not plc._e_manage(p_org) then raise exception 'Only the placement office can manage tests'; end if;
  if nullif(p ->> 'training_id', '') is not null and not exists (select 1 from plc.training t where t.org_id = p_org and t.id = (p ->> 'training_id')::bigint) then
    raise exception 'Training not found'; end if;
  if p_id is null then
    insert into plc.test (org_id, title, kind, description, training_id, duration_min, negative_marking, pass_mark, opens_at, closes_at, max_attempts, shuffle, leaderboard, show_key_after_close, audience)
    values (p_org, btrim(p ->> 'title'), coalesce(nullif(p ->> 'kind', ''), 'aptitude'), nullif(btrim(p ->> 'description'), ''), nullif(p ->> 'training_id', '')::bigint,
            coalesce(nullif(p ->> 'duration_min', '')::int, 30), coalesce(nullif(p ->> 'negative_marking', '')::numeric, 0), nullif(p ->> 'pass_mark', '')::numeric,
            nullif(p ->> 'opens_at', '')::timestamptz, nullif(p ->> 'closes_at', '')::timestamptz, coalesce(nullif(p ->> 'max_attempts', '')::int, 1),
            coalesce((p ->> 'shuffle')::boolean, true), coalesce((p ->> 'leaderboard')::boolean, false), coalesce((p ->> 'show_key_after_close')::boolean, true),
            plc._e_audience(coalesce(p -> 'audience', '{}'))) returning id into v_id;
  else
    select status into v_status from plc.test where org_id = p_org and id = p_id for update;
    if v_status is null then raise exception 'Test not found'; end if;
    -- once anyone has started, only the window, leaderboard and key visibility may change (scores stay comparable)
    if exists (select 1 from plc.test_attempt a where a.test_id = p_id) then
      update plc.test set opens_at = nullif(p ->> 'opens_at', '')::timestamptz, closes_at = nullif(p ->> 'closes_at', '')::timestamptz,
             leaderboard = coalesce((p ->> 'leaderboard')::boolean, leaderboard), show_key_after_close = coalesce((p ->> 'show_key_after_close')::boolean, show_key_after_close),
             description = nullif(btrim(p ->> 'description'), ''), updated_at = now() where id = p_id;
    else
      update plc.test set title = btrim(p ->> 'title'), kind = coalesce(nullif(p ->> 'kind', ''), kind), description = nullif(btrim(p ->> 'description'), ''),
             training_id = nullif(p ->> 'training_id', '')::bigint, duration_min = coalesce(nullif(p ->> 'duration_min', '')::int, duration_min),
             negative_marking = coalesce(nullif(p ->> 'negative_marking', '')::numeric, negative_marking), pass_mark = nullif(p ->> 'pass_mark', '')::numeric,
             opens_at = nullif(p ->> 'opens_at', '')::timestamptz, closes_at = nullif(p ->> 'closes_at', '')::timestamptz,
             max_attempts = coalesce(nullif(p ->> 'max_attempts', '')::int, max_attempts), shuffle = coalesce((p ->> 'shuffle')::boolean, shuffle),
             leaderboard = coalesce((p ->> 'leaderboard')::boolean, leaderboard), show_key_after_close = coalesce((p ->> 'show_key_after_close')::boolean, show_key_after_close),
             audience = plc._e_audience(coalesce(p -> 'audience', '{}')), updated_at = now() where id = p_id;
    end if;
    v_id := p_id;
  end if;
  return v_id;
end $$;

-- Replace the question list of a test that nobody has started (order as given).
create or replace function plc.test_set_questions(p_org uuid, p_test bigint, p_questions bigint[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  if not plc._e_manage(p_org) then raise exception 'Only the placement office can manage tests'; end if;
  if not exists (select 1 from plc.test t where t.org_id = p_org and t.id = p_test) then raise exception 'Test not found'; end if;
  if exists (select 1 from plc.test_attempt a where a.test_id = p_test) then raise exception 'Students have started this test; its questions are fixed'; end if;
  if cardinality(coalesce(p_questions, '{}')) > 200 then raise exception 'At most 200 questions'; end if;
  delete from plc.test_question where test_id = p_test;
  insert into plc.test_question (org_id, test_id, question_id, seq)
  select p_org, p_test, q.id, min(x.o) from unnest(p_questions) with ordinality x(qid, o) join plc.question_bank q on q.id = x.qid and q.org_id = p_org and q.active
   group by q.id;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- Pick N random active questions from topics (adds to the end of the list).
create or replace function plc.test_pick_random(p_org uuid, p_test bigint, p_topic text, p_n integer, p_difficulty text default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n integer; v_seq integer;
begin
  if not plc._e_manage(p_org) then raise exception 'Only the placement office can manage tests'; end if;
  if not exists (select 1 from plc.test t where t.org_id = p_org and t.id = p_test) then raise exception 'Test not found'; end if;
  if exists (select 1 from plc.test_attempt a where a.test_id = p_test) then raise exception 'Students have started this test; its questions are fixed'; end if;
  select coalesce(max(seq), 0) into v_seq from plc.test_question where test_id = p_test;
  insert into plc.test_question (org_id, test_id, question_id, seq)
  select p_org, p_test, q.id, v_seq + row_number() over () from (
    select q.id from plc.question_bank q where q.org_id = p_org and q.active and (nullif(btrim(p_topic), '') is null or q.topic = btrim(p_topic))
       and (p_difficulty is null or q.difficulty = p_difficulty)
       and not exists (select 1 from plc.test_question t where t.test_id = p_test and t.question_id = q.id)
     order by random() limit least(greatest(coalesce(p_n, 10), 1), 100)) q
  on conflict do nothing;
  get diagnostics v_n = row_count;
  if v_seq + v_n > 200 then raise exception 'At most 200 questions'; end if;
  return v_n;
end $$;

create or replace function plc.test_set_status(p_org uuid, p_test bigint, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not plc._e_manage(p_org) then raise exception 'Only the placement office can manage tests'; end if;
  if p_status not in ('draft', 'published', 'closed') then raise exception 'Unknown status'; end if;
  if p_status = 'published' and not exists (select 1 from plc.test_question q where q.test_id = p_test) then raise exception 'Add questions before publishing'; end if;
  if p_status = 'draft' and exists (select 1 from plc.test_attempt a where a.test_id = p_test) then raise exception 'Students have started this test; close it instead'; end if;
  update plc.test set status = p_status, updated_at = now() where org_id = p_org and id = p_test;
  if not found then raise exception 'Test not found'; end if;
  if p_status = 'closed' then perform plc._test_finish_due(p_test); end if;
end $$;

-- ------------------------------------------------------------------ tests: grading (internal)
-- Scores one attempt from its saved answers. Correct: +marks. Wrong: -marks * negative_marking. Multi: all or nothing. Numeric: within tolerance.
create or replace function plc._test_grade(p_attempt bigint, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare a plc.test_attempt; t plc.test;
begin
  select * into a from plc.test_attempt where id = p_attempt for update;
  if a.id is null or a.status <> 'in_progress' then return; end if;
  select * into t from plc.test where id = a.test_id;
  with q as (
    select qb.id, qb.topic, qb.kind, qb.answer, qb.marks, a.answers -> qb.id::text as given
      from plc.test_question tq join plc.question_bank qb on qb.id = tq.question_id where tq.test_id = a.test_id),
  r as (
    select q.*, case
      when given is null or given = 'null'::jsonb or given = '[]'::jsonb then null
      when kind in ('single', 'true_false', 'multi') then
        (select coalesce(array_agg(x::int order by x::int), '{}') from jsonb_array_elements_text(case when jsonb_typeof(given) = 'array' then given else jsonb_build_array(given) end) x where x ~ '^[0-9]$')
          = (select array_agg(x::int order by x::int) from jsonb_array_elements_text(answer) x)
      when kind = 'numeric' then
        case when (given #>> '{}') ~ '^-?[0-9]+(\.[0-9]+)?$' then abs((given #>> '{}')::numeric - (answer ->> 'value')::numeric) <= coalesce((answer ->> 'tolerance')::numeric, 0) else false end
      end as ok from q)
  update plc.test_attempt x set
    status = p_status, submitted_at = least(now(), a.deadline_at + interval '30 seconds'),
    correct = s.c, wrong = s.w, skipped = s.sk, max_score = s.mx,
    score = round(s.sc, 2), passed = case when t.pass_mark is null then null else round(s.sc, 2) >= t.pass_mark end,
    by_topic = s.bt, marked = s.mk
  from (select count(*) filter (where ok) c, count(*) filter (where ok = false) w, count(*) filter (where ok is null) sk, coalesce(sum(marks), 0) mx,
               coalesce(sum(case when ok then marks when ok = false then -marks * t.negative_marking else 0 end), 0) sc,
               (select coalesce(jsonb_object_agg(topic, jsonb_build_object('correct', c2, 'total', n2, 'score', round(s2, 2), 'max', m2)), '{}') from (
                  select topic, count(*) filter (where ok) c2, count(*) n2, sum(marks) m2,
                         sum(case when ok then marks when ok = false then -marks * t.negative_marking else 0 end) s2 from r group by topic) z) bt,
               coalesce(jsonb_object_agg(id::text, ok) filter (where ok is not null), '{}') mk
          from r) s
  where x.id = p_attempt;
end $$;

-- Finishes attempts whose time is up (cron and test close). p_test null = every test.
create or replace function plc._test_finish_due(p_test bigint default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; v_n integer := 0;
begin
  for r in select a.id from plc.test_attempt a join plc.test t on t.id = a.test_id
            where a.status = 'in_progress' and (a.deadline_at < now() - interval '30 seconds' or (p_test is not null and a.test_id = p_test and t.status = 'closed'))
              and (p_test is null or a.test_id = p_test) limit 2000 loop
    perform plc._test_grade(r.id, 'timed_out'); v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- ------------------------------------------------------------------ tests: student
-- Tests open to the signed-in student, with their own attempts.
create or replace function plc.my_tests(p_org uuid) returns table (id bigint, title text, kind text, description text, duration_min integer, opens_at timestamptz, closes_at timestamptz,
  questions integer, max_attempts integer, attempts integer, open_attempt bigint, best_score numeric, max_score numeric, can_start boolean, why_not text)
language sql stable security definer set search_path = '' as $$
  with me as (select plc.my_student(p_org) sid)
  select t.id, t.title, t.kind, t.description, t.duration_min, t.opens_at, t.closes_at,
         (select count(*)::int from plc.test_question q where q.test_id = t.id), t.max_attempts,
         (select count(*)::int from plc.test_attempt a where a.test_id = t.id and a.student_id = me.sid),
         (select a.id from plc.test_attempt a where a.test_id = t.id and a.student_id = me.sid and a.status = 'in_progress' and a.deadline_at > now()),
         (select max(a.score) from plc.test_attempt a where a.test_id = t.id and a.student_id = me.sid and a.status <> 'in_progress'),
         (select max(a.max_score) from plc.test_attempt a where a.test_id = t.id and a.student_id = me.sid and a.status <> 'in_progress'),
         w.why is null, w.why
    from me cross join plc.test t
    cross join lateral (select case
      when t.status <> 'published' then 'Closed'
      when t.opens_at is not null and t.opens_at > now() then 'Not open yet'
      when t.closes_at is not null and t.closes_at <= now() then 'Closed'
      when (select count(*) from plc.test_attempt a where a.test_id = t.id and a.student_id = me.sid and a.status <> 'in_progress') >= t.max_attempts then 'No attempts left'
      end why) w
   where me.sid is not null and t.org_id = p_org and t.status in ('published', 'closed') and plc._e_in_audience(t.audience, me.sid)
   order by coalesce(t.closes_at, 'infinity') desc, t.id desc
   limit 200
$$;

-- The paper of an attempt (no key): questions and options in the attempt's own shuffled order, saved answers, time left.
create or replace function plc._test_paper(p_attempt bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('attempt', a.id, 'test', t.title, 'deadline_at', a.deadline_at, 'seconds_left', greatest(0, floor(extract(epoch from a.deadline_at - now())))::int,
    'negative_marking', t.negative_marking, 'answers', a.answers,
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', qb.id, 'topic', qb.topic, 'kind', qb.kind, 'body', qb.body, 'marks', qb.marks,
        -- options carry their original index (answers are stored as original indexes), shown in a shuffled order
        'options', (select coalesce(jsonb_agg(jsonb_build_object('i', o.i - 1, 'text', o.x) order by case when t.shuffle and qb.kind <> 'true_false' then md5(a.seed::text || ':' || qb.id || ':' || o.i) else lpad(o.i::text, 3, '0') end), '[]')
                      from jsonb_array_elements_text(qb.options) with ordinality o(x, i)))
        order by case when t.shuffle then md5(a.seed::text || ':' || qb.id) else lpad(tq.seq::text, 4, '0') end)
      from plc.test_question tq join plc.question_bank qb on qb.id = tq.question_id where tq.test_id = a.test_id), '[]'))
  from plc.test_attempt a join plc.test t on t.id = a.test_id where a.id = p_attempt
$$;

create or replace function plc.test_start(p_org uuid, p_test bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := plc.my_student(p_org); t plc.test; v_id bigint; v_done integer;
begin
  if v_me is null then raise exception 'Only a student can take a test'; end if;
  select * into t from plc.test where org_id = p_org and id = p_test;
  if t.id is null or t.status <> 'published' or not plc._e_in_audience(t.audience, v_me) then raise exception 'Test not found'; end if;
  perform pg_advisory_xact_lock(hashtextextended('plc_test:' || p_test || ':' || v_me, 0));
  -- an attempt already running continues (refresh or second tab)
  select id into v_id from plc.test_attempt where test_id = p_test and student_id = v_me and status = 'in_progress';
  if v_id is not null then
    if (select deadline_at from plc.test_attempt where id = v_id) > now() then return plc._test_paper(v_id); end if;
    perform plc._test_grade(v_id, 'timed_out');
  end if;
  if t.opens_at is not null and t.opens_at > now() then raise exception 'This test is not open yet'; end if;
  if t.closes_at is not null and t.closes_at <= now() then raise exception 'This test has closed'; end if;
  select count(*) into v_done from plc.test_attempt where test_id = p_test and student_id = v_me;
  if v_done >= t.max_attempts then raise exception 'You have used all your attempts'; end if;
  insert into plc.test_attempt (org_id, test_id, student_id, attempt_no, deadline_at)
  values (p_org, p_test, v_me, v_done + 1, least(now() + make_interval(mins => t.duration_min), coalesce(t.closes_at, 'infinity')))
  returning id into v_id;
  return plc._test_paper(v_id);
end $$;

-- Resume a running attempt (same paper, same order).
create or replace function plc.test_paper(p_org uuid, p_attempt bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a plc.test_attempt;
begin
  select * into a from plc.test_attempt where org_id = p_org and id = p_attempt and student_id = plc.my_student(p_org);
  if a.id is null then raise exception 'Attempt not found'; end if;
  if a.status <> 'in_progress' then raise exception 'This attempt is finished'; end if;
  if a.deadline_at <= now() then perform plc._test_grade(a.id, 'timed_out'); raise exception 'Time is up; your answers were submitted'; end if;
  return plc._test_paper(a.id);
end $$;

-- Saves one answer (or several: p_answers {qid: answer}). Refused after the deadline (30 seconds grace for the network).
create or replace function plc.test_answer(p_org uuid, p_attempt bigint, p_answers jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a plc.test_attempt; v_clean jsonb;
begin
  select * into a from plc.test_attempt where org_id = p_org and id = p_attempt and student_id = plc.my_student(p_org) for update;
  if a.id is null then raise exception 'Attempt not found'; end if;
  if a.status <> 'in_progress' then raise exception 'This attempt is finished'; end if;
  if now() > a.deadline_at + interval '30 seconds' then perform plc._test_grade(a.id, 'timed_out'); raise exception 'Time is up; your answers were submitted'; end if;
  if jsonb_typeof(p_answers) <> 'object' then raise exception 'Bad answer'; end if;
  -- keep only questions of this test, small values
  select coalesce(jsonb_object_agg(k, v), '{}') into v_clean from jsonb_each(p_answers) e(k, v)
   where k ~ '^[0-9]{1,15}$' and exists (select 1 from plc.test_question tq where tq.test_id = a.test_id and tq.question_id = k::bigint)
     and pg_column_size(v) <= 200 and jsonb_typeof(v) in ('array', 'number', 'string', 'null');
  update plc.test_attempt set answers = (answers || v_clean) - (select coalesce(array_agg(k), '{}') from jsonb_each(v_clean) e(k, v) where v = 'null'::jsonb) where id = a.id;
  return jsonb_build_object('saved', (select count(*) from jsonb_object_keys(v_clean)), 'seconds_left', greatest(0, floor(extract(epoch from a.deadline_at - now())))::int);
end $$;

create or replace function plc.test_submit(p_org uuid, p_attempt bigint, p_answers jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a plc.test_attempt;
begin
  select * into a from plc.test_attempt where org_id = p_org and id = p_attempt and student_id = plc.my_student(p_org);
  if a.id is null then raise exception 'Attempt not found'; end if;
  if a.status = 'in_progress' then
    if p_answers is not null and now() <= a.deadline_at + interval '30 seconds' then perform plc.test_answer(p_org, p_attempt, p_answers); end if;
    perform plc._test_grade(a.id, case when now() <= a.deadline_at + interval '30 seconds' then 'submitted' else 'timed_out' end);
  end if;
  return plc.test_result(p_org, p_attempt);
end $$;

-- The student's result: score, topic analysis; the key and explanations only after the test closes (if the office allows).
create or replace function plc.test_result(p_org uuid, p_attempt bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a plc.test_attempt; t plc.test; v_key boolean;
begin
  select * into a from plc.test_attempt where org_id = p_org and id = p_attempt
     and (student_id = plc.my_student(p_org) or (plc._e_office(p_org) and plc._stu_visible(p_org, student_id)));
  if a.id is null then raise exception 'Attempt not found'; end if;
  if a.status = 'in_progress' then raise exception 'This attempt is still running'; end if;
  select * into t from plc.test where id = a.test_id;
  v_key := t.show_key_after_close and (t.status = 'closed' or (t.closes_at is not null and t.closes_at <= now())) or plc._e_manage(p_org);
  return jsonb_build_object('attempt', a.id, 'test', t.title, 'status', a.status, 'submitted_at', a.submitted_at, 'score', a.score, 'max_score', a.max_score,
    'correct', a.correct, 'wrong', a.wrong, 'skipped', a.skipped, 'passed', a.passed, 'pass_mark', t.pass_mark, 'by_topic', a.by_topic, 'on_board', a.on_board,
    'leaderboard', t.leaderboard, 'key_shown', v_key,
    'questions', case when v_key then (select jsonb_agg(jsonb_build_object('id', qb.id, 'topic', qb.topic, 'kind', qb.kind, 'body', qb.body, 'options', qb.options,
        'given', a.answers -> qb.id::text, 'answer', qb.answer, 'explanation', qb.explanation) order by tq.seq)
      from plc.test_question tq join plc.question_bank qb on qb.id = tq.question_id where tq.test_id = a.test_id) end);
end $$;

-- Student chooses to appear on the test's leaderboard (off by default).
create or replace function plc.test_board_opt(p_org uuid, p_attempt bigint, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update plc.test_attempt set on_board = coalesce(p_on, false) where org_id = p_org and id = p_attempt and student_id = plc.my_student(p_org) and status <> 'in_progress';
  if not found then raise exception 'Attempt not found'; end if;
end $$;

-- Leaderboard: best finished attempt of each student who opted in; name shown as given in the record.
create or replace function plc.test_leaderboard(p_org uuid, p_test bigint) returns table (rank bigint, name text, programme text, score numeric, max_score numeric, me boolean)
language sql stable security definer set search_path = '' as $$
  with ok as (select t.id from plc.test t where t.org_id = p_org and t.id = p_test and t.leaderboard and (plc._e_office(p_org) or plc.my_student(p_org) is not null)),
  best as (select distinct on (a.student_id) a.student_id, a.score, a.max_score, a.submitted_at from plc.test_attempt a join ok on ok.id = a.test_id
            where a.status <> 'in_progress' and a.on_board order by a.student_id, a.score desc, a.submitted_at)
  select rank() over (order by b.score desc), s.full_name, s.programme, b.score, b.max_score, s.id = plc.my_student(p_org)
    from best b join plc.student s on s.id = b.student_id order by b.score desc, b.submitted_at limit 50
$$;

-- ------------------------------------------------------------------ reports
create or replace function plc.test_report(p_org uuid, p_test bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not plc._e_office(p_org) then raise exception 'Only the placement office can see test reports'; end if;
  if not exists (select 1 from plc.test where org_id = p_org and id = p_test) then raise exception 'Test not found'; end if;
  return jsonb_build_object(
    'summary', (select jsonb_build_object('attempts', count(*), 'students', count(distinct student_id), 'avg', round(avg(score), 2), 'max', max(score), 'min', min(score),
                  'passed', count(*) filter (where passed), 'running', count(*) filter (where status = 'in_progress'))
                  from plc.test_attempt where test_id = p_test),
    'by_topic', (select coalesce(jsonb_agg(jsonb_build_object('topic', k, 'attempts', n, 'avg_pct', p) order by k), '[]') from (
                   select k, count(*) n, round(100 * avg((v ->> 'score')::numeric / nullif((v ->> 'max')::numeric, 0)), 1) p
                     from plc.test_attempt a, jsonb_each(a.by_topic) e(k, v) where a.test_id = p_test and a.status <> 'in_progress' group by k) z),
    'questions', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'seq', tq.seq, 'topic', q.topic, 'body', left(q.body, 140),
                    'answered', (select count(*) from plc.test_attempt a where a.test_id = p_test and a.status <> 'in_progress' and a.marked ? q.id::text),
                    'correct', (select count(*) from plc.test_attempt a where a.test_id = p_test and a.status <> 'in_progress' and a.marked -> q.id::text = 'true'::jsonb)) order by tq.seq), '[]')
                    from plc.test_question tq join plc.question_bank q on q.id = tq.question_id where tq.test_id = p_test));
end $$;

-- Placement rate of students who completed any training vs those who did not, by batch (descriptive; not a causal claim).
create or replace function plc.training_report(p_org uuid, p_batch integer default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not plc._e_office(p_org) then raise exception 'Only the placement office can see training reports'; end if;
  return jsonb_build_object(
    'trained_vs_untrained', (select coalesce(jsonb_agg(jsonb_build_object('batch_year', batch_year, 'trained', trained, 'students', n, 'placed', placed,
                               'rate', case when n >= 5 then round(100.0 * placed / n, 1) end) order by batch_year desc, trained desc), '[]') from (
        select s.batch_year, exists (select 1 from plc.enrolment e where e.student_id = s.id and e.status = 'completed') trained,
               count(*) n, count(*) filter (where s.status = 'placed') placed
          from plc.student s where s.org_id = p_org and (p_batch is null or s.batch_year = p_batch) and s.status <> 'opted_out'
         group by 1, 2) z),
    'trainings', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'kind', t.kind, 'status', t.status,
                    'enrolled', (select count(*) from plc.enrolment e where e.training_id = t.id and e.status in ('enrolled', 'completed')),
                    'completed', (select count(*) from plc.enrolment e where e.training_id = t.id and e.status = 'completed'),
                    'certificates', (select count(*) from plc.training_certificate c where c.training_id = t.id and c.revoked_at is null)) order by t.starts_on desc nulls last, t.id desc), '[]')
                    from (select * from plc.training where org_id = p_org order by starts_on desc nulls last, id desc limit 50) t),
    'score_trend', (select coalesce(jsonb_agg(jsonb_build_object('month', m, 'attempts', n, 'avg_pct', p) order by m), '[]') from (
        select to_char(date_trunc('month', a.submitted_at at time zone 'Asia/Kolkata'), 'YYYY-MM') m, count(*) n, round(avg(100 * a.score / nullif(a.max_score, 0)), 1) p
          from plc.test_attempt a where a.org_id = p_org and a.status <> 'in_progress' and a.submitted_at > now() - interval '12 months' group by 1) z));
end $$;

-- ------------------------------------------------------------------ grants and cron
do $g$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p where p.pronamespace = 'plc'::regnamespace and p.oid not in (select oid from _e2_before) loop
    execute format('revoke all on function %s from public, anon', f.sig);
    if f.proname like '\_%' and f.proname not in ('_e_manage', '_e_office', '_e_in_audience') then
      execute format('revoke all on function %s from authenticated', f.sig);
      execute format('grant execute on function %s to service_role', f.sig);
    else
      execute format('grant execute on function %s to authenticated, service_role', f.sig);
    end if;
  end loop;
end $g$;
-- the public /t/<token> page calls training_certificate_verify with the service role (anon has no access to schema plc)

do $cron$
begin
  perform cron.schedule('plc-test-finish', '*/5 * * * *', 'select plc._test_finish_due()');
exception when others then raise warning 'pg_cron schedule skipped: %', sqlerrm;
end $cron$;

notify pgrst, 'reload schema';
commit;

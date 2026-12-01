-- 0500 Online tests and exams, part 1: tables, columns and helpers (CT-D).
-- Builds ON the online tests of 0201-0232 (one engine for school tests, college tests and exam-cell online exams):
--   * question bank per subject (test_bank_question), copied into a test; a test's questions can sit in named pools
--     ("Part A") with N picked at random per student (test_paper.pool_picks)
--   * two more kinds: long answer ('long', marked by hand) and file upload ('file', marked by hand; private storage)
--   * exam-cell online exams: test_paper.exam_paper_id (an exam timetable paper); only the examinations department
--     runs them (app.runs_test), subject teachers may watch but never see the questions
--   * proctoring WITHOUT camera: full screen, tab/window switches, copy/paste/right-click, the network address and the
--     named device of the sign-in (core.device of 0298, found through the sign-in session; no second device system),
--     allowed address ranges per test, one active sign-in session per attempt, a suspicion score from weighted events
--     with thresholds, invigilator actions (warn, add time, end with reason, mark reviewed), all logged
--   * late entry (no start after N minutes), results held until released, marks sent into assessments/marks
-- Trust: the network address is read by the CampusTwin server (Cloudflare cf-connecting-ip) and written with the
-- service role (test_admission); the device comes from the JWT session id; the browser can only ADD events, never
-- remove them or lower the score; events cannot be changed or deleted.
begin;

-- ---------------------------------------------------------------- question bank
create table if not exists public.test_bank_question (
  id          bigint generated always as identity primary key,
  school_id   bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  subject_id  bigint not null references public.subject(id) on delete cascade,
  topic       text check (topic is null or char_length(topic) between 1 and 80),
  difficulty  text check (difficulty is null or difficulty in ('easy', 'medium', 'hard')),
  kind        text not null check (kind in ('single', 'multi', 'dropdown', 'truefalse', 'number', 'text', 'short', 'long', 'file', 'scale', 'grid')),
  prompt      text not null check (char_length(prompt) between 1 and 4000),
  options     jsonb not null default '[]'::jsonb,
  answer      jsonb,
  marks       numeric(6,2) not null default 1 check (marks >= 0 and marks <= 100),
  negative    numeric(6,2) not null default 0 check (negative >= 0 and negative <= 100),
  config      jsonb not null default '{}'::jsonb,
  hint        text check (hint is null or char_length(hint) <= 1000),
  feedback    text check (feedback is null or char_length(feedback) <= 2000),
  image_url   text check (image_url is null or (image_url ~ '^https://' and char_length(image_url) <= 500)),
  archived    boolean not null default false,
  created_by  bigint references public.staff(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists idx_test_bank_subject on public.test_bank_question (school_id, subject_id) where not archived;
create index if not exists idx_fk_test_bank_created_by on public.test_bank_question (created_by) where created_by is not null;
alter table public.test_bank_question enable row level security;
drop policy if exists tenant_isolation on public.test_bank_question;
create policy tenant_isolation on public.test_bank_question as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
revoke all on public.test_bank_question from anon, authenticated;
grant all on public.test_bank_question to service_role;
drop trigger if exists trg_log_change on public.test_bank_question;
create trigger trg_log_change after insert or update or delete on public.test_bank_question for each row execute function public.log_change('test_bank_question');

-- ---------------------------------------------------------------- questions: kinds, pools, bank link
alter table public.test_question add column if not exists pool text check (pool is null or char_length(pool) between 1 and 60);
alter table public.test_question add column if not exists bank_id bigint references public.test_bank_question(id) on delete set null;
create index if not exists idx_fk_test_question_bank on public.test_question (bank_id) where bank_id is not null;
alter table public.test_question drop constraint if exists test_question_kind_check;
alter table public.test_question add constraint test_question_kind_check check (kind in ('single', 'multi', 'dropdown', 'truefalse', 'number', 'text', 'short', 'long', 'file', 'scale', 'grid'));

-- ---------------------------------------------------------------- the test's rules
alter table public.test_paper
  add column if not exists pool_picks jsonb not null default '{}'::jsonb,
  add column if not exists proctor boolean not null default false,
  add column if not exists require_fullscreen boolean not null default false,
  add column if not exists allowed_ips cidr[] not null default '{}',
  add column if not exists late_minutes int check (late_minutes is null or late_minutes between 0 and 600),
  add column if not exists results_mode text not null default 'instant' check (results_mode in ('instant', 'manual')),
  add column if not exists results_released_at timestamptz,
  add column if not exists results_released_by bigint references public.staff(id) on delete set null,
  add column if not exists exam_paper_id bigint references public.exam_paper(id) on delete set null,
  add column if not exists susp_review int not null default 10 check (susp_review between 1 and 1000),
  add column if not exists susp_high int not null default 25 check (susp_high between 1 and 1000),
  add column if not exists susp_end int check (susp_end is null or susp_end between 1 and 1000),
  add column if not exists proctor_weights jsonb not null default '{}'::jsonb,
  add column if not exists marks_assessment_ids bigint[] not null default '{}',
  add column if not exists marks_sent_at timestamptz;
create unique index if not exists uq_test_paper_exam_paper on public.test_paper (exam_paper_id) where exam_paper_id is not null;
create index if not exists idx_fk_test_paper_released_by on public.test_paper (results_released_by) where results_released_by is not null;
-- the proctoring and results settings are logged (not every save of a question)
drop trigger if exists trg_log_change on public.test_paper;
create trigger trg_log_change after insert or delete or update of proctor, require_fullscreen, allowed_ips, late_minutes, results_mode, results_released_at,
  susp_review, susp_high, susp_end, proctor_weights, published, marks_sent_at, exam_paper_id on public.test_paper
  for each row execute function public.log_change('test_paper');

-- ---------------------------------------------------------------- the attempt's proctoring state
alter table public.test_attempt
  add column if not exists session_id uuid,
  add column if not exists device_id uuid,
  add column if not exists device_name text,
  add column if not exists ip_last inet,
  add column if not exists suspicion int not null default 0,
  add column if not exists flag_counts jsonb not null default '{}'::jsonb,
  add column if not exists student_events int not null default 0,
  add column if not exists takeovers int not null default 0,
  add column if not exists extra_minutes int not null default 0,
  add column if not exists warn_text text check (warn_text is null or char_length(warn_text) <= 300),
  add column if not exists warn_at timestamptz,
  add column if not exists warn_seen_at timestamptz,
  add column if not exists ended_by bigint references public.staff(id) on delete set null,
  add column if not exists end_reason text check (end_reason is null or char_length(end_reason) <= 300),
  add column if not exists reviewed_by bigint references public.staff(id) on delete set null,
  add column if not exists reviewed_at timestamptz,
  add column if not exists review_note text check (review_note is null or char_length(review_note) <= 500),
  add column if not exists ack_at timestamptz,
  add column if not exists fullscreen boolean;
create index if not exists idx_fk_test_attempt_ended_by on public.test_attempt (ended_by) where ended_by is not null;
create index if not exists idx_fk_test_attempt_reviewed_by on public.test_attempt (reviewed_by) where reviewed_by is not null;
alter table public.test_attempt drop constraint if exists test_attempt_auto_reason_check;
alter table public.test_attempt add constraint test_attempt_auto_reason_check check (auto_reason is null or auto_reason in ('time', 'leaves', 'ended', 'flags'));
-- staff actions on an attempt are logged (answers saved by the student are not: they would flood the log)
drop trigger if exists trg_log_change on public.test_attempt;
create trigger trg_log_change after update of extra_minutes, end_reason, review_note, warn_text on public.test_attempt
  for each row execute function public.log_change('test_attempt');

-- ---------------------------------------------------------------- events: more kinds, weight, who; never changed
alter table public.test_event add column if not exists weight int not null default 0;
alter table public.test_event add column if not exists staff_id bigint references public.staff(id) on delete set null;
create index if not exists idx_fk_test_event_staff on public.test_event (staff_id) where staff_id is not null;
alter table public.test_event drop constraint if exists test_event_kind_check;
alter table public.test_event add constraint test_event_kind_check check (kind in (
  'start', 'resume', 'leave', 'return', 'outside', 'inside', 'auto_submit', 'submit', 'location_off', 'location_on',
  'ack', 'admit', 'fullscreen_exit', 'fullscreen_enter', 'blur', 'focus', 'copy', 'paste', 'contextmenu',
  'ip_change', 'ip_outside', 'second_device', 'same_device', 'unknown_device', 'silent',
  'warn', 'warn_seen', 'add_time', 'end', 'reviewed', 'file', 'flags_end'));

-- default weights (a test may override any of them in proctor_weights)
create or replace function app.proctor_weight(p_weights jsonb, p_kind text) returns int
language sql immutable set search_path = '' as $$
  select coalesce(case when p_weights ? p_kind and jsonb_typeof(p_weights -> p_kind) = 'number' then least(greatest((p_weights ->> p_kind)::int, 0), 100) end,
    case p_kind when 'leave' then 3 when 'blur' then 1 when 'fullscreen_exit' then 3 when 'copy' then 2 when 'paste' then 3 when 'contextmenu' then 1
      when 'ip_change' then 2 when 'ip_outside' then 10 when 'second_device' then 10 when 'unknown_device' then 2 when 'silent' then 2
      when 'outside' then 3 when 'location_off' then 1 else 0 end);
$$;

-- every event: its weight is set by the server (never by the caller), the attempt's score and counts only go up
create or replace function app.test_event_before() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_w jsonb;
begin
  if tg_op = 'UPDATE' then raise exception 'Test events cannot be changed'; end if;
  if tg_op = 'DELETE' then
    if pg_trigger_depth() < 2 then raise exception 'Test events cannot be removed'; end if;   -- only with their attempt or test
    return old;
  end if;
  select t.proctor_weights into v_w from public.test_attempt a join public.test_paper t on t.id = a.test_id where a.id = new.attempt_id;
  new.weight := app.proctor_weight(coalesce(v_w, '{}'::jsonb), new.kind);
  new.at := now();
  return new;
end $$;
drop trigger if exists trg_test_event_before on public.test_event;
create trigger trg_test_event_before before insert or update or delete on public.test_event for each row execute function app.test_event_before();

-- the attempt's score and the count of that kind go up; past the test's "end at" score the attempt is submitted (once)
create or replace function app.add_suspicion(p_attempt bigint, p_kind text, p_weight int) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.test_attempt; t public.test_paper;
begin
  if coalesce(p_weight, 0) <= 0 then return; end if;
  update public.test_attempt set suspicion = suspicion + p_weight,
    flag_counts = jsonb_set(flag_counts, array[p_kind], to_jsonb(coalesce((flag_counts ->> p_kind)::int, 0) + 1))
  where id = p_attempt returning * into a;
  select * into t from public.test_paper where id = a.test_id;
  if t.proctor and t.susp_end is not null and a.submitted_at is null and a.suspicion >= t.susp_end then
    update public.test_attempt set submitted_at = least(now(), deadline), auto_reason = 'flags' where id = a.id;
    insert into public.test_event (school_id, attempt_id, kind, data) values (a.school_id, a.id, 'flags_end', jsonb_build_object('score', a.suspicion, 'limit', t.susp_end));
    perform app.mark_attempt(a.id);
  end if;
end $$;
create or replace function app.test_event_after() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.add_suspicion(new.attempt_id, new.kind, new.weight);
  return null;
end $$;
drop trigger if exists trg_test_event_after on public.test_event;
create trigger trg_test_event_after after insert on public.test_event for each row execute function app.test_event_after();
revoke all on function app.test_event_before(), app.test_event_after(), app.proctor_weight(jsonb, text), app.add_suspicion(bigint, text, int) from public, anon, authenticated;

-- ---------------------------------------------------------------- admission (written by the CampusTwin server only)
-- one row per test and student: the sign-in session, network address and device seen by the server, and when
create table if not exists public.test_admission (
  test_id     bigint not null references public.test_paper(id) on delete cascade,
  student_id  bigint not null references public.student(id) on delete cascade,
  school_id   bigint not null references public.school(id) on delete cascade,
  session_id  uuid not null,
  ip          inet,
  device_id   uuid,
  device_name text,
  at          timestamptz not null default now(),
  primary key (test_id, student_id)
);
create index if not exists idx_fk_test_admission_student on public.test_admission (student_id);
create index if not exists idx_fk_test_admission_school on public.test_admission (school_id);
alter table public.test_admission enable row level security;
drop policy if exists tenant_isolation on public.test_admission;
create policy tenant_isolation on public.test_admission as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
revoke all on public.test_admission from anon, authenticated;
grant all on public.test_admission to service_role;
drop trigger if exists trg_log_change on public.test_admission;
create trigger trg_log_change after insert or delete on public.test_admission for each row execute function public.log_change('test_admission');

-- ---------------------------------------------------------------- helpers
-- the sign-in session of this call (from the verified token; cannot be chosen by the caller)
create or replace function app.jwt_session() returns uuid
language sql stable set search_path = '' as $$
  select case when (auth.jwt() ->> 'session_id') ~ '^[0-9a-f-]{36}$' then (auth.jwt() ->> 'session_id')::uuid end;
$$;

-- an exam-cell online exam (linked to an exam timetable paper)
create or replace function app.is_exam_test(p_test bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.test_paper t where t.id = p_test and t.exam_paper_id is not null);
$$;

-- may run (edit, publish, see answers, mark, release) this test: an exam-cell online exam is run by the examinations
-- department only (not the subject teachers, so the paper stays confidential); any other test as before
create or replace function app.runs_test(p_test bigint, p_subject bigint, p_sections bigint[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when p_test is not null and app.is_exam_test(p_test)
    then coalesce(app.is_exams(), false) and exists (select 1 from public.test_paper t where t.id = p_test and t.school_id = public.current_school_id())
    else app.can_run_test(p_subject, p_sections) end;
$$;

-- results may be seen by the student: shown at once, or released by the teacher / examinations department
create or replace function app.results_visible(p_test bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select t.results_mode = 'instant' or t.results_released_at is not null from public.test_paper t where t.id = p_test), false);
$$;

-- an exam-cell online exam is for students registered for its exam session (when the session needs registration)
create or replace function app.exam_test_eligible(p_paper bigint, p_student bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select not coalesce(s.needs_registration, false) or exists (select 1 from public.exam_registration r where r.session_id = s.id and r.student_id = p_student and r.cancelled_at is null)
                   from public.exam_paper p join public.exam_session s on s.id = p.session_id where p.id = p_paper), true);
$$;

-- is the address inside the test's allowed ranges (no ranges = anywhere)
create or replace function app.ip_allowed(p_ranges cidr[], p_ip inet) returns boolean
language sql immutable set search_path = '' as $$
  select cardinality(coalesce(p_ranges, '{}')) = 0 or (p_ip is not null and exists (select 1 from unnest(p_ranges) r where p_ip <<= r));
$$;

revoke all on function app.jwt_session(), app.is_exam_test(bigint), app.runs_test(bigint, bigint, bigint[]), app.results_visible(bigint),
  app.exam_test_eligible(bigint, bigint), app.ip_allowed(cidr[], inet) from public, anon;
grant execute on function app.jwt_session(), app.is_exam_test(bigint), app.runs_test(bigint, bigint, bigint[]), app.results_visible(bigint),
  app.exam_test_eligible(bigint, bigint), app.ip_allowed(cidr[], inet) to authenticated;

commit;
notify pgrst, 'reload schema';

-- 0982: Course feedback (students rate each teacher of each course they are registered in), colleges and universities only.
-- Plan: eternity-plans/student-lifecycle/03-during-the-semester.md section 11 (gap 1). NAAC 1.4 / 2.7 evidence.
--
-- NAME. "Course feedback", so it is not mixed up with /dashboard/feedback (parent-to-class-teacher messages in schools).
-- WHY NOT FORMS (0210/0214) OR THE OBE SURVEYS (0491). comms.form_response keeps the user id beside the answers, so an
--   "anonymous" form is anonymous on screen only, and forms go to sections, not to the registered students of a course with
--   one answer per teacher. The OBE surveys rate course outcomes (one survey per course, items tied to COs). This file follows
--   the OBE surveys' privacy shape (who answered kept apart from what was answered) with one answer per course and teacher.
-- EDITION. Colleges and universities only (IQAC / NAAC). Schools: not offered (every function refuses outside higher education).
--
-- WHAT IT HOLDS (acad schema, school_id, restrictive tenant rule; no table is readable or writable directly, only the functions):
--   cfb_setting   per institution: minimum answers before any per-teacher result is shown (default 5), and the optional rule
--                 "give course feedback before downloading the hall ticket".
--   cfb_question  the institution's question set (empty = the default UGC / NAAC-style set below). Rated 1 to 5.
--   cfb_window    one mid-semester and one end-semester window per semester, opened by the academic office / IQAC. The
--                 questions are copied into the window when it opens, so later edits never change answers already given.
--   cfb_due       who should answer what: one row per (student, course, teacher), built from the semester's course registrations
--                 (and the teacher allotments of the student's section, lab batch respected). Only a done flag; no time, no answer.
--   cfb_answer    what was answered: course, teacher, department, the ratings and an optional comment. NO student, no time, a
--                 random id, so it cannot be put in order or joined back to cfb_due.
-- WHO SEES WHAT (scores and comments only once the window has closed AND the course-teacher has at least the minimum answers):
--   the teacher: own rows; the HoD (and a Dean): their departments' rows; IQAC / office / principal / head / governing body: all,
--   with the NAAC export. Response rates (counts only) show while the window is open.
-- HALL TICKET RULE. public.cfb_hall_ticket_hold(student) says whether the student still owes feedback in an open end-semester
--   window when the institution has the rule on. The hall ticket code (exam files, another helper's area) calls it; until it
--   does, the student page shows the rule.
-- scripts/test-0982.sql: the flow, anonymity (no student id anywhere in the answers), the minimum, scopes, refusals, schools.
-- Undo: drop the five tables acad.cfb_* and the functions app._cfb_* / public.cfb_* (nothing else uses them).
begin;

create table if not exists acad.cfb_setting (
  school_id        bigint primary key references public.school(id) on delete cascade,
  min_responses    smallint not null default 5 check (min_responses between 3 and 50),
  hall_ticket_rule boolean not null default false,
  updated_by       bigint references public.staff(id) on delete set null,
  updated_at       timestamptz not null default now()
);

create table if not exists acad.cfb_question (
  id        bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  seq       smallint not null check (seq between 1 and 30),
  prompt    text not null check (char_length(btrim(prompt)) between 3 and 300),
  unique (school_id, seq)
);

create table if not exists acad.cfb_window (
  id          bigint generated always as identity primary key,
  school_id   bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  semester_id bigint not null references public.semester(id) on delete cascade,
  kind        text not null check (kind in ('mid', 'end')),
  opens_at    timestamptz not null,
  closes_at   timestamptz not null,
  status      text not null default 'draft' check (status in ('draft', 'open', 'closed')),
  questions   jsonb not null default '[]'::jsonb,           -- copied when opened: [{"k":"1","prompt":"..."}]
  created_by  bigint references public.staff(id) on delete set null,
  created_at  timestamptz not null default now(),
  opened_at   timestamptz,
  closed_at   timestamptz,
  check (closes_at > opens_at),
  unique (semester_id, kind)
);
create index if not exists idx_cfb_window_school on acad.cfb_window (school_id, status);
create index if not exists idx_fk_cfb_window_created_by on acad.cfb_window (created_by) where created_by is not null;

create table if not exists acad.cfb_due (
  school_id     bigint not null references public.school(id) on delete cascade,
  window_id     bigint not null references acad.cfb_window(id) on delete cascade,
  student_id    bigint not null references public.student(id) on delete cascade,
  course_id     bigint not null references acad.course(id) on delete cascade,
  staff_id      bigint not null references public.staff(id) on delete cascade,
  department_id bigint references public.department(id) on delete set null,
  section_id    bigint references public.section(id) on delete set null,
  done          boolean not null default false,
  primary key (window_id, student_id, course_id, staff_id)
);
create index if not exists idx_cfb_due_pair on acad.cfb_due (window_id, course_id, staff_id);
create index if not exists idx_cfb_due_student on acad.cfb_due (student_id);
create index if not exists idx_cfb_due_staff on acad.cfb_due (staff_id);
create index if not exists idx_cfb_due_course on acad.cfb_due (course_id);
create index if not exists idx_cfb_due_dept on acad.cfb_due (department_id) where department_id is not null;
create index if not exists idx_cfb_due_section on acad.cfb_due (section_id) where section_id is not null;

create table if not exists acad.cfb_answer (
  id            uuid primary key default gen_random_uuid(),
  school_id     bigint not null references public.school(id) on delete cascade,
  window_id     bigint not null references acad.cfb_window(id) on delete cascade,
  course_id     bigint not null references acad.course(id) on delete cascade,
  staff_id      bigint not null references public.staff(id) on delete cascade,
  department_id bigint references public.department(id) on delete set null,
  ratings       jsonb not null,
  comment       text check (comment is null or char_length(comment) <= 1000)
);
create index if not exists idx_cfb_answer_pair on acad.cfb_answer (window_id, course_id, staff_id);
create index if not exists idx_cfb_answer_staff on acad.cfb_answer (staff_id);
create index if not exists idx_cfb_answer_course on acad.cfb_answer (course_id);
create index if not exists idx_cfb_answer_dept on acad.cfb_answer (department_id) where department_id is not null;
create index if not exists idx_cfb_answer_school on acad.cfb_answer (school_id);

do $$
declare t text;
begin
  foreach t in array array['cfb_setting', 'cfb_question', 'cfb_window', 'cfb_due', 'cfb_answer'] loop
    execute format('alter table acad.%I enable row level security', t);
    execute format('drop policy if exists tenant_isolation on acad.%I', t);
    execute format('create policy tenant_isolation on acad.%I as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('revoke all on acad.%I from public, anon, authenticated', t);
    execute format('grant all on acad.%I to service_role', t);
  end loop;
end $$;

-- the change log: settings, questions and windows only (never who answered, never the answers)
do $$
declare t record;
begin
  for t in select * from (values ('cfb_setting', 'course feedback settings'), ('cfb_question', 'course feedback question'), ('cfb_window', 'course feedback window')) v(tbl, words) loop
    execute format('drop trigger if exists trg_log_change on acad.%I', t.tbl);
    execute format('create trigger trg_log_change after insert or update or delete on acad.%I for each row execute function public.log_change(%L)', t.tbl, t.words);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Who (internal: revoked from everyone; the public functions below call them)
-- ---------------------------------------------------------------------------------------------------------------------
-- opens windows, sets the questions and the rules: the IQAC (accreditation), the head, a Registrar where ticked, the office
create or replace function app._cfb_runs() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.is_higher_ed(public.current_school_id()), false) and (app.does_accreditation() or coalesce(app.is_admin_scope(), false));
$$;
-- reads every course and teacher: the above plus the governing body and the deputy head
create or replace function app._cfb_all() returns boolean
language sql stable security definer set search_path = '' as $$
  select app._cfb_runs() or (coalesce(public.is_higher_ed(public.current_school_id()), false) and (app.has_access('governing') or app.has_access('deputy_head') or app.has_access('head')));
$$;
-- departments a HoD or Dean reads
create or replace function app._cfb_depts() returns bigint[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array(select d from app.my_headed_departments() d union select d from app.my_dean_departments() d), '{}'::bigint[]);
$$;

create or replace function app._cfb_default_questions() returns text[]
language sql immutable set search_path = '' as $$
  select array[
    'The teacher explains the subject clearly.',
    'The teacher comes well prepared for class.',
    'The teacher completes the syllabus on time.',
    'The teacher encourages questions and discussion.',
    'The teacher uses examples, practical work or digital tools to explain.',
    'The teacher is fair in internal assessment and returns checked work with comments.',
    'The teacher is available to clear doubts outside class.',
    'The teacher is punctual and takes classes regularly.',
    'Overall, how good is this teacher''s teaching?'];
$$;

-- the questions in force now: the institution's, else the default set
create or replace function app._cfb_questions(p_school bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select jsonb_agg(jsonb_build_object('k', q.seq::text, 'prompt', q.prompt) order by q.seq) from acad.cfb_question q where q.school_id = p_school),
    (select jsonb_agg(jsonb_build_object('k', i::text, 'prompt', d.p) order by i) from unnest(app._cfb_default_questions()) with ordinality d(p, i)));
$$;

create or replace function app._cfb_min(p_school bigint) returns int
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.min_responses::int from acad.cfb_setting s where s.school_id = p_school), 5);
$$;

-- a window is closed when the office closed it or its closing time has passed
create or replace function app._cfb_closed(w acad.cfb_window) returns boolean
language sql stable set search_path = '' as $$ select w.status = 'closed' or (w.status = 'open' and now() >= w.closes_at); $$;

-- Who should answer: every registered student of the semester, for each course, each teacher allotted to that course in the
-- student's (attending) section that year; a teacher of a lab batch only for the students of that batch. Without course
-- registration that semester: the section's subjects that are this semester's courses of the programme.
create or replace function app._cfb_targets(p_window bigint)
returns table (student_id bigint, course_id bigint, staff_id bigint, department_id bigint, section_id bigint)
language plpgsql stable security definer set search_path = '' as $$
declare w acad.cfb_window; sm public.semester; v_par int;
begin
  select * into w from acad.cfb_window x where x.id = p_window;
  select * into sm from public.semester x where x.id = w.semester_id;
  v_par := case sm.kind when 'odd' then 1 when 'even' then 0 else null end;
  if exists (select 1 from acad.course_registration cr where cr.semester_id = sm.id and cr.school_id = w.school_id) then
    return query
    select distinct cr.student_id, pc.course_id, ta.staff_id, coalesce(c.department_id, pg.department_id), sec.sid
      from acad.course_registration cr
      join acad.programme_course pc on pc.id = cr.programme_course_id
      join acad.course c on c.id = pc.course_id
      join public.programme pg on pg.id = pc.programme_id
      join public.student st on st.id = cr.student_id and st.status = 'active'
      cross join lateral (select coalesce(cr.attend_section_id, (select e.section_id from public.student_enrollment e
                            where e.student_id = cr.student_id and e.academic_year_id = sm.academic_year_id and e.status = 'active' limit 1)) sid) sec
      join public.teacher_allotment ta on ta.section_id = sec.sid and ta.academic_year_id = sm.academic_year_id and ta.school_id = w.school_id
      join public.subject sb on sb.id = ta.subject_id and sb.course_id = pc.course_id
     where cr.semester_id = sm.id and cr.school_id = w.school_id and cr.withdrawn_at is null and cr.status in ('registered', 'approved')
       and (ta.batch is null or exists (select 1 from public.section_batch_member bm where bm.section_id = ta.section_id and bm.label = ta.batch and bm.student_id = cr.student_id));
  else
    return query
    select distinct e.student_id, sb.course_id, ta.staff_id, coalesce(c.department_id, pg.department_id), e.section_id
      from public.student_enrollment e
      join public.student st on st.id = e.student_id and st.status = 'active'
      join public.section s on s.id = e.section_id
      join public.class cl on cl.id = s.class_id
      join public.programme pg on pg.id = cl.programme_id
      join public.teacher_allotment ta on ta.section_id = e.section_id and ta.academic_year_id = sm.academic_year_id
      join public.subject sb on sb.id = ta.subject_id and sb.course_id is not null
      join acad.course c on c.id = sb.course_id
     where e.academic_year_id = sm.academic_year_id and e.status = 'active' and e.school_id = w.school_id
       and (v_par is null or exists (select 1 from acad.programme_course pc where pc.programme_id = pg.id and pc.course_id = sb.course_id
                                       and pc.semester_no = cl.year_no * 2 - v_par))
       and (ta.batch is null or exists (select 1 from public.section_batch_member bm where bm.section_id = ta.section_id and bm.label = ta.batch and bm.student_id = e.student_id));
  end if;
end $$;

-- (Re)build the list: rows already answered stay; unanswered rows that no longer apply (dropped course, teacher changed) go.
-- Returns the rows added.
create or replace function app._cfb_build(p_window bigint) returns int
language plpgsql security definer set search_path = '' as $$
declare v_school bigint; v_n int;
begin
  select w.school_id into v_school from acad.cfb_window w where w.id = p_window;
  with t as materialized (select * from app._cfb_targets(p_window)),
  gone as (delete from acad.cfb_due d where d.window_id = p_window and not d.done
            and not exists (select 1 from t where t.student_id = d.student_id and t.course_id = d.course_id and t.staff_id = d.staff_id))
  insert into acad.cfb_due (school_id, window_id, student_id, course_id, staff_id, department_id, section_id)
  select v_school, p_window, t.student_id, t.course_id, t.staff_id, t.department_id, t.section_id from t
  on conflict do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Settings and questions (the academic office / IQAC)
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.cfb_settings() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if not coalesce(public.is_higher_ed(v_school), false) then raise exception 'Course feedback is for colleges and universities'; end if;
  if not (app._cfb_all() or app.my_staff_id() is not null) then raise exception 'Only staff can read the course feedback settings'; end if;
  return jsonb_build_object(
    'can_edit', app._cfb_runs(),
    'min_responses', app._cfb_min(v_school),
    'hall_ticket_rule', coalesce((select s.hall_ticket_rule from acad.cfb_setting s where s.school_id = v_school), false),
    'default_questions', not exists (select 1 from acad.cfb_question q where q.school_id = v_school),
    'questions', app._cfb_questions(v_school));
end $$;

create or replace function public.cfb_save_settings(p_min int, p_hall_ticket boolean, p_questions jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_q text[];
begin
  if not app._cfb_runs() then raise exception 'Only the IQAC or the academic office can change course feedback'; end if;
  if p_min is null or p_min < 3 or p_min > 50 then raise exception 'The minimum number of answers is between 3 and 50'; end if;
  select coalesce(array_agg(btrim(x) order by o), '{}') into v_q
    from jsonb_array_elements_text(coalesce(p_questions, '[]'::jsonb)) with ordinality t(x, o) where btrim(x) <> '';
  if cardinality(v_q) > 30 then raise exception 'At most 30 questions'; end if;
  if exists (select 1 from unnest(v_q) x where char_length(x) < 3 or char_length(x) > 300) then raise exception 'Each question is 3 to 300 letters'; end if;
  insert into acad.cfb_setting (school_id, min_responses, hall_ticket_rule, updated_by)
  values (v_school, p_min, coalesce(p_hall_ticket, false), app.my_staff_id())
  on conflict (school_id) do update set min_responses = excluded.min_responses, hall_ticket_rule = excluded.hall_ticket_rule,
         updated_by = excluded.updated_by, updated_at = now();
  -- an empty list (or exactly the default set) means "use the default set"; windows keep their own copy either way
  delete from acad.cfb_question where school_id = v_school;
  if cardinality(v_q) > 0 and v_q is distinct from app._cfb_default_questions() then
    insert into acad.cfb_question (school_id, seq, prompt) select v_school, o, x from unnest(v_q) with ordinality t(x, o);
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Windows
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.cfb_save_window(p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_school bigint := public.current_school_id(); v_id bigint := nullif(p ->> 'id', '')::bigint; w acad.cfb_window;
  v_sem bigint := nullif(p ->> 'semester_id', '')::bigint; v_kind text := p ->> 'kind';
  v_from timestamptz := nullif(p ->> 'opens_at', '')::timestamptz; v_to timestamptz := nullif(p ->> 'closes_at', '')::timestamptz;
begin
  if not app._cfb_runs() then raise exception 'Only the IQAC or the academic office can open course feedback'; end if;
  if v_from is null or v_to is null then raise exception 'Enter when it opens and when it closes'; end if;
  if v_to <= v_from then raise exception 'It must close after it opens'; end if;
  if v_id is null then
    if v_kind not in ('mid', 'end') then raise exception 'Choose mid-semester or end-semester'; end if;
    if not exists (select 1 from public.semester s where s.id = v_sem and s.school_id = v_school) then raise exception 'Choose the semester'; end if;
    insert into acad.cfb_window (school_id, semester_id, kind, opens_at, closes_at, created_by)
    values (v_school, v_sem, v_kind, v_from, v_to, app.my_staff_id()) returning id into v_id;
  else
    select * into w from acad.cfb_window where id = v_id and school_id = v_school for update;
    if w.id is null then raise exception 'That feedback window could not be found'; end if;
    if w.status = 'closed' then raise exception 'This window is closed'; end if;
    if w.status = 'open' and v_from <> w.opens_at and w.opens_at <= now() then raise exception 'It has already opened: only the closing time can change'; end if;
    update acad.cfb_window set opens_at = v_from, closes_at = v_to where id = w.id;
  end if;
  return v_id;
exception when unique_violation then raise exception 'This semester already has a % feedback window', case when v_kind = 'mid' then 'mid-semester' else 'end-semester' end;
end $$;

-- publish: copy the questions, build who answers; students see it from its opening time
create or replace function public.cfb_open_window(p_id bigint) returns int
language plpgsql security definer set search_path = '' as $$
declare w acad.cfb_window; v_n int;
begin
  if not app._cfb_runs() then raise exception 'Only the IQAC or the academic office can open course feedback'; end if;
  select * into w from acad.cfb_window where id = p_id and school_id = public.current_school_id() for update;
  if w.id is null then raise exception 'That feedback window could not be found'; end if;
  if w.status <> 'draft' then raise exception 'This window is already open or closed'; end if;
  if w.closes_at <= now() then raise exception 'Its closing time has passed: change it first'; end if;
  update acad.cfb_window set status = 'open', opened_at = now(), questions = app._cfb_questions(w.school_id) where id = w.id;
  v_n := app._cfb_build(w.id);
  return v_n;
end $$;

-- late registrations or teacher changes: add the new rows, drop unanswered ones that no longer apply
create or replace function public.cfb_refresh_window(p_id bigint) returns int
language plpgsql security definer set search_path = '' as $$
declare w acad.cfb_window;
begin
  if not app._cfb_runs() then raise exception 'Only the IQAC or the academic office can do this'; end if;
  select * into w from acad.cfb_window where id = p_id and school_id = public.current_school_id() for update;
  if w.id is null then raise exception 'That feedback window could not be found'; end if;
  if w.status <> 'open' or app._cfb_closed(w) then raise exception 'Only an open window can be refreshed'; end if;
  return app._cfb_build(w.id);
end $$;

create or replace function public.cfb_close_window(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare w acad.cfb_window;
begin
  if not app._cfb_runs() then raise exception 'Only the IQAC or the academic office can do this'; end if;
  select * into w from acad.cfb_window where id = p_id and school_id = public.current_school_id() for update;
  if w.id is null then raise exception 'That feedback window could not be found'; end if;
  if w.status = 'draft' then raise exception 'This window was never opened: delete it instead'; end if;
  update acad.cfb_window set status = 'closed', closed_at = coalesce(closed_at, now()), closes_at = least(closes_at, now()) where id = w.id and status <> 'closed';
end $$;

create or replace function public.cfb_delete_window(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app._cfb_runs() then raise exception 'Only the IQAC or the academic office can do this'; end if;
  if exists (select 1 from acad.cfb_answer a where a.window_id = p_id) then raise exception 'Students have answered this window: close it instead'; end if;
  delete from acad.cfb_window where id = p_id and school_id = public.current_school_id();
  if not found then raise exception 'That feedback window could not be found'; end if;
end $$;

-- a reminder to every student who still owes feedback in an open window (once a day at most)
create or replace function public.cfb_remind(p_id bigint) returns int
language plpgsql security definer set search_path = '' as $$
declare w acad.cfb_window; v_n int := 0; r record; v_day text := to_char((now() at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD');
begin
  if not app._cfb_runs() then raise exception 'Only the IQAC or the academic office can do this'; end if;
  select * into w from acad.cfb_window where id = p_id and school_id = public.current_school_id();
  if w.id is null then raise exception 'That feedback window could not be found'; end if;
  if w.status <> 'open' or app._cfb_closed(w) or now() < w.opens_at then raise exception 'Reminders go only while the window is open'; end if;
  for r in select d.student_id, count(*) n from acad.cfb_due d where d.window_id = w.id and not d.done group by d.student_id loop
    if public.notify_safe(w.school_id, 'announcement', 'cfb:' || w.id || ':' || r.student_id || ':' || v_day, null, null, r.student_id, '{}'::jsonb,
         'Course feedback is waiting',
         'You have ' || r.n || ' teacher' || case when r.n = 1 then '' else 's' end || ' left to rate. It is anonymous: teachers see only totals. Closes '
           || to_char(w.closes_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI') || '.',
         '/dashboard/course-feedback') is not null then v_n := v_n + 1; end if;
  end loop;
  return v_n;
end $$;

-- the windows, with response counts, for anyone who reads some result; teachers see the windows they are rated in
create or replace function public.cfb_windows() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_all boolean; v_runs boolean; v_d bigint[]; v_me bigint := app.my_staff_id();
begin
  if not coalesce(public.is_higher_ed(v_school), false) then raise exception 'Course feedback is for colleges and universities'; end if;
  if v_me is null and not app._cfb_all() then raise exception 'Only staff can read course feedback'; end if;
  v_all := app._cfb_all(); v_runs := app._cfb_runs(); v_d := app._cfb_depts();
  return jsonb_build_object(
    'can_run', v_runs, 'can_all', v_all, 'is_hod', cardinality(v_d) > 0, 'min_responses', app._cfb_min(v_school),
    'semesters', case when v_runs then coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'label', y.name || ' ' || case s.kind when 'odd' then 'odd' when 'even' then 'even' else 'summer' end || ' semester',
                         'current', s.is_current) order by s.starts_on desc)
                     from public.semester s join public.academic_year y on y.id = s.academic_year_id where s.school_id = v_school), '[]'::jsonb) else '[]'::jsonb end,
    'windows', coalesce((
      select jsonb_agg(jsonb_build_object('id', w.id, 'semester_id', w.semester_id, 'kind', w.kind, 'status', w.status, 'closed', app._cfb_closed(w),
               'opens_at', w.opens_at, 'closes_at', w.closes_at, 'semester', y.name || ' ' || case s.kind when 'odd' then 'odd' when 'even' then 'even' else 'summer' end || ' semester',
               'due', x.due, 'done', x.done, 'students', x.students, 'students_done', x.students_done) order by w.opens_at desc)
        from acad.cfb_window w join public.semester s on s.id = w.semester_id join public.academic_year y on y.id = s.academic_year_id
        cross join lateral (
          select count(*) due, count(*) filter (where d.done) done, count(distinct d.student_id) students,
                 count(distinct d.student_id) - count(distinct d.student_id) filter (where not d.done) students_done
            from acad.cfb_due d where d.window_id = w.id
             and (v_all or d.department_id = any(v_d) or d.staff_id = v_me)) x
       where w.school_id = v_school
         and (v_all or (w.status <> 'draft' and exists (select 1 from acad.cfb_due d where d.window_id = w.id and (d.department_id = any(v_d) or d.staff_id = v_me))))), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Students: what is waiting, and answering (one answer per course and teacher; it cannot be changed)
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.cfb_my() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_st bigint := app.me_student(); v_school bigint := public.current_school_id();
begin
  if v_st is null or not coalesce(public.is_higher_ed(v_school), false) then raise exception 'Course feedback is for college and university students'; end if;
  return jsonb_build_object(
    'hall_ticket_rule', coalesce((select s.hall_ticket_rule from acad.cfb_setting s where s.school_id = v_school), false),
    'windows', coalesce((
      select jsonb_agg(jsonb_build_object('id', w.id, 'kind', w.kind, 'closes_at', w.closes_at, 'questions', w.questions,
               'items', (select jsonb_agg(jsonb_build_object('course_id', d.course_id, 'staff_id', d.staff_id, 'code', c.code, 'course', c.name,
                                   'teacher', st.full_name, 'done', d.done) order by d.done, c.code, st.full_name)
                           from acad.cfb_due d join acad.course c on c.id = d.course_id join public.staff st on st.id = d.staff_id
                          where d.window_id = w.id and d.student_id = v_st)) order by w.closes_at)
        from acad.cfb_window w
       where w.school_id = v_school and w.status = 'open' and now() >= w.opens_at and now() < w.closes_at
         and exists (select 1 from acad.cfb_due d where d.window_id = w.id and d.student_id = v_st)), '[]'::jsonb));
end $$;

create or replace function public.cfb_submit(p_window bigint, p_course bigint, p_staff bigint, p_ratings jsonb, p_comment text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_st bigint := app.me_student(); w acad.cfb_window; d acad.cfb_due; q jsonb; v jsonb; v_clean jsonb := '{}'::jsonb; v_c text := nullif(btrim(coalesce(p_comment, '')), '');
begin
  if v_st is null then raise exception 'Only the student can give course feedback'; end if;
  select * into w from acad.cfb_window where id = p_window and school_id = public.current_school_id();
  if w.id is null or w.status <> 'open' or now() < w.opens_at then raise exception 'This feedback is not open'; end if;
  if now() >= w.closes_at then raise exception 'This feedback has closed'; end if;
  select * into d from acad.cfb_due x where x.window_id = w.id and x.student_id = v_st and x.course_id = p_course and x.staff_id = p_staff for update;
  if d.window_id is null then raise exception 'This teacher is not in your feedback list'; end if;
  if d.done then raise exception 'You have already rated this teacher for this course'; end if;
  if v_c is not null and char_length(v_c) > 1000 then raise exception 'Keep the comment under 1000 letters'; end if;
  for q in select * from jsonb_array_elements(w.questions) loop
    v := coalesce(p_ratings, '{}'::jsonb) -> (q ->> 'k');
    if v is null or jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not in (1, 2, 3, 4, 5) then raise exception 'Rate every question from 1 to 5'; end if;
    v_clean := v_clean || jsonb_build_object(q ->> 'k', (v #>> '{}')::int);
  end loop;
  update acad.cfb_due set done = true where window_id = d.window_id and student_id = d.student_id and course_id = d.course_id and staff_id = d.staff_id;
  insert into acad.cfb_answer (school_id, window_id, course_id, staff_id, department_id, ratings, comment)
  values (w.school_id, w.id, d.course_id, d.staff_id, d.department_id, v_clean, v_c);
end $$;

-- hall ticket rule: what the student still owes in an open end-semester window, or null (nothing owed, or the rule is off)
create or replace function public.cfb_hall_ticket_hold(p_student bigint) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint; v_n int;
begin
  select st.school_id into v_school from public.student st where st.id = p_student;
  if v_school is null or v_school is distinct from public.current_school_id() then return null; end if;
  if not (coalesce(app.owns_student(p_student), false) or coalesce(public.staff_sees_student(p_student), false)) then return null; end if;
  if not coalesce((select s.hall_ticket_rule from acad.cfb_setting s where s.school_id = v_school), false) then return null; end if;
  select count(*) into v_n from acad.cfb_due d join acad.cfb_window w on w.id = d.window_id
   where d.student_id = p_student and not d.done and w.kind = 'end' and w.status = 'open' and now() >= w.opens_at and now() < w.closes_at;
  return case when v_n > 0 then 'Give your course feedback first (' || v_n || ' left)' end;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Results
-- ---------------------------------------------------------------------------------------------------------------------
-- One row per course and teacher the caller may read. Scores only when the window has closed and at least the minimum answered.
create or replace function public.cfb_report(p_window bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_school bigint := public.current_school_id(); w acad.cfb_window; v_all boolean := app._cfb_all(); v_d bigint[] := app._cfb_depts();
  v_me bigint := app.my_staff_id(); v_min int; v_closed boolean;
begin
  if not coalesce(public.is_higher_ed(v_school), false) then raise exception 'Course feedback is for colleges and universities'; end if;
  select * into w from acad.cfb_window where id = p_window and school_id = v_school;
  if w.id is null or (v_me is null and not v_all) then raise exception 'That feedback window could not be found'; end if;
  v_min := app._cfb_min(v_school); v_closed := app._cfb_closed(w);
  return jsonb_build_object(
    'id', w.id, 'kind', w.kind, 'status', w.status, 'closed', v_closed, 'opens_at', w.opens_at, 'closes_at', w.closes_at, 'min_responses', v_min,
    'questions', case when w.status = 'draft' then app._cfb_questions(v_school) else w.questions end, 'can_all', v_all,
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object('course_id', p.course_id, 'staff_id', p.staff_id, 'code', c.code, 'course', c.name, 'teacher', st.full_name,
               'department', dp.name, 'due', p.due, 'done', p.done, 'mine', p.staff_id = v_me,
               'shown', v_closed and a.n >= v_min, 'answers', case when v_closed and a.n >= v_min then a.n end,
               'average', case when v_closed and a.n >= v_min then a.overall end,
               'by_question', case when v_closed and a.n >= v_min then a.byq end,
               'comment_count', case when v_closed and a.n >= v_min then a.comments end) order by dp.name nulls last, c.code, st.full_name)
        from (select d.course_id, d.staff_id, min(d.department_id) department_id, count(*) due, count(*) filter (where d.done) done
                from acad.cfb_due d where d.window_id = w.id and (v_all or d.department_id = any(v_d) or d.staff_id = v_me)
               group by d.course_id, d.staff_id) p
        join acad.course c on c.id = p.course_id join public.staff st on st.id = p.staff_id
        left join public.department dp on dp.id = p.department_id
        cross join lateral (
          select count(*)::int n,
                 round(avg(r.val), 2) overall,
                 (select jsonb_object_agg(k, v) from (select r2.key k, round(avg(r2.value::numeric), 2) v
                     from acad.cfb_answer a2 cross join lateral jsonb_each_text(a2.ratings) r2
                    where a2.window_id = w.id and a2.course_id = p.course_id and a2.staff_id = p.staff_id group by r2.key) z) byq,
                 (select count(*) from acad.cfb_answer a3 where a3.window_id = w.id and a3.course_id = p.course_id and a3.staff_id = p.staff_id and a3.comment is not null)::int comments
            from acad.cfb_answer a cross join lateral (select avg(x.value::numeric) val from jsonb_each_text(a.ratings) x) r
           where a.window_id = w.id and a.course_id = p.course_id and a.staff_id = p.staff_id) a), '[]'::jsonb),
    -- response rate by section, for the office (counts of students only)
    'sections', case when v_all then coalesce((
      select jsonb_agg(jsonb_build_object('section', coalesce(cl.name || '-' || sc.name, 'No section'), 'students', x.students, 'finished', x.finished) order by cl.name, sc.name)
        from (select d.section_id, count(distinct d.student_id) students,
                     count(distinct d.student_id) - count(distinct d.student_id) filter (where not d.done) finished
                from acad.cfb_due d where d.window_id = w.id group by d.section_id) x
        left join public.section sc on sc.id = x.section_id left join public.class cl on cl.id = sc.class_id), '[]'::jsonb) else '[]'::jsonb end);
end $$;

-- the comments for one course and teacher (same rule as the scores), in no particular order
create or replace function public.cfb_comments(p_window bigint, p_course bigint, p_staff bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); w acad.cfb_window; v_dept bigint; v_n int;
begin
  select * into w from acad.cfb_window where id = p_window and school_id = v_school;
  if w.id is null then raise exception 'That feedback window could not be found'; end if;
  select min(d.department_id) into v_dept from acad.cfb_due d where d.window_id = w.id and d.course_id = p_course and d.staff_id = p_staff;
  if not (app._cfb_all() or v_dept = any(app._cfb_depts()) or p_staff = app.my_staff_id()) then raise exception 'That feedback window could not be found'; end if;
  if not app._cfb_closed(w) then raise exception 'Comments show after the window closes'; end if;
  select count(*) into v_n from acad.cfb_answer a where a.window_id = w.id and a.course_id = p_course and a.staff_id = p_staff;
  if v_n < app._cfb_min(v_school) then raise exception 'Too few answers to show anything without giving away who wrote it'; end if;
  return coalesce((select jsonb_agg(a.comment order by a.id) from acad.cfb_answer a
                    where a.window_id = w.id and a.course_id = p_course and a.staff_id = p_staff and a.comment is not null), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
revoke all on function app._cfb_runs(), app._cfb_all(), app._cfb_depts(), app._cfb_default_questions(), app._cfb_questions(bigint), app._cfb_min(bigint),
  app._cfb_closed(acad.cfb_window), app._cfb_targets(bigint), app._cfb_build(bigint) from public, anon, authenticated;
revoke all on function public.cfb_settings(), public.cfb_save_settings(int, boolean, jsonb), public.cfb_save_window(jsonb), public.cfb_open_window(bigint),
  public.cfb_refresh_window(bigint), public.cfb_close_window(bigint), public.cfb_delete_window(bigint), public.cfb_remind(bigint), public.cfb_windows(),
  public.cfb_my(), public.cfb_submit(bigint, bigint, bigint, jsonb, text), public.cfb_hall_ticket_hold(bigint), public.cfb_report(bigint),
  public.cfb_comments(bigint, bigint, bigint) from public, anon;
grant execute on function public.cfb_settings(), public.cfb_save_settings(int, boolean, jsonb), public.cfb_save_window(jsonb), public.cfb_open_window(bigint),
  public.cfb_refresh_window(bigint), public.cfb_close_window(bigint), public.cfb_delete_window(bigint), public.cfb_remind(bigint), public.cfb_windows(),
  public.cfb_my(), public.cfb_submit(bigint, bigint, bigint, jsonb, text), public.cfb_hall_ticket_hold(bigint), public.cfb_report(bigint),
  public.cfb_comments(bigint, bigint, bigint) to authenticated, service_role;

commit;
notify pgrst, 'reload schema';

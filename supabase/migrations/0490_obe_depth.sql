-- =============================================================================
-- 0490: outcome-based education in depth (colleges and universities only). Builds on 0270.
--   * question-level CO mapping: an exam or test (public.assessment) can be split into parts
--     (Q1a, Q1b, Q2 ...), each with its maximum and the one CO it measures; part marks are kept
--     beside the total in public.mark (the total is never changed here). Precedence, per test and
--     student: when the test has CO-mapped parts and the student has part marks (or is absent),
--     the parts count; otherwise the 0270 test-level CO tag counts. Never both.
--   * rubrics for assignments, projects, labs: criteria (each mapped to a CO, with a weight) marked
--     on named levels (e.g. Beginning..Exemplary); a level k of n gives weight x k / n marks.
--     Rubric criteria are parts too (obe_part.rubric_id), so they feed attainment the same way.
--   * direct CO attainment = 0270's rule over all three sources (% of students reaching the target %
--     -> level 3 at 70%, 2 at 60%, 1 at 50%). With no parts and no rubrics it equals app.co_levels
--     exactly (test-0490 checks this).
--   * indirect attainment (surveys, 0491) and targets: final = w x direct + (100 - w) x indirect,
--     w = school.obe_direct_weight (default 80); when no survey answers exist, final = direct.
--     A PO's direct attainment is built from the COs' DIRECT levels (not their final), so a
--     course-exit survey never counts twice; the PO's indirect comes from programme-exit,
--     alumni and employer surveys.
--   * targets: per CO / PO target level (0-3), else the institution's default (2); an action plan
--     (what, who, by when, outcome) for every gap, for NBA continuous improvement (criterion 7).
-- Writes only through the functions below; tables are read-only to the browser.
-- =============================================================================
begin;

-- ---- settings and targets ----------------------------------------------------------
alter table public.school add column if not exists obe_direct_weight numeric(5,2) not null default 80
  check (obe_direct_weight between 0 and 100);
alter table public.school add column if not exists obe_target_level numeric(3,2) not null default 2
  check (obe_target_level between 0 and 3);
alter table public.course_outcome add column if not exists target_level numeric(3,2) check (target_level is null or target_level between 0 and 3);
alter table public.programme_outcome add column if not exists target_level numeric(3,2) check (target_level is null or target_level between 0 and 3);

-- 0270's tables get the tenant wall and the change log they lacked
do $$
declare t record;
begin
  for t in select * from (values ('programme_outcome', 'Programme outcome'), ('course_outcome', 'Course outcome'),
                                 ('co_po_map', 'CO-PO mapping'), ('assessment_co', 'Test CO tag')) x(tbl, words) loop
    execute format('drop policy if exists tenant_isolation on public.%I', t.tbl);
    execute format('create policy tenant_isolation on public.%I as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t.tbl);
    execute format('drop trigger if exists trg_log_change on public.%I', t.tbl);
    execute format('create trigger trg_log_change after insert or update or delete on public.%I for each row execute function public.log_change(%L)', t.tbl, t.words);
  end loop;
end $$;

-- ---- who may mark a section's course ----------------------------------------------
-- a teacher allotted this subject in this section this year (higher education only)
create or replace function app.obe_teaches_pair(p_section bigint, p_subject bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.is_higher_ed(public.current_school_id()), false) and exists (
    select 1 from public.teacher_allotment ta where ta.staff_id = app.my_staff_id() and ta.section_id = p_section and ta.subject_id = p_subject
      and ta.school_id = public.current_school_id() and ta.academic_year_id = app.current_year_id());
$$;
-- may enter part marks / rubric scores for this section and subject
create or replace function app.obe_marks_pair(p_section bigint, p_subject bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.obe_teaches_pair(p_section, p_subject) or app.does_accreditation()
      or (coalesce(public.is_higher_ed(public.current_school_id()), false) and coalesce(app.is_exams(), false));
$$;
-- may see them: also those who read accreditation, the office and the head
create or replace function app.obe_reads_pair(p_section bigint, p_subject bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.obe_marks_pair(p_section, p_subject) or app.reads_accreditation()
      or (coalesce(public.is_higher_ed(public.current_school_id()), false) and coalesce(app.is_admin_scope(), false));
$$;
-- may change a course's outcomes work (COs, targets, CO action plans, course-exit surveys)
create or replace function app.obe_course_writer(p_course bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.does_accreditation() or (coalesce(public.is_higher_ed(public.current_school_id()), false) and app.teaches_course_now(p_course));
$$;
-- may change a programme's outcomes work (PO targets, PO action plans, programme surveys)
create or replace function app.obe_programme_writer() returns boolean
language sql stable security definer set search_path = '' as $$
  select app.does_accreditation() or coalesce(public.is_higher_ed(public.current_school_id()) and app.my_access_types() && array['dept_head', 'programme_coord'], false);
$$;
revoke all on function app.obe_teaches_pair(bigint, bigint), app.obe_marks_pair(bigint, bigint), app.obe_reads_pair(bigint, bigint),
  app.obe_course_writer(bigint), app.obe_programme_writer() from public, anon;
grant execute on function app.obe_teaches_pair(bigint, bigint), app.obe_marks_pair(bigint, bigint), app.obe_reads_pair(bigint, bigint),
  app.obe_course_writer(bigint), app.obe_programme_writer() to authenticated;

-- ---- rubrics -------------------------------------------------------------------------
create table if not exists public.obe_rubric (
  id               bigint generated always as identity primary key,
  school_id        bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  academic_year_id bigint not null references public.academic_year(id) on delete cascade,
  section_id       bigint not null references public.section(id) on delete cascade,
  subject_id       bigint not null references public.subject(id) on delete cascade,
  title            text not null check (char_length(title) between 1 and 160),
  kind             text not null default 'assignment' check (kind in ('assignment', 'project', 'lab', 'presentation', 'seminar', 'viva', 'other')),
  homework_id      bigint references public.homework(id) on delete set null,
  levels           text[] not null default array['Beginning', 'Developing', 'Proficient', 'Exemplary']
                   check (cardinality(levels) between 2 and 6),
  created_by       bigint references public.staff(id) on delete set null,
  created_at       timestamptz not null default now()
);
create index if not exists idx_obe_rubric_pair on public.obe_rubric (section_id, subject_id, academic_year_id);
create index if not exists idx_obe_rubric_subject on public.obe_rubric (subject_id);
create index if not exists idx_fk_obe_rubric_homework on public.obe_rubric (homework_id) where homework_id is not null;
create index if not exists idx_fk_obe_rubric_created_by on public.obe_rubric (created_by) where created_by is not null;

-- ---- parts: exam questions and rubric criteria ----------------------------------------
create table if not exists public.obe_part (
  id            bigint generated always as identity primary key,
  school_id     bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  assessment_id bigint references public.assessment(id) on delete cascade,
  rubric_id     bigint references public.obe_rubric(id) on delete cascade,
  seq           smallint not null default 0,
  label         text not null check (char_length(label) between 1 and 80),
  description   text check (description is null or char_length(description) <= 600),
  max_marks     numeric(6,2) not null check (max_marks > 0 and max_marks <= 1000),
  co_id         bigint references public.course_outcome(id) on delete set null,
  check (num_nonnulls(assessment_id, rubric_id) = 1)
);
create unique index if not exists uq_obe_part_assessment on public.obe_part (assessment_id, label) where assessment_id is not null;
create unique index if not exists uq_obe_part_rubric on public.obe_part (rubric_id, label) where rubric_id is not null;
create index if not exists idx_obe_part_co on public.obe_part (co_id) where co_id is not null;

create table if not exists public.obe_part_mark (
  school_id  bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  part_id    bigint not null references public.obe_part(id) on delete cascade,
  student_id bigint not null references public.student(id) on delete cascade,
  marks      numeric(6,2) not null check (marks >= 0),
  level      smallint check (level is null or level between 1 and 6),
  entered_by bigint references public.staff(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (part_id, student_id)
);
create index if not exists idx_obe_part_mark_student on public.obe_part_mark (student_id);
create index if not exists idx_fk_obe_part_mark_entered_by on public.obe_part_mark (entered_by) where entered_by is not null;

-- a part's CO must be of the test's / rubric's course; part marks follow the same locks as marks
create or replace function app.obe_part_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_course bigint; v_school bigint;
begin
  if new.assessment_id is not null then
    select sb.course_id, a.school_id into v_course, v_school from public.assessment a join public.subject sb on sb.id = a.subject_id where a.id = new.assessment_id;
  else
    select sb.course_id, r.school_id into v_course, v_school from public.obe_rubric r join public.subject sb on sb.id = r.subject_id where r.id = new.rubric_id;
  end if;
  if v_school is distinct from new.school_id then raise exception 'Unknown test or rubric'; end if;
  if new.co_id is not null and not exists (select 1 from public.course_outcome co where co.id = new.co_id and co.course_id = v_course and co.school_id = new.school_id) then
    raise exception 'That outcome belongs to a different course';
  end if;
  return new;
end $$;
drop trigger if exists trg_obe_part_guard on public.obe_part;
create trigger trg_obe_part_guard before insert or update on public.obe_part for each row execute function app.obe_part_guard();

create or replace function app.obe_part_mark_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p record; a record; v_sid bigint := coalesce(new.student_id, old.student_id);
begin
  select x.assessment_id, x.max_marks, x.school_id into p from public.obe_part x where x.id = coalesce(new.part_id, old.part_id);
  if tg_op <> 'DELETE' then
    if p.school_id is distinct from new.school_id then raise exception 'Unknown part'; end if;
    if new.marks > p.max_marks then raise exception 'Marks above the part''s maximum (%)', p.max_marks; end if;
  end if;
  if p.assessment_id is null then return coalesce(new, old); end if;
  -- the same three locks as public.mark (guard_locked_marks, guard_published_marks, guard_signed_cia)
  select x.section_id, x.subject_id, x.term, x.academic_year_id, x.assessment_type_id, x.school_id, sb.course_id into a
    from public.assessment x join public.subject sb on sb.id = x.subject_id where x.id = p.assessment_id;
  if public.term_locked(a.section_id, a.academic_year_id, a.term) then
    raise exception 'Marks for this term are locked for report cards. Ask the office to unlock the term first.';
  end if;
  if a.course_id is not null and exists (
       select 1 from public.course_result cr join public.semester s on s.id = cr.semester_id
       where cr.student_id = v_sid and cr.course_id = a.course_id and s.academic_year_id = a.academic_year_id
         and (case s.kind when 'odd' then 1 when 'even' then 2 end) = a.term) then
    raise exception 'This mark is part of a published result. The office revises the result with a reason first.';
  end if;
  if not exists (select 1 from public.eval_component ec join public.eval_scheme es on es.id = ec.scheme_id
                  where es.school_id = a.school_id and ec.part = 'ese' and ec.assessment_type_id = a.assessment_type_id)
     and exists (select 1 from public.cia_signoff cs join public.semester s on s.id = cs.semester_id
                  where cs.section_id = a.section_id and cs.subject_id = a.subject_id and s.academic_year_id = a.academic_year_id
                    and (case s.kind when 'odd' then 1 when 'even' then 2 end) = a.term) then
    raise exception 'Internal marks for this course are signed off; the Head of Department removes the sign-off first';
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists trg_obe_part_mark_guard on public.obe_part_mark;
create trigger trg_obe_part_mark_guard before insert or update or delete on public.obe_part_mark for each row execute function app.obe_part_mark_guard();

-- ---- action plans for gaps --------------------------------------------------------------
create table if not exists public.obe_action (
  id               bigint generated always as identity primary key,
  school_id        bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  academic_year_id bigint not null references public.academic_year(id) on delete cascade,
  co_id            bigint references public.course_outcome(id) on delete cascade,
  po_id            bigint references public.programme_outcome(id) on delete cascade,
  attained         numeric(4,2),
  target           numeric(4,2),
  action           text not null check (char_length(action) between 3 and 1000),
  owner_staff_id   bigint references public.staff(id) on delete set null,
  due_on           date,
  status           text not null default 'open' check (status in ('open', 'done', 'dropped')),
  outcome          text check (outcome is null or char_length(outcome) <= 1000),
  created_by       bigint references public.staff(id) on delete set null,
  created_at       timestamptz not null default now(),
  closed_at        timestamptz,
  check (num_nonnulls(co_id, po_id) = 1)
);
create index if not exists idx_obe_action_co on public.obe_action (co_id) where co_id is not null;
create index if not exists idx_obe_action_po on public.obe_action (po_id) where po_id is not null;
create index if not exists idx_obe_action_year on public.obe_action (school_id, academic_year_id);
create index if not exists idx_fk_obe_action_owner on public.obe_action (owner_staff_id) where owner_staff_id is not null;
create index if not exists idx_fk_obe_action_created_by on public.obe_action (created_by) where created_by is not null;

-- ---- RLS: read here, write through the functions ----------------------------------------
alter table public.obe_rubric enable row level security;
alter table public.obe_part enable row level security;
alter table public.obe_part_mark enable row level security;
alter table public.obe_action enable row level security;

drop policy if exists tenant_isolation on public.obe_rubric;
create policy tenant_isolation on public.obe_rubric as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists tenant_isolation on public.obe_part;
create policy tenant_isolation on public.obe_part as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists tenant_isolation on public.obe_part_mark;
create policy tenant_isolation on public.obe_part_mark as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists tenant_isolation on public.obe_action;
create policy tenant_isolation on public.obe_action as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));

drop policy if exists obe_rubric_read on public.obe_rubric;
create policy obe_rubric_read on public.obe_rubric for select to authenticated using (app.obe_reads_pair(section_id, subject_id));
-- parts are the question paper's structure: any staff member who may see the test's marks or the rubric
drop policy if exists obe_part_read on public.obe_part;
create policy obe_part_read on public.obe_part for select to authenticated using (
  (assessment_id is not null and exists (select 1 from public.assessment a where a.id = assessment_id and app.obe_reads_pair(a.section_id, a.subject_id)))
  or (rubric_id is not null and exists (select 1 from public.obe_rubric r where r.id = rubric_id and app.obe_reads_pair(r.section_id, r.subject_id))));
drop policy if exists obe_part_mark_read on public.obe_part_mark;
create policy obe_part_mark_read on public.obe_part_mark for select to authenticated using (
  exists (select 1 from public.obe_part p left join public.assessment a on a.id = p.assessment_id left join public.obe_rubric r on r.id = p.rubric_id
          where p.id = part_id and app.obe_reads_pair(coalesce(a.section_id, r.section_id), coalesce(a.subject_id, r.subject_id))));
drop policy if exists obe_action_read on public.obe_action;
create policy obe_action_read on public.obe_action for select to authenticated using (
  coalesce(public.is_higher_ed(school_id), false) and (
    app.reads_accreditation() or owner_staff_id = app.my_staff_id()
    or (co_id is not null and app.teaches_course_now((select co.course_id from public.course_outcome co where co.id = co_id)))
    or (po_id is not null and app.my_access_types() && array['dept_head', 'programme_coord'])));

grant select on public.obe_rubric, public.obe_part, public.obe_part_mark, public.obe_action to authenticated;
revoke insert, update, delete, truncate on public.obe_rubric, public.obe_part, public.obe_part_mark, public.obe_action from authenticated;
revoke all on public.obe_rubric, public.obe_part, public.obe_part_mark, public.obe_action from anon;

-- change log: definitions row by row; marks one line per statement (like public.mark)
do $$
declare t record;
begin
  for t in select * from (values ('obe_rubric', 'Rubric'), ('obe_part', 'Question or rubric criterion'), ('obe_action', 'OBE action plan')) x(tbl, words) loop
    execute format('drop trigger if exists trg_log_change on public.%I', t.tbl);
    execute format('create trigger trg_log_change after insert or update or delete on public.%I for each row execute function public.log_change(%L)', t.tbl, t.words);
  end loop;
end $$;

create or replace function app.obe_log_batch() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_rows int; v_school bigint; v_uni bigint; v_actor uuid := auth.uid(); v_name text; v_role text; q record;
  v_action text := case tg_op when 'INSERT' then 'added' when 'UPDATE' then 'changed' else 'removed' end;
  v_entity text := case tg_table_name when 'obe_part_mark' then 'Question and rubric marks' else 'Survey answers' end;
begin
  if current_setting('audit.quiet', true) = 'on' then return null; end if;
  if tg_op = 'DELETE' then select count(*), min(school_id) into v_rows, v_school from old_rows;
  else select count(*), min(school_id) into v_rows, v_school from new_rows; end if;
  if coalesce(v_rows, 0) = 0 or v_school is null then return null; end if;
  if v_actor is not null then select p.full_name, p.role::text into v_name, v_role from public.profile p where p.id = v_actor; end if;
  select s.university_id into v_uni from public.school s where s.id = v_school;
  select * into q from app.access_request();
  -- counts only: survey answers are anonymous, so no content and no respondent goes in the log
  insert into public.access_event (school_id, university_id, actor_id, actor_name, actor_role, kind, action, entity, label, detail, ip, ua, country)
  values (v_school, v_uni, v_actor, coalesce(v_name, case when v_actor is null then 'Eternity or system' else 'Unknown user' end), v_role,
          'change', v_action, v_entity, v_rows || case when v_rows = 1 then ' row' else ' rows' end, jsonb_build_object('rows', v_rows), q.ip, q.ua, q.country);
  return null;
end $$;
drop trigger if exists trg_obe_log_ins on public.obe_part_mark;
drop trigger if exists trg_obe_log_upd on public.obe_part_mark;
drop trigger if exists trg_obe_log_del on public.obe_part_mark;
create trigger trg_obe_log_ins after insert on public.obe_part_mark referencing new table as new_rows for each statement execute function app.obe_log_batch();
create trigger trg_obe_log_upd after update on public.obe_part_mark referencing new table as new_rows for each statement execute function app.obe_log_batch();
create trigger trg_obe_log_del after delete on public.obe_part_mark referencing old table as old_rows for each statement execute function app.obe_log_batch();

-- ---- direct attainment over tags, question parts and rubrics ------------------------------
create or replace function app.obe_co_direct(p_courses bigint[], p_year bigint)
returns table (co_id bigint, course_id bigint, measures int, students int, reached int, pct numeric, level smallint)
language sql stable security definer set search_path = '' as $$
  with tgt as (select coalesce((select s.obe_target_percent from public.school s where s.id = public.current_school_id()), 60) / 100.0 t),
  cos as (select co.id, co.course_id from public.course_outcome co
           where co.course_id = any(p_courses) and co.school_id = public.current_school_id()),
  -- tests of these courses this year that carry a CO tag or CO-mapped parts
  tests as (select distinct a.id aid, a.max_marks from public.assessment a join public.subject sb on sb.id = a.subject_id
             where sb.course_id = any(p_courses) and a.academic_year_id = p_year and a.school_id = public.current_school_id()
               and (exists (select 1 from public.assessment_co ac join cos c on c.id = ac.co_id where ac.assessment_id = a.id)
                 or exists (select 1 from public.obe_part p join cos c on c.id = p.co_id where p.assessment_id = a.id))),
  qparts as (select p.id pid, p.assessment_id aid, p.co_id, p.max_marks from public.obe_part p join tests t on t.aid = p.assessment_id
              join cos c on c.id = p.co_id),
  -- each (test, student): parts count when the test has CO parts and the student has part marks or was absent
  pairs as (select t.aid, m.student_id, m.is_absent, (m.is_absent or m.marks_obtained is null) zero, m.marks_obtained, t.max_marks,
              exists (select 1 from qparts q where q.aid = t.aid)
              and (m.is_absent or exists (select 1 from public.obe_part_mark pm join qparts q on q.pid = pm.part_id where q.aid = t.aid and pm.student_id = m.student_id)) use_parts
            from tests t join public.mark m on m.assessment_id = t.aid and not coalesce(m.is_exempt, false)
            union all
            -- part marks for a student with no total entered yet
            select distinct q.aid, pm.student_id, false, false, null::numeric, t.max_marks, true
              from qparts q join public.obe_part_mark pm on pm.part_id = q.pid join tests t on t.aid = q.aid
             where not exists (select 1 from public.mark m where m.assessment_id = q.aid and m.student_id = pm.student_id)),
  units as (
    -- test-level tags
    select ac.co_id, p.student_id, case when p.zero then 0 else least(p.marks_obtained, p.max_marks) end obt, p.max_marks poss, 't' || p.aid src
      from pairs p join public.assessment_co ac on ac.assessment_id = p.aid join cos c on c.id = ac.co_id
     where p.max_marks > 0 and not p.use_parts
    union all
    -- question parts
    select q.co_id, p.student_id, case when p.is_absent then 0 else coalesce(pm.marks, 0) end, q.max_marks, 't' || p.aid
      from pairs p join qparts q on q.aid = p.aid
      left join public.obe_part_mark pm on pm.part_id = q.pid and pm.student_id = p.student_id
     where p.use_parts
    union all
    -- rubric criteria: students with any score on the rubric; an unscored criterion counts 0
    select rp.co_id, rs.student_id, coalesce(pm.marks, 0), rp.max_marks, 'r' || r.id
      from public.obe_rubric r join public.subject sb on sb.id = r.subject_id
      join public.obe_part rp on rp.rubric_id = r.id join cos c on c.id = rp.co_id
      join (select distinct p2.rubric_id, pm2.student_id from public.obe_part p2 join public.obe_part_mark pm2 on pm2.part_id = p2.id where p2.rubric_id is not null) rs on rs.rubric_id = r.id
      left join public.obe_part_mark pm on pm.part_id = rp.id and pm.student_id = rs.student_id
     where sb.course_id = any(p_courses) and r.academic_year_id = p_year and r.school_id = public.current_school_id()),
  per_student as (select u.co_id, u.student_id, sum(u.obt) obt, sum(u.poss) poss from units u group by u.co_id, u.student_id),
  agg as (select p.co_id, count(*)::int students, count(*) filter (where p.obt >= p.poss * (select t from tgt))::int reached
            from per_student p where p.poss > 0 group by p.co_id),
  meas as (select u.co_id, count(distinct u.src)::int n from units u group by u.co_id),
  -- a CO tagged on a test with no marks yet still counts as measured by it (as in 0270)
  tagged as (select ac.co_id, count(distinct ac.assessment_id)::int n from public.assessment_co ac join cos c on c.id = ac.co_id
               join public.assessment a on a.id = ac.assessment_id and a.academic_year_id = p_year and a.max_marks > 0 group by ac.co_id)
  select c.id, c.course_id,
    greatest(coalesce(ms.n, 0), coalesce(tg.n, 0)),
    coalesce(g.students, 0), coalesce(g.reached, 0),
    case when g.students > 0 then round(100.0 * g.reached / g.students, 1) end,
    case when g.students is null or g.students = 0 then null
         when 100.0 * g.reached / g.students >= 70 then 3::smallint
         when 100.0 * g.reached / g.students >= 60 then 2::smallint
         when 100.0 * g.reached / g.students >= 50 then 1::smallint else 0::smallint end
  from cos c left join agg g on g.co_id = c.id left join meas ms on ms.co_id = c.id left join tagged tg on tg.co_id = c.id;
$$;
revoke all on function app.obe_co_direct(bigint[], bigint) from public, anon, authenticated;

-- ---- settings ---------------------------------------------------------------------------
create or replace function public.obe_set_settings(p_direct_weight numeric, p_target_level numeric) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_higher_ed(public.current_school_id()) then raise exception 'Accreditation is for colleges and universities'; end if;
  if not (app.does_accreditation() or coalesce(app.owns_settings(), false)) then raise exception 'Only the IQAC or the head of the institution can change this'; end if;
  if p_direct_weight is null or p_direct_weight < 0 or p_direct_weight > 100 then raise exception 'The direct weight is a percentage from 0 to 100'; end if;
  if p_target_level is null or p_target_level < 0 or p_target_level > 3 then raise exception 'The target level is from 0 to 3'; end if;
  update public.school set obe_direct_weight = p_direct_weight, obe_target_level = p_target_level where id = public.current_school_id();
end $$;
revoke all on function public.obe_set_settings(numeric, numeric) from public, anon;
grant execute on function public.obe_set_settings(numeric, numeric) to authenticated;

-- a CO's or PO's own target level (null: the institution's default)
create or replace function public.obe_set_target(p_kind text, p_id bigint, p_level numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare v_course bigint;
begin
  if p_level is not null and (p_level < 0 or p_level > 3) then raise exception 'The target level is from 0 to 3'; end if;
  if p_kind = 'co' then
    select co.course_id into v_course from public.course_outcome co where co.id = p_id and co.school_id = public.current_school_id();
    if v_course is null then raise exception 'Unknown outcome'; end if;
    if not app.obe_course_writer(v_course) then raise exception 'Only the IQAC or this course''s teachers can set its targets'; end if;
    update public.course_outcome set target_level = p_level where id = p_id;
  elsif p_kind = 'po' then
    if not exists (select 1 from public.programme_outcome po where po.id = p_id and po.school_id = public.current_school_id()) then raise exception 'Unknown outcome'; end if;
    if not app.obe_programme_writer() then raise exception 'Only the IQAC, the HoD or the programme coordinator can set programme targets'; end if;
    update public.programme_outcome set target_level = p_level where id = p_id;
  else raise exception 'Unknown kind'; end if;
end $$;
revoke all on function public.obe_set_target(text, bigint, numeric) from public, anon;
grant execute on function public.obe_set_target(text, bigint, numeric) to authenticated;

-- ---- question parts of a test -------------------------------------------------------------
-- the grid: the test, its parts, the course's COs and each student's total and part marks
create or replace function public.obe_assessment_sheet(p_assessment bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a record;
begin
  select x.id, x.name, x.max_marks, x.section_id, x.subject_id, x.academic_year_id, sb.course_id, sb.name subject, cl.name || '-' || sec.name section
    into a from public.assessment x join public.subject sb on sb.id = x.subject_id join public.section sec on sec.id = x.section_id join public.class cl on cl.id = sec.class_id
   where x.id = p_assessment and x.school_id = public.current_school_id();
  if a.id is null then raise exception 'Unknown test'; end if;
  if not app.obe_reads_pair(a.section_id, a.subject_id) then raise exception 'Only this course''s teachers, the exams department or the IQAC can see this'; end if;
  return jsonb_build_object(
    'id', a.id, 'name', a.name, 'max_marks', a.max_marks, 'subject', a.subject, 'section', a.section, 'course_id', a.course_id,
    'can_edit', app.obe_marks_pair(a.section_id, a.subject_id),
    'cos', coalesce((select jsonb_agg(jsonb_build_object('id', co.id, 'code', co.code) order by co.sort, co.code) from public.course_outcome co where co.course_id = a.course_id), '[]'),
    'parts', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'label', p.label, 'max_marks', p.max_marks, 'co_id', p.co_id) order by p.seq, p.id) from public.obe_part p where p.assessment_id = a.id), '[]'),
    'students', coalesce((select jsonb_agg(jsonb_build_object('id', st.id, 'name', st.full_name, 'roll', e.roll_no, 'no', st.admission_no,
        'total', m.marks_obtained, 'absent', coalesce(m.is_absent, false), 'exempt', coalesce(m.is_exempt, false),
        'parts', coalesce((select jsonb_object_agg(pm.part_id::text, pm.marks) from public.obe_part_mark pm join public.obe_part p on p.id = pm.part_id
                            where p.assessment_id = a.id and pm.student_id = st.id), '{}')) order by e.roll_no nulls last, st.full_name)
      from public.student_enrollment e join public.student st on st.id = e.student_id
      left join public.mark m on m.assessment_id = a.id and m.student_id = st.id
     where e.section_id = a.section_id and e.academic_year_id = a.academic_year_id and (e.status = 'active' or m.id is not null)), '[]'));
end $$;
revoke all on function public.obe_assessment_sheet(bigint) from public, anon;
grant execute on function public.obe_assessment_sheet(bigint) to authenticated;

-- replace a test's parts: [{id?, label, max_marks, co_id}]; parts left out are removed with their marks
create or replace function public.obe_save_parts(p_assessment bigint, p_parts jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare a record; v_keep bigint[] := '{}'; x jsonb; i int := 0; v_id bigint; v_total numeric := 0;
begin
  select x2.id, x2.section_id, x2.subject_id, x2.max_marks, x2.school_id into a from public.assessment x2 where x2.id = p_assessment and x2.school_id = public.current_school_id();
  if a.id is null then raise exception 'Unknown test'; end if;
  if not app.obe_marks_pair(a.section_id, a.subject_id) then raise exception 'Only this course''s teachers, the exams department or the IQAC can split this test into questions'; end if;
  if jsonb_typeof(p_parts) is distinct from 'array' or jsonb_array_length(p_parts) > 60 then raise exception 'Give up to 60 questions'; end if;
  for x in select * from jsonb_array_elements(p_parts) loop
    i := i + 1;
    if nullif(btrim(x ->> 'label'), '') is null then raise exception 'Question %: give it a label (Q1, Q2a ...)', i; end if;
    if coalesce((x ->> 'max_marks')::numeric, 0) <= 0 then raise exception 'Question %: give its maximum marks', i; end if;
    v_total := v_total + (x ->> 'max_marks')::numeric;
    v_id := nullif(x ->> 'id', '')::bigint;
    if v_id is not null then
      update public.obe_part set label = left(btrim(x ->> 'label'), 80), max_marks = (x ->> 'max_marks')::numeric, co_id = nullif(x ->> 'co_id', '')::bigint, seq = i
       where id = v_id and assessment_id = a.id;
      if not found then raise exception 'Question %: unknown', i; end if;
    else
      insert into public.obe_part (school_id, assessment_id, seq, label, max_marks, co_id)
      values (a.school_id, a.id, i, left(btrim(x ->> 'label'), 80), (x ->> 'max_marks')::numeric, nullif(x ->> 'co_id', '')::bigint) returning id into v_id;
    end if;
    v_keep := v_keep || v_id;
  end loop;
  -- choices (attempt any 5 of 7) can make the questions add up to more than the test; never to less
  if i > 0 and v_total < a.max_marks then raise exception 'The questions add up to % but the test is out of %', v_total, a.max_marks; end if;
  -- marks of removed questions go first, row by row, so the mark locks apply to them
  delete from public.obe_part_mark pm using public.obe_part p where p.id = pm.part_id and p.assessment_id = a.id and not (p.id = any(v_keep));
  delete from public.obe_part where assessment_id = a.id and not (id = any(v_keep));
  return i;
end $$;
revoke all on function public.obe_save_parts(bigint, jsonb) from public, anon;
grant execute on function public.obe_save_parts(bigint, jsonb) to authenticated;

-- part marks or rubric levels, set-based: [{part_id, student_id, marks | level}] (null removes);
-- all parts must belong to one test or one rubric, and students to its section
create or replace function public.obe_save_part_marks(p_rows jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare v_aid bigint; v_rid bigint; v_sec bigint; v_subj bigint; v_year bigint; v_scale int; n int; v_owners int; v_unknown int;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) = 0 then return 0; end if;
  if jsonb_array_length(p_rows) > 6000 then raise exception 'Save at most 6000 marks at a time'; end if;
  select min(p.assessment_id), min(p.rubric_id), count(distinct coalesce('a' || p.assessment_id, 'r' || p.rubric_id)), count(*) filter (where p.id is null)
    into v_aid, v_rid, v_owners, v_unknown
    from jsonb_array_elements(p_rows) r left join public.obe_part p on p.id = (r ->> 'part_id')::bigint and p.school_id = public.current_school_id();
  if v_unknown > 0 or v_owners <> 1 then raise exception 'Save the marks of one test or one rubric at a time'; end if;
  if v_aid is not null then
    select a.section_id, a.subject_id, a.academic_year_id into v_sec, v_subj, v_year from public.assessment a where a.id = v_aid;
  else
    select r.section_id, r.subject_id, r.academic_year_id, cardinality(r.levels) into v_sec, v_subj, v_year, v_scale from public.obe_rubric r where r.id = v_rid;
  end if;
  if not app.obe_marks_pair(v_sec, v_subj) then raise exception 'Only this course''s teachers, the exams department or the IQAC can enter these marks'; end if;
  if exists (select 1 from jsonb_array_elements(p_rows) r where not exists (
       select 1 from public.student_enrollment e where e.student_id = (r ->> 'student_id')::bigint and e.section_id = v_sec and e.academic_year_id = v_year)) then
    raise exception 'A student is not in this section';
  end if;
  if v_rid is not null and exists (select 1 from jsonb_array_elements(p_rows) r where nullif(r ->> 'level', '') is not null and (r ->> 'level')::int not between 1 and v_scale) then
    raise exception 'Pick one of the rubric''s levels';
  end if;
  delete from public.obe_part_mark pm using jsonb_array_elements(p_rows) r
   where pm.part_id = (r ->> 'part_id')::bigint and pm.student_id = (r ->> 'student_id')::bigint
     and nullif(r ->> case when v_rid is null then 'marks' else 'level' end, '') is null;
  insert into public.obe_part_mark (school_id, part_id, student_id, marks, level, entered_by, updated_at)
  select public.current_school_id(), p.id, (r ->> 'student_id')::bigint,
         case when v_rid is null then (r ->> 'marks')::numeric else round(p.max_marks * (r ->> 'level')::int / v_scale, 2) end,
         case when v_rid is null then null else (r ->> 'level')::smallint end, app.my_staff_id(), now()
    from jsonb_array_elements(p_rows) r join public.obe_part p on p.id = (r ->> 'part_id')::bigint
   where nullif(r ->> case when v_rid is null then 'marks' else 'level' end, '') is not null
  on conflict (part_id, student_id) do update set marks = excluded.marks, level = excluded.level, entered_by = excluded.entered_by, updated_at = now()
   where (public.obe_part_mark.marks, public.obe_part_mark.level) is distinct from (excluded.marks, excluded.level);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.obe_save_part_marks(jsonb) from public, anon;
grant execute on function public.obe_save_part_marks(jsonb) to authenticated;

-- ---- rubrics ----------------------------------------------------------------------------------
-- p: {section_id, subject_id, title, kind, homework_id, levels: [..], criteria: [{id?, label, description, max_marks, co_id}]}
create or replace function public.obe_save_rubric(p_id bigint, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := p_id; v_sec bigint; v_subj bigint; v_levels text[]; x jsonb; i int := 0; v_keep bigint[] := '{}'; v_pid bigint; v_scored boolean;
begin
  if not public.is_higher_ed(public.current_school_id()) then raise exception 'Rubrics for outcomes are for colleges and universities'; end if;
  if v_id is not null then
    select r.section_id, r.subject_id into v_sec, v_subj from public.obe_rubric r where r.id = v_id and r.school_id = public.current_school_id();
    if v_sec is null then raise exception 'Unknown rubric'; end if;
  else
    v_sec := (p ->> 'section_id')::bigint; v_subj := (p ->> 'subject_id')::bigint;
    if not exists (select 1 from public.section s where s.id = v_sec and s.school_id = public.current_school_id())
       or not exists (select 1 from public.subject s where s.id = v_subj and s.school_id = public.current_school_id() and s.course_id is not null) then
      raise exception 'Choose a section and a course';
    end if;
  end if;
  if not app.obe_marks_pair(v_sec, v_subj) then raise exception 'Only this course''s teachers or the IQAC can make its rubrics'; end if;
  v_levels := array(select left(btrim(e), 40) from jsonb_array_elements_text(coalesce(p -> 'levels', '[]')) e where btrim(e) <> '');
  if cardinality(v_levels) not between 2 and 6 then raise exception 'Give 2 to 6 levels (e.g. Beginning, Developing, Proficient, Exemplary)'; end if;
  if nullif(btrim(p ->> 'title'), '') is null then raise exception 'Give the rubric a title'; end if;
  if jsonb_typeof(p -> 'criteria') is distinct from 'array' or jsonb_array_length(p -> 'criteria') not between 1 and 30 then raise exception 'Give 1 to 30 criteria'; end if;
  if nullif(p ->> 'homework_id', '') is not null and not exists (select 1 from public.homework h where h.id = (p ->> 'homework_id')::bigint
       and h.section_id = v_sec and h.subject_id = v_subj and h.school_id = public.current_school_id()) then
    raise exception 'That assignment is for another section or course';
  end if;
  if v_id is null then
    insert into public.obe_rubric (school_id, academic_year_id, section_id, subject_id, title, kind, levels, created_by)
    values (public.current_school_id(), app.current_year_id(), v_sec, v_subj, left(btrim(p ->> 'title'), 160), coalesce(nullif(p ->> 'kind', ''), 'assignment'), v_levels, app.my_staff_id())
    returning id into v_id;
  else
    v_scored := exists (select 1 from public.obe_part_mark pm join public.obe_part pp on pp.id = pm.part_id where pp.rubric_id = v_id);
    if v_scored and (select cardinality(levels) from public.obe_rubric where id = v_id) <> cardinality(v_levels) then
      raise exception 'Students are already scored on this rubric; keep the same number of levels (you can rename them)';
    end if;
    update public.obe_rubric set title = left(btrim(p ->> 'title'), 160), kind = coalesce(nullif(p ->> 'kind', ''), kind), levels = v_levels where id = v_id;
  end if;
  update public.obe_rubric set homework_id = nullif(p ->> 'homework_id', '')::bigint where id = v_id;
  for x in select * from jsonb_array_elements(p -> 'criteria') loop
    i := i + 1;
    if nullif(btrim(x ->> 'label'), '') is null then raise exception 'Criterion %: name it', i; end if;
    if coalesce((x ->> 'max_marks')::numeric, 0) <= 0 then raise exception 'Criterion %: give its weight in marks', i; end if;
    v_pid := nullif(x ->> 'id', '')::bigint;
    if v_pid is not null then
      update public.obe_part set label = left(btrim(x ->> 'label'), 80), description = left(nullif(btrim(coalesce(x ->> 'description', '')), ''), 600),
        max_marks = (x ->> 'max_marks')::numeric, co_id = nullif(x ->> 'co_id', '')::bigint, seq = i where id = v_pid and rubric_id = v_id;
      if not found then raise exception 'Criterion %: unknown', i; end if;
      -- a new weight rescales the scores already given
      update public.obe_part_mark pm set marks = round(pp.max_marks * pm.level / cardinality(v_levels), 2)
        from public.obe_part pp where pp.id = v_pid and pm.part_id = pp.id and pm.level is not null and pm.marks <> round(pp.max_marks * pm.level / cardinality(v_levels), 2);
    else
      insert into public.obe_part (school_id, rubric_id, seq, label, description, max_marks, co_id)
      values (public.current_school_id(), v_id, i, left(btrim(x ->> 'label'), 80), left(nullif(btrim(coalesce(x ->> 'description', '')), ''), 600),
              (x ->> 'max_marks')::numeric, nullif(x ->> 'co_id', '')::bigint) returning id into v_pid;
    end if;
    v_keep := v_keep || v_pid;
  end loop;
  delete from public.obe_part where rubric_id = v_id and not (id = any(v_keep));
  return v_id;
end $$;
revoke all on function public.obe_save_rubric(bigint, jsonb) from public, anon;
grant execute on function public.obe_save_rubric(bigint, jsonb) to authenticated;

create or replace function public.obe_delete_rubric(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  select x.id, x.section_id, x.subject_id into r from public.obe_rubric x where x.id = p_id and x.school_id = public.current_school_id();
  if r.id is null then raise exception 'Unknown rubric'; end if;
  if not app.obe_marks_pair(r.section_id, r.subject_id) then raise exception 'Only this course''s teachers or the IQAC can remove its rubrics'; end if;
  delete from public.obe_rubric where id = p_id;
end $$;
revoke all on function public.obe_delete_rubric(bigint) from public, anon;
grant execute on function public.obe_delete_rubric(bigint) to authenticated;

create or replace function public.obe_rubric_sheet(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r record;
begin
  select x.*, sb.course_id, sb.name subject, cl.name || '-' || sec.name section_label into r from public.obe_rubric x join public.subject sb on sb.id = x.subject_id
    join public.section sec on sec.id = x.section_id join public.class cl on cl.id = sec.class_id
   where x.id = p_id and x.school_id = public.current_school_id();
  if r.id is null then raise exception 'Unknown rubric'; end if;
  if not app.obe_reads_pair(r.section_id, r.subject_id) then raise exception 'Only this course''s teachers or the IQAC can see this rubric'; end if;
  return jsonb_build_object('id', r.id, 'title', r.title, 'kind', r.kind, 'levels', to_jsonb(r.levels), 'homework_id', r.homework_id,
    'section_id', r.section_id, 'subject_id', r.subject_id, 'subject', r.subject, 'section', r.section_label, 'course_id', r.course_id,
    'can_edit', app.obe_marks_pair(r.section_id, r.subject_id),
    'cos', coalesce((select jsonb_agg(jsonb_build_object('id', co.id, 'code', co.code) order by co.sort, co.code) from public.course_outcome co where co.course_id = r.course_id), '[]'),
    'criteria', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'label', p.label, 'description', p.description, 'max_marks', p.max_marks, 'co_id', p.co_id) order by p.seq, p.id)
                          from public.obe_part p where p.rubric_id = r.id), '[]'),
    'students', coalesce((select jsonb_agg(jsonb_build_object('id', st.id, 'name', st.full_name, 'roll', e.roll_no, 'no', st.admission_no,
        'levels', coalesce((select jsonb_object_agg(pm.part_id::text, pm.level) from public.obe_part_mark pm join public.obe_part p on p.id = pm.part_id
                             where p.rubric_id = r.id and pm.student_id = st.id), '{}')) order by e.roll_no nulls last, st.full_name)
      from public.student_enrollment e join public.student st on st.id = e.student_id
     where e.section_id = r.section_id and e.academic_year_id = r.academic_year_id and e.status = 'active'), '[]'));
end $$;
revoke all on function public.obe_rubric_sheet(bigint) from public, anon;
grant execute on function public.obe_rubric_sheet(bigint) to authenticated;

-- ---- action plans ----------------------------------------------------------------------------
-- p: {co_id | po_id, attained, target, action, owner_staff_id, due_on, status, outcome}
create or replace function public.obe_save_action(p_id bigint, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := p_id; v_co bigint; v_po bigint; v_course bigint; v_writer boolean; v_owner bigint; v_status text := coalesce(nullif(p ->> 'status', ''), 'open');
begin
  if not public.is_higher_ed(public.current_school_id()) then raise exception 'Accreditation is for colleges and universities'; end if;
  if v_id is not null then
    select a.co_id, a.po_id, a.owner_staff_id into v_co, v_po, v_owner from public.obe_action a where a.id = v_id and a.school_id = public.current_school_id();
    if v_co is null and v_po is null then raise exception 'Unknown action'; end if;
  else
    v_co := nullif(p ->> 'co_id', '')::bigint; v_po := nullif(p ->> 'po_id', '')::bigint;
    if num_nonnulls(v_co, v_po) <> 1 then raise exception 'Choose the CO or PO this action is for'; end if;
  end if;
  if v_co is not null then
    select co.course_id into v_course from public.course_outcome co where co.id = v_co and co.school_id = public.current_school_id();
    if v_course is null then raise exception 'Unknown outcome'; end if;
    v_writer := app.obe_course_writer(v_course);
  else
    if not exists (select 1 from public.programme_outcome po where po.id = v_po and po.school_id = public.current_school_id()) then raise exception 'Unknown outcome'; end if;
    v_writer := app.obe_programme_writer();
  end if;
  if v_status not in ('open', 'done', 'dropped') then raise exception 'Unknown status'; end if;
  if nullif(p ->> 'owner_staff_id', '') is not null and not exists (select 1 from public.staff s where s.id = (p ->> 'owner_staff_id')::bigint and s.school_id = public.current_school_id()) then
    raise exception 'Unknown person';
  end if;
  if v_id is null then
    if not v_writer then raise exception 'Only the IQAC, this course''s teachers (for a CO) or the HoD and programme coordinator (for a PO) can plan actions'; end if;
    if char_length(btrim(coalesce(p ->> 'action', ''))) < 3 then raise exception 'Say what will be done'; end if;
    insert into public.obe_action (school_id, academic_year_id, co_id, po_id, attained, target, action, owner_staff_id, due_on, status, outcome, created_by, closed_at)
    values (public.current_school_id(), app.current_year_id(), v_co, v_po, nullif(p ->> 'attained', '')::numeric, nullif(p ->> 'target', '')::numeric,
            left(btrim(p ->> 'action'), 1000), nullif(p ->> 'owner_staff_id', '')::bigint, nullif(p ->> 'due_on', '')::date, v_status,
            left(nullif(btrim(coalesce(p ->> 'outcome', '')), ''), 1000), app.my_staff_id(), case when v_status <> 'open' then now() end)
    returning id into v_id;
  elsif v_writer then
    update public.obe_action set action = coalesce(left(nullif(btrim(p ->> 'action'), ''), 1000), action), owner_staff_id = nullif(p ->> 'owner_staff_id', '')::bigint,
      due_on = nullif(p ->> 'due_on', '')::date, status = v_status, outcome = left(nullif(btrim(coalesce(p ->> 'outcome', '')), ''), 1000),
      closed_at = case when v_status = 'open' then null else coalesce(closed_at, now()) end
     where id = v_id;
  elsif v_owner = app.my_staff_id() then
    -- the person it was given to reports the outcome and closes it
    update public.obe_action set status = v_status, outcome = left(nullif(btrim(coalesce(p ->> 'outcome', '')), ''), 1000),
      closed_at = case when v_status = 'open' then null else coalesce(closed_at, now()) end where id = v_id;
  else
    raise exception 'Only the IQAC, the course''s teachers, the HoD or the person it was given to can update this action';
  end if;
  return v_id;
end $$;
revoke all on function public.obe_save_action(bigint, jsonb) from public, anon;
grant execute on function public.obe_save_action(bigint, jsonb) to authenticated;

create or replace function public.obe_delete_action(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.does_accreditation() then raise exception 'Only the IQAC removes action plans; others mark them dropped'; end if;
  delete from public.obe_action where id = p_id and school_id = public.current_school_id();
end $$;
revoke all on function public.obe_delete_action(bigint) from public, anon;
grant execute on function public.obe_delete_action(bigint) to authenticated;

commit;
notify pgrst, 'reload schema';

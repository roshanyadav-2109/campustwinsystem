-- =============================================================================
-- 0270: accreditation (colleges and universities only).
--   * a new position access type 'accreditation': "IQAC Coordinator" (campus)
--     and "IQAC Director" (university). A person may hold several positions, so a
--     Registrar can also be given the IQAC title; or the institution ticks
--     "Registrar handles accreditation" and every Registrar gets the work.
--   * outcome-based education (OBE): programme outcomes (PO / PSO), course
--     outcomes (CO), the CO-PO mapping (1 low, 2 medium, 3 high; no row = none),
--     and an optional CO tag on each test, so CO attainment comes from the marks
--     already entered. Attainment: a student reaches a CO when they score at least
--     the institution's target (default 60%) across the tests tagged with it;
--     the CO's level is 3 when 70% of students reach it, 2 at 60%, 1 at 50%.
--     A PO's attainment = sum(mapping x CO level) / sum(mapping).
--   * who: the IQAC (and a Registrar when ticked) and the head write everything;
--     governing, deputy head and deans read; teachers write COs and tag tests for
--     courses they teach this year.
-- =============================================================================

-- ---- the access type -------------------------------------------------------------
alter table public.position_title drop constraint if exists position_title_access_type_check;
alter table public.position_title add constraint position_title_access_type_check check (access_type in (
  'governing', 'head', 'deputy_head', 'registrar', 'finance_head', 'student_affairs', 'exams_head', 'exams_deputy',
  'exams_staff', 'confidential', 'evaluator', 'moderator', 'exam_centre', 'revaluation', 'dean', 'dept_head',
  'programme_coord', 'faculty', 'advisor', 'office_staff', 'service', 'transport_head', 'erp_coordinator', 'librarian',
  'accreditation'));

alter table public.school add column if not exists accreditation_by_registrar boolean not null default false;
alter table public.school add column if not exists obe_target_percent numeric(5,2) not null default 60
  check (obe_target_percent between 1 and 100);

-- new institutions get the IQAC titles with the rest
create or replace function public.seed_position_titles(p_school bigint) returns int
language plpgsql security definer set search_path = '' as $$
declare v_uni boolean; n int;
begin
  if exists (select 1 from public.position_title where school_id = p_school) then return 0; end if;
  select university_id is not null into v_uni from public.school where id = p_school;
  insert into public.position_title (school_id, name, access_type, scope_level, sort)
  select p_school, x.name, x.t, x.l, x.s from (values
    ('Chancellor', 'governing', 'university', 1, true), ('Pro-Chancellor', 'governing', 'university', 2, true),
    ('Vice Chancellor', 'head', 'university', 3, true), ('Pro Vice Chancellor', 'deputy_head', 'university', 4, true),
    ('Registrar', 'registrar', 'university', 5, true), ('Controller of Examinations', 'exams_head', 'university', 6, true),
    ('Finance Officer', 'finance_head', 'university', 7, true), ('Dean (Academics)', 'dean', 'campus', 8, true),
    ('Dean of Students', 'student_affairs', 'campus', 9, null), ('Director', 'head', 'campus', 10, true),
    ('Principal', 'head', 'campus', 10, false), ('Vice Principal', 'deputy_head', 'campus', 11, false),
    ('Controller of Examinations', 'exams_head', 'campus', 12, false), ('Office Superintendent', 'registrar', 'campus', 13, false),
    ('Accounts Officer', 'finance_head', 'campus', 14, false),
    ('Dean', 'dean', 'faculty', 20, null), ('Director (Institute)', 'dean', 'faculty', 21, true),
    ('Head of Department', 'dept_head', 'department', 30, null), ('Director (Department)', 'dept_head', 'department', 31, null),
    ('Programme Coordinator', 'programme_coord', 'programme', 40, null),
    ('Deputy Controller of Examinations', 'exams_deputy', 'campus', 50, null), ('Exam Section Superintendent', 'exams_staff', 'campus', 51, null),
    ('Confidential Officer', 'confidential', 'campus', 52, null), ('Examiner', 'evaluator', 'campus', 53, null),
    ('Moderator', 'moderator', 'campus', 54, null), ('Chief Superintendent (Exams)', 'exam_centre', 'campus', 55, null),
    ('Invigilator', 'exam_centre', 'campus', 56, null), ('Revaluation Officer', 'revaluation', 'campus', 57, null),
    ('Professor', 'faculty', 'department', 60, null), ('Associate Professor', 'faculty', 'department', 61, null),
    ('Assistant Professor', 'faculty', 'department', 62, null), ('Class Advisor', 'advisor', 'campus', 63, null),
    ('Mentor', 'advisor', 'campus', 64, null), ('Office Assistant', 'office_staff', 'campus', 70, null),
    ('Admissions Officer', 'office_staff', 'campus', 71, null), ('Warden', 'service', 'campus', 80, null),
    ('Librarian', 'librarian', 'campus', 81, null), ('Transport Manager', 'transport_head', 'campus', 82, null),
    ('ERP Coordinator', 'erp_coordinator', 'campus', 83, null),
    ('IQAC Director', 'accreditation', 'university', 84, true), ('IQAC Coordinator', 'accreditation', 'campus', 85, null),
    ('Chairman', 'governing', 'campus', 0, false), ('Secretary', 'governing', 'campus', 0, false), ('Trustee', 'governing', 'campus', 0, false)
  ) x(name, t, l, s, uni)
  where x.uni is null or x.uni = v_uni;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.seed_position_titles(bigint) from public, anon, authenticated;

-- institutions that already have their titles get the IQAC ones too
insert into public.position_title (school_id, name, access_type, scope_level, sort)
select s.id, x.name, 'accreditation', x.l, x.s
from public.school s
cross join (values ('IQAC Coordinator', 'campus', 85, false), ('IQAC Director', 'university', 84, true)) x(name, l, s, uni)
where exists (select 1 from public.position_title t where t.school_id = s.id)
  and (not x.uni or s.university_id is not null)
  and not exists (select 1 from public.position_title t where t.school_id = s.id and t.name = x.name);

-- ---- who does accreditation --------------------------------------------------------
-- writes: the IQAC, a Registrar where the institution ticked it, the head of the institution
create or replace function app.does_accreditation() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.is_higher_ed(public.current_school_id()) and (
    app.has_access('accreditation') or coalesce(app.is_head(), false)
    or (app.has_access('registrar') and coalesce((select s.accreditation_by_registrar from public.school s where s.id = public.current_school_id()), false))), false);
$$;
-- reads: those, plus the governing body, deputy heads and deans
create or replace function app.reads_accreditation() returns boolean
language sql stable security definer set search_path = '' as $$
  select app.does_accreditation() or coalesce(public.is_higher_ed(public.current_school_id()) and app.my_access_types() && array['governing', 'deputy_head', 'dean'], false);
$$;
-- a teacher of this course in the current year
create or replace function app.teaches_course_now(p_course bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.teacher_allotment ta join public.subject sb on sb.id = ta.subject_id
                  where ta.staff_id = app.my_staff_id() and sb.course_id = p_course
                    and ta.school_id = public.current_school_id() and ta.academic_year_id = app.current_year_id());
$$;
revoke all on function app.does_accreditation(), app.reads_accreditation(), app.teaches_course_now(bigint) from public, anon;
grant execute on function app.does_accreditation(), app.reads_accreditation(), app.teaches_course_now(bigint) to authenticated;
create or replace function public.does_accreditation() returns boolean language sql stable security definer set search_path = '' as $$ select app.does_accreditation(); $$;
revoke all on function public.does_accreditation() from public, anon;
grant execute on function public.does_accreditation() to authenticated;

-- the menu follows the database: a Registrar with the tick counts as accreditation
create or replace function public.my_access_types() returns text[] language sql stable security definer set search_path = '' as $$
  select case when 'registrar' = any(t) and not 'accreditation' = any(t)
               and coalesce((select s.accreditation_by_registrar from public.school s where s.id = public.current_school_id()), false)
              then t || 'accreditation'::text else t end
  from (select app.my_access_types() t) x;
$$;
grant execute on function public.my_access_types() to authenticated;

-- ---- OBE tables --------------------------------------------------------------------
create table if not exists public.programme_outcome (
  id           bigint generated always as identity primary key,
  school_id    bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  programme_id bigint not null references public.programme(id) on delete cascade,
  kind         text not null default 'po' check (kind in ('po', 'pso')),
  code         text not null check (char_length(code) between 1 and 12),
  statement    text not null check (char_length(statement) between 3 and 600),
  sort         smallint not null default 0,
  unique (programme_id, code)
);
create table if not exists public.course_outcome (
  id        bigint generated always as identity primary key,
  school_id bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  course_id bigint not null references public.course(id) on delete cascade,
  code      text not null check (char_length(code) between 1 and 12),
  statement text not null check (char_length(statement) between 3 and 600),
  bloom     text check (bloom is null or bloom in ('remember', 'understand', 'apply', 'analyse', 'evaluate', 'create')),
  sort      smallint not null default 0,
  unique (course_id, code)
);
create table if not exists public.co_po_map (
  school_id bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  co_id     bigint not null references public.course_outcome(id) on delete cascade,
  po_id     bigint not null references public.programme_outcome(id) on delete cascade,
  level     smallint not null check (level between 1 and 3),
  primary key (co_id, po_id)
);
create index if not exists idx_co_po_map_po on public.co_po_map (po_id);
create table if not exists public.assessment_co (
  school_id     bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  assessment_id bigint not null references public.assessment(id) on delete cascade,
  co_id         bigint not null references public.course_outcome(id) on delete cascade,
  primary key (assessment_id, co_id)
);
create index if not exists idx_assessment_co_co on public.assessment_co (co_id);

-- the CO, mapping and tag must belong to the same course / institution
create or replace function app.obe_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'co_po_map' then
    if not exists (select 1 from public.course_outcome co join public.programme_outcome po on po.id = new.po_id
                    join public.programme_course pc on pc.programme_id = po.programme_id and pc.course_id = co.course_id
                    where co.id = new.co_id and co.school_id = new.school_id and po.school_id = new.school_id) then
      raise exception 'This course is not part of that programme';
    end if;
  elsif tg_table_name = 'assessment_co' then
    if not exists (select 1 from public.course_outcome co join public.assessment a on a.id = new.assessment_id
                    join public.subject sb on sb.id = a.subject_id
                    where co.id = new.co_id and sb.course_id = co.course_id and a.school_id = new.school_id and co.school_id = new.school_id) then
      raise exception 'That outcome belongs to a different course';
    end if;
  elsif tg_table_name = 'programme_outcome' then
    if not exists (select 1 from public.programme p where p.id = new.programme_id and p.school_id = new.school_id) then raise exception 'Unknown programme'; end if;
  elsif tg_table_name = 'course_outcome' then
    if not exists (select 1 from public.course c where c.id = new.course_id and c.school_id = new.school_id) then raise exception 'Unknown course'; end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_obe_guard on public.programme_outcome;
create trigger trg_obe_guard before insert or update on public.programme_outcome for each row execute function app.obe_guard();
drop trigger if exists trg_obe_guard on public.course_outcome;
create trigger trg_obe_guard before insert or update on public.course_outcome for each row execute function app.obe_guard();
drop trigger if exists trg_obe_guard on public.co_po_map;
create trigger trg_obe_guard before insert or update on public.co_po_map for each row execute function app.obe_guard();
drop trigger if exists trg_obe_guard on public.assessment_co;
create trigger trg_obe_guard before insert or update on public.assessment_co for each row execute function app.obe_guard();

alter table public.programme_outcome enable row level security;
alter table public.course_outcome enable row level security;
alter table public.co_po_map enable row level security;
alter table public.assessment_co enable row level security;

-- outcomes are syllabus, not personal data: any staff member of the institution reads them
drop policy if exists po_read on public.programme_outcome;
create policy po_read on public.programme_outcome for select to authenticated
  using (school_id = public.current_school_id() and app.my_staff_id() is not null);
drop policy if exists po_write on public.programme_outcome;
create policy po_write on public.programme_outcome for all to authenticated
  using (school_id = public.current_school_id() and ((select app.does_accreditation()) or app.my_access_types() && array['dept_head', 'programme_coord']))
  with check (school_id = public.current_school_id() and ((select app.does_accreditation()) or app.my_access_types() && array['dept_head', 'programme_coord']));

drop policy if exists co_read on public.course_outcome;
create policy co_read on public.course_outcome for select to authenticated
  using (school_id = public.current_school_id() and app.my_staff_id() is not null);
drop policy if exists co_write on public.course_outcome;
create policy co_write on public.course_outcome for all to authenticated
  using (school_id = public.current_school_id() and ((select app.does_accreditation()) or app.teaches_course_now(course_id)))
  with check (school_id = public.current_school_id() and ((select app.does_accreditation()) or app.teaches_course_now(course_id)));

drop policy if exists copo_read on public.co_po_map;
create policy copo_read on public.co_po_map for select to authenticated
  using (school_id = public.current_school_id() and app.my_staff_id() is not null);
drop policy if exists copo_write on public.co_po_map;
create policy copo_write on public.co_po_map for all to authenticated
  using (school_id = public.current_school_id() and ((select app.does_accreditation())
         or app.teaches_course_now((select co.course_id from public.course_outcome co where co.id = co_id))))
  with check (school_id = public.current_school_id() and ((select app.does_accreditation())
         or app.teaches_course_now((select co.course_id from public.course_outcome co where co.id = co_id))));

drop policy if exists aco_read on public.assessment_co;
create policy aco_read on public.assessment_co for select to authenticated
  using (school_id = public.current_school_id() and app.my_staff_id() is not null);
drop policy if exists aco_write on public.assessment_co;
create policy aco_write on public.assessment_co for all to authenticated
  using (school_id = public.current_school_id() and ((select app.does_accreditation())
         or app.teaches_course_now((select co.course_id from public.course_outcome co where co.id = co_id))))
  with check (school_id = public.current_school_id() and ((select app.does_accreditation())
         or app.teaches_course_now((select co.course_id from public.course_outcome co where co.id = co_id))));

grant select, insert, update, delete on public.programme_outcome, public.course_outcome, public.co_po_map, public.assessment_co to authenticated;
revoke all on public.programme_outcome, public.course_outcome, public.co_po_map, public.assessment_co from anon;

-- ---- attainment --------------------------------------------------------------------
-- CO levels for a set of courses in one academic year, from the marks of the tests tagged with each CO
create or replace function app.co_levels(p_courses bigint[], p_year bigint)
returns table (co_id bigint, course_id bigint, tests int, students int, reached int, pct numeric, level smallint)
language sql stable security definer set search_path = '' as $$
  with tgt as (select coalesce((select s.obe_target_percent from public.school s where s.id = public.current_school_id()), 60) / 100.0 t),
  cos as (select co.id, co.course_id from public.course_outcome co
           where co.course_id = any(p_courses) and co.school_id = public.current_school_id()),
  tagged as (select c.id co_id, a.id aid, a.max_marks from cos c
              join public.assessment_co ac on ac.co_id = c.id
              join public.assessment a on a.id = ac.assessment_id and a.academic_year_id = p_year and a.max_marks > 0),
  per_student as (select t.co_id, m.student_id,
                    sum(case when m.is_absent or m.marks_obtained is null then 0 else least(m.marks_obtained, t.max_marks) end) obt,
                    sum(t.max_marks) poss
                  from tagged t join public.mark m on m.assessment_id = t.aid and not coalesce(m.is_exempt, false)
                  group by t.co_id, m.student_id),
  agg as (select p.co_id, count(*)::int students, count(*) filter (where p.obt >= p.poss * (select t from tgt))::int reached
          from per_student p group by p.co_id)
  select c.id, c.course_id,
    (select count(*)::int from tagged t where t.co_id = c.id),
    coalesce(g.students, 0), coalesce(g.reached, 0),
    case when g.students > 0 then round(100.0 * g.reached / g.students, 1) end,
    case when g.students is null or g.students = 0 then null
         when 100.0 * g.reached / g.students >= 70 then 3::smallint
         when 100.0 * g.reached / g.students >= 60 then 2::smallint
         when 100.0 * g.reached / g.students >= 50 then 1::smallint else 0::smallint end
  from cos c left join agg g on g.co_id = c.id;
$$;
revoke all on function app.co_levels(bigint[], bigint) from public, anon, authenticated;

-- one course's COs with their attainment (its teachers, and accreditation readers)
create or replace function public.course_co_attainment(p_course bigint, p_year bigint default null)
returns table (co_id bigint, code text, statement text, bloom text, tests int, students int, reached int, pct numeric, level smallint)
language plpgsql stable security definer set search_path = '' as $$
declare v_year bigint := coalesce(p_year, app.current_year_id());
begin
  if not exists (select 1 from public.course c where c.id = p_course and c.school_id = public.current_school_id()) then raise exception 'Unknown course'; end if;
  if not (app.reads_accreditation() or app.teaches_course_now(p_course) or coalesce(app.is_admin_scope(), false)) then raise exception 'Only the IQAC, the head or this course''s teachers can see its outcomes'; end if;
  return query
  select co.id, co.code, co.statement, co.bloom, l.tests, l.students, l.reached, l.pct, l.level
  from public.course_outcome co join app.co_levels(array[p_course], v_year) l on l.co_id = co.id
  order by co.sort, co.code;
end $$;
revoke all on function public.course_co_attainment(bigint, bigint) from public, anon;
grant execute on function public.course_co_attainment(bigint, bigint) to authenticated;

-- a programme's POs / PSOs with attainment from the mapped COs of its courses
create or replace function public.programme_po_attainment(p_programme bigint, p_year bigint default null)
returns table (po_id bigint, kind text, code text, statement text, mapped_cos int, measured_cos int, attainment numeric)
language plpgsql stable security definer set search_path = '' as $$
declare v_year bigint := coalesce(p_year, app.current_year_id()); v_courses bigint[];
begin
  if not exists (select 1 from public.programme p where p.id = p_programme and p.school_id = public.current_school_id()) then raise exception 'Unknown programme'; end if;
  if not (app.reads_accreditation() or app.my_access_types() && array['dept_head', 'programme_coord']) then raise exception 'Only the IQAC or the head can see programme attainment'; end if;
  select coalesce(array_agg(pc.course_id), '{}') into v_courses from public.programme_course pc where pc.programme_id = p_programme;
  return query
  with lv as (select * from app.co_levels(v_courses, v_year))
  select po.id, po.kind, po.code, po.statement,
    count(m.co_id)::int, count(lv.level)::int,
    round(sum(m.level * lv.level)::numeric / nullif(sum(m.level) filter (where lv.level is not null), 0), 2)
  from public.programme_outcome po
  left join public.co_po_map m on m.po_id = po.id
  left join lv on lv.co_id = m.co_id
  where po.programme_id = p_programme
  group by po.id, po.kind, po.code, po.statement, po.sort
  order by po.kind, po.sort, po.code;
end $$;
revoke all on function public.programme_po_attainment(bigint, bigint) from public, anon;
grant execute on function public.programme_po_attainment(bigint, bigint) to authenticated;

-- ---- the accreditation summary (NAAC / NIRF counts) --------------------------------
create or replace function public.accreditation_summary() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when app.reads_accreditation() then
    public.statistics_for(public.current_school_id()) || jsonb_build_object(
      'phd_students', (select count(distinct e.student_id) from public.student_enrollment e
                         join public.section sec on sec.id = e.section_id join public.class cl on cl.id = sec.class_id
                         join public.programme p on p.id = cl.programme_id and p.level = 'phd'
                        where e.academic_year_id = app.current_year_id() and e.school_id = public.current_school_id()),
      'library_books', (select count(*) from public.library_book b where b.school_id = public.current_school_id()),
      'programmes_with_pos', (select count(distinct po.programme_id) from public.programme_outcome po where po.school_id = public.current_school_id()),
      'courses', (select count(*) from public.course c where c.school_id = public.current_school_id()),
      'courses_with_cos', (select count(distinct co.course_id) from public.course_outcome co where co.school_id = public.current_school_id()),
      'courses_tagged', (select count(distinct co.course_id) from public.course_outcome co join public.assessment_co ac on ac.co_id = co.id where co.school_id = public.current_school_id()),
      'obe_target_percent', (select s.obe_target_percent from public.school s where s.id = public.current_school_id()),
      'registrar_does', (select s.accreditation_by_registrar from public.school s where s.id = public.current_school_id()),
      'can_edit', app.does_accreditation())
  end;
$$;
revoke all on function public.accreditation_summary() from public, anon;
grant execute on function public.accreditation_summary() to authenticated;

-- ---- settings: the head (or whoever owns settings) decides --------------------------
create or replace function public.set_accreditation_settings(p_registrar boolean, p_target numeric) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_higher_ed(public.current_school_id()) then raise exception 'Accreditation is for colleges and universities'; end if;
  if not (coalesce(app.is_head(), false) or coalesce(app.owns_settings(), false) or app.has_access('accreditation')) then
    raise exception 'Only the head of the institution or the IQAC can change this';
  end if;
  -- only the head moves the work to the Registrar
  if p_registrar is distinct from (select s.accreditation_by_registrar from public.school s where s.id = public.current_school_id())
     and not (coalesce(app.is_head(), false) or coalesce(app.owns_settings(), false)) then
    raise exception 'Only the head of the institution decides whether the Registrar handles accreditation';
  end if;
  if p_target is null or p_target < 1 or p_target > 100 then raise exception 'The target is a percentage from 1 to 100'; end if;
  update public.school set accreditation_by_registrar = coalesce(p_registrar, false), obe_target_percent = p_target
   where id = public.current_school_id();
end $$;
revoke all on function public.set_accreditation_settings(boolean, numeric) from public, anon;
grant execute on function public.set_accreditation_settings(boolean, numeric) to authenticated;

notify pgrst, 'reload schema';

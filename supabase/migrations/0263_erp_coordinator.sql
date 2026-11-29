-- =============================================================================
-- 0263: ERP Coordinator (institution side, optional).
-- The person who runs the institution's CampusTwin setup: logins and invites,
-- staff/student/parent records, classes, sections, subjects (programmes and
-- courses in colleges), teacher allotments, the academic year and semesters,
-- timetable slots, the calendar, exam setup, the student menu, and reading the
-- access log. NOT fees, marks entry/release, medical records, salaries,
-- payment/storage/retention owner settings, sign-in methods, or discipline.
--   Schools: a tick on the staff record, staff.erp_coordinator.
--   Colleges and universities: a position with access type 'erp_coordinator'
--     (title "ERP Coordinator", seeded for new and existing institutions).
-- app.is_erp_coordinator() answers both. With no coordinator, office does
-- all of this as before: no existing rule is narrowed.
-- Also restores "Transport Manager" to the position seed (0258 dropped it).
-- =============================================================================

-- the access type (rebased on 0257's list)
alter table public.position_title drop constraint if exists position_title_access_type_check;
alter table public.position_title add constraint position_title_access_type_check check (access_type in (
  'governing', 'head', 'deputy_head', 'registrar', 'finance_head', 'student_affairs', 'exams_head', 'exams_deputy',
  'exams_staff', 'confidential', 'evaluator', 'moderator', 'exam_centre', 'revaluation', 'dean', 'dept_head',
  'programme_coord', 'faculty', 'advisor', 'office_staff', 'service', 'transport_head', 'erp_coordinator'));

-- schools: a tick on the staff record
alter table public.staff add column if not exists erp_coordinator boolean not null default false;

create or replace function app.is_erp_coordinator() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (exists (select 1 from public.staff s
              where s.id = app.my_staff_id() and s.school_id = public.current_school_id()
                and s.erp_coordinator and s.left_on is null) and app.is_school_edition())
    or app.has_access('erp_coordinator'), false);
$$;
revoke all on function app.is_erp_coordinator() from public, anon;
grant execute on function app.is_erp_coordinator() to authenticated, service_role;

-- schools: the office, the principal or the head ticks the coordinator
create or replace function public.set_erp_coordinator(p_staff bigint, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (coalesce(app.is_admin_scope(), false) or coalesce(app.is_management(), false)) then
    raise exception 'Only the office, the principal or the head can choose the ERP coordinator.' using errcode = 'P0001';
  end if;
  if not app.is_school_edition() then
    raise exception 'Colleges and universities give the ERP Coordinator position instead (Settings, Roles and positions).' using errcode = 'P0001';
  end if;
  update public.staff set erp_coordinator = coalesce(p_on, false)
   where id = p_staff and school_id = public.current_school_id();
  if not found then raise exception 'That staff member is not at this institution.' using errcode = 'P0001'; end if;
end $$;
revoke all on function public.set_erp_coordinator(bigint, boolean) from public, anon;
grant execute on function public.set_erp_coordinator(bigint, boolean) to authenticated;

-- the position seed (rebased on 0258), with Transport Manager restored and ERP Coordinator added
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
    ('Librarian', 'service', 'campus', 81, null), ('Transport Manager', 'transport_head', 'campus', 82, null),
    ('ERP Coordinator', 'erp_coordinator', 'campus', 83, null),
    ('Chairman', 'governing', 'campus', 0, false), ('Secretary', 'governing', 'campus', 0, false), ('Trustee', 'governing', 'campus', 0, false)
  ) x(name, t, l, s, uni)
  where x.uni is null or x.uni = v_uni;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.seed_position_titles(bigint) from public, anon, authenticated;

-- existing colleges and universities (those that already have titles)
insert into public.position_title (school_id, name, access_type, scope_level, sort)
select s.id, 'ERP Coordinator', 'erp_coordinator', 'campus', 83 from public.school s
 where public.is_higher_ed(s.id)
   and exists (select 1 from public.position_title t where t.school_id = s.id)
   and not exists (select 1 from public.position_title t where t.school_id = s.id and t.access_type = 'erp_coordinator');
insert into public.position_title (school_id, name, access_type, scope_level, sort)
select s.id, 'Transport Manager', 'transport_head', 'campus', 82 from public.school s
 where public.is_higher_ed(s.id)
   and exists (select 1 from public.position_title t where t.school_id = s.id)
   and not exists (select 1 from public.position_title t where t.school_id = s.id and t.access_type = 'transport_head');

-- the setup tables: full access for the coordinator (office/principal keep their own rules).
-- Deliberately NOT here: fees, marks, attendance records, student_profile (medical notes),
-- student_identity, medical tables, salaries, payment/storage/retention settings, discipline.
do $$
declare t text;
begin
  foreach t in array array['class', 'section', 'subject', 'class_subject', 'teacher_allotment', 'academic_year', 'semester',
                           'timetable_slot', 'event', 'assessment', 'assessment_type',
                           'staff', 'student', 'student_enrollment', 'guardian', 'guardian_student',
                           'programme', 'department', 'course', 'programme_course'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists erp_setup on public.%I', t);
      execute format('create policy erp_setup on public.%I for all to authenticated using ((select app.is_erp_coordinator())) with check ((select app.is_erp_coordinator()))', t);
    end if;
  end loop;
end $$;

-- a coordinator cannot raise their own powers: no change to their own role or ticks,
-- and only the office, principal or head chooses who is the coordinator
create or replace function app.erp_staff_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if app.my_staff_id() is null or coalesce(app.is_admin_scope(), false) or coalesce(app.is_management(), false)
     or not coalesce(app.is_erp_coordinator(), false) then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.id = app.my_staff_id()
     and (new.role is distinct from old.role or new.transport_head is distinct from old.transport_head
          or new.medical_officer is distinct from old.medical_officer or new.erp_coordinator is distinct from old.erp_coordinator
          or new.left_on is distinct from old.left_on) then
    raise exception 'You can''t change your own role or responsibilities. Ask the office or the principal.' using errcode = 'P0001';
  end if;
  if new.erp_coordinator is distinct from (case when tg_op = 'UPDATE' then old.erp_coordinator else false end) then
    raise exception 'Only the office, the principal or the head can choose the ERP coordinator.' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists staff_erp_guard on public.staff;
create trigger staff_erp_guard before insert or update on public.staff for each row execute function app.erp_staff_guard();

-- exam setup, the student menu and the transport/nurse ticks: the coordinator too (rebased on their live definitions)
do $$ begin
  execute replace(pg_get_functiondef('public.create_class_exam(bigint,bigint,text,integer,numeric,date,bigint,text)'::regprocedure),
    'app.is_admin_scope()', '(app.is_admin_scope() or app.is_erp_coordinator())');
  execute replace(pg_get_functiondef('public.set_student_views(boolean,boolean)'::regprocedure),
    'if not app.is_admin_scope() then', 'if not (app.is_admin_scope() or app.is_erp_coordinator()) then');
  execute replace(pg_get_functiondef('public.set_transport_head(bigint,boolean)'::regprocedure),
    'if not coalesce(app.is_admin_scope(), false) then', 'if not (coalesce(app.is_admin_scope(), false) or app.is_erp_coordinator()) then');
  execute replace(pg_get_functiondef('public.set_medical_officer(bigint,boolean)'::regprocedure),
    'if not coalesce(app.is_admin_scope(), false) then', 'if not (coalesce(app.is_admin_scope(), false) or app.is_erp_coordinator()) then');
end $$;

-- the access log: the coordinator reads it (rebased on 0250)
create or replace function app.access_can_view(p_school bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_school is not null and (
    app.is_central_for(p_school)
    or (p_school = public.current_school_id() and (
          app.is_management() or app.is_principal() or app.is_erp_coordinator()
          or (app.is_office() and coalesce((select s.office_can_view from public.access_log_setting s where s.school_id = p_school), false)))));
$$;

-- "Setup health": what still needs setting up, in one call (coordinator, office, principal, head)
create or replace function public.erp_setup_health() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_year bigint := app.current_year_id(); r jsonb;
begin
  if not (coalesce(app.is_erp_coordinator(), false) or coalesce(app.is_admin_scope(), false) or coalesce(app.is_management(), false)) then
    raise exception 'Not allowed.' using errcode = 'P0001';
  end if;
  with
  never_used as (
    select p.full_name from public.profile p left join auth.users u on u.id = p.id
     where coalesce(p.active_campus_id, p.school_id) = v_school and u.last_sign_in_at is null),
  idle_teachers as (
    select s.full_name from public.staff s
     where s.school_id = v_school and s.left_on is null and s.role in ('subject_teacher', 'class_teacher')
       and not exists (select 1 from public.teacher_allotment a where a.staff_id = s.id and a.academic_year_id = v_year)),
  no_ct as (
    select c.name || ' ' || sec.name as label from public.section sec join public.class c on c.id = sec.class_id
     where sec.school_id = v_school
       and exists (select 1 from public.student_enrollment e where e.section_id = sec.id and e.academic_year_id = v_year)
       and not exists (select 1 from public.teacher_allotment a where a.section_id = sec.id and a.academic_year_id = v_year and a.is_class_teacher)),
  no_contact as (
    select st.full_name from public.student st
     where st.school_id = v_school and st.status = 'active'
       and not exists (select 1 from public.guardian_student gs join public.guardian g on g.id = gs.guardian_id
                        where gs.student_id = st.id and (nullif(btrim(g.phone), '') is not null or nullif(btrim(g.email), '') is not null))),
  no_teacher as (
    select c.name || ': ' || sb.name as label from public.class_subject cs
      join public.class c on c.id = cs.class_id join public.subject sb on sb.id = cs.subject_id
     where cs.school_id = v_school
       and exists (select 1 from public.section sec join public.student_enrollment e on e.section_id = sec.id and e.academic_year_id = v_year
                    where sec.class_id = cs.class_id)
       and not exists (select 1 from public.teacher_allotment a join public.section sec on sec.id = a.section_id
                        where sec.class_id = cs.class_id and a.subject_id = cs.subject_id and a.academic_year_id = v_year))
  select jsonb_build_object(
    'year_set', v_year is not null,
    'logins_never_used', (select count(*) from never_used), 'logins_never_used_sample', (select coalesce(jsonb_agg(full_name), '[]') from (select full_name from never_used order by full_name limit 5) x),
    'staff_without_allotment', (select count(*) from idle_teachers), 'staff_without_allotment_sample', (select coalesce(jsonb_agg(full_name), '[]') from (select full_name from idle_teachers order by full_name limit 5) x),
    'sections_without_class_teacher', (select count(*) from no_ct), 'sections_without_class_teacher_sample', (select coalesce(jsonb_agg(label), '[]') from (select label from no_ct order by label limit 5) x),
    'students_without_parent_contact', (select count(*) from no_contact), 'students_without_parent_contact_sample', (select coalesce(jsonb_agg(full_name), '[]') from (select full_name from no_contact order by full_name limit 5) x),
    'subjects_without_teacher', (select count(*) from no_teacher), 'subjects_without_teacher_sample', (select coalesce(jsonb_agg(label), '[]') from (select label from no_teacher order by label limit 5) x)
  ) into r;
  return r;
end $$;
revoke all on function public.erp_setup_health() from public, anon;
grant execute on function public.erp_setup_health() to authenticated;

notify pgrst, 'reload schema';

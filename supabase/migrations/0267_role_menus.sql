-- =============================================================================
-- 0267: each college/university role sees what its job needs.
--   * a Librarian position (access type 'librarian') runs the library like the
--     office does (app.is_library widened, library write rules too);
--   * public.my_menu_facts(): the few facts the side menu needs to show a page
--     only when it applies (exam cell exists here, I set/moderate a paper, I have
--     invigilation duties, I have scripts to mark, my child or I ride a bus).
-- Menus only hide pages; no permission is widened except the librarian's library.
-- =============================================================================
alter table public.position_title drop constraint if exists position_title_access_type_check;
alter table public.position_title add constraint position_title_access_type_check check (access_type in (
  'governing', 'head', 'deputy_head', 'registrar', 'finance_head', 'student_affairs', 'exams_head', 'exams_deputy',
  'exams_staff', 'confidential', 'evaluator', 'moderator', 'exam_centre', 'revaluation', 'dean', 'dept_head',
  'programme_coord', 'faculty', 'advisor', 'office_staff', 'service', 'transport_head', 'erp_coordinator', 'librarian'));
update public.position_title set access_type = 'librarian' where name = 'Librarian' and access_type = 'service';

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
    ('Chairman', 'governing', 'campus', 0, false), ('Secretary', 'governing', 'campus', 0, false), ('Trustee', 'governing', 'campus', 0, false)
  ) x(name, t, l, s, uni)
  where x.uni is null or x.uni = v_uni;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.seed_position_titles(bigint) from public, anon, authenticated;

-- the library: the office, or the librarian
create or replace function app.is_library() returns boolean
language sql stable security definer set search_path = '' as $$ select coalesce(app.is_office(), false) or coalesce(app.has_access('librarian'), false); $$;
grant execute on function app.is_library() to authenticated;
do $$
declare r record; q text; c text;
begin
  for r in select tablename, policyname, cmd, qual, with_check from pg_policies
            where schemaname = 'public' and tablename in ('library_book', 'library_issue', 'library_setting', 'library_hold', 'library_link')
              and cmd <> 'SELECT' and (coalesce(qual, '') || coalesce(with_check, '')) like '%app.is_office()%' loop
    q := replace(r.qual, 'app.is_office()', 'app.is_library()');
    c := replace(r.with_check, 'app.is_office()', 'app.is_library()');
    execute format('alter policy %I on public.%I', r.policyname, r.tablename)
      || case when q is not null then format(' using (%s)', q) else '' end
      || case when c is not null then format(' with check (%s)', c) else '' end;
  end loop;
end $$;

create or replace function public.my_menu_facts() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'exam_cell', exists (select 1 from public.staff_position p join public.position_title t on t.id = p.title_id join public.staff s on s.id = p.staff_id
                          where p.school_id = public.current_school_id() and t.access_type in ('exams_head', 'exams_deputy', 'exams_staff')
                            and p.starts_on <= current_date and (p.ends_on is null or p.ends_on >= current_date) and s.left_on is null),
    'setter', exists (select 1 from public.question_paper q where q.setter_id = app.my_staff_id() or q.moderator_id = app.my_staff_id()),
    'duty', exists (select 1 from public.exam_duty d where d.staff_id = app.my_staff_id() and d.exam_date >= current_date - 30),
    'scripts', exists (select 1 from public.exam_script x where x.evaluator_id = app.my_staff_id()),
    'rider', exists (select 1 from public.student_transport st where st.is_active
                       and (st.student_id = app.me_student() or st.student_id in (select app.my_owned_students()))));
$$;
revoke all on function public.my_menu_facts() from public, anon;
grant execute on function public.my_menu_facts() to authenticated;

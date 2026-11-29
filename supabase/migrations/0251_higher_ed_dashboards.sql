-- =============================================================================
-- 0251: dashboards for college and university positions.
-- One summary call per dashboard (jsonb), each checked against the caller's
-- position, so a page makes a single database trip:
--   he_head_summary        VC / Director / Principal (head, deputy head, governing)
--   he_registrar_summary   Registrar
--   he_finance_summary     Finance Officer
--   he_coe_summary         Controller of Examinations and exam cell
--   he_affairs_summary     Dean of Students
--   he_warden_summary      Wardens (their own hostels)
--   he_department_summary  HoD / Dean / Programme coordinator (their own area)
--   he_mentees             a mentor's students
--   he_faculty_today       a teacher's day
-- Mentors: a student can be given a mentor (student_mentor); without one, the
-- class teacher (advisor) of their section is their mentor. Mentors keep
-- counselling notes (mentee_note).
-- =============================================================================

-- ---------- mentors and counselling notes ----------
create table if not exists public.student_mentor (
  school_id   bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  student_id  bigint primary key references public.student(id) on delete cascade,
  staff_id    bigint not null references public.staff(id) on delete cascade,
  assigned_by bigint references public.staff(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists idx_student_mentor_staff on public.student_mentor (staff_id);
alter table public.student_mentor enable row level security;
drop policy if exists tenant_isolation on public.student_mentor;
create policy tenant_isolation on public.student_mentor as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists student_mentor_read on public.student_mentor;
create policy student_mentor_read on public.student_mentor for select to authenticated
  using (staff_id = (select app.my_staff_id()) or (select app.is_admin_scope()));
revoke insert, update, delete on public.student_mentor from anon, authenticated;

create table if not exists public.mentee_note (
  id         bigint generated always as identity primary key,
  school_id  bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  student_id bigint not null references public.student(id) on delete cascade,
  staff_id   bigint not null references public.staff(id) on delete cascade,
  note       text not null check (char_length(btrim(note)) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists idx_mentee_note_student on public.mentee_note (student_id, created_at desc);
alter table public.mentee_note enable row level security;
drop policy if exists tenant_isolation on public.mentee_note;
create policy tenant_isolation on public.mentee_note as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists mentee_note_read on public.mentee_note;
create policy mentee_note_read on public.mentee_note for select to authenticated
  using (staff_id = (select app.my_staff_id()) or (select app.is_head()));
revoke insert, update, delete on public.mentee_note from anon, authenticated;

-- Is the caller this student's mentor (named mentor, or class teacher of their section when none is named)?
create or replace function app.mentors_student(p_student bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.student_mentor m where m.student_id = p_student and m.staff_id = app.my_staff_id())
      or (not exists (select 1 from public.student_mentor m where m.student_id = p_student)
          and exists (select 1 from public.student_enrollment e join public.teacher_allotment t on t.section_id = e.section_id and t.academic_year_id = e.academic_year_id
                      where e.student_id = p_student and e.academic_year_id = app.current_year_id() and t.is_class_teacher and t.staff_id = app.my_staff_id()));
$$;
revoke all on function app.mentors_student(bigint) from public, anon;
grant execute on function app.mentors_student(bigint) to authenticated;

create or replace function public.add_mentee_note(p_student bigint, p_note text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not exists (select 1 from public.student where id = p_student and school_id = public.current_school_id()) or not app.mentors_student(p_student) then
    raise exception 'Only this student''s mentor can add a note.';
  end if;
  if char_length(btrim(coalesce(p_note, ''))) not between 1 and 1000 then raise exception 'Write a note of up to 1000 characters.'; end if;
  insert into public.mentee_note (student_id, staff_id, note) values (p_student, app.my_staff_id(), btrim(p_note)) returning id into v_id;
  return v_id;
end $$;
revoke all on function public.add_mentee_note(bigint, text) from public, anon;
grant execute on function public.add_mentee_note(bigint, text) to authenticated;

-- The office, the head, or a HoD/Dean/coordinator over the student's programme names (or clears) a mentor.
create or replace function public.set_student_mentor(p_student bigint, p_staff bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if not exists (select 1 from public.student where id = p_student and school_id = v_school) then raise exception 'Unknown student.'; end if;
  if not (coalesce(app.is_admin_scope(), false) or exists (
      select 1 from public.student_enrollment e where e.student_id = p_student and e.academic_year_id = app.current_year_id()
        and e.section_id in (select app.my_scope_sections()))) then
    raise exception 'Only the office, the head or the student''s HoD can name a mentor.';
  end if;
  if p_staff is null then delete from public.student_mentor where student_id = p_student; return; end if;
  if not exists (select 1 from public.staff where id = p_staff and school_id = v_school and left_on is null) then raise exception 'Unknown staff member.'; end if;
  insert into public.student_mentor (student_id, staff_id, assigned_by) values (p_student, p_staff, app.my_staff_id())
  on conflict (student_id) do update set staff_id = excluded.staff_id, assigned_by = excluded.assigned_by, created_at = now();
end $$;
revoke all on function public.set_student_mentor(bigint, bigint) from public, anon;
grant execute on function public.set_student_mentor(bigint, bigint) to authenticated;

-- ---------- shared helpers ----------
-- The current semester of this institution (null outside colleges/universities).
create or replace function app.he_current_semester() returns bigint
language sql stable security definer set search_path = '' as $$
  select id from public.semester where school_id = public.current_school_id() and is_current order by starts_on desc limit 1;
$$;
-- The latest semester whose results have been published here.
create or replace function app.he_results_semester() returns bigint
language sql stable security definer set search_path = '' as $$
  select r.semester_id from public.course_result r join public.semester s on s.id = r.semester_id
  where r.school_id = public.current_school_id() and r.published_at is not null
  order by s.starts_on desc limit 1;
$$;
revoke all on function app.he_current_semester() from public, anon;
revoke all on function app.he_results_semester() from public, anon;
grant execute on function app.he_current_semester(), app.he_results_semester() to authenticated;

-- ---------- head (VC / Director / Principal) ----------
create or replace function public.he_head_summary() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_school bigint := public.current_school_id(); v_sem bigint := app.he_current_semester(); v_res bigint := app.he_results_semester();
  v_year bigint := app.current_year_id(); v_min numeric; v_from date; v_to date; v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v jsonb;
begin
  if not (coalesce(app.is_head(), false) or app.has_access('deputy_head') or app.has_access('governing')) then return null; end if;
  select attendance_minimum into v_min from public.school where id = v_school;
  select starts_on, least(ends_on, v_today) into v_from, v_to from public.semester where id = v_sem;

  with att as (   -- each student's attendance in the current semester, with their department
    select d.id dept_id, a.student_id, 100.0 * count(*) filter (where a.status in ('present', 'late')) / nullif(count(*), 0) pct
    from public.attendance_record a
    join public.section sec on sec.id = a.section_id join public.class c on c.id = sec.class_id
    join public.programme p on p.id = c.programme_id left join public.department d on d.id = p.department_id
    where a.school_id = v_school and v_sem is not null and a.on_date between v_from and v_to and a.period is not null
    group by d.id, a.student_id),
  res as (
    select co.department_id dept_id, count(*) n, count(*) filter (where r.passed) passed
    from public.course_result r join public.course co on co.id = r.course_id
    where r.school_id = v_school and r.semester_id = v_res and r.published_at is not null and r.counts
    group by co.department_id),
  reg as (
    select p.department_id dept_id, count(*) n from public.semester_registration r join public.programme p on p.id = r.programme_id
    where r.school_id = v_school and r.semester_id = v_sem and r.status in ('registered', 'approved') group by p.department_id),
  depts as (
    select d.id, d.name,
      coalesce((select n from reg where reg.dept_id = d.id), 0) students,
      (select round(avg(pct), 1) from att where att.dept_id = d.id) attendance,
      (select count(*) from att where att.dept_id = d.id and att.pct < v_min) short,
      (select round(100.0 * passed / nullif(n, 0), 1) from res where res.dept_id = d.id) pass_pct
    from public.department d where d.school_id = v_school)
  select jsonb_build_object(
    'semester_id', v_sem, 'results_semester_id', v_res, 'attendance_minimum', v_min,
    'departments', coalesce((select jsonb_agg(to_jsonb(depts) order by depts.name) from depts), '[]'::jsonb),
    'exam', (select jsonb_build_object('session', es.name, 'registrations', (select count(*) from public.exam_registration x where x.session_id = es.id and x.cancelled_at is null),
               'admit_cards', (select count(*) from public.exam_admit_card x where x.session_id = es.id),
               'papers', (select count(*) from public.exam_paper x where x.session_id = es.id),
               'papers_ready', (select count(*) from public.question_paper q join public.exam_paper x on x.id = q.paper_id where x.session_id = es.id and q.status = 'approved'),
               'papers_held', (select count(*) from public.exam_paper x where x.session_id = es.id and x.exam_date < v_today),
               'scripts', (select count(*) from public.exam_script s join public.exam_paper x on x.id = s.paper_id where x.session_id = es.id),
               'scripts_marked', (select count(*) from public.exam_script s join public.exam_paper x on x.id = s.paper_id where x.session_id = es.id and s.status <> 'pending'),
               'published', es.published_at is not null)
             from public.exam_session es where es.school_id = v_school and es.academic_year_id = v_year order by es.created_at desc limit 1),
    'fees', (select jsonb_build_object('billed', coalesce(sum(i.amount), 0), 'collected', coalesce(sum(i.paid_amount), 0),
               'overdue', coalesce(sum(i.amount - i.paid_amount) filter (where i.due_date < v_today and i.paid_amount < i.amount), 0))
             from public.fee_invoice i where i.school_id = v_school and i.academic_year_id = v_year and i.status <> 'cancelled'),
    'collected_month', (select coalesce(sum(amount), 0) from public.fee_payment where school_id = v_school and not is_refund and not coalesce(is_test, false)
                          and paid_on >= date_trunc('month', v_today)::date),
    'admissions', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (select status, count(*) n from public.admission_enquiry
                     where school_id = v_school and (academic_year_id = v_year or academic_year_id is null) group by status) a),
    'staff', (select count(*) from public.staff where school_id = v_school and left_on is null),
    'vacant_positions', (select coalesce(jsonb_agg(t.name order by t.sort, t.name), '[]'::jsonb) from public.position_title t
                          where t.school_id = v_school and t.active and t.scope_level = 'campus'
                            and not exists (select 1 from public.staff_position sp where sp.title_id = t.id and sp.starts_on <= v_today and (sp.ends_on is null or sp.ends_on >= v_today))),
    'overloaded', (select count(*) from (select staff_id from public.timetable_slot where school_id = v_school and academic_year_id = v_year and staff_id is not null
                     group by staff_id having count(*) > 24) o)
  ) into v;
  return v;
end $$;

-- ---------- registrar ----------
create or replace function public.he_registrar_summary() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_uni bigint; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not (app.has_access('registrar') or coalesce(app.is_office(), false) or coalesce(app.is_head(), false)) then return null; end if;
  select university_id into v_uni from public.school where id = v_school;
  return jsonb_build_object(
    'letters_pending', (select count(*) from public.fee_letter_request where school_id = v_school and status = 'pending'),
    'transcripts_pending', (select count(*) from public.transcript_request where school_id = v_school and status = 'requested'),
    'transfers_out', (select count(*) from public.transfer_request where from_school = v_school and status = 'requested'),
    'transfers_in', (select count(*) from public.transfer_request where to_school = v_school and status = 'requested'),
    'certificates_month', (select count(*) from public.certificate where school_id = v_school and status = 'issued' and issued_at >= date_trunc('month', now())),
    'staff_joined', (select coalesce(jsonb_agg(jsonb_build_object('name', full_name, 'on', joined_on) order by joined_on desc), '[]'::jsonb)
                      from public.staff where school_id = v_school and joined_on >= v_today - 30),
    'staff_left', (select coalesce(jsonb_agg(jsonb_build_object('name', full_name, 'on', left_on) order by left_on desc), '[]'::jsonb)
                    from public.staff where school_id = v_school and left_on >= v_today - 30),
    'vacant_positions', (select coalesce(jsonb_agg(t.name order by t.sort, t.name), '[]'::jsonb) from public.position_title t
                          where t.school_id = v_school and t.active and t.scope_level = 'campus'
                            and not exists (select 1 from public.staff_position sp where sp.title_id = t.id and sp.starts_on <= v_today and (sp.ends_on is null or sp.ends_on >= v_today))));
end $$;

-- ---------- finance officer ----------
create or replace function public.he_finance_summary() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_year bigint := app.current_year_id(); v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not (app.has_access('finance_head') or coalesce(app.is_office(), false) or coalesce(app.is_head(), false)) then return null; end if;
  return (
    with pay as (select amount, paid_on, is_refund from public.fee_payment where school_id = v_school and not coalesce(is_test, false) and paid_on >= date_trunc('month', v_today)::date),
    due as (select amount - paid_amount owed, v_today - due_date late from public.fee_invoice
            where school_id = v_school and status <> 'cancelled' and paid_amount < amount and due_date < v_today)
    select jsonb_build_object(
      'today', (select coalesce(sum(amount), 0) from pay where not is_refund and paid_on = v_today),
      'month', (select coalesce(sum(amount), 0) from pay where not is_refund),
      'refunds_month', (select coalesce(sum(amount), 0) from pay where is_refund),
      'ageing', jsonb_build_object(
        'd30', (select coalesce(sum(owed), 0) from due where late <= 30),
        'd60', (select coalesce(sum(owed), 0) from due where late between 31 and 60),
        'd90', (select coalesce(sum(owed), 0) from due where late between 61 and 90),
        'over90', (select coalesce(sum(owed), 0) from due where late > 90)),
      'overdue_students', (select count(distinct student_id) from public.fee_invoice where school_id = v_school and status <> 'cancelled' and paid_amount < amount and due_date < v_today),
      'concessions', (select count(*) from public.student_concession where school_id = v_school and status = 'active' and academic_year_id = v_year),
      'letters_pending', (select count(*) from public.fee_letter_request where school_id = v_school and status = 'pending')));
end $$;

-- ---------- controller of examinations ----------
create or replace function public.he_coe_summary() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_year bigint := app.current_year_id(); v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not (app.has_access('exams_head') or app.has_access('exams_deputy') or app.has_access('exams_staff') or coalesce(app.is_head(), false)) then return null; end if;
  return jsonb_build_object(
    'sessions', coalesce((select jsonb_agg(s order by s.created_at desc) from (
      select es.id, es.name, es.kind, es.created_at, es.published_at is not null published,
        (select count(*) from public.exam_registration x where x.session_id = es.id and x.cancelled_at is null) registrations,
        (select count(*) from public.exam_admit_card x where x.session_id = es.id) admit_cards,
        (select count(*) from public.exam_paper x where x.session_id = es.id) papers,
        (select count(*) from public.question_paper q join public.exam_paper x on x.id = q.paper_id where x.session_id = es.id and q.status in ('submitted', 'approved')) papers_received,
        (select count(*) from public.exam_paper x where x.session_id = es.id and x.exam_date < v_today) papers_held,
        (select count(*) from public.exam_script sc join public.exam_paper x on x.id = sc.paper_id where x.session_id = es.id) scripts,
        (select count(*) from public.exam_script sc join public.exam_paper x on x.id = sc.paper_id where x.session_id = es.id and sc.status in ('marked', 'decoded')) evaluated,
        (select count(*) from public.exam_script sc join public.exam_paper x on x.id = sc.paper_id where x.session_id = es.id and sc.status = 'decoded') moderated,
        (select count(*) from public.exam_shortage_allow x where x.session_id = es.id) shortage_allowed
      from public.exam_session es where es.school_id = v_school and es.academic_year_id = v_year
      order by es.created_at desc limit 4) s), '[]'::jsonb),
    'reval_pending', (select count(*) from public.reval_request where school_id = v_school and status = 'requested'),
    'supp_pending', (select count(*) from public.supp_registration where school_id = v_school and status = 'registered'),
    'transcripts_pending', (select count(*) from public.transcript_request where school_id = v_school and status = 'requested'));
end $$;

-- ---------- dean of students ----------
create or replace function public.he_affairs_summary() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_uni bigint; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not (app.has_access('student_affairs') or coalesce(app.is_head(), false)) then return null; end if;
  select university_id into v_uni from public.school where id = v_school;
  return jsonb_build_object(
    'beds', (select coalesce(sum(r.beds), 0) from public.hostel_room r where r.school_id = v_school),
    'occupied', (select count(*) from public.hostel_allocation a where a.school_id = v_school and a.from_date <= v_today and (a.to_date is null or a.to_date >= v_today)),
    'out_now', (select count(*) from public.hostel_pass where school_id = v_school and status = 'out'),
    'late', (select count(*) from public.hostel_pass where school_id = v_school and status = 'out' and back_by < now()),
    'passes_pending', (select count(*) from public.hostel_pass where school_id = v_school and status = 'pending'),
    'talk_flags', (select count(*) from public.talk_flag f join public.talk_thread t on t.id = f.thread_id join public.talk_space sp on sp.id = t.space_id
                    where f.resolved_at is null and (sp.school_id = v_school or (v_uni is not null and sp.university_id = v_uni))),
    'corrections_pending', (select count(*) from public.attendance_correction where school_id = v_school and status = 'pending'),
    'relaxations_pending', (select count(*) from public.relaxation_request where school_id = v_school and status = 'pending'),
    'letters_pending', (select count(*) from public.fee_letter_request where school_id = v_school and status = 'pending'),
    'transcripts_pending', (select count(*) from public.transcript_request where school_id = v_school and status = 'requested'));
end $$;

-- ---------- wardens ----------
create or replace function public.he_warden_summary() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  return coalesce((select jsonb_agg(jsonb_build_object(
      'hostel', h.name,
      'beds', (select coalesce(sum(r.beds), 0) from public.hostel_room r where r.hostel_id = h.id),
      'occupied', (select count(*) from public.hostel_allocation a join public.hostel_room r on r.id = a.room_id
                    where r.hostel_id = h.id and a.from_date <= v_today and (a.to_date is null or a.to_date >= v_today)),
      'out_now', (select count(*) from public.hostel_pass p where p.hostel_id = h.id and p.status = 'out'),
      'late', (select coalesce(jsonb_agg(jsonb_build_object('name', st.full_name, 'back_by', p.back_by) order by p.back_by), '[]'::jsonb)
                from public.hostel_pass p join public.student st on st.id = p.student_id where p.hostel_id = h.id and p.status = 'out' and p.back_by < now()),
      'pending', (select count(*) from public.hostel_pass p where p.hostel_id = h.id and p.status = 'pending')) order by h.name)
    from public.hostel h where h.school_id = public.current_school_id() and coalesce(app.runs_hostel(h.id), false)
      and (h.warden_staff_id = app.my_staff_id() or app.has_access('hostel') or app.has_access('student_affairs'))), '[]'::jsonb);
end $$;

-- ---------- HoD / Dean / programme coordinator ----------
create or replace function public.he_department_summary() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_school bigint := public.current_school_id(); v_sem bigint := app.he_current_semester(); v_res bigint := app.he_results_semester();
  v_year bigint := app.current_year_id(); v_min numeric; v_from date; v_to date; v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_secs bigint[] := array(select app.my_scope_sections());
begin
  if cardinality(v_secs) = 0 then return null; end if;
  select attendance_minimum into v_min from public.school where id = v_school;
  select starts_on, least(ends_on, v_today) into v_from, v_to from public.semester where id = v_sem;
  return (
    with sa as (   -- attendance per student per subject in the area's sections this semester
      select a.subject_id, a.student_id, 100.0 * count(*) filter (where a.status in ('present', 'late')) / nullif(count(*), 0) pct
      from public.attendance_record a
      where a.school_id = v_school and v_sem is not null and a.section_id = any(v_secs) and a.on_date between v_from and v_to and a.period is not null and a.subject_id is not null
      group by a.subject_id, a.student_id),
    subj as (
      select sb.id, coalesce(co.code || ' ', '') || sb.name label, sb.course_id, coalesce(sb.attendance_minimum, v_min) need from public.subject sb
      left join public.course co on co.id = sb.course_id
      where sb.id in (select subject_id from sa union select subject_id from public.teacher_allotment where academic_year_id = v_year and section_id = any(v_secs))),
    progs as (select distinct c.programme_id from public.section s join public.class c on c.id = s.class_id where s.id = any(v_secs)),
    pres as (   -- latest published results of the area's courses
      select r.course_id, count(*) n, count(*) filter (where r.passed) passed from public.course_result r
      where r.school_id = v_school and r.semester_id = v_res and r.published_at is not null and r.counts
        and r.course_id in (select pc.course_id from public.programme_course pc where pc.programme_id in (select programme_id from progs))
      group by r.course_id),
    courses as (
      select subj.label, round(avg(sa.pct), 1) attendance, count(*) filter (where sa.pct < subj.need) short,
             (select round(100.0 * passed / nullif(n, 0), 1) from pres where pres.course_id = subj.course_id) pass_pct,
             (select round(100.0 * count(distinct t) / nullif((select count(*) from public.syllabus_topic tp join public.syllabus_unit u on u.id = tp.unit_id where u.subject_id = subj.id and u.class_id is null), 0), 0)
                from public.lesson_log l, unnest(l.topic_ids) t where l.subject_id = subj.id and l.section_id = any(v_secs) and l.academic_year_id = v_year) coverage
      from subj left join sa on sa.subject_id = subj.id group by subj.id, subj.label, subj.course_id, subj.need),
    faculty as (
      select st.full_name name,
        (select count(*) from public.timetable_slot ts where ts.staff_id = st.id and ts.academic_year_id = v_year) periods,
        (select round(100.0 * sum(pres.passed) / nullif(sum(pres.n), 0), 1) from pres where pres.course_id in (
           select sb.course_id from public.teacher_allotment ta join public.subject sb on sb.id = ta.subject_id where ta.staff_id = st.id and ta.academic_year_id = v_year)) pass_pct,
        (select count(*) from public.exam_script es where es.evaluator_id = st.id and es.status = 'pending') scripts_pending
      from public.staff st where st.school_id = v_school and st.left_on is null
        and exists (select 1 from public.teacher_allotment ta where ta.staff_id = st.id and ta.academic_year_id = v_year and ta.section_id = any(v_secs)))
    select jsonb_build_object(
      'attendance_minimum', v_min,
      'courses', coalesce((select jsonb_agg(to_jsonb(courses) order by courses.short desc, courses.label) from courses), '[]'::jsonb),
      'faculty', coalesce((select jsonb_agg(to_jsonb(faculty) order by faculty.name) from faculty), '[]'::jsonb),
      'departments', coalesce((select jsonb_agg(jsonb_build_object('name', d.name, 'attendance', d.attendance)) from (
          select d.name, round(avg(x.pct), 1) attendance from (
            select a.student_id, a.section_id, 100.0 * count(*) filter (where a.status in ('present', 'late')) / nullif(count(*), 0) pct
            from public.attendance_record a where a.school_id = v_school and v_sem is not null and a.section_id = any(v_secs) and a.on_date between v_from and v_to and a.period is not null
            group by a.student_id, a.section_id) x
          join public.section s on s.id = x.section_id join public.class c on c.id = s.class_id join public.programme p on p.id = c.programme_id join public.department d on d.id = p.department_id
          group by d.name) d), '[]'::jsonb),
      'scripts_pending', (select coalesce(sum(scripts_pending), 0) from faculty)));
end $$;

-- ---------- mentor ----------
create or replace function public.he_mentees() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_me bigint := app.my_staff_id(); v_sem bigint := app.he_current_semester();
        v_year bigint := app.current_year_id(); v_min numeric; v_from date; v_to date; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if v_me is null then return '[]'::jsonb; end if;
  select attendance_minimum into v_min from public.school where id = v_school;
  select starts_on, least(ends_on, v_today) into v_from, v_to from public.semester where id = v_sem;
  return coalesce((
    with mine as (
      select m.student_id from public.student_mentor m where m.staff_id = v_me and m.school_id = v_school
      union
      select e.student_id from public.student_enrollment e join public.teacher_allotment t on t.section_id = e.section_id and t.academic_year_id = e.academic_year_id
      where e.academic_year_id = v_year and t.is_class_teacher and t.staff_id = v_me and e.school_id = v_school
        and not exists (select 1 from public.student_mentor m where m.student_id = e.student_id))
    select jsonb_agg(jsonb_build_object(
      'id', st.id, 'name', st.full_name, 'admission_no', st.admission_no,
      'attendance', (select round(100.0 * count(*) filter (where a.status in ('present', 'late')) / nullif(count(*), 0), 1)
                     from public.attendance_record a where a.student_id = st.id and v_sem is not null and a.on_date between v_from and v_to and a.period is not null),
      'backlogs', (select r.backlogs from public.semester_result r where r.student_id = st.id and r.published_at is not null order by r.semester_no desc limit 1),
      'cgpa', (select coalesce(jsonb_agg(r.cgpa order by r.semester_no), '[]'::jsonb) from public.semester_result r where r.student_id = st.id and r.published_at is not null),
      'dues', (select coalesce(sum(i.amount - i.paid_amount), 0) from public.fee_invoice i where i.student_id = st.id and i.status <> 'cancelled' and i.paid_amount < i.amount and i.due_date < v_today),
      'last_note', (select jsonb_build_object('note', n.note, 'at', n.created_at) from public.mentee_note n where n.student_id = st.id order by n.created_at desc limit 1))
      order by st.full_name)
    from mine join public.student st on st.id = mine.student_id where st.status is distinct from 'alumni'), '[]'::jsonb);
end $$;

-- ---------- a teacher's day ----------
create or replace function public.he_faculty_today() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_me bigint := app.my_staff_id(); v_year bigint := app.current_year_id();
        v_today date := (now() at time zone 'Asia/Kolkata')::date; v_dow int := extract(isodow from (now() at time zone 'Asia/Kolkata'))::int;
        v_sem bigint := app.he_current_semester();
begin
  if v_me is null then return null; end if;
  return jsonb_build_object(
    'lectures', coalesce((select jsonb_agg(jsonb_build_object('period', ts.period_no, 'section', c.name || '-' || s.name, 'subject', sb.name, 'room', ts.room,
                    'marked', exists (select 1 from public.attendance_record a where a.section_id = ts.section_id and a.subject_id = ts.subject_id and a.on_date = v_today and a.period = ts.period_no))
                  order by ts.period_no)
                 from public.timetable_slot ts join public.section s on s.id = ts.section_id join public.class c on c.id = s.class_id left join public.subject sb on sb.id = ts.subject_id
                 where ts.staff_id = v_me and ts.academic_year_id = v_year and ts.day_of_week = v_dow), '[]'::jsonb),
    'scripts_pending', (select count(*) from public.exam_script where evaluator_id = v_me and status = 'pending'),
    'board_unanswered', (select count(*) from public.course_thread th
                          where th.school_id = v_school and th.semester_id = v_sem and not th.hidden and not th.staff_replied and th.kind <> 'announcement'
                            and exists (select 1 from public.teacher_allotment ta join public.subject sb on sb.id = ta.subject_id
                                        where ta.staff_id = v_me and ta.academic_year_id = v_year and sb.course_id = th.course_id)));
end $$;

do $$ declare f text; begin
  foreach f in array array['he_head_summary()', 'he_registrar_summary()', 'he_finance_summary()', 'he_coe_summary()', 'he_affairs_summary()',
                           'he_warden_summary()', 'he_department_summary()', 'he_mentees()', 'he_faculty_today()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

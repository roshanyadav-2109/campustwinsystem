-- =============================================================================
-- 0254: the head of the institution (Management) can read the college/university
-- summaries that the VC/Director, Controller of Exams and Dean of Students see.
-- Read-only: these functions only select. Rebased on their live definitions
-- (0251 / 0251b). Write permission helpers are untouched.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.he_head_summary()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_school bigint := public.current_school_id(); v_sem bigint := app.he_current_semester(); v_res bigint := app.he_results_semester();
  v_year bigint := app.current_year_id(); v_min numeric; v_from date; v_to date; v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v jsonb;
begin
  if not (coalesce(app.is_head(), false) or coalesce(app.is_management(), false) or app.has_access('deputy_head') or app.has_access('governing')) then return null; end if;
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
  fac as (   -- teachers allotted to the department's sections this year (for the student : faculty ratio only)
    select p.department_id dept_id, count(distinct ta.staff_id) n from public.teacher_allotment ta
    join public.section sec on sec.id = ta.section_id join public.class c on c.id = sec.class_id join public.programme p on p.id = c.programme_id
    where ta.school_id = v_school and ta.academic_year_id = v_year group by p.department_id),
  depts as (
    select d.id, d.name,
      coalesce((select n from reg where reg.dept_id = d.id), 0) students,
      coalesce((select n from fac where fac.dept_id = d.id), 0) faculty,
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
    'overloaded', (select count(*) from (select staff_id from public.timetable_slot where school_id = v_school and academic_year_id = v_year and staff_id is not null
                     group by staff_id having count(*) > 24) o)
  ) into v;
  return v;
end $function$;

CREATE OR REPLACE FUNCTION public.he_coe_summary()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare v_school bigint := public.current_school_id(); v_year bigint := app.current_year_id(); v_today date := (now() at time zone 'Asia/Kolkata')::date;

begin

  if not (app.has_access('exams_head') or app.has_access('exams_deputy') or app.has_access('exams_staff') or coalesce(app.is_head(), false) or coalesce(app.is_management(), false)) then return null; end if;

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

end $function$;

CREATE OR REPLACE FUNCTION public.he_affairs_summary()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare v_school bigint := public.current_school_id(); v_uni bigint; v_today date := (now() at time zone 'Asia/Kolkata')::date;

begin

  if not (app.has_access('student_affairs') or coalesce(app.is_head(), false) or coalesce(app.is_management(), false)) then return null; end if;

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

end $function$;

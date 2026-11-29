-- Withdrawing from a course ("W") and re-registering failed courses ("redo"). Both are off until the institution
-- turns them on.
--   Withdraw: the semester's last day to withdraw (semester.withdraw_until; none = not allowed). After add and drop,
--   a student (or parent) withdraws from a registered course with a reason; core courses only through the office unless
--   the institution allows it (school.withdraw_core); the remaining credits must stay at the programme's minimum.
--   A withdrawn course is left out of lectures, shortage, tests, hall tickets and seating; publishing writes grade W
--   (no credit, not counted in SGPA, CGPA or backlogs) and it does not hold up the student's result.
--   Redo (school.backlog_redo): a course failed (or withdrawn) in an earlier semester of the programme can be
--   registered again in a semester of the same half (odd/even), during add and drop. The student attends it with a
--   section of that year (attend_section_id): they are on that course's lecture roster and marks sheet, and sit its
--   paper. Publishing writes the result as the next attempt (kind 'repeat') in the current semester; the current
--   semester's own line (SGPA, credits, backlogs) counts only its own courses, CGPA takes the latest attempt. A course
--   being re-attended cannot also be taken in a supplementary exam. Optional: a fee per re-registered course
--   (school.repeat_fee) and a cap on attempts (school.max_attempts).
begin;
alter table public.semester add column if not exists withdraw_until date;
alter table public.school add column if not exists backlog_redo boolean not null default false;
alter table public.school add column if not exists withdraw_core boolean not null default false;
alter table public.school add column if not exists repeat_fee numeric(10,2) check (repeat_fee is null or repeat_fee >= 0);
alter table public.school add column if not exists max_attempts smallint check (max_attempts is null or max_attempts between 1 and 20);
alter table public.course_registration add column if not exists is_repeat boolean not null default false;
alter table public.course_registration add column if not exists attend_section_id bigint references public.section(id) on delete set null;
alter table public.course_registration add column if not exists withdrawn_at timestamptz;
alter table public.course_registration add column if not exists invoice_id bigint references public.fee_invoice(id) on delete set null;
alter table public.course_registration drop constraint if exists course_registration_status_check;
alter table public.course_registration add constraint course_registration_status_check check (status in ('registered', 'approved', 'dropped', 'withdrawn'));
alter table public.course_result drop constraint if exists course_result_kind_check;
alter table public.course_result add constraint course_result_kind_check check (kind in ('regular', 'supplementary', 'improvement', 'repeat'));
create index if not exists idx_course_reg_attend on public.course_registration (attend_section_id) where is_repeat;

-- a course being re-attended now (registered again, no result yet)
create or replace function app.repeat_open(p_student bigint, p_course bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.course_registration q join public.programme_course qp on qp.id = q.programme_course_id
                 where q.student_id = p_student and qp.course_id = p_course and q.is_repeat and q.status in ('registered', 'approved')
                   and not exists (select 1 from public.course_result z where z.semester_id = q.semester_id and z.student_id = q.student_id and z.course_id = p_course));
$$;
revoke all on function app.repeat_open(bigint, bigint) from public, anon, authenticated;

drop function if exists public.compute_course_results(bigint, bigint);
create function public.compute_course_results(p_semester bigint, p_section bigint)
returns table (student_id bigint, student_name text, roll_no int, course_id bigint, course_code text, course_name text, credits numeric,
               cia numeric, cia_max numeric, ese numeric, ese_max numeric, percent numeric, grade text, point numeric, passed boolean, status text, is_repeat boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s public.semester; v_term smallint;
begin
  select * into s from public.semester where id = p_semester and school_id = v_school;
  if s.id is null or s.kind not in ('odd', 'even') then raise exception 'Choose an odd or even semester'; end if;
  if not exists (select 1 from public.section where id = p_section and school_id = v_school) then raise exception 'Unknown section'; end if;
  if not (coalesce(app.is_admin_scope(), false) or app.is_exams() or p_section in (select app.my_scope_sections()) or app.ct_of_section(p_section, s.academic_year_id) or app.teaches_section(p_section, s.academic_year_id)) then raise exception 'Not allowed'; end if;
  v_term := case when s.kind = 'odd' then 1 else 2 end;
  return query
  with regs as (
    select r.student_id sid, st.full_name, e.roll_no::int roll, pc.course_id, c.code, c.name cname, c.credits, p.eval_scheme_id sch, r.status = 'withdrawn' wd, r.is_repeat rep
    from public.course_registration r
    join public.programme_course pc on pc.id = r.programme_course_id
    join public.programme p on p.id = pc.programme_id
    join public.course c on c.id = pc.course_id
    join public.student st on st.id = r.student_id
    join public.student_enrollment e on e.student_id = r.student_id and e.academic_year_id = s.academic_year_id and e.section_id = p_section
    where r.semester_id = p_semester and r.status <> 'dropped'),
  comps as (select comp.*, g.sid, g.course_id from regs g join public.eval_component comp on comp.scheme_id = g.sch where not g.wd),
  -- the tests a student sat for the course: this section's, or any section where they have a mark
  tests as (
    select k.sid, k.course_id, k.id comp_id, a.id aid, a.max_marks
    from comps k
    join public.subject sb on sb.course_id = k.course_id and sb.school_id = v_school
    join public.assessment a on a.subject_id = sb.id and a.academic_year_id = s.academic_year_id and a.term = v_term and a.assessment_type_id = k.assessment_type_id
    where a.section_id = p_section or exists (select 1 from public.mark mm where mm.assessment_id = a.id and mm.student_id = k.sid)),
  comp_scores as (
    select k.sid, k.course_id, k.id comp_id, k.part, k.rule, k.best_n, k.weight,
      count(t.aid) n_tests,
      count(t.aid) filter (where m.id is null) n_missing,
      count(t.aid) filter (where m.is_exempt) n_exempt,
      count(t.aid) filter (where m.id is not null and not m.is_exempt) n_held,
      count(t.aid) filter (where m.is_absent and not m.is_exempt) n_absent,
      coalesce(sum(case when m.is_absent or m.marks_obtained is null then 0 else least(m.marks_obtained, t.max_marks) end) filter (where m.id is not null and not m.is_exempt), 0) obt,
      coalesce(sum(t.max_marks) filter (where m.id is not null and not m.is_exempt), 0) poss,
      array_agg(case when m.is_absent or m.marks_obtained is null then 0 else least(m.marks_obtained / nullif(t.max_marks, 0), 1) end)
        filter (where m.id is not null and not m.is_exempt) fr
    from comps k left join tests t on t.sid = k.sid and t.course_id = k.course_id and t.comp_id = k.id
    left join public.mark m on m.assessment_id = t.aid and m.student_id = k.sid
    group by k.sid, k.course_id, k.id, k.part, k.rule, k.best_n, k.weight),
  scored as (
    select cs.*,
      (cs.n_tests > 0 and cs.n_exempt = cs.n_tests) fully_exempt,
      case when cs.n_held = 0 then null
           when cs.rule = 'sum' then cs.obt / nullif(cs.poss, 0) * cs.weight
           when cs.rule = 'average' then (select avg(x) from unnest(cs.fr) x) * cs.weight
           else coalesce((select sum(x) from (select x from unnest(cs.fr) x order by x desc limit cs.best_n) b), 0) / least(cs.best_n, cs.n_held) * cs.weight end score
    from comp_scores cs),
  parts as (
    select sc.sid, sc.course_id,
      sum(sc.score) filter (where sc.part = 'cia' and not sc.fully_exempt) cia,
      sum(sc.weight) filter (where sc.part = 'cia' and not sc.fully_exempt) cia_max,
      sum(sc.score) filter (where sc.part = 'ese' and not sc.fully_exempt) ese,
      sum(sc.weight) filter (where sc.part = 'ese' and not sc.fully_exempt) ese_max,
      bool_or(not sc.fully_exempt and (sc.n_tests = 0 or sc.n_missing > 0)) incomplete,
      bool_or(sc.part = 'ese' and not sc.fully_exempt and sc.n_held > 0 and sc.n_absent = sc.n_held) ese_absent
    from scored sc group by sc.sid, sc.course_id)
  select g.sid, g.full_name, g.roll, g.course_id, g.code, g.cname, g.credits,
    round(pt.cia, 2), pt.cia_max, round(pt.ese, 2), pt.ese_max,
    r.pct,
    case when g.wd then 'W' when pt.ese_absent then 'Ab' when r.ok then coalesce(gr.grade, 'P') else 'F' end,
    case when r.ok and not g.wd then coalesce(gr.point, 0) else 0 end,
    case when g.wd then false else r.ok end,
    case when g.wd then 'withdrawn' when g.sch is null then 'no_scheme' when pt.sid is null or pt.incomplete then 'incomplete' when pt.ese_absent then 'absent' when r.ok then 'pass' else 'fail' end,
    g.rep
  from regs g
  left join parts pt on pt.sid = g.sid and pt.course_id = g.course_id
  left join public.eval_scheme es on es.id = g.sch
  left join lateral (
    select round((coalesce(pt.cia, 0) + coalesce(pt.ese, 0)) / nullif(coalesce(pt.cia_max, 0) + coalesce(pt.ese_max, 0), 0) * 100, 2) pct,
           round(coalesce(pt.ese, 0) / nullif(pt.ese_max, 0) * 100, 2) ese_pct) p0 on true
  left join lateral (
    select p0.pct, coalesce(not pt.ese_absent, true) and p0.pct is not null and p0.pct >= es.pass_percent
      and (es.ese_min_percent is null or pt.ese_max is null or coalesce(p0.ese_pct, 0) >= es.ese_min_percent) ok) r on true
  left join lateral (
    select eg.grade, eg.point from public.eval_grade eg where eg.scheme_id = g.sch and r.pct is not null and eg.min_percent <= r.pct order by eg.min_percent desc limit 1) gr on true
  order by g.roll nulls last, g.full_name, g.code;
end $$;
revoke all on function public.compute_course_results(bigint, bigint) from public, anon;
grant execute on function public.compute_course_results(bigint, bigint) to authenticated;


create or replace function public.publish_semester_results(p_semester bigint, p_section bigint, p_revise_reason text default null) returns int
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_sem public.semester; v_cr jsonb; v_ids bigint[]; v_redo bigint[]; v_by bigint := app.my_staff_id(); v_as text;
  v_revise boolean := coalesce(trim(p_revise_reason), '') <> ''; v_rep jsonb; v_rep_ids bigint[];
begin
  if not app.can_publish_results() then raise exception 'Results are published by the Controller of Examinations (or the registrar or office where there is none)'; end if;
  select * into v_sem from public.semester where id = p_semester and school_id = v_school;
  if v_sem.id is null then raise exception 'Unknown semester'; end if;
  -- internal marks signed off by the Head of Department, when the institution asks for it
  perform public.check_cia_signoff(p_semester, p_section);
  v_as := public.staff_titles(v_by);
  select coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb) into v_cr from public.compute_course_results(p_semester, p_section) c;

  -- who is published now: their own courses complete (withdrawn ones count as complete), and new or being revised
  with cr as (select * from jsonb_to_recordset(v_cr) as x(student_id bigint, status text, is_repeat boolean)),
  st as (select cr.student_id, bool_and(cr.status in ('pass', 'fail', 'absent', 'withdrawn')) filter (where not cr.is_repeat) complete,
                exists (select 1 from public.semester_result sr where sr.semester_id = p_semester and sr.student_id = cr.student_id)
                or exists (select 1 from public.course_result z where z.semester_id = p_semester and z.student_id = cr.student_id and z.attempt = 1) done
         from cr group by cr.student_id)
  select coalesce(array_agg(student_id) filter (where complete and (not done or v_revise)), '{}'),
         coalesce(array_agg(student_id) filter (where complete and done and v_revise), '{}')
    into v_ids, v_redo from st;

  -- courses being re-attended: published on their own once complete (they never hold up the semester's result)
  select coalesce(jsonb_agg(x), '[]'::jsonb) into v_rep from jsonb_array_elements(v_cr) x
   where (x ->> 'is_repeat')::boolean and x ->> 'status' in ('pass', 'fail', 'absent', 'withdrawn')
     and (v_revise or not exists (select 1 from public.course_result z where z.semester_id = p_semester and z.student_id = (x ->> 'student_id')::bigint
                                  and z.course_id = (x ->> 'course_id')::bigint and z.kind = 'repeat'));
  select coalesce(array_agg(distinct (x ->> 'student_id')::bigint), '{}') into v_rep_ids from jsonb_array_elements(v_rep) x;
  if cardinality(v_ids) = 0 and cardinality(v_rep_ids) = 0 then return 0; end if;

  -- revising: keep the old rows, then replace them
  if cardinality(v_redo) > 0 then
    insert into public.course_result_revision (school_id, revised_by, reason, old)
    select v_school, v_by, left(p_revise_reason, 200), to_jsonb(cr) from public.course_result cr
     where cr.semester_id = p_semester and cr.attempt = 1 and cr.student_id = any(v_redo);
    delete from public.course_result where semester_id = p_semester and attempt = 1 and student_id = any(v_redo);
  end if;

  insert into public.course_result (school_id, semester_id, student_id, course_id, attempt, credits, cia, cia_max, ese, ese_max, percent, grade, point, passed, counts)
  select v_school, p_semester, c.student_id, c.course_id, 1, c.credits, c.cia, c.cia_max, c.ese, c.ese_max, c.percent, c.grade, coalesce(c.point, 0), c.passed, c.status <> 'withdrawn'
  from jsonb_to_recordset(v_cr) as c(student_id bigint, course_id bigint, credits numeric, cia numeric, cia_max numeric, ese numeric, ese_max numeric,
                                     percent numeric, grade text, point numeric, passed boolean, status text, is_repeat boolean)
  where c.student_id = any(v_ids) and not c.is_repeat;

  if jsonb_array_length(v_rep) > 0 then
    insert into public.course_result_revision (school_id, revised_by, reason, old)
    select v_school, v_by, left(coalesce(p_revise_reason, ''), 200), to_jsonb(z) from public.course_result z
     join jsonb_to_recordset(v_rep) as t(student_id bigint, course_id bigint) on t.student_id = z.student_id and t.course_id = z.course_id
     where z.semester_id = p_semester and z.kind = 'repeat';
    delete from public.course_result z using jsonb_to_recordset(v_rep) as t(student_id bigint, course_id bigint)
     where z.semester_id = p_semester and z.kind = 'repeat' and z.student_id = t.student_id and z.course_id = t.course_id;
    insert into public.course_result (school_id, semester_id, student_id, course_id, attempt, credits, cia, cia_max, ese, ese_max, percent, grade, point, passed, kind, counts)
    select v_school, p_semester, c.student_id, c.course_id,
      (select coalesce(max(a.attempt), 0) + 1 from public.course_result a where a.student_id = c.student_id and a.course_id = c.course_id),
      c.credits, c.cia, c.cia_max, c.ese, c.ese_max, c.percent, c.grade, coalesce(c.point, 0), c.passed, 'repeat', c.status <> 'withdrawn'
    from jsonb_to_recordset(v_rep) as c(student_id bigint, course_id bigint, credits numeric, cia numeric, cia_max numeric, ese numeric, ese_max numeric,
                                        percent numeric, grade text, point numeric, passed boolean, status text);
  end if;

  if cardinality(v_ids) > 0 then
    -- grace marks within the scheme's limits
    perform public.apply_grace(p_semester, v_ids);

    -- the semester line per student: its own courses (not withdrawn ones; failed courses count in the GPA unless the scheme says otherwise)
    insert into public.semester_result (school_id, semester_id, student_id, semester_no, credits_registered, credits_earned, sgpa, cgpa, backlogs, published_by, published_as)
    select v_school, p_semester, cr.student_id,
      f.semester_no,
      sum(cr.credits), coalesce(sum(cr.credits) filter (where cr.passed), 0),
      round(sum(cr.credits * cr.point) filter (where cr.passed or coalesce(f.fail_counts, true)) / nullif(sum(cr.credits) filter (where cr.passed or coalesce(f.fail_counts, true)), 0), 2),
      null, count(*) filter (where not cr.passed), v_by, v_as
    from public.course_result cr
    left join lateral (
      select es.fail_counts_in_gpa fail_counts, (2 * c.year_no - case when v_sem.kind = 'odd' then 1 else 0 end)::smallint semester_no
      from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
      join public.programme p on p.id = c.programme_id left join public.eval_scheme es on es.id = p.eval_scheme_id
      where e.student_id = cr.student_id and e.academic_year_id = v_sem.academic_year_id order by (e.status = 'active') desc limit 1) f on true
    where cr.semester_id = p_semester and cr.attempt = 1 and cr.grade <> 'W' and cr.student_id = any(v_ids)
    group by cr.student_id, f.fail_counts, f.semester_no
    on conflict (semester_id, student_id) do update set credits_registered = excluded.credits_registered, credits_earned = excluded.credits_earned,
      sgpa = excluded.sgpa, backlogs = excluded.backlogs, semester_no = excluded.semester_no, published_by = excluded.published_by,
      published_as = excluded.published_as, published_at = now();

    -- revaluations already decided stay applied after a revision
    perform public.reapply_revaluations(p_semester, v_ids);
  end if;
  -- CGPA of every published semester of these students
  perform public.refresh_cgpa(array(select distinct x from unnest(v_ids || v_rep_ids) x));
  -- students (and families) are told, through the outbox
  insert into public.notification_outbox (school_id, event_key, ref_id, payload)
  values (v_school, 'results_published', p_semester, jsonb_build_object('students', to_jsonb(array(select distinct x from unnest(v_ids || v_rep_ids) x)), 'revised', v_revise));

  return cardinality(array(select distinct x from unnest(v_ids || v_rep_ids) x));
end $$;

create or replace function public.apply_grace(p_semester bigint, p_students bigint[]) returns void
language sql security definer set search_path = '' as $$
  update public.course_result cr set grace = g.need, passed = true, grade = g.pgrade, point = g.ppoint,
    percent = round((coalesce(cr.cia, 0) + coalesce(cr.ese, 0) + g.need) / nullif(coalesce(cr.cia_max, 0) + coalesce(cr.ese_max, 0), 0) * 100, 2)
  from (
    select x.id, x.need, x.pgrade, x.ppoint, x.grace_total, x.grace_course, x.used,
           sum(x.need) over (partition by x.student_id order by x.need, x.id) running
    from (
      select cr2.id, cr2.student_id, es.grace_per_course grace_course, es.grace_total,
        coalesce((select sum(u.grace) from public.course_result u where u.student_id = cr2.student_id and u.semester_id = p_semester and u.attempt = 1 and u.grace is not null), 0) used,
        round(greatest(es.pass_percent / 100.0 * (coalesce(cr2.cia_max, 0) + coalesce(cr2.ese_max, 0)) - (coalesce(cr2.cia, 0) + coalesce(cr2.ese, 0)),
                       case when es.ese_min_percent is not null then es.ese_min_percent / 100.0 * coalesce(cr2.ese_max, 0) - coalesce(cr2.ese, 0) else 0 end, 0), 2) need,
        (select eg.grade from public.eval_grade eg where eg.scheme_id = es.id and eg.min_percent <= es.pass_percent order by eg.min_percent desc limit 1) pgrade,
        (select eg.point from public.eval_grade eg where eg.scheme_id = es.id and eg.min_percent <= es.pass_percent order by eg.min_percent desc limit 1) ppoint
      from public.course_result cr2 join public.semester sm on sm.id = cr2.semester_id
      cross join lateral (select x.* from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class cl on cl.id = sec.class_id
                          join public.programme p on p.id = cl.programme_id join public.eval_scheme x on x.id = p.eval_scheme_id
                          where e.student_id = cr2.student_id and e.academic_year_id = sm.academic_year_id order by (e.status = 'active') desc limit 1) es
      where cr2.semester_id = p_semester and cr2.attempt = 1 and cr2.student_id = any(p_students) and not cr2.passed and cr2.grade not in ('Ab', 'W') and cr2.kind = 'regular'
        and coalesce(es.grace_per_course, 0) > 0) x) g
  where cr.id = g.id and g.need > 0 and g.need <= g.grace_course and g.used + g.running <= coalesce(g.grace_total, g.grace_course) and g.pgrade is not null;
$$;
revoke all on function public.apply_grace(bigint, bigint[]) from public, anon, authenticated;

create or replace function public.refresh_semester_line(p_student bigint, p_semester bigint) returns void
language sql security definer set search_path = '' as $$
  update public.semester_result sr set
    credits_registered = x.reg, credits_earned = x.earned, backlogs = x.bl,
    sgpa = round(x.pts / nullif(x.cr, 0), 2)
  from (select sum(cr.credits) reg, coalesce(sum(cr.credits) filter (where cr.passed), 0) earned, count(*) filter (where not cr.passed) bl,
               sum(cr.credits * cr.point) filter (where cr.passed or coalesce(f.fc, true)) pts, sum(cr.credits) filter (where cr.passed or coalesce(f.fc, true)) cr
        from public.course_result cr
        left join lateral (select es.fail_counts_in_gpa fc from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
                           join public.programme p on p.id = c.programme_id join public.eval_scheme es on es.id = p.eval_scheme_id
                           where e.student_id = p_student order by (e.status = 'active') desc limit 1) f on true
        where cr.student_id = p_student and cr.semester_id = p_semester and cr.attempt = 1 and cr.grade <> 'W') x
  where sr.student_id = p_student and sr.semester_id = p_semester;
$$;
revoke all on function public.refresh_semester_line(bigint, bigint) from public, anon, authenticated;

create or replace function public.request_revaluation(p_result bigint, p_kind text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); cr public.course_result; sc public.school; v_fee numeric; v_inv bigint; v_id bigint; v_year bigint;
begin
  select * into cr from public.course_result where id = p_result and school_id = v_school;
  if cr.id is null then raise exception 'Unknown result'; end if;
  if p_kind not in ('revaluation', 'retotalling', 'photocopy') then raise exception 'Choose revaluation, retotalling or a photocopy'; end if;
  if not (app.owns_student(cr.student_id) or app.is_exams()) then raise exception 'Not allowed'; end if;
  if cr.grade = 'Ab' then raise exception 'There is no answer script to revalue (absent)'; end if;
  if cr.grade = 'W' then raise exception 'The course was withdrawn: there is no result to revalue'; end if;
  if cr.attempt > 1 then raise exception 'Revaluation is for the first attempt; ask the exam cell about re-takes'; end if;
  if exists (select 1 from public.reval_request x where x.result_id = cr.id and x.kind = p_kind and x.status <> 'withdrawn') then
    raise exception 'A % has already been asked for this course', p_kind;
  end if;
  if public.result_hold(cr.student_id, cr.semester_id) is not null and not app.is_exams() then raise exception 'This result is held back'; end if;
  select * into sc from public.school where id = v_school;
  if not app.is_exams() and greatest((cr.published_at at time zone 'Asia/Kolkata')::date,
       coalesce((select max((x.decided_at at time zone 'Asia/Kolkata')::date) from public.reval_request x where x.result_id = cr.id and x.kind = 'photocopy' and x.status = 'supplied'), '-infinity'::date))
       + sc.reval_window_days < (now() at time zone 'Asia/Kolkata')::date then
    raise exception 'Requests closed % days after the results', sc.reval_window_days;
  end if;
  v_fee := case p_kind when 'revaluation' then sc.reval_fee when 'photocopy' then sc.photocopy_fee else sc.retotal_fee end;
  select id into v_year from public.academic_year where school_id = v_school and is_current;
  insert into public.reval_request (school_id, result_id, student_id, kind, old_ese, old_grade) values (v_school, cr.id, cr.student_id, p_kind, cr.ese, cr.grade)
  returning id into v_id;
  if coalesce(v_fee, 0) > 0 and v_year is not null then
    insert into public.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date, status)
    values (v_school, cr.student_id, public.section_in_semester(cr.student_id, (select id from public.semester where school_id = v_school and is_current)), v_year,
            left(initcap(p_kind) || ' fee: ' || (select code from public.course where id = cr.course_id) || ' #' || v_id, 80), v_fee, (now() at time zone 'Asia/Kolkata')::date + 7, 'due')
    returning id into v_inv;
    update public.reval_request set invoice_id = v_inv where id = v_id;
  end if;
  return v_id;
exception when unique_violation then raise exception 'This request is already waiting';
end $$;
revoke all on function public.request_revaluation(bigint, text) from public, anon;
grant execute on function public.request_revaluation(bigint, text) to authenticated;

create or replace function public.semester_backlogs(p_semester bigint)
returns table (student_id bigint, student_name text, admission_no text, course_id bigint, course_code text, course_name text, attempts int)
language sql stable security definer set search_path = '' as $$
  select l.student_id, st.full_name, st.admission_no, l.course_id, c.code, c.name, l.attempts
  from (select distinct on (cr.student_id, cr.course_id) cr.student_id, cr.course_id, cr.passed,
               count(*) over (partition by cr.student_id, cr.course_id)::int attempts
        from public.course_result cr where cr.semester_id = p_semester and cr.school_id = public.current_school_id() and cr.counts
        order by cr.student_id, cr.course_id, cr.attempt desc) l
  join public.student st on st.id = l.student_id join public.course c on c.id = l.course_id
  where not l.passed and (app.is_exams() or coalesce(app.is_admin_scope(), false))
    and not exists (select 1 from public.course_result z where z.student_id = l.student_id and z.course_id = l.course_id and z.counts and z.passed)
  order by st.full_name, c.code;
$$;

create or replace function public.register_backlogs(p_session bigint, p_student bigint default null, p_course bigint default null) returns int
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s public.exam_session; n int; v_self boolean; v_new bigint[];
begin
  select * into s from public.exam_session where id = p_session and school_id = v_school;
  if s.id is null or s.kind not in ('supplementary', 'improvement') or (s.for_semester_id is null and s.kind <> 'supplementary') then raise exception 'Choose a supplementary or improvement exam for a semester'; end if;
  if s.kind = 'improvement' and (p_student is null or p_course is null) then raise exception 'Improvement is applied for one course at a time'; end if;
  v_self := not app.is_exams();
  if v_self then
    if p_student is null or p_course is null or not app.owns_student(p_student) then raise exception 'Only the exam cell can register others'; end if;
    if not s.self_registration or (s.registration_closes is not null and s.registration_closes < (now() at time zone 'Asia/Kolkata')::date) then raise exception 'Applications for this exam are closed'; end if;
  end if;
  if p_student is not null and p_course is not null and app.repeat_open(p_student, p_course) then
    raise exception 'This course is being attended again this semester; its result comes with the semester''s results';
  end if;
  if s.for_semester_id is null and not exists (select 1 from app.session_courses(p_session)) then raise exception 'List the course papers of this exam first (Exam timetable, By course)'; end if;
  with ins as (
    insert into public.supp_registration (school_id, session_id, student_id, course_id, semester_id, attempt, cia, cia_max, ese_max)
    select v_school, p_session, l.student_id, l.course_id, l.semester_id,
      (select max(a.attempt) from public.course_result a where a.student_id = l.student_id and a.course_id = l.course_id) + 1, l.cia, l.cia_max, s.paper_max
    from (select distinct on (cr.student_id, cr.course_id) cr.student_id, cr.course_id, cr.semester_id, cr.attempt, cr.cia, cr.cia_max, cr.passed
          from public.course_result cr where (s.for_semester_id is null or cr.semester_id = s.for_semester_id) and cr.school_id = v_school
            and (p_student is null or cr.student_id = p_student) and (p_course is null or cr.course_id = p_course)
            and cr.counts
          order by cr.student_id, cr.course_id, cr.attempt desc, cr.published_at desc) l
    where ((s.kind = 'supplementary' and not l.passed)
        or (s.kind = 'improvement' and l.passed and l.attempt = 1 and not exists (select 1 from public.course_result ix where ix.student_id = l.student_id and ix.course_id = l.course_id and ix.kind = 'improvement')))
      and not exists (select 1 from public.supp_registration x where x.student_id = l.student_id and x.course_id = l.course_id and x.status = 'registered')
      and (s.kind = 'improvement' or not exists (select 1 from public.course_result z where z.student_id = l.student_id and z.course_id = l.course_id and z.counts and z.passed))
      and not app.repeat_open(l.student_id, l.course_id)
      -- for every semester: only the courses listed in this exam, for students still on the rolls
      and (s.for_semester_id is not null or (l.course_id in (select sc.course_id from app.session_courses(p_session) sc)
           and exists (select 1 from public.student_enrollment e where e.student_id = l.student_id and e.academic_year_id = s.academic_year_id and e.status = 'active')))
    on conflict (session_id, student_id, course_id) do nothing
    returning id)
  select coalesce(array_agg(id), '{}'), count(*) into v_new, n from ins;
  -- the fee: one invoice per student for the new registrations (a second statement, so the new rows can be linked)
  if coalesce(s.fee_per_course, 0) > 0 and n > 0 then
    with per as (select student_id, count(*) c, min(id) first_id from public.supp_registration where id = any(v_new) group by student_id),
    inv as (
      insert into public.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date, status)
      select v_school, per.student_id, public.section_in_semester(per.student_id, (select id from public.semester where school_id = v_school and is_current)),
             s.academic_year_id,
             left(case when s.kind = 'improvement' then 'Improvement exam fee: ' else 'Supplementary exam fee: ' end || s.name || ' (' || per.c || ' course' || case when per.c > 1 then 's' else '' end || ') #' || s.id || '-' || per.first_id, 80),
             s.fee_per_course * per.c, coalesce(s.registration_closes, (now() at time zone 'Asia/Kolkata')::date + 14), 'due'
      from per
      returning id, student_id)
    update public.supp_registration sr set invoice_id = inv.id from inv where sr.student_id = inv.student_id and sr.id = any(v_new);
  end if;
  return n;
end $$;
revoke all on function public.register_backlogs(bigint, bigint, bigint) from public, anon;
grant execute on function public.register_backlogs(bigint, bigint, bigint) to authenticated;

create or replace function public.session_open_backlogs(p_session bigint) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.exam_session s
  cross join lateral (select distinct on (cr.student_id, cr.course_id) cr.student_id, cr.course_id, cr.passed
                      from public.course_result cr where cr.school_id = s.school_id and cr.counts and (s.for_semester_id is null or cr.semester_id = s.for_semester_id)
                      order by cr.student_id, cr.course_id, cr.attempt desc, cr.published_at desc) l
  where s.id = p_session and s.school_id = public.current_school_id() and app.is_exams() and not l.passed
    and not exists (select 1 from public.supp_registration x where x.student_id = l.student_id and x.course_id = l.course_id and x.status = 'registered')
    and not exists (select 1 from public.course_result z where z.student_id = l.student_id and z.course_id = l.course_id and z.counts and z.passed)
    and not app.repeat_open(l.student_id, l.course_id)
    and (s.for_semester_id is not null or (l.course_id in (select sc.course_id from app.session_courses(s.id) sc)
         and exists (select 1 from public.student_enrollment e where e.student_id = l.student_id and e.academic_year_id = s.academic_year_id and e.status = 'active')));
$$;

create or replace function public.my_exam_offers(p_student bigint)
returns table (session_id bigint, session_name text, kind text, closes date, fee numeric, needs_registration boolean, registered boolean,
               course_id bigint, course_code text, course_name text, exam_date date, starts_at time, ends_at time, mine text)
language sql stable security definer set search_path = '' as $$
  with me as (select p_student sid where app.owns_student(p_student) or public.staff_sees_student(p_student)),
  open_s as (
    select s.* from public.exam_session s, me
    where s.school_id = public.current_school_id() and s.academic_year_id = (select y.id from public.academic_year y where y.school_id = s.school_id and y.is_current limit 1)
      and ((s.kind in ('supplementary', 'improvement') and s.self_registration) or (s.kind = 'regular' and s.needs_registration))
      and (s.registration_closes is null or s.registration_closes >= (now() at time zone 'Asia/Kolkata')::date
           or exists (select 1 from public.supp_registration x where x.session_id = s.id and x.student_id = p_student and x.status = 'registered')
           or exists (select 1 from public.exam_registration x where x.session_id = s.id and x.student_id = p_student))),
  latest as (
    select distinct on (cr.course_id) cr.course_id, cr.semester_id, cr.passed
    from public.course_result cr, me where cr.student_id = p_student and cr.counts order by cr.course_id, cr.attempt desc, cr.published_at desc),
  cls as (select sec.class_id from public.student_enrollment e join public.section sec on sec.id = e.section_id
          where e.student_id = p_student and e.status = 'active' and e.academic_year_id = (select y.id from public.academic_year y where y.school_id = public.current_school_id() and y.is_current limit 1))
  -- course papers of supplementary and improvement exams
  select s.id, s.name, s.kind, s.registration_closes, s.fee_per_course, false, false, c.id, c.code, c.name, p.exam_date, p.starts_at, p.ends_at,
    case when exists (select 1 from public.supp_registration x where x.session_id = s.id and x.student_id = p_student and x.course_id = c.id) then 'applied'
         when s.kind = 'supplementary' and app.repeat_open(p_student, c.id) then 'repeat'
         when s.kind = 'supplementary' and exists (select 1 from latest l where l.course_id = c.id and not l.passed and (s.for_semester_id is null or l.semester_id = s.for_semester_id)) then 'backlog'
         when s.kind = 'improvement' and exists (select 1 from latest l where l.course_id = c.id and l.passed and l.semester_id = s.for_semester_id) then 'improve' end
  from open_s s join public.exam_paper p on p.session_id = s.id and p.class_id is null join public.subject sb on sb.id = p.subject_id join public.course c on c.id = sb.course_id
  where s.kind in ('supplementary', 'improvement')
  union all
  -- the student's own papers of a regular exam that takes registrations
  select s.id, s.name, s.kind, s.registration_closes, s.exam_fee, true,
    exists (select 1 from public.exam_registration x where x.session_id = s.id and x.student_id = p_student),
    sb.course_id, coalesce(c.code, sb.code), coalesce(c.name, sb.name), p.exam_date, p.starts_at, p.ends_at, 'regular'
  from open_s s join public.exam_paper p on p.session_id = s.id and p.class_id in (select class_id from cls)
  join public.subject sb on sb.id = p.subject_id left join public.course c on c.id = sb.course_id
  where s.kind = 'regular'
  order by 1, 12, 13;
$$;

create or replace function app.short_items(p_semester bigint, p_students bigint[], p_condoned boolean default false)
returns table (student_id bigint, subject_id bigint, part text, pct numeric, needs numeric, label text)
language sql stable security definer set search_path = '' as $$
  with s as (
    select sm.id, sm.school_id, sm.starts_on, sc.attendance_minimum smin,
           coalesce(case when sc.attendance_lock_mode in ('cutoff', 'both') then sm.attendance_cutoff end, sm.ends_on) v_end
    from public.semester sm join public.school sc on sc.id = sm.school_id where sm.id = p_semester),
  rec as (
    select a.student_id, a.subject_id, coalesce(a.component, case when sb.components = '{practical}' then 'practical' else 'theory' end) part,
           a.status in ('present', 'late') here, sb.parts_count = 'separately' and cardinality(sb.components) > 1 sep
    from s cross join unnest(p_students) u(sid)
    join public.attendance_record a on a.student_id = u.sid and a.school_id = s.school_id and a.on_date between s.starts_on and s.v_end
    join public.subject sb on sb.id = a.subject_id
    where a.period is not null and a.subject_id is not null),
  agg as (
    select r.student_id, r.subject_id, case when grouping(r.part) = 0 then r.part end part, bool_or(r.sep) sep,
           100.0 * count(*) filter (where r.here) / count(*) raw
    from rec r group by grouping sets ((r.student_id, r.subject_id), (r.student_id, r.subject_id, r.part)))
  select x.student_id, x.subject_id, x.part, round(x.raw, 1), n.needs,
         sb.name || coalesce(' ' || x.part, '') || ' (' || round(x.raw, 1)::float8 || '%'
           || case when n.needs <> s.smin then ', needs ' || n.needs::float8 || '%' else '' end || ')'
  from agg x join public.subject sb on sb.id = x.subject_id cross join s
  cross join lateral (select coalesce(case when x.part is not null then (sb.part_minimum ->> x.part)::numeric end, sb.attendance_minimum, s.smin) needs) n
  where (x.part is null or x.sep) and x.raw < n.needs
    and (p_condoned or not exists (select 1 from public.attendance_condonation cd where cd.semester_id = s.id and cd.student_id = x.student_id and cd.subject_id = x.subject_id))
    and not exists (select 1 from public.course_registration rg join public.programme_course pc on pc.id = rg.programme_course_id
                    where rg.student_id = x.student_id and rg.semester_id = s.id and pc.course_id = sb.course_id and rg.status in ('dropped', 'withdrawn'));
$$;
revoke all on function app.short_items(bigint, bigint[], boolean) from public, anon, authenticated;

create or replace function public.mark_lecture(p_section bigint, p_subject bigint, p_date date, p_period smallint, p_absent bigint[],
                                    p_component text default null, p_batch text default null, p_reason text default null) returns int
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_year bigint; n int; v_lock text; v_old bigint[]; v_had boolean; v_parts text[]; v_comp text := p_component; v_roster bigint[]; v_new bigint[];
begin
  select academic_year_id into v_year from public.semester where school_id = v_school and is_current;
  if v_year is null then raise exception 'No current semester'; end if;
  if not exists (select 1 from public.section where id = p_section and school_id = v_school) then raise exception 'Unknown section or subject'; end if;
  select components into v_parts from public.subject where id = p_subject and school_id = v_school;
  if v_parts is null then raise exception 'Unknown section or subject'; end if;
  if v_comp is null and v_parts = '{practical}' then v_comp := 'practical'; end if;
  if v_comp is not null and not (v_comp = any(v_parts)) then raise exception 'This subject has no % part', v_comp; end if;
  if not (coalesce(app.is_office(), false) or app.ct_of_section(p_section, v_year)
          or exists (select 1 from public.teacher_allotment ta where ta.staff_id = app.my_staff_id() and ta.section_id = p_section and ta.subject_id = p_subject and ta.academic_year_id = v_year
                     and (ta.component is null or ta.component = coalesce(v_comp, 'theory')) and (ta.batch is null or ta.batch = p_batch))) then
    raise exception 'Only the teacher of this course (this part and batch) can mark it';
  end if;
  if p_date > (now() at time zone 'Asia/Kolkata')::date then raise exception 'A lecture cannot be marked for a future day'; end if;
  v_lock := public.lecture_lock_reason(p_section, p_subject, p_date);
  if v_lock is not null then raise exception '%', v_lock; end if;
  -- the roster being marked: the section (registered students for an elective), or one batch of it
  select coalesce(array_agg(e.student_id), '{}') into v_roster
  from public.student_enrollment e where e.section_id = p_section and e.academic_year_id = v_year and e.status = 'active'
    and (not public.subject_is_elective(p_subject)
         or exists (select 1 from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id join public.subject sb on sb.id = p_subject and sb.course_id = pc.course_id
                    join public.semester s on s.id = r.semester_id and s.is_current where r.student_id = e.student_id and r.status not in ('dropped', 'withdrawn')))
    and not exists (select 1 from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id join public.subject sb on sb.id = p_subject and sb.course_id = pc.course_id
                    join public.semester s on s.id = r.semester_id and s.is_current where r.student_id = e.student_id and r.status = 'withdrawn')
    and (p_batch is null or exists (select 1 from public.section_batch_member m where m.section_id = p_section and m.student_id = e.student_id and m.label = p_batch));
  if cardinality(v_roster) = 0 then raise exception 'No students to mark%', case when p_batch is not null then ' in batch ' || p_batch else '' end; end if;
  select coalesce(array_agg(x order by x), '{}') into v_new from unnest(coalesce(p_absent, '{}')) x where x = any(v_roster);
  select count(*) > 0, coalesce(array_agg(a.student_id order by a.student_id) filter (where a.status in ('absent', 'leave') or (a.status = 'present' and a.student_id = any(v_new) and app.on_duty(a.student_id, p_date))), '{}') into v_had, v_old
    from public.attendance_record a
   where a.student_id = any(v_roster) and a.section_id = p_section and a.subject_id = p_subject and a.on_date = p_date and a.period = p_period;
  if v_had and v_old is distinct from v_new then
    if nullif(trim(p_reason), '') is null then raise exception 'This lecture was already marked. Give a reason for the change'; end if;
    insert into public.attendance_change_log (school_id, section_id, subject_id, on_date, period, changed_by, old_absent, new_absent, component, reason)
    values (v_school, p_section, p_subject, p_date, p_period, app.my_staff_id(), v_old, v_new, v_comp, left(trim(p_reason), 300));
  end if;
  delete from public.attendance_record a
   where a.student_id = any(v_roster) and a.section_id = p_section and a.subject_id = p_subject and a.on_date = p_date and a.period = p_period;
  insert into public.attendance_record (student_id, section_id, academic_year_id, on_date, period, subject_id, status, marked_by, school_id, component)
  select r, p_section, v_year, p_date, p_period, p_subject,
         (case when r = any(v_new) and not app.on_duty(r, p_date) then (case when app.on_leave(r, p_date) then 'leave' else 'absent' end) else 'present' end)::public.attendance_status,
         app.my_staff_id(), v_school, v_comp
  from unnest(v_roster) r;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function app.test_is_for(p_test bigint, p_student bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.test_paper t join public.student_enrollment e on e.student_id = p_student and e.status = 'active' and e.academic_year_id = t.academic_year_id
                 where t.id = p_test and t.published and e.section_id = any(t.section_ids)
                   and (not public.subject_is_elective(t.subject_id) or exists (
                     select 1 from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id join public.subject sb on sb.id = t.subject_id and sb.course_id = pc.course_id
                     join public.semester s on s.id = r.semester_id and s.is_current where r.student_id = p_student and r.status not in ('dropped', 'withdrawn'))));
$$;

create or replace function public.check_cia_signoff(p_semester bigint, p_section bigint) returns void
language plpgsql stable security definer set search_path = '' as $$
declare v_missing text;
begin
  if not (select require_cia_signoff from public.school where id = public.current_school_id()) then return; end if;
  select string_agg(distinct sb.name, ', ') into v_missing
  from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id join public.semester s on s.id = r.semester_id
  join public.subject sb on sb.course_id = pc.course_id and sb.school_id = s.school_id
  join public.student_enrollment e on e.student_id = r.student_id and e.academic_year_id = s.academic_year_id and e.section_id = p_section and e.status = 'active'
  where r.semester_id = p_semester and r.status not in ('dropped', 'withdrawn') and not r.is_repeat
    and not exists (select 1 from public.cia_signoff cs where cs.semester_id = p_semester and cs.section_id = p_section and cs.subject_id = sb.id);
  if v_missing is not null then raise exception 'Internal marks are not signed off yet for: %', left(v_missing, 200); end if;
end $$;
revoke all on function public.check_cia_signoff(bigint, bigint) from public, anon, authenticated;

create or replace function public.cia_signoff_status(p_semester bigint)
returns table (section_id bigint, section_label text, subject_id bigint, subject_name text, signed boolean, signed_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select distinct sec.id, c.name || '-' || sec.name, sb.id, sb.name, cs.id is not null, cs.signed_at
  from public.course_registration r join public.semester s on s.id = r.semester_id
  join public.programme_course pc on pc.id = r.programme_course_id join public.subject sb on sb.course_id = pc.course_id and sb.school_id = s.school_id
  join public.student_enrollment e on e.student_id = r.student_id and e.academic_year_id = s.academic_year_id and e.status = 'active'
  join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
  left join public.cia_signoff cs on cs.semester_id = s.id and cs.section_id = sec.id and cs.subject_id = sb.id
  where r.semester_id = p_semester and s.school_id = public.current_school_id() and r.status not in ('dropped', 'withdrawn') and not r.is_repeat
    and (sec.id in (select app.my_scope_sections()) or app.is_exams() or coalesce(app.is_admin_scope(), false))
  order by 2, 4;
$$;

create or replace function public.course_roster(p_subject bigint)
returns table (student_id bigint, student_name text, roll_no int, section_id bigint, section_label text)
language sql stable security definer set search_path = '' as $$
  with s as (select * from public.semester where school_id = public.current_school_id() and is_current),
  mine as (select ta.section_id from s join public.teacher_allotment ta on ta.academic_year_id = s.academic_year_id
           where ta.subject_id = p_subject and (ta.staff_id = app.my_staff_id() or coalesce(app.is_office(), false)))
  select distinct st.id, st.full_name, e.roll_no::int, e.section_id, c.name || '-' || sec.name
  from s join public.course_registration r on r.semester_id = s.id and r.status not in ('dropped', 'withdrawn')
  join public.programme_course pc on pc.id = r.programme_course_id
  join public.subject sb on sb.id = p_subject and sb.course_id = pc.course_id
  join public.student st on st.id = r.student_id
  join public.student_enrollment e on e.student_id = st.id and e.academic_year_id = s.academic_year_id and e.status = 'active'
  join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
  where e.section_id in (select section_id from mine) or (r.is_repeat and r.attend_section_id in (select section_id from mine))
  order by 5, 3 nulls last, 2;
$$;
revoke all on function public.course_roster(bigint) from public, anon;
grant execute on function public.course_roster(bigint) to authenticated;

create or replace function public.my_elective_courses()
returns table (subject_id bigint, subject_name text, sections int)
language sql stable security definer set search_path = '' as $$
  select sb.id, sb.name, count(distinct ta.section_id)::int
  from public.semester s join public.teacher_allotment ta on ta.academic_year_id = s.academic_year_id
    and (ta.staff_id = app.my_staff_id() or coalesce(app.is_office(), false))
  join public.subject sb on sb.id = ta.subject_id
  where s.school_id = public.current_school_id() and s.is_current
    and (public.subject_is_elective(sb.id)
         or exists (select 1 from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id
                    where r.semester_id = s.id and r.is_repeat and r.status in ('registered', 'approved') and pc.course_id = sb.course_id and r.attend_section_id = ta.section_id))
  group by sb.id, sb.name;
$$;
revoke all on function public.my_elective_courses() from public, anon;
grant execute on function public.my_elective_courses() to authenticated;

create or replace function public.prepare_admit_cards(p_session bigint, p_section bigint, p_student bigint default null)
returns table (student_id bigint, student_name text, admission_no text, roll_no int, class_label text, photo_path text,
               withheld boolean, reason text, verify_token text, subject_ids bigint[])
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_s public.exam_session; v_first date; v_he boolean; v_sem public.semester; v_min numeric;
begin
  select * into v_s from public.exam_session where id = p_session and school_id = v_school;
  if v_s.id is null then raise exception 'Unknown exam'; end if;
  if not exists (select 1 from public.section where id = p_section and school_id = v_school) then raise exception 'Unknown section'; end if;
  if p_student is not null then
    if not (app.is_admin_scope() or app.is_exams() or app.owns_student(p_student)) then raise exception 'Not allowed'; end if;
    if not (app.is_admin_scope() or app.is_exams()) and v_s.published_at is null then raise exception 'This exam is not published yet'; end if;
  elsif not (app.is_admin_scope() or app.is_exams() or app.ct_of_section(p_section, v_s.academic_year_id)) then
    raise exception 'Only the office or the class teacher can print admit cards';
  end if;
  v_he := public.is_higher_ed(v_school);
  -- the exam's own semester (term 1 = odd, 2 = even of the exam's year); the current one if there is none
  select * into v_sem from public.semester where school_id = v_school and academic_year_id = v_s.academic_year_id
     and kind = case v_s.term when 1 then 'odd' when 2 then 'even' else kind end order by is_current desc, starts_on desc limit 1;
  if v_sem.id is null then select * into v_sem from public.semester where school_id = v_school and is_current; end if;
  select attendance_minimum into v_min from public.school where id = v_school;
  select min(p.exam_date) into v_first from public.exam_paper p join public.section sec on sec.class_id = p.class_id where p.session_id = p_session and sec.id = p_section;
  insert into public.exam_admit_card (school_id, session_id, student_id)
  select v_school, p_session, e.student_id from public.student_enrollment e
   where e.section_id = p_section and e.academic_year_id = v_s.academic_year_id and e.status = 'active' and (p_student is null or e.student_id = p_student)
     and (v_s.kind not in ('supplementary', 'improvement') or exists (select 1 from public.supp_registration sr where sr.session_id = p_session and sr.student_id = e.student_id))
  on conflict do nothing;
  return query
  with base as (
    select st.id sid, st.full_name, st.admission_no, e.roll_no::int roll, c.name || '-' || sec.name cls, st.photo_path, ac.verify_token tok,
      case when v_s.kind in ('supplementary', 'improvement') then (
             -- the supplementary fee must be paid (or extended) before the hall ticket, whatever its due date
             select coalesce(sum(i.amount - coalesce(i.paid_amount, 0)), 0) from public.fee_invoice i
             where i.id in (select sr.invoice_id from public.supp_registration sr where sr.session_id = p_session and sr.student_id = st.id)
               and i.status in ('due', 'part') and not public.fee_relaxed(st.id, current_date))
           when v_s.needs_registration and exists (select 1 from public.fee_invoice i join public.exam_registration er on er.invoice_id = i.id
                where er.session_id = p_session and er.student_id = st.id and i.status in ('due', 'part') and not public.fee_relaxed(st.id, current_date)) then (
             select coalesce(sum(i.amount - coalesce(i.paid_amount, 0)), 0) from public.fee_invoice i join public.exam_registration er on er.invoice_id = i.id
             where er.session_id = p_session and er.student_id = st.id and i.status in ('due', 'part'))
             + case when v_s.withhold_fee_dues and not public.fee_relaxed(st.id, coalesce(v_first, current_date)) then public.overdue_fees(st.id, coalesce(v_first, current_date)) else 0 end
           when v_s.withhold_fee_dues and not public.fee_relaxed(st.id, coalesce(v_first, current_date)) then public.overdue_fees(st.id, coalesce(v_first, current_date)) else 0 end bal,
      (v_s.kind <> 'regular' or not v_s.needs_registration or exists (select 1 from public.exam_registration er where er.session_id = p_session and er.student_id = st.id)) reg,
      case when v_s.kind in ('supplementary', 'improvement') then (
        select array_agg(distinct sb.id) from public.supp_registration sr join public.subject sb on sb.course_id = sr.course_id and sb.school_id = v_school
        where sr.session_id = p_session and sr.student_id = st.id)
           when v_he and v_sem.id is not null then (
        select array_agg(distinct sb.id) from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id
        join public.subject sb on sb.course_id = pc.course_id and sb.school_id = v_school
        where r.semester_id = v_sem.id and r.student_id = st.id and r.status not in ('dropped', 'withdrawn')) end subj,
      case when v_he and v_sem.id is not null and v_s.kind not in ('supplementary', 'improvement') then public.attendance_shortage(st.id, v_sem.id) end short
    from public.student_enrollment e
    join public.student st on st.id = e.student_id
    join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
    join public.exam_admit_card ac on ac.session_id = p_session and ac.student_id = st.id
    where e.section_id = p_section and e.academic_year_id = v_s.academic_year_id and e.status = 'active' and (p_student is null or e.student_id = p_student)
      and (v_s.kind not in ('supplementary', 'improvement') or exists (select 1 from public.supp_registration sr where sr.session_id = p_session and sr.student_id = st.id)))
  select b.sid, b.full_name, b.admission_no, b.roll, b.cls, b.photo_path,
    not b.reg or b.bal > 0 or b.short is not null,
    case when not b.reg then 'Not registered for this exam'
         when b.short is not null then 'Attendance short in ' || b.short
         when b.bal > 0 then (case when app.is_office() or app.owns_student(b.sid) then 'Fees overdue: Rs ' || to_char(b.bal, 'FM99,99,99,990.00') else 'Held back by the office' end) end,
    case when not b.reg or b.bal > 0 or b.short is not null then null else b.tok end,
    b.subj
  from base b
  order by b.roll nulls last, b.full_name;
end $$;

create or replace function public.slot_candidates(p_session bigint, p_date date, p_start time)
returns table (student_id bigint, sort_key text)
language sql stable security definer set search_path = '' as $$
  with s as (select * from public.exam_session where id = p_session and school_id = public.current_school_id()),
  papers as (select p.* from public.exam_paper p, s where p.session_id = s.id and p.exam_date = p_date and p.starts_at = p_start),
  cur as (select m.* from public.semester m, s where m.school_id = s.school_id and m.academic_year_id = s.academic_year_id
            and m.kind = case s.term when 1 then 'odd' when 2 then 'even' else m.kind end order by m.is_current desc limit 1)
  -- class papers: students of those classes (in colleges, only those registered for the course)
  select distinct e.student_id, c.name || '-' || sec.name || '-' || lpad(coalesce(e.roll_no, 0)::text, 4, '0')
  from papers p join s on true join public.section sec on sec.class_id = p.class_id join public.class c on c.id = sec.class_id
  join public.student_enrollment e on e.section_id = sec.id and e.academic_year_id = s.academic_year_id and e.status = 'active'
  where p.class_id is not null
    and (s.kind <> 'regular' or not s.needs_registration or exists (select 1 from public.exam_registration x where x.session_id = s.id and x.student_id = e.student_id))
    and (not public.is_higher_ed(s.school_id) or not exists (select 1 from cur)
         or exists (select 1 from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id join public.subject sb on sb.id = p.subject_id
                    where r.student_id = e.student_id and r.semester_id = (select id from cur) and pc.course_id = sb.course_id and r.status not in ('dropped', 'withdrawn')))
  union
  -- students attending the course again this semester sit its class paper
  select distinct r.student_id, c.name || '-' || sec.name || '-' || lpad(coalesce(e.roll_no, 0)::text, 4, '0')
  from papers p join s on true join public.subject sb on sb.id = p.subject_id
  join public.course_registration r on r.semester_id = (select id from cur) and r.is_repeat and r.status in ('registered', 'approved')
  join public.programme_course pc on pc.id = r.programme_course_id and pc.course_id = sb.course_id
  join public.student_enrollment e on e.student_id = r.student_id and e.academic_year_id = s.academic_year_id and e.status = 'active'
  join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
  where p.class_id is not null
    and (s.kind <> 'regular' or not s.needs_registration or exists (select 1 from public.exam_registration x where x.session_id = s.id and x.student_id = r.student_id))
  union
  -- course papers of supplementary and improvement exams: their registered candidates
  select distinct r.student_id, 'zz-' || st.admission_no
  from papers p join public.subject sb on sb.id = p.subject_id join public.supp_registration r on r.session_id = p.session_id and r.course_id = sb.course_id
  join public.student st on st.id = r.student_id
  where p.class_id is null;
$$;
revoke all on function public.slot_candidates(bigint, date, time) from public, anon, authenticated;


-- ---------- the institution's rules ----------
create or replace function public.course_change_rules() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('redo', sc.backlog_redo, 'withdraw_core', sc.withdraw_core, 'repeat_fee', sc.repeat_fee, 'max_attempts', sc.max_attempts,
    'semester_id', s.id, 'kind', s.kind, 'starts_on', s.starts_on, 'ends_on', s.ends_on, 'add_drop_until', s.add_drop_until, 'withdraw_until', s.withdraw_until)
  from public.school sc left join public.semester s on s.school_id = sc.id and s.is_current
  where sc.id = public.current_school_id() and app.my_staff_id() is not null;
$$;
revoke all on function public.course_change_rules() from public, anon;
grant execute on function public.course_change_rules() to authenticated;

create or replace function public.set_course_change_rules(p_redo boolean, p_withdraw_core boolean, p_repeat_fee numeric, p_max_attempts int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (app.is_exams() or coalesce(app.is_admin_scope(), false)) then raise exception 'Only the exam department or the office can change these rules'; end if;
  if p_repeat_fee is not null and (p_repeat_fee < 0 or p_repeat_fee > 1000000) then raise exception 'Check the fee'; end if;
  if p_max_attempts is not null and (p_max_attempts < 1 or p_max_attempts > 20) then raise exception 'Attempts allowed: 1 to 20'; end if;
  update public.school set backlog_redo = coalesce(p_redo, false), withdraw_core = coalesce(p_withdraw_core, false), repeat_fee = p_repeat_fee, max_attempts = p_max_attempts
   where id = public.current_school_id();
end $$;
revoke all on function public.set_course_change_rules(boolean, boolean, numeric, int) from public, anon;
grant execute on function public.set_course_change_rules(boolean, boolean, numeric, int) to authenticated;

create or replace function public.set_withdraw_until(p_semester bigint, p_date date) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.semester;
begin
  if not (app.is_exams() or coalesce(app.is_office(), false)) then raise exception 'Only the exam department or the office can set this'; end if;
  select * into s from public.semester where id = p_semester and school_id = public.current_school_id();
  if s.id is null then raise exception 'Unknown semester'; end if;
  if p_date is not null and (p_date < s.starts_on or p_date > s.ends_on) then raise exception 'The last day to withdraw must fall within the semester'; end if;
  if p_date is not null and s.add_drop_until is not null and p_date <= s.add_drop_until then raise exception 'The last day to withdraw must come after add and drop (%)', to_char(s.add_drop_until, 'DD/MM/YYYY'); end if;
  update public.semester set withdraw_until = p_date where id = s.id;
end $$;
revoke all on function public.set_withdraw_until(bigint, date) from public, anon;
grant execute on function public.set_withdraw_until(bigint, date) to authenticated;

-- ---------- withdrawing ----------
create or replace function public.withdraw_course(p_semester bigint, p_student bigint, p_pc bigint, p_reason text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); sc public.school; s public.semester; pc public.programme_course; v_r public.course_registration;
  v_office boolean := coalesce(app.is_office(), false) or app.is_exams(); v_today date := (now() at time zone 'Asia/Kolkata')::date; v_min numeric; v_left numeric;
begin
  if not (v_office or app.owns_student(p_student)) then raise exception 'Not allowed'; end if;
  select * into sc from public.school where id = v_school;
  select * into s from public.semester where id = p_semester and school_id = v_school;
  if s.id is null or not s.is_current then raise exception 'Withdrawing is for the current semester'; end if;
  if s.withdraw_until is null then raise exception 'Withdrawing from courses is not open this semester'; end if;
  if char_length(coalesce(trim(p_reason), '')) < 3 then raise exception 'Give the reason'; end if;
  perform pg_advisory_xact_lock(hashtextextended('course_student:' || p_semester || ':' || p_student, 0));
  select * into pc from public.programme_course where id = p_pc and school_id = v_school;
  select * into v_r from public.course_registration where semester_id = p_semester and student_id = p_student and programme_course_id = p_pc and status in ('registered', 'approved');
  if v_r.id is null or pc.id is null then raise exception 'Not registered for this course'; end if;
  if exists (select 1 from public.course_result where semester_id = p_semester and student_id = p_student and course_id = pc.course_id) then raise exception 'The result of this course is already published'; end if;
  if not v_office then
    if s.add_drop_until is not null and v_today <= s.add_drop_until then raise exception 'Add and drop is open until %: change your courses there instead', to_char(s.add_drop_until, 'DD/MM/YYYY'); end if;
    if v_today > s.withdraw_until then raise exception 'The last day to withdraw was %', to_char(s.withdraw_until, 'DD/MM/YYYY'); end if;
    if pc.elective_group is null and not v_r.is_repeat and not sc.withdraw_core then raise exception 'Core courses are withdrawn only through the office'; end if;
    select min_credits_per_semester into v_min from public.programme where id = pc.programme_id;
    if v_min is not null then
      select coalesce(sum(c.credits), 0) into v_left from public.course_registration r join public.programme_course x on x.id = r.programme_course_id join public.course c on c.id = x.course_id
       where r.semester_id = p_semester and r.student_id = p_student and r.status in ('registered', 'approved') and r.id <> v_r.id and not r.is_repeat;
      if v_left < v_min and not v_r.is_repeat then raise exception 'Withdrawing leaves % credits, below the programme''s minimum of %: ask the office', v_left, v_min; end if;
    end if;
  end if;
  update public.course_registration set status = 'withdrawn', withdrawn_at = now(), drop_reason = left(trim(p_reason), 200) where id = v_r.id;
  -- an unpaid re-registration fee is cancelled
  update public.fee_invoice set status = 'cancelled' where id = v_r.invoice_id and coalesce(paid_amount, 0) = 0 and status = 'due';
  return 'withdrawn';
end $$;
revoke all on function public.withdraw_course(bigint, bigint, bigint, text) from public, anon;
grant execute on function public.withdraw_course(bigint, bigint, bigint, text) to authenticated;

-- ---------- re-registering a failed (or withdrawn) course ----------
create or replace function app.repeat_section(p_programme bigint, p_semester_no int, p_course bigint, p_year bigint) returns bigint
language sql stable security definer set search_path = '' as $$
  select sec.id from public.section sec join public.class c on c.id = sec.class_id
  where c.programme_id = p_programme and c.year_no = (p_semester_no + 1) / 2 and sec.school_id = public.current_school_id()
  order by exists (select 1 from public.teacher_allotment ta join public.subject sb on sb.id = ta.subject_id
                   where ta.section_id = sec.id and sb.course_id = p_course and ta.academic_year_id = p_year) desc, sec.name, sec.id
  limit 1;
$$;
revoke all on function app.repeat_section(bigint, int, bigint, bigint) from public, anon, authenticated;

create or replace function public.register_repeat_course(p_semester bigint, p_student bigint, p_pc bigint, p_section bigint default null) returns text
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); sc public.school; s public.semester; pc public.programme_course; st record;
  v_office boolean := coalesce(app.is_office(), false) or app.is_exams(); v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_reg text; v_sec bigint; v_tries int; v_max numeric; v_credits numeric; v_new numeric; v_id bigint; v_inv bigint; v_code text;
begin
  if not (v_office or app.owns_student(p_student)) then raise exception 'Not allowed'; end if;
  select * into sc from public.school where id = v_school;
  if not sc.backlog_redo then raise exception 'This institution does not take re-registrations of failed courses: backlogs are cleared in supplementary exams'; end if;
  select * into s from public.semester where id = p_semester and school_id = v_school;
  if s.id is null or not s.is_current or s.kind not in ('odd', 'even') then raise exception 'Courses are taken again in the current odd or even semester'; end if;
  if not v_office and coalesce(s.add_drop_until, s.registration_closes) is not null and v_today > coalesce(s.add_drop_until, s.registration_closes) then
    raise exception 'Course choices closed on %', to_char(coalesce(s.add_drop_until, s.registration_closes), 'DD/MM/YYYY');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('course_student:' || p_semester || ':' || p_student, 0));
  select status into v_reg from public.semester_registration where semester_id = p_semester and student_id = p_student;
  if not v_office and v_reg is null and exists (select 1 from public.semester_registration where semester_id = p_semester) then
    raise exception 'You are not on this semester''s registration list yet: ask the office';
  end if;
  if not v_office and v_reg in ('open', 'held') then raise exception 'Register for the semester first'; end if;
  if not v_office and v_reg = 'approved' then raise exception 'Your registration is approved. Ask the office to add the course.'; end if;
  select * into st from public.student_semester(p_student, p_semester);
  select * into pc from public.programme_course where id = p_pc and school_id = v_school;
  if pc.id is null or st.programme_id is null or st.programme_id <> pc.programme_id then raise exception 'This course is not in the student''s programme'; end if;
  if pc.semester_no >= st.semester_no then raise exception 'Only courses of earlier semesters can be taken again'; end if;
  if pc.semester_no % 2 <> (case when s.kind = 'odd' then 1 else 0 end) then
    raise exception 'This course is taught in % semesters: take it again then', case when pc.semester_no % 2 = 1 then 'odd' else 'even' end;
  end if;
  if not exists (select 1 from public.course_result where student_id = p_student and course_id = pc.course_id) then raise exception 'There is no result in this course to clear'; end if;
  if exists (select 1 from public.course_result where student_id = p_student and course_id = pc.course_id and counts and passed) then raise exception 'This course is already passed'; end if;
  if exists (select 1 from public.supp_registration where student_id = p_student and course_id = pc.course_id and status = 'registered') then
    raise exception 'This course is registered for a supplementary exam: withdraw that first';
  end if;
  if sc.max_attempts is not null then
    select count(*) into v_tries from public.course_result where student_id = p_student and course_id = pc.course_id;
    if v_tries >= sc.max_attempts then raise exception 'The course has had % attempts, the most allowed', v_tries; end if;
  end if;
  if exists (select 1 from public.course_registration where semester_id = p_semester and student_id = p_student and programme_course_id = p_pc and status in ('registered', 'approved')) then
    return 'registered';
  end if;
  if exists (select 1 from public.course_registration where semester_id = p_semester and student_id = p_student and programme_course_id = p_pc and status = 'withdrawn') then
    raise exception 'This course was withdrawn this semester';
  end if;
  select max_credits_per_semester into v_max from public.programme where id = pc.programme_id;
  if v_max is not null and not v_office then
    select coalesce(sum(c.credits), 0) into v_credits from public.course_registration r join public.programme_course x on x.id = r.programme_course_id join public.course c on c.id = x.course_id
     where r.semester_id = p_semester and r.student_id = p_student and r.status in ('registered', 'approved');
    select credits into v_new from public.course where id = pc.course_id;
    if v_credits + v_new > v_max then raise exception 'This takes the semester over % credits: ask the office', v_max; end if;
  end if;
  -- the section whose lectures they attend
  if p_section is not null then
    if not v_office then raise exception 'The office chooses another section'; end if;
    if not exists (select 1 from public.section sec join public.class c on c.id = sec.class_id where sec.id = p_section and sec.school_id = v_school
                   and c.programme_id = pc.programme_id and c.year_no = (pc.semester_no + 1) / 2) then raise exception 'Choose a section of semester %', pc.semester_no; end if;
    v_sec := p_section;
  else
    v_sec := app.repeat_section(pc.programme_id, pc.semester_no, pc.course_id, s.academic_year_id);
  end if;
  if v_sec is null then raise exception 'There is no section of semester % to attend this course with', pc.semester_no; end if;
  insert into public.course_registration (school_id, semester_id, student_id, programme_course_id, status, is_repeat, attend_section_id)
  values (v_school, p_semester, p_student, p_pc, case when v_reg = 'approved' then 'approved' else 'registered' end, true, v_sec)
  on conflict (semester_id, student_id, programme_course_id) do update set status = excluded.status, is_repeat = true, attend_section_id = excluded.attend_section_id,
    withdrawn_at = null, drop_reason = null, invoice_id = null
    where public.course_registration.status = 'dropped'
  returning id into v_id;
  if coalesce(sc.repeat_fee, 0) > 0 and v_id is not null then
    select code into v_code from public.course where id = pc.course_id;
    insert into public.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date, status)
    values (v_school, p_student, public.section_in_semester(p_student, p_semester), s.academic_year_id, left('Re-registration fee: ' || v_code || ' #' || v_id, 80), sc.repeat_fee,
            coalesce(s.add_drop_until, v_today + 14), 'due')
    returning id into v_inv;
    update public.course_registration set invoice_id = v_inv where id = v_id;
  end if;
  return 'registered';
end $$;
revoke all on function public.register_repeat_course(bigint, bigint, bigint, bigint) from public, anon;
grant execute on function public.register_repeat_course(bigint, bigint, bigint, bigint) to authenticated;

create or replace function public.cancel_repeat_course(p_semester bigint, p_student bigint, p_pc bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_r public.course_registration; s public.semester; v_office boolean := coalesce(app.is_office(), false) or app.is_exams();
begin
  if not (v_office or app.owns_student(p_student)) then raise exception 'Not allowed'; end if;
  select * into s from public.semester where id = p_semester and school_id = public.current_school_id();
  select * into v_r from public.course_registration where semester_id = p_semester and student_id = p_student and programme_course_id = p_pc and is_repeat and status in ('registered', 'approved');
  if v_r.id is null then raise exception 'Not re-registered for this course'; end if;
  if not v_office then
    if v_r.status = 'approved' then raise exception 'This is approved. Ask the office to change it.'; end if;
    if coalesce(s.add_drop_until, s.registration_closes) is not null and (now() at time zone 'Asia/Kolkata')::date > coalesce(s.add_drop_until, s.registration_closes) then
      raise exception 'Add and drop closed on %', to_char(coalesce(s.add_drop_until, s.registration_closes), 'DD/MM/YYYY');
    end if;
  end if;
  if exists (select 1 from public.course_result z join public.programme_course x on x.id = v_r.programme_course_id where z.semester_id = p_semester and z.student_id = p_student and z.course_id = x.course_id) then
    raise exception 'The result of this course is already published';
  end if;
  update public.course_registration set status = 'dropped' where id = v_r.id;
  update public.fee_invoice set status = 'cancelled' where id = v_r.invoice_id and coalesce(paid_amount, 0) = 0 and status = 'due';
end $$;
revoke all on function public.cancel_repeat_course(bigint, bigint, bigint) from public, anon;
grant execute on function public.cancel_repeat_course(bigint, bigint, bigint) to authenticated;

-- ---------- a student's (or parent's) view: rules, this semester's courses, failed courses that can be taken again ----------
create or replace function public.course_changes(p_student bigint, p_semester bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); sc public.school; s public.semester; st record; v jsonb;
begin
  if not (app.owns_student(p_student) or public.staff_sees_student(p_student)) then return null; end if;
  select * into sc from public.school where id = v_school;
  select * into s from public.semester where id = p_semester and school_id = v_school;
  if s.id is null then return null; end if;
  select * into st from public.student_semester(p_student, p_semester);
  select jsonb_build_object(
    'redo', sc.backlog_redo, 'withdraw_core', sc.withdraw_core, 'repeat_fee', sc.repeat_fee, 'max_attempts', sc.max_attempts,
    'kind', s.kind, 'add_drop_until', s.add_drop_until, 'withdraw_until', s.withdraw_until, 'today', (now() at time zone 'Asia/Kolkata')::date,
    'semester_no', st.semester_no,
    'registered', coalesce((select jsonb_agg(jsonb_build_object('pc', pc.id, 'code', c.code, 'name', c.name, 'credits', c.credits, 'status', r.status, 'repeat', r.is_repeat,
                   'core', pc.elective_group is null, 'semester_no', pc.semester_no, 'reason', r.drop_reason,
                   'section', (select cl.name || '-' || sec.name from public.section sec join public.class cl on cl.id = sec.class_id where sec.id = r.attend_section_id)) order by r.is_repeat, c.code)
                 from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id join public.course c on c.id = pc.course_id
                 where r.semester_id = s.id and r.student_id = p_student and r.status <> 'dropped'), '[]'::jsonb),
    'options', coalesce((select jsonb_agg(jsonb_build_object('pc', pc.id, 'code', c.code, 'name', c.name, 'credits', c.credits, 'semester_no', pc.semester_no,
                   'grade', l.grade, 'attempts', l.attempts, 'this_half', pc.semester_no % 2 = case when s.kind = 'odd' then 1 else 0 end,
                   'in_supp', exists (select 1 from public.supp_registration x where x.student_id = p_student and x.course_id = c.id and x.status = 'registered')) order by pc.semester_no, c.code)
                 from (select distinct on (cr.course_id) cr.course_id, cr.grade, count(*) over (partition by cr.course_id)::int attempts
                       from public.course_result cr join public.semester cs on cs.id = cr.semester_id
                       where cr.student_id = p_student and cr.school_id = v_school
                       order by cr.course_id, cs.starts_on desc, cr.attempt desc) l
                 join public.course c on c.id = l.course_id
                 join public.programme_course pc on pc.programme_id = st.programme_id and pc.course_id = l.course_id and pc.semester_no < st.semester_no
                 where not exists (select 1 from public.course_result z where z.student_id = p_student and z.course_id = l.course_id and z.counts and z.passed)
                   and not exists (select 1 from public.course_registration q where q.semester_id = s.id and q.student_id = p_student and q.programme_course_id = pc.id and q.status <> 'dropped')), '[]'::jsonb))
  into v;
  return v;
end $$;
revoke all on function public.course_changes(bigint, bigint) from public, anon;
grant execute on function public.course_changes(bigint, bigint) to authenticated;

-- the office's list for the semester: withdrawals and courses taken again
create or replace function public.course_changes_list(p_semester bigint)
returns table (student_id bigint, student_name text, admission_no text, section_label text, course_code text, course_name text, kind text, status text, reason text, attend_section text, at timestamptz)
language sql stable security definer set search_path = '' as $$
  select st.id, st.full_name, st.admission_no,
    (select cl.name || '-' || sec.name from public.section sec join public.class cl on cl.id = sec.class_id where sec.id = public.section_in_semester(st.id, r.semester_id)),
    c.code, c.name, case when r.status = 'withdrawn' then 'withdrawn' else 'repeat' end, r.status, r.drop_reason,
    (select cl.name || '-' || sec.name from public.section sec join public.class cl on cl.id = sec.class_id where sec.id = r.attend_section_id),
    coalesce(r.withdrawn_at, r.created_at)
  from public.course_registration r join public.student st on st.id = r.student_id
  join public.programme_course pc on pc.id = r.programme_course_id join public.course c on c.id = pc.course_id
  where r.semester_id = p_semester and r.school_id = public.current_school_id() and (r.status = 'withdrawn' or (r.is_repeat and r.status <> 'dropped'))
    and (app.is_exams() or coalesce(app.is_admin_scope(), false) or public.section_in_semester(st.id, r.semester_id) in (select app.my_scope_sections()))
  order by 7, st.full_name, c.code
  limit 2000;
$$;
revoke all on function public.course_changes_list(bigint) from public, anon;
grant execute on function public.course_changes_list(bigint) to authenticated;

-- repeaters on the marks sheet of the section they attend
create or replace function public.section_repeaters(p_section bigint, p_subject bigint)
returns table (student_id bigint, student_name text, admission_no text, own_section text)
language sql stable security definer set search_path = '' as $$
  select st.id, st.full_name, st.admission_no,
    (select cl.name || '-' || sec.name from public.section sec join public.class cl on cl.id = sec.class_id where sec.id = public.section_in_semester(st.id, s.id))
  from public.semester s
  join public.course_registration r on r.semester_id = s.id and r.is_repeat and r.status in ('registered', 'approved') and r.attend_section_id = p_section
  join public.programme_course pc on pc.id = r.programme_course_id
  join public.subject sb on sb.id = p_subject and sb.course_id = pc.course_id
  join public.student st on st.id = r.student_id
  where s.school_id = public.current_school_id() and s.is_current
    and (coalesce(app.is_admin_scope(), false) or app.is_exams() or app.ct_of_section(p_section, s.academic_year_id)
         or exists (select 1 from public.teacher_allotment ta where ta.staff_id = app.my_staff_id() and ta.section_id = p_section and ta.subject_id = p_subject and ta.academic_year_id = s.academic_year_id))
  order by st.full_name;
$$;
revoke all on function public.section_repeaters(bigint, bigint) from public, anon;
grant execute on function public.section_repeaters(bigint, bigint) to authenticated;

commit;
notify pgrst, 'reload schema';

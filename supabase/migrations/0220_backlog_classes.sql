-- Backlog classes, and the review of 0217-0219.
--   1. Per course, how a backlog is cleared (course.backlog_mode; course-level so one rule holds for every programme
--      that offers it, and a shared course gets one backlog class):
--        'with_juniors' (default, as before): taken again, attending the lectures of a junior section;
--        'separate': taken again in a backlog class of its own: a batch with its own teachers, lectures at any date and
--                    time, its own internal marks; results publish like any course taken again;
--        'exam_only': no classes; cleared only in a supplementary exam (re-registering is refused).
--      Backlog class lectures are stored like other lectures (subject, student, date) in a slot of their own per hour
--      (period 50 + the hour), so attendance and shortage work as for any course.
--   2. Taking a course again with juniors warns when the junior lectures clash with the student's own timetable;
--      marking any lecture can ask for clashes first (lecture_clash).
--   3. Review fixes: tenant checks (cancelling a repeat, exam registration lists), a cancelled exam registration is
--      kept and a paid fee is used again, a repeat fee is not billed twice, the latest attempt is the highest attempt
--      everywhere, revising keeps repeat attempt numbers and only touches revised students, a past unpublished repeat
--      no longer blocks supplementary exams, repeaters' tests come from the section they attend (missing marks make
--      them incomplete) and that section's internal marks sign-off, seating follows the attended class and leaves out
--      unpaid candidates, the exam period lists only a college student's registered courses and their repeat papers,
--      grace marks for repeat results, a withdrawn course stays owed, attempt limits count real attempts (also in
--      supplementary exams), one open supplementary registration per course, passed-out students with arrears can sit
--      every-semester supplementary exams, and backlog papers are copied for every part.
begin;
alter table public.course add column if not exists backlog_mode text not null default 'with_juniors' check (backlog_mode in ('with_juniors', 'separate', 'exam_only'));
alter table public.exam_registration add column if not exists cancelled_at timestamptz;
alter table public.assessment add column if not exists backlog_batch_id bigint;

create table if not exists public.backlog_batch (
  id          bigint generated always as identity primary key,
  school_id   bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  semester_id bigint not null references public.semester(id) on delete cascade,
  course_id   bigint not null references public.course(id) on delete cascade,
  subject_id  bigint not null references public.subject(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 60),
  teacher_ids bigint[] not null default '{}',
  note        text check (note is null or char_length(note) <= 300),
  created_at  timestamptz not null default now(),
  unique (semester_id, course_id, name)
);
create table if not exists public.backlog_batch_member (
  school_id  bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  batch_id   bigint not null references public.backlog_batch(id) on delete cascade,
  student_id bigint not null references public.student(id) on delete cascade,
  primary key (batch_id, student_id)
);
create index if not exists idx_backlog_member_student on public.backlog_batch_member (student_id);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'assessment_backlog_batch_fk') then
    alter table public.assessment add constraint assessment_backlog_batch_fk foreign key (backlog_batch_id) references public.backlog_batch(id) on delete set null;
  end if;
end $$;
alter table public.backlog_batch enable row level security;
alter table public.backlog_batch_member enable row level security;
drop policy if exists tenant_isolation on public.backlog_batch;
create policy tenant_isolation on public.backlog_batch as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists tenant_isolation on public.backlog_batch_member;
create policy tenant_isolation on public.backlog_batch_member as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists bb_read on public.backlog_batch;
create policy bb_read on public.backlog_batch for select to authenticated using ((select app.my_staff_id()) is not null);
drop policy if exists bbm_read on public.backlog_batch_member;
create policy bbm_read on public.backlog_batch_member for select to authenticated using ((select app.my_staff_id()) is not null or app.owns_student(student_id));
revoke all on public.backlog_batch, public.backlog_batch_member from anon, authenticated;
grant select on public.backlog_batch, public.backlog_batch_member to authenticated;
grant all on public.backlog_batch, public.backlog_batch_member to service_role;

-- one open supplementary registration per student and course (two exams cannot take the same backlog)
create unique index if not exists uq_supp_open_course on public.supp_registration (student_id, course_id) where status = 'registered';

-- attempts that count towards a limit: sat attempts (not a withdrawal, not an improvement try)
create or replace function app.real_attempts(p_student bigint, p_course bigint) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.course_result where student_id = p_student and course_id = p_course and grade <> 'W' and kind <> 'improvement';
$$;
revoke all on function app.real_attempts(bigint, bigint) from public, anon, authenticated;

-- on the rolls this year, or passed out (alumni) with arrears to clear
create or replace function app.on_rolls_or_passed_out(p_student bigint, p_year bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.student_enrollment e where e.student_id = p_student and e.academic_year_id = p_year and e.status = 'active')
      or exists (select 1 from public.student st where st.id = p_student and st.status = 'alumni');
$$;
revoke all on function app.on_rolls_or_passed_out(bigint, bigint) from public, anon, authenticated;

create or replace function app.repeat_open(p_student bigint, p_course bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.course_registration q join public.programme_course qp on qp.id = q.programme_course_id
                 join public.semester qs on qs.id = q.semester_id and qs.is_current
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
    select r.student_id sid, st.full_name, e.roll_no::int roll, pc.course_id, c.code, c.name cname, c.credits, p.eval_scheme_id sch, r.status = 'withdrawn' wd, r.is_repeat rep, r.attend_section_id att,
      (select array_agg(bm.batch_id) from public.backlog_batch_member bm join public.backlog_batch bb on bb.id = bm.batch_id where bm.student_id = r.student_id and bb.semester_id = r.semester_id and bb.course_id = pc.course_id) bat
    from public.course_registration r
    join public.programme_course pc on pc.id = r.programme_course_id
    join public.programme p on p.id = pc.programme_id
    join public.course c on c.id = pc.course_id
    join public.student st on st.id = r.student_id
    join public.student_enrollment e on e.student_id = r.student_id and e.academic_year_id = s.academic_year_id and e.section_id = p_section
    where r.semester_id = p_semester and r.status <> 'dropped'),
  comps as (select comp.*, g.sid, g.course_id, g.rep, g.att, g.bat from regs g join public.eval_component comp on comp.scheme_id = g.sch where not g.wd),
  -- the tests a student sat for the course: this section's, or any section where they have a mark
  tests as (
    select k.sid, k.course_id, k.id comp_id, a.id aid, a.max_marks
    from comps k
    join public.subject sb on sb.course_id = k.course_id and sb.school_id = v_school
    join public.assessment a on a.subject_id = sb.id and a.academic_year_id = s.academic_year_id and a.term = v_term and a.assessment_type_id = k.assessment_type_id
    where (not k.rep and a.section_id = p_section)
       or (k.rep and k.att is not null and a.section_id = k.att and a.backlog_batch_id is null)
       or (k.rep and a.backlog_batch_id = any(coalesce(k.bat, '{}')) and a.section_id = p_section)
       or exists (select 1 from public.mark mm where mm.assessment_id = a.id and mm.student_id = k.sid)),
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

create or replace function public.apply_grace_repeat(p_semester bigint, p_students bigint[]) returns void
language sql security definer set search_path = '' as $$
  update public.course_result cr set grace = g.need, passed = true, grade = g.pgrade, point = g.ppoint,
    percent = round((coalesce(cr.cia, 0) + coalesce(cr.ese, 0) + g.need) / nullif(coalesce(cr.cia_max, 0) + coalesce(cr.ese_max, 0), 0) * 100, 2)
  from (
    select x.id, x.need, x.pgrade, x.ppoint, x.grace_total, x.grace_course, x.used,
           sum(x.need) over (partition by x.student_id order by x.need, x.id) running
    from (
      select cr2.id, cr2.student_id, es.grace_per_course grace_course, es.grace_total,
        coalesce((select sum(u.grace) from public.course_result u where u.student_id = cr2.student_id and u.semester_id = p_semester and u.grace is not null), 0) used,
        round(greatest(es.pass_percent / 100.0 * (coalesce(cr2.cia_max, 0) + coalesce(cr2.ese_max, 0)) - (coalesce(cr2.cia, 0) + coalesce(cr2.ese, 0)),
                       case when es.ese_min_percent is not null then es.ese_min_percent / 100.0 * coalesce(cr2.ese_max, 0) - coalesce(cr2.ese, 0) else 0 end, 0), 2) need,
        (select eg.grade from public.eval_grade eg where eg.scheme_id = es.id and eg.min_percent <= es.pass_percent order by eg.min_percent desc limit 1) pgrade,
        (select eg.point from public.eval_grade eg where eg.scheme_id = es.id and eg.min_percent <= es.pass_percent order by eg.min_percent desc limit 1) ppoint
      from public.course_result cr2 join public.semester sm on sm.id = cr2.semester_id
      cross join lateral (select x.* from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class cl on cl.id = sec.class_id
                          join public.programme p on p.id = cl.programme_id join public.eval_scheme x on x.id = p.eval_scheme_id
                          where e.student_id = cr2.student_id and e.academic_year_id = sm.academic_year_id order by (e.status = 'active') desc limit 1) es
      where cr2.semester_id = p_semester and cr2.kind = 'repeat' and cr2.grace is null and cr2.student_id = any(p_students) and not cr2.passed and cr2.grade not in ('Ab', 'W')
        and coalesce(es.grace_per_course, 0) > 0) x) g
  where cr.id = g.id and g.need > 0 and g.need <= g.grace_course and g.used + g.running <= coalesce(g.grace_total, g.grace_course) and g.pgrade is not null;
$$;
revoke all on function public.apply_grace_repeat(bigint, bigint[]) from public, anon, authenticated;

create or replace function public.publish_semester_results(p_semester bigint, p_section bigint, p_revise_reason text default null) returns int
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_sem public.semester; v_cr jsonb; v_ids bigint[]; v_redo bigint[]; v_by bigint := app.my_staff_id(); v_as text;
  v_revise boolean := coalesce(trim(p_revise_reason), '') <> ''; v_rep jsonb; v_rep_ids bigint[]; v_old_att jsonb;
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
     and (not exists (select 1 from public.course_result z where z.semester_id = p_semester and z.student_id = (x ->> 'student_id')::bigint
                      and z.course_id = (x ->> 'course_id')::bigint and z.kind = 'repeat')
          -- revising: only the repeat results of students whose results are being revised, or who have no other course here
          or (v_revise and ((x ->> 'student_id')::bigint = any(v_redo)
              or not exists (select 1 from jsonb_array_elements(v_cr) y where y ->> 'student_id' = x ->> 'student_id' and not (y ->> 'is_repeat')::boolean))));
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
    select coalesce(jsonb_object_agg(z.student_id || ':' || z.course_id, z.attempt), '{}'::jsonb) into v_old_att from public.course_result z
     join jsonb_to_recordset(v_rep) as t(student_id bigint, course_id bigint) on t.student_id = z.student_id and t.course_id = z.course_id
     where z.semester_id = p_semester and z.kind = 'repeat';
    delete from public.course_result z using jsonb_to_recordset(v_rep) as t(student_id bigint, course_id bigint)
     where z.semester_id = p_semester and z.kind = 'repeat' and z.student_id = t.student_id and z.course_id = t.course_id;
    insert into public.course_result (school_id, semester_id, student_id, course_id, attempt, credits, cia, cia_max, ese, ese_max, percent, grade, point, passed, kind, counts)
    select v_school, p_semester, c.student_id, c.course_id,
      coalesce((v_old_att ->> (c.student_id || ':' || c.course_id))::smallint, (select coalesce(max(a.attempt), 0) + 1 from public.course_result a where a.student_id = c.student_id and a.course_id = c.course_id)),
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
  -- grace marks for repeat results too
  if cardinality(v_rep_ids) > 0 then perform public.apply_grace_repeat(p_semester, v_rep_ids); end if;
  -- CGPA of every published semester of these students
  perform public.refresh_cgpa(array(select distinct x from unnest(v_ids || v_rep_ids) x));
  -- students (and families) are told, through the outbox
  insert into public.notification_outbox (school_id, event_key, ref_id, payload)
  values (v_school, 'results_published', p_semester, jsonb_build_object('students', to_jsonb(array(select distinct x from unnest(v_ids || v_rep_ids) x)), 'revised', v_revise));

  return cardinality(array(select distinct x from unnest(v_ids || v_rep_ids) x));
end $$;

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
  if v_missing is null then
    select string_agg(distinct sb.name || ' (' || cl.name || '-' || sec.name || ')', ', ') into v_missing
    from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id join public.semester s on s.id = r.semester_id
    join public.subject sb on sb.course_id = pc.course_id and sb.school_id = s.school_id
    join public.student_enrollment e on e.student_id = r.student_id and e.academic_year_id = s.academic_year_id and e.section_id = p_section and e.status = 'active'
    join public.section sec on sec.id = r.attend_section_id join public.class cl on cl.id = sec.class_id
    where r.semester_id = p_semester and r.status in ('registered', 'approved') and r.is_repeat and r.attend_section_id is not null
      and exists (select 1 from public.teacher_allotment ta where ta.section_id = r.attend_section_id and ta.subject_id = sb.id and ta.academic_year_id = s.academic_year_id)
      and not exists (select 1 from public.cia_signoff cs where cs.semester_id = p_semester and cs.section_id = r.attend_section_id and cs.subject_id = sb.id);
  end if;
  if v_missing is not null then raise exception 'Internal marks are not signed off yet for: %', left(v_missing, 200); end if;
end $$;
revoke all on function public.check_cia_signoff(bigint, bigint) from public, anon, authenticated;

create or replace function public.refresh_cgpa(p_students bigint[]) returns void
language sql security definer set search_path = '' as $$
  update public.semester_result sr set cgpa = x.cgpa
  from (
    select me.id, round(sum(l.credits * l.point) filter (where l.passed or fc.fail_counts) / nullif(sum(l.credits) filter (where l.passed or fc.fail_counts), 0), 2) cgpa
    from public.semester_result me join public.semester ms on ms.id = me.semester_id
    cross join lateral (
      select coalesce((select es.fail_counts_in_gpa from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
                        join public.programme p on p.id = c.programme_id join public.eval_scheme es on es.id = p.eval_scheme_id
                        where e.student_id = me.student_id order by (e.status = 'active') desc limit 1), true) fail_counts) fc
    cross join lateral (
      select distinct on (cr.course_id) cr.credits, cr.point, cr.passed
      from public.course_result cr join public.semester cs on cs.id = cr.semester_id
      where cr.student_id = me.student_id and cs.starts_on <= ms.starts_on and cr.counts
      order by cr.course_id, cr.attempt desc, cr.published_at desc) l
    where me.student_id = any(p_students)
    group by me.id) x
  where sr.id = x.id;
$$;
revoke all on function public.refresh_cgpa(bigint[]) from public, anon, authenticated;

create or replace function public.student_standing(p_student bigint)
returns table (cgpa numeric, credits_earned numeric, backlogs int)
language sql stable security definer set search_path = '' as $$
  select round(sum(l.credits * l.point) filter (where l.passed or fc.fail_counts) / nullif(sum(l.credits) filter (where l.passed or fc.fail_counts), 0), 2),
         coalesce(sum(l.credits) filter (where l.passed), 0), (count(*) filter (where not l.passed))::int
  from (select distinct on (cr.course_id) cr.credits, cr.point, cr.passed from public.course_result cr join public.semester cs on cs.id = cr.semester_id
        where cr.student_id = p_student and cr.school_id = public.current_school_id() and cr.counts order by cr.course_id, cr.attempt desc, cr.published_at desc) l
  cross join lateral (select coalesce((select es.fail_counts_in_gpa from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
                        join public.programme p on p.id = c.programme_id join public.eval_scheme es on es.id = p.eval_scheme_id
                        where e.student_id = p_student order by (e.status = 'active') desc limit 1), true) fail_counts) fc
  where app.owns_student(p_student) or public.staff_sees_student(p_student)
  having count(*) > 0;
$$;

create or replace function public.student_backlogs(p_student bigint)
returns table (semester_id bigint, semester_no smallint, course_id bigint, course_code text, course_name text, credits numeric, attempts int, last_grade text)
language sql stable security definer set search_path = '' as $$
  select l.semester_id, sr.semester_no, l.course_id, c.code, c.name, l.credits, l.attempts, l.grade
  from (select distinct on (cr.course_id) cr.semester_id, cr.course_id, cr.credits, cr.grade, cr.passed,
               count(*) over (partition by cr.course_id)::int attempts
        from public.course_result cr where cr.student_id = p_student and cr.school_id = public.current_school_id() and (cr.counts or cr.grade = 'W')
        order by cr.course_id, cr.attempt desc, cr.published_at desc) l
  join public.course c on c.id = l.course_id
  left join public.semester_result sr on sr.semester_id = l.semester_id and sr.student_id = p_student
  where not l.passed
    and not exists (select 1 from public.course_result z where z.student_id = p_student and z.course_id = l.course_id and z.counts and z.passed)
    and (public.staff_sees_student(p_student) or app.owns_student(p_student))
  order by sr.semester_no nulls last, c.code;
$$;

create or replace function public.semester_backlogs(p_semester bigint)
returns table (student_id bigint, student_name text, admission_no text, course_id bigint, course_code text, course_name text, attempts int)
language sql stable security definer set search_path = '' as $$
  select l.student_id, st.full_name, st.admission_no, l.course_id, c.code, c.name, l.attempts
  from (select distinct on (cr.student_id, cr.course_id) cr.student_id, cr.course_id, cr.passed,
               count(*) over (partition by cr.student_id, cr.course_id)::int attempts
        from public.course_result cr where cr.semester_id = p_semester and cr.school_id = public.current_school_id() and cr.counts
        order by cr.student_id, cr.course_id, cr.attempt desc, cr.published_at desc) l
  join public.student st on st.id = l.student_id join public.course c on c.id = l.course_id
  where not l.passed and (app.is_exams() or coalesce(app.is_admin_scope(), false))
    and not exists (select 1 from public.course_result z where z.student_id = l.student_id and z.course_id = l.course_id and z.counts and z.passed)
  order by st.full_name, c.code;
$$;

create or replace function public.register_backlogs(p_session bigint, p_student bigint default null, p_course bigint default null) returns int
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s public.exam_session; n int; v_self boolean; v_new bigint[]; v_max smallint;
begin
  select * into s from public.exam_session where id = p_session and school_id = v_school;
  if s.id is null or s.kind not in ('supplementary', 'improvement') or (s.for_semester_id is null and s.kind <> 'supplementary') then raise exception 'Choose a supplementary or improvement exam for a semester'; end if;
  if s.kind = 'improvement' and (p_student is null or p_course is null) then raise exception 'Improvement is applied for one course at a time'; end if;
  v_self := not app.is_exams();
  if v_self then
    if p_student is null or p_course is null or not app.owns_student(p_student) then raise exception 'Only the exam cell can register others'; end if;
    if not s.self_registration or (s.registration_closes is not null and s.registration_closes < (now() at time zone 'Asia/Kolkata')::date) then raise exception 'Applications for this exam are closed'; end if;
  end if;
  select max_attempts into v_max from public.school where id = v_school;
  if p_student is not null and p_course is not null then
    -- one at a time per student and course (with re-registering the course)
    perform pg_advisory_xact_lock(hashtextextended('course_attempt:' || p_student || ':' || p_course, 0));
    if v_max is not null and app.real_attempts(p_student, p_course) >= v_max then raise exception 'The course has had % attempts, the most allowed', app.real_attempts(p_student, p_course); end if;
  end if;
  if p_student is not null and p_course is not null and app.repeat_open(p_student, p_course) then
    raise exception 'This course is being attended again this semester; its result comes with the semester''s results';
  end if;
  if s.for_semester_id is null and not exists (select 1 from app.session_courses(p_session)) then raise exception 'List the course papers of this exam first (Exam timetable, By course)'; end if;
  with ins as (
    insert into public.supp_registration (school_id, session_id, student_id, course_id, semester_id, attempt, cia, cia_max, ese_max)
    select v_school, p_session, l.student_id, l.course_id,
      coalesce((select f.semester_id from public.course_result f where f.student_id = l.student_id and f.course_id = l.course_id order by f.attempt, f.published_at limit 1), l.semester_id),
      (select max(a.attempt) from public.course_result a where a.student_id = l.student_id and a.course_id = l.course_id) + 1, l.cia, l.cia_max, s.paper_max
    from (select distinct on (cr.student_id, cr.course_id) cr.student_id, cr.course_id, cr.semester_id, cr.attempt, cr.cia, cr.cia_max, cr.passed, cr.grade
          from public.course_result cr where cr.school_id = v_school
            and (p_student is null or cr.student_id = p_student) and (p_course is null or cr.course_id = p_course)
            and (cr.counts or cr.grade = 'W')
            and (s.for_semester_id is null or exists (select 1 from public.course_result f where f.student_id = cr.student_id and f.course_id = cr.course_id and f.semester_id = s.for_semester_id))
          order by cr.student_id, cr.course_id, cr.attempt desc, cr.published_at desc) l
    where ((s.kind = 'supplementary' and not l.passed
            -- a withdrawn course is cleared in an exam only where the course has no backlog classes
            and (l.grade <> 'W' or (select co.backlog_mode from public.course co where co.id = l.course_id) = 'exam_only'))
        or (s.kind = 'improvement' and l.passed and l.attempt = 1 and not exists (select 1 from public.course_result ix where ix.student_id = l.student_id and ix.course_id = l.course_id and ix.kind = 'improvement')))
      and not exists (select 1 from public.supp_registration x where x.student_id = l.student_id and x.course_id = l.course_id and x.status = 'registered')
      and (s.kind = 'improvement' or not exists (select 1 from public.course_result z where z.student_id = l.student_id and z.course_id = l.course_id and z.counts and z.passed))
      and not app.repeat_open(l.student_id, l.course_id)
      and (v_max is null or app.real_attempts(l.student_id, l.course_id) < v_max)
      -- for every semester: only the courses listed in this exam, for students still on the rolls
      and (s.for_semester_id is not null or (l.course_id in (select sc.course_id from app.session_courses(p_session) sc)
           and app.on_rolls_or_passed_out(l.student_id, s.academic_year_id)))
    on conflict do nothing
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
  cross join lateral (select distinct on (cr.student_id, cr.course_id) cr.student_id, cr.course_id, cr.passed, cr.grade
                      from public.course_result cr where cr.school_id = s.school_id and (cr.counts or cr.grade = 'W')
                        and (s.for_semester_id is null or exists (select 1 from public.course_result f where f.student_id = cr.student_id and f.course_id = cr.course_id and f.semester_id = s.for_semester_id))
                      order by cr.student_id, cr.course_id, cr.attempt desc, cr.published_at desc) l
  where s.id = p_session and s.school_id = public.current_school_id() and app.is_exams() and not l.passed
    and (l.grade <> 'W' or (select co.backlog_mode from public.course co where co.id = l.course_id) = 'exam_only')
    and not exists (select 1 from public.supp_registration x where x.student_id = l.student_id and x.course_id = l.course_id and x.status = 'registered')
    and not exists (select 1 from public.course_result z where z.student_id = l.student_id and z.course_id = l.course_id and z.counts and z.passed)
    and not app.repeat_open(l.student_id, l.course_id)
    and (s.for_semester_id is not null or (l.course_id in (select sc.course_id from app.session_courses(s.id) sc)
         and app.on_rolls_or_passed_out(l.student_id, s.academic_year_id)));
$$;

create or replace function public.copy_backlog_papers(p_supp bigint, p_regular bigint) returns int
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s public.exam_session; r public.exam_session; n int;
begin
  if not app.is_exams() then raise exception 'Only the exam cell can set papers'; end if;
  select * into s from public.exam_session where id = p_supp and school_id = v_school;
  select * into r from public.exam_session where id = p_regular and school_id = v_school;
  if s.id is null or s.kind <> 'supplementary' then raise exception 'Choose the supplementary exam'; end if;
  if r.id is null or r.kind <> 'regular' then raise exception 'Choose the regular exam to copy from'; end if;
  with failing as (
    select distinct l.course_id from (
      select distinct on (cr.student_id, cr.course_id) cr.student_id, cr.course_id, cr.passed
      from public.course_result cr where cr.school_id = v_school and cr.counts
        and (s.for_semester_id is null or exists (select 1 from public.course_result f where f.student_id = cr.student_id and f.course_id = cr.course_id and f.semester_id = s.for_semester_id))
      order by cr.student_id, cr.course_id, cr.attempt desc, cr.published_at desc) l
    where not l.passed and not app.repeat_open(l.student_id, l.course_id)
      and not exists (select 1 from public.course_result z where z.student_id = l.student_id and z.course_id = l.course_id and z.counts and z.passed)),
  src as (
    select distinct on (sb.course_id, coalesce(p.component, 'Theory')) p.subject_id, p.exam_date, p.starts_at, p.ends_at, p.max_marks, p.component
    from public.exam_paper p join public.subject sb on sb.id = p.subject_id
    where p.session_id = p_regular and p.class_id is not null and sb.course_id in (select course_id from failing)
      and not exists (select 1 from public.exam_paper x join public.subject xs on xs.id = x.subject_id where x.session_id = p_supp and xs.course_id = sb.course_id
                      and coalesce(x.component, 'Theory') = coalesce(p.component, 'Theory'))
    order by sb.course_id, coalesce(p.component, 'Theory'), p.exam_date, p.starts_at),
  ins as (
    insert into public.exam_paper (school_id, session_id, class_id, subject_id, exam_date, starts_at, ends_at, max_marks, component, note)
    select v_school, p_supp, null, src.subject_id, src.exam_date, src.starts_at, src.ends_at, s.paper_max, coalesce(src.component, 'Theory'), 'With ' || left(r.name, 60)
    from src
    returning 1)
  select count(*) into n from ins;
  return n;
end $$;

create or replace function app.exam_eligible(p_session bigint) returns table (student_id bigint, section_id bigint)
language sql stable security definer set search_path = '' as $$
  select e.student_id, e.section_id from public.exam_session s
  join public.student_enrollment e on e.academic_year_id = s.academic_year_id and e.status = 'active'
  join public.section sec on sec.id = e.section_id
  where s.id = p_session and s.school_id = public.current_school_id() and exists (select 1 from public.exam_paper p where p.session_id = s.id and p.class_id = sec.class_id);
$$;
revoke all on function app.exam_eligible(bigint) from public, anon, authenticated;

create or replace function public.register_for_exam(p_session bigint, p_student bigint default null) returns int
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s public.exam_session; n int; v_new bigint[]; v_exams boolean := app.is_exams();
begin
  select * into s from public.exam_session where id = p_session and school_id = v_school;
  if s.id is null or s.kind <> 'regular' or not s.needs_registration then raise exception 'This exam does not take registrations'; end if;
  if p_student is null and not v_exams then raise exception 'Only the exam cell can register everyone'; end if;
  if p_student is not null and not (v_exams or coalesce(app.is_office(), false) or app.owns_student(p_student)) then raise exception 'Not allowed'; end if;
  if not (v_exams or coalesce(app.is_office(), false)) and s.registration_closes is not null and s.registration_closes < (now() at time zone 'Asia/Kolkata')::date then
    raise exception 'Registration for this exam closed on %', to_char(s.registration_closes, 'DD/MM/YYYY');
  end if;
  if p_student is not null and not exists (select 1 from app.exam_eligible(p_session) x where x.student_id = p_student) then
    raise exception 'This exam has no papers for this student''s class';
  end if;
  with ins as (
    insert into public.exam_registration (school_id, session_id, student_id)
    select v_school, p_session, x.student_id from app.exam_eligible(p_session) x where p_student is null or x.student_id = p_student
    on conflict (session_id, student_id) do update set cancelled_at = null, registered_by = auth.uid(), created_at = now()
      where public.exam_registration.cancelled_at is not null
    returning id)
  select coalesce(array_agg(id), '{}'), count(*) into v_new, n from ins;
  if coalesce(s.exam_fee, 0) > 0 and n > 0 then
    with inv as (
      insert into public.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date, status)
      select v_school, er.student_id, (select x.section_id from app.exam_eligible(p_session) x where x.student_id = er.student_id limit 1), s.academic_year_id,
             left('Exam fee: ' || s.name || ' #' || s.id || '-' || er.id, 80), s.exam_fee,
             coalesce(s.registration_closes, (now() at time zone 'Asia/Kolkata')::date + 14), 'due'
      from public.exam_registration er where er.id = any(v_new)
        and (er.invoice_id is null or not exists (select 1 from public.fee_invoice fi where fi.id = er.invoice_id and fi.status <> 'cancelled'))
      returning id, student_id)
    update public.exam_registration er set invoice_id = inv.id from inv where er.session_id = p_session and er.student_id = inv.student_id and er.id = any(v_new);
  end if;
  return n;
end $$;
revoke all on function public.register_for_exam(bigint, bigint) from public, anon;
grant execute on function public.register_for_exam(bigint, bigint) to authenticated;

create or replace function public.cancel_exam_registration(p_session bigint, p_student bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare er public.exam_registration;
begin
  if not app.is_exams() then raise exception 'Only the exam cell can cancel a registration'; end if;
  select * into er from public.exam_registration where session_id = p_session and student_id = p_student and school_id = public.current_school_id() and cancelled_at is null;
  if er.id is null then return; end if;
  if exists (select 1 from public.exam_seat x where x.session_id = p_session and x.student_id = p_student and x.present is not null) then
    raise exception 'The student has sat a paper of this exam';
  end if;
  -- an unpaid fee is cancelled; a paid one stays with the registration and is used again if they register again
  update public.fee_invoice set status = 'cancelled' where id = er.invoice_id and coalesce(paid_amount, 0) = 0 and status = 'due';
  update public.exam_registration set cancelled_at = now() where id = er.id;
  delete from public.exam_seat where session_id = p_session and student_id = p_student;
end $$;
revoke all on function public.cancel_exam_registration(bigint, bigint) from public, anon;
grant execute on function public.cancel_exam_registration(bigint, bigint) to authenticated;

create or replace function public.exam_registration_summary(p_session bigint)
returns table (class_id bigint, class_name text, eligible int, registered int, fee_unpaid int)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name, count(*)::int, count(er.id)::int,
    count(*) filter (where i.id is not null and i.status in ('due', 'part'))::int
  from app.exam_eligible(p_session) x
  join public.section sec on sec.id = x.section_id join public.class c on c.id = sec.class_id
  left join public.exam_registration er on er.session_id = p_session and er.student_id = x.student_id and er.cancelled_at is null
  left join public.fee_invoice i on i.id = er.invoice_id
  where app.is_exams() or coalesce(app.is_admin_scope(), false)
  group by c.id, c.name, c.level
  order by c.level, c.name;
$$;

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
                where er.session_id = p_session and er.student_id = st.id and er.cancelled_at is null and i.status in ('due', 'part') and not public.fee_relaxed(st.id, current_date)) then (
             select coalesce(sum(i.amount - coalesce(i.paid_amount, 0)), 0) from public.fee_invoice i join public.exam_registration er on er.invoice_id = i.id
             where er.session_id = p_session and er.student_id = st.id and er.cancelled_at is null and i.status in ('due', 'part'))
             + case when v_s.withhold_fee_dues and not public.fee_relaxed(st.id, coalesce(v_first, current_date)) then public.overdue_fees(st.id, coalesce(v_first, current_date)) else 0 end
           when v_s.withhold_fee_dues and not public.fee_relaxed(st.id, coalesce(v_first, current_date)) then public.overdue_fees(st.id, coalesce(v_first, current_date)) else 0 end bal,
      (v_s.kind <> 'regular' or not v_s.needs_registration or exists (select 1 from public.exam_registration er where er.session_id = p_session and er.student_id = st.id and er.cancelled_at is null)) reg,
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
    and (s.kind <> 'regular' or not s.needs_registration or exists (select 1 from public.exam_registration x where x.session_id = s.id and x.student_id = e.student_id and x.cancelled_at is null
                and not exists (select 1 from public.fee_invoice i where i.id = x.invoice_id and i.status in ('due', 'part') and not public.fee_relaxed(x.student_id, current_date))))
    and (not public.is_higher_ed(s.school_id) or not exists (select 1 from cur)
         or exists (select 1 from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id join public.subject sb on sb.id = p.subject_id
                    where r.student_id = e.student_id and r.semester_id = (select id from cur) and pc.course_id = sb.course_id and r.status not in ('dropped', 'withdrawn')))
  union
  -- students attending the course again this semester sit its class paper
  select distinct r.student_id, c.name || '-' || sec.name || '-' || lpad(coalesce(e.roll_no, 0)::text, 4, '0')
  from papers p join s on true join public.subject sb on sb.id = p.subject_id
  join public.course_registration r on r.semester_id = (select id from cur) and r.is_repeat and r.status in ('registered', 'approved')
  join public.programme_course pc on pc.id = r.programme_course_id and pc.course_id = sb.course_id
  join public.class pcl on pcl.id = p.class_id and pcl.programme_id = pc.programme_id and pcl.year_no = (pc.semester_no + 1) / 2
  join public.student_enrollment e on e.student_id = r.student_id and e.academic_year_id = s.academic_year_id and e.status = 'active'
  join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
  where p.class_id is not null
    and (s.kind <> 'regular' or not s.needs_registration or exists (select 1 from public.exam_registration x where x.session_id = s.id and x.student_id = r.student_id and x.cancelled_at is null
                and not exists (select 1 from public.fee_invoice i where i.id = x.invoice_id and i.status in ('due', 'part') and not public.fee_relaxed(x.student_id, current_date))))
  union
  -- course papers of supplementary and improvement exams: their registered candidates
  select distinct r.student_id, 'zz-' || st.admission_no
  from papers p join public.subject sb on sb.id = p.subject_id join public.supp_registration r on r.session_id = p.session_id and r.course_id = sb.course_id
  join public.student st on st.id = r.student_id
  where p.class_id is null
    -- an unpaid supplementary fee: no seat
    and not exists (select 1 from public.fee_invoice i where i.id = r.invoice_id and i.status in ('due', 'part') and not public.fee_relaxed(r.student_id, current_date));
$$;
revoke all on function public.slot_candidates(bigint, date, time) from public, anon, authenticated;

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
           or exists (select 1 from public.exam_registration x where x.session_id = s.id and x.student_id = p_student and x.cancelled_at is null))),
  latest as (
    select distinct on (cr.course_id) cr.course_id, cr.semester_id, cr.passed
    from public.course_result cr, me where cr.student_id = p_student and (cr.counts or cr.grade = 'W') order by cr.course_id, cr.attempt desc, cr.published_at desc),
  cur as (select m.id from public.semester m where m.school_id = public.current_school_id() and m.is_current limit 1),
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
    exists (select 1 from public.exam_registration x where x.session_id = s.id and x.student_id = p_student and x.cancelled_at is null),
    sb.course_id, coalesce(c.code, sb.code), coalesce(c.name, sb.name), p.exam_date, p.starts_at, p.ends_at, 'regular'
  from open_s s join public.exam_paper p on p.session_id = s.id and p.class_id in (select class_id from cls)
  join public.subject sb on sb.id = p.subject_id left join public.course c on c.id = sb.course_id
  where s.kind = 'regular'
    and (not public.is_higher_ed(s.school_id) or sb.course_id is null or not exists (select 1 from cur)
         or exists (select 1 from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id
                    where r.student_id = p_student and r.semester_id = (select id from cur) and pc.course_id = sb.course_id and not r.is_repeat and r.status in ('registered', 'approved')))
  union all
  -- papers of courses being taken again: the course's class paper
  select s.id, s.name, s.kind, s.registration_closes, s.exam_fee, true,
    exists (select 1 from public.exam_registration x where x.session_id = s.id and x.student_id = p_student and x.cancelled_at is null),
    c.id, c.code, c.name, p.exam_date, p.starts_at, p.ends_at, 'repeat'
  from open_s s join public.exam_paper p on p.session_id = s.id and p.class_id is not null
  join public.subject sb on sb.id = p.subject_id join public.course c on c.id = sb.course_id
  join public.class pcl on pcl.id = p.class_id
  join public.course_registration r on r.student_id = p_student and r.semester_id = (select id from cur) and r.is_repeat and r.status in ('registered', 'approved')
  join public.programme_course pc on pc.id = r.programme_course_id and pc.course_id = c.id and pcl.programme_id = pc.programme_id and pcl.year_no = (pc.semester_no + 1) / 2
  where s.kind = 'regular'
  order by 1, 12, 13;
$$;

create or replace function public.register_repeat_course(p_semester bigint, p_student bigint, p_pc bigint, p_section bigint default null) returns text
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); sc public.school; s public.semester; pc public.programme_course; st record;
  v_office boolean := coalesce(app.is_office(), false) or app.is_exams(); v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_reg text; v_sec bigint; v_tries int; v_max numeric; v_credits numeric; v_new numeric; v_id bigint; v_inv bigint; v_code text; v_mode text; v_batch bigint; v_clash text;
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
  select backlog_mode into v_mode from public.course where id = pc.course_id;
  if v_mode = 'exam_only' then raise exception 'This course has no classes for backlogs: apply for its supplementary exam instead'; end if;
  perform pg_advisory_xact_lock(hashtextextended('course_attempt:' || p_student || ':' || pc.course_id, 0));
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
    v_tries := app.real_attempts(p_student, pc.course_id);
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
  -- the section whose lectures they attend (none for a course with its own backlog class)
  if v_mode = 'separate' then
    v_sec := null;
  elsif p_section is not null then
    if not v_office then raise exception 'The office chooses another section'; end if;
    if not exists (select 1 from public.section sec join public.class c on c.id = sec.class_id where sec.id = p_section and sec.school_id = v_school
                   and c.programme_id = pc.programme_id and c.year_no = (pc.semester_no + 1) / 2) then raise exception 'Choose a section of semester %', pc.semester_no; end if;
    v_sec := p_section;
  else
    v_sec := app.repeat_section(pc.programme_id, pc.semester_no, pc.course_id, s.academic_year_id);
  end if;
  if v_sec is null and v_mode <> 'separate' then raise exception 'There is no section of semester % to attend this course with', pc.semester_no; end if;
  insert into public.course_registration (school_id, semester_id, student_id, programme_course_id, status, is_repeat, attend_section_id)
  values (v_school, p_semester, p_student, p_pc, case when v_reg = 'approved' then 'approved' else 'registered' end, true, v_sec)
  on conflict (semester_id, student_id, programme_course_id) do update set status = excluded.status, is_repeat = true, attend_section_id = excluded.attend_section_id,
    withdrawn_at = null, drop_reason = null
    where public.course_registration.status = 'dropped'
  returning id into v_id;
  if coalesce(sc.repeat_fee, 0) > 0 and v_id is not null
     and not exists (select 1 from public.course_registration q join public.fee_invoice fi on fi.id = q.invoice_id where q.id = v_id and fi.status <> 'cancelled') then
    select code into v_code from public.course where id = pc.course_id;
    insert into public.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date, status)
    values (v_school, p_student, public.section_in_semester(p_student, p_semester), s.academic_year_id, left('Re-registration fee: ' || v_code || ' #' || v_id, 80), sc.repeat_fee,
            coalesce(s.add_drop_until, v_today + 14), 'due')
    returning id into v_inv;
    update public.course_registration set invoice_id = v_inv where id = v_id;
  end if;
  -- a backlog class: joined when there is just one for the course this semester
  if v_mode = 'separate' and v_id is not null then
    select min(b.id) into v_batch from public.backlog_batch b where b.semester_id = p_semester and b.course_id = pc.course_id and b.school_id = v_school
    having count(*) = 1;
    if v_batch is not null then
      insert into public.backlog_batch_member (school_id, batch_id, student_id) values (v_school, v_batch, p_student) on conflict do nothing;
    end if;
    return 'registered:separate';
  end if;
  -- with the juniors: warn when their lectures clash with the student's own timetable
  select string_agg(distinct initcap(to_char(date '2024-01-07' + j.day_of_week, 'Dy')) || ' period ' || j.period_no || coalesce(' (' || osb.name || ')', ''), ', ') into v_clash
  from public.timetable_slot j join public.subject jsb on jsb.id = j.subject_id and jsb.course_id = pc.course_id
  join public.timetable_slot o on o.section_id = public.section_in_semester(p_student, p_semester) and o.academic_year_id = j.academic_year_id
    and o.day_of_week = j.day_of_week and o.period_no = j.period_no and o.subject_id is not null
  left join public.subject osb on osb.id = o.subject_id
  where j.section_id = v_sec and j.academic_year_id = s.academic_year_id;
  if v_clash is not null then return 'registered:clash:' || left(v_clash, 300); end if;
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
  if s.id is null then raise exception 'Unknown semester'; end if;
  select * into v_r from public.course_registration where semester_id = s.id and school_id = s.school_id and student_id = p_student and programme_course_id = p_pc and is_repeat and status in ('registered', 'approved');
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
  delete from public.backlog_batch_member m using public.backlog_batch b, public.programme_course x
   where m.batch_id = b.id and b.semester_id = s.id and x.id = v_r.programme_course_id and b.course_id = x.course_id and m.student_id = p_student;
  update public.fee_invoice set status = 'cancelled' where id = v_r.invoice_id and coalesce(paid_amount, 0) = 0 and status = 'due';
end $$;
revoke all on function public.cancel_repeat_course(bigint, bigint, bigint) from public, anon;
grant execute on function public.cancel_repeat_course(bigint, bigint, bigint) to authenticated;


-- ---------- the backlog mode of a course ----------
create or replace function app.can_run_backlogs(p_course bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.is_office(), false) or app.is_exams() or coalesce(app.is_admin_scope(), false)
      or exists (select 1 from public.course c where c.id = p_course and c.school_id = public.current_school_id()
                 and c.department_id is not null and (c.department_id in (select app.my_headed_departments()) or c.department_id in (select app.my_dean_departments())));
$$;
revoke all on function app.can_run_backlogs(bigint) from public, anon, authenticated;

create or replace function public.set_course_backlog_mode(p_course bigint, p_mode text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_mode not in ('with_juniors', 'separate', 'exam_only') then raise exception 'Choose with juniors, a backlog class, or exam only'; end if;
  if not exists (select 1 from public.course where id = p_course and school_id = public.current_school_id()) then raise exception 'Unknown course'; end if;
  if not app.can_run_backlogs(p_course) then raise exception 'Only the exam department, the office or the course''s Head of Department can change this'; end if;
  update public.course set backlog_mode = p_mode where id = p_course;
end $$;
revoke all on function public.set_course_backlog_mode(bigint, text) from public, anon;
grant execute on function public.set_course_backlog_mode(bigint, text) to authenticated;

create or replace function public.course_backlog_modes()
returns table (course_id bigint, code text, name text, backlog_mode text, can_change boolean)
language sql stable security definer set search_path = '' as $$
  select c.id, c.code, c.name, c.backlog_mode, app.can_run_backlogs(c.id)
  from public.course c where c.school_id = public.current_school_id() and app.my_staff_id() is not null
  order by c.code limit 3000;
$$;
revoke all on function public.course_backlog_modes() from public, anon;
grant execute on function public.course_backlog_modes() to authenticated;

-- ---------- backlog classes ----------
create or replace function app.teaches_batch(p_batch bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.backlog_batch b where b.id = p_batch and b.school_id = public.current_school_id()
                 and (app.my_staff_id() = any(b.teacher_ids) or app.can_run_backlogs(b.course_id)));
$$;
revoke all on function app.teaches_batch(bigint) from public, anon, authenticated;

create or replace function public.save_backlog_batch(p_id bigint, p_semester bigint, p_course bigint, p_name text, p_teachers bigint[], p_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_sub bigint; v_id bigint; b public.backlog_batch;
begin
  if p_id is not null then
    select * into b from public.backlog_batch where id = p_id and school_id = v_school;
    if b.id is null then raise exception 'Unknown backlog class'; end if;
    p_semester := b.semester_id; p_course := b.course_id;
  end if;
  if not exists (select 1 from public.semester where id = p_semester and school_id = v_school) then raise exception 'Unknown semester'; end if;
  if not exists (select 1 from public.course where id = p_course and school_id = v_school) then raise exception 'Unknown course'; end if;
  if not app.can_run_backlogs(p_course) then raise exception 'Only the exam department, the office or the course''s Head of Department can run backlog classes'; end if;
  if char_length(coalesce(trim(p_name), '')) < 1 then raise exception 'Give the class a name'; end if;
  if exists (select 1 from unnest(coalesce(p_teachers, '{}')) t where not exists (select 1 from public.staff s where s.id = t and s.school_id = v_school)) then
    raise exception 'Choose teachers of this institution';
  end if;
  select id into v_sub from public.subject where course_id = p_course and school_id = v_school order by id limit 1;
  if v_sub is null then raise exception 'This course has no subject yet (Settings, Programmes)'; end if;
  if p_id is null then
    insert into public.backlog_batch (school_id, semester_id, course_id, subject_id, name, teacher_ids, note)
    values (v_school, p_semester, p_course, v_sub, left(trim(p_name), 60), coalesce(p_teachers, '{}'), nullif(left(trim(coalesce(p_note, '')), 300), ''))
    returning id into v_id;
  else
    update public.backlog_batch set name = left(trim(p_name), 60), teacher_ids = coalesce(p_teachers, '{}'), note = nullif(left(trim(coalesce(p_note, '')), 300), '')
     where id = p_id returning id into v_id;
  end if;
  return v_id;
exception when unique_violation then raise exception 'A backlog class with this name already exists for the course';
end $$;
revoke all on function public.save_backlog_batch(bigint, bigint, bigint, text, bigint[], text) from public, anon;
grant execute on function public.save_backlog_batch(bigint, bigint, bigint, text, bigint[], text) to authenticated;

-- the students of a backlog class: those taking the course again this semester (a student is in one class per course)
create or replace function public.set_backlog_batch_members(p_batch bigint, p_students bigint[]) returns int
language plpgsql security definer set search_path = '' as $$
declare b public.backlog_batch; n int;
begin
  select * into b from public.backlog_batch where id = p_batch and school_id = public.current_school_id();
  if b.id is null then raise exception 'Unknown backlog class'; end if;
  if not app.can_run_backlogs(b.course_id) then raise exception 'Only the exam department, the office or the course''s Head of Department can change the class'; end if;
  if exists (select 1 from unnest(coalesce(p_students, '{}')) x where not exists (
       select 1 from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id
       where r.semester_id = b.semester_id and r.student_id = x and pc.course_id = b.course_id and r.is_repeat and r.status in ('registered', 'approved'))) then
    raise exception 'Only students taking this course again this semester can be in its backlog class';
  end if;
  delete from public.backlog_batch_member where batch_id = b.id and not (student_id = any(coalesce(p_students, '{}')));
  delete from public.backlog_batch_member m using public.backlog_batch o
   where m.batch_id = o.id and o.id <> b.id and o.semester_id = b.semester_id and o.course_id = b.course_id and m.student_id = any(coalesce(p_students, '{}'));
  insert into public.backlog_batch_member (school_id, batch_id, student_id) select b.school_id, b.id, x from unnest(coalesce(p_students, '{}')) x on conflict do nothing;
  select count(*) into n from public.backlog_batch_member where batch_id = b.id;
  return n;
end $$;
revoke all on function public.set_backlog_batch_members(bigint, bigint[]) from public, anon;
grant execute on function public.set_backlog_batch_members(bigint, bigint[]) to authenticated;

create or replace function public.delete_backlog_batch(p_batch bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.backlog_batch;
begin
  select * into b from public.backlog_batch where id = p_batch and school_id = public.current_school_id();
  if b.id is null then return; end if;
  if not app.can_run_backlogs(b.course_id) then raise exception 'Not allowed'; end if;
  if exists (select 1 from public.backlog_batch_member where batch_id = b.id) then raise exception 'Move its students to another class first'; end if;
  delete from public.backlog_batch where id = b.id;
end $$;
revoke all on function public.delete_backlog_batch(bigint) from public, anon;
grant execute on function public.delete_backlog_batch(bigint) to authenticated;

-- the semester's backlog classes (office, exam department, HoD; a teacher sees their own), and who still needs one
create or replace function public.backlog_batches(p_semester bigint)
returns table (id bigint, course_id bigint, course_code text, course_name text, subject_id bigint, name text, teacher_ids bigint[], teachers text, note text,
               members int, lectures int, mine boolean, can_manage boolean)
language sql stable security definer set search_path = '' as $$
  select b.id, c.id, c.code, c.name, b.subject_id, b.name, b.teacher_ids,
    (select string_agg(s.full_name, ', ' order by s.full_name) from public.staff s where s.id = any(b.teacher_ids)), b.note,
    (select count(*)::int from public.backlog_batch_member m where m.batch_id = b.id),
    (select count(distinct (a.on_date, a.period))::int from public.attendance_record a join public.backlog_batch_member m on m.student_id = a.student_id and m.batch_id = b.id
      where a.subject_id = b.subject_id and a.period >= 50 and a.school_id = b.school_id),
    app.my_staff_id() = any(b.teacher_ids), app.can_run_backlogs(b.course_id)
  from public.backlog_batch b join public.course c on c.id = b.course_id
  where b.semester_id = p_semester and b.school_id = public.current_school_id() and (app.my_staff_id() = any(b.teacher_ids) or app.can_run_backlogs(b.course_id))
  order by c.code, b.name;
$$;
revoke all on function public.backlog_batches(bigint) from public, anon;
grant execute on function public.backlog_batches(bigint) to authenticated;

create or replace function public.backlog_waiting(p_semester bigint)
returns table (student_id bigint, student_name text, admission_no text, section_label text, course_id bigint, course_code text, course_name text, batch_id bigint)
language sql stable security definer set search_path = '' as $$
  select st.id, st.full_name, st.admission_no,
    (select cl.name || '-' || sec.name from public.section sec join public.class cl on cl.id = sec.class_id where sec.id = public.section_in_semester(st.id, r.semester_id)),
    c.id, c.code, c.name,
    (select m.batch_id from public.backlog_batch_member m join public.backlog_batch b on b.id = m.batch_id where m.student_id = st.id and b.semester_id = r.semester_id and b.course_id = c.id limit 1)
  from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id join public.course c on c.id = pc.course_id
  join public.student st on st.id = r.student_id
  where r.semester_id = p_semester and r.school_id = public.current_school_id() and r.is_repeat and r.status in ('registered', 'approved')
    and c.backlog_mode = 'separate' and app.can_run_backlogs(c.id)
  order by c.code, st.full_name
  limit 3000;
$$;
revoke all on function public.backlog_waiting(bigint) from public, anon;
grant execute on function public.backlog_waiting(bigint) to authenticated;

-- a backlog class's students with their attendance in it
create or replace function public.backlog_batch_roster(p_batch bigint)
returns table (student_id bigint, student_name text, admission_no text, section_label text, held int, attended int, percent numeric)
language sql stable security definer set search_path = '' as $$
  select st.id, st.full_name, st.admission_no,
    (select cl.name || '-' || sec.name from public.section sec join public.class cl on cl.id = sec.class_id where sec.id = public.section_in_semester(st.id, b.semester_id)),
    count(a.id)::int, count(a.id) filter (where a.status in ('present', 'late'))::int,
    round(100.0 * count(a.id) filter (where a.status in ('present', 'late')) / nullif(count(a.id), 0), 1)
  from public.backlog_batch b join public.backlog_batch_member m on m.batch_id = b.id join public.student st on st.id = m.student_id
  left join public.attendance_record a on a.student_id = st.id and a.subject_id = b.subject_id and a.period >= 50 and a.school_id = b.school_id
  where b.id = p_batch and app.teaches_batch(p_batch)
  group by st.id, st.full_name, st.admission_no, b.semester_id
  order by st.full_name;
$$;
revoke all on function public.backlog_batch_roster(bigint) from public, anon;
grant execute on function public.backlog_batch_roster(bigint) to authenticated;

-- a lecture of a backlog class: any day (not in the future) and any time; one slot per hour
create or replace function public.mark_backlog_lecture(p_batch bigint, p_date date, p_start time, p_absent bigint[], p_reason text default null) returns int
language plpgsql security definer set search_path = '' as $$
declare b public.backlog_batch; s public.semester; v_period smallint; v_roster bigint[]; v_new bigint[]; v_old bigint[]; v_had boolean; v_busy text; v_lock text; n int; v_sec bigint;
begin
  select * into b from public.backlog_batch where id = p_batch and school_id = public.current_school_id();
  if b.id is null then raise exception 'Unknown backlog class'; end if;
  if not app.teaches_batch(p_batch) then raise exception 'Only the teachers of this backlog class can mark it'; end if;
  select * into s from public.semester where id = b.semester_id;
  if p_date is null or p_start is null then raise exception 'Give the date and the time'; end if;
  if p_date > (now() at time zone 'Asia/Kolkata')::date then raise exception 'A lecture cannot be marked for a future day'; end if;
  if p_date < s.starts_on or p_date > s.ends_on then raise exception 'The date is outside the semester'; end if;
  v_lock := public.lecture_lock_reason(null, b.subject_id, p_date);
  if v_lock is not null then raise exception '%', v_lock; end if;
  v_period := (50 + extract(hour from p_start))::smallint;
  select coalesce(array_agg(m.student_id order by m.student_id), '{}') into v_roster from public.backlog_batch_member m
   where m.batch_id = b.id and exists (select 1 from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id
     where r.semester_id = b.semester_id and r.student_id = m.student_id and pc.course_id = b.course_id and r.is_repeat and r.status in ('registered', 'approved'))
     and public.section_in_semester(m.student_id, b.semester_id) is not null;
  if cardinality(v_roster) = 0 then raise exception 'No students to mark in this backlog class'; end if;
  select string_agg(distinct st.full_name, ', ') into v_busy from public.attendance_record a join public.student st on st.id = a.student_id
   where a.student_id = any(v_roster) and a.on_date = p_date and a.period = v_period and a.subject_id is distinct from b.subject_id;
  if v_busy is not null then raise exception 'At that hour these students already have another backlog class marked: %', left(v_busy, 200); end if;
  select coalesce(array_agg(x order by x), '{}') into v_new from unnest(coalesce(p_absent, '{}')) x where x = any(v_roster);
  select count(*) > 0, coalesce(array_agg(a.student_id order by a.student_id) filter (where a.status in ('absent', 'leave')), '{}') into v_had, v_old
    from public.attendance_record a where a.student_id = any(v_roster) and a.subject_id = b.subject_id and a.on_date = p_date and a.period = v_period;
  if v_had and v_old is distinct from v_new then
    if nullif(trim(p_reason), '') is null then raise exception 'This lecture was already marked. Give a reason for the change'; end if;
    v_sec := public.section_in_semester(v_roster[1], b.semester_id);
    insert into public.attendance_change_log (school_id, section_id, subject_id, on_date, period, changed_by, old_absent, new_absent, component, reason)
    values (b.school_id, v_sec, b.subject_id, p_date, v_period, app.my_staff_id(), v_old, v_new, null, left(trim(p_reason), 300));
  end if;
  delete from public.attendance_record a where a.student_id = any(v_roster) and a.subject_id = b.subject_id and a.on_date = p_date and a.period = v_period;
  insert into public.attendance_record (student_id, section_id, academic_year_id, on_date, period, subject_id, status, marked_by, school_id)
  select r, public.section_in_semester(r, b.semester_id), s.academic_year_id, p_date, v_period, b.subject_id,
         (case when r = any(v_new) and not app.on_duty(r, p_date) then (case when app.on_leave(r, p_date) then 'leave' else 'absent' end) else 'present' end)::public.attendance_status,
         app.my_staff_id(), b.school_id
  from unnest(v_roster) r;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.mark_backlog_lecture(bigint, date, time, bigint[], text) from public, anon;
grant execute on function public.mark_backlog_lecture(bigint, date, time, bigint[], text) to authenticated;

create or replace function public.backlog_lectures(p_batch bigint)
returns table (on_date date, hour int, present int, absent int, absent_ids bigint[])
language sql stable security definer set search_path = '' as $$
  select a.on_date, (a.period - 50)::int, count(*) filter (where a.status in ('present', 'late'))::int, count(*) filter (where a.status not in ('present', 'late'))::int,
    coalesce(array_agg(a.student_id) filter (where a.status in ('absent', 'leave')), '{}')
  from public.backlog_batch b join public.backlog_batch_member m on m.batch_id = b.id
  join public.attendance_record a on a.student_id = m.student_id and a.subject_id = b.subject_id and a.period >= 50 and a.school_id = b.school_id
  where b.id = p_batch and app.teaches_batch(p_batch)
  group by a.on_date, a.period
  order by a.on_date desc, a.period desc
  limit 200;
$$;
revoke all on function public.backlog_lectures(bigint) from public, anon;
grant execute on function public.backlog_lectures(bigint) to authenticated;

-- internal marks of a backlog class: one test, kept per student's own section (so it counts only for them)
create or replace function public.save_backlog_marks(p_batch bigint, p_name text, p_type bigint, p_max numeric, p_date date,
                                                     p_students bigint[], p_marks numeric[], p_absent boolean[]) returns int
language plpgsql security definer set search_path = '' as $$
declare b public.backlog_batch; s public.semester; n int; v_sec record; v_aid bigint;
begin
  select * into b from public.backlog_batch where id = p_batch and school_id = public.current_school_id();
  if b.id is null then raise exception 'Unknown backlog class'; end if;
  if not app.teaches_batch(p_batch) then raise exception 'Only the teachers of this backlog class can enter its marks'; end if;
  select * into s from public.semester where id = b.semester_id;
  if char_length(coalesce(trim(p_name), '')) < 2 then raise exception 'Name the test'; end if;
  if p_max is null or p_max <= 0 or p_max > 1000 then raise exception 'Give the maximum marks'; end if;
  if not exists (select 1 from public.assessment_type t where t.id = p_type and t.school_id = b.school_id) then raise exception 'Choose the kind of test'; end if;
  if cardinality(p_students) <> cardinality(p_marks) or cardinality(p_students) <> cardinality(p_absent) then raise exception 'Marks do not line up'; end if;
  if exists (select 1 from unnest(p_marks) x where x is not null and (x < 0 or x > p_max)) then raise exception 'Marks must be between 0 and %', p_max; end if;
  if exists (select 1 from unnest(p_students) x where not exists (select 1 from public.backlog_batch_member m where m.batch_id = b.id and m.student_id = x)) then
    raise exception 'Only students of this backlog class';
  end if;
  n := 0;
  for v_sec in select public.section_in_semester(x, b.semester_id) sec_id, array_agg(x) ids from unnest(p_students) x group by 1 loop
    if v_sec.sec_id is null then continue; end if;
    select id into v_aid from public.assessment where backlog_batch_id = b.id and section_id = v_sec.sec_id and name = left(trim(p_name), 80) and academic_year_id = s.academic_year_id;
    if v_aid is null then
      insert into public.assessment (assessment_type_id, subject_id, section_id, academic_year_id, term, name, assessed_on, max_marks, created_by, school_id, backlog_batch_id)
      values (p_type, b.subject_id, v_sec.sec_id, s.academic_year_id, case when s.kind = 'odd' then 1 else 2 end, left(trim(p_name), 80), coalesce(p_date, current_date), p_max,
              app.my_staff_id(), b.school_id, b.id)
      returning id into v_aid;
    else
      update public.assessment set max_marks = p_max, assessment_type_id = p_type, assessed_on = coalesce(p_date, assessed_on) where id = v_aid;
    end if;
    insert into public.mark (assessment_id, student_id, marks_obtained, is_absent, entered_by)
    select v_aid, u.sid, case when u.ab then null else u.mk end, coalesce(u.ab, false), app.my_staff_id()
    from unnest(p_students, p_marks, p_absent) as u(sid, mk, ab) where u.sid = any(v_sec.ids)
    on conflict (assessment_id, student_id) do update set marks_obtained = excluded.marks_obtained, is_absent = excluded.is_absent, entered_by = excluded.entered_by, updated_at = now();
    get diagnostics v_aid = row_count;
    n := n + v_aid;
  end loop;
  return n;
end $$;
revoke all on function public.save_backlog_marks(bigint, text, bigint, numeric, date, bigint[], numeric[], boolean[]) from public, anon;
grant execute on function public.save_backlog_marks(bigint, text, bigint, numeric, date, bigint[], numeric[], boolean[]) to authenticated;

create or replace function public.backlog_marks(p_batch bigint)
returns table (test_name text, type_id bigint, max_marks numeric, assessed_on date, student_id bigint, marks numeric, absent boolean)
language sql stable security definer set search_path = '' as $$
  select a.name, a.assessment_type_id, a.max_marks, a.assessed_on, m.student_id, m.marks_obtained, m.is_absent
  from public.assessment a join public.mark m on m.assessment_id = a.id
  where a.backlog_batch_id = p_batch and app.teaches_batch(p_batch)
  order by a.assessed_on, a.name;
$$;
revoke all on function public.backlog_marks(bigint) from public, anon;
grant execute on function public.backlog_marks(bigint) to authenticated;

-- ---------- clashes when marking a lecture (a warning; the teacher decides) ----------
create or replace function public.lecture_clash(p_section bigint, p_subject bigint, p_date date, p_period smallint) returns text
language sql stable security definer set search_path = '' as $$
  select nullif(concat_ws('; ',
    (select 'You already marked ' || string_agg(distinct sb.name || ' for ' || c.name || '-' || sec.name, ', ') || ' in this period'
       from public.attendance_record a join public.subject sb on sb.id = a.subject_id join public.section sec on sec.id = a.section_id join public.class c on c.id = sec.class_id
      where a.marked_by = app.my_staff_id() and a.on_date = p_date and a.period = p_period and a.school_id = public.current_school_id()
        and (a.section_id <> p_section or a.subject_id <> p_subject)),
    (select 'The timetable has ' || string_agg(distinct sb.name, ', ') || ' for this section in this period'
       from public.timetable_slot t join public.subject sb on sb.id = t.subject_id join public.section sec on sec.id = t.section_id
      where t.section_id = p_section and sec.school_id = public.current_school_id() and t.period_no = p_period
        and t.day_of_week = extract(isodow from p_date) and t.subject_id <> p_subject
        and t.academic_year_id = (select y.id from public.academic_year y where y.school_id = public.current_school_id() and y.is_current limit 1))), '')
  where app.my_staff_id() is not null;
$$;
revoke all on function public.lecture_clash(bigint, bigint, date, smallint) from public, anon;
grant execute on function public.lecture_clash(bigint, bigint, date, smallint) to authenticated;

-- ---------- courses taken again that need the office's attention ----------
create or replace function public.repeat_issues(p_semester bigint)
returns table (student_id bigint, student_name text, course_code text, issue text)
language sql stable security definer set search_path = '' as $$
  select st.id, st.full_name, c.code,
    case when ss.programme_id is distinct from pc.programme_id then 'Now in another programme: the course is not in it'
         when c.backlog_mode = 'exam_only' then 'The course is now exam only: cancel and apply for the supplementary exam'
         when c.backlog_mode = 'separate' and not exists (select 1 from public.backlog_batch_member m join public.backlog_batch b on b.id = m.batch_id
                                                          where m.student_id = st.id and b.semester_id = r.semester_id and b.course_id = c.id) then 'Not in a backlog class yet'
         when c.backlog_mode = 'with_juniors' and (r.attend_section_id is null or not exists (
                select 1 from public.section sec join public.class cl on cl.id = sec.class_id where sec.id = r.attend_section_id
                  and cl.programme_id = pc.programme_id and cl.year_no = (pc.semester_no + 1) / 2)) then 'No junior section to attend: choose one' end
  from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id join public.course c on c.id = pc.course_id
  join public.student st on st.id = r.student_id
  cross join lateral (select * from public.student_semester(r.student_id, r.semester_id)) ss
  where r.semester_id = p_semester and r.school_id = public.current_school_id() and r.is_repeat and r.status in ('registered', 'approved')
    and (app.is_exams() or coalesce(app.is_admin_scope(), false) or coalesce(app.is_office(), false))
    and (ss.programme_id is distinct from pc.programme_id or c.backlog_mode = 'exam_only'
         or (c.backlog_mode = 'separate' and not exists (select 1 from public.backlog_batch_member m join public.backlog_batch b on b.id = m.batch_id
                                                         where m.student_id = st.id and b.semester_id = r.semester_id and b.course_id = c.id))
         or (c.backlog_mode = 'with_juniors' and (r.attend_section_id is null or not exists (
                select 1 from public.section sec join public.class cl on cl.id = sec.class_id where sec.id = r.attend_section_id
                  and cl.programme_id = pc.programme_id and cl.year_no = (pc.semester_no + 1) / 2))))
  order by st.full_name, c.code
  limit 1000;
$$;
revoke all on function public.repeat_issues(bigint) from public, anon;
grant execute on function public.repeat_issues(bigint) to authenticated;

-- a student's backlog classes (for their courses page)
create or replace function public.my_backlog_classes(p_student bigint)
returns table (course_code text, course_name text, batch_name text, teachers text, held int, attended int)
language sql stable security definer set search_path = '' as $$
  select c.code, c.name, b.name, (select string_agg(s.full_name, ', ') from public.staff s where s.id = any(b.teacher_ids)),
    (select count(*)::int from public.attendance_record a where a.student_id = p_student and a.subject_id = b.subject_id and a.period >= 50),
    (select count(*)::int from public.attendance_record a where a.student_id = p_student and a.subject_id = b.subject_id and a.period >= 50 and a.status in ('present', 'late'))
  from public.backlog_batch_member m join public.backlog_batch b on b.id = m.batch_id join public.semester s on s.id = b.semester_id and s.is_current
  join public.course c on c.id = b.course_id
  where m.student_id = p_student and b.school_id = public.current_school_id() and (app.owns_student(p_student) or public.staff_sees_student(p_student))
  order by c.code;
$$;
revoke all on function public.my_backlog_classes(bigint) from public, anon;
grant execute on function public.my_backlog_classes(bigint) to authenticated;

-- seats: a student taking a course again in its own backlog class does not take a seat in the regular class
-- (replaces 0221's app.takes_seat; stable because it reads the course's backlog mode)
create or replace function app.takes_seat(r public.course_registration) returns boolean
language sql stable security definer set search_path = '' as $$
  select r.status not in ('dropped', 'withdrawn')
     and not (r.is_repeat and exists (select 1 from public.programme_course pc join public.course c on c.id = pc.course_id
                                      where pc.id = r.programme_course_id and c.backlog_mode = 'separate'));
$$;
revoke all on function app.takes_seat(public.course_registration) from public, anon, authenticated;

commit;
notify pgrst, 'reload schema';

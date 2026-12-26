-- 1083: relative grading (Digii comparison, row 40). A grading scheme can be told to grade on the spread of the class. For each
-- course of the semester the Controller of Examinations then looks at the marks, takes or changes the proposed cut-offs, and
-- fixes them; the course's results cannot be published before that. The pass mark stays as in the scheme. Schemes with fixed
-- grades, and every result already published, are not touched.

alter table exam.eval_scheme add column if not exists relative_since date; -- null: fixed grades; else relative from semesters ending on or after it

create table if not exists exam.relative_cut (
  id bigint generated always as identity primary key,
  school_id bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  semester_id bigint not null references public.semester(id) on delete cascade,
  course_id bigint not null references acad.course(id) on delete cascade,
  scheme_id bigint not null references exam.eval_scheme(id) on delete cascade,
  cuts jsonb not null, -- [{grade, point, min}], highest first
  students int not null, mean numeric, sd numeric,
  reason text check (char_length(reason) <= 300),
  fixed_by bigint references public.staff(id) on delete set null,
  fixed_at timestamptz not null default now(),
  unique (semester_id, course_id, scheme_id)
);
create index if not exists relative_cut_school_idx on exam.relative_cut (school_id);
create index if not exists relative_cut_course_idx on exam.relative_cut (course_id);
create index if not exists relative_cut_scheme_idx on exam.relative_cut (scheme_id);
alter table exam.relative_cut enable row level security;
revoke all on exam.relative_cut from public, anon, authenticated;
grant select on exam.relative_cut to authenticated;
grant all on exam.relative_cut to service_role;
create policy tenant_isolation on exam.relative_cut as restrictive for all using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
create policy device_block on exam.relative_cut as restrictive for all using ((select app.not_device())) with check ((select app.not_device()));
create policy rc_read on exam.relative_cut for select using ((select app.is_exams()));

create or replace function public.compute_course_results(p_semester bigint, p_section bigint)
 RETURNS TABLE(student_id bigint, student_name text, roll_no integer, course_id bigint, course_code text, course_name text, credits numeric, cia numeric, cia_max numeric, ese numeric, ese_max numeric, percent numeric, grade text, point numeric, passed boolean, status text, is_repeat boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_school bigint := public.current_school_id(); s public.semester; v_term smallint;
begin
  select * into s from public.semester where id = p_semester and school_id = v_school;
  if s.id is null or s.kind not in ('odd', 'even') then raise exception 'Choose an odd or even semester'; end if;
  if not exists (select 1 from public.section where id = p_section and school_id = v_school) then raise exception 'Unknown section'; end if;
  if not (app.exam_admin() or app.exam_mgmt() or (not app.he_here() and p_section in (select app.my_scope_sections())) or app.ct_of_section(p_section, s.academic_year_id) or app.teaches_section(p_section, s.academic_year_id)) then raise exception 'Not allowed'; end if;
  v_term := case when s.kind = 'odd' then 1 else 2 end;
  return query
  with regs as (
    select r.student_id sid, st.full_name, e.roll_no::int roll, pc.course_id, c.code, c.name cname, c.credits, p.eval_scheme_id sch, r.status = 'withdrawn' wd, r.is_repeat rep, r.attend_section_id att,
      (select array_agg(bm.batch_id) from exam.backlog_batch_member bm join exam.backlog_batch bb on bb.id = bm.batch_id where bm.student_id = r.student_id and bb.semester_id = r.semester_id and bb.course_id = pc.course_id) bat
    from acad.course_registration r
    join acad.programme_course pc on pc.id = r.programme_course_id
    join public.programme p on p.id = pc.programme_id
    join acad.course c on c.id = pc.course_id
    join public.student st on st.id = r.student_id
    join public.student_enrollment e on e.student_id = r.student_id and e.academic_year_id = s.academic_year_id and e.section_id = p_section
    where r.semester_id = p_semester and r.status <> 'dropped'),
  comps as (select comp.*, g.sid, g.course_id, g.rep, g.att, g.bat from regs g join exam.eval_component comp on comp.scheme_id = g.sch where not g.wd),
  -- the tests a student sat for the course: this section's, or any section where they have a mark
  tests as (
    select k.sid, k.course_id, k.id comp_id, a.id aid, a.max_marks
    from comps k
    join public.subject sb on sb.course_id = k.course_id and sb.school_id = v_school
    join exam.assessment a on a.subject_id = sb.id and a.academic_year_id = s.academic_year_id and a.term = v_term and a.assessment_type_id = k.assessment_type_id
    where (not k.rep and a.section_id = p_section)
       or (k.rep and k.att is not null and a.section_id = k.att and a.backlog_batch_id is null)
       or (k.rep and a.backlog_batch_id = any(coalesce(k.bat, '{}')) and a.section_id = p_section)
       or exists (select 1 from exam.mark mm where mm.assessment_id = a.id and mm.student_id = k.sid)),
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
    left join exam.mark m on m.assessment_id = t.aid and m.student_id = k.sid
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
    case when g.wd then 'W' when pt.ese_absent then 'Ab' when r.ok then case when rel.on_ then rel.grade else coalesce(gr.grade, 'P') end else 'F' end,
    case when r.ok and not g.wd then coalesce(case when rel.on_ then rel.point else gr.point end, 0) else 0 end,
    case when g.wd then false else r.ok end,
    case when g.wd then 'withdrawn' when g.sch is null then 'no_scheme' when pt.sid is null or pt.incomplete then 'incomplete' when pt.ese_absent then 'absent' when r.ok and rel.on_ and rel.grade is null then 'no_cut' when r.ok then 'pass' else 'fail' end,
    g.rep
  from regs g
  left join parts pt on pt.sid = g.sid and pt.course_id = g.course_id
  left join exam.eval_scheme es on es.id = g.sch
  left join lateral (
    select round((coalesce(pt.cia, 0) + coalesce(pt.ese, 0)) / nullif(coalesce(pt.cia_max, 0) + coalesce(pt.ese_max, 0), 0) * 100, 2) pct,
           round(coalesce(pt.ese, 0) / nullif(pt.ese_max, 0) * 100, 2) ese_pct) p0 on true
  left join lateral (
    select p0.pct, coalesce(not pt.ese_absent, true) and p0.pct is not null and p0.pct >= es.pass_percent
      and (es.ese_min_percent is null or pt.ese_max is null or coalesce(p0.ese_pct, 0) >= es.ese_min_percent) ok) r on true
  left join lateral (
    select eg.grade, eg.point from exam.eval_grade eg where eg.scheme_id = g.sch and r.pct is not null and eg.min_percent <= r.pct order by eg.min_percent desc limit 1) gr on true
  -- relative grading (1083): the course's own cut-offs for this semester; wanted but not fixed yet: no grade, and not published
  left join lateral (
    select (rc.id is not null or (es.relative_since is not null and s.ends_on >= es.relative_since)) on_, cut.grade, cut.point
      from (select 1) one left join exam.relative_cut rc on rc.semester_id = p_semester and rc.course_id = g.course_id and rc.scheme_id = g.sch
      left join lateral (select x.grade, x.point from jsonb_to_recordset(rc.cuts) as x(grade text, point numeric, min numeric) where x.min <= r.pct order by x.min desc limit 1) cut on true) rel on true
  order by g.roll nulls last, g.full_name, g.code;
end $function$;

/* whatever writes a first or repeat result (publishing, revising, revaluation): a pass takes its grade from the fixed cut-offs.
   Grace passes keep the pass grade; supplementary and improvement exams keep the scheme's fixed grades. */
create or replace function exam.relative_grade() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v record;
begin
  if not new.passed or new.grace is not null or new.kind not in ('regular', 'repeat') or new.percent is null then return new; end if;
  if not exists (select 1 from exam.relative_cut rc where rc.semester_id = new.semester_id and rc.course_id = new.course_id) then return new; end if;
  select x.grade, x.point into v from exam.relative_cut rc
    cross join lateral jsonb_to_recordset(rc.cuts) as x(grade text, point numeric, min numeric)
   where rc.semester_id = new.semester_id and rc.course_id = new.course_id and x.min <= new.percent
     and rc.scheme_id = (select p.eval_scheme_id from public.student_enrollment e join public.semester sm on sm.id = new.semester_id and sm.academic_year_id = e.academic_year_id
       join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id join public.programme p on p.id = c.programme_id
      where e.student_id = new.student_id order by (e.status = 'active') desc limit 1)
   order by x.min desc limit 1;
  if v.grade is not null then new.grade := v.grade; new.point := v.point; end if;
  return new;
end $$;
revoke all on function exam.relative_grade() from public, anon, authenticated;

create trigger trg_relative_grade before insert or update of percent, grade, point, passed on exam.course_result for each row execute function exam.relative_grade();

/* the courses of a semester that are graded relatively, and which still wait for their cut-offs */
create or replace function public.relative_courses(p_semester bigint)
returns table (course_id bigint, scheme_id bigint, code text, name text, scheme text, students int, fixed_at timestamptz, cuts jsonb, published int)
language plpgsql stable security definer set search_path = '' as $$
declare s public.semester;
begin
  if not coalesce(app.not_device(), false) or not coalesce(app.is_exams(), false) then raise exception 'Only the exam cell sees the grade cut-offs'; end if;
  select * into s from public.semester where id = p_semester and school_id = public.current_school_id();
  if s.id is null then raise exception 'Unknown semester'; end if;
  return query
  with regs as (
    select pc.course_id cid, p.eval_scheme_id sid, count(distinct r.student_id)::int n from acad.course_registration r
      join acad.programme_course pc on pc.id = r.programme_course_id join public.programme p on p.id = pc.programme_id
     where r.semester_id = s.id and r.status not in ('dropped', 'withdrawn') group by 1, 2)
  select g.cid, es.id, c.code, c.name, es.name, g.n, rc.fixed_at, rc.cuts,
    (select count(*)::int from exam.course_result cr where cr.semester_id = s.id and cr.course_id = g.cid and cr.kind in ('regular', 'repeat'))
  from regs g join exam.eval_scheme es on es.id = g.sid join acad.course c on c.id = g.cid
  left join exam.relative_cut rc on rc.semester_id = s.id and rc.course_id = g.cid and rc.scheme_id = g.sid
  where rc.id is not null or (es.relative_since is not null and s.ends_on >= es.relative_since)
  order by c.code;
end $$;

/* the marks of one course across all its sections, as percentages without names, and the scheme's passing grades */
create or replace function public.relative_marks(p_semester bigint, p_course bigint, p_scheme bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s public.semester; es exam.eval_scheme; sec bigint; v numeric[] := '{}'; part numeric[]; v_missing int := 0; m int; v_failed int := 0; f int;
begin
  if not coalesce(app.not_device(), false) or not coalesce(app.is_exams(), false) then raise exception 'Only the exam cell sees the grade cut-offs'; end if;
  select * into s from public.semester where id = p_semester and school_id = v_school;
  select * into es from exam.eval_scheme where id = p_scheme and school_id = v_school;
  if s.id is null or es.id is null then raise exception 'Unknown course'; end if;
  for sec in select distinct e.section_id from acad.course_registration r join acad.programme_course pc on pc.id = r.programme_course_id and pc.course_id = p_course
      join public.programme p on p.id = pc.programme_id and p.eval_scheme_id = es.id
      join public.student_enrollment e on e.student_id = r.student_id and e.academic_year_id = s.academic_year_id
     where r.semester_id = s.id and r.status not in ('dropped', 'withdrawn') loop
    select coalesce(array_agg(c.percent) filter (where c.status in ('pass', 'no_cut')), '{}'), count(*) filter (where c.status in ('incomplete', 'no_scheme')), count(*) filter (where c.status in ('fail', 'absent'))
      into part, m, f from public.compute_course_results(s.id, sec) c where c.course_id = p_course;
    v := v || part; v_missing := v_missing + m; v_failed := v_failed + f;
  end loop;
  return jsonb_build_object('percents', to_jsonb(v), 'missing', v_missing, 'failed', v_failed, 'pass', es.pass_percent,
    'grades', (select coalesce(jsonb_agg(jsonb_build_object('grade', g.grade, 'point', g.point, 'min', g.min_percent) order by g.min_percent desc), '[]') from exam.eval_grade g
                where g.scheme_id = es.id and g.point > 0));
end $$;

/* fixes the cut-offs. p_mins: one lower limit for each passing grade of the scheme, highest grade first; the last is the pass mark */
create or replace function public.relative_fix(p_semester bigint, p_course bigint, p_scheme bigint, p_mins numeric[], p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s public.semester; es exam.eval_scheme; v_cuts jsonb; n int; m jsonb; v_reason text := nullif(btrim(coalesce(p_reason, '')), ''); v_n int; v_mean numeric; v_sd numeric; v_code text;
begin
  if not coalesce(app.not_device(), false) or not coalesce(app.is_exams_lead(), false) then raise exception 'Only the Controller of Examinations fixes the grade cut-offs'; end if;
  select * into s from public.semester where id = p_semester and school_id = v_school;
  select * into es from exam.eval_scheme where id = p_scheme and school_id = v_school;
  select c.code into v_code from acad.course c where c.id = p_course and c.school_id = v_school;
  if s.id is null or es.id is null or v_code is null then raise exception 'Unknown course'; end if;
  if es.relative_since is null or s.ends_on < es.relative_since then raise exception 'This course has fixed grades'; end if;
  select count(*) into n from exam.eval_grade g where g.scheme_id = es.id and g.point > 0;
  if n = 0 or cardinality(p_mins) is distinct from n then raise exception 'Give one limit for each grade'; end if;
  if p_mins[n] is distinct from es.pass_percent then raise exception 'The lowest passing grade starts at the pass mark'; end if;
  if exists (select 1 from generate_subscripts(p_mins, 1) i where p_mins[i] is null or p_mins[i] > 100 or (i > 1 and p_mins[i] >= p_mins[i - 1])) then
    raise exception 'Each grade must start above the one below it, and not above 100'; end if;
  m := public.relative_marks(p_semester, p_course, p_scheme);
  if (m ->> 'missing')::int > 0 then raise exception 'Marks are missing for % students', m ->> 'missing'; end if;
  select count(*), round(avg(x::numeric), 2), round(coalesce(stddev_pop(x::numeric), 0), 2) into v_n, v_mean, v_sd from jsonb_array_elements_text(m -> 'percents') x;
  if exists (select 1 from exam.course_result cr where cr.semester_id = s.id and cr.course_id = p_course and cr.kind in ('regular', 'repeat')) and v_reason is null then
    raise exception 'Results of this course are published. Give the reason; they change only when the results are revised'; end if;
  select jsonb_agg(jsonb_build_object('grade', g.grade, 'point', g.point, 'min', p_mins[g.i]) order by g.i) into v_cuts
    from (select grade, point, row_number() over (order by min_percent desc) i from exam.eval_grade where scheme_id = es.id and point > 0) g;
  insert into exam.relative_cut (school_id, semester_id, course_id, scheme_id, cuts, students, mean, sd, reason, fixed_by)
  values (v_school, s.id, p_course, es.id, v_cuts, v_n, v_mean, v_sd, left(v_reason, 300), app.my_staff_id())
  on conflict (semester_id, course_id, scheme_id) do update set cuts = excluded.cuts, students = excluded.students, mean = excluded.mean, sd = excluded.sd, reason = excluded.reason, fixed_by = excluded.fixed_by, fixed_at = now();
  perform app.grad_audit(v_school, 'changed', 'Grade cut-offs', p_course, v_code || ': ' || (select string_agg((x ->> 'grade') || ' ' || (x ->> 'min'), ', ') from jsonb_array_elements(v_cuts) x) || coalesce('. ' || v_reason, ''), array['cuts']);
end $$;

/* turns relative grading on (from semesters still running today) or off. Off: cut-offs of courses not yet published go too */
create or replace function public.relative_set(p_scheme bigint, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); es exam.eval_scheme;
begin
  if not coalesce(app.not_device(), false) or not coalesce(app.is_exams_lead(), false) then raise exception 'Only the Controller of Examinations changes how grades are given'; end if;
  if not coalesce(public.is_higher_ed(v_school), false) then raise exception 'Relative grading is for colleges and universities'; end if;
  select * into es from exam.eval_scheme where id = p_scheme and school_id = v_school for update;
  if es.id is null or p_on is null then raise exception 'Unknown grading'; end if;
  if (es.relative_since is not null) = p_on then return; end if;
  update exam.eval_scheme set relative_since = case when p_on then (now() at time zone 'Asia/Kolkata')::date end where id = es.id;
  if not p_on then
    delete from exam.relative_cut rc where rc.scheme_id = es.id
      and not exists (select 1 from exam.course_result cr where cr.semester_id = rc.semester_id and cr.course_id = rc.course_id and cr.kind in ('regular', 'repeat'));
  end if;
  perform app.grad_audit(v_school, 'changed', 'Grading', es.id, es.name || case when p_on then ': relative grades' else ': fixed grades' end, array['relative_since']);
end $$;

revoke all on function public.relative_set(bigint, boolean), public.relative_courses(bigint), public.relative_marks(bigint, bigint, bigint), public.relative_fix(bigint, bigint, bigint, numeric[], text) from public, anon;
grant execute on function public.relative_set(bigint, boolean), public.relative_courses(bigint), public.relative_marks(bigint, bigint, bigint), public.relative_fix(bigint, bigint, bigint, numeric[], text) to authenticated;

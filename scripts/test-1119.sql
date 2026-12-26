-- Self-test for 1119 (audit courses). Rolled back. First every section's results, old function against new; then an audit course is
-- added to a published semester and its results are published again: the averages, credits and backlogs must not move.
begin;
CREATE OR REPLACE FUNCTION public.compute_course_results_0(p_semester bigint, p_section bigint)
 RETURNS TABLE(student_id bigint, student_name text, roll_no integer, course_id bigint, course_code text, course_name text, credits numeric, cia numeric, cia_max numeric, ese numeric, ese_max numeric, percent numeric, grade text, point numeric, passed boolean, status text, is_repeat boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_school bigint := public.current_school_id(); s public.semester; v_term smallint;
begin
  select * into s from public.semester where id = p_semester and school_id = v_school;
  if s.id is null or app.term_no(s.kind) is null then raise exception 'Choose an odd or even semester'; end if;
  if not exists (select 1 from public.section where id = p_section and school_id = v_school) then raise exception 'Unknown section'; end if;
  if not (app.exam_admin() or app.exam_mgmt() or (not app.he_here() and p_section in (select app.my_scope_sections())) or app.ct_of_section(p_section, s.academic_year_id) or app.teaches_section(p_section, s.academic_year_id)) then raise exception 'Not allowed'; end if;
  v_term := app.term_no(s.kind);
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

create function pg_temp.be(p_staff bigint) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', jsonb_build_object('sub', (select m.user_id from public.person_membership m where m.staff_id = p_staff and m.user_id is not null limit 1), 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true); end $$;
do $$
declare a record; m record; r record; n int; d int; rows_seen int := 0; secs int := 0; v_sem bigint; v_sec bigint; v_school bigint; v_cid bigint; v_pc bigint; v_prog bigint; v_no int; v_before jsonb; v_after jsonb; v_kids bigint[]; v_sub bigint; v_res bigint; v_day date;
begin
  if exists (select 1 from acad.course where audit) then raise notice 'some courses here are already audit courses'; end if;
  for a in select s.school_id, coalesce(min(s.id) filter (where t2.access_type = 'exams_head'), min(s.id) filter (where s.role::text = 'office')) sid from public.staff s join public.person_membership pm on pm.staff_id = s.id and pm.user_id is not null
      left join public.staff_position sp on sp.staff_id = s.id left join public.position_title t2 on t2.id = sp.title_id where public.is_higher_ed(s.school_id) and s.left_on is null group by 1 loop
    if a.sid is null then continue; end if;
    insert into public.staff_position (school_id, staff_id, title_id) select a.school_id, a.sid, t2.id from public.position_title t2 where t2.school_id = a.school_id and t2.access_type = 'exams_head'
      and not exists (select 1 from public.staff_position p join public.position_title z on z.id = p.title_id where p.staff_id = a.sid and z.access_type = 'exams_head') limit 1;
    perform pg_temp.be(a.sid);
    if public.current_school_id() is distinct from a.school_id then continue; end if;
    for m in select * from public.semester where school_id = a.school_id and kind in ('odd', 'even') loop
      for r in select distinct e.section_id from public.student_enrollment e where e.school_id = a.school_id and e.academic_year_id = m.academic_year_id loop
        begin
          select count(*) into n from public.compute_course_results_0(m.id, r.section_id);
          select count(*) into d from ((select * from public.compute_course_results_0(m.id, r.section_id) except all select * from public.compute_course_results(m.id, r.section_id)) union all (select * from public.compute_course_results(m.id, r.section_id) except all select * from public.compute_course_results_0(m.id, r.section_id))) z;
        exception when others then if sqlerrm = 'Not allowed' then continue; end if; raise; end;
        if d <> 0 then raise exception 'FAIL: results differ, semester % section %', m.id, r.section_id; end if;
        rows_seen := rows_seen + n; secs := secs + 1;
      end loop;
    end loop;
  end loop;
  if rows_seen = 0 then raise exception 'FAIL: no results to compare'; end if;

  -- an audit course beside results already published
  update public.school set require_cia_signoff = false where require_cia_signoff;
  for r in select g.semester_id, e.section_id, s.school_id, c.programme_id, min(pc.semester_no) no from acad.course_registration g join public.semester s on s.id = g.semester_id and s.kind <> 'summer' join acad.programme_course pc on pc.id = g.programme_course_id
    join public.student_enrollment e on e.student_id = g.student_id and e.academic_year_id = s.academic_year_id join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
    where not g.is_repeat and g.status in ('registered', 'approved') group by 1, 2, 3, 4 order by count(*) desc, 1, 2 loop
    v_sem := r.semester_id; v_sec := r.section_id; v_school := r.school_id; v_prog := r.programme_id; v_no := r.no;
    select st.id into n from public.staff st join public.person_membership pm on pm.staff_id = st.id and pm.user_id is not null join public.staff_position sp on sp.staff_id = st.id join public.position_title t2 on t2.id = sp.title_id
      where st.school_id = v_school and t2.access_type = 'exams_head' limit 1;
    if n is null then v_sem := null; continue; end if;
    perform pg_temp.be(n);
    exit when public.publish_semester_results(v_sem, v_sec, 'before') > 1;   -- a section whose marks are complete, so that it is really worked out again
    v_sem := null;
  end loop;
  if v_sem is null then raise exception 'FAIL: no section whose results can be worked out again'; end if;
  select jsonb_agg(jsonb_build_array(x.student_id, x.sgpa, x.cgpa, x.credits_registered, x.credits_earned, x.backlogs) order by x.student_id), array_agg(x.student_id order by x.student_id) into v_before, v_kids
    from exam.semester_result x join public.student_enrollment e on e.student_id = x.student_id and e.section_id = v_sec and e.academic_year_id = (select academic_year_id from public.semester where id = v_sem) where x.semester_id = v_sem
      and exists (select 1 from acad.course_registration g where g.semester_id = v_sem and g.student_id = x.student_id)
      and x.student_id in (select c.student_id from public.compute_course_results(v_sem, v_sec) c group by 1 having bool_and(c.status in ('pass', 'fail', 'absent', 'withdrawn')));
  insert into acad.course (school_id, code, name, credits, audit) values (v_school, 'ZZAUDIT', 'Constitution of India', 3, true) returning id into v_cid;
  if (select credits from acad.course where id = v_cid) <> 0 then raise exception 'FAIL: an audit course with credits'; end if;
  insert into acad.programme_course (school_id, programme_id, course_id, semester_no) values (v_school, v_prog, v_cid, v_no) returning id into v_pc;
  insert into acad.course_registration (school_id, semester_id, student_id, programme_course_id, status) select v_school, v_sem, x, v_pc, 'approved' from unnest(v_kids) x;
  -- the first student missed every class
  insert into public.subject (school_id, code, name, course_id) values (v_school, 'ZZAUDIT', 'Constitution of India', v_cid) returning id into v_sub;
  select starts_on + 7 into v_day from public.semester where id = v_sem;
  insert into acad.attendance_record (school_id, student_id, section_id, academic_year_id, on_date, period, subject_id, status) select v_school, v_kids[1], v_sec, s.academic_year_id, v_day, 1, v_sub, 'absent' from public.semester s where s.id = v_sem;
  select count(*) filter (where c.grade = 'Audit' and c.passed and c.status = 'pass' and c.credits = 0 and c.percent is null and c.point = 0), count(*) filter (where c.grade = 'Audit not completed') into n, d from public.compute_course_results(v_sem, v_sec) c where c.course_id = v_cid;
  if n <> cardinality(v_kids) - 1 or d <> 1 then raise exception 'FAIL: audit grades % and %, of %', n, d, cardinality(v_kids); end if;
  perform public.publish_semester_results(v_sem, v_sec, 'audit course added');
  select jsonb_agg(jsonb_build_array(x.student_id, x.sgpa, x.cgpa, x.credits_registered, x.credits_earned, x.backlogs) order by x.student_id) into v_after
    from exam.semester_result x where x.semester_id = v_sem and x.student_id = any(v_kids);
  if v_after is distinct from v_before then raise exception 'FAIL: the audit course moved the averages: % / %', v_before, v_after; end if;
  if (select count(*) from exam.course_result where course_id = v_cid) <> cardinality(v_kids) then raise exception 'FAIL: the audit course is not on the grade card'; end if;
  if not exists (select 1 from public.student_consolidated(v_kids[2]) c where c.course_code = 'ZZAUDIT' and c.grade = 'Audit') then raise exception 'FAIL: not on the marksheet'; end if;
  if exists (select 1 from public.student_backlogs(v_kids[1]) b where b.course_id = v_cid) then raise exception 'FAIL: an audit backlog'; end if;
  select id into v_res from exam.course_result where course_id = v_cid limit 1;
  begin perform public.request_revaluation(v_res, 'revaluation'); raise exception 'FAIL: revaluation of an audit course'; exception when others then if sqlerrm not like 'An audit course%' then raise; end if; end;
  begin update acad.course set audit = false where id = v_cid; raise exception 'FAIL: the type changed after results'; exception when others then if sqlerrm not like 'Results of this course%' then raise; end if; end;
  raise notice 'test-1119 OK: % sections, % results the same', secs, rows_seen;
end $$;
rollback;

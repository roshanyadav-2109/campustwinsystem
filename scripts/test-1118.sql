-- Self-test for 1118 (trimester and quarter terms). Rolled back. Old and new must give the same answers for every institution of
-- today: the term sums for every year and kind there is, and the results of every section, worked out by the function as it was
-- before 1118 (copied here as compute_course_results_0) and by the one of now.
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
end $function$
;

create function pg_temp.be(p_staff bigint) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', jsonb_build_object('sub', (select m.user_id from public.person_membership m where m.staff_id = p_staff and m.user_id is not null limit 1), 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true); end $$;
do $$
declare y int; n int; k text; t int; a record; m record; r record; d int; rows_seen int := 0; secs int := 0; v_school bigint; v_office bigint; v_sem bigint; v_pc record; v_st bigint; v_prog bigint;
begin
  -- 1. the sums, for everything that can stand in them today
  foreach k in array array['odd', 'even', 'summer'] loop
    for y in 1..6 loop
      if app.sem_no(y, k) is distinct from (2 * y - (case when k = 'odd' then 1 else 0 end)) then raise exception 'FAIL: sem_no % %', y, k; end if;
    end loop;
    for n in 1..12 loop
      if app.same_term(n, k) is distinct from (n % 2 = case when k = 'odd' then 1 else 0 end) then raise exception 'FAIL: same_term % %', n, k; end if;
    end loop;
    if app.term_no(k) is distinct from (case k when 'odd' then 1 when 'even' then 2 end) or app.terms_in(k) <> 2 or app.term_label(k) <> k || ' semester' or app.term_title(k) <> initcap(k) || ' semester' then raise exception 'FAIL: words of %', k; end if;
    foreach t in array array[0, 1, 2, 3, 4, 5, 6, null] loop
      if app.kind_is_term(k, t) is distinct from (k = case t when 1 then 'odd' when 2 then 'even' else k end) then raise exception 'FAIL: kind_is_term % %', k, t; end if;
    end loop;
  end loop;
  if exists (select 1 from public.school where terms_per_year <> 2) then raise notice 'some institution here already has trimesters'; end if;
  for n in 1..24 loop if public.current_school_id() is null and app.year_of_sem(n) <> (n + 1) / 2 then raise exception 'FAIL: year of semester %', n; end if; end loop;

  -- 2. the results of every section of every college and university here, old against new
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

  -- 3. an institution of today cannot get a trimester, nor change its year once students are registered
  select c.school_id into v_school from acad.course_registration c join public.semester s on s.id = c.semester_id and s.is_current group by 1 order by 1 limit 1;
  select s.id into v_office from public.staff s join public.person_membership pm on pm.staff_id = s.id and pm.user_id is not null where s.school_id = v_school and s.role::text = 'office' and s.left_on is null order by 1 limit 1;
  perform pg_temp.be(v_office);
  begin insert into public.semester (school_id, academic_year_id, kind, starts_on, ends_on) select v_school, app.current_year_id(), 'tri3', '2027-01-01', '2027-03-01'; raise exception 'FAIL: a trimester in a two-semester year';
  exception when others then if sqlerrm not like '%odd and even%' then raise; end if; end;
  begin perform public.set_terms_per_year(3); raise exception 'FAIL: the year changed under registered students'; exception when others then if sqlerrm not like '%already registered%' then raise; end if; end;

  -- 4. the same institution with trimesters (its guard lifted for this test): year 2, second trimester = semester 5
  alter table public.school disable trigger trg_terms_per_year_guard;
  update public.school set terms_per_year = 3 where id = v_school;
  select id into v_sem from public.semester where school_id = v_school and is_current;
  begin update public.semester set kind = case kind when 'odd' then 'even' else 'odd' end where id = v_sem; if found then raise exception 'FAIL: an even semester in a trimester year'; end if; exception when others then if sqlerrm not like '%three trimesters%' then raise; end if; end;
  update public.semester set kind = 'tri2' where id = v_sem;
  select e.student_id, c.programme_id, c.year_no into r from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
    where e.school_id = v_school and e.status = 'active' and e.academic_year_id = app.current_year_id() and c.programme_id is not null and c.year_no = 2 order by 1 limit 1;
  if r.student_id is null then raise exception 'SKIP: no second-year student'; end if;
  if (select x.semester_no from public.student_semester(r.student_id, v_sem) x) <> 5 then raise exception 'FAIL: semester of a second-year student'; end if;
  if app.year_of_sem(5) <> 2 or app.year_of_sem(3) <> 1 or app.year_of_sem(4) <> 2 or not app.same_term(5, 'tri2') or app.same_term(5, 'tri1') or app.sem_no(3, 'qtr4') <> 12 then raise exception 'FAIL: trimester sums'; end if;
  delete from acad.semester_registration where semester_id = v_sem;
  insert into acad.course (school_id, code, name, credits) values (v_school, 'ZZTRI5', 'Taught in the fifth trimester', 3) returning id into n;
  insert into acad.programme_course (school_id, programme_id, course_id, semester_no) values (v_school, r.programme_id, n, 5) returning id into v_st;
  perform public.register_core_courses(v_sem);
  if not exists (select 1 from acad.course_registration where semester_id = v_sem and student_id = r.student_id and programme_course_id = v_st) then raise exception 'FAIL: the trimester''s course was not registered'; end if;
  if app.term_title('tri2') <> 'Trimester 2' or app.term_label('qtr4') <> 'quarter 4' then raise exception 'FAIL: words'; end if;

  -- 5. a teacher cannot change the year, nor a school
  select s.id into v_office from public.staff s join public.person_membership pm on pm.staff_id = s.id and pm.user_id is not null where s.school_id = v_school and s.role::text = 'subject_teacher' and not exists (select 1 from public.staff_position sp where sp.staff_id = s.id) limit 1;
  if v_office is null then select s.id into v_office from public.staff s join public.person_membership pm on pm.staff_id = s.id and pm.user_id is not null join public.staff_position sp on sp.staff_id = s.id join public.position_title t2 on t2.id = sp.title_id where s.school_id = v_school and t2.access_type = 'faculty' limit 1; end if;
  perform pg_temp.be(v_office);
  begin perform public.set_terms_per_year(4); raise exception 'FAIL: a teacher changed it'; exception when others then if sqlerrm not like 'Only the office%' then raise; end if; end;
  if has_function_privilege('anon', 'public.set_terms_per_year(int)', 'execute') then raise exception 'FAIL: open to visitors'; end if;
  raise notice 'test-1118 OK: % sections, % results the same', secs, rows_seen;
end $$;
rollback;

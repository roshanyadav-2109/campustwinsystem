-- 14 schools only: report cards of last year (2025-26). A scheme (two terms: Term 1 = unit test + half-yearly, Term 2 = annual; grade bands;
-- co-scholastic areas) assigned to every class for 2025-26, co-scholastic grades, remarks and attendance per student, terms locked per section, then
-- published with public.publish_report_cards as the campus office (signed in by claims). Re-runnable: a section/term with a published card is skipped.
-- Needs 05-school.sql to have run after 12-classes.sql (last year's marks for every class).
do $$ begin if (select higher from qa_s) then raise notice 'higher-ed campus: nothing to do'; end if; end $$;

select set_config('request.jwt.claims', json_build_object('sub', pr.id, 'role', 'authenticated', 'email', 'qa-fill@qa.campustwin.test')::text, true)
  from public.profile pr join public.staff s on s.id = pr.staff_id
 where s.school_id = pg_temp.qa_id() and s.role = 'office' and not (select higher from qa_s) order by s.id limit 1;

do $$
declare
  v_py bigint; v_scheme bigint; r record; v_n int := 0; v_cls record; v_t int;
  v_ut bigint; v_hy bigint; v_an bigint; v_office bigint;
begin
  if (select higher from qa_s) then return; end if;
  if public.current_school_id() is distinct from pg_temp.qa_id() or not coalesce(app.is_office(), false) then
    raise exception 'qa-fill: office session is not set up for this campus';
  end if;
  select id into v_py from public.academic_year where school_id = pg_temp.qa_id() and name = '2025-26';
  select id into v_ut from exam.assessment_type where school_id = pg_temp.qa_id() and code = 'periodic_test';
  select id into v_hy from exam.assessment_type where school_id = pg_temp.qa_id() and code = 'half_yearly';
  select id into v_an from exam.assessment_type where school_id = pg_temp.qa_id() and code = 'annual';
  v_office := app.my_staff_id();

  -- the scheme
  select id into v_scheme from exam.report_scheme where school_id = pg_temp.qa_id() and name = 'CBSE pattern (two terms)';
  if v_scheme is null then
    v_scheme := public.save_report_scheme(jsonb_build_object('name', 'CBSE pattern (two terms)', 'board', 'CBSE', 'pass_percent', 33, 'overall_pass_percent', 33,
      'final_label', 'Final result',
      'terms', jsonb_build_array(jsonb_build_object('term', 1, 'name', 'Term 1', 'starts_on', '2025-04-01', 'ends_on', '2025-10-31'),
                                 jsonb_build_object('term', 2, 'name', 'Term 2', 'starts_on', '2025-11-01', 'ends_on', '2026-03-31')),
      'components', jsonb_build_array(
        jsonb_build_object('term', 1, 'name', 'Unit test', 'assessment_type_id', v_ut, 'rule', 'average', 'out_of', 10, 'sort', 1),
        jsonb_build_object('term', 1, 'name', 'Half-yearly examination', 'assessment_type_id', v_hy, 'rule', 'sum', 'out_of', 40, 'sort', 2),
        jsonb_build_object('term', 2, 'name', 'Annual examination', 'assessment_type_id', v_an, 'rule', 'sum', 'out_of', 50, 'sort', 1)),
      'bands', jsonb_build_array(
        jsonb_build_object('min_percent', 91, 'grade', 'A1', 'grade_point', 10, 'remark', 'Outstanding'), jsonb_build_object('min_percent', 81, 'grade', 'A2', 'grade_point', 9, 'remark', 'Excellent'),
        jsonb_build_object('min_percent', 71, 'grade', 'B1', 'grade_point', 8, 'remark', 'Very good'), jsonb_build_object('min_percent', 61, 'grade', 'B2', 'grade_point', 7, 'remark', 'Good'),
        jsonb_build_object('min_percent', 51, 'grade', 'C1', 'grade_point', 6, 'remark', 'Fair'), jsonb_build_object('min_percent', 41, 'grade', 'C2', 'grade_point', 5, 'remark', 'Average'),
        jsonb_build_object('min_percent', 33, 'grade', 'D', 'grade_point', 4, 'remark', 'Needs improvement'), jsonb_build_object('min_percent', 0, 'grade', 'E', 'grade_point', 0, 'remark', 'Fail')),
      'areas', jsonb_build_array(
        jsonb_build_object('name', 'Art education', 'grades', jsonb_build_array('A', 'B', 'C'), 'sort', 1), jsonb_build_object('name', 'Health and physical education', 'grades', jsonb_build_array('A', 'B', 'C'), 'sort', 2),
        jsonb_build_object('name', 'Work education', 'grades', jsonb_build_array('A', 'B', 'C'), 'sort', 3), jsonb_build_object('name', 'Discipline', 'grades', jsonb_build_array('A', 'B', 'C'), 'sort', 4)),
      'subjects', (select jsonb_agg(jsonb_build_object('subject_id', sb.id, 'mode', 'counted', 'sort', row_number)) from (select id, row_number() over (order by name) from public.subject where school_id = pg_temp.qa_id()) sb)));
  end if;

  -- every class uses it for 2025-26
  for v_cls in select c.id from public.class c where c.school_id = pg_temp.qa_id()
                and not exists (select 1 from exam.report_scheme_assignment a where a.academic_year_id = v_py and a.class_id = c.id and a.section_id is null) loop
    perform public.set_report_assignment(v_py, v_cls.id, null, v_scheme);
  end loop;

  -- sections that had students in 2025-26
  create temp table _rs on commit drop as
    select distinct e.section_id from public.student_enrollment e where e.school_id = pg_temp.qa_id() and e.academic_year_id = v_py;

  -- co-scholastic grades, remarks and attendance counts, both terms
  for v_t in 1..2 loop
    perform public.save_report_entries(v_py, v_t::smallint, (
      select jsonb_agg(jsonb_build_object('student_id', e.student_id,
          'grades', (select jsonb_agg(jsonb_build_object('area_id', a.id, 'grade', (array['A','A','B','B','C'])[1 + pg_temp.hz(e.student_id::text || a.id::text || v_t::text, 5)])) from exam.report_coscholastic_area a where a.scheme_id = v_scheme),
          'remark', (array['Works steadily and shows good understanding.','A sincere student; should revise more regularly.','Participates well in class activities.','Capable of much better with consistent practice.','Disciplined and helpful to classmates.'])[1 + pg_temp.hz(e.student_id::text || 'rk' || v_t::text, 5)],
          'working', case v_t when 1 then 110 else 105 end,
          'present', (case v_t when 1 then 110 else 105 end) - 3 - pg_temp.hz(e.student_id::text || 'pr' || v_t::text, 12)))
        from public.student_enrollment e where e.school_id = pg_temp.qa_id() and e.academic_year_id = v_py and e.section_id in (select section_id from _rs)
          and not exists (select 1 from exam.report_remark z where z.student_id = e.student_id and z.academic_year_id = v_py and z.term = v_t)));
  end loop;

  -- lock both terms of each section, then publish term 1, term 2 and the final result
  insert into exam.report_lock (school_id, academic_year_id, section_id, term, locked_by)
  select pg_temp.qa_id(), v_py, s.section_id, t.t, v_office from _rs s cross join (values (1::smallint), (2::smallint)) t(t)
   where not exists (select 1 from exam.report_lock l where l.section_id = s.section_id and l.academic_year_id = v_py and l.term = t.t);
  for r in select s.section_id, t.t from _rs s cross join (values (1::smallint), (2::smallint), (0::smallint)) t(t) order by 1, 2 loop
    if not exists (select 1 from exam.report_card c where c.section_id = r.section_id and c.academic_year_id = v_py and c.term = r.t and c.status = 'published') then
      v_n := v_n + public.publish_report_cards(r.section_id, v_py, r.t, null);
    end if;
  end loop;
  raise notice 'report cards published: %', v_n;
end $$;
select set_config('request.jwt.claims', '', true);
update comms.notification_outbox set processed_at = now(), sent = 0, error = 'qa-fill: seeded data, not sent' where school_id = pg_temp.qa_id() and processed_at is null;

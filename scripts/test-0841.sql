-- Self-test for 0841 (marks files follow every row rule). For students given a sign-in here, one of whose enrolments is
-- removed (so the view hides that section's marks), the file still equals what each reads from the view, and is not empty;
-- removing an enrolment, moving a student or adding an enrolment makes the file due. Rolled back.
begin;
set local statement_timeout = 0;
do $$
declare r record; v_view jsonb; v_file jsonb; v_bad int := 0; v_n int := 0; v_s bigint; v_hidden int := 0;
begin
  delete from app.result_file_due;
  -- 20 students with published marks in at least two sections, and no sign-in yet
  create temp table rf41 on commit drop as
    select st.id student_id, st.school_id, gen_random_uuid() uid,
           (select a.section_id from exam.mark m join exam.assessment a on a.id = m.assessment_id where m.student_id = st.id and a.is_published order by a.section_id limit 1) drop_section
    from public.student st
    where not exists (select 1 from public.person_membership pm where pm.student_id = st.id)
      and (select count(distinct a.section_id) from exam.mark m join exam.assessment a on a.id = m.assessment_id where m.student_id = st.id and a.is_published) >= 2
    order by random() limit 20;
  if (select count(*) from rf41) < 5 then raise exception 'FAIL too few students in two sections on this copy'; end if;
  insert into auth.users (id, email, aud, role) select uid, 'qa-0841-' || student_id || '@example.com', 'authenticated', 'authenticated' from rf41;
  insert into public.profile (id, role, full_name, school_id, student_id) select uid, 'student', 'QA 0841', school_id, student_id from rf41;
  delete from public.student_enrollment e using rf41 x where e.student_id = x.student_id and e.section_id = x.drop_section;
  if (select count(*) from app.result_file_due where student_id in (select student_id from rf41)) <> (select count(*) from rf41) then
    raise exception 'FAIL removing an enrolment did not make the files due'; end if;

  for r in select * from rf41 loop
    v_file := app.result_file_body(r.student_id) -> 'trend';
    perform set_config('request.jwt.claims', json_build_object('sub', r.uid, 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
    select coalesce(jsonb_agg(to_jsonb(t) order by t.assessed_on, t.assessment_id, t.subject_id), '[]'::jsonb) into v_view from (
      select subject_id, subject_name, subject_code, assessment_id, assessment_name, assessed_on, percent, delta, prev_percent, band,
             year_name, academic_year_id, is_current, term
      from exam.v_student_subject_trend where student_id = r.student_id) t;
    perform set_config('role', 'postgres', true);
    v_n := v_n + 1;
    if v_file is distinct from v_view or jsonb_array_length(v_view) = 0 then v_bad := v_bad + 1; end if;
    if exists (select 1 from jsonb_array_elements(v_file) x join exam.assessment a on a.id = (x->>'assessment_id')::bigint where a.section_id = r.drop_section) then
      v_hidden := v_hidden + 1; end if;
  end loop;
  if v_bad > 0 or v_hidden > 0 then raise exception 'FAIL % of % files differ from the view, % still show a removed section', v_bad, v_n, v_hidden; end if;

  -- moving a student, adding an enrolment
  delete from app.result_file_due;
  select student_id into v_s from rf41 limit 1;
  update public.student set school_id = school_id where id = v_s;
  if exists (select 1 from app.result_file_due) then raise exception 'FAIL an unchanged student made a file due'; end if;
  insert into public.student_enrollment (student_id, academic_year_id, section_id, school_id)
  select v_s, sec_y.academic_year_id, x.drop_section, x.school_id from rf41 x
    cross join lateral (select a.academic_year_id from exam.assessment a where a.section_id = x.drop_section limit 1) sec_y
   where x.student_id = v_s;
  if not exists (select 1 from app.result_file_due where student_id = v_s) then raise exception 'FAIL a new enrolment did not make the file due'; end if;
  raise notice 'test-0841 OK: % files equal the view with an enrolment removed; enrolment and school changes make files due', v_n;
end $$;
rollback;

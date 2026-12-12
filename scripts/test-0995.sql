-- Self-test for 0995 (attendance per session, topic taught, class average). Own sample school; rolled back.
--  * the student and a parent of the student get every lecture row with date, time, status and the topic the teacher logged;
--  * the class average is the pooled percentage of the section and course, with the student count; none for a group under 3;
--  * nobody else's record is returned; another student, a stranger and anon are refused.
begin;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
end $f$;
create or replace function pg_temp.sup() returns void language plpgsql as $f$ begin execute 'reset role'; perform set_config('request.jwt.claims', '', true); end $f$;
grant execute on function pg_temp.as_user(uuid), pg_temp.sup() to public;
do $t$
declare
  u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  sc bigint; yr bigint; cl bigint; sa bigint; sb bigint; subj bigint; subj2 bigint; s1 bigint; s2 bigint; s3 bigint; s4 bigint; s5 bigint; gd bigint; un bigint; tp1 bigint; tp2 bigint;
  stage_v public.nep_stage; j jsonb; k jsonb; ok boolean := false; d date := current_date - 3;
begin
  select e.enumlabel::public.nep_stage into stage_v from pg_enum e join pg_type ty on ty.oid = e.enumtypid where ty.typname = 'nep_stage' order by e.enumsortorder limit 1;
  insert into auth.users (id, email, aud, role) select x, 'qa-995-' || x || '@example.com', 'authenticated', 'authenticated' from unnest(array[u1, u2, ug, ux]) x;
  insert into public.school (name, slug, is_sample, institution_type) values ('QA 995 School', 'qa-995-' || substr(md5(random()::text), 1, 8), true, 'school') returning id into sc;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (sc, 'QA 995', current_date - 100, current_date + 250, true) returning id into yr;
  insert into public.class (school_id, name, level, stage) values (sc, 'QA 995 Class', 95, stage_v) returning id into cl;
  insert into public.section (school_id, class_id, name) values (sc, cl, 'A') returning id into sa;
  insert into public.section (school_id, class_id, name) values (sc, cl, 'B') returning id into sb;
  insert into public.subject (school_id, name, code) values (sc, 'QA Physics', 'QP995') returning id into subj;
  insert into public.subject (school_id, name, code) values (sc, 'QA Chemistry', 'QC995') returning id into subj2;
  insert into public.student (school_id, admission_no, full_name) values (sc, 'QA995-1', 'QA One') returning id into s1;
  insert into public.student (school_id, admission_no, full_name) values (sc, 'QA995-2', 'QA Two') returning id into s2;
  insert into public.student (school_id, admission_no, full_name) values (sc, 'QA995-3', 'QA Three') returning id into s3;
  insert into public.student (school_id, admission_no, full_name) values (sc, 'QA995-4', 'QA Four') returning id into s4;
  insert into public.student (school_id, admission_no, full_name) values (sc, 'QA995-5', 'QA Five') returning id into s5;
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id) values (sc, s1, yr, sa), (sc, s2, yr, sa), (sc, s3, yr, sa), (sc, s4, yr, sa), (sc, s5, yr, sb);
  insert into public.guardian (school_id, full_name, email) values (sc, 'QA Parent 995', 'qa-995-' || ug || '@example.com') returning id into gd;
  insert into public.guardian_student (school_id, guardian_id, student_id) values (sc, gd, s1);
  insert into public.profile (id, role, full_name, school_id, student_id) values (u1, 'student', 'QA One', sc, s1), (u2, 'student', 'QA Two', sc, s2);
  insert into public.profile (id, role, full_name, school_id, guardian_id) values (ug, 'guardian', 'QA Parent 995', sc, gd);
  insert into acad.timetable_period (school_id, period_no, label, start_time, end_time) values (sc, 1, 'P1', '09:00', '09:45'), (sc, 2, 'P2', '10:00', '10:45');
  insert into acad.syllabus_unit (school_id, subject_id, seq, title) values (sc, subj, 1, 'Light') returning id into un;
  insert into acad.syllabus_topic (school_id, unit_id, seq, title) values (sc, un, 1, 'Reflection') returning id into tp1;
  insert into acad.syllabus_topic (school_id, unit_id, seq, title) values (sc, un, 2, 'Refraction') returning id into tp2;
  -- Physics (section A): s1 present, absent, late, leave (3 of 4 count); s2 4 of 4; s3 2 of 4; s4 0 of 4  => class 9 of 16 = 56.3, 4 students.
  -- Chemistry (section A): only s1 and s2 marked => a group of 2: no class average.
  insert into acad.attendance_record (school_id, student_id, section_id, academic_year_id, on_date, period, subject_id, status)
    select sc, s.id, sa, yr, d - (p.n), 1, subj, (case s.id
        when s1 then (array['present', 'absent', 'late', 'present'])[p.n + 1] when s2 then 'present' when s3 then (array['present', 'present', 'absent', 'absent'])[p.n + 1] else 'absent' end)::attendance_status
      from unnest(array[s1, s2, s3, s4]) s(id), generate_series(0, 3) p(n);
  insert into acad.attendance_record (school_id, student_id, section_id, academic_year_id, on_date, period, subject_id, status)
    values (sc, s1, sa, yr, d, 2, subj2, 'present'), (sc, s2, sa, yr, d, 2, subj2, 'absent');
  -- another section's record for Physics must not enter the average
  insert into acad.attendance_record (school_id, student_id, section_id, academic_year_id, on_date, period, subject_id, status) values (sc, s5, sb, yr, d, 1, subj, 'present');
  insert into acad.lesson_log (school_id, academic_year_id, section_id, subject_id, on_date, period, topic_ids, summary) values (sc, yr, sa, subj, d, 1, array[tp1, tp2], 'Mirror ray diagrams');

  perform pg_temp.as_user(u1);
  j := public.my_course_sessions(s1);
  if jsonb_array_length(j -> 'courses') <> 2 or jsonb_array_length(j -> 'sessions') <> 5 then raise exception 'FAIL 1 shape %', j; end if;
  select e into k from jsonb_array_elements(j -> 'courses') e where e ->> 'subject' = 'QA Physics';
  if (k ->> 'held')::int <> 4 or (k ->> 'attended')::int <> 3 or (k ->> 'pct')::numeric <> 75.0 then raise exception 'FAIL 2 own percent %', k; end if;
  if (k ->> 'class_pct')::numeric <> 56.3 or (k ->> 'class_n')::int <> 4 then raise exception 'FAIL 3 class average %', k; end if;
  select e into k from jsonb_array_elements(j -> 'courses') e where e ->> 'subject' = 'QA Chemistry';
  if k ->> 'class_pct' is not null or k ->> 'class_n' is not null then raise exception 'FAIL 4 small group shows an average %', k; end if;
  select e into k from jsonb_array_elements(j -> 'sessions') e where (e ->> 'subject_id')::bigint = subj and (e ->> 'on_date')::date = d;
  if k ->> 'start' <> '09:00' or k ->> 'topic' <> 'Reflection, Refraction' or k ->> 'summary' <> 'Mirror ray diagrams' or k ->> 'status' <> 'present' then raise exception 'FAIL 5 session row %', k; end if;
  select e into k from jsonb_array_elements(j -> 'sessions') e where (e ->> 'subject_id')::bigint = subj and (e ->> 'on_date')::date = d - 1;
  if k ->> 'status' <> 'absent' or k ->> 'topic' is not null then raise exception 'FAIL 6 absent row %', k; end if;
  if (j::text) ~ 'QA Two|QA Three|QA Four' then raise exception 'FAIL 7 another student leaked'; end if;
  begin perform public.my_course_sessions(s2); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 8 a student read another student'; end if;
  perform pg_temp.sup();
  perform pg_temp.as_user(ug);
  if jsonb_array_length(public.my_course_sessions(s1) -> 'sessions') <> 5 then raise exception 'FAIL 9 parent'; end if;
  ok := false; begin perform public.my_course_sessions(s2); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 10 parent read a child that is not theirs'; end if;
  perform pg_temp.sup();
  perform pg_temp.as_user(ux);
  ok := false; begin perform public.my_course_sessions(s1); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 11 stranger'; end if;
  perform pg_temp.sup();
  if has_function_privilege('anon', 'public.my_course_sessions(bigint)', 'execute') then raise exception 'FAIL 12 anon'; end if;
  raise notice 'test-0995: ALL PASS';
end $t$;
rollback;

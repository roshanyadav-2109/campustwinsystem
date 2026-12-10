-- Self-test for 0984 (hall ticket held until course feedback is given). Rolled-back dry run; builds its own college, no sample data needed.
create function pg_temp.claims(p_uid uuid) returns text language sql as $$
  select jsonb_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text $$;
create function pg_temp.act(p_uid uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', pg_temp.claims(p_uid), true); perform set_config('request.headers', '{}', true); perform set_config('role', 'postgres', true); end $$;
create function pg_temp.rls(p_uid uuid) returns void language plpgsql as $$
begin perform pg_temp.act(p_uid); perform set_config('role', 'authenticated', true); end $$;
create function pg_temp.su() returns void language plpgsql as $$
begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '{}', true); end $$;
create function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;

do $$
declare
  c bigint; y bigint; sem bigint; d1 bigint; pg bigint; cl bigint; sec bigint; c1 bigint; pc1 bigint; sb1 bigint; ty bigint; ses bigint;
  s_iq bigint; s_t1 bigint; ttl_iq bigint; st bigint; we bigint; r record;
  u_iq uuid := gen_random_uuid(); u_t1 uuid := gen_random_uuid(); u_st uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, instance_id, aud, role)
  select u, 'qa-0984-' || k || '@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'
    from unnest(array[u_iq, u_t1, u_st]) with ordinality t(u, k);
  insert into public.school (name, slug, is_sample, institution_type) values ('Sample - QA 0984 College', 'sample-qa-0984-college', true, 'college') returning id into c;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (c, 'QA 0984', current_date - 60, current_date + 300, true) returning id into y;
  insert into public.semester (school_id, academic_year_id, kind, starts_on, ends_on, is_current) values (c, y, 'odd', current_date - 30, current_date + 90, true) returning id into sem;
  insert into public.department (school_id, code, name) values (c, 'QD1', 'QA Computing') returning id into d1;
  insert into public.programme (school_id, department_id, code, name, level, years, semesters) values (c, d1, 'QBCA', 'QA BCA', 'ug', 3, 6) returning id into pg;
  insert into public.class (school_id, name, level, stage, programme_id, year_no) values (c, 'QA BCA 1', 13, 'senior', pg, 1) returning id into cl;
  insert into public.section (school_id, class_id, name) values (c, cl, 'A') returning id into sec;
  insert into acad.course (school_id, department_id, code, name, credits) values (c, d1, 'QBCA101', 'QA Programming', 4) returning id into c1;
  insert into acad.programme_course (school_id, programme_id, course_id, semester_no) values (c, pg, c1, 1) returning id into pc1;
  insert into public.subject (school_id, name, code, course_id) values (c, 'QA Programming', 'QBCA101', c1) returning id into sb1;
  insert into public.staff (school_id, full_name, email, role) values (c, 'QA IQAC', 'qa-0984-iq@example.test', 'support') returning id into s_iq;
  insert into public.staff (school_id, full_name, email, role) values (c, 'QA Teacher One', 'qa-0984-t1@example.test', 'subject_teacher') returning id into s_t1;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (u_iq, 'staff', 'QA IQAC', c, s_iq), (u_t1, 'staff', 'QA Teacher One', c, s_t1);
  insert into public.position_title (school_id, name, access_type, scope_level) values (c, 'QA IQAC Coordinator', 'accreditation', 'campus') returning id into ttl_iq;
  insert into public.staff_position (school_id, staff_id, title_id, starts_on) values (c, s_iq, ttl_iq, current_date - 1);
  insert into public.student (school_id, admission_no, full_name) values (c, 'QA-984-1', 'QA Student') returning id into st;
  insert into public.profile (id, role, full_name, school_id, student_id) values (u_st, 'student', 'QA Student', c, st);
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no) values (c, st, y, sec, 1);
  insert into acad.course_registration (school_id, semester_id, student_id, programme_course_id, status) values (c, sem, st, pc1, 'registered');
  insert into public.teacher_allotment (school_id, staff_id, section_id, subject_id, academic_year_id) values (c, s_t1, sec, sb1, y);
  select id into ty from exam.assessment_type where school_id = c and code = 'annual';
  if ty is null then insert into exam.assessment_type (school_id, code, name) values (c, 'annual', 'Annual') returning id into ty; end if;
  insert into exam.exam_session (school_id, academic_year_id, name, term, assessment_type_id, kind, published_at)
  values (c, y, 'QA 0984 End Semester', 1, ty, 'regular', now()) returning id into ses;

  -- rule OFF (the default), an open end-semester window with feedback owed: no hold
  perform pg_temp.act(u_iq);
  perform public.cfb_save_settings(5, false, '["Explains clearly", "Prepared for class", "Overall teaching"]'::jsonb);
  we := public.cfb_save_window(jsonb_build_object('semester_id', sem, 'kind', 'end', 'opens_at', now() - interval '1 hour', 'closes_at', now() + interval '3 days'));
  perform public.cfb_open_window(we);
  perform pg_temp.act(u_st);
  select * into r from public.prepare_admit_cards(ses, sec, st);
  if r.withheld or r.verify_token is null then raise exception 'FAIL rule off but card held: %', r.reason; end if;

  -- rule ON, feedback pending: held with the reason, no token
  perform pg_temp.act(u_iq);
  perform public.cfb_save_settings(5, true, '["Explains clearly", "Prepared for class", "Overall teaching"]'::jsonb);
  perform pg_temp.act(u_st);
  select * into r from public.prepare_admit_cards(ses, sec, st);
  if not r.withheld or r.reason is distinct from 'Give your course feedback to download the hall ticket' or r.verify_token is not null or r.barred is not null then
    raise exception 'FAIL pending feedback not held: %', r; end if;

  -- feedback given: released
  perform public.cfb_submit(we, c1, s_t1, '{"1":5,"2":5,"3":5}', null);
  select * into r from public.prepare_admit_cards(ses, sec, st);
  if r.withheld or r.verify_token is null then raise exception 'FAIL feedback given but still held: %', r.reason; end if;

  perform pg_temp.su();
  raise notice 'test-0984 passed';
end $$;

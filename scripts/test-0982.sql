-- Self-test for 0982 (Course feedback: students rate each teacher of each registered course). Rolled-back dry run; raises on failure.
-- Builds its own data (no sample data needed): a college with two departments, one programme, one section of seven students,
-- course C1 (department D1) taught by T1 to the whole section and by T2 to lab batch B1 only (three students), course C2
-- (department D2) taught by TX; an IQAC coordinator, the HoD of D1; and a school (not offered).
-- Checks: who opens windows and sets rules, who should answer (registration + allotment + batch), answering once and only for
-- one's own teachers, anonymity (no student or time in the answers, no direct table access), scores hidden while open and
-- below the minimum, scopes (teacher own, HoD department, IQAC all), comments, the hall ticket rule, refresh, grants.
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
  c bigint; sch bigint; y bigint; sem bigint; d1 bigint; d2 bigint; pg bigint; cl bigint; sec bigint; c1 bigint; c2 bigint; pc1 bigint; pc2 bigint; sb1 bigint; sb2 bigint;
  ttl_iq bigint; ttl_hod bigint; s_iq bigint; s_hod bigint; s_t1 bigint; s_t2 bigint; s_tx bigint; s_g bigint;
  u_iq uuid := gen_random_uuid(); u_hod uuid := gen_random_uuid(); u_t1 uuid := gen_random_uuid(); u_t2 uuid := gen_random_uuid(); u_tx uuid := gen_random_uuid(); u_g uuid := gen_random_uuid();
  u_st uuid[] := array[gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid()];
  st bigint[] := '{}'; v bigint; i int; wm bigint; we bigint; n int; r text; j jsonb; rw jsonb; ys bigint; gst bigint; u_gst uuid := gen_random_uuid();
  all5 jsonb; all4 jsonb; all3 jsonb; q int;
begin
  insert into auth.users (id, email, instance_id, aud, role)
  select u, 'qa-0982-' || k || '@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'
    from unnest(array[u_iq, u_hod, u_t1, u_t2, u_tx, u_g, u_gst] || u_st) with ordinality t(u, k);

  -- ---- a college
  insert into public.school (name, slug, is_sample, institution_type) values ('Sample - QA 0982 College', 'sample-qa-0982-college', true, 'college') returning id into c;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (c, 'QA 0982', current_date - 60, current_date + 300, true) returning id into y;
  insert into public.semester (school_id, academic_year_id, kind, starts_on, ends_on, is_current) values (c, y, 'odd', current_date - 30, current_date + 90, true) returning id into sem;
  insert into public.department (school_id, code, name) values (c, 'QD1', 'QA Computing') returning id into d1;
  insert into public.department (school_id, code, name) values (c, 'QD2', 'QA Maths') returning id into d2;
  insert into public.programme (school_id, department_id, code, name, level, years, semesters) values (c, d1, 'QBCA', 'QA BCA', 'ug', 3, 6) returning id into pg;
  insert into public.class (school_id, name, level, stage, programme_id, year_no) values (c, 'QA BCA 1', 13, 'senior', pg, 1) returning id into cl;
  insert into public.section (school_id, class_id, name) values (c, cl, 'A') returning id into sec;
  insert into acad.course (school_id, department_id, code, name, credits) values (c, d1, 'QBCA101', 'QA Programming', 4) returning id into c1;
  insert into acad.course (school_id, department_id, code, name, credits) values (c, d2, 'QMAT101', 'QA Maths One', 4) returning id into c2;
  insert into acad.programme_course (school_id, programme_id, course_id, semester_no) values (c, pg, c1, 1) returning id into pc1;
  insert into acad.programme_course (school_id, programme_id, course_id, semester_no) values (c, pg, c2, 1) returning id into pc2;
  insert into public.subject (school_id, name, code, course_id) values (c, 'QA Programming', 'QBCA101', c1) returning id into sb1;
  insert into public.subject (school_id, name, code, course_id) values (c, 'QA Maths One', 'QMAT101', c2) returning id into sb2;

  insert into public.staff (school_id, full_name, email, role) values (c, 'QA IQAC', 'qa-0982-iq@example.test', 'support') returning id into s_iq;
  insert into public.staff (school_id, full_name, email, role) values (c, 'QA HoD', 'qa-0982-hod@example.test', 'subject_teacher') returning id into s_hod;
  insert into public.staff (school_id, full_name, email, role) values (c, 'QA Teacher One', 'qa-0982-t1@example.test', 'subject_teacher') returning id into s_t1;
  insert into public.staff (school_id, full_name, email, role) values (c, 'QA Teacher Two', 'qa-0982-t2@example.test', 'subject_teacher') returning id into s_t2;
  insert into public.staff (school_id, full_name, email, role) values (c, 'QA Teacher Maths', 'qa-0982-tx@example.test', 'subject_teacher') returning id into s_tx;
  insert into public.profile (id, role, full_name, school_id, staff_id) values
    (u_iq, 'staff', 'QA IQAC', c, s_iq), (u_hod, 'staff', 'QA HoD', c, s_hod), (u_t1, 'staff', 'QA Teacher One', c, s_t1),
    (u_t2, 'staff', 'QA Teacher Two', c, s_t2), (u_tx, 'staff', 'QA Teacher Maths', c, s_tx);
  insert into public.position_title (school_id, name, access_type, scope_level) values (c, 'QA IQAC Coordinator', 'accreditation', 'campus') returning id into ttl_iq;
  insert into public.position_title (school_id, name, access_type, scope_level) values (c, 'QA Head of Department', 'dept_head', 'department') returning id into ttl_hod;
  insert into public.staff_position (school_id, staff_id, title_id, starts_on) values (c, s_iq, ttl_iq, current_date - 1);
  insert into public.staff_position (school_id, staff_id, title_id, department_id, starts_on) values (c, s_hod, ttl_hod, d1, current_date - 1);

  for i in 1 .. 7 loop
    insert into public.student (school_id, admission_no, full_name) values (c, 'QA-951-' || i, 'QA Student ' || i) returning id into v;
    st := st || v;
    insert into public.profile (id, role, full_name, school_id, student_id) values (u_st[i], 'student', 'QA Student ' || i, c, v);
    insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no) values (c, v, y, sec, i);
  end loop;
  -- students 1-6 registered for both courses this semester; student 7 registers late
  insert into acad.course_registration (school_id, semester_id, student_id, programme_course_id, status)
  select c, sem, s, p, 'registered' from unnest(st[1:6]) s cross join unnest(array[pc1, pc2]) p;
  insert into public.section_batch_member (school_id, section_id, label, student_id) select c, sec, 'B1', s from unnest(st[1:3]) s;
  insert into public.teacher_allotment (school_id, staff_id, section_id, subject_id, academic_year_id) values (c, s_t1, sec, sb1, y), (c, s_tx, sec, sb2, y);
  insert into public.teacher_allotment (school_id, staff_id, section_id, subject_id, academic_year_id, component, batch) values (c, s_t2, sec, sb1, y, 'practical', 'B1');

  -- ---- a school (not offered)
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0982 School', 'sample-qa-0982-school', true) returning id into sch;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (sch, 'QA 0982', current_date - 60, current_date + 300, true) returning id into ys;
  insert into public.staff (school_id, full_name, email, role) values (sch, 'QA School Head', 'qa-0982-g@example.test', 'principal') returning id into s_g;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (u_g, 'staff', 'QA School Head', sch, s_g);
  insert into public.student (school_id, admission_no, full_name) values (sch, 'QA-951-S', 'QA School Student') returning id into gst;
  insert into public.profile (id, role, full_name, school_id, student_id) values (u_gst, 'student', 'QA School Student', sch, gst);

  -- ===================================================================================== schools: not offered
  perform pg_temp.act(u_g);
  r := pg_temp.try('select public.cfb_windows()');
  if r not like '%colleges and universities%' then raise exception 'FAIL school head opened course feedback: %', r; end if;
  r := pg_temp.try($q$select public.cfb_save_window('{"semester_id":1,"kind":"mid","opens_at":"2026-01-01","closes_at":"2026-01-02"}')$q$);
  if r not like '%Only the IQAC%' then raise exception 'FAIL school head saved a window: %', r; end if;
  perform pg_temp.act(u_gst);
  r := pg_temp.try('select public.cfb_my()');
  if r not like '%college and university students%' then raise exception 'FAIL school student: %', r; end if;

  -- ===================================================================================== settings (IQAC only)
  perform pg_temp.act(u_t1);
  r := pg_temp.try('select public.cfb_save_settings(5, true, ''[]''::jsonb)');
  if r not like '%Only the IQAC%' then raise exception 'FAIL teacher changed settings: %', r; end if;
  if (public.cfb_settings() ->> 'can_edit')::boolean then raise exception 'FAIL teacher can_edit'; end if;
  perform pg_temp.act(u_iq);
  j := public.cfb_settings();
  if not (j ->> 'can_edit')::boolean or not (j ->> 'default_questions')::boolean or jsonb_array_length(j -> 'questions') <> 9 or (j ->> 'min_responses')::int <> 5 then
    raise exception 'FAIL default settings: %', j; end if;
  r := pg_temp.try('select public.cfb_save_settings(2, false, ''[]''::jsonb)');
  if r not like '%between 3 and 50%' then raise exception 'FAIL minimum 2 accepted: %', r; end if;
  -- own set of three questions, then back to the default by saving the default list
  perform public.cfb_save_settings(5, true, '["Explains clearly", "Prepared for class", "Overall teaching"]'::jsonb);
  j := public.cfb_settings();
  if (j ->> 'default_questions')::boolean or jsonb_array_length(j -> 'questions') <> 3 or not (j ->> 'hall_ticket_rule')::boolean then raise exception 'FAIL own questions: %', j; end if;
  all5 := '{"1":5,"2":5,"3":5}'; all4 := '{"1":4,"2":4,"3":4}'; all3 := '{"1":3,"2":3,"3":3}';

  -- ===================================================================================== windows
  perform pg_temp.act(u_t1);
  r := pg_temp.try(format($q$select public.cfb_save_window('{"semester_id":%s,"kind":"mid","opens_at":"%s","closes_at":"%s"}')$q$, sem, now() - interval '1 hour', now() + interval '3 days'));
  if r not like '%Only the IQAC%' then raise exception 'FAIL teacher opened a window: %', r; end if;
  perform pg_temp.act(u_iq);
  wm := public.cfb_save_window(jsonb_build_object('semester_id', sem, 'kind', 'mid', 'opens_at', now() - interval '1 hour', 'closes_at', now() + interval '3 days'));
  r := pg_temp.try(format($q$select public.cfb_save_window('{"semester_id":%s,"kind":"mid","opens_at":"%s","closes_at":"%s"}')$q$, sem, now(), now() + interval '1 day'));
  if r not like '%already has a mid-semester%' then raise exception 'FAIL second mid window: %', r; end if;
  r := pg_temp.try(format($q$select public.cfb_save_window('{"semester_id":%s,"kind":"end","opens_at":"%s","closes_at":"%s"}')$q$, sem, now(), now() - interval '1 day'));
  if r not like '%close after it opens%' then raise exception 'FAIL closing before opening: %', r; end if;
  -- a draft is not shown to students
  perform pg_temp.act(u_st[1]);
  if jsonb_array_length(public.cfb_my() -> 'windows') <> 0 then raise exception 'FAIL draft shown to a student'; end if;
  perform pg_temp.act(u_iq);
  n := public.cfb_open_window(wm);
  -- 6 students x T1 (C1) + 3 batch students x T2 (C1) + 6 students x TX (C2) = 15
  if n <> 15 then raise exception 'FAIL due rows on opening: % (wanted 15)', n; end if;
  perform pg_temp.su();
  if exists (select 1 from acad.cfb_due where window_id = wm and staff_id = s_t2 and student_id <> all(st[1:3])) then raise exception 'FAIL batch teacher rated by a student outside the batch'; end if;
  if exists (select 1 from acad.cfb_due where window_id = wm and student_id = st[7]) then raise exception 'FAIL unregistered student asked'; end if;
  if (select questions from acad.cfb_window where id = wm) <> '[{"k":"1","prompt":"Explains clearly"},{"k":"2","prompt":"Prepared for class"},{"k":"3","prompt":"Overall teaching"}]'::jsonb then
    raise exception 'FAIL questions not copied into the window'; end if;
  -- a late registration is picked up by refresh
  insert into acad.course_registration (school_id, semester_id, student_id, programme_course_id, status) values (c, sem, st[7], pc1, 'registered');
  perform pg_temp.act(u_iq);
  n := public.cfb_refresh_window(wm);
  if n <> 1 then raise exception 'FAIL refresh added % rows (wanted 1)', n; end if;

  -- ===================================================================================== students answer
  perform pg_temp.act(u_st[1]);
  j := public.cfb_my();
  if jsonb_array_length(j -> 'windows') <> 1 or jsonb_array_length(j -> 'windows' -> 0 -> 'items') <> 3 or not (j ->> 'hall_ticket_rule')::boolean then raise exception 'FAIL student 1 list: %', j; end if;
  perform public.cfb_submit(wm, c1, s_t1, all5, 'Clear and patient');
  r := pg_temp.try(format('select public.cfb_submit(%s, %s, %s, %L::jsonb)', wm, c1, s_t1, all5));
  if r not like '%already rated%' then raise exception 'FAIL rated twice: %', r; end if;
  r := pg_temp.try(format('select public.cfb_submit(%s, %s, %s, %L::jsonb)', wm, c2, s_tx, '{"1":5,"2":5}'));
  if r not like '%every question%' then raise exception 'FAIL missing question accepted: %', r; end if;
  r := pg_temp.try(format('select public.cfb_submit(%s, %s, %s, %L::jsonb)', wm, c2, s_tx, '{"1":6,"2":5,"3":5}'));
  if r not like '%every question%' then raise exception 'FAIL rating 6 accepted: %', r; end if;
  perform pg_temp.act(u_st[4]);
  r := pg_temp.try(format('select public.cfb_submit(%s, %s, %s, %L::jsonb)', wm, c1, s_t2, all5));
  if r not like '%not in your feedback list%' then raise exception 'FAIL student outside the batch rated T2: %', r; end if;
  perform pg_temp.act(u_t1);
  r := pg_temp.try(format('select public.cfb_submit(%s, %s, %s, %L::jsonb)', wm, c1, s_t1, all5));
  if r not like '%Only the student%' then raise exception 'FAIL a teacher answered: %', r; end if;

  -- anonymity: the answers carry no student and no time; nobody reads the tables directly
  perform pg_temp.su();
  if exists (select 1 from information_schema.columns where table_schema = 'acad' and table_name = 'cfb_answer'
              and (column_name ilike '%student%' or column_name ilike '%user%' or data_type like 'timestamp%' or data_type = 'date' or column_name ilike '%at')) then
    raise exception 'FAIL cfb_answer has a person or time column'; end if;
  if (select data_type from information_schema.columns where table_schema = 'acad' and table_name = 'cfb_answer' and column_name = 'id') <> 'uuid' then raise exception 'FAIL answer id is not random'; end if;
  perform pg_temp.rls(u_iq);
  r := pg_temp.try('select count(*) from acad.cfb_answer');
  if r not like '%permission denied%' then raise exception 'FAIL IQAC read answers directly: %', r; end if;
  r := pg_temp.try('select count(*) from acad.cfb_due');
  if r not like '%permission denied%' then raise exception 'FAIL IQAC read who answered directly: %', r; end if;
  perform pg_temp.rls(u_st[1]);
  r := pg_temp.try(format('insert into acad.cfb_answer (school_id, window_id, course_id, staff_id, ratings) values (%s, %s, %s, %s, ''{}'')', c, wm, c1, s_t1));
  if r not like '%permission denied%' then raise exception 'FAIL student wrote an answer directly: %', r; end if;
  perform pg_temp.su();

  -- ===================================================================================== hall ticket rule: only an open END window counts
  perform pg_temp.act(u_st[1]);
  if public.cfb_hall_ticket_hold(st[1]) is not null then raise exception 'FAIL mid-semester window held the hall ticket'; end if;
  perform pg_temp.act(u_iq);
  we := public.cfb_save_window(jsonb_build_object('semester_id', sem, 'kind', 'end', 'opens_at', now() - interval '1 hour', 'closes_at', now() + interval '3 days'));
  perform public.cfb_open_window(we);
  perform pg_temp.act(u_st[1]);
  r := public.cfb_hall_ticket_hold(st[1]);
  if r is distinct from 'Give your course feedback first (3 left)' then raise exception 'FAIL hall ticket hold: %', r; end if;
  if public.cfb_hall_ticket_hold(st[2]) is not null then raise exception 'FAIL student read another student''s hold'; end if;
  perform pg_temp.act(u_iq);
  if public.cfb_remind(we) <> 7 then raise exception 'FAIL reminders (7 students owe feedback)'; end if;

  -- end window: T1 gets five answers (5,4,3,4,4 -> 4.00), T2 gets three (under the minimum), TX one
  for i in 1 .. 5 loop
    perform pg_temp.act(u_st[i]);
    perform public.cfb_submit(we, c1, s_t1, case i when 1 then all5 when 3 then all3 else all4 end, case when i <= 2 then 'Comment ' || i end);
    if i <= 3 then perform public.cfb_submit(we, c1, s_t2, all4); end if;
  end loop;
  perform pg_temp.act(u_st[6]); perform public.cfb_submit(we, c2, s_tx, all3);
  perform pg_temp.act(u_st[1]);
  r := public.cfb_hall_ticket_hold(st[1]);
  if r is distinct from 'Give your course feedback first (1 left)' then raise exception 'FAIL hold after answering two: %', r; end if;

  -- while open: counts only, no scores (even with five answers)
  perform pg_temp.act(u_t1);
  j := public.cfb_report(we);
  if jsonb_array_length(j -> 'rows') <> 1 then raise exception 'FAIL teacher sees % rows (wanted own 1)', jsonb_array_length(j -> 'rows'); end if;
  rw := j -> 'rows' -> 0;
  if (rw ->> 'shown')::boolean or rw -> 'average' <> 'null'::jsonb or (rw ->> 'done')::int <> 5 or (rw ->> 'due')::int <> 7 then raise exception 'FAIL open window rw: %', rw; end if;
  r := pg_temp.try(format('select public.cfb_comments(%s, %s, %s)', we, c1, s_t1));
  if r not like '%after the window closes%' then raise exception 'FAIL comments while open: %', r; end if;
  r := pg_temp.try(format('select public.cfb_close_window(%s)', we));
  if r not like '%Only the IQAC%' then raise exception 'FAIL teacher closed: %', r; end if;

  perform pg_temp.act(u_iq);
  perform public.cfb_close_window(we);
  r := pg_temp.try(format('select public.cfb_delete_window(%s)', we));
  if r not like '%close it instead%' then raise exception 'FAIL deleted a window with answers: %', r; end if;
  perform pg_temp.act(u_st[6]);
  r := pg_temp.try(format('select public.cfb_submit(%s, %s, %s, %L::jsonb)', we, c1, s_t1, all5));
  if r not like '%not open%' and r not like '%closed%' then raise exception 'FAIL answered after closing: %', r; end if;

  -- after closing: T1 (5 answers) shown, own rw only, average 4.00, two comments; T2 (3) hidden
  perform pg_temp.act(u_t1);
  j := public.cfb_report(we); rw := j -> 'rows' -> 0;
  if jsonb_array_length(j -> 'rows') <> 1 or not (rw ->> 'shown')::boolean or (rw ->> 'average')::numeric <> 4.00 or (rw ->> 'answers')::int <> 5
     or (rw -> 'by_question' ->> '3')::numeric <> 4.00 or (rw ->> 'comment_count')::int <> 2 then raise exception 'FAIL teacher own result: %', rw; end if;
  if jsonb_array_length(j -> 'sections') <> 0 then raise exception 'FAIL teacher sees section response rates'; end if;
  j := public.cfb_comments(we, c1, s_t1);
  if jsonb_array_length(j) <> 2 then raise exception 'FAIL comments: %', j; end if;
  r := pg_temp.try(format('select public.cfb_comments(%s, %s, %s)', we, c1, s_t2));
  if r not like '%could not be found%' then raise exception 'FAIL T1 read T2 comments: %', r; end if;
  perform pg_temp.act(u_t2);
  rw := public.cfb_report(we) -> 'rows' -> 0;
  if (rw ->> 'shown')::boolean or rw -> 'average' <> 'null'::jsonb or (rw ->> 'done')::int <> 3 then raise exception 'FAIL under-minimum rw shown: %', rw; end if;
  r := pg_temp.try(format('select public.cfb_comments(%s, %s, %s)', we, c1, s_t2));
  if r not like '%Too few answers%' then raise exception 'FAIL comments under the minimum: %', r; end if;
  -- HoD of D1: both C1 teachers, not C2; IQAC: all three plus section rates
  perform pg_temp.act(u_hod);
  j := public.cfb_report(we);
  if jsonb_array_length(j -> 'rows') <> 2 or exists (select 1 from jsonb_array_elements(j -> 'rows') x where (x ->> 'course_id')::bigint <> c1) then raise exception 'FAIL HoD rows: %', j -> 'rows'; end if;
  if jsonb_array_length(public.cfb_windows() -> 'windows') <> 2 then raise exception 'FAIL HoD windows'; end if;
  perform pg_temp.act(u_tx);
  j := public.cfb_report(we);
  if jsonb_array_length(j -> 'rows') <> 1 or (j -> 'rows' -> 0 ->> 'course_id')::bigint <> c2 or (j -> 'rows' -> 0 ->> 'shown')::boolean then raise exception 'FAIL maths teacher rows: %', j -> 'rows'; end if;
  perform pg_temp.act(u_iq);
  j := public.cfb_report(we);
  if jsonb_array_length(j -> 'rows') <> 3 or jsonb_array_length(j -> 'sections') <> 1 or (j -> 'sections' -> 0 ->> 'students')::int <> 7 then raise exception 'FAIL IQAC report: %', j; end if;
  -- student 1-3 finished (T1 + T2 + nothing else in C2? no: C2 still owed) -> nobody finished everything except none
  if (j -> 'sections' -> 0 ->> 'finished')::int <> 0 then raise exception 'FAIL finished count: %', j -> 'sections'; end if;
  j := public.cfb_windows();
  if jsonb_array_length(j -> 'windows') <> 2 or jsonb_array_length(j -> 'semesters') < 1 or not (j ->> 'can_run')::boolean then raise exception 'FAIL IQAC windows: %', j; end if;
  -- students cannot read reports
  perform pg_temp.act(u_st[1]);
  r := pg_temp.try(format('select public.cfb_report(%s)', we));
  if r not like '%could not be found%' then raise exception 'FAIL student read the report: %', r; end if;
  r := pg_temp.try('select public.cfb_windows()');
  if r not like '%Only staff%' then raise exception 'FAIL student read windows: %', r; end if;
  -- another college cannot see this one
  perform pg_temp.act(u_g);
  r := pg_temp.try(format('select public.cfb_report(%s)', we));
  if r not like '%colleges and universities%' and r not like '%could not be found%' then raise exception 'FAIL other institution read the report: %', r; end if;
  perform pg_temp.su();

  -- ===================================================================================== grants
  if exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
              where (s.nspname = 'public' and p.proname like 'cfb\_%' or s.nspname = 'app' and p.proname like '\_cfb\_%')
                and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('public', p.oid, 'execute'))) then
    raise exception 'FAIL a course feedback function is open to anon or public'; end if;
  if exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
              where s.nspname = 'app' and p.proname like '\_cfb\_%' and has_function_privilege('authenticated', p.oid, 'execute')) then
    raise exception 'FAIL an internal course feedback helper is open to signed-in people'; end if;
  raise notice 'test-0982 passed';
end $$;

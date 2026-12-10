-- Self-test for 0971 (Issues page, "why can't they see it" checker, Send to owner). Rolled back; raises on failure.
--  A. the head's checker on marks: not entered (teacher named, Send to the teacher), submitted but not released (Send to exams);
--     no mark value anywhere in the answer;
--  B. attendance not marked; fee bills none; certificate without a linked Desk (fix: campus links); timetable empty;
--     a staff member's HR access: campus not linked; a parent not linked to the child;
--  C. Send to owner reaches the teacher (one notice); a teacher cannot use the checker, the issues or send;
--  D. the Issues page lists marks submitted 7+ days ago and the section with marks missing 14+ days after the test;
--     another institution's head sees none of it; internal helpers closed.
do $t$
declare
  uh uuid := gen_random_uuid(); ut uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  sc bigint; oc uuid; sx bigint; ox uuid; yr bigint; cls bigint; sec bigint; sub bigint; aty bigint; a1 bigint; a2 bigint;
  stu bigint; stu2 bigint; gd bigint; st_h bigint; st_t bigint; st_x bigint; j jsonb; n int;
begin
  insert into auth.users (id, email, aud, role, last_sign_in_at) values
    (uh, 'qa-971-h-' || uh || '@example.com', 'authenticated', 'authenticated', now()), (ut, 'qa-971-t-' || ut || '@example.com', 'authenticated', 'authenticated', now()),
    (ux, 'qa-971-x-' || ux || '@example.com', 'authenticated', 'authenticated', now());
  insert into public.school (name, slug, is_sample) values ('QA 971 School', 'qa-971-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into sc, oc;
  insert into public.school (name, slug, is_sample) values ('QA 971 Other', 'qa-971-x' || substr(md5(random()::text), 1, 8), true) returning id, org_id into sx, ox;
  insert into public.staff (school_id, full_name, role) values (sc, 'QA 971 Head', 'principal') returning id into st_h;
  insert into public.staff (school_id, full_name, role) values (sc, 'QA 971 Teacher', 'subject_teacher') returning id into st_t;
  insert into public.staff (school_id, full_name, role) values (sx, 'QA 971 Other Head', 'principal') returning id into st_x;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (uh, 'staff', 'QA 971 Head', sc, st_h), (ut, 'staff', 'QA 971 Teacher', sc, st_t),
    (ux, 'staff', 'QA 971 Other Head', sx, st_x);
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (sc, 'QA 971', current_date - 100, current_date + 200, true) returning id into yr;
  insert into public.class (school_id, name, level, stage) values (sc, 'QA 971 Class 8', 8, 'middle') returning id into cls;
  insert into public.section (school_id, class_id, name) values (sc, cls, 'B') returning id into sec;
  insert into public.subject (school_id, code, name) values (sc, 'QA971M', 'QA 971 Maths') returning id into sub;
  insert into public.student (school_id, full_name, admission_no) values (sc, 'QA 971 Student', 'QA9711') returning id into stu;
  insert into public.student (school_id, full_name, admission_no) values (sc, 'QA 971 Other Kid', 'QA9712') returning id into stu2;
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, status) values (sc, stu, yr, sec, 'active'), (sc, stu2, yr, sec, 'active');
  insert into public.guardian (school_id, full_name) values (sc, 'QA 971 Parent') returning id into gd;
  insert into public.guardian_student (school_id, guardian_id, student_id) values (sc, gd, stu2);
  insert into public.teacher_allotment (school_id, staff_id, section_id, subject_id, academic_year_id) values (sc, st_t, sec, sub, yr);
  insert into exam.assessment_type (school_id, code, name) values (sc, 'QA971', 'QA 971 Unit test') returning id into aty;
  -- a1: submitted 10 days ago, not released; a2: a draft 20 days after the test with no marks
  insert into exam.assessment (school_id, assessment_type_id, subject_id, section_id, academic_year_id, name, assessed_on, max_marks, approval, submitted_by, submitted_at)
  values (sc, aty, sub, sec, yr, 'QA 971 Unit 1', current_date - 12, 20, 'submitted', st_t, now() - interval '10 days') returning id into a1;
  insert into exam.assessment (school_id, assessment_type_id, subject_id, section_id, academic_year_id, name, assessed_on, max_marks)
  values (sc, aty, sub, sec, yr, 'QA 971 Unit 2', current_date - 20, 20) returning id into a2;
  insert into exam.mark (school_id, assessment_id, student_id, marks_obtained, entered_by) values (sc, a1, stu2, 13.75, st_t);

  -- A. marks
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  j := public.it_check('marks', 'student', stu, jsonb_build_object('subject_id', sub));
  if j ->> 'ok' is null or j ->> 'verdict' <> 'blocked' then raise exception '0971 A1 %', j; end if;
  if not exists (select 1 from jsonb_array_elements(j -> 'checks') c where c ->> 'key' = 'entered:' || a1 and c ->> 'ok' = 'false'
                   and c -> 'action' -> 'owner' ->> 'id' = st_t::text) then raise exception '0971 A2 not-entered check %', j; end if;
  if not exists (select 1 from jsonb_array_elements(j -> 'checks') c where c ->> 'key' = 'released:' || a1 and c ->> 'ok' = 'false'
                   and c -> 'action' -> 'owner' ->> 'role' = 'exams') then raise exception '0971 A3 release check %', j; end if;
  j := public.it_check('marks', 'student', stu2, jsonb_build_object('assessment_id', a1));
  if not exists (select 1 from jsonb_array_elements(j -> 'checks') c where c ->> 'key' = 'entered:' || a1 and c ->> 'ok' = 'true' and c ->> 'why' like '%QA 971 Teacher%') then
    raise exception '0971 A4 entered by %', j; end if;
  if j::text like '%13.75%' then raise exception '0971 A5 the mark value leaked'; end if;

  -- B. the other kinds
  j := public.it_check('attendance', 'student', stu, jsonb_build_object('date', current_date - 1));
  if not exists (select 1 from jsonb_array_elements(j -> 'checks') c where c ->> 'key' = 'marked' and c ->> 'ok' = 'false') then raise exception '0971 B1 %', j; end if;
  j := public.it_check('fees', 'student', stu, '{}');
  if not exists (select 1 from jsonb_array_elements(j -> 'checks') c where c ->> 'key' = 'bills' and c ->> 'ok' = 'false') then raise exception '0971 B2 %', j; end if;
  j := public.it_check('certificate', 'student', stu, '{}');
  if not exists (select 1 from jsonb_array_elements(j -> 'checks') c where c ->> 'key' = 'desk' and c -> 'action' ->> 'area' = 'campus_links') then raise exception '0971 B3 %', j; end if;
  j := public.it_check('timetable', 'student', stu, '{}');
  if not exists (select 1 from jsonb_array_elements(j -> 'checks') c where c ->> 'key' = 'slots' and c ->> 'ok' = 'false') then raise exception '0971 B4 %', j; end if;
  j := public.it_check('product', 'staff', st_t, '{"product":"hr"}');
  if not exists (select 1 from jsonb_array_elements(j -> 'checks') c where c ->> 'key' = 'link' and c ->> 'ok' = 'false') then raise exception '0971 B5 %', j; end if;
  j := public.it_check('marks', 'guardian', gd, jsonb_build_object('student_id', stu, 'subject_id', sub));
  if not exists (select 1 from jsonb_array_elements(j -> 'checks') c where c ->> 'key' = 'child' and c ->> 'ok' = 'false') then raise exception '0971 B6 %', j; end if;
  if public.it_check('product', 'student', stu, '{}') ->> 'error' is null then raise exception '0971 B7 staff check on a student'; end if;

  -- C. send to owner
  j := public.it_send_to_owner(oc, jsonb_build_object('kind', 'staff', 'id', st_t), 'Marks of QA 971 Student, Unit 2', 'Not entered.');
  if (j ->> 'sent')::int is distinct from 1 then raise exception '0971 C1 send %', j; end if;
  j := public.it_send_to_owner(oc, jsonb_build_object('kind', 'staff', 'id', st_x), 'Someone elsewhere', '');
  if j ->> 'error' is null then raise exception '0971 C2 sent to another institution''s staff'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ut, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if public.it_check('marks', 'student', stu, jsonb_build_object('subject_id', sub)) ->> 'error' is null then raise exception '0971 C3 a teacher used the checker'; end if;
  if public.it_issues(oc) ->> 'error' is null then raise exception '0971 C4 a teacher sees issues'; end if;
  if public.it_send_to_owner(oc, jsonb_build_object('kind', 'role', 'role', 'head'), 'Hello', '') ->> 'error' is null then raise exception '0971 C5 a teacher sent'; end if;
  reset role;

  -- D. issues
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  j := public.it_issues(oc);
  if not exists (select 1 from jsonb_array_elements(j -> 'rows') r where r ->> 'key' = 'results_unreleased' and (r ->> 'count')::int >= 1) then raise exception '0971 D1 %', j; end if;
  if not exists (select 1 from jsonb_array_elements(j -> 'rows') r where r ->> 'key' = 'marks_missing' and (r ->> 'count')::int = 1 and r ->> 'detail' like '%Class 8 B%') then
    raise exception '0971 D2 %', j; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  j := public.it_issues(ox);
  if exists (select 1 from jsonb_array_elements(j -> 'rows') r where r ->> 'key' in ('results_unreleased', 'marks_missing')) then raise exception '0971 D3 other institution sees it %', j; end if;
  if public.it_check('marks', 'student', stu, jsonb_build_object('subject_id', sub)) ->> 'error' is null then raise exception '0971 D4 other institution checked our student'; end if;
  reset role;
  if has_function_privilege('authenticated', 'core.it_issues_for(uuid)', 'execute')
     or has_function_privilege('authenticated', 'core._it_chk_marks(bigint,jsonb,jsonb)', 'execute')
     or has_function_privilege('anon', 'public.it_check(text,text,bigint,jsonb)', 'execute') then
    raise exception '0971 D5 functions open';
  end if;
  raise notice 'test-0971: ALL PASS';
end $t$;

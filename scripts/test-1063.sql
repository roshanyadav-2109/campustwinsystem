-- Self-test for 1063 (Activity: own history, who sees whom, IP on sign-ins only). Rolled-back dry run; raises on failure.
do $$
declare
  v_school bigint; v_admin uuid; v_teacher uuid; v_s1 uuid; v_s2 uuid; v_parent uuid; v_child uuid; v_it uuid; v_it_staff bigint;
  v_other uuid; v_email text; n int; ok boolean;
begin
  -- a school with an Eternity account, class teachers, and students and parents who have accounts
  select s.id into v_school
    from public.school s join core.organisation o on o.id = s.org_id join core.institution_account a on a.id = o.account_id
   where s.institution_type = 'school'
     and exists (select 1 from public.person_membership m where m.school_id = s.id and m.role = 'student')
     and exists (select 1 from public.person_membership m where m.school_id = s.id and m.role = 'guardian')
   order by (select count(*) from public.person_membership m where m.school_id = s.id) desc limit 1;
  if v_school is null then raise exception 'FAIL setup: no school with accounts'; end if;
  -- its main admin, for this test: an office person who signs in here
  select mt.user_id into v_admin
    from public.staff st join public.person_membership mt on mt.staff_id = st.id and mt.role = 'staff' and mt.school_id = st.school_id
    join public.profile p on p.id = mt.user_id and p.school_id = st.school_id and p.role = 'staff'
   where st.school_id = v_school and st.role = 'office' and not st.erp_coordinator limit 1;
  if v_admin is null then raise exception 'FAIL setup: no office person to make main admin'; end if;
  update core.institution_account a set main_admin_user_id = v_admin
    from public.school s join core.organisation o on o.id = s.org_id where s.id = v_school and a.id = o.account_id;

  -- a plain class teacher (not head, office, IT or main admin) and a student of their section this year
  select mt.user_id, ms.user_id into v_teacher, v_s1
    from public.teacher_allotment ta
    join public.academic_year y on y.id = ta.academic_year_id and y.is_current and y.school_id = ta.school_id
    join public.staff st on st.id = ta.staff_id and st.role in ('class_teacher', 'subject_teacher') and not st.erp_coordinator
    join public.person_membership mt on mt.staff_id = ta.staff_id and mt.role = 'staff' and mt.school_id = ta.school_id
    join public.profile pt on pt.id = mt.user_id and pt.school_id = ta.school_id and pt.role = 'staff'
    join public.student_enrollment e on e.section_id = ta.section_id and e.academic_year_id = y.id
    join public.person_membership ms on ms.student_id = e.student_id and ms.role = 'student' and ms.school_id = ta.school_id
   where ta.is_class_teacher and ta.school_id = v_school and mt.user_id <> v_admin
   limit 1;
  if v_teacher is null then raise exception 'FAIL setup: no class teacher with a student account'; end if;
  -- a student this year in a section that teacher is not class teacher of
  select ms.user_id into v_s2
    from public.person_membership ms
    join public.student_enrollment e on e.student_id = ms.student_id
    join public.academic_year y on y.id = e.academic_year_id and y.is_current and y.school_id = ms.school_id
   where ms.school_id = v_school and ms.role = 'student'
     and e.section_id not in (select ta.section_id from public.teacher_allotment ta join public.person_membership mt on mt.staff_id = ta.staff_id
                               where mt.user_id = v_teacher and ta.is_class_teacher and ta.academic_year_id = y.id)
   limit 1;
  if v_s2 is null then raise exception 'FAIL setup: no student outside the teacher''s class'; end if;
  -- a parent and their child (both with accounts)
  select mg.user_id, mc.user_id into v_parent, v_child
    from public.person_membership mg
    join public.profile pg on pg.id = mg.user_id and pg.school_id = mg.school_id and pg.role = 'guardian'
    join public.guardian_student gs on gs.guardian_id = mg.guardian_id
    join public.person_membership mc on mc.student_id = gs.student_id and mc.role = 'student' and mc.school_id = mg.school_id
   where mg.school_id = v_school and mg.role = 'guardian' limit 1;
  if v_parent is null then raise exception 'FAIL setup: no parent with a child account'; end if;
  -- someone at another institution (another account)
  select m.user_id into v_other from public.person_membership m
   where core.account_of_school(m.school_id) is distinct from core.account_of_school(v_school) limit 1;
  if v_other is null then raise exception 'FAIL setup: nobody at another institution'; end if;
  -- an IT coordinator: another staff member, ticked as IT coordinator for this test
  select st.id, mt.user_id into v_it_staff, v_it
    from public.staff st join public.person_membership mt on mt.staff_id = st.id and mt.role = 'staff' and mt.school_id = st.school_id
    join public.profile p on p.id = mt.user_id and p.school_id = st.school_id and p.role = 'staff'
   where st.school_id = v_school and st.role in ('subject_teacher', 'class_teacher', 'office') and st.left_on is null
     and mt.user_id not in (v_admin, v_teacher)
   order by (st.role = 'subject_teacher') desc limit 1;
  if v_it is null then raise exception 'FAIL setup: no teacher to make IT coordinator'; end if;
  update public.staff set erp_coordinator = true where id = v_it_staff;

  -- the student's events: a sign-in, a change, a page view, an export and a failed sign-in by email (no person yet)
  select lower(u.email::text) into v_email from auth.users u where u.id = v_s1;
  insert into audit.access_event (school_id, at, actor_id, actor_name, kind, action, entity, label, ip, ua, country) values
    (v_school, now() - interval '5 seconds', v_s1, 'Test', 'sign_in', null, 'Sign-in', 'Signed in with PIN', '203.0.113.5', 'Chrome on Android', 'IN'),
    (v_school, now() - interval '4 seconds', v_s1, 'Test', 'change', 'added', 'Homework submission', null, '203.0.113.6', 'Chrome on Android', 'IN'),
    (v_school, now() - interval '3 seconds', v_s1, 'Test', 'view', null, 'Student profile', 'Looked', '203.0.113.7', 'Chrome on Android', 'IN'),
    (v_school, now() - interval '2 seconds', v_s1, 'Test', 'export', null, 'CSV', 'List.csv', '203.0.113.8', 'Chrome on Android', 'IN');
  if v_email is not null then
    insert into audit.access_event (school_id, at, actor_id, actor_name, kind, entity, label, email, ip, ok)
    values (v_school, now() - interval '6 seconds', null, v_email, 'sign_in_failed', 'Sign-in', 'Sign-in refused: wrong PIN', v_email, '203.0.113.9', false);
  end if;

  -- own history: actions yes, views never, IP only on sign-ins
  perform set_config('request.jwt.claims', json_build_object('sub', v_s1, 'role', 'authenticated')::text, true);
  select count(*) into n from public.activity_of() a where a.kind = 'sign_in' and a.ip = '203.0.113.5' and a.ua is not null;
  if n <> 1 then raise exception 'FAIL own sign-in missing or without IP (%)', n; end if;
  if exists (select 1 from public.activity_of() a where a.kind = 'view') then raise exception 'FAIL a page view shows'; end if;
  if exists (select 1 from public.activity_of() a where a.kind not in ('sign_in', 'sign_in_failed') and (a.ip is not null or a.ua is not null or a.country is not null))
    then raise exception 'FAIL IP or browser on a row that is not a sign-in'; end if;
  if not exists (select 1 from public.activity_of() a where a.kind = 'change' and a.entity = 'Homework submission') then raise exception 'FAIL own change missing'; end if;
  if not exists (select 1 from public.activity_of() a where a.kind = 'export') then raise exception 'FAIL own export missing'; end if;
  if v_email is not null and not exists (select 1 from public.activity_of() a where a.kind = 'sign_in_failed' and a.ip = '203.0.113.9')
    then raise exception 'FAIL own failed sign-in (by email) missing'; end if;
  -- paging: the next page starts below the oldest row shown
  if exists (select 1 from public.activity_of(null, now() - interval '4 seconds' + interval '1 millisecond') a where a.kind = 'export')
    then raise exception 'FAIL paging returned newer rows'; end if;
  ok := false; begin perform public.activity_of(v_s2); exception when sqlstate '42501' then ok := true; end;
  if not ok then raise exception 'FAIL a student opened another student''s activity'; end if;
  if exists (select 1 from public.activity_groups()) then raise exception 'FAIL a student is offered the person picker'; end if;

  -- class teacher: own class yes, another class no
  perform set_config('request.jwt.claims', json_build_object('sub', v_teacher, 'role', 'authenticated')::text, true);
  if not exists (select 1 from public.activity_of(v_s1) a where a.kind = 'sign_in') then raise exception 'FAIL class teacher cannot see own class student'; end if;
  if exists (select 1 from public.activity_of(v_s1) a where a.kind = 'view') then raise exception 'FAIL class teacher sees a page view'; end if;
  ok := false; begin perform public.activity_of(v_s2); exception when sqlstate '42501' then ok := true; end;
  if not ok then raise exception 'FAIL class teacher opened a student of another class'; end if;
  if not exists (select 1 from public.activity_people() p where p.user_id = v_s1) then raise exception 'FAIL picker misses own class student'; end if;
  if exists (select 1 from public.activity_people() p where p.user_id in (v_s2, v_admin, v_it)) then raise exception 'FAIL picker shows people outside the class'; end if;
  if (select count(*) from public.activity_people(null, null, 50, 0, v_s1)) <> 1 then raise exception 'FAIL picker by person'; end if;
  if exists (select 1 from public.activity_people(null, null, 50, 0, v_s2)) then raise exception 'FAIL picker by person outside the class'; end if;

  -- parent: never their child
  perform set_config('request.jwt.claims', json_build_object('sub', v_parent, 'role', 'authenticated')::text, true);
  ok := false; begin perform public.activity_of(v_child); exception when sqlstate '42501' then ok := true; end;
  if not ok then raise exception 'FAIL a parent opened their child''s activity'; end if;
  if exists (select 1 from public.activity_people()) then raise exception 'FAIL a parent is offered people'; end if;

  -- IT coordinator and main admin: anyone here, nobody at another institution
  foreach v_email in array array[v_it::text, v_admin::text] loop
    perform set_config('request.jwt.claims', json_build_object('sub', v_email, 'role', 'authenticated')::text, true);
    perform public.activity_of(v_s1);
    perform public.activity_of(v_s2);
    perform public.activity_of(v_teacher);
    if not exists (select 1 from public.activity_people(null, null, 200) p where p.user_id = v_s2) and (select count(*) from public.activity_people(null, null, 200)) < 200
      then raise exception 'FAIL % does not find a student in the picker', v_email; end if;
    if exists (select 1 from public.activity_of(v_s1) a where a.kind = 'view' or (a.kind not in ('sign_in', 'sign_in_failed') and a.ip is not null))
      then raise exception 'FAIL admin view shows a page view or a non-sign-in IP'; end if;
    ok := false; begin perform public.activity_of(v_other); exception when sqlstate '42501' then ok := true; end;
    if not ok then raise exception 'FAIL % opened someone at another institution', v_email; end if;
  end loop;
  perform set_config('request.jwt.claims', '', true);

  -- not for anonymous visitors; the helpers are not for users
  if has_function_privilege('anon', 'public.activity_of(uuid,timestamptz,bigint,integer)', 'execute') then raise exception 'FAIL activity_of open to anon'; end if;
  if has_function_privilege('authenticated', 'app.activity_people_set()', 'execute') then raise exception 'FAIL activity_people_set open'; end if;
  if has_function_privilege('authenticated', 'public.run_access_log()', 'execute') then raise exception 'FAIL run_access_log open'; end if;
  -- the nightly job still runs
  perform public.run_access_log();
end $$;

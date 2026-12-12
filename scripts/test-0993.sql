-- Self-test for 0993 (own student profile, read-only). Rolled back; raises on failure.
--  A. a student reads their own profile (name, class, address, blood group, identity, every parent's contact); medical notes and BPL never come out;
--  B. a student cannot read another student (NULL); a parent reads their child, sees only their own contact, not the other parent's;
--  C. a parent cannot read someone else's child; a signed-out caller and anon cannot run it; NULL id gives NULL.
do $t$
declare
  us uuid := gen_random_uuid(); uo uuid := gen_random_uuid(); up uuid := gen_random_uuid(); uq uuid := gen_random_uuid();
  sc bigint; yr bigint; cls bigint; sec bigint; stu bigint; stu2 bigint; g1 bigint; g2 bigint; g3 bigint; j jsonb;
begin
  insert into auth.users (id, email, aud, role) values
    (us, 'qa993-s-' || us || '@example.com', 'authenticated', 'authenticated'), (uo, 'qa993-o-' || uo || '@example.com', 'authenticated', 'authenticated'),
    (up, 'qa993-p-' || up || '@example.com', 'authenticated', 'authenticated'), (uq, 'qa993-q-' || uq || '@example.com', 'authenticated', 'authenticated');
  insert into public.school (name, slug, is_sample, institution_type) values ('QA 993', 'qa-993-' || substr(md5(random()::text), 1, 8), true, 'school') returning id into sc;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (sc, 'QA 993', current_date - 30, current_date + 300, true) returning id into yr;
  insert into public.class (school_id, name, level, stage) values (sc, 'QA 993 Class 7', 7, 'middle') returning id into cls;
  insert into public.section (school_id, class_id, name) values (sc, cls, 'A') returning id into sec;
  insert into public.student (school_id, full_name, admission_no) values (sc, 'QA 993 Student', 'QA993A') returning id into stu;
  insert into public.student (school_id, full_name, admission_no) values (sc, 'QA 993 Other', 'QA993B') returning id into stu2;
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, status) values (sc, stu, yr, sec, 'active'), (sc, stu2, yr, sec, 'active');
  insert into public.student_profile (school_id, student_id, blood_group, address_line, city, pincode, medical_notes, allergies, father_name)
    values (sc, stu, 'B+', '12 Test Road', 'Testville', '110001', 'SECRET NOTE', 'Peanuts', 'QA Father');
  insert into public.student_identity (school_id, student_id, apaar_id, category, bpl) values (sc, stu, '123456789012', 'obc', true);
  insert into public.guardian (school_id, full_name, phone) values (sc, 'QA 993 Mother', '9000000001') returning id into g1;
  insert into public.guardian (school_id, full_name, phone) values (sc, 'QA 993 Father', '9000000002') returning id into g2;
  insert into public.guardian (school_id, full_name, phone) values (sc, 'QA 993 Stranger', '9000000003') returning id into g3;
  insert into public.guardian_student (school_id, guardian_id, student_id, is_primary) values (sc, g1, stu, true), (sc, g2, stu, false), (sc, g3, stu2, true);
  insert into public.profile (id, role, full_name, school_id, student_id) values (us, 'student', 'QA 993 Student', sc, stu), (uo, 'student', 'QA 993 Other', sc, stu2);
  insert into public.profile (id, role, full_name, school_id, guardian_id) values (up, 'guardian', 'QA 993 Mother', sc, g1), (uq, 'guardian', 'QA 993 Stranger', sc, g3);
  insert into public.person_membership (user_id, school_id, role, student_id) values (us, sc, 'student', stu), (uo, sc, 'student', stu2)
    on conflict (user_id, school_id, role) do update set student_id = excluded.student_id;
  insert into public.person_membership (user_id, school_id, role, guardian_id) values (up, sc, 'guardian', g1), (uq, sc, 'guardian', g3)
    on conflict (user_id, school_id, role) do update set guardian_id = excluded.guardian_id;

  -- A. the student
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  j := public.my_student_profile(stu);
  if j is null then raise exception 'FAIL A1: student cannot read own profile'; end if;
  if j ->> 'class' is distinct from 'QA 993 Class 7-A' then raise exception 'FAIL A2: class %', j ->> 'class'; end if;
  if j #>> '{profile,blood_group}' is distinct from 'B+' or j #>> '{profile,city}' is distinct from 'Testville' then raise exception 'FAIL A3: profile %', j -> 'profile'; end if;
  if j #>> '{identity,category}' is distinct from 'obc' or j #>> '{identity,apaar_id}' is distinct from '123456789012' then raise exception 'FAIL A4: identity'; end if;
  if jsonb_array_length(j -> 'guardians') <> 2 or (j -> 'guardians' -> 1 ->> 'phone') is null then raise exception 'FAIL A5: student sees both parents'' contact %', j -> 'guardians'; end if;
  if j::text ~* 'SECRET NOTE|medical_notes|bpl' then raise exception 'FAIL A6: private field leaked'; end if;
  -- B. another student, and a parent
  if public.my_student_profile(stu2) is not null then raise exception 'FAIL B1: student read another student'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', up, 'role', 'authenticated')::text, true);
  j := public.my_student_profile(stu);
  if j is null then raise exception 'FAIL B2: parent cannot read own child'; end if;
  if (select count(*) from jsonb_array_elements(j -> 'guardians') x where x ->> 'phone' is not null) <> 1 then raise exception 'FAIL B3: parent sees other parent''s contact %', j -> 'guardians'; end if;
  -- C. a stranger parent, null, signed out
  perform set_config('request.jwt.claims', json_build_object('sub', uq, 'role', 'authenticated')::text, true);
  if public.my_student_profile(stu) is not null then raise exception 'FAIL C1: parent read someone else''s child'; end if;
  if public.my_student_profile(null) is not null then raise exception 'FAIL C2: null id'; end if;
  perform set_config('request.jwt.claims', '', true);
  if public.my_student_profile(stu) is not null then raise exception 'FAIL C3: signed-out read'; end if;
  execute 'reset role';
  if has_function_privilege('anon', 'public.my_student_profile(bigint)', 'execute') then raise exception 'FAIL C4: anon can call it'; end if;
  if has_function_privilege('public', 'public.my_student_profile(bigint)', 'execute') and not has_function_privilege('authenticated', 'public.my_student_profile(bigint)', 'execute') then raise exception 'FAIL C5'; end if;
end $t$;

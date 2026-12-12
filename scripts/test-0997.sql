-- Self-test for 0997 (profile gaps). Rolled back; raises on failure.
--  A. a student reads quota, qualifying exam, permanent address and both parents' occupation (and both income bands); BPL / medical notes never come out;
--  B. a parent reads the child's new fields but sees only their own income band, not the other parent's;
--  C. bad values are refused (marks above the maximum, 7-digit PIN, year 1800, percentage 120);
--  D. the function stays closed to anon.
create or replace function pg_temp.bad(p_sql text) returns boolean language plpgsql as $f$
begin execute p_sql; return false; exception when check_violation then return true; end $f$;
do $t$
declare
  us uuid := gen_random_uuid(); uo uuid := gen_random_uuid(); up uuid := gen_random_uuid(); uq uuid := gen_random_uuid();
  sc bigint; yr bigint; cls bigint; sec bigint; stu bigint; stu2 bigint; g1 bigint; g2 bigint; g3 bigint; j jsonb;
begin
  insert into auth.users (id, email, aud, role) values
    (us, 'qa997-s-' || us || '@example.com', 'authenticated', 'authenticated'), (uo, 'qa997-o-' || uo || '@example.com', 'authenticated', 'authenticated'),
    (up, 'qa997-p-' || up || '@example.com', 'authenticated', 'authenticated'), (uq, 'qa997-q-' || uq || '@example.com', 'authenticated', 'authenticated');
  insert into public.school (name, slug, is_sample, institution_type) values ('QA 997', 'qa-997-' || substr(md5(random()::text), 1, 8), true, 'school') returning id into sc;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (sc, 'QA 997', current_date - 30, current_date + 300, true) returning id into yr;
  insert into public.class (school_id, name, level, stage) values (sc, 'QA 997 Class 7', 7, 'middle') returning id into cls;
  insert into public.section (school_id, class_id, name) values (sc, cls, 'A') returning id into sec;
  insert into public.student (school_id, full_name, admission_no) values (sc, 'QA 997 Student', 'QA997A') returning id into stu;
  insert into public.student (school_id, full_name, admission_no) values (sc, 'QA 997 Other', 'QA997B') returning id into stu2;
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, status) values (sc, stu, yr, sec, 'active'), (sc, stu2, yr, sec, 'active');
  insert into public.student_profile (school_id, student_id, blood_group, address_line, city, pincode, medical_notes, allergies, father_name,
    admission_quota, qual_board, qual_exam, qual_year, qual_roll_no, qual_marks, qual_max_marks, qual_percent, perm_same, perm_line1, perm_district, perm_pincode, perm_country)
    values (sc, stu, 'B+', '12 Test Road', 'Testville', '110001', 'SECRET NOTE', 'Peanuts', 'QA Father',
    'Management', 'CBSE', 'Class 12', 2025, 'R123', 450, 500, 90, false, '9 Village Lane', 'Testdistrict', '221001', 'India');
  insert into public.student_identity (school_id, student_id, apaar_id, category, bpl) values (sc, stu, '123456789012', 'obc', true);
  insert into public.guardian (school_id, full_name, phone, occupation, organisation, income_band) values (sc, 'QA 997 Mother', '9000000001', 'Engineer', 'QA Works', '5-10 lakh') returning id into g1;
  insert into public.guardian (school_id, full_name, phone, occupation, income_band) values (sc, 'QA 997 Father', '9000000002', 'Farmer', 'Below 3 lakh') returning id into g2;
  insert into public.guardian (school_id, full_name, phone) values (sc, 'QA 997 Stranger', '9000000003') returning id into g3;
  insert into public.guardian_student (school_id, guardian_id, student_id, is_primary) values (sc, g1, stu, true), (sc, g2, stu, false), (sc, g3, stu2, true);
  insert into public.profile (id, role, full_name, school_id, student_id) values (us, 'student', 'QA 997 Student', sc, stu), (uo, 'student', 'QA 997 Other', sc, stu2);
  insert into public.profile (id, role, full_name, school_id, guardian_id) values (up, 'guardian', 'QA 997 Mother', sc, g1), (uq, 'guardian', 'QA 997 Stranger', sc, g3);
  insert into public.person_membership (user_id, school_id, role, student_id) values (us, sc, 'student', stu), (uo, sc, 'student', stu2)
    on conflict (user_id, school_id, role) do update set student_id = excluded.student_id;
  insert into public.person_membership (user_id, school_id, role, guardian_id) values (up, sc, 'guardian', g1), (uq, sc, 'guardian', g3)
    on conflict (user_id, school_id, role) do update set guardian_id = excluded.guardian_id;

  -- A. the student
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  j := public.my_student_profile(stu);
  if j #>> '{profile,admission_quota}' is distinct from 'Management' or j #>> '{profile,qual_board}' is distinct from 'CBSE' then raise exception 'FAIL A1: %', j -> 'profile'; end if;
  if (j #>> '{profile,qual_year}')::int <> 2025 or (j #>> '{profile,qual_marks}')::numeric <> 450 or (j #>> '{profile,qual_percent}')::numeric <> 90 then raise exception 'FAIL A2: qualifying exam'; end if;
  if (j #>> '{profile,perm_same}') <> 'false' or j #>> '{profile,perm_line1}' is distinct from '9 Village Lane' or j #>> '{profile,perm_pincode}' is distinct from '221001' then raise exception 'FAIL A3: permanent address'; end if;
  if (select count(*) from jsonb_array_elements(j -> 'guardians') x where x ->> 'occupation' is not null) <> 2 then raise exception 'FAIL A4: occupations %', j -> 'guardians'; end if;
  if (select count(*) from jsonb_array_elements(j -> 'guardians') x where x ->> 'income_band' is not null) <> 2 then raise exception 'FAIL A5: student should see both income bands'; end if;
  if j::text ~* 'SECRET NOTE|medical_notes|bpl' then raise exception 'FAIL A6: private field leaked'; end if;
  -- B. the mother
  perform set_config('request.jwt.claims', json_build_object('sub', up, 'role', 'authenticated')::text, true);
  j := public.my_student_profile(stu);
  if j #>> '{profile,qual_exam}' is distinct from 'Class 12' then raise exception 'FAIL B1: parent cannot see qualifying exam'; end if;
  if (select count(*) from jsonb_array_elements(j -> 'guardians') x where x ->> 'income_band' is not null) <> 1 then raise exception 'FAIL B2: parent sees other parent''s income %', j -> 'guardians'; end if;
  if (select count(*) from jsonb_array_elements(j -> 'guardians') x where x ->> 'occupation' is not null) <> 2 then raise exception 'FAIL B3: occupations'; end if;
  execute 'reset role';
  -- C. constraints
  if not (select pg_temp.bad(format('update public.student_profile set qual_marks = 600 where student_id = %s', stu))) then raise exception 'FAIL C1: marks above maximum accepted'; end if;
  if not (select pg_temp.bad(format('update public.student_profile set perm_pincode = ''1234567'' where student_id = %s', stu))) then raise exception 'FAIL C2: bad PIN accepted'; end if;
  if not (select pg_temp.bad(format('update public.student_profile set qual_year = 1800 where student_id = %s', stu))) then raise exception 'FAIL C3: year accepted'; end if;
  if not (select pg_temp.bad(format('update public.student_profile set qual_percent = 120 where student_id = %s', stu))) then raise exception 'FAIL C4: percent accepted'; end if;
  -- D. anon
  if has_function_privilege('anon', 'public.my_student_profile(bigint)', 'execute') then raise exception 'FAIL D1: anon can call it'; end if;
end $t$;

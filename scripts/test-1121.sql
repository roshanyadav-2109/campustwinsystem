-- Self-test for 1121 (rules that place students into course groups). Rolled back.
begin;
create function pg_temp.be(p_staff bigint) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', jsonb_build_object('sub', (select m.user_id from public.person_membership m where m.staff_id = p_staff and m.user_id is not null limit 1), 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true); end $$;
create function pg_temp.kid(p_student bigint) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', jsonb_build_object('sub', (select m.user_id from public.person_membership m where m.student_id = p_student and m.user_id is not null limit 1), 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true); end $$;
create function pg_temp.refused(p_sql text, p_like text) returns void language plpgsql as $$
begin
  begin execute p_sql; exception when others then if sqlerrm like p_like then return; end if; raise exception 'FAIL: % said "%", expected "%"', p_sql, sqlerrm, p_like; end;
  raise exception 'FAIL: allowed: %', p_sql;
end $$;
create function pg_temp.has(p_kid bigint, p_pcs bigint[]) returns text language sql as $$
  select coalesce(string_agg(array_position(p_pcs, programme_course_id)::text, ',' order by array_position(p_pcs, programme_course_id)), '') from acad.course_registration where student_id = p_kid and programme_course_id = any(p_pcs) and status in ('registered', 'approved');
$$;
do $$
declare r record; v_school bigint; v_prog bigint; v_sem bigint; v_office bigint; v_teacher bigint; v_other bigint; k bigint[]; pc bigint[] := '{}'; v bigint; n int; v_all int; v_sec bigint; v_spec bigint; ra bigint; j jsonb; i int; v_core bigint;
begin
  select c.programme_id, e.school_id, array_agg(distinct e.student_id) kids into r from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
    join public.academic_year y on y.id = e.academic_year_id and y.is_current join public.semester m on m.school_id = e.school_id and m.is_current and m.kind = 'odd'
    where e.status = 'active' and c.year_no = 1 and c.programme_id is not null and exists (select 1 from acad.course_registration g where g.semester_id = m.id)
      and not exists (select 1 from acad.semester_registration g where g.semester_id = m.id)
    group by 1, 2 having count(distinct e.student_id) >= 8 order by e.school_id limit 1;
  if r.programme_id is null then raise exception 'FAIL: no programme to test with'; end if;
  v_prog := r.programme_id; v_school := r.school_id; k := r.kids; v_all := cardinality(k);
  update public.programme set max_credits_per_semester = null where id = v_prog;
  select id into v_sem from public.semester where school_id = v_school and is_current;
  update public.semester set elective_mode = 'choose', registration_closes = null, add_drop_until = null where id = v_sem;
  for i in 1..2 loop
    if not exists (select 1 from public.person_membership m where m.student_id = k[i]) then
      insert into auth.users (id, email, aud, role) values (md5('zz1121' || i)::uuid, 'qa-1121-' || i || '@example.com', 'authenticated', 'authenticated');
      insert into public.profile (id, role, full_name, school_id, student_id) values (md5('zz1121' || i)::uuid, 'student', 'Test student', v_school, k[i]) on conflict (id) do update set school_id = excluded.school_id, student_id = excluded.student_id, role = 'student';
      insert into public.person_membership (user_id, school_id, role, student_id) values (md5('zz1121' || i)::uuid, v_school, 'student', k[i]) on conflict do nothing;
    end if;
  end loop;
  select s.id into v_office from public.staff s join public.person_membership pm on pm.staff_id = s.id and pm.user_id is not null where s.school_id = v_school and s.role::text = 'office' and s.left_on is null order by 1 limit 1;
  select s.id into v_other from public.staff s join public.person_membership pm on pm.staff_id = s.id and pm.user_id is not null where s.school_id <> v_school and s.role::text = 'office' and s.left_on is null and public.is_higher_ed(s.school_id) order by 1 limit 1;
  select s.id into v_teacher from public.staff s join public.person_membership pm on pm.staff_id = s.id and pm.user_id is not null join public.staff_position sp on sp.staff_id = s.id join public.position_title t2 on t2.id = sp.title_id where s.school_id = v_school and t2.access_type = 'faculty' order by 1 limit 1;
  -- a language group of three and a skill group of one
  for i in 1..4 loop
    insert into acad.course (school_id, code, name, credits) values (v_school, 'ZZG' || i, (array['French', 'German', 'Hindi', 'Yoga'])[i], 2) returning id into v;
    insert into acad.programme_course (school_id, programme_id, course_id, semester_no, elective_group, seat_limit) values (v_school, v_prog, v, 1, case when i = 4 then 'ZZ skill' else 'ZZ language' end, case when i = 4 then 5 end) returning id into v;
    pc := pc || v;
  end loop;
  select e.section_id into v_sec from public.student_enrollment e where e.student_id = k[1] and e.status = 'active' and e.academic_year_id = app.current_year_id();
  select z.id into v_core from acad.programme_course z where z.programme_id = v_prog and z.elective_group is null limit 1;
  insert into acad.specialisation (school_id, programme_id, code, name) values (v_school, v_prog, 'ZZG', 'Design') returning id into v_spec;
  insert into acad.student_specialisation (student_id, school_id, specialisation_id) values (k[3], v_school, v_spec);

  -- 1. nothing happens without rules
  perform pg_temp.be(v_office);
  select count(*) into n from acad.course_registration where semester_id = v_sem;
  if public.group_rules_run() <> 0 or (select count(*) from acad.course_registration where semester_id = v_sem) <> n then raise exception 'FAIL: students placed without a rule'; end if;

  -- 2. rules: Hindi for everyone, French by language, German for a specialisation, Yoga for all (5 seats)
  ra := public.group_rule_save(null, jsonb_build_object('programme_course_id', pc[3]));
  perform public.group_rule_save(null, jsonb_build_object('programme_course_id', pc[1], 'language', 'French'));
  perform public.group_rule_save(null, jsonb_build_object('programme_course_id', pc[2], 'specialisation_id', v_spec));
  perform public.group_rule_save(null, jsonb_build_object('programme_course_id', pc[4]));
  perform pg_temp.refused(format('select public.group_rule_save(null, %L)', jsonb_build_object('programme_course_id', pc[1], 'language', 'french')), 'This rule is already there');
  if v_core is not null then perform pg_temp.refused(format('select public.group_rule_save(null, %L)', jsonb_build_object('programme_course_id', v_core)), 'Everyone takes%'); end if;
  if public.language_set(array[k[2]], 'French') <> 1 then raise exception 'FAIL: the language was not saved'; end if;
  insert into acad.course_registration (school_id, semester_id, student_id, programme_course_id, status) values (v_school, v_sem, k[4], pc[2], 'approved');   -- a choice made by hand
  j := public.group_rules();
  select x -> 'counts' into j from jsonb_array_elements(j -> 'rules') x where (x ->> 'id')::bigint = ra;
  if (j ->> 'place')::int is distinct from v_all - 3 or (j ->> 'has')::int is distinct from 1 then raise exception 'FAIL: the counts shown: %, of %', j, v_all; end if;
  n := public.group_rules_run();
  if pg_temp.has(k[1], pc[1:3]) <> '3' or pg_temp.has(k[2], pc[1:3]) <> '1' or pg_temp.has(k[3], pc[1:3]) <> '2' or pg_temp.has(k[4], pc[1:3]) <> '2' then
    raise exception 'FAIL: placed % % % %', pg_temp.has(k[1], pc[1:3]), pg_temp.has(k[2], pc[1:3]), pg_temp.has(k[3], pc[1:3]), pg_temp.has(k[4], pc[1:3]); end if;
  if (select count(*) from acad.course_registration where programme_course_id = pc[4] and status = 'approved') <> 5 then raise exception 'FAIL: the seats'; end if;
  if exists (select 1 from acad.course_registration where programme_course_id = any(pc[1:3]) and status = 'approved' group by student_id having count(*) > 1) then raise exception 'FAIL: two courses of one group'; end if;
  if public.group_rules_run() <> 0 then raise exception 'FAIL: running again placed someone'; end if;

  -- 3. a student picks a language: the course follows
  perform pg_temp.kid(k[1]);
  if (public.my_language(k[1]) -> 'options') <> '["French"]' or public.my_language(k[2]) is not null then raise exception 'FAIL: what the student sees'; end if;
  perform pg_temp.refused(format('select public.choose_language(%s, %L)', k[1], 'Klingon'), 'Choose one of%');
  perform pg_temp.refused(format('select public.choose_language(%s, %L)', k[2], 'French'), 'Not allowed');
  perform public.choose_language(k[1], 'french');
  if (public.my_language(k[1]) ->> 'language') <> 'French' then raise exception 'FAIL: the choice'; end if;
  perform pg_temp.kid(k[2]);
  perform pg_temp.refused(format('select public.choose_language(%s, %L)', k[2], 'French'), 'It cannot be changed%');
  perform pg_temp.be(v_office);
  perform public.language_set(array[k[2]], null);
  if pg_temp.has(k[2], pc[1:3]) <> '3' then raise exception 'FAIL: without French the general rule should place: %', pg_temp.has(k[2], pc[1:3]); end if;

  -- 4. registering for the semester places at once
  delete from acad.course_registration where student_id = k[5] and semester_id = v_sem;
  insert into acad.semester_registration (school_id, semester_id, student_id, programme_id, semester_no, section_id, status) values (v_school, v_sem, k[5], v_prog, 1, v_sec, 'open');
  perform public.register_for_semester(k[5], v_sem);
  if pg_temp.has(k[5], pc[1:3]) <> '3' then raise exception 'FAIL: registering did not place'; end if;

  -- 5. outsiders
  perform pg_temp.be(v_teacher);
  perform pg_temp.refused('select public.group_rules_run()', 'Only the office%');
  perform pg_temp.refused(format('select public.group_rule_remove(%s)', ra), 'Only the office%');
  perform pg_temp.refused(format('select public.language_set(array[%s], %L)', k[1], 'Hindi'), 'Only the office%');
  perform pg_temp.refused(format('select * from public.language_students(%s)', v_prog), 'Not allowed');
  if public.group_rules() is not null then raise exception 'FAIL: a teacher reads the rules'; end if;
  perform pg_temp.be(v_other);
  perform pg_temp.refused(format('select public.group_rule_remove(%s)', ra), 'Unknown rule');
  perform pg_temp.refused(format('select public.language_set(array[%s], %L)', k[1], 'Hindi'), 'Unknown student');
  if has_function_privilege('anon', 'public.group_rules_run()', 'execute') or has_table_privilege('authenticated', 'acad.group_rule', 'select') then raise exception 'FAIL: open to all'; end if;
  raise notice 'test-1121 OK: % students', v_all;
end $$;
rollback;

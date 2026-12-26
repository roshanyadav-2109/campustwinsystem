-- Self-test for 1120 (specialisations). Rolled back.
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
do $$
declare r record; v_school bigint; v_prog bigint; v_sem bigint; v_office bigint; v_teacher bigint; v_other bigint; k bigint[]; v_x bigint; v_y bigint; pa bigint; pb bigint; a bigint; b bigint; el bigint; n int; v_before numeric; v_set int; t text; v_sub bigint; j jsonb;
begin
  -- a first-year programme; three of its students get a sign-in for this test
  select c.programme_id, e.school_id, array_agg(distinct e.student_id) kids into r from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
    join public.academic_year y on y.id = e.academic_year_id and y.is_current join public.semester m on m.school_id = e.school_id and m.is_current and m.kind = 'odd'
    where e.status = 'active' and c.year_no = 1 and c.programme_id is not null and exists (select 1 from acad.course_registration g where g.semester_id = m.id)
      and not exists (select 1 from acad.semester_registration g where g.semester_id = m.id)
    group by 1, 2 having count(distinct e.student_id) >= 3 order by e.school_id limit 1;
  if r.programme_id is null then raise exception 'FAIL: no programme to test with'; end if;
  v_prog := r.programme_id; v_school := r.school_id; k := r.kids[1:3];
  foreach n in array array[1, 2, 3] loop
    if not exists (select 1 from public.person_membership m where m.student_id = k[n]) then
      insert into auth.users (id, email, aud, role) values (md5('zz1120' || n)::uuid, 'qa-1120-' || n || '@example.com', 'authenticated', 'authenticated');
      insert into public.profile (id, role, full_name, school_id, student_id) values (md5('zz1120' || n)::uuid, 'student', 'Test student', v_school, k[n]) on conflict (id) do update set school_id = excluded.school_id, student_id = excluded.student_id, role = 'student';
      insert into public.person_membership (user_id, school_id, role, student_id) values (md5('zz1120' || n)::uuid, v_school, 'student', k[n]) on conflict do nothing;
    end if;
  end loop;
  select id into v_sem from public.semester where school_id = v_school and is_current;
  select s.id into v_office from public.staff s join public.person_membership pm on pm.staff_id = s.id and pm.user_id is not null where s.school_id = v_school and s.role::text = 'office' and s.left_on is null order by 1 limit 1;
  select s.id into v_other from public.staff s join public.person_membership pm on pm.staff_id = s.id and pm.user_id is not null where s.school_id <> v_school and s.role::text = 'office' and s.left_on is null and public.is_higher_ed(s.school_id) order by 1 limit 1;
  select s.id into v_teacher from public.staff s join public.person_membership pm on pm.staff_id = s.id and pm.user_id is not null join public.staff_position sp on sp.staff_id = s.id join public.position_title t2 on t2.id = sp.title_id where s.school_id = v_school and t2.access_type = 'faculty' order by 1 limit 1;
  insert into acad.course (school_id, code, name, credits) values (v_school, 'ZZSPA', 'Machine Learning', 4) returning id into v_x;
  insert into acad.course (school_id, code, name, credits) values (v_school, 'ZZSPB', 'Cyber Security', 3) returning id into v_y;
  perform pg_temp.be(v_office);
  select coalesce(sum(credits), 0) into v_before from public.programme_credits(v_prog) where semester_no = 1;
  insert into acad.programme_course (school_id, programme_id, course_id, semester_no) values (v_school, v_prog, v_x, 1) returning id into pa;
  insert into acad.programme_course (school_id, programme_id, course_id, semester_no) values (v_school, v_prog, v_y, 1) returning id into pb;
  insert into public.subject (school_id, code, name, course_id) values (v_school, 'ZZSPA', 'Machine Learning', v_x) returning id into v_sub;
  if public.subject_is_elective(v_sub) then raise exception 'FAIL: an ordinary compulsory course counted as chosen'; end if;

  -- 1. the office defines two
  a := public.specialisation_save(null, jsonb_build_object('programme_id', v_prog, 'code', 'ai', 'name', 'Artificial Intelligence', 'from_semester', 1, 'courses', jsonb_build_array(pa)));
  b := public.specialisation_save(null, jsonb_build_object('programme_id', v_prog, 'code', 'cs', 'name', 'Cyber Security', 'from_semester', 1, 'seats', 1, 'choose_until', current_date + 3, 'courses', jsonb_build_array(pb)));
  perform pg_temp.refused(format('select public.specialisation_save(null, %L)', jsonb_build_object('programme_id', v_prog, 'code', 'AI', 'name', 'Again')), 'That code%');
  insert into acad.programme_course (school_id, programme_id, course_id, semester_no, elective_group) select v_school, v_prog, c.id, 1, 'ZZ' from acad.course c where c.school_id = v_school and not exists (select 1 from acad.programme_course z where z.programme_id = v_prog and z.course_id = c.id) limit 1 returning id into el;
  if el is not null then perform pg_temp.refused(format('select public.specialisation_save(%s, %L)', a, jsonb_build_object('code', 'AI', 'name', 'Artificial Intelligence', 'courses', jsonb_build_array(el))), 'Courses of a choice group%'); end if;
  perform pg_temp.refused(format('select public.specialisation_save(%s, %L)', a, jsonb_build_object('code', 'AI', 'name', 'Artificial Intelligence', 'from_semester', 2, 'courses', jsonb_build_array(pa))), 'A course is taught before%');
  perform pg_temp.refused(format('update acad.programme_course set elective_group = %L where id = %s', 'X', pa), 'This course is on a specialisation%');
  if (select credits from public.programme_credits(v_prog) where semester_no = 1) < v_before + 4 or (select credits from public.programme_credits(v_prog) where semester_no = 1) >= v_before + 4 + 3 + coalesce((select c.credits from acad.programme_course z join acad.course c on c.id = z.course_id where z.id = el), 0) + 0.1 then raise exception 'FAIL: the credits of the semester'; end if;

  -- 2. the courses reach only its students
  perform public.register_core_courses(v_sem);
  if not exists (select 1 from acad.course_registration g where g.semester_id = v_sem and g.student_id = k[1]) then raise exception 'FAIL: nobody was registered'; end if;
  if exists (select 1 from acad.course_registration where programme_course_id in (pa, pb)) then raise exception 'FAIL: a specialised course went to everyone'; end if;
  perform pg_temp.refused(format('select public.register_course(%s, %s, %s)', v_sem, k[1], pa), 'This course is only for students%');
  if public.specialisation_place(a, v_prog, array[k[1]]) <> 1 then raise exception 'FAIL: not placed'; end if;
  if (select array_agg(programme_course_id) from acad.course_registration where student_id = k[1] and programme_course_id in (pa, pb) and status = 'approved') is distinct from array[pa] then raise exception 'FAIL: the course did not follow'; end if;
  if not public.subject_is_elective(v_sub) then raise exception 'FAIL: the register would show the whole section'; end if;

  -- 3. students choose
  perform pg_temp.kid(k[2]);
  j := public.my_specialisation(k[2]);
  if jsonb_array_length(j -> 'options') <> 1 or not (j -> 'not_mine') @> to_jsonb(array[pa, pb]) then raise exception 'FAIL: what the student sees: %', j; end if;
  perform pg_temp.refused(format('select public.choose_specialisation(%s, %s)', k[2], a), 'Choosing is closed%');
  perform pg_temp.refused(format('select public.choose_specialisation(%s, %s)', k[3], b), 'Not allowed');
  perform pg_temp.refused(format('select public.specialisation_place(%s, %s, array[%s])', a, v_prog, k[2]), 'Only the office%');
  if public.my_specialisation(k[3]) is not null then raise exception 'FAIL: a student sees another''s'; end if;
  perform public.choose_specialisation(k[2], b);
  if not exists (select 1 from acad.course_registration where student_id = k[2] and programme_course_id = pb and status in ('registered', 'approved')) then raise exception 'FAIL: choosing did not register the course'; end if;
  if (public.my_specialisation(k[2]) ->> 'name') <> 'Cyber Security' then raise exception 'FAIL: the name'; end if;
  perform pg_temp.kid(k[3]);
  perform pg_temp.refused(format('select public.choose_specialisation(%s, %s)', k[3], b), 'All 1 seats%');
  perform pg_temp.kid(k[1]);
  perform pg_temp.refused(format('select public.choose_specialisation(%s, %s)', k[1], b), 'The office has placed you%');

  -- 4. moved by the office: the old course goes, the new one comes
  perform pg_temp.be(v_office);
  perform public.specialisation_place(b, v_prog, array[k[1]]);
  if (select string_agg(programme_course_id || ' ' || status, ', ' order by programme_course_id) from acad.course_registration where student_id = k[1] and programme_course_id in (pa, pb)) <> pa || ' dropped, ' || pb || ' approved' then raise exception 'FAIL: the move'; end if;
  perform pg_temp.refused(format('select public.specialisation_remove(%s)', b), 'Students are in it%');
  if (select count(*) from public.specialisation_students(v_prog) x where x.specialisation_id = b) <> 2 then raise exception 'FAIL: the list of students'; end if;

  -- 5. degree and promotion ask only for one's own
  insert into acad.graduation_rule (school_id, programme_id, core_mandatory) values (v_school, v_prog, true) on conflict do nothing;
  update acad.graduation_rule set core_mandatory = true where programme_id = v_prog;
  for t, j in select x.student_id::text, x.missing_courses from app.degree_audit_rows(array[k[1], k[3]]) x loop
    n := (select count(*) from jsonb_array_elements(j) q where q ->> 'code' in ('ZZSPA', 'ZZSPB'));
    if (t::bigint = k[1] and (n <> 1 or not j @> '[{"code": "ZZSPB"}]')) or (t::bigint = k[3] and n <> 0) then raise exception 'FAIL: degree check of %: %', t, j; end if;
  end loop;

  -- 6. outsiders
  perform pg_temp.be(v_teacher);
  perform pg_temp.refused(format('select public.specialisation_place(%s, %s, array[%s])', a, v_prog, k[3]), 'Only the office%');
  perform pg_temp.refused(format('select public.specialisation_save(%s, %L)', a, '{"code": "AI", "name": "Mine"}'), 'Only the office%');
  perform pg_temp.refused(format('select * from public.specialisation_students(%s)', v_prog), 'Not allowed');
  perform pg_temp.be(v_other);
  if public.specialisation_list() @> jsonb_build_array(jsonb_build_object('id', a)) then raise exception 'FAIL: another institution sees it'; end if;
  perform pg_temp.refused(format('select public.specialisation_place(%s, %s, array[%s])', a, v_prog, k[3]), '%');
  if has_function_privilege('anon', 'public.specialisation_list()', 'execute') or has_table_privilege('authenticated', 'acad.student_specialisation', 'select') then raise exception 'FAIL: open to all'; end if;

  -- 7. the transcript names it
  select z.student_id, z.school_id, sp.staff_id into r from exam.course_result z join public.staff s on s.school_id = z.school_id join public.person_membership pm on pm.staff_id = s.id and pm.user_id is not null
    join public.staff_position sp on sp.staff_id = s.id join public.position_title t2 on t2.id = sp.title_id and t2.access_type = 'exams_head'
    where app.student_programme(z.student_id) is not null and not exists (select 1 from exam.exam_incident i where i.student_id = z.student_id and i.status = 'open') limit 1;
  if r.student_id is not null then
    insert into acad.specialisation (school_id, programme_id, code, name) values (r.school_id, app.student_programme(r.student_id), 'ZZT', 'Data Science') returning id into a;
    insert into acad.student_specialisation (student_id, school_id, specialisation_id) values (r.student_id, r.school_id, a);
    perform pg_temp.be(r.staff_id);
    t := public.issue_transcript(r.student_id);
    if (select snapshot ->> 'specialisation' from exam.transcript_issue where verify_token = t) is distinct from 'Data Science' then raise exception 'FAIL: the transcript'; end if;
  end if;
  raise notice 'test-1120 OK%', case when r.student_id is null then ' (no transcript could be tried)' else '' end;
end $$;
rollback;

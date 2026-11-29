-- Self-test for 0222 on Westbridge (university 2: campuses 14, 15): central administration sends a test set at North
-- (14) to City (15); City's copy has the questions, City's subject and the sections of the class with the same name;
-- sending again updates the copy; City's office sets its times inside the university's window and cannot drop the
-- exam areas; nobody at City can change the copy's questions; a started copy is not overwritten; the combined summary
-- is for the university only. Rolled back.
begin;
do $$ declare cu uuid := gen_random_uuid(); ou uuid := gen_random_uuid(); v_ca bigint; v_of bigint; v_s14 bigint; v_s15 bigint; v_sec14 bigint; v_cls15 bigint; v_sec15 bigint;
  v_year14 bigint; v_m bigint; v_c bigint; j jsonb; ok boolean; n int; v_stu bigint; v_cname text;
begin
  insert into auth.users (id, email, aud, role) values (cu, 'qa-ut-c@example.com', 'authenticated', 'authenticated'), (ou, 'qa-ut-o@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA Central', 'qa-ut-c@example.com', 'office') returning id into v_ca;
  insert into public.profile (id, role, full_name, school_id, staff_id, university_id, active_campus_id) values (cu, 'staff', 'QA Central', 14, v_ca, 2, 14);
  insert into public.staff (school_id, full_name, email, role) values (15, 'QA City Office', 'qa-ut-o@example.com', 'office') returning id into v_of;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ou, 'staff', 'QA City Office', 15, v_of);
  select id into v_year14 from public.academic_year where school_id = 14 and is_current;
  -- the same subject at both campuses; a North section whose class name City also has
  insert into public.subject (school_id, name, code) values (14, 'QA University Subject', 'QAUT14') returning id into v_s14;
  insert into public.subject (school_id, name, code) values (15, 'QA University Subject', 'QAUT15') returning id into v_s15;
  select s.id, c.name into v_sec14, v_cname from public.section s join public.class c on c.id = s.class_id where s.school_id = 14 limit 1;
  select c.id into v_cls15 from public.class c where c.school_id = 15 and lower(c.name) = lower(v_cname) limit 1;
  if v_cls15 is null then
    select c.id into v_cls15 from public.class c where c.school_id = 15 and exists (select 1 from public.section s where s.class_id = c.id) limit 1;
    update public.class set name = v_cname where id = v_cls15;
  end if;
  select id into v_sec15 from public.section where class_id = v_cls15 limit 1;
  -- the university's test at North
  insert into public.test_paper (school_id, academic_year_id, subject_id, section_ids, title, opens_at, closes_at, minutes, published, location_mode)
  values (14, v_year14, v_s14, array[v_sec14], 'QA University quiz', now() + interval '1 day', now() + interval '3 days', 30, true, 'inside') returning id into v_m;
  insert into public.test_question (school_id, test_id, seq, kind, prompt, options, answer, marks)
  values (14, v_m, 1, 'single', 'QA 2 + 2?', '["3", "4"]', '1', 1), (14, v_m, 2, 'truefalse', 'QA The sky is blue', '[]', 'true', 1);

  -- City's office cannot send it, or see the combined summary
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.send_test_to_campuses(v_m, array[15::bigint]); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a campus office sent the university test'; end if;
  if exists (select 1 from public.university_test_summary(v_m)) then raise exception 'FAIL a campus office saw the combined summary'; end if;
  reset role;

  -- central administration sends it
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  if not exists (select 1 from public.test_campuses(v_m) where id = 15 and copy_id is null) then raise exception 'FAIL City not offered'; end if;
  if not exists (select 1 from public.university_tests() where id = v_m) then raise exception 'FAIL not listed as a university test'; end if;
  j := public.send_test_to_campuses(v_m, array[15::bigint]);
  if j -> 0 ->> 'status' <> 'sent' then raise exception 'FAIL send: %', j; end if;
  v_c := (j -> 0 ->> 'id')::bigint;
  reset role;
  if (select count(*) from public.test_question where test_id = v_c and school_id = 15) <> 2 then raise exception 'FAIL questions not copied'; end if;
  if not exists (select 1 from public.test_paper where id = v_c and school_id = 15 and subject_id = v_s15 and v_sec15 = any(section_ids) and source_test_id = v_m and published and location_mode = 'inside' and zone_ids = '{}')
    then raise exception 'FAIL the copy is not set for City'; end if;
  -- the master changes; sending again updates the copy
  update public.test_paper set title = 'QA University quiz (revised)' where id = v_m;
  update public.test_question set prompt = 'QA 2 + 2 = ?' where test_id = v_m and seq = 1;
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.send_test_to_campuses(v_m, array[15::bigint]);
  if j -> 0 ->> 'status' <> 'updated' then raise exception 'FAIL resend: %', j; end if;
  reset role;
  if (select title from public.test_paper where id = v_c) <> 'QA University quiz (revised)' or (select prompt from public.test_question where test_id = v_c and seq = 1) <> 'QA 2 + 2 = ?' then raise exception 'FAIL not re-synced'; end if;

  -- City's office sets its window inside the university's; cannot drop the areas; cannot change the questions
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  if not exists (select 1 from public.campus_test_origins() where test_id = v_c) then raise exception 'FAIL origin not shown at City'; end if;
  ok := false; begin perform public.set_campus_test(v_c, now(), now() + interval '2 days', 'inside', '{}', false); exception when others then ok := sqlerrm like 'Keep the test between%'; end;
  if not ok then raise exception 'FAIL opened before the university window'; end if;
  ok := false; begin perform public.set_campus_test(v_c, now() + interval '1 day 1 hour', now() + interval '2 days', 'off', '{}', false); exception when others then ok := sqlerrm like 'The university asks%'; end;
  if not ok then raise exception 'FAIL dropped the exam areas'; end if;
  perform public.set_campus_test(v_c, now() + interval '1 day 1 hour', now() + interval '2 days', 'inside', '{}', false);
  ok := false; begin perform public.save_test(v_c, jsonb_build_object('subject_id', v_s15, 'section_ids', jsonb_build_array(v_sec15), 'title', 'x', 'opens_at', now() + interval '1 day', 'closes_at', now() + interval '2 days', 'minutes', 10,
    'questions', jsonb_build_array(jsonb_build_object('kind', 'truefalse', 'prompt', 'x', 'answer', true)))); exception when others then ok := sqlerrm like 'This test comes from the university%'; end;
  if not ok then raise exception 'FAIL City changed the questions'; end if;
  reset role;
  if (select opens_at from public.test_paper where id = v_c) < now() + interval '1 day' or (select published from public.test_paper where id = v_c) then raise exception 'FAIL campus window not saved'; end if;
  -- the campus window stays on a re-sync while it is inside the university's
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.send_test_to_campuses(v_m, array[15::bigint]);
  reset role;
  if (select opens_at from public.test_paper where id = v_c) < now() + interval '1 day 50 minutes' then raise exception 'FAIL the campus window was reset'; end if;

  -- a started copy is not overwritten
  select e.student_id into v_stu from public.student_enrollment e where e.section_id = v_sec15 and e.status = 'active' limit 1;
  if v_stu is not null then
    insert into public.test_attempt (school_id, test_id, student_id, attempt_no, deadline, submitted_at, score, total) values (15, v_c, v_stu, 1, now() + interval '1 hour', now(), 2, 2);
    update public.test_question set prompt = 'QA changed again' where test_id = v_m and seq = 1;
    perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
    j := public.send_test_to_campuses(v_m, array[15::bigint]);
    if j -> 0 ->> 'status' <> 'started' then raise exception 'FAIL started copy: %', j; end if;
    select count(*) into n from public.university_test_summary(v_m);
    if n <> 2 then raise exception 'FAIL summary rows %', n; end if;
    if (select submitted from public.university_test_summary(v_m) where test_id = v_c) <> 1 then raise exception 'FAIL summary counts'; end if;
    reset role;
    if (select prompt from public.test_question where test_id = v_c and seq = 1) <> 'QA 2 + 2 = ?' then raise exception 'FAIL started copy changed'; end if;
  end if;
  raise notice 'university tests ok';
end $$;
rollback;

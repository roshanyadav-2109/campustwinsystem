-- Self-test for 0634 (single-student retake, accessibility extra time in online tests). Rolled-back dry run on a
-- sample test that has closed (made unproctored inside the transaction).
do $$
declare t exam.test_paper; v_stu bigint; v_sprof uuid; v_tprof uuid; ok boolean; j jsonb; a exam.test_attempt; v_sess bigint;
begin
  select tp.* into t from exam.test_paper tp join public.school s on s.id = tp.school_id and s.is_sample
   where tp.kind = 'test' and tp.closes_at < now() limit 1;
  if t.id is null then raise exception 'FAIL setup: no closed sample test'; end if;
  update exam.test_paper set proctor = false, allowed_ips = '{}', access_code = null, location_mode = 'off', late_minutes = null where id = t.id;
  select pr.id, pr.student_id into v_sprof, v_stu from public.profile pr join public.student st on st.id = pr.student_id
   where st.school_id = t.school_id and pr.role = 'student' and app.test_is_for(t.id, pr.student_id) limit 1;
  select pr.id into v_tprof from public.profile pr where pr.staff_id = t.created_by limit 1;
  if v_stu is null or v_tprof is null then raise exception 'FAIL setup: student or teacher'; end if;
  delete from exam.test_attempt where test_id = t.id and student_id = v_stu;
  -- closed: refused
  perform set_config('request.jwt.claims', json_build_object('sub', v_sprof, 'role', 'authenticated')::text, true);
  ok := false;
  begin perform public.start_test(t.id, null, '{}'::jsonb); exception when others then ok := sqlerrm like '%closed%'; end;
  if not ok then raise exception 'FAIL closed test started'; end if;
  -- the student cannot grant themselves a retake
  ok := false;
  begin perform public.grant_test_retake(t.id, v_stu, 'Power cut', null); exception when others then ok := sqlerrm like 'Only the test%'; end;
  if not ok then raise exception 'FAIL student granted a retake'; end if;
  -- the teacher grants one, with compensatory time on record
  select es.id into v_sess from exam.exam_session es join public.academic_year y on y.id = es.academic_year_id and y.is_current where es.school_id = t.school_id limit 1;
  if v_sess is not null then
    insert into exam.exam_accommodation (school_id, student_id, session_id, extra_minutes) values (t.school_id, v_stu, v_sess, 30);
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_tprof, 'role', 'authenticated')::text, true);
  perform public.grant_test_retake(t.id, v_stu, 'Power cut during the test', now() + interval '2 days');
  perform set_config('request.jwt.claims', json_build_object('sub', v_sprof, 'role', 'authenticated')::text, true);
  j := public.start_test(t.id, null, '{}'::jsonb);
  if j ? 'error' then raise exception 'FAIL retake refused: %', j; end if;
  select * into a from exam.test_attempt where test_id = t.id and student_id = v_stu and submitted_at is null;
  if a.id is null then raise exception 'FAIL no attempt'; end if;
  if v_sess is not null and t.exam_paper_id is null and a.deadline < now() + make_interval(mins => t.minutes + 29) then
    raise exception 'FAIL extra time not added (deadline %)', a.deadline;
  end if;
  if not exists (select 1 from exam.test_retake where test_id = t.id and student_id = v_stu and attempt_id = a.id) then raise exception 'FAIL retake not marked used'; end if;
  -- used once only
  update exam.test_attempt set submitted_at = now() where id = a.id;
  ok := false;
  begin perform public.start_test(t.id, null, '{}'::jsonb); exception when others then ok := sqlerrm like '%closed%' or sqlerrm like '%No attempts%'; end;
  if not ok then raise exception 'FAIL retake used twice'; end if;
  perform set_config('request.jwt.claims', '', true);
  raise notice 'test-0634 OK';
end $$;

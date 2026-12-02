-- Self-test for 0632 (debar blocks later exams; result holds are logged). Rolled-back dry run on Westbridge sample data.
do $$
declare v_sess exam.exam_session; v_stu bigint; v_prof uuid; v_inc bigint; ok boolean; n int;
begin
  select es.* into v_sess from exam.exam_session es join public.school s on s.id = es.school_id and s.is_sample limit 1;
  select pr.id, pr.student_id into v_prof, v_stu from public.profile pr join public.student st on st.id = pr.student_id
   where st.school_id = v_sess.school_id and pr.role = 'student' limit 1;
  if v_prof is null then raise exception 'FAIL setup'; end if;
  delete from exam.exam_registration where session_id = v_sess.id and student_id = v_stu;
  delete from exam.exam_admit_card where session_id = v_sess.id and student_id = v_stu;
  -- not debarred: nothing changes
  if app.debarred_until(v_stu) is not null then raise exception 'FAIL setup: already debarred'; end if;
  insert into exam.exam_incident (school_id, session_id, exam_date, starts_at, student_id, description, status, penalty, debar_until)
  values (v_sess.school_id, v_sess.id, current_date, '10:00', v_stu, 'Copying from notes', 'penalised', 'debar', current_date + 90)
  returning id into v_inc;
  if app.debarred_until(v_stu) <> current_date + 90 then raise exception 'FAIL debar end not found'; end if;
  -- the student registering is told
  perform set_config('request.jwt.claims', json_build_object('sub', v_prof, 'role', 'authenticated')::text, true);
  ok := false;
  begin
    insert into exam.exam_registration (school_id, session_id, student_id) values (v_sess.school_id, v_sess.id, v_stu);
  exception when others then ok := sqlerrm like 'Debarred from examinations%'; end;
  if not ok then raise exception 'FAIL debarred student registered'; end if;
  ok := false;
  begin
    insert into exam.exam_admit_card (school_id, session_id, student_id) values (v_sess.school_id, v_sess.id, v_stu);
  exception when others then ok := sqlerrm like 'Debarred from examinations%'; end;
  if not ok then raise exception 'FAIL debarred student got a hall ticket'; end if;
  perform set_config('request.jwt.claims', '', true);
  -- an expired debar no longer blocks
  update exam.exam_incident set debar_until = current_date - 1 where id = v_inc;
  insert into exam.exam_admit_card (school_id, session_id, student_id) values (v_sess.school_id, v_sess.id, v_stu);
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL expired debar still blocks'; end if;
  -- decide_incident now has the debar date parameter
  if not exists (select 1 from pg_proc where proname = 'decide_incident' and pronargs = 5) then raise exception 'FAIL decide_incident signature'; end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_log_result_hold') then raise exception 'FAIL hold log trigger'; end if;
  raise notice 'test-0632 OK';
end $$;

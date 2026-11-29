-- Self-test for 0229 on Meridian (11): a student short of attendance; by default (withhold) no hall ticket and no seat;
-- 'allow' lets everyone sit; 'approve' holds them until the exam department allows them (and revoking holds them
-- again); a teacher cannot change the rule. Rolled back.
begin;
do $$ declare u uuid := gen_random_uuid(); tu uuid := gen_random_uuid(); v_coe bigint; v_t bigint; v_sem public.semester; v_year bigint; v_type bigint;
  v_sess bigint; k bigint; v_sec bigint; v_cls bigint; v_subj bigint; v_card record; ok boolean; v_d date := current_date + 20;
begin
  insert into auth.users (id, email, aud, role) values (u, 'qa-sh-coe@example.com', 'authenticated', 'authenticated'), (tu, 'qa-sh-t@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA CoE', 'qa-sh-coe@example.com', 'subject_teacher') returning id into v_coe;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Teacher', 'qa-sh-t@example.com', 'subject_teacher') returning id into v_t;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (u, 'staff', 'QA CoE', 11, v_coe), (tu, 'staff', 'QA Teacher', 11, v_t);
  insert into public.staff_position (school_id, staff_id, title_id) select 11, v_coe, id from public.position_title where school_id = 11 and access_type = 'exams_head' and scope_level in ('campus', 'university') limit 1;
  select * into v_sem from public.semester where school_id = 11 and is_current;
  select id into v_year from public.academic_year where school_id = 11 and is_current;
  select id into v_type from public.assessment_type where school_id = 11 and code = 'annual';
  -- a student on the rolls, absent from every lecture of one subject this semester
  select e.student_id, e.section_id, sec.class_id into k, v_sec, v_cls from public.student_enrollment e join public.section sec on sec.id = e.section_id
   where e.school_id = 11 and e.academic_year_id = v_year and e.status = 'active' and exists (select 1 from public.class_subject cs where cs.class_id = sec.class_id) limit 1;
  if k is null then raise exception 'FAIL no student to test with'; end if;
  select subject_id into v_subj from public.class_subject where class_id = v_cls limit 1;
  insert into public.attendance_record (school_id, student_id, section_id, academic_year_id, on_date, period, subject_id, status)
  select 11, k, v_sec, v_year, v_sem.starts_on + 1, g, v_subj, 'absent' from generate_series(1, 5) g
  on conflict (student_id, on_date, period) do update set status = 'absent', subject_id = excluded.subject_id;
  update public.attendance_record set status = 'absent' where student_id = k and period is not null and on_date between v_sem.starts_on and v_sem.ends_on;
  delete from public.attendance_condonation where student_id = k and semester_id = v_sem.id;
  select subject_id into v_subj from public.class_subject where class_id = v_cls limit 1;
  insert into public.exam_session (school_id, academic_year_id, name, term, assessment_type_id, kind)
  values (11, v_year, 'QA Shortage exam', case when v_sem.kind = 'odd' then 1 else 2 end, v_type, 'regular') returning id into v_sess;
  insert into public.exam_paper (school_id, session_id, class_id, subject_id, exam_date, starts_at, ends_at, max_marks) values (11, v_sess, v_cls, v_subj, v_d, '10:00', '13:00', 100);

  if public.attendance_shortage(k, v_sem.id) is null then raise exception 'FAIL the student is not short'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); set local role authenticated;
  -- withhold (default)
  select * into v_card from public.prepare_admit_cards(v_sess, v_sec, k);
  if not v_card.withheld or v_card.reason not like 'Attendance short%' then raise exception 'FAIL withhold: % %', v_card.withheld, v_card.reason; end if;
  if not exists (select 1 from public.exam_short_list(v_sess) where student_id = k and not allowed) then raise exception 'FAIL short list'; end if;
  perform public.set_shortage_rule(v_sess, 'withhold');
  reset role;
  if exists (select 1 from public.slot_candidates(v_sess, v_d, '10:00') where student_id = k) then raise exception 'FAIL seated while withheld'; end if;
  -- allow everyone
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.set_shortage_rule(v_sess, 'allow');
  select * into v_card from public.prepare_admit_cards(v_sess, v_sec, k);
  if coalesce(v_card.reason, '') like 'Attendance short%' then raise exception 'FAIL allow still withholds'; end if;
  reset role;
  if not exists (select 1 from public.slot_candidates(v_sess, v_d, '10:00') where student_id = k) then raise exception 'FAIL not seated under allow'; end if;
  -- approve some
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.set_shortage_rule(v_sess, 'approve');
  select * into v_card from public.prepare_admit_cards(v_sess, v_sec, k);
  if not v_card.withheld or v_card.reason not like '%can allow it%' then raise exception 'FAIL approve before allowing: %', v_card.reason; end if;
  ok := false; begin perform public.allow_short_student(v_sess, k, ''); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL allowed without a reason'; end if;
  perform public.allow_short_student(v_sess, k, 'QA medical certificate seen');
  select * into v_card from public.prepare_admit_cards(v_sess, v_sec, k);
  if coalesce(v_card.reason, '') like 'Attendance short%' then raise exception 'FAIL allowed student still withheld'; end if;
  if not exists (select 1 from public.exam_short_list(v_sess) where student_id = k and allowed) then raise exception 'FAIL list does not show allowed'; end if;
  reset role;
  if not exists (select 1 from public.slot_candidates(v_sess, v_d, '10:00') where student_id = k) then raise exception 'FAIL allowed student not seated'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.revoke_short_student(v_sess, k);
  reset role;
  if exists (select 1 from public.slot_candidates(v_sess, v_d, '10:00') where student_id = k) then raise exception 'FAIL seated after revoking'; end if;
  -- a teacher cannot change it
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.set_shortage_rule(v_sess, 'allow'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a teacher changed the rule'; end if;
  reset role;
  raise notice 'shortage seating ok';
end $$;
rollback;

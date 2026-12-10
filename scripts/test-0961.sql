-- Self-test for 0961 (absent on an exam day: medical or duty) on Meridian (11, a college). Rolled back.
--  * off by default; only the Controller of Examinations (or the head) sets the rules;
--  * a student marked absent sends the proof within N days (file in their own exam-absence folder), once per paper, at most
--    M a semester; duty only where allowed;
--  * the exam cell declines with a reason, schedules a special exam, or gives the next supplementary free: the absent result
--    is excused (not an attempt), the supplementary has no fee and its result counts as a regular attempt;
--  * the free supplementary is refused where the university runs the programme's exams; the family is told.
begin;
do $t$ declare cu uuid := gen_random_uuid(); u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid();
  v_coe bigint; v_year bigint; v_type bigint; v_sem bigint; v_cls bigint; v_cls2 bigint; v_subj bigint; v_room bigint; v_s bigint; v_supp bigint;
  k1 bigint; k2 bigint; c1 bigint; v_req bigint; v_req2 bigint; v_key text; v_bad text; v_key2 text; ok boolean; n int; r record; j jsonb; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select id into v_year from public.academic_year where school_id = 11 and is_current;
  select id into v_type from exam.assessment_type where school_id = 11 and code = 'annual';
  select id into v_sem from public.semester where school_id = 11 and academic_year_id = v_year and kind = 'odd' order by starts_on desc limit 1;
  -- a student registered for a course taught as a subject, in the odd semester of this year
  select cg.student_id, pc.course_id into k1, c1 from acad.course_registration cg join acad.programme_course pc on pc.id = cg.programme_course_id
   where cg.semester_id = v_sem and cg.status <> 'dropped' and not cg.is_repeat
     and exists (select 1 from public.subject sb where sb.course_id = pc.course_id and sb.school_id = 11)
     and exists (select 1 from public.student_enrollment e where e.student_id = cg.student_id and e.academic_year_id = v_year and e.status = 'active')
   order by cg.student_id, pc.course_id limit 1;
  if k1 is null then raise exception 'SETUP no course registration at Meridian'; end if;
  select sec.class_id into v_cls from public.student_enrollment e join public.section sec on sec.id = e.section_id where e.student_id = k1 and e.academic_year_id = v_year and e.status = 'active';
  select e.student_id, sec.class_id into k2, v_cls2 from public.student_enrollment e join public.section sec on sec.id = e.section_id
   where e.academic_year_id = v_year and e.status = 'active' and e.student_id <> k1 order by e.student_id limit 1;
  select id into v_subj from public.subject where course_id = c1 and school_id = 11 limit 1;

  insert into auth.users (id, email, aud, role) values (cu, 'qa-0961-coe@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA 0961 CoE', 'qa-0961-coe@example.com', 'subject_teacher') returning id into v_coe;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (cu, 'staff', 'QA 0961 CoE', 11, v_coe);
  insert into public.staff_position (school_id, staff_id, title_id, starts_on)
  select 11, v_coe, t.id, current_date - 1 from public.position_title t where t.school_id = 11 and t.access_type = 'exams_head' limit 1;
  if not found then raise exception 'SETUP no exams head title at Meridian'; end if;
  u1 := coalesce((select id from public.profile where student_id = k1), u1);
  u2 := coalesce((select id from public.profile where student_id = k2), u2);
  insert into auth.users (id, email, aud, role) select x.u, 'qa-0961-' || x.u || '@example.com', 'authenticated', 'authenticated'
    from (values (u1), (u2)) x(u) where not exists (select 1 from auth.users a where a.id = x.u);
  insert into public.profile (id, role, full_name, school_id, student_id) select x.u, 'student', 'QA student', 11, x.k
    from (values (u1, k1), (u2, k2)) x(u, k) where not exists (select 1 from public.profile p where p.id = x.u);
  update public.school set exam_mode = 'own' where id = 11;
  delete from exam.absence_rule where school_id = 11;

  -- a regular exam two days ago: k1 and k2 marked absent in the 10:00 paper
  insert into exam.exam_session (school_id, academic_year_id, name, term, assessment_type_id, kind)
  values (11, v_year, 'QA 0961 End semester', 1, v_type, 'regular') returning id into v_s;
  insert into exam.exam_paper (school_id, session_id, class_id, subject_id, exam_date, starts_at, ends_at, max_marks)
  values (11, v_s, v_cls, v_subj, v_today - 2, '10:00', '13:00', 100);
  insert into exam.exam_room (school_id, name, capacity) values (11, 'QA 0961 Room', 40) returning id into v_room;
  insert into exam.exam_seat (school_id, session_id, exam_date, starts_at, student_id, room_id, seat_no, present) values
    (11, v_s, v_today - 2, '10:00', k1, v_room, 1, false), (11, v_s, v_today - 2, '10:00', k2, v_room, 2, false),
    (11, v_s, v_today - 20, '14:00', k1, v_room, 1, false), (11, v_s, v_today - 1, '14:00', k1, v_room, 1, false);

  -- A. off by default
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  if (public.exam_absence_settings() ->> 'enabled')::boolean then raise exception 'FAIL 0961 A1: on by default'; end if;
  if exists (select 1 from public.my_exam_absences(k1)) then raise exception 'FAIL 0961 A2: absences offered while off'; end if;
  ok := false; begin perform public.ask_exam_absence(k1, v_s, v_today - 2, '10:00', 'medical', 'Fever', 'x'); exception when others then ok := sqlerrm like '%not taken here%'; end;
  if not ok then raise exception 'FAIL 0961 A3: asked while off'; end if;
  ok := false; begin perform public.set_exam_absence_settings(true, 7, true, true, false, 1); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0961 A4: a student set the rules'; end if;
  reset role;

  -- B. the Controller of Examinations sets the rules
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.set_exam_absence_settings(true, 7, false, false, false, 1); exception when others then ok := sqlerrm like 'Allow at least one outcome%'; end;
  if not ok then raise exception 'FAIL 0961 B1: on with no outcome'; end if;
  perform public.set_exam_absence_settings(true, 7, true, true, false, 1);
  j := public.exam_absence_settings();
  if not (j ->> 'enabled')::boolean or (j ->> 'proof_days')::int <> 7 or not (j ->> 'allow_free_supp')::boolean or (j ->> 'max_per_term')::int <> 1 then raise exception 'FAIL 0961 B2: %', j; end if;
  reset role;

  -- C. the student sends the proof
  v_key := public.tenant_prefix(11) || '/students/' || k1 || '/exam-absence/' || gen_random_uuid() || '.pdf';
  v_bad := public.tenant_prefix(11) || '/students/' || k2 || '/exam-absence/' || gen_random_uuid() || '.pdf';
  v_key2 := public.tenant_prefix(11) || '/students/' || k2 || '/exam-absence/' || gen_random_uuid() || '.jpg';
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  select * into r from public.my_exam_absences(k1) a where a.exam_date = v_today - 2;
  if r.session_id is null or not r.can_ask or r.last_day <> v_today + 5 or r.papers is null then raise exception 'FAIL 0961 C1: %', row_to_json(r); end if;
  if exists (select 1 from public.my_exam_absences(k1) a where a.exam_date = v_today - 20) then raise exception 'FAIL 0961 C2: an old absence offered'; end if;
  if public.exam_absence_upload_ok(k1) is distinct from 11::bigint then raise exception 'FAIL 0961 C3: upload refused'; end if;
  ok := false; begin perform public.ask_exam_absence(k1, v_s, v_today - 2, '10:00', 'medical', 'Fever', v_bad); exception when others then ok := sqlerrm like 'Upload the proof first%'; end;
  if not ok then raise exception 'FAIL 0961 C4: another student''s file accepted'; end if;
  ok := false; begin perform public.ask_exam_absence(k1, v_s, v_today - 2, '10:00', 'duty', 'NCC camp', v_key); exception when others then ok := sqlerrm like 'Absence for duty%'; end;
  if not ok then raise exception 'FAIL 0961 C5: duty accepted while not allowed'; end if;
  ok := false; begin perform public.ask_exam_absence(k1, v_s, v_today - 20, '14:00', 'medical', 'Fever', v_key); exception when others then ok := sqlerrm like 'The proof had to be sent within%'; end;
  if not ok then raise exception 'FAIL 0961 C6: sent after the window'; end if;
  ok := false; begin perform public.ask_exam_absence(k2, v_s, v_today - 2, '10:00', 'medical', 'Fever', v_key2); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0961 C7: asked for another student'; end if;
  v_req := public.ask_exam_absence(k1, v_s, v_today - 2, '10:00', 'medical', 'High fever, admitted', v_key);
  if not exists (select 1 from exam.absence_request q where q.id = v_req and c1 = any(q.courses)) then raise exception 'FAIL 0961 C8: the course was not kept'; end if;
  ok := false; begin perform public.ask_exam_absence(k1, v_s, v_today - 2, '10:00', 'medical', 'again', v_key); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0961 C9: two requests for one paper'; end if;
  ok := false; begin perform public.ask_exam_absence(k1, v_s, v_today - 1, '14:00', 'medical', 'Fever again', v_key); exception when others then ok := sqlerrm like 'At most 1 requests%'; end;
  if not ok then raise exception 'FAIL 0961 C10: more than the most a semester'; end if;
  if public.exam_absence_file_key(v_req) is distinct from v_key then raise exception 'FAIL 0961 C11: own proof not readable'; end if;
  ok := false; begin perform public.decide_exam_absence(v_req, 'free_supp'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0961 C12: a student decided'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true); set local role authenticated;
  if public.exam_absence_file_key(v_req) is not null or exists (select 1 from exam.absence_request where id = v_req) then raise exception 'FAIL 0961 C13: another student sees the proof'; end if;
  reset role;

  -- D. the exam cell decides: free supplementary
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  select * into r from public.exam_absence_queue() q where q.id = v_req;
  if r.status <> 'pending' or not r.free_supp_ok or not r.reexam_ok then raise exception 'FAIL 0961 D1: %', row_to_json(r); end if;
  ok := false; begin perform public.decide_exam_absence(v_req, 'reject', ''); exception when others then ok := sqlerrm like 'Give the reason%'; end;
  if not ok then raise exception 'FAIL 0961 D2: declined without a reason'; end if;
  ok := false; begin perform public.decide_exam_absence(v_req, 're_exam'); exception when others then ok := sqlerrm like 'Give the date%'; end;
  if not ok then raise exception 'FAIL 0961 D3: special exam without a date'; end if;
  perform public.decide_exam_absence(v_req, 'free_supp', 'Certificate checked');
  ok := false; begin perform public.decide_exam_absence(v_req, 'reject', 'twice'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0961 D4: decided twice'; end if;
  reset role;
  if (select status || '/' || outcome from exam.absence_request where id = v_req) <> 'approved/free_supp' then raise exception 'FAIL 0961 D5'; end if;
  if not exists (select 1 from comms.notification where event_key = 'exam_absence_decided' and student_id = k1) then raise exception 'FAIL 0961 D6: the student was not told'; end if;

  -- E. the absent result is excused; the next supplementary is free and counts as a regular attempt
  delete from exam.supp_registration where student_id = k1 and course_id = c1;
  delete from exam.course_result where student_id = k1 and course_id = c1;
  insert into exam.course_result (school_id, semester_id, student_id, course_id, attempt, credits, cia, cia_max, ese, ese_max, grade, point, passed, counts, kind, published_at)
  values (11, v_sem, k1, c1, 1, 4, 30, 40, 0, 60, 'Ab', 0, false, true, 'regular', now());
  if not (select medical from exam.course_result where student_id = k1 and course_id = c1 and attempt = 1) then raise exception 'FAIL 0961 E1: absent result not excused'; end if;
  if app.real_attempts(k1, c1) <> 0 then raise exception 'FAIL 0961 E2: the excused absence counted as an attempt'; end if;
  insert into exam.exam_session (school_id, academic_year_id, name, term, assessment_type_id, kind, for_semester_id, fee_per_course)
  values (11, v_year, 'QA 0961 Supplementary', 1, v_type, 'supplementary', v_sem, 400) returning id into v_supp;
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  n := public.register_backlogs(v_supp, k1, c1);
  reset role;
  if n <> 1 then raise exception 'FAIL 0961 E3: % registered', n; end if;
  select sr.medical_id, sr.invoice_id, sr.attempt into r from exam.supp_registration sr where sr.session_id = v_supp and sr.student_id = k1 and sr.course_id = c1;
  if r.medical_id is distinct from v_req or r.invoice_id is not null then raise exception 'FAIL 0961 E4: % %', r.medical_id, r.invoice_id; end if;
  insert into exam.course_result (school_id, semester_id, student_id, course_id, attempt, credits, cia, cia_max, ese, ese_max, percent, grade, point, passed, counts, kind, published_at)
  values (11, v_sem, k1, c1, r.attempt, 4, 30, 40, 40, 60, 70, 'B', 6, true, true, 'supplementary', now());
  select kind, medical into r from exam.course_result where student_id = k1 and course_id = c1 and attempt = 2;
  if r.kind <> 'regular' or not r.medical then raise exception 'FAIL 0961 E5: % %', r.kind, r.medical; end if;
  if app.real_attempts(k1, c1) <> 1 then raise exception 'FAIL 0961 E6: attempts %', app.real_attempts(k1, c1); end if;

  -- F. declined, asked again, then a special exam; the free supplementary refused where the university runs the exams
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true); set local role authenticated;
  v_req2 := public.ask_exam_absence(k2, v_s, v_today - 2, '10:00', 'medical', 'Accident', v_key2);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.decide_exam_absence(v_req2, 'reject', 'The certificate has no doctor''s registration number');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true); set local role authenticated;
  if (select a.status from public.my_exam_absences(k2) a where a.exam_date = v_today - 2) <> 'rejected' then raise exception 'FAIL 0961 F1: decline not shown'; end if;
  v_req2 := public.ask_exam_absence(k2, v_s, v_today - 2, '10:00', 'medical', 'Accident (new certificate)', v_key2);
  reset role;
  update public.school set exam_mode = 'university' where id = 11;
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.decide_exam_absence(v_req2, 'free_supp'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0961 F2: free supplementary given where the university runs the exams'; end if;
  perform public.decide_exam_absence(v_req2, 're_exam', null, v_today + 5, '10:00', 'Room 12');
  reset role;
  update public.school set exam_mode = 'own' where id = 11;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true); set local role authenticated;
  select * into r from public.my_exam_absences(k2) a where a.exam_date = v_today - 2;
  if r.status <> 'approved' or r.outcome <> 're_exam' or r.re_exam_on <> v_today + 5 or r.re_exam_place <> 'Room 12' or r.can_ask then raise exception 'FAIL 0961 F3: %', row_to_json(r); end if;
  reset role;
  if not exists (select 1 from audit.audit_log where school_id = 11 and entity = 'Exam-day absence' and entity_id = v_req2::text) then raise exception 'FAIL 0961 F4: not logged'; end if;
  raise notice 'test-0961 OK: exam-day absence requests, decisions, free supplementary as a first attempt, special exam';
end $t$;
rollback;

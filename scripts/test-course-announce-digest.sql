-- Self-test for 0228 on Meridian (11): a course's teacher announces to the course; a registered student sees it and
-- another student does not; another teacher cannot announce to it; the announcement goes out through its own outbox
-- event to the teacher and the registered students; a student who chose the daily digest gets it in the app only until
-- the evening digest, which sends one message; urgent messages cannot be turned off; a pinned lesson material is listed
-- as a resource. Rolled back.
begin;
do $$ declare tu uuid := gen_random_uuid(); xu uuid := gen_random_uuid(); su uuid := gen_random_uuid(); ou uuid := gen_random_uuid();
  s public.semester; v_course bigint; v_stu bigint; v_sec bigint; v_subj bigint; v_t bigint; v_x bigint; v_other bigint; v_ann bigint; v_ann2 bigint;
  o public.notification_outbox; n int; ok boolean; v_lesson bigint; v_mat bigint; v_mode text;
begin
  select * into s from public.semester where school_id = 11 and is_current;
  -- a registered student, their section, and a subject of that course
  select r.student_id, pc.course_id, e.section_id, sb.id into v_stu, v_course, v_sec, v_subj
  from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id
  join public.student_enrollment e on e.student_id = r.student_id and e.academic_year_id = s.academic_year_id and e.status = 'active'
  join public.subject sb on sb.course_id = pc.course_id and sb.school_id = 11
  where r.semester_id = s.id and r.status not in ('dropped', 'withdrawn')
    and not exists (select 1 from public.profile p where p.student_id = r.student_id)
  limit 1;
  if v_stu is null then raise exception 'FAIL no registered student to test with'; end if;
  -- a student of the same year not registered for that course
  select e.student_id into v_other from public.student_enrollment e
  where e.academic_year_id = s.academic_year_id and e.status = 'active' and e.school_id = 11 and e.student_id <> v_stu
    and not exists (select 1 from public.profile p where p.student_id = e.student_id)
    and not exists (select 1 from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id
                    where r.student_id = e.student_id and r.semester_id = s.id and pc.course_id = v_course and r.status not in ('dropped', 'withdrawn'))
  limit 1;

  insert into auth.users (id, email, aud, role) select x, 'qa-cad-' || x || '@example.com', 'authenticated', 'authenticated' from unnest(array[tu, xu, su, ou]) x;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Course Teacher', 'qa-cad-t@example.com', 'subject_teacher') returning id into v_t;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Other Teacher', 'qa-cad-x@example.com', 'subject_teacher') returning id into v_x;
  insert into public.teacher_allotment (school_id, staff_id, section_id, subject_id, academic_year_id) values (11, v_t, v_sec, v_subj, s.academic_year_id);
  insert into public.profile (id, role, full_name, school_id, staff_id) values (tu, 'staff', 'QA Course Teacher', 11, v_t), (xu, 'staff', 'QA Other Teacher', 11, v_x);
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA Course Student', 11, v_stu);
  if v_other is not null then insert into public.profile (id, role, full_name, school_id, student_id) values (ou, 'student', 'QA Other Student', 11, v_other); end if;

  -- the other teacher cannot announce to the course
  perform set_config('request.jwt.claims', json_build_object('sub', xu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.post_course_announcement(v_course, s.id, 'QA Not mine', 'Body'); exception when others then ok := sqlerrm like 'Only the teachers%'; end;
  if not ok then raise exception 'FAIL another teacher announced to the course'; end if;
  reset role;
  -- the course's teacher announces
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  v_ann := public.post_course_announcement(v_course, s.id, 'QA Quiz on Monday', 'Bring calculators.');
  if not exists (select 1 from public.my_announce_courses() where course_id = v_course) then raise exception 'FAIL course not in my_announce_courses'; end if;
  reset role;
  -- the registered student sees it; another student does not
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  if not exists (select 1 from public.announcement where id = v_ann) then raise exception 'FAIL registered student cannot see it'; end if;
  reset role;
  if v_other is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
    if exists (select 1 from public.announcement where id = v_ann) then raise exception 'FAIL an unregistered student sees the course announcement'; end if;
    reset role;
  end if;
  -- its own outbox event, not the whole-school one
  if exists (select 1 from public.notification_outbox where ref_id = v_ann and event_key in ('announcement', 'announcement_students')) then raise exception 'FAIL went out as a school announcement'; end if;
  select * into o from public.notification_outbox where ref_id = v_ann and event_key = 'announcement_course';
  if o.id is null then raise exception 'FAIL no course outbox event'; end if;
  n := public.fan_out_course(o);
  if n < 0 then n := -n - 1; end if;
  if not exists (select 1 from public.notification where school_id = 11 and event_key = 'course_announcement' and student_id = v_stu and guardian_id is null and staff_id is null)
     or not exists (select 1 from public.notification where school_id = 11 and event_key = 'course_announcement' and staff_id = v_t) then
    raise exception 'FAIL not delivered to the student and the teacher (%)', n;
  end if;

  -- the student chooses the daily digest for course announcements; urgent ones cannot be changed
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.set_notification_pref('course_announcement', 'digest');
  select mode into v_mode from public.my_notification_prefs() where event_key = 'course_announcement';
  if v_mode <> 'digest' then raise exception 'FAIL preference not saved: %', v_mode; end if;
  ok := false; begin perform public.set_notification_pref('absence', 'off'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL an urgent message was turned off'; end if;
  reset role;
  -- an email channel for the institution (the log provider), so deliveries are made
  insert into public.notification_setting (school_id, channel, provider) values (11, 'email', 'log') on conflict (school_id, channel) do update set provider = 'log';
  update public.student set email = coalesce(email, 'qa-cad-stu@example.com') where id = v_stu;
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  v_ann2 := public.post_course_announcement(v_course, s.id, 'QA Lab moved', 'Lab is in room 204.');
  reset role;
  select * into o from public.notification_outbox where ref_id = v_ann2 and event_key = 'announcement_course';
  perform public.fan_out_course(o);
  if not (select digest_pending from public.notification where event_key = 'course_announcement' and student_id = v_stu and guardian_id is null and staff_id is null and dedupe_key like 's%' and title like '%QA Lab moved%') then
    raise exception 'FAIL not held for the digest';
  end if;
  if exists (select 1 from public.notification_delivery d join public.notification nn on nn.id = d.notification_id
             where nn.student_id = v_stu and nn.guardian_id is null and nn.staff_id is null and nn.title like '%QA Lab moved%') then
    raise exception 'FAIL sent straight away despite the digest';
  end if;
  n := public.send_notification_digests();
  if not exists (select 1 from public.notification_delivery d where d.school_id = 11 and d.dedupe_key like 'digest:%:s' || v_stu and d.body like '%QA Lab moved%') then
    raise exception 'FAIL no digest message (%)', n;
  end if;
  if exists (select 1 from public.notification where school_id = 11 and digest_pending) then raise exception 'FAIL digest left items pending'; end if;

  -- a pinned resource
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  v_lesson := public.log_lesson(v_sec, v_subj, current_date, 7::smallint, '{}'::bigint[], 'QA lesson', '[{"title": "QA Notes", "url": "https://example.com/qa-notes"}]'::jsonb);
  reset role;
  select id into v_mat from public.lesson_material where lesson_id = v_lesson;
  perform set_config('request.jwt.claims', json_build_object('sub', xu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.pin_lesson_material(v_mat, true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL another teacher pinned material'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.pin_lesson_material(v_mat, true);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  if not exists (select 1 from public.lesson_resources(v_sec, v_subj) where id = v_mat) then raise exception 'FAIL pinned resource not listed for the student'; end if;
  reset role;
  raise notice 'course announcements and digest ok';
end $$;
rollback;

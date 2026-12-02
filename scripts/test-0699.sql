-- Self-test for 0699 on Meridian (11, a college) and Greenfield (8, a school). Rolled back.
--  * a student sees the faculty directory only when the institution has it on; a hidden work phone stays hidden;
--  * another institution's staff never show; a school gets no directory;
--  * an in-charge posts to one or two of their own batches and is refused when the list holds another batch;
--  * only the office posts to the whole institution; a course teacher posts only to their own course, and only to batches they teach it in;
--  * a batch-limited course announcement is read only by students of those batches; students get the in-app notice.
begin;
do $$ declare
  u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u4 uuid := gen_random_uuid(); uo uuid := gen_random_uuid();
  usa uuid := gen_random_uuid(); usc uuid := gen_random_uuid(); usr uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ugs uuid := gen_random_uuid(); uw uuid := gen_random_uuid();
  t1 bigint; t2 bigint; t4 bigint; off bigint; tw bigint; g bigint;
  v_year bigint; v_sem bigint; v_secs bigint[]; sa bigint; sb bigint; sc bigint;
  v_subj bigint; v_course bigint; v_subj2 bigint; v_course2 bigint; ka bigint; kc bigint; rs bigint; bs bigint; other bigint;
  a1 bigint; a2 bigint; a3 bigint; n int; ok boolean; o comms.notification_outbox; sent int; rr record; kg bigint;
begin
  select sm.id, sm.academic_year_id into v_sem, v_year from public.semester sm where sm.school_id = 11 and sm.is_current limit 1;
  select array_agg(section_id) into v_secs from (select e.section_id from public.student_enrollment e where e.school_id = 11 and e.academic_year_id = v_year and not exists (select 1 from public.profile pp where pp.student_id = e.student_id)
                                                  group by e.section_id order by count(*) desc limit 4) q;
  sa := v_secs[1]; sb := v_secs[2]; sc := v_secs[3];
  select sj.id, sj.course_id into v_subj, v_course from public.subject sj where sj.school_id = 11 and sj.course_id is not null
     and exists (select 1 from acad.course_registration r join acad.programme_course pc on pc.id = r.programme_course_id where pc.course_id = sj.course_id and r.semester_id = v_sem) order by sj.id limit 1;
  select sj.id, sj.course_id into v_subj2, v_course2 from public.subject sj where sj.school_id = 11 and sj.course_id is not null and sj.course_id <> v_course order by sj.id limit 1;
  select min(student_id) into ka from public.student_enrollment ee where section_id = sa and academic_year_id = v_year and not exists (select 1 from public.profile pp where pp.student_id = ee.student_id);
  select min(student_id) into kc from public.student_enrollment ee where section_id = sc and academic_year_id = v_year and not exists (select 1 from public.profile pp where pp.student_id = ee.student_id);
  -- a registered student of the course, and the batch they attend it in
  select r.student_id, coalesce(r.attend_section_id, (select e.section_id from public.student_enrollment e where e.student_id = r.student_id and e.academic_year_id = v_year order by (e.status = 'active') desc limit 1))
    into rs, bs from acad.course_registration r join acad.programme_course pc on pc.id = r.programme_course_id
   where pc.course_id = v_course and r.semester_id = v_sem and r.status not in ('dropped', 'withdrawn') and not exists (select 1 from public.profile pp where pp.student_id = r.student_id) and r.student_id not in (ka, kc) order by r.id limit 1;
  select s.id into other from public.section s where s.school_id = 11 and s.id <> bs order by s.id limit 1;

  insert into auth.users (id, email, aud, role) values
    (u1, 'qa-fd-1@example.com', 'authenticated', 'authenticated'), (u2, 'qa-fd-2@example.com', 'authenticated', 'authenticated'),
    (u4, 'qa-fd-4@example.com', 'authenticated', 'authenticated'), (uo, 'qa-fd-o@example.com', 'authenticated', 'authenticated'),
    (usa, 'qa-fd-sa@example.com', 'authenticated', 'authenticated'), (usc, 'qa-fd-sc@example.com', 'authenticated', 'authenticated'),
    (usr, 'qa-fd-sr@example.com', 'authenticated', 'authenticated'), (ug, 'qa-fd-g@example.com', 'authenticated', 'authenticated'),
    (ugs, 'qa-fd-gs@example.com', 'authenticated', 'authenticated'), (uw, 'qa-fd-w@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Prof One', 'qa-fd-1@example.com', 'class_teacher') returning id into t1;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Prof Two', 'qa-fd-2@example.com', 'class_teacher') returning id into t2;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Prof Four', 'qa-fd-4@example.com', 'class_teacher') returning id into t4;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Office', 'qa-fd-o@example.com', 'office') returning id into off;
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA Westbridge Prof', 'qa-fd-w@example.com', 'class_teacher') returning id into tw;
  update public.teacher_allotment set is_class_teacher = false where academic_year_id = v_year and section_id in (sa, sb, sc) and is_class_teacher;
  -- t1: in charge of batches A and B, and teaches the course in both; t2: in charge of C; t4: teaches another course in A only
  insert into public.teacher_allotment (school_id, staff_id, section_id, subject_id, academic_year_id, is_class_teacher) values
    (11, t1, sa, v_subj, v_year, true), (11, t1, sb, v_subj, v_year, true), (11, t2, sc, v_subj, v_year, true), (11, t4, sa, v_subj2, v_year, false);
  insert into public.profile (id, role, full_name, school_id, staff_id) values (u1, 'staff', 'QA Prof One', 11, t1), (u2, 'staff', 'QA Prof Two', 11, t2),
    (u4, 'staff', 'QA Prof Four', 11, t4), (uo, 'staff', 'QA Office', 11, off), (uw, 'staff', 'QA Westbridge Prof', 14, tw);
  insert into public.profile (id, role, full_name, school_id, student_id) values (usa, 'student', 'QA Student A', 11, ka), (usc, 'student', 'QA Student C', 11, kc), (usr, 'student', 'QA Student R', 11, rs);
  -- a school student (Greenfield) for the "schools unchanged" checks
  select min(student_id) into kg from public.student_enrollment ee where school_id = 8 and not exists (select 1 from public.profile pp where pp.student_id = ee.student_id);
  insert into public.profile (id, role, full_name, school_id, student_id) values (ugs, 'student', 'QA School Student', 8, kg);
  insert into public.guardian (school_id, full_name, email) values (11, 'QA Parent FD', 'qa-fd-g@example.com') returning id into g;
  insert into public.guardian_student (guardian_id, student_id, school_id) values (g, ka, 11);
  insert into public.profile (id, role, full_name, school_id, guardian_id) values (ug, 'guardian', 'QA Parent FD', 11, g);

  -- the other institution's staff teaches a course there too (must never show in Meridian's directory)
  insert into public.teacher_allotment (school_id, staff_id, section_id, subject_id, academic_year_id, is_class_teacher)
    select 14, tw, (select s.id from public.section s where s.school_id = 14 limit 1), (select sj.id from public.subject sj where sj.school_id = 14 and sj.course_id is not null limit 1),
           (select ay.id from public.academic_year ay where ay.school_id = 14 and ay.is_current limit 1), false
     where exists (select 1 from public.subject sj where sj.school_id = 14 and sj.course_id is not null);

  -- ===== directory =====
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.save_my_card('prof1@meridian.in', '0141-2700001', 'Block B, cabin 4', 'Mon to Fri, 2 to 4', false, true, 'PhD, M.Tech', 'Databases', 'Teaches data structures.');
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', usa, 'role', 'authenticated')::text, true); set local role authenticated;
  if not public.faculty_directory_enabled() then raise exception 'FAIL directory should be on by default'; end if;
  select * into rr from public.faculty_directory() where staff_id = t1;
  if rr.staff_id is null then raise exception 'FAIL student does not see a teaching professor'; end if;
  if rr.work_email <> 'prof1@meridian.in' or rr.office_room <> 'Block B, cabin 4' or rr.qualifications <> 'PhD, M.Tech' or rr.bio is null then raise exception 'FAIL profile fields missing'; end if;
  if rr.work_phone is not null then raise exception 'FAIL a hidden work phone is visible to a student'; end if;
  if jsonb_array_length(rr.courses) < 1 then raise exception 'FAIL courses not taken from the teaching allocation'; end if;
  if exists (select 1 from public.faculty_directory() where staff_id in (select id from public.staff where school_id <> 11)) then raise exception 'FAIL another institution''s staff shows'; end if;
  if exists (select 1 from public.faculty_directory() where staff_id = off) then raise exception 'FAIL a non-teaching person is listed'; end if;
  ok := false; begin perform count(*) from public.staff_contact_card; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL direct read of contact cards'; end if;
  ok := false; begin perform public.set_faculty_directory(false); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a student switched the directory'; end if;
  ok := false; begin perform public.save_my_card('x@y.in', null, null, null, false, true, null, null, null); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a student saved a card'; end if;
  reset role;

  -- the professor chooses to show the phone: now it shows; the parent sees the directory too
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.save_my_card('prof1@meridian.in', '0141-2700001', 'Block B, cabin 4', 'Mon to Fri, 2 to 4', true, true, 'PhD, M.Tech', 'Databases', 'Teaches data structures.');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', usa, 'role', 'authenticated')::text, true); set local role authenticated;
  if (select work_phone from public.faculty_directory() where staff_id = t1) is distinct from '0141-2700001' then raise exception 'FAIL a shown work phone is not returned'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ug, 'role', 'authenticated')::text, true); set local role authenticated;
  if not exists (select 1 from public.faculty_directory() where staff_id = t1) then raise exception 'FAIL a parent does not see the directory'; end if;
  reset role;

  -- a professor can leave the directory; the office switches it off for students
  perform set_config('request.jwt.claims', json_build_object('sub', u4, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.save_my_card(null, null, null, null, false, false, null, null, null);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', usa, 'role', 'authenticated')::text, true); set local role authenticated;
  if exists (select 1 from public.faculty_directory() where staff_id = t4) then raise exception 'FAIL a professor who opted out is listed'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.set_faculty_directory(false);
  if (select count(*) from public.faculty_directory()) = 0 then raise exception 'FAIL staff lost the directory when it was switched off for students'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', usa, 'role', 'authenticated')::text, true); set local role authenticated;
  if public.faculty_directory_enabled() then raise exception 'FAIL directory still reported on'; end if;
  if exists (select 1 from public.faculty_directory()) then raise exception 'FAIL a student sees the directory while it is off'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.set_faculty_directory(true);
  reset role;

  -- a school gets no directory
  perform set_config('request.jwt.claims', json_build_object('sub', ugs, 'role', 'authenticated')::text, true); set local role authenticated;
  if exists (select 1 from public.faculty_directory()) or public.faculty_directory_enabled() then raise exception 'FAIL a school has a directory'; end if;
  reset role;

  -- ===== batch announcements =====
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  insert into comms.announcement (title, body, scope, section_id, academic_year_id, created_by) values ('QA own batch', 'x', 'section', sa, v_year, t1) returning id into a1;
  insert into comms.announcement (title, body, scope, section_id, section_ids, academic_year_id, created_by) values ('QA two batches', 'x', 'section', sa, array[sa, sb], v_year, t1) returning id into a2;
  ok := false; begin insert into comms.announcement (title, body, scope, section_id, academic_year_id, created_by) values ('QA other batch', 'x', 'section', sc, v_year, t1); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL an in-charge posted to another batch'; end if;
  ok := false; begin insert into comms.announcement (title, body, scope, section_id, section_ids, academic_year_id, created_by) values ('QA mixed', 'x', 'section', sa, array[sa, sc], v_year, t1); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a list holding another batch was accepted'; end if;
  ok := false; begin insert into comms.announcement (title, body, scope, academic_year_id, created_by) values ('QA whole', 'x', 'school', v_year, t1); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a professor posted to the whole institution'; end if;
  reset role;
  -- the subject-only teacher is not an in-charge: refused for the batch
  perform set_config('request.jwt.claims', json_build_object('sub', u4, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin insert into comms.announcement (title, body, scope, section_id, academic_year_id, created_by) values ('QA subject teacher batch', 'x', 'section', sa, v_year, t4); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a subject-only teacher posted to a batch'; end if;
  reset role;
  -- the office posts to any batch and to everyone
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true); set local role authenticated;
  insert into comms.announcement (title, body, scope, section_id, section_ids, academic_year_id, created_by) values ('QA office batches', 'x', 'section', sa, array[sa, sc], v_year, off) returning id into a3;
  insert into comms.announcement (title, body, scope, academic_year_id, created_by) values ('QA office whole', 'x', 'school', v_year, off);
  reset role;

  -- students read their own batch only; the in-app notice reaches them
  perform set_config('request.jwt.claims', json_build_object('sub', usa, 'role', 'authenticated')::text, true); set local role authenticated;
  if not exists (select 1 from comms.announcement where id = a2) or not exists (select 1 from comms.announcement where id = a1) then raise exception 'FAIL batch student cannot read'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', usc, 'role', 'authenticated')::text, true); set local role authenticated;
  if exists (select 1 from comms.announcement where id in (a1, a2)) then raise exception 'FAIL another batch''s student reads the post'; end if;
  if not exists (select 1 from comms.announcement where id = a3) then raise exception 'FAIL student of a chosen batch misses the office post'; end if;
  reset role;
  select * into o from comms.notification_outbox where ref_id = a2 and event_key = 'announcement_students';
  if o.id is null then raise exception 'FAIL no student notice queued'; end if;
  sent := public.fan_out_one(o);
  if sent < 1 then raise exception 'FAIL students not notified (%)', sent; end if;
  -- the single-batch path and the batch-list path both leave an inbox row for the batch's student, and none for another batch
  select * into o from comms.notification_outbox where ref_id = a1 and event_key = 'announcement_students';
  perform public.fan_out_one(o);
  if not exists (select 1 from comms.notification where student_id = ka and dedupe_key = 'announcement:' || a1 || ':s' || ka) then raise exception 'FAIL no inbox row for the batch student (single batch)'; end if;
  if not exists (select 1 from comms.notification where student_id = ka and dedupe_key = 'announcement:' || a2 || ':s' || ka) then raise exception 'FAIL no inbox row for the batch student (batch list)'; end if;
  if exists (select 1 from comms.notification where student_id = kc and dedupe_key in ('announcement:' || a1 || ':s' || kc, 'announcement:' || a2 || ':s' || kc)) then raise exception 'FAIL another batch''s student got an inbox row'; end if;

  -- ===== course announcements =====
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.post_course_announcement(v_course, v_sem, 'QA course whole', 'x', null);
  perform public.post_course_announcement(v_course, v_sem, 'QA course two', 'x', array[sa, sb]);
  ok := false; begin perform public.post_course_announcement(v_course, v_sem, 'QA course wrong batch', 'x', array[sa, sc]); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a course teacher chose a batch where they do not teach it'; end if;
  ok := false; begin perform public.post_course_announcement(v_course2, v_sem, 'QA other course', 'x', null); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a teacher posted to a course they do not teach'; end if;
  if not exists (select 1 from public.my_announce_courses() where course_id = v_course and jsonb_array_length(sections) = 2) then raise exception 'FAIL picker does not list the two batches'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u4, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.post_course_announcement(v_course2, v_sem, 'QA own course', 'x', array[sa]);
  ok := false; begin perform public.post_course_announcement(v_course, v_sem, 'QA not mine', 'x', null); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a teacher posted to another course'; end if;
  reset role;

  -- a batch-limited course notice: the registered student reads it only when their batch is chosen
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.post_course_announcement(v_course, v_sem, 'QA to their batch', 'x', array[bs]);
  perform public.post_course_announcement(v_course, v_sem, 'QA to another batch', 'x', array[other]);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', usr, 'role', 'authenticated')::text, true); set local role authenticated;
  if not exists (select 1 from comms.announcement where title = 'QA to their batch') then raise exception 'FAIL student misses a notice for their batch'; end if;
  if not exists (select 1 from comms.announcement where title = 'QA course whole') then raise exception 'FAIL student misses the whole-course notice'; end if;
  if exists (select 1 from comms.announcement where title = 'QA to another batch') then raise exception 'FAIL student reads a notice meant for another batch'; end if;
  reset role;
  select * into o from comms.notification_outbox where ref_id = (select id from comms.announcement where title = 'QA to another batch') and event_key = 'announcement_course';
  sent := public.fan_out_course(o);
  if exists (select 1 from comms.notification where student_id = rs and title like '%QA to another batch%') then raise exception 'FAIL student notified of another batch''s notice'; end if;

  select * into o from comms.notification_outbox where ref_id = (select id from comms.announcement where title = 'QA to their batch') and event_key = 'announcement_course';
  sent := public.fan_out_course(o);
  if not exists (select 1 from comms.notification where student_id = rs and title like '%QA to their batch%') then raise exception 'FAIL student of the chosen batch not notified'; end if;

  -- ===== a school is unchanged: its class teacher posts to own section (even a subject-only one), not to another; only the office to all =====
  declare ys bigint; s1 bigint; s2 bigint; s3 bigint; st1 bigint; ust uuid := gen_random_uuid(); sj bigint;
  begin
    select id into ys from public.academic_year where school_id = 8 and is_current;
    select array_agg(section_id) into v_secs from (select e.section_id from public.student_enrollment e where e.school_id = 8 and e.academic_year_id = ys group by e.section_id order by e.section_id limit 3) q;
    s1 := v_secs[1]; s2 := v_secs[2]; s3 := v_secs[3];
    select id into sj from public.subject where school_id = 8 limit 1;
    insert into auth.users (id, email, aud, role) values (ust, 'qa-fd-st@example.com', 'authenticated', 'authenticated');
    insert into public.staff (school_id, full_name, email, role) values (8, 'QA School Teacher', 'qa-fd-st@example.com', 'class_teacher') returning id into st1;
    update public.teacher_allotment set is_class_teacher = false where academic_year_id = ys and section_id = s1 and is_class_teacher;
    insert into public.teacher_allotment (school_id, staff_id, section_id, subject_id, academic_year_id, is_class_teacher) values
      (8, st1, s1, sj, ys, true), (8, st1, s2, sj, ys, false);
    insert into public.profile (id, role, full_name, school_id, staff_id) values (ust, 'staff', 'QA School Teacher', 8, st1);
    perform set_config('request.jwt.claims', json_build_object('sub', ust, 'role', 'authenticated')::text, true); set local role authenticated;
    insert into comms.announcement (title, body, scope, section_id, section_ids, academic_year_id, created_by) values ('QA school two', 'x', 'section', s1, array[s1, s2], ys, st1);
    ok := false; begin insert into comms.announcement (title, body, scope, section_id, academic_year_id, created_by) values ('QA school other', 'x', 'section', s3, ys, st1); exception when others then ok := true; end;
    if not ok then raise exception 'FAIL a school teacher posted to a class that is not theirs'; end if;
    ok := false; begin insert into comms.announcement (title, body, scope, academic_year_id, created_by) values ('QA school whole', 'x', 'school', ys, st1); exception when others then ok := true; end;
    if not ok then raise exception 'FAIL a school teacher posted to the whole school'; end if;
    reset role;
  end;
  raise notice 'PASS 0699';
end $$;
rollback;

-- Eternity Placement, package E demo hook (0417): plc.demo_extend_e gives the demo college a working recruiter portal, training and
-- mock tests. Runs inside plc.demo_rebuild (0401) after demo_extend_a / b / c / d, through the real functions where a demo login exists
-- (TPO head, demo student, demo recruiter), so the checks run. Made-up data only. Idempotent (the rebuild wipes the organisation first).
--   * Nimbus Software (the demo recruiter's company): more students registered for its drive, the drive opened to recruiters, consent
--     from most applicants (the demo student through plc.consent_set), the recruiter shortlists two and proposes an interview time.
--   * Training: an aptitude bootcamp (running, 3 sessions, attendance) and a finished interview-preparation course with certificates.
--   * Question bank (15 questions), an open mock test and a closed one with attempts and an opt-in leaderboard.
--   * A privacy notice, notifications for the demo logins.
begin;

create or replace function plc.demo_extend_e(p_org uuid, p_users jsonb) returns void
language plpgsql security definer set search_path = '' as $fn$
declare
  u_head uuid := (p_users ->> 'head')::uuid; u_stu uuid := (p_users ->> 'student')::uuid; u_placed uuid := (p_users ->> 'placed')::uuid;
  u_rec uuid := (p_users ->> 'recruiter')::uuid;
  c_nim bigint; d_nim bigint; j_nim bigint; v_ids bigint[]; s_demo bigint; s_placed bigint; tr1 bigint; tr2 bigint; ss bigint; t1 bigint; t2 bigint;
  q bigint[] := '{}'; v bigint; r record; n int := 0; a1 bigint; rd bigint;
  t0 timestamptz := date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
begin
  select id into c_nim from plc.company where org_id = p_org and name = 'Demo — Nimbus Software';
  select id into s_demo from plc.student where org_id = p_org and email = 'student@plc-demo.example.test';
  select id into s_placed from plc.student where org_id = p_org and email = 'placed@plc-demo.example.test';
  if c_nim is null or s_demo is null then return; end if;
  select d.id into d_nim from plc.drive d where d.org_id = p_org and d.company_id = c_nim order by d.id limit 1;
  select j.id into j_nim from plc.job j where j.org_id = p_org and j.drive_id = d_nim order by j.id limit 1;

  perform plc._demo_as(u_head);
  -- privacy notice and recruiter settings
  perform plc.privacy_save(p_org, 'The Training and Placement Cell of Eternity Institute of Technology (demo) uses your record to run placements. '
    || 'A company sees your profile, resume or contact details only for a drive you choose, and only what you agree to share. You can withdraw at any time '
    || 'on this page. You can ask for a copy of your data or for its erasure. Questions: placements@eit.example.test', 'placements@eit.example.test', 36, false, false);
  perform plc.recruiter_setting_save(p_org, array['full_name', 'programme', 'branch', 'batch_year', 'cgpa', 'skills', 'resume'], 'shortlisted', true, true, true, false);

  -- 1. recruiter portal: more applicants for the Nimbus drive, drive opened, consents
  if d_nim is not null and j_nim is not null then
    select array_agg(s.id) into v_ids from (select s.id from plc.student s where s.org_id = p_org and s.programme = 'B.Tech Computer Science' and s.status = 'active'
       and s.id <> s_demo and not exists (select 1 from plc.application a where a.job_id = j_nim and a.student_id = s.id) order by s.id limit 12) s;
    if v_ids is not null then
      begin perform plc.office_register(j_nim, v_ids, 'Demo: registered at the placement desk'); exception when others then raise notice 'demo register: %', sqlerrm; end;
    end if;
    perform plc.drive_share_set(p_org, d_nim, true);
    -- most applicants agreed to share their profile and resume (made-up consent for students without a demo login)
    for r in select a.id, a.student_id, row_number() over (order by a.id) k from plc.application a where a.job_id = j_nim and a.student_id <> s_demo loop
      if r.k % 5 <> 0 then
        insert into plc.consent (org_id, student_id, drive_id, scope, status) values (p_org, r.student_id, d_nim, 'profile_share', 'granted');
        if r.k % 3 <> 0 then insert into plc.consent (org_id, student_id, drive_id, scope, status) values (p_org, r.student_id, d_nim, 'resume_share', 'granted'); end if;
        if r.k <= 2 then insert into plc.consent (org_id, student_id, drive_id, scope, status) values (p_org, r.student_id, d_nim, 'contact_share', 'granted'); end if;
      end if;
    end loop;
    perform plc._demo_as(u_stu);
    if exists (select 1 from plc.application a where a.job_id = j_nim and a.student_id = s_demo) then
      perform plc.consent_set(p_org, d_nim, array['profile_share', 'resume_share'], true);
    end if;
    -- the recruiter shortlists the first two sharing applicants and proposes an interview time for one
    perform plc._demo_as(u_rec);
    select array_agg(x) into v_ids from (select a.id x from plc.application a where a.job_id = j_nim and a.student_id <> s_demo and plc._rec_can_see(p_org, a.id, 'profile_share')
       and a.status = 'registered' order by a.id limit 2) z;
    if v_ids is not null then
      begin perform plc.r_shortlist(p_org, v_ids, 'shortlisted', null); exception when others then raise notice 'demo shortlist: %', sqlerrm; end;
      select r2.id into rd from plc.round r2 where r2.drive_id = d_nim and r2.status = 'scheduled' and r2.starts_at > now() order by r2.seq limit 1;
      if rd is not null then
        begin perform plc.r_propose_slot(p_org, rd, v_ids[1], (select starts_at from plc.round where id = rd) + interval '30 minutes', 30, 'https://meet.example.test/nimbus-demo');
        exception when others then raise notice 'demo slot: %', sqlerrm; end;
      end if;
    end if;
    perform plc._demo_as(u_head);
  end if;

  -- 2. training: a running bootcamp and a finished course with certificates
  tr1 := plc.training_save(p_org, null, jsonb_build_object('name', 'Aptitude bootcamp', 'kind', 'aptitude', 'trainer', 'Demo trainer', 'mode', 'in_person',
           'venue_or_link', 'Seminar hall 1', 'starts_on', (t0 - interval '7 days')::date, 'ends_on', (t0 + interval '14 days')::date, 'schedule', 'Tue and Thu, 4 to 6 pm',
           'capacity', 40, 'status', 'ongoing', 'min_attendance_pct', 60, 'audience', jsonb_build_object('batch_years', jsonb_build_array(2026, 2027))));
  perform plc.training_session_save(p_org, tr1, null, t0 - interval '5 days' + interval '16 hours', t0 - interval '5 days' + interval '18 hours', 'Percentages and ratios');
  perform plc.training_session_save(p_org, tr1, null, t0 - interval '3 days' + interval '16 hours', t0 - interval '3 days' + interval '18 hours', 'Time and work');
  perform plc.training_session_save(p_org, tr1, null, t0 + interval '2 days' + interval '16 hours', t0 + interval '2 days' + interval '18 hours', 'Logical reasoning');
  select array_agg(s.id) into v_ids from (select s.id from plc.student s where s.org_id = p_org and s.status = 'active' order by s.id limit 24) s;
  perform plc.training_enrol(p_org, tr1, v_ids || s_demo);
  for r in select ts.id from plc.training_session ts where ts.training_id = tr1 and ts.starts_at < now() loop
    select array_agg(e.student_id) into v_ids from (select e.student_id from plc.enrolment e where e.training_id = tr1 order by e.student_id) e where (e.student_id % 4) <> 1;
    perform plc.training_attendance_mark(p_org, r.id, v_ids || s_demo);
  end loop;

  tr2 := plc.training_save(p_org, null, jsonb_build_object('name', 'Interview preparation', 'kind', 'interview_prep', 'trainer', 'Demo career coach', 'mode', 'online',
           'venue_or_link', 'https://meet.example.test/interview-prep', 'starts_on', (t0 - interval '40 days')::date, 'ends_on', (t0 - interval '30 days')::date,
           'status', 'ongoing', 'min_attendance_pct', 50));
  ss := plc.training_session_save(p_org, tr2, null, t0 - interval '40 days' + interval '15 hours', t0 - interval '40 days' + interval '17 hours', 'Telling your story');
  perform plc.training_session_save(p_org, tr2, null, t0 - interval '33 days' + interval '15 hours', t0 - interval '33 days' + interval '17 hours', 'Mock interviews');
  select array_agg(s.id) into v_ids from (select s.id from plc.student s where s.org_id = p_org order by s.id desc limit 15) s;
  perform plc.training_enrol(p_org, tr2, v_ids || s_demo || s_placed);
  for r in select ts.id from plc.training_session ts where ts.training_id = tr2 loop
    select array_agg(e.student_id) into v_ids from plc.enrolment e where e.training_id = tr2 and (e.student_id % 3) <> 0;
    perform plc.training_attendance_mark(p_org, r.id, v_ids || s_demo || s_placed);
  end loop;
  perform plc.training_complete(p_org, tr2);

  -- 3. question bank and tests
  v := plc.qb_save(p_org, null, '{"topic":"Quantitative","kind":"single","body":"A shirt costs 800 rupees after a 20% discount. What was the marked price?","options":["960","1000","1040","1200"],"answer":[1],"explanation":"0.8 x price = 800, so the price is 1000."}'); q := q || v;
  v := plc.qb_save(p_org, null, '{"topic":"Quantitative","kind":"single","body":"Two pipes fill a tank in 12 and 18 hours. Together they take:","options":["6 hours","7.2 hours","7.5 hours","15 hours"],"answer":[1],"explanation":"1/12 + 1/18 = 5/36, so 36/5 = 7.2 hours."}'); q := q || v;
  v := plc.qb_save(p_org, null, '{"topic":"Quantitative","kind":"numeric","body":"What is 15% of 240?","answer":{"value":36,"tolerance":0}}'); q := q || v;
  v := plc.qb_save(p_org, null, '{"topic":"Quantitative","kind":"single","body":"The average of 5 numbers is 20. One number is removed and the average becomes 18. Which number was removed?","options":["24","26","28","30"],"answer":[2]}'); q := q || v;
  v := plc.qb_save(p_org, null, '{"topic":"Quantitative","kind":"numeric","body":"Simple interest on 5000 rupees at 8% a year for 3 years (in rupees)?","answer":{"value":1200,"tolerance":0}}'); q := q || v;
  v := plc.qb_save(p_org, null, '{"topic":"Logical","kind":"single","body":"Find the next number: 2, 6, 12, 20, 30, ?","options":["40","42","44","48"],"answer":[1],"explanation":"Differences are 4, 6, 8, 10, 12."}'); q := q || v;
  v := plc.qb_save(p_org, null, '{"topic":"Logical","kind":"true_false","body":"If all roses are flowers and some flowers fade quickly, then some roses must fade quickly.","answer":[1],"explanation":"It does not follow."}'); q := q || v;
  v := plc.qb_save(p_org, null, '{"topic":"Logical","kind":"single","body":"Pointing to a man, Asha says: his mother is the only daughter of my mother. How is Asha related to the man?","options":["Sister","Mother","Aunt","Grandmother"],"answer":[1]}'); q := q || v;
  v := plc.qb_save(p_org, null, '{"topic":"Logical","kind":"multi","body":"Which of these are prime numbers?","options":["21","23","27","29"],"answer":[1,3]}'); q := q || v;
  v := plc.qb_save(p_org, null, '{"topic":"Logical","kind":"single","body":"In a code, CAT is written as DBU. How is DOG written?","options":["EPH","EPG","DPH","FQI"],"answer":[0]}'); q := q || v;
  v := plc.qb_save(p_org, null, '{"topic":"Verbal","kind":"single","body":"Choose the word closest in meaning to ABUNDANT.","options":["Scarce","Plentiful","Hidden","Ancient"],"answer":[1]}'); q := q || v;
  v := plc.qb_save(p_org, null, '{"topic":"Verbal","kind":"single","body":"Choose the correct sentence.","options":["Each of the students have a book.","Each of the students has a book.","Each of the student has books.","Each students has a book."],"answer":[1]}'); q := q || v;
  v := plc.qb_save(p_org, null, '{"topic":"Verbal","kind":"single","body":"Choose the opposite of CANDID.","options":["Frank","Guarded","Honest","Open"],"answer":[1]}'); q := q || v;
  v := plc.qb_save(p_org, null, '{"topic":"Technical","kind":"single","body":"Which data structure works first in, first out?","options":["Stack","Queue","Tree","Graph"],"answer":[1]}'); q := q || v;
  v := plc.qb_save(p_org, null, '{"topic":"Technical","kind":"multi","body":"Which of these are SQL commands that change data?","options":["SELECT","UPDATE","INSERT","GRANT"],"answer":[1,2]}'); q := q || v;

  t1 := plc.test_save(p_org, null, jsonb_build_object('title', 'Aptitude mock test 2', 'kind', 'aptitude', 'duration_min', 20, 'negative_marking', 0.25, 'pass_mark', 6,
          'closes_at', t0 + interval '7 days', 'max_attempts', 2, 'leaderboard', true, 'training_id', tr1,
          'description', 'Ten questions: quantitative, logical and verbal. Wrong answers lose a quarter of the marks.'));
  perform plc.test_set_questions(p_org, t1, q[1:4] || q[6:8] || q[11:13]);
  perform plc.test_set_status(p_org, t1, 'published');

  t2 := plc.test_save(p_org, null, jsonb_build_object('title', 'Aptitude mock test 1', 'kind', 'mixed', 'duration_min', 15, 'negative_marking', 0, 'pass_mark', 5,
          'opens_at', t0 - interval '14 days', 'closes_at', t0 - interval '7 days', 'max_attempts', 1, 'leaderboard', true));
  perform plc.test_set_questions(p_org, t2, q[1:3] || q[6:7] || q[9:10] || q[14:15]);
  update plc.test set status = 'published', opens_at = null, closes_at = null where id = t2;
  -- past attempts: the demo student and fifteen others, answers made up, graded by the real grader
  for r in select s.id, row_number() over (order by s.id) k from (select s.id from plc.student s where s.org_id = p_org and s.status <> 'debarred' and s.id <> s_demo order by s.id limit 15) s
           union all select s_demo, 99 loop
    insert into plc.test_attempt (org_id, test_id, student_id, started_at, deadline_at, answers, on_board)
    values (p_org, t2, r.id, t0 - interval '10 days', t0 - interval '10 days' + interval '15 minutes',
      jsonb_build_object(q[1]::text, jsonb_build_array(case when r.k % 3 = 0 then 0 else 1 end), q[2]::text, jsonb_build_array(case when r.k % 2 = 0 then 1 else 2 end),
        q[3]::text, case when r.k % 4 = 0 then '30' else '36' end, q[6]::text, jsonb_build_array(1), q[7]::text, jsonb_build_array(case when r.k % 5 = 0 then 0 else 1 end),
        q[9]::text, case when r.k % 2 = 0 then jsonb_build_array(1, 3) else jsonb_build_array(1) end, q[14]::text, jsonb_build_array(1)),
      r.k % 3 <> 1 or r.k = 99)
    returning id into a1;
    perform plc._test_grade(a1, 'submitted');
    update plc.test_attempt set submitted_at = t0 - interval '10 days' + interval '12 minutes' where id = a1;
  end loop;
  update plc.test set opens_at = t0 - interval '14 days', closes_at = t0 - interval '7 days', status = 'closed' where id = t2;

  -- 4. a few notices for the demo logins (email is off; the bell shows them)
  perform plc._demo_as(null);
  perform plc.notify(p_org, u_stu, 'reminder_test', 'test:' || t1);
  perform plc.notify(p_org, u_stu, 'training_seat', 'training:' || tr1);
  perform plc.notify(p_org, u_rec, 'slot_scheduled', 'drive:' || coalesce(d_nim, 0));
  perform plc.notify_office(p_org, 'slot_proposed', 'company:' || c_nim);
  perform plc._demo_as(null);
end $fn$;
revoke all on function plc.demo_extend_e(uuid, jsonb) from public, anon, authenticated, service_role;

commit;

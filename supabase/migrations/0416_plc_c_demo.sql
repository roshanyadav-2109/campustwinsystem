-- Eternity Placement, package C demo hook (0416): plc.demo_extend_c adds company contacts and follow-ups, a student flag, jobs with
-- eligibility, two drives (one with registration open for the demo student, one in progress with results and interview slots), an
-- internship outside drives, and the demo student's applications, through the real functions (as the demo TPO head and the demo
-- student), so the checks run. Runs inside plc.demo_rebuild (0401) after demo_extend_a / b. Made-up data only. Idempotent.
begin;

create or replace function plc.demo_extend_c(p_org uuid, p_users jsonb) returns void
language plpgsql security definer set search_path = '' as $fn$
declare
  u_head uuid := (p_users ->> 'head')::uuid; u_stu uuid := (p_users ->> 'student')::uuid;
  c_nim bigint; c_kav bigint; c_dec bigint; c_sah bigint; c_coa bigint;
  d1 bigint; d2 bigint; j1 bigint; j2 bigint; j3 bigint; j4 bigint; r1 bigint; r2 bigint; r3 bigint; r4 bigint;
  v_ids bigint[]; v_rows jsonb; v_pass bigint[]; t0 timestamptz := date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
  today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select id into c_nim from plc.company where org_id = p_org and name = 'Demo — Nimbus Software';
  select id into c_kav from plc.company where org_id = p_org and name = 'Demo — Kaveri Motors';
  select id into c_dec from plc.company where org_id = p_org and name = 'Demo — Deccan Analytics';
  select id into c_sah from plc.company where org_id = p_org and name = 'Demo — Sahyadri Bank';
  select id into c_coa from plc.company where org_id = p_org and name = 'Demo — Coastal Circuits';
  if c_nim is null or c_kav is null then return; end if;
  perform plc._demo_as(u_head);

  -- 1. CRM: contacts, notes, follow-ups (one overdue), a flag
  perform plc.contact_save(c_nim, '{"name":"Priya Nair","role":"Campus hiring lead","email":"priya.nair@nimbus.example.test","phone":"080 4000 1000","is_primary":true}');
  perform plc.contact_save(c_nim, '{"name":"Rahul Desai","role":"Engineering manager","email":"rahul.desai@nimbus.example.test"}');
  perform plc.contact_save(c_kav, '{"name":"S. Subramanian","role":"HR manager","email":"hr@kaveri.example.test","is_primary":true}');
  perform plc.interaction_add(c_nim, 'meeting', 'Agreed the 2026-27 campus drive: two rounds, about 15 offers.', today - 20, null);
  perform plc.interaction_add(c_dec, 'call', 'Interested in summer interns; asked for the brochure.', today - 12, today - 2);
  perform plc.interaction_add(c_sah, 'mail', 'Sent the placement brochure and last year''s numbers.', today - 5, today + 3);
  perform plc.interaction_add(c_coa, 'visit', 'Met the plant head at the industry meet.', today - 30, today + 6);
  perform plc.flag_def_save(p_org, 'undertaking', 'Signed placement undertaking');
  select array_agg(s.id) into v_ids from plc.student s where s.org_id = p_org and s.status = 'active';
  perform plc.student_flag_set(p_org, 'undertaking', v_ids, true);

  -- 2. drive 1: Nimbus, registration open, the demo student can apply
  d1 := plc.drive_save(p_org, null, c_nim, jsonb_build_object('title', 'Nimbus Software campus drive', 'kind', 'on_campus', 'starts_on', today + 7, 'ends_on', today + 8,
          'venue', 'Main auditorium', 'registration_deadline', now() + interval '5 days', 'public_mode', 'info',
          'instructions', 'Bring your college ID card and two copies of your resume. Laptops are not needed for the aptitude test.'));
  j1 := plc.job_save(p_org, null, c_nim, jsonb_build_object('title', 'Software Engineer', 'kind', 'job', 'location', 'Bengaluru', 'work_mode', 'hybrid',
          'ctc_min', 800000, 'ctc_max', 1000000, 'bond_months', 0, 'joining_date', today + 200, 'openings', 15, 'drive_id', d1,
          'description', 'Build and run cloud services. Training in the first three months.'));
  perform plc.eligibility_save(j1, '{"min_cgpa":7,"max_active_backlogs":0,"programmes":["B.Tech Computer Science","B.Tech Electronics"],"batch_years":[2026,2027],"flags":["undertaking"]}');
  perform plc.job_set_status(j1, 'open');
  perform plc.drive_set_status(d1, 'registration_open');
  r1 := plc.round_save(d1, null, jsonb_build_object('name', 'Aptitude test', 'kind', 'aptitude', 'mode', 'in_person', 'venue', 'Seminar hall 1',
          'starts_at', t0 + interval '7 days 10 hours', 'ends_at', t0 + interval '7 days 11 hours'));
  r2 := plc.round_save(d1, null, jsonb_build_object('name', 'Technical interview', 'kind', 'technical', 'mode', 'online', 'meet_provider', 'own',
          'meet_url', 'https://meet.example.test/nimbus-interviews', 'starts_at', t0 + interval '8 days 10 hours', 'ends_at', t0 + interval '8 days 17 hours'));

  -- 3. drive 2: Kaveri, in progress: registered by the office, aptitude results in, interviews booked
  d2 := plc.drive_save(p_org, null, c_kav, jsonb_build_object('title', 'Kaveri Motors GET hiring', 'kind', 'on_campus', 'starts_on', today - 3, 'ends_on', today + 2,
          'venue', 'Mechanical block', 'registration_deadline', now() + interval '1 day'));
  j2 := plc.job_save(p_org, null, c_kav, jsonb_build_object('title', 'Graduate Engineer Trainee', 'kind', 'job', 'location', 'Chennai', 'work_mode', 'onsite',
          'ctc_min', 450000, 'ctc_max', 520000, 'bond_months', 12, 'openings', 10, 'drive_id', d2));
  perform plc.eligibility_save(j2, '{"min_cgpa":6.5,"max_active_backlogs":0,"programmes":["B.Tech Mechanical","B.Tech Electronics"]}');
  perform plc.job_set_status(j2, 'open');
  perform plc.drive_set_status(d2, 'registration_open');
  select array_agg(s.id) into v_ids from plc.student s where s.org_id = p_org and s.user_id is null and s.programme in ('B.Tech Mechanical', 'B.Tech Electronics');
  perform plc.office_register(j2, v_ids, 'Demo: registered at the placement desk');
  perform plc.drive_save(p_org, d2, null, jsonb_build_object('title', 'Kaveri Motors GET hiring', 'kind', 'on_campus', 'starts_on', today - 3, 'ends_on', today + 2,
          'venue', 'Mechanical block', 'registration_deadline', now() - interval '4 days'));
  perform plc.drive_set_status(d2, 'in_progress');
  r3 := plc.round_save(d2, null, jsonb_build_object('name', 'Aptitude and technical test', 'kind', 'aptitude', 'mode', 'in_person', 'venue', 'Mechanical block, hall 2',
          'starts_at', t0 - interval '3 days' + interval '10 hours', 'ends_at', t0 - interval '3 days' + interval '12 hours'));
  r4 := plc.round_save(d2, null, jsonb_build_object('name', 'HR interview', 'kind', 'hr', 'mode', 'in_person', 'venue', 'Placement cell, room 4',
          'starts_at', t0 + interval '1 day 10 hours', 'ends_at', t0 + interval '1 day 16 hours'));
  select jsonb_agg(jsonb_build_object('key', s.roll_number, 'result', case when n % 3 = 0 then 'fail' when n % 7 = 0 then 'absent' else 'pass' end,
                                      'score', 40 + (n * 13) % 55))
    into v_rows
    from (select s.*, row_number() over (order by s.roll_number) n from plc.application a join plc.student s on s.id = a.student_id where a.job_id = j2) s;
  if v_rows is not null then perform plc.round_results(r3, v_rows, true); end if;
  select array_agg(a.id) into v_pass from plc.application a where a.job_id = j2 and a.status = 'shortlisted';
  if v_pass is not null then perform plc.slots_make(r4, v_pass, t0 + interval '1 day 10 hours', 20, 5, 'Panel A'); end if;

  -- 4. an internship outside drives (apply any time while open), and a draft job
  j3 := plc.job_save(p_org, null, c_dec, jsonb_build_object('title', 'Data Analyst Intern (summer)', 'kind', 'internship', 'location', 'Hyderabad', 'work_mode', 'remote',
          'stipend', 30000, 'openings', 6, 'description', 'Eight weeks, May to July. SQL and Python.'));
  perform plc.eligibility_save(j3, '{"min_cgpa":7.5,"batch_years":[2027]}');
  perform plc.job_set_status(j3, 'open');
  j4 := plc.job_save(p_org, null, c_sah, jsonb_build_object('title', 'Management Trainee', 'kind', 'job', 'location', 'Pune', 'ctc_min', 700000, 'ctc_max', 750000,
          'referral_note', 'Referred by an alumna working in the bank''s HR team.'));

  -- 5. the demo student applies (as themself, so eligibility and deadlines are checked)
  if u_stu is not null then
    perform plc._demo_as(u_stu);
    begin perform plc.apply(j1); exception when others then raise notice 'demo apply j1: %', sqlerrm; end;
    begin perform plc.apply(j3); exception when others then raise notice 'demo apply j3: %', sqlerrm; end;
  end if;
  perform plc._demo_as(null);
end $fn$;
revoke all on function plc.demo_extend_c(uuid, jsonb) from public, anon, authenticated, service_role;

commit;

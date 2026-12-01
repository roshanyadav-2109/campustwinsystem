-- Self-test for 0413 (recruiter resume key and view): run with test-0410 in the same dry run is not needed; this checks the gate alone.
--   python scripts/dry-run.py supabase/migrations/0413_plc_recruiter_resume.sql scripts/test-0413.sql
do $$
declare ur uuid := gen_random_uuid(); us uuid := gen_random_uuid(); uo uuid := gen_random_uuid(); o1 uuid := gen_random_uuid();
  c1 bigint; d1 bigint; j1 bigint; s1 bigint; a1 bigint; rid bigint; r jsonb;
begin
  insert into auth.users (id, email, aud, role, raw_app_meta_data) select x, 'qa-plce4-' || substr(x::text, 1, 8) || '@example.com', 'authenticated', 'authenticated', '{}' from unnest(array[ur, us, uo]) x;
  insert into core.organisation (id, name) values (o1, 'Sample — plc E4');
  insert into core.subscription (org_id, product_code, status) values (o1, 'placement', 'active');
  insert into plc.settings (org_id, display_name) values (o1, 'Sample E4');
  insert into core.membership (org_id, user_id, role) values (o1, uo, 'owner');
  insert into plc.company (org_id, name, status) values (o1, 'Acme E4', 'active') returning id into c1;
  insert into plc.drive (org_id, company_id, title, status) values (o1, c1, 'D', 'in_progress') returning id into d1;
  insert into plc.job (org_id, company_id, drive_id, title, status) values (o1, c1, d1, 'Dev', 'open') returning id into j1;
  insert into plc.student (org_id, roll_number, full_name, email, programme, batch_year, cgpa, user_id) values (o1, 'E41', 'Res One', 'r1@example.com', 'BTech', 2026, 9.1, us) returning id into s1;
  insert into plc.resume (org_id, student_id, title, data) values (o1, s1, 'Main', '{"skills":["SQL"]}') returning id into rid;
  insert into plc.application (org_id, job_id, student_id, resume_kind, resume_id) values (o1, j1, s1, 'built', rid) returning id into a1;
  insert into plc.recruiter_user (org_id, company_id, user_id, name) values (o1, c1, ur, 'R');
  insert into plc.drive_share (org_id, drive_id, open) values (o1, d1, true);
  perform set_config('request.jwt.claims', json_build_object('sub', ur, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.r_resume_view(o1, a1); raise exception 'FAIL 1: resume without consent'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  insert into plc.consent (org_id, student_id, drive_id, scope, status) values (o1, s1, d1, 'profile_share', 'granted'), (o1, s1, d1, 'resume_share', 'granted');
  perform set_config('request.jwt.claims', json_build_object('sub', ur, 'role', 'authenticated')::text, true); set local role authenticated;
  r := plc.r_resume_view(o1, a1);
  if r -> 'student' ->> 'name' <> 'Res One' or (r -> 'student' ->> 'email') is not null or (r -> 'education' ->> 'cgpa')::numeric <> 9.1 then raise exception 'FAIL 2: view %', r; end if;
  if plc.r_resume_key(o1, a1) is not null then raise exception 'FAIL 2: built resume has no key'; end if;
  reset role;
  -- typeable check-in code, office-only read
  declare tr bigint; ss bigint; j jsonb;
  begin
    insert into plc.training (org_id, name, kind, status) values (o1, 'T', 'aptitude', 'open') returning id into tr;
    insert into plc.training_session (org_id, training_id, starts_at, ends_at) values (o1, tr, now(), now() + interval '1 hour') returning id into ss;
    insert into plc.enrolment (org_id, training_id, student_id) values (o1, tr, s1);
    perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true); set local role authenticated;
    j := plc.training_session_qr(o1, ss, 10);
    if (j ->> 'code') !~ '^[a-z2-9]{8}$' or plc.training_session_code(o1, ss) ->> 'code' <> j ->> 'code' then raise exception 'FAIL 3: code %', j; end if;
    reset role;
    perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true); set local role authenticated;
    if plc.training_session_code(o1, ss) is not null then raise exception 'FAIL 3: student reads code'; end if;
    perform plc.training_checkin(o1, upper(j ->> 'code'));
    reset role;
    if not exists (select 1 from plc.training_attendance where session_id = ss and student_id = s1 and present) then raise exception 'FAIL 3: check-in'; end if;
  end;
  -- a late answer hands the attempt in and says so (no raise that would undo it)
  declare t1 bigint; q1 bigint; at1 bigint; j jsonb;
  begin
    insert into plc.question_bank (org_id, topic, kind, body, options, answer) values (o1, 'Q', 'single', '1+1', '["1","2"]', '[1]') returning id into q1;
    insert into plc.test (org_id, title, status) values (o1, 'T', 'published') returning id into t1;
    insert into plc.test_question (org_id, test_id, question_id, seq) values (o1, t1, q1, 1);
    insert into plc.test_attempt (org_id, test_id, student_id, deadline_at, answers) values (o1, t1, s1, now() - interval '2 minutes', jsonb_build_object(q1::text, '[1]'::jsonb)) returning id into at1;
    perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true); set local role authenticated;
    j := plc.test_answer(o1, at1, jsonb_build_object(q1::text, '[0]'::jsonb));
    if not coalesce((j ->> 'finished')::boolean, false) then raise exception 'FAIL 4: late answer %', j; end if;
    j := plc.test_paper(o1, at1);
    if not coalesce((j ->> 'finished')::boolean, false) then raise exception 'FAIL 4: paper %', j; end if;
    reset role;
    if (select status from plc.test_attempt where id = at1) <> 'timed_out' or (select score from plc.test_attempt where id = at1) <> 1 then raise exception 'FAIL 4: not handed in with saved answers'; end if;
  end;
  raise notice 'test-0413 passed';
end $$;

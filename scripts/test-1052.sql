-- Self-test for 1052 (Eternity Admissions online entrance test: bank, sections, random paper per applicant, slots and moves, autosave,
-- tab-switch limit, scoring with negative marks, written answers, the merit 'test' score). Rolled back by migrate.sh.
create or replace function pg_temp.refused(p_sql text, p_pat text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if sqlerrm ~* 'syntax error|does not exist|ambiguous|invalid input|unrecognized|column .* is of type' then raise exception 'TEST BUG: % in %', sqlerrm, p_sql; end if;
  if sqlerrm !~* p_pat then raise exception 'WRONG REASON for %: % (wanted %)', p_sql, sqlerrm, p_pat; end if;
  return true;
end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text end, true);
  perform set_config('adm.wok', '', true);
end $$;

do $$
declare
  uown uuid := gen_random_uuid(); o uuid; pb bigint; cyc bigint; fid bigint; ap1 bigint; ap2 bigint; a1 bigint; a2 bigint; q1 bigint; q2 bigint; q3 bigint; q4 bigint;
  t bigint; s1 bigint; s2 bigint; s3 bigint; b1 bigint; b2 bigint; tok1 text := encode(extensions.gen_random_bytes(32), 'hex'); tok2 text := encode(extensions.gen_random_bytes(32), 'hex');
  code text; at1 bigint; r jsonb; paper jsonb; n int; i int;
begin
  insert into auth.users (id, email, aud, role, raw_user_meta_data) values (uown, 'admissions@qa1052.example.org', 'authenticated', 'authenticated', '{"full_name":"Head"}');
  o := adm.signup_organisation('QA 1052 College', 'college', 'admissions@qa1052.example.org');
  insert into core.official_domain (account_id, domain) values (core.account_of_org(o), 'qa1052.example.org');
  cyc := adm._current_cycle(o);
  perform pg_temp.as_user(uown);
  pb := adm.save_programme(o, '{"code":"BBA","name":"BBA"}');
  fid := adm.save_form(o, jsonb_build_object('name', 'UG', 'is_open', true));
  code := (select public_code from adm.settings where org_id = o);
  insert into adm.applicant (org_id, email) values (o, 'a1@example.com') returning id into ap1;
  insert into adm.applicant (org_id, email) values (o, 'a2@example.com') returning id into ap2;
  insert into adm.application (org_id, cycle_id, form_id, applicant_id, app_no, status, full_name, programme1_id, submitted_at)
  values (o, cyc, fid, ap1, 'A27-1', 'submitted', 'Riya', pb, now()) returning id into a1;
  insert into adm.application (org_id, cycle_id, form_id, applicant_id, app_no, status, full_name, programme1_id, submitted_at)
  values (o, cyc, fid, ap2, 'A27-2', 'submitted', 'Aman', pb, now()) returning id into a2;
  insert into adm.applicant_session (org_id, applicant_id, token_hash, expires_at) values (o, ap1, encode(extensions.digest(tok1, 'sha256'), 'hex'), now() + interval '1 day');
  insert into adm.applicant_session (org_id, applicant_id, token_hash, expires_at) values (o, ap2, encode(extensions.digest(tok2, 'sha256'), 'hex'), now() + interval '1 day');

  -- A. the bank checks what it is told
  if not pg_temp.refused(format('select adm.save_question(%L, %L)', o, '{"pool":"Maths","kind":"single","prompt":"2+2?","options":["3","4"],"answer":[0,1]}'), 'exactly one right option') then raise exception 'FAIL A1'; end if;
  q1 := adm.save_question(o, '{"pool":"Maths","kind":"single","prompt":"2+2?","options":["3","4","5"],"answer":[1],"marks":4,"negative":1}');
  q2 := adm.save_question(o, '{"pool":"Maths","kind":"multi","prompt":"Even numbers?","options":["2","3","4"],"answer":[0,2],"marks":4,"negative":1}');
  q3 := adm.save_question(o, '{"pool":"Maths","kind":"number","prompt":"Pi to 2 places","answer":{"value":3.14,"tol":0.005},"marks":2}');
  q4 := adm.save_question(o, '{"pool":"Essay","kind":"text","prompt":"Why BBA?","marks":10}');
  if not pg_temp.refused(format('select adm.save_online_test(%L, %L)', o, '{"name":"BBA test","duration_min":30,"status":"ready","sections":[{"name":"Maths","pool":"Maths","count":5}]}'), 'has 3') then raise exception 'FAIL A2'; end if;
  t := adm.save_online_test(o, '{"name":"BBA test","duration_min":30,"status":"ready","max_tab_switches":3,"show_score":true,"reschedule_hours":24,"max_moves":1,
                                "sections":[{"name":"Maths","pool":"Maths","count":3},{"name":"Writing","pool":"Essay","count":1}]}');

  -- B. slots run the test; bulk assignment fills the earliest slot with places; one move allowed, only up to 24 hours before
  s1 := adm.save_slot(o, jsonb_build_object('kind', 'test', 'programme_id', pb, 'title', 'Test 1', 'starts_at', now() + interval '3 days', 'capacity', 1));
  s2 := adm.save_slot(o, jsonb_build_object('kind', 'test', 'programme_id', pb, 'title', 'Test 2', 'starts_at', now() + interval '4 days', 'capacity', 5));
  s3 := adm.save_slot(o, jsonb_build_object('kind', 'test', 'programme_id', pb, 'title', 'Test 3', 'starts_at', now() + interval '5 days', 'capacity', 5));
  perform adm.set_slot_test(o, s1, t); perform adm.set_slot_test(o, s2, t); perform adm.set_slot_test(o, s3, t);
  if adm.assign_test_slots(o, t) <> 2 then raise exception 'FAIL B1'; end if;
  if (select count(*) from adm.booking where slot_id = s1 and status = 'booked') <> 1 or (select count(*) from adm.booking where slot_id = s2 and status = 'booked') <> 1 then raise exception 'FAIL B2'; end if;
  perform pg_temp.as_user(null);
  b1 := (select id from adm.booking where application_id = a1 and status = 'booked');
  perform adm.portal_book(code, tok1, a1, case when (select slot_id from adm.booking where id = b1) = s1 then s2 else s1 end);
  if not pg_temp.refused(format('select adm.portal_book(%L, %L, %s, %s)', code, tok1, a1, s3), 'already moved') then raise exception 'FAIL B3'; end if;

  -- C. start: only in the window; the paper is drawn per applicant without answers
  b1 := (select id from adm.booking where application_id = a1 and status = 'booked');
  if not pg_temp.refused(format('select adm.portal_test_start(%L, %L, %s, %s)', code, tok1, a1, b1), 'The test opens at') then raise exception 'FAIL C1'; end if;
  update adm.slot set starts_at = now() - interval '5 minutes' where id = (select slot_id from adm.booking where id = b1);
  at1 := adm.portal_test_start(code, tok1, a1, b1);
  if adm.portal_test_start(code, tok1, a1, b1) <> at1 then raise exception 'FAIL C2: a second start made a new paper'; end if;
  r := adm.portal_test_paper(code, tok1, a1);
  if jsonb_array_length(r -> 'questions') <> 4 or (r::text like '%"answer"%') then raise exception 'FAIL C3 %', r; end if;
  if (select status from adm.booking where id = b1) <> 'attended' then raise exception 'FAIL C4'; end if;

  -- D. autosave, scoring with negative marks (q1 right +4, q2 wrong -1, q3 right +2), written answer marked later
  r := adm.portal_test_save(code, tok1, a1, jsonb_build_object(q1::text, 1, q2::text, '[0]'::jsonb, q3::text, '3.141', q4::text, 'I like business', '99999', 1),
                            '[{"e":"tab"},{"e":"fullscreen"}]');
  if r ->> 'status' <> 'in_progress' or (r ->> 'tab_switches')::int <> 1 then raise exception 'FAIL D1 %', r; end if;
  if (select answers ? '99999' from adm.attempt where id = at1) then raise exception 'FAIL D2: answer to a question not on the paper kept'; end if;
  r := adm.portal_test_save(code, tok1, a1, '{}', '[]', true);
  if r ->> 'status' <> 'submitted' then raise exception 'FAIL D3 %', r; end if;
  if (select auto_score from adm.attempt where id = at1) <> 5 or (select max_score from adm.attempt where id = at1) <> 20 or not (select needs_marking from adm.attempt where id = at1) then
    raise exception 'FAIL D4 % %', (select auto_score from adm.attempt where id = at1), (select max_score from adm.attempt where id = at1); end if;
  if (select total from adm.score where application_id = a1 and kind = 'test') <> 5 then raise exception 'FAIL D5'; end if;
  perform pg_temp.as_user(uown);
  if not pg_temp.refused(format('select adm.mark_written(%L, %s, %L)', o, at1, jsonb_build_object(q4::text, 11)), 'between 0 and') then raise exception 'FAIL D6'; end if;
  perform adm.mark_written(o, at1, jsonb_build_object(q4::text, 7));
  if (select total from adm.score where application_id = a1 and kind = 'test') <> 12 or (select needs_marking from adm.attempt where id = at1) then raise exception 'FAIL D7'; end if;

  -- E. too many tab switches ends the test by itself; time over hands it in
  perform pg_temp.as_user(null);
  b2 := (select id from adm.booking where application_id = a2 and status = 'booked');
  update adm.slot set starts_at = now() - interval '1 minute' where id = (select slot_id from adm.booking where id = b2);
  perform adm.portal_test_start(code, tok2, a2, b2);
  r := adm.portal_test_save(code, tok2, a2, '{}', '[{"e":"tab"},{"e":"tab"},{"e":"tab"},{"e":"tab"}]');
  if r ->> 'status' <> 'auto_submitted' or r ->> 'end_reason' not like 'Left the test window%' then raise exception 'FAIL E1 %', r; end if;
  update adm.attempt set status = 'in_progress', submitted_at = null, due_at = now() - interval '5 minutes' where application_id = a2;
  n := adm.close_due_attempts();
  if n < 1 or (select status from adm.attempt where application_id = a2) <> 'auto_submitted' then raise exception 'FAIL E2 %', n; end if;

  -- F. the result list and voiding
  perform pg_temp.as_user(uown);
  if (select count(*) from adm.test_results(o, t)) <> 2 then raise exception 'FAIL F1'; end if;
  perform adm.void_attempt(o, at1, 'Proven copying');
  if exists (select 1 from adm.score where application_id = a1 and kind = 'test') then raise exception 'FAIL F2'; end if;
  raise notice 'test-1052: all passed';
end $$;

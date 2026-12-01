-- Self-test for 0410 (Placement E: recruiter portal and consent). Rolled back by the dry run:
--   python scripts/dry-run.py supabase/migrations/0410_plc_recruiter_portal.sql scripts/test-0410.sql
-- Covers: invite (office only, hash stored, C1 unproven email refused, wrong email refused, throttle), my_recruiter, consent gate
-- (no consent = invisible; withdrawal blocks at once; resume and contact need their own consent; contact only after shortlist),
-- drive must be opened, another company's recruiter sees nothing, cross-org, recruiter cannot read tables, shortlist/results/slots,
-- small-cell suppression, field list never includes DOB/gender, recruiter functions all refuse non-recruiters.
do $$
declare
  uo uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); ur1 uuid := gen_random_uuid(); ur2 uuid := gen_random_uuid(); urx uuid := gen_random_uuid();
  us1 uuid := gen_random_uuid(); us2 uuid := gen_random_uuid(); upw uuid := gen_random_uuid(); uo2 uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid();
  c1 bigint; c2 bigint; d1 bigint; d2 bigint; j1 bigint; j2 bigint; s1 bigint; s2 bigint; a1 bigint; a2 bigint; rd bigint; r jsonb; tok text; tok2 text; tokpw text; n int; v bigint; f text;
begin
  insert into auth.users (id, email, aud, role, raw_app_meta_data) select x, 'qa-plce1-' || substr(x::text, 1, 8) || '@example.com', 'authenticated', 'authenticated', '{}'::jsonb
    from unnest(array[uo, uc, ur1, ur2, urx, us1, us2, uo2]) x;
  insert into auth.users (id, email, aud, role, raw_app_meta_data) values (upw, 'qa-plce1-pw@example.com', 'authenticated', 'authenticated', '{"pw_signup":"true","email_proven":"false"}');
  insert into core.organisation (id, name) values (o1, 'Sample — plc E1'), (o2, 'Sample — plc E1 b');
  insert into core.subscription (org_id, product_code, status) values (o1, 'placement', 'active'), (o2, 'placement', 'active');
  insert into plc.settings (org_id, display_name) values (o1, 'Sample E1'), (o2, 'Sample E1 b');
  insert into core.membership (org_id, user_id, role) values (o1, uo, 'owner'), (o2, uo2, 'owner');
  insert into plc.role_grant (org_id, user_id, role, scope) values (o1, uc, 'coordinator', '{}');
  insert into plc.company (org_id, name, status) values (o1, 'Acme QA', 'prospect') returning id into c1;
  insert into plc.company (org_id, name, status) values (o1, 'Beta QA', 'active') returning id into c2;
  insert into plc.drive (org_id, company_id, title, status) values (o1, c1, 'Acme drive', 'in_progress') returning id into d1;
  insert into plc.drive (org_id, company_id, title, status) values (o1, c2, 'Beta drive', 'in_progress') returning id into d2;
  insert into plc.job (org_id, company_id, drive_id, title, status) values (o1, c1, d1, 'Engineer', 'open') returning id into j1;
  insert into plc.job (org_id, company_id, drive_id, title, status) values (o1, c2, d2, 'Analyst', 'open') returning id into j2;
  insert into plc.student (org_id, roll_number, full_name, email, phone, dob, gender, programme, batch_year, cgpa, user_id)
  values (o1, 'R1', 'Stu One', 's1@example.com', '9000000001', '2003-01-01', 'female', 'BTech', 2026, 8.1, us1) returning id into s1;
  insert into plc.student (org_id, roll_number, full_name, email, phone, programme, batch_year, cgpa, user_id)
  values (o1, 'R2', 'Stu Two', 's2@example.com', '9000000002', 'BTech', 2026, 7.2, us2) returning id into s2;
  insert into plc.application (org_id, job_id, student_id) values (o1, j1, s1) returning id into a1;
  insert into plc.application (org_id, job_id, student_id) values (o1, j1, s2) returning id into a2;
  insert into plc.application (org_id, job_id, student_id) values (o1, j2, s1);
  insert into plc.round (org_id, drive_id, seq, name, kind, starts_at) values (o1, d1, 1, 'Technical', 'technical', now() + interval '2 days') returning id into rd;

  -- 1. invitations: office only; token hashed; viewer/student cannot
  perform set_config('request.jwt.claims', json_build_object('sub', us1, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.recruiter_invite_create(o1, c1, 'x@acme.example', 'X'); raise exception 'FAIL 1: student invited'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true); set local role authenticated;
  r := plc.recruiter_invite_create(o1, c1, 'qa-plce1-' || substr(ur1::text, 1, 8) || '@example.com', 'Rec One', 'company_admin'); tok := r ->> 'token';
  r := plc.recruiter_invite_create(o1, c2, 'qa-plce1-' || substr(ur2::text, 1, 8) || '@example.com', 'Rec Two'); tok2 := r ->> 'token';
  r := plc.recruiter_invite_create(o1, c1, 'qa-plce1-pw@example.com', 'PW'); tokpw := r ->> 'token';
  begin perform plc.recruiter_invite_create(o1, c1, 's1@example.com', 'Student'); raise exception 'FAIL 1: student email invited'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  if exists (select 1 from plc.recruiter_invite where token_hash = tok) or tok !~ '^rinv_[0-9a-f]{48}$' then raise exception 'FAIL 1: token stored in clear or bad'; end if;
  if (select status from plc.company where id = c1) <> 'invited' then raise exception 'FAIL 1: company not marked invited'; end if;
  if plc.recruiter_invite_peek(tok) ->> 'company' <> 'Acme QA' or plc.recruiter_invite_peek(tok)::text like '%' || substr(ur1::text, 1, 8) || '%' then raise exception 'FAIL 1: peek'; end if;

  -- 2. acceptance: wrong login refused, unproven password sign-up refused (C1), right login accepted once
  perform set_config('request.jwt.claims', json_build_object('sub', urx, 'role', 'authenticated')::text, true); set local role authenticated;
  if not (plc.recruiter_invite_accept(tok) ? 'error') then raise exception 'FAIL 2: other email accepted'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', upw, 'role', 'authenticated')::text, true); set local role authenticated;
  r := plc.recruiter_invite_accept(tokpw); if not (r ->> 'error' like '%not proven%') then raise exception 'FAIL 2: unproven email accepted %', r; end if;
  if plc.my_recruiter(o1) is not null then raise exception 'FAIL 2: unproven login became recruiter'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ur1, 'role', 'authenticated')::text, true); set local role authenticated;
  if plc.my_recruiter(o1) is not null then raise exception 'FAIL 2: recruiter before accepting'; end if;
  r := plc.recruiter_invite_accept(tok);
  if r ? 'error' then raise exception 'FAIL 2: %', r; end if;
  if plc.my_recruiter(o1) is null or not plc.has_role(o1, 'recruiter') or plc.role(o1) is not null then raise exception 'FAIL 2: accept did not link'; end if;
  if not (plc.recruiter_invite_accept(tok) ? 'error') then raise exception 'FAIL 2: token reused'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ur2, 'role', 'authenticated')::text, true); set local role authenticated;
  perform plc.recruiter_invite_accept(tok2);
  reset role;
  -- throttle: 10 bad tries an hour
  perform set_config('request.jwt.claims', json_build_object('sub', urx, 'role', 'authenticated')::text, true); set local role authenticated;
  for n in 1..9 loop perform plc.recruiter_invite_accept('rinv_' || repeat('a', 48)); end loop;
  begin perform plc.recruiter_invite_accept(tok2); raise exception 'FAIL 2: no throttle'; exception when others then if sqlerrm not like '%Too many%' then raise exception 'FAIL 2: throttle message %', sqlerrm; end if; end;
  reset role;

  -- 3. drive not opened: recruiter sees no drives and no applicants
  perform set_config('request.jwt.claims', json_build_object('sub', ur1, 'role', 'authenticated')::text, true); set local role authenticated;
  if jsonb_array_length(plc.r_drives(o1)) <> 0 then raise exception 'FAIL 3: closed drive visible'; end if;
  begin perform plc.r_applicants(o1, d1); raise exception 'FAIL 3: applicants of closed drive'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- recruiter cannot read the tables directly
  select count(*) into n from plc.student; if n <> 0 then raise exception 'FAIL 3: recruiter reads students'; end if;
  select count(*) into n from plc.application; if n <> 0 then raise exception 'FAIL 3: recruiter reads applications'; end if;
  select count(*) into n from plc.consent; if n <> 0 then raise exception 'FAIL 3: recruiter reads consent'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true); set local role authenticated;
  perform plc.drive_share_set(o1, d1, true); perform plc.drive_share_set(o1, d2, true);
  reset role;

  -- 4. consent gate
  perform set_config('request.jwt.claims', json_build_object('sub', ur1, 'role', 'authenticated')::text, true); set local role authenticated;
  r := plc.r_applicants(o1, d1);
  if jsonb_array_length(r -> 'rows') <> 0 then raise exception 'FAIL 4: applicants visible without consent %', r; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', us1, 'role', 'authenticated')::text, true); set local role authenticated;
  perform plc.consent_set(o1, d1, array['profile_share'], true);
  if jsonb_array_length(plc.my_consents(o1)) <> 2 then raise exception 'FAIL 4: my_consents %', plc.my_consents(o1); end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ur1, 'role', 'authenticated')::text, true); set local role authenticated;
  r := plc.r_applicants(o1, d1);
  if jsonb_array_length(r -> 'rows') <> 1 then raise exception 'FAIL 4: consented applicant not visible %', r; end if;
  if (r -> 'rows' -> 0) ?| array['email', 'phone', 'dob', 'gender'] then raise exception 'FAIL 4: contact or personal data shown %', r; end if;
  if (r -> 'rows' -> 0) ? 'resume' then raise exception 'FAIL 4: resume without resume consent'; end if;
  begin perform plc.r_applicant(o1, a2); raise exception 'FAIL 4: non-consenting applicant readable'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if plc.r_resume(o1, a1) is not null then raise exception 'FAIL 4: resume without consent'; end if;
  reset role;
  select count(*) into n from plc.access_event where org_id = o1 and entity = 'drive_applicants'; if n < 1 then raise exception 'FAIL 4: list view not logged'; end if;
  -- another company's recruiter sees nothing of drive 1
  perform set_config('request.jwt.claims', json_build_object('sub', ur2, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.r_applicants(o1, d1); raise exception 'FAIL 4: other company sees drive'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.r_applicant(o1, a1); raise exception 'FAIL 4: other company sees applicant'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if jsonb_array_length(plc.r_drives(o1)) <> 1 then raise exception 'FAIL 4: other company drive list'; end if;
  begin perform plc.r_drives(o2); raise exception 'FAIL 4: recruiter in other org'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- 5. contact only with contact consent AND after shortlist; shortlist by the recruiter
  perform set_config('request.jwt.claims', json_build_object('sub', us1, 'role', 'authenticated')::text, true); set local role authenticated;
  perform plc.consent_set(o1, d1, array['contact_share', 'resume_share'], true);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ur1, 'role', 'authenticated')::text, true); set local role authenticated;
  if plc.r_applicant(o1, a1) ? 'email' then raise exception 'FAIL 5: contact before shortlist'; end if;
  begin perform plc.r_shortlist(o1, array[a1, a2], 'shortlisted'); raise exception 'FAIL 5: shortlisted invisible applicant'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if plc.r_shortlist(o1, array[a1], 'shortlisted') <> 1 then raise exception 'FAIL 5: shortlist'; end if;
  r := plc.r_applicant(o1, a1);
  if not (r ? 'email') then raise exception 'FAIL 5: contact not shown after shortlist %', r; end if;
  reset role;
  select count(*) into n from plc.access_event where org_id = o1 and action = 'reveal_contact' and actor_kind = 'recruiter'; if n < 1 then raise exception 'FAIL 5: reveal not logged'; end if;
  -- the office closes contact entirely and narrows the fields
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.recruiter_setting_save(o1, array['full_name', 'dob'], 'never', true, true, true, false); raise exception 'FAIL 5: dob allowed'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform plc.recruiter_setting_save(o1, array['full_name', 'programme', 'cgpa', 'resume'], 'never', true, true, true, false);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ur1, 'role', 'authenticated')::text, true); set local role authenticated;
  r := plc.r_applicant(o1, a1);
  if r ? 'email' or r ? 'batch_year' then raise exception 'FAIL 5: setting not applied %', r; end if;
  foreach f in array plc.recruiter_visible_fields(o1) loop if f in ('dob', 'gender', 'email', 'phone') then raise exception 'FAIL 5: field list %', f; end if; end loop;
  reset role;

  -- 6. withdrawal blocks at once
  perform set_config('request.jwt.claims', json_build_object('sub', us1, 'role', 'authenticated')::text, true); set local role authenticated;
  perform plc.consent_set(o1, d1, array['profile_share'], false);
  reset role;
  if (select count(*) from plc.consent where student_id = s1 and drive_id = d1 and status = 'withdrawn') < 3 then raise exception 'FAIL 6: withdrawal did not cascade'; end if;
  begin delete from plc.consent where student_id = s1; raise exception 'FAIL 6: consent log deletable'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform set_config('request.jwt.claims', json_build_object('sub', ur1, 'role', 'authenticated')::text, true); set local role authenticated;
  if jsonb_array_length(plc.r_applicants(o1, d1) -> 'rows') <> 0 then raise exception 'FAIL 6: withdrawn applicant still listed'; end if;
  begin perform plc.r_applicant(o1, a1); raise exception 'FAIL 6: withdrawn applicant readable'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', us1, 'role', 'authenticated')::text, true); set local role authenticated;
  perform plc.consent_set(o1, d1, array['profile_share'], true);
  reset role;

  -- 7. slots (office approves), results, job post, stats suppression
  perform set_config('request.jwt.claims', json_build_object('sub', ur1, 'role', 'authenticated')::text, true); set local role authenticated;
  v := plc.r_propose_slot(o1, rd, a1, now() + interval '2 days', 30, 'https://meet.example.com/x');
  r := plc.r_results(o1, rd, jsonb_build_array(jsonb_build_object('application_id', a1, 'result', 'pass', 'score', 8), jsonb_build_object('application_id', a2, 'result', 'fail')));
  if (r ->> 'saved')::int <> 1 or jsonb_array_length(r -> 'problems') <> 1 then raise exception 'FAIL 7: results %', r; end if;
  v := plc.r_post_job(o1, d1, '{"title":"Intern QA","kind":"internship"}');
  r := plc.r_stats(o1);
  if (r -> 'drives' -> 0 ->> 'applied') is not null then raise exception 'FAIL 7: small cell shown %', r; end if;
  reset role;
  if (select status from plc.job where id = v) <> 'pending' then raise exception 'FAIL 7: recruiter job not pending'; end if;
  if (select approved from plc.slot where application_id = a1 and proposed_by = 'recruiter' and status = 'scheduled') then raise exception 'FAIL 7: proposal approved by itself'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true); set local role authenticated;
  if plc.slot_approve(o1, array[(select id from plc.slot where application_id = a1 and proposed_by = 'recruiter' and status = 'scheduled')], true) <> 1 then raise exception 'FAIL 7: approve'; end if;
  -- 8. deactivation
  perform plc.recruiter_set_active(o1, (select id from plc.recruiter_user where user_id = ur2), false, 'Left the company');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ur2, 'role', 'authenticated')::text, true); set local role authenticated;
  if plc.my_recruiter(o1) is not null then raise exception 'FAIL 8: deactivated recruiter still active'; end if;
  begin perform plc.r_drives(o1); raise exception 'FAIL 8: deactivated recruiter reads'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- 9. every r_* function refuses a non-recruiter (enumerated)
  perform set_config('request.jwt.claims', json_build_object('sub', us2, 'role', 'authenticated')::text, true); set local role authenticated;
  for f in select p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'plc'::regnamespace and p.proname like 'r\_%' loop
    begin
      execute 'select ' || regexp_replace(f, '\(.*$', '') || '(' || (select string_agg(case when btrim(t) = 'uuid' then quote_literal(o1) || '::uuid' else 'null' end, ', ')
          from unnest(string_to_array(regexp_replace(f, '^.*\((.*)\)$', '\1'), ',')) t) || ')';
      raise exception 'FAIL 9: % answered a student', f;
    exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  end loop;
  reset role;
  raise notice 'test-0410 passed';
end $$;

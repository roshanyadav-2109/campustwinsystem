-- Self-test for 0442 (Placement G: H1 recruiter offer visibility, M1 upgrade release, M8 term changes, L3, L4, L6).
--   python scripts/dry-run.py supabase/migrations/0442_plc_g_recruiter_offer_fixes.sql scripts/test-0442.sql
do $$
declare
  uh uuid := gen_random_uuid(); ur uuid := gen_random_uuid(); us1 uuid := gen_random_uuid(); us2 uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid();
  s1 bigint; s2 bigint; c1 bigint; d1 bigint; j1 bigint; a1 bigint; a2 bigint; f1 bigint; f2 bigint; f3 bigint; f4 bigint; f5 bigint; it bigint; n int; j jsonb; p1 bigint;
begin
  insert into auth.users (id, email, aud, role) select x, 'qa-plcg2-' || substr(x::text, 1, 8) || '@example.com', 'authenticated', 'authenticated'
    from unnest(array[uh, ur, us1, us2]) x;
  insert into core.organisation (id, name) values (o1, 'Sample — plc G recruiter');
  insert into core.subscription (org_id, product_code, status) values (o1, 'placement', 'active');
  insert into core.membership (org_id, user_id, role) values (o1, uh, 'owner');
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year, user_id) values (o1, 'H1', 'Shares', 'BTech', 2027, us1) returning id into s1;
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year, user_id) values (o1, 'H2', 'Never shared', 'BTech', 2027, us2) returning id into s2;
  insert into plc.company (org_id, name, status) values (o1, 'Hire Co', 'active') returning id into c1;
  insert into plc.recruiter_user (org_id, company_id, user_id, active) values (o1, c1, ur, true);
  insert into plc.recruiter_setting (org_id, allow_offers, allow_results) values (o1, true, false);
  insert into plc.drive (org_id, company_id, title, status) values (o1, c1, 'Hire drive', 'in_progress') returning id into d1;
  insert into plc.drive_share (org_id, drive_id, open) values (o1, d1, true);
  insert into plc.job (org_id, company_id, drive_id, title, status) values (o1, c1, d1, 'Engineer', 'open') returning id into j1;
  insert into plc.application (org_id, job_id, student_id) values (o1, j1, s1) returning id into a1;
  insert into plc.application (org_id, job_id, student_id) values (o1, j1, s2) returning id into a2;
  perform set_config('request.jwt.claims', json_build_object('sub', us1, 'role', 'authenticated')::text, true); set local role authenticated;
  perform plc.consent_set(o1, d1, array['profile_share'], true);
  reset role;

  -- ---------------------------------------------------------------- H1
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true); set local role authenticated;
  f1 := plc.record_offer(o1, a1, null, null, null, 'Engineer', 900000);                                              -- shared: visible
  f2 := plc.record_offer(o1, a2, null, null, null, 'Engineer', 900000);                                              -- not shared: hidden
  f3 := plc.record_offer(o1, null, s2, c1, 'offer', 'Off campus', 700000, '{}', null, null, null, null, 'Off campus offer');   -- office, no drive: hidden
  it := plc.save_internship(o1, null, s2, c1, 'Intern', 20000, current_date, null, null);                            -- office, no drive: hidden
  perform plc.set_offer_letter(f2, 'placement/' || o1 || '/offer/' || f2 || '/l.pdf', 'L.pdf');
  perform plc.set_offer_letter(f1, 'placement/' || o1 || '/offer/' || f1 || '/l.pdf', 'L.pdf');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ur, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from plc.recruiter_offers(o1, c1);
  if n <> 1 or not exists (select 1 from plc.recruiter_offers(o1, c1) where id = f1) then raise exception 'FAIL H1a: recruiter sees % offers', n; end if;
  if exists (select 1 from plc.recruiter_internships(o1, c1)) then raise exception 'FAIL H1b: office internship visible'; end if;
  if plc.offer_letter_key(o1, f2) is not null then raise exception 'FAIL H1c: letter of a student who did not share'; end if;
  begin perform plc.offer_set_status(f2, 'revoked', 'Not visible'); raise exception 'FAIL H1d: revoked a hidden offer';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.internship_feedback(it, '{"overall": 4}'); raise exception 'FAIL H1e: feedback on a hidden intern';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if plc.offer_letter_key(o1, f1) is null then raise exception 'FAIL H1h: shared offer letter refused'; end if;
  perform plc.update_offer(f1, 'Engineer II', 950000, '{}', null, null, null, null);   -- visible: allowed (M8 below)
  reset role;
  -- blacklisted company: shut out everywhere
  update plc.company set status = 'blacklisted', blacklist_reason = 'QA' where id = c1;
  perform set_config('request.jwt.claims', json_build_object('sub', ur, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.recruiter_offers(o1, c1); raise exception 'FAIL H1f: blacklisted company lists offers';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.offer_letter_key(o1, f1); end;
  if plc.offer_letter_key(o1, f1) is not null then raise exception 'FAIL H1g: blacklisted recruiter reads a letter'; end if;
  reset role;
  update plc.company set status = 'active', blacklist_reason = null where id = c1;

  -- ---------------------------------------------------------------- M8: the change above is kept and told
  if not exists (select 1 from plc.offer_term_change where offer_id = f1 and by_side = 'recruiter' and (old_terms ->> 'ctc_total')::numeric = 900000) then raise exception 'FAIL M8a: old terms not kept'; end if;
  if not exists (select 1 from plc.notification where org_id = o1 and user_id = us1 and kind = 'offer_changed') then raise exception 'FAIL M8b: student not told'; end if;
  if not exists (select 1 from plc.notification where org_id = o1 and user_id = uh and kind = 'offer_changed') then raise exception 'FAIL M8c: office not told'; end if;

  -- ---------------------------------------------------------------- M1: an upgrade releases the earlier offer
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true); set local role authenticated;
  p1 := plc.save_policy(o1, null, 'P', 2026, '{"max_offers":1,"dream_min_ctc":800000,"super_dream_min_ctc":1500000,"dream_attempts":1,"hike_multiple":1.5,"hike_min_gap":150000}');
  perform plc.activate_policy(p1);
  f4 := plc.record_offer(o1, null, s1, c1, 'offer', 'Regular', 500000, '{}', null, null, null, null, 'Regular first');
  perform plc.decide_offer(f4, true, null, 'Accepted on paper');
  perform plc.offer_set_status(f1, 'revoked', 'Replaced by the dream offer below');
  f5 := plc.record_offer(o1, null, s1, c1, 'offer', 'Dream', 1000000, '{}', null, null, null, null, 'Dream above the hike');
  j := plc.decide_offer(f5, true, null, 'Accepted on paper');
  reset role;
  if j ->> 'path' <> 'upgrade' then raise exception 'FAIL M1a: not an upgrade %', j; end if;
  if (select status from plc.offer where id = f4) <> 'released' then raise exception 'FAIL M1b: earlier offer still %', (select status from plc.offer where id = f4); end if;
  if (select count(*) from plc.offer where student_id = s1 and status in ('accepted', 'joined')) <> 1 then raise exception 'FAIL M1c: two accepted offers'; end if;
  if not exists (select 1 from plc.notification where org_id = o1 and kind = 'offer_released') then raise exception 'FAIL M1d: office not told'; end if;

  -- ---------------------------------------------------------------- L3, L4, L6
  perform set_config('request.jwt.claims', json_build_object('sub', ur, 'role', 'authenticated')::text, true); set local role authenticated;
  if exists (select 1 from jsonb_array_elements(plc.r_drives(o1)) x where x ->> 'all_applicants' is not null) then raise exception 'FAIL L3: total shown'; end if;
  begin perform plc.r_shortlist(o1, array[a1], 'shortlisted'); raise exception 'FAIL L6: shortlisted with results switched off';
  exception when others then if sqlerrm not like '%records results itself%' then raise exception 'FAIL L6: %', sqlerrm; end if; end;
  reset role;
  raise notice 'test-0442 passed';
end $$;

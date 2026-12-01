-- Self-test for 0414 (Placement D: my_offers, recruiter offer switch). Run (0400-0412 live):
--   python scripts/dry-run.py supabase/migrations/0414_plc_d_student_offers_recruiter_gate.sql scripts/test-0414.sql
do $$
declare
  uh uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ur uuid := gen_random_uuid(); uo uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); s1 bigint; s2 bigint; c1 bigint; dr bigint; jb bigint; jb2 bigint; ap bigint; ap2 bigint; f bigint; n int;
begin
  insert into auth.users (id, email, aud, role) select x2, 'qa-plcd14-' || substr(x2::text, 1, 8) || '@example.com', 'authenticated', 'authenticated' from unnest(array[uh, us, ur, uo]) x2;
  insert into core.organisation (id, name) values (o1, 'Sample — plc D 0414');
  insert into core.subscription (org_id, product_code, status) values (o1, 'placement', 'active');
  insert into core.membership (org_id, user_id, role) values (o1, uh, 'owner');
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year, user_id) values (o1, 'R1', 'One', 'BTech', 2027, us) returning id into s1;
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year, user_id) values (o1, 'R2', 'Two', 'BTech', 2027, uo) returning id into s2;
  insert into plc.company (org_id, name) values (o1, 'Acme') returning id into c1;
  insert into plc.recruiter_user (org_id, company_id, user_id, role) values (o1, c1, ur, 'company_admin');
  insert into plc.drive (org_id, company_id, title, status) values (o1, c1, 'Acme drive', 'registration_open') returning id into dr;
  insert into plc.drive_share (org_id, drive_id, open) values (o1, dr, true);
  insert into plc.job (org_id, company_id, drive_id, kind, title, ctc_max, status) values (o1, c1, dr, 'job', 'Eng', 600000, 'open') returning id into jb;
  insert into plc.application (org_id, job_id, student_id) values (o1, jb, s1) returning id into ap;
  insert into plc.job (org_id, company_id, drive_id, kind, title, ctc_max, status) values (o1, c1, dr, 'job', 'Eng 2', 600000, 'open') returning id into jb2;
  insert into plc.application (org_id, job_id, student_id) values (o1, jb2, s2) returning id into ap2;
  insert into plc.consent (org_id, student_id, drive_id, scope, status) values (o1, s1, dr, 'profile_share', 'granted');

  -- recruiter: blocked until the institution allows offers
  perform set_config('request.jwt.claims', json_build_object('sub', ur, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.record_offer(o1, ap, null, null, null, null, 600000); raise exception 'FAIL 1: recruiter recorded without the switch'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  insert into plc.recruiter_setting (org_id, allow_offers) values (o1, true) on conflict (org_id) do update set allow_offers = true;
  perform set_config('request.jwt.claims', json_build_object('sub', ur, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.record_offer(o1, ap2, null, null, null, null, 600000); raise exception 'FAIL 1b: offer for a non-consenting applicant'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  f := plc.record_offer(o1, ap, null, null, null, null, 600000);
  select count(*) into n from plc.recruiter_offers(o1, c1); if n <> 1 then raise exception 'FAIL 2: recruiter list %', n; end if;
  select count(*) into n from plc.offer; if n <> 0 then raise exception 'FAIL 3: recruiter reads the offer table'; end if;
  reset role;
  if (select source from plc.offer where id = f) <> 'recruiter' then raise exception 'FAIL 4: source'; end if;
  -- student: own offers with the company name; the other student sees none
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from plc.my_offers(o1) where company = 'Acme'; if n <> 1 then raise exception 'FAIL 5: my_offers %', n; end if;
  perform plc.accept_offer(f, 'test');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from plc.my_offers(o1); if n <> 0 then raise exception 'FAIL 6: other student sees offers'; end if;
  reset role;
  set local role anon;
  begin perform plc.my_offers(o1); raise exception 'FAIL 7: anon'; exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'test-0414 OK';
end $$;

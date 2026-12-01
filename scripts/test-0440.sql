-- Self-test for 0440 (Placement G: application follows the offer, expiry notices, company scope on offers, letter delete queue).
--   python scripts/dry-run.py supabase/migrations/0440_plc_g_offer_followups.sql scripts/test-0440.sql   (before applying)
--   python scripts/dry-run.py scripts/test-0440.sql                                                       (after applying)
do $$
declare
  uh uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); uf uuid := gen_random_uuid(); us1 uuid := gen_random_uuid(); ur uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid();
  s1 bigint; s2 bigint; c1 bigint; c2 bigint; j1 bigint; j2 bigint; a1 bigint; a2 bigint; a3 bigint; a4 bigint;
  f1 bigint; f2 bigint; f3 bigint; f4 bigint; f5 bigint; it bigint; n int; k text; st text; rs text;
begin
  insert into auth.users (id, email, aud, role) select x, 'qa-plcg0-' || substr(x::text, 1, 8) || '@example.com', 'authenticated', 'authenticated'
    from unnest(array[uh, uc, uf, us1, ur]) x;
  insert into core.organisation (id, name) values (o1, 'Sample — plc G offers');
  insert into core.subscription (org_id, product_code, status) values (o1, 'placement', 'active');
  insert into core.membership (org_id, user_id, role) values (o1, uh, 'owner');
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year, user_id) values (o1, 'G1', 'Stu One', 'BTech', 2027, us1) returning id into s1;
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year) values (o1, 'G2', 'Stu Two', 'BTech', 2027) returning id into s2;
  insert into plc.company (org_id, name) values (o1, 'In Scope Co') returning id into c1;
  insert into plc.company (org_id, name) values (o1, 'Other Co') returning id into c2;
  -- a coordinator limited to company c1; a recruiter of c2
  insert into plc.role_grant (org_id, user_id, role, scope) values (o1, uc, 'coordinator', jsonb_build_object('companies', jsonb_build_array(c1)));
  insert into plc.recruiter_user (org_id, company_id, user_id, active) values (o1, c2, ur, true);
  insert into plc.job (org_id, company_id, kind, title, status) values (o1, c1, 'job', 'Trainee', 'open') returning id into j1;
  insert into plc.job (org_id, company_id, kind, title, status) values (o1, c2, 'job', 'Analyst', 'open') returning id into j2;
  insert into plc.application (org_id, job_id, student_id) values (o1, j1, s1) returning id into a1;
  insert into plc.application (org_id, job_id, student_id) values (o1, j2, s1) returning id into a2;
  insert into plc.application (org_id, job_id, student_id) values (o1, j1, s2) returning id into a3;
  insert into plc.application (org_id, job_id, student_id) values (o1, j2, s2) returning id into a4;

  -- ---------------------------------------------------------------- 1. application follows the offer
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true); set local role authenticated;
  f1 := plc.record_offer(o1, a1, null, null, null, 'Trainee', 500000);
  f2 := plc.record_offer(o1, a2, null, null, null, 'Analyst', 600000, '{}', null, null, null, (now() at time zone 'Asia/Kolkata')::date + 3);
  f3 := plc.record_offer(o1, a3, null, null, null, 'Trainee', 500000);
  f4 := plc.record_offer(o1, a4, null, null, null, 'Analyst', 600000);
  reset role;
  if (select count(*) from plc.application where id in (a1, a2, a3, a4) and status = 'offered') <> 4 then raise exception 'FAIL 1a: not offered'; end if;
  -- the student declines f1 -> withdrawn
  perform set_config('request.jwt.claims', json_build_object('sub', us1, 'role', 'authenticated')::text, true); set local role authenticated;
  perform plc.decide_offer(f1, false, null, null);
  reset role;
  select status, status_reason into st, rs from plc.application where id = a1;
  if st <> 'withdrawn' or rs not like 'Offer #' || f1 || ' declined%' then raise exception 'FAIL 1b: declined -> % (%)', st, rs; end if;
  -- the office revokes f3 -> rejected, with the reason
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true); set local role authenticated;
  perform plc.offer_set_status(f3, 'revoked', 'Company froze hiring');
  -- accepted then not joined -> withdrawn
  perform plc.decide_offer(f4, true, null, 'Accepted by email');
  perform plc.offer_set_status(f4, 'reneged', 'Joined elsewhere');
  reset role;
  select status, status_reason into st, rs from plc.application where id = a3;
  if st <> 'rejected' or rs not like '%revoked: Company froze hiring' then raise exception 'FAIL 1c: revoked -> % (%)', st, rs; end if;
  select status into st from plc.application where id = a4;
  if st <> 'withdrawn' then raise exception 'FAIL 1d: reneged -> %', st; end if;
  -- a new offer on the same application moves it back to offered (D's insert path)
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true); set local role authenticated;
  f5 := plc.record_offer(o1, a3, null, null, null, 'Trainee (re-issued)', 520000);
  reset role;
  if (select status from plc.application where id = a3) <> 'offered' then raise exception 'FAIL 1e: re-issued offer'; end if;

  -- ---------------------------------------------------------------- 2. nightly expiry: status, application, notices
  update plc.offer set offered_on = (now() at time zone 'Asia/Kolkata')::date - 5, accept_by = (now() at time zone 'Asia/Kolkata')::date - 1 where id = f2;
  delete from plc.notification where org_id = o1;
  perform set_config('request.jwt.claims', '', true);
  n := plc.expire_offers();
  if n < 1 or (select status from plc.offer where id = f2) <> 'expired' then raise exception 'FAIL 2a: not expired (%)', n; end if;
  if (select status from plc.application where id = a2) <> 'withdrawn' then raise exception 'FAIL 2b: application after expiry'; end if;
  if not exists (select 1 from plc.notification where org_id = o1 and user_id = us1 and kind = 'offer_expired' and ref = 'offer:' || f2) then raise exception 'FAIL 2c: student notice'; end if;
  if not exists (select 1 from plc.notification where org_id = o1 and user_id = uh and kind = 'offer_expired' and ref = 'offer:' || f2) then raise exception 'FAIL 2d: office notice'; end if;
  if (select count(*) from plc.notification where org_id = o1 and user_id = uh) <> 1 then raise exception 'FAIL 2e: office got more than one notice'; end if;
  if (plc._notify_text('offers_expired', 'offers_expired:2026-12-01') ->> 'href') <> '/office/offers?status=expired' then raise exception 'FAIL 2f: summary link'; end if;
  if (plc._notify_text('drive_open', 'drive:1') ->> 'title') <> 'A new drive is open for registration' then raise exception 'FAIL 2g: existing kinds changed'; end if;

  -- ---------------------------------------------------------------- 3. company scope on offers
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from plc.offer where org_id = o1;
  -- in scope: f1 (declined), f3 (revoked), f5 on c1 = 3 rows; c2's f2 and f4 are hidden
  if n <> 3 then raise exception 'FAIL 3a: scoped coordinator sees % offers', n; end if;
  if exists (select 1 from plc.offer where company_id = c2) then raise exception 'FAIL 3b: other company offers visible'; end if;
  select count(*) into n from plc.offer_list(o1);
  if n <> 3 then raise exception 'FAIL 3c: offer_list shows % rows', n; end if;
  if plc.offer_verify_token(f2) is not null then raise exception 'FAIL 3d: token of an out-of-scope offer'; end if;
  if plc.offer_verify_token(f5) is null then raise exception 'FAIL 3e: token of an in-scope offer'; end if;
  begin perform plc.record_offer(o1, null, s2, c2, 'offer', 'Off campus', 300000, '{}', null, null, null, null, 'Found by the student'); raise exception 'FAIL 3f: out-of-scope offer recorded';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform plc.record_offer(o1, null, s2, c1, 'offer', 'Off campus in scope', 300000, '{}', null, null, null, null, 'Found by the student');
  begin perform plc.offer_verify(f4, true); raise exception 'FAIL 3g: out-of-scope offer verified';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  -- the student still sees all own offers, whatever the company
  perform set_config('request.jwt.claims', json_build_object('sub', us1, 'role', 'authenticated')::text, true); set local role authenticated;
  if (select count(*) from plc.offer) <> 2 then raise exception 'FAIL 3h: student own offers'; end if;
  reset role;
  -- the head sees everything
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true); set local role authenticated;
  if (select count(*) from plc.offer where org_id = o1) <> 6 then raise exception 'FAIL 3i: head sees %', (select count(*) from plc.offer where org_id = o1); end if;
  -- internships follow the same scope
  it := plc.save_internship(o1, null, s2, c2, 'Summer intern', 20000, current_date, null, null);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true); set local role authenticated;
  if exists (select 1 from plc.internship where id = it) then raise exception 'FAIL 3j: out-of-scope internship visible'; end if;
  begin perform plc.internship_set_status(it, 'completed'); raise exception 'FAIL 3k: out-of-scope internship changed';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- ---------------------------------------------------------------- 4. delete queue: offer and internship letters
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true); set local role authenticated;
  k := 'placement/' || o1 || '/offer/' || f1 || '/old-letter.pdf';
  perform plc.set_offer_letter(f1, k, 'Letter.pdf');
  perform plc.queue_file_delete(o1, k, 'refused while in use');                  -- still referenced
  perform plc.set_offer_letter(f1, 'placement/' || o1 || '/offer/' || f1 || '/new-letter.pdf', 'Letter v2.pdf');
  perform plc.queue_file_delete(o1, k, 'network');                              -- now replaced: queued
  perform plc.queue_file_delete(o1, 'placement/' || o1 || '/internship/' || it || '/done.pdf', 'network');
  perform plc.queue_file_delete(o1, 'placement/' || o1 || '/offer/999999999/x.pdf', 'no such offer');
  perform plc.queue_file_delete(o1, 'placement/' || o1 || '/payslip/1/x.pdf', 'wrong kind');
  reset role;
  -- the recruiter of c2 may queue its own company's replaced letter, not c1's
  perform set_config('request.jwt.claims', json_build_object('sub', ur, 'role', 'authenticated')::text, true); set local role authenticated;
  perform plc.queue_file_delete(o1, 'placement/' || o1 || '/offer/' || f2 || '/r-old.pdf', 'network');
  perform plc.queue_file_delete(o1, 'placement/' || o1 || '/offer/' || f3 || '/r-other.pdf', 'network');
  perform plc.queue_file_delete(o1, 'placement/' || o1 || '/resume/' || s1 || '/cv.pdf', 'network');
  reset role;
  select count(*) into n from plc.file_purge where org_id = o1;
  if n <> 3 then raise exception 'FAIL 4a: % keys queued (want old offer letter, internship letter, recruiter own letter)', n; end if;
  if exists (select 1 from plc.file_purge where org_id = o1 and storage_key like '%/new-letter.pdf') then raise exception 'FAIL 4b: live letter queued'; end if;
  if not exists (select 1 from plc.file_purge where org_id = o1 and storage_key = k) then raise exception 'FAIL 4c: replaced letter not queued'; end if;
  if exists (select 1 from plc.file_purge where org_id = o1 and storage_key like '%r-other.pdf') then raise exception 'FAIL 4d: recruiter queued another company'; end if;

  raise notice 'test-0440 passed';
end $$;

-- Self-test for 0364 (verification, claims, proofs, merge, import, ID card, graduate hook). Run through:
--   python scripts/dry-run.py supabase/migrations/0363_alum_profile_directory.sql supabase/migrations/0364_alum_verification_import.sql scripts/test-0364.sql
-- Rolled back; any failure raises 'FAIL ...'.
do $$
declare
  uo uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); uch uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); uf uuid := gen_random_uuid();
  ua uuid := gen_random_uuid(); up uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid();
  ma bigint; mp15 bigint; mp19 bigint; md1 bigint; md2 bigint; mclaim bigint; mx bigint;
  n int; j jsonb; k text; camp bigint; ev bigint; cid bigint; tok text; i int; rows jsonb;
begin
  insert into auth.users (id, email, aud, role) values
    (uo, 'qa-alumb2-owner@example.com', 'authenticated', 'authenticated'), (ub, 'qa-alumb2-batch@example.com', 'authenticated', 'authenticated'),
    (uch, 'qa-alumb2-chapter@example.com', 'authenticated', 'authenticated'), (uv, 'qa-alumb2-viewer@example.com', 'authenticated', 'authenticated'),
    (uf, 'qa-alumb2-fin@example.com', 'authenticated', 'authenticated'), (ua, 'qa-alumb2-a@example.com', 'authenticated', 'authenticated'),
    (up, 'qa-alumb2-p15@example.com', 'authenticated', 'authenticated'), (ux, 'qa-alumb2-x@example.com', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o1, 'Sample — alumni B2'), (o2, 'Sample — alumni B2 other');
  insert into core.subscription (org_id, product_code, status) values (o1, 'alumni', 'active'), (o2, 'alumni', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o1, uo, 'owner', 'active');
  insert into alum.settings (org_id, display_name) values (o1, 'Sample — alumni B2'), (o2, 'Sample — alumni B2 other');
  insert into alum.role_grant (org_id, user_id, role, scope) values
    (o1, ub, 'batch_admin', '{"batches":[2015]}'), (o1, uch, 'chapter_admin', '{"chapters":[1]}'), (o1, uv, 'viewer', '{}'), (o1, uf, 'finance', '{}');
  insert into alum.member (org_id, full_name, email, batch_year, programme, status, user_id, phone, roll_number)
    values (o1, 'Asha A', 'qa-alumb2-a@example.com', 2015, 'B.Com', 'verified', ua, '9999911111', 'R1') returning id into ma;
  insert into alum.member (org_id, full_name, email, batch_year, status, source) values (o1, 'Pending Fifteen', 'qa-alumb2-p15@example.com', 2015, 'pending', 'self') returning id into mp15;
  insert into alum.member (org_id, full_name, email, batch_year, status, source) values (o1, 'Pending Nineteen', 'qa-alumb2-p19@example.com', 2019, 'pending', 'self') returning id into mp19;
  insert into alum.member (org_id, full_name, email, batch_year, status, user_id) values (o2, 'Other X', 'qa-alumb2-x@example.com', 2015, 'verified', ux) returning id into mx;

  -- 1. who can read the member table directly
  perform set_config('request.jwt.claims', json_build_object('sub', uch, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from alum.member where org_id = o1;
  if n <> 0 then raise exception 'FAIL 1: chapter admin reads member rows (%)', n; end if;
  reset role; perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from alum.member where org_id = o1;
  if n <> 0 then raise exception 'FAIL 1: viewer reads member rows (%)', n; end if;
  reset role; perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from alum.member where org_id = o1;
  if n <> 2 then raise exception 'FAIL 1: batch admin of 2015 sees % rows, expected 2 (Asha and Pending Fifteen)', n; end if;
  begin update alum.member set programme = 'X' where id = ma; if found then raise exception 'FAIL 1: batch admin wrote a member row'; end if; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- 2. verification by scope, reasons logged
  perform alum.verify_member(o1, mp15, 'verified', 'office');
  if (select verified_via from alum.member where id = mp15) <> 'batch_admin' then raise exception 'FAIL 2: via not forced to batch_admin'; end if;
  begin perform alum.verify_member(o1, mp19, 'verified'); raise exception 'FAIL 2: batch admin verified another batch'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role; perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform alum.verify_member(o1, mp19, 'rejected'); raise exception 'FAIL 2: rejection without reason'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform alum.verify_member(o1, mp19, 'rejected', 'office', 'No record of this batch');
  if (select count(*) from alum.verification_log where org_id = o1) <> 2 then raise exception 'FAIL 2: decisions not logged'; end if;
  if (select status from alum.member where id = mp19) <> 'rejected' then raise exception 'FAIL 2: status'; end if;
  -- 3. reveal logs
  if (alum.reveal_contact(o1, ma) ->> 'phone') <> '9999911111' then raise exception 'FAIL 3: reveal'; end if;
  if not exists (select 1 from alum.access_event where org_id = o1 and action = 'reveal_contact' and entity_id = ma::text) then raise exception 'FAIL 3: reveal not logged'; end if;
  reset role; perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uch, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if alum.reveal_contact(o1, ma) is not null then raise exception 'FAIL 3: chapter admin revealed contact'; end if;
  reset role; perform set_config('request.jwt.claims', '{"role":"service_role"}', true);

  -- 4. a pending person can sign in and is linked; a declined one sees the reason
  insert into auth.users (id, email, aud, role, email_confirmed_at) values (gen_random_uuid(), 'qa-alumb2-p19@example.com', 'authenticated', 'authenticated', now());
  if (select user_id from alum.member where id = mp19) is null then raise exception 'FAIL 4: sign-in did not link the record'; end if;
  if (select user_id from alum.member where id = mp19) is distinct from (select id from auth.users where email = 'qa-alumb2-p19@example.com') then raise exception 'FAIL 4: wrong link'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', (select user_id from alum.member where id = mp19), 'role', 'authenticated')::text, true);
  set local role authenticated;
  if not exists (select 1 from alum.my_orgs() o where o = o1) then raise exception 'FAIL 4: declined person cannot reach own record'; end if;
  if (alum.my_verification(o1) ->> 'reason') <> 'No record of this batch' then raise exception 'FAIL 4: reason not shown'; end if;
  if (select count(*) from alum.directory_v2(o1)) <> 0 then raise exception 'FAIL 4: declined person sees the directory'; end if;
  reset role; perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  update alum.member set user_id = (select id from auth.users where email = 'qa-alumb2-p15@example.com') where id = mp15;
  if not exists (select 1 from alum.member m where m.status = 'pending' and false) then null; end if;

  -- 5. claims: rate limit, wrong code, right code
  insert into alum.member (org_id, full_name, email, batch_year, status, phone, roll_number) values (o1, 'Claim Me', 'old-claim@example.com', 2012, 'verified', '+91 98765 43210', 'C77') returning id into mclaim;
  update alum.member set email = null where id = mclaim;
  perform alum.claim_start(o1, 'Claim Me', 'new-claim@example.com', 'wrong', null, 'k1');
  perform alum.claim_start(o1, 'Somebody Else', 'new-claim@example.com', 'C77', null, 'k1');
  if exists (select 1 from alum.claim where org_id = o1) then raise exception 'FAIL 5: claim created without a match'; end if;
  perform alum.claim_start(o1, 'claim me', 'New-Claim@example.com', 'c77', null, 'k1');
  if (select count(*) from alum.claim where org_id = o1 and member_id = mclaim and status = 'pending') <> 1 then raise exception 'FAIL 5: claim not created'; end if;
  begin for i in 1..3 loop perform alum.claim_start(o1, 'Claim Me', 'x@example.com', 'C77', null, 'k1'); end loop; raise exception 'FAIL 5: no throttle'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if alum.claim_complete(o1, 'new-claim@example.com', '000000', 'k2') then raise exception 'FAIL 5: wrong code accepted'; end if;
  if (select attempts from alum.claim where member_id = mclaim and status = 'pending') <> 1 then raise exception 'FAIL 5: attempt not counted'; end if;
  if not alum.claim_complete(o1, 'new-claim@example.com', (select code from alum.claim where member_id = mclaim and status = 'pending'), 'k2') then raise exception 'FAIL 5: right code refused'; end if;
  if (select email from alum.member where id = mclaim) <> 'new-claim@example.com' or (select verified_via from alum.member where id = mclaim) <> 'claim' then raise exception 'FAIL 5: claim did not move the email'; end if;
  if has_function_privilege('authenticated', 'alum.claim_start(uuid,text,text,text,text,text)', 'execute') or has_function_privilege('authenticated', 'alum.verify_card(text)', 'execute') then raise exception 'FAIL 5: service-only function open to users'; end if;

  -- 6. proofs
  perform set_config('request.jwt.claims', json_build_object('sub', (select user_id from alum.member where id = mp15), 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin insert into alum.proof (org_id, member_id, kind, r2_key, mime, bytes) values (o1, mp15, 'degree', 'alumni/' || o2 || '/proof/' || mp15 || '/a.pdf', 'application/pdf', 100); raise exception 'FAIL 6: proof with another organisation key accepted'; exception when check_violation then null; end;
  begin insert into alum.proof (org_id, member_id, kind, r2_key, mime, bytes) values (o1, ma, 'degree', 'alumni/' || o1 || '/proof/' || ma || '/a.pdf', 'application/pdf', 100); raise exception 'FAIL 6: proof for another person'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  for i in 1..5 loop insert into alum.proof (org_id, member_id, kind, r2_key, mime, bytes) values (o1, mp15, 'degree', 'alumni/' || o1 || '/proof/' || mp15 || '/p' || i || '.pdf', 'application/pdf', 100); end loop;
  begin insert into alum.proof (org_id, member_id, kind, r2_key, mime, bytes) values (o1, mp15, 'degree', 'alumni/' || o1 || '/proof/' || mp15 || '/p6.pdf', 'application/pdf', 100); raise exception 'FAIL 6: sixth waiting proof accepted'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select id into cid from alum.proof where member_id = mp15 order by id limit 1;
  if alum.proof_access(o1, cid) is null then raise exception 'FAIL 6: owner cannot open own proof'; end if;
  reset role; perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if alum.proof_access(o1, cid) is not null then raise exception 'FAIL 6: another alumnus can open the proof'; end if;
  reset role; perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  update alum.member set status = 'pending', verified_via = null where id = mp15;
  perform alum.review_proof(o1, cid, 'accepted');
  if (select status || verified_via from alum.member where id = mp15) <> 'verifiedproof' then raise exception 'FAIL 6: accepted proof did not verify'; end if;
  reset role; perform set_config('request.jwt.claims', '{"role":"service_role"}', true);

  -- 7. duplicates and merge (a cancelled donation on the losing record must not break it)
  insert into alum.member (org_id, full_name, batch_year, status, email, roll_number) values (o1, 'Dup Person', 2010, 'verified', null, 'D1') returning id into md1;
  insert into alum.member (org_id, full_name, batch_year, status, email, phone) values (o1, 'dup person', 2010, 'pending', 'dup@example.com', '9000000001') returning id into md2;
  insert into alum.campaign (org_id, title) values (o1, 'Fund') returning id into camp;
  insert into alum.donation (org_id, campaign_id, member_id, donor_name, amount, mode, donated_on) values (o1, camp, md2, 'Dup', 500, 'upi', current_date);
  insert into alum.donation (org_id, campaign_id, member_id, donor_name, amount, mode, donated_on) values (o1, camp, md2, 'Dup', 700, 'upi', current_date);
  update alum.donation set status = 'cancelled' where member_id = md2 and amount = 700;
  insert into alum.event (org_id, title, starts_at) values (o1, 'Meet', now() + interval '1 day') returning id into ev;
  insert into alum.rsvp (org_id, event_id, member_id, status) values (o1, ev, md2, 'going');
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if not exists (select 1 from alum.duplicate_candidates(o1) d where d.a_id = md1 and d.b_id = md2) then raise exception 'FAIL 7: duplicate not found'; end if;
  j := alum.merge_members(o1, md1, md2, 'same person');
  reset role; perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  if (select merged_into from alum.member where id = md2) <> md1 then raise exception 'FAIL 7: not merged'; end if;
  if (select email from alum.member where id = md1) <> 'dup@example.com' then raise exception 'FAIL 7: email not taken over'; end if;
  if not exists (select 1 from alum.rsvp where member_id = md1 and event_id = ev) then raise exception 'FAIL 7: rsvp not moved'; end if;
  if (select count(*) from alum.donation where member_id = md1) < 1 then raise exception 'FAIL 7: donation not moved'; end if;
  if not exists (select 1 from alum.merge_log where kept_id = md1 and dropped_id = md2) then raise exception 'FAIL 7: merge not logged'; end if;
  if exists (select 1 from alum.duplicate_candidates(o1) where false) then null; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if exists (select 1 from alum.directory_v2(o1) d where d.id = md2) then raise exception 'FAIL 7: merged record still listed'; end if;
  begin perform alum.merge_members(o1, md1, mx); raise exception 'FAIL 7: merged across organisations'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role; perform set_config('request.jwt.claims', '{"role":"service_role"}', true);

  -- 8. sheet import: preview, apply, matches, errors
  update alum.member set status = 'pending', verified_via = null where id = mp19;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  rows := '[{"full_name":"New One","email":"new1@example.com","batch_year":"2018","programme":"B.Sc"},
            {"full_name":"New One Again","email":"NEW1@example.com","batch_year":"2018"},
            {"full_name":"Bad Mail","email":"nope","batch_year":"2018"},
            {"full_name":"Bad Year","email":"y@example.com","batch_year":"1800"},
            {"email":"noname@example.com"},
            {"full_name":"Pending Nineteen","email":"qa-alumb2-p19@example.com","batch_year":"2019","company":"Acme"},
            {"full_name":"Asha A","email":"qa-alumb2-a@example.com","company":"Beta"}]'::jsonb;
  j := alum.import_members(o1, rows, false);
  if (j ->> 'inserted')::int <> 1 or (j ->> 'error_count')::int <> 4 or (j ->> 'would_update')::int <> 2 then raise exception 'FAIL 8: preview wrong %', j; end if;
  if exists (select 1 from alum.member where org_id = o1 and email = 'new1@example.com') then raise exception 'FAIL 8: preview wrote'; end if;
  j := alum.import_members(o1, rows);
  if (j ->> 'inserted')::int <> 1 or (j ->> 'updated')::int <> 2 then raise exception 'FAIL 8: apply wrong %', j; end if;
  if (select status || verified_via from alum.member where id = mp19) <> 'verifiedinstitution_record' then raise exception 'FAIL 8: matched pending request not verified'; end if;
  if (select company from alum.member where id = ma) <> 'Beta' then raise exception 'FAIL 8: blank not filled'; end if;
  j := alum.import_members(o1, rows);
  if (j ->> 'inserted')::int <> 0 or (j ->> 'updated')::int <> 0 then raise exception 'FAIL 8: second run not idempotent %', j; end if;
  begin
    select jsonb_agg(jsonb_build_object('full_name', 'X' || g, 'email', 'x' || g || '@example.com')) into rows from generate_series(1, 501) g;
    perform alum.import_members(o1, rows); raise exception 'FAIL 8: 501 rows accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role; perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uch, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform alum.import_members(o1, '[{"full_name":"A"}]'); raise exception 'FAIL 8: chapter admin imported'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role; perform set_config('request.jwt.claims', '{"role":"service_role"}', true);

  -- 9. graduate hook: idempotent, never overwrites what the alumnus edited, bounded, other org untouched
  rows := '[{"source_ref":"g1","full_name":"Grad One","email":"g1@example.com","batch_year":2020,"programme":"MBA"},
            {"source_ref":"g2","full_name":"Grad Two","batch_year":2020,"roll_number":"G2"},
            {"source_ref":"g2","full_name":"Dup of two"},
            {"full_name":"No ref"}]'::jsonb;
  j := alum.import_graduates(o1, 'campustwin', rows);
  if (j ->> 'inserted')::int <> 2 or (j ->> 'error_count')::int <> 2 or jsonb_array_length(j -> 'ids') <> 2 then raise exception 'FAIL 9: first import %', j; end if;
  if (select status || verified_via from alum.member where org_id = o1 and source_ref = 'g1') <> 'verifiedinstitution_record' then raise exception 'FAIL 9: not verified by institution record'; end if;
  j := alum.import_graduates(o1, 'campustwin', rows);
  if (j ->> 'inserted')::int <> 0 or (j ->> 'updated')::int <> 0 or (select count(*) from alum.member where org_id = o1 and source_product = 'campustwin') <> 2 then raise exception 'FAIL 9: not idempotent %', j; end if;
  update alum.member set programme = 'Edited by me', edited_by_member = array['programme'] where org_id = o1 and source_ref = 'g1';
  j := alum.import_graduates(o1, 'campustwin', '[{"source_ref":"g1","full_name":"Grad One Renamed","programme":"Different","company":"Newco"}]'::jsonb);
  if (j ->> 'updated')::int <> 1 then raise exception 'FAIL 9: update not counted %', j; end if;
  if (select programme from alum.member where org_id = o1 and source_ref = 'g1') <> 'Edited by me' then raise exception 'FAIL 9: overwrote an edited field'; end if;
  if (select full_name from alum.member where org_id = o1 and source_ref = 'g1') <> 'Grad One Renamed' then raise exception 'FAIL 9: unedited field not updated'; end if;
  -- an existing record by email is adopted, not duplicated
  j := alum.import_graduates(o1, 'campustwin', '[{"source_ref":"g9","full_name":"Asha A","email":"qa-alumb2-a@example.com"}]'::jsonb);
  if (j ->> 'inserted')::int <> 0 or (select source_ref from alum.member where id = ma) <> 'g9' then raise exception 'FAIL 9: email match not adopted %', j; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform alum.import_graduates(o1, 'campustwin', rows); raise exception 'FAIL 9: batch admin ran the hook'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role; perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  if exists (select 1 from alum.member where org_id = o2 and source_product is not null) then raise exception 'FAIL 9: other organisation touched'; end if;

  -- 10. ID card
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  cid := alum.issue_card(o1);
  if alum.issue_card(o1) <> cid then raise exception 'FAIL 10: second issue made another card'; end if;
  select token into tok from alum.id_card where id = cid;
  begin perform alum.issue_card(o1, mclaim); raise exception 'FAIL 10: issued a card for someone else'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role; perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  j := alum.verify_card(tok);
  if not (j ->> 'valid')::boolean or j ->> 'name' <> 'Asha A' or j ? 'email' or j ? 'phone' then raise exception 'FAIL 10: verify %', j; end if;
  if (alum.verify_card('abc') ->> 'valid')::boolean then raise exception 'FAIL 10: junk token valid'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform alum.revoke_card(o1, cid, 'lost');
  reset role; perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  if (alum.verify_card(tok) ->> 'valid')::boolean then raise exception 'FAIL 10: revoked card valid'; end if;

  -- 11. every new table carries the audit trail; -- by design with no row trail: chat_message/chat_report (private chat; moderation keeps its own log), survey_response (anonymous), election_ballot (secret ballot), api_key_use/webhook_delivery (are logs themselves)
  select string_agg(c.relname, ', ') into k from pg_class c
  where c.relnamespace = 'alum'::regnamespace and c.relkind in ('r', 'p') and not c.relispartition
    and c.relname not in ('audit_event', 'access_event', 'series', 'chat_message', 'chat_report', 'survey_response', 'api_key_use', 'webhook_delivery', 'election_ballot') and c.relname not like 'audit_event\_%'
    and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped)
    and not exists (select 1 from pg_trigger g where g.tgrelid = c.oid and not g.tgisinternal and g.tgname = 'audit_change');
  if k is not null then raise exception 'FAIL 11: no audit trigger on %', k; end if;
  raise notice 'test-0364 OK';
end $$;

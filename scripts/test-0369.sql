-- Self-test for 0369 (Alumni giving: pledges, public campaign page, PAN lock, receipts, statements). Run through:
--   python scripts/dry-run.py supabase/migrations/0369_alum_pledges_receipts.sql scripts/test-0369.sql
-- (0368 is already live.) Rolled back; any failure raises 'FAIL ...'.
do $$
declare
  uo uuid := gen_random_uuid(); uf uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ual uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); uv uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); mid bigint; mid2 bigint; camp bigint; ent bigint; team bigint; pl bigint; inst bigint; j jsonb;
  r record; d record; pid text; cnt int; fy int := extract(year from (now() at time zone 'Asia/Kolkata') - interval '3 months')::int; rid bigint; pan text;
begin
  insert into auth.users (id, email, aud, role) values
    (uo, 'qa-alum-d2-owner@example.com', 'authenticated', 'authenticated'), (uf, 'qa-alum-d2-fin@example.com', 'authenticated', 'authenticated'),
    (ua, 'qa-alum-d2-office@example.com', 'authenticated', 'authenticated'), (ual, 'qa-alum-d2-alumnus@example.com', 'authenticated', 'authenticated'),
    (ux, 'qa-alum-d2-other@example.com', 'authenticated', 'authenticated'), (uv, 'qa-alum-d2-view@example.com', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o1, 'Sample — alum D2'), (o2, 'Sample — alum D2 other');
  insert into core.subscription (org_id, product_code, status) values (o1, 'alumni', 'active'), (o2, 'alumni', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o1, uo, 'owner', 'active');
  insert into alum.role_grant (org_id, user_id, role, scope) values (o1, uf, 'finance', '{}'), (o1, ua, 'office_admin', '{}'), (o1, uv, 'viewer', '{}');
  insert into alum.settings (org_id, display_name) values (o1, 'Sample — alum D2');
  insert into alum.member (org_id, full_name, email, batch_year, status, user_id) values (o1, 'Sample Alumnus', 'qa-alum-d2-alumnus@example.com', 2010, 'verified', ual) returning id into mid;
  insert into alum.member (org_id, full_name, email, batch_year, status) values (o1, 'Sample Other', 'qa-alum-d2-m2@example.com', 2011, 'verified') returning id into mid2;
  insert into alum.campaign (org_id, title, fund_type, eligible_80g, slug, is_public, story, goal) values (o1, 'Sample library fund', 'corpus', true, 'qa-d2-library', true, 'Build the wing', 100000) returning id into camp;
  insert into alum.issuing_entity (org_id, name, address, pan, reg_80g, reg_80g_valid_until, is_default, confirmed_at) values (o1, 'Sample Institute', '1 Road', 'ABCDE1234F', 'AAATS0001A/12/2020-21', current_date + 365, true, now()) returning id into ent;
  insert into alum.gateway_setting (org_id, provider, mode) values (o1, 'test', 'test');

  -- 1. donor PAN, address, email are not selectable by any signed-in role; writes only through functions
  if has_column_privilege('authenticated', 'alum.donation', 'donor_pan', 'select') or has_column_privilege('authenticated', 'alum.donation', 'donor_address', 'select')
     or has_column_privilege('authenticated', 'alum.donation', 'donor_email', 'select') or has_table_privilege('authenticated', 'alum.donation', 'insert')
     or has_table_privilege('authenticated', 'alum.donation', 'update') or has_table_privilege('authenticated', 'alum.donation', 'delete') then raise exception 'FAIL 1: donor PAN reachable or donation writable'; end if;
  if has_function_privilege('authenticated', 'alum.public_campaign(text)', 'execute') or has_function_privilege('anon', 'alum.receipt_view(uuid,bigint)', 'execute')
     or has_function_privilege('authenticated', 'alum.pledge_sweep()', 'execute') then raise exception 'FAIL 1: function exposure'; end if;

  -- 2. finance records by hand: receipt from the database, PAN readable only through donation_detail (and logged)
  perform set_config('request.jwt.claims', json_build_object('sub', uf, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select * into r from alum.record_donation(o1, camp, mid, 'Sample Alumnus', 'a@example.com', 'ABCDE1234F', '2 Lane', 'indian', 6000, 'upi', 'UPI123', current_date, false);
  rid := r.id;
  if r.receipt_number is null then raise exception 'FAIL 2: no receipt (%)', r.not_eligible_why; end if;
  if (select pan_hint from alum.donation where id = rid) <> 'ABXXXXXX4F' then raise exception 'FAIL 2: pan hint'; end if;
  begin perform donor_pan from alum.donation where id = rid; raise exception 'FAIL 2: PAN selectable'; exception when insufficient_privilege then null; end;
  select * into d from alum.donation_detail(o1, rid);
  if d.donor_pan <> 'ABCDE1234F' or d.donor_address <> '2 Lane' then raise exception 'FAIL 2: donation_detail'; end if;
  begin perform alum.record_donation(o1, camp, null, 'F', null, null, null, 'indian', 10, 'upi', null, current_date + 3, false); raise exception 'FAIL 2: future date'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.record_donation(o1, camp, null, 'F', null, null, null, 'indian', 10.555, 'upi', null, current_date, false); raise exception 'FAIL 2: fractional paise'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select * into r from alum.record_donation(o1, camp, null, 'Cash Donor', null, 'ABCDE1234F', null, 'indian', 3000, 'cash', null, current_date, false);
  if r.receipt_number is not null then raise exception 'FAIL 2: cash above 2000 got 80G'; end if;
  reset role;
  if not exists (select 1 from alum.access_event where org_id = o1 and action = 'reveal_pan' and entity = 'donation') then raise exception 'FAIL 2: PAN reveal not logged'; end if;

  -- 3. office admin: sees donations without PAN, cannot record or open details; viewer and strangers see nothing
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select count(*) from alum.donation where org_id = o1) <> 2 then raise exception 'FAIL 3: office admin donation list'; end if;
  begin perform alum.record_donation(o1, camp, null, 'F', null, null, null, 'indian', 10, 'upi', null, current_date, false); raise exception 'FAIL 3: office admin recorded'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if exists (select 1 from alum.donation_detail(o1, rid)) then raise exception 'FAIL 3: office admin opened PAN'; end if;
  j := alum.receipt_view(o1, rid);
  if j is null or j ->> 'donor_pan' <> 'ABXXXXXX4F' or j ->> 'donor_address' is not null or (j ->> 'full')::boolean then raise exception 'FAIL 3: office receipt leaks PAN: %', j; end if;
  if alum.giving_summary(o1, fy) is null then raise exception 'FAIL 3: summary'; end if;
  if exists (select 1 from alum.statement_80g(o1, fy)) then raise exception 'FAIL 3: office admin statement'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if exists (select 1 from alum.donation) then raise exception 'FAIL 3: viewer reads donation rows'; end if;
  if alum.receipt_view(o1, rid) is not null then raise exception 'FAIL 3: viewer opens a receipt'; end if;
  if alum.giving_summary(o1, fy) is not null then raise exception 'FAIL 3: viewer reads the summary'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if exists (select 1 from alum.donation) or alum.receipt_view(o1, rid) is not null or exists (select 1 from alum.pledge) then raise exception 'FAIL 3: stranger'; end if;
  reset role;

  -- 4. the donor reads their own receipt in full, nobody else's
  perform set_config('request.jwt.claims', json_build_object('sub', ual, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := alum.receipt_view(o1, rid);
  if j is null or j ->> 'donor_pan' <> 'ABCDE1234F' or j -> 'entity' ->> 'reg_80g' is null or j -> 'entity' ->> 'name' <> 'Sample Institute' then raise exception 'FAIL 4: donor receipt: %', j; end if;
  if (select count(*) from alum.donation) <> 1 then raise exception 'FAIL 4: donor sees others'' donations'; end if;
  reset role;
  select id into rid from alum.donation where org_id = o1 and donor_name = 'Cash Donor';
  perform set_config('request.jwt.claims', json_build_object('sub', ual, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if alum.receipt_view(o1, rid) is not null then raise exception 'FAIL 4: donor opened another donor''s receipt'; end if;
  reset role;

  -- 5. pledges: schedule, own-only, paid by a payment settles the instalment, a cancelled donation reopens it
  perform set_config('request.jwt.claims', json_build_object('sub', ual, 'role', 'authenticated')::text, true);
  set local role authenticated;
  pl := alum.create_pledge(o1, 99999, camp, null, null, 10000, 3, 'monthly', current_date + 5, 'Library');
  if (select member_id from alum.pledge where id = pl) <> mid then raise exception 'FAIL 5: pledge not tied to own record'; end if;
  select count(*), sum(amount), min(due_on), max(due_on) into r from alum.pledge_instalment where pledge_id = pl;
  if r.count <> 3 or r.sum <> 10000 or r.max <> (current_date + 5 + interval '2 months')::date then raise exception 'FAIL 5: schedule %', r; end if;
  select id into inst from alum.pledge_instalment where pledge_id = pl and n = 1;
  begin perform alum.create_pledge(o1, null, camp, null, null, 10000, 99, 'monthly', current_date, null); raise exception 'FAIL 5: 99 instalments'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select x.public_id into pid from alum.create_payment(o1, 'donation', camp, 3333.33, jsonb_build_object('name', 'Sample Alumnus', 'meta', jsonb_build_object('instalment_id', inst, 'team_id', 0))) x;
  reset role;
  perform alum.complete_payment(pid, 'pay_pl_1', 3333.33, '{"method":"upi"}');
  if not exists (select 1 from alum.pledge_instalment where id = inst and donation_id is not null) then raise exception 'FAIL 5: instalment not settled'; end if;
  select id into rid from alum.donation where payment_id = (select id from alum.payment where public_id = pid);
  perform set_config('request.jwt.claims', json_build_object('sub', uf, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform alum.cancel_donation(o1, rid, 'x'); raise exception 'FAIL 5: cancel without a reason'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.cancel_donation(o1, rid, 'Wrong donor'); raise exception 'FAIL 5: cancelled an online donation by hand'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- manual donation against the second instalment, then cancel it: instalment reopens
  select id into inst from alum.pledge_instalment where pledge_id = pl and n = 2;
  select * into r from alum.record_donation(o1, camp, mid, 'Sample Alumnus', null, null, null, 'indian', 3333.33, 'cheque', 'CHQ1', current_date, false, inst);
  if not exists (select 1 from alum.pledge_instalment where id = inst and donation_id = r.id) then raise exception 'FAIL 5: manual instalment link'; end if;
  perform alum.cancel_donation(o1, r.id, 'Cheque bounced');
  if exists (select 1 from alum.pledge_instalment where id = inst and donation_id is not null) then raise exception 'FAIL 5: instalment stayed paid'; end if;
  if (select cancel_reason from alum.donation where id = r.id) <> 'Cheque bounced' then raise exception 'FAIL 5: cancel reason'; end if;
  reset role;
  -- another alumnus cannot see or cancel the pledge
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform alum.cancel_pledge(o1, pl); raise exception 'FAIL 5: stranger cancelled pledge'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  -- reminders: due soon and not yet reminded
  update alum.pledge_instalment set due_on = current_date + 1 where pledge_id = pl and n = 2;
  if alum.pledge_sweep() < 1 then raise exception 'FAIL 5: sweep reminded nobody'; end if;
  if alum.pledge_sweep() <> 0 then raise exception 'FAIL 5: sweep reminded twice'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ual, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform alum.cancel_pledge(o1, pl);
  reset role;
  if (select status from alum.pledge where id = pl) <> 'cancelled' then raise exception 'FAIL 5: pledge not cancelled'; end if;

  -- 6. teams and tiers on the public page; anonymous and non-consenting donors are not named
  insert into alum.fund_team (org_id, campaign_id, kind, label, batch_year, goal) values (o1, camp, 'batch', 'Batch of 2010', 2010, 50000) returning id into team;
  insert into alum.donor_tier (org_id, campaign_id, name, min_total) values (o1, null, 'Friend', 1000), (o1, camp, 'Patron', 5000);
  perform set_config('request.jwt.claims', json_build_object('sub', uf, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform alum.record_donation(o1, camp, mid2, 'Named Donor', null, null, null, 'indian', 7000, 'bank_transfer', 'NEFT1', current_date, false, null, team);
  perform alum.record_donation(o1, camp, null, 'Hidden Donor', null, null, null, 'indian', 9000, 'bank_transfer', 'NEFT2', current_date, true, null, team);
  reset role;
  update alum.donation set consent_recognition = true where donor_name = 'Named Donor' and org_id = o1;
  update alum.donation set consent_recognition = true where donor_name = 'Hidden Donor' and org_id = o1;
  j := alum.public_campaign('QA-D2-LIBRARY');
  -- test-mode money (the online instalment) and the cancelled cheque are not counted: 6000 + 3000 + 7000 + 9000
  if j is null or (j ->> 'raised')::numeric <> 25000 then raise exception 'FAIL 6: raised %', j ->> 'raised'; end if;
  if j::text like '%Hidden Donor%' then raise exception 'FAIL 6: anonymous donor named on the wall'; end if;
  if j::text not like '%Named Donor%' or j::text not like '%Patron%' then raise exception 'FAIL 6: wall or tier missing: %', j -> 'wall'; end if;
  if (select (t ->> 'raised')::numeric from jsonb_array_elements(j -> 'teams') t limit 1) <> 16000 then raise exception 'FAIL 6: team total'; end if;
  if (j ->> 'anonymous_count')::int <> 1 or j ->> 'org_id' is null or (j -> 'gateway' ->> 'on')::boolean is not true then raise exception 'FAIL 6: page facts %', j; end if;
  if j::text like '%donor_pan%' or j::text like '%ABCDE1234F%' then raise exception 'FAIL 6: public page leaks PAN'; end if;
  update alum.campaign set is_public = false where id = camp;
  if alum.public_campaign('qa-d2-library') is not null then raise exception 'FAIL 6: private campaign served'; end if;
  update alum.campaign set is_public = true where id = camp;
  begin insert into alum.campaign (org_id, title, slug) values (o1, 'Dup', 'qa-d2-library'); raise exception 'FAIL 6: duplicate slug'; exception when unique_violation then null; end;

  -- 7. statements, FCRA ledger, summary, reconciliation (finance only)
  set constraints all immediate;
  alter table alum.donation disable trigger donation_rules;
  update alum.donation set donated_on = make_date(fy, 6, 15) where org_id = o1;
  alter table alum.donation enable trigger donation_rules;
  update alum.issuing_entity set fcra_registered = true, fcra_number = '083780001' where id = ent;
  perform set_config('request.jwt.claims', json_build_object('sub', uf, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into cnt from alum.statement_80g(o1, fy);
  if cnt <> 1 then raise exception 'FAIL 7: statement rows %', cnt; end if;
  if (select donee_name from alum.statement_80g(o1, fy)) <> 'Sample Institute' then raise exception 'FAIL 7: statement donee'; end if;
  if (select count(*) from alum.statement_80g(o1, fy - 1)) <> 0 then raise exception 'FAIL 7: statement wrong year'; end if;
  perform alum.record_donation(o1, camp, null, 'Foreign Friend', 'f@example.com', null, 'Abroad', 'foreign', 500, 'bank_transfer', 'SWIFT1', make_date(fy, 7, 1), false);
  if (select count(*) from alum.fcra_ledger(o1, fy)) <> 1 then raise exception 'FAIL 7: fcra ledger'; end if;
  j := alum.giving_summary(o1, fy);
  if (j ->> 'fcra')::numeric <> 500 or (j ->> 'corpus')::numeric <= 0 or (j ->> 'general')::numeric <> 0 or (j ->> 'online')::numeric <> 0 then raise exception 'FAIL 7: summary %', j; end if;
  if (select count(*) from alum.donor_year_summary(o1, fy)) < 4 then raise exception 'FAIL 7: donor summary'; end if;
  select count(*) into cnt from alum.reconcile(o1, current_date - 30, current_date);
  if cnt <> 1 then raise exception 'FAIL 7: reconcile rows %', cnt; end if;
  if (select state from alum.reconcile(o1, current_date - 30, current_date)) <> 'ok' then raise exception 'FAIL 7: reconcile state'; end if;
  reset role;
  -- a payment paid but with no donation shows up for review, and resolves with a note
  insert into alum.payment (org_id, purpose, ref_id, amount, provider, mode, is_test, status, provider_payment_id, needs_review, review_reason, paid_at)
  values (o1, 'donation', camp, 100, 'test', 'test', true, 'paid', 'pay_orphan', true, 'Paid, but not applied: test', now());
  select p.public_id into pid from alum.payment p where p.provider_payment_id = 'pay_orphan';
  perform set_config('request.jwt.claims', json_build_object('sub', uf, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select count(*) from alum.reconcile(o1, current_date - 30, current_date) where state = 'review') <> 1 then raise exception 'FAIL 7: orphan not flagged'; end if;
  perform alum.resolve_payment(o1, pid, 'Recorded by hand as NEFT9');
  if exists (select 1 from alum.payment where public_id = pid and needs_review) then raise exception 'FAIL 7: not resolved'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if exists (select 1 from alum.reconcile(o1, current_date - 30, current_date)) or exists (select 1 from alum.fcra_ledger(o1, fy)) or exists (select 1 from alum.donor_year_summary(o1, fy)) then raise exception 'FAIL 7: office admin reads finance reports'; end if;
  reset role;

  -- 8. every new table has its audit trail
  select string_agg(c.relname, ', ') into pan from pg_class c
   where c.relnamespace = 'alum'::regnamespace and c.relkind = 'r' and not c.relispartition and c.relname in ('fund_team', 'donor_tier', 'pledge', 'pledge_instalment')
     and not exists (select 1 from pg_trigger g where g.tgrelid = c.oid and not g.tgisinternal and g.tgname = 'audit_change');
  if pan is not null then raise exception 'FAIL 8: no audit trigger on %', pan; end if;
end $$;

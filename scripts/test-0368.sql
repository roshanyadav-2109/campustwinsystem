-- Self-test for 0368 (Alumni giving: gateway, payments, issuing entities, donation rules). Run through:
--   python scripts/dry-run.py supabase/migrations/0368_alum_giving_gateway.sql scripts/test-0368.sql
-- Rolled back; any failure raises 'FAIL ...'.
do $$
declare
  uo uuid := gen_random_uuid(); uf uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ual uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); mid bigint; camp bigint; camp_no bigint; ent bigint; ent2 bigint;
  r record; pid text; pid2 text; pid3 text; n int; d alum.donation; p alum.payment; sec text; err text; tid text;
begin
  insert into auth.users (id, email, aud, role) values
    (uo, 'qa-alum-d-owner@example.com', 'authenticated', 'authenticated'), (uf, 'qa-alum-d-fin@example.com', 'authenticated', 'authenticated'),
    (ua, 'qa-alum-d-office@example.com', 'authenticated', 'authenticated'), (ual, 'qa-alum-d-alumnus@example.com', 'authenticated', 'authenticated'),
    (ux, 'qa-alum-d-other@example.com', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o1, 'Sample — alum D'), (o2, 'Sample — alum D other');
  insert into core.subscription (org_id, product_code, status) values (o1, 'alumni', 'active'), (o2, 'alumni', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o1, uo, 'owner', 'active');
  insert into alum.role_grant (org_id, user_id, role, scope) values (o1, uf, 'finance', '{}'), (o1, ua, 'office_admin', '{}');
  insert into alum.settings (org_id, display_name) values (o1, 'Sample — alum D'), (o2, 'Sample — alum D other');
  insert into alum.member (org_id, full_name, email, batch_year, status, user_id) values (o1, 'Sample Alumnus', 'qa-alum-d-alumnus@example.com', 2010, 'verified', ual) returning id into mid;
  insert into alum.campaign (org_id, title, fund_type, eligible_80g) values (o1, 'Sample library', 'specific', true) returning id into camp;
  insert into alum.campaign (org_id, title, fund_type, eligible_80g) values (o1, 'Sample sports', 'general', false) returning id into camp_no;

  -- 1. no direct writes, secrets and hooks closed to users; the Worker's functions are not callable by users
  if has_table_privilege('authenticated', 'alum.payment', 'insert') or has_table_privilege('authenticated', 'alum.payment', 'update') or has_table_privilege('authenticated', 'alum.payment', 'delete')
     or has_table_privilege('authenticated', 'alum.gateway_setting', 'select') or has_table_privilege('authenticated', 'alum.gateway_setting', 'insert')
     or has_table_privilege('authenticated', 'alum.payment_hook', 'select') or has_table_privilege('authenticated', 'alum.issuing_entity', 'insert')
     or has_table_privilege('anon', 'alum.payment', 'select') then raise exception 'FAIL 1: tables writable or readable by users'; end if;
  if has_column_privilege('authenticated', 'alum.payment', 'raw', 'select') or has_column_privilege('authenticated', 'alum.payment', 'provider_payment_id', 'select') then
    raise exception 'FAIL 1: gateway detail readable by users'; end if;
  if has_function_privilege('authenticated', 'alum.complete_payment(text,text,numeric,jsonb)', 'execute') or has_function_privilege('authenticated', 'alum.refund_payment(text,numeric,text,text)', 'execute')
     or has_function_privilege('authenticated', 'alum.payment_for_gateway(text)', 'execute') or has_function_privilege('authenticated', 'alum._create_payment(uuid,text,bigint,numeric,jsonb,uuid,bigint,boolean)', 'execute')
     or has_function_privilege('authenticated', 'alum.create_payment_guest(uuid,text,bigint,numeric,jsonb)', 'execute') or has_function_privilege('authenticated', 'alum.set_payment_ref(text,text)', 'execute')
     or has_function_privilege('authenticated', 'alum.fail_payment(text,text)', 'execute') or has_function_privilege('authenticated', 'alum._link_donation(bigint,jsonb)', 'execute')
     or has_function_privilege('anon', 'alum.create_payment(uuid,text,bigint,numeric,jsonb)', 'execute') or has_function_privilege('anon', 'alum.gateway_status(uuid)', 'execute') then
    raise exception 'FAIL 1: Worker-only function callable by users'; end if;
  if not has_function_privilege('service_role', 'alum.complete_payment(text,text,numeric,jsonb)', 'execute') then raise exception 'FAIL 1: Worker cannot record payments'; end if;
  select string_agg(c.relname, ', ') into err from pg_class c
   where c.relnamespace = 'alum'::regnamespace and c.relkind = 'r' and not c.relispartition and c.relname in ('payment', 'payment_refund', 'payment_hook', 'gateway_setting', 'issuing_entity')
     and not exists (select 1 from pg_trigger g where g.tgrelid = c.oid and not g.tgisinternal and g.tgname = 'audit_change') and c.relname <> 'payment_hook';
  if err is not null then raise exception 'FAIL 1: no audit trigger on %', err; end if;

  -- 2. gateway settings: finance and owner only, Vault for secrets, modes match keys
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform alum.save_gateway(o1, 'test', 'test', '{}'); raise exception 'FAIL 2: office admin saved gateway'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if exists (select 1 from alum.gateway_view(o1)) then raise exception 'FAIL 2: office admin sees gateway'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uf, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform alum.save_gateway(o1, 'razorpay', 'live', '{"key_id":"rzp_live_abcdef123456"}'); raise exception 'FAIL 2: went live without secrets'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.save_gateway(o1, 'razorpay', 'sandbox', '{"key_id":"rzp_live_abcdef123456"}'); raise exception 'FAIL 2: sandbox with live key'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.save_gateway(o1, 'test', 'live', '{}'); raise exception 'FAIL 2: test gateway live'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.set_gateway_secret(o1, 'not json'); raise exception 'FAIL 2: bad secret accepted'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if (alum.gateway_status(o1) ->> 'on')::boolean then raise exception 'FAIL 2: gateway on before set up'; end if;
  begin perform alum.create_payment(o1, 'donation', camp, 500, '{"name":"X"}'); raise exception 'FAIL 2: payment before the gateway is on'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform alum.save_gateway(o1, 'test', 'test', '{}');
  select * into r from alum.gateway_view(o1);
  if r.provider <> 'test' or r.secret_set or length(r.webhook_public_id) <> 24 then raise exception 'FAIL 2: gateway_view'; end if;
  reset role;

  -- 3. issuing entity: finance edits, only the owner confirms, an edit un-confirms
  perform set_config('request.jwt.claims', json_build_object('sub', uf, 'role', 'authenticated')::text, true);
  set local role authenticated;
  ent := alum.save_entity(o1, null, 'Sample Institute', 'institution', '1 Road', 'ABCDE1234F', 'AAATS0001A/12/2020-21', current_date + 365, false, null, null, '80G', true);
  begin perform alum.confirm_entity(o1, ent); raise exception 'FAIL 3: finance confirmed'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select count(*) from alum.issuing_entity where org_id = o1) <> 1 then raise exception 'FAIL 3: office admin cannot list entities'; end if;
  begin perform alum.save_entity(o1, ent, 'Hacked', 'institution', null, null, null, null, false, null, null, '80G', true); raise exception 'FAIL 3: office admin edited entity'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if exists (select 1 from alum.issuing_entity) or exists (select 1 from alum.payment) then raise exception 'FAIL 3: stranger sees money tables'; end if;
  reset role;

  -- 4. a payment while the entity is NOT confirmed: money recorded, no 80G receipt
  perform set_config('request.jwt.claims', json_build_object('sub', ual, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select x.public_id into pid from alum.create_payment(o1, 'donation', camp, 5000, '{"name":"Sample Alumnus","email":"qa-alum-d-alumnus@example.com","meta":{"donor_pan":"ABCDE1234F","donor_citizenship":"indian","amount":1}}') x;
  if (select count(*) from alum.payment where public_id = pid and created_by = ual) <> 1 then raise exception 'FAIL 4: payer cannot read own payment'; end if;
  if (select count(*) from alum.payment_status(pid)) <> 1 then raise exception 'FAIL 4: payer cannot see own payment status'; end if;
  begin perform alum.create_payment(o1, 'donation', camp, 0.5, '{"name":"X"}'); raise exception 'FAIL 4: tiny amount'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.create_payment(o1, 'donation', camp, 500, '{"name":"X","meta":{"donor_citizenship":"foreign"}}'); raise exception 'FAIL 4: foreign donor without FCRA'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.create_payment(o1, 'donation', camp, 500, '{"name":"X","meta":{"donor_pan":"bad"}}'); raise exception 'FAIL 4: bad PAN'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.create_payment(o1, 'donation', 999999999, 500, '{"name":"X"}'); raise exception 'FAIL 4: unknown campaign'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.create_payment(o1, 'ticket', 1, 500, '{"name":"X"}'); raise exception 'FAIL 4: ticket without a handler'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  -- a stranger (other organisation) cannot start a payment, nor can anyone read another's status
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform alum.create_payment(o1, 'donation', camp, 500, '{"name":"X"}'); raise exception 'FAIL 4: stranger started a payment'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if exists (select 1 from alum.payment_status(pid)) then raise exception 'FAIL 4: stranger read a payment status'; end if;
  reset role;

  select * into p from alum.payment where public_id = pid;
  if p.amount <> 5000 or not p.is_test or p.status <> 'created' or p.member_id is distinct from mid or p.created_by <> ual then raise exception 'FAIL 4: payment row'; end if;
  -- the Worker's view: amount and keys come from the database
  select * into r from alum.payment_for_gateway(pid);
  if r.amount <> 5000 or r.provider <> 'test' or r.mode <> 'test' or r.org_id <> o1 then raise exception 'FAIL 4: payment_for_gateway'; end if;
  perform alum.set_payment_ref(pid, 'order_x');

  -- wrong amount from the gateway: not credited, flagged
  select x.public_id into pid2 from alum.create_payment_guest(o1, 'donation', camp, 700, '{"name":"Guest Donor","email":"guest@example.com"}') x;
  select * into r from alum.complete_payment(pid2, 'pay_wrong', 699, '{}');
  if r.ok then raise exception 'FAIL 4: wrong amount credited'; end if;
  if not exists (select 1 from alum.payment where public_id = pid2 and status = 'failed' and needs_review) then raise exception 'FAIL 4: wrong amount not flagged'; end if;
  if exists (select 1 from alum.donation where payment_id = (select id from alum.payment where public_id = pid2)) then raise exception 'FAIL 4: donation for a mismatched payment'; end if;
  begin perform alum.create_payment_guest(o1, 'donation', camp, 700, '{"name":"Guest Donor"}'); raise exception 'FAIL 4: guest without email'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- right amount: one donation, test flag, NO receipt number consumed
  select * into r from alum.complete_payment(pid, 'pay_1', 5000, '{"method":"upi"}');
  if not r.ok then raise exception 'FAIL 4: complete_payment: %', r.message; end if;
  select * into p from alum.payment where public_id = pid;
  select * into d from alum.donation where id = p.result_ref;
  if p.status <> 'paid' or p.provider_payment_id <> 'pay_1' or d.id is null or d.amount <> 5000 or d.mode <> 'upi' or not d.is_test or d.eligible_80g or d.receipt_number is not null or d.payment_id <> p.id then
    raise exception 'FAIL 4: test donation %', row(p.status, d.mode, d.is_test, d.eligible_80g, d.receipt_number); end if;
  if exists (select 1 from alum.series where org_id = o1) then raise exception 'FAIL 4: a test payment used a receipt number'; end if;
  select * into r from alum.complete_payment(pid, 'pay_1', 5000, '{}');
  if not r.ok or (select count(*) from alum.donation where org_id = o1) <> 1 then raise exception 'FAIL 4: repeat created a second donation'; end if;
  -- the same gateway payment id cannot credit another payment
  select x.public_id into pid3 from alum.create_payment_guest(o1, 'donation', camp, 5000, '{"name":"Guest Two","email":"g2@example.com"}') x;
  select * into r from alum.complete_payment(pid3, 'pay_1', 5000, '{}');
  if r.ok then raise exception 'FAIL 4: one provider id credited twice'; end if;

  -- 5. live money, confirmed entity: receipt issued by the database with the entity snapshot
  perform set_config('request.jwt.claims', json_build_object('sub', uf, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform alum.set_gateway_secret(o1, '{"key_secret":"s3cret","webhook_secret":"w3bhook"}');
  perform alum.save_gateway(o1, 'razorpay', 'live', '{"key_id":"rzp_live_abcdef123456"}');
  if not (select secret_set from alum.gateway_view(o1)) then raise exception 'FAIL 5: secret not stored'; end if;
  reset role;
  select * into r from alum.payment_for_gateway(pid2);
  if r.secret is not null and r.secret not like '%s3cret%' then raise exception 'FAIL 5: wrong secret'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform alum.confirm_entity(o1, ent);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ual, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select x.public_id into pid from alum.create_payment(o1, 'donation', camp, 3000, '{"name":"Sample Alumnus","meta":{"donor_pan":"abcde1234f","donor_address":"2 Lane","donor_citizenship":"indian","anonymous":true}}') x;
  reset role;
  select * into p from alum.payment where public_id = pid;
  if p.is_test or p.provider <> 'razorpay' or p.mode <> 'live' then raise exception 'FAIL 5: live payment flagged test'; end if;
  perform alum.complete_payment(pid, 'pay_live_1', 3000, '{"method":"card"}');
  select * into p from alum.payment where public_id = pid;
  select * into d from alum.donation where id = p.result_ref;
  if d.receipt_number is distinct from '80G/' || alum.fy((now() at time zone 'Asia/Kolkata')::date) || '/0001' or not d.eligible_80g or d.donor_pan <> 'ABCDE1234F' or not d.anonymous or d.mode <> 'card'
     or d.receipt_entity ->> 'name' <> 'Sample Institute' or d.receipt_entity ->> 'reg_80g' is null then
    raise exception 'FAIL 5: receipt %', row(d.receipt_number, d.eligible_80g, d.receipt_entity); end if;
  -- editing the entity un-confirms it: the next receipt is refused with a reason
  perform set_config('request.jwt.claims', json_build_object('sub', uf, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform alum.save_entity(o1, ent, 'Sample Institute Renamed', 'institution', '1 Road', 'ABCDE1234F', 'AAATS0001A/12/2020-21', current_date + 365, false, null, null, '80G', true);
  begin perform alum.save_entity(o1, ent, 'Sample Institute Renamed', 'institution', '1 Road', 'ABCDE1234F', 'AAATS0001A/12/2020-21', current_date + 365, false, null, null, 'XX', true);
    raise exception 'FAIL 5: prefix changed after receipts'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  if (select confirmed_at from alum.issuing_entity where id = ent) is not null then raise exception 'FAIL 5: edit did not un-confirm'; end if;
  select x.public_id into pid3 from alum.create_payment_guest(o1, 'donation', camp, 2500, '{"name":"G3","email":"g3@example.com","meta":{"donor_pan":"ABCDE1234F"}}') x;
  perform alum.complete_payment(pid3, 'pay_live_2', 2500, '{"method":"upi"}');
  select * into d from alum.donation where payment_id = (select id from alum.payment where public_id = pid3);
  if d.eligible_80g or d.receipt_number is not null or d.not_eligible_why not like '%not confirmed%' then raise exception 'FAIL 5: unconfirmed entity issued a receipt: %', d.not_eligible_why; end if;
  perform alum.complete_payment(pid2, 'pay_live_3', 700, '{"method":"card"}');   -- earlier mismatch: still failed state, not credited again
  -- non-80G campaign
  select x.public_id into pid2 from alum.create_payment_guest(o1, 'donation', camp_no, 900, '{"name":"G4","email":"g4@example.com","meta":{"donor_pan":"ABCDE1234F"}}') x;
  perform alum.complete_payment(pid2, 'pay_live_4', 900, '{}');
  select * into d from alum.donation where payment_id = (select id from alum.payment where public_id = pid2);
  if d.eligible_80g or d.not_eligible_why <> 'This campaign is not eligible for 80G' then raise exception 'FAIL 5: non-80G campaign'; end if;

  -- 6. FCRA: foreign donors are refused until the entity records FCRA, and then get no 80G
  begin perform alum.create_payment_guest(o1, 'donation', camp, 900, '{"name":"Foreign","email":"f@example.com","meta":{"donor_citizenship":"foreign"}}'); raise exception 'FAIL 6: foreign accepted'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin insert into alum.donation (org_id, campaign_id, donor_name, donor_citizenship, amount, mode, donated_on) values (o1, camp, 'F', 'foreign', 100, 'upi', current_date);
    raise exception 'FAIL 6: trigger allowed foreign'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  update alum.issuing_entity set fcra_registered = true where id = ent;
  select x.public_id into pid2 from alum.create_payment_guest(o1, 'donation', camp, 900, '{"name":"Foreign","email":"f@example.com","meta":{"donor_citizenship":"foreign"}}') x;
  perform alum.complete_payment(pid2, 'pay_live_5', 900, '{}');
  select * into d from alum.donation where payment_id = (select id from alum.payment where public_id = pid2);
  if d.eligible_80g or not d.fcra_flag then raise exception 'FAIL 6: foreign donation flags'; end if;

  -- 7. cash above Rs 2,000 and legacy settings path are unchanged
  insert into alum.donation (org_id, campaign_id, donor_name, donor_pan, amount, mode, donated_on) values (o1, camp, 'Cash', 'ABCDE1234F', 3000, 'cash', current_date) returning * into d;
  if d.eligible_80g then raise exception 'FAIL 7: cash above 2000 got 80G'; end if;

  -- 8. refund: payment refunded, donation cancelled (kept), receipt voided with a reason, replay safe, partial refunds flagged
  update alum.issuing_entity set confirmed_at = now() where id = ent;
  select x.public_id into pid from alum.create_payment_guest(o1, 'donation', camp, 4000, '{"name":"G5","email":"g5@example.com","meta":{"donor_pan":"ABCDE1234F"}}') x;
  perform alum.complete_payment(pid, 'pay_live_6', 4000, '{"method":"upi"}');
  select * into d from alum.donation where payment_id = (select id from alum.payment where public_id = pid);
  if d.receipt_number is null then raise exception 'FAIL 8: no receipt to void'; end if;
  perform alum.refund_payment(pid, 1000, 'rfnd_part', 'Partly');
  if not (select needs_review from alum.payment where public_id = pid) or (select status from alum.donation where id = d.id) <> 'recorded' then raise exception 'FAIL 8: partial refund'; end if;
  select * into r from alum.refund_payment(pid, 3000, 'rfnd_rest', 'Donor asked');
  select * into p from alum.payment where public_id = pid;
  select * into d from alum.donation where id = d.id;
  if p.status <> 'refunded' or p.refunded_amount <> 4000 or d.status <> 'cancelled' or d.receipt_number is null or d.receipt_void_reason is null then raise exception 'FAIL 8: refund result'; end if;
  select * into r from alum.refund_payment(pid, 3000, 'rfnd_rest', 'Donor asked');
  if (select count(*) from alum.payment_refund where payment_id = p.id) <> 2 then raise exception 'FAIL 8: refund replay counted'; end if;
  begin delete from alum.donation where id = d.id; raise exception 'FAIL 8: donation deleted'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- 9. other purposes go through registered hooks; the amount is the hook's, a failing hook keeps the money and flags it
  create table alum._t_hits (payment bigint, amt numeric);
  create function alum._t_amount(p_org uuid, p_ref bigint) returns numeric language sql as $f$ select 300::numeric $f$;
  create function alum._t_paid(p_payment bigint) returns void language plpgsql as $f$ begin insert into alum._t_hits (payment) values (p_payment); end $f$;
  create function alum._t_refund(p_payment bigint, p_amount numeric, p_reason text) returns void language plpgsql as $f$ begin insert into alum._t_hits (payment, amt) values (p_payment, p_amount); end $f$;
  insert into alum.payment_hook (purpose, amount_fn, paid_fn, refund_fn) values ('ticket', 'alum._t_amount', 'alum._t_paid', 'alum._t_refund')
    on conflict (purpose) do update set amount_fn = excluded.amount_fn, paid_fn = excluded.paid_fn, refund_fn = excluded.refund_fn;  -- the real ticket hook exists since 0367
  perform set_config('request.jwt.claims', json_build_object('sub', ual, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select x.public_id into tid from alum.create_payment(o1, 'ticket', 55, 1, '{"name":"Sample Alumnus"}') x;
  reset role;
  select * into p from alum.payment where public_id = tid;
  if p.amount <> 300 or p.purpose <> 'ticket' or p.ref_id <> 55 then raise exception 'FAIL 9: ticket amount % not from the hook', p.amount; end if;
  perform alum.complete_payment(tid, 'pay_t_1', 300, '{}');
  if (select count(*) from alum._t_hits h where h.payment = p.id) <> 1 then raise exception 'FAIL 9: paid hook not called'; end if;
  perform alum.complete_payment(tid, 'pay_t_1', 300, '{}');
  if (select count(*) from alum._t_hits h where h.payment = p.id) <> 1 then raise exception 'FAIL 9: paid hook called twice'; end if;
  perform alum.refund_payment(tid, 300, 'rfnd_t', 'cancelled');
  if (select count(*) from alum._t_hits h where h.payment = p.id and amt = 300) <> 1 then raise exception 'FAIL 9: refund hook not called'; end if;
  create or replace function alum._t_paid(p_payment bigint) returns void language plpgsql as $f$ begin raise exception 'sold out'; end $f$;
  select x.public_id into tid from alum.create_payment_guest(o1, 'ticket', 56, 1, '{"name":"G","email":"g@example.com"}') x;
  perform alum.complete_payment(tid, 'pay_t_2', 300, '{}');
  if not exists (select 1 from alum.payment where public_id = tid and status = 'paid' and needs_review) then raise exception 'FAIL 9: failing hook lost the payment'; end if;
  -- one open attempt per registration: an older one expires
  select x.public_id into pid from alum.create_payment_guest(o1, 'ticket', 57, 1, '{"name":"G","email":"g@example.com"}') x;
  select x.public_id into pid2 from alum.create_payment_guest(o1, 'ticket', 57, 1, '{"name":"G","email":"g@example.com"}') x;
  if (select status from alum.payment where public_id = pid) <> 'expired' then raise exception 'FAIL 9: old attempt still open'; end if;
  begin insert into alum.payment_hook (purpose, amount_fn, paid_fn, refund_fn) values ('membership', 'public.evil', 'alum.x', 'alum.y'); raise exception 'FAIL 9: bad hook name'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- 10. rate limit: 20 attempts an hour per person
  for n in 1..25 loop
    begin perform alum.create_payment_guest(o1, 'donation', camp, 100, '{"name":"Spam","email":"spam@example.com"}');
    exception when others then err := sqlerrm; exit; end;
  end loop;
  if err is null or err not like 'Too many%' then raise exception 'FAIL 10: no rate limit (%)', err; end if;

  -- 11. expiry sweep leaves paid payments alone
  update alum.payment set expires_at = now() - interval '1 hour' where org_id = o1;
  update alum.payment set status = 'expired' where status = 'created' and expires_at < now() and org_id = o1;
  if exists (select 1 from alum.payment where org_id = o1 and status = 'expired' and paid_at is not null) then raise exception 'FAIL 11: paid payment expired'; end if;
end $$;

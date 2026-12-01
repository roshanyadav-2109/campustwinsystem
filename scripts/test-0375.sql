-- Self-test for 0375 (Alumni membership dues and more gateways). Run through:
--   python scripts/dry-run.py supabase/migrations/0375_alum_membership_gateways.sql scripts/test-0375.sql
do $$
declare
  uf uuid := gen_random_uuid(); ual uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); o1 uuid := gen_random_uuid();
  mid bigint; pa bigint; pl bigint; ms bigint; ms2 bigint; pid text; r record; p alum.payment; cnt int;
begin
  insert into auth.users (id, email, aud, role) values (uf, 'qa-alum-d3-fin@example.com', 'authenticated', 'authenticated'),
    (ual, 'qa-alum-d3-alumnus@example.com', 'authenticated', 'authenticated'), (ux, 'qa-alum-d3-other@example.com', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o1, 'Sample — alum D3');
  insert into core.subscription (org_id, product_code, status) values (o1, 'alumni', 'active');
  insert into alum.role_grant (org_id, user_id, role, scope) values (o1, uf, 'finance', '{}');
  insert into alum.settings (org_id, display_name) values (o1, 'Sample — alum D3');
  insert into alum.member (org_id, full_name, email, batch_year, status, user_id) values (o1, 'Sample Alumnus', 'qa-alum-d3-alumnus@example.com', 2010, 'verified', ual) returning id into mid;

  -- gateways: PayU, Cashfree, PayPal accepted with their own key fields; wrong or missing key refused; live needs the secret
  perform set_config('request.jwt.claims', json_build_object('sub', uf, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform alum.save_gateway(o1, 'payu', 'sandbox', '{"key":"gtKFFx"}');
  perform alum.save_gateway(o1, 'cashfree', 'sandbox', '{"app_id":"TEST12345abc"}');
  perform alum.save_gateway(o1, 'paypal', 'sandbox', '{"client_id":"AbCdEf123456"}');
  begin perform alum.save_gateway(o1, 'payu', 'sandbox', '{}'); raise exception 'FAIL 1: payu without a key'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.save_gateway(o1, 'cashfree', 'live', '{"app_id":"LIVE12345abc"}'); raise exception 'FAIL 1: live without secret'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.save_gateway(o1, 'razorpay', 'sandbox', '{"key_id":"rzp_live_abcdef123456"}'); raise exception 'FAIL 1: razorpay mode mismatch'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform alum.save_gateway(o1, 'test', 'test', '{}');
  -- plans: finance only
  insert into alum.member_plan (org_id, name, kind, amount) values (o1, 'Annual member', 'annual', 500) returning id into pa;
  insert into alum.member_plan (org_id, name, kind, amount) values (o1, 'Life member', 'lifetime', 5000) returning id into pl;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ual, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin insert into alum.member_plan (org_id, name, kind, amount) values (o1, 'Free', 'annual', 1); raise exception 'FAIL 2: alumnus made a plan'; exception when insufficient_privilege or check_violation then null; end;
  if (select count(*) from alum.member_plan) <> 2 then raise exception 'FAIL 2: alumnus cannot see plans'; end if;

  -- 3. alumnus joins online (test gateway): amount is the plan's, receipt MEM not issued for test money
  ms := alum.start_membership(o1, pa);
  select x.public_id into pid from alum.create_payment(o1, 'membership', ms, 1, '{"name":"Sample Alumnus"}') x;
  reset role;
  select * into p from alum.payment where public_id = pid;
  if p.amount <> 500 or p.purpose <> 'membership' or p.ref_id <> ms then raise exception 'FAIL 3: dues amount %', p.amount; end if;
  perform alum.complete_payment(pid, 'pay_m_1', 500, '{"method":"upi"}');
  select * into r from alum.membership where id = ms;
  if r.status <> 'active' or r.ends_on is null or r.is_test is not true or r.receipt_number is not null or r.payment_id <> p.id or r.ends_on <> (r.starts_on + interval '1 year' - interval '1 day')::date then
    raise exception 'FAIL 3: membership %', row(r.status, r.starts_on, r.ends_on, r.is_test, r.receipt_number); end if;
  if exists (select 1 from alum.series where org_id = o1 and prefix = 'MEM') then raise exception 'FAIL 3: test money used a dues receipt number'; end if;
  if not (select needs_review is false from alum.payment where id = p.id) then raise exception 'FAIL 3: flagged'; end if;
  -- nobody else can pay for this membership
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform alum.start_membership(o1, pa); raise exception 'FAIL 3: stranger joined'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if exists (select 1 from alum.membership) then raise exception 'FAIL 3: stranger sees memberships'; end if;
  reset role;

  -- 4. finance records dues by cheque: own receipt series, renewal extends the year, not an 80G receipt
  perform set_config('request.jwt.claims', json_build_object('sub', uf, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select * into r from alum.record_membership(o1, mid, pa, 'cheque', 'CHQ77', current_date);
  if r.receipt_number <> 'MEM/' || alum.fy(current_date) || '/0001' then raise exception 'FAIL 4: dues receipt %', r.receipt_number; end if;
  ms2 := r.id;
  if (select starts_on from alum.membership where id = ms2) <> (select ends_on + 1 from alum.membership where id = ms) then raise exception 'FAIL 4: renewal did not extend'; end if;
  begin perform alum.record_membership(o1, mid, pa, 'cheque', null, current_date + 2); raise exception 'FAIL 4: future date'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select * into r from alum.record_membership(o1, mid, pl, 'bank_transfer', 'NEFT5', current_date);
  if r.receipt_number <> 'MEM/' || alum.fy(current_date) || '/0002' then raise exception 'FAIL 4: second receipt %', r.receipt_number; end if;
  begin perform alum.cancel_membership(o1, ms2, 'x'); raise exception 'FAIL 4: cancel without reason'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform alum.cancel_membership(o1, ms2, 'Cheque bounced');
  if (select status from alum.membership where id = ms2) <> 'cancelled' then raise exception 'FAIL 4: not cancelled'; end if;
  reset role;
  begin perform alum.start_membership(o1, pl); raise exception 'FAIL 4: second lifetime membership'; exception when others then null; end;

  -- 5. the member reads their own receipt, finance reads it, strangers do not
  perform set_config('request.jwt.claims', json_build_object('sub', ual, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if alum.membership_receipt(o1, (select id from alum.membership where receipt_number like 'MEM/%/0002')) ->> 'plan' <> 'Life member' then raise exception 'FAIL 5: own receipt'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if alum.membership_receipt(o1, ms) is not null then raise exception 'FAIL 5: stranger read a receipt'; end if;
  reset role;

  -- 6. refund of an online membership cancels it
  perform alum.refund_payment(pid, 500, 'rfnd_m', 'Asked');
  if (select status from alum.membership where id = ms) <> 'cancelled' then raise exception 'FAIL 6: refund did not cancel'; end if;

  -- 7. sweep: expired memberships close, renewal reminders once
  update alum.membership set status = 'active', starts_on = current_date - 340, ends_on = current_date + 10, reminded_on = null where id = ms;
  update alum.membership set status = 'cancelled' where org_id = o1 and id <> ms and kind = 'annual';
  update alum.membership set status = 'cancelled' where org_id = o1 and kind = 'lifetime';
  if alum.membership_sweep() <> 1 or alum.membership_sweep() <> 0 then raise exception 'FAIL 7: reminders'; end if;
  update alum.membership set ends_on = current_date - 1 where id = ms;
  perform alum.membership_sweep();
  if (select status from alum.membership where id = ms) <> 'expired' then raise exception 'FAIL 7: not expired'; end if;

  -- 8. lock-down and audit
  if has_table_privilege('authenticated', 'alum.membership', 'insert') or has_table_privilege('authenticated', 'alum.membership', 'update')
     or has_function_privilege('authenticated', 'alum._membership_activate(bigint,text,text,date,bigint,boolean)', 'execute') or has_function_privilege('authenticated', 'alum.membership_sweep()', 'execute') then
    raise exception 'FAIL 8: exposure'; end if;
  select count(*) into cnt from pg_class c where c.relnamespace = 'alum'::regnamespace and c.relname in ('member_plan', 'membership')
     and not exists (select 1 from pg_trigger g where g.tgrelid = c.oid and not g.tgisinternal and g.tgname = 'audit_change');
  if cnt > 0 then raise exception 'FAIL 8: no audit trigger'; end if;
end $$;

-- Self-test for 0376. python scripts/dry-run.py supabase/migrations/0376_alum_receipt_by_payment.sql scripts/test-0376.sql
do $$
declare o1 uuid := gen_random_uuid(); camp bigint; pid text; j jsonb;
begin
  insert into core.organisation (id, name) values (o1, 'Sample — alum D4');
  insert into core.subscription (org_id, product_code, status) values (o1, 'alumni', 'active');
  insert into alum.settings (org_id, display_name) values (o1, 'Sample — alum D4');
  insert into alum.campaign (org_id, title, fund_type) values (o1, 'Sample fund', 'general') returning id into camp;
  insert into alum.gateway_setting (org_id, provider, mode) values (o1, 'test', 'test');
  select x.public_id into pid from alum.create_payment_guest(o1, 'donation', camp, 800, '{"name":"Guest","email":"guest@example.com"}') x;
  if alum.receipt_by_payment(pid) is not null then raise exception 'FAIL 1: receipt before payment'; end if;
  perform alum.complete_payment(pid, 'pay_r_1', 800, '{}');
  j := alum.receipt_by_payment(pid);
  if j is null or j ->> 'donor_name' <> 'Guest' or (j ->> 'amount')::numeric <> 800 or (j ->> 'is_test')::boolean is not true then raise exception 'FAIL 1: receipt %', j; end if;
  if alum.receipt_by_payment('zzz') is not null or alum.receipt_by_payment(repeat('a', 24)) is not null then raise exception 'FAIL 1: guessable'; end if;
  if has_function_privilege('authenticated', 'alum.receipt_by_payment(text)', 'execute') or has_function_privilege('anon', 'alum.receipt_by_payment(text)', 'execute') then raise exception 'FAIL 1: callable by users'; end if;
end $$;

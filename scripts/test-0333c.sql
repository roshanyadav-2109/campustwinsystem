-- Self-test for 0333c: python scripts/dry-run.py supabase/migrations/0333c_fin_demo_tax.sql scripts/test-0333c.sql
do $$
declare uo uuid; o uuid; n int; t numeric;
begin
  select id into uo from auth.users order by created_at limit 1;
  insert into core.organisation (name, kind) values ('Sample - E demo', 'business') returning id into o;
  insert into core.subscription (org_id, product_code, status) values (o, 'finance', 'active');
  insert into core.membership (org_id, user_id, role) values (o, uo, 'owner');
  perform fin._demo_as(uo);
  perform fin.setup(o, '29', '29ABCDE1234F1Z5');
  perform fin._demo_as(null);
  perform fin.demo_extend_tax(o, jsonb_build_object('head', uo, 'accountant', uo));
  select count(*) into n from fin.voucher where org_id = o and kind in ('sales_invoice', 'purchase_bill') and status = 'posted';
  if n <> 5 then raise exception 'D1 posted docs %', n; end if;
  select coalesce(sum(tds_amount), 0) into t from fin.tds_deduction where org_id = o and challan_id is not null;
  if t <> 7500 + 1700 then raise exception 'D2 tds on challan %', t; end if;
  if coalesce(current_setting('request.jwt.claims', true), '') <> '' then raise exception 'D3 still acting as a demo login'; end if;
end $$;

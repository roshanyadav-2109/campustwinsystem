-- self-test for 0330b (fee demo extension): run in a rolled-back transaction after 0329 and 0330b
do $$
declare
  acc uuid := gen_random_uuid(); cash_u uuid := gen_random_uuid(); o uuid := gen_random_uuid(); n int; x numeric;
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (acc, 'accountant-t@fin-demo.example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (cash_u, 'cashier-t@fin-demo.example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o, 'Sample - 0330b');
  insert into core.subscription (org_id, product_code, status) values (o, 'finance', 'active');
  insert into fin.role_grant (org_id, user_id, role) values (o, acc, 'finance_head'), (o, cash_u, 'cashier');
  perform fin._demo_as(acc);
  perform fin.setup(o, '29', null);
  perform fin._demo_as(null);
  insert into fin.demo_site (org_id) values (o) on conflict (one) do update set org_id = excluded.org_id;
  perform fin.demo_extend_fees(o, jsonb_build_object('accountant', acc, 'cashier', cash_u));
  select count(*) into n from fin.fee_receipt where org_id = o;
  if n <> 24 then raise exception 'demo receipts %', n; end if;
  select difference into x from fin.fee_receivable_check(o);
  -- the check needs a signed-in role; compute directly
  select (select coalesce(sum(l.balance), 0) from fin.fee_demand_line l where l.org_id = o)
       - (select coalesce(sum(advance), 0) from fin.fee_receipt where org_id = o and status = 'posted')
       - (select coalesce(sum(g.debit - g.credit), 0) from fin.gl_entry g join fin.settings s on s.org_id = g.org_id and s.receivable_account = g.account_id where g.org_id = o and g.party_id is not null) into x;
  if x <> 0 then raise exception 'demo fee books differ from ledger by %', x; end if;
end $$;

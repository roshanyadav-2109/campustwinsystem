-- self-test for 0334 (assets and budgets): run inside a rolled-back transaction by dry-run.py
do $$
declare
  u uuid := gen_random_uuid(); o uuid := gen_random_uuid(); c1 text;
  slm bigint; wdv bigint; cls bigint; cls_w bigint; bank bigint; exp bigint; r text; i int; x numeric; v bigint; b bigint; b2 bigint; asset_acc bigint;
  tot numeric;
begin
  insert into auth.users (id, email, instance_id, aud, role) values (u, 'own-0334@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o, 'Sample - 0334');
  insert into core.subscription (org_id, product_code, status) values (o, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o, u, 'owner', 'active');
  c1 := jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text;
  perform set_config('request.jwt.claims', c1, true);
  perform fin.setup(o, '29', null);
  perform fin.assets_setup(o);
  select id into cls from fin.asset_class where org_id = o and name = 'Computers and IT';
  select id into bank from fin.account where org_id = o and code = '1121';
  select id into exp from fin.account where org_id = o and code = '5200';
  select asset_account_id into asset_acc from fin.asset_class where id = cls;
  update fin.asset_class set life_years = 5 where id = (select id from fin.asset_class where org_id = o and name = 'Computers and IT');
  update fin.asset_class set method = 'wdv', book_rate = 10, residual_pct = 0 where org_id = o and name = 'Vehicles';
  select id into cls_w from fin.asset_class where org_id = o and name = 'Vehicles';

  -- pure arithmetic: SLM one year, WDV two years (hand calculated)
  if fin._dep_cum('slm', 100000, 5000, null, 5, date '2025-04-01', date '2026-03-31') <> 19000.00 then raise exception 'slm year 1'; end if;
  if fin._dep_cum('wdv', 100000, 0, 10, 5, date '2025-04-01', date '2026-03-31') <> 10000.00 then raise exception 'wdv year 1'; end if;
  if fin._dep_cum('wdv', 100000, 0, 10, 5, date '2025-04-01', date '2027-03-31') <> 19000.00 then raise exception 'wdv year 2'; end if;
  if fin._dep_cum('slm', 100000, 5000, null, 5, date '2025-04-16', date '2025-04-30') <> 791.67 then raise exception 'slm half month'; end if;

  insert into fin.asset (org_id, tag, name, class_id, cost, residual, in_use_from) values (o, 'A1', 'Laptop lab', cls, 100000, 5000, '2025-04-01') returning id into slm;
  insert into fin.asset (org_id, tag, name, class_id, cost, residual, in_use_from) values (o, 'A2', 'School van', cls_w, 100000, 0, '2025-04-01') returning id into wdv;
  -- twelve monthly runs add up to the annual figure to the paisa
  for i in 0..11 loop
    r := fin.asset_depreciation_run(o, (date '2025-04-01' + make_interval(months => i))::date);
    if r not like 'JV/%' then raise exception 'run % gave %', i, r; end if;
  end loop;
  select coalesce(sum(amount), 0) into x from fin.asset_dep where asset_id = slm;
  if x <> 19000.00 then raise exception 'slm monthly total %', x; end if;
  select coalesce(sum(amount), 0) into x from fin.asset_dep where asset_id = wdv;
  if x <> 10000.00 then raise exception 'wdv monthly total %', x; end if;
  select coalesce(sum(debit - credit), 0) into x from fin.gl_entry where org_id = o and account_id = (select expense_account_id from fin.asset_class where id = cls);
  if x <> 29000.00 then raise exception 'expense in ledger %', x; end if;
  begin perform fin.asset_depreciation_run(o, date '2026-03-31'); raise exception 'second run should fail';
  exception when others then if sqlerrm not like '%already%' then raise; end if; end;
  -- annual run for the next year posts the whole year: slm 19000, wdv 9000
  r := fin.asset_depreciation_run(o, date '2026-06-01', 'annual');
  if r not like 'JV/%' then raise exception 'annual run %', r; end if;
  select coalesce(sum(amount), 0) into x from fin.asset_dep d join fin.asset_run rr on rr.id = d.run_id where rr.as_of = date '2027-03-31' and d.asset_id = wdv;
  if x <> 9000.00 then raise exception 'wdv year 2 %', x; end if;
  select coalesce(sum(amount), 0) into x from fin.asset_dep d join fin.asset_run rr on rr.id = d.run_id where rr.as_of = date '2027-03-31' and d.asset_id = slm;
  if x <> 19000.00 then raise exception 'slm year 2 %', x; end if;
  select sum(closing_accum) into tot from fin.rpt_asset_register(o, date '2025-04-01', date '2027-03-31');
  if tot <> 38000.00 + 19000.00 then raise exception 'register accumulated %', tot; end if;
  -- cancel the latest run, then it can run again
  perform fin.asset_run_cancel((select id from fin.asset_run where org_id = o and as_of = date '2027-03-31' and status = 'posted'));
  r := fin.asset_depreciation_run(o, date '2027-03-31', 'annual');
  if r not like 'JV/%' then raise exception 're-run %', r; end if;
  -- tax block: computers 40%, used for a full first year, so the opening value of 2026-27 is 60000 for A1
  select opening_wdv into x from fin.rpt_tax_block(o, '2026-27') where class_id = cls;
  if x <> 60000.00 then raise exception 'tax block opening %', x; end if;

  -- disposal: used from 1 Apr 2027, sold 15 Dec 2027 (hand: 95000 x (8 + 15/31) / 60)
  insert into fin.asset (org_id, tag, name, class_id, cost, residual, in_use_from) values (o, 'A4', 'Old projector', cls, 100000, 5000, '2027-04-01') returning id into v;
  r := fin.asset_dispose(v, date '2027-12-15', 60000, bank, null);
  if r not like 'JV/%' then raise exception 'disposal %', r; end if;
  select gain_loss into x from fin.asset_disposal where asset_id = v;
  if x <> round(60000 - (100000 - round(95000 * (8 + 15.0/31) / 60, 2)), 2) then raise exception 'gain/loss %', x; end if;
  if (select status from fin.asset where id = v) <> 'disposed' then raise exception 'asset not disposed'; end if;
  select coalesce(sum(debit - credit), 0) into x from fin.gl_entry where org_id = o and account_id = asset_acc and voucher_id = (select voucher_id from fin.asset_disposal where asset_id = v);
  if x <> -100000.00 then raise exception 'cost not removed %', x; end if;
  begin perform fin.asset_dispose(v, date '2027-12-20', 1, bank, null); raise exception 'double disposal allowed';
  exception when others then if sqlerrm not like '%already%' then raise; end if; end;

  -- budgets
  insert into fin.budget (org_id, fy, name) values (o, '2025-26', 'Budget 2025-26') returning id into b;
  perform fin.budget_set_annual(b, exp, null, null, 100003);
  select sum(amount) into x from fin.budget_line where budget_id = b;
  if x <> 100003.00 then raise exception 'phasing sum %', x; end if;
  perform fin.budget_set_annual(b, exp, null, null, 120000);
  insert into fin.voucher (org_id, kind, date) values (o, 'journal', '2025-05-10') returning id into v;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit) values (o, v, 1, exp, 7000);
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, credit) values (o, v, 2, bank, 7000);
  perform fin.post_voucher(v);
  if not exists (select 1 from fin.rpt_budget_vs_actual(o, b, date '2025-04-01', date '2025-05-31') where code = '5200' and budget = 20000 and actual = 7000 and variance = 13000) then
    raise exception 'budget vs actual wrong';
  end if;
  perform fin.budget_approve(b);
  begin perform fin.budget_set_annual(b, exp, null, null, 1); raise exception 'approved budget edited';
  exception when others then if sqlerrm not like '%approved budget%' then raise; end if; end;
  b2 := fin.budget_copy(b);
  if (select count(*) from fin.budget_line where budget_id = b2) <> 12 then raise exception 'copy lines'; end if;
  if (fin.budget_check(o, exp, date '2025-05-31', 20000) ->> 'over')::boolean is not true then raise exception 'budget check should warn'; end if;
  if (select count(*) from pg_trigger t where tgname = 'audit_change' and tgrelid::regclass::text in
      ('fin.asset_class','fin.asset','fin.asset_run','fin.asset_disposal','fin.asset_dep','fin.budget','fin.budget_line')) <> 7 then
    raise exception 'audit triggers missing';
  end if;
end $$;

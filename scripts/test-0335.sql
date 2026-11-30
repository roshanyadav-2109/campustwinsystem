-- self-test for 0335 (trust groups): run after 0334 inside a rolled-back transaction by dry-run.py
do $$
declare
  u uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); o3 uuid := gen_random_uuid();
  c1 text; c2 text; g bigint; b1 bigint; b2 bigint; inc bigint; exp bigint; due bigint; dueto bigint; v bigint; x numeric; n int;
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (u, 'own-0335@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (u2, 'oth-0335@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o1, 'Sample - 0335 trust'), (o2, 'Sample - 0335 school'), (o3, 'Sample - 0335 stranger');
  insert into core.subscription (org_id, product_code, status) values (o1, 'finance', 'active'), (o2, 'finance', 'active'), (o3, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o1, u, 'owner', 'active'), (o2, u, 'owner', 'active'), (o3, u2, 'owner', 'active');
  insert into fin.role_grant (org_id, user_id, role) values (o1, u2, 'viewer');
  c1 := jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text;
  c2 := jsonb_build_object('sub', u2, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text;
  perform set_config('request.jwt.claims', c1, true);
  perform fin.setup(o1, '29', null); perform fin.setup(o2, '29', null);
  g := fin.group_create(o1, 'Sample group');
  perform fin.group_add_member(g, o1, 'Trust'); perform fin.group_add_member(g, o2, 'School');
  begin perform fin.group_add_member(g, o3, null); raise exception 'added an entity without consent';
  exception when others then if sqlerrm not like '%finance head%' then raise; end if; end;
  begin perform fin.group_add_member(g, o2, null); raise exception 'added twice';
  exception when others then if sqlerrm not like '%already%' then raise; end if; end;

  select id into b1 from fin.account where org_id = o1 and code = '1121';
  select id into inc from fin.account where org_id = o1 and code = '4100';
  select id into b2 from fin.account where org_id = o2 and code = '1121';
  select id into exp from fin.account where org_id = o2 and code = '5200';
  due := fin._ensure_account(o1, '1160', 'Due from school', 'asset', null, '1100');
  dueto := fin._ensure_account(o2, '2160', 'Due to trust', 'liability', null, '2000');
  perform fin.ic_tag(due, o2); perform fin.ic_tag(dueto, o1);
  begin perform fin.ic_tag(due, o3); raise exception 'tagged a stranger';
  exception when others then if sqlerrm not like '%same group%' then raise; end if; end;

  insert into fin.voucher (org_id, kind, date) values (o1, 'journal', '2025-05-01') returning id into v;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit) values (o1, v, 1, b1, 300000);
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, credit) values (o1, v, 2, inc, 300000);
  perform fin.post_voucher(v);
  insert into fin.voucher (org_id, kind, date) values (o1, 'journal', '2025-05-02') returning id into v;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit) values (o1, v, 1, due, 50000);
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, credit) values (o1, v, 2, b1, 50000);
  perform fin.post_voucher(v);
  insert into fin.voucher (org_id, kind, date) values (o2, 'journal', '2025-05-02') returning id into v;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit) values (o2, v, 1, b2, 50000);
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, credit) values (o2, v, 2, dueto, 50000);
  perform fin.post_voucher(v);
  insert into fin.voucher (org_id, kind, date) values (o2, 'journal', '2025-05-03') returning id into v;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit) values (o2, v, 1, exp, 20000);
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, credit) values (o2, v, 2, b2, 20000);
  perform fin.post_voucher(v);

  -- consolidated trial balance: intercompany goes to zero, everything else adds up, total is zero
  select sum(consolidated) into x from fin.rpt_group_tb(g, date '2025-04-01', date '2026-03-31');
  if x <> 0 then raise exception 'consolidated TB does not balance %', x; end if;
  if exists (select 1 from fin.rpt_group_tb(g, date '2025-04-01', date '2026-03-31') where code in ('1160', '2160') and consolidated <> 0) then raise exception 'intercompany not eliminated'; end if;
  if exists (select 1 from fin.rpt_group_tb(g, date '2025-04-01', date '2026-03-31') where code = 'IC-DIFF') then raise exception 'unexpected difference row'; end if;
  select consolidated into x from fin.rpt_group_tb(g, date '2025-04-01', date '2026-03-31') where code = '1121';
  if x <> 280000 then raise exception 'bank consolidated %', x; end if;
  select sum(amount) into x from fin.rpt_group_pnl(g, date '2025-04-01', date '2026-03-31') where root_type = 'income';
  if x <> 300000 then raise exception 'income %', x; end if;
  select sum(amount) into x from fin.rpt_group_bs(g, date '2026-03-31') where section = 'Assets';
  if x <> 280000 then raise exception 'assets %', x; end if;
  select sum(amount) into x from fin.rpt_group_bs(g, date '2026-03-31') where section <> 'Assets';
  if x <> 280000 then raise exception 'liabilities and equity %', x; end if;
  select difference into x from fin.rpt_group_ic(g, date '2026-03-31');
  if x <> 0 then raise exception 'ic difference %', x; end if;
  select count(*) into n from fin.rpt_group_summary(g, date '2025-04-01', date '2026-03-31');
  if n <> 2 then raise exception 'summary rows'; end if;

  -- a mismatch is shown, not forced to zero
  insert into fin.voucher (org_id, kind, date) values (o2, 'journal', '2025-05-04') returning id into v;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit) values (o2, v, 1, dueto, 1000);
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, credit) values (o2, v, 2, b2, 1000);
  perform fin.post_voucher(v);
  select consolidated into x from fin.rpt_group_tb(g, date '2025-04-01', date '2026-03-31') where code = 'IC-DIFF';
  if x is distinct from 1000.00 then raise exception 'diff row %', x; end if;
  select sum(consolidated) into x from fin.rpt_group_tb(g, date '2025-04-01', date '2026-03-31');
  if x <> 0 then raise exception 'TB with difference does not balance %', x; end if;
  select difference into x from fin.rpt_group_ic(g, date '2026-03-31');
  if x <> 1000 then raise exception 'ic difference after mismatch %', x; end if;

  -- access: a person with a role in only one entity cannot see the consolidation, until given a group role
  perform set_config('request.jwt.claims', c2, true);
  begin perform * from fin.rpt_group_tb(g, date '2025-04-01', date '2026-03-31'); raise exception 'leak';
  exception when others then if sqlerrm not like '%group role%' then raise; end if; end;
  perform set_config('request.jwt.claims', c1, true);
  perform fin.group_grant(g, 'oth-0335@example.test', 'viewer');
  perform set_config('request.jwt.claims', c2, true);
  perform * from fin.rpt_group_tb(g, date '2025-04-01', date '2026-03-31');
  perform set_config('request.jwt.claims', c1, true);

  -- shared chart: add an account to the trust, push to the school
  insert into fin.account (org_id, code, name, root_type, parent_id) values (o1, '5320', 'Group shared expense', 'expense', (select id from fin.account where org_id = o1 and code = '5000'));
  perform fin.group_push_chart(g, o1);
  if not exists (select 1 from fin.account where org_id = o2 and code = '5320' and parent_id = (select id from fin.account where org_id = o2 and code = '5000')) then raise exception 'chart not pushed'; end if;
  if (select count(*) from pg_trigger where tgname = 'audit_change' and tgrelid::regclass::text in
      ('fin.entity_group', 'fin.entity_group_member', 'fin.group_role', 'fin.ic_account', 'fin.chart_push')) <> 5 then raise exception 'audit triggers missing'; end if;
end $$;

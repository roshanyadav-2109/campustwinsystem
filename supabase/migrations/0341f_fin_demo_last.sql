-- 0341f: demo extension for the last round (built by the nightly rebuild, never by a migration; the name sorts after the other extensions
-- so the fee payers and the budget exist first). Fictional demo trust only. Everything runs through the real functions as the demo logins.
--   * a second fee structure (Class 6) and one payer moved to it mid-term, with pro-rata and the approver's decision
--   * one payer marked as left, with dues waiting to be settled
--   * a concession asked for and approved, one asked and still waiting (shows in the concession approvals report)
--   * three reminder letters recorded
--   * the approved budget set to ask for approval when an expense would go over it
--   * a day-book file imported as drafts, and a register file left on screen for review
begin;

create or replace function fin.demo_extend_zlast(p_org uuid, p_users jsonb) returns void
language plpgsql set search_path = '' as $$
declare
  ua uuid := coalesce((p_users ->> 'accountant')::uuid, (p_users ->> 'head')::uuid);
  uh uuid := coalesce((p_users ->> 'head')::uuid, (p_users ->> 'owner')::uuid);
  ur uuid := coalesce((p_users ->> 'approver')::uuid, uh);
  today date := fin.today(); td text := to_char(fin.today(), 'DD-MM-YYYY');
  h1 bigint; h2 bigint; s6 bigint; rule bigint; p_move bigint; p_left bigint; p_con bigint; p_con2 bigint; r jsonb; ap bigint; b bigint; sales bigint; purch bigint; ex bigint;
begin
  if not exists (select 1 from fin.demo_site where org_id = p_org) then return; end if;
  select id into h1 from fin.fee_head where org_id = p_org and name = 'Tuition fee';
  select id into h2 from fin.fee_head where org_id = p_org and name = 'Caution deposit';
  if h1 is not null and exists (select 1 from fin.payer where org_id = p_org) then
    perform fin._demo_as(ua);
    insert into fin.fee_structure (org_id, name, fy, class_key) values (p_org, 'Class 6 fees', fin.fy(today), '6') returning id into s6;
    insert into fin.fee_structure_line (org_id, structure_id, head_id, amount, split) values (p_org, s6, h1, 36000, true), (p_org, s6, h2, 2000, false);
    insert into fin.fee_instalment (org_id, structure_id, no, label, due_date, percent) values (p_org, s6, 1, 'Term 1', today - 20, 50), (p_org, s6, 2, 'Term 2', today + 60, 50);
    select id into p_move from fin.payer where org_id = p_org and admission_no = 'D038';
    select id into p_left from fin.payer where org_id = p_org and admission_no = 'D039';
    select id into p_con from fin.payer where org_id = p_org and admission_no = 'D035';
    select id into p_con2 from fin.payer where org_id = p_org and admission_no = 'D036';
    -- a move to class 6 (the approver decides, then the accountant completes it)
    r := fin.payer_transfer(p_org, p_move, s6, today, true, 'Promoted to class 6 mid-term');
    if r ->> 'pending' is not null then
      perform fin._demo_as(ur); perform fin.approval_decide((r ->> 'pending')::bigint, true); perform fin._demo_as(ua);
      perform fin.payer_transfer(p_org, p_move, s6, today, true, 'Promoted to class 6 mid-term');
    end if;
    -- a leaver, dues left to settle
    perform fin.payer_mark_left(p_org, p_left, today, 'Family moved to another city');
    -- concessions: one decided, one waiting
    perform fin._demo_as(uh);
    insert into fin.concession_rule (org_id, name, kind, pct, approval_needed) values (p_org, 'Sibling concession 10%', 'sibling', 10, true) returning id into rule;
    perform fin._demo_as(ua);
    ap := fin.assign_concession(p_org, p_con, rule, 'Second child in the school');
    if ap is not null then
      perform fin._demo_as(ur); perform fin.approval_decide(ap, true); perform fin._demo_as(ua);
      perform fin.assign_concession(p_org, p_con, rule, 'Second child in the school');
    end if;
    perform fin.assign_concession(p_org, p_con2, rule, 'Asked, waiting for the approver');
    -- reminder letters printed for three overdue payers
    perform fin.fee_reminder_log(p_org, (select array_agg(payer_id) from (select payer_id from fin.fee_due_list(p_org, today, 7) order by overdue desc limit 3) q), today, 7);
  end if;

  -- budget: ask for approval when an expense would pass the approved budget
  perform fin._demo_as(uh);
  select id into b from fin.budget where org_id = p_org and status = 'approved' order by id desc limit 1;
  if b is not null then perform fin.budget_set_stop(b, 'approval'); end if;

  -- voucher import: a day-book file as drafts, a register file left for review
  perform fin._demo_as(ua);
  select id into sales from fin.account where org_id = p_org and code = '4200';
  select id into purch from fin.account where org_id = p_org and code = '5240';
  b := fin.import_vouchers_stage(p_org, 'busy', 'lines', jsonb_build_array(
    jsonb_build_object('type', 'Journal', 'number', 'BUSY-101', 'date', td, 'ledger', '5240', 'debit', '1,250.00', 'narration', 'Stationery bought for the office'),
    jsonb_build_object('type', 'Journal', 'number', 'BUSY-101', 'date', td, 'ledger', '1110', 'credit', '1250.00'),
    jsonb_build_object('type', 'Journal', 'number', 'BUSY-102', 'date', td, 'ledger', '5210', 'debit', '3,400.00', 'narration', 'Electricity, small meter'),
    jsonb_build_object('type', 'Journal', 'number', 'BUSY-102', 'date', td, 'ledger', '1110', 'credit', '3400.00')), 'busy-daybook-demo.csv');
  perform fin.import_vouchers_commit(b, false);
  perform fin.import_vouchers_stage(p_org, 'zoho', 'docs', jsonb_build_array(
    jsonb_build_object('type', 'Invoice', 'number', 'ZB-2001', 'date', td, 'party', 'City Hall Events (auditorium hire)', 'amount', '5000', 'tax_rate', '0', 'memo', 'Hall hire'),
    jsonb_build_object('type', 'Bill', 'number', 'ZB-2002', 'date', td, 'party', 'Demo Stationers', 'amount', '2000', 'tax_rate', '18', 'memo', 'Exercise books'),
    jsonb_build_object('type', 'Bill', 'number', 'ZB-2003', 'date', td, 'party', 'Unknown Vendor', 'amount', '900', 'tax_rate', '5', 'memo', 'Party not in the books yet')),
    'zoho-register-demo.csv', jsonb_build_object('sales_account', sales, 'purchase_account', purch, 'create_parties', false));
  perform fin._demo_as(null);
exception when others then
  perform fin._demo_as(null);
  raise;
end $$;
revoke all on function fin.demo_extend_zlast(uuid, jsonb) from public, anon, authenticated;
grant execute on function fin.demo_extend_zlast(uuid, jsonb) to service_role;

notify pgrst, 'reload schema';
commit;

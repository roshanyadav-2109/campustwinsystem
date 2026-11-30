-- Eternity Finance fees: demo extension (called by fin.demo_rebuild after the base books; see 0326).
-- Adds fees to the fictional demo trust only: one fee structure, 40 fictional payers, a first-instalment demand run
-- (part overdue), and receipts by cash, UPI and cheque. Runs through the real fee functions as the demo logins.
-- Nothing here runs outside the demo organisation and no migration creates data by itself.
begin;

create or replace function fin.demo_extend_fees(p_org uuid, p_users jsonb) returns void
language plpgsql set search_path = '' as $$
declare
  u_acc uuid := (p_users ->> 'accountant')::uuid; u_cash uuid := (p_users ->> 'cashier')::uuid;
  inc bigint; dep bigint; h1 bigint; h2 bigint; st bigint; b bigint; rows jsonb; p record; i int := 0; v_today date := fin.today();
begin
  if not exists (select 1 from fin.demo_site where org_id = p_org) then return; end if;
  perform fin._demo_as(u_acc);
  perform fin.fee_setup(p_org);
  select id into inc from fin.account where org_id = p_org and code = '4100';
  select id into dep from fin.account where org_id = p_org and code = '2160';
  insert into fin.fee_head (org_id, name, kind, account_id) values (p_org, 'Tuition fee', 'fee', inc) returning id into h1;
  insert into fin.fee_head (org_id, name, kind, account_id) values (p_org, 'Caution deposit', 'deposit', dep) returning id into h2;
  insert into fin.fee_structure (org_id, name, fy, class_key) values (p_org, 'Class 5 fees', fin.fy(v_today), '5') returning id into st;
  insert into fin.fee_structure_line (org_id, structure_id, head_id, amount, split) values (p_org, st, h1, 30000, true), (p_org, st, h2, 2000, false);
  insert into fin.fee_instalment (org_id, structure_id, no, label, due_date, percent) values
    (p_org, st, 1, 'Term 1', v_today - 20, 50), (p_org, st, 2, 'Term 2', v_today + 60, 50);
  select jsonb_agg(jsonb_build_object('admission_no', 'D' || lpad(g::text, 3, '0'), 'name', 'Demo Student ' || g, 'class_key', '5', 'section', case when g % 2 = 0 then 'A' else 'B' end,
           'guardian_name', 'Demo Guardian ' || g, 'phone', '90000' || lpad(g::text, 5, '0'))) into rows from generate_series(1, 40) g;
  perform fin.add_payers(p_org, rows);
  b := fin.generate_demands(p_org, st, 1::smallint, v_today - 40);
  perform fin._demo_as(u_cash);
  for p in select id from fin.payer where org_id = p_org order by admission_no limit 24 loop
    i := i + 1;
    if i <= 12 then perform fin.collect_fee(p_org, p.id, 17000, 'cash', v_today, null, null, null, null, null, 'Counter 1');
    elsif i <= 18 then perform fin.collect_fee(p_org, p.id, 17000, 'upi', v_today, 'UPI' || (700000 + i));
    elsif i <= 22 then perform fin.collect_fee(p_org, p.id, 9000, 'cheque', v_today, null, null, 'CHQ' || (4000 + i), 'Demo Bank', v_today);
    else perform fin.collect_fee(p_org, p.id, 20000, 'neft', v_today, 'NEFT' || (900000 + i)); end if;
  end loop;
  perform fin._demo_as(null);
exception when others then
  perform fin._demo_as(null);
  raise;
end $$;

revoke all on function fin.demo_extend_fees(uuid, jsonb) from public, anon, authenticated;

commit;

-- Eternity Finance review fixes, part 5 (0339e): demo data (U3). Built by the nightly demo rebuild, never by a migration.
-- fin._demo_jv posts its journals as system postings (demo only: the salary journal credits the bank). fin.demo_extend_zbank gives the
-- demo trust a bank account with an imported statement taken from its own ledger (so most lines match) plus a few lines nobody has dealt
-- with yet. It sorts after the fees and tax extensions, which run first, so their receipts and challan are in the statement.
-- The demo already has the fee structure, 40 payers with demands and receipts, and the TDS deductor details (0330b, 0333c).
begin;
CREATE OR REPLACE FUNCTION fin._demo_jv(p_org uuid, p_date date, p_dr text, p_cr text, p_amount numeric, p_memo text)
 RETURNS bigint
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v bigint;
begin
  insert into fin.voucher (org_id, kind, date, narration) values (p_org, 'journal', p_date, p_memo) returning id into v;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit, credit, memo) values
    (p_org, v, 1, (select a.id from fin.account a where a.org_id = p_org and a.code = p_dr), p_amount, 0, p_memo),
    (p_org, v, 2, (select a.id from fin.account a where a.org_id = p_org and a.code = p_cr), 0, p_amount, p_memo);
  perform set_config('fin.tax_auto', '1', true);
  perform fin.post_voucher(v);
  perform set_config('fin.tax_auto', '', true);
  return v;
end $function$;

create or replace function fin.demo_extend_zbank(p_org uuid, p_users jsonb) returns void
language plpgsql set search_path = '' as $$
declare
  ua uuid := coalesce((p_users ->> 'accountant')::uuid, (p_users ->> 'head')::uuid);
  v_acct bigint; v_bank bigint; rows jsonb; v_today date := fin.today();
begin
  if not exists (select 1 from fin.demo_site where org_id = p_org) then return; end if;
  select id into v_acct from fin.account where org_id = p_org and code = '1121';
  perform fin._demo_as(ua);
  insert into fin.bank_account (org_id, account_id, label, bank_name, bank_account_no, ifsc, statement_format, pay_format)
  values (p_org, v_acct, 'Main account', 'Demo Bank', '000123456789', 'DEMO0000001', 'generic', 'generic') returning id into v_bank;
  -- the statement: the last 16 movements of the bank account in the books (money in is a credit on the statement), then bank charges and interest
  select jsonb_agg(x.r order by x.ord) into rows from (
    select row_number() over (order by g.date, g.id) ord,
           jsonb_build_object('d', to_char(g.date, 'YYYY-MM-DD'), 't', case when g.debit > 0 then 'NEFT/IN/' else 'NEFT/OUT/' end || left(coalesce(g.narration, 'Demo transfer'), 40),
                              'r', 'DEMO' || (100000 + g.id), 'dr', g.credit, 'cr', g.debit) r
    from (select * from fin.gl_entry where org_id = p_org and account_id = v_acct and not is_reversal order by date desc, id desc limit 16) g) x;
  rows := coalesce(rows, '[]'::jsonb) || jsonb_build_array(
    jsonb_build_object('d', to_char(v_today - 3, 'YYYY-MM-DD'), 't', 'BANK CHARGES QTR', 'r', 'CHG1', 'dr', 354, 'cr', 0),
    jsonb_build_object('d', to_char(v_today - 2, 'YYYY-MM-DD'), 't', 'INT PD ON SB A/C', 'r', 'INT1', 'dr', 0, 'cr', 1260.50),
    jsonb_build_object('d', to_char(v_today - 1, 'YYYY-MM-DD'), 't', 'UPI/UNKNOWN PAYER/DONATION', 'r', 'UPI9', 'dr', 0, 'cr', 5000));
  perform fin.bank_import_rows(v_bank, null, 'demo-statement.csv', rows);
  perform fin.bank_auto_match(v_bank, 5);
  perform fin._demo_as(null);
exception when others then
  perform fin._demo_as(null);
  raise;
end $$;
revoke all on function fin.demo_extend_zbank(uuid, jsonb) from public, anon, authenticated;
grant execute on function fin.demo_extend_zbank(uuid, jsonb) to service_role;

commit;

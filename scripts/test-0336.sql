-- self-test for 0336 (import and export): run after 0334 and 0335 inside a rolled-back transaction by dry-run.py
create or replace function pg_temp.bal(p_org uuid, p_name text) returns numeric language sql as $$
  select coalesce((select sum(g.debit - g.credit) from fin.gl_entry g join fin.account a on a.id = g.account_id
                   where g.org_id = p_org and lower(a.name) = lower(p_name)), 0)
       + coalesce((select sum(g.debit - g.credit) from fin.gl_entry g join fin.party p on p.id = g.party_id
                   where g.org_id = p_org and p.name = p_name and g.account_id in (select receivable_account from fin.settings where org_id = p_org union select payable_account from fin.settings where org_id = p_org)), 0)
$$;

do $$
declare
  u uuid := gen_random_uuid(); u2 uuid := gen_random_uuid();
  ob uuid := gen_random_uuid(); oa uuid := gen_random_uuid(); oc uuid := gen_random_uuid(); od uuid := gen_random_uuid();
  c1 text; c2 text; b bigint; r jsonb; res text; x numeric; n int; xml text; rec record; i int;
  bank bigint; cash bigint; eq bigint; recv bigint; fee bigint; exp bigint; p1 bigint; p2 bigint; v bigint; v2 bigint; cc jsonb;
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (u, 'own-0336@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (u2, 'vw-0336@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (ob, 'Sample - 0336 B'), (oa, 'Sample - 0336 A'), (oc, 'Sample - 0336 C'), (od, 'Sample - 0336 D');
  insert into core.subscription (org_id, product_code, status) select o, 'finance', 'active' from unnest(array[ob, oa, oc, od]) o;
  insert into core.membership (org_id, user_id, role, status) select o, u, 'owner', 'active' from unnest(array[ob, oa, oc, od]) o;
  insert into fin.role_grant (org_id, user_id, role) values (oa, u2, 'viewer');
  c1 := jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text;
  c2 := jsonb_build_object('sub', u2, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text;
  perform set_config('request.jwt.claims', c1, true);
  perform fin.setup(ob, '29', null); perform fin.setup(oa, '29', null); perform fin.setup(oc, '29', null); perform fin.setup(od, '29', null);
  perform fin.approval_policy_set(ob, 'opening_balance', false, null, 'approver');
  perform fin.approval_policy_set(oa, 'opening_balance', false, null, 'approver');
  -- 0643: cancelling an earlier month's voucher waits for an approver by default; the cancelled 2025 voucher below must really be cancelled
  perform fin.approval_policy_set(oa, 'voucher_cancel', false, null, 'approver');
  perform fin.approval_policy_set(oc, 'opening_balance', false, null, 'approver');
  perform fin.approval_policy_set(od, 'opening_balance', false, null, 'approver');

  -- ===================================================== 1. a hand-written TallyPrime file (UTF-16 declaration, control character, UDF prefix, odd voucher types)
  xml := $x$<?xml version="1.0" encoding="UTF-16"?>
<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>All Masters</REPORTNAME>
<STATICVARIABLES><SVCURRENTCOMPANY>Sample School &amp; Trust</SVCURRENTCOMPANY></STATICVARIABLES></REQUESTDESC><REQUESTDATA>
<TALLYMESSAGE xmlns:UDF="TallyUDF"><GROUP NAME="Hostel Funds" ACTION="Create"><NAME>Hostel Funds</NAME><PARENT>Current Liabilities</PARENT></GROUP></TALLYMESSAGE>
<TALLYMESSAGE xmlns:UDF="TallyUDF"><LEDGER NAME="Cash" ACTION="Create"><PARENT>Cash-in-hand</PARENT><OPENINGBALANCE>-5000.00</OPENINGBALANCE></LEDGER></TALLYMESSAGE>
<TALLYMESSAGE xmlns:UDF="TallyUDF"><LEDGER NAME="HDFC Bank" ACTION="Create"><PARENT>Bank Accounts</PARENT><OPENINGBALANCE>-250000.50</OPENINGBALANCE></LEDGER></TALLYMESSAGE>
<TALLYMESSAGE xmlns:UDF="TallyUDF"><LEDGER NAME="Parent A &amp; Co" ACTION="Create"><PARENT>Sundry Debtors</PARENT><OPENINGBALANCE>-12000.25</OPENINGBALANCE><PARTYGSTIN>29ABCDE1234F1Z5</PARTYGSTIN></LEDGER></TALLYMESSAGE>
<TALLYMESSAGE xmlns:UDF="TallyUDF"><LEDGER NAME="Stationers Ltd" ACTION="Create"><PARENT>Sundry Creditors</PARENT><OPENINGBALANCE>8000.00</OPENINGBALANCE></LEDGER></TALLYMESSAGE>
<TALLYMESSAGE xmlns:UDF="TallyUDF"><LEDGER NAME="Trust Corpus" ACTION="Create"><PARENT>Capital Account</PARENT><OPENINGBALANCE>259000.75</OPENINGBALANCE></LEDGER></TALLYMESSAGE>
<TALLYMESSAGE xmlns:UDF="TallyUDF"><LEDGER NAME="Tuition Fees" ACTION="Create"><PARENT>Direct Incomes</PARENT></LEDGER></TALLYMESSAGE>
<TALLYMESSAGE xmlns:UDF="TallyUDF"><LEDGER NAME="Stationery Expense" ACTION="Create"><PARENT>Indirect Expenses</PARENT></LEDGER></TALLYMESSAGE>
<TALLYMESSAGE xmlns:UDF="TallyUDF"><LEDGER NAME="Hostel Deposit" ACTION="Create"><PARENT>Hostel Funds</PARENT><OPENINGBALANCE>0.00</OPENINGBALANCE></LEDGER></TALLYMESSAGE>
<TALLYMESSAGE xmlns:UDF="TallyUDF"><LEDGER NAME="Profit &amp; Loss A/c" ACTION="Create"><PARENT>&#4; Primary</PARENT><OPENINGBALANCE>0.00</OPENINGBALANCE></LEDGER></TALLYMESSAGE>
<TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER VCHTYPE="Receipt" ACTION="Create" OBJVIEW="Accounting Voucher View"><DATE>20250410</DATE><VOUCHERTYPENAME>Receipt</VOUCHERTYPENAME><VOUCHERNUMBER>1</VOUCHERNUMBER><NARRATION>Fee received</NARRATION>
 <UDF:TESTUDF.LIST>junk</UDF:TESTUDF.LIST>
 <ALLLEDGERENTRIES.LIST><LEDGERNAME>HDFC Bank</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><AMOUNT>-30000.00</AMOUNT></ALLLEDGERENTRIES.LIST>
 <ALLLEDGERENTRIES.LIST><LEDGERNAME>Parent A &amp; Co</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>12000.25</AMOUNT><BILLALLOCATIONS.LIST><NAME>Opening</NAME><AMOUNT>12000.25</AMOUNT></BILLALLOCATIONS.LIST></ALLLEDGERENTRIES.LIST>
 <ALLLEDGERENTRIES.LIST><LEDGERNAME>Tuition Fees</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>17999.75</AMOUNT></ALLLEDGERENTRIES.LIST></VOUCHER></TALLYMESSAGE>
<TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER VCHTYPE="Payment" ACTION="Create"><DATE>20250412</DATE><VOUCHERTYPENAME>Payment</VOUCHERTYPENAME><VOUCHERNUMBER>1</VOUCHERNUMBER>
 <ALLLEDGERENTRIES.LIST><LEDGERNAME>Stationers Ltd</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><AMOUNT>-8000.00</AMOUNT></ALLLEDGERENTRIES.LIST>
 <ALLLEDGERENTRIES.LIST><LEDGERNAME>HDFC Bank</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>8000.00</AMOUNT></ALLLEDGERENTRIES.LIST></VOUCHER></TALLYMESSAGE>
<TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER VCHTYPE="Journal" ACTION="Create"><DATE>20250415</DATE><VOUCHERTYPENAME>Journal</VOUCHERTYPENAME><VOUCHERNUMBER>1</VOUCHERNUMBER><NARRATION>Stationery bought for cash</NARRATION>
 <LEDGERENTRIES.LIST><LEDGERNAME>Stationery Expense</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><AMOUNT>-1234.56</AMOUNT></LEDGERENTRIES.LIST>
 <LEDGERENTRIES.LIST><LEDGERNAME>Cash</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>1234.56</AMOUNT></LEDGERENTRIES.LIST></VOUCHER></TALLYMESSAGE>
<TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER VCHTYPE="Sales" ACTION="Create"><DATE>20250420</DATE><VOUCHERTYPENAME>Sales</VOUCHERTYPENAME><VOUCHERNUMBER>S-1</VOUCHERNUMBER><ISINVOICE>Yes</ISINVOICE>
 <ALLLEDGERENTRIES.LIST><LEDGERNAME>Parent A &amp; Co</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><AMOUNT>-5000.00</AMOUNT></ALLLEDGERENTRIES.LIST>
 <ALLINVENTORYENTRIES.LIST><STOCKITEMNAME>Books</STOCKITEMNAME><AMOUNT>5000.00</AMOUNT><ACCOUNTINGALLOCATIONS.LIST><LEDGERNAME>Tuition Fees</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>5000.00</AMOUNT></ACCOUNTINGALLOCATIONS.LIST></ALLINVENTORYENTRIES.LIST></VOUCHER></TALLYMESSAGE>
<TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER VCHTYPE="Receipt" ACTION="Create"><DATE>20250421</DATE><VOUCHERNUMBER>2</VOUCHERNUMBER><ISCANCELLED>Yes</ISCANCELLED>
 <ALLLEDGERENTRIES.LIST><LEDGERNAME>Cash</LEDGERNAME><AMOUNT>-999.00</AMOUNT></ALLLEDGERENTRIES.LIST><ALLLEDGERENTRIES.LIST><LEDGERNAME>Tuition Fees</LEDGERNAME><AMOUNT>999.00</AMOUNT></ALLLEDGERENTRIES.LIST></VOUCHER></TALLYMESSAGE>
<TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER VCHTYPE="Payment" ACTION="Create"><DATE>20250422</DATE><VOUCHERNUMBER>3</VOUCHERNUMBER><ISOPTIONAL>Yes</ISOPTIONAL>
 <ALLLEDGERENTRIES.LIST><LEDGERNAME>Cash</LEDGERNAME><AMOUNT>-111.00</AMOUNT></ALLLEDGERENTRIES.LIST><ALLLEDGERENTRIES.LIST><LEDGERNAME>HDFC Bank</LEDGERNAME><AMOUNT>111.00</AMOUNT></ALLLEDGERENTRIES.LIST></VOUCHER></TALLYMESSAGE>
<TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER VCHTYPE="Sales Order" ACTION="Create"><DATE>20250423</DATE><VOUCHERNUMBER>SO-1</VOUCHERNUMBER>
 <ALLLEDGERENTRIES.LIST><LEDGERNAME>Parent A &amp; Co</LEDGERNAME><AMOUNT>-777.00</AMOUNT></ALLLEDGERENTRIES.LIST><ALLLEDGERENTRIES.LIST><LEDGERNAME>Tuition Fees</LEDGERNAME><AMOUNT>777.00</AMOUNT></ALLLEDGERENTRIES.LIST></VOUCHER></TALLYMESSAGE>
</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>$x$;
  b := fin.import_tally_stage(ob, xml, 'sample.xml');
  select counts into cc from fin.import_batch where id = b;
  if (cc ->> 'ledgers')::int <> 9 or (cc ->> 'groups')::int <> 1 or (cc ->> 'vouchers')::int <> 4 or (cc ->> 'skipped')::int <> 3 or (cc ->> 'errors')::int <> 0 then
    raise exception 'staged counts % %', cc, (select string_agg(left(error,80) || ' ' || left(data::text,200), E'
') from (select * from fin.import_row where batch_id = b and status <> 'ok' limit 3) q);
  end if;
  if (select company from fin.import_batch where id = b) <> 'Sample School & Trust' then raise exception 'company name'; end if;
  r := fin.import_tally_masters(b);
  if (r ->> 'parties')::int <> 2 or (r ->> 'errors')::int <> 0 then raise exception 'masters %', r; end if;
  res := fin.import_tally_openings(b, '2025-26');
  if res not like 'OB/%' then raise exception 'opening %', res; end if;
  loop
    r := fin.import_tally_vouchers(b, 2);
    exit when (r ->> 'left')::int = 0;
  end loop;
  if (select count(*) from fin.import_row where batch_id = b and kind = 'voucher' and status = 'done') <> 4 then raise exception 'vouchers not all posted'; end if;
  -- hand-calculated closing balances (debit minus credit)
  if pg_temp.bal(ob, 'Cash') <> 3765.44 then raise exception 'Cash %', pg_temp.bal(ob, 'Cash'); end if;
  if pg_temp.bal(ob, 'HDFC Bank') <> 272000.50 then raise exception 'HDFC %', pg_temp.bal(ob, 'HDFC Bank'); end if;
  if pg_temp.bal(ob, 'Parent A & Co') <> 5000.00 then raise exception 'Parent A %', pg_temp.bal(ob, 'Parent A & Co'); end if;
  if pg_temp.bal(ob, 'Stationers Ltd') <> 0 then raise exception 'Stationers %', pg_temp.bal(ob, 'Stationers Ltd'); end if;
  if pg_temp.bal(ob, 'Trust Corpus') <> -259000.75 then raise exception 'Corpus %', pg_temp.bal(ob, 'Trust Corpus'); end if;
  if pg_temp.bal(ob, 'Tuition Fees') <> -22999.75 then raise exception 'Fees %', pg_temp.bal(ob, 'Tuition Fees'); end if;
  if pg_temp.bal(ob, 'Stationery Expense') <> 1234.56 then raise exception 'Stationery %', pg_temp.bal(ob, 'Stationery Expense'); end if;
  select coalesce(sum(debit - credit), 0) into x from fin.gl_entry where org_id = ob;
  if x <> 0 then raise exception 'books do not balance %', x; end if;
  if exists (select 1 from fin.import_tb_compare(b) where diff <> 0) then raise exception 'comparison shows a difference'; end if;
  if (select count(*) from fin.import_tb_compare(b)) <> 6 then raise exception 'comparison rows'; end if;
  if (select gstin from fin.party where org_id = ob and name = 'Parent A & Co') <> '29ABCDE1234F1Z5' then raise exception 'party gstin'; end if;

  -- ===================================================== 2. real books, exported, imported into a fresh organisation, compared to the paisa
  select id into bank from fin.account where org_id = oa and code = '1121';
  select id into cash from fin.account where org_id = oa and code = '1110';
  select id into eq from fin.account where org_id = oa and code = '3100';
  select id into recv from fin.account where org_id = oa and code = '1130';
  select id into fee from fin.account where org_id = oa and code = '4100';
  select id into exp from fin.account where org_id = oa and code = '5200';
  insert into fin.party (org_id, kind, name, gstin) values (oa, 'customer', 'Customer P1 & Sons', '29ABCDE1234F1Z5') returning id into p1;
  insert into fin.party (org_id, kind, name) values (oa, 'vendor', 'Vendor P2') returning id into p2;
  insert into fin.opening_balance (org_id, fy, account_id, debit) values (oa, '2025-26', bank, 500000.10);
  insert into fin.opening_balance (org_id, fy, account_id, party_id, debit) values (oa, '2025-26', recv, p1, 10000.05);
  insert into fin.opening_balance (org_id, fy, account_id, credit) values (oa, '2025-26', eq, 510000.15);
  perform fin.post_opening(oa, '2025-26');
  insert into fin.voucher (org_id, kind, date, party_id) values (oa, 'sales_invoice', '2025-05-01', p1) returning id into v;
  insert into fin.voucher_item (org_id, voucher_id, line_no, description, account_id, qty, rate, tax_rate) values (oa, v, 1, 'Hall hire', fee, 1, 100000.33, 18);
  perform fin.post_voucher(v);
  insert into fin.voucher (org_id, kind, date, party_id, cash_account_id, amount) values (oa, 'receipt', '2025-05-10', p1, bank, 50000.07) returning id into v;
  perform fin.post_voucher(v);
  insert into fin.voucher (org_id, kind, date, party_id) values (oa, 'purchase_bill', '2025-06-01', p2) returning id into v;
  insert into fin.voucher_item (org_id, voucher_id, line_no, description, account_id, qty, rate, tax_rate) values (oa, v, 1, 'Repairs', exp, 1, 40000.45, 0);
  perform fin.post_voucher(v);
  insert into fin.voucher (org_id, kind, date, party_id, cash_account_id, amount) values (oa, 'payment', '2025-06-15', p2, bank, 20000.20) returning id into v;
  perform fin.post_voucher(v);
  insert into fin.voucher (org_id, kind, date, cash_account_id, to_account_id, amount) values (oa, 'contra', '2025-06-20', bank, cash, 5000) returning id into v;
  perform fin.post_voucher(v);
  insert into fin.voucher (org_id, kind, date, narration) values (oa, 'journal', '2025-07-01', 'Adjustment & <test>') returning id into v;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit) values (oa, v, 1, exp, 123.45);
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, credit) values (oa, v, 2, cash, 123.45);
  perform fin.post_voucher(v);
  -- a cancelled voucher must not travel
  insert into fin.voucher (org_id, kind, date, narration) values (oa, 'journal', '2025-07-02', 'Cancelled one') returning id into v2;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit) values (oa, v2, 1, exp, 999);
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, credit) values (oa, v2, 2, cash, 999);
  perform fin.post_voucher(v2); perform fin.cancel_voucher(v2);

  xml := fin.export_tally(oa, '2025-26');
  if xml not like '%<LEDGER NAME="Customer P1 &amp; Sons"%' or xml like '%Cancelled one%' or xml like '%OB/2025-26%' then raise exception 'export content'; end if;
  b := fin.import_tally_stage(oc, xml, 'roundtrip.xml');
  r := fin.import_tally_masters(b);
  res := fin.import_tally_openings(b, '2025-26');
  if res not like 'OB/%' then raise exception 'round trip opening %', res; end if;
  loop r := fin.import_tally_vouchers(b, 100); exit when (r ->> 'left')::int = 0; end loop;
  if (r ->> 'errors')::int <> 0 then raise exception 'round trip errors %', (select string_agg(error, '; ') from fin.import_row where batch_id = b and status = 'error'); end if;
  if exists (select 1 from fin.import_tb_compare(b) where diff <> 0) then raise exception 'round trip comparison differs'; end if;
  -- every ledger of the original equals the same ledger in the copy, to the paisa
  for rec in select a.name from fin.account a where a.org_id = oa and not a.is_group union select name from fin.party where org_id = oa loop
    if pg_temp.bal(oa, rec.name) <> pg_temp.bal(oc, rec.name) then raise exception 'ledger % differs: % vs %', rec.name, pg_temp.bal(oa, rec.name), pg_temp.bal(oc, rec.name); end if;
  end loop;
  select coalesce(sum(debit - credit), 0) into x from fin.gl_entry where org_id = oc;
  if x <> 0 then raise exception 'copy does not balance'; end if;
  if (select count(*) from fin.voucher where org_id = oc and kind = 'journal' and status = 'posted') <> 6 then raise exception 'copy voucher count'; end if;
  -- and the copy exports to the same file shape again, which a third organisation takes in with the same balances
  xml := fin.export_tally(oc, '2025-26');
  b := fin.import_tally_stage(od, xml);
  perform fin.import_tally_masters(b); perform fin.import_tally_openings(b, '2025-26');
  loop r := fin.import_tally_vouchers(b, 100); exit when (r ->> 'left')::int = 0; end loop;
  if exists (select 1 from fin.import_tb_compare(b) where diff <> 0) then raise exception 'second round trip differs'; end if;

  -- ===================================================== 3. CSV imports with row errors
  b := fin.import_csv_stage(od, 'chart', jsonb_build_array(
    jsonb_build_object('code', '6100', 'name', 'Library books', 'type', 'Expense', 'parent', '5000'),
    jsonb_build_object('code', '6101', 'name', '', 'type', 'expense'),
    jsonb_build_object('code', '1121', 'name', 'Main bank account', 'type', 'asset'),
    jsonb_build_object('code', '6200', 'name', 'Odd type', 'type', 'banana'),
    jsonb_build_object('code', '6300', 'name', 'Child', 'type', 'expense', 'parent', '6100')), 'chart.csv');
  select counts into cc from fin.import_batch where id = b;
  if (cc ->> 'ok')::int <> 2 or (cc ->> 'errors')::int <> 2 or (cc ->> 'skipped')::int <> 1 then raise exception 'chart csv counts %', cc; end if;
  perform fin.import_csv_commit(b);
  if not exists (select 1 from fin.account c join fin.account p on p.id = c.parent_id where c.org_id = od and c.code = '6300' and p.code = '6100') then raise exception 'chart parents'; end if;
  b := fin.import_csv_stage(od, 'parties', jsonb_build_array(jsonb_build_object('name', 'New Parent', 'kind', 'customer', 'gstin', '29AAAAA0000A1Z5'),
    jsonb_build_object('name', 'Bad Email', 'email', 'nope'), jsonb_build_object('name', 'Vendor P2')));
  select counts into cc from fin.import_batch where id = b;
  if (cc ->> 'ok')::int <> 1 or (cc ->> 'errors')::int <> 1 or (cc ->> 'skipped')::int <> 1 then raise exception 'party csv counts %', cc; end if;
  perform fin.import_csv_commit(b);
  b := fin.import_csv_stage(oa, 'opening', jsonb_build_array(jsonb_build_object('account', '1121', 'debit', '1,000.50')), null, '2026-27');
  begin perform fin.import_csv_commit(b); raise exception 'unbalanced opening accepted';
  exception when others then if sqlerrm not like '%differ%' then raise; end if; end;
  perform fin.import_cancel(b);
  b := fin.import_csv_stage(oa, 'opening', jsonb_build_array(jsonb_build_object('account', '1121', 'debit', '1,000.50'), jsonb_build_object('account', '3100', 'credit', '1000.50'),
    jsonb_build_object('account', '4100', 'credit', '5')), null, '2026-27');
  if (select (counts ->> 'errors')::int from fin.import_batch where id = b) <> 1 then raise exception 'opening csv errors'; end if;
  res := fin.import_csv_commit(b);
  if res not like 'OB/2026-27/%' then raise exception 'csv opening %', res; end if;

  -- ===================================================== 4. full data export
  select count(*) into n from fin.export_begin(oa) where name in ('voucher', 'gl_entry', 'account', 'party');
  if n <> 4 then raise exception 'export tables %', n; end if;
  if jsonb_array_length(fin.export_table(oa, 'voucher') -> 'rows') < 8 then raise exception 'export rows'; end if;
  begin perform fin.export_table(oa, 'import_row'); raise exception 'staging exported';
  exception when others then if sqlerrm not like '%Unknown table%' then raise; end if; end;
  perform set_config('request.jwt.claims', c2, true);
  begin perform * from fin.export_begin(oa); raise exception 'viewer exported everything';
  exception when others then if sqlerrm not like '%owner or the finance head%' then raise; end if; end;
  begin perform fin.import_tally_stage(oa, '<a/>'); raise exception 'viewer imported';
  exception when others then if sqlerrm not like '%cannot import%' then raise; end if; end;
  perform set_config('request.jwt.claims', c1, true);
  if not exists (select 1 from fin.audit_event where org_id = oa and kind = 'export' and entity = 'all_data') then raise exception 'export not logged'; end if;
  if (select count(*) from pg_trigger where tgname = 'audit_change' and tgrelid::regclass::text in ('fin.import_batch', 'fin.import_row')) <> 2 then raise exception 'audit triggers'; end if;
end $$;

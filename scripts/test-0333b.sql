-- Self-test for 0333b: plain post and cancel carry the tax steps. python scripts/dry-run.py supabase/migrations/0333b_fin_tax_hooks.sql scripts/test-0333b.sql
create or replace function pg_temp.as_(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'amr', json_build_array(json_build_object('method', 'oauth')))::text, true)
$$;
do $$
declare uo uuid; cust bigint; inv bigint; cn bigint; j jsonb; t numeric; o_out numeric; inc bigint; o uuid; exp5 bigint; v1 bigint; b1 bigint; bal numeric; vend bigint; n int;
begin
  select id into uo from auth.users order by created_at limit 1;
  insert into core.organisation (name, kind) values ('Sample - E hooks', 'business') returning id into o;
  insert into core.subscription (org_id, product_code, status) values (o, 'finance', 'active');
  insert into core.membership (org_id, user_id, role) values (o, uo, 'owner');
  perform pg_temp.as_(uo);
  perform fin.setup(o, '29', '29ABCDE1234F1Z5');
  -- 0643: cancelling an earlier month's voucher waits for an approver by default; this test's fixed dates are earlier months now
  perform fin.approval_policy_set(o, 'voucher_cancel', false, null, 'approver');
  perform fin.tax_setup(o);
  select id into exp5 from fin.account where org_id = o and code = '5260';
  insert into fin.party (org_id, kind, name, state_code) values (o, 'vendor', 'Vendor X', '29') returning id into vend;
  insert into fin.party_tax (org_id, party_id, pan) values (o, vend, 'ABCPR1234K');
  b1 := fin.tax_save_document(o, jsonb_build_object('kind', 'purchase_bill', 'date', '2026-11-03', 'party_id', vend, 'tds_apply', true, 'tds_section', '1027',
        'items', jsonb_build_array(jsonb_build_object('description', 'Fee', 'account_id', exp5, 'rate', 100000, 'tax_rate', 18, 'hsn_sac', '999293'))));
  perform fin.post_voucher(b1);                       -- the plain post, not the alias
  if (select tds_amount from fin.tds_deduction where voucher_id = b1) <> 10000 then raise exception 'H1 no TDS on plain post'; end if;
  if fin.outstanding(b1) <> 118000 - 10000 then raise exception 'H2 outstanding %', fin.outstanding(b1); end if;
  select coalesce(sum(g.debit - g.credit), 0) into bal from fin.gl_entry g join fin.account a on a.id = g.account_id where g.org_id = o and a.code in ('1140', '1141', '1142');
  if bal <> 0 then raise exception 'H3 input credit taken %', bal; end if;
  perform fin.cancel_voucher(b1);                     -- the plain cancel takes everything back
  if (select status from fin.tds_deduction where voucher_id = b1) <> 'cancelled' then raise exception 'H4'; end if;
  select coalesce(sum(g.debit - g.credit), 0) into bal from fin.gl_entry g where g.org_id = o and g.account_id = (select id from fin.account where org_id = o and code in ('2100') limit 1);
  if bal <> 0 then raise exception 'H5 vendor balance after cancel %', bal; end if;
  select count(*) into n from fin.voucher where org_id = o and kind = 'journal' and status = 'posted';
  if n <> 0 then raise exception 'H6 journals left posted %', n; end if;

  -- the owner's journal approval rule does not hold the automatic tax journals
  perform fin.approval_policy_set(o, 'journal', true, 0, 'approver');
  b1 := fin.tax_save_document(o, jsonb_build_object('kind', 'purchase_bill', 'date', '2026-11-05', 'party_id', vend, 'tds_apply', true, 'tds_section', '1027',
        'items', jsonb_build_array(jsonb_build_object('description', 'Fee', 'account_id', exp5, 'rate', 80000, 'hsn_sac', '999293'))));
  if fin.post_voucher(b1) like 'pending:%' then raise exception 'H10 bill held'; end if;
  if (select status from fin.voucher where id = (select journal_id from fin.tds_deduction where voucher_id = b1)) <> 'posted' then raise exception 'H11 TDS journal not posted'; end if;
  perform fin.approval_policy_set(o, 'journal', false, null, 'approver');

  -- notes: a credit note against a registered customer's invoice shows in GSTR-1 CDNR and lowers the output tax
  select id into inc from fin.account where org_id = o and code = '4200';
  insert into fin.party (org_id, kind, name, gstin, state_code) values (o, 'customer', 'Reg Customer', '29AAAAA0000A1Z5', '29') returning id into cust;
  inv := fin.tax_save_document(o, jsonb_build_object('kind', 'sales_invoice', 'date', '2026-11-04', 'party_id', cust,
        'items', jsonb_build_array(jsonb_build_object('description', 'Training', 'account_id', inc, 'rate', 100000, 'tax_rate', 18, 'hsn_sac', '999293'))));
  perform fin.post_voucher(inv);
  cn := fin.tax_save_document(o, jsonb_build_object('kind', 'credit_note', 'date', '2026-11-20', 'party_id', cust, 'original_id', inv,
        'items', jsonb_build_array(jsonb_build_object('description', 'Training discount', 'account_id', inc, 'rate', 10000, 'tax_rate', 18, 'hsn_sac', '999293'))));
  perform fin.post_voucher(cn);
  j := fin.gstr1_json(o, '2026-11');
  if jsonb_array_length(j -> 'cdnr') <> 1 or jsonb_array_length(j -> 'b2b') <> 1 then raise exception 'H7 cdnr/b2b %', j; end if;
  select coalesce(sum(igst + cgst + sgst), 0) into t from fin.gstr1_summary(o, '2026-11') where section not like 'Nil%';
  select coalesce(sum(-igst - cgst - sgst), 0) into o_out from fin.gst_ledger_check(o, '2026-11') where side = 'output';
  -- ledger output is stored credit minus debit: invoice 18000 less note 1800
  select coalesce(sum(igst + cgst + sgst), 0) into o_out from fin.gst_ledger_check(o, '2026-11') where side = 'output';
  if t <> 16200 or o_out <> 16200 then raise exception 'H8 GSTR-1 net tax % ledger %', t, o_out; end if;
  j := fin.gstr3b_json(o, '2026-11');
  if (j -> 'sup_details' -> 'osup_det' ->> 'txval')::numeric <> 90000 then raise exception 'H9 3.1(a) net of the note %', j -> 'sup_details'; end if;
end $$;

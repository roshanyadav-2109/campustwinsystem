-- Self-test for 0332 (GST). Run via: python scripts/dry-run.py supabase/migrations/0332_fin_gst.sql scripts/test-0332.sql  (rolls back).
create or replace function pg_temp.as_(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'amr', json_build_array(json_build_object('method', 'oauth')))::text, true)
$$;
create or replace function pg_temp.doc(p_org uuid, p_kind text, p_date date, p_party bigint, p_pos text, p_lines jsonb, p_type text default 'regular') returns bigint
language plpgsql as $$
declare v bigint; l jsonb; n int := 0;
begin
  insert into fin.voucher (org_id, kind, date, party_id) values (p_org, p_kind, p_date, p_party) returning id into v;
  for l in select * from jsonb_array_elements(p_lines) loop
    n := n + 1;
    insert into fin.voucher_item (org_id, voucher_id, line_no, description, account_id, qty, rate, tax_rate)
    values (p_org, v, n, l ->> 'd', (l ->> 'acc')::bigint, coalesce((l ->> 'q')::numeric, 1), (l ->> 'r')::numeric, coalesce((l ->> 't')::numeric, 0));
    insert into fin.voucher_item_tax (org_id, voucher_id, line_no, hsn_sac, category, rcm_rate)
    values (p_org, v, n, l ->> 'h', coalesce(l ->> 'c', 'taxable'), coalesce((l ->> 'rcm')::numeric, 0));
  end loop;
  insert into fin.voucher_tax (org_id, voucher_id, place_of_supply, invoice_type) values (p_org, v, p_pos, p_type);
  return v;
end $$;

do $$
declare
  uo uuid; ux uuid; o uuid; inc bigint; fee bigint; ka_b2b bigint; mh_b2b bigint; ka_c bigint; dl_c bigint;
  v1 bigint; v2 bigint; v3 bigint; v4 bigint; v5 bigint; v6 bigint; j jsonb; j3 jsonb; led record; ok boolean;
  s_out numeric; r record; t numeric; n int;
begin
  select id into uo from auth.users order by created_at limit 1;
  select id into ux from auth.users where id <> uo order by created_at limit 1;
  if ux is null then raise exception 'SETUP: need two logins'; end if;
  insert into core.organisation (name, kind) values ('Sample - E GST', 'business') returning id into o;
  insert into core.subscription (org_id, product_code, status) values (o, 'finance', 'active');
  insert into core.membership (org_id, user_id, role) values (o, uo, 'owner');
  perform pg_temp.as_(uo);
  perform fin.setup(o, '29', '29ABCDE1234F1Z5');
  perform fin.tax_setup(o);
  if not exists (select 1 from fin.tax_profile where org_id = o) then raise exception 'T0 profile'; end if;
  if (select count(*) from fin.tax_item where org_id = o) <> 5 then raise exception 'T0b items'; end if;
  perform fin.tax_profile_save(o, 'regular', 'ineligible', 600000000, 40000000);
  if (fin.einvoice_status(o, date '2026-10-01') ->> 'required')::boolean is not true then raise exception 'T0c e-invoice flag'; end if;

  select id into fee from fin.account where org_id = o and code = '4100';
  select id into inc from fin.account where org_id = o and code = '4200';
  insert into fin.party (org_id, kind, name, gstin, state_code) values (o, 'customer', 'KA School Trust', '29AAAAA0000A1Z5', '29') returning id into ka_b2b;
  insert into fin.party (org_id, kind, name, gstin, state_code) values (o, 'customer', 'MH Coaching Co', '27AAAAA0000A1Z5', '27') returning id into mh_b2b;
  insert into fin.party (org_id, kind, name, state_code) values (o, 'customer', 'Walk-in KA', '29') returning id into ka_c;
  insert into fin.party (org_id, kind, name, state_code) values (o, 'customer', 'Walk-in Delhi', '07') returning id into dl_c;

  -- 1. fees are exempt, coaching is taxable; the same invoice splits them
  v1 := pg_temp.doc(o, 'sales_invoice', date '2026-10-05', ka_b2b, null,
        jsonb_build_array(jsonb_build_object('d', 'Tuition fee', 'acc', fee, 'r', 100000, 'h', '9992', 'c', 'exempt'),
                          jsonb_build_object('d', 'Coaching', 'acc', inc, 'r', 10000, 't', 18, 'h', '999293')));
  perform fin.post_voucher(v1);
  if (select tax_total from fin.voucher where id = v1) <> 1800 or (select interstate from fin.voucher where id = v1) then raise exception 'T1 intra tax %', (select tax_total from fin.voucher where id = v1); end if;
  -- exempt line with a rate is refused
  v2 := pg_temp.doc(o, 'sales_invoice', date '2026-10-05', ka_b2b, null, jsonb_build_array(jsonb_build_object('d', 'Bad', 'acc', fee, 'r', 1000, 't', 18, 'h', '9992', 'c', 'exempt')));
  begin perform fin.post_voucher(v2); raise exception 'T1b exempt with tax was posted'; exception when others then if sqlerrm like 'T1b%' then raise; end if; end;
  delete from fin.voucher where id = v2;

  -- 2. multi-rate inter-state invoice with odd paise: two rates, tax split must equal the ledger exactly
  v2 := pg_temp.doc(o, 'sales_invoice', date '2026-10-12', mh_b2b, null,
        jsonb_build_array(jsonb_build_object('d', 'Books', 'acc', inc, 'r', 333.33, 't', 5, 'h', '4901'), jsonb_build_object('d', 'Seminar', 'acc', inc, 'r', 777.77, 't', 18, 'h', '999293')));
  perform fin.post_voucher(v2);
  if not (select interstate from fin.voucher where id = v2) then raise exception 'T2 not inter-state'; end if;

  -- 3. unregistered inter-state above Rs 1 lakh is listed invoice by invoice; small ones are summed
  v3 := pg_temp.doc(o, 'sales_invoice', date '2026-10-20', dl_c, null, jsonb_build_array(jsonb_build_object('d', 'Large', 'acc', inc, 'r', 150000, 't', 18, 'h', '999293')));
  perform fin.post_voucher(v3);
  v4 := pg_temp.doc(o, 'sales_invoice', date '2026-10-21', ka_c, null, jsonb_build_array(jsonb_build_object('d', 'Small', 'acc', inc, 'r', 501.5, 't', 18, 'h', '999293')));
  perform fin.post_voucher(v4);
  -- place of supply different from the customer's state: a Karnataka customer, supply taken in Maharashtra -> IGST
  v5 := pg_temp.doc(o, 'sales_invoice', date '2026-10-22', ka_c, '27', jsonb_build_array(jsonb_build_object('d', 'Event', 'acc', inc, 'r', 2000, 't', 18, 'h', '999293')));
  perform fin.post_voucher(v5);
  if not (select interstate from fin.voucher where id = v5) then raise exception 'T3 place of supply ignored'; end if;

  -- 4. dated rates: 12% valid in June 2025, not in October 2026; 40% not before 22 Sep 2025
  v6 := pg_temp.doc(o, 'sales_invoice', date '2025-06-10', ka_b2b, null, jsonb_build_array(jsonb_build_object('d', 'Old', 'acc', inc, 'r', 1000, 't', 12, 'h', '999293')));
  perform fin.post_voucher(v6);
  v6 := pg_temp.doc(o, 'sales_invoice', date '2026-10-23', ka_b2b, null, jsonb_build_array(jsonb_build_object('d', 'Old', 'acc', inc, 'r', 1000, 't', 12, 'h', '999293')));
  begin perform fin.post_voucher(v6); raise exception 'T4 12 percent posted in 2026'; exception when others then if sqlerrm like 'T4%' then raise; end if; end;
  delete from fin.voucher where id = v6;
  v6 := pg_temp.doc(o, 'sales_invoice', date '2025-09-01', ka_b2b, null, jsonb_build_array(jsonb_build_object('d', 'x', 'acc', inc, 'r', 1000, 't', 40, 'h', '999293')));
  begin perform fin.post_voucher(v6); raise exception 'T4b 40 percent posted before it existed'; exception when others then if sqlerrm like 'T4b%' then raise; end if; end;
  delete from fin.voucher where id = v6;
  v6 := pg_temp.doc(o, 'sales_invoice', date '2026-10-24', ka_b2b, null, jsonb_build_array(jsonb_build_object('d', 'Luxury', 'acc', inc, 'r', 1000, 't', 40, 'h', '999293')));
  perform fin.post_voucher(v6);

  -- 5. GSTR-1 for October 2026: totals tie to the ledger
  j := fin.gstr1_json(o, '2026-10');
  if jsonb_array_length(j -> 'b2b') <> 2 then raise exception 'T5 b2b parties %', j -> 'b2b'; end if;       -- KA trust (two invoices) and MH company
  if jsonb_array_length(j -> 'b2cl') <> 1 then raise exception 'T5b b2cl %', j -> 'b2cl'; end if;
  if jsonb_array_length(j -> 'b2cs') < 2 then raise exception 'T5c b2cs %', j -> 'b2cs'; end if;
  if (j -> 'nil' -> 'inv' -> 0 ->> 'expt_amt')::numeric <> 100000 then raise exception 'T5d nil exempt %', j -> 'nil'; end if;
  select coalesce(sum(igst + cgst + sgst), 0) into s_out from fin.gst_ledger_check(o, '2026-10') where side = 'output';
  select coalesce(sum(igst + cgst + sgst), 0) into t from fin.gstr1_summary(o, '2026-10') where section not like 'Nil%';
  if s_out <> t then raise exception 'T5e GSTR-1 tax % <> ledger %', t, s_out; end if;
  -- per invoice: items add up to the voucher's tax
  for r in select v.id, v.tax_total from fin.voucher v where v.org_id = o and v.kind = 'sales_invoice' and v.status = 'posted' and v.date between '2026-10-01' and '2026-10-31' loop
    select coalesce(sum(iamt + camt + samt), 0) into t from fin._gst_rate_rows(o, '2026-10-01', '2026-10-31') x where x.vid = r.id;
    if t <> r.tax_total then raise exception 'T5f voucher % tax % vs %', r.id, r.tax_total, t; end if;
  end loop;
  -- each CGST equals SGST for the whole voucher up to one paisa (intra-state)
  if exists (select 1 from fin.gst_ledger_check(o, '2026-10') where side = 'output' and abs(cgst - sgst) > 0.01) then raise exception 'T5g cgst/sgst differ'; end if;

  -- 6. GSTR-3B: exempt fees never enter the taxable value
  j3 := fin.gstr3b_json(o, '2026-10');
  if (j3 -> 'sup_details' -> 'osup_nil_exmp' ->> 'txval')::numeric <> 100000 then raise exception 'T6 exempt in 3.1(c) %', j3 -> 'sup_details'; end if;
  select coalesce(sum(taxable), 0) into t from fin.gstr1_summary(o, '2026-10') where section not like 'Nil%';
  if (j3 -> 'sup_details' -> 'osup_det' ->> 'txval')::numeric <> t then raise exception 'T6b 3.1(a) % vs GSTR-1 %', j3 -> 'sup_details' -> 'osup_det', t; end if;
  if (j3 -> 'sup_details' -> 'osup_det' ->> 'txval')::numeric >= 100000 + 10000 + 333.33 + 777.77 + 150000 + 501.5 + 2000 + 1000 then raise exception 'T6c exempt leaked'; end if;

  -- 7. permissions: a person with no role cannot read tax data or save the profile
  perform pg_temp.as_(ux);
  begin perform fin.gstr1_json(o, '2026-10'); raise exception 'T7 read allowed'; exception when others then if sqlerrm like 'T7%' then raise; end if; end;
  begin perform fin.tax_profile_save(o, 'regular', 'eligible', 1, 1); raise exception 'T7b profile saved'; exception when others then if sqlerrm like 'T7b%' then raise; end if; end;
  begin perform fin.tax_setup(o); raise exception 'T7c setup'; exception when others then if sqlerrm like 'T7c%' then raise; end if; end;
  perform pg_temp.as_(uo);

  -- 8. the tax particulars of a posted invoice cannot be edited
  begin update fin.voucher_tax set place_of_supply = '07' where voucher_id = v1; raise exception 'T8 edited'; exception when others then if sqlerrm like 'T8%' then raise; end if; end;
  -- 9. tables carry the audit trail
  for r in select c.relname from pg_class c where c.relnamespace = 'fin'::regnamespace and c.relkind = 'r' and c.relname in ('tax_profile', 'tax_item', 'voucher_tax', 'voucher_item_tax', 'gst_adjustment') loop
    if not exists (select 1 from pg_trigger where tgrelid = ('fin.' || r.relname)::regclass and tgname = 'audit_change') then raise exception 'T9 no audit trigger on %', r.relname; end if;
  end loop;
  -- 10. the post hook is in place
  if position('fin.tax_check_and_interstate' in pg_get_functiondef('fin.post_voucher(bigint)'::regprocedure)) = 0 then raise exception 'T10 hook'; end if;
end $$;

-- Self-test for 0333 (TDS, tax-aware posting, Form 140). Run via:
--   python scripts/dry-run.py supabase/migrations/0332_fin_gst.sql supabase/migrations/0333_fin_tds.sql scripts/test-0333.sql   (rolls back; 0332 until it is live)
create or replace function pg_temp.as_(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'amr', json_build_array(json_build_object('method', 'oauth')))::text, true)
$$;
create or replace function pg_temp.save(p_org uuid, p_kind text, p_date date, p_party bigint, p_lines jsonb, p_extra jsonb default '{}') returns bigint
language sql as $$
  select fin.tax_save_document(p_org, jsonb_build_object('kind', p_kind, 'date', p_date, 'party_id', p_party, 'items', p_lines) || p_extra)
$$;
create or replace function pg_temp.bal(p_org uuid, p_code text) returns numeric language sql as $$
  select coalesce(sum(g.debit - g.credit), 0) from fin.gl_entry g join fin.account a on a.id = g.account_id where g.org_id = p_org and a.code = p_code
$$;

do $$
declare
  uo uuid; ux uuid; o uuid; exp5 bigint; bank bigint; v_co bigint; v_in bigint; v_np bigint; v_leg bigint; v_adv bigint;
  b1 bigint; b2 bigint; b3 bigint; b4 bigint; b5 bigint; j jsonb; r record; d1 bigint; d2 bigint; d3 bigint; f text; l text; k int; ch jsonb; ap bigint; tot numeric;
  n_fh int := 0; n_bh int := 0; n_cd int := 0; n_dd int := 0;
begin
  select id into uo from auth.users order by created_at limit 1;
  select id into ux from auth.users where id <> uo order by created_at limit 1;
  if ux is null then raise exception 'SETUP: need two logins'; end if;
  insert into core.organisation (name, kind) values ('Sample - E TDS', 'business') returning id into o;
  insert into core.subscription (org_id, product_code, status) values (o, 'finance', 'active');
  insert into core.membership (org_id, user_id, role) values (o, uo, 'owner');
  perform pg_temp.as_(uo);
  perform fin.setup(o, '29', '29ABCDE1234F1Z5');
  -- 0643: cancelling an earlier month's voucher waits for an approver by default; this test's fixed dates are earlier months now
  perform fin.approval_policy_set(o, 'voucher_cancel', false, null, 'approver');
  perform fin.tax_setup(o);
  perform fin.tax_profile_save(o, 'regular', 'ineligible', 20000000, 20000000);
  select id into exp5 from fin.account where org_id = o and code = '5260';
  select id into bank from fin.account where org_id = o and code = '1121';
  insert into fin.party (org_id, kind, name, state_code) values (o, 'vendor', 'Builders Pvt Ltd', '29') returning id into v_co;
  insert into fin.party (org_id, kind, name, state_code) values (o, 'vendor', 'Dr Rao (visiting faculty)', '29') returning id into v_in;
  insert into fin.party (org_id, kind, name, state_code) values (o, 'vendor', 'No PAN Consultant', '29') returning id into v_np;
  insert into fin.party (org_id, kind, name, state_code) values (o, 'vendor', 'Advocate Unregistered', '29') returning id into v_leg;
  insert into fin.party (org_id, kind, name, state_code) values (o, 'vendor', 'Advance Payee', '29') returning id into v_adv;
  insert into fin.party_tax (org_id, party_id, pan) values (o, v_co, 'AAACB1234C'), (o, v_in, 'ABCPR1234K'), (o, v_adv, 'ABCPA1111A');
  insert into fin.party_tax (org_id, party_id, pan_status) values (o, v_np, 'not_available');

  -- A. contractor company: first bill is below both limits (no tax, remembered); the second crosses them and catches the first up
  b1 := pg_temp.save(o, 'purchase_bill', date '2026-10-05', v_co, jsonb_build_array(jsonb_build_object('description', 'Repairs', 'account_id', exp5, 'rate', 20000, 'hsn_sac', '995411')),
                     jsonb_build_object('tds_apply', true, 'tds_section', '1023'));
  perform fin.post_with_tax(b1);
  if exists (select 1 from fin.tds_deduction where voucher_id = b1 and tds_amount <> 0) or (select reason from fin.tds_deduction where voucher_id = b1) is distinct from 'Y' then raise exception 'TA1 below threshold'; end if;
  b2 := pg_temp.save(o, 'purchase_bill', date '2026-10-20', v_co, jsonb_build_array(jsonb_build_object('description', 'New block', 'account_id', exp5, 'rate', 90000, 'hsn_sac', '995411')),
                     jsonb_build_object('tds_apply', true, 'tds_section', '1023'));
  perform fin.post_with_tax(b2);
  select * into r from fin.tds_deduction where voucher_id = b2;
  if r.section_code <> '1024' or r.tds_amount <> 2200 or r.tax_base <> 110000 or r.rate <> 2 then raise exception 'TA2 % % % %', r.section_code, r.tds_amount, r.tax_base, r.rate; end if;
  if fin.outstanding(b2) <> 87800 then raise exception 'TA3 outstanding %', fin.outstanding(b2); end if;
  if pg_temp.bal(o, '2120') <> -2200 then raise exception 'TA4 TDS payable %', pg_temp.bal(o, '2120'); end if;

  -- B. no PAN: the higher rate and reason C
  b3 := pg_temp.save(o, 'purchase_bill', date '2026-11-03', v_np, jsonb_build_array(jsonb_build_object('description', 'Consultancy', 'account_id', exp5, 'rate', 60000, 'hsn_sac', '998311')),
                     jsonb_build_object('tds_apply', true, 'tds_section', '1027'));
  perform fin.post_with_tax(b3);
  select * into r from fin.tds_deduction where voucher_id = b3;
  if r.tds_amount <> 12000 or r.reason <> 'C' or r.rate <> 20 then raise exception 'TB1 % % %', r.tds_amount, r.reason, r.rate; end if;

  -- C. with PAN: 10% on the amount without GST; GST not claimed (education body), so it ends up as cost, not input credit
  b4 := pg_temp.save(o, 'purchase_bill', date '2026-11-10', v_in, jsonb_build_array(jsonb_build_object('description', 'Lectures', 'account_id', exp5, 'rate', 60000, 'tax_rate', 18, 'hsn_sac', '999293')),
                     jsonb_build_object('tds_apply', true, 'tds_section', '1027'));
  perform fin.post_with_tax(b4);
  select * into r from fin.tds_deduction where voucher_id = b4;
  if r.tds_amount <> 6000 or r.reason is not null or r.tax_base <> 60000 then raise exception 'TC1 % % %', r.tds_amount, r.reason, r.tax_base; end if;
  if fin.outstanding(b4) <> 70800 - 6000 then raise exception 'TC2 outstanding %', fin.outstanding(b4); end if;
  if pg_temp.bal(o, '1140') + pg_temp.bal(o, '1141') + pg_temp.bal(o, '1142') <> 0 then raise exception 'TC3 input credit taken'; end if;
  if pg_temp.bal(o, '5910') <> 10800 then raise exception 'TC4 GST cost %', pg_temp.bal(o, '5910'); end if;
  -- the same person's yearly threshold: Rs 50,000 is not crossed by 50,000 exactly but is by 60,000
  j := fin.tds_preview(o, v_in, '1027', date '2026-12-01', 10000);
  if (j ->> 'tds')::numeric <> 1000 then raise exception 'TC5 preview %', j; end if;

  -- D. reverse charge: legal services from an unregistered advocate; we owe 18% and cannot claim it
  b5 := pg_temp.save(o, 'purchase_bill', date '2026-11-15', v_leg, jsonb_build_array(jsonb_build_object('description', 'Legal opinion', 'account_id', exp5, 'rate', 10000, 'hsn_sac', '998211', 'rcm_rate', 18)),
                     jsonb_build_object('reverse_charge', true));
  perform fin.post_with_tax(b5);
  if fin.outstanding(b5) <> 10000 then raise exception 'TD1 payable to vendor %', fin.outstanding(b5); end if;
  if pg_temp.bal(o, '2110') + pg_temp.bal(o, '2111') <> -1800 then raise exception 'TD2 RCM liability %', pg_temp.bal(o, '2110') + pg_temp.bal(o, '2111'); end if;
  j := fin.gstr3b_json(o, '2026-11');
  if (j -> 'sup_details' -> 'isup_rev' ->> 'txval')::numeric <> 10000 or (j -> 'sup_details' -> 'isup_rev' ->> 'camt')::numeric <> 900 then raise exception 'TD3 3.1(d) %', j -> 'sup_details'; end if;
  if (j -> 'itc_elg' -> 'itc_avl' -> 2 ->> 'camt')::numeric <> 0 then raise exception 'TD4 ineligible RCM claimed'; end if;

  -- E. cancelling a bill takes back its journals and the deduction
  perform fin.cancel_with_tax(b1);
  if (select status from fin.tds_deduction where voucher_id = b1) <> 'cancelled' then raise exception 'TE1'; end if;
  -- the second bill no longer catches up the cancelled first one if it is posted again later: preview shows the base without it
  j := fin._tds_calc(o, v_co, '1024', date '2026-10-20', 90000, b2);
  if (j ->> 'tax_base')::numeric <> 90000 or (j ->> 'tds')::numeric <> 1800 then raise exception 'TE2 %', j; end if;

  -- F. tax on a payment that is not against a bill (an advance)
  j := fin.tds_deduct_payment(o, v_adv, date '2026-11-20', '1027', 80000, 'Advance honorarium');
  if (j ->> 'tds')::numeric <> 8000 then raise exception 'TF1 %', j; end if;

  -- G. challan: needs the deductions, whole rupees, bank account
  begin perform fin.tds_record_challan(o, '123456', '00012', date '2026-12-05', bank, 100.5, 0, 0, 0, array[1]::bigint[]); raise exception 'TG0'; exception when others then if sqlerrm = 'TG0' then raise; end if; end;
  select coalesce(sum(tds_amount), 0) into tot from fin.tds_deduction where org_id = o and status = 'deducted' and tds_amount > 0 and challan_id is null;
  if tot <> 2200 + 12000 + 6000 + 8000 then raise exception 'TG1 total %', tot; end if;
  -- the owner's rule can require a second person for money leaving the bank
  perform fin.approval_policy_set(o, 'payment', true, 1000, 'approver');
  ch := fin.tds_record_challan(o, '0510308', '00012', date '2026-12-05', bank, tot, 0, 0, 0, (select array_agg(id) from fin.tds_deduction where org_id = o and status = 'deducted' and tds_amount > 0 and challan_id is null));
  if (ch ->> 'approval_id') is null or exists (select 1 from fin.tds_challan where org_id = o) then raise exception 'TG2 approval ignored %', ch; end if;
  perform fin.approval_policy_set(o, 'payment', false, null, 'approver');
  delete from fin.approval where org_id = o;
  ch := fin.tds_record_challan(o, '0510308', '00012', date '2026-12-05', bank, tot, 0, 0, 0, (select array_agg(id) from fin.tds_deduction where org_id = o and status = 'deducted' and tds_amount > 0 and challan_id is null));
  if (ch ->> 'challan_id') is null then raise exception 'TG3 %', ch; end if;
  if pg_temp.bal(o, '2120') <> 0 then raise exception 'TG4 TDS payable after deposit %', pg_temp.bal(o, '2120'); end if;
  begin perform fin.cancel_with_tax(b2); raise exception 'TG5 cancelled a bill whose tax is on a challan'; exception when others then if sqlerrm like 'TG5%' then raise; end if; end;

  -- H. Form 140 for Q3 of tax year 2026-27
  j := fin.tds_form140(o, 2026, 3);
  if (j ->> 'ok')::boolean then raise exception 'TH0 should complain about the missing deductor details'; end if;
  update fin.tax_profile set tan = 'BLRF02329F', pan = 'AAATS1234E', deductor_type = 'T', deductor_name = 'Sample Education Trust', d_addr1 = '12 School Road', d_pin = '560001',
         d_email = 'accounts@example.test', d_phone = '9876543210', r_name = 'A Kumar', r_designation = 'Secretary', r_pan = 'ABCPK1234A', r_addr1 = '12 School Road',
         r_pin = '560001', r_email = 'sec@example.test', r_phone = '9876543211' where org_id = o;
  j := fin.tds_form140(o, 2026, 3);
  if not (j ->> 'ok')::boolean then raise exception 'TH1 %', j -> 'errors'; end if;
  f := j ->> 'file';
  if right(f, 2) <> E'\r\n' then raise exception 'TH2 line ends'; end if;
  foreach l in array string_to_array(rtrim(f, E'\r\n'), E'\r\n') loop
    k := length(l) - length(replace(l, '^', ''));
    case split_part(l, '^', 2)
      when 'FH' then n_fh := n_fh + 1; if k <> 17 then raise exception 'TH3 FH has % carets', k; end if;
      when 'BH' then n_bh := n_bh + 1; if k <> 71 then raise exception 'TH3 BH has % carets', k; end if;
      when 'CD' then n_cd := n_cd + 1; if k <> 29 then raise exception 'TH3 CD has % carets', k; end if;
      when 'DD' then n_dd := n_dd + 1; if k <> 44 then raise exception 'TH3 DD has % carets', k; end if;
      else raise exception 'TH3 unknown record %', l;
    end case;
  end loop;
  -- deductees: b2 (2200), b3 (12000), b4 (6000), advance (8000); b1 is cancelled; one challan
  if n_fh <> 1 or n_bh <> 1 or n_cd <> 1 or n_dd <> 4 then raise exception 'TH4 records % % % %', n_fh, n_bh, n_cd, n_dd; end if;
  if position('^0510308^' in f) = 0 or position('^00012^' in f) = 0 or position('^05122026^' in f) = 0 then raise exception 'TH5 challan fields'; end if;
  if position('Q3' in f) = 0 or position('^202728^202627^Q3^' in f) = 0 then raise exception 'TH6 year and quarter'; end if;
  if position('^1024^' in f) = 0 or position('^1027^' in f) = 0 or position('^C^' in f) = 0 then raise exception 'TH7 section codes or reason flag'; end if;
  if position('^20.0000^' in f) = 0 or position('^2.0000^' in f) = 0 then raise exception 'TH8 rate format'; end if;
  if (j -> 'counts' ->> 'tax')::numeric <> 28200 then raise exception 'TH9 tax %', j -> 'counts'; end if;
  -- earlier quarters use the old form
  j := fin.tds_form140(o, 2025, 4);
  if (j ->> 'ok')::boolean then raise exception 'TH10 old period accepted'; end if;
  -- a deduction with no challan is reported, not hidden
  perform fin.tds_deduct_payment(o, v_adv, date '2026-12-10', '1027', 70000, null);
  j := fin.tds_form140(o, 2026, 3);
  if (j ->> 'ok')::boolean or j::text not like '%no challan%' then raise exception 'TH11 %', j; end if;

  -- I. TDS receivable: a customer deducted tax from our invoice
  declare c1 bigint; inv bigint; rid bigint;
  begin
    insert into fin.party (org_id, kind, name, state_code) values (o, 'customer', 'Corporate Trainer', '29') returning id into c1;
    inv := pg_temp.save(o, 'sales_invoice', date '2026-11-02', c1, jsonb_build_array(jsonb_build_object('description', 'Training', 'account_id', (select id from fin.account where org_id = o and code = '4200'),
           'rate', 100000, 'tax_rate', 18, 'hsn_sac', '999293')));
    perform fin.post_with_tax(inv);
    rid := fin.tds_receivable_record(o, c1, inv, 10000, date '2026-11-30', '1027', null, null, null);
    if fin.outstanding(inv) <> 118000 - 10000 then raise exception 'TI1 %', fin.outstanding(inv); end if;
    if pg_temp.bal(o, '1160') <> 10000 then raise exception 'TI2'; end if;
    perform fin.tds_receivable_cancel(rid);
    if fin.outstanding(inv) <> 118000 or pg_temp.bal(o, '1160') <> 0 then raise exception 'TI3 cancel'; end if;
  end;

  -- J. permissions
  perform pg_temp.as_(ux);
  begin perform fin.tds_form140(o, 2026, 3); raise exception 'TJ1 read'; exception when others then if sqlerrm like 'TJ1%' then raise; end if; end;
  begin perform fin.tds_deduct_payment(o, v_adv, date '2026-12-12', '1027', 90000, null); raise exception 'TJ2 write'; exception when others then if sqlerrm like 'TJ2%' then raise; end if; end;
  begin perform fin.post_with_tax(b4); raise exception 'TJ3 post'; exception when others then if sqlerrm like 'TJ3%' then raise; end if; end;
  perform pg_temp.as_(uo);
  -- K. audit trigger on every new table
  for r in select c.relname from pg_class c where c.relnamespace = 'fin'::regnamespace and c.relkind = 'r' and c.relname in ('party_tax', 'tds_challan', 'tds_deduction', 'tds_receivable') loop
    if not exists (select 1 from pg_trigger where tgrelid = ('fin.' || r.relname)::regclass and tgname = 'audit_change') then raise exception 'TK no audit trigger on %', r.relname; end if;
  end loop;
  -- L. reference data from the Protean sheet
  if (select count(*) from fin.tds_section_ref) <> 40 or (select count(*) from fin.tds_flag_ref) < 150 then raise exception 'TL seeds % %', (select count(*) from fin.tds_section_ref), (select count(*) from fin.tds_flag_ref); end if;
end $$;

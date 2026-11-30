-- Eternity Finance, tax package E (0333b): make the tax steps part of posting and cancelling, so no screen can skip them.
-- fin.post_voucher now ends by calling fin._tax_after_post (input credit not claimed, reverse charge, TDS on bills) and
-- fin.cancel_voucher starts by calling fin._tax_before_cancel (takes back those journals and the TDS record). Both patches are
-- made on the LIVE definitions; the migration stops if the anchors are not found. fin.post_with_tax / fin.cancel_with_tax stay as
-- plain aliases. Idempotent.
begin;

create or replace function fin._tax_after_post(p_voucher bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v fin.voucher; vt fin.voucher_tax; ovt fin.voucher_tax; tp fin.tax_profile; s fin.settings; n text; v_itc text; v_exp bigint;
  v_lines jsonb := '[]'::jsonb; a record; v_j1 bigint; v_j2 bigint; v_j3 bigint; v_rt numeric; v_c numeric; v_i numeric; v_dr jsonb; v_cr jsonb;
begin
  select * into v from fin.voucher where id = p_voucher;
  if not found or v.kind not in ('sales_invoice', 'purchase_bill', 'credit_note', 'debit_note') or v.status <> 'posted' then return; end if;
  n := v.number;
  select * into vt from fin.voucher_tax where voucher_id = p_voucher;
  select * into tp from fin.tax_profile where org_id = v.org_id;
  select * into s from fin.settings where org_id = v.org_id;
  perform set_config('fin.tax_internal', '1', true);

  if v.kind in ('purchase_bill', 'debit_note') then
    if v.original_id is not null then select * into ovt from fin.voucher_tax where voucher_id = v.original_id; end if;
    v_itc := coalesce(vt.itc, ovt.itc, case when tp.org_id is not null then tp.itc_default else 'eligible' end);
    v_exp := tp.itc_ineligible_account;
    if v_itc = 'ineligible' and v_exp is null and tp.org_id is not null then raise exception 'Run the tax setup: the account for GST that is not claimed is missing'; end if;
    -- 1. input tax on an ineligible bill is a cost, not a credit
    if v_itc = 'ineligible' and v_exp is not null then
      for a in select g.account_id, sum(g.debit - g.credit) net from fin.gl_entry g
               where g.voucher_id = v.id and g.account_id in (s.input_cgst, s.input_sgst, s.input_igst) group by g.account_id having sum(g.debit - g.credit) <> 0 loop
        v_lines := v_lines || jsonb_build_array(
          jsonb_build_object('account', a.account_id, case when a.net > 0 then 'cr' else 'dr' end, abs(a.net), 'memo', 'GST not claimed'),
          jsonb_build_object('account', v_exp, case when a.net > 0 then 'dr' else 'cr' end, abs(a.net), 'memo', 'GST not claimed'));
      end loop;
      if jsonb_array_length(v_lines) > 0 then v_j1 := fin._tax_journal(v.org_id, v.date, 'GST not claimed as input credit on ' || n, n, v_lines); end if;
    end if;
    -- 2. reverse charge: we owe the tax; claim it as credit when eligible
    if v.kind = 'purchase_bill' and coalesce(vt.reverse_charge, false) then
      select coalesce(sum(round(i.amount * t.rcm_rate / 100, 2)), 0) into v_rt
        from fin.voucher_item i join fin.voucher_item_tax t on t.voucher_id = i.voucher_id and t.line_no = i.line_no where i.voucher_id = v.id and t.rcm_rate > 0;
      if v_rt > 0 then
        if coalesce(v.interstate, false) then
          v_dr := jsonb_build_array(jsonb_build_object('account', case when v_itc = 'eligible' then s.input_igst else v_exp end, 'dr', v_rt, 'memo', 'Reverse charge IGST'));
          v_cr := jsonb_build_array(jsonb_build_object('account', s.output_igst, 'cr', v_rt, 'memo', 'Reverse charge IGST payable'));
        else
          v_c := round(v_rt / 2, 2); v_i := v_rt - v_c;
          v_dr := jsonb_build_array(jsonb_build_object('account', case when v_itc = 'eligible' then s.input_cgst else v_exp end, 'dr', v_c, 'memo', 'Reverse charge CGST'),
                                    jsonb_build_object('account', case when v_itc = 'eligible' then s.input_sgst else v_exp end, 'dr', v_i, 'memo', 'Reverse charge SGST'));
          v_cr := jsonb_build_array(jsonb_build_object('account', s.output_cgst, 'cr', v_c, 'memo', 'Reverse charge CGST payable'),
                                    jsonb_build_object('account', s.output_sgst, 'cr', v_i, 'memo', 'Reverse charge SGST payable'));
        end if;
        if (case when coalesce(v.interstate, false) then s.output_igst else s.output_cgst end) is null
           or (v_itc <> 'eligible' and v_exp is null) then raise exception 'Choose the GST accounts in settings and run the tax setup'; end if;
        v_j2 := fin._tax_journal(v.org_id, v.date, 'Reverse charge GST on ' || n, n, v_dr || v_cr);
      end if;
    end if;
    -- 3. TDS
    if v.kind = 'purchase_bill' and coalesce(vt.tds_apply, false) then v_j3 := fin._tds_deduct(v.id, vt.tds_section); end if;
  end if;

  insert into fin.voucher_tax (org_id, voucher_id, itc, itc_journal_id, rcm_journal_id, tds_journal_id)
  values (v.org_id, v.id, v_itc, v_j1, v_j2, v_j3)
  on conflict (voucher_id) do update set itc = coalesce(fin.voucher_tax.itc, excluded.itc), itc_journal_id = excluded.itc_journal_id,
    rcm_journal_id = excluded.rcm_journal_id, tds_journal_id = excluded.tds_journal_id;
  perform set_config('fin.tax_internal', '', true);
end $$;

create or replace function fin._tax_before_cancel(p_voucher bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v fin.voucher; vt fin.voucher_tax; d record; j bigint;
begin
  select * into v from fin.voucher where id = p_voucher;
  if not found or v.kind not in ('sales_invoice', 'purchase_bill', 'credit_note', 'debit_note') then return; end if;
  select * into vt from fin.voucher_tax where voucher_id = p_voucher;
  for d in select * from fin.tds_deduction where voucher_id = p_voucher and status = 'deducted' loop
    if d.challan_id is not null then raise exception 'Tax deducted on this bill is already on a challan: cancel the challan first'; end if;
  end loop;
  foreach j in array array[vt.tds_journal_id, vt.rcm_journal_id, vt.itc_journal_id] loop
    if j is not null and exists (select 1 from fin.voucher where id = j and status = 'posted') then perform fin.cancel_voucher(j); end if;
  end loop;
  perform set_config('fin.tax_internal', '1', true);
  update fin.tds_deduction set status = 'cancelled' where voucher_id = p_voucher and status = 'deducted';
  perform set_config('fin.tax_internal', '', true);
end $$;


create or replace function fin.post_with_tax(p_voucher bigint) returns text
language sql security definer set search_path = '' as $$ select fin.post_voucher(p_voucher) $$;
create or replace function fin.cancel_with_tax(p_voucher bigint) returns void
language sql security definer set search_path = '' as $$ select fin.cancel_voucher(p_voucher) $$;

-- System-made journals (input credit moves, reverse charge, TDS, challans) are not held for approval: the owner's approval rule
-- applies to the bill or to the challan request itself.
create or replace function fin._tax_journal(p_org uuid, p_date date, p_narration text, p_ref text, p_lines jsonb, p_against jsonb default '[]'::jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; l jsonb; n int := 0; v_res text;
begin
  insert into fin.voucher (org_id, kind, date, narration, reference) values (p_org, 'journal', p_date, left(p_narration, 500), left(p_ref, 80)) returning id into v_id;
  for l in select * from jsonb_array_elements(p_lines) loop
    n := n + 1;
    insert into fin.journal_line (org_id, voucher_id, line_no, account_id, party_id, debit, credit, memo)
    values (p_org, v_id, n, (l ->> 'account')::bigint, nullif(l ->> 'party', '')::bigint,
            coalesce((l ->> 'dr')::numeric, 0), coalesce((l ->> 'cr')::numeric, 0), left(l ->> 'memo', 200));
  end loop;
  for l in select * from jsonb_array_elements(p_against) loop
    insert into fin.allocation (org_id, voucher_id, against_id, amount) values (p_org, v_id, (l ->> 'id')::bigint, (l ->> 'amount')::numeric);
  end loop;
  perform set_config('fin.tax_auto', '1', true);
  v_res := fin.post_voucher(v_id);
  perform set_config('fin.tax_auto', '', true);
  if v_res like 'pending:%' then raise exception 'An automatic tax entry was held for approval; this should not happen'; end if;
  return v_id;
end $$;

do $patch$
declare d text; v_a text := E'  perform set_config(''fin.internal'', '''', true);
  return v_number;'; v_c text := E'  if v.status = ''cancelled'' then raise exception ''Already cancelled''; end if;
';
begin
  d := replace(pg_get_functiondef('fin.post_voucher(bigint)'::regprocedure), E'\r', '');
  if position('fin._tax_after_post' in d) = 0 then
    if position(v_a in d) = 0 then raise exception 'post_voucher changed: the final lines were not found, update the 0333b patch'; end if;
    d := replace(d, v_a, E'  perform set_config(''fin.internal'', '''', true);
  perform fin._tax_after_post(v.id);
  return v_number;');
    execute d;
  end if;
  if position('fin.tax_auto' in d) = 0 then
    if position(E'  if v.kind in (''payment'', ''journal'') then
' in d) = 0 then raise exception 'post_voucher changed: the approval line was not found, update the 0333b patch'; end if;
    d := replace(d, E'  if v.kind in (''payment'', ''journal'') then
', E'  if v.kind in (''payment'', ''journal'') and coalesce(current_setting(''fin.tax_auto'', true), '''') <> ''1'' then
');
    execute d;
  end if;
  d := replace(pg_get_functiondef('fin.cancel_voucher(bigint)'::regprocedure), E'\r', '');
  if position('fin._tax_before_cancel' in d) = 0 then
    if position(v_c in d) = 0 then raise exception 'cancel_voucher changed: the status line was not found, update the 0333b patch'; end if;
    d := replace(d, v_c, v_c || E'  perform fin._tax_before_cancel(v.id);
');
    execute d;
  end if;
end $patch$;

revoke execute on function fin._tax_after_post(bigint), fin._tax_before_cancel(bigint) from public, anon, authenticated;
grant execute on function fin.post_with_tax(bigint), fin.cancel_with_tax(bigint) to authenticated, service_role;
notify pgrst, 'reload schema';
commit;

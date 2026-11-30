-- Eternity Finance, tax package E (0333c): demo data for GST and TDS, built by the nightly demo rebuild (0326 extension point).
-- fin.demo_extend_tax(p_org, p_users) runs as the database owner and acts as the demo logins through fin._demo_as, so the real
-- checks run: it sets up tax, then posts a few invoices and bills (exempt fees, taxable hire, professional fees and contractor bills
-- with TDS, a reverse-charge legal bill) and one TDS challan. Fictional names and numbers only. No effect on any other organisation.
begin;

create or replace function fin.demo_extend_tax(p_org uuid, p_users jsonb) returns void
language plpgsql set search_path = '' as $$
declare
  uh uuid := coalesce((p_users ->> 'head')::uuid, (p_users ->> 'owner')::uuid); ua uuid := coalesce((p_users ->> 'accountant')::uuid, uh);
  v_fee bigint; v_sales bigint; v_prof bigint; v_rep bigint; v_bank bigint; d date := fin.today();
  p_parent bigint; p_client bigint; p_audit bigint; p_build bigint; p_adv bigint; ids bigint[]; v_tax numeric; ch jsonb;
begin
  perform fin._demo_as(uh);
  perform fin.tax_setup(p_org);
  perform fin.tax_profile_save(p_org, 'regular', 'ineligible', 20000000, 15000000);
  perform fin.tds_profile_save(p_org, jsonb_build_object('tan', 'BLRD00001D', 'pan', 'AAATD0001D', 'deductor_type', 'T', 'deductor_name', 'Demo Education Trust',
    'd_addr1', '1 Demo Road', 'd_state', '29', 'd_pin', '560001', 'd_email', 'accounts@fin-demo.example.test', 'd_phone', '9000000001',
    'r_name', 'Demo Finance Head', 'r_designation', 'Finance Head', 'r_pan', 'ABCPD0001D', 'r_addr1', '1 Demo Road', 'r_state', '29', 'r_pin', '560001',
    'r_email', 'head@fin-demo.example.test', 'r_phone', '9000000002'));
  perform fin._demo_as(ua);
  select id into v_fee from fin.account where org_id = p_org and code = '4100';
  select id into v_sales from fin.account where org_id = p_org and code = '4200';
  select id into v_prof from fin.account where org_id = p_org and code = '5260';
  select id into v_rep from fin.account where org_id = p_org and code = '5220';
  select id into v_bank from fin.account where org_id = p_org and code = '1121';
  insert into fin.party (org_id, kind, name, state_code, gstin) values
    (p_org, 'customer', 'Demo parent account (fees)', '29', null), (p_org, 'customer', 'Demo Corporate Training Client', '27', '27AAACD0001D1Z5'),
    (p_org, 'vendor', 'Demo Auditors LLP', '29', '29AAACD0002D1Z5'), (p_org, 'vendor', 'Demo BuildRight Contractors Pvt Ltd', '29', '29AAACD0003D1Z5'),
    (p_org, 'vendor', 'Demo Advocate R Nair', '29', null)
  on conflict (org_id, name) do nothing;
  select id into p_parent from fin.party where org_id = p_org and name = 'Demo parent account (fees)';
  select id into p_client from fin.party where org_id = p_org and name = 'Demo Corporate Training Client';
  select id into p_audit from fin.party where org_id = p_org and name = 'Demo Auditors LLP';
  select id into p_build from fin.party where org_id = p_org and name = 'Demo BuildRight Contractors Pvt Ltd';
  select id into p_adv from fin.party where org_id = p_org and name = 'Demo Advocate R Nair';
  insert into fin.party_tax (org_id, party_id, pan, gst_registration) values
    (p_org, p_audit, 'AABFD0002D', 'registered'), (p_org, p_build, 'AAACD0003D', 'registered')
  on conflict (party_id) do nothing;

  -- fees are exempt supplies; hiring out the hall is taxable
  perform fin.post_voucher(fin.tax_save_document(p_org, jsonb_build_object('kind', 'sales_invoice', 'date', d - 20, 'party_id', p_parent, 'narration', 'Term fee',
    'items', jsonb_build_array(jsonb_build_object('description', 'Tuition fee, term 2', 'account_id', v_fee, 'rate', 120000, 'hsn_sac', '9992', 'category', 'exempt')))));
  perform fin.post_voucher(fin.tax_save_document(p_org, jsonb_build_object('kind', 'sales_invoice', 'date', d - 12, 'party_id', p_client, 'narration', 'Hall hire and training',
    'items', jsonb_build_array(jsonb_build_object('description', 'Auditorium hire for 2 days', 'account_id', v_sales, 'rate', 60000, 'tax_rate', 18, 'hsn_sac', '997212'),
                               jsonb_build_object('description', 'Corporate training programme', 'account_id', v_sales, 'rate', 40000, 'tax_rate', 18, 'hsn_sac', '999293')))));
  -- bills: professional fees with TDS, contractor with TDS, legal services on reverse charge
  perform fin.post_voucher(fin.tax_save_document(p_org, jsonb_build_object('kind', 'purchase_bill', 'date', d - 18, 'party_id', p_audit, 'reference', 'AUD/114', 'tds_apply', true, 'tds_section', '1027',
    'items', jsonb_build_array(jsonb_build_object('description', 'Statutory audit fee', 'account_id', v_prof, 'rate', 75000, 'tax_rate', 18, 'hsn_sac', '998221')))));
  perform fin.post_voucher(fin.tax_save_document(p_org, jsonb_build_object('kind', 'purchase_bill', 'date', d - 9, 'party_id', p_build, 'reference', 'BR/2209', 'tds_apply', true, 'tds_section', '1024',
    'items', jsonb_build_array(jsonb_build_object('description', 'Classroom repairs', 'account_id', v_rep, 'rate', 85000, 'tax_rate', 18, 'hsn_sac', '995411')))));
  perform fin.post_voucher(fin.tax_save_document(p_org, jsonb_build_object('kind', 'purchase_bill', 'date', d - 5, 'party_id', p_adv, 'reference', 'RN/31', 'reverse_charge', true,
    'items', jsonb_build_array(jsonb_build_object('description', 'Legal opinion', 'account_id', v_prof, 'rate', 12000, 'hsn_sac', '998211', 'rcm_rate', 18)))));
  -- one challan for the tax deducted so far
  select array_agg(id), coalesce(sum(tds_amount), 0) into ids, v_tax from fin.tds_deduction where org_id = p_org and status = 'deducted' and tds_amount > 0 and challan_id is null;
  if v_tax > 0 then ch := fin.tds_record_challan(p_org, '0510308', '00031', d - 1, v_bank, v_tax, 0, 0, 0, ids); end if;
  perform fin._demo_as(null);
exception when others then
  perform fin._demo_as(null);
  raise;
end $$;

revoke execute on function fin.demo_extend_tax(uuid, jsonb) from public, anon, authenticated;
grant execute on function fin.demo_extend_tax(uuid, jsonb) to service_role;
notify pgrst, 'reload schema';
commit;

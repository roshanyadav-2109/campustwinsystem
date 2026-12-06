-- 0829 Finance permissions worked out once per query, not once per row. Every Finance permission rule called a helper with the
-- row's organisation (fin.role(org_id), fin.can_write(org_id), fin.has_role(org_id, ...), fin._fee_read(org_id), ...): about
-- 1.5 ms a row, so 9,008 audit rows took 14 s to count and the cloud timed out (8 s) listing a finance person's voucher lines.
-- Now each rule asks once which organisations pass that same helper (fin._orgs) and compares the row's organisation with that
-- list. The helpers are unchanged and still decide; fin._orgs only evaluates them for the organisations where they can be true:
-- the person's memberships, finance role grants and finance team places (their only sources), or every organisation for the
-- platform owner and for the system (no signed-in person). Rules are rewritten mechanically from their live text
-- (120 of 127 Finance rules; the rest call no such helper). scripts/test-0829.sql proves, for every sign-in tied to an
-- organisation and every organisation, that each helper and its list agree (so each rule admits the same rows), and that no
-- Finance rule still checks row by row. Before it went live, all 127 rules were read back from the sandbox and, with every
-- list turned back into its helper call, were identical to the originals (names, commands, roles and text). Measured on the
-- sandbox for one finance person: audit rows 9.6 s -> 47 ms, voucher lines 1.5 s -> 12 ms, vouchers 0.8 s -> 20 ms.
begin;

create or replace function fin._orgs(p_check text)
 returns uuid[]
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare v_uid uuid := auth.uid(); v uuid[];
begin
  if p_check not in ('_bank_manage', '_bank_secret_admin', '_bank_view', '_fee_all', '_fee_approve', '_fee_read', '_fee_setup', '_link_view', '_tax_read', 'can_write', 'has_role:accountant', 'has_role:approver', 'has_role:auditor', 'has_role:cashier', 'has_role:finance_head', 'has_role:owner', 'has_role:viewer', 'role', 'role=admin') then
    raise exception 'fin._orgs: unknown check %', p_check;
  end if;
  with cand as (
    select o.id from core.organisation o where v_uid is null or fin.is_platform_owner()
    union select m.org_id from core.membership m where m.user_id = v_uid
    union select g.org_id from fin.role_grant g where g.user_id = v_uid
    union select t.org_id from fin.team t where t.user_id = v_uid)
  select coalesce(array_agg(c.id order by c.id), '{}') into v from cand c
  where c.id is not null and coalesce(case p_check
    when '_bank_manage' then fin._bank_manage(c.id)
    when '_bank_secret_admin' then fin._bank_secret_admin(c.id)
    when '_bank_view' then fin._bank_view(c.id)
    when '_fee_all' then fin._fee_all(c.id)
    when '_fee_approve' then fin._fee_approve(c.id)
    when '_fee_read' then fin._fee_read(c.id)
    when '_fee_setup' then fin._fee_setup(c.id)
    when '_link_view' then fin._link_view(c.id)
    when '_tax_read' then fin._tax_read(c.id)
    when 'can_write' then fin.can_write(c.id)
    when 'has_role:accountant' then fin.has_role(c.id, 'accountant')
    when 'has_role:approver' then fin.has_role(c.id, 'approver')
    when 'has_role:auditor' then fin.has_role(c.id, 'auditor')
    when 'has_role:cashier' then fin.has_role(c.id, 'cashier')
    when 'has_role:finance_head' then fin.has_role(c.id, 'finance_head')
    when 'has_role:owner' then fin.has_role(c.id, 'owner')
    when 'has_role:viewer' then fin.has_role(c.id, 'viewer')
    when 'role' then fin.role(c.id) is not null
    when 'role=admin' then fin.role(c.id) = 'admin'
  end, false);
  return v;
end $function$;

revoke all on function fin._orgs(text) from public;
grant execute on function fin._orgs(text) to anon, authenticated, service_role;

alter policy "account_read" on fin."account"
  using ((org_id = ANY ((SELECT fin._orgs('role'::text))::uuid[])));

alter policy "account_write" on fin."account"
  using ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])))
  with check ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])));

alter policy "allocation_read" on fin."allocation"
  using ((org_id = ANY ((SELECT fin._orgs('role'::text))::uuid[])));

alter policy "allocation_write" on fin."allocation"
  using ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])))
  with check ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])));

alter policy "api_key_read" on fin."api_key"
  using (((org_id = ANY ((SELECT fin._orgs('has_role:owner'::text))::uuid[])) OR (org_id = ANY ((SELECT fin._orgs('has_role:finance_head'::text))::uuid[]))));

alter policy "api_key_use_read" on fin."api_key_use"
  using (((org_id = ANY ((SELECT fin._orgs('has_role:owner'::text))::uuid[])) OR (org_id = ANY ((SELECT fin._orgs('has_role:finance_head'::text))::uuid[]))));

alter policy "approval_read" on fin."approval"
  using (((maker_id = auth.uid()) OR (org_id = ANY ((SELECT fin._orgs('has_role:approver'::text))::uuid[])) OR (org_id = ANY ((SELECT fin._orgs('has_role:auditor'::text))::uuid[]))));

alter policy "policy_read" on fin."approval_policy"
  using ((org_id = ANY ((SELECT fin._orgs('has_role:viewer'::text))::uuid[])));

alter policy "asset_read" on fin."asset"
  using ((org_id = ANY ((SELECT fin._orgs('role'::text))::uuid[])));

alter policy "asset_write" on fin."asset"
  using ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])))
  with check ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])));

alter policy "asset_class_read" on fin."asset_class"
  using ((org_id = ANY ((SELECT fin._orgs('role'::text))::uuid[])));

alter policy "asset_class_write" on fin."asset_class"
  using ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])))
  with check ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])));

alter policy "asset_dep_read" on fin."asset_dep"
  using ((org_id = ANY ((SELECT fin._orgs('role'::text))::uuid[])));

alter policy "asset_disposal_read" on fin."asset_disposal"
  using ((org_id = ANY ((SELECT fin._orgs('role'::text))::uuid[])));

alter policy "asset_run_read" on fin."asset_run"
  using ((org_id = ANY ((SELECT fin._orgs('role'::text))::uuid[])));

alter policy "audit_read" on fin."audit_event"
  using (((org_id = ANY ((SELECT fin._orgs('has_role:owner'::text))::uuid[])) OR (org_id = ANY ((SELECT fin._orgs('has_role:finance_head'::text))::uuid[])) OR (org_id = ANY ((SELECT fin._orgs('has_role:auditor'::text))::uuid[]))));

alter policy "bank_account_read" on fin."bank_account"
  using ((org_id = ANY ((SELECT fin._orgs('_bank_view'::text))::uuid[])));

alter policy "bank_account_write" on fin."bank_account"
  using ((org_id = ANY ((SELECT fin._orgs('_bank_manage'::text))::uuid[])))
  with check ((org_id = ANY ((SELECT fin._orgs('_bank_manage'::text))::uuid[])));

alter policy "bank_import_read" on fin."bank_import"
  using ((org_id = ANY ((SELECT fin._orgs('_bank_view'::text))::uuid[])));

alter policy "bank_match_read" on fin."bank_match"
  using ((org_id = ANY ((SELECT fin._orgs('_bank_view'::text))::uuid[])));

alter policy "bank_rule_read" on fin."bank_rule"
  using ((org_id = ANY ((SELECT fin._orgs('_bank_view'::text))::uuid[])));

alter policy "bank_rule_write" on fin."bank_rule"
  using ((org_id = ANY ((SELECT fin._orgs('_bank_manage'::text))::uuid[])))
  with check ((org_id = ANY ((SELECT fin._orgs('_bank_manage'::text))::uuid[])));

alter policy "bank_statement_line_read" on fin."bank_statement_line"
  using ((org_id = ANY ((SELECT fin._orgs('_bank_view'::text))::uuid[])));

alter policy "billing_event_read" on fin."billing_event"
  using (((org_id = ANY ((SELECT fin._orgs('has_role:owner'::text))::uuid[])) OR (org_id = ANY ((SELECT fin._orgs('has_role:finance_head'::text))::uuid[]))));

alter policy "budget_read" on fin."budget"
  using ((org_id = ANY ((SELECT fin._orgs('role'::text))::uuid[])));

alter policy "budget_write" on fin."budget"
  using ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])))
  with check ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])));

alter policy "budget_line_read" on fin."budget_line"
  using ((org_id = ANY ((SELECT fin._orgs('role'::text))::uuid[])));

alter policy "budget_line_write" on fin."budget_line"
  using ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])))
  with check ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])));

alter policy "chart_push_read" on fin."chart_push"
  using ((org_id = ANY ((SELECT fin._orgs('has_role:finance_head'::text))::uuid[])));

alter policy "cheque_print_read" on fin."cheque_print"
  using ((org_id = ANY ((SELECT fin._orgs('has_role:viewer'::text))::uuid[])));

alter policy "concession_rule_read" on fin."concession_rule"
  using ((org_id = ANY ((SELECT fin._orgs('_fee_read'::text))::uuid[])));

alter policy "concession_rule_write" on fin."concession_rule"
  using ((org_id = ANY ((SELECT fin._orgs('has_role:finance_head'::text))::uuid[])))
  with check ((org_id = ANY ((SELECT fin._orgs('has_role:finance_head'::text))::uuid[])));

alter policy "cost_category_read" on fin."cost_category"
  using ((org_id = ANY ((SELECT fin._orgs('has_role:viewer'::text))::uuid[])));

alter policy "cost_category_write" on fin."cost_category"
  using ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])))
  with check ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])));

alter policy "cost_centre_read" on fin."cost_centre"
  using ((org_id = ANY ((SELECT fin._orgs('role'::text))::uuid[])));

alter policy "cost_centre_write" on fin."cost_centre"
  using ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])))
  with check ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])));

alter policy "entity_group_read" on fin."entity_group"
  using (((org_id = ANY ((SELECT fin._orgs('has_role:finance_head'::text))::uuid[])) OR (fin._group_access(id) IS NOT NULL)));

alter policy "entity_group_member_read" on fin."entity_group_member"
  using (((org_id = ANY ((SELECT fin._orgs('has_role:finance_head'::text))::uuid[])) OR (member_org_id = ANY ((SELECT fin._orgs('has_role:finance_head'::text))::uuid[])) OR (fin._group_access(group_id) IS NOT NULL)));

alter policy "fee_adjustment_read" on fin."fee_adjustment"
  using (((org_id = ANY ((SELECT fin._orgs('_fee_all'::text))::uuid[])) OR (org_id = ANY ((SELECT fin._orgs('_fee_approve'::text))::uuid[])) OR COALESCE((maker_id = auth.uid()), false)));

alter policy "fee_batch_read" on fin."fee_batch"
  using ((org_id = ANY ((SELECT fin._orgs('_fee_read'::text))::uuid[])));

alter policy "fee_cheque_read" on fin."fee_cheque"
  using (((org_id = ANY ((SELECT fin._orgs('_fee_all'::text))::uuid[])) OR (EXISTS ( SELECT 1
   FROM fin.fee_receipt r
  WHERE ((r.id = fee_cheque.receipt_id) AND (r.org_id = ANY ((SELECT fin._orgs('has_role:cashier'::text))::uuid[])) AND COALESCE((r.cashier_id = auth.uid()), false))))));

alter policy "fee_day_close_read" on fin."fee_day_close"
  using (((org_id = ANY ((SELECT fin._orgs('_fee_all'::text))::uuid[])) OR (org_id = ANY ((SELECT fin._orgs('_fee_approve'::text))::uuid[])) OR COALESCE((cashier_id = auth.uid()), false)));

alter policy "fee_demand_read" on fin."fee_demand"
  using ((org_id = ANY ((SELECT fin._orgs('_fee_read'::text))::uuid[])));

alter policy "fee_demand_line_read" on fin."fee_demand_line"
  using ((org_id = ANY ((SELECT fin._orgs('_fee_read'::text))::uuid[])));

alter policy "fee_head_read" on fin."fee_head"
  using ((org_id = ANY ((SELECT fin._orgs('_fee_read'::text))::uuid[])));

alter policy "fee_head_write" on fin."fee_head"
  using ((org_id = ANY ((SELECT fin._orgs('_fee_setup'::text))::uuid[])))
  with check ((org_id = ANY ((SELECT fin._orgs('_fee_setup'::text))::uuid[])));

alter policy "fee_instalment_read" on fin."fee_instalment"
  using ((org_id = ANY ((SELECT fin._orgs('_fee_read'::text))::uuid[])));

alter policy "fee_instalment_write" on fin."fee_instalment"
  using ((org_id = ANY ((SELECT fin._orgs('_fee_setup'::text))::uuid[])))
  with check ((org_id = ANY ((SELECT fin._orgs('_fee_setup'::text))::uuid[])));

alter policy "fee_receipt_read" on fin."fee_receipt"
  using (((org_id = ANY ((SELECT fin._orgs('_fee_all'::text))::uuid[])) OR ((org_id = ANY ((SELECT fin._orgs('has_role:cashier'::text))::uuid[])) AND COALESCE((cashier_id = auth.uid()), false))));

alter policy "fee_alloc_read" on fin."fee_receipt_alloc"
  using (((org_id = ANY ((SELECT fin._orgs('_fee_all'::text))::uuid[])) OR (EXISTS ( SELECT 1
   FROM fin.fee_receipt r
  WHERE ((r.id = fee_receipt_alloc.receipt_id) AND (r.org_id = ANY ((SELECT fin._orgs('has_role:cashier'::text))::uuid[])) AND COALESCE((r.cashier_id = auth.uid()), false))))));

alter policy "fee_reminder_read" on fin."fee_reminder"
  using (((org_id = ANY ((SELECT fin._orgs('_fee_all'::text))::uuid[])) OR (org_id = ANY ((SELECT fin._orgs('_fee_approve'::text))::uuid[]))));

alter policy "fee_settings_read" on fin."fee_settings"
  using ((org_id = ANY ((SELECT fin._orgs('_fee_read'::text))::uuid[])));

alter policy "fee_settings_write" on fin."fee_settings"
  using ((org_id = ANY ((SELECT fin._orgs('_fee_setup'::text))::uuid[])))
  with check ((org_id = ANY ((SELECT fin._orgs('_fee_setup'::text))::uuid[])));

alter policy "fee_structure_read" on fin."fee_structure"
  using ((org_id = ANY ((SELECT fin._orgs('_fee_read'::text))::uuid[])));

alter policy "fee_structure_write" on fin."fee_structure"
  using ((org_id = ANY ((SELECT fin._orgs('_fee_setup'::text))::uuid[])))
  with check ((org_id = ANY ((SELECT fin._orgs('_fee_setup'::text))::uuid[])));

alter policy "fee_structure_line_read" on fin."fee_structure_line"
  using ((org_id = ANY ((SELECT fin._orgs('_fee_read'::text))::uuid[])));

alter policy "fee_structure_line_write" on fin."fee_structure_line"
  using ((org_id = ANY ((SELECT fin._orgs('_fee_setup'::text))::uuid[])))
  with check ((org_id = ANY ((SELECT fin._orgs('_fee_setup'::text))::uuid[])));

alter policy "fee_sync_error_read" on fin."fee_sync_error"
  using (((org_id = ANY ((SELECT fin._orgs('has_role:finance_head'::text))::uuid[])) OR (org_id = ANY ((SELECT fin._orgs('has_role:owner'::text))::uuid[])) OR (org_id = ANY ((SELECT fin._orgs('has_role:auditor'::text))::uuid[]))));

alter policy "fee_transfer_read" on fin."fee_transfer"
  using (((org_id = ANY ((SELECT fin._orgs('_fee_all'::text))::uuid[])) OR (org_id = ANY ((SELECT fin._orgs('_fee_approve'::text))::uuid[]))));

alter policy "fine_rule_read" on fin."fine_rule"
  using ((org_id = ANY ((SELECT fin._orgs('_fee_read'::text))::uuid[])));

alter policy "fine_rule_write" on fin."fine_rule"
  using ((org_id = ANY ((SELECT fin._orgs('_fee_setup'::text))::uuid[])))
  with check ((org_id = ANY ((SELECT fin._orgs('_fee_setup'::text))::uuid[])));

alter policy "fund_read" on fin."fund"
  using ((org_id = ANY ((SELECT fin._orgs('role'::text))::uuid[])));

alter policy "fund_write" on fin."fund"
  using ((org_id = ANY ((SELECT fin._orgs('role=admin'::text))::uuid[])))
  with check ((org_id = ANY ((SELECT fin._orgs('role=admin'::text))::uuid[])));

alter policy "fx_rate_read" on fin."fx_rate"
  using ((org_id = ANY ((SELECT fin._orgs('has_role:viewer'::text))::uuid[])));

alter policy "fx_rate_write" on fin."fx_rate"
  using ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])))
  with check ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])));

alter policy "gateway_event_read" on fin."gateway_event"
  using ((org_id = ANY ((SELECT fin._orgs('_bank_secret_admin'::text))::uuid[])));

alter policy "gl_entry_read" on fin."gl_entry"
  using ((org_id = ANY ((SELECT fin._orgs('role'::text))::uuid[])));

alter policy "group_role_read" on fin."group_role"
  using (((user_id = auth.uid()) OR (org_id = ANY ((SELECT fin._orgs('has_role:finance_head'::text))::uuid[]))));

alter policy "gst_adjustment_read" on fin."gst_adjustment"
  using ((org_id = ANY ((SELECT fin._orgs('_tax_read'::text))::uuid[])));

alter policy "gst_adjustment_write" on fin."gst_adjustment"
  using ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])))
  with check ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])));

alter policy "gstr2b_import_read" on fin."gstr2b_import"
  using ((org_id = ANY ((SELECT fin._orgs('has_role:viewer'::text))::uuid[])));

alter policy "gstr2b_row_read" on fin."gstr2b_row"
  using ((org_id = ANY ((SELECT fin._orgs('has_role:viewer'::text))::uuid[])));

alter policy "ic_account_read" on fin."ic_account"
  using ((org_id = ANY ((SELECT fin._orgs('role'::text))::uuid[])));

alter policy "import_batch_read" on fin."import_batch"
  using ((org_id = ANY ((SELECT fin._orgs('has_role:accountant'::text))::uuid[])));

alter policy "import_row_read" on fin."import_row"
  using ((org_id = ANY ((SELECT fin._orgs('has_role:accountant'::text))::uuid[])));

alter policy "import_vline_read" on fin."import_vline"
  using ((org_id = ANY ((SELECT fin._orgs('has_role:accountant'::text))::uuid[])));

alter policy "interest_charge_read" on fin."interest_charge"
  using ((org_id = ANY ((SELECT fin._orgs('has_role:viewer'::text))::uuid[])));

alter policy "invoice_read" on fin."invoice"
  using (((org_id = ANY ((SELECT fin._orgs('has_role:owner'::text))::uuid[])) OR (org_id = ANY ((SELECT fin._orgs('has_role:finance_head'::text))::uuid[]))));

alter policy "journal_line_read" on fin."journal_line"
  using ((org_id = ANY ((SELECT fin._orgs('role'::text))::uuid[])));

alter policy "journal_line_write" on fin."journal_line"
  using ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])))
  with check ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])));

alter policy "link_map_read" on fin."link_map"
  using ((org_id = ANY ((SELECT fin._orgs('has_role:viewer'::text))::uuid[])));

alter policy "opening_balance_read" on fin."opening_balance"
  using ((org_id = ANY ((SELECT fin._orgs('role'::text))::uuid[])));

alter policy "opening_balance_write" on fin."opening_balance"
  using ((org_id = ANY ((SELECT fin._orgs('role=admin'::text))::uuid[])))
  with check ((org_id = ANY ((SELECT fin._orgs('role=admin'::text))::uuid[])));

alter policy "party_read" on fin."party"
  using ((org_id = ANY ((SELECT fin._orgs('role'::text))::uuid[])));

alter policy "party_write" on fin."party"
  using ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])))
  with check ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])));

alter policy "party_bank_read" on fin."party_bank"
  using ((org_id = ANY ((SELECT fin._orgs('_bank_manage'::text))::uuid[])));

alter policy "party_tax_read" on fin."party_tax"
  using ((org_id = ANY ((SELECT fin._orgs('_tax_read'::text))::uuid[])));

alter policy "party_tax_write" on fin."party_tax"
  using ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])))
  with check ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])));

alter policy "pay_batch_read" on fin."pay_batch"
  using ((org_id = ANY ((SELECT fin._orgs('_bank_view'::text))::uuid[])));

alter policy "pay_item_read" on fin."pay_item"
  using ((org_id = ANY ((SELECT fin._orgs('_bank_view'::text))::uuid[])));

alter policy "pay_link_read" on fin."pay_link"
  using ((org_id = ANY ((SELECT fin._orgs('_link_view'::text))::uuid[])));

alter policy "payer_read" on fin."payer"
  using ((org_id = ANY ((SELECT fin._orgs('_fee_read'::text))::uuid[])));

alter policy "payer_write" on fin."payer"
  using ((org_id = ANY ((SELECT fin._orgs('_fee_setup'::text))::uuid[])))
  with check ((org_id = ANY ((SELECT fin._orgs('_fee_setup'::text))::uuid[])));

alter policy "payer_concession_read" on fin."payer_concession"
  using ((org_id = ANY ((SELECT fin._orgs('_fee_read'::text))::uuid[])));

alter policy "pdc_read" on fin."pdc"
  using ((org_id = ANY ((SELECT fin._orgs('has_role:viewer'::text))::uuid[])));

alter policy "period_read" on fin."period"
  using ((org_id = ANY ((SELECT fin._orgs('role'::text))::uuid[])));

alter policy "recurring_read" on fin."recurring"
  using ((org_id = ANY ((SELECT fin._orgs('has_role:viewer'::text))::uuid[])));

alter policy "recurring_error_read" on fin."recurring_error"
  using (((org_id = ANY ((SELECT fin._orgs('has_role:accountant'::text))::uuid[])) OR (org_id = ANY ((SELECT fin._orgs('has_role:auditor'::text))::uuid[]))));

alter policy "role_grant_read" on fin."role_grant"
  using (((user_id = auth.uid()) OR (org_id = ANY ((SELECT fin._orgs('has_role:finance_head'::text))::uuid[])) OR (org_id = ANY ((SELECT fin._orgs('has_role:owner'::text))::uuid[]))));

alter policy "settings_read" on fin."settings"
  using ((org_id = ANY ((SELECT fin._orgs('role'::text))::uuid[])));

alter policy "settings_write" on fin."settings"
  using (((org_id = ANY ((SELECT fin._orgs('has_role:owner'::text))::uuid[])) OR (org_id = ANY ((SELECT fin._orgs('has_role:finance_head'::text))::uuid[]))))
  with check (((org_id = ANY ((SELECT fin._orgs('has_role:owner'::text))::uuid[])) OR (org_id = ANY ((SELECT fin._orgs('has_role:finance_head'::text))::uuid[]))));

alter policy "support_grant_read" on fin."support_grant"
  using (((org_id = ANY ((SELECT fin._orgs('has_role:owner'::text))::uuid[])) OR (org_id = ANY ((SELECT fin._orgs('has_role:finance_head'::text))::uuid[])) OR (org_id = ANY ((SELECT fin._orgs('has_role:auditor'::text))::uuid[]))));

alter policy "tax_item_read" on fin."tax_item"
  using ((org_id = ANY ((SELECT fin._orgs('_tax_read'::text))::uuid[])));

alter policy "tax_item_write" on fin."tax_item"
  using ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])))
  with check ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])));

alter policy "tax_profile_read" on fin."tax_profile"
  using ((org_id = ANY ((SELECT fin._orgs('_tax_read'::text))::uuid[])));

alter policy "tds_challan_read" on fin."tds_challan"
  using ((org_id = ANY ((SELECT fin._orgs('_tax_read'::text))::uuid[])));

alter policy "tds_deduction_read" on fin."tds_deduction"
  using ((org_id = ANY ((SELECT fin._orgs('_tax_read'::text))::uuid[])));

alter policy "tds_receivable_read" on fin."tds_receivable"
  using ((org_id = ANY ((SELECT fin._orgs('_tax_read'::text))::uuid[])));

alter policy "team_read" on fin."team"
  using ((org_id = ANY ((SELECT fin._orgs('role=admin'::text))::uuid[])));

alter policy "voucher_read" on fin."voucher"
  using ((org_id = ANY ((SELECT fin._orgs('role'::text))::uuid[])));

alter policy "voucher_write" on fin."voucher"
  using ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])))
  with check ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])));

alter policy "voucher_item_read" on fin."voucher_item"
  using ((org_id = ANY ((SELECT fin._orgs('role'::text))::uuid[])));

alter policy "voucher_item_write" on fin."voucher_item"
  using ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])))
  with check ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])));

alter policy "voucher_item_tax_read" on fin."voucher_item_tax"
  using ((org_id = ANY ((SELECT fin._orgs('_tax_read'::text))::uuid[])));

alter policy "voucher_item_tax_write" on fin."voucher_item_tax"
  using ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])))
  with check ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])));

alter policy "voucher_tax_read" on fin."voucher_tax"
  using ((org_id = ANY ((SELECT fin._orgs('_tax_read'::text))::uuid[])));

alter policy "voucher_tax_write" on fin."voucher_tax"
  using ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])))
  with check ((org_id = ANY ((SELECT fin._orgs('can_write'::text))::uuid[])));

alter policy "webhook_delivery_read" on fin."webhook_delivery"
  using (((org_id = ANY ((SELECT fin._orgs('has_role:owner'::text))::uuid[])) OR (org_id = ANY ((SELECT fin._orgs('has_role:finance_head'::text))::uuid[]))));

alter policy "webhook_endpoint_read" on fin."webhook_endpoint"
  using (((org_id = ANY ((SELECT fin._orgs('has_role:owner'::text))::uuid[])) OR (org_id = ANY ((SELECT fin._orgs('has_role:finance_head'::text))::uuid[]))));

alter policy "year_close_read" on fin."year_close"
  using ((org_id = ANY ((SELECT fin._orgs('role'::text))::uuid[])));

commit;

-- 0643 Finance: cancelling a posted voucher dated in an earlier month needs an approver by default (current-month
-- corrections stay quick); year close also lists failed linked postings, CampusTwin fees not yet in the books and a
-- missing depreciation run to 31 March; money above a payment link's amount is kept (it becomes an advance on the
-- receipt) instead of being dropped. Conditions check 03-fees-money.md, section 15 and 7. Built from LIVE definitions.

CREATE OR REPLACE FUNCTION fin._approval_rule(p_org uuid, p_kind text, p_amount numeric)
 RETURNS TABLE(needed boolean, checker_role text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case when p.org_id is not null then p.required and (p.threshold is null or coalesce(p_amount, 0) > p.threshold)
              else case p_kind when 'payment' then coalesce(p_amount, 0) > 50000
                               when 'journal' then false when 'master_edit' then false when 'voucher_cancel' then true
                               else true end end,
         coalesce(p.checker_role, case when p_kind in ('period_unlock', 'year_close', 'opening_balance') then 'finance_head' else 'approver' end)
  from (select 1) x left join fin.approval_policy p on p.org_id = p_org and p.kind = p_kind
$function$;

CREATE OR REPLACE FUNCTION fin.cancel_voucher(p_voucher bigint)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v fin.voucher; v_ctx text; v_appr bigint;
begin
  select * into v from fin.voucher where id = p_voucher for update;
  if not found then raise exception 'Voucher not found'; end if;
  if not fin.can_write(v.org_id) then raise exception 'You cannot cancel in these books'; end if;
  if v.status = 'draft' then raise exception 'Delete a draft instead of cancelling it'; end if;
  if v.status = 'cancelled' then raise exception 'Already cancelled'; end if;
  -- M2: when the owner switched "cancelling a posted voucher" on, a person's own cancel waits for a second person. Cancels made by
  -- other database functions (a fee receipt, a challan, a depreciation run ...) have their own rules and are never held here.
  get diagnostics v_ctx = pg_context;
  if coalesce(current_setting('fin.cancel_ok', true), '') <> '1' and v.date < date_trunc('month', fin.today())::date
     and (select count(*) from regexp_matches(v_ctx, 'PL/pgSQL function (?!inline_code_block)', 'g')) <= 1 then
    v_appr := fin.approval_request(v.org_id, 'voucher_cancel', 'cancel:' || v.id, v.total,
                                   'Cancel ' || coalesce(v.number, '#' || v.id) || ' (' || v.kind || ')', jsonb_build_object('voucher', v.id));
    if v_appr is not null then return 'pending:' || v_appr; end if;
  end if;
  perform fin._tax_before_cancel(v.id);
  if v.kind = 'closing' then raise exception 'Reopen the year to undo a year close'; end if;
  if v.kind = 'opening' and fin.role(v.org_id) is distinct from 'admin' then raise exception 'Only finance admins can cancel opening balances'; end if;
  perform fin._period_check(v.org_id, v.date);
  if exists (select 1 from fin.allocation a join fin.voucher p on p.id = a.voucher_id where a.against_id = v.id and p.status = 'posted') then
    raise exception 'Payments or notes are matched against this; cancel those first';
  end if;
  perform set_config('fin.internal', '1', true);
  insert into fin.gl_entry (org_id, voucher_id, date, account_id, party_id, debit, credit, is_reversal, narration, cost_centre_id, fund_id, is_closing)
  select org_id, voucher_id, date, account_id, party_id, credit, debit, true, 'Cancelled', cost_centre_id, fund_id, is_closing
  from fin.gl_entry where voucher_id = v.id and not is_reversal;
  update fin.voucher set status = 'cancelled', cancelled_by = auth.uid(), cancelled_at = now() where id = v.id;
  perform set_config('fin.internal', '', true);
  return null;
end $function$;

CREATE OR REPLACE FUNCTION fin.year_close_blockers(p_org uuid, p_fy text)
 RETURNS TABLE(blocker text, detail text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select 'unposted vouchers', count(*)::text || ' draft voucher(s) dated in ' || p_fy
  from fin.voucher where org_id = p_org and status = 'draft'
    and date between fin.fy_start(p_fy) and ((fin.fy_start(p_fy) + interval '1 year')::date - 1)
    and fin.role(p_org) is not null
  having count(*) > 0
  union all
  select 'unreconciled bank lines', count(*)::text || ' bank statement line(s) dated in ' || p_fy || ' are not matched or set aside'
  from fin.bank_statement_line where org_id = p_org and status = 'open'
    and txn_date between fin.fy_start(p_fy) and ((fin.fy_start(p_fy) + interval '1 year')::date - 1)
    and fin.role(p_org) is not null
  having count(*) > 0
  union all
  select 'linked postings not done', count(*)::text || ' posting(s) from other Eternity products made in ' || p_fy || ' failed or are still retrying (see Linked postings)'
  from core.link_event e
  where e.account_id = (select o.account_id from core.organisation o where o.id = p_org)
    and (e.status = 'dead' or (e.status = 'pending' and e.created_at < now() - interval '1 day'))
    and e.kind ~ '^(fee|payroll|purchase|asset|hr\.challan|library\.fine|workorder)\.'
    and e.created_at >= fin.fy_start(p_fy) and e.created_at < (fin.fy_start(p_fy) + interval '1 year 1 month')
    and fin.role(p_org) is not null
  having count(*) > 0
  union all
  select 'fees not in the books', count(*)::text || ' CampusTwin fee payment(s) dated in ' || p_fy || ' are not posted to these books yet'
  from fees.fee_payment p join public.school s on s.id = p.school_id
  where s.org_id = p_org and p.fin_voucher_id is null and not coalesce(p.is_test, false)
    and p.paid_on between fin.fy_start(p_fy) and ((fin.fy_start(p_fy) + interval '1 year')::date - 1)
    and not exists (select 1 from core.link_fin_voucher l where l.link_key = 'campustwin_finance_fees' and l.source_kind = 'fee_payment' and l.source_id = p.id::text)
    and fin.role(p_org) is not null
  having count(*) > 0
  union all
  select 'depreciation not run', 'Depreciation is not posted up to ' || to_char((fin.fy_start(p_fy) + interval '1 year')::date - 1, 'DD Mon YYYY')
  where exists (select 1 from fin.asset a where a.org_id = p_org and a.status = 'active' and a.in_use_from <= (fin.fy_start(p_fy) + interval '1 year')::date - 1)
    and not exists (select 1 from fin.asset_run r where r.org_id = p_org and r.status = 'posted' and r.as_of >= (fin.fy_start(p_fy) + interval '1 year')::date - 1)
    and fin.role(p_org) is not null
$function$;

CREATE OR REPLACE FUNCTION fin._pay_link_apply(p_link fin.pay_link, p_status text, p_paid_paise bigint, p_payment_id text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_paid numeric := coalesce(p_paid_paise, 0) / 100.0;
begin
  if p_status not in ('created', 'partially_paid', 'paid', 'expired', 'cancelled') then return; end if;
  if p_link.status = 'paid' and p_status <> 'paid' then return; end if;
  -- more than the link amount is kept: the receipt carries it as an advance from the party
  update fin.pay_link set status = p_status, paid_amount = greatest(paid_amount, round(v_paid, 2)),
         paid_at = case when p_status in ('paid', 'partially_paid') then coalesce(paid_at, now()) else paid_at end,
         payment_id = coalesce(left(p_payment_id, 60), payment_id)
   where id = p_link.id;
end $function$;

-- 0612 Conditions check (links, 09-links.md §3-§5): money reversals and late payouts reach Finance.
--   * Fees: an invoice DELETED in CampusTwin (not only cancelled) is credited back in Finance for whatever Finance holds.
--     (fin.link_fee_invoice, rebased on the LIVE definition.)
--   * Payroll: a held salary paid out later (hr.hold_payout) posts its own salary payment (Dr net salary payable, Cr bank),
--     only when the run's payment posting was made before the payout (a later run posting already includes it).
--     Event payroll.hold_paid; reversing the run also reverses it (same source).
--   * Library fines: a paid fine that is un-marked or waived afterwards is reversed in Finance (library.fine_reversed); paying it
--     again posts again (a new part per reversal).
--   * Assets: a cost corrected in Operations updates a proposal still waiting in Finance, or flags an accepted asset with a note;
--     an asset disposed, written off or lost in Operations is flagged in Finance ("record the disposal"). Finance's own
--     accounting is never written automatically (asset.changed).

begin;

-- ---------------------------------------------------------------- fees: deleted invoice
CREATE OR REPLACE FUNCTION fin.link_fee_invoice(p_event core.link_event)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s jsonb; v_inv bigint := (p_event.payload ->> 'invoice_id')::bigint; v_school bigint; v_org uuid; v_party bigint; v_date date;
  v_items jsonb := '[]'::jsonb; v_credits jsonb := '[]'::jsonb; v_inv_total numeric := 0; v_cn_total numeric := 0;
  r record; v_acct bigint; v_rate numeric; v_res jsonb; v_res2 jsonb; v_first boolean; v_alloc jsonb; v_cc bigint;
begin
  s := fees.link_invoice_state(v_inv);
  if s is null then
    -- 0612: the invoice was deleted in CampusTwin. Whatever Finance still holds for it is credited back (as for a cancelled
    -- invoice), against the same customer; nothing held = nothing to do.
    select jsonb_build_object('invoice_id', v_inv, 'school_id', p_event.school_id, 'student_id', substring(lp.source_ref from 9),
             'payer', pa.name, 'title', 'Fees (invoice deleted in CampusTwin)', 'status', 'cancelled', 'due_date', null,
             'created_on', null, 'lines', '[]'::jsonb)
      into s
      from core.link_fin_fee_line f
      join core.link_fin_voucher l on l.org_id = f.org_id and l.link_key = 'campustwin_finance_fees' and l.source_kind = 'fee_invoice' and l.source_id = v_inv::text
      join fin.voucher v on v.id = l.voucher_id and v.org_id = f.org_id and v.kind = 'sales_invoice'
      join fin.party pa on pa.id = v.party_id
      join core.link_fin_party lp on lp.org_id = f.org_id and lp.party_id = v.party_id and lp.source_ref like 'student:%'
     where f.invoice_id = v_inv and p_event.school_id is not null and core.account_of_org(f.org_id) = p_event.account_id
     order by l.id limit 1;
    if s is null then return jsonb_build_object('skipped', 'invoice not found'); end if;
  end if;
  v_school := (s ->> 'school_id')::bigint;
  if core.account_of_school(v_school) is distinct from p_event.account_id then raise exception 'Invoice % is not in this institution', v_inv; end if;
  v_org := fin._link_books(p_event, 'school:' || v_school, core.link_fin_source_name('school:' || v_school));
  if v_org is null then return jsonb_build_object('skipped', 'no Finance books'); end if;

  v_first := not exists (select 1 from core.link_fin_fee_line f where f.org_id = v_org and f.invoice_id = v_inv);
  v_date := case when v_first then greatest((s ->> 'created_on')::date, date '2000-01-01')
                 else (p_event.created_at at time zone 'Asia/Kolkata')::date end;

  for r in
    with now_ as (select x.key, x.label, x.side, x.amount from jsonb_to_recordset(s -> 'lines') as x(key text, label text, side text, amount numeric)),
         held as (select f.key, f.amount from core.link_fin_fee_line f where f.org_id = v_org and f.invoice_id = v_inv)
    select coalesce(n.key, h.key) as key, coalesce(n.label, case when coalesce(n.key, h.key) = 'concession' then 'Concessions and scholarships' else 'Fee' end) as label,
           coalesce(n.side, case when coalesce(n.key, h.key) = 'concession' then 'credit' else 'charge' end) as side,
           coalesce(n.amount, 0) - coalesce(h.amount, 0) as delta
      from now_ n full join held h on h.key = n.key
     where coalesce(n.amount, 0) <> coalesce(h.amount, 0)
     order by 1
  loop
    v_acct := fin._link_acct(v_org, 'campustwin_finance_fees', r.key,
                case when r.key like 'head:%' then '4100' when r.key = 'kind:transport' then '4110' when r.key = 'kind:mess' then '4120'
                     when r.key = 'kind:late_fee' then '4130' when r.key = 'concession' then '4100' else '4900' end, r.label);
    v_rate := case when r.side = 'charge' then fin._link_tax(v_org, 'campustwin_finance_fees', r.key) else 0 end;
    v_cc := fin._link_cc(v_org, 'campustwin_finance_fees', r.key, null);
    -- a charge going up, or a concession coming off, is billed; the opposite is credited
    if (r.side = 'charge' and r.delta > 0) or (r.side = 'credit' and r.delta < 0) then
      v_items := v_items || jsonb_build_object('description', r.label, 'account_id', v_acct, 'rate', fin._link_taxable(abs(r.delta), v_rate),
                                               'tax_rate', v_rate, 'cost_centre_id', v_cc);
      v_inv_total := v_inv_total + abs(r.delta);
    else
      v_credits := v_credits || jsonb_build_object('description', r.label, 'account_id', v_acct, 'rate', fin._link_taxable(abs(r.delta), v_rate),
                                                   'tax_rate', v_rate, 'cost_centre_id', v_cc);
      v_cn_total := v_cn_total + abs(r.delta);
    end if;
  end loop;
  if v_inv_total = 0 and v_cn_total = 0 then return jsonb_build_object('nothing', 'Finance already holds this invoice as it is'); end if;

  v_party := fin._link_party(p_event.account_id, v_org, 'student:' || (s ->> 'student_id'), s ->> 'payer', 'customer');
  if v_inv_total > 0 then
    v_res := fin.link_post(p_event, v_org, 'campustwin_finance_fees', 'fee_invoice', v_inv::text, 'inv:e' || p_event.id, 'billed', v_inv_total,
      jsonb_build_object('kind', 'sales_invoice', 'date', v_date, 'party_id', v_party,
        'due_date', case when (s ->> 'due_date')::date >= v_date then s ->> 'due_date' end,
        'reference', left('CampusTwin invoice ' || v_inv, 80), 'narration', left(coalesce(s ->> 'title', 'Fees') || ' - ' || (s ->> 'payer'), 500),
        'items', v_items));
  end if;
  if v_cn_total > 0 then
    -- match the credit note to this invoice's open Finance invoices, oldest first
    select coalesce(jsonb_agg(jsonb_build_object('against_id', a.vid, 'amount', a.amt)), '[]'::jsonb) into v_alloc from (
      select z.vid, least(z.due, greatest(v_cn_total - coalesce(sum(z.due) over (order by z.vid rows between unbounded preceding and 1 preceding), 0), 0)) amt
        from (select l.voucher_id vid, fin.outstanding(l.voucher_id) due
                from core.link_fin_voucher l join fin.voucher v on v.id = l.voucher_id and v.status = 'posted' and v.kind = 'sales_invoice'
               where l.org_id = v_org and l.link_key = 'campustwin_finance_fees' and l.source_kind = 'fee_invoice' and l.source_id = v_inv::text) z
       where z.due > 0) a where a.amt > 0;
    v_res2 := fin.link_post(p_event, v_org, 'campustwin_finance_fees', 'fee_invoice', v_inv::text, 'cn:e' || p_event.id, 'billed', -v_cn_total,
      jsonb_build_object('kind', 'credit_note', 'date', v_date, 'party_id', v_party,
        'reference', left('CampusTwin invoice ' || v_inv || case when s ->> 'status' = 'cancelled' then ' cancelled' else ' reduced' end, 80),
        'narration', left(coalesce(s ->> 'title', 'Fees') || ' - ' || (s ->> 'payer') || ': ' ||
                          case when s ->> 'status' = 'cancelled' then 'invoice cancelled' else 'concession, waiver or correction' end, 500),
        'items', v_credits, 'allocations', v_alloc));
  end if;

  -- Finance now holds the invoice as CampusTwin has it
  delete from core.link_fin_fee_line where org_id = v_org and invoice_id = v_inv;
  insert into core.link_fin_fee_line (org_id, invoice_id, key, amount)
  select v_org, v_inv, x.key, x.amount from jsonb_to_recordset(s -> 'lines') as x(key text, amount numeric) where x.amount <> 0;
  return jsonb_build_object('books', v_org, 'invoice', v_res, 'credit_note', v_res2);
end $function$;

-- ---------------------------------------------------------------- payroll: held salary paid later
create or replace function hr.link_hold_payout_info(p_payslip bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('payslip_id', s.id, 'org_id', s.org_id, 'run_id', s.run_id, 'net_pay', s.net_pay, 'currency', s.currency,
           'made_at', o.made_at, 'paid_on', (o.made_at at time zone 'Asia/Kolkata')::date, 'month', s.month,
           'employee', coalesce(e.full_name, 'Employee ' || s.employee_id) || coalesce(' (' || e.code || ')', ''))
  from hr.hold_payout o join hr.payslip s on s.id = o.payslip_id and s.org_id = o.org_id
  left join hr.employee e on e.id = s.employee_id
  where o.payslip_id = p_payslip
$$;

create or replace function hr.link_fin_hold_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if core.link_on_org(new.org_id, 'hr_finance_payroll') then
    perform core.emit_link_event(new.org_id, 'hr', 'payroll.hold_paid', jsonb_build_object('payslip_id', new.payslip_id), 'payroll.hold_paid:' || new.payslip_id);
  end if;
  return null;
exception when others then
  raise warning 'hr.link_fin_hold_trg: %', sqlerrm;
  return null;
end $$;
drop trigger if exists zz_link_fin on hr.hold_payout;
create trigger zz_link_fin after insert on hr.hold_payout for each row execute function hr.link_fin_hold_trg();

create or replace function fin.link_payroll_hold_paid(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare h jsonb; v_hr uuid; v_org uuid; v_pay core.link_fin_voucher; v_net numeric;
begin
  h := hr.link_hold_payout_info((p_event.payload ->> 'payslip_id')::bigint);
  if h is null then return jsonb_build_object('skipped', 'payout not found'); end if;
  v_hr := (h ->> 'org_id')::uuid;
  if core.account_of_org(v_hr) is distinct from p_event.account_id then raise exception 'Payslip is not in this institution'; end if;
  v_net := (h ->> 'net_pay')::numeric;
  if coalesce(v_net, 0) <= 0 or h ->> 'currency' <> 'INR' then return jsonb_build_object('skipped', 'nothing paid in rupees'); end if;
  v_org := fin._link_books(p_event, 'org:' || v_hr, core.link_fin_source_name('org:' || v_hr));
  if v_org is null then return jsonb_build_object('skipped', 'no Finance books'); end if;
  select * into v_pay from core.link_fin_voucher l
   where l.org_id = v_org and l.link_key = 'hr_finance_payroll' and l.source_kind = 'payroll_run' and l.source_id = h ->> 'run_id' and l.part = 'payment';
  if v_pay.id is null then
    -- the run's payment is not posted yet: when it is, its net pay already includes this payout
    return jsonb_build_object('skipped', 'run payment not posted yet; it will include this payout');
  end if;
  if v_pay.created_at >= (h ->> 'made_at')::timestamptz then
    return jsonb_build_object('skipped', 'the run payment posted after the payout already includes it');
  end if;
  return fin.link_post(p_event, v_org, 'hr_finance_payroll', 'payroll_run', h ->> 'run_id', 'hold:' || (h ->> 'payslip_id'), 'paid', v_net,
    jsonb_build_object('kind', 'journal', 'date', h ->> 'paid_on',
      'reference', left('HR-PAY-' || (h ->> 'run_id') || ' held salary', 80),
      'narration', left('Held salary paid to ' || (h ->> 'employee') || ' for ' || to_char((h ->> 'month')::date, 'Mon YYYY'), 500),
      'lines', jsonb_build_array(
        jsonb_build_object('account_id', fin._link_payroll_acct(v_org, 'net_payable', 'Net salary payable'), 'debit', v_net, 'memo', 'Held salary paid'),
        jsonb_build_object('account_id', fin._link_payroll_acct(v_org, 'bank', 'Salary bank'), 'credit', v_net, 'memo', 'Held salary paid'))));
end $$;

-- ---------------------------------------------------------------- library fines: reversal and paying again
create or replace function ops.link_fin_fine_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not core.link_on_school(new.school_id, 'ops_finance_purchases') then return null; end if;
  if coalesce(new.fine_paid, false) and not coalesce(old.fine_paid, false) and not coalesce(new.fine_waived, false) and coalesce(new.fine_amount, 0) > 0 then
    perform core.emit_link_event_school(new.school_id, 'ops', 'library.fine_paid', jsonb_build_object('issue_id', new.id),
                                        'library.fine_paid:' || new.id || ':' || txid_current() || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint);
  elsif coalesce(old.fine_paid, false) and not coalesce(old.fine_waived, false)
        and (not coalesce(new.fine_paid, false) or coalesce(new.fine_waived, false)) then
    perform core.emit_link_event_school(new.school_id, 'ops', 'library.fine_reversed', jsonb_build_object('issue_id', new.id),
                                        'library.fine_reversed:' || new.id || ':' || txid_current() || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint);
  end if;
  return null;
exception when others then
  raise warning 'ops.link_fin_fine_trg: %', sqlerrm;
  return null;
end $$;
drop trigger if exists zz_link_fin on ops.library_issue;
create trigger zz_link_fin after update of fine_paid, fine_waived on ops.library_issue for each row execute function ops.link_fin_fine_trg();

create or replace function fin.link_library_fine(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; v_school bigint; v_org uuid; v_amt numeric; v_rev int; v_part text;
begin
  r := ops.link_fine_info((p_event.payload ->> 'issue_id')::bigint);
  if r is null then return jsonb_build_object('skipped', 'loan not found'); end if;
  if not (r ->> 'paid')::boolean or (r ->> 'waived')::boolean then return jsonb_build_object('skipped', 'fine not collected'); end if;
  v_school := (r ->> 'school_id')::bigint;
  if core.account_of_school(v_school) is distinct from p_event.account_id then raise exception 'Library loan is not in this institution'; end if;
  v_org := fin._link_books(p_event, 'school:' || v_school, core.link_fin_source_name('school:' || v_school));
  if v_org is null then return jsonb_build_object('skipped', 'no Finance books'); end if;
  -- 0612: after a reversal the fine can be collected again: one part per collection. A collection still standing
  -- (not reversed) means Finance already holds it.
  if exists (select 1 from core.link_fin_voucher l where l.org_id = v_org and l.link_key = 'ops_finance_purchases' and l.source_kind = 'library_fine'
               and l.source_id = r ->> 'id' and l.part not like 'rev:%'
               and not exists (select 1 from core.link_fin_voucher x where x.org_id = l.org_id and x.link_key = l.link_key and x.source_kind = l.source_kind
                                 and x.source_id = l.source_id and x.part = 'rev:' || l.part)) then
    return jsonb_build_object('already', 'collected');
  end if;
  select count(*) into v_rev from core.link_fin_voucher l
   where l.org_id = v_org and l.link_key = 'ops_finance_purchases' and l.source_kind = 'library_fine' and l.source_id = r ->> 'id' and l.part like 'rev:%';
  v_part := case when v_rev = 0 then 'fine' else 'fine:' || v_rev end;
  v_amt := (r ->> 'amount')::numeric;
  return fin.link_post(p_event, v_org, 'ops_finance_purchases', 'library_fine', r ->> 'id', v_part, 'fine', v_amt,
    jsonb_build_object('kind', 'journal', 'date', coalesce(r ->> 'settled_on', to_char((p_event.created_at at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD')),
      'reference', 'Library loan ' || (r ->> 'id'),
      'narration', left('Library fine from ' || (r ->> 'who') || coalesce(' for ' || (r ->> 'book'), ''), 500),
      'lines', jsonb_build_array(
        jsonb_build_object('account_id', fin._link_acct(v_org, 'ops_finance_purchases', 'fine:cash', '1110', 'Library fines received into'), 'debit', v_amt, 'memo', 'Library fine'),
        jsonb_build_object('account_id', fin._link_acct(v_org, 'ops_finance_purchases', 'fine:income', '4130', 'Library fines'), 'credit', v_amt, 'memo', 'Library fine'))));
end $$;

create or replace function fin.link_library_fine_reversed(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; v_school bigint; v_org uuid;
begin
  r := ops.link_fine_info((p_event.payload ->> 'issue_id')::bigint);
  if r is null then return jsonb_build_object('skipped', 'loan not found'); end if;
  v_school := (r ->> 'school_id')::bigint;
  if core.account_of_school(v_school) is distinct from p_event.account_id then raise exception 'Library loan is not in this institution'; end if;
  v_org := fin._link_books(p_event, 'school:' || v_school, core.link_fin_source_name('school:' || v_school));
  if v_org is null then return jsonb_build_object('skipped', 'no Finance books'); end if;
  return fin.link_reverse(p_event, v_org, 'ops_finance_purchases', 'library_fine', r ->> 'id', (p_event.created_at at time zone 'Asia/Kolkata')::date,
                          'library fine ' || case when (r ->> 'waived')::boolean then 'waived' else 'refunded or un-marked' end || ' in Operations');
end $$;

-- ---------------------------------------------------------------- assets: cost corrected, disposed
create or replace function ops.link_fin_asset_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not core.link_on_school(new.school_id, 'ops_finance_assets') then return null; end if;
  if tg_op = 'INSERT' or (old.purchase_value is null and new.purchase_value is not null) then
    perform core.emit_link_event_school(new.school_id, 'ops', 'asset.added', jsonb_build_object('asset_id', new.id), 'asset.added:' || new.id || ':' || coalesce(new.purchase_value::text, '-'));
  elsif old.purchase_value is distinct from new.purchase_value then
    perform core.emit_link_event_school(new.school_id, 'ops', 'asset.changed', jsonb_build_object('asset_id', new.id, 'what', 'cost',
              'old_cost', old.purchase_value, 'new_cost', new.purchase_value), 'asset.changed:' || new.id || ':cost:' || txid_current() || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint);
  end if;
  if tg_op = 'UPDATE' and new.status in ('disposed', 'written_off', 'lost') and old.status is distinct from new.status then
    perform core.emit_link_event_school(new.school_id, 'ops', 'asset.changed', jsonb_build_object('asset_id', new.id, 'what', 'status',
              'status', new.status, 'on', (now() at time zone 'Asia/Kolkata')::date), 'asset.changed:' || new.id || ':status:' || txid_current() || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint);
  end if;
  return null;
exception when others then
  raise warning 'ops.link_fin_asset_trg: %', sqlerrm;
  return null;
end $$;
drop trigger if exists zz_link_fin on ops.asset;
create trigger zz_link_fin after insert or update of purchase_value, status on ops.asset for each row execute function ops.link_fin_asset_trg();

create or replace function fin.link_asset_changed(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a jsonb; v_school bigint; x core.link_fin_asset; p jsonb := p_event.payload; v_note text;
begin
  a := ops.link_asset_info((p ->> 'asset_id')::bigint);
  if a is null then return jsonb_build_object('skipped', 'asset not found'); end if;
  v_school := (a ->> 'school_id')::bigint;
  if core.account_of_school(v_school) is distinct from p_event.account_id then raise exception 'Asset is not in this institution'; end if;
  select * into x from core.link_fin_asset where account_id = p_event.account_id and ops_asset_id = (a ->> 'id')::bigint order by id limit 1;
  if x.id is null then return jsonb_build_object('skipped', 'Finance has not received this asset'); end if;
  if p ->> 'what' = 'cost' then
    if x.status = 'proposed' then
      update core.link_fin_asset set proposed_cost = (p ->> 'new_cost')::numeric where id = x.id;
      return jsonb_build_object('proposal_cost', p ->> 'new_cost');
    end if;
    v_note := 'Operations changed the cost from ' || coalesce(p ->> 'old_cost', 'none') || ' to ' || coalesce(p ->> 'new_cost', 'none')
              || ' on ' || to_char((p_event.created_at at time zone 'Asia/Kolkata')::date, 'DD Mon YYYY') || '. Check the cost in Finance.';
  elsif p ->> 'what' = 'status' then
    v_note := 'Marked ' || replace(p ->> 'status', '_', ' ') || ' in Operations on ' || to_char((p ->> 'on')::date, 'DD Mon YYYY')
              || '. Record the disposal or write-off in Finance.';
  else
    return jsonb_build_object('skipped', 'unknown change');
  end if;
  update core.link_fin_asset set note = left(v_note || coalesce(' | ' || note, ''), 300) where id = x.id;
  return jsonb_build_object('flagged', x.id);
end $$;

revoke all on function fin.link_fee_invoice(core.link_event), hr.link_hold_payout_info(bigint), hr.link_fin_hold_trg(),
  fin.link_payroll_hold_paid(core.link_event), ops.link_fin_fine_trg(), fin.link_library_fine(core.link_event),
  fin.link_library_fine_reversed(core.link_event), ops.link_fin_asset_trg(), fin.link_asset_changed(core.link_event)
  from public, anon, authenticated, service_role;

select core.link_register_handler('payroll.hold_paid', 'hr_finance_payroll', 'finance', 'fin.link_payroll_hold_paid');
select core.link_register_handler('library.fine_reversed', 'ops_finance_purchases', 'finance', 'fin.link_library_fine_reversed');
select core.link_register_handler('asset.changed', 'ops_finance_assets', 'finance', 'fin.link_asset_changed');

commit;

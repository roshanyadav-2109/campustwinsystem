-- 0670 Links: the fees agent's handoff (conditions/03-fees-money.md "For the links agent"), into Finance.
--   * Receipt cancelled (kind 'cancel') or cheque/DD bounced (kind 'bounce'): the ORIGINAL receipt (reversal_of) is reversed
--     in Finance (and its cheque-clearing entry, if any), not booked as a refund.
--   * Student credit moved between two bills (kind credit_out / credit_in, mode 'credit'): no money moved, nothing is posted
--     (the student's Finance ledger already holds the credit on one bill and the balance on the other).
--   * Cheques and DDs not yet cleared (cheque_status 'received'): received into "Cheques in hand" (1125, made in the books when
--     missing); when CampusTwin marks the cheque cleared (fee.cheque_cleared) it moves to the bank. A cheque already cleared
--     when recorded goes straight to the bank.
--   * Refundable deposit heads (fees.fee_head.is_deposit): billed to "Refundable deposits" (2160, a liability, made in the
--     books when missing), not to fee income.
--   * Admission application fees paid online (fees.payment_order with an enquiry, status 'paid', live gateway only):
--     posted as Dr bank / Cr "Application fees" (other income, mappable) for the applicant (fee.application_paid).
--   * Purchase bills from Operations default to drafts for Finance to check (ops_finance_purchases.bills = 'draft').
-- Rebased on the LIVE definitions (fees.link_payment_info, fin.link_fee_paid 0581, fin.link_fee_invoice 0612).

begin;

update core.link_def set default_settings = jsonb_set(default_settings, '{bills}', '"draft"')
 where key = 'ops_finance_purchases';

-- a ledger the link needs, made once in these books when the institution has not got one
create or replace function fin._link_ensure_acct(p_org uuid, p_code text, p_name text, p_parent_code text, p_root text, p_type text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  select id into v from fin.account where org_id = p_org and code = p_code;
  if v is not null then return v; end if;
  insert into fin.account (org_id, code, name, root_type, account_type, parent_id, is_group, active)
  values (p_org, p_code, p_name, p_root, p_type, (select a.id from fin.account a where a.org_id = p_org and a.code = p_parent_code and a.is_group), false, true)
  on conflict (org_id, code) do nothing
  returning id into v;
  if v is null then select id into v from fin.account where org_id = p_org and code = p_code; end if;
  return v;
end $$;

create or replace function fees.link_payment_info(p_payment bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('payment_id', p.id, 'school_id', p.school_id, 'invoice_id', p.invoice_id, 'student_id', p.student_id,
    'payer', coalesce(st.full_name, 'Student ' || p.student_id) || coalesce(' (' || nullif(btrim(st.admission_no), '') || ')', ' (#' || p.student_id || ')'),
    'amount', p.amount, 'paid_on', p.paid_on, 'mode', p.mode, 'is_refund', coalesce(p.is_refund, false), 'is_test', coalesce(p.is_test, false),
    'receipt_no', p.receipt_no, 'reference', p.reference, 'legacy_posted', coalesce(p.fin_voucher_id, 0) > 0,
    'kind', coalesce(p.kind, case when p.is_refund then 'refund' else 'payment' end), 'reversal_of', p.reversal_of, 'status', p.status,
    'cheque_status', p.cheque_status, 'cleared_on', p.cleared_on, 'payee', p.payee, 'cancel_reason', p.cancel_reason)
  from fees.fee_payment p left join public.student st on st.id = p.student_id
  where p.id = p_payment
$$;

create or replace function fin.link_fee_paid(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p jsonb; v_school bigint; v_org uuid; v_party bigint; v_cash bigint; v_amt numeric; v_alloc jsonb; v_recv bigint; v_kind text; v_inhand boolean;
begin
  p := fees.link_payment_info((p_event.payload ->> 'payment_id')::bigint);
  if p is null then return jsonb_build_object('skipped', 'payment not found'); end if;
  if (p ->> 'is_test')::boolean then return jsonb_build_object('skipped', 'test payment'); end if;
  if (p ->> 'legacy_posted')::boolean then return jsonb_build_object('skipped', 'already posted by the nightly fee sync'); end if;
  v_school := (p ->> 'school_id')::bigint;
  if core.account_of_school(v_school) is distinct from p_event.account_id then raise exception 'Payment is not in this institution'; end if;
  v_kind := p ->> 'kind';
  -- 0670: a credit moved between two bills of the same student: no money moved
  if v_kind in ('credit_in', 'credit_out') or p ->> 'mode' = 'credit' then
    return jsonb_build_object('skipped', 'student credit moved between bills: no money, nothing to post');
  end if;
  v_org := fin._link_books(p_event, 'school:' || v_school, core.link_fin_source_name('school:' || v_school));
  if v_org is null then return jsonb_build_object('skipped', 'no Finance books'); end if;
  -- 0670: receipt cancelled or cheque bounced: reverse the original receipt (and its clearing), never a refund
  if v_kind in ('cancel', 'bounce') then
    if p ->> 'reversal_of' is null then raise exception 'The cancelled or bounced receipt does not name the receipt it reverses'; end if;
    return fin.link_reverse(p_event, v_org, 'campustwin_finance_fees', 'fee_payment', p ->> 'reversal_of', (p ->> 'paid_on')::date,
             case v_kind when 'bounce' then 'cheque or DD bounced' else 'receipt cancelled' end
             || coalesce(' (CampusTwin ' || (p ->> 'receipt_no') || ')', '') || coalesce(': ' || nullif(p ->> 'cancel_reason', ''), ''));
  end if;
  v_amt := (p ->> 'amount')::numeric;
  v_party := fin._link_party(p_event.account_id, v_org, 'student:' || (p ->> 'student_id'), p ->> 'payer', 'customer');
  v_inhand := v_kind = 'payment' and p ->> 'mode' in ('cheque', 'dd') and coalesce(p ->> 'cheque_status', 'received') = 'received';
  if v_inhand then
    v_cash := coalesce((select m.account_id from fin.link_map m where m.org_id = v_org and m.link_key = 'campustwin_finance_fees' and m.source_key = 'cheques_in_hand'),
                       fin._link_ensure_acct(v_org, '1125', 'Cheques in hand', '1120', 'asset', 'bank'));
  else
    v_cash := fin._link_acct(v_org, 'campustwin_finance_fees', 'mode:' || (p ->> 'mode'), case when p ->> 'mode' = 'cash' then '1110' else '1121' end,
                             'Received by ' || (p ->> 'mode'));
  end if;
  if v_kind = 'payment' then
    select coalesce(jsonb_agg(jsonb_build_object('against_id', a.vid, 'amount', a.amt)), '[]'::jsonb) into v_alloc from (
      select z.vid, least(z.due, greatest(v_amt - coalesce(sum(z.due) over (order by z.vid rows between unbounded preceding and 1 preceding), 0), 0)) amt
        from (select l.voucher_id vid, fin.outstanding(l.voucher_id) due
                from core.link_fin_voucher l join fin.voucher v on v.id = l.voucher_id and v.status = 'posted' and v.kind = 'sales_invoice' and v.party_id = v_party
               where l.org_id = v_org and l.link_key = 'campustwin_finance_fees' and l.source_kind = 'fee_invoice' and l.source_id = p ->> 'invoice_id') z
       where z.due > 0) a where a.amt > 0;
    return fin.link_post(p_event, v_org, 'campustwin_finance_fees', 'fee_payment', p ->> 'payment_id', 'receipt', 'collected', v_amt,
      jsonb_build_object('kind', 'receipt', 'date', p ->> 'paid_on', 'party_id', v_party, 'cash_account_id', v_cash, 'amount', v_amt,
        'reference', left(coalesce(p ->> 'receipt_no', '') || coalesce(' / ' || nullif(p ->> 'reference', ''), ''), 80),
        'narration', left('Fee received from ' || (p ->> 'payer') || ' by ' || (p ->> 'mode')
                          || case when v_inhand then ' (not yet cleared: cheques in hand)' else '' end
                          || ' (CampusTwin receipt ' || coalesce(p ->> 'receipt_no', p ->> 'payment_id') || ')', 500),
        'allocations', v_alloc));
  end if;
  -- a refund pays the student back out of the receivable (a journal: Dr receivable for the payer, Cr bank or cash). A journal that
  -- credits bank or cash meets Finance's payment approval rule, so a large refund waits for an approver.
  select receivable_account into v_recv from fin.settings where org_id = v_org;
  if v_recv is null then raise exception 'Choose the default receivable account in Finance settings, then press Retry.'; end if;
  return fin.link_post(p_event, v_org, 'campustwin_finance_fees', 'fee_payment', p ->> 'payment_id', 'refund', 'refunded', v_amt,
    jsonb_build_object('kind', 'journal', 'date', p ->> 'paid_on',
      'reference', left(coalesce(p ->> 'receipt_no', '') || coalesce(' / ' || nullif(p ->> 'reference', ''), ''), 80),
      'narration', left('Fee refund to ' || coalesce(nullif(p ->> 'payee', ''), p ->> 'payer') || ' by ' || (p ->> 'mode') || ' (CampusTwin ' || coalesce(p ->> 'receipt_no', p ->> 'payment_id') || ')', 500),
      'lines', jsonb_build_array(jsonb_build_object('account_id', v_recv, 'party_id', v_party, 'debit', v_amt, 'memo', 'Fee refund'),
                                 jsonb_build_object('account_id', v_cash, 'credit', v_amt, 'memo', 'Fee refund'))));
end $$;

-- cheque cleared: from cheques in hand to the bank
create or replace function fees.link_fin_cheque_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.cheque_status = 'cleared' and old.cheque_status is distinct from 'cleared' and not coalesce(new.is_test, false)
     and core.link_on_school(new.school_id, 'campustwin_finance_fees') then
    perform core.emit_link_event_school(new.school_id, 'campustwin', 'fee.cheque_cleared', jsonb_build_object('payment_id', new.id), 'fee.cheque_cleared:' || new.id);
  end if;
  return null;
exception when others then
  raise warning 'fees.link_fin_cheque_trg: %', sqlerrm;
  return null;
end $$;
drop trigger if exists link_fin_cheque_upd on fees.fee_payment;
create trigger link_fin_cheque_upd after update of cheque_status on fees.fee_payment for each row execute function fees.link_fin_cheque_trg();

create or replace function fin.link_fee_cheque_cleared(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p jsonb; v_school bigint; v_org uuid; r core.link_fin_voucher; v_inhand bigint; v_bank bigint; v_amt numeric;
begin
  p := fees.link_payment_info((p_event.payload ->> 'payment_id')::bigint);
  if p is null then return jsonb_build_object('skipped', 'payment not found'); end if;
  v_school := (p ->> 'school_id')::bigint;
  if core.account_of_school(v_school) is distinct from p_event.account_id then raise exception 'Payment is not in this institution'; end if;
  v_org := fin._link_books(p_event, 'school:' || v_school, core.link_fin_source_name('school:' || v_school));
  if v_org is null then return jsonb_build_object('skipped', 'no Finance books'); end if;
  select * into r from core.link_fin_voucher where org_id = v_org and link_key = 'campustwin_finance_fees' and source_kind = 'fee_payment'
     and source_id = p ->> 'payment_id' and part = 'receipt';
  if r.id is null then raise exception 'The receipt is not in Finance yet; it will be moved to the bank once it is'; end if;
  select v.cash_account_id into v_inhand from fin.voucher v where v.id = r.voucher_id;
  if not exists (select 1 from fin.account a where a.id = v_inhand and a.code = '1125')
     and not exists (select 1 from fin.link_map m where m.org_id = v_org and m.link_key = 'campustwin_finance_fees' and m.source_key = 'cheques_in_hand' and m.account_id = v_inhand) then
    return jsonb_build_object('skipped', 'the receipt went straight to the bank');
  end if;
  if exists (select 1 from core.link_fin_voucher x where x.org_id = v_org and x.link_key = r.link_key and x.source_kind = r.source_kind and x.source_id = r.source_id and x.part = 'rev:receipt') then
    return jsonb_build_object('skipped', 'the receipt was reversed');
  end if;
  v_bank := fin._link_acct(v_org, 'campustwin_finance_fees', 'mode:' || (p ->> 'mode'), '1121', 'Received by ' || (p ->> 'mode'));
  v_amt := (p ->> 'amount')::numeric;
  return fin.link_post(p_event, v_org, 'campustwin_finance_fees', 'fee_payment', p ->> 'payment_id', 'cleared', 'transfer', 0,
    jsonb_build_object('kind', 'journal', 'date', coalesce(p ->> 'cleared_on', to_char((p_event.created_at at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD')),
      'reference', left('Cheque cleared ' || coalesce(p ->> 'receipt_no', '') || coalesce(' / ' || nullif(p ->> 'reference', ''), ''), 80),
      'narration', left('Cheque from ' || (p ->> 'payer') || ' cleared (CampusTwin receipt ' || coalesce(p ->> 'receipt_no', p ->> 'payment_id') || ')', 500),
      'lines', jsonb_build_array(jsonb_build_object('account_id', v_bank, 'debit', v_amt, 'memo', 'Cheque cleared'),
                                 jsonb_build_object('account_id', v_inhand, 'credit', v_amt, 'memo', 'Cheque cleared'))));
end $$;

-- online admission application fees
create or replace function fees.link_application_info(p_order bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('order_id', o.id, 'school_id', o.school_id, 'enquiry_id', o.enquiry_id, 'status', o.status,
           'amount', coalesce(o.credited_amount, o.amount), 'paid_on', (coalesce(o.paid_at, now()) at time zone 'Asia/Kolkata')::date,
           'payer', left(coalesce(nullif(btrim(o.payer_name), ''), 'Applicant ' || o.enquiry_id), 150), 'reference', o.provider_payment_id,
           'is_test', coalesce(g.mode, 'live') = 'test', 'method', o.method)
  from fees.payment_order o left join fees.payment_gateway g on g.id = o.gateway_id
  where o.id = p_order and o.enquiry_id is not null
$$;

create or replace function fees.link_fin_application_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'paid' and old.status is distinct from 'paid' and new.enquiry_id is not null
     and core.link_on_school(new.school_id, 'campustwin_finance_fees') then
    perform core.emit_link_event_school(new.school_id, 'campustwin', 'fee.application_paid', jsonb_build_object('order_id', new.id), 'fee.application_paid:' || new.id);
  end if;
  return null;
exception when others then
  raise warning 'fees.link_fin_application_trg: %', sqlerrm;
  return null;
end $$;
drop trigger if exists link_fin_application on fees.payment_order;
create trigger link_fin_application after update of status on fees.payment_order for each row execute function fees.link_fin_application_trg();

create or replace function fin.link_fee_application(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a jsonb; v_school bigint; v_org uuid; v_amt numeric; v_bank bigint; v_inc bigint;
begin
  a := fees.link_application_info((p_event.payload ->> 'order_id')::bigint);
  if a is null then return jsonb_build_object('skipped', 'order not found'); end if;
  if a ->> 'status' <> 'paid' then return jsonb_build_object('skipped', 'order is ' || (a ->> 'status')); end if;
  if (a ->> 'is_test')::boolean then return jsonb_build_object('skipped', 'test gateway'); end if;
  v_school := (a ->> 'school_id')::bigint;
  if core.account_of_school(v_school) is distinct from p_event.account_id then raise exception 'Order is not in this institution'; end if;
  v_org := fin._link_books(p_event, 'school:' || v_school, core.link_fin_source_name('school:' || v_school));
  if v_org is null then return jsonb_build_object('skipped', 'no Finance books'); end if;
  v_amt := (a ->> 'amount')::numeric;
  if coalesce(v_amt, 0) <= 0 then return jsonb_build_object('skipped', 'nothing received'); end if;
  v_bank := fin._link_acct(v_org, 'campustwin_finance_fees', 'mode:online', '1121', 'Received online');
  v_inc := fin._link_acct(v_org, 'campustwin_finance_fees', 'application_fee', '4900', 'Application fees');
  return fin.link_post(p_event, v_org, 'campustwin_finance_fees', 'application_fee', a ->> 'order_id', 'receipt', 'collected', v_amt,
    jsonb_build_object('kind', 'journal', 'date', a ->> 'paid_on', 'reference', left('Application fee ' || coalesce(a ->> 'reference', a ->> 'order_id'), 80),
      'narration', left('Admission application fee from ' || (a ->> 'payer') || ' (CampusTwin enquiry ' || (a ->> 'enquiry_id') || ', paid online)', 500),
      'lines', jsonb_build_array(jsonb_build_object('account_id', v_bank, 'debit', v_amt, 'memo', 'Application fee'),
                                 jsonb_build_object('account_id', v_inc, 'credit', v_amt, 'memo', 'Application fee'))));
end $$;

-- refundable deposit heads of a campus (keys as the invoice lines carry them)
create or replace function fees.link_deposit_keys(p_school bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg('head:' || h.id), '[]'::jsonb) from fees.fee_head h where h.school_id = p_school and h.is_deposit
$$;

CREATE OR REPLACE FUNCTION fin.link_fee_invoice(p_event core.link_event)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare

  s jsonb; v_inv bigint := (p_event.payload ->> 'invoice_id')::bigint; v_school bigint; v_org uuid; v_party bigint; v_date date;

  v_items jsonb := '[]'::jsonb; v_credits jsonb := '[]'::jsonb; v_inv_total numeric := 0; v_cn_total numeric := 0;

  r record; v_dep jsonb; v_acct bigint; v_rate numeric; v_res jsonb; v_res2 jsonb; v_first boolean; v_alloc jsonb; v_cc bigint;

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
  v_dep := fees.link_deposit_keys(v_school);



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

    -- 0670: a refundable deposit head goes to a liability (Refundable deposits, 2160), never to fee income, and carries no GST
    if v_dep ? r.key and not exists (select 1 from fin.link_map m where m.org_id = v_org and m.link_key = 'campustwin_finance_fees' and m.source_key = r.key) then
      v_acct := fin._link_ensure_acct(v_org, '2160', 'Refundable deposits', '2000', 'liability', null);
    else
      v_acct := fin._link_acct(v_org, 'campustwin_finance_fees', r.key,

                  case when r.key like 'head:%' then '4100' when r.key = 'kind:transport' then '4110' when r.key = 'kind:mess' then '4120'

                       when r.key = 'kind:late_fee' then '4130' when r.key = 'concession' then '4100' else '4900' end, r.label);
    end if;
    v_rate := case when r.side = 'charge' and not (v_dep ? r.key) then fin._link_tax(v_org, 'campustwin_finance_fees', r.key) else 0 end;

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

revoke all on function fin._link_ensure_acct(uuid, text, text, text, text, text), fees.link_payment_info(bigint), fin.link_fee_paid(core.link_event),
  fees.link_fin_cheque_trg(), fin.link_fee_cheque_cleared(core.link_event), fees.link_application_info(bigint), fees.link_fin_application_trg(),
  fin.link_fee_application(core.link_event), fees.link_deposit_keys(bigint), fin.link_fee_invoice(core.link_event)
  from public, anon, authenticated, service_role;

select core.link_register_handler('fee.cheque_cleared', 'campustwin_finance_fees', 'finance', 'fin.link_fee_cheque_cleared');
select core.link_register_handler('fee.application_paid', 'campustwin_finance_fees', 'finance', 'fin.link_fee_application');

commit;

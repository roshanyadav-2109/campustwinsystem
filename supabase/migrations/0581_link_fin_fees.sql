-- 0581 Money links into Finance, part 2 (LINK-C): campustwin_finance_fees.
-- CampusTwin fees (the master) -> Finance receivables and receipts.
--   Source (CampusTwin): statement-level triggers on fees.fee_invoice, fees.fee_invoice_line and fees.fee_payment emit
--     fee.invoice_changed  once per invoice per transaction (key fee.invoice:<id>:<txid>): new invoices, instalments, late fees,
--                          concessions, waivers, mess bills (posted to fees as invoices), cancellations
--     fee.paid             once per payment row (key fee.paid:<id>): receipts and refunds (is_refund). Test payments never emit.
--     Each school's link switch is checked once per statement; off = nothing stored.
--   Read functions (CampusTwin owns them; Finance only calls them): fees.link_invoice_state, fees.link_payment_info,
--     fees.link_map_keys, fees.link_fee_day_totals, fees.link_invoice_nets, fees.link_backfill.
--   Target (Finance): fin.link_fee_invoice posts the DIFFERENCE between what CampusTwin bills now and what Finance holds for that
--     invoice (core.link_fin_fee_line): increases as a sales invoice (party = the student as payer, one item per fee head on its
--     mapped income ledger, GST split out of the amount when the head is mapped to a GST rate), decreases (waivers, concessions,
--     cancellation) as a credit note matched to the invoice. Reading the current state at delivery makes it convergent: a retried
--     older event can never undo a newer one, and a cancellation reverses everything still held.
--     fin.link_fee_paid posts a receipt (Dr cash/bank ledger by payment mode, Cr receivable, matched to the invoice) or, for a
--     refund, a payment to the student (Finance's approval rule applies: over the limit it waits for an approver).
--   Reconciliation: fin.link_fee_recon(books, from, to): per day CampusTwin collections and refunds vs Finance postings, and
--     every invoice whose CampusTwin amount differs from what Finance holds.
--   The older nightly sync (public.post_fees_to_finance, same organisation for both products) skips a campus whose link is on,
--     so nothing is posted twice; payments it already posted (fin_voucher_id > 0) are never posted again by the link.
-- Idempotent. Needs 0580.
begin;

select core.link_register('campustwin_finance_fees', 'campustwin', 'finance', 'Fees into Finance',
  'CampusTwin fee invoices, concessions, waivers, late fees, mess bills, receipts and refunds post to Finance as receivables and receipts. Choose the income ledger for each fee head in Finance > Settings > Linked postings.',
  '{}'::jsonb, 30::smallint);

-- What Finance holds for each CampusTwin invoice, per key (net of credit notes). Filled only by the handler.
create table if not exists core.link_fin_fee_line (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  invoice_id bigint not null,
  key        text not null,
  amount     numeric(15,2) not null default 0,
  updated_at timestamptz not null default now(),
  primary key (org_id, invoice_id, key)
);
alter table core.link_fin_fee_line enable row level security;
revoke all on core.link_fin_fee_line from public, anon, authenticated;

-- ------------------------------------------------------------ CampusTwin: read functions
-- The invoice as it stands: one entry per key. Charges are debits to the payer; 'concession' is a credit. Cancelled = no lines.
create or replace function fees.link_invoice_state(p_invoice bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('invoice_id', i.id, 'school_id', i.school_id, 'student_id', i.student_id,
    'payer', coalesce(st.full_name, 'Student ' || i.student_id) || coalesce(' (' || nullif(btrim(st.admission_no), '') || ')', ' (#' || i.student_id || ')'),
    'title', i.title, 'status', i.status, 'due_date', i.due_date,
    'created_on', (i.created_at at time zone 'Asia/Kolkata')::date,
    'lines', case when i.status = 'cancelled' then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object('key', k.key, 'label', k.label, 'side', k.side, 'amount', k.amount) order by k.key)
        from (select case when l.kind = 'charge' then 'head:' || l.fee_head_id
                          when l.kind = 'concession' then 'concession'
                          when l.kind = 'other' and exists (select 1 from ops.mess_bill mb where mb.fee_invoice_id = i.id) then 'kind:mess'
                          else 'kind:' || l.kind end as key,
                     min(case when l.kind = 'charge' then coalesce(h.name, 'Fee head ' || l.fee_head_id)
                              when l.kind = 'concession' then 'Concessions and scholarships'
                              when l.kind = 'late_fee' then 'Late fees' when l.kind = 'transport' then 'Transport fees'
                              when l.kind = 'other' and exists (select 1 from ops.mess_bill mb where mb.fee_invoice_id = i.id) then 'Mess bills'
                              else 'Other charges' end) as label,
                     case when l.kind = 'concession' then 'credit' else 'charge' end as side,
                     sum(l.amount) as amount
                from fees.fee_invoice_line l left join fees.fee_head h on h.id = l.fee_head_id
               where l.invoice_id = i.id and not l.waived and l.amount > 0
               group by 1, 3) k), '[]'::jsonb) end)
  from fees.fee_invoice i left join public.student st on st.id = i.student_id
  where i.id = p_invoice
$$;

create or replace function fees.link_payment_info(p_payment bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('payment_id', p.id, 'school_id', p.school_id, 'invoice_id', p.invoice_id, 'student_id', p.student_id,
    'payer', coalesce(st.full_name, 'Student ' || p.student_id) || coalesce(' (' || nullif(btrim(st.admission_no), '') || ')', ' (#' || p.student_id || ')'),
    'amount', p.amount, 'paid_on', p.paid_on, 'mode', p.mode, 'is_refund', coalesce(p.is_refund, false), 'is_test', coalesce(p.is_test, false),
    'receipt_no', p.receipt_no, 'reference', p.reference, 'legacy_posted', coalesce(p.fin_voucher_id, 0) > 0)
  from fees.fee_payment p left join public.student st on st.id = p.student_id
  where p.id = p_payment
$$;

-- The keys a campus can post, for the mapping screen.
create or replace function fees.link_map_keys(p_schools bigint[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(k order by k ->> 'group', k ->> 'label'), '[]'::jsonb) from (
    select jsonb_build_object('key', 'head:' || h.id, 'label', h.name || coalesce(' (' || s.name || ')', ''), 'group', 'Income: fee heads', 'default', '4100', 'tax', true) k
      from fees.fee_head h left join public.school s on s.id = h.school_id
     where h.school_id = any(p_schools) and coalesce(h.is_active, true)
    union all select jsonb_build_object('key', x.key, 'label', x.label, 'group', x.grp, 'default', x.code, 'tax', x.tax)
      from (values ('kind:transport', 'Transport fees', 'Income: other charges', '4110', true),
                   ('kind:mess', 'Mess bills', 'Income: other charges', '4120', true),
                   ('kind:late_fee', 'Late fees', 'Income: other charges', '4130', false),
                   ('kind:other', 'Other charges', 'Income: other charges', '4900', true),
                   ('concession', 'Concessions and scholarships (reduce income, or a scholarship expense ledger)', 'Concessions', '4100', false),
                   ('mode:cash', 'Received in cash', 'Money received into', '1110', false),
                   ('mode:upi', 'Received by UPI', 'Money received into', '1121', false),
                   ('mode:card', 'Received by card', 'Money received into', '1121', false),
                   ('mode:bank', 'Received by bank transfer', 'Money received into', '1121', false),
                   ('mode:cheque', 'Received by cheque', 'Money received into', '1121', false),
                   ('mode:online', 'Received online (payment gateway)', 'Money received into', '1121', false),
                   ('mode:loan', 'Paid by an education loan', 'Money received into', '1121', false)) x(key, label, grp, code, tax)) z
$$;

-- Collections and refunds per day for a campus (what the link is responsible for: not test payments, not ones the old nightly sync posted).
create or replace function fees.link_fee_day_totals(p_school bigint, p_from date, p_to date) returns table (day date, collected numeric, refunded numeric, n integer)
language sql stable security definer set search_path = '' as $$
  select p.paid_on, coalesce(sum(p.amount) filter (where not coalesce(p.is_refund, false)), 0), coalesce(sum(p.amount) filter (where coalesce(p.is_refund, false)), 0), count(*)::int
    from fees.fee_payment p
   where p.school_id = p_school and p.paid_on between p_from and p_to and not coalesce(p.is_test, false) and coalesce(p.fin_voucher_id, 0) = 0
   group by p.paid_on
$$;

-- Net billed per invoice created in the range (charges less concessions; cancelled = 0).
create or replace function fees.link_invoice_nets(p_school bigint, p_from date, p_to date) returns table (invoice_id bigint, net numeric, title text, created_on date)
language sql stable security definer set search_path = '' as $$
  select i.id, case when i.status = 'cancelled' then 0 else coalesce((select sum(case when l.kind = 'concession' then -l.amount else l.amount end)
                                                     from fees.fee_invoice_line l where l.invoice_id = i.id and not l.waived), 0) end,
         i.title, (i.created_at at time zone 'Asia/Kolkata')::date
    from fees.fee_invoice i
   where i.school_id = p_school and (i.created_at at time zone 'Asia/Kolkata')::date between p_from and p_to
$$;

-- ------------------------------------------------------------ CampusTwin: emitting
create or replace function fees.link_fin_emit_invoices(p_rows jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in
    select x.school_id, x.invoice_id from jsonb_to_recordset(p_rows) as x(school_id bigint, invoice_id bigint)
     where x.school_id is not null and x.invoice_id is not null
       and x.school_id in (select y.school_id from jsonb_to_recordset(p_rows) as y(school_id bigint) group by y.school_id
                            having core.link_on_school(y.school_id, 'campustwin_finance_fees'))
     group by x.school_id, x.invoice_id
  loop
    perform core.emit_link_event_school(r.school_id, 'campustwin', 'fee.invoice_changed', jsonb_build_object('invoice_id', r.invoice_id),
                                        'fee.invoice:' || r.invoice_id || ':' || txid_current());
  end loop;
end $$;

create or replace function fees.link_fin_line_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  if tg_op = 'DELETE' then
    select jsonb_agg(jsonb_build_object('school_id', school_id, 'invoice_id', invoice_id)) into v from old_rows;
  else
    select jsonb_agg(jsonb_build_object('school_id', school_id, 'invoice_id', invoice_id)) into v from new_rows;
  end if;
  if v is not null then perform fees.link_fin_emit_invoices(v); end if;
  return null;
exception when others then
  raise warning 'fees.link_fin_line_trg: %', sqlerrm;
  return null;
end $$;

create or replace function fees.link_fin_invoice_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  -- only status changes matter for an invoice row (its lines carry the money); totals recomputed by line triggers are covered there
  select jsonb_agg(jsonb_build_object('school_id', n.school_id, 'invoice_id', n.id)) into v
    from new_rows n join old_rows o on o.id = n.id where n.status is distinct from o.status and (n.status = 'cancelled' or o.status = 'cancelled');
  if v is not null then perform fees.link_fin_emit_invoices(v); end if;
  return null;
exception when others then
  raise warning 'fees.link_fin_invoice_trg: %', sqlerrm;
  return null;
end $$;

create or replace function fees.link_fin_payment_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in
    select n.id, n.school_id from new_rows n
     where not coalesce(n.is_test, false) and coalesce(n.fin_voucher_id, 0) = 0
       and n.school_id in (select school_id from new_rows group by school_id having core.link_on_school(school_id, 'campustwin_finance_fees'))
  loop
    perform core.emit_link_event_school(r.school_id, 'campustwin', 'fee.paid', jsonb_build_object('payment_id', r.id), 'fee.paid:' || r.id);
  end loop;
  return null;
exception when others then
  raise warning 'fees.link_fin_payment_trg: %', sqlerrm;
  return null;
end $$;

drop trigger if exists link_fin_line_ins on fees.fee_invoice_line;
drop trigger if exists link_fin_line_upd on fees.fee_invoice_line;
drop trigger if exists link_fin_line_del on fees.fee_invoice_line;
drop trigger if exists link_fin_invoice_upd on fees.fee_invoice;
drop trigger if exists link_fin_payment_ins on fees.fee_payment;
create trigger link_fin_line_ins after insert on fees.fee_invoice_line referencing new table as new_rows for each statement execute function fees.link_fin_line_trg();
create trigger link_fin_line_upd after update on fees.fee_invoice_line referencing new table as new_rows for each statement execute function fees.link_fin_line_trg();
create trigger link_fin_line_del after delete on fees.fee_invoice_line referencing old table as old_rows for each statement execute function fees.link_fin_line_trg();
create trigger link_fin_invoice_upd after update on fees.fee_invoice referencing new table as new_rows old table as old_rows for each statement execute function fees.link_fin_invoice_trg();
create trigger link_fin_payment_ins after insert on fees.fee_payment referencing new table as new_rows for each statement execute function fees.link_fin_payment_trg();

-- Existing records when the link is switched on: emit for invoices made and payments received on or after p_from (at most p_limit
-- of each per call; call again until both are 0). Keys are stable, so running it twice stores nothing new.
create or replace function fees.link_backfill(p_school bigint, p_from date, p_limit int default 1000) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n_inv int := 0; n_pay int := 0; v bigint; r record; v_lim int := least(greatest(coalesce(p_limit, 1000), 1), 2000);
begin
  if not core.link_on_school(p_school, 'campustwin_finance_fees') then return jsonb_build_object('invoices', 0, 'payments', 0, 'off', true); end if;
  for r in select i.id from fees.fee_invoice i
            where i.school_id = p_school and (i.created_at at time zone 'Asia/Kolkata')::date >= p_from
              and not exists (select 1 from core.link_event e where e.account_id = core.account_of_school(p_school) and e.source_product = 'campustwin'
                                and e.idempotency_key = 'fee.invoice:' || i.id || ':bf')
            order by i.id limit v_lim loop
    v := core.emit_link_event_school(p_school, 'campustwin', 'fee.invoice_changed', jsonb_build_object('invoice_id', r.id), 'fee.invoice:' || r.id || ':bf');
    if v is not null then n_inv := n_inv + 1; end if;
  end loop;
  for r in select p.id from fees.fee_payment p
            where p.school_id = p_school and p.paid_on >= p_from and not coalesce(p.is_test, false) and coalesce(p.fin_voucher_id, 0) = 0
              and not exists (select 1 from core.link_event e where e.account_id = core.account_of_school(p_school) and e.source_product = 'campustwin'
                                and e.idempotency_key = 'fee.paid:' || p.id)
            order by p.id limit v_lim loop
    v := core.emit_link_event_school(p_school, 'campustwin', 'fee.paid', jsonb_build_object('payment_id', r.id), 'fee.paid:' || r.id);
    if v is not null then n_pay := n_pay + 1; end if;
  end loop;
  return jsonb_build_object('invoices', n_inv, 'payments', n_pay);
end $$;

revoke all on function fees.link_invoice_state(bigint), fees.link_payment_info(bigint), fees.link_map_keys(bigint[]),
  fees.link_fee_day_totals(bigint, date, date), fees.link_invoice_nets(bigint, date, date), fees.link_fin_emit_invoices(jsonb),
  fees.link_fin_line_trg(), fees.link_fin_invoice_trg(), fees.link_fin_payment_trg(), fees.link_backfill(bigint, date, int)
  from public, anon, authenticated, service_role;

-- ------------------------------------------------------------ the older nightly sync steps aside for a linked campus
create function pg_temp._patch(p_sig regprocedure, p_find text, p_repl text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_sig), E'\r', ''); d2 text;
begin
  if position(p_repl in d) > 0 then return; end if;     -- already patched
  d2 := replace(d, p_find, p_repl);
  if d2 = d then raise exception 'patch did not apply to %', p_sig; end if;
  execute d2;
end $$;
select pg_temp._patch('public.post_fees_to_finance(bigint)', 'and fin.subscribed(s.org_id)',
  'and fin.subscribed(s.org_id) and not core.link_on_school(s.id, ''campustwin_finance_fees'')');

-- ------------------------------------------------------------ Finance: handlers
-- Tax-inclusive split: the taxable value whose GST (rounded like fin.post_voucher) adds back to the amount.
create or replace function fin._link_taxable(p_amount numeric, p_rate numeric) returns numeric
language plpgsql immutable set search_path = '' as $$
declare t0 numeric; t numeric; d int;
begin
  if coalesce(p_rate, 0) = 0 then return p_amount; end if;
  t0 := round(p_amount * 100 / (100 + p_rate), 2);
  foreach d in array array[0, -1, 1, -2, 2, -3, 3] loop
    t := t0 + d * 0.01;
    if t + round(t * p_rate / 100, 2) = p_amount then return t; end if;
  end loop;
  return t0;
end $$;

create or replace function fin.link_fee_invoice(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s jsonb; v_inv bigint := (p_event.payload ->> 'invoice_id')::bigint; v_school bigint; v_org uuid; v_party bigint; v_date date;
  v_items jsonb := '[]'::jsonb; v_credits jsonb := '[]'::jsonb; v_inv_total numeric := 0; v_cn_total numeric := 0;
  r record; v_acct bigint; v_rate numeric; v_res jsonb; v_res2 jsonb; v_first boolean; v_alloc jsonb; v_cc bigint;
begin
  s := fees.link_invoice_state(v_inv);
  if s is null then return jsonb_build_object('skipped', 'invoice not found'); end if;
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
end $$;

create or replace function fin.link_fee_paid(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p jsonb; v_school bigint; v_org uuid; v_party bigint; v_cash bigint; v_amt numeric; v_alloc jsonb; v_refund boolean; v_recv bigint;
begin
  p := fees.link_payment_info((p_event.payload ->> 'payment_id')::bigint);
  if p is null then return jsonb_build_object('skipped', 'payment not found'); end if;
  if (p ->> 'is_test')::boolean then return jsonb_build_object('skipped', 'test payment'); end if;
  if (p ->> 'legacy_posted')::boolean then return jsonb_build_object('skipped', 'already posted by the nightly fee sync'); end if;
  v_school := (p ->> 'school_id')::bigint;
  if core.account_of_school(v_school) is distinct from p_event.account_id then raise exception 'Payment is not in this institution'; end if;
  v_org := fin._link_books(p_event, 'school:' || v_school, core.link_fin_source_name('school:' || v_school));
  if v_org is null then return jsonb_build_object('skipped', 'no Finance books'); end if;
  v_amt := (p ->> 'amount')::numeric;
  v_refund := (p ->> 'is_refund')::boolean;
  v_party := fin._link_party(p_event.account_id, v_org, 'student:' || (p ->> 'student_id'), p ->> 'payer', 'customer');
  v_cash := fin._link_acct(v_org, 'campustwin_finance_fees', 'mode:' || (p ->> 'mode'), case when p ->> 'mode' = 'cash' then '1110' else '1121' end,
                           'Received by ' || (p ->> 'mode'));
  if not v_refund then
    select coalesce(jsonb_agg(jsonb_build_object('against_id', a.vid, 'amount', a.amt)), '[]'::jsonb) into v_alloc from (
      select z.vid, least(z.due, greatest(v_amt - coalesce(sum(z.due) over (order by z.vid rows between unbounded preceding and 1 preceding), 0), 0)) amt
        from (select l.voucher_id vid, fin.outstanding(l.voucher_id) due
                from core.link_fin_voucher l join fin.voucher v on v.id = l.voucher_id and v.status = 'posted' and v.kind = 'sales_invoice' and v.party_id = v_party
               where l.org_id = v_org and l.link_key = 'campustwin_finance_fees' and l.source_kind = 'fee_invoice' and l.source_id = p ->> 'invoice_id') z
       where z.due > 0) a where a.amt > 0;
    return fin.link_post(p_event, v_org, 'campustwin_finance_fees', 'fee_payment', p ->> 'payment_id', 'receipt', 'collected', v_amt,
      jsonb_build_object('kind', 'receipt', 'date', p ->> 'paid_on', 'party_id', v_party, 'cash_account_id', v_cash, 'amount', v_amt,
        'reference', left(coalesce(p ->> 'receipt_no', '') || coalesce(' / ' || nullif(p ->> 'reference', ''), ''), 80),
        'narration', left('Fee received from ' || (p ->> 'payer') || ' by ' || (p ->> 'mode') || ' (CampusTwin receipt ' || coalesce(p ->> 'receipt_no', p ->> 'payment_id') || ')', 500),
        'allocations', v_alloc));
  end if;
  -- a refund pays the student back out of the receivable (a journal: Dr receivable for the payer, Cr bank or cash). A journal that
  -- credits bank or cash meets Finance's payment approval rule, so a large refund waits for an approver.
  select receivable_account into v_recv from fin.settings where org_id = v_org;
  if v_recv is null then raise exception 'Choose the default receivable account in Finance settings, then press Retry.'; end if;
  return fin.link_post(p_event, v_org, 'campustwin_finance_fees', 'fee_payment', p ->> 'payment_id', 'refund', 'refunded', v_amt,
    jsonb_build_object('kind', 'journal', 'date', p ->> 'paid_on',
      'reference', left(coalesce(p ->> 'receipt_no', '') || coalesce(' / ' || nullif(p ->> 'reference', ''), ''), 80),
      'narration', left('Fee refund to ' || (p ->> 'payer') || ' by ' || (p ->> 'mode') || ' (CampusTwin ' || coalesce(p ->> 'receipt_no', p ->> 'payment_id') || ')', 500),
      'lines', jsonb_build_array(jsonb_build_object('account_id', v_recv, 'party_id', v_party, 'debit', v_amt, 'memo', 'Fee refund'),
                                 jsonb_build_object('account_id', v_cash, 'credit', v_amt, 'memo', 'Fee refund'))));
end $$;

revoke all on function fin._link_taxable(numeric, numeric), fin.link_fee_invoice(core.link_event), fin.link_fee_paid(core.link_event)
  from public, anon, authenticated, service_role;
select core.link_register_handler('fee.invoice_changed', 'campustwin_finance_fees', 'finance', 'fin.link_fee_invoice');
select core.link_register_handler('fee.paid', 'campustwin_finance_fees', 'finance', 'fin.link_fee_paid');

-- ------------------------------------------------------------ Finance: mapping keys, reconciliation, bringing in existing records
-- The campuses whose fee postings land in these books.
create or replace function fin._link_my_schools(p_org uuid) returns bigint[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(x), '{}') from core.account_schools(core.account_of_org(p_org)) x
   where core.link_fin_org(core.account_of_org(p_org), 'school:' || x) = p_org
$$;

-- Keys to map for one money link, with the current choice and the default ledger (0582-0584 add their keys here too).
create or replace function fin.link_map_keys(p_org uuid, p_link text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_keys jsonb := '[]'::jsonb;
begin
  if not coalesce(fin.has_role(p_org, 'viewer'), false) then return null; end if;
  if p_link = 'campustwin_finance_fees' then v_keys := fees.link_map_keys(fin._link_my_schools(p_org));
  elsif to_regprocedure('fin._link_keys_' || p_link || '(uuid)') is not null then
    execute format('select fin.%I($1)', '_link_keys_' || p_link) into v_keys using p_org;
  end if;
  return coalesce((select jsonb_agg(k || jsonb_build_object(
            'account_id', m.account_id, 'cost_centre_id', m.cost_centre_id, 'tax_rate', m.tax_rate,
            'default_account', (select a.id from fin.account a where a.org_id = p_org and a.code = k ->> 'default' and a.active and not a.is_group),
            'default_name', (select a.code || ' ' || a.name from fin.account a where a.org_id = p_org and a.code = k ->> 'default' and a.active and not a.is_group))
          order by ord)
     from jsonb_array_elements(v_keys) with ordinality t(k, ord)
     left join fin.link_map m on m.org_id = p_org and m.link_key = p_link and m.source_key = k ->> 'key'), '[]'::jsonb);
end $$;

create or replace function fin.link_fee_recon(p_org uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_schools bigint[] := fin._link_my_schools(p_org); v_from date := coalesce(p_from, fin.today() - 30); v_to date := coalesce(p_to, fin.today());
begin
  if not coalesce(fin.has_role(p_org, 'viewer'), false) then return null; end if;
  if v_to - v_from > 370 then v_from := v_to - 370; end if;
  return jsonb_build_object('from', v_from, 'to', v_to,
    'campuses', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name)) from public.school s where s.id = any(v_schools)), '[]'::jsonb),
    'days', coalesce((select jsonb_agg(jsonb_build_object('day', d.day, 'ct_collected', d.ctc, 'fin_collected', d.fc, 'ct_refunded', d.ctr, 'fin_refunded', d.fr,
                                                        'diff', (d.ctc - d.ctr) - (d.fc - d.fr)) order by d.day desc)
       from (select coalesce(c.day, f.day) as day, coalesce(c.collected, 0) ctc, coalesce(c.refunded, 0) ctr, coalesce(f.collected, 0) fc, coalesce(f.refunded, 0) fr
               from (select t.day, sum(t.collected) collected, sum(t.refunded) refunded
                       from unnest(v_schools) sid cross join lateral fees.link_fee_day_totals(sid, v_from, v_to) t group by t.day) c
               full join (select l.doc_date as day, sum(l.amount) filter (where l.measure = 'collected') collected, sum(l.amount) filter (where l.measure = 'refunded') refunded
                            from core.link_fin_voucher l join fin.voucher v on v.id = l.voucher_id and v.status = 'posted'
                           where l.org_id = p_org and l.link_key = 'campustwin_finance_fees' and l.source_kind = 'fee_payment' and l.doc_date between v_from and v_to
                           group by l.doc_date) f on f.day = c.day) d), '[]'::jsonb),
    'invoices', coalesce((select jsonb_agg(jsonb_build_object('invoice_id', x.invoice_id, 'title', x.title, 'created_on', x.created_on,
                                                            'ct_net', x.net, 'fin_net', x.fin, 'diff', x.net - x.fin) order by x.created_on desc, x.invoice_id desc)
       from (select n.invoice_id, n.title, n.created_on, n.net,
                    coalesce((select sum(case when f.key = 'concession' then -f.amount else f.amount end) from core.link_fin_fee_line f
                               where f.org_id = p_org and f.invoice_id = n.invoice_id), 0) fin
               from unnest(v_schools) sid cross join lateral fees.link_invoice_nets(sid, v_from, v_to) n) x
      where x.net <> x.fin limit 200), '[]'::jsonb),
    'waiting', (select count(*) from core.link_fin_voucher l join fin.voucher v on v.id = l.voucher_id and v.status = 'draft'
                 where l.org_id = p_org and l.link_key = 'campustwin_finance_fees'),
    'unsent', (select count(*) from core.link_event e where e.account_id = core.account_of_org(p_org) and e.kind in ('fee.invoice_changed', 'fee.paid')
                 and e.school_id = any(v_schools) and e.status in ('pending', 'dead')));
end $$;

-- Bring in existing fee records from a date (Finance head). At most 1,000 invoices and 1,000 payments per call per campus.
create or replace function fin.link_fee_backfill(p_org uuid, p_from date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_out jsonb := '[]'::jsonb; sid bigint;
begin
  if not fin._link_manage(p_org) then raise exception 'Only the Finance head can bring in existing records'; end if;
  if p_from is null or p_from < fin.today() - 800 then raise exception 'Choose a start date within the last two years'; end if;
  if not core.link_on_org(p_org, 'campustwin_finance_fees') then raise exception 'Switch the fees link on first'; end if;
  foreach sid in array fin._link_my_schools(p_org) loop
    v_out := v_out || jsonb_build_object('campus', sid, 'sent', fees.link_backfill(sid, p_from, 1000));
  end loop;
  return v_out;
end $$;

revoke all on function fin._link_my_schools(uuid) from public, anon, authenticated, service_role;
revoke all on function fin.link_map_keys(uuid, text), fin.link_fee_recon(uuid, date, date), fin.link_fee_backfill(uuid, date) from public, anon;
grant execute on function fin.link_map_keys(uuid, text), fin.link_fee_recon(uuid, date, date), fin.link_fee_backfill(uuid, date) to authenticated;

commit;
notify pgrst, 'reload schema';

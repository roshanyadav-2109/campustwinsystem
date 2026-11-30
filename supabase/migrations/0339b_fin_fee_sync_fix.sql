-- Eternity Finance review fixes, part 2 (0339b): the nightly CampusTwin -> Finance fee posting (H4).
-- public.post_fees_to_finance (cron fees-finance-nightly) used to stop the whole run when one school failed. Now, per school and per day:
--   * an organisation that is read-only (trial or plan ended) is skipped, its payments wait;
--   * a locked or closed month is not a failure: the entry is dated into the first open day on or after the payment date;
--   * any other failure (an inactive or group account, no 1110/1121/4100 ...) is written to fin.fee_sync_error, shown to the Finance Head on
--     the home screen, and the run goes on with the next day and the next school. A later success clears the record.
-- Signature, integer result and the cron command are unchanged. The body is the LIVE definition, changed.
begin;

create table if not exists fin.fee_sync_error (
  school_id  bigint not null,
  paid_on    date not null default date '1900-01-01',      -- 1900-01-01 = the whole school, not one day
  org_id     uuid not null references core.organisation(id) on delete cascade,
  message    text not null,
  tries      integer not null default 1,
  first_at   timestamptz not null default now(),
  last_at    timestamptz not null default now(),
  resolved_at timestamptz,
  primary key (school_id, paid_on)
);
create index if not exists fee_sync_error_org on fin.fee_sync_error (org_id) where resolved_at is null;
alter table fin.fee_sync_error enable row level security;
drop policy if exists fee_sync_error_read on fin.fee_sync_error;
create policy fee_sync_error_read on fin.fee_sync_error for select to authenticated
  using (fin.has_role(org_id, 'finance_head') or fin.has_role(org_id, 'owner') or fin.has_role(org_id, 'auditor'));
revoke all on fin.fee_sync_error from public, anon;
grant select on fin.fee_sync_error to authenticated;

-- The system writes here even when the organisation is read-only: the write guard that every fin table gets would stop it
-- (and the nightly run with it), so this table has none.
drop trigger if exists write_guard on fin.fee_sync_error;

create or replace function fin._fee_sync_fail(p_school bigint, p_org uuid, p_paid_on date, p_msg text) returns void
language sql security definer set search_path = '' as $$
  insert into fin.fee_sync_error (school_id, paid_on, org_id, message)
  values (p_school, coalesce(p_paid_on, date '1900-01-01'), p_org, left(p_msg, 500))
  on conflict (school_id, paid_on) do update set message = excluded.message, tries = fin.fee_sync_error.tries + 1, last_at = now(), resolved_at = null
$$;
create or replace function fin._fee_sync_ok(p_school bigint, p_paid_on date) returns void
language sql security definer set search_path = '' as $$
  update fin.fee_sync_error set resolved_at = now() where school_id = p_school and resolved_at is null and (p_paid_on is null or paid_on in (p_paid_on, date '1900-01-01'))
$$;

-- The first day on or after p_from that is not locked (books_locked_until) and whose month is open; null when none is found within three years.
create or replace function fin._first_open_date(p_org uuid, p_from date) returns date
language plpgsql stable security definer set search_path = '' as $$
declare lk date; d date := p_from; st text; i int;
begin
  select books_locked_until into lk from fin.settings where org_id = p_org;
  for i in 0..36 loop
    if lk is not null and d <= lk then d := lk + 1; end if;
    select status into st from fin.period where org_id = p_org and month = date_trunc('month', d)::date;
    if st is null or st = 'open' then return d; end if;
    d := (date_trunc('month', d) + interval '1 month')::date;
  end loop;
  return null;
end $$;
revoke all on function fin._fee_sync_fail(bigint, uuid, date, text), fin._fee_sync_ok(bigint, date), fin._first_open_date(uuid, date) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.post_fees_to_finance(p_school bigint DEFAULT NULL::bigint)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  sc record; d record; v_org uuid; v_cash bigint; v_bank bigint; v_fee bigint; v_bus bigint;
  v_vid bigint; v_n int := 0; v_line int; v_date date; v_fee_amt numeric;
begin
  if auth.uid() is not null then raise exception 'Fee posting runs automatically'; end if;
  perform set_config('fin.system', '1', true);
  for sc in
    select s.id, s.org_id from public.school s
    where s.org_id is not null and (p_school is null or s.id = p_school)
      and fin.subscribed(s.org_id) and exists (select 1 from fin.settings x where x.org_id = s.org_id)
      and exists (select 1 from public.fee_payment p where p.school_id = s.id and p.fin_voucher_id is null)
  loop
   begin
    v_org := sc.org_id;
    -- read-only after the trial or plan: skip; the payments wait and post when the books are writable again
    if not fin.writable(v_org) then continue; end if;
    select id into v_cash from fin.account where org_id = v_org and code = '1110';
    select id into v_bank from fin.account where org_id = v_org and code = '1121';
    select id into v_fee  from fin.account where org_id = v_org and code = '4100';
    select id into v_bus  from fin.account where org_id = v_org and code = '4110';
    if v_cash is null or v_bank is null or v_fee is null then
      perform fin._fee_sync_fail(sc.id, v_org, null, 'The fee accounts 1110, 1121 and 4100 are missing from the chart of accounts');
      continue;
    end if;
    v_bus := coalesce(v_bus, v_fee);

    for d in
      with p as (
        select p.id, p.paid_on, p.mode, (case when p.is_refund then -1 else 1 end) * p.amount amt,
               -- the transport part of a payment, in proportion to the invoice
               case when i.amount > 0 then (case when p.is_refund then -1 else 1 end) * p.amount *
                 coalesce((select sum(l.amount) from public.fee_invoice_line l where l.invoice_id = i.id and l.kind = 'transport' and not l.waived), 0) / i.amount
               else 0 end bus_amt
        from public.fee_payment p join public.fee_invoice i on i.id = p.invoice_id
        where p.school_id = sc.id and p.fin_voucher_id is null
          and p.created_at < date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'
      )
      select paid_on, array_agg(id) ids,
             round(sum(amt) filter (where mode = 'cash'), 2) cash_amt,
             round(sum(amt) filter (where mode <> 'cash'), 2) bank_amt,
             round(sum(bus_amt), 2) bus_amt, round(sum(amt), 2) total
      from p group by paid_on order by paid_on
    loop
     begin
      if coalesce(d.total, 0) = 0 and coalesce(d.cash_amt, 0) = 0 and coalesce(d.bank_amt, 0) = 0 then
        update public.fee_payment set fin_voucher_id = 0 where id = any(d.ids);
        continue;
      end if;
      -- a locked or closed month is not a failure: date the entry into the first open day on or after the payment date
      v_date := fin._first_open_date(v_org, d.paid_on);
      if v_date is null then raise exception 'No open period to post into'; end if;
      if v_date > (now() at time zone 'Asia/Kolkata')::date then
        v_date := (now() at time zone 'Asia/Kolkata')::date;
        perform fin._period_check(v_org, v_date);
      end if;
      perform set_config('fin.internal', '1', true);
      insert into fin.voucher (org_id, kind, date, narration, status, created_by)
      values (v_org, 'journal', v_date, 'Fee collections from CampusTwin for ' || to_char(d.paid_on, 'DD/MM/YYYY'), 'draft', null)
      returning id into v_vid;
      perform set_config('fin.internal', '0', true);
      v_line := 0;
      -- debit (or credit, for net refunds) the cash and bank accounts
      if coalesce(d.cash_amt, 0) <> 0 then
        v_line := v_line + 1;
        insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit, credit, memo)
        values (v_org, v_vid, v_line, v_cash, greatest(d.cash_amt, 0), greatest(-d.cash_amt, 0), 'Fees received in cash');
      end if;
      if coalesce(d.bank_amt, 0) <> 0 then
        v_line := v_line + 1;
        insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit, credit, memo)
        values (v_org, v_vid, v_line, v_bank, greatest(d.bank_amt, 0), greatest(-d.bank_amt, 0), 'Fees received by UPI, card, bank or cheque');
      end if;
      -- credit income, split between fees and transport
      if coalesce(d.bus_amt, 0) <> 0 and v_bus <> v_fee then
        v_line := v_line + 1;
        insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit, credit, memo)
        values (v_org, v_vid, v_line, v_bus, greatest(-d.bus_amt, 0), greatest(d.bus_amt, 0), 'Transport fees');
      end if;
      v_fee_amt := d.total - (case when v_bus <> v_fee then coalesce(d.bus_amt, 0) else 0 end);
      if v_fee_amt <> 0 then
        v_line := v_line + 1;
        insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit, credit, memo)
        values (v_org, v_vid, v_line, v_fee, greatest(-v_fee_amt, 0), greatest(v_fee_amt, 0), 'School fees');
      end if;
      perform fin.post_voucher(v_vid);
      update public.fee_payment set fin_voucher_id = v_vid where id = any(d.ids);
      v_n := v_n + 1;
      perform fin._fee_sync_ok(sc.id, d.paid_on);
     exception when others then
      -- this day failed (rolled back to here); note why and go on with the next day
      perform fin._fee_sync_fail(sc.id, v_org, d.paid_on, sqlerrm);
     end;
    end loop;
   exception when others then
    perform fin._fee_sync_fail(sc.id, sc.org_id, null, sqlerrm);
   end;
  end loop;
  perform set_config('fin.system', '0', true);
  return v_n;
end $function$;

notify pgrst, 'reload schema';
commit;

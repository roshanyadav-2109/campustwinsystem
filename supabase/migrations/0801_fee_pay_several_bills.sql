-- 0801 One payment across several bills at the fee counter (owner decision 1, 08-campustwin-office.md).
-- The cashier enters one amount; it is split oldest due first (due date, then bill number), the split can be changed before
-- saving, and the payment gets ONE combined receipt number listing every bill it paid.
--
-- Books stay as they are: each bill still gets its own fees.fee_payment row with its own R- number from the existing series
-- (fee_payment_before_insert), so settling, the Finance link (one fee.paid event per row), receipt cancel, cheque bounce and
-- the reconciliation (0679/0696) work unchanged. The combined number ("RC-<year>-000001", same year series setting as R-)
-- lives in fees.receipt_group, and each row points to it (fee_payment.group_id).
--
-- public.fee_pay_bills is SECURITY INVOKER on purpose (like 0780): the rows are inserted as the signed-in cashier, so
-- fees.payment_guard runs exactly as for a single payment (balance per bill, closed counter day, back-dating rule,
-- received_by). A SECURITY DEFINER function would skip that guard. The numbering and the group row are made by a small
-- SECURITY DEFINER helper; a BEFORE INSERT trigger makes sure a row can only join a group made in the same transaction
-- for the same student, date and mode.
-- Overpayment: there is no advance/credit-on-account rule today (student credit only arises from later concessions), so an
-- amount above the student's total open balance is refused.
-- Cheque or DD across several bills: Bounced/Cleared on any one line acts on every line of that combined receipt, and a
-- bounce charge is added once (to the first bill).

begin;

create table if not exists fees.receipt_group (
  id bigint generated always as identity primary key,
  school_id bigint not null default public.current_school_id() references public.school(id),
  receipt_no text not null,
  student_id bigint not null references public.student(id) on delete cascade,
  amount numeric(12, 2) not null check (amount > 0),
  paid_on date not null,
  mode text not null,
  reference text check (reference is null or char_length(reference) <= 80),
  note text check (note is null or char_length(note) <= 300),
  received_by bigint references public.staff(id) on delete set null,
  created_at timestamptz not null default now(),
  txid bigint not null default txid_current(),
  unique (school_id, receipt_no)
);
create index if not exists receipt_group_student on fees.receipt_group (student_id);
alter table fees.receipt_group enable row level security;
drop policy if exists tenant_isolation on fees.receipt_group;
create policy tenant_isolation on fees.receipt_group as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists receipt_group_read on fees.receipt_group;
-- the same people who can read the receipts themselves (fee_payment_read)
create policy receipt_group_read on fees.receipt_group for select to authenticated
  using ((select (app.is_office() or app.is_finance() or (app.is_admin_scope() and public.is_higher_ed(public.current_school_id()))))
         or student_id in (select app.my_owned_students()));
drop policy if exists management_read on fees.receipt_group;
create policy management_read on fees.receipt_group for select to authenticated using ((select app.is_management()));
revoke all on fees.receipt_group from public, anon;
grant select on fees.receipt_group to authenticated;

alter table fees.fee_payment add column if not exists group_id bigint references fees.receipt_group(id) on delete restrict;
create index if not exists fee_payment_group on fees.fee_payment (group_id) where group_id is not null;

-- A row may join a group only if the group was made in this same transaction, for the same student, date and mode.
create or replace function fees.receipt_group_guard()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare g fees.receipt_group;
begin
  if new.group_id is null then return new; end if;
  select * into g from fees.receipt_group where id = new.group_id;
  if g.id is null or g.school_id <> new.school_id or g.student_id is distinct from new.student_id
     or g.txid <> txid_current() or g.paid_on is distinct from new.paid_on or g.mode is distinct from new.mode
     or coalesce(new.is_refund, false) or coalesce(new.kind, 'payment') <> 'payment' then
    raise exception 'This line does not belong to that combined receipt' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function fees.receipt_group_guard() from public, anon, authenticated;
-- named to run after trg_fee_payment_before_insert (which fills in student_id)
drop trigger if exists trg_z_receipt_group_guard on fees.fee_payment;
create trigger trg_z_receipt_group_guard before insert on fees.fee_payment for each row execute function fees.receipt_group_guard();

-- The combined receipt: number and row (office/finance only). Same year series as the R- receipts (fees settings).
create or replace function fees._receipt_group_new(p_student bigint, p_amount numeric, p_mode text, p_paid_on date, p_reference text, p_note text)
returns fees.receipt_group
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_prefix text; v_last int; v_y int; g fees.receipt_group;
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office can record payments' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.student s where s.id = p_student and s.school_id = v_school) then
    raise exception 'That student could not be found' using errcode = 'P0001';
  end if;
  if (fees.settings_of(v_school)).receipt_series = 'calendar' then
    v_prefix := to_char(p_paid_on, 'YYYY');
  else
    v_y := extract(year from p_paid_on)::int - case when extract(month from p_paid_on) < 4 then 1 else 0 end;
    v_prefix := v_y || '-' || lpad(((v_y + 1) % 100)::text, 2, '0');
  end if;
  v_prefix := 'RC-' || v_prefix || '-';
  perform pg_advisory_xact_lock(hashtextextended('fee_receipt_group:' || v_school || ':' || v_prefix, 0));
  select coalesce(max(substr(r.receipt_no, length(v_prefix) + 1)::int), 0) into v_last
    from fees.receipt_group r
   where r.school_id = v_school and r.receipt_no like v_prefix || '%' and substr(r.receipt_no, length(v_prefix) + 1) ~ '^[0-9]{1,9}$';
  insert into fees.receipt_group (school_id, receipt_no, student_id, amount, paid_on, mode, reference, note, received_by)
  values (v_school, v_prefix || lpad((v_last + 1)::text, 6, '0'), p_student, round(p_amount, 2), p_paid_on, p_mode,
          nullif(btrim(p_reference), ''), nullif(btrim(p_note), ''), app.my_staff_id())
  returning * into g;
  return g;
end $$;
revoke all on function fees._receipt_group_new(bigint, numeric, text, date, text, text) from public, anon;
grant execute on function fees._receipt_group_new(bigint, numeric, text, date, text, text) to authenticated;

-- How an amount is split over a student's open bills, oldest due first (due date, then bill). Row rules apply (invoker).
create or replace function public.fee_split_oldest_first(p_student bigint, p_amount numeric)
returns table (invoice_id bigint, title text, due_date date, balance numeric, amount numeric)
language sql stable security invoker set search_path = '' as $$
  with open_bills as (
    select i.id, i.title, i.due_date, round(i.amount - i.paid_amount, 2) as bal
      from fees.fee_invoice i
     where i.student_id = p_student and i.status in ('due', 'part') and i.amount - i.paid_amount > 0),
  run as (
    select b.*, coalesce(sum(b.bal) over (order by b.due_date, b.id rows between unbounded preceding and 1 preceding), 0) as before
      from open_bills b)
  select r.id, r.title, r.due_date, r.bal, greatest(0, least(r.bal, round(p_amount, 2) - r.before))
    from run r order by r.due_date, r.id;
$$;
revoke all on function public.fee_split_oldest_first(bigint, numeric) from public, anon;
grant execute on function public.fee_split_oldest_first(bigint, numeric) to authenticated;

-- Record one payment over several bills. p_split: [{invoice_id, amount}] as shown (and maybe changed) on screen;
-- null = oldest due first. All lines are saved, or none.
create or replace function public.fee_pay_bills(p_student bigint, p_amount numeric, p_mode text, p_paid_on date,
  p_reference text default null, p_note text default null, p_split jsonb default null)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare v_total numeric; v_sum numeric; v_split jsonb; g fees.receipt_group; r record; v_no text; v_id bigint; v_lines jsonb := '[]'::jsonb; n int := 0;
begin
  if p_amount is null or round(p_amount, 2) <= 0 then raise exception 'Enter an amount greater than zero' using errcode = 'P0001'; end if;
  if p_mode is null or p_mode not in ('cash', 'upi', 'card', 'bank', 'cheque', 'dd', 'loan') then
    raise exception 'Choose how the money was paid' using errcode = 'P0001';
  end if;
  select coalesce(sum(i.amount - i.paid_amount), 0) into v_total
    from fees.fee_invoice i where i.student_id = p_student and i.status in ('due', 'part');
  if v_total <= 0 then raise exception 'This student has nothing to pay' using errcode = 'P0001'; end if;
  if round(p_amount, 2) > round(v_total, 2) then
    raise exception 'This is more than the total due of Rs %. Take only what is due', to_char(v_total, 'FM99,99,99,990.00') using errcode = 'P0001';
  end if;

  if p_split is null then
    select coalesce(jsonb_agg(jsonb_build_object('invoice_id', s.invoice_id, 'amount', s.amount) order by s.due_date, s.invoice_id), '[]'::jsonb)
      into v_split from public.fee_split_oldest_first(p_student, p_amount) s where s.amount > 0;
  else
    if jsonb_typeof(p_split) <> 'array' or jsonb_array_length(p_split) = 0 or jsonb_array_length(p_split) > 100 then
      raise exception 'Choose the bills to pay' using errcode = 'P0001';
    end if;
    begin
      select coalesce(jsonb_agg(jsonb_build_object('invoice_id', x.invoice_id, 'amount', round(x.amount, 2))), '[]'::jsonb) into v_split
        from jsonb_to_recordset(p_split) as x(invoice_id bigint, amount numeric)
       where round(coalesce(x.amount, 0), 2) <> 0;
    exception when invalid_text_representation or numeric_value_out_of_range then
      raise exception 'Check the amounts in the split' using errcode = 'P0001';
    end;
    if exists (select 1 from jsonb_to_recordset(v_split) as x(invoice_id bigint, amount numeric) where x.amount < 0 or x.invoice_id is null) then
      raise exception 'An amount cannot be negative' using errcode = 'P0001';
    end if;
    if (select count(*) <> count(distinct x.invoice_id) from jsonb_to_recordset(v_split) as x(invoice_id bigint, amount numeric)) then
      raise exception 'A bill is listed twice' using errcode = 'P0001';
    end if;
    -- every bill must be an open bill of this student
    if exists (select 1 from jsonb_to_recordset(v_split) as x(invoice_id bigint, amount numeric)
                where not exists (select 1 from fees.fee_invoice i where i.id = x.invoice_id and i.student_id = p_student and i.status in ('due', 'part'))) then
      raise exception 'A bill in the split is not an open bill of this student' using errcode = 'P0001';
    end if;
  end if;
  select coalesce(sum(x.amount), 0), count(*) into v_sum, n from jsonb_to_recordset(v_split) as x(invoice_id bigint, amount numeric);
  if n = 0 then raise exception 'Choose the bills to pay' using errcode = 'P0001'; end if;
  if round(v_sum, 2) <> round(p_amount, 2) then
    raise exception 'The split adds up to Rs %, not Rs %', to_char(v_sum, 'FM99,99,99,990.00'), to_char(p_amount, 'FM99,99,99,990.00') using errcode = 'P0001';
  end if;

  g := fees._receipt_group_new(p_student, p_amount, p_mode, p_paid_on, p_reference, p_note);
  -- one row per bill, oldest first; each goes through fees.payment_guard as the cashier
  for r in select x.invoice_id, x.amount, i.title, i.due_date
             from jsonb_to_recordset(v_split) as x(invoice_id bigint, amount numeric) join fees.fee_invoice i on i.id = x.invoice_id
            order by i.due_date, i.id loop
    insert into fees.fee_payment (invoice_id, amount, paid_on, mode, reference, note, group_id)
    values (r.invoice_id, r.amount, p_paid_on, p_mode, nullif(btrim(p_reference), ''), nullif(btrim(p_note), ''), g.id)
    returning id, receipt_no into v_id, v_no;
    v_lines := v_lines || jsonb_build_object('invoice_id', r.invoice_id, 'payment_id', v_id, 'receipt_no', v_no,
                                             'title', r.title, 'due_date', r.due_date, 'amount', r.amount);
  end loop;
  return jsonb_build_object('receipt_no', g.receipt_no, 'group_id', g.id, 'amount', g.amount, 'lines', v_lines);
end $$;
revoke all on function public.fee_pay_bills(bigint, numeric, text, date, text, text, jsonb) from public, anon;
grant execute on function public.fee_pay_bills(bigint, numeric, text, date, text, text, jsonb) to authenticated;

-- Cheque/DD over several bills: Bounced on one line bounces every line of the combined receipt, charge once (first bill).
-- A receipt that is not part of a combined one goes straight to fee_cheque_bounce, as before.
create or replace function public.fee_cheque_bounce_group(p_payment bigint, p_reason text, p_charge numeric default 0)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_group bigint; r record; v_first boolean := true; v_res jsonb; n int := 0;
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office can record a bounced cheque' using errcode = 'P0001'; end if;
  select p.group_id into v_group from fees.fee_payment p where p.id = p_payment and p.school_id = public.current_school_id();
  if v_group is null then return public.fee_cheque_bounce(p_payment, p_reason, p_charge); end if;
  for r in select p.id from fees.fee_payment p
            where p.group_id = v_group and p.kind = 'payment' and p.status = 'valid' and p.mode in ('cheque', 'dd') order by p.id loop
    v_res := public.fee_cheque_bounce(r.id, p_reason, case when v_first then p_charge else 0 end);
    v_first := false; n := n + 1;
  end loop;
  return coalesce(v_res, '{}'::jsonb) || jsonb_build_object('lines', n);
end $$;
revoke all on function public.fee_cheque_bounce_group(bigint, text, numeric) from public, anon;
grant execute on function public.fee_cheque_bounce_group(bigint, text, numeric) to authenticated;

create or replace function public.fee_cheque_cleared_group(p_payment bigint, p_on date default null)
returns integer
language plpgsql security definer set search_path = '' as $$
declare v_group bigint; r record; n int := 0;
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office can mark cheques' using errcode = 'P0001'; end if;
  select p.group_id into v_group from fees.fee_payment p where p.id = p_payment and p.school_id = public.current_school_id();
  if v_group is null then perform public.fee_cheque_cleared(p_payment, p_on); return 1; end if;
  for r in select p.id from fees.fee_payment p
            where p.group_id = v_group and p.kind = 'payment' and p.status = 'valid' and p.mode in ('cheque', 'dd')
              and p.cheque_status = 'received' order by p.id loop
    perform public.fee_cheque_cleared(r.id, p_on);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.fee_cheque_cleared_group(bigint, date) from public, anon;
grant execute on function public.fee_cheque_cleared_group(bigint, date) to authenticated;

commit;

notify pgrst, 'reload schema';

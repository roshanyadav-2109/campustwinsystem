-- 0648 Fees: cashier day close and the cashier / accounts split. Staff marked "collects only" (per school, set by the
-- principal or finance head) can record payments but not refund, cancel, waive, give concessions, move credit, record a
-- bounce or sponsor shares: those stay with the accounts office (and its approvals). Each cashier closes the day: the
-- system totals of what they entered that day against the cash counted; the difference is kept; a closed day takes no
-- more counter payments from that cashier until the principal or finance head reopens it with a reason.
-- Conditions check 03-fees-money.md, section 5.

create table if not exists fees.fee_cashier (
  school_id bigint not null references public.school(id) on delete cascade,
  staff_id bigint not null,
  added_by bigint, added_at timestamptz not null default now(),
  primary key (school_id, staff_id)
);
alter table fees.fee_cashier enable row level security;
drop policy if exists fee_cashier_read on fees.fee_cashier;
create policy fee_cashier_read on fees.fee_cashier for select to authenticated
  using (school_id = (select public.current_school_id()) and (select app.is_finance() or app.is_admin_scope() or app.is_management()));
revoke all on fees.fee_cashier from anon, authenticated;
grant select on fees.fee_cashier to authenticated;
drop trigger if exists trg_log_change on fees.fee_cashier;
create trigger trg_log_change after insert or delete or update on fees.fee_cashier for each row execute function public.log_change('Fee cashier');

create or replace function fees.is_cashier_only()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from fees.fee_cashier c where c.school_id = public.current_school_id() and c.staff_id = app.my_staff_id())
     and not fees.is_approver();
$$;
revoke all on function fees.is_cashier_only() from public, anon;
grant execute on function fees.is_cashier_only() to authenticated;

create or replace function public.fee_set_cashier_only(p_staff bigint, p_on boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if not fees.is_approver() then raise exception 'Only the principal or the finance head can change this'; end if;
  if not exists (select 1 from public.staff s where s.id = p_staff and s.school_id = v_school) then raise exception 'Choose a staff member'; end if;
  if p_on then
    insert into fees.fee_cashier (school_id, staff_id, added_by) values (v_school, p_staff, app.my_staff_id()) on conflict do nothing;
  else
    delete from fees.fee_cashier where school_id = v_school and staff_id = p_staff;
  end if;
end $$;

create table if not exists fees.cash_day (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  staff_id bigint not null,
  day date not null,
  system_cash numeric(12,2) not null, system_other numeric(12,2) not null, receipts integer not null,
  counted_cash numeric(12,2) not null check (counted_cash >= 0),
  difference numeric(12,2) generated always as (counted_cash - system_cash) stored,
  note text check (note is null or char_length(note) <= 300),
  status text not null default 'closed' check (status in ('closed', 'reopened')),
  closed_at timestamptz not null default now(), reopened_by bigint, reopened_at timestamptz,
  reopen_reason text check (reopen_reason is null or char_length(reopen_reason) <= 300),
  unique (school_id, staff_id, day)
);
alter table fees.cash_day enable row level security;
drop policy if exists cash_day_read on fees.cash_day;
create policy cash_day_read on fees.cash_day for select to authenticated
  using (school_id = (select public.current_school_id())
         and (staff_id = (select app.my_staff_id()) or (select app.is_finance() or app.is_admin_scope() or app.is_management())));
revoke all on fees.cash_day from anon, authenticated;
grant select on fees.cash_day to authenticated;
drop trigger if exists trg_log_change on fees.cash_day;
create trigger trg_log_change after insert or delete or update on fees.cash_day for each row execute function public.log_change('Cash day close');

-- what this cashier entered on a day (by entry time, India), net of refunds and reversals they entered
create or replace function fees._my_day(p_school bigint, p_staff bigint, p_day date)
returns table(cash numeric, other numeric, receipts integer) language sql stable security definer set search_path = '' as $$
  select coalesce(round(sum(case when p.is_refund then -p.amount else p.amount end) filter (where p.mode = 'cash'), 2), 0),
         coalesce(round(sum(case when p.is_refund then -p.amount else p.amount end) filter (where p.mode not in ('cash', 'credit', 'online')), 2), 0),
         count(*) filter (where p.mode not in ('credit', 'online'))::int
    from fees.fee_payment p
   where p.school_id = p_school and p.received_by = p_staff and not coalesce(p.is_test, false)
     and (p.created_at at time zone 'Asia/Kolkata')::date = p_day;
$$;
revoke all on function fees._my_day(bigint, bigint, date) from public, anon, authenticated;

create or replace function public.fee_my_day(p_day date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_day date := coalesce(p_day, (now() at time zone 'Asia/Kolkata')::date); t record; c fees.cash_day;
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office can see this'; end if;
  select * into t from fees._my_day(public.current_school_id(), app.my_staff_id(), v_day);
  select * into c from fees.cash_day where school_id = public.current_school_id() and staff_id = app.my_staff_id() and day = v_day;
  return jsonb_build_object('day', v_day, 'cash', t.cash, 'other', t.other, 'receipts', t.receipts,
    'closed', c.status = 'closed', 'counted', c.counted_cash, 'difference', c.difference, 'close_id', c.id);
end $$;

create or replace function public.fee_day_close(p_day date, p_counted numeric, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_staff bigint := app.my_staff_id(); t record; v_id bigint;
begin
  if not coalesce(app.is_finance(), false) or v_staff is null then raise exception 'Only the office can close a collection day'; end if;
  if p_day is null or p_day > (now() at time zone 'Asia/Kolkata')::date then raise exception 'That day has not happened yet'; end if;
  if p_counted is null or p_counted < 0 then raise exception 'Enter the cash counted'; end if;
  select * into t from fees._my_day(v_school, v_staff, p_day);
  if round(p_counted, 2) <> t.cash and char_length(btrim(coalesce(p_note, ''))) < 3 then
    raise exception 'The cash counted differs from the system by Rs %. Write a note on the difference', to_char(round(p_counted, 2) - t.cash, 'FM99,99,99,990.00');
  end if;
  insert into fees.cash_day (school_id, staff_id, day, system_cash, system_other, receipts, counted_cash, note)
  values (v_school, v_staff, p_day, t.cash, t.other, t.receipts, round(p_counted, 2), nullif(btrim(p_note), ''))
  on conflict (school_id, staff_id, day) do update set system_cash = excluded.system_cash, system_other = excluded.system_other,
    receipts = excluded.receipts, counted_cash = excluded.counted_cash, note = excluded.note, status = 'closed', closed_at = now()
    where fees.cash_day.status = 'reopened'
  returning id into v_id;
  if v_id is null then raise exception 'This day is already closed'; end if;
  return public.fee_my_day(p_day);
end $$;

create or replace function public.fee_day_reopen(p_id bigint, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not fees.is_approver() then raise exception 'Only the principal or the finance head can reopen a closed day'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason for reopening'; end if;
  update fees.cash_day set status = 'reopened', reopened_by = app.my_staff_id(), reopened_at = now(), reopen_reason = left(btrim(p_reason), 300)
   where id = p_id and school_id = public.current_school_id() and status = 'closed';
  if not found then raise exception 'That closed day could not be found'; end if;
end $$;

revoke all on function public.fee_set_cashier_only(bigint, boolean), public.fee_my_day(date), public.fee_day_close(date, numeric, text),
  public.fee_day_reopen(bigint, text) from public, anon;
grant execute on function public.fee_set_cashier_only(bigint, boolean), public.fee_my_day(date), public.fee_day_close(date, numeric, text),
  public.fee_day_reopen(bigint, text) to authenticated;

CREATE OR REPLACE FUNCTION fees.payment_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_inv record; v_paid numeric; s fees.fee_settings; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if coalesce(current_setting('fees.internal', true), '') = '1' or current_user not in ('authenticated', 'anon') then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'DELETE' then
    raise exception 'A receipt cannot be deleted. Use Cancel receipt (or Cheque bounced), so the record stays.';
  end if;
  if tg_op = 'UPDATE' then
    if (to_jsonb(new) - 'note') is distinct from (to_jsonb(old) - 'note') then
      raise exception 'A receipt cannot be changed. Cancel it and record it again.';
    end if;
    return new;
  end if;
  if new.is_refund or coalesce(new.kind, 'payment') <> 'payment' or new.mode = 'credit' then
    raise exception 'Refunds, cancellations and credit moves have their own steps';
  end if;
  new.kind := 'payment'; new.status := 'valid'; new.reversal_of := null; new.approval_id := null; new.payee := null;
  new.cancel_reason := null; new.is_test := false; new.fin_voucher_id := null; new.cleared_on := null; new.cheque_status := null;
  new.received_by := app.my_staff_id();
  if exists (select 1 from fees.cash_day d where d.school_id = public.current_school_id() and d.staff_id = new.received_by
               and d.day = v_today and d.status = 'closed') then
    raise exception 'You closed your collection day. Ask the principal or the finance head to reopen it';
  end if;
  select i.id, i.amount, i.status into v_inv from fees.fee_invoice i where i.id = new.invoice_id for update;
  if v_inv.id is null then raise exception 'That bill could not be found'; end if;
  if v_inv.status = 'cancelled' then raise exception 'This bill is cancelled'; end if;
  select coalesce(sum(case when p.is_refund then -p.amount else p.amount end), 0) into v_paid from fees.fee_payment p where p.invoice_id = v_inv.id;
  if round(new.amount, 2) > round(v_inv.amount - v_paid, 2) then
    raise exception 'This is more than the balance of Rs %', to_char(greatest(v_inv.amount - v_paid, 0), 'FM99,99,99,990.00');
  end if;
  if new.paid_on > v_today then raise exception 'The date cannot be in the future'; end if;
  s := fees.settings_of(public.current_school_id());
  if new.paid_on < v_today - s.backdate_days then
    if not fees.is_approver() then
      raise exception 'A payment dated more than % days back can be entered only by the principal or the finance head', s.backdate_days;
    end if;
    if coalesce(btrim(new.note), '') = '' then raise exception 'Write in the note why this payment is entered late'; end if;
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.fee_apply_credit(p_student bigint)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_school bigint := public.current_school_id(); src record; dst record; v_take numeric; v_moved numeric := 0; v_out bigint;
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office can move credit'; end if;
  if fees.is_cashier_only() then raise exception 'Cashiers collect fees only. Ask the accounts office to do this'; end if;
  perform 1 from fees.fee_invoice where student_id = p_student and school_id = v_school and status <> 'cancelled' order by id for update;
  perform set_config('fees.internal', '1', true);
  for src in select id, round(paid_amount - amount, 2) extra from fees.fee_invoice
              where student_id = p_student and school_id = v_school and status <> 'cancelled' and paid_amount > amount order by due_date, id loop
    for dst in select id, round(amount - paid_amount, 2) due from fees.fee_invoice
                where student_id = p_student and school_id = v_school and status in ('due', 'part') and amount > paid_amount order by due_date, id loop
      exit when src.extra <= 0;
      select round(amount - paid_amount, 2) into dst.due from fees.fee_invoice where id = dst.id;
      v_take := least(src.extra, dst.due);
      continue when v_take <= 0;
      insert into fees.fee_payment (school_id, invoice_id, amount, paid_on, mode, reference, note, is_refund, kind, received_by)
      values (v_school, src.id, v_take, (now() at time zone 'Asia/Kolkata')::date, 'credit', 'Credit moved to bill ' || dst.id,
              'Student credit moved to another bill', true, 'credit_out', app.my_staff_id())
      returning id into v_out;
      insert into fees.fee_payment (school_id, invoice_id, amount, paid_on, mode, reference, note, is_refund, kind, reversal_of, received_by)
      values (v_school, dst.id, v_take, (now() at time zone 'Asia/Kolkata')::date, 'credit', 'Credit from bill ' || src.id,
              'Student credit used on this bill', false, 'credit_in', v_out, app.my_staff_id());
      src.extra := src.extra - v_take; v_moved := v_moved + v_take;
    end loop;
  end loop;
  perform set_config('fees.internal', '', true);
  return v_moved;
end $function$;

CREATE OR REPLACE FUNCTION public.fee_cancel_receipt(p_payment bigint, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_school bigint := public.current_school_id(); o fees.fee_payment;
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office can cancel receipts'; end if;
  if fees.is_cashier_only() then raise exception 'Cashiers collect fees only. Ask the accounts office to do this'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Say why the receipt is cancelled'; end if;
  select * into o from fees.fee_payment where id = p_payment and school_id = v_school;
  if o.id is null or o.kind <> 'payment' then raise exception 'That receipt could not be found'; end if;
  if o.status <> 'valid' then raise exception 'This receipt is already %', o.status; end if;
  if o.mode = 'online' then raise exception 'An online payment is given back through the gateway (refund), not cancelled'; end if;
  if (fees.settings_of(v_school)).cancel_approval and not fees.is_approver() then
    return jsonb_build_object('pending', fees._ask('receipt_cancel', o.student_id, o.invoice_id, o.id, null, o.amount, '{}'::jsonb,
      'Cancel receipt ' || o.receipt_no || ' of Rs ' || to_char(o.amount, 'FM99,99,99,990.00'), p_reason));
  end if;
  return fees._do_reverse(o.id, 'cancel', btrim(p_reason), app.my_staff_id(), null);
end $function$;

CREATE OR REPLACE FUNCTION public.fee_cheque_bounce(p_payment bigint, p_reason text, p_charge numeric DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_school bigint := public.current_school_id(); o fees.fee_payment; r jsonb;
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office can record a bounced cheque'; end if;
  if fees.is_cashier_only() then raise exception 'Cashiers collect fees only. Ask the accounts office to do this'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Enter the reason the bank gave'; end if;
  if coalesce(p_charge, 0) < 0 then raise exception 'The charge cannot be negative'; end if;
  select * into o from fees.fee_payment where id = p_payment and school_id = v_school;
  if o.id is null or o.kind <> 'payment' then raise exception 'That receipt could not be found'; end if;
  if o.mode not in ('cheque', 'dd') then raise exception 'Only a cheque or DD can bounce'; end if;
  if o.cheque_status = 'cleared' then raise exception 'This cheque is marked cleared; cancel the receipt instead if the bank reversed it'; end if;
  r := fees._do_reverse(o.id, 'bounce', btrim(p_reason), app.my_staff_id(), null);
  if coalesce(p_charge, 0) > 0 then
    perform set_config('fees.internal', '1', true);
    insert into fees.fee_invoice_line (invoice_id, amount, kind, label, school_id)
    values (o.invoice_id, round(p_charge, 2), 'other', left('Cheque bounce charge (' || o.receipt_no || ')', 80), v_school);
    perform set_config('fees.internal', '', true);
  end if;
  return r;
end $function$;

CREATE OR REPLACE FUNCTION public.fee_grant_concession(p_student bigint, p_type bigint, p_note text DEFAULT NULL::text, p_apply_raised boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_school bigint := public.current_school_id(); v_year bigint; t fees.fee_concession_type; v_id bigint; v_old text; v_need boolean; a fees.fee_approval;
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office can give concessions'; end if;
  if fees.is_cashier_only() then raise exception 'Cashiers collect fees only. Ask the accounts office to do this'; end if;
  select * into t from fees.fee_concession_type where id = p_type and school_id = v_school and active;
  if t.id is null then raise exception 'Choose a concession'; end if;
  if not exists (select 1 from public.student s where s.id = p_student and s.school_id = v_school) then raise exception 'That student could not be found'; end if;
  select id into v_year from public.academic_year where school_id = v_school and is_current limit 1;
  if v_year is null then raise exception 'No academic year is set as current'; end if;
  select status into v_old from fees.student_concession where student_id = p_student and concession_type_id = p_type and academic_year_id = v_year;
  if v_old in ('active', 'pending') then raise exception 'This student already has this concession (%)', v_old; end if;
  v_need := (fees.settings_of(v_school)).concession_approval and not fees.is_approver();
  perform set_config('fees.internal', '1', true);
  insert into fees.student_concession (school_id, student_id, concession_type_id, academic_year_id, status, is_auto, note, granted_by)
  values (v_school, p_student, p_type, v_year, case when v_need then 'pending' else 'active' end, false, left(nullif(btrim(p_note), ''), 300), app.my_staff_id())
  on conflict (student_id, concession_type_id, academic_year_id) do update set status = excluded.status, is_auto = false, note = excluded.note, granted_by = excluded.granted_by
  returning id into v_id;
  perform set_config('fees.internal', '', true);
  if v_need then
    return jsonb_build_object('pending', fees._ask('concession', p_student, null, null, v_id, null, jsonb_build_object('apply_raised', coalesce(p_apply_raised, true)),
      'Concession ' || t.name || ' for ' || (select full_name from public.student where id = p_student), coalesce(nullif(btrim(p_note), ''), t.name)));
  end if;
  return jsonb_build_object('concession', v_id, 'bills_reduced', case when coalesce(p_apply_raised, true) then fees._apply_concession_raised(v_id) else 0 end);
end $function$;

CREATE OR REPLACE FUNCTION public.fee_refund(p_invoice bigint, p_amount numeric, p_mode text, p_paid_on date, p_reference text, p_payee text, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_school bigint := public.current_school_id(); v_inv fees.fee_invoice; v_net numeric; a fees.fee_approval; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office can refund fees'; end if;
  if fees.is_cashier_only() then raise exception 'Cashiers collect fees only. Ask the accounts office to do this'; end if;
  select * into v_inv from fees.fee_invoice where id = p_invoice and school_id = v_school;
  if v_inv.id is null then raise exception 'That bill could not be found'; end if;
  if p_amount is null or round(p_amount, 2) <= 0 then raise exception 'Enter the amount'; end if;
  if p_mode is null or p_mode not in ('cash', 'upi', 'card', 'bank', 'cheque', 'dd') then raise exception 'Choose how the money is given back'; end if;
  if char_length(btrim(coalesce(p_payee, ''))) < 2 then raise exception 'Enter who receives the refund (for a minor: the parent or guardian)'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Say why the money is refunded'; end if;
  if p_paid_on is not null and p_paid_on > v_today then raise exception 'The date cannot be in the future'; end if;
  v_net := fees._lock_net(v_inv.id);
  if round(p_amount, 2) > v_net then raise exception 'A refund cannot be more than the Rs % paid on this bill', to_char(v_net, 'FM99,99,99,990.00'); end if;
  a.school_id := v_school; a.kind := 'refund'; a.invoice_id := v_inv.id; a.student_id := v_inv.student_id; a.amount := round(p_amount, 2);
  a.reason := btrim(p_reason); a.maker_staff := app.my_staff_id();
  a.payload := jsonb_build_object('mode', p_mode, 'paid_on', coalesce(p_paid_on, v_today), 'reference', p_reference, 'payee', btrim(p_payee));
  if (fees.settings_of(v_school)).refund_approval and not fees.is_approver() then
    return jsonb_build_object('pending', fees._ask('refund', v_inv.student_id, v_inv.id, null, null, a.amount, a.payload,
      'Refund Rs ' || to_char(a.amount, 'FM99,99,99,990.00') || ' to ' || btrim(p_payee) || ' on ' || v_inv.title, p_reason));
  end if;
  return fees._do_refund(a);
end $function$;

CREATE OR REPLACE FUNCTION public.fee_sponsor_save(p_invoice bigint, p_sponsor text, p_scheme text, p_amount numeric, p_claim_ref text, p_note text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_school bigint := public.current_school_id(); v_inv fees.fee_invoice; v_free numeric; v_id bigint;
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office can record a sponsor share'; end if;
  if fees.is_cashier_only() then raise exception 'Cashiers collect fees only. Ask the accounts office to do this'; end if;
  select * into v_inv from fees.fee_invoice where id = p_invoice and school_id = v_school for update;
  if v_inv.id is null or v_inv.status not in ('due', 'part') then raise exception 'That bill is not open'; end if;
  if p_amount is null or round(p_amount, 2) <= 0 then raise exception 'Enter the amount the sponsor pays'; end if;
  v_free := fees.student_part(v_inv.id);
  if round(p_amount, 2) > v_free then raise exception 'The sponsor share is more than the Rs % still due on this bill', to_char(v_free, 'FM99,99,99,990.00'); end if;
  insert into fees.invoice_sponsor (school_id, invoice_id, student_id, sponsor, scheme, amount, claim_ref, note, created_by)
  values (v_school, v_inv.id, v_inv.student_id, btrim(p_sponsor), nullif(btrim(p_scheme), ''), round(p_amount, 2), nullif(btrim(p_claim_ref), ''),
          nullif(btrim(p_note), ''), app.my_staff_id())
  returning id into v_id;
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION public.fee_sponsor_status(p_id bigint, p_status text, p_claim_ref text DEFAULT NULL::text, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s fees.invoice_sponsor;
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office can change a sponsor share'; end if;
  if fees.is_cashier_only() then raise exception 'Cashiers collect fees only. Ask the accounts office to do this'; end if;
  select * into s from fees.invoice_sponsor where id = p_id and school_id = public.current_school_id() for update;
  if s.id is null then raise exception 'Sponsor share not found'; end if;
  if s.status in ('received', 'rejected') then raise exception 'This share is already %', s.status; end if;
  if p_status not in ('claimed', 'received', 'rejected') then raise exception 'Unknown step'; end if;
  if p_status = 'rejected' and char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'Say why the claim was rejected'; end if;
  update fees.invoice_sponsor set status = p_status, claim_ref = coalesce(nullif(btrim(p_claim_ref), ''), claim_ref),
         note = coalesce(nullif(btrim(p_note), ''), note), updated_at = now() where id = s.id;
end $function$;

CREATE OR REPLACE FUNCTION public.fee_waive(p_invoice bigint, p_amount numeric, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_school bigint := public.current_school_id(); v_inv fees.fee_invoice; a fees.fee_approval; v_bal numeric;
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office can waive fees'; end if;
  if fees.is_cashier_only() then raise exception 'Cashiers collect fees only. Ask the accounts office to do this'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Say why it is waived'; end if;
  if p_amount is null or round(p_amount, 2) <= 0 then raise exception 'Enter the amount to waive'; end if;
  select * into v_inv from fees.fee_invoice where id = p_invoice and school_id = v_school;
  if v_inv.id is null or v_inv.status = 'cancelled' then raise exception 'That bill is not open'; end if;
  v_bal := round(v_inv.amount - fees._net(v_inv.id), 2);
  if round(p_amount, 2) > v_bal then raise exception 'The waiver is more than the Rs % still due', to_char(greatest(v_bal, 0), 'FM99,99,99,990.00'); end if;
  a.school_id := v_school; a.kind := 'waiver'; a.invoice_id := v_inv.id; a.amount := round(p_amount, 2); a.reason := btrim(p_reason);
  if a.amount > (fees.settings_of(v_school)).waiver_free_upto and not fees.is_approver() then
    return jsonb_build_object('pending', fees._ask('waiver', v_inv.student_id, v_inv.id, null, null, a.amount, '{}'::jsonb,
      'Waive Rs ' || to_char(a.amount, 'FM99,99,99,990.00') || ' of ' || v_inv.title, p_reason));
  end if;
  return fees._do_waiver(a);
end $function$;

CREATE OR REPLACE FUNCTION public.fee_waive_late(p_invoice bigint, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_school bigint := public.current_school_id(); v_inv fees.fee_invoice; a fees.fee_approval; v_amt numeric;
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office can waive late fees'; end if;
  if fees.is_cashier_only() then raise exception 'Cashiers collect fees only. Ask the accounts office to do this'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Enter the reason for waiving the late fee'; end if;
  select * into v_inv from fees.fee_invoice where id = p_invoice and school_id = v_school;
  if v_inv.id is null then raise exception 'That bill could not be found'; end if;
  select coalesce(sum(amount), 0) into v_amt from fees.fee_invoice_line where invoice_id = v_inv.id and kind = 'late_fee' and not waived;
  if v_amt <= 0 then raise exception 'There is no late fee on this bill'; end if;
  a.school_id := v_school; a.kind := 'late_fee_waiver'; a.invoice_id := v_inv.id; a.amount := v_amt; a.reason := btrim(p_reason);
  if v_amt > (fees.settings_of(v_school)).waiver_free_upto and not fees.is_approver() then
    return jsonb_build_object('pending', fees._ask('late_fee_waiver', v_inv.student_id, v_inv.id, null, null, v_amt, '{}'::jsonb,
      'Waive the late fee of Rs ' || to_char(v_amt, 'FM99,99,99,990.00') || ' on ' || v_inv.title, p_reason));
  end if;
  return fees._do_late_waiver(a);
end $function$;


notify pgrst, 'reload schema';

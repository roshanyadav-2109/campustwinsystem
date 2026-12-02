-- 0640 Fees: receipts are append-only; refunds, receipt cancellation, cheque bounce and student credit become their own
-- steps (reversal rows, never edits); refunds and cancellations need the principal's or finance head's approval
-- (maker-checker, per-school settings with the recommended defaults); receipts numbered per Indian financial year with a
-- separate refund series. Conditions check 03-fees-money.md, sections 5, 6, 8.
-- Reversal rows keep is_refund = true, so every existing sum (settle, Finance link, nightly sync, 80C) stays right.

-- ---------------------------------------------------------------------------
-- Settings (no row = the recommended defaults)
-- ---------------------------------------------------------------------------
create table if not exists fees.fee_settings (
  school_id bigint primary key references public.school(id) on delete cascade,
  refund_approval boolean not null default true,
  cancel_approval boolean not null default true,
  concession_approval boolean not null default true,
  waiver_free_upto numeric(12,2) not null default 500 check (waiver_free_upto >= 0),
  backdate_days smallint not null default 3 check (backdate_days between 0 and 365),
  receipt_series text not null default 'fy' check (receipt_series in ('fy', 'calendar')),
  updated_by uuid,
  updated_at timestamptz not null default now()
);
alter table fees.fee_settings enable row level security;
drop policy if exists fee_settings_read on fees.fee_settings;
create policy fee_settings_read on fees.fee_settings for select to authenticated
  using (school_id = (select public.current_school_id()) and (select app.is_finance() or app.is_admin_scope() or app.is_management()));
revoke all on fees.fee_settings from anon, authenticated;
grant select on fees.fee_settings to authenticated;

create or replace function fees.settings_of(p_school bigint)
returns fees.fee_settings language plpgsql stable security definer set search_path = '' as $$
declare s fees.fee_settings;
begin
  select * into s from fees.fee_settings where school_id = p_school;
  if not found then
    s.school_id := p_school; s.refund_approval := true; s.cancel_approval := true; s.concession_approval := true;
    s.waiver_free_upto := 500; s.backdate_days := 3; s.receipt_series := 'fy';
  end if;
  return s;
end $$;

-- Who may approve money decisions: the principal, the finance head, management.
create or replace function fees.is_approver()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(app.my_staff_role() = 'principal', false) or coalesce(app.has_access('finance_head'), false) or coalesce(app.is_management(), false);
$$;
revoke all on function fees.settings_of(bigint), fees.is_approver() from public, anon;
grant execute on function fees.settings_of(bigint), fees.is_approver() to authenticated;

create or replace function public.fee_save_settings(p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s fees.fee_settings;
begin
  if v_school is null or not fees.is_approver() then raise exception 'Only the principal or the finance head can change fee approvals'; end if;
  s := fees.settings_of(v_school);
  insert into fees.fee_settings (school_id, refund_approval, cancel_approval, concession_approval, waiver_free_upto, backdate_days, receipt_series, updated_by, updated_at)
  values (v_school,
          coalesce((p ->> 'refund_approval')::boolean, s.refund_approval), coalesce((p ->> 'cancel_approval')::boolean, s.cancel_approval),
          coalesce((p ->> 'concession_approval')::boolean, s.concession_approval), coalesce((p ->> 'waiver_free_upto')::numeric, s.waiver_free_upto),
          coalesce((p ->> 'backdate_days')::smallint, s.backdate_days), coalesce(p ->> 'receipt_series', s.receipt_series), auth.uid(), now())
  on conflict (school_id) do update set refund_approval = excluded.refund_approval, cancel_approval = excluded.cancel_approval,
    concession_approval = excluded.concession_approval, waiver_free_upto = excluded.waiver_free_upto, backdate_days = excluded.backdate_days,
    receipt_series = excluded.receipt_series, updated_by = excluded.updated_by, updated_at = now();
end $$;

-- ---------------------------------------------------------------------------
-- Approvals (maker-checker)
-- ---------------------------------------------------------------------------
create table if not exists fees.fee_approval (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  kind text not null check (kind in ('refund', 'receipt_cancel', 'waiver', 'late_fee_waiver', 'concession')),
  student_id bigint, invoice_id bigint, payment_id bigint, concession_id bigint,
  amount numeric(12,2),
  payload jsonb not null default '{}'::jsonb,
  summary text not null check (char_length(summary) <= 300),
  reason text not null check (char_length(reason) between 3 and 300),
  status text not null default 'pending' check (status in ('pending', 'done', 'rejected', 'withdrawn')),
  maker_staff bigint, maker_uid uuid,
  checker_staff bigint, checker_uid uuid, checker_note text check (checker_note is null or char_length(checker_note) <= 300),
  result jsonb,
  created_at timestamptz not null default now(), decided_at timestamptz
);
create index if not exists fee_approval_school_status on fees.fee_approval (school_id, status, created_at desc);
create unique index if not exists fee_approval_one_pending_payment on fees.fee_approval (kind, payment_id) where status = 'pending' and payment_id is not null;
create unique index if not exists fee_approval_one_pending_conc on fees.fee_approval (concession_id) where status = 'pending' and concession_id is not null;
alter table fees.fee_approval enable row level security;
drop policy if exists fee_approval_read on fees.fee_approval;
create policy fee_approval_read on fees.fee_approval for select to authenticated
  using (school_id = (select public.current_school_id()) and (select app.is_finance() or app.is_admin_scope() or app.is_management()));
revoke all on fees.fee_approval from anon, authenticated;
grant select on fees.fee_approval to authenticated;
drop trigger if exists trg_log_change on fees.fee_approval;
create trigger trg_log_change after insert or delete or update on fees.fee_approval for each row execute function public.log_change('Fee approval');

-- creates a pending request; returns its id
create or replace function fees._ask(p_kind text, p_student bigint, p_invoice bigint, p_payment bigint, p_conc bigint,
                                     p_amount numeric, p_payload jsonb, p_summary text, p_reason text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  insert into fees.fee_approval (school_id, kind, student_id, invoice_id, payment_id, concession_id, amount, payload, summary, reason, maker_staff, maker_uid)
  values (public.current_school_id(), p_kind, p_student, p_invoice, p_payment, p_conc, p_amount, coalesce(p_payload, '{}'::jsonb),
          left(p_summary, 300), left(btrim(p_reason), 300), app.my_staff_id(), auth.uid())
  returning id into v_id;
  return v_id;
exception when unique_violation then
  raise exception 'A request for this is already waiting for approval';
end $$;

-- ---------------------------------------------------------------------------
-- Payment rows: kind, status, reversal link, payee, cheque state
-- ---------------------------------------------------------------------------
alter table fees.fee_payment
  add column if not exists kind text not null default 'payment',
  add column if not exists status text not null default 'valid',
  add column if not exists reversal_of bigint references fees.fee_payment(id) on delete restrict,
  add column if not exists payee text,
  add column if not exists cheque_status text,
  add column if not exists cleared_on date,
  add column if not exists approval_id bigint references fees.fee_approval(id) on delete set null,
  add column if not exists cancel_reason text;
select set_config('audit.quiet', 'on', false);
update fees.fee_payment set kind = 'refund' where is_refund and kind = 'payment';
select set_config('audit.quiet', 'off', false);
alter table fees.fee_payment drop constraint if exists fee_payment_kind_check;
alter table fees.fee_payment add constraint fee_payment_kind_check
  check (kind in ('payment', 'refund', 'cancel', 'bounce', 'credit_in', 'credit_out') and (kind in ('refund', 'cancel', 'bounce', 'credit_out')) = is_refund);
alter table fees.fee_payment drop constraint if exists fee_payment_status_check;
alter table fees.fee_payment add constraint fee_payment_status_check check (status in ('valid', 'cancelled', 'bounced'));
alter table fees.fee_payment drop constraint if exists fee_payment_cheque_status_check;
alter table fees.fee_payment add constraint fee_payment_cheque_status_check check (cheque_status is null or cheque_status in ('received', 'cleared', 'bounced'));
alter table fees.fee_payment drop constraint if exists fee_payment_payee_check;
alter table fees.fee_payment add constraint fee_payment_payee_check check (payee is null or char_length(payee) <= 120);
alter table fees.fee_payment drop constraint if exists fee_payment_cancel_reason_check;
alter table fees.fee_payment add constraint fee_payment_cancel_reason_check check (cancel_reason is null or char_length(cancel_reason) <= 300);
alter table fees.fee_payment drop constraint if exists fee_payment_mode_check;
alter table fees.fee_payment add constraint fee_payment_mode_check
  check (mode in ('cash', 'upi', 'card', 'bank', 'cheque', 'dd', 'loan', 'online', 'credit'));
create unique index if not exists fee_payment_one_reversal on fees.fee_payment (reversal_of) where kind in ('cancel', 'bounce');
create index if not exists fee_payment_reversal_of on fees.fee_payment (reversal_of) where reversal_of is not null;

-- receipt numbers: R-2026-27-000001 (financial year) or R-2026-000001 (calendar); refunds and reversals RF-…
create or replace function public.fee_payment_before_insert()
returns trigger language plpgsql security definer set search_path = 'public', 'pg_temp' as $function$
declare v_prefix text; v_last int; v_day date := coalesce(new.paid_on, (now() at time zone 'Asia/Kolkata')::date); v_y int;
begin
  select i.student_id into new.student_id from fees.fee_invoice i
   where i.id = new.invoice_id and i.school_id = new.school_id;
  if new.student_id is null then
    raise exception 'Fee invoice % not found', new.invoice_id;
  end if;
  if new.is_refund and coalesce(new.kind, 'payment') = 'payment' then new.kind := 'refund'; end if;
  if new.kind = 'payment' and new.mode in ('cheque', 'dd') and new.cheque_status is null then new.cheque_status := 'received'; end if;
  if (fees.settings_of(new.school_id)).receipt_series = 'calendar' then
    v_prefix := to_char(v_day, 'YYYY');
  else
    v_y := extract(year from v_day)::int - case when extract(month from v_day) < 4 then 1 else 0 end;
    v_prefix := v_y || '-' || lpad(((v_y + 1) % 100)::text, 2, '0');
  end if;
  v_prefix := case when new.is_refund then 'RF-' else 'R-' end || v_prefix || '-';
  perform pg_advisory_xact_lock(hashtextextended('fee_receipt:' || new.school_id || ':' || v_prefix, 0));
  select coalesce(max(substr(p.receipt_no, length(v_prefix) + 1)::int), 0) into v_last
    from fees.fee_payment p
   where p.school_id = new.school_id and p.receipt_no like v_prefix || '%'
     and substr(p.receipt_no, length(v_prefix) + 1) ~ '^[0-9]{1,9}$';
  new.receipt_no := v_prefix || lpad((v_last + 1)::text, 6, '0');
  return new;
end $function$;

-- Guard for writes made straight from the screens (the signed-in user's own SQL through the API).
-- Database functions (owner postgres), the gateway (service role) and cron are not affected.
create or replace function fees.payment_guard()
returns trigger language plpgsql set search_path = '' as $$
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
end $$;
drop trigger if exists trg_a_fee_payment_guard on fees.fee_payment;
create trigger trg_a_fee_payment_guard before insert or update or delete on fees.fee_payment
  for each row execute function fees.payment_guard();
-- no more raw deletes from the screens
drop policy if exists fee_payment_delete on fees.fee_payment;

-- net paid on a bill, under a lock
create or replace function fees._lock_net(p_invoice bigint)
returns numeric language plpgsql security definer set search_path = '' as $$
declare v numeric;
begin
  perform 1 from fees.fee_invoice where id = p_invoice for update;
  select coalesce(sum(case when p.is_refund then -p.amount else p.amount end), 0) into v from fees.fee_payment p where p.invoice_id = p_invoice;
  return round(v, 2);
end $$;

-- ---------------------------------------------------------------------------
-- Executors (run on the spot, or when an approval is given)
-- ---------------------------------------------------------------------------
create or replace function fees._do_refund(a fees.fee_approval)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_net numeric; v_inv fees.fee_invoice; v_id bigint; v_no text; p jsonb := a.payload;
begin
  select * into v_inv from fees.fee_invoice where id = a.invoice_id and school_id = a.school_id;
  if v_inv.id is null then raise exception 'That bill could not be found'; end if;
  v_net := fees._lock_net(v_inv.id);
  if a.amount > v_net then raise exception 'A refund cannot be more than the Rs % paid on this bill', to_char(v_net, 'FM99,99,99,990.00'); end if;
  perform set_config('fees.internal', '1', true);
  insert into fees.fee_payment (school_id, invoice_id, amount, paid_on, mode, reference, note, is_refund, kind, payee, received_by, approval_id)
  values (a.school_id, v_inv.id, a.amount, coalesce((p ->> 'paid_on')::date, (now() at time zone 'Asia/Kolkata')::date), p ->> 'mode',
          left(nullif(btrim(p ->> 'reference'), ''), 80), left('Refund: ' || a.reason, 300), true, 'refund', left(p ->> 'payee', 120),
          coalesce(a.checker_staff, a.maker_staff), a.id)
  returning id, receipt_no into v_id, v_no;
  perform set_config('fees.internal', '', true);
  return jsonb_build_object('payment_id', v_id, 'receipt_no', v_no);
end $$;

create or replace function fees._do_reverse(p_payment bigint, p_kind text, p_reason text, p_by bigint, p_approval bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o fees.fee_payment; v_net numeric; v_id bigint; v_no text;
begin
  select * into o from fees.fee_payment where id = p_payment for update;
  if o.id is null or o.kind <> 'payment' then raise exception 'That receipt could not be found'; end if;
  if o.status <> 'valid' then raise exception 'This receipt is already %', o.status; end if;
  v_net := fees._lock_net(o.invoice_id);
  if o.amount > v_net then
    raise exception 'Part of this money was already refunded or moved; only Rs % is held on the bill', to_char(v_net, 'FM99,99,99,990.00');
  end if;
  perform set_config('fees.internal', '1', true);
  insert into fees.fee_payment (school_id, invoice_id, amount, paid_on, mode, reference, note, is_refund, kind, reversal_of, received_by, approval_id, is_test, fin_voucher_id)
  values (o.school_id, o.invoice_id, o.amount, (now() at time zone 'Asia/Kolkata')::date, o.mode,
          left(case p_kind when 'bounce' then 'Bounced: ' else 'Cancels ' end || o.receipt_no || coalesce(' / ' || o.reference, ''), 80),
          left(case p_kind when 'bounce' then 'Cheque bounced: ' else 'Receipt cancelled: ' end || p_reason, 300),
          true, p_kind, o.id, p_by, p_approval, o.is_test, case when o.is_test then 0 end)
  returning id, receipt_no into v_id, v_no;
  update fees.fee_payment set status = case p_kind when 'bounce' then 'bounced' else 'cancelled' end, cancel_reason = left(p_reason, 300),
         cheque_status = case when p_kind = 'bounce' then 'bounced' else cheque_status end
   where id = o.id;
  perform set_config('fees.internal', '', true);
  return jsonb_build_object('payment_id', v_id, 'receipt_no', v_no, 'cancelled', o.receipt_no);
end $$;

-- dispatcher for approved requests (waiver and concession executors arrive in 0641)
create or replace function fees._exec(a fees.fee_approval)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if a.kind = 'refund' then return fees._do_refund(a);
  elsif a.kind = 'receipt_cancel' then return fees._do_reverse(a.payment_id, 'cancel', a.reason, coalesce(a.checker_staff, a.maker_staff), a.id);
  elsif a.kind = 'waiver' then return fees._do_waiver(a);
  elsif a.kind = 'late_fee_waiver' then return fees._do_late_waiver(a);
  elsif a.kind = 'concession' then return fees._do_concession(a);
  end if;
  raise exception 'Unknown request';
end $$;

-- ---------------------------------------------------------------------------
-- Screen functions
-- ---------------------------------------------------------------------------
-- Refund money paid on a bill (excess, withdrawal, admission cancelled, TC). Payee and reason required.
create or replace function public.fee_refund(p_invoice bigint, p_amount numeric, p_mode text, p_paid_on date, p_reference text, p_payee text, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_inv fees.fee_invoice; v_net numeric; a fees.fee_approval; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office can refund fees'; end if;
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
end $$;

-- Cancel a receipt made by mistake (wrong student, wrong amount). The receipt stays, marked cancelled.
create or replace function public.fee_cancel_receipt(p_payment bigint, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); o fees.fee_payment;
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office can cancel receipts'; end if;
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
end $$;

-- The bank returned a cheque or DD: reverse the receipt, reopen the bill, optionally add a bounce charge.
-- A fact from the bank, so no approval. Re-presenting = record a new payment.
create or replace function public.fee_cheque_bounce(p_payment bigint, p_reason text, p_charge numeric default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); o fees.fee_payment; r jsonb;
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office can record a bounced cheque'; end if;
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
end $$;

create or replace function public.fee_cheque_cleared(p_payment bigint, p_on date default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); o fees.fee_payment;
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office can mark cheques'; end if;
  select * into o from fees.fee_payment where id = p_payment and school_id = v_school for update;
  if o.id is null or o.kind <> 'payment' or o.mode not in ('cheque', 'dd') then raise exception 'That cheque could not be found'; end if;
  if o.status <> 'valid' or o.cheque_status = 'bounced' then raise exception 'This cheque is %', coalesce(o.cheque_status, o.status); end if;
  if coalesce(p_on, (now() at time zone 'Asia/Kolkata')::date) < o.paid_on then raise exception 'A cheque cannot clear before it was received'; end if;
  perform set_config('fees.internal', '1', true);
  update fees.fee_payment set cheque_status = 'cleared', cleared_on = coalesce(p_on, (now() at time zone 'Asia/Kolkata')::date) where id = o.id;
  perform set_config('fees.internal', '', true);
end $$;

-- Student credit = money paid on bills beyond what they now ask (a concession or waiver came later, a line was reduced).
create or replace function public.fee_student_credit(p_student bigint)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(greatest(round(i.paid_amount - i.amount, 2), 0)), 0)
  from fees.fee_invoice i
  where i.student_id = p_student and i.status <> 'cancelled' and i.school_id = public.current_school_id()
    and (app.is_finance() or app.is_admin_scope() or app.is_management() or app.owns_student(p_student));
$$;

-- Move credit onto the student's open bills (oldest first). Pairs of rows, mode 'credit': no cash moves.
create or replace function public.fee_apply_credit(p_student bigint)
returns numeric language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); src record; dst record; v_take numeric; v_moved numeric := 0; v_out bigint;
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office can move credit'; end if;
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
end $$;

-- Approve or turn down a request. The maker can never approve their own.
create or replace function public.fee_decide_approval(p_id bigint, p_approve boolean, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a fees.fee_approval; r jsonb;
begin
  if not fees.is_approver() then raise exception 'Only the principal or the finance head can approve'; end if;
  select * into a from fees.fee_approval where id = p_id and school_id = public.current_school_id() for update;
  if a.id is null then raise exception 'Request not found'; end if;
  if a.status <> 'pending' then raise exception 'This request was already %', a.status; end if;
  if a.maker_uid = auth.uid() then raise exception 'You cannot approve your own request'; end if;
  if not p_approve and char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'Say why you are turning it down'; end if;
  a.checker_staff := app.my_staff_id(); a.checker_uid := auth.uid();
  if p_approve then r := fees._exec(a);
  elsif a.kind = 'concession' then
    perform set_config('fees.internal', '1', true);
    update fees.student_concession set status = 'rejected' where id = a.concession_id and status = 'pending';
    perform set_config('fees.internal', '', true);
  end if;
  update fees.fee_approval set status = case when p_approve then 'done' else 'rejected' end, checker_staff = a.checker_staff, checker_uid = a.checker_uid,
         checker_note = left(nullif(btrim(p_note), ''), 300), decided_at = now(), result = r
   where id = a.id;
  return coalesce(r, '{}'::jsonb);
end $$;

create or replace function public.fee_withdraw_approval(p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare a fees.fee_approval;
begin
  select * into a from fees.fee_approval where id = p_id and school_id = public.current_school_id() for update;
  if a.id is null or a.status <> 'pending' then raise exception 'Request not found'; end if;
  if a.maker_uid is distinct from auth.uid() and not fees.is_approver() then raise exception 'Only the person who asked can withdraw it'; end if;
  update fees.fee_approval set status = 'withdrawn', decided_at = now() where id = a.id;
  if a.kind = 'concession' then
    perform set_config('fees.internal', '1', true);
    update fees.student_concession set status = 'removed' where id = a.concession_id and status = 'pending';
    perform set_config('fees.internal', '', true);
  end if;
end $$;

revoke all on function fees._ask(text, bigint, bigint, bigint, bigint, numeric, jsonb, text, text), fees._lock_net(bigint),
  fees._do_refund(fees.fee_approval), fees._do_reverse(bigint, text, text, bigint, bigint), fees._exec(fees.fee_approval),
  fees.payment_guard() from public, anon, authenticated;
revoke all on function public.fee_save_settings(jsonb), public.fee_refund(bigint, numeric, text, date, text, text, text),
  public.fee_cancel_receipt(bigint, text), public.fee_cheque_bounce(bigint, text, numeric), public.fee_cheque_cleared(bigint, date),
  public.fee_student_credit(bigint), public.fee_apply_credit(bigint), public.fee_decide_approval(bigint, boolean, text),
  public.fee_withdraw_approval(bigint) from public, anon;
grant execute on function public.fee_save_settings(jsonb), public.fee_refund(bigint, numeric, text, date, text, text, text),
  public.fee_cancel_receipt(bigint, text), public.fee_cheque_bounce(bigint, text, numeric), public.fee_cheque_cleared(bigint, date),
  public.fee_student_credit(bigint), public.fee_apply_credit(bigint), public.fee_decide_approval(bigint, boolean, text),
  public.fee_withdraw_approval(bigint) to authenticated;
-- the invoker guard runs as the signed-in user
grant execute on function fees.payment_guard() to authenticated;

notify pgrst, 'reload schema';

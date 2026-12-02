-- 0641 Fees: bills change only through their lines and receipts; a bill already in Finance cannot be deleted (cancel it);
-- waivers (any part of a bill) and late-fee waivers above the school's free limit (default Rs 500) need approval;
-- concessions need approval (sibling auto rule exempt) and can be applied to bills already raised (paid excess becomes
-- student credit, 0640). Conditions check 03-fees-money.md, sections 2 and 3.

-- ---------------------------------------------------------------------------
-- helpers the screen guards call (they run as the signed-in user)
-- ---------------------------------------------------------------------------
create or replace function fees._in_finance(p_invoice bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from core.link_fin_voucher v where v.link_key = 'campustwin_finance_fees' and v.source_kind = 'fee_invoice' and v.source_id = p_invoice::text)
      or exists (select 1 from core.link_fin_fee_line f where f.invoice_id = p_invoice);
$$;
create or replace function fees._net(p_invoice bigint)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(round(sum(case when p.is_refund then -p.amount else p.amount end), 2), 0) from fees.fee_payment p where p.invoice_id = p_invoice;
$$;
create or replace function fees._open_order(p_invoice bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from fees.payment_order o where o.invoice_id = p_invoice
                  and (o.status = 'pending' or (o.status = 'created' and o.expires_at > now() - interval '90 minutes')));
$$;
revoke all on function fees._in_finance(bigint), fees._net(bigint), fees._open_order(bigint) from public, anon;
grant execute on function fees._in_finance(bigint), fees._net(bigint), fees._open_order(bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- Bill guard
-- ---------------------------------------------------------------------------
create or replace function fees.invoice_guard()
returns trigger language plpgsql set search_path = '' as $$
declare k text[] := array['title', 'due_date'];
begin
  if coalesce(current_setting('fees.internal', true), '') = '1' or current_user not in ('authenticated', 'anon') then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'DELETE' then
    if old.created_at < now() - interval '15 minutes' or fees._in_finance(old.id) then
      raise exception 'A bill cannot be deleted once it is in use. Cancel it instead.';
    end if;
    return old;
  end if;
  if new.status = 'cancelled' and old.status <> 'cancelled' then
    if fees._net(old.id) > 0 then raise exception 'Refund the amount paid before cancelling this bill'; end if;
    if fees._open_order(old.id) then raise exception 'An online payment for this bill is still open. Try again in a little while'; end if;
    k := k || array['status', 'paid_amount'];
  end if;
  if (to_jsonb(new) - k) is distinct from (to_jsonb(old) - k) then
    raise exception 'The amount, paid total and status of a bill change only through its lines and receipts';
  end if;
  return new;
end $$;
drop trigger if exists trg_a_fee_invoice_guard on fees.fee_invoice;
create trigger trg_a_fee_invoice_guard before update or delete on fees.fee_invoice for each row execute function fees.invoice_guard();

create or replace function fees.invoice_line_guard()
returns trigger language plpgsql set search_path = '' as $$
declare v_made timestamptz;
begin
  if coalesce(current_setting('fees.internal', true), '') = '1' or current_user not in ('authenticated', 'anon') then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  select created_at into v_made from fees.fee_invoice where id = coalesce(new.invoice_id, old.invoice_id);
  if tg_op = 'DELETE' then
    if v_made is null then return old; end if;           -- the bill itself is being deleted
    raise exception 'Lines of a bill cannot be removed. Use a waiver or cancel the bill';
  end if;
  if tg_op = 'UPDATE' then raise exception 'Lines of a bill cannot be changed. Use a waiver, a concession or cancel the bill'; end if;
  if new.kind <> 'charge' or v_made is null or v_made < now() - interval '15 minutes' then
    raise exception 'Charges are added when a bill is raised. Use a waiver or a concession to change it';
  end if;
  new.waived := false; new.waive_reason := null;
  return new;
end $$;
drop trigger if exists trg_a_fee_line_guard on fees.fee_invoice_line;
create trigger trg_a_fee_line_guard before insert or update or delete on fees.fee_invoice_line for each row execute function fees.invoice_line_guard();
grant execute on function fees.invoice_guard(), fees.invoice_line_guard() to authenticated;

-- ---------------------------------------------------------------------------
-- Waivers
-- ---------------------------------------------------------------------------
create or replace function fees._do_waiver(a fees.fee_approval)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_inv fees.fee_invoice; v_bal numeric;
begin
  select * into v_inv from fees.fee_invoice where id = a.invoice_id and school_id = a.school_id for update;
  if v_inv.id is null or v_inv.status = 'cancelled' then raise exception 'That bill is not open'; end if;
  v_bal := round(v_inv.amount - fees._net(v_inv.id), 2);
  if a.amount > v_bal then raise exception 'The waiver is more than the Rs % still due', to_char(greatest(v_bal, 0), 'FM99,99,99,990.00'); end if;
  perform set_config('fees.internal', '1', true);
  insert into fees.fee_invoice_line (invoice_id, amount, kind, label, school_id)
  values (v_inv.id, a.amount, 'concession', left('Waiver: ' || a.reason, 80), a.school_id);
  perform set_config('fees.internal', '', true);
  return jsonb_build_object('invoice', v_inv.id, 'waived', a.amount);
end $$;

create or replace function fees._do_late_waiver(a fees.fee_approval)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  perform set_config('fees.internal', '1', true);
  update fees.fee_invoice_line set waived = true, waive_reason = left(a.reason, 300)
   where invoice_id = a.invoice_id and school_id = a.school_id and kind = 'late_fee' and not waived;
  get diagnostics v_n = row_count;
  perform set_config('fees.internal', '', true);
  return jsonb_build_object('invoice', a.invoice_id, 'lines', v_n);
end $$;

-- Waive part of a bill (hardship, death of a parent, management decision). Above the free limit: approval.
create or replace function public.fee_waive(p_invoice bigint, p_amount numeric, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_inv fees.fee_invoice; a fees.fee_approval; v_bal numeric;
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office can waive fees'; end if;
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
end $$;

create or replace function public.fee_waive_late(p_invoice bigint, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_inv fees.fee_invoice; a fees.fee_approval; v_amt numeric;
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office can waive late fees'; end if;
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
end $$;

-- ---------------------------------------------------------------------------
-- Concessions: approval, and applying to bills already raised
-- ---------------------------------------------------------------------------
alter table fees.student_concession drop constraint if exists student_concession_status_check;
alter table fees.student_concession add constraint student_concession_status_check check (status in ('pending', 'active', 'removed', 'rejected'));

-- adds this concession to the student's raised instalment bills of that year (once per bill, by the concession's name)
create or replace function fees._apply_concession_raised(p_sc bigint)
returns integer language plpgsql security definer set search_path = '' as $$
declare sc fees.student_concession; t fees.fee_concession_type; inv record; v_app numeric; v_have numeric; v_off numeric; v_n int := 0;
begin
  select * into sc from fees.student_concession where id = p_sc;
  select * into t from fees.fee_concession_type where id = sc.concession_type_id;
  if sc.id is null or sc.status <> 'active' or not t.active then return 0; end if;
  perform set_config('fees.internal', '1', true);
  for inv in
    select i.id, fi.share_pct from fees.fee_invoice i join fees.fee_instalment fi on fi.id = i.instalment_id
    where i.student_id = sc.student_id and i.academic_year_id = sc.academic_year_id and i.status <> 'cancelled'
      and not exists (select 1 from fees.fee_invoice_line l where l.invoice_id = i.id and l.kind = 'concession' and l.label = t.name)
    order by i.id
  loop
    select coalesce(sum(l.amount) filter (where l.kind = 'charge' and not l.waived and (t.head_ids is null or l.fee_head_id = any(t.head_ids))), 0),
           coalesce(sum(l.amount) filter (where l.kind = 'concession' and not l.waived), 0)
      into v_app, v_have from fees.fee_invoice_line l where l.invoice_id = inv.id;
    v_off := case when t.kind = 'percent' then round(v_app * t.value / 100, 2) else round(t.value * inv.share_pct / 100, 2) end;
    v_off := least(v_off, greatest(v_app - v_have, 0));
    if v_off > 0 then
      insert into fees.fee_invoice_line (invoice_id, amount, kind, label, school_id) values (inv.id, v_off, 'concession', left(t.name, 80), sc.school_id);
      v_n := v_n + 1;
    end if;
  end loop;
  perform set_config('fees.internal', '', true);
  return v_n;
end $$;

create or replace function fees._do_concession(a fees.fee_approval)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_n int := 0;
begin
  perform set_config('fees.internal', '1', true);
  update fees.student_concession set status = 'active', granted_by = coalesce(a.checker_staff, granted_by) where id = a.concession_id and status = 'pending';
  if not found then raise exception 'This concession is no longer waiting'; end if;
  perform set_config('fees.internal', '', true);
  if coalesce((a.payload ->> 'apply_raised')::boolean, true) then v_n := fees._apply_concession_raised(a.concession_id); end if;
  return jsonb_build_object('concession', a.concession_id, 'bills_reduced', v_n);
end $$;

create or replace function public.fee_grant_concession(p_student bigint, p_type bigint, p_note text default null, p_apply_raised boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_year bigint; t fees.fee_concession_type; v_id bigint; v_old text; v_need boolean; a fees.fee_approval;
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office can give concessions'; end if;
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
end $$;

-- direct writes from the screens cannot switch a concession on without approval
create or replace function fees.concession_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if coalesce(current_setting('fees.internal', true), '') = '1' or current_user not in ('authenticated', 'anon') then return new; end if;
  if tg_op = 'INSERT' then new.is_auto := false; else new.is_auto := old.is_auto; end if;
  if new.status = 'active' and (tg_op = 'INSERT' or old.status <> 'active')
     and (fees.settings_of(new.school_id)).concession_approval and not fees.is_approver() then
    raise exception 'A concession needs approval. Use Give concession';
  end if;
  return new;
end $$;
drop trigger if exists trg_a_concession_guard on fees.student_concession;
create trigger trg_a_concession_guard before insert or update on fees.student_concession for each row execute function fees.concession_guard();
grant execute on function fees.concession_guard() to authenticated;

revoke all on function fees._do_waiver(fees.fee_approval), fees._do_late_waiver(fees.fee_approval), fees._do_concession(fees.fee_approval),
  fees._apply_concession_raised(bigint) from public, anon, authenticated;
revoke all on function public.fee_waive(bigint, numeric, text), public.fee_waive_late(bigint, text),
  public.fee_grant_concession(bigint, bigint, text, boolean) from public, anon;
grant execute on function public.fee_waive(bigint, numeric, text), public.fee_waive_late(bigint, text),
  public.fee_grant_concession(bigint, bigint, text, boolean) to authenticated;

notify pgrst, 'reload schema';

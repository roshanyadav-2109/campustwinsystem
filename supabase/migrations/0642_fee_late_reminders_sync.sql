-- 0642 Fees: late fees skip students with an approved fee extension, bills with a payment pending at the bank and
-- students who are not studying here now; reminders stop for students who left; new instalments skip students who left;
-- the finance head can see 80C tuition totals; fee letters only for colleges and universities; the older nightly sync never
-- moves money across a financial year; credit moves send no receipt notice or webhook; fee heads can be refundable deposits.
-- Conditions check 03-fees-money.md, sections 1, 4, 11, 12, 14. Built from the LIVE definitions (2 Dec 2026).

alter table fees.fee_head add column if not exists is_deposit boolean not null default false;
comment on column fees.fee_head.is_deposit is 'Refundable deposit (caution money): Finance maps it to a liability, not income';

CREATE OR REPLACE FUNCTION public.apply_late_fees(p_school bigint DEFAULT NULL::bigint)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  ru fees.fee_late_rule; v_today date := (now() at time zone 'Asia/Kolkata')::date;
  inv record; v_want numeric; v_line record; v_changed int := 0; v_total int := 0; v_sum numeric;
begin
  perform public.apply_late_fees_guard(p_school);
  perform set_config('audit.quiet', 'on', true);
  for ru in select * from fees.fee_late_rule r where r.enabled and (p_school is null or r.school_id = p_school) loop
    v_changed := 0; v_sum := 0;
    for inv in
      select i.id, i.due_date from fees.fee_invoice i
      where i.school_id = ru.school_id and i.status in ('due', 'part')
        and (ru.applies_from is null or i.due_date >= ru.applies_from)
        and v_today - i.due_date > ru.grace_days
        -- not during an approved fee extension, not while the bank is confirming a payment, only students studying here
        and not public.fee_relaxed(i.student_id, v_today)
        and not exists (select 1 from fees.payment_order o where o.invoice_id = i.id and o.status = 'pending')
        and exists (select 1 from public.student st where st.id = i.student_id and st.status = 'active')
    loop
      v_want := public.late_fee_for(inv.due_date, v_today, ru.grace_days, ru.kind, ru.amount, ru.max_amount);
      select id, amount, waived into v_line from fees.fee_invoice_line where invoice_id = inv.id and kind = 'late_fee' order by id limit 1;
      if v_line.id is null then
        if v_want > 0 then
          insert into fees.fee_invoice_line (invoice_id, amount, kind, label, school_id) values (inv.id, v_want, 'late_fee', 'Late fee', ru.school_id);
          v_changed := v_changed + 1; v_sum := v_sum + v_want;
        end if;
      elsif not v_line.waived and v_line.amount <> v_want and v_want > 0 then
        update fees.fee_invoice_line set amount = v_want where id = v_line.id;
        v_changed := v_changed + 1; v_sum := v_sum + (v_want - v_line.amount);
      end if;
      v_line := null;
    end loop;
    if v_changed > 0 then
      insert into audit.audit_log (school_id, actor_id, actor_name, action, entity, label, fields)
      values (ru.school_id, auth.uid(), coalesce((select full_name from public.profile where id = auth.uid()), 'Eternity or system'),
              'changed', 'Late fees', format('%s invoices, %s added', v_changed, to_char(v_sum, 'FM99,99,99,990.00')), '{}');
    end if;
    v_total := v_total + v_changed;
  end loop;
  perform set_config('audit.quiet', 'off', true);
  return v_total;
end $function$;

CREATE OR REPLACE FUNCTION public.queue_fee_due_reminders()
 RETURNS integer
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with today as (select (now() at time zone 'Asia/Kolkata')::date d),
  due as (
    select i.school_id, gs.guardian_id
    from fees.fee_invoice i cross join today
    join public.guardian_student gs on gs.student_id = i.student_id and gs.school_id = i.school_id
    join public.student st on st.id = i.student_id and st.status = 'active'
    where i.status in ('due', 'part') and i.amount > coalesce(i.paid_amount, 0)
      and ((i.due_date - today.d) in (3, 0) or ((today.d - i.due_date) in (3, 7)) or ((today.d - i.due_date) between 14 and 56 and (today.d - i.due_date) % 7 = 0))
    group by i.school_id, gs.guardian_id),
  q as (
    insert into comms.notification_outbox (school_id, event_key, ref_id, payload)
    select d.school_id, 'fee_due', d.guardian_id, jsonb_build_object('date', (select d from today))
    from due d
    where not exists (select 1 from comms.notification_outbox o where o.event_key = 'fee_due' and o.ref_id = d.guardian_id
                      and o.school_id = d.school_id and o.payload ->> 'date' = (select d from today)::text)
    returning 1)
  select count(*)::int from q;
$function$;

CREATE OR REPLACE FUNCTION public.raise_instalment(p_instalment bigint, p_class bigint DEFAULT NULL::bigint, p_section bigint DEFAULT NULL::bigint)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  ins fees.fee_instalment;
  v_school bigint; v_year bigint; v_first boolean; v_cum_prev numeric; v_cum numeric;
  v_actor bigint; v_made int := 0;
  st record; h record; c record;
  v_inv bigint; v_charges numeric; v_applicable numeric; v_off numeric; v_total numeric; v_bus numeric; v_route text;
begin
  select * into ins from fees.fee_instalment where id = p_instalment;
  if not found then raise exception 'Instalment not found'; end if;
  v_school := ins.school_id; v_year := ins.academic_year_id;
  if auth.uid() is not null and not (app.is_finance() and public.current_school_id() = v_school) then
    raise exception 'Only the school office can raise fees';
  end if;
  v_actor := case when auth.uid() is null then null else app.my_staff_id() end;
  v_first := not exists (select 1 from fees.fee_instalment x where x.academic_year_id = v_year and x.seq < ins.seq);
  select coalesce(sum(share_pct), 0) into v_cum_prev from fees.fee_instalment x where x.academic_year_id = v_year and x.seq < ins.seq;
  v_cum := v_cum_prev + ins.share_pct;
  perform set_config('fees.bulk', 'on', true);
  create temp table if not exists _lines (head_id bigint, amount numeric, kind text, label text) on commit drop;

  for st in
    select e.student_id, e.section_id, sec.class_id
    from public.student_enrollment e
    join public.section sec on sec.id = e.section_id
    join public.student stu on stu.id = e.student_id and stu.status = 'active'
    where e.academic_year_id = v_year and e.status <> 'transferred' and sec.school_id = v_school
      and (p_class is null or sec.class_id = p_class) and (p_section is null or e.section_id = p_section)
      and not exists (select 1 from fees.fee_invoice i where i.student_id = e.student_id and i.academic_year_id = v_year and i.status <> 'cancelled'
                      and (i.instalment_id = ins.id or lower(btrim(i.title)) = lower(btrim(ins.name))))
  loop
    truncate pg_temp._lines;
    for h in
      select fs.fee_head_id, fs.amount, fh.charge
      from fees.fee_structure fs join fees.fee_head fh on fh.id = fs.fee_head_id
      where fs.academic_year_id = v_year and fs.class_id = st.class_id and fh.is_active and fs.amount > 0
    loop
      if h.charge = 'once' then
        if v_first then insert into pg_temp._lines values (h.fee_head_id, round(h.amount, 2), 'charge', null); end if;
      else
        insert into pg_temp._lines values (h.fee_head_id, round(h.amount * v_cum / 100, 2) - round(h.amount * v_cum_prev / 100, 2), 'charge', null);
      end if;
    end loop;

    -- transport, from the student's route this year
    select r.annual_fee, r.code into v_bus, v_route
      from ops.student_transport t join ops.route r on r.id = t.route_id
     where t.student_id = st.student_id and t.academic_year_id = v_year and t.is_active and r.annual_fee > 0
     order by t.id limit 1;
    if v_bus is not null then
      insert into pg_temp._lines values (null, round(v_bus * v_cum / 100, 2) - round(v_bus * v_cum_prev / 100, 2), 'transport', 'Transport (' || v_route || ')');
    end if;
    v_bus := null; v_route := null;

    delete from pg_temp._lines where amount <= 0;
    select coalesce(sum(amount), 0) into v_charges from pg_temp._lines;
    if v_charges <= 0 then continue; end if;

    if public.sibling_rank(st.student_id, v_year) >= 2 then
      insert into fees.student_concession (school_id, student_id, concession_type_id, academic_year_id, is_auto, note)
      select v_school, st.student_id, t.id, v_year, true, 'Given automatically: second child or later'
      from fees.fee_concession_type t
      where t.school_id = v_school and t.active and t.auto_rule = 'sibling'
      on conflict (student_id, concession_type_id, academic_year_id) do nothing;
    end if;

    for c in
      select t.name, t.kind, t.value, t.head_ids
      from fees.student_concession sc join fees.fee_concession_type t on t.id = sc.concession_type_id
      where sc.student_id = st.student_id and sc.academic_year_id = v_year and sc.status = 'active' and t.active
      order by t.id
    loop
      select coalesce(sum(amount), 0) into v_applicable from pg_temp._lines
       where kind = 'charge' and (c.head_ids is null or head_id = any(c.head_ids));
      v_off := case when c.kind = 'percent' then round(v_applicable * c.value / 100, 2)
                    else round(c.value * v_cum / 100, 2) - round(c.value * v_cum_prev / 100, 2) end;
      v_off := least(v_off, v_applicable);
      if v_off > 0 then insert into pg_temp._lines values (null, v_off, 'concession', c.name); end if;
    end loop;

    select greatest(0, coalesce(sum(case when kind = 'concession' then -amount else amount end), 0)) into v_total from pg_temp._lines;
    insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, paid_amount, due_date, status, created_by, instalment_id)
    values (v_school, st.student_id, st.section_id, v_year, ins.name, v_total, 0, ins.due_date, public.fee_status(v_total, 0), v_actor, ins.id)
    returning id into v_inv;
    insert into fees.fee_invoice_line (invoice_id, fee_head_id, amount, kind, label, school_id)
    select v_inv, head_id, amount, kind, label, v_school from pg_temp._lines;
    v_made := v_made + 1;
  end loop;

  perform set_config('fees.bulk', 'off', true);
  if p_class is null and p_section is null then update fees.fee_instalment set raised_at = now() where id = ins.id; end if;
  return v_made;
end $function$;

CREATE OR REPLACE FUNCTION public.tuition_paid(p_student bigint, p_fy_start date)
 RETURNS TABLE(paid numeric, tuition numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with pays as (
    select p.amount * (case when p.is_refund then -1 else 1 end) amt, p.invoice_id
    from fees.fee_payment p
    where p.student_id = p_student and p.paid_on >= p_fy_start and p.paid_on < (p_fy_start + interval '1 year')::date
      and ((select (app.is_admin_scope() or app.is_management() or app.is_finance())) or p_student in (select app.my_owned_students()))
  ),
  shares as (
    select i.id,
      case when sum(case when l.kind = 'concession' then 0 when l.waived then 0 else l.amount end) > 0 then
        greatest(0, sum(case when l.kind = 'charge' and h.is_tuition and not l.waived then l.amount else 0 end)
          * (1 - coalesce(sum(case when l.kind = 'concession' then l.amount else 0 end), 0)
               / nullif(sum(case when l.kind in ('charge') and not l.waived then l.amount else 0 end), 0)))
          / nullif(i.amount, 0)
      else 0 end share
    from fees.fee_invoice i
    join fees.fee_invoice_line l on l.invoice_id = i.id
    left join fees.fee_head h on h.id = l.fee_head_id
    where i.id in (select invoice_id from pays)
    group by i.id, i.amount
  )
  select round(coalesce(sum(pays.amt), 0), 2), round(coalesce(sum(pays.amt * coalesce(shares.share, 0)), 0), 2)
  from pays left join shares on shares.id = pays.invoice_id;
$function$;

CREATE OR REPLACE FUNCTION public.fee_letter_before_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not coalesce(public.is_higher_ed(new.school_id), false) then
    raise exception 'Fee letters on request are for colleges and universities';
  end if;
  new.requested_by := auth.uid();
  select p.full_name into new.requested_name from public.profile p where p.id = auth.uid();
  new.status := 'pending'; new.letter_no := null; new.content := null; new.decided_by := null; new.decided_at := null; new.office_note := null;
  return new;
end $function$;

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
      and fin.subscribed(s.org_id) and not core.link_on_school(s.id, 'campustwin_finance_fees') and exists (select 1 from fin.settings x where x.org_id = s.org_id)
      and exists (select 1 from fees.fee_payment p where p.school_id = s.id and p.fin_voucher_id is null)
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
                 coalesce((select sum(l.amount) from fees.fee_invoice_line l where l.invoice_id = i.id and l.kind = 'transport' and not l.waived), 0) / i.amount
               else 0 end bus_amt
        from fees.fee_payment p join fees.fee_invoice i on i.id = p.invoice_id
        where p.school_id = sc.id and p.fin_voucher_id is null and not exists (select 1 from core.link_fin_voucher lv where lv.link_key = 'campustwin_finance_fees' and lv.source_kind = 'fee_payment' and lv.source_id = p.id::text)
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
        update fees.fee_payment set fin_voucher_id = 0 where id = any(d.ids);
        continue;
      end if;
      -- a locked or closed month is not a failure: date the entry into the first open day on or after the payment date
      v_date := fin._first_open_date(v_org, d.paid_on);
      if v_date is null then raise exception 'No open period to post into'; end if;
      -- never move money into another financial year: wait (shown as a failure) until the period is reopened
      if fin.fy(v_date) is distinct from fin.fy(d.paid_on) then
        raise exception 'The books of % are locked or closed. Reopen that period in Finance; the fees of % wait until then', fin.fy(d.paid_on), to_char(d.paid_on, 'DD/MM/YYYY');
      end if;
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
      update fees.fee_payment set fin_voucher_id = v_vid where id = any(d.ids);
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

CREATE OR REPLACE FUNCTION public.outbox_fee_payment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not coalesce(new.is_refund, false) and new.amount > 0 and new.mode <> 'credit' then
    insert into comms.notification_outbox (school_id, event_key, ref_id, payload)
    values (new.school_id, 'fee_receipt', new.id, jsonb_build_object('student_id', new.student_id));
  end if;
  return null;
exception when others then return null;
end $function$;

CREATE OR REPLACE FUNCTION public._ct_wh_fee_payment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  begin
    if not new.is_refund and not coalesce(new.is_test, false) and new.mode <> 'credit' and public._ct_webhook_wanted(new.school_id, 'fee.paid') then
      perform public.ct_webhook_emit(new.school_id, 'fee.paid', jsonb_build_object('payment', jsonb_build_object(
        'id', new.id, 'invoice_id', new.invoice_id, 'student_id', new.student_id,
        'admission_no', (select s.admission_no from public.student s where s.id = new.student_id),
        'amount', new.amount, 'paid_on', new.paid_on, 'receipt_no', new.receipt_no)));
    end if;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $function$;


notify pgrst, 'reload schema';

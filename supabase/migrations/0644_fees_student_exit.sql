-- 0644 Fees react to the student status contract (0620): when a student leaves or graduates, unpaid bills due after
-- the leaving day are cancelled (Finance gets the credit note through the existing link); when a student has died the
-- open dues are waived (on the spot when the head records it, otherwise a waiver request waits for approval); late fees,
-- reminders and new instalments follow "on the rolls" (app.student_on_roll) instead of status = active.
-- Conditions check 03-fees-money.md, sections 3, 4, 12. Hook per the contract: own AFTER INSERT statement trigger.

create or replace function fees.fees_on_student_exit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare r record; a fees.fee_approval; v_bal numeric;
begin
  begin
    perform set_config('fees.internal', '1', true);
    -- 1. leaving or graduating: unpaid bills due after the leaving day are not owed
    update fees.fee_invoice i set status = 'cancelled', paid_amount = 0
      from new_rows x
     where x.kind in ('left', 'graduated') and i.student_id = x.student_id and i.school_id = x.school_id
       and i.status = 'due' and i.due_date > coalesce(x.on_date, (now() at time zone 'Asia/Kolkata')::date)
       and fees._net(i.id) = 0 and not fees._open_order(i.id);
    perform set_config('fees.internal', '', true);
    -- 2. a student who died: waive what is still open
    for r in
      select i.id, i.student_id, i.school_id, i.title, round(i.amount - fees._net(i.id), 2) bal, x.note
        from new_rows x join fees.fee_invoice i on i.student_id = x.student_id and i.school_id = x.school_id
       where x.kind = 'left' and x.to_status = 'deceased' and i.status in ('due', 'part')
    loop
      continue when r.bal <= 0;
      a.school_id := r.school_id; a.kind := 'waiver'; a.invoice_id := r.id; a.student_id := r.student_id; a.amount := r.bal;
      a.reason := 'Student deceased';
      if fees.is_approver() then
        perform fees._do_waiver(a);
      elsif public.current_school_id() = r.school_id then
        perform fees._ask('waiver', r.student_id, r.id, null, null, r.bal, '{}'::jsonb,
                          'Waive Rs ' || to_char(r.bal, 'FM99,99,99,990.00') || ' of ' || r.title || ' (student deceased)', 'Student deceased');
      end if;
    end loop;
  exception when others then
    perform set_config('fees.internal', '', true);
    raise warning 'fees_on_student_exit: %', sqlerrm;
  end;
  return null;
end $$;
revoke all on function fees.fees_on_student_exit() from public, anon, authenticated;
drop trigger if exists fees_on_student_exit on public.student_exit;
create trigger fees_on_student_exit after insert on public.student_exit
  referencing new table as new_rows for each statement execute function fees.fees_on_student_exit();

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
        and exists (select 1 from public.student st where st.id = i.student_id and app.student_on_roll(st.status))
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
    join public.student st on st.id = i.student_id and app.student_on_roll(st.status)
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
    join public.student stu on stu.id = e.student_id and app.student_on_roll(stu.status) and stu.status <> 'completed_pending'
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

-- 0647 Fees: sponsor and government-scholarship shares. Part of a bill can be marked as expected from a sponsor
-- (post-matric / NSP / state scheme, trust, employer): that part is not the student's due, so it gets no late fee, does
-- not block hall tickets, registration or results, is not asked for online and is not in reminders, until the sponsor
-- pays (record the payment, mark received) or rejects the claim (the student owes it again). Reminders also go to the
-- student when there is no guardian on record, and always in colleges and universities.
-- Conditions check 03-fees-money.md, sections 2, 4, 12.

create table if not exists fees.invoice_sponsor (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  invoice_id bigint not null references fees.fee_invoice(id) on delete restrict,
  student_id bigint not null,
  sponsor text not null check (char_length(btrim(sponsor)) between 2 and 120),
  scheme text check (scheme is null or char_length(scheme) <= 120),
  amount numeric(12,2) not null check (amount > 0),
  claim_ref text check (claim_ref is null or char_length(claim_ref) <= 80),
  status text not null default 'expected' check (status in ('expected', 'claimed', 'received', 'rejected')),
  note text check (note is null or char_length(note) <= 300),
  created_by bigint, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists invoice_sponsor_invoice on fees.invoice_sponsor (invoice_id) where status in ('expected', 'claimed');
create index if not exists invoice_sponsor_student on fees.invoice_sponsor (student_id);
alter table fees.invoice_sponsor enable row level security;
drop policy if exists invoice_sponsor_read on fees.invoice_sponsor;
create policy invoice_sponsor_read on fees.invoice_sponsor for select to authenticated
  using (school_id = (select public.current_school_id())
         and ((select app.is_finance() or app.is_admin_scope() or app.is_management()) or student_id in (select app.my_owned_students())));
revoke all on fees.invoice_sponsor from anon, authenticated;
grant select on fees.invoice_sponsor to authenticated;
drop trigger if exists trg_log_change on fees.invoice_sponsor;
create trigger trg_log_change after insert or delete or update on fees.invoice_sponsor for each row execute function public.log_change('Sponsor share');

-- what a sponsor is still expected to pay on a bill (never more than the bill's balance)
create or replace function fees.sponsor_pending(p_invoice bigint)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(s.amount), 0) from fees.invoice_sponsor s where s.invoice_id = p_invoice and s.status in ('expected', 'claimed');
$$;
-- the student's own part of a bill still to pay
create or replace function fees.student_part(p_invoice bigint)
returns numeric language sql stable security definer set search_path = '' as $$
  select greatest(round(i.amount - coalesce(i.paid_amount, 0) - fees.sponsor_pending(i.id), 2), 0) from fees.fee_invoice i where i.id = p_invoice;
$$;
revoke all on function fees.sponsor_pending(bigint), fees.student_part(bigint) from public, anon;
grant execute on function fees.sponsor_pending(bigint), fees.student_part(bigint) to authenticated;

create or replace function public.fee_sponsor_save(p_invoice bigint, p_sponsor text, p_scheme text, p_amount numeric, p_claim_ref text, p_note text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_inv fees.fee_invoice; v_free numeric; v_id bigint;
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office can record a sponsor share'; end if;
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
end $$;

-- claimed (sent to the sponsor), received (the payment was recorded on the bill), rejected (the student owes it again)
create or replace function public.fee_sponsor_status(p_id bigint, p_status text, p_claim_ref text default null, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare s fees.invoice_sponsor;
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office can change a sponsor share'; end if;
  select * into s from fees.invoice_sponsor where id = p_id and school_id = public.current_school_id() for update;
  if s.id is null then raise exception 'Sponsor share not found'; end if;
  if s.status in ('received', 'rejected') then raise exception 'This share is already %', s.status; end if;
  if p_status not in ('claimed', 'received', 'rejected') then raise exception 'Unknown step'; end if;
  if p_status = 'rejected' and char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'Say why the claim was rejected'; end if;
  update fees.invoice_sponsor set status = p_status, claim_ref = coalesce(nullif(btrim(p_claim_ref), ''), claim_ref),
         note = coalesce(nullif(btrim(p_note), ''), note), updated_at = now() where id = s.id;
end $$;
revoke all on function public.fee_sponsor_save(bigint, text, text, numeric, text, text), public.fee_sponsor_status(bigint, text, text, text) from public, anon;
grant execute on function public.fee_sponsor_save(bigint, text, text, numeric, text, text), public.fee_sponsor_status(bigint, text, text, text) to authenticated;

CREATE OR REPLACE FUNCTION public.overdue_fees(p_student bigint, p_before date)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(sum(greatest(i.amount - coalesce(i.paid_amount, 0) - fees.sponsor_pending(i.id), 0)), 0) from fees.fee_invoice i
  where i.student_id = p_student and i.status in ('due', 'part') and i.due_date < p_before;
$function$;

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
        and fees.student_part(i.id) > 0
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

CREATE OR REPLACE FUNCTION public.create_payment_order(p_invoice bigint)
 RETURNS TABLE(order_public_id text, amount numeric, provider text, mode text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_school bigint := public.current_school_id(); v_inv record; v_paid numeric; v_bal numeric; v_gw fees.payment_gateway; o fees.payment_order;
  v_name text; v_email text; v_phone text;
begin
  select * into v_gw from fees.payment_gateway g where g.school_id = v_school and g.active;
  if v_gw.id is null then raise exception 'Online payment is not switched on at this institution'; end if;
  select i.id, i.student_id, i.amount, i.status into v_inv from fees.fee_invoice i where i.id = p_invoice and i.school_id = v_school for update;
  if v_inv.id is null or not app.owns_student(v_inv.student_id) then raise exception 'That bill could not be found'; end if;
  if v_inv.status = 'cancelled' then raise exception 'This bill is cancelled'; end if;
  select coalesce(sum(case when p.is_refund then -p.amount else p.amount end), 0) into v_paid from fees.fee_payment p where p.invoice_id = v_inv.id;
  v_bal := round(v_inv.amount - v_paid - fees.sponsor_pending(v_inv.id), 2);
  if v_bal <= 0 then raise exception 'Nothing is left for you to pay on this bill'; end if;
  if exists (select 1 from fees.payment_order po where po.invoice_id = v_inv.id and po.status = 'pending') then
    raise exception 'A payment for this bill is still being processed by the bank. Please check again in a few minutes';
  end if;
  -- reuse an open attempt for the same amount (two tabs, two parents)
  select * into o from fees.payment_order po where po.invoice_id = v_inv.id and po.status = 'created' and po.amount = v_bal
     and po.gateway_id = v_gw.id and po.expires_at > now() + interval '5 minutes' order by po.id desc limit 1;
  if o.id is not null then return query select o.public_id, o.amount, o.provider, o.mode; return; end if;
  if (select count(*) from fees.payment_order po where po.created_by = auth.uid() and po.created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Too many payment attempts. Please try again later';
  end if;
  select p.full_name, u.email, coalesce(g.phone, st.phone) into v_name, v_email, v_phone
    from public.profile p join auth.users u on u.id = p.id
    left join public.guardian g on g.id = p.guardian_id left join public.student st on st.id = p.student_id
   where p.id = auth.uid();
  insert into fees.payment_order (school_id, invoice_id, student_id, gateway_id, provider, mode, created_by, payer_name, payer_email, payer_phone, amount)
  values (v_school, v_inv.id, v_inv.student_id, v_gw.id, v_gw.provider, v_gw.mode, auth.uid(), v_name, v_email, v_phone, v_bal)
  returning * into o;
  insert into fees.payment_event (school_id, order_id, kind, detail) values (v_school, o.id, 'created', jsonb_build_object('amount', v_bal));
  return query select o.public_id, o.amount, o.provider, o.mode;
end $function$;

create or replace function public.queue_fee_due_reminders()
returns integer language plpgsql security definer set search_path = '' as $$
declare v_today date := (now() at time zone 'Asia/Kolkata')::date; v_n int := 0; v_s int := 0; r record;
begin
  -- guardians (one notice per guardian a day, built by the notification fan-out)
  with due as (
    select i.school_id, gs.guardian_id
      from fees.fee_invoice i
      join public.guardian_student gs on gs.student_id = i.student_id and gs.school_id = i.school_id
      join public.student st on st.id = i.student_id and app.student_on_roll(st.status)
     where i.status in ('due', 'part') and fees.student_part(i.id) > 0
       and ((i.due_date - v_today) in (3, 0) or ((v_today - i.due_date) in (3, 7)) or ((v_today - i.due_date) between 14 and 56 and (v_today - i.due_date) % 7 = 0))
     group by i.school_id, gs.guardian_id),
  q as (
    insert into comms.notification_outbox (school_id, event_key, ref_id, payload)
    select d.school_id, 'fee_due', d.guardian_id, jsonb_build_object('date', v_today)
      from due d
     where not exists (select 1 from comms.notification_outbox o where o.event_key = 'fee_due' and o.ref_id = d.guardian_id
                         and o.school_id = d.school_id and o.payload ->> 'date' = v_today::text)
    returning 1)
  select count(*)::int into v_n from q;
  -- the student: when no guardian is on record, and always in colleges and universities
  for r in
    select i.school_id, i.student_id, sc.name school_name,
           sum(fees.student_part(i.id)) total,
           string_agg(i.title || ': Rs ' || to_char(fees.student_part(i.id), 'FM99,99,99,990.00')
                      || case when i.due_date < v_today then ' (overdue since ' || to_char(i.due_date, 'DD/MM') || ')' else ' (due ' || to_char(i.due_date, 'DD/MM') || ')' end,
                      '; ' order by i.due_date) details
      from fees.fee_invoice i
      join public.student st on st.id = i.student_id and app.student_on_roll(st.status)
      join public.school sc on sc.id = i.school_id
     where i.status in ('due', 'part') and fees.student_part(i.id) > 0 and i.due_date <= v_today + 3
       and (public.is_higher_ed(i.school_id) or not exists (select 1 from public.guardian_student gs where gs.student_id = i.student_id and gs.school_id = i.school_id))
       and exists (select 1 from fees.fee_invoice k where k.student_id = i.student_id and k.status in ('due', 'part')
                    and ((k.due_date - v_today) in (3, 0) or ((v_today - k.due_date) in (3, 7)) or ((v_today - k.due_date) between 14 and 56 and (v_today - k.due_date) % 7 = 0)))
     group by i.school_id, i.student_id, sc.name
  loop
    if public.notify_safe(r.school_id, 'fee_due', 'fee_due_s:' || r.student_id || ':' || v_today, null, null, r.student_id,
         jsonb_build_object('school', r.school_name, 'amount', to_char(r.total, 'FM99,99,99,990.00'), 'details', r.details, 'date', to_char(v_today, 'DD/MM/YYYY')),
         'Fees due: Rs {amount}', '{school}: fees due Rs {amount}. {details}. Please pay at the office or online.', '/dashboard/fees') is not null then
      v_s := v_s + 1;
    end if;
  end loop;
  return v_n + v_s;
end $$;

notify pgrst, 'reload schema';

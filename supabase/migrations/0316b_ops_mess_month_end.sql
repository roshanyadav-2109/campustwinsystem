-- Operations B fix (0316b): a mess month still running cannot be posted to Fees (its future planned meals would be
-- billed as eaten); closing a running month makes preview drafts up to today only. Posting goes 400 bills per call.
begin;
create or replace function public.mess_close_month(p_mess bigint, p_month date) returns int
language plpgsql security definer set search_path = '' as $$
declare v_from date := date_trunc('month', p_month)::date; v_to date; v_days int; s public.mess_setting; v_n int;
begin
  if not app.opsb_is_mess(p_mess) then raise exception 'Unknown mess'; end if;
  if not (app.ops_in_unit(p_mess, 'head') or coalesce(app.is_finance(), false)) then raise exception 'Only the mess head, the office or finance can close a month'; end if;
  if v_from > app.opsb_today() then raise exception 'That month has not started'; end if;
  select * into s from public.mess_setting where unit_id = p_mess;
  if s.unit_id is null then raise exception 'Set the mess rates first'; end if;
  v_to := (v_from + interval '1 month - 1 day')::date; v_days := v_to - v_from + 1;
  -- a month still running is a preview up to today (it cannot be posted until it ends)
  v_to := least(v_to, app.opsb_today());
  perform set_config('audit.quiet', 'on', true);
  delete from public.mess_bill where mess_id = p_mess and month = v_from and status in ('draft', 'cancelled');
  with m(meal, bit) as (values ('breakfast', 1), ('lunch', 2), ('snacks', 4), ('dinner', 8)),
  slots as (
    select p.student_id, d::date as day, m.meal, m.bit
      from public.mess_plan p cross join lateral generate_series(greatest(p.from_date, v_from), least(coalesce(p.to_date, v_to), v_to), interval '1 day') d cross join m
     where p.mess_id = p_mess and p.from_date <= v_to and coalesce(p.to_date, v_to) >= v_from and p.meals & m.bit > 0 and s.meals & m.bit > 0),
  marked as (
    select sl.*, l.status, app.opsb_away(sl.student_id, app.opsb_meal_at(sl.day, sl.meal), false) away from slots sl
      left join public.mess_meal_log l on l.student_id = sl.student_id and l.on_date = sl.day and l.meal = sl.meal),
  casual as (
    select l.student_id, l.meal, count(*) n from public.mess_meal_log l
     where l.mess_id = p_mess and l.status = 'present' and l.on_date between v_from and v_to
       and not exists (select 1 from slots sl where sl.student_id = l.student_id and sl.day = l.on_date and sl.meal = l.meal)
     group by 1, 2),
  per_meal as (
    select x.student_id, x.meal, count(*) filter (where x.status = 'present' or (coalesce(x.status, '') <> 'skipped' and not x.away)) n
      from marked x group by 1, 2
    union all select c.student_id, c.meal, c.n from casual c),
  meals as (
    select student_id, sum(n)::int total,
           sum(n * case meal when 'breakfast' then s.rate_breakfast when 'lunch' then s.rate_lunch when 'snacks' then s.rate_snacks else s.rate_dinner end) amt,
           jsonb_object_agg(meal, n) by_meal
      from (select student_id, meal, sum(n) n from per_meal group by 1, 2) q group by 1),
  days as (
    select x.student_id, count(distinct x.day)::int plan_days,
           count(distinct x.day) filter (where not exists (select 1 from marked y where y.student_id = x.student_id and y.day = x.day and not y.away))::int away_days
      from marked x group by 1),
  guests as (
    select g.bill_student_id student_id, sum(g.guests * g.rate) amt, sum(g.guests)::int n from public.mess_guest g
     where g.mess_id = p_mess and g.on_date between v_from and v_to and g.bill_student_id is not null group by 1),
  who as (select student_id from days union select student_id from meals union select student_id from guests)
  insert into public.mess_bill (school_id, mess_id, student_id, month, meals, rebate_days, guest_amount, amount, detail)
  select public.current_school_id(), p_mess, w.student_id, v_from, coalesce(ml.total, 0),
         case when s.billing = 'flat' and coalesce(d.away_days, 0) >= s.rebate_min_days then d.away_days else 0 end,
         round(coalesce(g.amt, 0), 2),
         round(greatest(0,
           case when s.billing = 'flat'
                then s.monthly_rate * coalesce(d.plan_days, 0) / v_days
                     - case when coalesce(d.away_days, 0) >= s.rebate_min_days then s.monthly_rate * d.away_days / v_days else 0 end
                     + coalesce((select sum(c.n * case c.meal when 'breakfast' then s.rate_breakfast when 'lunch' then s.rate_lunch when 'snacks' then s.rate_snacks else s.rate_dinner end)
                                   from casual c where c.student_id = w.student_id), 0)
                else coalesce(ml.amt, 0) end) + coalesce(g.amt, 0), 2),
         jsonb_build_object('billing', s.billing, 'meals', coalesce(ml.by_meal, '{}'), 'plan_days', coalesce(d.plan_days, 0), 'away_days', coalesce(d.away_days, 0),
                            'guests', coalesce(g.n, 0), 'days_in_month', v_days)
    from who w left join meals ml on ml.student_id = w.student_id left join days d on d.student_id = w.student_id left join guests g on g.student_id = w.student_id
   where not exists (select 1 from public.mess_bill b where b.mess_id = p_mess and b.student_id = w.student_id and b.month = v_from);
  get diagnostics v_n = row_count;
  perform set_config('audit.quiet', 'off', true);
  perform app.ops_audit_write('mess', p_mess, 'mess_close_month', 'mess_bill', to_char(v_from, 'YYYY-MM'), null, jsonb_build_object('drafts', v_n));
  return v_n;
end $$;

create or replace function public.mess_post_bills(p_month date, p_mess bigint) returns int
language plpgsql security definer set search_path = '' as $$
declare v_from date := date_trunc('month', p_month)::date; s public.mess_setting; b record; v_year bigint; v_inv bigint; n int := 0; v_title text; v_label text; v_staff bigint := app.my_staff_id();
begin
  if not app.opsb_is_mess(p_mess) then raise exception 'Unknown mess'; end if;
  if not (app.ops_in_unit(p_mess, 'head') or coalesce(app.is_finance(), false)) then raise exception 'Only the mess head, the office or finance can post mess bills'; end if;
  if (v_from + interval '1 month')::date > app.opsb_today() then raise exception 'Bills are posted after the month ends (from %)', to_char((v_from + interval '1 month')::date, 'DD Mon YYYY'); end if;
  select * into s from public.mess_setting where unit_id = p_mess;
  select id into v_year from public.academic_year where school_id = public.current_school_id() and is_current limit 1;
  if v_year is null then raise exception 'Set the current academic year first (Fees need it)'; end if;
  v_title := left('Mess bill ' || to_char(v_from, 'Mon YYYY'), 80);
  v_label := left('Mess (' || app.opsb_mess_name(p_mess) || ', ' || to_char(v_from, 'Mon YYYY') || ')', 80);
  -- at most 400 bills per call (about 3 s), so a big mess stays inside the 8 s statement limit; post again for the rest
  for b in select * from public.mess_bill where mess_id = p_mess and month = v_from and status = 'draft' order by id limit 400 for update loop
    v_inv := null;
    if b.amount > 0 then
      insert into public.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, paid_amount, due_date, status, created_by)
      values (b.school_id, b.student_id, app.student_section(b.student_id, v_year), v_year, v_title, b.amount, 0,
              app.opsb_today() + coalesce(s.fee_due_days, 15), 'due', v_staff)
      returning id into v_inv;
      insert into public.fee_invoice_line (invoice_id, fee_head_id, amount, kind, label, school_id) values (v_inv, null, b.amount, 'other', v_label, b.school_id);
      perform public.notify_family(b.school_id, 'announcement', 'mbill:' || b.id, b.student_id,
        jsonb_build_object('month', to_char(v_from, 'Mon YYYY'), 'amount', to_char(b.amount, 'FM99,99,99,990.00')),
        'Mess bill', 'The mess bill for {month} is Rs {amount}. See Fees.', '/dashboard/fees');
    end if;
    update public.mess_bill set status = 'posted', fee_invoice_id = v_inv, posted_at = now(), posted_by = v_staff where id = b.id;
    n := n + 1;
  end loop;
  perform app.ops_audit_write('mess', p_mess, 'mess_post_bills', 'mess_bill', to_char(v_from, 'YYYY-MM'), null, jsonb_build_object('posted', n));
  return n;
end $$;

commit;
notify pgrst, 'reload schema';

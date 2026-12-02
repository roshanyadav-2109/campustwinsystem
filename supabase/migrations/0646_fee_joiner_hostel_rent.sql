-- 0646 Fees: (1) billing a student who joins mid-year: every instalment already raised for the year that the student
-- does not have, in full or pro-rata (instalments already over before the joining day are left out, but one-time heads
-- such as the admission fee are always billed once); due dates never before joining day + grace. (2) Hostel rent from
-- the hostel allocation (Operations owns allocations; Fees owns the rate and the bills): a monthly rate per hostel, billed
-- per month, pro-rata by the days the student held a bed. Conditions check 03-fees-money.md, sections 3 and 10.

-- ---------------------------------------------------------------------------
-- 1. Mid-year joiner
-- ---------------------------------------------------------------------------
create or replace function public.fee_bill_joiner(p_student bigint, p_join date, p_mode text default 'full', p_grace integer default 15)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_school bigint := public.current_school_id(); v_year bigint; e record; ins record; h record; c record;
  v_cum_prev numeric; v_cum numeric; v_once_done boolean; v_inv bigint; v_total numeric; v_bus numeric; v_route text;
  v_app numeric; v_off numeric; v_made int := 0; v_skipped int := 0; v_take boolean;
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office can raise fees'; end if;
  if p_mode not in ('full', 'prorata') then raise exception 'Choose full or pro-rata'; end if;
  if p_join is null or p_join > (now() at time zone 'Asia/Kolkata')::date + 60 then raise exception 'Choose the joining day'; end if;
  select id into v_year from public.academic_year where school_id = v_school and is_current limit 1;
  if v_year is null then raise exception 'No academic year is set as current'; end if;
  select en.student_id, en.section_id, sec.class_id into e
    from public.student_enrollment en join public.section sec on sec.id = en.section_id join public.student s on s.id = en.student_id
   where en.student_id = p_student and en.academic_year_id = v_year and en.status <> 'transferred' and sec.school_id = v_school
     and app.student_on_roll(s.status)
   order by en.id desc limit 1;
  if e.student_id is null then raise exception 'This student is not enrolled this year'; end if;
  create temp table if not exists _jl (head_id bigint, amount numeric, kind text, label text) on commit drop;
  perform set_config('fees.bulk', 'on', true);
  for ins in
    select fi.* from fees.fee_instalment fi
     where fi.school_id = v_school and fi.academic_year_id = v_year
       and (fi.raised_at is not null or exists (select 1 from fees.fee_invoice x where x.instalment_id = fi.id and x.status <> 'cancelled'))
       and not exists (select 1 from fees.fee_invoice x where x.student_id = p_student and x.academic_year_id = v_year and x.status <> 'cancelled'
                         and (x.instalment_id = fi.id or lower(btrim(x.title)) = lower(btrim(fi.name))))
     order by fi.seq
  loop
    truncate pg_temp._jl;
    select coalesce(sum(share_pct), 0) into v_cum_prev from fees.fee_instalment x where x.academic_year_id = v_year and x.seq < ins.seq;
    v_cum := v_cum_prev + ins.share_pct;
    v_take := p_mode = 'full' or ins.due_date >= p_join;
    v_once_done := exists (select 1 from fees.fee_invoice x join fees.fee_invoice_line l on l.invoice_id = x.id join fees.fee_head fh on fh.id = l.fee_head_id
                            where x.student_id = p_student and x.academic_year_id = v_year and x.status <> 'cancelled' and fh.charge = 'once');
    for h in
      select fs.fee_head_id, fs.amount, fh.charge from fees.fee_structure fs join fees.fee_head fh on fh.id = fs.fee_head_id
       where fs.academic_year_id = v_year and fs.class_id = e.class_id and fh.is_active and fs.amount > 0
    loop
      if h.charge = 'once' then
        -- one-time heads go on the first bill made; a left-out instalment carries them only when no later one is billed
        if not v_once_done and (v_take or not exists (
             select 1 from fees.fee_instalment y where y.academic_year_id = v_year and y.seq > ins.seq and y.due_date >= p_join
                and (y.raised_at is not null or exists (select 1 from fees.fee_invoice z where z.instalment_id = y.id and z.status <> 'cancelled')))) then
          insert into pg_temp._jl values (h.fee_head_id, round(h.amount, 2), 'charge', null);
        end if;
      elsif v_take then
        insert into pg_temp._jl values (h.fee_head_id, round(h.amount * v_cum / 100, 2) - round(h.amount * v_cum_prev / 100, 2), 'charge', null);
      end if;
    end loop;
    if v_take then
      select r.annual_fee, r.code into v_bus, v_route from ops.student_transport t join ops.route r on r.id = t.route_id
       where t.student_id = p_student and t.academic_year_id = v_year and t.is_active and r.annual_fee > 0 order by t.id limit 1;
      if v_bus is not null then
        insert into pg_temp._jl values (null, round(v_bus * v_cum / 100, 2) - round(v_bus * v_cum_prev / 100, 2), 'transport', 'Transport (' || v_route || ')');
      end if;
      v_bus := null; v_route := null;
    end if;
    delete from pg_temp._jl where amount <= 0;
    if not exists (select 1 from pg_temp._jl) then v_skipped := v_skipped + 1; continue; end if;
    for c in
      select t.name, t.kind, t.value, t.head_ids from fees.student_concession sc join fees.fee_concession_type t on t.id = sc.concession_type_id
       where sc.student_id = p_student and sc.academic_year_id = v_year and sc.status = 'active' and t.active order by t.id
    loop
      select coalesce(sum(amount), 0) into v_app from pg_temp._jl where kind = 'charge' and (c.head_ids is null or head_id = any(c.head_ids));
      v_off := least(case when c.kind = 'percent' then round(v_app * c.value / 100, 2)
                          else round(c.value * v_cum / 100, 2) - round(c.value * v_cum_prev / 100, 2) end, v_app);
      if v_off > 0 then insert into pg_temp._jl values (null, v_off, 'concession', c.name); end if;
    end loop;
    select greatest(0, coalesce(sum(case when kind = 'concession' then -amount else amount end), 0)) into v_total from pg_temp._jl;
    perform set_config('fees.internal', '1', true);
    insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, paid_amount, due_date, status, created_by, instalment_id)
    values (v_school, p_student, e.section_id, v_year, ins.name, v_total, 0, greatest(ins.due_date, p_join + coalesce(p_grace, 15)),
            public.fee_status(v_total, 0), app.my_staff_id(), ins.id)
    returning id into v_inv;
    insert into fees.fee_invoice_line (invoice_id, fee_head_id, amount, kind, label, school_id)
    select v_inv, head_id, amount, kind, label, v_school from pg_temp._jl;
    perform set_config('fees.internal', '', true);
    v_made := v_made + 1;
  end loop;
  perform set_config('fees.bulk', 'off', true);
  return jsonb_build_object('bills', v_made, 'left_out', v_skipped);
end $$;
revoke all on function public.fee_bill_joiner(bigint, date, text, integer) from public, anon;
grant execute on function public.fee_bill_joiner(bigint, date, text, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Hostel rent from the allocation
-- ---------------------------------------------------------------------------
alter table fees.fee_invoice_line drop constraint if exists fee_invoice_line_kind_check;
alter table fees.fee_invoice_line add constraint fee_invoice_line_kind_check
  check (kind in ('charge', 'concession', 'late_fee', 'transport', 'hostel', 'other'));

create table if not exists fees.hostel_rent (
  id bigint generated always as identity primary key,
  school_id bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  academic_year_id bigint not null,
  hostel_id bigint,                                  -- null = every hostel of the institution
  monthly numeric(12,2) not null check (monthly > 0),
  updated_at timestamptz not null default now()
);
create unique index if not exists hostel_rent_one on fees.hostel_rent (school_id, academic_year_id, coalesce(hostel_id, 0));
alter table fees.hostel_rent enable row level security;
drop policy if exists hostel_rent_read on fees.hostel_rent;
create policy hostel_rent_read on fees.hostel_rent for select to authenticated
  using (school_id = (select public.current_school_id()) and (select app.is_finance() or app.is_admin_scope() or app.is_management()));
revoke all on fees.hostel_rent from anon, authenticated;
grant select on fees.hostel_rent to authenticated;
drop trigger if exists trg_log_change on fees.hostel_rent;
create trigger trg_log_change after insert or delete or update on fees.hostel_rent for each row execute function public.log_change('Hostel rent');

create or replace function public.fee_hostel_rent_set(p_hostel bigint, p_monthly numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_year bigint;
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office can set hostel rent'; end if;
  select id into v_year from public.academic_year where school_id = v_school and is_current limit 1;
  if v_year is null then raise exception 'No academic year is set as current'; end if;
  if p_hostel is not null and not exists (select 1 from ops.hostel h where h.id = p_hostel and h.school_id = v_school) then raise exception 'Choose a hostel'; end if;
  if p_monthly is null or p_monthly <= 0 then
    delete from fees.hostel_rent where school_id = v_school and academic_year_id = v_year and coalesce(hostel_id, 0) = coalesce(p_hostel, 0);
    return;
  end if;
  insert into fees.hostel_rent (school_id, academic_year_id, hostel_id, monthly) values (v_school, v_year, p_hostel, round(p_monthly, 2))
  on conflict (school_id, academic_year_id, coalesce(hostel_id, 0)) do update set monthly = excluded.monthly, updated_at = now();
end $$;

-- One bill per student per month: "Hostel rent Nov 2026", pro-rata by the days a bed was held. Safe to run again.
create or replace function public.fee_bill_hostel_rent(p_month date, p_due date default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_year bigint; m0 date := date_trunc('month', p_month)::date; m1 date; v_days int;
  v_title text; v_n int := 0;
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office can raise fees'; end if;
  if p_month is null or m0 > date_trunc('month', (now() at time zone 'Asia/Kolkata')::date)::date then raise exception 'Choose this month or an earlier one'; end if;
  select id into v_year from public.academic_year where school_id = v_school and is_current limit 1;
  if v_year is null then raise exception 'No academic year is set as current'; end if;
  m1 := (m0 + interval '1 month')::date - 1; v_days := m1 - m0 + 1;
  v_title := 'Hostel rent ' || to_char(m0, 'Mon YYYY');
  perform set_config('fees.internal', '1', true);
  create temp table if not exists _hr (student_id bigint, section_id bigint, hostel text, amount numeric) on commit drop;
  truncate pg_temp._hr;
  insert into pg_temp._hr
  select a.student_id, max(en.section_id), min(h.name),
         round(sum(r.monthly * (least(coalesce(a.to_date, m1), m1) - greatest(a.from_date, m0) + 1) / v_days), 2)
    from ops.hostel_allocation a join ops.hostel_room rm on rm.id = a.room_id join ops.hostel h on h.id = rm.hostel_id
    join lateral (select x.monthly from fees.hostel_rent x where x.school_id = v_school and x.academic_year_id = v_year
                   and (x.hostel_id = h.id or x.hostel_id is null) order by x.hostel_id nulls last limit 1) r on true
    join public.student_enrollment en on en.student_id = a.student_id and en.academic_year_id = v_year and en.status <> 'transferred'
   where a.school_id = v_school and a.from_date <= m1 and (a.to_date is null or a.to_date >= m0)
     and not exists (select 1 from fees.fee_invoice i where i.student_id = a.student_id and i.academic_year_id = v_year and i.title = v_title and i.status <> 'cancelled')
   group by a.student_id;
  with made as (
    insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, paid_amount, due_date, status, created_by)
    select v_school, t.student_id, t.section_id, v_year, v_title, t.amount, 0, coalesce(p_due, m1 + 10), 'due', app.my_staff_id()
      from pg_temp._hr t where t.amount > 0
    returning id, student_id)
  insert into fees.fee_invoice_line (invoice_id, amount, kind, label, school_id)
  select m.id, t.amount, 'hostel', left('Hostel rent (' || t.hostel || ')', 80), v_school from made m join pg_temp._hr t on t.student_id = m.student_id;
  get diagnostics v_n = row_count;
  perform set_config('fees.internal', '', true);
  return v_n;
end $$;
revoke all on function public.fee_hostel_rent_set(bigint, numeric), public.fee_bill_hostel_rent(date, date) from public, anon;
grant execute on function public.fee_hostel_rent_set(bigint, numeric), public.fee_bill_hostel_rent(date, date) to authenticated;

notify pgrst, 'reload schema';

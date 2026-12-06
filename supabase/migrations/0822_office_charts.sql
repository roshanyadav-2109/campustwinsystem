-- Office charts (Home, Attendance, Students): three small set-based reads, so the pages can draw real
-- charts without pulling rows. All security invoker: row security keeps each reader to their own institution
-- and scope, exactly as the tables they read. Read-only, no data changes.
begin;

-- Present share per day for the last p_days days that HAVE whole-day attendance in the year.
-- When the year has none yet, the latest earlier year of the same institution that has some is used.
-- Distinct dates come from a skip scan on idx_att_year_date (academic_year_id, on_date) where period is null,
-- so the cost is p_days index probes plus one aggregate over those days.
create or replace function public.attendance_daily(p_year bigint, p_days int default 30)
returns table(academic_year_id bigint, on_date date, present bigint, total bigint)
language plpgsql stable security invoker set search_path = '' as $$
declare v_year bigint := p_year; v_n int := least(greatest(coalesce(p_days, 30), 1), 120);
begin
  if not exists (select 1 from acad.attendance_record a where a.academic_year_id = p_year and a.period is null) then
    select y.id into v_year
      from public.academic_year y
     where y.school_id = (select y0.school_id from public.academic_year y0 where y0.id = p_year)
       and y.id <> p_year
       and exists (select 1 from acad.attendance_record a where a.academic_year_id = y.id and a.period is null)
     order by y.start_date desc
     limit 1;
    if v_year is null then return; end if;
  end if;
  return query
    with recursive d(day, n) as (
      (select a.on_date, 1 from acad.attendance_record a
        where a.academic_year_id = v_year and a.period is null order by a.on_date desc limit 1)
      union all
      select (select a.on_date from acad.attendance_record a
               where a.academic_year_id = v_year and a.period is null and a.on_date < d.day
               order by a.on_date desc limit 1), d.n + 1
        from d where d.day is not null and d.n < v_n
    )
    select v_year, a.on_date,
           count(*) filter (where a.status in ('present', 'late')),
           count(*) filter (where a.status <> 'holiday')
      from acad.attendance_record a
     where a.academic_year_id = v_year and a.period is null
       and a.on_date in (select d.day from d where d.day is not null)
     group by a.on_date
    having count(*) filter (where a.status <> 'holiday') > 0
     order by a.on_date;
end $$;

-- Students enrolled this year per class, girls and boys apart.
create or replace function public.class_gender(p_year bigint)
returns table(class_id bigint, class_name text, class_level smallint, girls bigint, boys bigint, other bigint)
language sql stable security invoker set search_path = '' as $$
  select c.id, c.name, c.level::smallint,
         count(distinct e.student_id) filter (where s.gender = 'female'),
         count(distinct e.student_id) filter (where s.gender = 'male'),
         count(distinct e.student_id) filter (where s.gender is null or s.gender not in ('female', 'male'))
    from public.student_enrollment e
    join public.student s on s.id = e.student_id
    join public.section sc on sc.id = e.section_id
    join public.class c on c.id = sc.class_id
   where e.academic_year_id = p_year and coalesce(e.status, 'active') = 'active'
   group by c.id, c.name, c.level
   order by c.level, c.name;
$$;

-- The year's fee bills: billed, collected on them, and what is still open (overdue apart).
create or replace function public.fee_year_totals(p_year bigint)
returns table(billed numeric, collected numeric, due numeric, overdue numeric)
language sql stable security invoker set search_path = '' as $$
  select coalesce(sum(i.amount), 0),
         coalesce(sum(coalesce(i.paid_amount, 0)), 0),
         coalesce(sum(greatest(i.amount - coalesce(i.paid_amount, 0), 0)) filter (where i.status in ('due', 'part') and i.due_date >= (now() at time zone 'Asia/Kolkata')::date), 0),
         coalesce(sum(greatest(i.amount - coalesce(i.paid_amount, 0), 0)) filter (where i.status in ('due', 'part') and i.due_date < (now() at time zone 'Asia/Kolkata')::date), 0)
    from fees.fee_invoice i
   where i.academic_year_id = p_year and i.status <> 'cancelled';
$$;

revoke all on function public.attendance_daily(bigint, int), public.class_gender(bigint), public.fee_year_totals(bigint) from public, anon;
grant execute on function public.attendance_daily(bigint, int), public.class_gender(bigint), public.fee_year_totals(bigint) to authenticated, service_role;

commit;
notify pgrst, 'reload schema';

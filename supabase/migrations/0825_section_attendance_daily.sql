-- Teacher Home: the class teacher's own class, present share per day for the last p_days days that have
-- whole-day attendance (the "My class" trend). One small set-based read; security invoker, so row security
-- keeps the reader to the sections they may see, exactly as acad.attendance_record does. Read-only.
-- Cost: idx_att_section_date (section_id, on_date), one section (~40 students); the latest p_days marked days,
-- whenever they were (a class with no marks this year still shows its most recent days).
begin;

create or replace function public.section_attendance_daily(p_section bigint, p_days int default 30)
returns table(on_date date, present bigint, total bigint)
language sql stable security invoker set search_path = '' as $$
  select d.on_date, d.present, d.total
    from (
      select a.on_date,
             count(*) filter (where a.status in ('present', 'late')) as present,
             count(*) filter (where a.status <> 'holiday') as total
        from acad.attendance_record a
       where a.section_id = p_section
         and a.period is null
       group by a.on_date
      having count(*) filter (where a.status <> 'holiday') > 0
       order by a.on_date desc
       limit least(greatest(coalesce(p_days, 30), 1), 120)
    ) d
   order by d.on_date;
$$;

revoke all on function public.section_attendance_daily(bigint, int) from public, anon;
grant execute on function public.section_attendance_daily(bigint, int) to authenticated;

commit;
notify pgrst, 'reload schema';

-- A campus keeps its copy inside the university's window: the campus form has minutes only, so a window that opens
-- part-way through a minute (15:45:20) accepts a campus opening at 15:45.
begin;
create or replace function public.set_campus_test(p_test bigint, p_opens timestamptz, p_closes timestamptz, p_location text, p_zones bigint[], p_publish boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.test_paper; m public.test_paper;
begin
  select * into c from public.test_paper where id = p_test and school_id = public.current_school_id() and source_test_id is not null;
  if c.id is null or not (coalesce(app.is_exams(), false) or coalesce(app.is_admin_scope(), false)) then raise exception 'Only the campus examinations department can set this test'; end if;
  select * into m from public.test_paper where id = c.source_test_id;
  if p_opens is null or p_closes is null or p_closes <= p_opens then raise exception 'Check the times'; end if;
  if m.id is not null and (p_opens < date_trunc('minute', m.opens_at) or p_closes > m.closes_at) then
    raise exception 'Keep the test between % and % (the university''s window)', to_char(m.opens_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI'), to_char(m.closes_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI');
  end if;
  if p_location not in ('off', 'record', 'inside') then raise exception 'Unknown location setting'; end if;
  if m.id is not null and m.location_mode = 'inside' and p_location <> 'inside' then raise exception 'The university asks for this test to be taken inside the exam areas'; end if;
  if m.id is not null and m.location_mode = 'record' and p_location = 'off' then raise exception 'The university asks for the location to be recorded'; end if;
  if exists (select 1 from unnest(coalesce(p_zones, '{}')) z where not exists (select 1 from public.geo_zone g where g.id = z and g.school_id = c.school_id and g.active)) then raise exception 'Unknown exam area'; end if;
  if p_location = 'inside' and p_publish and not exists (select 1 from public.geo_zone g where g.school_id = c.school_id and g.active) then
    raise exception 'Add the campus''s exam areas first (Settings, Exam areas)';
  end if;
  if exists (select 1 from public.test_attempt a where a.test_id = c.id) and (p_opens > c.opens_at) then raise exception 'Students have started: the test can no longer open later'; end if;
  update public.test_paper set opens_at = p_opens, closes_at = p_closes, location_mode = p_location, zone_ids = coalesce(p_zones, '{}'), published = coalesce(p_publish, published) where id = c.id;
end $$;
revoke all on function public.set_campus_test(bigint, timestamptz, timestamptz, text, bigint[], boolean) from public, anon;
grant execute on function public.set_campus_test(bigint, timestamptz, timestamptz, text, bigint[], boolean) to authenticated;
commit;
notify pgrst, 'reload schema';

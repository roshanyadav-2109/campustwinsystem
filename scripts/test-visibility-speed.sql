-- Students and parents read their announcements quickly (0241); run after the migration.
do $$
declare uid uuid; em text; n int; t timestamptz; ms numeric;
begin
  foreach em in array array['student@kv.demo','parent@kv.demo'] loop
    select id into uid from auth.users where email = em;
    continue when uid is null;
    perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
    perform set_config('request.headers', '{"x-campustwin-school":"snm"}', true);
    perform set_config('role', 'authenticated', true);
    select count(*) into n from public.announcement;  -- warm-up
    t := clock_timestamp();
    select count(*) into n from public.announcement;
    ms := extract(epoch from clock_timestamp() - t) * 1000;
    perform set_config('role', 'postgres', true);
    if ms > 300 then raise exception '% read announcements in % ms', em, round(ms); end if;
  end loop;
end $$;

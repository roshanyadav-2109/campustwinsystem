do $$
declare uid uuid; em text; n int; t timestamptz; ms numeric;
begin
  foreach em in array array['principal@kv.demo','parent@kv.demo','student@kv.demo','conductor@kv.demo','classteacher@kv.demo','office@kv.demo'] loop
    select id into uid from auth.users where email = em;
    continue when uid is null;
    perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
    perform set_config('request.headers', '{"x-campustwin-school":"snm"}', true);
    t := clock_timestamp();
    select count(*) into n from app.my_transport_buses();
    ms := extract(epoch from clock_timestamp() - t) * 1000;
    raise notice '% sees % buses in % ms', em, n, round(ms);
    if ms > 300 then raise exception '% took % ms', em, round(ms); end if;
    -- transport is run by the office or the transport in-charge, not the principal (0257)
    if em = 'office@kv.demo' and n < (select count(*) from ops.bus b join public.school s on s.id = b.school_id where s.slug = 'snm') then
      raise exception 'the office does not see every bus (% seen)', n;
    end if;
  end loop;
end $$;

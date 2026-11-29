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
    if em in ('principal@kv.demo','office@kv.demo') and n <> (select count(*) from public.bus b join public.school s on s.id = b.school_id where s.slug = 'snm') and n < 1 then
      raise exception 'admin sees no buses';
    end if;
  end loop;
end $$;

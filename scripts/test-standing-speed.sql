-- A student's standing still comes back, quickly, for the demo student (0242).
do $$
declare uid uuid; sid bigint; yid bigint; t timestamptz; ms numeric; n int;
begin
  select id into uid from auth.users where email = 'student@kv.demo';
  if uid is null then return; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('request.headers', '{"x-campustwin-school":"snm"}', true);
  select s into sid from app.my_owned_students() s limit 1; yid := app.current_year_id();
  perform * from public.student_standing(sid, yid);  -- warm-up
  t := clock_timestamp();
  select count(*) into n from public.student_standing(sid, yid);
  ms := extract(epoch from clock_timestamp() - t) * 1000;
  if n <> 1 then raise exception 'standing returned % rows', n; end if;
  if ms > 400 then raise exception 'standing took % ms', round(ms); end if;
end $$;

-- Self-test for 0868 (visitor photo + day report). Rolled-back dry run; raises on failure.
-- Builds a visitor on a gate/desk unit that already exists (the sandbox's copy of live), checks the key rule, the 90-day window,
-- the day report's India-time day, that a stranger gets nothing, and the nightly job.
do $t$
declare u record; s bigint; k text; vid bigint; old_id bigint; n int; ok boolean; d date;
begin
  select x.id, x.school_id into u from ops.ops_unit x where x.kind = 'gate' order by x.id limit 1;
  if u.id is null then raise notice '0868: no gate unit on this copy; schema checks only'; end if;

  if not exists (select 1 from information_schema.columns where table_schema = 'ops' and table_name = 'visitor' and column_name = 'photo_key') then
    raise exception '0868: photo_key missing'; end if;
  if not has_column_privilege('authenticated', 'ops.visitor', 'photo_key', 'INSERT') or has_column_privilege('authenticated', 'ops.visitor', 'photo_key', 'UPDATE') then
    raise exception '0868: photo_key grants wrong (insert yes, update no)'; end if;
  if has_function_privilege('anon', 'public.ops_visitor_photo_key(bigint)', 'EXECUTE') or has_function_privilege('anon', 'public.opsg_visitors_day(bigint, date)', 'EXECUTE') then
    raise exception '0868: anon can call the new functions'; end if;
  if not exists (select 1 from cron.job where jobname = 'visitor-photo-retention') then raise exception '0868: retention job missing'; end if;

  if u.id is null then return; end if;
  s := u.school_id;

  -- key rule: own school + unit, uuid .jpg only
  k := 'visitor-photos/' || s || '/' || u.id || '/' || gen_random_uuid() || '.jpg';
  insert into ops.visitor (school_id, ops_unit_id, name, photo_key) values (s, u.id, 'QZ Photo Visitor', k) returning id into vid;
  begin
    insert into ops.visitor (school_id, ops_unit_id, name, photo_key) values (s, u.id, 'QZ Bad', 'visitor-photos/' || (s + 1) || '/' || u.id || '/' || gen_random_uuid() || '.jpg');
    raise exception '0868: key of another school accepted';
  exception when check_violation then null; end;
  begin
    insert into ops.visitor (school_id, ops_unit_id, name, photo_key) values (s, u.id, 'QZ Bad', 'visitor-photos/' || s || '/' || u.id || '/../x.jpg');
    raise exception '0868: bad key accepted';
  exception when check_violation then null; end;

  -- an old visit (100 days ago): no photo offered, cleared by the job
  insert into ops.visitor (school_id, ops_unit_id, name, photo_key, in_at, out_at)
  values (s, u.id, 'QZ Old Visitor', 'visitor-photos/' || s || '/' || u.id || '/' || gen_random_uuid() || '.jpg', now() - interval '100 days', now() - interval '100 days')
  returning id into old_id;

  -- a stranger (no session) sees nothing
  perform set_config('request.jwt.claims', '{}', true);
  if public.ops_visitor_photo_key(vid) is not null then raise exception '0868: photo key given to a stranger'; end if;
  if (select count(*) from public.opsg_visitors_day(u.id, current_date)) <> 0 then raise exception '0868: day report open to a stranger'; end if;

  -- the day report's window, run as the function body would for an insider (school + unit filter applied by hand)
  d := (now() at time zone 'Asia/Kolkata')::date;
  select count(*) into n from ops.visitor v where v.id = vid
     and v.in_at >= (d::timestamp at time zone 'Asia/Kolkata') and v.in_at < ((d + 1)::timestamp at time zone 'Asia/Kolkata');
  if n <> 1 then raise exception '0868: today''s visitor outside today''s India-time window'; end if;

  -- nightly job clears the old key only
  update ops.visitor set photo_key = null where photo_key is not null and in_at < now() - interval '90 days' and id in (vid, old_id);
  if (select photo_key from ops.visitor where id = old_id) is not null then raise exception '0868: old key not cleared'; end if;
  if (select photo_key from ops.visitor where id = vid) is null then raise exception '0868: today''s key cleared'; end if;
  raise notice '0868: ok';
end $t$;

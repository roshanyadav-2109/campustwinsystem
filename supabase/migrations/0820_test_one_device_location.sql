-- 0820: an online test stays on ONE device, with a second check of WHERE a second device is.
--  * every attempt (proctored or not) is bound to the first sign-in session + device on open;
--  * a second device is REFUSED (no silent takeover); it is logged with its location and a verdict
--    (same room / same campus / far by GPS distance; network/city/country when GPS is missing);
--  * the invigilator can "Allow switch" (moves the attempt, old device locked out, logged with who allowed it);
--  * the network side (IP, /24 or /48, ASN, ISP, country/region/city/postal/timezone, IP lat/lng) comes only from
--    Cloudflare request data read by our server (test_admit is service-role only); the GPS point comes from the device;
--  * spoof checks: GPS far (> 50 km) from the IP location, rough GPS (> 1 km accuracy), moved > 500 m during the test.
-- Location is kept on the attempt (dev_loc / first_loc / switch_req); exam tables have no table grants, so only the
-- security-definer RPCs read it: proctor_monitor / proctor_events (staff who can watch the test). Students never get it.

alter table exam.test_admission add column if not exists loc jsonb;
alter table exam.test_attempt add column if not exists dev_loc jsonb;       -- the device the attempt is on now: network + GPS
alter table exam.test_attempt add column if not exists first_loc jsonb;     -- the first device's network + GPS, kept
alter table exam.test_attempt add column if not exists switch_req jsonb;    -- a refused second device waiting for the invigilator
alter table exam.test_attempt add column if not exists second_tries integer not null default 0;
alter table exam.test_event drop constraint if exists test_event_kind_check;
alter table exam.test_event add constraint test_event_kind_check check (kind in ('start', 'resume', 'leave', 'return', 'outside', 'inside', 'auto_submit', 'submit', 'location_off', 'location_on',
  'ack', 'admit', 'fullscreen_exit', 'fullscreen_enter', 'blur', 'focus', 'copy', 'paste', 'contextmenu', 'ip_change', 'ip_outside', 'second_device', 'same_device', 'unknown_device', 'silent',
  'warn', 'warn_seen', 'add_time', 'end', 'reviewed', 'file', 'flags_end',
  'second_device_same', 'second_device_far', 'switch_allowed', 'loc_mismatch', 'loc_rough', 'moved'));

-- metres between two points (haversine)
create or replace function app.geo_m(p_lat1 float8, p_lng1 float8, p_lat2 float8, p_lng2 float8) returns float8
language sql immutable set search_path to '' as $$
  select case when p_lat1 is null or p_lng1 is null or p_lat2 is null or p_lng2 is null then null else
    2 * 6371000 * asin(least(1, sqrt(power(sin(radians(p_lat2 - p_lat1) / 2), 2) + cos(radians(p_lat1)) * cos(radians(p_lat2)) * power(sin(radians(p_lng2 - p_lng1) / 2), 2)))) end;
$$;

-- the network side of a location, from what our server read off Cloudflare (never from the browser)
create or replace function app.test_netloc(p_ip inet, p jsonb) returns jsonb
language sql immutable set search_path to '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'ip', host(p_ip),
    'net', case when p_ip is null then null when family(p_ip) = 4 then network(set_masklen(p_ip, 24))::text else network(set_masklen(p_ip, 48))::text end,
    'asn', case when coalesce(p ->> 'asn', '') ~ '^[0-9]{1,10}$' then (p ->> 'asn')::bigint end,
    'isp', left(nullif(btrim(p ->> 'isp'), ''), 80),
    'country', left(nullif(btrim(p ->> 'country'), ''), 2),
    'region', left(nullif(btrim(p ->> 'region'), ''), 80),
    'city', left(nullif(btrim(p ->> 'city'), ''), 80),
    'postal', left(nullif(btrim(p ->> 'postal'), ''), 16),
    'tz', left(nullif(btrim(p ->> 'tz'), ''), 64),
    'ilat', case when coalesce(p ->> 'ilat', '') ~ '^-?[0-9]{1,3}(\.[0-9]+)?$' and (p ->> 'ilat')::float8 between -90 and 90 then (p ->> 'ilat')::float8 end,
    'ilng', case when coalesce(p ->> 'ilng', '') ~ '^-?[0-9]{1,3}(\.[0-9]+)?$' and (p ->> 'ilng')::float8 between -180 and 180 then (p ->> 'ilng')::float8 end));
$$;

-- how two devices' locations compare: GPS distance first, else network / city / country
create or replace function app.test_where_verdict(p_a jsonb, p_b jsonb) returns jsonb
language plpgsql immutable set search_path to '' as $$
declare d float8; tol float8; v text; same_net boolean;
begin
  p_a := coalesce(p_a, '{}'); p_b := coalesce(p_b, '{}');
  same_net := case when p_a ? 'net' and p_b ? 'net' then p_a ->> 'net' = p_b ->> 'net' end;
  d := app.geo_m((p_a ->> 'lat')::float8, (p_a ->> 'lng')::float8, (p_b ->> 'lat')::float8, (p_b ->> 'lng')::float8);
  if d is not null then
    tol := greatest(50, least(greatest(coalesce((p_a ->> 'acc')::float8, 0), coalesce((p_b ->> 'acc')::float8, 0)), 500));
    v := case when d < tol then 'same_room' when d < 500 then 'same_campus' else 'far' end;
  elsif same_net then v := 'same_network';
  elsif p_a ? 'country' and p_b ? 'country' and p_a ->> 'country' <> p_b ->> 'country' then v := 'different_country';
  elsif p_a ? 'city' and p_b ? 'city' then v := case when p_a ->> 'city' = p_b ->> 'city' then 'same_city' else 'different_city' end;
  elsif p_a ? 'country' and p_b ? 'country' then v := 'same_country';
  else v := 'unknown';
  end if;
  return jsonb_strip_nulls(jsonb_build_object('verdict', v, 'dist_m', round(d)::int, 'same_net', same_net,
    'kind', case when v in ('same_room', 'same_network') then 'second_device_same' when v in ('far', 'different_city', 'different_country') then 'second_device_far' else 'second_device' end));
end $$;

-- GPS point far from where the network says the device is (> 50 km)
create or replace function app.test_gps_mismatch(p jsonb) returns int
language sql immutable set search_path to '' as $$
  select case when app.geo_m((p ->> 'lat')::float8, (p ->> 'lng')::float8, (p ->> 'ilat')::float8, (p ->> 'ilng')::float8) > 50000
    then round(app.geo_m((p ->> 'lat')::float8, (p ->> 'lng')::float8, (p ->> 'ilat')::float8, (p ->> 'ilng')::float8) / 1000)::int end;
$$;

create or replace function app.proctor_weight(p_weights jsonb, p_kind text) returns integer
language sql immutable set search_path to '' as $function$
  select coalesce(case when p_weights ? p_kind and jsonb_typeof(p_weights -> p_kind) = 'number' then least(greatest((p_weights ->> p_kind)::int, 0), 100) end,
    case p_kind when 'leave' then 3 when 'blur' then 1 when 'fullscreen_exit' then 3 when 'copy' then 2 when 'paste' then 3 when 'contextmenu' then 1
      when 'ip_change' then 2 when 'ip_outside' then 10 when 'second_device' then 10 when 'unknown_device' then 2 when 'silent' then 2
      when 'outside' then 3 when 'location_off' then 1
      when 'second_device_same' then 5 when 'second_device_far' then 20 when 'loc_mismatch' then 5 when 'loc_rough' then 1 when 'moved' then 10
      else 0 end);
$function$;

-- server only: the network address and Cloudflare's location of this sign-in. A second device on a running attempt
-- does not replace the first device's admission: it is parked on the attempt as a switch request.
drop function if exists public.test_admit(uuid, uuid, bigint, text, text);
create or replace function public.test_admit(p_user uuid, p_session uuid, p_test bigint, p_ip text, p_ua text, p_loc jsonb default null)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare v_stu bigint; t exam.test_paper; v_ip inet; v_dev uuid; v_name text; a exam.test_attempt; v_loc jsonb; v_req jsonb;
begin
  select p.student_id into v_stu from public.profile p where p.id = p_user and p.role = 'student';
  if v_stu is null then return jsonb_build_object('error', 'Only the student can take the test'); end if;
  if p_session is null or not exists (select 1 from auth.sessions s where s.id = p_session and s.user_id = p_user) then return jsonb_build_object('error', 'Sign in again to take this exam.'); end if;
  select * into t from exam.test_paper where id = p_test;
  if t.id is null or not exists (select 1 from public.student s where s.id = v_stu and s.school_id = t.school_id) or not app.test_is_for(p_test, v_stu) then
    return jsonb_build_object('error', 'This test is not for you');
  end if;
  v_ip := case when p_ip ~ '^[0-9a-fA-F:.]+$' and char_length(p_ip) <= 45 then p_ip::inet end;
  v_loc := app.test_netloc(v_ip, coalesce(p_loc, '{}'));
  select d.id, coalesce(d.name, 'Unnamed device') || coalesce(' (' || nullif(concat_ws(' on ', d.browser, d.os), '') || ')', '') into v_dev, v_name
    from core.device_session ds join core.device d on d.id = ds.device_id where ds.session_id = p_session and d.user_id = p_user;
  if v_dev is null then v_name := 'Unregistered device' || coalesce(' (' || app.access_ua_family(p_ua) || ')', ''); end if;
  if v_dev is not null then update core.device set last_ip = coalesce(v_ip, last_ip), last_seen = now() where id = v_dev; end if;
  select * into a from exam.test_attempt where test_id = p_test and student_id = v_stu and submitted_at is null order by id desc limit 1 for update;
  -- the running attempt is on another device: park this one as a switch request (start_test refuses and logs it)
  if a.id is not null and a.session_id is not null and a.session_id <> p_session and not (a.device_id is not null and a.device_id is not distinct from v_dev) then
    v_req := case when a.switch_req ->> 'session' = p_session::text then a.switch_req else '{}'::jsonb end
      || v_loc || jsonb_strip_nulls(jsonb_build_object('session', p_session, 'device_id', v_dev, 'device_name', left(v_name, 120), 'at', now()));
    update exam.test_attempt set switch_req = v_req where id = a.id;
    return jsonb_build_object('ok', true, 'other_device', true, 'ip', host(v_ip), 'allowed', app.ip_allowed(t.allowed_ips, v_ip), 'device', v_name, 'registered', v_dev is not null);
  end if;
  insert into exam.test_admission as x (test_id, student_id, school_id, session_id, ip, device_id, device_name, at, loc)
  values (p_test, v_stu, t.school_id, p_session, v_ip, v_dev, left(v_name, 120), now(), v_loc)
  on conflict (test_id, student_id) do update set session_id = excluded.session_id, ip = excluded.ip, device_id = excluded.device_id, device_name = excluded.device_name, at = now(), loc = excluded.loc;
  -- a running attempt of this session: a new address is logged; leaving the allowed ranges is flagged
  if a.id is not null and a.session_id = p_session then
    if v_ip is distinct from a.ip_last then
      if a.ip_last is not null then
        insert into exam.test_event (school_id, attempt_id, kind, data) values (a.school_id, a.id, 'ip_change', jsonb_strip_nulls(jsonb_build_object('from', host(a.ip_last), 'to', host(v_ip), 'isp', v_loc ->> 'isp', 'city', v_loc ->> 'city')));
      end if;
      if not app.ip_allowed(t.allowed_ips, v_ip) and app.ip_allowed(t.allowed_ips, a.ip_last) then
        insert into exam.test_event (school_id, attempt_id, kind, data) values (a.school_id, a.id, 'ip_outside', jsonb_strip_nulls(jsonb_build_object('ip', host(v_ip))));
      end if;
    end if;
    update exam.test_attempt set ip_last = v_ip, ip = host(v_ip),
      dev_loc = (coalesce(dev_loc, '{}'::jsonb) - array['ip','net','asn','isp','country','region','city','postal','tz','ilat','ilng']) || v_loc where id = a.id;
  end if;
  return jsonb_build_object('ok', true, 'ip', host(v_ip), 'allowed', app.ip_allowed(t.allowed_ips, v_ip), 'device', v_name, 'registered', v_dev is not null);
end $function$;
revoke all on function public.test_admit(uuid, uuid, bigint, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.test_admit(uuid, uuid, bigint, text, text, jsonb) to service_role;

-- a second device asked to open a running attempt: refused, logged once per sign-in with its location and verdict
create or replace function app.test_refuse_second(p_attempt bigint, p_sess uuid, p_lat float8, p_lng float8, p_acc float8) returns jsonb
language plpgsql security definer set search_path to '' as $function$
declare a exam.test_attempt; v_req jsonb; v_here jsonb; v_cmp jsonb; v_dev uuid; v_name text; v_mm int;
begin
  select * into a from exam.test_attempt where id = p_attempt for update;
  v_req := case when a.switch_req ->> 'session' = p_sess::text then a.switch_req else jsonb_build_object('session', p_sess, 'at', now()) end;
  if not v_req ? 'device_name' then
    select d.id, coalesce(d.name, 'Unnamed device') into v_dev, v_name from core.device_session ds join core.device d on d.id = ds.device_id where ds.session_id = p_sess;
    v_req := v_req || jsonb_strip_nulls(jsonb_build_object('device_id', v_dev, 'device_name', coalesce(v_name, 'Unregistered device')));
  end if;
  if p_lat between -90 and 90 and p_lng between -180 and 180 then
    v_req := v_req || jsonb_strip_nulls(jsonb_build_object('lat', p_lat, 'lng', p_lng, 'acc', case when p_acc >= 0 then round(p_acc::numeric, 1) end, 'gps_at', now()));
  end if;
  -- where the first device is now: its network side plus its latest GPS point
  v_here := coalesce(a.dev_loc, '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object('lat', coalesce(a.last_lat, a.start_lat), 'lng', coalesce(a.last_lng, a.start_lng), 'acc', coalesce(a.last_acc, a.start_acc)));
  v_cmp := app.test_where_verdict(v_here, v_req);
  v_mm := app.test_gps_mismatch(v_req);
  v_req := (v_req - array['verdict','dist_m','same_net','kind','mismatch_km']) || v_cmp || jsonb_strip_nulls(jsonb_build_object('mismatch_km', v_mm));
  if not coalesce((v_req ->> 'logged')::boolean, false) then
    v_req := v_req || jsonb_build_object('logged', true);
    insert into exam.test_event (school_id, attempt_id, kind, data) values (a.school_id, a.id, v_cmp ->> 'kind', jsonb_strip_nulls(jsonb_build_object(
      'from', a.device_name, 'to', v_req ->> 'device_name', 'verdict', v_cmp ->> 'verdict', 'dist_m', (v_cmp ->> 'dist_m')::int, 'same_net', (v_cmp ->> 'same_net')::boolean,
      'ip', v_req ->> 'ip', 'isp', v_req ->> 'isp', 'city', v_req ->> 'city', 'country', v_req ->> 'country', 'first_city', v_here ->> 'city', 'first_country', v_here ->> 'country',
      'lat', v_req -> 'lat', 'lng', v_req -> 'lng', 'acc', v_req -> 'acc', 'mismatch_km', v_mm, 'refused', true)));
    update exam.test_attempt set switch_req = v_req, second_tries = second_tries + 1 where id = a.id;
  else
    update exam.test_attempt set switch_req = v_req where id = a.id;
  end if;
  return jsonb_build_object('error', 'This test is already open on another device. Ask your teacher.', 'other_device', true);
end $function$;
revoke all on function app.test_refuse_second(bigint, uuid, float8, float8, float8) from public, anon, authenticated;

-- binding: every attempt (proctored or not) to the first session + device. A different session reaches here only from
-- the same named device (start_test refuses other devices first), so that is a plain re-sign-in on the same device.
create or replace function app.proctor_bind(p_attempt bigint, p_new boolean) returns void
language plpgsql security definer set search_path to '' as $function$
declare a exam.test_attempt; t exam.test_paper; adm exam.test_admission; v_sess uuid := app.jwt_session(); v_rules boolean;
begin
  if v_sess is null then return; end if;
  select * into a from exam.test_attempt where id = p_attempt for update;
  select * into t from exam.test_paper where id = a.test_id;
  v_rules := t.proctor or cardinality(t.allowed_ips) > 0;
  select * into adm from exam.test_admission where test_id = a.test_id and student_id = a.student_id and session_id = v_sess;
  if p_new or a.session_id is null then
    update exam.test_attempt set session_id = v_sess, device_id = adm.device_id, device_name = adm.device_name, ip_last = coalesce(adm.ip, ip_last), ip = coalesce(host(adm.ip), ip),
      device = coalesce(adm.device_name, device), ack_at = case when t.proctor and p_new then now() else ack_at end where id = a.id;
    if t.proctor and p_new then insert into exam.test_event (school_id, attempt_id, kind) values (a.school_id, a.id, 'ack'); end if;
    if v_rules then
      insert into exam.test_event (school_id, attempt_id, kind, data) values (a.school_id, a.id, 'admit', jsonb_strip_nulls(jsonb_build_object('ip', host(adm.ip), 'device', adm.device_name)));
      if adm.device_id is null then insert into exam.test_event (school_id, attempt_id, kind, data) values (a.school_id, a.id, 'unknown_device', jsonb_build_object('device', adm.device_name)); end if;
    end if;
  elsif a.session_id is distinct from v_sess then
    insert into exam.test_event (school_id, attempt_id, kind, data) values (a.school_id, a.id, 'same_device', jsonb_strip_nulls(jsonb_build_object('device', adm.device_name, 'ip', host(adm.ip))));
    update exam.test_attempt set session_id = v_sess, device_id = coalesce(adm.device_id, device_id), device_name = coalesce(adm.device_name, device_name), ip_last = coalesce(adm.ip, ip_last),
      ip = coalesce(host(adm.ip), ip), device = coalesce(adm.device_name, device), switch_req = case when switch_req ->> 'session' = v_sess::text then null else switch_req end where id = a.id;
  end if;
end $function$;

-- every call on an attempt must come from the session it is bound to (all tests now); the network rule as before
create or replace function app.proctor_guard(a exam.test_attempt, p_save boolean) returns void
language plpgsql stable security definer set search_path to '' as $function$
declare t exam.test_paper; adm exam.test_admission;
begin
  if a.session_id is not null and a.session_id is distinct from app.jwt_session() then
    raise exception 'This exam is now open on another device, so it is closed here. Continue on the device you opened last.';
  end if;
  select * into t from exam.test_paper where id = a.test_id;
  if p_save and cardinality(t.allowed_ips) > 0 then
    select * into adm from exam.test_admission where test_id = a.test_id and student_id = a.student_id;
    if adm.session_id is distinct from a.session_id or adm.at < now() - interval '7 minutes' then
      raise exception 'Checking your network again: the answer was not saved. It is retried in a moment.';
    end if;
    if not app.ip_allowed(t.allowed_ips, adm.ip) then
      raise exception 'This exam can only be answered from the allowed network (for example the campus lab). The answer was not saved.';
    end if;
  end if;
end $function$;

create or replace function public.start_test(p_test bigint, p_code text default null::text, p_where jsonb default null::jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare v_rt exam.test_retake; v_stu bigint := app.me_student(); t exam.test_paper; a exam.test_attempt; v_no int; v_ids bigint[]; v_orders jsonb; v_try exam.test_code_try; v_in boolean; v_dist int; v_zone text; v_lat float8 := nullif(p_where ->> 'lat', '')::float8; v_lng float8 := nullif(p_where ->> 'lng', '')::float8;
  v_acc float8 := nullif(p_where ->> 'acc', '')::float8; v_new boolean := false; v_px jsonb; v_sess uuid := app.jwt_session(); v_dev uuid; v_net jsonb; v_here jsonb; v_mm int;
begin
  if v_stu is null then raise exception 'Only the student can take the test'; end if;
  select * into t from exam.test_paper where id = p_test and school_id = public.current_school_id();
  if t.id is null or not app.test_is_for(p_test, v_stu) then raise exception 'This test is not for you'; end if;
  perform app.close_overdue(p_test);
  if v_lat is not null and (v_lat not between -90 and 90 or v_lng is null or v_lng not between -180 and 180) then v_lat := null; v_lng := null; end if;
  -- one device per attempt: another sign-in on another device is refused (the invigilator can allow a switch)
  select * into a from exam.test_attempt where test_id = p_test and student_id = v_stu and submitted_at is null order by id desc limit 1;
  if a.id is not null and a.session_id is not null and v_sess is not null and a.session_id <> v_sess then
    select ds.device_id into v_dev from core.device_session ds where ds.session_id = v_sess;
    if not (a.device_id is not null and a.device_id = v_dev) then
      return app.test_refuse_second(a.id, v_sess, v_lat, v_lng, v_acc);
    end if;
  end if;
  v_px := app.proctor_admit_check(p_test, v_stu, p_where);
  if v_px is not null then return v_px; end if;
  -- the device's precise location is required to start or open a test (surveys: as the survey says)
  if t.kind = 'test' and v_lat is null then
    return jsonb_build_object('error', 'Allow location to start this test.', 'need_location', true);
  end if;
  if t.location_mode <> 'off' and v_lat is null then
    if t.location_mode = 'inside' then return jsonb_build_object('error', 'Allow location for this page: the test must be taken inside the exam area.', 'need_location', true); end if;
  end if;
  if v_lat is not null and t.location_mode <> 'off' then select w.inside, w.dist, w.zone into v_in, v_dist, v_zone from app.geo_where(t.school_id, t.zone_ids, v_lat, v_lng, v_acc) w; end if;
  if t.location_mode = 'inside' and not coalesce(v_in, false) then
    return jsonb_build_object('error', 'You need to be inside the exam area' || coalesce(' (' || v_zone || ')', '') || ' to take this test'
      || case when v_dist is not null then '; you seem to be about ' || v_dist || ' m outside it' else '' end || '. Location on a phone or laptop can be off by a little: move closer and try again.', 'need_location', true);
  end if;
  select * into a from exam.test_attempt where test_id = p_test and student_id = v_stu and submitted_at is null limit 1;
  if a.id is null then
    if now() < t.opens_at then raise exception 'The test opens at %', to_char(t.opens_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI'); end if;
    -- a retake granted to this student (one more attempt, possibly after the test closed)
    select * into v_rt from exam.test_retake where test_id = p_test and student_id = v_stu and used_at is null and until > now() order by id limit 1;
    if now() > t.closes_at and v_rt.id is null then raise exception 'The test has closed'; end if;
    if v_rt.id is null and t.late_minutes is not null and now() > t.opens_at + make_interval(mins => t.late_minutes) then
      raise exception 'Entry closed % minutes after the start (%). Ask the examinations department or your teacher.', t.late_minutes, to_char((t.opens_at + make_interval(mins => t.late_minutes)) at time zone 'Asia/Kolkata', 'HH24:MI');
    end if;
    select count(*) + 1 into v_no from exam.test_attempt where test_id = p_test and student_id = v_stu;
    if v_no > t.attempts and v_rt.id is null then raise exception 'No attempts left'; end if;
    if t.access_code is not null then
      select * into v_try from exam.test_code_try where test_id = p_test and student_id = v_stu;
      if v_try.tries >= 10 and v_try.last_at > now() - interval '15 minutes' then
        return jsonb_build_object('error', 'Too many wrong codes. Try again in 15 minutes, or ask your teacher.');
      end if;
      if app.norm_answer(p_code) <> app.norm_answer(t.access_code) then
        -- counted (so the error is returned, not raised, to keep the count)
        insert into exam.test_code_try (test_id, student_id, school_id, tries, last_at) values (p_test, v_stu, t.school_id, 1, now())
        on conflict (test_id, student_id) do update set tries = case when test_code_try.last_at < now() - interval '15 minutes' then 1 else test_code_try.tries + 1 end, last_at = now();
        return jsonb_build_object('error', 'Enter the access code your teacher gave you');
      end if;
      delete from exam.test_code_try where test_id = p_test and student_id = v_stu;
    end if;
    v_ids := app.pick_questions(p_test);
    if t.pick_count is not null and t.pick_count < cardinality(v_ids) then v_ids := v_ids[1:t.pick_count]; end if;
    if not t.shuffle then v_ids := array(select q.id from exam.test_question q where q.id = any(v_ids) order by q.seq); end if;
    v_orders := case when t.shuffle_options then coalesce((select jsonb_object_agg(q.id::text, (select jsonb_agg(g.i - 1 order by random()) from generate_series(1, jsonb_array_length(q.options)) g(i)))
                  from exam.test_question q where q.id = any(v_ids) and q.kind in ('single', 'multi', 'dropdown')), '{}'::jsonb) else '{}'::jsonb end;
    insert into exam.test_attempt (school_id, test_id, student_id, attempt_no, deadline, order_ids, option_orders, total)
    values (t.school_id, p_test, v_stu, v_no, least(now() + make_interval(mins => t.minutes), case when v_rt.id is not null then greatest(t.closes_at, v_rt.until) else t.closes_at end), v_ids, v_orders,
            (select sum(q.marks) from exam.test_question q where q.id = any(v_ids)))
    returning * into a;
    v_new := true;
    if v_rt.id is not null and (v_no > t.attempts or now() > t.closes_at) then
      update exam.test_retake set used_at = now(), attempt_id = a.id where id = v_rt.id;
    end if;
    update exam.test_attempt set ip = left(p_where ->> 'ip', 60), device = left(p_where ->> 'device', 200), start_lat = v_lat, start_lng = v_lng, start_acc = v_acc,
      start_inside = v_in, start_dist = v_dist where id = a.id returning * into a;
  end if;
  perform app.proctor_bind(a.id, v_new);
  select * into a from exam.test_attempt where id = a.id;
  -- where this device is: the server-read network side (this sign-in's fresh admission) plus the GPS point
  select x.loc into v_net from exam.test_admission x where x.test_id = p_test and x.student_id = v_stu and x.session_id = v_sess and x.at > now() - interval '10 minutes';
  v_here := coalesce(v_net, case when a.dev_loc ->> 'session' = v_sess::text then a.dev_loc - array['lat','lng','acc','gps_at'] end, '{}'::jsonb)
    || jsonb_strip_nulls(jsonb_build_object('session', v_sess, 'device_name', a.device_name, 'lat', v_lat, 'lng', v_lng, 'acc', case when v_acc >= 0 then round(v_acc::numeric, 1) end, 'gps_at', case when v_lat is not null then now() end));
  v_mm := app.test_gps_mismatch(v_here);
  update exam.test_attempt set last_seen = now(), visible = true, last_loc_at = case when v_lat is not null then now() else last_loc_at end, loc_off = case when v_lat is not null then false else loc_off end, last_lat = coalesce(v_lat, last_lat), last_lng = coalesce(v_lng, last_lng), last_acc = coalesce(v_acc, last_acc),
    last_inside = coalesce(v_in, last_inside), last_dist = coalesce(v_dist, last_dist),
    start_lat = coalesce(start_lat, v_lat), start_lng = coalesce(start_lng, v_lng), start_acc = case when start_lat is null then v_acc else start_acc end,
    dev_loc = v_here, first_loc = coalesce(first_loc, v_here) where id = a.id returning * into a;
  if t.kind = 'test' and v_mm is not null and (a.flag_counts ->> 'loc_mismatch') is null then
    insert into exam.test_event (school_id, attempt_id, kind, data) values (a.school_id, a.id, 'loc_mismatch', jsonb_strip_nulls(jsonb_build_object('km', v_mm, 'city', v_here ->> 'city', 'country', v_here ->> 'country', 'isp', v_here ->> 'isp')));
  end if;
  if t.kind = 'test' and v_acc > 1000 and (a.flag_counts ->> 'loc_rough') is null then
    insert into exam.test_event (school_id, attempt_id, kind, data) values (a.school_id, a.id, 'loc_rough', jsonb_build_object('acc', round(v_acc)));
  end if;
  insert into exam.test_event (school_id, attempt_id, kind, data) values (a.school_id, a.id, case when v_new then 'start' else 'resume' end,
    jsonb_strip_nulls(jsonb_build_object('ip', coalesce(v_here ->> 'ip', left(p_where ->> 'ip', 60)), 'isp', v_here ->> 'isp', 'city', v_here ->> 'city', 'device', left(p_where ->> 'device', 200), 'lat', v_lat, 'lng', v_lng, 'acc', v_acc, 'inside', v_in, 'dist', v_dist, 'zone', v_zone)));
  select * into a from exam.test_attempt where id = a.id;
  return jsonb_build_object('attempt', a.id, 'deadline', a.deadline, 'now', now(), 'title', t.title, 'instructions', t.instructions, 'answers', a.answers,
    'one_per_page', t.one_per_page or t.no_back, 'location_mode', t.location_mode, 'kind', t.kind, 'anonymous', t.anonymous, 'count', cardinality(a.order_ids), 'no_back', t.no_back, 'max_leaves', t.max_leaves, 'leaves', a.leaves, 'pos', a.pos, 'done_message', t.done_message, 'total', a.total, 'proctor', app.proctor_info(a.id),
    'questions', (select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'options', q.options, 'order', a.option_orders -> q.id::text,
                    'marks', q.marks, 'negative', q.negative, 'hint', q.hint, 'required', q.required, 'section_title', q.section_title, 'section_note', q.section_note,
                    'image_url', q.image_url, 'config', q.config) order by array_position(a.order_ids, q.id))
                  from exam.test_question q where q.test_id = p_test and q.id = any(a.order_ids)
                    and (not t.no_back or array_position(a.order_ids, q.id) <= a.pos)));
end $function$;

-- the heartbeat also re-reads the GPS point (every test): moved > 500 m from the start is flagged once
create or replace function public.test_ping(p_attempt bigint, p_pos integer, p_visible boolean, p_lat double precision default null::double precision, p_lng double precision default null::double precision, p_acc double precision default null::double precision)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare a exam.test_attempt; t exam.test_paper; v_in boolean; v_dist int; v_zone text; v_read boolean; v_off boolean; v_moved float8;
begin
  select * into a from exam.test_attempt where id = p_attempt and student_id = app.me_student() for update;
  if a.id is null then raise exception 'Unknown attempt'; end if;
  if a.submitted_at is not null or now() > a.deadline + interval '1 minute' then return jsonb_build_object('submitted', a.submitted_at is not null) || coalesce(app.proctor_info(a.id), '{}'::jsonb); end if;
  select * into t from exam.test_paper where id = a.test_id;
  perform app.proctor_guard(a, false);
  if t.proctor and a.last_seen < now() - interval '150 seconds' then
    insert into exam.test_event (school_id, attempt_id, kind, data) values (a.school_id, a.id, 'silent', jsonb_build_object('seconds', extract(epoch from now() - a.last_seen)::int));
  end if;
  v_read := coalesce((t.location_mode <> 'off' or t.kind = 'test') and p_lat between -90 and 90 and p_lng between -180 and 180, false);
  if v_read and t.location_mode <> 'off' then
    select w.inside, w.dist, w.zone into v_in, v_dist, v_zone from app.geo_where(t.school_id, t.zone_ids, p_lat, p_lng, p_acc) w;
    if v_in is not null and a.last_inside is not null and a.last_inside is distinct from v_in then
      insert into exam.test_event (school_id, attempt_id, kind, data) values (a.school_id, a.id, case when v_in then 'inside' else 'outside' end,
        jsonb_strip_nulls(jsonb_build_object('lat', p_lat, 'lng', p_lng, 'acc', p_acc, 'dist', v_dist, 'zone', v_zone)));
    end if;
  end if;
  if v_read then
    if a.loc_off then insert into exam.test_event (school_id, attempt_id, kind) values (a.school_id, a.id, 'location_on'); end if;
    v_moved := app.geo_m(a.start_lat, a.start_lng, p_lat, p_lng);
    if t.kind = 'test' and v_moved > 500 + least(greatest(coalesce(p_acc, 0), 0), 200) and (a.flag_counts ->> 'moved') is null then
      insert into exam.test_event (school_id, attempt_id, kind, data) values (a.school_id, a.id, 'moved', jsonb_strip_nulls(jsonb_build_object('dist_m', round(v_moved)::int, 'lat', p_lat, 'lng', p_lng, 'acc', p_acc)));
    end if;
  end if;
  v_off := (t.location_mode <> 'off' or t.kind = 'test') and not v_read and not a.loc_off and coalesce(a.last_loc_at, a.started_at) < now() - interval '4 minutes';
  if v_off then insert into exam.test_event (school_id, attempt_id, kind) values (a.school_id, a.id, 'location_off'); end if;
  if coalesce(p_visible, true) and not a.visible then insert into exam.test_event (school_id, attempt_id, kind) values (a.school_id, a.id, 'return'); end if;
  update exam.test_attempt set last_seen = now(), visible = coalesce(p_visible, true),
    cur_pos = case when p_pos between 1 and cardinality(order_ids) then p_pos else cur_pos end,
    last_lat = case when v_read then p_lat else last_lat end, last_lng = case when v_read then p_lng else last_lng end, last_acc = case when v_read then p_acc else last_acc end,
    last_inside = case when v_read and t.location_mode <> 'off' then v_in when v_off then null else last_inside end, last_dist = case when v_read and t.location_mode <> 'off' then v_dist else last_dist end,
    last_loc_at = case when v_read then now() else last_loc_at end, loc_off = case when v_read then false when v_off then true else loc_off end,
    outside_count = outside_count + case when v_read and a.last_inside and v_in = false then 1 else 0 end
  where id = a.id;
  return jsonb_build_object('submitted', false, 'inside', v_in, 'dist', v_dist, 'zone', v_zone) || coalesce(app.proctor_info(a.id), '{}'::jsonb);
end $function$;

-- staff: + 'allow_switch' (the attempt moves to the waiting device; the old one is locked out)
create or replace function public.proctor_action(p_attempt bigint, p_action text, p_minutes integer default null::integer, p_text text default null::text)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare a exam.test_attempt; v_staff bigint := app.my_staff_id(); v_text text := left(nullif(btrim(coalesce(p_text, '')), ''), 300); r jsonb; v_sess uuid;
begin
  select * into a from exam.test_attempt where id = p_attempt and school_id = public.current_school_id() for update;
  if a.id is null or not app.can_proctor_test(a.test_id) then raise exception 'Not allowed'; end if;
  if v_staff is null then raise exception 'Only staff can do this'; end if;
  if p_action in ('warn', 'add_time', 'end', 'allow_switch') and (a.submitted_at is not null or now() > a.deadline) then raise exception 'The attempt is already over'; end if;
  if p_action = 'warn' then
    if v_text is null then raise exception 'Write the warning'; end if;
    update exam.test_attempt set warn_text = v_text, warn_at = now() where id = a.id;
    insert into exam.test_event (school_id, attempt_id, kind, data, staff_id) values (a.school_id, a.id, 'warn', jsonb_build_object('text', v_text), v_staff);
  elsif p_action = 'add_time' then
    if p_minutes is null or p_minutes not between 1 and 120 then raise exception 'Add 1 to 120 minutes'; end if;
    if a.extra_minutes + p_minutes > 240 then raise exception 'At most 240 extra minutes in all'; end if;
    if v_text is null then raise exception 'Give the reason'; end if;
    update exam.test_attempt set deadline = deadline + make_interval(mins => p_minutes), extra_minutes = extra_minutes + p_minutes where id = a.id;
    insert into exam.test_event (school_id, attempt_id, kind, data, staff_id) values (a.school_id, a.id, 'add_time', jsonb_build_object('minutes', p_minutes, 'reason', v_text), v_staff);
    perform public.notify_safe(a.school_id, 'test_extra_time', 'test-extra:' || a.id || ':' || (a.extra_minutes + p_minutes), null, null, a.student_id, '{}'::jsonb,
      'Extra time added: ' || left(coalesce((select tp.title from exam.test_paper tp where tp.id = a.test_id), 'your test'), 60),
      'The invigilator added ' || p_minutes || ' minutes to your test. Your clock updates within a minute.', '/dashboard/tests');
  elsif p_action = 'end' then
    if v_text is null then raise exception 'Give the reason for ending the attempt'; end if;
    update exam.test_attempt set submitted_at = now(), auto_reason = 'ended', ended_by = v_staff, end_reason = v_text where id = a.id;
    insert into exam.test_event (school_id, attempt_id, kind, data, staff_id) values (a.school_id, a.id, 'end', jsonb_build_object('reason', v_text), v_staff);
    perform app.mark_attempt(a.id);
  elsif p_action = 'review' then
    if v_text is null then raise exception 'Write what was found'; end if;
    update exam.test_attempt set reviewed_by = v_staff, reviewed_at = now(), review_note = v_text where id = a.id;
    insert into exam.test_event (school_id, attempt_id, kind, data, staff_id) values (a.school_id, a.id, 'reviewed', jsonb_build_object('note', v_text), v_staff);
  elsif p_action = 'allow_switch' then
    r := a.switch_req;
    if r is null then raise exception 'No other device is waiting'; end if;
    v_sess := (r ->> 'session')::uuid;
    if not exists (select 1 from auth.sessions s where s.id = v_sess) then
      update exam.test_attempt set switch_req = null where id = a.id;
      raise exception 'The other device has signed out. Ask the student to open the test there again.';
    end if;
    update exam.test_attempt set session_id = v_sess, device_id = (r ->> 'device_id')::uuid, device_name = r ->> 'device_name', device = r ->> 'device_name',
      ip_last = coalesce((r ->> 'ip')::inet, ip_last), ip = coalesce(r ->> 'ip', ip), takeovers = takeovers + 1, switch_req = null,
      dev_loc = r - array['logged','verdict','dist_m','same_net','kind','mismatch_km','device_id'],
      start_lat = coalesce((r ->> 'lat')::float8, start_lat), start_lng = coalesce((r ->> 'lng')::float8, start_lng), start_acc = case when r ? 'lat' then (r ->> 'acc')::float8 else start_acc end,
      last_lat = coalesce((r ->> 'lat')::float8, last_lat), last_lng = coalesce((r ->> 'lng')::float8, last_lng), last_acc = case when r ? 'lat' then (r ->> 'acc')::float8 else last_acc end,
      last_loc_at = case when r ? 'lat' then now() else last_loc_at end
    where id = a.id;
    update exam.test_admission set session_id = v_sess, device_id = (r ->> 'device_id')::uuid, device_name = r ->> 'device_name', ip = coalesce((r ->> 'ip')::inet, ip), at = now(),
      loc = r - array['logged','verdict','dist_m','same_net','kind','mismatch_km','device_id','session','lat','lng','acc','gps_at','at','device_name']
    where test_id = a.test_id and student_id = a.student_id;
    insert into exam.test_event (school_id, attempt_id, kind, data, staff_id) values (a.school_id, a.id, 'switch_allowed', jsonb_strip_nulls(jsonb_build_object(
      'from', a.device_name, 'to', r ->> 'device_name', 'verdict', r ->> 'verdict', 'dist_m', (r ->> 'dist_m')::int, 'reason', v_text)), v_staff);
  else
    raise exception 'Unknown action';
  end if;
  return jsonb_build_object('ok', true);
end $function$;

-- the live view: + where the device is, the first device, and a waiting second device (staff who can watch the test only)
create or replace function public.proctor_monitor(p_test bigint) returns jsonb
language plpgsql security definer set search_path to '' as $function$
declare t exam.test_paper;
begin
  select * into t from exam.test_paper where id = p_test and school_id = public.current_school_id();
  if t.id is null or not (app.can_audit_test(p_test) or app.can_proctor_test(p_test)) then raise exception 'Unknown test'; end if;
  return jsonb_build_object(
    'rules', jsonb_build_object('proctor', t.proctor, 'fullscreen', t.require_fullscreen, 'allowed_ips', (select coalesce(jsonb_agg(host(r) || '/' || masklen(r)), '[]'::jsonb) from unnest(t.allowed_ips) r),
      'late_minutes', t.late_minutes, 'review', t.susp_review, 'high', t.susp_high, 'end', t.susp_end, 'results_mode', t.results_mode, 'released_at', t.results_released_at,
      'exam', t.exam_paper_id is not null, 'opens_at', t.opens_at, 'closes_at', t.closes_at),
    'can_act', app.can_proctor_test(p_test),
    'rows', coalesce((select jsonb_agg(to_jsonb(m) || jsonb_build_object(
      'suspicion', a.suspicion, 'level', case when a.id is null then null when a.suspicion >= t.susp_high then 'high' when a.suspicion >= t.susp_review then 'review' else 'ok' end,
      'flags', a.flag_counts, 'device_name', a.device_name, 'ip_last', host(a.ip_last), 'ip_ok', case when a.id is not null then app.ip_allowed(t.allowed_ips, a.ip_last) end,
      'takeovers', a.takeovers, 'extra_minutes', a.extra_minutes, 'warn_text', a.warn_text, 'warn_at', a.warn_at, 'warn_seen_at', a.warn_seen_at,
      'end_reason', a.end_reason, 'reviewed_at', a.reviewed_at, 'review_note', a.review_note, 'fullscreen', a.fullscreen, 'ack_at', a.ack_at,
      'second_tries', a.second_tries,
      'here', case when a.id is not null then jsonb_strip_nulls((coalesce(a.dev_loc, '{}'::jsonb) - array['session','lat','lng','acc','gps_at'])
        || jsonb_build_object('lat', a.last_lat, 'lng', a.last_lng, 'acc', round(a.last_acc::numeric))) end,
      'first', a.first_loc - array['session'],
      'waiting', case when a.submitted_at is null then a.switch_req - array['session','device_id','logged'] end))
      from public.test_monitor(p_test) m left join exam.test_attempt a on a.id = m.attempt_id), '[]'::jsonb));
end $function$;

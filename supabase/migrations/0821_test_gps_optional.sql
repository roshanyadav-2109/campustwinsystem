-- 0821: precise GPS becomes OPTIONAL to start an online test (the one-device rule of 0820 stays exactly as it is).
-- Why: the live site still runs a build from before 0820 that never sends GPS for tests without a location rule, so
-- 0820's "Allow location to start this test." blocked students. Until the new client is deployed:
--  * a test starts without GPS; the network/IP data the server already records is still saved, and a low-weight
--    flag 'no_gps' (weight 1, once per attempt) is logged for the teacher;
--  * with GPS (new client) 0820's checks are unchanged: distance verdicts for a second device, GPS-vs-network
--    mismatch, rough GPS, moved > 500 m;
--  * a test that never had GPS is not also flagged 'location_off' by the check-in while GPS is optional;
--  * a second device is still refused and the invigilator's "Allow switch" works as in 0820 (not touched here);
--  * an exam area set by the teacher (location_mode 'inside') still needs location, as before.
-- Switch: app.test_require_gps(). After the new client is deployed, set require_gps = true with this one line:
--   create or replace function app.test_require_gps() returns boolean language sql stable set search_path to '' as $$ select true $$;

create or replace function app.test_require_gps() returns boolean language sql stable set search_path to '' as $$ select false $$;

alter table exam.test_event drop constraint if exists test_event_kind_check;
alter table exam.test_event add constraint test_event_kind_check check (kind in ('start', 'resume', 'leave', 'return', 'outside', 'inside', 'auto_submit', 'submit', 'location_off', 'location_on',
  'ack', 'admit', 'fullscreen_exit', 'fullscreen_enter', 'blur', 'focus', 'copy', 'paste', 'contextmenu', 'ip_change', 'ip_outside', 'second_device', 'same_device', 'unknown_device', 'silent',
  'warn', 'warn_seen', 'add_time', 'end', 'reviewed', 'file', 'flags_end',
  'second_device_same', 'second_device_far', 'switch_allowed', 'loc_mismatch', 'loc_rough', 'moved', 'no_gps')) not valid;
alter table exam.test_event validate constraint test_event_kind_check;

create or replace function app.proctor_weight(p_weights jsonb, p_kind text) returns integer
language sql immutable set search_path to '' as $function$
  select coalesce(case when p_weights ? p_kind and jsonb_typeof(p_weights -> p_kind) = 'number' then least(greatest((p_weights ->> p_kind)::int, 0), 100) end,
    case p_kind when 'leave' then 3 when 'blur' then 1 when 'fullscreen_exit' then 3 when 'copy' then 2 when 'paste' then 3 when 'contextmenu' then 1
      when 'ip_change' then 2 when 'ip_outside' then 10 when 'second_device' then 10 when 'unknown_device' then 2 when 'silent' then 2
      when 'outside' then 3 when 'location_off' then 1
      when 'second_device_same' then 5 when 'second_device_far' then 20 when 'loc_mismatch' then 5 when 'loc_rough' then 1 when 'moved' then 10
      when 'no_gps' then 1
      else 0 end);
$function$;

-- as 0820, except GPS is required only while app.test_require_gps(); without it 'no_gps' is logged once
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
  -- 0821: the device's precise location is required to start a test only while app.test_require_gps() is true
  -- (off until the new client is deployed; without GPS the test starts and 'no_gps' is logged below)
  if t.kind = 'test' and v_lat is null and app.test_require_gps() then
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
  if t.kind = 'test' and v_lat is null and not exists (select 1 from exam.test_event e where e.attempt_id = a.id and e.kind = 'no_gps') then
    insert into exam.test_event (school_id, attempt_id, kind, data) values (a.school_id, a.id, 'no_gps', jsonb_strip_nulls(jsonb_build_object('ip', coalesce(v_here ->> 'ip', left(p_where ->> 'ip', 60)), 'isp', v_here ->> 'isp', 'city', v_here ->> 'city')));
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

-- as 0820, except 'location_off' is not raised for a test that never had GPS while GPS is optional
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
  -- 0821: a test that never had GPS (already flagged 'no_gps') is not flagged 'location_off' as well while GPS is optional
  v_off := (t.location_mode <> 'off' or (t.kind = 'test' and (app.test_require_gps() or a.start_lat is not null))) and not v_read and not a.loc_off and coalesce(a.last_loc_at, a.started_at) < now() - interval '4 minutes';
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

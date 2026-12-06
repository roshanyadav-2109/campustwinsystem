-- 0845: the exam room (one per exam, switched on by those who run it). For a large online exam the busy calls of the students
-- (saving an answer, the check-in) go through Cloudflare's exam room (apps/jobs/src/exam.ts) instead of each going to the
-- database on its own: the room gathers them for a few milliseconds and sends them as one call, and the Start of the exam is
-- let in a few at a time instead of all at once.
--   - The rules are not copied: every gathered call runs the same database function as before (save_test_answer,
--     test_ping) as that student, with that student's verified sign-in and request details (the school header the school
--     choice reads; IP, country and browser, which the audit functions read: a student's save or check-in writes no audit
--     row today, and anything that ever does sees the student's details, not the room's). Each call answers on its own: a
--     refusal is the same text the student got before; one student's refusal does not touch another's call.
--   - An answer is shown "saved" only after the database has committed it (as before); the room keeps nothing.
--   - The room is reached only by the service key (the jobs Worker, which checks the sign-in's signature first).
--   - Off for every exam until switched on (test_paper.room); test_admit tells the website whether it is on.
-- scripts/test-0845.sql: the same answers and the same refusals (other device, network, allowed network, time up, submitted,
-- unknown question, no going back, too long, file, does not fit, another student's attempt) through the room as directly;
-- several students in one call; the check-in's answer is the same; the attempt row, events and any audit rows are the same.
-- Undo: data/migrations/revert/0845_revert.sql (test_admit as before; the functions and the column dropped).

alter table exam.test_paper add column if not exists room boolean not null default false;

-- The switch: those who run the test (as publish_test).
create or replace function public.set_test_room(p_id bigint, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update exam.test_paper t set room = coalesce(p_on, false) where t.id = p_id and t.school_id = public.current_school_id() and app.runs_test(t.id, t.subject_id, t.section_ids);
  if not found then raise exception 'Unknown test'; end if;
end $$;
revoke all on function public.set_test_room(bigint, boolean) from public, anon;
grant execute on function public.set_test_room(bigint, boolean) to authenticated;

-- The gathered calls, each as its student. Items: {"op": "save", "c": <claims>, "h": <headers>, "a": attempt, "q": question,
-- "v": value} or {"op": "ping", "c", "h", "a", "pos", "vis", "lat", "lng", "acc"}. Answers, in order: {"ok": true} /
-- {"ok": true, "data": <the check-in's answer>} / {"ok": false, "code": <sqlstate>, "error": <message>}.
-- Up to 50 items (each runs in its own savepoint; more than 64 in one transaction would slow every other session).
-- The jobs Worker sends back to the direct way any call that ended in a lock wait or a cancel (55P03, 57014, 40001, 40P01).
create or replace function public.exam_room_run(p_items jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  it jsonb; v_out jsonb := '[]'::jsonb; v_res jsonb; v_state text; v_msg text;
  v_claims text := current_setting('request.jwt.claims', true); v_headers text := current_setting('request.headers', true);
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 50 then raise exception 'exam_room_run takes up to 50 items'; end if;
  -- a call waiting over 5 s for a lock (another request on the same attempt) gives up alone (55P03) and the room sends it
  -- back to the direct way, instead of the whole batch waiting
  perform set_config('lock_timeout', '5s', true);
  for it in select x from jsonb_array_elements(p_items) x loop
    begin
      if jsonb_typeof(it -> 'c') is distinct from 'object' or it -> 'c' ->> 'role' is distinct from 'authenticated'
         or coalesce(it -> 'c' ->> 'sub', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'Sign in again';
      end if;
      perform set_config('request.jwt.claims', (it -> 'c')::text, true);
      perform set_config('request.headers', (case when jsonb_typeof(it -> 'h') = 'object' then it -> 'h' else '{}'::jsonb end)::text, true);
      if it ->> 'op' = 'save' then
        -- a JSON null is the database's null, as the data API passes it
        perform public.save_test_answer((it ->> 'a')::bigint, (it ->> 'q')::bigint, nullif(it -> 'v', 'null'::jsonb));
        v_res := '{"ok": true}'::jsonb;
      elsif it ->> 'op' = 'ping' then
        v_res := jsonb_build_object('ok', true, 'data', public.test_ping((it ->> 'a')::bigint, (it ->> 'pos')::integer, (it ->> 'vis')::boolean,
                                                                        (it ->> 'lat')::float8, (it ->> 'lng')::float8, (it ->> 'acc')::float8));
      else
        raise exception 'Unknown call';
      end if;
    exception when others then
      get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
      v_res := jsonb_build_object('ok', false, 'code', v_state, 'error', v_msg);
    end;
    v_out := v_out || jsonb_build_array(v_res);
  end loop;
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  perform set_config('request.headers', coalesce(v_headers, ''), true);
  return v_out;
end $$;
-- service key only (the jobs Worker); owned by postgres, as the functions it calls
alter function public.exam_room_run(jsonb) owner to postgres;
revoke all on function public.exam_room_run(jsonb) from public, anon, authenticated;
grant execute on function public.exam_room_run(jsonb) to service_role;

-- test_admit as live, and it says whether the exam room is on ('room').
CREATE OR REPLACE FUNCTION public.test_admit(p_user uuid, p_session uuid, p_test bigint, p_ip text, p_ua text, p_loc jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    return jsonb_build_object('ok', true, 'other_device', true, 'ip', host(v_ip), 'allowed', app.ip_allowed(t.allowed_ips, v_ip), 'device', v_name, 'registered', v_dev is not null, 'room', t.room);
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
  return jsonb_build_object('ok', true, 'ip', host(v_ip), 'allowed', app.ip_allowed(t.allowed_ips, v_ip), 'device', v_name, 'registered', v_dev is not null, 'room', t.room);
end $function$;

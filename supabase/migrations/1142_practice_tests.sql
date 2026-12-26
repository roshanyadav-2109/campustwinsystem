-- 1142: practice tests (Digii comparison, row 43). A teacher marks an online test as practice: a student takes it as often as they
-- like (or up to the number set) between its dates and sees the score and right answers after each try. It never goes to the marks
-- register, internal marks, reports or results. Only additions: an ordinary test behaves as before. Schools, colleges, universities.

alter table exam.test_paper add column if not exists practice boolean not null default false;
alter table exam.test_paper add column if not exists practice_limit int check (practice_limit between 1 and 100);

/* every way a test row is written goes through this: the rules of a practice test hold whatever function or page writes it */
create or replace function app.test_practice_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' and new.source_test_id is not null then
    -- a university test sent to a campus stays what it is at the university
    select s.practice, s.practice_limit into new.practice, new.practice_limit from exam.test_paper s where s.id = new.source_test_id;
    new.practice := coalesce(new.practice, false);
  end if;
  if tg_op = 'UPDATE' and new.practice is distinct from old.practice and exists (select 1 from exam.test_attempt a where a.test_id = old.id) then
    raise exception 'Students have already started this test, so it cannot be changed to or from practice';
  end if;
  if not new.practice then new.practice_limit := null; return new; end if;
  if new.kind <> 'test' then raise exception 'A survey cannot be a practice test'; end if;
  if new.exam_paper_id is not null then raise exception 'An online exam cannot be a practice test'; end if;
  if new.marks_sent_at is not null or cardinality(new.marks_assessment_ids) > 0 then raise exception 'A practice test never goes to the marks register'; end if;
  -- attempts stays 1: the number of tries is practice_limit (start_test), and after_submit then shows the answers after each try
  new.attempts := 1; new.show_answers := 'after_submit'; new.results_mode := 'instant'; new.late_minutes := null;
  new.proctor := false; new.require_fullscreen := false; new.location_mode := 'off'; new.room := false; new.max_leaves := null;
  return new;
end $$;
drop trigger if exists trg_test_practice on exam.test_paper;
create trigger trg_test_practice before insert or update on exam.test_paper for each row execute function app.test_practice_guard();

create or replace function app.test_practice_question() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.kind in ('short', 'long', 'file') and exists (select 1 from exam.test_paper t where t.id = new.test_id and t.practice) then
    raise exception 'A practice test marks itself: remove the questions you would have to mark';
  end if;
  return new;
end $$;
drop trigger if exists trg_test_practice_question on exam.test_question;
create trigger trg_test_practice_question before insert or update of kind, test_id on exam.test_question for each row execute function app.test_practice_question();

create or replace function app.test_practice_retake() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from exam.test_paper t where t.id = new.test_id and t.practice) then raise exception 'A practice test needs no retake: the student can try again'; end if;
  return new;
end $$;
drop trigger if exists trg_test_practice_retake on exam.test_retake;
create trigger trg_test_practice_retake before insert on exam.test_retake for each row execute function app.test_practice_retake();
revoke all on function app.test_practice_guard(), app.test_practice_question(), app.test_practice_retake() from public, anon, authenticated;

create or replace function public.set_test_practice(p_id bigint, p_on boolean, p_limit int default null) returns void
language plpgsql security definer set search_path = '' as $$
declare t exam.test_paper;
begin
  select * into t from exam.test_paper where id = p_id and school_id = public.current_school_id() for update;
  if t.id is null or not app.runs_test(t.id, t.subject_id, t.section_ids) then raise exception 'Unknown test'; end if;
  if t.source_test_id is not null then raise exception 'This test comes from the university: it is set there'; end if;
  if p_limit is not null and p_limit not between 1 and 100 then raise exception 'Tries allowed: 1 to 100, or empty for any number'; end if;
  if coalesce(p_on, false) and exists (select 1 from exam.test_question q where q.test_id = p_id and q.kind in ('short', 'long', 'file')) then
    raise exception 'A practice test marks itself: remove the questions you would have to mark';
  end if;
  update exam.test_paper set practice = coalesce(p_on, false), practice_limit = p_limit where id = p_id;
end $$;

/* which tests are practice, by test id: a student also gets their own tries, best and last score */
create or replace function public.practice_tests() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(t.id::text, jsonb_build_object('limit', t.practice_limit, 'tries', m.tries, 'best', m.best, 'last', m.last)), '{}'::jsonb)
  from exam.test_paper t
  left join lateral (select count(*)::int tries, max(a.score) best, (array_agg(a.score order by a.attempt_no desc))[1] last
    from exam.test_attempt a where a.test_id = t.id and a.student_id = app.me_student() and a.submitted_at is not null) m on true
  where t.school_id = public.current_school_id() and t.academic_year_id = app.current_year_id() and t.practice
    and ((app.me_student() is not null and t.published and app.test_is_for(t.id, app.me_student()))
      or (app.my_staff_id() is not null and (app.can_watch_test(t.id) or coalesce(app.is_exams(), false))));
$$;

/* for the teacher of a practice test: who tried, how often, the best and the last score */
create or replace function public.practice_results(p_test bigint)
returns table (student_id bigint, student_name text, section text, tries int, best numeric, last numeric, total numeric, last_at timestamptz)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare t exam.test_paper;
begin
  select * into t from exam.test_paper x where x.id = p_test and x.school_id = public.current_school_id();
  if t.id is null or not t.practice or not app.runs_test(t.id, t.subject_id, t.section_ids) then raise exception 'Unknown test'; end if;
  perform app.close_overdue(p_test);
  return query
  select m.student_id, st.full_name, c.name || '-' || s.name, m.tries, m.best, m.last, m.total, m.last_at
  from (select a.student_id, count(*)::int tries, max(a.score) best, (array_agg(a.score order by a.attempt_no desc))[1] last,
          (array_agg(a.total order by a.attempt_no desc))[1] total, max(a.submitted_at) last_at
        from exam.test_attempt a where a.test_id = p_test and a.submitted_at is not null group by a.student_id) m
  join public.student st on st.id = m.student_id
  left join public.student_enrollment e on e.student_id = m.student_id and e.academic_year_id = t.academic_year_id and e.status = 'active'
  left join public.section s on s.id = e.section_id left join public.class c on c.id = s.class_id
  order by st.full_name;
end $$;
revoke all on function public.set_test_practice(bigint, boolean, int), public.practice_tests(), public.practice_results(bigint) from public, anon;
grant execute on function public.set_test_practice(bigint, boolean, int), public.practice_tests(), public.practice_results(bigint) to authenticated;

/* start_test and copy_test_extras: their text as it stood, with the practice lines added */
CREATE OR REPLACE FUNCTION public.start_test(p_test bigint, p_code text DEFAULT NULL::text, p_where jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    if v_no > t.attempts and v_rt.id is null and not t.practice then raise exception 'No attempts left'; end if;
    -- 1142: a practice test has its own number of tries (none set: any number)
    if t.practice and t.practice_limit is not null and v_no > t.practice_limit then raise exception 'No tries left'; end if;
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
end $function$
;
CREATE OR REPLACE FUNCTION app.copy_test_extras(p_from bigint, p_to bigint)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  update exam.test_paper d set pool_picks = s.pool_picks, proctor = s.proctor, require_fullscreen = s.require_fullscreen, allowed_ips = s.allowed_ips, late_minutes = s.late_minutes,
    results_mode = s.results_mode, susp_review = s.susp_review, susp_high = s.susp_high, susp_end = s.susp_end, proctor_weights = s.proctor_weights, practice = s.practice, practice_limit = s.practice_limit
  from exam.test_paper s where s.id = p_from and d.id = p_to;
  update exam.test_question d set pool = s.pool, bank_id = s.bank_id from exam.test_question s where s.test_id = p_from and d.test_id = p_to and d.seq = s.seq;
$function$
;

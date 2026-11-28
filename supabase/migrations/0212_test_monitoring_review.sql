-- After review of 0209: a survey's kind and anonymity are fixed once anyone has answered; copying a test copies all of
-- it; removing an exam area takes it out of the tests that chose it; with no going back the next question comes from
-- its own call (no "opened again" entry, no location gate in the middle); a student whose location stops for two
-- minutes shows as "location not shared"; the examinations department's summary carries no live position; an
-- anonymous survey shows who responded but not when, and its summary only from 5 responses; one update per check-in.
begin;

alter table public.test_attempt add column if not exists last_loc_at timestamptz, add column if not exists loc_off boolean not null default false;
alter table public.test_event drop constraint if exists test_event_kind_check;
alter table public.test_event add constraint test_event_kind_check check (kind in ('start', 'resume', 'leave', 'return', 'outside', 'inside', 'auto_submit', 'submit', 'location_off', 'location_on'));

create or replace function public.save_test(p_id bigint, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_id bigint := p_id; v_sub bigint := (p ->> 'subject_id')::bigint;
  v_secs bigint[] := array(select jsonb_array_elements_text(coalesce(p -> 'section_ids', '[]'::jsonb))::bigint); q jsonb; i int := 0; v_kind text;
  v_code text := nullif(btrim(coalesce(p ->> 'access_code', '')), ''); v_pick int := nullif(p ->> 'pick_count', '')::int; v_n int;
  v_loc text := coalesce(nullif(p ->> 'location_mode', ''), 'off'); v_zones bigint[] := array(select jsonb_array_elements_text(coalesce(p -> 'zone_ids', '[]'::jsonb))::bigint); v_cfg jsonb; v_min int; v_max int; v_survey boolean := coalesce(p ->> 'kind', 'test') = 'survey';
begin
  if not exists (select 1 from public.subject where id = v_sub and school_id = v_school) then raise exception 'Choose the subject'; end if;
  if not app.can_run_test(v_sub, v_secs) then raise exception 'Only the subject''s teacher (of every section chosen) can set this test'; end if;
  if v_id is not null and not exists (select 1 from public.test_paper t where t.id = v_id and t.school_id = v_school and app.can_run_test(t.subject_id, t.section_ids)) then raise exception 'Unknown test'; end if;
  if jsonb_array_length(coalesce(p -> 'questions', '[]'::jsonb)) = 0 then raise exception 'Add at least one question'; end if;
  if v_code is not null and char_length(v_code) not between 3 and 40 then raise exception 'The access code is 3 to 40 characters'; end if;
  if v_loc not in ('off', 'record', 'inside') then raise exception 'Unknown location setting'; end if;
  if exists (select 1 from unnest(v_zones) z where not exists (select 1 from public.geo_zone g where g.id = z and g.school_id = v_school and g.active)) then raise exception 'Unknown exam area'; end if;
  if v_loc = 'inside' and not exists (select 1 from public.geo_zone g where g.school_id = v_school and g.active) then
    raise exception 'Add the exam areas first (Settings, Exam areas), then choose where students must be';
  end if;
  if v_id is null then
    insert into public.test_paper (school_id, academic_year_id, subject_id, section_ids, title, instructions, opens_at, closes_at, minutes, attempts, shuffle, show_answers, created_by)
    values (v_school, app.current_year_id(), v_sub, v_secs, left(trim(p ->> 'title'), 160), left(nullif(trim(p ->> 'instructions'), ''), 2000), (p ->> 'opens_at')::timestamptz, (p ->> 'closes_at')::timestamptz,
            (p ->> 'minutes')::int, coalesce((p ->> 'attempts')::int, 1), coalesce((p ->> 'shuffle')::boolean, false), coalesce(p ->> 'show_answers', 'after_close'), app.my_staff_id())
    returning id into v_id;
  else
    update public.test_paper set subject_id = v_sub, section_ids = v_secs, title = left(trim(p ->> 'title'), 160), instructions = left(nullif(trim(p ->> 'instructions'), ''), 2000),
      opens_at = (p ->> 'opens_at')::timestamptz, closes_at = (p ->> 'closes_at')::timestamptz, minutes = (p ->> 'minutes')::int, attempts = coalesce((p ->> 'attempts')::int, 1),
      shuffle = coalesce((p ->> 'shuffle')::boolean, false), show_answers = coalesce(p ->> 'show_answers', 'after_close') where id = v_id;
  end if;
  update public.test_paper set shuffle_options = coalesce((p ->> 'shuffle_options')::boolean, false), one_per_page = coalesce((p ->> 'one_per_page')::boolean, false),
    no_back = coalesce((p ->> 'no_back')::boolean, false), access_code = v_code, max_leaves = nullif(p ->> 'max_leaves', '')::int,
    pass_marks = nullif(p ->> 'pass_marks', '')::numeric, pick_count = v_pick, done_message = left(nullif(btrim(coalesce(p ->> 'done_message', '')), ''), 1000), location_mode = v_loc, zone_ids = v_zones, kind = case when exists (select 1 from public.test_attempt x where x.test_id = v_id) then kind when v_survey then 'survey' else 'test' end,
    anonymous = case when exists (select 1 from public.test_attempt x where x.test_id = v_id) then anonymous else v_survey and coalesce((p ->> 'anonymous')::boolean, false) end
  where id = v_id;
  if exists (select 1 from public.test_attempt where test_id = v_id) then   -- the questions stay as they were
    select count(*) into v_n from public.test_question where test_id = v_id;
    if v_pick is not null and v_pick > v_n then raise exception 'The test has only % questions to pick from', v_n; end if;
    return v_id;
  end if;
  delete from public.test_question where test_id = v_id;
  for q in select * from jsonb_array_elements(p -> 'questions') loop
    i := i + 1;
    v_kind := q ->> 'kind';
    if v_kind is null or v_kind not in ('single', 'multi', 'dropdown', 'truefalse', 'number', 'text', 'short', 'scale', 'grid') then raise exception 'Question %: unknown kind', i; end if;
    if nullif(trim(q ->> 'prompt'), '') is null then raise exception 'Question %: write the question', i; end if;
    if v_kind in ('single', 'multi', 'dropdown', 'grid') and (jsonb_typeof(q -> 'options') is distinct from 'array' or jsonb_array_length(q -> 'options') < 2 or jsonb_array_length(q -> 'options') > case when v_kind = 'grid' then 10 else 50 end) then
      raise exception 'Question %: give 2 to % choices', i, case when v_kind = 'grid' then 10 else 50 end;
    end if;
    v_cfg := '{}'::jsonb;
    if v_kind = 'scale' then
      v_min := coalesce(nullif(q -> 'config' ->> 'min', '')::int, 1); v_max := coalesce(nullif(q -> 'config' ->> 'max', '')::int, 5);
      if v_min not in (0, 1) or v_max not between 2 and 10 then raise exception 'Question %: the scale runs from 0 or 1 up to 2 to 10', i; end if;
      v_cfg := jsonb_build_object('min', v_min, 'max', v_max, 'low', left(coalesce(q -> 'config' ->> 'low', ''), 60), 'high', left(coalesce(q -> 'config' ->> 'high', ''), 60));
    elsif v_kind = 'grid' then
      if jsonb_typeof(q -> 'config' -> 'rows') is distinct from 'array' or jsonb_array_length(q -> 'config' -> 'rows') not between 1 and 20
         or exists (select 1 from jsonb_array_elements(q -> 'config' -> 'rows') x where jsonb_typeof(x) <> 'string' or btrim(x #>> '{}') = '' or char_length(x #>> '{}') > 200) then
        raise exception 'Question %: give 1 to 20 rows', i;
      end if;
      v_cfg := jsonb_build_object('rows', q -> 'config' -> 'rows');
    end if;
    if v_survey then
      null;   -- a survey: nothing to mark
    elsif v_kind = 'scale' then
      if (q -> 'answer') is not null and q -> 'answer' <> 'null'::jsonb and not app.answer_ok('scale', '[]'::jsonb, q -> 'answer', v_cfg) then raise exception 'Question %: the correct point is outside the scale', i; end if;
    elsif v_kind = 'grid' then
      if not app.answer_ok('grid', q -> 'options', q -> 'answer', v_cfg) or jsonb_typeof(q -> 'answer') is distinct from 'array'
         or exists (select 1 from jsonb_array_elements(q -> 'answer') x where x = 'null'::jsonb) then raise exception 'Question %: mark the correct choice in every row', i; end if;
    elsif v_kind = 'text' then
      if jsonb_typeof(q -> 'answer') is distinct from 'array' or jsonb_array_length(q -> 'answer') = 0 or jsonb_array_length(q -> 'answer') > 20
         or exists (select 1 from jsonb_array_elements(q -> 'answer') x where jsonb_typeof(x) <> 'string' or btrim(x #>> '{}') = '' or char_length(x #>> '{}') > 300) then
        raise exception 'Question %: give the accepted answers', i;
      end if;
    elsif v_kind <> 'short' and ((q -> 'answer') is null or q -> 'answer' = 'null'::jsonb or not app.answer_ok(v_kind, coalesce(q -> 'options', '[]'::jsonb), case when v_kind = 'number' then q -> 'answer' -> 'value' else q -> 'answer' end)
        or (v_kind = 'multi' and jsonb_array_length(q -> 'answer') = 0)
        or (v_kind = 'number' and (jsonb_typeof(q -> 'answer' -> 'value') is distinct from 'number' or jsonb_typeof(coalesce(q -> 'answer' -> 'tolerance', '0'::jsonb)) <> 'number'))) then
      raise exception 'Question %: give the correct answer', i;
    end if;
    if not app.test_image_ok(v_school, nullif(q ->> 'image_url', '')) then raise exception 'Question %: the picture did not upload; add it again', i; end if;
    insert into public.test_question (school_id, test_id, seq, kind, prompt, options, answer, marks, negative, hint, feedback, required, section_title, section_note, image_url, config)
    values (v_school, v_id, i, v_kind, left(trim(q ->> 'prompt'), 4000), case when v_kind in ('single', 'multi', 'dropdown', 'grid') then q -> 'options' else '[]'::jsonb end,
            case when v_survey or v_kind = 'short' or q -> 'answer' = 'null'::jsonb then null else q -> 'answer' end,
            case when v_survey or (v_kind = 'scale' and (q -> 'answer' is null or q -> 'answer' = 'null'::jsonb)) then 0 else coalesce((q ->> 'marks')::numeric, 1) end,
            case when v_survey or v_kind = 'grid' then 0 else coalesce((q ->> 'negative')::numeric, 0) end,
            left(nullif(btrim(coalesce(q ->> 'hint', '')), ''), 1000), left(nullif(btrim(coalesce(q ->> 'feedback', '')), ''), 2000), coalesce((q ->> 'required')::boolean, false),
            left(nullif(btrim(coalesce(q ->> 'section_title', '')), ''), 200), left(nullif(btrim(coalesce(q ->> 'section_note', '')), ''), 1000), nullif(q ->> 'image_url', ''), v_cfg);
  end loop;
  if v_pick is not null and v_pick > i then raise exception 'The test has only % questions to pick from', i; end if;
  return v_id;
end $$;
create or replace function public.copy_test(p_id bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare t public.test_paper; v_id bigint;
begin
  select * into t from public.test_paper where id = p_id and school_id = public.current_school_id();
  if t.id is null or not app.can_run_test(t.subject_id, t.section_ids) then raise exception 'Unknown test'; end if;
  insert into public.test_paper (school_id, academic_year_id, subject_id, section_ids, title, instructions, opens_at, closes_at, minutes, attempts, shuffle, show_answers, created_by,
                                 shuffle_options, one_per_page, no_back, access_code, max_leaves, pass_marks, pick_count, done_message, kind, anonymous, location_mode, zone_ids)
  values (t.school_id, app.current_year_id(), t.subject_id, t.section_ids, left('Copy of ' || t.title, 160), t.instructions, greatest(t.opens_at, now()), greatest(t.closes_at, now() + interval '7 days'),
          t.minutes, t.attempts, t.shuffle, t.show_answers, app.my_staff_id(), t.shuffle_options, t.one_per_page, t.no_back, t.access_code, t.max_leaves, t.pass_marks, t.pick_count, t.done_message,
          t.kind, t.anonymous, t.location_mode, array(select z from unnest(t.zone_ids) z where exists (select 1 from public.geo_zone g where g.id = z and g.active)))
  returning id into v_id;
  insert into public.test_question (school_id, test_id, seq, kind, prompt, options, answer, marks, negative, hint, feedback, required, section_title, section_note, image_url, config)
  select school_id, v_id, seq, kind, prompt, options, answer, marks, negative, hint, feedback, required, section_title, section_note, image_url, config from public.test_question where test_id = p_id;
  return v_id;
end $$;
create or replace function public.remove_geo_zone(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (coalesce(app.is_admin_scope(), false) or coalesce(app.is_exams(), false)) then raise exception 'Exam areas are kept by the office or the examinations department'; end if;
  update public.geo_zone set active = false where id = p_id and school_id = public.current_school_id();
  if not found then raise exception 'Unknown area'; end if;
  update public.test_paper set zone_ids = array_remove(zone_ids, p_id) where school_id = public.current_school_id() and p_id = any(zone_ids);
end $$;
update public.test_paper t set zone_ids = array(select z from unnest(t.zone_ids) z where exists (select 1 from public.geo_zone g where g.id = z and g.active)) where cardinality(t.zone_ids) > 0;

create or replace function public.start_test(p_test bigint, p_code text default null, p_where jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_stu bigint := app.me_student(); t public.test_paper; a public.test_attempt; v_no int; v_ids bigint[]; v_orders jsonb; v_try public.test_code_try; v_in boolean; v_dist int; v_zone text; v_lat float8 := nullif(p_where ->> 'lat', '')::float8; v_lng float8 := nullif(p_where ->> 'lng', '')::float8;
  v_acc float8 := nullif(p_where ->> 'acc', '')::float8; v_new boolean := false;
begin
  if v_stu is null then raise exception 'Only the student can take the test'; end if;
  select * into t from public.test_paper where id = p_test and school_id = public.current_school_id();
  if t.id is null or not app.test_is_for(p_test, v_stu) then raise exception 'This test is not for you'; end if;
  perform app.close_overdue(p_test);
  -- where the student is: required inside the exam areas, or only recorded
  if t.location_mode <> 'off' and (v_lat is null or v_lng is null or v_lat not between -90 and 90 or v_lng not between -180 and 180) then
    if t.location_mode = 'inside' then return jsonb_build_object('error', 'Allow location for this page: the test must be taken inside the exam area.', 'need_location', true); end if;
    v_lat := null; v_lng := null;
  end if;
  if v_lat is not null then select w.inside, w.dist, w.zone into v_in, v_dist, v_zone from app.geo_where(t.school_id, t.zone_ids, v_lat, v_lng, v_acc) w; end if;
  if t.location_mode = 'inside' and not coalesce(v_in, false) then
    return jsonb_build_object('error', 'You need to be inside the exam area' || coalesce(' (' || v_zone || ')', '') || ' to take this test'
      || case when v_dist is not null then '; you seem to be about ' || v_dist || ' m outside it' else '' end || '. Location on a phone or laptop can be off by a little: move closer and try again.', 'need_location', true);
  end if;
  select * into a from public.test_attempt where test_id = p_test and student_id = v_stu and submitted_at is null limit 1;
  if a.id is null then
    if now() < t.opens_at then raise exception 'The test opens at %', to_char(t.opens_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI'); end if;
    if now() > t.closes_at then raise exception 'The test has closed'; end if;
    select count(*) + 1 into v_no from public.test_attempt where test_id = p_test and student_id = v_stu;
    if v_no > t.attempts then raise exception 'No attempts left'; end if;
    if t.access_code is not null then
      select * into v_try from public.test_code_try where test_id = p_test and student_id = v_stu;
      if v_try.tries >= 10 and v_try.last_at > now() - interval '15 minutes' then
        return jsonb_build_object('error', 'Too many wrong codes. Try again in 15 minutes, or ask your teacher.');
      end if;
      if app.norm_answer(p_code) <> app.norm_answer(t.access_code) then
        -- counted (so the error is returned, not raised, to keep the count)
        insert into public.test_code_try (test_id, student_id, school_id, tries, last_at) values (p_test, v_stu, t.school_id, 1, now())
        on conflict (test_id, student_id) do update set tries = case when test_code_try.last_at < now() - interval '15 minutes' then 1 else test_code_try.tries + 1 end, last_at = now();
        return jsonb_build_object('error', 'Enter the access code your teacher gave you');
      end if;
      delete from public.test_code_try where test_id = p_test and student_id = v_stu;
    end if;
    v_ids := array(select q.id from public.test_question q where q.test_id = p_test order by random());
    if t.pick_count is not null and t.pick_count < cardinality(v_ids) then v_ids := v_ids[1:t.pick_count]; end if;
    if not t.shuffle then v_ids := array(select q.id from public.test_question q where q.id = any(v_ids) order by q.seq); end if;
    v_orders := case when t.shuffle_options then coalesce((select jsonb_object_agg(q.id::text, (select jsonb_agg(g.i - 1 order by random()) from generate_series(1, jsonb_array_length(q.options)) g(i)))
                  from public.test_question q where q.id = any(v_ids) and q.kind in ('single', 'multi', 'dropdown')), '{}'::jsonb) else '{}'::jsonb end;
    insert into public.test_attempt (school_id, test_id, student_id, attempt_no, deadline, order_ids, option_orders, total)
    values (t.school_id, p_test, v_stu, v_no, least(now() + make_interval(mins => t.minutes), t.closes_at), v_ids, v_orders,
            (select sum(q.marks) from public.test_question q where q.id = any(v_ids)))
    returning * into a;
    v_new := true;
    update public.test_attempt set ip = left(p_where ->> 'ip', 60), device = left(p_where ->> 'device', 200), start_lat = v_lat, start_lng = v_lng, start_acc = v_acc,
      start_inside = v_in, start_dist = v_dist where id = a.id returning * into a;
  end if;
  update public.test_attempt set last_seen = now(), visible = true, last_loc_at = case when v_lat is not null then now() else last_loc_at end, loc_off = case when v_lat is not null then false else loc_off end, last_lat = coalesce(v_lat, last_lat), last_lng = coalesce(v_lng, last_lng), last_acc = coalesce(v_acc, last_acc),
    last_inside = coalesce(v_in, last_inside), last_dist = coalesce(v_dist, last_dist) where id = a.id returning * into a;
  insert into public.test_event (school_id, attempt_id, kind, data) values (a.school_id, a.id, case when v_new then 'start' else 'resume' end,
    jsonb_strip_nulls(jsonb_build_object('ip', left(p_where ->> 'ip', 60), 'device', left(p_where ->> 'device', 200), 'lat', v_lat, 'lng', v_lng, 'acc', v_acc, 'inside', v_in, 'dist', v_dist, 'zone', v_zone)));
  return jsonb_build_object('attempt', a.id, 'deadline', a.deadline, 'now', now(), 'title', t.title, 'instructions', t.instructions, 'answers', a.answers,
    'one_per_page', t.one_per_page or t.no_back, 'location_mode', t.location_mode, 'kind', t.kind, 'anonymous', t.anonymous, 'count', cardinality(a.order_ids), 'no_back', t.no_back, 'max_leaves', t.max_leaves, 'leaves', a.leaves, 'pos', a.pos, 'done_message', t.done_message, 'total', a.total,
    'questions', (select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'options', q.options, 'order', a.option_orders -> q.id::text,
                    'marks', q.marks, 'negative', q.negative, 'hint', q.hint, 'required', q.required, 'section_title', q.section_title, 'section_note', q.section_note,
                    'image_url', q.image_url, 'config', q.config) order by array_position(a.order_ids, q.id))
                  from public.test_question q where q.test_id = p_test and q.id = any(a.order_ids)
                    and (not t.no_back or array_position(a.order_ids, q.id) <= a.pos)));
end $$;

create or replace function public.test_next(p_attempt bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.test_attempt; t public.test_paper;
begin
  select * into a from public.test_attempt where id = p_attempt and student_id = app.me_student() for update;
  if a.id is null or a.submitted_at is not null then raise exception 'Unknown attempt'; end if;
  if now() > a.deadline then raise exception 'Time is up'; end if;
  select * into t from public.test_paper where id = a.test_id;
  update public.test_attempt set pos = least(pos + 1, cardinality(order_ids)), cur_pos = least(pos + 1, cardinality(order_ids)), last_seen = now() where id = a.id returning * into a;
  return jsonb_build_object('pos', a.pos, 'questions', (select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'options', q.options, 'order', a.option_orders -> q.id::text,
      'marks', q.marks, 'negative', q.negative, 'hint', q.hint, 'required', q.required, 'section_title', q.section_title, 'section_note', q.section_note, 'image_url', q.image_url, 'config', q.config)
      order by array_position(a.order_ids, q.id))
    from public.test_question q where q.test_id = a.test_id and q.id = any(a.order_ids) and (not t.no_back or array_position(a.order_ids, q.id) <= a.pos)));
end $$;
revoke all on function public.test_next(bigint) from public, anon;
grant execute on function public.test_next(bigint) to authenticated;

-- a check-in: one update; no reading for two minutes = location not shared (noted once)
create or replace function public.test_ping(p_attempt bigint, p_pos int, p_visible boolean, p_lat float8 default null, p_lng float8 default null, p_acc float8 default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.test_attempt; t public.test_paper; v_in boolean; v_dist int; v_zone text; v_read boolean; v_off boolean;
begin
  select * into a from public.test_attempt where id = p_attempt and student_id = app.me_student() for update;
  if a.id is null then raise exception 'Unknown attempt'; end if;
  if a.submitted_at is not null or now() > a.deadline + interval '1 minute' then return jsonb_build_object('submitted', a.submitted_at is not null); end if;
  select * into t from public.test_paper where id = a.test_id;
  v_read := coalesce(t.location_mode <> 'off' and p_lat between -90 and 90 and p_lng between -180 and 180, false);
  if v_read then
    select w.inside, w.dist, w.zone into v_in, v_dist, v_zone from app.geo_where(t.school_id, t.zone_ids, p_lat, p_lng, p_acc) w;
    if v_in is not null and a.last_inside is not null and a.last_inside is distinct from v_in then
      insert into public.test_event (school_id, attempt_id, kind, data) values (a.school_id, a.id, case when v_in then 'inside' else 'outside' end,
        jsonb_strip_nulls(jsonb_build_object('lat', p_lat, 'lng', p_lng, 'acc', p_acc, 'dist', v_dist, 'zone', v_zone)));
    end if;
    if a.loc_off then insert into public.test_event (school_id, attempt_id, kind) values (a.school_id, a.id, 'location_on'); end if;
  end if;
  v_off := t.location_mode <> 'off' and not v_read and not a.loc_off and coalesce(a.last_loc_at, a.started_at) < now() - interval '2 minutes';
  if v_off then insert into public.test_event (school_id, attempt_id, kind) values (a.school_id, a.id, 'location_off'); end if;
  if coalesce(p_visible, true) and not a.visible then insert into public.test_event (school_id, attempt_id, kind) values (a.school_id, a.id, 'return'); end if;
  update public.test_attempt set last_seen = now(), visible = coalesce(p_visible, true),
    cur_pos = case when p_pos between 1 and cardinality(order_ids) then p_pos else cur_pos end,
    last_lat = case when v_read then p_lat else last_lat end, last_lng = case when v_read then p_lng else last_lng end, last_acc = case when v_read then p_acc else last_acc end,
    last_inside = case when v_read then v_in when v_off then null else last_inside end, last_dist = case when v_read then v_dist else last_dist end,
    last_loc_at = case when v_read then now() else last_loc_at end, loc_off = case when v_read then false when v_off then true else loc_off end,
    outside_count = outside_count + case when v_read and a.last_inside and v_in = false then 1 else 0 end
  where id = a.id;
  return jsonb_build_object('submitted', false, 'inside', v_in, 'dist', v_dist, 'zone', v_zone);
end $$;

drop function if exists public.test_monitor(bigint);
create function public.test_monitor(p_test bigint)
returns table (student_id bigint, student_name text, roll_no int, section text, attempt_id bigint, attempt_no int, status text, auto_reason text, started_at timestamptz, submitted_at timestamptz,
               deadline timestamptz, seconds_used int, viewing int, answered int, questions int, last_seen timestamptz, online boolean, on_page boolean, leaves int, outside_count int,
               start_inside boolean, start_dist int, inside boolean, dist int, accuracy int, lat float8, lng float8, ip text, device text, score numeric, total numeric, attempts int, loc_at timestamptz, loc_off boolean)
language plpgsql security definer set search_path = '' as $$
declare t public.test_paper; v_live boolean; v_anon boolean;
begin
  select * into t from public.test_paper where id = p_test and school_id = public.current_school_id();
  if t.id is null or not app.can_audit_test(p_test) then raise exception 'Unknown test'; end if;
  perform app.close_overdue(p_test);
  v_live := app.can_watch_test(p_test); v_anon := t.anonymous;
  return query
  with studs as (
    select e.student_id sid, e.roll_no, c.name || '-' || s.name lbl from public.student_enrollment e join public.section s on s.id = e.section_id join public.class c on c.id = s.class_id
    where e.section_id = any(t.section_ids) and e.academic_year_id = t.academic_year_id and e.status = 'active'
      and (not public.subject_is_elective(t.subject_id) or exists (
        select 1 from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id join public.subject sb on sb.id = t.subject_id and sb.course_id = pc.course_id
        join public.semester sm on sm.id = r.semester_id and sm.is_current where r.student_id = e.student_id and r.status <> 'dropped'))),
  last as (select distinct on (a.student_id) a.* from public.test_attempt a where a.test_id = p_test order by a.student_id, a.attempt_no desc)
  select st.id, st.full_name, x.roll_no::int, x.lbl, l.id, l.attempt_no,
    case when l.id is null then 'not_started' when l.submitted_at is null then 'in_progress' else 'submitted' end, l.auto_reason,
    case when v_anon then null else l.started_at end, case when v_anon then null else l.submitted_at end, l.deadline,
    case when l.id is not null and not v_anon then extract(epoch from coalesce(l.submitted_at, least(now(), l.deadline)) - l.started_at)::int end,
    case when v_live and not v_anon then l.cur_pos end, (select count(*)::int from jsonb_object_keys(coalesce(l.answers, '{}'::jsonb))), cardinality(l.order_ids), l.last_seen,
    v_live and l.submitted_at is null and l.last_seen > now() - interval '150 seconds', v_live and l.submitted_at is null and l.visible and l.last_seen > now() - interval '150 seconds',
    l.leaves, l.outside_count, l.start_inside, l.start_dist, l.last_inside, l.last_dist, round(l.last_acc)::int, case when v_live then l.last_lat end, case when v_live then l.last_lng end, l.ip, l.device,
    case when t.kind = 'survey' then null else l.score end, case when t.kind = 'survey' then null else l.total end,
    (select count(*)::int from public.test_attempt a2 where a2.test_id = p_test and a2.student_id = st.id), l.last_loc_at, l.loc_off
  from studs x join public.student st on st.id = x.sid left join last l on l.student_id = x.sid
  order by x.lbl, x.roll_no nulls last, st.full_name;
end $$;
revoke all on function public.test_monitor(bigint) from public, anon;
grant execute on function public.test_monitor(bigint) to authenticated;

create or replace function public.test_summary(p_test bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.test_paper; v jsonb;
begin
  select * into t from public.test_paper where id = p_test and school_id = public.current_school_id();
  if t.id is null or not app.can_run_test(t.subject_id, t.section_ids) then raise exception 'Unknown test'; end if;
  perform app.close_overdue(p_test);
  if t.anonymous and (select count(*) from public.test_attempt x where x.test_id = p_test and x.submitted_at is not null) < 5 then
    return jsonb_build_object('responses', (select count(*) from public.test_attempt x where x.test_id = p_test and x.submitted_at is not null), 'hidden', true, 'questions', '[]'::jsonb, 'scores', '[]'::jsonb);
  end if;
  with sub as (select * from public.test_attempt a where a.test_id = p_test and a.submitted_at is not null)
  select jsonb_build_object(
    'responses', (select count(*) from sub),
    'average', (select round(avg(score), 2) from sub), 'highest', (select max(score) from sub), 'lowest', (select min(score) from sub),
    'passed', case when t.pass_marks is not null then (select count(*) from sub where to_mark = 0 and score >= t.pass_marks) end,
    'pass_marks', t.pass_marks,
    'scores', coalesce((select jsonb_agg(jsonb_build_array(score, total) order by score) from sub), '[]'::jsonb),
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'options', q.options, 'answer', q.answer, 'marks', q.marks, 'config', q.config,
        'seen', (select count(*) from sub a where q.id = any(a.order_ids)),
        'answered', (select count(*) from sub a where a.answers ? q.id::text),
        'full', (select count(*) from sub a where (a.scores ->> q.id::text)::numeric >= q.marks),
        'average', (select round(avg((a.scores ->> q.id::text)::numeric), 2) from sub a where a.scores ? q.id::text),
        'choices', case when q.kind in ('single', 'dropdown', 'multi') then
            (select jsonb_agg((select count(*) from sub a where case when q.kind = 'multi' then coalesce(a.answers -> q.id::text, '[]'::jsonb) @> to_jsonb(g.i) else a.answers -> q.id::text = to_jsonb(g.i) end) order by g.i)
             from generate_series(0, jsonb_array_length(q.options) - 1) g(i))
          when q.kind = 'scale' then
            (select jsonb_agg((select count(*) from sub a where a.answers -> q.id::text = to_jsonb(g.i)) order by g.i)
             from generate_series(coalesce((q.config ->> 'min')::int, 1), coalesce((q.config ->> 'max')::int, 5)) g(i))
          when q.kind = 'grid' then
            (select jsonb_agg((select jsonb_agg((select count(*) from sub a where a.answers -> q.id::text -> (r.i - 1) = to_jsonb(c.i)) order by c.i)
                               from generate_series(0, jsonb_array_length(q.options) - 1) c(i)) order by r.i)
             from generate_series(1, jsonb_array_length(coalesce(q.config -> 'rows', '[]'::jsonb))) r(i))
          when q.kind = 'truefalse' then jsonb_build_array((select count(*) from sub a where a.answers -> q.id::text = 'true'::jsonb), (select count(*) from sub a where a.answers -> q.id::text = 'false'::jsonb))
          end,
        'common', case when q.kind in ('text', 'number') or (t.kind = 'survey' and q.kind = 'short') then
            (select jsonb_agg(jsonb_build_array(x.ans, x.n) order by x.n desc, x.ans) from (
               select case when q.kind = 'text' then app.norm_answer(a.answers ->> q.id::text) else a.answers ->> q.id::text end ans, count(*) n
               from sub a where a.answers ? q.id::text group by 1 order by 2 desc limit 10) x)
          end) order by q.seq) from public.test_question q where q.test_id = p_test), '[]'::jsonb))
  into v;
  return v;
end $$;
commit;
notify pgrst, 'reload schema';

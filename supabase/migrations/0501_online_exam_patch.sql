-- 0501 Online tests and exams, part 2: the live test functions extended (CT-D).
-- Each function is taken as it is LIVE (pg_get_functiondef) and only added to; a patch that no longer matches stops the
-- migration. What changes:
--   * exam-cell online exams are run by the examinations department only (app.runs_test at every can_run_test check)
--   * long answer and file upload kinds (marked by hand), question pools with N picked per student, bank link
--   * late entry, eligibility for registered exam students, admission (network + device) and the consent step
--   * one active sign-in session per proctored attempt: every student call from another session is refused
--   * results held until released (score, review, "score so far" after submitting)
begin;

create function pg_temp._patch(p_sig regprocedure, p_find text, p_repl text, p_all boolean default false) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_sig), E'\r', ''); d2 text; n int;
begin
  n := (length(d) - length(replace(d, p_find, ''))) / greatest(length(p_find), 1);
  if n = 0 then raise exception 'patch did not apply to %: %', p_sig, left(p_find, 80); end if;
  if n > 1 and not p_all then raise exception 'patch matched % times in %: %', n, p_sig, left(p_find, 80); end if;
  d2 := replace(d, p_find, p_repl);
  execute d2;
end $$;

-- ---------------------------------------------------------------- helpers used by the patches
-- a question pool's picks: every question outside the named pools, plus N at random from each pool; in random order
create or replace function app.pick_questions(p_test bigint) returns bigint[]
language sql volatile security definer set search_path = '' as $$
  select coalesce(array_agg(s.id order by random()), '{}') from (
    select q.id from public.test_paper t join public.test_question q on q.test_id = t.id
     where t.id = p_test and (q.pool is null or not (t.pool_picks ? q.pool))
    union all
    select x.id from (
      select q.id, row_number() over (partition by q.pool order by random()) rn, (t.pool_picks ->> q.pool)::int n
      from public.test_paper t join public.test_question q on q.test_id = t.id
      where t.id = p_test and q.pool is not null and t.pool_picks ? q.pool) x
    where x.rn <= x.n) s;
$$;

-- the test's proctoring and results settings from the builder (only the keys sent are changed)
create or replace function app.save_test_extras(p_test bigint, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_ips cidr[]; v_pools jsonb; v_rev int; v_high int; v_end int; v_late int;
begin
  if p ? 'pool_picks' then
    v_pools := coalesce(nullif(p -> 'pool_picks', 'null'::jsonb), '{}'::jsonb);
    if jsonb_typeof(v_pools) <> 'object' or (select count(*) from jsonb_object_keys(v_pools)) > 20
       or exists (select 1 from jsonb_each(v_pools) e where char_length(e.key) not between 1 and 60 or jsonb_typeof(e.value) <> 'number' or (e.value #>> '{}')::numeric not between 1 and 500
                  or (e.value #>> '{}')::numeric <> trunc((e.value #>> '{}')::numeric)) then
      raise exception 'Pools: give each pool a name and pick 1 to 500 questions from it';
    end if;
    update public.test_paper set pool_picks = v_pools where id = p_test;
  end if;
  if p ? 'allowed_ips' then
    begin
      v_ips := array(select btrim(x)::cidr from jsonb_array_elements_text(coalesce(nullif(p -> 'allowed_ips', 'null'::jsonb), '[]'::jsonb)) x where btrim(x) <> '');
    exception when others then
      raise exception 'Allowed networks: write each like 10.20.0.0/16 or 203.0.113.7 (one per line)';
    end;
    if cardinality(v_ips) > 50 then raise exception 'Allowed networks: up to 50'; end if;
    update public.test_paper set allowed_ips = v_ips where id = p_test;
  end if;
  if p ? 'late_minutes' then
    v_late := nullif(p ->> 'late_minutes', '')::int;
    if v_late is not null and v_late not between 0 and 600 then raise exception 'Late entry: 0 to 600 minutes after the start'; end if;
    update public.test_paper set late_minutes = v_late where id = p_test;
  end if;
  if p ? 'proctor' then update public.test_paper set proctor = coalesce((p ->> 'proctor')::boolean, false) where id = p_test; end if;
  if p ? 'require_fullscreen' then update public.test_paper set require_fullscreen = coalesce((p ->> 'require_fullscreen')::boolean, false) where id = p_test; end if;
  if p ? 'results_mode' then
    if p ->> 'results_mode' not in ('instant', 'manual') then raise exception 'Unknown results setting'; end if;
    update public.test_paper set results_mode = p ->> 'results_mode' where id = p_test;
  end if;
  if p ? 'susp_review' or p ? 'susp_high' or p ? 'susp_end' then
    select coalesce(nullif(p ->> 'susp_review', '')::int, susp_review), coalesce(nullif(p ->> 'susp_high', '')::int, susp_high),
           case when p ? 'susp_end' then nullif(p ->> 'susp_end', '')::int else susp_end end
      into v_rev, v_high, v_end from public.test_paper where id = p_test;
    if v_rev not between 1 and 1000 or v_high not between 1 and 1000 or v_high <= v_rev then raise exception 'Suspicion: "high" must be above "review" (1 to 1000)'; end if;
    if v_end is not null and (v_end not between 1 and 1000 or v_end < v_high) then raise exception 'Suspicion: "submit automatically at" must be at least the "high" level'; end if;
    update public.test_paper set susp_review = v_rev, susp_high = v_high, susp_end = v_end where id = p_test;
  end if;
  if p ? 'proctor_weights' then
    if jsonb_typeof(p -> 'proctor_weights') <> 'object' or exists (select 1 from jsonb_each(p -> 'proctor_weights') e where jsonb_typeof(e.value) <> 'number' or (e.value #>> '{}')::numeric not between 0 and 100) then
      raise exception 'Suspicion weights are 0 to 100';
    end if;
    update public.test_paper set proctor_weights = p -> 'proctor_weights' where id = p_test;
  end if;
end $$;

-- every pool asks for no more questions than it has
create or replace function app.check_pools(p_test bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select e.key, (e.value #>> '{}')::int n, (select count(*) from public.test_question q where q.test_id = p_test and q.pool = e.key) have
           from public.test_paper t, jsonb_each(t.pool_picks) e where t.id = p_test loop
    if r.have < r.n then raise exception 'Pool "%" has % question(s); it cannot give % to each student', r.key, r.have, r.n; end if;
  end loop;
end $$;

-- a copy keeps the pools, bank links and rules (not the exam link or the release)
create or replace function app.copy_test_extras(p_from bigint, p_to bigint) returns void
language sql security definer set search_path = '' as $$
  update public.test_paper d set pool_picks = s.pool_picks, proctor = s.proctor, require_fullscreen = s.require_fullscreen, allowed_ips = s.allowed_ips, late_minutes = s.late_minutes,
    results_mode = s.results_mode, susp_review = s.susp_review, susp_high = s.susp_high, susp_end = s.susp_end, proctor_weights = s.proctor_weights
  from public.test_paper s where s.id = p_from and d.id = p_to;
  update public.test_question d set pool = s.pool, bank_id = s.bank_id from public.test_question s where s.test_id = p_from and d.test_id = p_to and d.seq = s.seq;
$$;

-- what the student's page needs to know about proctoring of their attempt (never the score or the flags)
create or replace function app.proctor_info(p_attempt bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('proctor', t.proctor, 'fullscreen_required', t.proctor and t.require_fullscreen, 'ip_rules', cardinality(t.allowed_ips) > 0,
    'warn_text', a.warn_text, 'warn_at', a.warn_at, 'warn_seen', a.warn_seen_at is not null and a.warn_seen_at >= a.warn_at,
    'ended', a.auto_reason = 'ended', 'end_reason', case when a.auto_reason = 'ended' then a.end_reason end, 'flags_end', a.auto_reason = 'flags',
    'deadline', a.deadline, 'extra_minutes', a.extra_minutes, 'held', not app.results_visible(t.id))
  from public.test_attempt a join public.test_paper t on t.id = a.test_id where a.id = p_attempt;
$$;

-- a student call on a proctored attempt: only from the attempt's active sign-in session; saving an answer also needs
-- a fresh admission from an allowed network (when the test has ranges)
create or replace function app.proctor_guard(a public.test_attempt, p_save boolean) returns void
language plpgsql stable security definer set search_path = '' as $$
declare t public.test_paper; adm public.test_admission;
begin
  select * into t from public.test_paper where id = a.test_id;
  if not (t.proctor or cardinality(t.allowed_ips) > 0) then return; end if;
  if a.session_id is not null and a.session_id is distinct from app.jwt_session() then
    raise exception 'This exam is now open on another device, so it is closed here. Continue on the device you opened last.';
  end if;
  if p_save and cardinality(t.allowed_ips) > 0 then
    select * into adm from public.test_admission where test_id = a.test_id and student_id = a.student_id;
    if adm.session_id is distinct from a.session_id or adm.at < now() - interval '7 minutes' then
      raise exception 'Checking your network again: the answer was not saved. It is retried in a moment.';
    end if;
    if not app.ip_allowed(t.allowed_ips, adm.ip) then
      raise exception 'This exam can only be answered from the allowed network (for example the campus lab). The answer was not saved.';
    end if;
  end if;
end $$;

-- before an attempt opens (new or resumed) on a proctored or network-limited test: a fresh admission of THIS sign-in
-- session by the CampusTwin server, an allowed network, and (to start) the student's agreement to what is recorded
create or replace function app.proctor_admit_check(p_test bigint, p_student bigint, p_where jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare t public.test_paper; adm public.test_admission; v_sess uuid := app.jwt_session(); v_open boolean;
begin
  select * into t from public.test_paper where id = p_test;
  if not (t.proctor or cardinality(t.allowed_ips) > 0) then return null; end if;
  if v_sess is null then return jsonb_build_object('error', 'Sign in again to take this exam.'); end if;
  select * into adm from public.test_admission where test_id = p_test and student_id = p_student;
  if adm.session_id is distinct from v_sess or adm.at < now() - interval '3 minutes' then
    return jsonb_build_object('error', 'Open the exam from the Tests page: it checks your network and device first.', 'need_admit', true);
  end if;
  if not app.ip_allowed(t.allowed_ips, adm.ip) then
    return jsonb_build_object('error', 'This exam can only be taken from the allowed network (for example the campus lab). Your network address is '
      || coalesce(host(adm.ip), 'unknown') || '.', 'ip_blocked', true);
  end if;
  v_open := exists (select 1 from public.test_attempt x where x.test_id = p_test and x.student_id = p_student and x.submitted_at is null);
  if t.proctor and not v_open and not coalesce((p_where ->> 'ack')::boolean, false) then
    return jsonb_build_object('error', 'Read what is recorded during this exam and agree before starting.', 'need_ack', true);
  end if;
  return null;
end $$;

-- after the attempt is opened: bind it to this sign-in session and the admitted device; another device takes it over
-- (the earlier one is refused from then on) and is flagged; the same computer signing in again is noted, not flagged
create or replace function app.proctor_bind(p_attempt bigint, p_new boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.test_attempt; t public.test_paper; adm public.test_admission; v_sess uuid := app.jwt_session();
begin
  select * into a from public.test_attempt where id = p_attempt for update;
  select * into t from public.test_paper where id = a.test_id;
  if not (t.proctor or cardinality(t.allowed_ips) > 0) then return; end if;
  select * into adm from public.test_admission where test_id = a.test_id and student_id = a.student_id;
  if p_new or a.session_id is null then
    update public.test_attempt set session_id = v_sess, device_id = adm.device_id, device_name = adm.device_name, ip_last = adm.ip, ip = host(adm.ip),
      device = adm.device_name, ack_at = case when t.proctor and p_new then now() else ack_at end where id = a.id;
    if t.proctor and p_new then insert into public.test_event (school_id, attempt_id, kind) values (a.school_id, a.id, 'ack'); end if;
    insert into public.test_event (school_id, attempt_id, kind, data) values (a.school_id, a.id, 'admit', jsonb_strip_nulls(jsonb_build_object('ip', host(adm.ip), 'device', adm.device_name)));
    if adm.device_id is null then insert into public.test_event (school_id, attempt_id, kind, data) values (a.school_id, a.id, 'unknown_device', jsonb_build_object('device', adm.device_name)); end if;
  elsif a.session_id is distinct from v_sess then
    if a.device_id is not null and a.device_id = adm.device_id then
      insert into public.test_event (school_id, attempt_id, kind, data) values (a.school_id, a.id, 'same_device', jsonb_strip_nulls(jsonb_build_object('device', adm.device_name, 'ip', host(adm.ip))));
    else
      insert into public.test_event (school_id, attempt_id, kind, data) values (a.school_id, a.id, 'second_device',
        jsonb_strip_nulls(jsonb_build_object('from', a.device_name, 'to', adm.device_name, 'ip', host(adm.ip))));
      update public.test_attempt set takeovers = takeovers + 1 where id = a.id;
    end if;
    update public.test_attempt set session_id = v_sess, device_id = adm.device_id, device_name = adm.device_name, ip_last = adm.ip, ip = host(adm.ip), device = adm.device_name where id = a.id;
  end if;
end $$;

revoke all on function app.pick_questions(bigint), app.save_test_extras(bigint, jsonb), app.check_pools(bigint), app.copy_test_extras(bigint, bigint), app.proctor_info(bigint),
  app.proctor_guard(public.test_attempt, boolean), app.proctor_admit_check(bigint, bigint, jsonb), app.proctor_bind(bigint, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------- the patches
-- exam-cell online exams: the examinations department runs them (every check that used can_run_test)
select pg_temp._patch(p::regprocedure, 'app.can_run_test(t.subject_id, t.section_ids)', 'app.runs_test(t.id, t.subject_id, t.section_ids)', true)
from unnest(array['app.can_watch_test(bigint)', 'public.copy_test(bigint)', 'public.mark_short_answer(bigint,bigint,numeric)', 'public.my_set_tests()',
  'public.publish_test(bigint,boolean)', 'public.review_attempt(bigint)', 'public.save_test(bigint,jsonb)', 'public.set_test_invigilators(bigint,bigint[])',
  'public.test_for_teacher(bigint)', 'public.test_invigilator_ids(bigint)', 'public.test_results(bigint)', 'public.test_summary(bigint)']) p;

-- save_test: an exam keeps its paper's subject and sections; new kinds; pools and bank links; the rules
select pg_temp._patch('public.save_test(bigint,jsonb)'::regprocedure,
  '  if not exists (select 1 from public.subject where id = v_sub and school_id = v_school) then raise exception ''Choose the subject''; end if;',
  '  if v_id is not null and app.is_exam_test(v_id) then select x.subject_id, x.section_ids into v_sub, v_secs from public.test_paper x where x.id = v_id; end if;
  if not exists (select 1 from public.subject where id = v_sub and school_id = v_school) then raise exception ''Choose the subject''; end if;');
select pg_temp._patch('public.save_test(bigint,jsonb)'::regprocedure, 'if not app.can_run_test(v_sub, v_secs) then', 'if not app.runs_test(v_id, v_sub, v_secs) then');
select pg_temp._patch('public.save_test(bigint,jsonb)'::regprocedure,
  '''number'', ''text'', ''short'', ''scale'', ''grid'') then raise exception ''Question %: unknown kind''', '''number'', ''text'', ''short'', ''long'', ''file'', ''scale'', ''grid'') then raise exception ''Question %: unknown kind''');
select pg_temp._patch('public.save_test(bigint,jsonb)'::regprocedure, 'elsif v_kind <> ''short'' and ((q -> ''answer'')', 'elsif v_kind not in (''short'', ''long'', ''file'') and ((q -> ''answer'')');
select pg_temp._patch('public.save_test(bigint,jsonb)'::regprocedure, 'case when v_survey or v_kind = ''short'' or q -> ''answer''', 'case when v_survey or v_kind in (''short'', ''long'', ''file'') or q -> ''answer''');
select pg_temp._patch('public.save_test(bigint,jsonb)'::regprocedure, 'section_note, image_url, config)', 'section_note, image_url, config, pool, bank_id)');
select pg_temp._patch('public.save_test(bigint,jsonb)'::regprocedure, 'nullif(q ->> ''image_url'', ''''), v_cfg);',
  'nullif(q ->> ''image_url'', ''''), v_cfg, left(nullif(btrim(coalesce(q ->> ''pool'', '''')), ''''), 60),
            (select b.id from public.test_bank_question b where b.id = nullif(q ->> ''bank_id'', '''')::bigint and b.school_id = v_school));');
select pg_temp._patch('public.save_test(bigint,jsonb)'::regprocedure, '  if exists (select 1 from public.test_attempt where test_id = v_id) then   -- the questions stay as they were',
  '  perform app.save_test_extras(v_id, p);
  if exists (select 1 from public.test_attempt where test_id = v_id) then   -- the questions stay as they were');
select pg_temp._patch('public.save_test(bigint,jsonb)'::regprocedure, '  if v_pick is not null and v_pick > i then raise exception',
  '  perform app.check_pools(v_id);
  if v_pick is not null and v_pick > i then raise exception');

-- copies keep pools, bank links and rules
select pg_temp._patch('public.copy_test(bigint)'::regprocedure, '  return v_id;
end', '  perform app.copy_test_extras(p_id, v_id);
  return v_id;
end');

-- answers: long answer (up to 30,000 characters) and a file (set only by save_test_file)
select pg_temp._patch('app.answer_ok(text,jsonb,jsonb)'::regprocedure, 'when p_kind = ''short'' then jsonb_typeof(v) = ''string''',
  'when p_kind = ''short'' then jsonb_typeof(v) = ''string''
    when p_kind = ''long'' then jsonb_typeof(v) = ''string'' and char_length(v #>> ''{}'') <= 30000
    when p_kind = ''file'' then jsonb_typeof(v) = ''object'' and jsonb_typeof(v -> ''key'') = ''string''');
select pg_temp._patch('app.mark_attempt(bigint)'::regprocedure, '    if q.kind = ''short'' then', '    if q.kind in (''short'', ''long'', ''file'') then');
select pg_temp._patch('public.mark_short_answer(bigint,bigint,numeric)'::regprocedure, 'and test_id = a.test_id and kind = ''short'';', 'and test_id = a.test_id and kind in (''short'', ''long'', ''file'');');

-- saving an answer: the active session and network; long answers are larger; files only through their own call
select pg_temp._patch('public.save_test_answer(bigint,bigint,jsonb)'::regprocedure, '  if now() > a.deadline then raise exception ''Time is up''; end if;',
  '  if now() > a.deadline then raise exception ''Time is up''; end if;
  perform app.proctor_guard(a, true);');
select pg_temp._patch('public.save_test_answer(bigint,bigint,jsonb)'::regprocedure, 'if octet_length(coalesce(p_value, ''null''::jsonb)::text) > 6000 then',
  'if octet_length(coalesce(p_value, ''null''::jsonb)::text) > (case when exists (select 1 from public.test_question x where x.id = p_question and x.kind = ''long'') then 40000 else 6000 end) then');
select pg_temp._patch('public.save_test_answer(bigint,bigint,jsonb)'::regprocedure, '  select * into q from public.test_question where id = p_question;',
  '  select * into q from public.test_question where id = p_question;
  if q.kind = ''file'' and p_value is not null and p_value <> ''null''::jsonb then raise exception ''Add the file with its upload button''; end if;');

-- the other student calls: the active session only
select pg_temp._patch('public.report_test_leave(bigint)'::regprocedure, '  if a.id is null then raise exception ''Unknown attempt''; end if;',
  '  if a.id is null then raise exception ''Unknown attempt''; end if;
  perform app.proctor_guard(a, false);');
select pg_temp._patch('public.submit_test(bigint)'::regprocedure, '  if a.id is null then raise exception ''Unknown attempt''; end if;',
  '  if a.id is null then raise exception ''Unknown attempt''; end if;
  perform app.proctor_guard(a, false);');
select pg_temp._patch('public.test_next(bigint)'::regprocedure, '  if a.id is null or a.submitted_at is not null then raise exception ''Unknown attempt''; end if;',
  '  if a.id is null or a.submitted_at is not null then raise exception ''Unknown attempt''; end if;
  perform app.proctor_guard(a, false);');
select pg_temp._patch('public.test_advance(bigint,integer)'::regprocedure, '  if a.id is null or a.submitted_at is not null then raise exception ''Unknown attempt''; end if;',
  '  if a.id is null or a.submitted_at is not null then raise exception ''Unknown attempt''; end if;
  perform app.proctor_guard(a, false);');

-- check-ins: the active session; a silence of over 150 seconds on a proctored attempt is noted by the server; the
-- page learns of warnings and of an attempt ended by the invigilator
select pg_temp._patch('public.test_ping(bigint,integer,boolean,double precision,double precision,double precision)'::regprocedure,
  'then return jsonb_build_object(''submitted'', a.submitted_at is not null); end if;',
  'then return jsonb_build_object(''submitted'', a.submitted_at is not null) || coalesce(app.proctor_info(a.id), ''{}''::jsonb); end if;');
select pg_temp._patch('public.test_ping(bigint,integer,boolean,double precision,double precision,double precision)'::regprocedure,
  '  select * into t from public.test_paper where id = a.test_id;',
  '  select * into t from public.test_paper where id = a.test_id;
  perform app.proctor_guard(a, false);
  if t.proctor and a.last_seen < now() - interval ''150 seconds'' then
    insert into public.test_event (school_id, attempt_id, kind, data) values (a.school_id, a.id, ''silent'', jsonb_build_object(''seconds'', extract(epoch from now() - a.last_seen)::int));
  end if;');
select pg_temp._patch('public.test_ping(bigint,integer,boolean,double precision,double precision,double precision)'::regprocedure,
  'return jsonb_build_object(''submitted'', false, ''inside'', v_in, ''dist'', v_dist, ''zone'', v_zone);',
  'return jsonb_build_object(''submitted'', false, ''inside'', v_in, ''dist'', v_dist, ''zone'', v_zone) || coalesce(app.proctor_info(a.id), ''{}''::jsonb);');

-- starting: pools, late entry, admission and consent, then the session binding; the page gets the proctoring rules
select pg_temp._patch('public.start_test(bigint,text,jsonb)'::regprocedure, 'v_new boolean := false;', 'v_new boolean := false; v_px jsonb;');
select pg_temp._patch('public.start_test(bigint,text,jsonb)'::regprocedure, '  perform app.close_overdue(p_test);',
  '  perform app.close_overdue(p_test);
  v_px := app.proctor_admit_check(p_test, v_stu, p_where);
  if v_px is not null then return v_px; end if;');
select pg_temp._patch('public.start_test(bigint,text,jsonb)'::regprocedure, '    if now() > t.closes_at then raise exception ''The test has closed''; end if;',
  '    if now() > t.closes_at then raise exception ''The test has closed''; end if;
    if t.late_minutes is not null and now() > t.opens_at + make_interval(mins => t.late_minutes) then
      raise exception ''Entry closed % minutes after the start (%). Ask the examinations department or your teacher.'', t.late_minutes, to_char((t.opens_at + make_interval(mins => t.late_minutes)) at time zone ''Asia/Kolkata'', ''HH24:MI'');
    end if;');
select pg_temp._patch('public.start_test(bigint,text,jsonb)'::regprocedure, 'v_ids := array(select q.id from public.test_question q where q.test_id = p_test order by random());',
  'v_ids := app.pick_questions(p_test);');
select pg_temp._patch('public.start_test(bigint,text,jsonb)'::regprocedure, '  update public.test_attempt set last_seen = now(), visible = true,',
  '  perform app.proctor_bind(a.id, v_new);
  select * into a from public.test_attempt where id = a.id;
  update public.test_attempt set last_seen = now(), visible = true,');
select pg_temp._patch('public.start_test(bigint,text,jsonb)'::regprocedure, '''done_message'', t.done_message, ''total'', a.total,',
  '''done_message'', t.done_message, ''total'', a.total, ''proctor'', app.proctor_info(a.id),');

-- an exam-cell online exam is for the students registered for its session
select pg_temp._patch('app.test_is_for(bigint,bigint)'::regprocedure, 'where t.id = p_test and t.published and e.section_id = any(t.section_ids)',
  'where t.id = p_test and t.published and e.section_id = any(t.section_ids) and (t.exam_paper_id is null or app.exam_test_eligible(t.exam_paper_id, p_student))');

-- results held until released: the score after submitting, the student's list, the student's review
select pg_temp._patch('public.submit_test(bigint)'::regprocedure, 'return jsonb_build_object(''score'', a.score, ''to_mark'', a.to_mark);',
  'return case when app.results_visible(a.test_id) then jsonb_build_object(''score'', a.score, ''to_mark'', a.to_mark)
    else jsonb_build_object(''score'', null, ''to_mark'', a.to_mark, ''held'', true) end;');
select pg_temp._patch('public.my_tests()'::regprocedure,
  '(select max(a.score) from public.test_attempt a where a.test_id = t.id and a.student_id = v_stu and a.submitted_at is not null),',
  'case when app.results_visible(t.id) then (select max(a.score) from public.test_attempt a where a.test_id = t.id and a.student_id = v_stu and a.submitted_at is not null) end,');
select pg_temp._patch('public.my_tests()'::regprocedure, '(t.show_answers <> ''never'' and (now() > t.closes_at', '(app.results_visible(t.id) and t.show_answers <> ''never'' and (now() > t.closes_at');
select pg_temp._patch('public.review_attempt(bigint)'::regprocedure, '  v_base := jsonb_build_object(''score'', a.score,',
  '  if not app.runs_test(t.id, t.subject_id, t.section_ids) and not app.results_visible(t.id) then
    return jsonb_build_object(''score'', null, ''to_mark'', a.to_mark, ''total'', a.total, ''held'', true, ''answers_shown'', false);
  end if;
  v_base := jsonb_build_object(''score'', a.score,');

commit;
notify pgrst, 'reload schema';

-- 0502 Online tests and exams, part 3: new calls (CT-D).
--   admission by the CampusTwin server (service role): network address + named device of the sign-in session
--   the student's page: proctoring events (only adds), file answers, the rules of their tests
--   invigilators and the examinations department: live proctoring view, an attempt's full log, actions (warn, add
--   time, end with reason, mark reviewed), all logged; release of results; marks into assessments
--   the question bank; exam-cell online exams made from exam timetable papers
begin;

-- ---------------------------------------------------------------- admission (service role only)
-- The server read cf-connecting-ip and the user agent itself; the device is the 0298 device of this sign-in session.
-- Called before starting/resuming a proctored or network-limited test and every few minutes while it runs. A change of
-- address on a running attempt is logged (and flagged when it leaves the allowed ranges).
create or replace function public.test_admit(p_user uuid, p_session uuid, p_test bigint, p_ip text, p_ua text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_stu bigint; t public.test_paper; v_ip inet; v_dev uuid; v_name text; prev public.test_admission; a public.test_attempt;
begin
  select p.student_id into v_stu from public.profile p where p.id = p_user and p.role = 'student';
  if v_stu is null then return jsonb_build_object('error', 'Only the student can take the test'); end if;
  if p_session is null or not exists (select 1 from auth.sessions s where s.id = p_session and s.user_id = p_user) then return jsonb_build_object('error', 'Sign in again to take this exam.'); end if;
  select * into t from public.test_paper where id = p_test;
  if t.id is null or not exists (select 1 from public.student s where s.id = v_stu and s.school_id = t.school_id) or not app.test_is_for(p_test, v_stu) then
    return jsonb_build_object('error', 'This test is not for you');
  end if;
  v_ip := case when p_ip ~ '^[0-9a-fA-F:.]+$' and char_length(p_ip) <= 45 then p_ip::inet end;
  select d.id, coalesce(d.name, 'Unnamed device') || coalesce(' (' || nullif(concat_ws(' on ', d.browser, d.os), '') || ')', '') into v_dev, v_name
    from core.device_session ds join core.device d on d.id = ds.device_id where ds.session_id = p_session and d.user_id = p_user;
  if v_dev is null then v_name := 'Unregistered device' || coalesce(' (' || app.access_ua_family(p_ua) || ')', ''); end if;
  if v_dev is not null then update core.device set last_ip = coalesce(v_ip, last_ip), last_seen = now() where id = v_dev; end if;
  select * into prev from public.test_admission where test_id = p_test and student_id = v_stu;
  insert into public.test_admission as x (test_id, student_id, school_id, session_id, ip, device_id, device_name, at)
  values (p_test, v_stu, t.school_id, p_session, v_ip, v_dev, left(v_name, 120), now())
  on conflict (test_id, student_id) do update set session_id = excluded.session_id, ip = excluded.ip, device_id = excluded.device_id, device_name = excluded.device_name, at = now();
  -- a running attempt of this session: a new address is logged; leaving the allowed ranges is flagged
  select * into a from public.test_attempt where test_id = p_test and student_id = v_stu and submitted_at is null and session_id = p_session for update;
  if a.id is not null and v_ip is distinct from a.ip_last then
    if a.ip_last is not null then
      insert into public.test_event (school_id, attempt_id, kind, data) values (a.school_id, a.id, 'ip_change', jsonb_strip_nulls(jsonb_build_object('from', host(a.ip_last), 'to', host(v_ip))));
    end if;
    if not app.ip_allowed(t.allowed_ips, v_ip) and app.ip_allowed(t.allowed_ips, a.ip_last) then
      insert into public.test_event (school_id, attempt_id, kind, data) values (a.school_id, a.id, 'ip_outside', jsonb_strip_nulls(jsonb_build_object('ip', host(v_ip))));
    end if;
    update public.test_attempt set ip_last = v_ip, ip = host(v_ip) where id = a.id;
  end if;
  return jsonb_build_object('ok', true, 'ip', host(v_ip), 'allowed', app.ip_allowed(t.allowed_ips, v_ip), 'device', v_name, 'registered', v_dev is not null);
end $$;
revoke all on function public.test_admit(uuid, uuid, bigint, text, text) from public, anon, authenticated;
grant execute on function public.test_admit(uuid, uuid, bigint, text, text) to service_role;

-- ---------------------------------------------------------------- the student's page
-- the rules of the student's tests (to show what is recorded before starting)
create or replace function public.my_test_rules() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(t.id::text, jsonb_build_object('proctor', t.proctor, 'fullscreen', t.proctor and t.require_fullscreen, 'ip_rules', cardinality(t.allowed_ips) > 0,
    'late_minutes', t.late_minutes, 'held', not app.results_visible(t.id), 'exam', t.exam_paper_id is not null)), '{}'::jsonb)
  from public.test_paper t
  where t.school_id = public.current_school_id() and t.published and app.me_student() is not null and app.test_is_for(t.id, app.me_student());
$$;
revoke all on function public.my_test_rules() from public, anon;
grant execute on function public.my_test_rules() to authenticated;

-- what the page saw (full screen left or entered, the window lost focus, copy, paste, right-click, a warning read).
-- Only ever ADDS: there is no event that lowers the score or removes a flag; the weight is the server's.
create or replace function public.proctor_event(p_attempt bigint, p_kind text, p_q int default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.test_attempt; t public.test_paper;
begin
  select * into a from public.test_attempt where id = p_attempt and student_id = app.me_student() for update;
  if a.id is null then raise exception 'Unknown attempt'; end if;
  if a.submitted_at is not null or now() > a.deadline then return coalesce(app.proctor_info(a.id), '{}'::jsonb) || jsonb_build_object('submitted', a.submitted_at is not null); end if;
  perform app.proctor_guard(a, false);
  if p_kind is null or p_kind not in ('fullscreen_exit', 'fullscreen_enter', 'blur', 'focus', 'copy', 'paste', 'contextmenu', 'warn_seen') then raise exception 'Unknown event'; end if;
  select * into t from public.test_paper where id = a.test_id;
  if p_kind = 'warn_seen' then
    if a.warn_at is not null and (a.warn_seen_at is null or a.warn_seen_at < a.warn_at) then
      update public.test_attempt set warn_seen_at = now() where id = a.id;
      insert into public.test_event (school_id, attempt_id, kind) values (a.school_id, a.id, 'warn_seen');
    end if;
    return app.proctor_info(a.id);
  end if;
  if p_kind in ('fullscreen_exit', 'fullscreen_enter') then update public.test_attempt set fullscreen = (p_kind = 'fullscreen_enter') where id = a.id; end if;
  -- the same kind within 3 seconds is one event (a key held down, a flicker)
  if exists (select 1 from public.test_event e where e.attempt_id = a.id and e.kind = p_kind and e.at > now() - interval '3 seconds') then return app.proctor_info(a.id); end if;
  if a.student_events >= 600 then
    -- the log is full: no more rows, but the score and counts still go up
    perform app.add_suspicion(a.id, p_kind, app.proctor_weight(t.proctor_weights, p_kind));
  else
    insert into public.test_event (school_id, attempt_id, kind, data) values (a.school_id, a.id, p_kind,
      case when p_q between 1 and 1000 then jsonb_build_object('q', p_q) else '{}'::jsonb end);
    update public.test_attempt set student_events = student_events + 1 where id = a.id;
  end if;
  return app.proctor_info(a.id);
end $$;
revoke all on function public.proctor_event(bigint, text, int) from public, anon;
grant execute on function public.proctor_event(bigint, text, int) to authenticated;

-- file answers: where the file goes (the institution's folder, under this attempt), then the uploaded file is kept
create or replace function app.file_answer_attempt(p_attempt bigint, p_question bigint) returns public.test_attempt
language plpgsql security definer set search_path = '' as $$
declare a public.test_attempt;
begin
  select * into a from public.test_attempt where id = p_attempt and student_id = app.me_student() for update;
  if a.id is null then raise exception 'Unknown attempt'; end if;
  if a.submitted_at is not null then raise exception 'This attempt is already submitted'; end if;
  if now() > a.deadline then raise exception 'Time is up'; end if;
  perform app.proctor_guard(a, true);
  if not (p_question = any(a.order_ids)) or not exists (select 1 from public.test_question q where q.id = p_question and q.kind = 'file') then raise exception 'Unknown question'; end if;
  if (select no_back from public.test_paper where id = a.test_id) and array_position(a.order_ids, p_question) <> a.pos then raise exception 'This test does not let you go back to earlier questions'; end if;
  return a;
end $$;
revoke all on function app.file_answer_attempt(bigint, bigint) from public, anon, authenticated;

create or replace function public.test_file_slot(p_attempt bigint, p_question bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare a public.test_attempt;
begin
  a := app.file_answer_attempt(p_attempt, p_question);
  return public.tenant_prefix(a.school_id) || '/test-answers/' || a.id || '/';
end $$;
revoke all on function public.test_file_slot(bigint, bigint) from public, anon;
grant execute on function public.test_file_slot(bigint, bigint) to authenticated;

create or replace function public.save_test_file(p_attempt bigint, p_question bigint, p_key text, p_name text, p_size bigint, p_type text) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.test_attempt; v_prefix text;
begin
  a := app.file_answer_attempt(p_attempt, p_question);
  v_prefix := public.tenant_prefix(a.school_id) || '/test-answers/' || a.id || '/';
  if p_key is null then
    update public.test_attempt set answers = answers - p_question::text where id = a.id;
    return;
  end if;
  if not starts_with(p_key, v_prefix) or substr(p_key, length(v_prefix) + 1) !~ '^[0-9a-f-]{36}\.(pdf|png|jpg|webp)$' then raise exception 'The file did not upload; add it again'; end if;
  if p_size is null or p_size <= 0 or p_size > 10 * 1024 * 1024 then raise exception 'The file must be up to 10 MB'; end if;
  if p_type not in ('application/pdf', 'image/png', 'image/jpeg', 'image/webp') then raise exception 'Add a PDF or a picture (PNG, JPG, WebP)'; end if;
  update public.test_attempt set answers = answers || jsonb_build_object(p_question::text, jsonb_build_object('key', p_key, 'name', left(coalesce(nullif(btrim(p_name), ''), 'answer'), 120), 'size', p_size, 'type', p_type))
  where id = a.id;
  insert into public.test_event (school_id, attempt_id, kind, data) values (a.school_id, a.id, 'file', jsonb_build_object('q', array_position(a.order_ids, p_question), 'size', p_size));
end $$;
revoke all on function public.save_test_file(bigint, bigint, text, text, bigint, text) from public, anon;
grant execute on function public.save_test_file(bigint, bigint, text, text, bigint, text) to authenticated;

-- the stored file of an answer: the student (or their family) or whoever runs the test
create or replace function public.test_file_key(p_attempt bigint, p_question bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a public.test_attempt; t public.test_paper;
begin
  select * into a from public.test_attempt where id = p_attempt and school_id = public.current_school_id();
  if a.id is null then raise exception 'Unknown attempt'; end if;
  select * into t from public.test_paper where id = a.test_id;
  if not (app.owns_student(a.student_id) or (app.runs_test(t.id, t.subject_id, t.section_ids) and not t.anonymous)) then raise exception 'Not allowed'; end if;
  return case when jsonb_typeof(a.answers -> p_question::text) = 'object' then a.answers -> p_question::text end;
end $$;
revoke all on function public.test_file_key(bigint, bigint) from public, anon;
grant execute on function public.test_file_key(bigint, bigint) to authenticated;

-- ---------------------------------------------------------------- invigilators and the examinations department
-- may act on attempts of this test: its watchers (teachers of the subject, invigilators, the office) or, for an
-- exam-cell online exam, the examinations department
create or replace function app.can_proctor_test(p_test bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.can_watch_test(p_test) or (app.is_exam_test(p_test) and coalesce(app.is_exams(), false)
    and exists (select 1 from public.test_paper t where t.id = p_test and t.school_id = public.current_school_id()));
$$;
revoke all on function app.can_proctor_test(bigint) from public, anon;
grant execute on function app.can_proctor_test(bigint) to authenticated;

-- the live proctoring view: every student (from test_monitor) with suspicion, flags, device, network and actions taken
create or replace function public.proctor_monitor(p_test bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.test_paper;
begin
  select * into t from public.test_paper where id = p_test and school_id = public.current_school_id();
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
      'end_reason', a.end_reason, 'reviewed_at', a.reviewed_at, 'review_note', a.review_note, 'fullscreen', a.fullscreen, 'ack_at', a.ack_at))
      from public.test_monitor(p_test) m left join public.test_attempt a on a.id = m.attempt_id), '[]'::jsonb));
end $$;
revoke all on function public.proctor_monitor(bigint) from public, anon;
grant execute on function public.proctor_monitor(bigint) to authenticated;

-- an attempt's whole log, with weights and the member of staff for actions
create or replace function public.proctor_events(p_attempt bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a public.test_attempt;
begin
  select * into a from public.test_attempt where id = p_attempt and school_id = public.current_school_id();
  if a.id is null or not (app.can_audit_test(a.test_id) or app.can_proctor_test(a.test_id)) then raise exception 'Unknown attempt'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('at', e.at, 'kind', e.kind, 'data', e.data, 'weight', e.weight, 'staff', s.full_name) order by e.at, e.id)
    from (select * from public.test_event x where x.attempt_id = p_attempt order by x.at, x.id limit 2000) e left join public.staff s on s.id = e.staff_id), '[]'::jsonb);
end $$;
revoke all on function public.proctor_events(bigint) from public, anon;
grant execute on function public.proctor_events(bigint) to authenticated;

-- the invigilator acts: warn (the student sees it at once), add time, end the attempt (with a reason), mark the
-- flags reviewed (with a note; the score stays). Each is an event with the member of staff, and logged.
create or replace function public.proctor_action(p_attempt bigint, p_action text, p_minutes int default null, p_text text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.test_attempt; v_staff bigint := app.my_staff_id(); v_text text := left(nullif(btrim(coalesce(p_text, '')), ''), 300);
begin
  select * into a from public.test_attempt where id = p_attempt and school_id = public.current_school_id() for update;
  if a.id is null or not app.can_proctor_test(a.test_id) then raise exception 'Not allowed'; end if;
  if v_staff is null then raise exception 'Only staff can do this'; end if;
  if p_action in ('warn', 'add_time', 'end') and (a.submitted_at is not null or now() > a.deadline) then raise exception 'The attempt is already over'; end if;
  if p_action = 'warn' then
    if v_text is null then raise exception 'Write the warning'; end if;
    update public.test_attempt set warn_text = v_text, warn_at = now() where id = a.id;
    insert into public.test_event (school_id, attempt_id, kind, data, staff_id) values (a.school_id, a.id, 'warn', jsonb_build_object('text', v_text), v_staff);
  elsif p_action = 'add_time' then
    if p_minutes is null or p_minutes not between 1 and 120 then raise exception 'Add 1 to 120 minutes'; end if;
    if a.extra_minutes + p_minutes > 240 then raise exception 'At most 240 extra minutes in all'; end if;
    if v_text is null then raise exception 'Give the reason'; end if;
    update public.test_attempt set deadline = deadline + make_interval(mins => p_minutes), extra_minutes = extra_minutes + p_minutes where id = a.id;
    insert into public.test_event (school_id, attempt_id, kind, data, staff_id) values (a.school_id, a.id, 'add_time', jsonb_build_object('minutes', p_minutes, 'reason', v_text), v_staff);
  elsif p_action = 'end' then
    if v_text is null then raise exception 'Give the reason for ending the attempt'; end if;
    update public.test_attempt set submitted_at = now(), auto_reason = 'ended', ended_by = v_staff, end_reason = v_text where id = a.id;
    insert into public.test_event (school_id, attempt_id, kind, data, staff_id) values (a.school_id, a.id, 'end', jsonb_build_object('reason', v_text), v_staff);
    perform app.mark_attempt(a.id);
  elsif p_action = 'review' then
    if v_text is null then raise exception 'Write what was found'; end if;
    update public.test_attempt set reviewed_by = v_staff, reviewed_at = now(), review_note = v_text where id = a.id;
    insert into public.test_event (school_id, attempt_id, kind, data, staff_id) values (a.school_id, a.id, 'reviewed', jsonb_build_object('note', v_text), v_staff);
  else
    raise exception 'Unknown action';
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.proctor_action(bigint, text, int, text) from public, anon;
grant execute on function public.proctor_action(bigint, text, int, text) to authenticated;

-- ---------------------------------------------------------------- results and marks
-- flags for the staff list: rules, release and marking per test
create or replace function public.test_flags() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(t.id::text, jsonb_build_object('proctor', t.proctor, 'exam', t.exam_paper_id is not null, 'results_mode', t.results_mode,
    'released', t.results_released_at is not null, 'marks_sent', t.marks_sent_at is not null, 'runs', app.runs_test(t.id, t.subject_id, t.section_ids),
    'act', app.can_proctor_test(t.id))), '{}'::jsonb)
  from public.test_paper t
  where t.school_id = public.current_school_id() and t.academic_year_id = app.current_year_id() and (app.can_watch_test(t.id) or coalesce(app.is_exams(), false));
$$;
revoke all on function public.test_flags() from public, anon;
grant execute on function public.test_flags() to authenticated;

create or replace function public.release_test_results(p_test bigint, p_release boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.test_paper; v_left int;
begin
  select * into t from public.test_paper where id = p_test and school_id = public.current_school_id() for update;
  if t.id is null or not app.runs_test(t.id, t.subject_id, t.section_ids) then raise exception 'Unknown test'; end if;
  if t.kind = 'survey' then raise exception 'A survey has no results to release'; end if;
  if p_release then
    perform app.close_overdue(p_test);
    if now() < t.closes_at and exists (select 1 from public.test_attempt a where a.test_id = p_test and a.submitted_at is null) then
      raise exception 'Students are still writing; release after the test closes';
    end if;
    select coalesce(sum(a.to_mark), 0) into v_left from public.test_attempt a where a.test_id = p_test and a.submitted_at is not null;
    if v_left > 0 then raise exception 'Mark the written answers first (% left)', v_left; end if;
    update public.test_paper set results_released_at = now(), results_released_by = app.my_staff_id() where id = p_test;
  else
    update public.test_paper set results_released_at = null, results_released_by = null where id = p_test;
  end if;
end $$;
revoke all on function public.release_test_results(bigint, boolean) from public, anon;
grant execute on function public.release_test_results(bigint, boolean) to authenticated;

-- the marks: an exam-cell online exam fills its exam paper's assessments (scaled to the paper's maximum); a test fills an
-- assessment per section (made once, of the chosen kind, scaled to p_max). Each student's best submitted attempt;
-- students of the sections who did not submit are marked absent. Locked or published marks refuse, as everywhere.
create or replace function public.test_send_marks(p_test bigint, p_type bigint default null, p_max numeric default null, p_name text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.test_paper; v_left int; v_open int; v_sec bigint; v_ids bigint[] := '{}'; v_aid bigint; v_max numeric; n int := 0; v_date date;
begin
  select * into t from public.test_paper where id = p_test and school_id = public.current_school_id() for update;
  if t.id is null or not app.runs_test(t.id, t.subject_id, t.section_ids) then raise exception 'Unknown test'; end if;
  if t.kind = 'survey' then raise exception 'A survey has no marks'; end if;
  perform app.close_overdue(p_test);
  select count(*) into v_open from public.test_attempt a where a.test_id = p_test and a.submitted_at is null;
  if now() < t.closes_at or v_open > 0 then raise exception 'Send the marks after the test closes'; end if;
  select coalesce(sum(a.to_mark), 0) into v_left from public.test_attempt a where a.test_id = p_test and a.submitted_at is not null;
  if v_left > 0 then raise exception 'Mark the written answers first (% left)', v_left; end if;
  if t.exam_paper_id is not null then
    select array_agg(x.id) into v_ids from public.assessment x where x.exam_paper_id = t.exam_paper_id and x.section_id = any(t.section_ids);
    if coalesce(cardinality(v_ids), 0) = 0 then raise exception 'The exam paper has no marks list yet (it is made with the exam timetable)'; end if;
  else
    v_max := coalesce(p_max, (select max(a.total) from public.test_attempt a where a.test_id = p_test));
    if v_max is null or v_max <= 0 or v_max > 1000 then raise exception 'Give the maximum marks (1 to 1000)'; end if;
    v_date := (t.closes_at at time zone 'Asia/Kolkata')::date;
    foreach v_sec in array t.section_ids loop
      select x.id into v_aid from public.assessment x where x.id = any(t.marks_assessment_ids) and x.section_id = v_sec;
      if v_aid is null then
        if p_type is null or not exists (select 1 from public.assessment_type y where y.id = p_type and y.school_id = t.school_id) then raise exception 'Choose the kind of assessment'; end if;
        insert into public.assessment (assessment_type_id, subject_id, section_id, academic_year_id, name, assessed_on, max_marks, school_id, created_by)
        values (p_type, t.subject_id, v_sec, t.academic_year_id, left(coalesce(nullif(btrim(p_name), ''), t.title), 160), v_date, v_max, t.school_id, app.my_staff_id())
        returning id into v_aid;
      else
        update public.assessment set max_marks = v_max where id = v_aid and max_marks is distinct from v_max;
      end if;
      v_ids := v_ids || v_aid;
    end loop;
    update public.test_paper set marks_assessment_ids = v_ids where id = p_test;
  end if;
  with best as (
    select distinct on (a.student_id) a.student_id, a.score, a.total from public.test_attempt a
    where a.test_id = p_test and a.submitted_at is not null order by a.student_id, a.score desc nulls last),
  studs as (
    select e.student_id, e.section_id from public.student_enrollment e
    where e.section_id = any(t.section_ids) and e.academic_year_id = t.academic_year_id and e.status = 'active' and app.test_is_for(p_test, e.student_id)),
  w as (
    insert into public.mark (assessment_id, student_id, marks_obtained, is_absent, is_exempt, school_id, entered_by)
    select x.id, s.student_id, case when b.student_id is null then null else round(least(coalesce(b.score, 0) / nullif(b.total, 0) * x.max_marks, x.max_marks), 2) end,
           b.student_id is null, false, t.school_id, app.my_staff_id()
    from studs s join public.assessment x on x.id = any(v_ids) and x.section_id = s.section_id
    left join best b on b.student_id = s.student_id
    on conflict (assessment_id, student_id) do update set marks_obtained = excluded.marks_obtained, is_absent = excluded.is_absent, is_exempt = false, entered_by = excluded.entered_by
    returning 1)
  select count(*) into n from w;
  update public.test_paper set marks_sent_at = now() where id = p_test;
  return jsonb_build_object('marks', n, 'assessments', cardinality(v_ids));
end $$;
revoke all on function public.test_send_marks(bigint, bigint, numeric, text) from public, anon;
grant execute on function public.test_send_marks(bigint, bigint, numeric, text) to authenticated;

-- ---------------------------------------------------------------- question bank
-- the subject's teachers (any section this year), the examinations department and the office
create or replace function app.can_use_bank(p_subject bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.is_admin_scope(), false) or coalesce(app.is_exams(), false)
    or exists (select 1 from public.teacher_allotment a where a.staff_id = app.my_staff_id() and a.subject_id = p_subject and a.academic_year_id = app.current_year_id());
$$;
revoke all on function app.can_use_bank(bigint) from public, anon;
grant execute on function app.can_use_bank(bigint) to authenticated;

create or replace function public.bank_list(p_subject bigint, p_archived boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.subject s where s.id = p_subject and s.school_id = public.current_school_id()) or not app.can_use_bank(p_subject) then raise exception 'Not allowed'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'topic', b.topic, 'difficulty', b.difficulty, 'kind', b.kind, 'prompt', b.prompt, 'options', b.options, 'answer', b.answer,
      'marks', b.marks, 'negative', b.negative, 'config', b.config, 'hint', b.hint, 'feedback', b.feedback, 'image_url', b.image_url, 'archived', b.archived,
      'used', (select count(*) from public.test_question q where q.bank_id = b.id)) order by b.topic nulls last, b.id)
    from public.test_bank_question b where b.school_id = public.current_school_id() and b.subject_id = p_subject and (p_archived or not b.archived)), '[]'::jsonb);
end $$;
revoke all on function public.bank_list(bigint, boolean) from public, anon;
grant execute on function public.bank_list(bigint, boolean) to authenticated;

create or replace function public.bank_save(p_id bigint, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_sub bigint := (p ->> 'subject_id')::bigint; v_kind text := p ->> 'kind'; v_id bigint := p_id;
  v_opts jsonb := coalesce(p -> 'options', '[]'::jsonb); v_ans jsonb := nullif(p -> 'answer', 'null'::jsonb); v_cfg jsonb := coalesce(p -> 'config', '{}'::jsonb);
begin
  if v_id is not null then select b.subject_id into v_sub from public.test_bank_question b where b.id = v_id and b.school_id = v_school; if v_sub is null then raise exception 'Unknown question'; end if; end if;
  if not exists (select 1 from public.subject s where s.id = v_sub and s.school_id = v_school) or not app.can_use_bank(v_sub) then raise exception 'Only the subject''s teachers can add to its bank'; end if;
  if v_kind is null or v_kind not in ('single', 'multi', 'dropdown', 'truefalse', 'number', 'text', 'short', 'long', 'file', 'scale', 'grid') then raise exception 'Unknown kind'; end if;
  if nullif(btrim(p ->> 'prompt'), '') is null then raise exception 'Write the question'; end if;
  if v_kind in ('single', 'multi', 'dropdown', 'grid') and (jsonb_typeof(v_opts) <> 'array' or jsonb_array_length(v_opts) not between 2 and 50) then raise exception 'Give 2 to 50 choices'; end if;
  if v_kind in ('single', 'multi', 'dropdown', 'truefalse', 'number') and (v_ans is null or not app.answer_ok(v_kind, v_opts, case when v_kind = 'number' then v_ans -> 'value' else v_ans end, v_cfg)) then
    raise exception 'Give the correct answer';
  end if;
  if v_kind = 'text' and (jsonb_typeof(v_ans) is distinct from 'array' or jsonb_array_length(v_ans) = 0) then raise exception 'Give the accepted answers'; end if;
  if not app.test_image_ok(v_school, nullif(p ->> 'image_url', '')) then raise exception 'The picture did not upload; add it again'; end if;
  if v_id is null then
    insert into public.test_bank_question (school_id, subject_id, kind, prompt, created_by) values (v_school, v_sub, v_kind, left(btrim(p ->> 'prompt'), 4000), app.my_staff_id()) returning id into v_id;
  end if;
  update public.test_bank_question set kind = v_kind, prompt = left(btrim(p ->> 'prompt'), 4000),
    topic = left(nullif(btrim(coalesce(p ->> 'topic', '')), ''), 80), difficulty = case when p ->> 'difficulty' in ('easy', 'medium', 'hard') then p ->> 'difficulty' end,
    options = case when v_kind in ('single', 'multi', 'dropdown', 'grid') then v_opts else '[]'::jsonb end,
    answer = case when v_kind in ('short', 'long', 'file') then null else v_ans end,
    marks = least(greatest(coalesce((p ->> 'marks')::numeric, 1), 0), 100), negative = least(greatest(coalesce((p ->> 'negative')::numeric, 0), 0), 100),
    config = v_cfg, hint = left(nullif(btrim(coalesce(p ->> 'hint', '')), ''), 1000), feedback = left(nullif(btrim(coalesce(p ->> 'feedback', '')), ''), 2000),
    image_url = nullif(p ->> 'image_url', ''), updated_at = now()
  where id = v_id;
  return v_id;
end $$;
revoke all on function public.bank_save(bigint, jsonb) from public, anon;
grant execute on function public.bank_save(bigint, jsonb) to authenticated;

create or replace function public.bank_archive(p_id bigint, p_archived boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.test_bank_question b set archived = p_archived, updated_at = now() where b.id = p_id and b.school_id = public.current_school_id() and app.can_use_bank(b.subject_id);
  if not found then raise exception 'Unknown question'; end if;
end $$;
revoke all on function public.bank_archive(bigint, boolean) from public, anon;
grant execute on function public.bank_archive(bigint, boolean) to authenticated;

-- a test's questions into the bank (those not already from it)
create or replace function public.bank_from_test(p_test bigint, p_topic text default null) returns int
language plpgsql security definer set search_path = '' as $$
declare t public.test_paper; n int;
begin
  select * into t from public.test_paper where id = p_test and school_id = public.current_school_id();
  if t.id is null or not app.runs_test(t.id, t.subject_id, t.section_ids) or not app.can_use_bank(t.subject_id) then raise exception 'Unknown test'; end if;
  if t.kind = 'survey' then raise exception 'Survey questions do not go to the bank'; end if;
  with ins as (
    insert into public.test_bank_question (school_id, subject_id, topic, kind, prompt, options, answer, marks, negative, config, hint, feedback, image_url, created_by)
    select t.school_id, t.subject_id, left(coalesce(nullif(btrim(p_topic), ''), q.pool, q.section_title), 80), q.kind, q.prompt, q.options, q.answer, q.marks, q.negative, q.config, q.hint, q.feedback, q.image_url, app.my_staff_id()
    from public.test_question q where q.test_id = p_test and q.bank_id is null order by q.seq
    returning 1)
  select count(*) into n from ins;
  return n;
end $$;
revoke all on function public.bank_from_test(bigint, text) from public, anon;
grant execute on function public.bank_from_test(bigint, text) to authenticated;

-- ---------------------------------------------------------------- exam-cell online exams
-- the exam timetable's papers of this year with their online exam (if any)
create or replace function public.online_exam_papers() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(app.is_exams(), false) then raise exception 'Only the examinations department'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('paper_id', p.id, 'session', s.name, 'class', c.name, 'subject', sb.name, 'component', p.component, 'exam_date', p.exam_date,
      'starts_at', p.starts_at, 'ends_at', p.ends_at, 'max_marks', p.max_marks, 'test_id', t.id, 'published', t.published, 'questions', (select count(*) from public.test_question q where q.test_id = t.id),
      'submitted', (select count(*) from public.test_attempt a where a.test_id = t.id and a.submitted_at is not null), 'released', t.results_released_at is not null, 'marks_sent', t.marks_sent_at is not null)
      order by p.exam_date, p.starts_at nulls last, c.name, sb.name)
    from public.exam_paper p join public.exam_session s on s.id = p.session_id join public.class c on c.id = p.class_id join public.subject sb on sb.id = p.subject_id
    left join public.test_paper t on t.exam_paper_id = p.id
    where p.school_id = public.current_school_id() and s.academic_year_id = app.current_year_id()), '[]'::jsonb);
end $$;
revoke all on function public.online_exam_papers() from public, anon;
grant execute on function public.online_exam_papers() to authenticated;

-- make the online exam of a paper (once): its subject and the class's sections, the paper's date and times, proctored,
-- full screen, one attempt, shuffled, no answers shown, results held, entry closing 15 minutes after the start; a draft
create or replace function public.create_online_exam(p_paper bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare p public.exam_paper; s public.exam_session; v_id bigint; v_secs bigint[]; v_open timestamptz; v_close timestamptz;
begin
  if not coalesce(app.is_exams(), false) then raise exception 'Only the examinations department'; end if;
  select * into p from public.exam_paper where id = p_paper and school_id = public.current_school_id();
  if p.id is null then raise exception 'Unknown paper'; end if;
  if p.class_id is null then raise exception 'Supplementary papers are not taken online here'; end if;
  select id into v_id from public.test_paper where exam_paper_id = p.id;
  if v_id is not null then return v_id; end if;
  select * into s from public.exam_session where id = p.session_id;
  v_secs := array(select x.id from public.section x where x.class_id = p.class_id and x.school_id = p.school_id order by x.name);
  if cardinality(v_secs) = 0 then raise exception 'The class has no sections'; end if;
  v_open := ((p.exam_date + coalesce(p.starts_at, time '10:00'))::timestamp at time zone 'Asia/Kolkata');
  v_close := ((p.exam_date + coalesce(p.ends_at, coalesce(p.starts_at, time '10:00') + interval '3 hours'))::timestamp at time zone 'Asia/Kolkata');
  if v_close <= v_open then v_close := v_open + interval '3 hours'; end if;
  insert into public.test_paper (school_id, academic_year_id, subject_id, section_ids, title, instructions, opens_at, closes_at, minutes, attempts, shuffle, show_answers, created_by,
    shuffle_options, exam_paper_id, proctor, require_fullscreen, results_mode, late_minutes)
  values (p.school_id, s.academic_year_id, p.subject_id, v_secs,
    left(s.name || ': ' || (select name from public.subject where id = p.subject_id) || case when coalesce(p.component, 'Theory') <> 'Theory' then ' (' || p.component || ')' else '' end, 160),
    'Online examination. Answers are saved as you go; the exam is submitted by itself when the time is up.', v_open, v_close,
    least(greatest(extract(epoch from v_close - v_open)::int / 60, 1), 600), 1, true, 'never', app.my_staff_id(), true, p.id, true, true, 'manual', 15)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.create_online_exam(bigint) from public, anon;
grant execute on function public.create_online_exam(bigint) to authenticated;

commit;
notify pgrst, 'reload schema';

-- 0634 Academics conditions (02-academics.md, H): online tests give accessibility extra time automatically and let the
-- test's teacher, its invigilators or the exam department grant ONE student another attempt (illness, power or network
-- failure, an automatic submit while disconnected).
--
--  * exam.test_retake: one extra attempt for one student, with a reason and a last time to start (may be after the
--    test closed). public.grant_test_retake / public.cancel_test_retake: whoever may proctor the test. Logged (audit
--    trigger) and the student told in-app.
--  * public.start_test (from its LIVE definition): an unused retake lifts "No attempts left", "The test has closed" and the
--    late-entry limit for that student once; its deadline may run to the retake's last time.
--  * exam.test_accommodation_time (BEFORE INSERT on exam.test_attempt): the student's compensatory time from
--    exam.exam_accommodation (the exam's own session for exam papers; otherwise the largest this academic year) is added
--    to the attempt's deadline.
begin;

create table if not exists exam.test_retake (
  id          bigint generated always as identity primary key,
  school_id   bigint not null references public.school(id) on delete cascade,
  test_id     bigint not null references exam.test_paper(id) on delete cascade,
  student_id  bigint not null references public.student(id) on delete cascade,
  reason      text not null check (char_length(reason) between 3 and 300),
  until       timestamptz not null,
  granted_by  bigint references public.staff(id) on delete set null,
  created_at  timestamptz not null default now(),
  used_at     timestamptz,
  attempt_id  bigint references exam.test_attempt(id) on delete set null
);
create index if not exists test_retake_test_student on exam.test_retake (test_id, student_id);
create index if not exists test_retake_school on exam.test_retake (school_id);
create index if not exists test_retake_attempt on exam.test_retake (attempt_id);
create index if not exists test_retake_granted_by on exam.test_retake (granted_by);
create index if not exists test_retake_student on exam.test_retake (student_id);
alter table exam.test_retake enable row level security;
drop policy if exists tenant_isolation on exam.test_retake;
create policy tenant_isolation on exam.test_retake as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists retake_read on exam.test_retake;
create policy retake_read on exam.test_retake for select to authenticated
  using (app.owns_student(student_id) or app.can_proctor_test(test_id));
revoke all on exam.test_retake from anon, authenticated;
grant select on exam.test_retake to authenticated;
grant all on exam.test_retake to service_role;
drop trigger if exists trg_log_change on exam.test_retake;
create trigger trg_log_change after insert or update or delete on exam.test_retake for each row execute function public.log_change('Test retake');

create or replace function public.grant_test_retake(p_test bigint, p_student bigint, p_reason text, p_until timestamptz default null)
returns bigint language plpgsql security definer set search_path = '' as $function$
declare t exam.test_paper; v_id bigint; v_until timestamptz := coalesce(p_until, now() + interval '3 days');
begin
  select * into t from exam.test_paper where id = p_test and school_id = public.current_school_id();
  if t.id is null then raise exception 'Unknown test'; end if;
  if not app.can_proctor_test(p_test) then raise exception 'Only the test''s teacher, its invigilators or the examinations department can allow a retake'; end if;
  if t.kind <> 'test' then raise exception 'A survey has no retakes'; end if;
  if not app.test_is_for(p_test, p_student) then raise exception 'This test is not for that student'; end if;
  if char_length(coalesce(trim(p_reason), '')) < 3 then raise exception 'Give the reason (for example: power failure during the test)'; end if;
  if v_until <= now() or v_until > now() + interval '30 days' then raise exception 'The retake must be started within 30 days'; end if;
  if exists (select 1 from exam.test_attempt a where a.test_id = p_test and a.student_id = p_student and a.submitted_at is null and a.deadline > now()) then
    raise exception 'The student has an attempt running: add time to it instead';
  end if;
  if exists (select 1 from exam.test_retake r where r.test_id = p_test and r.student_id = p_student and r.used_at is null and r.until > now()) then
    raise exception 'A retake is already allowed for this student';
  end if;
  insert into exam.test_retake (school_id, test_id, student_id, reason, until, granted_by)
  values (t.school_id, p_test, p_student, left(trim(p_reason), 300), v_until, app.my_staff_id()) returning id into v_id;
  perform public.notify_family(t.school_id, 'announcement', 'test-retake:' || v_id, p_student, '{}'::jsonb, 'Retake allowed: ' || left(t.title, 60),
    'You can take this test once more before ' || to_char(v_until at time zone 'Asia/Kolkata', 'DD Mon HH24:MI') || '.', '/dashboard/tests');
  return v_id;
end $function$;
revoke all on function public.grant_test_retake(bigint, bigint, text, timestamptz) from public, anon;
grant execute on function public.grant_test_retake(bigint, bigint, text, timestamptz) to authenticated;

create or replace function public.cancel_test_retake(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $function$
declare r exam.test_retake;
begin
  select * into r from exam.test_retake where id = p_id and school_id = public.current_school_id();
  if r.id is null or not app.can_proctor_test(r.test_id) then raise exception 'Not allowed'; end if;
  if r.used_at is not null then raise exception 'The retake has been taken'; end if;
  delete from exam.test_retake where id = r.id;
end $function$;
revoke all on function public.cancel_test_retake(bigint) from public, anon;
grant execute on function public.cancel_test_retake(bigint) to authenticated;

create or replace function exam.test_accommodation_time() returns trigger
language plpgsql security definer set search_path = '' as $$
declare t exam.test_paper; v_extra int;
begin
  select * into t from exam.test_paper where id = new.test_id;
  if t.exam_paper_id is not null then
    select max(ac.extra_minutes) into v_extra from exam.exam_accommodation ac join exam.exam_paper p on p.session_id = ac.session_id
     where p.id = t.exam_paper_id and ac.student_id = new.student_id;
  else
    select max(ac.extra_minutes) into v_extra from exam.exam_accommodation ac join exam.exam_session es on es.id = ac.session_id
     join public.academic_year y on y.id = es.academic_year_id and y.is_current
     where ac.student_id = new.student_id and ac.school_id = new.school_id;
  end if;
  if coalesce(v_extra, 0) > 0 then
    new.deadline := new.deadline + make_interval(mins => least(v_extra, 240));
  end if;
  return new;
end $$;
revoke all on function exam.test_accommodation_time() from public, anon, authenticated;
drop trigger if exists trg_test_accommodation_time on exam.test_attempt;
create trigger trg_test_accommodation_time before insert on exam.test_attempt for each row execute function exam.test_accommodation_time();

CREATE OR REPLACE FUNCTION public.start_test(p_test bigint, p_code text DEFAULT NULL::text, p_where jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_rt exam.test_retake; v_stu bigint := app.me_student(); t exam.test_paper; a exam.test_attempt; v_no int; v_ids bigint[]; v_orders jsonb; v_try exam.test_code_try; v_in boolean; v_dist int; v_zone text; v_lat float8 := nullif(p_where ->> 'lat', '')::float8; v_lng float8 := nullif(p_where ->> 'lng', '')::float8;
  v_acc float8 := nullif(p_where ->> 'acc', '')::float8; v_new boolean := false; v_px jsonb;
begin
  if v_stu is null then raise exception 'Only the student can take the test'; end if;
  select * into t from exam.test_paper where id = p_test and school_id = public.current_school_id();
  if t.id is null or not app.test_is_for(p_test, v_stu) then raise exception 'This test is not for you'; end if;
  perform app.close_overdue(p_test);
  v_px := app.proctor_admit_check(p_test, v_stu, p_where);
  if v_px is not null then return v_px; end if;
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
  update exam.test_attempt set last_seen = now(), visible = true, last_loc_at = case when v_lat is not null then now() else last_loc_at end, loc_off = case when v_lat is not null then false else loc_off end, last_lat = coalesce(v_lat, last_lat), last_lng = coalesce(v_lng, last_lng), last_acc = coalesce(v_acc, last_acc),
    last_inside = coalesce(v_in, last_inside), last_dist = coalesce(v_dist, last_dist) where id = a.id returning * into a;
  insert into exam.test_event (school_id, attempt_id, kind, data) values (a.school_id, a.id, case when v_new then 'start' else 'resume' end,
    jsonb_strip_nulls(jsonb_build_object('ip', left(p_where ->> 'ip', 60), 'device', left(p_where ->> 'device', 200), 'lat', v_lat, 'lng', v_lng, 'acc', v_acc, 'inside', v_in, 'dist', v_dist, 'zone', v_zone)));
  return jsonb_build_object('attempt', a.id, 'deadline', a.deadline, 'now', now(), 'title', t.title, 'instructions', t.instructions, 'answers', a.answers,
    'one_per_page', t.one_per_page or t.no_back, 'location_mode', t.location_mode, 'kind', t.kind, 'anonymous', t.anonymous, 'count', cardinality(a.order_ids), 'no_back', t.no_back, 'max_leaves', t.max_leaves, 'leaves', a.leaves, 'pos', a.pos, 'done_message', t.done_message, 'total', a.total, 'proctor', app.proctor_info(a.id),
    'questions', (select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'options', q.options, 'order', a.option_orders -> q.id::text,
                    'marks', q.marks, 'negative', q.negative, 'hint', q.hint, 'required', q.required, 'section_title', q.section_title, 'section_note', q.section_note,
                    'image_url', q.image_url, 'config', q.config) order by array_position(a.order_ids, q.id))
                  from exam.test_question q where q.test_id = p_test and q.id = any(a.order_ids)
                    and (not t.no_back or array_position(a.order_ids, q.id) <= a.pos)));
end $function$;

commit;
notify pgrst, 'reload schema';

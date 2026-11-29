-- University-wide online tests: the university sets a test once (at its own campus, with the usual builder) and sends
-- it to all or chosen campuses. Each campus gets its own copy: the same questions and settings, the campus's subject
-- (matched by course code, else subject name) and the sections of the classes with the same names. Results stay per
-- campus; the university sees a combined summary. Each campus's examinations department sets its own exam areas,
-- invigilators and times (inside the university's window), and publishes. Sending again re-syncs every copy nobody
-- has started; copies already started keep their questions. Campus teachers cannot change a copy's questions.
-- Who sends: central administration of the university, or a university-level head, registrar or examinations head.
begin;
alter table public.test_paper add column if not exists source_test_id bigint references public.test_paper(id) on delete set null;
create unique index if not exists uq_test_paper_source on public.test_paper (school_id, source_test_id) where source_test_id is not null;
create index if not exists idx_test_paper_source on public.test_paper (source_test_id) where source_test_id is not null;

-- may this person send (and see the combined results of) a test set at this campus
create or replace function app.uni_test_runner(p_school bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.is_central_for(p_school), false)
    or (p_school = public.current_school_id()
        and exists (select 1 from public.school s where s.id = p_school and s.university_id is not null)
        and exists (select 1 from public.staff_position p join public.position_title t on t.id = p.title_id
                    where p.staff_id = app.my_staff_id() and p.school_id = p_school and t.active and t.scope_level = 'university'
                      and t.access_type in ('head', 'registrar', 'exams_head', 'exams_deputy')
                      and p.starts_on <= (now() at time zone 'Asia/Kolkata')::date and (p.ends_on is null or p.ends_on >= (now() at time zone 'Asia/Kolkata')::date)));
$$;
revoke all on function app.uni_test_runner(bigint) from public, anon;
grant execute on function app.uni_test_runner(bigint) to authenticated;

-- the campuses a test can go to: the other campuses of its university
create or replace function public.test_campuses(p_test bigint)
returns table (id bigint, name text, copy_id bigint, published boolean, started int)
language sql stable security definer set search_path = '' as $$
  select s.id, s.name, c.id, c.published, (select count(distinct a.student_id)::int from public.test_attempt a where a.test_id = c.id)
  from public.test_paper t join public.school m on m.id = t.school_id
  join public.school s on s.university_id = m.university_id and s.id <> m.id
  left join public.test_paper c on c.source_test_id = t.id and c.school_id = s.id
  where t.id = p_test and t.source_test_id is null and m.university_id is not null and app.uni_test_runner(t.school_id)
  order by s.name;
$$;
revoke all on function public.test_campuses(bigint) from public, anon;
grant execute on function public.test_campuses(bigint) to authenticated;

-- send (or re-sync) a test to campuses
create or replace function public.send_test_to_campuses(p_test bigint, p_campuses bigint[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.test_paper; v_uni bigint; v_to bigint; v_year bigint; v_sub bigint; v_secs bigint[]; c public.test_paper; v_id bigint; v_out jsonb := '[]'::jsonb; v_name text;
begin
  select * into t from public.test_paper where id = p_test;
  if t.id is null or t.source_test_id is not null or not app.uni_test_runner(t.school_id) then raise exception 'Only the university can send this test'; end if;
  select university_id into v_uni from public.school where id = t.school_id;
  if v_uni is null then raise exception 'This campus is not part of a university'; end if;
  if cardinality(coalesce(p_campuses, '{}')) = 0 then raise exception 'Choose the campuses'; end if;
  if cardinality(p_campuses) > 100 then raise exception 'Up to 100 campuses at a time'; end if;
  foreach v_to in array p_campuses loop
    select name into v_name from public.school where id = v_to and university_id = v_uni and id <> t.school_id;
    if v_name is null then raise exception 'Choose campuses of this university'; end if;
    select id into v_year from public.academic_year where school_id = v_to and is_current;
    -- the campus's subject: same course code, else same subject name
    select coalesce(
      (select s2.id from public.subject s1 join public.course k1 on k1.id = s1.course_id join public.course k2 on k2.school_id = v_to and k2.code = k1.code
         join public.subject s2 on s2.course_id = k2.id and s2.school_id = v_to where s1.id = t.subject_id limit 1),
      (select s2.id from public.subject s1 join public.subject s2 on s2.school_id = v_to and lower(s2.name) = lower(s1.name) where s1.id = t.subject_id limit 1)) into v_sub;
    -- the sections of the classes with the same names
    select coalesce(array_agg(s2.id order by s2.id), '{}') into v_secs
      from public.section s2 join public.class c2 on c2.id = s2.class_id
     where s2.school_id = v_to and lower(c2.name) in (select lower(c1.name) from public.section s1 join public.class c1 on c1.id = s1.class_id where s1.id = any(t.section_ids));
    if v_year is null then v_out := v_out || jsonb_build_object('campus', v_name, 'status', 'no_year'); continue; end if;
    if v_sub is null then v_out := v_out || jsonb_build_object('campus', v_name, 'status', 'no_subject'); continue; end if;
    if cardinality(v_secs) = 0 then v_out := v_out || jsonb_build_object('campus', v_name, 'status', 'no_sections'); continue; end if;
    if cardinality(v_secs) > 40 then v_secs := v_secs[1:40]; end if;
    select * into c from public.test_paper where school_id = v_to and source_test_id = t.id;
    if c.id is not null and exists (select 1 from public.test_attempt a where a.test_id = c.id) then
      v_out := v_out || jsonb_build_object('campus', v_name, 'status', 'started', 'id', c.id); continue;
    end if;
    if c.id is null then
      insert into public.test_paper (school_id, academic_year_id, subject_id, section_ids, title, instructions, opens_at, closes_at, minutes, attempts, shuffle, show_answers, created_by, published,
                                     shuffle_options, one_per_page, no_back, access_code, max_leaves, pass_marks, pick_count, done_message, kind, anonymous, location_mode, zone_ids, source_test_id)
      values (v_to, v_year, v_sub, v_secs, t.title, t.instructions, t.opens_at, t.closes_at, t.minutes, t.attempts, t.shuffle, t.show_answers, null, t.published,
              t.shuffle_options, t.one_per_page, t.no_back, t.access_code, t.max_leaves, t.pass_marks, t.pick_count, t.done_message, t.kind, t.anonymous, t.location_mode, '{}', t.id)
      returning id into v_id;
    else
      v_id := c.id;
      -- the campus's own window stays when it is still inside the university's
      update public.test_paper set subject_id = v_sub, section_ids = v_secs, title = t.title, instructions = t.instructions,
        opens_at = case when c.opens_at >= t.opens_at and c.closes_at <= t.closes_at and c.opens_at < c.closes_at then c.opens_at else t.opens_at end,
        closes_at = case when c.opens_at >= t.opens_at and c.closes_at <= t.closes_at and c.opens_at < c.closes_at then c.closes_at else t.closes_at end,
        minutes = t.minutes, attempts = t.attempts, shuffle = t.shuffle, show_answers = t.show_answers, shuffle_options = t.shuffle_options, one_per_page = t.one_per_page,
        no_back = t.no_back, access_code = t.access_code, max_leaves = t.max_leaves, pass_marks = t.pass_marks, pick_count = t.pick_count, done_message = t.done_message,
        kind = t.kind, anonymous = t.anonymous,
        location_mode = case when t.location_mode = 'off' then 'off' when c.location_mode = 'inside' or t.location_mode = 'inside' then t.location_mode else t.location_mode end
      where id = v_id;
      delete from public.test_question where test_id = v_id;
    end if;
    insert into public.test_question (school_id, test_id, seq, kind, prompt, options, answer, marks, negative, hint, feedback, required, section_title, section_note, image_url, config)
    select v_to, v_id, q.seq, q.kind, q.prompt, q.options, q.answer, q.marks, q.negative, q.hint, q.feedback, q.required, q.section_title, q.section_note, q.image_url, q.config
    from public.test_question q where q.test_id = t.id;
    v_out := v_out || jsonb_build_object('campus', v_name, 'status', case when c.id is null then 'sent' else 'updated' end, 'id', v_id,
      'no_areas', t.location_mode = 'inside' and not exists (select 1 from public.geo_zone g where g.school_id = v_to and g.active));
  end loop;
  return v_out;
end $$;
revoke all on function public.send_test_to_campuses(bigint, bigint[]) from public, anon;
grant execute on function public.send_test_to_campuses(bigint, bigint[]) to authenticated;

-- the campus's examinations department (or the office) sets its copy: times inside the university's window, areas, published
create or replace function public.set_campus_test(p_test bigint, p_opens timestamptz, p_closes timestamptz, p_location text, p_zones bigint[], p_publish boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.test_paper; m public.test_paper;
begin
  select * into c from public.test_paper where id = p_test and school_id = public.current_school_id() and source_test_id is not null;
  if c.id is null or not (coalesce(app.is_exams(), false) or coalesce(app.is_admin_scope(), false)) then raise exception 'Only the campus examinations department can set this test'; end if;
  select * into m from public.test_paper where id = c.source_test_id;
  if p_opens is null or p_closes is null or p_closes <= p_opens then raise exception 'Check the times'; end if;
  if m.id is not null and (p_opens < m.opens_at or p_closes > m.closes_at) then
    raise exception 'Keep the test between % and % (the university''s window)', to_char(m.opens_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI'), to_char(m.closes_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI');
  end if;
  if p_location not in ('off', 'record', 'inside') then raise exception 'Unknown location setting'; end if;
  if m.id is not null and m.location_mode = 'inside' and p_location <> 'inside' then raise exception 'The university asks for this test to be taken inside the exam areas'; end if;
  if m.id is not null and m.location_mode = 'record' and p_location = 'off' then raise exception 'The university asks for the location to be recorded'; end if;
  if exists (select 1 from unnest(coalesce(p_zones, '{}')) z where not exists (select 1 from public.geo_zone g where g.id = z and g.school_id = c.school_id and g.active)) then raise exception 'Unknown exam area'; end if;
  if p_location = 'inside' and p_publish and not exists (select 1 from public.geo_zone g where g.school_id = c.school_id and g.active) then
    raise exception 'Add the campus''s exam areas first (Settings, Exam areas)';
  end if;
  if exists (select 1 from public.test_attempt a where a.test_id = c.id) and (p_opens > c.opens_at) then raise exception 'Students have started: the test can no longer open later'; end if;
  update public.test_paper set opens_at = p_opens, closes_at = p_closes, location_mode = p_location, zone_ids = coalesce(p_zones, '{}'), published = coalesce(p_publish, published) where id = c.id;
end $$;
revoke all on function public.set_campus_test(bigint, timestamptz, timestamptz, text, bigint[], boolean) from public, anon;
grant execute on function public.set_campus_test(bigint, timestamptz, timestamptz, text, bigint[], boolean) to authenticated;

-- the copies at this campus and where they come from (for the tests list)
drop function if exists public.campus_test_origins();
create function public.campus_test_origins()
returns table (test_id bigint, university text, from_campus text, opens_at timestamptz, closes_at timestamptz, location_mode text,
               my_opens timestamptz, my_closes timestamptz, my_location text, my_zones bigint[], published boolean)
language sql stable security definer set search_path = '' as $$
  select c.id, u.name, ms.name, m.opens_at, m.closes_at, m.location_mode, c.opens_at, c.closes_at, c.location_mode, c.zone_ids, c.published
  from public.test_paper c join public.test_paper m on m.id = c.source_test_id join public.school ms on ms.id = m.school_id
  left join public.university u on u.id = ms.university_id
  where c.school_id = public.current_school_id() and c.academic_year_id = app.current_year_id() and app.my_staff_id() is not null;
$$;
revoke all on function public.campus_test_origins() from public, anon;
grant execute on function public.campus_test_origins() to authenticated;

-- the tests this person can send to campuses
create or replace function public.university_tests()
returns table (id bigint, title text, subject text, opens_at timestamptz, closes_at timestamptz, published boolean, copies int)
language sql stable security definer set search_path = '' as $$
  select t.id, t.title, sb.name, t.opens_at, t.closes_at, t.published, (select count(*)::int from public.test_paper c where c.source_test_id = t.id)
  from public.test_paper t join public.subject sb on sb.id = t.subject_id
  where t.school_id = public.current_school_id() and t.source_test_id is null and t.academic_year_id = app.current_year_id() and app.uni_test_runner(t.school_id)
  order by t.opens_at desc limit 100;
$$;
revoke all on function public.university_tests() from public, anon;
grant execute on function public.university_tests() to authenticated;

-- the combined results: one line per campus (the university's own campus first), students, started, submitted, average, passed
create or replace function public.university_test_summary(p_test bigint)
returns table (campus text, test_id bigint, is_source boolean, published boolean, students int, started int, submitted int, average numeric, average_percent numeric, passed int, total numeric)
language sql stable security definer set search_path = '' as $$
  with m as (select * from public.test_paper where id = p_test and source_test_id is null and app.uni_test_runner(school_id)),
  tests as (select t.*, t.id = (select id from m) src from public.test_paper t where t.id = (select id from m) or t.source_test_id = (select id from m)),
  studs as (select t.id tid, count(distinct e.student_id)::int n from tests t join public.student_enrollment e on e.section_id = any(t.section_ids) and e.academic_year_id = t.academic_year_id and e.status = 'active' group by t.id),
  last as (select distinct on (a.test_id, a.student_id) a.test_id, a.student_id, a.submitted_at, a.score, a.total from public.test_attempt a where a.test_id in (select id from tests)
           order by a.test_id, a.student_id, a.attempt_no desc)
  select s.name, t.id, t.src, t.published, coalesce(st.n, 0),
    (select count(*)::int from last l where l.test_id = t.id),
    (select count(*)::int from last l where l.test_id = t.id and l.submitted_at is not null),
    case when t.kind = 'survey' then null else (select round(avg(l.score), 2) from last l where l.test_id = t.id and l.submitted_at is not null) end,
    case when t.kind = 'survey' then null else (select round(avg(l.score / nullif(l.total, 0) * 100), 1) from last l where l.test_id = t.id and l.submitted_at is not null) end,
    case when t.kind = 'survey' or t.pass_marks is null then null else (select count(*)::int from last l where l.test_id = t.id and l.submitted_at is not null and l.score >= t.pass_marks) end,
    (select sum(q.marks) from public.test_question q where q.test_id = t.id)
  from tests t join public.school s on s.id = t.school_id left join studs st on st.tid = t.id
  order by t.src desc, s.name;
$$;
revoke all on function public.university_test_summary(bigint) from public, anon;
grant execute on function public.university_test_summary(bigint) to authenticated;

-- invigilators of a test, for the examinations department (tests they did not set)
create or replace function public.test_invigilator_ids(p_test bigint) returns bigint[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(v.staff_id order by v.staff_id), '{}') from public.test_invigilator v join public.test_paper t on t.id = v.test_id
  where v.test_id = p_test and t.school_id = public.current_school_id()
    and (app.can_run_test(t.subject_id, t.section_ids) or coalesce(app.is_exams(), false) or coalesce(app.is_admin_scope(), false));
$$;
revoke all on function public.test_invigilator_ids(bigint) from public, anon;
grant execute on function public.test_invigilator_ids(bigint) to authenticated;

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
  if v_id is not null and exists (select 1 from public.test_paper t where t.id = v_id and t.source_test_id is not null) then
    raise exception 'This test comes from the university: only its times, exam areas and invigilators are set here';
  end if;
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
commit;
notify pgrst, 'reload schema';

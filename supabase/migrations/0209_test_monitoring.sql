-- Test monitoring and more question kinds.
--   Linear scale (with or without a correct point) and grid (one choice per row, marks shared by rows right).
--   Exam areas per campus (a centre and a radius; each campus is its own institution, so a university's campuses each
--   mark their own); a test may record where students are, or require them inside the areas.
--   Every attempt keeps when it started, how long it took, the device and network address, where the student was, how
--   often they left the page, and a timeline of what happened. The subject's teachers and the test's invigilators watch
--   it live (who is on which question, online or not, inside the area or not); the examinations department sees the
--   summary for each student.
--   Attendance rules per subject are now set by the examinations department only.
begin;

alter table public.test_question add column if not exists config jsonb not null default '{}'::jsonb;
alter table public.test_question drop constraint if exists test_question_kind_check;
alter table public.test_question add constraint test_question_kind_check check (kind in ('single', 'multi', 'dropdown', 'truefalse', 'number', 'text', 'short', 'scale', 'grid'));
alter table public.test_question drop constraint if exists test_question_marks_check;
alter table public.test_question add constraint test_question_marks_check check (marks >= 0 and marks <= 100);

-- exam areas
create table if not exists public.geo_zone (
  id         bigint generated always as identity primary key,
  school_id  bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 80),
  lat        float8 not null check (lat between -90 and 90),
  lng        float8 not null check (lng between -180 and 180),
  radius_m   int not null check (radius_m between 30 and 20000),
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists idx_geo_zone_school on public.geo_zone (school_id) where active;
alter table public.geo_zone enable row level security;
revoke all on public.geo_zone from anon, authenticated;
grant all on public.geo_zone to service_role;

alter table public.test_paper
  add column if not exists kind text not null default 'test' check (kind in ('test', 'survey')),
  add column if not exists anonymous boolean not null default false,
  add column if not exists location_mode text not null default 'off' check (location_mode in ('off', 'record', 'inside')),
  add column if not exists zone_ids bigint[] not null default '{}';

alter table public.test_attempt
  add column if not exists ip text, add column if not exists device text,
  add column if not exists start_lat float8, add column if not exists start_lng float8, add column if not exists start_acc float8,
  add column if not exists start_inside boolean, add column if not exists start_dist int,
  add column if not exists last_seen timestamptz, add column if not exists visible boolean not null default true,
  add column if not exists cur_pos int,
  add column if not exists last_lat float8, add column if not exists last_lng float8, add column if not exists last_acc float8,
  add column if not exists last_inside boolean, add column if not exists last_dist int,
  add column if not exists outside_count int not null default 0,
  add column if not exists auto_reason text check (auto_reason is null or auto_reason in ('time', 'leaves'));

-- what happened during an attempt
create table if not exists public.test_event (
  id         bigint generated always as identity primary key,
  school_id  bigint not null references public.school(id) on delete cascade,
  attempt_id bigint not null references public.test_attempt(id) on delete cascade,
  at         timestamptz not null default now(),
  kind       text not null check (kind in ('start', 'resume', 'leave', 'return', 'outside', 'inside', 'auto_submit', 'submit', 'location_off')),
  data       jsonb not null default '{}'::jsonb
);
create index if not exists idx_test_event_attempt on public.test_event (attempt_id, at);
alter table public.test_event enable row level security;
revoke all on public.test_event from anon, authenticated;
grant all on public.test_event to service_role;

-- invigilators of a test
create table if not exists public.test_invigilator (
  test_id   bigint not null references public.test_paper(id) on delete cascade,
  staff_id  bigint not null references public.staff(id) on delete cascade,
  school_id bigint not null references public.school(id) on delete cascade,
  primary key (test_id, staff_id)
);
create index if not exists idx_fk_test_invigilator_staff on public.test_invigilator (staff_id);
alter table public.test_invigilator enable row level security;
revoke all on public.test_invigilator from anon, authenticated;
grant all on public.test_invigilator to service_role;

-- distance from the nearest of the chosen areas (all of the institution's when none chosen); inside allows for the
-- device's accuracy, up to 100 m
create or replace function app.geo_where(p_school bigint, p_zones bigint[], p_lat float8, p_lng float8, p_acc float8)
returns table (inside boolean, dist int, zone text)
language sql stable security definer set search_path = '' as $$
  select d.m <= z.radius_m + least(greatest(coalesce(p_acc, 0), 0), 100), greatest(0, round(d.m - z.radius_m))::int, z.name
  from public.geo_zone z
  cross join lateral (select 2 * 6371000 * asin(least(1, sqrt(power(sin(radians(p_lat - z.lat) / 2), 2)
                        + cos(radians(z.lat)) * cos(radians(p_lat)) * power(sin(radians(p_lng - z.lng) / 2), 2)))) m) d
  where z.school_id = p_school and z.active and (cardinality(coalesce(p_zones, '{}')) = 0 or z.id = any(p_zones))
  order by (d.m <= z.radius_m + least(greatest(coalesce(p_acc, 0), 0), 100)) desc, d.m - z.radius_m
  limit 1;
$$;
revoke all on function app.geo_where(bigint, bigint[], float8, float8, float8) from public, anon, authenticated;

-- who may watch a test: its setters, any teacher of the subject in its sections, its invigilators, the office
create or replace function app.can_watch_test(p_test bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.test_paper t where t.id = p_test and t.school_id = public.current_school_id()
    and (coalesce(app.is_admin_scope(), false) or app.can_run_test(t.subject_id, t.section_ids)
         or exists (select 1 from public.teacher_allotment a where a.staff_id = app.my_staff_id() and a.subject_id = t.subject_id and a.section_id = any(t.section_ids) and a.academic_year_id = t.academic_year_id)
         or exists (select 1 from public.test_invigilator v where v.test_id = t.id and v.staff_id = app.my_staff_id())));
$$;
-- the examinations department sees every test's summary
create or replace function app.can_audit_test(p_test bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.can_watch_test(p_test) or (coalesce(app.is_exams(), false) and exists (select 1 from public.test_paper t where t.id = p_test and t.school_id = public.current_school_id()));
$$;
revoke all on function app.can_watch_test(bigint), app.can_audit_test(bigint) from public, anon;
grant execute on function app.can_watch_test(bigint), app.can_audit_test(bigint) to authenticated;

-- attendance rules: the examinations department only
create or replace function public.set_subject_attendance(p_subject bigint, p_count text, p_minimum numeric, p_parts jsonb default '{}'::jsonb, p_lock boolean default null) returns void
language plpgsql security definer set search_path = '' as $$
declare sb public.subject; k text; v jsonb;
begin
  if not (coalesce(app.is_admin_scope(), false) or coalesce(app.is_exams(), false)) then raise exception 'Attendance rules are set by the examinations department'; end if;
  select * into sb from public.subject where id = p_subject and school_id = public.current_school_id();
  if sb.id is null then raise exception 'Unknown subject'; end if;
  if not public.is_higher_ed(sb.school_id) then raise exception 'For colleges and universities'; end if;
  if p_count is null or p_count not in ('together', 'separately') then raise exception 'Choose together or separately'; end if;
  if p_count = 'separately' and cardinality(sb.components) < 2 then p_count := 'together'; end if;
  if p_minimum is not null and (p_minimum < 0 or p_minimum > 100) then raise exception 'The minimum is 0 to 100 percent'; end if;
  p_parts := case when p_count = 'separately' then coalesce(p_parts, '{}'::jsonb) else '{}'::jsonb end;
  if jsonb_typeof(p_parts) <> 'object' then raise exception 'Unknown part minimums'; end if;
  for k, v in select * from jsonb_each(p_parts) loop
    if not (k = any(sb.components)) then raise exception 'This subject has no % part', k; end if;
    if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not between 0 and 100 then raise exception 'The minimum for % is 0 to 100 percent', k; end if;
  end loop;
  update public.subject set parts_count = p_count, attendance_minimum = p_minimum, part_minimum = p_parts, minimum_by_exams = true,
    rule_set_by = app.my_staff_id(), rule_set_at = now() where id = sb.id;
end $$;


create or replace function app.answer_ok(p_kind text, p_options jsonb, v jsonb, p_config jsonb) returns boolean
language sql immutable as $$
  select case
    when v is null or v = 'null'::jsonb then true
    when p_kind = 'scale' then jsonb_typeof(v) = 'number' and (v #>> '{}')::numeric = trunc((v #>> '{}')::numeric)
      and (v #>> '{}')::int between coalesce((p_config ->> 'min')::int, 1) and coalesce((p_config ->> 'max')::int, 5)
    when p_kind = 'grid' then jsonb_typeof(v) = 'array' and jsonb_array_length(v) = jsonb_array_length(coalesce(p_config -> 'rows', '[]'::jsonb))
      and not exists (select 1 from jsonb_array_elements(v) x where x <> 'null'::jsonb and (jsonb_typeof(x) <> 'number' or (x #>> '{}')::numeric <> trunc((x #>> '{}')::numeric)
                      or (x #>> '{}')::int not between 0 and jsonb_array_length(p_options) - 1))
    else app.answer_ok(p_kind, p_options, v) end;
$$;

create or replace function app.mark_attempt(p_attempt bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.test_attempt; q record; v jsonb; got numeric; sc jsonb := '{}'::jsonb; v_total numeric := 0; pending int := 0;
begin
  select * into a from public.test_attempt where id = p_attempt for update;
  for q in select * from public.test_question where test_id = a.test_id and id = any(a.order_ids) loop
    v := a.answers -> q.id::text;
    got := null;
    if q.kind = 'short' then
      if a.scores ? q.id::text then got := (a.scores ->> q.id::text)::numeric; elsif v is not null and nullif(trim(v #>> '{}'), '') is not null then pending := pending + 1; else got := 0; end if;
    elsif v is null or v = 'null'::jsonb or (jsonb_typeof(v) = 'string' and btrim(v #>> '{}') = '') then got := 0;
    elsif q.kind in ('single', 'dropdown', 'truefalse') then got := case when v = q.answer then q.marks else -q.negative end;
    elsif q.kind = 'multi' then
      got := case when (select coalesce(array_agg(x::int order by x::int), '{}') from jsonb_array_elements_text(v) x) = (select coalesce(array_agg(x::int order by x::int), '{}') from jsonb_array_elements_text(q.answer) x) then q.marks else -q.negative end;
    elsif q.kind = 'number' then
      got := case when jsonb_typeof(v) = 'number' and abs((v #>> '{}')::numeric - (q.answer ->> 'value')::numeric) <= coalesce((q.answer ->> 'tolerance')::numeric, 0) then q.marks else -q.negative end;
    elsif q.kind = 'scale' then
      got := case when q.answer is null then 0 when v = q.answer then q.marks else -q.negative end;   -- no answer key: not marked (0 marks)
    elsif q.kind = 'grid' then
      -- a share of the marks for each row right
      got := round(q.marks * (select count(*) from jsonb_array_elements(q.answer) with ordinality c(x, n) where c.x = v -> (c.n::int - 1)) / greatest(jsonb_array_length(q.answer), 1), 2);
    elsif q.kind = 'text' then
      got := case when exists (select 1 from jsonb_array_elements_text(q.answer) x where app.norm_answer(x) = app.norm_answer(v #>> '{}')) then q.marks else -q.negative end;
    end if;
    if got is not null then sc := sc || jsonb_build_object(q.id::text, got); v_total := v_total + got; end if;
  end loop;
  if (select kind from public.test_paper where id = a.test_id) = 'survey' then pending := 0; v_total := 0; sc := '{}'::jsonb; end if;
  update public.test_attempt set scores = sc, score = greatest(v_total, 0), to_mark = pending,
    total = (select sum(x.marks) from public.test_question x where x.test_id = a.test_id and x.id = any(a.order_ids)) where id = a.id;
end $$;
revoke all on function app.mark_attempt(bigint) from public, anon, authenticated;

create or replace function app.close_overdue(p_test bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select id from public.test_attempt where test_id = p_test and submitted_at is null and deadline < now() loop
    begin
      update public.test_attempt set submitted_at = deadline, auto_reason = 'time' where id = r.id;
      insert into public.test_event (school_id, attempt_id, kind) select school_id, id, 'auto_submit' from public.test_attempt where id = r.id;
      perform app.mark_attempt(r.id);
    exception when others then null;  -- one attempt never blocks the others
    end;
  end loop;
end $$;
revoke all on function app.close_overdue(bigint) from public, anon, authenticated;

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
    pass_marks = nullif(p ->> 'pass_marks', '')::numeric, pick_count = v_pick, done_message = left(nullif(btrim(coalesce(p ->> 'done_message', '')), ''), 1000), location_mode = v_loc, zone_ids = v_zones, kind = case when v_survey then 'survey' else 'test' end, anonymous = v_survey and coalesce((p ->> 'anonymous')::boolean, false)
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
create or replace function public.test_for_teacher(p_id bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(t) || jsonb_build_object('locked', exists (select 1 from public.test_attempt a where a.test_id = t.id),
    'invigilators', coalesce((select jsonb_agg(v.staff_id) from public.test_invigilator v where v.test_id = t.id), '[]'::jsonb),
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'options', q.options, 'answer', q.answer, 'marks', q.marks, 'negative', q.negative,
       'hint', q.hint, 'feedback', q.feedback, 'required', q.required, 'section_title', q.section_title, 'section_note', q.section_note, 'image_url', q.image_url, 'config', q.config) order by q.seq)
       from public.test_question q where q.test_id = t.id), '[]'::jsonb))
  from public.test_paper t where t.id = p_id and t.school_id = public.current_school_id() and app.can_run_test(t.subject_id, t.section_ids);
$$;
drop function if exists public.start_test(bigint, text);
create function public.start_test(p_test bigint, p_code text default null, p_where jsonb default null) returns jsonb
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
  update public.test_attempt set last_seen = now(), visible = true, last_lat = coalesce(v_lat, last_lat), last_lng = coalesce(v_lng, last_lng), last_acc = coalesce(v_acc, last_acc),
    last_inside = coalesce(v_in, last_inside), last_dist = coalesce(v_dist, last_dist) where id = a.id returning * into a;
  insert into public.test_event (school_id, attempt_id, kind, data) values (a.school_id, a.id, case when v_new then 'start' else 'resume' end,
    jsonb_strip_nulls(jsonb_build_object('ip', left(p_where ->> 'ip', 60), 'device', left(p_where ->> 'device', 200), 'lat', v_lat, 'lng', v_lng, 'acc', v_acc, 'inside', v_in, 'dist', v_dist, 'zone', v_zone)));
  return jsonb_build_object('attempt', a.id, 'deadline', a.deadline, 'now', now(), 'title', t.title, 'instructions', t.instructions, 'answers', a.answers,
    'one_per_page', t.one_per_page or t.no_back, 'location_mode', t.location_mode, 'count', cardinality(a.order_ids), 'no_back', t.no_back, 'max_leaves', t.max_leaves, 'leaves', a.leaves, 'pos', a.pos, 'done_message', t.done_message, 'total', a.total,
    'questions', (select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'options', q.options, 'order', a.option_orders -> q.id::text,
                    'marks', q.marks, 'negative', q.negative, 'hint', q.hint, 'required', q.required, 'section_title', q.section_title, 'section_note', q.section_note,
                    'image_url', q.image_url, 'config', q.config) order by array_position(a.order_ids, q.id))
                  from public.test_question q where q.test_id = p_test and q.id = any(a.order_ids)
                    and (not t.no_back or array_position(a.order_ids, q.id) <= a.pos)));
end $$;
revoke all on function public.start_test(bigint, text, jsonb) from public, anon;
grant execute on function public.start_test(bigint, text, jsonb) to authenticated;

create or replace function public.save_test_answer(p_attempt bigint, p_question bigint, p_value jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.test_attempt; v_noback boolean; q public.test_question;
begin
  select * into a from public.test_attempt where id = p_attempt and student_id = app.me_student() for update;
  if a.id is null then raise exception 'Unknown attempt'; end if;
  if a.submitted_at is not null then raise exception 'This attempt is already submitted'; end if;
  if now() > a.deadline then raise exception 'Time is up'; end if;
  if not (p_question = any(a.order_ids)) then raise exception 'Unknown question'; end if;
  select no_back into v_noback from public.test_paper where id = a.test_id;
  if v_noback and array_position(a.order_ids, p_question) <> a.pos then raise exception 'This test does not let you go back to earlier questions'; end if;
  if octet_length(coalesce(p_value, 'null'::jsonb)::text) > 6000 then raise exception 'The answer is too long'; end if;
  select * into q from public.test_question where id = p_question;
  if not app.answer_ok(q.kind, q.options, p_value, q.config) then raise exception 'That answer does not fit the question'; end if;
  if jsonb_typeof(p_value) = 'array' and jsonb_array_length(p_value) = 0 then p_value := null; end if;
  update public.test_attempt set answers = case when p_value is null or p_value = 'null'::jsonb then answers - p_question::text else answers || jsonb_build_object(p_question::text, p_value) end where id = a.id;
end $$;
create or replace function public.report_test_leave(p_attempt bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.test_attempt; v_max int;
begin
  select * into a from public.test_attempt where id = p_attempt and student_id = app.me_student() for update;
  if a.id is null then raise exception 'Unknown attempt'; end if;
  if a.submitted_at is not null or now() > a.deadline then return jsonb_build_object('leaves', a.leaves, 'submitted', a.submitted_at is not null); end if;
  update public.test_attempt set leaves = leaves + 1, visible = false, last_seen = now() where id = a.id returning leaves into a.leaves;
  insert into public.test_event (school_id, attempt_id, kind, data) values (a.school_id, a.id, 'leave', jsonb_build_object('count', a.leaves));
  select max_leaves into v_max from public.test_paper where id = a.test_id;
  if v_max is not null and a.leaves > v_max then
    update public.test_attempt set submitted_at = now(), auto_reason = 'leaves' where id = a.id;
    insert into public.test_event (school_id, attempt_id, kind) values (a.school_id, a.id, 'auto_submit');
    perform app.mark_attempt(a.id);
    return jsonb_build_object('leaves', a.leaves, 'submitted', true);
  end if;
  return jsonb_build_object('leaves', a.leaves, 'submitted', false, 'max', v_max);
end $$;
create or replace function public.review_attempt(p_attempt bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.test_attempt; t public.test_paper; v_base jsonb;
begin
  select * into a from public.test_attempt where id = p_attempt and school_id = public.current_school_id();
  if a.id is null then raise exception 'Unknown attempt'; end if;
  select * into t from public.test_paper where id = a.test_id;
  if not (app.owns_student(a.student_id) or (app.can_run_test(t.subject_id, t.section_ids) and not t.anonymous)) then raise exception 'Not allowed'; end if;
  if a.submitted_at is null then raise exception 'Not submitted yet'; end if;
  v_base := jsonb_build_object('score', a.score, 'to_mark', a.to_mark, 'total', a.total, 'pass_marks', t.pass_marks, 'leaves', a.leaves);
  -- answers only once no attempt is left to take (or the test has closed), so a later attempt never sees them
  if not app.can_run_test(t.subject_id, t.section_ids) and not (t.show_answers <> 'never' and (now() > t.closes_at or (t.show_answers = 'after_submit'
       and (select count(*) from public.test_attempt x where x.test_id = t.id and x.student_id = a.student_id) >= t.attempts
       and not exists (select 1 from public.test_attempt x where x.test_id = t.id and x.student_id = a.student_id and x.submitted_at is null)))) then
    return v_base || jsonb_build_object('answers_shown', false);
  end if;
  return v_base || jsonb_build_object('answers_shown', true, 'questions',
    (select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'options', q.options, 'answer', q.answer, 'marks', q.marks,
       'feedback', q.feedback, 'image_url', q.image_url, 'config', q.config, 'given', a.answers -> q.id::text, 'got', a.scores -> q.id::text) order by array_position(a.order_ids, q.id))
     from public.test_question q where q.test_id = t.id and q.id = any(a.order_ids)));
end $$;
create or replace function public.test_summary(p_test bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.test_paper; v jsonb;
begin
  select * into t from public.test_paper where id = p_test and school_id = public.current_school_id();
  if t.id is null or not app.can_run_test(t.subject_id, t.section_ids) then raise exception 'Unknown test'; end if;
  perform app.close_overdue(p_test);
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
        'common', case when q.kind in ('text', 'number') then
            (select jsonb_agg(jsonb_build_array(x.ans, x.n) order by x.n desc, x.ans) from (
               select case when q.kind = 'text' then app.norm_answer(a.answers ->> q.id::text) else a.answers ->> q.id::text end ans, count(*) n
               from sub a where a.answers ? q.id::text group by 1 order by 2 desc limit 10) x)
          end) order by q.seq) from public.test_question q where q.test_id = p_test), '[]'::jsonb))
  into v;
  return v;
end $$;

create or replace function public.submit_test(p_attempt bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.test_attempt;
begin
  select * into a from public.test_attempt where id = p_attempt and student_id = app.me_student() for update;
  if a.id is null then raise exception 'Unknown attempt'; end if;
  if a.submitted_at is null then
    update public.test_attempt set submitted_at = least(now(), deadline), auto_reason = case when now() > deadline then 'time' end where id = a.id;
    insert into public.test_event (school_id, attempt_id, kind) values (a.school_id, a.id, case when now() > a.deadline then 'auto_submit' else 'submit' end);
    perform app.mark_attempt(a.id);
  end if;
  select * into a from public.test_attempt where id = p_attempt;
  return jsonb_build_object('score', a.score, 'to_mark', a.to_mark);
end $$;

-- the student's page checks in (every half minute and on changes): the question on screen, whether the page is in
-- front, and where they are; leaving or entering the area and coming back to the page are noted
create or replace function public.test_ping(p_attempt bigint, p_pos int, p_visible boolean, p_lat float8 default null, p_lng float8 default null, p_acc float8 default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.test_attempt; t public.test_paper; v_in boolean; v_dist int; v_zone text;
begin
  select * into a from public.test_attempt where id = p_attempt and student_id = app.me_student() for update;
  if a.id is null then raise exception 'Unknown attempt'; end if;
  if a.submitted_at is not null or now() > a.deadline + interval '1 minute' then return jsonb_build_object('submitted', a.submitted_at is not null); end if;
  select * into t from public.test_paper where id = a.test_id;
  if t.location_mode <> 'off' and p_lat between -90 and 90 and p_lng between -180 and 180 then
    select w.inside, w.dist, w.zone into v_in, v_dist, v_zone from app.geo_where(t.school_id, t.zone_ids, p_lat, p_lng, p_acc) w;
    if v_in is not null and a.last_inside is distinct from v_in and a.last_inside is not null then
      insert into public.test_event (school_id, attempt_id, kind, data) values (a.school_id, a.id, case when v_in then 'inside' else 'outside' end,
        jsonb_strip_nulls(jsonb_build_object('lat', p_lat, 'lng', p_lng, 'acc', p_acc, 'dist', v_dist, 'zone', v_zone)));
    end if;
    update public.test_attempt set last_lat = p_lat, last_lng = p_lng, last_acc = p_acc, last_inside = v_in, last_dist = v_dist,
      outside_count = outside_count + case when a.last_inside and v_in = false then 1 else 0 end where id = a.id;
  elsif t.location_mode <> 'off' and p_lat is null and a.last_lat is not null and a.visible and coalesce(p_visible, true) then
    null;  -- no reading this time (the device may not have one yet)
  end if;
  if coalesce(p_visible, true) and not a.visible then insert into public.test_event (school_id, attempt_id, kind) values (a.school_id, a.id, 'return'); end if;
  update public.test_attempt set last_seen = now(), visible = coalesce(p_visible, true),
    cur_pos = case when p_pos between 1 and cardinality(order_ids) then p_pos else cur_pos end where id = a.id;
  return jsonb_build_object('submitted', false, 'inside', v_in, 'dist', v_dist);
end $$;
revoke all on function public.test_ping(bigint, int, boolean, float8, float8, float8) from public, anon;
grant execute on function public.test_ping(bigint, int, boolean, float8, float8, float8) to authenticated;

-- the test's invigilators (by the test's teacher, the examinations department or the office)
create or replace function public.set_test_invigilators(p_test bigint, p_staff bigint[]) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.test_paper;
begin
  select * into t from public.test_paper where id = p_test and school_id = public.current_school_id();
  if t.id is null or not (app.can_run_test(t.subject_id, t.section_ids) or coalesce(app.is_exams(), false) or coalesce(app.is_admin_scope(), false)) then raise exception 'Unknown test'; end if;
  if exists (select 1 from unnest(coalesce(p_staff, '{}')) s where not exists (select 1 from public.staff x where x.id = s and x.school_id = t.school_id)) then raise exception 'Unknown staff member'; end if;
  if cardinality(coalesce(p_staff, '{}')) > 50 then raise exception 'Up to 50 invigilators'; end if;
  delete from public.test_invigilator where test_id = t.id and not (staff_id = any(coalesce(p_staff, '{}')));
  insert into public.test_invigilator (test_id, staff_id, school_id) select t.id, s, t.school_id from unnest(coalesce(p_staff, '{}')) s on conflict do nothing;
  perform public.notify_safe(t.school_id, 'announcement', 'invigilate:' || t.id || ':' || s, null, s, null,
    jsonb_build_object('test', t.title, 'opens', to_char(t.opens_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI')),
    'Invigilate an online test', '{test} opens {opens}. Open Tests to watch it live.', '/dashboard/tests?monitor=' || t.id)
  from unnest(coalesce(p_staff, '{}')) s;
end $$;
revoke all on function public.set_test_invigilators(bigint, bigint[]) from public, anon;
grant execute on function public.set_test_invigilators(bigint, bigint[]) to authenticated;

-- every student of the test and their latest attempt: live for the watchers, a summary for the examinations department
create or replace function public.test_monitor(p_test bigint)
returns table (student_id bigint, student_name text, roll_no int, section text, attempt_id bigint, attempt_no int, status text, auto_reason text, started_at timestamptz, submitted_at timestamptz,
               deadline timestamptz, seconds_used int, viewing int, answered int, questions int, last_seen timestamptz, online boolean, on_page boolean, leaves int, outside_count int,
               start_inside boolean, start_dist int, inside boolean, dist int, accuracy int, lat float8, lng float8, ip text, device text, score numeric, total numeric, attempts int)
language plpgsql security definer set search_path = '' as $$
declare t public.test_paper;
begin
  select * into t from public.test_paper where id = p_test and school_id = public.current_school_id();
  if t.id is null or not app.can_audit_test(p_test) then raise exception 'Unknown test'; end if;
  perform app.close_overdue(p_test);
  return query
  with studs as (
    select e.student_id sid, e.roll_no, c.name || '-' || s.name lbl from public.student_enrollment e join public.section s on s.id = e.section_id join public.class c on c.id = s.class_id
    where e.section_id = any(t.section_ids) and e.academic_year_id = t.academic_year_id and e.status = 'active'
      and (not public.subject_is_elective(t.subject_id) or exists (
        select 1 from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id join public.subject sb on sb.id = t.subject_id and sb.course_id = pc.course_id
        join public.semester sm on sm.id = r.semester_id and sm.is_current where r.student_id = e.student_id and r.status <> 'dropped'))),
  last as (select distinct on (a.student_id) a.* from public.test_attempt a where a.test_id = p_test order by a.student_id, a.attempt_no desc)
  select st.id, st.full_name, x.roll_no::int, x.lbl, l.id, l.attempt_no,
    case when l.id is null then 'not_started' when l.submitted_at is null then 'in_progress' else 'submitted' end, l.auto_reason, l.started_at, l.submitted_at, l.deadline,
    case when l.id is not null then extract(epoch from coalesce(l.submitted_at, least(now(), l.deadline)) - l.started_at)::int end,
    l.cur_pos, (select count(*)::int from jsonb_object_keys(coalesce(l.answers, '{}'::jsonb))), cardinality(l.order_ids), l.last_seen,
    l.submitted_at is null and l.last_seen > now() - interval '75 seconds', l.submitted_at is null and l.visible and l.last_seen > now() - interval '75 seconds',
    l.leaves, l.outside_count, l.start_inside, l.start_dist, l.last_inside, l.last_dist, round(l.last_acc)::int, l.last_lat, l.last_lng, l.ip, l.device,
    case when t.kind = 'survey' then null else l.score end, case when t.kind = 'survey' then null else l.total end,
    (select count(*)::int from public.test_attempt a2 where a2.test_id = p_test and a2.student_id = st.id)
  from studs x join public.student st on st.id = x.sid left join last l on l.student_id = x.sid
  order by x.lbl, x.roll_no nulls last, st.full_name;
end $$;
revoke all on function public.test_monitor(bigint) from public, anon;
grant execute on function public.test_monitor(bigint) to authenticated;

-- one attempt's timeline
create or replace function public.test_events(p_attempt bigint)
returns table (at timestamptz, kind text, data jsonb)
language plpgsql security definer set search_path = '' as $$
declare a public.test_attempt;
begin
  select * into a from public.test_attempt where id = p_attempt and school_id = public.current_school_id();
  if a.id is null or not app.can_audit_test(a.test_id) then raise exception 'Unknown attempt'; end if;
  return query select e.at, e.kind, e.data from public.test_event e where e.attempt_id = p_attempt order by e.at, e.id limit 500;
end $$;
revoke all on function public.test_events(bigint) from public, anon;
grant execute on function public.test_events(bigint) to authenticated;

-- the tests a member of staff sees: set by them (or for their subject), invigilated by them, or all (examinations)
drop function if exists public.my_set_tests();
create function public.my_set_tests()
returns table (id bigint, title text, subject text, sections text, opens_at timestamptz, closes_at timestamptz, published boolean, attempts int, to_mark int, my_role text, location_mode text, kind text, anonymous boolean)
language sql stable security definer set search_path = '' as $$
  select t.id, t.title, sb.name,
    (select string_agg(c.name || '-' || s.name, ', ' order by c.level, s.name) from public.section s join public.class c on c.id = s.class_id where s.id = any(t.section_ids)),
    t.opens_at, t.closes_at, t.published,
    (select count(*)::int from public.test_attempt a where a.test_id = t.id and a.submitted_at is not null),
    (select coalesce(sum(a.to_mark), 0)::int from public.test_attempt a where a.test_id = t.id),
    case when app.can_run_test(t.subject_id, t.section_ids) then 'setter'
         when exists (select 1 from public.teacher_allotment a where a.staff_id = app.my_staff_id() and a.subject_id = t.subject_id and a.section_id = any(t.section_ids) and a.academic_year_id = t.academic_year_id) then 'teacher'
         when exists (select 1 from public.test_invigilator v where v.test_id = t.id and v.staff_id = app.my_staff_id()) then 'invigilator'
         else 'exams' end,
    t.location_mode, t.kind, t.anonymous
  from public.test_paper t join public.subject sb on sb.id = t.subject_id
  where t.school_id = public.current_school_id() and t.academic_year_id = app.current_year_id()
    and (app.can_watch_test(t.id) or coalesce(app.is_exams(), false))
  order by t.opens_at desc;
$$;
revoke all on function public.my_set_tests() from public, anon;
grant execute on function public.my_set_tests() to authenticated;

-- exam areas: the office or the examinations department keeps them; staff see them
create or replace function public.save_geo_zone(p_id bigint, p_name text, p_lat float8, p_lng float8, p_radius int) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not (coalesce(app.is_admin_scope(), false) or coalesce(app.is_exams(), false)) then raise exception 'Exam areas are kept by the office or the examinations department'; end if;
  if nullif(btrim(p_name), '') is null then raise exception 'Name the area'; end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then raise exception 'Give the centre of the area'; end if;
  if p_radius is null or p_radius not between 30 and 20000 then raise exception 'The radius is 30 m to 20 km'; end if;
  if p_id is null then
    insert into public.geo_zone (school_id, name, lat, lng, radius_m) values (public.current_school_id(), left(btrim(p_name), 80), p_lat, p_lng, p_radius) returning id into v_id;
  else
    update public.geo_zone set name = left(btrim(p_name), 80), lat = p_lat, lng = p_lng, radius_m = p_radius where id = p_id and school_id = public.current_school_id() and active returning id into v_id;
    if v_id is null then raise exception 'Unknown area'; end if;
  end if;
  return v_id;
end $$;
create or replace function public.remove_geo_zone(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (coalesce(app.is_admin_scope(), false) or coalesce(app.is_exams(), false)) then raise exception 'Exam areas are kept by the office or the examinations department'; end if;
  update public.geo_zone set active = false where id = p_id and school_id = public.current_school_id();
  if not found then raise exception 'Unknown area'; end if;
end $$;
create or replace function public.list_geo_zones()
returns table (id bigint, name text, lat float8, lng float8, radius_m int)
language sql stable security definer set search_path = '' as $$
  select z.id, z.name, z.lat, z.lng, z.radius_m from public.geo_zone z where z.school_id = public.current_school_id() and z.active and app.my_staff_id() is not null order by z.name;
$$;
revoke all on function public.save_geo_zone(bigint, text, float8, float8, int), public.remove_geo_zone(bigint), public.list_geo_zones() from public, anon;
grant execute on function public.save_geo_zone(bigint, text, float8, float8, int), public.remove_geo_zone(bigint), public.list_geo_zones() to authenticated;

create or replace function public.test_results(p_test bigint)
returns table (attempt_id bigint, student_id bigint, student_name text, section text, attempt_no int, submitted_at timestamptz, score numeric, to_mark int, total numeric, leaves int, pass_marks numeric)
language plpgsql security definer set search_path = '' as $$
declare t public.test_paper;
begin
  select * into t from public.test_paper where id = p_test and school_id = public.current_school_id();
  if t.id is null or not app.can_run_test(t.subject_id, t.section_ids) then raise exception 'Unknown test'; end if;
  perform app.close_overdue(p_test);
  return query
  select a.id, case when t.anonymous then null else a.student_id end, case when t.anonymous then 'Response ' || row_number() over (order by a.submitted_at nulls last, a.id) else st.full_name end, case when t.anonymous then null else c.name || '-' || s.name end, a.attempt_no, a.submitted_at, a.score, a.to_mark,
    coalesce(a.total, (select sum(q.marks) from public.test_question q where q.test_id = p_test)), a.leaves, t.pass_marks
  from public.test_attempt a join public.student st on st.id = a.student_id
  left join public.student_enrollment e on e.student_id = a.student_id and e.academic_year_id = t.academic_year_id and e.status = 'active'
  left join public.section s on s.id = e.section_id left join public.class c on c.id = s.class_id
  where a.test_id = p_test order by case when t.anonymous then null else st.full_name end, a.submitted_at, a.attempt_no;
end $$;

drop function if exists public.my_tests();
create function public.my_tests()
returns table (id bigint, title text, subject text, opens_at timestamptz, closes_at timestamptz, minutes int, attempts int, used int, open_attempt bigint, best numeric, total numeric,
               to_mark int, can_review boolean, has_code boolean, pass_marks numeric, questions int, kind text, location_mode text)
language plpgsql security definer set search_path = '' as $$
declare v_stu bigint := app.me_student(); r record;
begin
  if v_stu is null then return; end if;
  for r in select t.id from public.test_paper t where t.school_id = public.current_school_id() and t.published and app.test_is_for(t.id, v_stu) loop
    perform app.close_overdue(r.id);
  end loop;
  return query
  select t.id, t.title, sb.name, t.opens_at, t.closes_at, t.minutes, t.attempts,
    (select count(*)::int from public.test_attempt a where a.test_id = t.id and a.student_id = v_stu),
    (select a.id from public.test_attempt a where a.test_id = t.id and a.student_id = v_stu and a.submitted_at is null limit 1),
    (select max(a.score) from public.test_attempt a where a.test_id = t.id and a.student_id = v_stu and a.submitted_at is not null),
    coalesce((select a.total from public.test_attempt a where a.test_id = t.id and a.student_id = v_stu and a.submitted_at is not null order by a.score desc nulls last limit 1),
             (select sum(q.marks) from public.test_question q where q.test_id = t.id)),
    (select coalesce(max(a.to_mark), 0) from public.test_attempt a where a.test_id = t.id and a.student_id = v_stu and a.submitted_at is not null),
    (t.show_answers <> 'never' and (now() > t.closes_at or (t.show_answers = 'after_submit' and (select count(*) from public.test_attempt x where x.test_id = t.id and x.student_id = v_stu) >= t.attempts))),
    t.access_code is not null, t.pass_marks,
    coalesce(t.pick_count, (select count(*)::int from public.test_question q where q.test_id = t.id)), t.kind, t.location_mode
  from public.test_paper t join public.subject sb on sb.id = t.subject_id
  where t.school_id = public.current_school_id() and t.published and app.test_is_for(t.id, v_stu)
  order by t.closes_at desc;
end $$;
revoke all on function public.my_tests() from public, anon;
grant execute on function public.my_tests() to authenticated;

commit;
notify pgrst, 'reload schema';

-- After review of 0206: with no going back the server hands out one question at a time (up to the student's place) and
-- takes answers only for that place, so the rest of the paper cannot be read or answered out of turn; a number question
-- needs a number as its answer; pictures must be this institution's own uploads; a wrong access code is counted and,
-- after 10 tries, refused for 15 minutes.
begin;

create table if not exists public.test_code_try (
  test_id    bigint not null references public.test_paper(id) on delete cascade,
  student_id bigint not null references public.student(id) on delete cascade,
  school_id  bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  tries      int not null default 0,
  last_at    timestamptz not null default now(),
  primary key (test_id, student_id)
);
create index if not exists idx_fk_test_code_try_student on public.test_code_try (student_id);
alter table public.test_code_try enable row level security;
revoke all on public.test_code_try from anon, authenticated;
grant all on public.test_code_try to service_role;

-- this institution's own picture for a test question
create or replace function app.test_image_ok(p_school bigint, p_url text) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_url is null or (starts_with(p_url, 'https://cdn.campustwin.org/' || public.tenant_prefix(p_school) || '/tests/')
    and substr(p_url, length('https://cdn.campustwin.org/' || public.tenant_prefix(p_school) || '/tests/') + 1) ~ '^[0-9a-f-]{36}\.(png|jpg|webp|gif)$');
$$;
revoke all on function app.test_image_ok(bigint, text) from public, anon, authenticated;

drop function if exists public.start_test(bigint);
create or replace function public.start_test(p_test bigint, p_code text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_stu bigint := app.me_student(); t public.test_paper; a public.test_attempt; v_no int; v_ids bigint[]; v_orders jsonb; v_try public.test_code_try;
begin
  if v_stu is null then raise exception 'Only the student can take the test'; end if;
  select * into t from public.test_paper where id = p_test and school_id = public.current_school_id();
  if t.id is null or not app.test_is_for(p_test, v_stu) then raise exception 'This test is not for you'; end if;
  perform app.close_overdue(p_test);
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
  end if;
  return jsonb_build_object('attempt', a.id, 'deadline', a.deadline, 'now', now(), 'title', t.title, 'instructions', t.instructions, 'answers', a.answers,
    'one_per_page', t.one_per_page or t.no_back, 'count', cardinality(a.order_ids), 'no_back', t.no_back, 'max_leaves', t.max_leaves, 'leaves', a.leaves, 'pos', a.pos, 'done_message', t.done_message, 'total', a.total,
    'questions', (select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'options', q.options, 'order', a.option_orders -> q.id::text,
                    'marks', q.marks, 'negative', q.negative, 'hint', q.hint, 'required', q.required, 'section_title', q.section_title, 'section_note', q.section_note,
                    'image_url', q.image_url) order by array_position(a.order_ids, q.id))
                  from public.test_question q where q.test_id = p_test and q.id = any(a.order_ids)
                    and (not t.no_back or array_position(a.order_ids, q.id) <= a.pos)));
end $$;
revoke all on function public.start_test(bigint, text) from public, anon;
grant execute on function public.start_test(bigint, text) to authenticated;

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
  if not app.answer_ok(q.kind, q.options, p_value) then raise exception 'That answer does not fit the question'; end if;
  if jsonb_typeof(p_value) = 'array' and jsonb_array_length(p_value) = 0 then p_value := null; end if;
  update public.test_attempt set answers = case when p_value is null or p_value = 'null'::jsonb then answers - p_question::text else answers || jsonb_build_object(p_question::text, p_value) end where id = a.id;
end $$;

create or replace function public.test_advance(p_attempt bigint, p_pos int) returns int
language plpgsql security definer set search_path = '' as $$
declare a public.test_attempt; v_noback boolean;
begin
  select * into a from public.test_attempt where id = p_attempt and student_id = app.me_student() for update;
  if a.id is null or a.submitted_at is not null then raise exception 'Unknown attempt'; end if;
  if now() > a.deadline then raise exception 'Time is up'; end if;
  select no_back into v_noback from public.test_paper where id = a.test_id;
  -- with no going back: one question further at a time
  update public.test_attempt set pos = least(greatest(pos, case when v_noback then least(coalesce(p_pos, 1), pos + 1) else coalesce(p_pos, 1) end), cardinality(order_ids))
  where id = a.id returning pos into a.pos;
  return a.pos;
end $$;

create or replace function public.save_test(p_id bigint, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_id bigint := p_id; v_sub bigint := (p ->> 'subject_id')::bigint;
  v_secs bigint[] := array(select jsonb_array_elements_text(coalesce(p -> 'section_ids', '[]'::jsonb))::bigint); q jsonb; i int := 0; v_kind text;
  v_code text := nullif(btrim(coalesce(p ->> 'access_code', '')), ''); v_pick int := nullif(p ->> 'pick_count', '')::int; v_n int;
begin
  if not exists (select 1 from public.subject where id = v_sub and school_id = v_school) then raise exception 'Choose the subject'; end if;
  if not app.can_run_test(v_sub, v_secs) then raise exception 'Only the subject''s teacher (of every section chosen) can set this test'; end if;
  if v_id is not null and not exists (select 1 from public.test_paper t where t.id = v_id and t.school_id = v_school and app.can_run_test(t.subject_id, t.section_ids)) then raise exception 'Unknown test'; end if;
  if jsonb_array_length(coalesce(p -> 'questions', '[]'::jsonb)) = 0 then raise exception 'Add at least one question'; end if;
  if v_code is not null and char_length(v_code) not between 3 and 40 then raise exception 'The access code is 3 to 40 characters'; end if;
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
    pass_marks = nullif(p ->> 'pass_marks', '')::numeric, pick_count = v_pick, done_message = left(nullif(btrim(coalesce(p ->> 'done_message', '')), ''), 1000)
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
    if v_kind is null or v_kind not in ('single', 'multi', 'dropdown', 'truefalse', 'number', 'text', 'short') then raise exception 'Question %: unknown kind', i; end if;
    if nullif(trim(q ->> 'prompt'), '') is null then raise exception 'Question %: write the question', i; end if;
    if v_kind in ('single', 'multi', 'dropdown') and (jsonb_typeof(q -> 'options') is distinct from 'array' or jsonb_array_length(q -> 'options') < 2 or jsonb_array_length(q -> 'options') > 50) then
      raise exception 'Question %: give 2 to 50 choices', i;
    end if;
    if v_kind = 'text' then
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
    insert into public.test_question (school_id, test_id, seq, kind, prompt, options, answer, marks, negative, hint, feedback, required, section_title, section_note, image_url)
    values (v_school, v_id, i, v_kind, left(trim(q ->> 'prompt'), 4000), case when v_kind in ('single', 'multi', 'dropdown') then q -> 'options' else '[]'::jsonb end,
            case when v_kind = 'short' then null else q -> 'answer' end, coalesce((q ->> 'marks')::numeric, 1), coalesce((q ->> 'negative')::numeric, 0),
            left(nullif(btrim(coalesce(q ->> 'hint', '')), ''), 1000), left(nullif(btrim(coalesce(q ->> 'feedback', '')), ''), 2000), coalesce((q ->> 'required')::boolean, false),
            left(nullif(btrim(coalesce(q ->> 'section_title', '')), ''), 200), left(nullif(btrim(coalesce(q ->> 'section_note', '')), ''), 1000), nullif(q ->> 'image_url', ''));
  end loop;
  if v_pick is not null and v_pick > i then raise exception 'The test has only % questions to pick from', i; end if;
  return v_id;
end $$;

commit;
notify pgrst, 'reload schema';

-- Online tests become forms (like Google Forms) with exam extras: dropdown and auto-checked short answers, a help line,
-- feedback after the answer, required questions, sections, a picture per question; shuffled choices; a question pool
-- (each student gets N at random); an access code; one question at a time with no going back; a count of times the
-- student left the test page (optionally submitting after too many); a pass mark; a custom message on submit; a summary
-- of responses per question; copying a test. Marking, totals and review now go by the questions each attempt was given.
begin;

alter table public.test_paper
  add column if not exists shuffle_options boolean not null default false,
  add column if not exists one_per_page boolean not null default false,
  add column if not exists no_back boolean not null default false,
  add column if not exists access_code text check (access_code is null or char_length(access_code) between 3 and 40),
  add column if not exists max_leaves int check (max_leaves is null or max_leaves between 1 and 50),
  add column if not exists pass_marks numeric(8,2) check (pass_marks is null or pass_marks >= 0),
  add column if not exists pick_count int check (pick_count is null or pick_count between 1 and 500),
  add column if not exists done_message text check (done_message is null or char_length(done_message) <= 1000);

alter table public.test_question
  add column if not exists hint text check (hint is null or char_length(hint) <= 1000),
  add column if not exists feedback text check (feedback is null or char_length(feedback) <= 2000),
  add column if not exists required boolean not null default false,
  add column if not exists section_title text check (section_title is null or char_length(section_title) <= 200),
  add column if not exists section_note text check (section_note is null or char_length(section_note) <= 1000),
  add column if not exists image_url text check (image_url is null or (image_url ~ '^https://' and char_length(image_url) <= 500));
alter table public.test_question drop constraint if exists test_question_kind_check;
alter table public.test_question add constraint test_question_kind_check check (kind in ('single', 'multi', 'dropdown', 'truefalse', 'number', 'text', 'short'));

alter table public.test_attempt
  add column if not exists leaves int not null default 0,
  add column if not exists pos int not null default 1,
  add column if not exists option_orders jsonb not null default '{}'::jsonb,
  add column if not exists total numeric(8,2);
-- attempts made before: their total is every question's marks
update public.test_attempt a set total = (select sum(q.marks) from public.test_question q where q.test_id = a.test_id) where a.total is null;

-- an answer that fits the question's kind
create or replace function app.answer_ok(p_kind text, p_options jsonb, v jsonb) returns boolean
language sql immutable as $$
  select case
    when v is null or v = 'null'::jsonb then true
    when p_kind in ('single', 'dropdown') then jsonb_typeof(v) = 'number' and (v #>> '{}')::numeric = trunc((v #>> '{}')::numeric) and (v #>> '{}')::int between 0 and jsonb_array_length(p_options) - 1
    when p_kind = 'multi' then jsonb_typeof(v) = 'array' and jsonb_array_length(v) <= jsonb_array_length(p_options)
      and not exists (select 1 from jsonb_array_elements(v) x where jsonb_typeof(x) <> 'number' or (x #>> '{}')::numeric <> trunc((x #>> '{}')::numeric) or (x #>> '{}')::int not between 0 and jsonb_array_length(p_options) - 1)
    when p_kind = 'truefalse' then jsonb_typeof(v) = 'boolean'
    when p_kind = 'number' then jsonb_typeof(v) = 'number'
    when p_kind = 'text' then jsonb_typeof(v) = 'string' and char_length(v #>> '{}') <= 300
    when p_kind = 'short' then jsonb_typeof(v) = 'string'
    else false end;
$$;

-- a typed answer compared loosely: case, outer spaces and repeated spaces do not matter
create or replace function app.norm_answer(p text) returns text language sql immutable as $$
  select regexp_replace(lower(btrim(coalesce(p, ''))), '\s+', ' ', 'g');
$$;

-- marking an attempt: only the questions it was given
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
    elsif q.kind = 'text' then
      got := case when exists (select 1 from jsonb_array_elements_text(q.answer) x where app.norm_answer(x) = app.norm_answer(v #>> '{}')) then q.marks else -q.negative end;
    end if;
    if got is not null then sc := sc || jsonb_build_object(q.id::text, got); v_total := v_total + got; end if;
  end loop;
  update public.test_attempt set scores = sc, score = greatest(v_total, 0), to_mark = pending,
    total = (select sum(x.marks) from public.test_question x where x.test_id = a.test_id and x.id = any(a.order_ids)) where id = a.id;
end $$;
revoke all on function app.mark_attempt(bigint) from public, anon, authenticated;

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
        or (v_kind = 'multi' and jsonb_array_length(q -> 'answer') = 0)) then raise exception 'Question %: mark the correct answer', i; end if;
    if nullif(q ->> 'image_url', '') is not null and (q ->> 'image_url') !~ '^https://' then raise exception 'Question %: the picture did not upload', i; end if;
    insert into public.test_question (school_id, test_id, seq, kind, prompt, options, answer, marks, negative, hint, feedback, required, section_title, section_note, image_url)
    values (v_school, v_id, i, v_kind, left(trim(q ->> 'prompt'), 4000), case when v_kind in ('single', 'multi', 'dropdown') then q -> 'options' else '[]'::jsonb end,
            case when v_kind = 'short' then null else q -> 'answer' end, coalesce((q ->> 'marks')::numeric, 1), coalesce((q ->> 'negative')::numeric, 0),
            left(nullif(btrim(coalesce(q ->> 'hint', '')), ''), 1000), left(nullif(btrim(coalesce(q ->> 'feedback', '')), ''), 2000), coalesce((q ->> 'required')::boolean, false),
            left(nullif(btrim(coalesce(q ->> 'section_title', '')), ''), 200), left(nullif(btrim(coalesce(q ->> 'section_note', '')), ''), 1000), nullif(q ->> 'image_url', ''));
  end loop;
  if v_pick is not null and v_pick > i then raise exception 'The test has only % questions to pick from', i; end if;
  return v_id;
end $$;

-- the teacher's view of a test (with answers), for editing
create or replace function public.test_for_teacher(p_id bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(t) || jsonb_build_object('locked', exists (select 1 from public.test_attempt a where a.test_id = t.id),
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'options', q.options, 'answer', q.answer, 'marks', q.marks, 'negative', q.negative,
       'hint', q.hint, 'feedback', q.feedback, 'required', q.required, 'section_title', q.section_title, 'section_note', q.section_note, 'image_url', q.image_url) order by q.seq)
       from public.test_question q where q.test_id = t.id), '[]'::jsonb))
  from public.test_paper t where t.id = p_id and t.school_id = public.current_school_id() and app.can_run_test(t.subject_id, t.section_ids);
$$;

-- starting (or continuing) a test: the access code, the questions picked and their order, the choices' order
drop function if exists public.start_test(bigint);
create function public.start_test(p_test bigint, p_code text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_stu bigint := app.me_student(); t public.test_paper; a public.test_attempt; v_no int; v_ids bigint[]; v_orders jsonb;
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
    if t.access_code is not null and app.norm_answer(p_code) <> app.norm_answer(t.access_code) then raise exception 'Enter the access code your teacher gave you'; end if;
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
    'one_per_page', t.one_per_page, 'no_back', t.no_back, 'max_leaves', t.max_leaves, 'leaves', a.leaves, 'pos', a.pos, 'done_message', t.done_message, 'total', a.total,
    'questions', (select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'options', q.options, 'order', a.option_orders -> q.id::text,
                    'marks', q.marks, 'negative', q.negative, 'hint', q.hint, 'required', q.required, 'section_title', q.section_title, 'section_note', q.section_note,
                    'image_url', q.image_url) order by array_position(a.order_ids, q.id))
                  from public.test_question q where q.test_id = p_test and q.id = any(a.order_ids)));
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
  if v_noback and array_position(a.order_ids, p_question) < a.pos then raise exception 'This test does not let you go back to earlier questions'; end if;
  if octet_length(coalesce(p_value, 'null'::jsonb)::text) > 6000 then raise exception 'The answer is too long'; end if;
  select * into q from public.test_question where id = p_question;
  if not app.answer_ok(q.kind, q.options, p_value) then raise exception 'That answer does not fit the question'; end if;
  if jsonb_typeof(p_value) = 'array' and jsonb_array_length(p_value) = 0 then p_value := null; end if;
  update public.test_attempt set answers = case when p_value is null or p_value = 'null'::jsonb then answers - p_question::text else answers || jsonb_build_object(p_question::text, p_value) end where id = a.id;
end $$;

-- one question at a time: moving on (with no going back, earlier questions then stay as they are)
create or replace function public.test_advance(p_attempt bigint, p_pos int) returns int
language plpgsql security definer set search_path = '' as $$
declare a public.test_attempt;
begin
  select * into a from public.test_attempt where id = p_attempt and student_id = app.me_student() for update;
  if a.id is null or a.submitted_at is not null then raise exception 'Unknown attempt'; end if;
  update public.test_attempt set pos = least(greatest(pos, coalesce(p_pos, 1)), cardinality(order_ids)) where id = a.id returning pos into a.pos;
  return a.pos;
end $$;
revoke all on function public.test_advance(bigint, int) from public, anon;
grant execute on function public.test_advance(bigint, int) to authenticated;

-- the student left the test page (another tab or app); past the teacher's limit the attempt is submitted
create or replace function public.report_test_leave(p_attempt bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.test_attempt; v_max int;
begin
  select * into a from public.test_attempt where id = p_attempt and student_id = app.me_student() for update;
  if a.id is null then raise exception 'Unknown attempt'; end if;
  if a.submitted_at is not null or now() > a.deadline then return jsonb_build_object('leaves', a.leaves, 'submitted', a.submitted_at is not null); end if;
  update public.test_attempt set leaves = leaves + 1 where id = a.id returning leaves into a.leaves;
  select max_leaves into v_max from public.test_paper where id = a.test_id;
  if v_max is not null and a.leaves > v_max then
    update public.test_attempt set submitted_at = now() where id = a.id;
    perform app.mark_attempt(a.id);
    return jsonb_build_object('leaves', a.leaves, 'submitted', true);
  end if;
  return jsonb_build_object('leaves', a.leaves, 'submitted', false, 'max', v_max);
end $$;
revoke all on function public.report_test_leave(bigint) from public, anon;
grant execute on function public.report_test_leave(bigint) to authenticated;

create or replace function public.review_attempt(p_attempt bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.test_attempt; t public.test_paper; v_base jsonb;
begin
  select * into a from public.test_attempt where id = p_attempt and school_id = public.current_school_id();
  if a.id is null then raise exception 'Unknown attempt'; end if;
  select * into t from public.test_paper where id = a.test_id;
  if not (app.owns_student(a.student_id) or app.can_run_test(t.subject_id, t.section_ids)) then raise exception 'Not allowed'; end if;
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
       'feedback', q.feedback, 'image_url', q.image_url, 'given', a.answers -> q.id::text, 'got', a.scores -> q.id::text) order by array_position(a.order_ids, q.id))
     from public.test_question q where q.test_id = t.id and q.id = any(a.order_ids)));
end $$;

drop function if exists public.my_tests();
create function public.my_tests()
returns table (id bigint, title text, subject text, opens_at timestamptz, closes_at timestamptz, minutes int, attempts int, used int, open_attempt bigint, best numeric, total numeric,
               to_mark int, can_review boolean, has_code boolean, pass_marks numeric, questions int)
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
    coalesce(t.pick_count, (select count(*)::int from public.test_question q where q.test_id = t.id))
  from public.test_paper t join public.subject sb on sb.id = t.subject_id
  where t.school_id = public.current_school_id() and t.published and app.test_is_for(t.id, v_stu)
  order by t.closes_at desc;
end $$;
revoke all on function public.my_tests() from public, anon;
grant execute on function public.my_tests() to authenticated;

drop function if exists public.test_results(bigint);
create function public.test_results(p_test bigint)
returns table (attempt_id bigint, student_id bigint, student_name text, section text, attempt_no int, submitted_at timestamptz, score numeric, to_mark int, total numeric, leaves int, pass_marks numeric)
language plpgsql security definer set search_path = '' as $$
declare t public.test_paper;
begin
  select * into t from public.test_paper where id = p_test and school_id = public.current_school_id();
  if t.id is null or not app.can_run_test(t.subject_id, t.section_ids) then raise exception 'Unknown test'; end if;
  perform app.close_overdue(p_test);
  return query
  select a.id, a.student_id, st.full_name, c.name || '-' || s.name, a.attempt_no, a.submitted_at, a.score, a.to_mark,
    coalesce(a.total, (select sum(q.marks) from public.test_question q where q.test_id = p_test)), a.leaves, t.pass_marks
  from public.test_attempt a join public.student st on st.id = a.student_id
  left join public.student_enrollment e on e.student_id = a.student_id and e.academic_year_id = t.academic_year_id and e.status = 'active'
  left join public.section s on s.id = e.section_id left join public.class c on c.id = s.class_id
  where a.test_id = p_test order by st.full_name, a.attempt_no;
end $$;
revoke all on function public.test_results(bigint) from public, anon;
grant execute on function public.test_results(bigint) to authenticated;

-- the summary of responses (like a form's summary): per question, how many answered, got it right, chose each choice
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
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'options', q.options, 'answer', q.answer, 'marks', q.marks,
        'seen', (select count(*) from sub a where q.id = any(a.order_ids)),
        'answered', (select count(*) from sub a where a.answers ? q.id::text),
        'full', (select count(*) from sub a where (a.scores ->> q.id::text)::numeric >= q.marks),
        'average', (select round(avg((a.scores ->> q.id::text)::numeric), 2) from sub a where a.scores ? q.id::text),
        'choices', case when q.kind in ('single', 'dropdown', 'multi') then
            (select jsonb_agg((select count(*) from sub a where case when q.kind = 'multi' then coalesce(a.answers -> q.id::text, '[]'::jsonb) @> to_jsonb(g.i) else a.answers -> q.id::text = to_jsonb(g.i) end) order by g.i)
             from generate_series(0, jsonb_array_length(q.options) - 1) g(i))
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
revoke all on function public.test_summary(bigint) from public, anon;
grant execute on function public.test_summary(bigint) to authenticated;

-- a copy of a test (its settings and questions), unpublished, for another class or next year
create or replace function public.copy_test(p_id bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare t public.test_paper; v_id bigint;
begin
  select * into t from public.test_paper where id = p_id and school_id = public.current_school_id();
  if t.id is null or not app.can_run_test(t.subject_id, t.section_ids) then raise exception 'Unknown test'; end if;
  insert into public.test_paper (school_id, academic_year_id, subject_id, section_ids, title, instructions, opens_at, closes_at, minutes, attempts, shuffle, show_answers, created_by,
                                 shuffle_options, one_per_page, no_back, access_code, max_leaves, pass_marks, pick_count, done_message)
  values (t.school_id, app.current_year_id(), t.subject_id, t.section_ids, left('Copy of ' || t.title, 160), t.instructions, greatest(t.opens_at, now()), greatest(t.closes_at, now() + interval '7 days'),
          t.minutes, t.attempts, t.shuffle, t.show_answers, app.my_staff_id(), t.shuffle_options, t.one_per_page, t.no_back, t.access_code, t.max_leaves, t.pass_marks, t.pick_count, t.done_message)
  returning id into v_id;
  insert into public.test_question (school_id, test_id, seq, kind, prompt, options, answer, marks, negative, hint, feedback, required, section_title, section_note, image_url)
  select school_id, v_id, seq, kind, prompt, options, answer, marks, negative, hint, feedback, required, section_title, section_note, image_url from public.test_question where test_id = p_id;
  return v_id;
end $$;
revoke all on function public.copy_test(bigint) from public, anon;
grant execute on function public.copy_test(bigint) to authenticated;

commit;
notify pgrst, 'reload schema';

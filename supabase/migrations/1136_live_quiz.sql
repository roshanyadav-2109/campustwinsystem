-- 1136: a live quiz in class (Digii comparison, row 26). The teacher picks questions from the subject's question bank, shows one at
-- a time, the class answers on their phones, and everyone sees how the class answered. Practice only: no marks go anywhere.
-- Schools, colleges and universities. A change is announced as the live signal "exam:lq-<id>" (0835), which carries no content.

create table if not exists acad.live_quiz (
  id bigint generated always as identity primary key,
  school_id bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  academic_year_id bigint not null references public.academic_year(id) on delete cascade,
  subject_id bigint not null references public.subject(id) on delete cascade,
  section_ids bigint[] not null check (cardinality(section_ids) between 1 and 20),
  title text not null check (char_length(title) between 1 and 160),
  seconds int not null default 30 check (seconds between 10 and 300),
  state text not null default 'ready' check (state in ('ready', 'open', 'shown', 'ended')),
  seq int not null default 0,
  closes_at timestamptz,
  staff_id bigint references public.staff(id) on delete set null,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  ended_at timestamptz
);
create index if not exists live_quiz_school_idx on acad.live_quiz (school_id, state);
create index if not exists live_quiz_year_idx on acad.live_quiz (academic_year_id);
create index if not exists live_quiz_subject_idx on acad.live_quiz (subject_id);
create index if not exists live_quiz_staff_idx on acad.live_quiz (staff_id);
create table if not exists acad.live_quiz_question (
  quiz_id bigint not null references acad.live_quiz(id) on delete cascade,
  seq int not null,
  school_id bigint not null references public.school(id) on delete cascade,
  kind text not null check (kind in ('single', 'multi', 'truefalse')),
  prompt text not null,
  options jsonb not null,
  answer jsonb not null, -- the places of the right choices, from 0
  image_url text,
  primary key (quiz_id, seq)
);
create index if not exists live_quiz_question_school_idx on acad.live_quiz_question (school_id);
create table if not exists acad.live_quiz_answer (
  quiz_id bigint not null,
  seq int not null,
  student_id bigint not null references public.student(id) on delete cascade,
  school_id bigint not null references public.school(id) on delete cascade,
  picked int[] not null,
  correct boolean not null,
  at timestamptz not null default now(),
  primary key (quiz_id, seq, student_id),
  foreign key (quiz_id, seq) references acad.live_quiz_question(quiz_id, seq) on delete cascade
);
create index if not exists live_quiz_answer_student_idx on acad.live_quiz_answer (student_id);
create index if not exists live_quiz_answer_school_idx on acad.live_quiz_answer (school_id);
-- read and written through the functions below only: a direct read would show the answers early
alter table acad.live_quiz enable row level security;
alter table acad.live_quiz_question enable row level security;
alter table acad.live_quiz_answer enable row level security;
revoke all on acad.live_quiz, acad.live_quiz_question, acad.live_quiz_answer from public, anon, authenticated;
grant all on acad.live_quiz, acad.live_quiz_question, acad.live_quiz_answer to service_role;
do $$ declare t text; begin
  foreach t in array array['live_quiz', 'live_quiz_question', 'live_quiz_answer'] loop
    if not exists (select 1 from pg_policies where schemaname = 'acad' and tablename = t and policyname = 'tenant_isolation') then
      execute format('create policy tenant_isolation on acad.%I as restrictive for all using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    end if;
  end loop;
end $$;

/* the signed-in person may run this quiz: they made it, or they teach the subject to all its classes */
create or replace function app.runs_live_quiz(p_id bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.not_device(), false) and exists (select 1 from acad.live_quiz q where q.id = p_id and q.school_id = public.current_school_id()
    and app.my_staff_id() is not null and app.can_run_test(q.subject_id, q.section_ids));
$$;
/* the quiz is for this student: in one of its classes, and taking the subject when it is a chosen one */
create or replace function app.live_quiz_for(p_id bigint, p_student bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from acad.live_quiz q join public.student_enrollment e on e.student_id = p_student and e.status = 'active' and e.academic_year_id = q.academic_year_id and e.section_id = any(q.section_ids)
    where q.id = p_id and q.school_id = public.current_school_id() and (not public.subject_is_elective(q.subject_id) or exists (
      select 1 from acad.course_registration r join acad.programme_course pc on pc.id = r.programme_course_id join public.subject sb on sb.id = q.subject_id and sb.course_id = pc.course_id
      join public.semester s on s.id = r.semester_id and s.is_current where r.student_id = p_student and r.status not in ('dropped', 'withdrawn'))));
$$;
create or replace function app.live_quiz_signal(p_id bigint) returns void
language sql security definer set search_path = '' as $$ insert into app.live_event (topic) values ('exam:lq-' || p_id); $$;
revoke all on function app.runs_live_quiz(bigint), app.live_quiz_for(bigint, bigint), app.live_quiz_signal(bigint) from public, anon, authenticated;

create or replace function public.live_quiz_make(p_subject bigint, p_sections bigint[], p_title text, p_seconds int, p_questions bigint[]) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_id bigint; v_secs bigint[] := array(select distinct x from unnest(p_sections) x where x is not null); b record; i int := 0; v_opts jsonb; v_right jsonb;
begin
  if not coalesce(app.not_device(), false) then raise exception 'Not from this device'; end if;
  if app.my_staff_id() is null or cardinality(v_secs) = 0 or not coalesce(app.can_run_test(p_subject, v_secs), false)
     or exists (select 1 from unnest(v_secs) x where not exists (select 1 from public.section s where s.id = x and s.school_id = v_school))
     or not exists (select 1 from public.subject where id = p_subject and school_id = v_school) then raise exception 'Only the teacher of this subject can run a quiz for the class'; end if;
  if nullif(btrim(coalesce(p_title, '')), '') is null then raise exception 'Give the quiz a name'; end if;
  if p_seconds is null or p_seconds not between 10 and 300 then raise exception 'Time for each question is 10 to 300 seconds'; end if;
  if coalesce(cardinality(p_questions), 0) not between 1 and 50 then raise exception 'Choose 1 to 50 questions'; end if;
  insert into acad.live_quiz (school_id, academic_year_id, subject_id, section_ids, title, seconds, staff_id)
  values (v_school, app.current_year_id(), p_subject, v_secs, left(btrim(p_title), 160), p_seconds, app.my_staff_id()) returning id into v_id;
  for b in select q.* from unnest(p_questions) with ordinality x(id, n) join exam.test_bank_question q on q.id = x.id and q.school_id = v_school and q.subject_id = p_subject and not q.archived order by x.n loop
    if b.kind in ('single', 'dropdown') then v_opts := b.options; v_right := jsonb_build_array(b.answer);
    elsif b.kind = 'multi' then v_opts := b.options; v_right := b.answer;
    elsif b.kind = 'truefalse' then v_opts := '["True", "False"]'; v_right := case when b.answer in ('true'::jsonb, '"true"'::jsonb) then '[0]'::jsonb else '[1]'::jsonb end;
    else raise exception 'Only questions with choices, or true or false, can be used live'; end if;
    if jsonb_typeof(v_right) is distinct from 'array' or jsonb_array_length(v_right) = 0 or exists (select 1 from jsonb_array_elements(v_right) a where jsonb_typeof(a) <> 'number') then raise exception 'This question has no right answer marked: %', left(b.prompt, 60); end if;
    i := i + 1;
    insert into acad.live_quiz_question (quiz_id, seq, school_id, kind, prompt, options, answer, image_url)
    values (v_id, i, v_school, case b.kind when 'multi' then 'multi' when 'truefalse' then 'truefalse' else 'single' end, b.prompt, v_opts, v_right, b.image_url);
  end loop;
  if i <> cardinality(p_questions) then raise exception 'A question is no longer in the question bank. Reload the page'; end if;
  return v_id;
end $$;

create or replace function public.live_quiz_remove(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.runs_live_quiz(p_id) then raise exception 'Only the teacher of this subject can remove the quiz'; end if;
  delete from acad.live_quiz where id = p_id and state in ('ready', 'ended');
  if not found then raise exception 'End the quiz first'; end if;
end $$;

/* what the teacher has: newest first */
create or replace function public.live_quizzes()
returns table (id bigint, title text, subject text, classes text, state text, questions int, joined int, score numeric, on_day date)
language sql stable security definer set search_path = '' as $$
  select q.id, q.title, s.name, (select string_agg(c.name || '-' || x.name, ', ' order by c.name, x.name) from public.section x join public.class c on c.id = x.class_id where x.id = any(q.section_ids)), q.state,
    (select count(*)::int from acad.live_quiz_question n where n.quiz_id = q.id), (select count(distinct a.student_id)::int from acad.live_quiz_answer a where a.quiz_id = q.id),
    (select round(100.0 * count(*) filter (where a.correct) / nullif(count(*), 0)) from acad.live_quiz_answer a where a.quiz_id = q.id),
    (coalesce(q.started_at, q.created_at) at time zone 'Asia/Kolkata')::date
  from acad.live_quiz q join public.subject s on s.id = q.subject_id
  where q.school_id = public.current_school_id() and app.my_staff_id() is not null and app.not_device() and (q.staff_id = app.my_staff_id() or app.can_run_test(q.subject_id, q.section_ids))
  order by q.id desc limit 200;
$$;

/* next question, close the present one, or end the quiz */
create or replace function public.live_quiz_move(p_id bigint, p_to text) returns void
language plpgsql security definer set search_path = '' as $$
declare q acad.live_quiz%rowtype; n int;
begin
  if not app.runs_live_quiz(p_id) then raise exception 'Only the teacher of this subject can run the quiz'; end if;
  select * into q from acad.live_quiz where id = p_id for update;
  if q.state = 'ended' then raise exception 'This quiz is over'; end if;
  if p_to = 'next' then
    select count(*) into n from acad.live_quiz_question where quiz_id = p_id;
    if q.state = 'open' then raise exception 'Show the answer first'; end if;
    if q.seq >= n then raise exception 'That was the last question'; end if;
    if exists (select 1 from acad.live_quiz o where o.id <> p_id and o.school_id = q.school_id and o.state in ('open', 'shown') and o.section_ids && q.section_ids and o.started_at > now() - interval '3 hours' and o.subject_id = q.subject_id) then
      raise exception 'Another live quiz is running in this class. End it first'; end if;
    update acad.live_quiz set state = 'open', seq = q.seq + 1, closes_at = now() + make_interval(secs => q.seconds), started_at = coalesce(started_at, now()) where id = p_id;
  elsif p_to = 'show' then
    if q.state <> 'open' then raise exception 'No question is open'; end if;
    update acad.live_quiz set state = 'shown', closes_at = least(closes_at, now()) where id = p_id;
  elsif p_to = 'end' then
    update acad.live_quiz set state = 'ended', ended_at = now(), closes_at = least(closes_at, now()) where id = p_id;
  else raise exception 'Unknown step'; end if;
  perform app.live_quiz_signal(p_id);
end $$;

/* the teacher's screen: the present question with how many chose each answer, and at the end who did best and who needs help */
create or replace function public.live_quiz_host(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q acad.live_quiz%rowtype; r jsonb; v_n int;
begin
  if not app.runs_live_quiz(p_id) then return null; end if;
  select * into q from acad.live_quiz where id = p_id;
  select count(*) into v_n from acad.live_quiz_question where quiz_id = p_id;
  r := jsonb_build_object('id', q.id, 'title', q.title, 'state', q.state, 'seq', q.seq, 'total', v_n, 'seconds', q.seconds, 'left', greatest(0, ceil(extract(epoch from q.closes_at - now())))::int,
    'class', (select count(distinct e.student_id) from public.student_enrollment e where e.section_id = any(q.section_ids) and e.academic_year_id = q.academic_year_id and e.status = 'active' and app.live_quiz_for(q.id, e.student_id)));
  if q.seq > 0 and q.state in ('open', 'shown') then
    r := r || (select jsonb_build_object('question', jsonb_build_object('prompt', n.prompt, 'kind', n.kind, 'options', n.options, 'image', n.image_url, 'answer', case when q.state = 'shown' then n.answer end),
      'answered', (select count(*) from acad.live_quiz_answer a where a.quiz_id = p_id and a.seq = q.seq),
      'chose', case when q.state = 'shown' then (select jsonb_agg((select count(*) from acad.live_quiz_answer a where a.quiz_id = p_id and a.seq = q.seq and (o.n - 1)::int = any(a.picked)) order by o.n) from jsonb_array_elements(n.options) with ordinality o(v, n)) end)
      from acad.live_quiz_question n where n.quiz_id = p_id and n.seq = q.seq);
  end if;
  if q.state = 'ended' then
    r := r || jsonb_build_object(
      'students', coalesce((select jsonb_agg(jsonb_build_object('id', x.student_id, 'name', x.full_name, 'right', x.ok, 'answered', x.done) order by x.ok desc, x.full_name) from (
        select a.student_id, s.full_name, count(*) filter (where a.correct) ok, count(*) done from acad.live_quiz_answer a join public.student s on s.id = a.student_id where a.quiz_id = p_id group by 1, 2) x), '[]'),
      'questions', (select jsonb_agg(jsonb_build_object('seq', n.seq, 'prompt', n.prompt, 'right', (select count(*) from acad.live_quiz_answer a where a.quiz_id = p_id and a.seq = n.seq and a.correct),
        'answered', (select count(*) from acad.live_quiz_answer a where a.quiz_id = p_id and a.seq = n.seq)) order by n.seq) from acad.live_quiz_question n where n.quiz_id = p_id and n.seq <= q.seq));
  end if;
  return r;
end $$;

/* the student's screen: the quiz running in their class now (or the one they were in, until 10 minutes after it ends) */
create or replace function public.live_quiz_now() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q acad.live_quiz%rowtype; me bigint := app.me_student(); n acad.live_quiz_question%rowtype; a acad.live_quiz_answer%rowtype; r jsonb;
begin
  if me is null or not coalesce(app.not_device(), false) then return null; end if;
  select z.* into q from acad.live_quiz z where z.school_id = public.current_school_id() and app.live_quiz_for(z.id, me)
    and ((z.state in ('open', 'shown') and z.started_at > now() - interval '3 hours') or (z.state = 'ended' and z.ended_at > now() - interval '10 minutes' and exists (select 1 from acad.live_quiz_answer y where y.quiz_id = z.id and y.student_id = me)))
    order by (z.state <> 'ended') desc, z.started_at desc limit 1;
  if q.id is null then return null; end if;
  select * into n from acad.live_quiz_question where quiz_id = q.id and seq = q.seq;
  select * into a from acad.live_quiz_answer where quiz_id = q.id and seq = q.seq and student_id = me;
  r := jsonb_build_object('id', q.id, 'title', q.title, 'subject', (select name from public.subject where id = q.subject_id), 'state', q.state, 'seq', q.seq, 'total', (select count(*) from acad.live_quiz_question where quiz_id = q.id),
    'left', greatest(0, ceil(extract(epoch from q.closes_at - now())))::int, 'picked', to_jsonb(a.picked),
    'right', (select count(*) from acad.live_quiz_answer x join acad.live_quiz_question y using (quiz_id, seq) where x.quiz_id = q.id and x.student_id = me and x.correct and (x.seq < q.seq or q.state <> 'open')));
  if q.state <> 'ended' then
    r := r || jsonb_build_object('question', jsonb_build_object('prompt', n.prompt, 'kind', n.kind, 'options', n.options, 'image', n.image_url, 'answer', case when q.state = 'shown' then n.answer end), 'correct', case when q.state = 'shown' then a.correct end);
  end if;
  return r;
end $$;

create or replace function public.live_quiz_answer(p_id bigint, p_seq int, p_picked int[]) returns void
language plpgsql security definer set search_path = '' as $$
declare q acad.live_quiz%rowtype; me bigint := app.me_student(); n acad.live_quiz_question%rowtype; v int[] := array(select distinct x from unnest(p_picked) x where x is not null order by x);
begin
  if me is null or not coalesce(app.not_device(), false) or not app.live_quiz_for(p_id, me) then raise exception 'This quiz is not for you'; end if;
  select * into q from acad.live_quiz where id = p_id for share;
  if q.state <> 'open' or q.seq is distinct from p_seq or q.closes_at < now() - interval '2 seconds' then raise exception 'Time is up for this question'; end if;
  select * into n from acad.live_quiz_question where quiz_id = p_id and seq = p_seq;
  if cardinality(v) = 0 or (n.kind <> 'multi' and cardinality(v) <> 1) or exists (select 1 from unnest(v) x where x < 0 or x >= jsonb_array_length(n.options)) then raise exception 'Choose an answer'; end if;
  insert into acad.live_quiz_answer (quiz_id, seq, student_id, school_id, picked, correct)
  values (p_id, p_seq, me, q.school_id, v, v = array(select (x #>> '{}')::int from jsonb_array_elements(n.answer) x order by 1))
  on conflict (quiz_id, seq, student_id) do nothing; -- the first answer counts
end $$;

revoke all on function public.live_quiz_make(bigint, bigint[], text, int, bigint[]), public.live_quiz_remove(bigint), public.live_quizzes(), public.live_quiz_move(bigint, text), public.live_quiz_host(bigint), public.live_quiz_now(), public.live_quiz_answer(bigint, int, int[]) from public, anon;
grant execute on function public.live_quiz_make(bigint, bigint[], text, int, bigint[]), public.live_quiz_remove(bigint), public.live_quizzes(), public.live_quiz_move(bigint, text), public.live_quiz_host(bigint), public.live_quiz_now(), public.live_quiz_answer(bigint, int, int[]) to authenticated;
notify pgrst, 'reload schema';

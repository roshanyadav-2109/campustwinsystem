-- Eternity Admissions (1052): the online entrance test. A question bank (one answer, several answers, a number, a written answer) in pools;
-- a test made of sections, each drawing N questions at random from a pool, with marks and negative marks; the paper is drawn per applicant
-- (question and option order shuffled). The test runs in TEST SLOTS (1045): each applicant books one (or the office assigns them in bulk),
-- with places per slot and reschedule rules (how many hours before, how many moves). In the slot's window the applicant starts in the
-- portal: a timer, answers saved as they go, and integrity logging (leaving the tab, leaving full screen, copy and paste: counted, and
-- the test ends by itself after the allowed number of tab switches). No webcam (webcam proctoring is on the build-later list).
-- Scoring: objective questions at once; written answers marked by the office; the result is the applicant's 'test' score that the merit
-- rule already uses (1045, adm.score with the system marker as panelist).
-- Needs 1045. Idempotent. Self-test: scripts/test-1052.sql.
begin;

create table if not exists adm.question (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  pool        text not null check (char_length(btrim(pool)) between 1 and 60),
  kind        text not null check (kind in ('single', 'multi', 'number', 'text')),
  prompt      text not null check (char_length(prompt) between 2 and 4000),
  options     jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) <= 8),
  answer      jsonb,                                  -- single: [i]; multi: [i, j]; number: {"value": x, "tol": t}; text: null
  marks       numeric(6,2) not null default 1 check (marks > 0 and marks <= 100),
  negative    numeric(6,2) not null default 0 check (negative >= 0 and negative <= 100),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);
create index if not exists adm_question_pool on adm.question (org_id, pool) where is_active;

create table if not exists adm.online_test (
  id               bigint generated always as identity primary key,
  org_id           uuid not null references core.organisation(id) on delete cascade,
  cycle_id         bigint not null references adm.cycle(id) on delete restrict,
  name             text not null check (char_length(btrim(name)) between 2 and 120),
  instructions     text check (instructions is null or char_length(instructions) <= 4000),
  duration_min     integer not null check (duration_min between 5 and 600),
  sections         jsonb not null default '[]'::jsonb check (jsonb_typeof(sections) = 'array' and jsonb_array_length(sections) <= 20),
  shuffle          boolean not null default true,
  late_join_min    integer not null default 15 check (late_join_min between 0 and 240),
  max_tab_switches integer check (max_tab_switches is null or max_tab_switches between 1 and 100),
  show_score       boolean not null default false,
  reschedule_hours integer not null default 24 check (reschedule_hours between 0 and 720),
  max_moves        integer not null default 1 check (max_moves between 0 and 10),
  status           text not null default 'draft' check (status in ('draft', 'ready', 'closed')),
  created_at       timestamptz not null default now()
);
create index if not exists adm_online_test_org on adm.online_test (org_id, cycle_id);

alter table adm.slot add column if not exists online_test_id bigint references adm.online_test(id) on delete set null;
create index if not exists adm_slot_online_test on adm.slot (online_test_id) where online_test_id is not null;
alter table adm.booking add column if not exists moves integer not null default 0;

create table if not exists adm.attempt (
  id               bigint generated always as identity primary key,
  org_id           uuid not null references core.organisation(id) on delete cascade,
  test_id          bigint not null references adm.online_test(id) on delete cascade,
  application_id   bigint not null references adm.application(id) on delete cascade,
  booking_id       bigint references adm.booking(id) on delete set null,
  started_at       timestamptz not null default now(),
  due_at           timestamptz not null,
  submitted_at     timestamptz,
  status           text not null default 'in_progress' check (status in ('in_progress', 'submitted', 'auto_submitted', 'void')),
  end_reason       text check (end_reason is null or char_length(end_reason) <= 200),
  paper            jsonb not null,                        -- [{q: id, s: section index, o: [option order]}]
  answers          jsonb not null default '{}'::jsonb check (jsonb_typeof(answers) = 'object' and pg_column_size(answers) <= 200000),
  auto_score       numeric(8,2),
  manual_marks     jsonb not null default '{}'::jsonb,
  max_score        numeric(8,2),
  needs_marking    boolean not null default false,
  tab_switches     integer not null default 0,
  fullscreen_exits integer not null default 0,
  copy_paste       integer not null default 0,
  events           jsonb not null default '[]'::jsonb check (jsonb_typeof(events) = 'array'),
  saved_at         timestamptz,
  unique (test_id, application_id)
);
create index if not exists adm_attempt_open on adm.attempt (due_at) where status = 'in_progress';
create index if not exists adm_attempt_app on adm.attempt (application_id);
create index if not exists adm_attempt_booking on adm.attempt (booking_id);
create index if not exists adm_attempt_org on adm.attempt (org_id, test_id);

select adm.audit_attach('adm.question'), adm.attach_write_guard('adm.question');
select adm.audit_attach('adm.online_test'), adm.attach_write_guard('adm.online_test');
drop trigger if exists audit_change on adm.attempt;
drop trigger if exists write_guard on adm.attempt;   -- an applicant must always be able to finish a test that started

-- ============================================================ 1. the bank and the test (head)
-- p: {id?, pool, kind, prompt, options[], answer, marks, negative, is_active}
create or replace function adm.save_question(p_org uuid, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := nullif(p ->> 'id', '')::bigint; v_kind text := p ->> 'kind'; v_opts jsonb := coalesce(p -> 'options', '[]'::jsonb); v_ans jsonb := p -> 'answer'; n int;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head changes test questions'; end if;
  if v_kind not in ('single', 'multi', 'number', 'text') then raise exception 'Choose the kind of question'; end if;
  if jsonb_typeof(v_opts) <> 'array' then raise exception 'Options must be a list'; end if;
  select coalesce(jsonb_agg(left(btrim(x), 500)), '[]'::jsonb) into v_opts from jsonb_array_elements_text(v_opts) x where btrim(x) <> '';
  n := jsonb_array_length(v_opts);
  if v_kind in ('single', 'multi') then
    if n < 2 then raise exception 'Give at least two options'; end if;
    if jsonb_typeof(v_ans) <> 'array' or jsonb_array_length(v_ans) = 0
       or exists (select 1 from jsonb_array_elements(v_ans) a where jsonb_typeof(a) <> 'number' or a::int < 0 or a::int >= n) then raise exception 'Mark the right option'; end if;
    if v_kind = 'single' and jsonb_array_length(v_ans) <> 1 then raise exception 'One-answer questions have exactly one right option'; end if;
  elsif v_kind = 'number' then
    v_opts := '[]'::jsonb;
    if jsonb_typeof(v_ans -> 'value') <> 'number' then raise exception 'Give the right number'; end if;
    v_ans := jsonb_build_object('value', (v_ans ->> 'value')::numeric, 'tol', greatest(coalesce((v_ans ->> 'tol')::numeric, 0), 0));
  else
    v_opts := '[]'::jsonb; v_ans := null;
  end if;
  if v_id is null then
    insert into adm.question (org_id, pool, kind, prompt, options, answer, marks, negative, is_active)
    values (p_org, btrim(p ->> 'pool'), v_kind, btrim(p ->> 'prompt'), v_opts, v_ans, coalesce(nullif(p ->> 'marks', '')::numeric, 1),
            case when v_kind = 'text' then 0 else coalesce(nullif(p ->> 'negative', '')::numeric, 0) end, coalesce((p ->> 'is_active')::boolean, true))
    returning id into v_id;
  else
    update adm.question set pool = btrim(p ->> 'pool'), kind = v_kind, prompt = btrim(p ->> 'prompt'), options = v_opts, answer = v_ans,
           marks = coalesce(nullif(p ->> 'marks', '')::numeric, 1), negative = case when v_kind = 'text' then 0 else coalesce(nullif(p ->> 'negative', '')::numeric, 0) end,
           is_active = coalesce((p ->> 'is_active')::boolean, true)
     where id = v_id and org_id = p_org;
    if not found then raise exception 'Unknown question'; end if;
  end if;
  return v_id;
end $$;

-- p: {id?, name, instructions, duration_min, sections[{name, pool, count}], shuffle, late_join_min, max_tab_switches, show_score, reschedule_hours, max_moves, status}
create or replace function adm.save_online_test(p_org uuid, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := nullif(p ->> 'id', '')::bigint; v_cycle bigint := adm._current_cycle(p_org); s jsonb; v_secs jsonb := '[]'::jsonb; v_have int;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head sets up online tests'; end if;
  if v_cycle is null then raise exception 'Set the current admission cycle in Settings first'; end if;
  for s in select * from jsonb_array_elements(coalesce(p -> 'sections', '[]'::jsonb)) loop
    if char_length(btrim(coalesce(s ->> 'name', ''))) < 1 or coalesce((s ->> 'count')::int, 0) < 1 then raise exception 'Each section needs a name and how many questions'; end if;
    select count(*) into v_have from adm.question q where q.org_id = p_org and q.pool = btrim(s ->> 'pool') and q.is_active;
    if p ->> 'status' = 'ready' and v_have < (s ->> 'count')::int then
      raise exception 'Section % asks for % questions but the pool "%" has %', s ->> 'name', s ->> 'count', s ->> 'pool', v_have;
    end if;
    v_secs := v_secs || jsonb_build_object('name', left(btrim(s ->> 'name'), 80), 'pool', left(btrim(s ->> 'pool'), 60), 'count', least((s ->> 'count')::int, 200));
  end loop;
  if p ->> 'status' = 'ready' and jsonb_array_length(v_secs) = 0 then raise exception 'Add at least one section'; end if;
  if v_id is null then
    insert into adm.online_test (org_id, cycle_id, name, instructions, duration_min, sections, shuffle, late_join_min, max_tab_switches, show_score, reschedule_hours, max_moves, status)
    values (p_org, v_cycle, btrim(p ->> 'name'), nullif(btrim(p ->> 'instructions'), ''), coalesce(nullif(p ->> 'duration_min', '')::int, 60), v_secs,
            coalesce((p ->> 'shuffle')::boolean, true), coalesce(nullif(p ->> 'late_join_min', '')::int, 15), nullif(p ->> 'max_tab_switches', '')::int,
            coalesce((p ->> 'show_score')::boolean, false), coalesce(nullif(p ->> 'reschedule_hours', '')::int, 24), coalesce(nullif(p ->> 'max_moves', '')::int, 1),
            coalesce(nullif(p ->> 'status', ''), 'draft'))
    returning id into v_id;
  else
    if exists (select 1 from adm.attempt where test_id = v_id) and (select sections from adm.online_test where id = v_id) is distinct from v_secs then
      raise exception 'Applicants have started this test: its sections cannot change';
    end if;
    update adm.online_test set name = btrim(p ->> 'name'), instructions = nullif(btrim(p ->> 'instructions'), ''), duration_min = coalesce(nullif(p ->> 'duration_min', '')::int, 60),
           sections = v_secs, shuffle = coalesce((p ->> 'shuffle')::boolean, true), late_join_min = coalesce(nullif(p ->> 'late_join_min', '')::int, 15),
           max_tab_switches = nullif(p ->> 'max_tab_switches', '')::int, show_score = coalesce((p ->> 'show_score')::boolean, false),
           reschedule_hours = coalesce(nullif(p ->> 'reschedule_hours', '')::int, 24), max_moves = coalesce(nullif(p ->> 'max_moves', '')::int, 1), status = coalesce(nullif(p ->> 'status', ''), status)
     where id = v_id and org_id = p_org;
    if not found then raise exception 'Unknown test'; end if;
  end if;
  return v_id;
end $$;

-- a test slot runs an online test (head)
create or replace function adm.set_slot_test(p_org uuid, p_slot bigint, p_test bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head sets up online tests'; end if;
  if p_test is not null and not exists (select 1 from adm.online_test where id = p_test and org_id = p_org) then raise exception 'Unknown test'; end if;
  update adm.slot set online_test_id = p_test where id = p_slot and org_id = p_org and kind = 'test';
  if not found then raise exception 'Only a test slot can run an online test'; end if;
end $$;

-- Assign every applicant of the test's slots' programmes who has no test booking to the earliest slot with places (office).
create or replace function adm.assign_test_slots(p_org uuid, p_test bigint) returns integer
language plpgsql security definer set search_path = '' as $$
declare a adm.application; s adm.slot; n int := 0;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head assigns test slots'; end if;
  for a in select x.* from adm.application x
            where x.org_id = p_org and x.cycle_id = adm._current_cycle(p_org) and x.status in ('submitted', 'under_review', 'verified')
              and not exists (select 1 from adm.booking b where b.application_id = x.id and b.kind = 'test' and b.status <> 'cancelled')
              and exists (select 1 from adm.slot t where t.online_test_id = p_test and t.starts_at > now()
                           and (t.programme_id is null or t.programme_id in (coalesce(x.programme1_id, 0), coalesce(x.programme2_id, 0), coalesce(x.programme3_id, 0))))
            order by x.submitted_at nulls last, x.id loop
    select t.* into s from adm.slot t
     where t.org_id = p_org and t.online_test_id = p_test and t.starts_at > now()
       and (t.programme_id is null or t.programme_id in (coalesce(a.programme1_id, 0), coalesce(a.programme2_id, 0), coalesce(a.programme3_id, 0)))
       and (select count(*) from adm.booking b where b.slot_id = t.id and b.status <> 'cancelled') < t.capacity
     order by t.starts_at, t.id limit 1;
    exit when s.id is null;
    perform adm._book(a, s.id, 'office');
    n := n + 1;
  end loop;
  return n;
end $$;

-- Portal booking keeps 1045's rules and adds the online test's reschedule rules (how long before, how many moves).
create or replace function adm.portal_book(p_code text, p_token text, p_app bigint, p_slot bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare a adm.application := adm._my_app(p_code, p_token, p_app); s adm.slot; cur adm.booking; cs adm.slot; t adm.online_test; v bigint;
begin
  select * into s from adm.slot where id = p_slot and org_id = a.org_id;
  if s.id is null or not s.is_open then raise exception 'This slot cannot be booked online'; end if;
  if s.starts_at < now() + interval '2 hours' then raise exception 'Book at least two hours before the start'; end if;
  select b.* into cur from adm.booking b where b.application_id = a.id and b.kind = s.kind and b.status = 'booked';
  if cur.id is not null and cur.slot_id <> s.id then
    select * into cs from adm.slot where id = cur.slot_id;
    select * into t from adm.online_test where id = coalesce(cs.online_test_id, s.online_test_id);
    if t.id is not null then
      if cur.moves >= t.max_moves then raise exception 'You have already moved this test % time(s), the most allowed', cur.moves; end if;
      if cs.starts_at < now() + make_interval(hours => t.reschedule_hours) then raise exception 'A test can be moved only up to % hours before it starts', t.reschedule_hours; end if;
    end if;
  end if;
  v := adm._book(a, p_slot, 'applicant');
  if cur.id is not null and cur.slot_id <> s.id then update adm.booking set moves = cur.moves + 1 where id = v; end if;
  return v;
end $$;

-- ============================================================ 2. sitting the test (portal; service role through the applicant's session)
create or replace function adm._attempt_score(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare t adm.attempt; it jsonb; q adm.question; v jsonb; v_auto numeric := 0; v_max numeric := 0; v_manual numeric := 0; v_need boolean := false; ok boolean;
begin
  select * into t from adm.attempt where id = p_id for update;
  for it in select * from jsonb_array_elements(t.paper) loop
    select * into q from adm.question where id = (it ->> 'q')::bigint;
    if q.id is null then continue; end if;
    v_max := v_max + q.marks;
    v := t.answers -> (it ->> 'q');
    if q.kind = 'text' then
      if t.manual_marks ? q.id::text then v_manual := v_manual + least(greatest((t.manual_marks ->> q.id::text)::numeric, 0), q.marks);
      elsif v is not null and btrim(v #>> '{}') <> '' then v_need := true; end if;
      continue;
    end if;
    if v is null or v = 'null'::jsonb or v = '[]'::jsonb or btrim(v #>> '{}') = '' then continue; end if;   -- not answered: no marks, no negative
    ok := case q.kind
      when 'single' then jsonb_typeof(v) = 'number' and q.answer -> 0 = v
      when 'multi' then jsonb_typeof(v) = 'array' and (select coalesce(array_agg(x::int order by x::int), '{}') from jsonb_array_elements_text(v) x)
                                                    = (select array_agg(x::int order by x::int) from jsonb_array_elements_text(q.answer) x)
      when 'number' then (v #>> '{}') ~ '^-?[0-9]+(\.[0-9]+)?$' and abs((v #>> '{}')::numeric - (q.answer ->> 'value')::numeric) <= coalesce((q.answer ->> 'tol')::numeric, 0)
      else false end;
    v_auto := v_auto + case when ok then q.marks else -q.negative end;
  end loop;
  update adm.attempt set auto_score = v_auto, max_score = v_max, needs_marking = v_need where id = t.id;
  -- the merit rule's 'test' mark: one score row from the system (negative totals count as 0)
  if t.status in ('submitted', 'auto_submitted') and v_max > 0 then
    insert into adm.score (org_id, application_id, kind, slot_id, panelist, marks, total, max_total, remarks)
    values (t.org_id, t.application_id, 'test', (select slot_id from adm.booking where id = t.booking_id), '00000000-0000-0000-0000-000000000000',
            jsonb_build_object('auto', v_auto, 'written', v_manual), greatest(v_auto + v_manual, 0), v_max,
            case when v_need then 'Online test: written answers still to be marked' else 'Online test' end)
    on conflict (application_id, kind, panelist) do update set marks = excluded.marks, total = excluded.total, max_total = excluded.max_total, remarks = excluded.remarks, at = now();
  end if;
end $$;

create or replace function adm._attempt_close(p_id bigint, p_auto boolean, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update adm.attempt set status = case when p_auto then 'auto_submitted' else 'submitted' end, submitted_at = now(), end_reason = left(p_reason, 200)
   where id = p_id and status = 'in_progress';
  if found then perform adm._attempt_score(p_id); end if;
end $$;

-- the job (and every portal call): tests whose time is over are handed in as they stand
create or replace function adm.close_due_attempts() returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in select id from adm.attempt where status = 'in_progress' and due_at < now() - interval '1 minute' limit 500 loop
    perform adm._attempt_close(r.id, true, 'Time over');
    n := n + 1;
  end loop;
  return n;
end $$;

-- What the portal shows for one application: its online test bookings and whether each can be started now.
create or replace function adm.portal_tests(p_code text, p_token text, p_app bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a adm.application := adm._my_app(p_code, p_token, p_app);
begin
  perform adm.close_due_attempts();
  return coalesce((select jsonb_agg(jsonb_build_object('booking_id', b.id, 'test', t.name, 'starts_at', s.starts_at, 'duration_min', t.duration_min,
           'opens_at', s.starts_at, 'closes_at', s.starts_at + make_interval(mins => t.late_join_min),
           'can_start', x.id is null and now() between s.starts_at and s.starts_at + make_interval(mins => t.late_join_min),
           'in_progress', x.status = 'in_progress', 'done', x.status in ('submitted', 'auto_submitted'),
           'score', case when t.show_score and x.status in ('submitted', 'auto_submitted') and not x.needs_marking then x.auto_score end, 'max_score', case when t.show_score then x.max_score end,
           'moves_left', greatest(t.max_moves - b.moves, 0), 'reschedule_hours', t.reschedule_hours) order by s.starts_at)
      from adm.booking b join adm.slot s on s.id = b.slot_id join adm.online_test t on t.id = s.online_test_id
      left join adm.attempt x on x.test_id = t.id and x.application_id = a.id
     where b.application_id = a.id and b.status <> 'cancelled'), '[]'::jsonb);
end $$;

-- Start (once): inside the slot's window; the paper is drawn now, at random per section, questions and options shuffled.
create or replace function adm.portal_test_start(p_code text, p_token text, p_app bigint, p_booking bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare a adm.application := adm._my_app(p_code, p_token, p_app); b adm.booking; s adm.slot; t adm.online_test; sec jsonb; i int := 0; v_paper jsonb := '[]'::jsonb; v_id bigint;
begin
  select * into b from adm.booking where id = p_booking and application_id = a.id and status in ('booked', 'attended') for update;
  select * into s from adm.slot where id = b.slot_id;
  select * into t from adm.online_test where id = s.online_test_id;
  if b.id is null or t.id is null then raise exception 'This booking has no online test'; end if;
  select id into v_id from adm.attempt where test_id = t.id and application_id = a.id;
  if v_id is not null then return v_id; end if;          -- started already: carry on (the timer did not stop)
  if t.status <> 'ready' then raise exception 'This test is not open yet'; end if;
  if now() < s.starts_at then raise exception 'The test opens at %', to_char(s.starts_at at time zone 'Asia/Kolkata', 'HH24:MI, DD Mon'); end if;
  if now() > s.starts_at + make_interval(mins => t.late_join_min) then raise exception 'The time to start this test is over'; end if;
  for sec in select * from jsonb_array_elements(t.sections) loop
    v_paper := v_paper || coalesce((select jsonb_agg(jsonb_build_object('q', q.id, 's', i,
                 'o', case when q.kind in ('single', 'multi') then (select jsonb_agg(g - 1 order by case when t.shuffle then random() else g end)
                                                                    from generate_series(1, jsonb_array_length(q.options)) g) end)
                 order by case when t.shuffle then random() else q.id end)
               from (select * from adm.question q where q.org_id = a.org_id and q.pool = sec ->> 'pool' and q.is_active order by random() limit (sec ->> 'count')::int) q), '[]'::jsonb);
    i := i + 1;
  end loop;
  if jsonb_array_length(v_paper) = 0 then raise exception 'This test has no questions yet'; end if;
  insert into adm.attempt (org_id, test_id, application_id, booking_id, due_at, paper)
  values (a.org_id, t.id, a.id, b.id, now() + make_interval(mins => t.duration_min), v_paper) returning id into v_id;
  update adm.booking set status = 'attended' where id = b.id;
  return v_id;
end $$;

-- The paper as the applicant sees it: no right answers, options in their drawn order (each keeps its own number), saved answers, time left.
create or replace function adm.portal_test_paper(p_code text, p_token text, p_app bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a adm.application := adm._my_app(p_code, p_token, p_app); x adm.attempt; t adm.online_test;
begin
  perform adm.close_due_attempts();
  select * into x from adm.attempt where application_id = a.id and status = 'in_progress' order by id desc limit 1;
  if x.id is null then
    select * into x from adm.attempt where application_id = a.id order by id desc limit 1;
    if x.id is null then return null; end if;
    select * into t from adm.online_test where id = x.test_id;
    return jsonb_build_object('attempt', x.id, 'status', x.status, 'test', t.name, 'score', case when t.show_score and not x.needs_marking then x.auto_score end,
                              'max_score', case when t.show_score then x.max_score end);
  end if;
  select * into t from adm.online_test where id = x.test_id;
  return jsonb_build_object('attempt', x.id, 'status', x.status, 'test', t.name, 'instructions', t.instructions, 'seconds_left', greatest(0, extract(epoch from x.due_at - now())::int),
    'max_tab_switches', t.max_tab_switches, 'tab_switches', x.tab_switches, 'answers', x.answers,
    'sections', (select jsonb_agg(sec ->> 'name' order by n) from jsonb_array_elements(t.sections) with ordinality e(sec, n)),
    'questions', (select jsonb_agg(jsonb_build_object('id', q.id, 's', (it ->> 's')::int, 'kind', q.kind, 'prompt', q.prompt, 'marks', q.marks, 'negative', q.negative,
                    'options', case when q.kind in ('single', 'multi') then (select jsonb_agg(jsonb_build_object('i', o::int, 't', q.options ->> o::int) order by n)
                                                                           from jsonb_array_elements_text(it -> 'o') with ordinality z(o, n)) end) order by k)
                  from jsonb_array_elements(x.paper) with ordinality e(it, k) join adm.question q on q.id = (it ->> 'q')::bigint));
end $$;

-- Autosave (answers merged in) with integrity events: [{"e": "tab"|"fullscreen"|"copy"|"paste"|"blur", "at": "..."}].
-- Too many tab switches ends the test (if the test says so). Returns {status, seconds_left, tab_switches}.
create or replace function adm.portal_test_save(p_code text, p_token text, p_app bigint, p_answers jsonb, p_events jsonb, p_submit boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a adm.application := adm._my_app(p_code, p_token, p_app); x adm.attempt; t adm.online_test; v_ans jsonb := '{}'::jsonb; k text; v jsonb;
        v_tab int := 0; v_fs int := 0; v_cp int := 0;
begin
  select * into x from adm.attempt where application_id = a.id and status = 'in_progress' order by id desc limit 1 for update;
  if x.id is null then raise exception 'No test in progress'; end if;
  select * into t from adm.online_test where id = x.test_id;
  -- only answers to this paper's questions, short values
  for k, v in select e.key, e.value from jsonb_each(case when jsonb_typeof(p_answers) = 'object' then p_answers else '{}'::jsonb end) e loop
    if exists (select 1 from jsonb_array_elements(x.paper) it where it ->> 'q' = k) and pg_column_size(v) <= 12000 then v_ans := v_ans || jsonb_build_object(k, v); end if;
  end loop;
  if jsonb_typeof(p_events) = 'array' then
    select count(*) filter (where e ->> 'e' = 'tab'), count(*) filter (where e ->> 'e' = 'fullscreen'), count(*) filter (where e ->> 'e' in ('copy', 'paste'))
      into v_tab, v_fs, v_cp from (select e from jsonb_array_elements(p_events) e limit 200) z;
  end if;
  if now() <= x.due_at + interval '1 minute' then
    update adm.attempt set answers = answers || v_ans, saved_at = now() where id = x.id;
  end if;
  update adm.attempt set tab_switches = tab_switches + v_tab, fullscreen_exits = fullscreen_exits + v_fs, copy_paste = copy_paste + v_cp,
         events = case when jsonb_array_length(events) < 500 and jsonb_typeof(p_events) = 'array' then events || (select coalesce(jsonb_agg(e), '[]'::jsonb) from (select e from jsonb_array_elements(p_events) e limit 50) z) else events end
   where id = x.id returning * into x;
  if now() > x.due_at + interval '1 minute' then perform adm._attempt_close(x.id, true, 'Time over');
  elsif t.max_tab_switches is not null and x.tab_switches > t.max_tab_switches then perform adm._attempt_close(x.id, true, 'Left the test window too many times');
  elsif p_submit then perform adm._attempt_close(x.id, false, 'Handed in');
  end if;
  select * into x from adm.attempt where id = x.id;
  return jsonb_build_object('status', x.status, 'seconds_left', greatest(0, extract(epoch from x.due_at - now())::int), 'tab_switches', x.tab_switches, 'end_reason', x.end_reason);
end $$;

-- ============================================================ 3. the office: results and marking written answers
create or replace function adm.test_results(p_org uuid, p_test bigint)
returns table (attempt_id bigint, application_id bigint, app_no text, full_name text, status text, started_at timestamptz, submitted_at timestamptz, auto_score numeric,
               written numeric, max_score numeric, needs_marking boolean, tab_switches integer, fullscreen_exits integer, copy_paste integer, end_reason text)
language sql stable security definer set search_path = '' as $$
  select x.id, a.id, a.app_no, a.full_name, x.status, x.started_at, x.submitted_at, x.auto_score,
         (select coalesce(sum(v::numeric), 0) from jsonb_each_text(x.manual_marks) m(k, v)), x.max_score, x.needs_marking, x.tab_switches, x.fullscreen_exits, x.copy_paste, x.end_reason
    from adm.attempt x join adm.application a on a.id = x.application_id
   where x.org_id = p_org and x.test_id = p_test and (adm.has_role(p_org, 'head') or adm.has_role(p_org, 'verifier'))
   order by a.full_name
$$;

-- the written answers of one attempt, for marking
create or replace function adm.attempt_written(p_org uuid, p_attempt bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when adm.has_role(p_org, 'head') or adm.has_role(p_org, 'verifier') then coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'prompt', q.prompt, 'marks', q.marks,
           'answer', x.answers ->> q.id::text, 'given', x.manual_marks -> q.id::text) order by k), '[]'::jsonb) end
    from adm.attempt x cross join lateral jsonb_array_elements(x.paper) with ordinality e(it, k) join adm.question q on q.id = (it ->> 'q')::bigint and q.kind = 'text'
   where x.id = p_attempt and x.org_id = p_org
$$;

-- p: {question id: marks}
create or replace function adm.mark_written(p_org uuid, p_attempt bigint, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare x adm.attempt; k text; v text; v_marks jsonb;
begin
  if not (adm.has_role(p_org, 'head') or adm.has_role(p_org, 'verifier')) then raise exception 'Only an admissions head or a verifier marks tests'; end if;
  select * into x from adm.attempt where id = p_attempt and org_id = p_org for update;
  if x.id is null then raise exception 'Unknown attempt'; end if;
  if x.status = 'in_progress' then raise exception 'The applicant is still writing this test'; end if;
  v_marks := x.manual_marks;
  for k, v in select e.key, e.value from jsonb_each_text(coalesce(p, '{}'::jsonb)) e loop
    if not exists (select 1 from jsonb_array_elements(x.paper) it join adm.question q on q.id = (it ->> 'q')::bigint and q.kind = 'text' where it ->> 'q' = k) then raise exception 'Unknown question %', k; end if;
    if v !~ '^[0-9]+(\.[0-9]+)?$' or v::numeric > (select marks from adm.question where id = k::bigint) then raise exception 'Marks must be between 0 and the question''s marks'; end if;
    v_marks := v_marks || jsonb_build_object(k, v::numeric);
  end loop;
  update adm.attempt set manual_marks = v_marks where id = x.id;
  perform adm._attempt_score(x.id);
  perform adm._log(p_org, 'change', 'marked', 'attempt', x.id::text, null, null, null, null, jsonb_build_object('marks', p));
end $$;

-- the office voids an attempt (for example a proven malpractice) with a reason: its test score is removed
create or replace function adm.void_attempt(p_org uuid, p_attempt bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare x adm.attempt;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head cancels a test result'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'Say why'; end if;
  update adm.attempt set status = 'void', end_reason = left(btrim(p_reason), 200) where id = p_attempt and org_id = p_org returning * into x;
  if x.id is null then raise exception 'Unknown attempt'; end if;
  delete from adm.score where application_id = x.application_id and kind = 'test' and panelist = '00000000-0000-0000-0000-000000000000';
  perform adm._log(p_org, 'change', 'voided', 'attempt', x.id::text, null, null, null, null, jsonb_build_object('reason', p_reason));
end $$;

do $c$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('adm-test-close', '*/5 * * * *', 'select adm.close_due_attempts()');
  end if;
exception when others then raise notice 'admissions test job not scheduled: %', sqlerrm;
end $c$;

alter table adm.question enable row level security;
alter table adm.online_test enable row level security;
alter table adm.attempt enable row level security;
drop policy if exists question_read on adm.question;
create policy question_read on adm.question for select to authenticated using (adm.has_role(org_id, 'head'));
drop policy if exists online_test_read on adm.online_test;
create policy online_test_read on adm.online_test for select to authenticated using (adm.has_role(org_id, 'viewer'));
drop policy if exists attempt_read on adm.attempt;
create policy attempt_read on adm.attempt for select to authenticated using (adm.has_role(org_id, 'head') or adm.has_role(org_id, 'verifier'));
revoke all on adm.question, adm.online_test, adm.attempt from public, anon, authenticated;
grant select on adm.question, adm.online_test to authenticated;
grant select (id, org_id, test_id, application_id, status, started_at, submitted_at, auto_score, max_score, needs_marking, tab_switches, fullscreen_exits, copy_paste, end_reason)
  on adm.attempt to authenticated;
grant all on adm.question, adm.online_test, adm.attempt to service_role;
grant usage, select on all sequences in schema adm to authenticated, service_role;

revoke execute on all functions in schema adm from public, anon;
revoke execute on function adm._attempt_score(bigint), adm._attempt_close(bigint, boolean, text), adm.close_due_attempts(), adm.portal_tests(text, text, bigint),
  adm.portal_test_start(text, text, bigint, bigint), adm.portal_test_paper(text, text, bigint), adm.portal_test_save(text, text, bigint, jsonb, jsonb, boolean),
  adm.portal_book(text, text, bigint, bigint) from authenticated;
grant execute on function adm.close_due_attempts(), adm.portal_tests(text, text, bigint), adm.portal_test_start(text, text, bigint, bigint), adm.portal_test_paper(text, text, bigint),
  adm.portal_test_save(text, text, bigint, jsonb, jsonb, boolean), adm.portal_book(text, text, bigint, bigint) to service_role;
grant execute on function adm.save_question(uuid, jsonb), adm.save_online_test(uuid, jsonb), adm.set_slot_test(uuid, bigint, bigint), adm.assign_test_slots(uuid, bigint),
  adm.test_results(uuid, bigint), adm.attempt_written(uuid, bigint), adm.mark_written(uuid, bigint, jsonb), adm.void_attempt(uuid, bigint, text) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;

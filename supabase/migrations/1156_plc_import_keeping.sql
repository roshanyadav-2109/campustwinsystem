-- 1156: Eternity Placement, moving from another software (owner, 27 Dec 2026): no column of an earlier list is lost.
--   plc.student_detail   a heading we have no field for, kept on the student's record under its own heading
--   plc.question_detail  the same for a question of the question bank
--   plc.kept_file        a file that was brought in: its headings and the matching used
--   plc.kept_row         every row as it was received, with what happened to it
--   plc.import_map       which heading goes to which field, remembered per organisation
-- Only additions. plc._stu_import_core and plc.qb_import still do the writing; their arguments and results are unchanged.
-- A student's detail about identity, bank, salary, health, caste or income is for the placement head only.
-- Aadhaar: only the last four digits are ever kept. Passwords are never kept.

create table if not exists plc.kept_file (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  kind       text not null check (kind in ('students', 'questions')),
  file_name  text check (file_name is null or char_length(file_name) <= 200),
  headers    jsonb not null default '[]'::jsonb,
  matching   jsonb not null default '[]'::jsonb,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists kept_file_org on plc.kept_file (org_id, kind, id desc);

create table if not exists plc.kept_row (
  org_id      uuid not null references core.organisation(id) on delete cascade,
  file_id     bigint not null references plc.kept_file(id) on delete cascade,
  line        integer not null,
  raw         jsonb not null default '[]'::jsonb,
  sig         text not null,
  student_id  bigint references plc.student(id) on delete set null,
  question_id bigint references plc.question_bank(id) on delete set null,
  outcome     text not null check (outcome in ('new', 'same', 'error')),
  note        text check (note is null or char_length(note) <= 1000),
  primary key (file_id, line)
);
create index if not exists kept_row_sig on plc.kept_row (org_id, sig);
create index if not exists kept_row_student on plc.kept_row (student_id);
create index if not exists kept_row_question on plc.kept_row (question_id);

create table if not exists plc.student_detail (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  student_id  bigint not null references plc.student(id) on delete cascade,
  heading    text not null check (char_length(heading) between 1 and 120),
  value      text not null check (char_length(value) <= 4000),
  imported   text not null check (char_length(imported) <= 4000),
  restricted boolean not null default false,
  removed    boolean not null default false,
  file_id    bigint references plc.kept_file(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (org_id, student_id, heading)
);
create index if not exists student_detail_student on plc.student_detail (student_id);

create table if not exists plc.question_detail (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  question_id bigint not null references plc.question_bank(id) on delete cascade,
  heading    text not null check (char_length(heading) between 1 and 120),
  value      text not null check (char_length(value) <= 4000),
  imported   text not null check (char_length(imported) <= 4000),
  restricted boolean not null default false,
  removed    boolean not null default false,
  file_id    bigint references plc.kept_file(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (org_id, question_id, heading)
);
create index if not exists question_detail_question on plc.question_detail (question_id);

create table if not exists plc.import_map (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  kind       text not null check (kind in ('students', 'questions')),
  heading    text not null check (char_length(heading) <= 120),
  target     text not null check (char_length(target) <= 60),
  updated_at timestamptz not null default now(),
  primary key (org_id, kind, heading)
);

create or replace function plc._private_heading(p text) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p, '') ~* '(a?adh?a+r|\muid(ai)?\M|caste|categor|religion|minority|income|bpl|salary|\mctc\M|bank|account|a/c|ifsc|\mpan\M|passport|disab|medical|health|disease)'
$$;
create or replace function plc._safe_value(p_heading text, p_value text) returns text language sql immutable set search_path = '' as $$
  select case when coalesce(p_heading, '') ~* '(passw|\mpwd\M|\motp\M|\mcvv\M)' then ''
              when coalesce(p_heading, '') ~* '(a?adh?a+r|\muid(ai)?\M)' and coalesce(p_heading, '') !~* 'name'
                then regexp_replace(coalesce(p_value, ''), '\d(?=(?:[ -]?\d){4})', 'X', 'g')
              else coalesce(p_value, '') end
$$;

alter table plc.kept_file enable row level security;
alter table plc.kept_row enable row level security;
alter table plc.student_detail enable row level security;
alter table plc.question_detail enable row level security;
alter table plc.import_map enable row level security;
do $$ declare t text; begin
  foreach t in array array['kept_file', 'kept_row', 'student_detail', 'question_detail', 'import_map'] loop
    execute format('drop policy if exists org_scope on plc.%I', t);
    execute format('create policy org_scope on plc.%I as restrictive for all to authenticated using (org_id in (select plc.my_orgs())) with check (org_id in (select plc.my_orgs()))', t);
    execute format('drop policy if exists device_block on plc.%I', t);
    execute format('create policy device_block on plc.%I as restrictive for all to authenticated using ((select app.not_device())) with check ((select app.not_device()))', t);
    execute format('revoke all on plc.%I from public, anon, authenticated', t);
    execute format('grant select on plc.%I to authenticated', t);
    execute format('grant all on plc.%I to service_role', t);
    perform plc.attach_write_guard(('plc.' || t)::regclass);
  end loop;
end $$;

-- received files and rows: whoever brought the file in (while still in the placement office), and the head
drop policy if exists kept_file_read on plc.kept_file;
create policy kept_file_read on plc.kept_file for select to authenticated
  using (plc._stu_head(org_id) or (created_by = auth.uid() and plc._e_manage(org_id)));
drop policy if exists kept_row_read on plc.kept_row;
create policy kept_row_read on plc.kept_row for select to authenticated
  using (exists (select 1 from plc.kept_file f where f.id = file_id));
drop policy if exists import_map_read on plc.import_map;
create policy import_map_read on plc.import_map for select to authenticated using (plc._e_manage(org_id));
-- a student's kept detail: the office people who see that student (never the student); a restricted one the head only
drop policy if exists student_detail_read on plc.student_detail;
create policy student_detail_read on plc.student_detail for select to authenticated
  using (not removed and (plc._stu_head(org_id)
         or (not restricted and exists (select 1 from plc.student s where s.id = student_id and plc._stu_scope_ok(s.org_id, s.campus, s.department, s.programme)))));
-- a question's: read as the question itself
drop policy if exists question_detail_read on plc.question_detail;
create policy question_detail_read on plc.question_detail for select to authenticated
  using (not removed and plc._e_manage(org_id));

-- a student whose data is erased leaves nothing behind here either
create or replace function plc._kept_erase() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from plc.student_detail where org_id = new.org_id and student_id = new.id;
  update plc.kept_row set raw = '[]'::jsonb, sig = '', note = 'Erased at the person''s request' where org_id = new.org_id and student_id = new.id;
  return null;
end $$;
drop trigger if exists kept_erase on plc.student;
create trigger kept_erase after update of erased_at on plc.student for each row
  when (new.erased_at is not null and old.erased_at is null) execute function plc._kept_erase();

create or replace function plc.import_file_open(p_org uuid, p_kind text, p_file text, p_headers jsonb, p_matching jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  if not plc._e_manage(p_org) then raise exception 'Only the placement office can import' using errcode = '42501'; end if;
  if not plc.writable(p_org) then raise exception 'The plan has ended; records can be read, not changed'; end if;
  if jsonb_typeof(p_headers) is distinct from 'array' or jsonb_array_length(p_headers) > 400 or jsonb_typeof(p_matching) is distinct from 'array' then
    raise exception 'The file has too many columns'; end if;
  insert into plc.kept_file (org_id, kind, file_name, headers, matching) values (p_org, p_kind, left(p_file, 200), p_headers, p_matching) returning id into v;
  return v;
end $$;

-- the file this person opened, and its rows with the safe copy of what was received
create or replace function plc._kept_mine(p_file bigint, p_kind text) returns plc.kept_file
language plpgsql security definer set search_path = '' as $$
declare f plc.kept_file;
begin
  select * into f from plc.kept_file where id = p_file;
  if f.id is null or f.kind <> p_kind or f.created_by is distinct from auth.uid() or not plc._e_manage(f.org_id) then
    raise exception 'You cannot add to this file' using errcode = '42501'; end if;
  if not plc.writable(f.org_id) then raise exception 'The plan has ended; records can be read, not changed'; end if;
  return f;
end $$;
create or replace function plc._kept_raw(p_headers jsonb, p_raw jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(plc._safe_value(p_headers ->> (c.i - 1)::int, c.v) order by c.i), '[]'::jsonb)
    from jsonb_array_elements_text(p_raw) with ordinality c(v, i)
$$;

-- Up to 500 rows of an opened student file. p_rows: [{line, raw: [..], v: {roll_number, full_name, ...}, extras: [{heading, value}]}]
-- plc._stu_import_core adds and updates records as before (the roll number is the key, the scope of a coordinator holds).
-- Extra columns go only to the student the row itself went to, and for a student already here only when the name agreed
-- before the file was read. Sending the same rows again changes nothing.
create or replace function plc.import_keep(p_file bigint, p_rows jsonb, p_product text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare f plc.kept_file; r jsonb; v_core jsonb; v_details int := 0; v_errc int; v_errors jsonb;
begin
  f := plc._kept_mine(p_file, 'students');
  if p_product is not null and p_product !~ '^[a-z][a-z0-9_]{1,39}$' then raise exception 'source_product must be a short lower-case name'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 or jsonb_array_length(p_rows) = 0 then
    raise exception 'Send between 1 and 500 rows at a time'; end if;

  drop table if exists pg_temp.plc_keep;
  create temp table plc_keep on commit drop as
  select o.ord::int ord, (o.x ->> 'line')::int line, o.x, plc._kept_raw(f.headers, o.x -> 'raw') raw,
         lower(btrim(coalesce(o.x -> 'v' ->> 'roll_number', ''))) roll, null::bigint student_id, null::text err, null::text outcome, false other_name
    from jsonb_array_elements(p_rows) with ordinality o(x, ord);
  update pg_temp.plc_keep k set outcome = 'same',
         other_name = regexp_replace(lower(btrim(s.full_name)), '\s+', ' ', 'g') <> regexp_replace(lower(btrim(coalesce(k.x -> 'v' ->> 'full_name', ''))), '\s+', ' ', 'g')
    from plc.student s where k.roll <> '' and s.org_id = f.org_id and lower(btrim(s.roll_number)) = k.roll;

  select jsonb_agg(coalesce(k.x -> 'v', '{}'::jsonb) order by k.ord) into r from pg_temp.plc_keep k;
  v_core := plc._stu_import_core(f.org_id, p_product, r, true);
  update pg_temp.plc_keep k set err = i.err, outcome = case when i.err is not null then 'error' when i.sid is null then 'new' else 'same' end
    from pg_temp._plc_imp i where i.ord = k.ord;
  update pg_temp.plc_keep k set student_id = s.id
    from plc.student s where k.err is null and not k.other_name and s.org_id = f.org_id and lower(btrim(s.roll_number)) = k.roll;

  insert into plc.kept_row (org_id, file_id, line, raw, sig, student_id, outcome, note)
  select f.org_id, f.id, k.line, k.raw, md5(f.headers::text || k.raw::text), k.student_id, k.outcome,
         coalesce(k.err, case when k.other_name then 'The name differed from the record already here, so the other columns were not added to it' end)
    from pg_temp.plc_keep k
  on conflict (file_id, line) do nothing;

  with d as (
    select distinct on (k.student_id, h.heading) k.student_id, h.heading, left(plc._safe_value(h.heading, h.value), 4000) value
      from pg_temp.plc_keep k cross join lateral (
        select left(btrim(e ->> 'heading'), 120) heading, btrim(e ->> 'value') value
          from jsonb_array_elements(case when jsonb_typeof(k.x -> 'extras') = 'array' then k.x -> 'extras' else '[]'::jsonb end) e) h
     where k.student_id is not null and h.heading <> '' and h.value <> '' and plc._safe_value(h.heading, h.value) <> ''
       and exists (select 1 from plc.student s where s.id = k.student_id and s.erased_at is null)
     order by k.student_id, h.heading, k.line desc),
  -- a detail the office corrected or removed stays so until the earlier software's own value changes
  a as (
    insert into plc.student_detail as t (org_id, student_id, heading, value, imported, restricted, file_id)
    select f.org_id, d.student_id, d.heading, d.value, d.value, plc._private_heading(d.heading), f.id from d
    on conflict (org_id, student_id, heading) do update
      set value = excluded.value, imported = excluded.imported, removed = false, file_id = f.id, updated_at = now(),
          restricted = t.restricted or excluded.restricted
      where t.imported is distinct from excluded.imported
    returning 1)
  select count(*) into v_details from a;

  select count(*) filter (where err is not null),
         coalesce(jsonb_agg(jsonb_build_object('row', line, 'reason', err) order by line) filter (where err is not null), '[]'::jsonb)
    into v_errc, v_errors from pg_temp.plc_keep;
  return jsonb_build_object('inserted', coalesce((v_core ->> 'inserted')::int, 0), 'updated', coalesce((v_core ->> 'updated')::int, 0),
    'skipped', coalesce((v_core ->> 'skipped')::int, 0), 'error_count', v_errc, 'errors', v_errors, 'details', v_details);
end $$;

-- Questions from a file. p_rows: [{line, raw, v: {topic, kind, body, options, answer, ...}, extras}]
-- plc.qb_import adds them as before. A row brought in before (and its question still there) is not added again.
create or replace function plc.question_keep(p_file bigint, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare f plc.kept_file; r jsonb; v_core jsonb; v_details int := 0; v_already int; v_errc int; v_errors jsonb;
begin
  f := plc._kept_mine(p_file, 'questions');
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 or jsonb_array_length(p_rows) = 0 then
    raise exception 'Send between 1 and 500 rows at a time'; end if;

  drop table if exists pg_temp.plc_qkeep;
  create temp table plc_qkeep on commit drop as
  select (x ->> 'line')::int line, x, plc._kept_raw(f.headers, x -> 'raw') raw, null::text sig, null::int ord, null::bigint question_id, null::text err, null::text outcome
    from jsonb_array_elements(p_rows) x;
  update pg_temp.plc_qkeep k set sig = md5(f.headers::text || k.raw::text) where true;
  update pg_temp.plc_qkeep k set question_id = o.question_id, outcome = 'same'
    from (select distinct on (kr.sig) kr.sig, kr.question_id from plc.kept_row kr
           where kr.org_id = f.org_id and kr.question_id is not null and kr.sig <> '' order by kr.sig, kr.file_id desc) o
   where k.sig = o.sig;
  update pg_temp.plc_qkeep k set ord = n.ord
    from (select line, row_number() over (order by line)::int ord from pg_temp.plc_qkeep where outcome is null) n
   where k.line = n.line;

  select jsonb_agg(coalesce(k.x -> 'v', '{}'::jsonb) order by k.ord) into r from pg_temp.plc_qkeep k where k.ord is not null;
  if r is not null then
    v_core := plc.qb_import(f.org_id, r);
    update pg_temp.plc_qkeep k set outcome = 'new' where k.ord is not null;
    update pg_temp.plc_qkeep k set outcome = 'error', err = b ->> 'reason'
      from jsonb_array_elements(v_core -> 'rejected') b where k.ord = (b ->> 'row')::int;
    -- the question each row made: added by this call with exactly those values
    with rows as (
      select k.line, i.topic, i.kind, i.body, i.ans, i.expl, i.diff,
             row_number() over (partition by i.topic, i.kind, i.body, i.ans, i.expl, i.diff order by k.line) n
        from pg_temp.plc_qkeep k join pg_temp._qi i on i.rn = k.ord where k.outcome = 'new'),
    made as (
      select q.id, q.topic, q.kind, q.body, q.answer, q.explanation, q.difficulty,
             row_number() over (partition by q.topic, q.kind, q.body, q.answer, q.explanation, q.difficulty order by q.id) n
        from plc.question_bank q
       where q.org_id = f.org_id and q.created_at = now()
         and not exists (select 1 from plc.kept_row kr where kr.question_id = q.id))
    update pg_temp.plc_qkeep k set question_id = made.id
      from rows join made on made.n = rows.n and (made.topic, made.kind, made.body, made.answer, made.explanation, made.difficulty)
        is not distinct from (rows.topic, rows.kind, rows.body, rows.ans, rows.expl, rows.diff)
     where k.line = rows.line;
  end if;

  insert into plc.kept_row (org_id, file_id, line, raw, sig, question_id, outcome, note)
  select f.org_id, f.id, k.line, k.raw, k.sig, k.question_id, k.outcome, k.err from pg_temp.plc_qkeep k
  on conflict (file_id, line) do nothing;

  with d as (
    select distinct on (k.question_id, h.heading) k.question_id, h.heading, left(plc._safe_value(h.heading, h.value), 4000) value
      from pg_temp.plc_qkeep k cross join lateral (
        select left(btrim(e ->> 'heading'), 120) heading, btrim(e ->> 'value') value
          from jsonb_array_elements(case when jsonb_typeof(k.x -> 'extras') = 'array' then k.x -> 'extras' else '[]'::jsonb end) e) h
     where k.question_id is not null and h.heading <> '' and h.value <> '' and plc._safe_value(h.heading, h.value) <> ''
     order by k.question_id, h.heading, k.line desc),
  a as (
    insert into plc.question_detail as t (org_id, question_id, heading, value, imported, file_id)
    select f.org_id, d.question_id, d.heading, d.value, d.value, f.id from d
    on conflict (org_id, question_id, heading) do update
      set value = excluded.value, imported = excluded.imported, removed = false, file_id = f.id, updated_at = now()
      where t.imported is distinct from excluded.imported
    returning 1)
  select count(*) into v_details from a;

  select count(*) filter (where ord is null), count(*) filter (where outcome = 'error'),
         coalesce(jsonb_agg(jsonb_build_object('row', line, 'reason', err) order by line) filter (where outcome = 'error'), '[]'::jsonb)
    into v_already, v_errc, v_errors from pg_temp.plc_qkeep;
  return jsonb_build_object('inserted', coalesce((v_core ->> 'added')::int, 0), 'updated', 0, 'skipped', v_already,
    'error_count', v_errc, 'errors', v_errors, 'details', v_details);
end $$;

-- One Save for the extra details of one student or question. p_values: {"<detail id>": "new value"}; empty removes it.
create or replace function plc.student_detail_save(p_org uuid, p_student bigint, p_values jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare r plc.student_detail; s plc.student; v text; n int := 0;
begin
  select * into s from plc.student where id = p_student and org_id = p_org;
  if s.id is null or not plc._stu_office_ok(p_org, s.campus, s.department, s.programme) then
    raise exception 'You cannot change these details' using errcode = '42501'; end if;
  for r in select * from plc.student_detail where org_id = p_org and student_id = p_student and not removed loop
    if not coalesce(p_values, '{}'::jsonb) ? r.id::text then continue; end if;
    if r.restricted and not plc._stu_head(p_org) then continue; end if;
    v := btrim(coalesce(p_values ->> r.id::text, ''));
    if v = r.value then continue; end if;
    if char_length(v) > 4000 then raise exception 'That is too long'; end if;
    if v = '' then update plc.student_detail set removed = true, updated_at = now() where id = r.id;
    else update plc.student_detail set value = plc._safe_value(r.heading, v), updated_at = now() where id = r.id; end if;
    n := n + 1;
  end loop;
  if n > 0 then
    perform plc._log(p_org, 'change', 'changed', 'student_detail', p_student::text, s.full_name, null, null, null, jsonb_build_object('count', n));
  end if;
  return n;
end $$;

create or replace function plc.question_detail_save(p_org uuid, p_question bigint, p_values jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare r plc.question_detail; v text; n int := 0;
begin
  if not plc._e_manage(p_org) or not exists (select 1 from plc.question_bank q where q.id = p_question and q.org_id = p_org) then
    raise exception 'You cannot change these details' using errcode = '42501'; end if;
  for r in select * from plc.question_detail where org_id = p_org and question_id = p_question and not removed loop
    if not coalesce(p_values, '{}'::jsonb) ? r.id::text then continue; end if;
    v := btrim(coalesce(p_values ->> r.id::text, ''));
    if v = r.value then continue; end if;
    if char_length(v) > 4000 then raise exception 'That is too long'; end if;
    if v = '' then update plc.question_detail set removed = true, updated_at = now() where id = r.id;
    else update plc.question_detail set value = plc._safe_value(r.heading, v), updated_at = now() where id = r.id; end if;
    n := n + 1;
  end loop;
  if n > 0 then
    perform plc._log(p_org, 'change', 'changed', 'question_detail', p_question::text, 'Question', null, null, null, jsonb_build_object('count', n));
  end if;
  return n;
end $$;

create or replace function plc.import_map_save(p_org uuid, p_kind text, p_map jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not plc._e_manage(p_org) then raise exception 'You cannot import this file' using errcode = '42501'; end if;
  insert into plc.import_map (org_id, kind, heading, target)
  select distinct on (left(m.key, 120)) p_org, p_kind, left(m.key, 120), left(m.value, 60)
    from jsonb_each_text(coalesce(p_map, '{}'::jsonb)) m where m.key <> '' and m.value <> '' limit 400
  on conflict (org_id, kind, heading) do update set target = excluded.target, updated_at = now()
    where plc.import_map.target is distinct from excluded.target;
end $$;

do $$ declare f text; begin
  foreach f in array array['plc.import_file_open(uuid,text,text,jsonb,jsonb)', 'plc.import_keep(bigint,jsonb,text)', 'plc.question_keep(bigint,jsonb)',
    'plc.student_detail_save(uuid,bigint,jsonb)', 'plc.question_detail_save(uuid,bigint,jsonb)', 'plc.import_map_save(uuid,text,jsonb)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
revoke all on function plc._private_heading(text), plc._safe_value(text, text), plc._kept_erase(), plc._kept_mine(bigint, text), plc._kept_raw(jsonb, jsonb)
  from public, anon, authenticated;

notify pgrst, 'reload schema';

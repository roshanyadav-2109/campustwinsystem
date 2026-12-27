-- 1149: moving from another software (owner, 27 Dec 2026): no column of an earlier file is lost.
--   ct_extra            a heading we have no field for, kept on the student or staff record under its own heading
--   ct_import_file      every row of a file as it was received, with what happened to it
--   ct_import_map       which heading goes to which field, remembered per institution, source and kind
--   ct_import_run       new nullable columns: the file's headings, the matching used and the rows already there
-- Only additions. _ct_import_log learns one thing (a part of a large file adds no run of its own) and keeps every earlier line.
-- Aadhaar: only the last four digits are ever kept, also inside an extra detail or a kept row. Passwords are never kept.

alter table public.ct_import_run add column if not exists headers jsonb;
alter table public.ct_import_run add column if not exists matching jsonb;
alter table public.ct_import_run add column if not exists same integer not null default 0;

create table if not exists public.ct_import_file (
  run_id    bigint not null references public.ct_import_run (id) on delete cascade,
  line      integer not null,
  school_id bigint not null default public.current_school_id() references public.school (id) on delete cascade,
  raw       jsonb not null default '[]'::jsonb,
  outcome   text not null check (outcome in ('new', 'update', 'same', 'error')),
  note      text check (note is null or char_length(note) <= 1000),
  primary key (run_id, line)
);
create index if not exists ct_import_file_school on public.ct_import_file (school_id);

create table if not exists public.ct_extra (
  id         bigint generated always as identity primary key,
  school_id  bigint not null default public.current_school_id() references public.school (id) on delete cascade,
  student_id bigint references public.student (id) on delete cascade,
  staff_id   bigint references public.staff (id) on delete cascade,
  entry      text not null default '' check (char_length(entry) <= 100),
  heading    text not null check (char_length(heading) between 1 and 120),
  value      text not null check (char_length(value) <= 4000),
  imported   text not null check (char_length(imported) <= 4000),
  restricted boolean not null default false,
  removed    boolean not null default false,
  run_id     bigint references public.ct_import_run (id) on delete set null,
  updated_at timestamptz not null default now(),
  check ((student_id is null) <> (staff_id is null))
);
create unique index if not exists ct_extra_student on public.ct_extra (student_id, entry, heading) where student_id is not null;
create unique index if not exists ct_extra_staff on public.ct_extra (staff_id, entry, heading) where staff_id is not null;
create index if not exists ct_extra_school on public.ct_extra (school_id);

create table if not exists public.ct_import_map (
  school_id  bigint not null default public.current_school_id() references public.school (id) on delete cascade,
  kind       text not null check (char_length(kind) <= 40),
  source     text not null check (char_length(source) <= 40),
  heading    text not null check (char_length(heading) <= 120),
  target     text not null check (char_length(target) <= 60),
  updated_at timestamptz not null default now(),
  primary key (school_id, kind, source, heading)
);
create index if not exists guardian_school_phone on public.guardian (school_id, phone) where phone is not null;

-- who may bring in each kind: the same people as the import screen and the tables' own rules
create or replace function app.ct_may(p_kind text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.current_school_id() is not null and app.my_staff_id() is not null and coalesce(case
    when p_kind in ('students', 'staff', 'programmes', 'courses', 'left_students', 'past_classes', 'student_other') then app.can_set_up()
    when p_kind in ('classes', 'subjects') then app.is_admin_scope() or app.can_set_up()
    when p_kind in ('fee_heads', 'opening_balances') then app.is_finance()
    when p_kind = 'marks' then app.is_office()
    when p_kind = 'results' then app.is_exams_lead() or app.is_erp_coordinator()
    when p_kind = 'library' then app.is_office() or app.is_library()
    when p_kind in ('hostel_rooms', 'hostel_allocations') then app.is_office()
    when p_kind in ('routes', 'riders') then app.is_transport_admin() or coalesce(app.ops_transport_admin(), false)
  end, false)
$$;
revoke all on function app.ct_may(text) from public, anon;
grant execute on function app.ct_may(text) to authenticated;

alter table public.ct_import_file enable row level security;
alter table public.ct_extra enable row level security;
alter table public.ct_import_map enable row level security;
do $$ declare t text; begin
  foreach t in array array['ct_import_file', 'ct_extra', 'ct_import_map'] loop
    execute format('drop policy if exists tenant_isolation on public.%I', t);
    execute format('create policy tenant_isolation on public.%I as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('drop policy if exists device_block on public.%I', t);
    execute format('create policy device_block on public.%I as restrictive for all to authenticated using ((select app.not_device())) with check ((select app.not_device()))', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- the rows as received: the office, and whoever brought the file in
drop policy if exists ct_import_file_read on public.ct_import_file;
create policy ct_import_file_read on public.ct_import_file for select to authenticated
  using ((select app.is_office()) or exists (select 1 from public.ct_import_run r where r.id = run_id and r.created_by = auth.uid()));
-- extra details: never more people than see that person's personal details today. A restricted one (identity, caste, money,
-- health) is for the office only; students and parents see none of them.
drop policy if exists ct_extra_read on public.ct_extra;
create policy ct_extra_read on public.ct_extra for select to authenticated
  using (not removed and (
    (select app.is_office())
    or (not restricted and (select app.my_staff_id()) is not null and (
          (student_id is not null and ((select app.is_admin_scope()) or student_id in (select app.my_scope_students())))
          or (staff_id is not null and ((select app.is_admin_scope()) or (select app.can_set_up())))))));
drop policy if exists ct_import_map_read on public.ct_import_map;
create policy ct_import_map_read on public.ct_import_map for select to authenticated using (app.ct_may(kind));

-- Management (view only): the ordinary extra details of its own school; never a restricted one, a received file or a matching
drop policy if exists management_read on public.ct_extra;
create policy management_read on public.ct_extra for select to authenticated
  using ((select app.is_management()) and school_id = (select public.current_school_id()) and not restricted and not removed);
drop policy if exists management_read on public.ct_import_file;
create policy management_read on public.ct_import_file for select to authenticated using (false);
drop policy if exists management_read on public.ct_import_map;
create policy management_read on public.ct_import_map for select to authenticated using (false);

drop trigger if exists trg_log_change on public.ct_extra;
create trigger trg_log_change after update of value, removed or delete on public.ct_extra
  for each row when (pg_trigger_depth() = 0) execute function public.log_change('Extra detail');

create or replace function app.ct_private_heading(p text) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p, '') ~* '(a?adh?a+r|\muid(ai)?\M|caste|categor|religion|minority|income|bpl|salary|bank|account|ifsc|\mpan\M|passport|disab|medical|health|disease|fee|paid|amount|dues?\M|concession|scholarship|receipt)'
$$;
create or replace function app.ct_secret_heading(p text) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p, '') ~* '(passw|\mpwd\M|\motp\M|\mcvv\M)'
$$;
create or replace function app.ct_safe_value(p_heading text, p_value text) returns text language sql immutable set search_path = '' as $$
  select case when app.ct_secret_heading(p_heading) then ''
              when coalesce(p_heading, '') ~* '(a?adh?a+r|\muid(ai)?\M)' and p_heading !~* 'name' then regexp_replace(coalesce(p_value, ''), '\d(?=(?:[ -]?\d){4})', 'X', 'g')
              else coalesce(p_value, '') end
$$;

create or replace function public.ct_import_open(p_kind text, p_source text, p_file text, p_total integer, p_headers jsonb, p_matching jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  if not app.ct_may(p_kind) then raise exception 'You cannot bring in this kind of file' using errcode = '42501'; end if;
  if jsonb_typeof(p_headers) <> 'array' or jsonb_array_length(p_headers) > 400 then raise exception 'The file has too many columns'; end if;
  insert into public.ct_import_run (school_id, kind, source, file_name, label, total, headers, matching)
  values (public.current_school_id(), p_kind, left(nullif(btrim(p_source), ''), 40), left(nullif(btrim(p_file), ''), 200),
          left('Import ' || p_kind, 160), greatest(coalesce(p_total, 0), 0), p_headers, p_matching)
  returning id into v;
  return v;
end $$;

-- one part of a file: the rows as received, what happened to each, and the extra details of the people in them.
-- Sending the same part again changes nothing.
create or replace function public.ct_import_keep(p_run bigint, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); r public.ct_import_run; v_new int; v_upd int; v_same int; v_err int; v_extra int := 0;
begin
  select * into r from public.ct_import_run where id = p_run and school_id = v_school and created_by = auth.uid();
  if r.id is null or not app.ct_may(r.kind) then raise exception 'You cannot add to this file' using errcode = '42501'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 1000 then raise exception 'Send at most 1000 rows at a time'; end if;

  insert into public.ct_import_file (run_id, line, school_id, raw, outcome, note)
  select p_run, (x ->> 'line')::int, v_school,
         coalesce((select jsonb_agg(app.ct_safe_value(r.headers ->> (c.i - 1)::int, c.v) order by c.i)
                     from jsonb_array_elements_text(x -> 'raw') with ordinality c(v, i)), '[]'::jsonb),
         x ->> 'outcome', left(nullif(x ->> 'note', ''), 1000)
    from jsonb_array_elements(p_rows) x
  on conflict (run_id, line) do update set raw = excluded.raw, outcome = excluded.outcome, note = excluded.note;

  with x as (
    select (e ->> 'line')::int line, e, left(coalesce(e ->> 'entry', ''), 100) entry
      from jsonb_array_elements(p_rows) e
     where jsonb_typeof(e -> 'extras') = 'array' and jsonb_typeof(e -> 'who') = 'object' and e ->> 'outcome' <> 'error'),
  who as (
    select x.line, x.entry, x.e,
           case when r.kind <> 'staff' then (select s.id from public.student s where s.school_id = v_school and upper(s.admission_no) = upper(btrim(x.e -> 'who' ->> 'admission_no')) limit 1) end student_id,
           case when r.kind = 'staff' then coalesce(
             (select s.id from public.staff s where s.school_id = v_school and upper(s.employee_code) = upper(btrim(x.e -> 'who' ->> 'employee_code')) limit 1),
             (select s.id from public.staff s where s.school_id = v_school and lower(s.email) = lower(btrim(x.e -> 'who' ->> 'email')) order by s.id limit 1),
             (select s.id from public.staff s where s.school_id = v_school and lower(s.full_name) = lower(btrim(x.e -> 'who' ->> 'full_name'))
                 and s.phone is not distinct from nullif(x.e -> 'who' ->> 'phone', '') order by s.id desc limit 1)) end staff_id
      from x),
  d as (
    select distinct on (w.student_id, w.staff_id, w.entry, h.heading) w.student_id, w.staff_id, w.entry, h.heading,
           left(app.ct_safe_value(h.heading, h.value), 4000) value, (h.restricted or app.ct_private_heading(h.heading)) restricted
      from who w cross join lateral (
        select left(btrim(i ->> 'heading'), 120) heading, btrim(i ->> 'value') value, coalesce((i ->> 'restricted')::boolean, false) restricted
          from jsonb_array_elements(w.e -> 'extras') i) h
     where (w.student_id is not null or w.staff_id is not null) and h.heading <> '' and h.value <> '' and not app.ct_secret_heading(h.heading)
     order by w.student_id, w.staff_id, w.entry, h.heading, w.line desc),
  -- a detail the office corrected or removed stays so until the earlier software's own value changes
  a as (
    insert into public.ct_extra as t (school_id, student_id, entry, heading, value, imported, restricted, run_id)
    select v_school, d.student_id, d.entry, d.heading, d.value, d.value, d.restricted, p_run from d where d.student_id is not null
    on conflict (student_id, entry, heading) where student_id is not null do update
      set value = excluded.value, imported = excluded.imported, restricted = t.restricted or excluded.restricted, removed = false, run_id = p_run, updated_at = now()
      where t.imported is distinct from excluded.imported
    returning 1),
  b as (
    insert into public.ct_extra as t (school_id, staff_id, entry, heading, value, imported, restricted, run_id)
    select v_school, d.staff_id, d.entry, d.heading, d.value, d.value, d.restricted, p_run from d where d.staff_id is not null
    on conflict (staff_id, entry, heading) where staff_id is not null do update
      set value = excluded.value, imported = excluded.imported, restricted = t.restricted or excluded.restricted, removed = false, run_id = p_run, updated_at = now()
      where t.imported is distinct from excluded.imported
    returning 1)
  select (select count(*) from a) + (select count(*) from b) into v_extra;

  select count(*) filter (where outcome = 'new'), count(*) filter (where outcome = 'update'), count(*) filter (where outcome = 'same'),
         count(*) filter (where outcome = 'error')
    into v_new, v_upd, v_same, v_err from public.ct_import_file where run_id = p_run;
  update public.ct_import_run set added = v_new, updated = v_upd, same = v_same, failed = v_err,
         label = left('Import ' || kind || ': ' || v_new || ' added, ' || v_upd || ' updated, ' || v_err || ' skipped', 160)
   where id = p_run;
  return jsonb_build_object('added', v_new, 'updated', v_upd, 'same', v_same, 'failed', v_err, 'extras', v_extra);
end $$;

create or replace function public._ct_import_log(p_kind text, p_source text, p_file text, p_total int, p_added int, p_updated int, p_failed int) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  if public.current_school_id() is null or app.my_staff_id() is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  -- a part of a larger file (ct_import_part): the file already has its own line
  select id into v from public.ct_import_run
   where id = nullif(current_setting('app.ct_run', true), '')::bigint and school_id = public.current_school_id() and kind = p_kind and created_by = auth.uid();
  if v is not null then return v; end if;
  insert into public.ct_import_run (school_id, kind, source, file_name, label, total, added, updated, failed)
  values (public.current_school_id(), left(p_kind, 40), left(nullif(btrim(p_source), ''), 40), left(nullif(btrim(p_file), ''), 200),
          left('Import ' || p_kind || ': ' || p_added || ' added, ' || p_updated || ' updated, ' || p_failed || ' skipped', 160),
          greatest(p_total, 0), greatest(p_added, 0), greatest(p_updated, 0), greatest(p_failed, 0))
  returning id into v;
  return v;
end $$;

create or replace function public.ct_import_part(p_run bigint, p_kind text, p_rows jsonb, p_source text default null, p_file text default null)
returns jsonb language plpgsql set search_path = '' as $$
declare v jsonb;
begin
  perform set_config('app.ct_run', coalesce(p_run::text, ''), true);
  v := public.ct_import(p_kind, p_rows, true, p_source, p_file);
  perform set_config('app.ct_run', '', true);
  return v;
end $$;

-- what has been brought in so far, for the kinds this person may bring in
create or replace function public.ct_import_summary() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(k.kind, k.n), '{}'::jsonb) from (
    select r.kind, greatest(sum(r.added), max(r.added + r.updated + r.same))::bigint n
      from public.ct_import_run r where r.school_id = public.current_school_id() group by r.kind
     having sum(r.added + r.updated + r.same) > 0) k
   where app.ct_may(k.kind)
$$;

create or replace function public.ct_extra_save(p_id bigint, p_value text) returns void
language plpgsql security definer set search_path = '' as $$
declare v text := btrim(coalesce(p_value, '')); e public.ct_extra;
begin
  if not coalesce(app.is_office(), false) then raise exception 'Only the office can change this' using errcode = '42501'; end if;
  select * into e from public.ct_extra where id = p_id and school_id = public.current_school_id() and not removed;
  if e.id is null then raise exception 'That detail is no longer there'; end if;
  if char_length(v) > 4000 then raise exception 'That is too long'; end if;
  if v = '' then update public.ct_extra set removed = true, updated_at = now() where id = e.id;
  else update public.ct_extra set value = app.ct_safe_value(e.heading, v), updated_at = now() where id = e.id;
  end if;
end $$;

create or replace function public.ct_map_save(p_kind text, p_source text, p_map jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.ct_may(p_kind) then raise exception 'You cannot bring in this kind of file' using errcode = '42501'; end if;
  insert into public.ct_import_map (school_id, kind, source, heading, target)
  select distinct on (left(m.key, 120)) public.current_school_id(), p_kind, left(coalesce(nullif(p_source, ''), 'generic'), 40), left(m.key, 120), left(m.value, 60)
    from jsonb_each_text(coalesce(p_map, '{}'::jsonb)) m where m.key <> '' and m.value <> '' limit 400
  on conflict (school_id, kind, source, heading) do update set target = excluded.target, updated_at = now()
    where public.ct_import_map.target is distinct from excluded.target;
end $$;

do $$ declare f text; begin
  foreach f in array array['public.ct_import_open(text,text,text,integer,jsonb,jsonb)', 'public.ct_import_keep(bigint,jsonb)',
    'public.ct_import_part(bigint,text,jsonb,text,text)', 'public.ct_import_summary()', 'public.ct_extra_save(bigint,text)', 'public.ct_map_save(text,text,jsonb)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
revoke all on function app.ct_private_heading(text), app.ct_secret_heading(text), app.ct_safe_value(text, text) from public, anon;
grant execute on function app.ct_private_heading(text), app.ct_secret_heading(text), app.ct_safe_value(text, text) to authenticated;

notify pgrst, 'reload schema';

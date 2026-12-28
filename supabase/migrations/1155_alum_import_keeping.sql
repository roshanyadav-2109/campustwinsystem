-- 1155: Eternity Alumni, moving from another software (owner, 27 Dec 2026): no column of an earlier list is lost.
--   alum.member_detail  a heading we have no field for, kept on the alumnus's record under its own heading
--   alum.kept_file      a file that was brought in: its headings and the matching used
--   alum.kept_row       every row as it was received, with what happened to it
--   alum.import_map     which heading goes to which field, remembered per organisation
-- Only additions. alum._import_core still does the matching and the writing; its arguments and results are unchanged.
-- A detail about identity, bank, salary, health, caste or income is for the alumni office admin only.
-- Aadhaar: only the last four digits are ever kept. Passwords are never kept.

create table if not exists alum.kept_file (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  file_name  text check (file_name is null or char_length(file_name) <= 200),
  headers    jsonb not null default '[]'::jsonb,
  matching   jsonb not null default '[]'::jsonb,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists kept_file_org on alum.kept_file (org_id, id desc);

create table if not exists alum.kept_row (
  org_id    uuid not null references core.organisation(id) on delete cascade,
  file_id   bigint not null references alum.kept_file(id) on delete cascade,
  line      integer not null,
  raw       jsonb not null default '[]'::jsonb,
  sig       text not null,
  member_id bigint references alum.member(id) on delete set null,
  outcome   text not null check (outcome in ('new', 'same', 'error')),
  note      text check (note is null or char_length(note) <= 1000),
  primary key (file_id, line)
);
create index if not exists kept_row_sig on alum.kept_row (org_id, sig);
create index if not exists kept_row_member on alum.kept_row (member_id);

create table if not exists alum.member_detail (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  member_id  bigint not null references alum.member(id) on delete cascade,
  heading    text not null check (char_length(heading) between 1 and 120),
  value      text not null check (char_length(value) <= 4000),
  imported   text not null check (char_length(imported) <= 4000),
  restricted boolean not null default false,
  removed    boolean not null default false,
  file_id    bigint references alum.kept_file(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (org_id, member_id, heading)
);
create index if not exists member_detail_member on alum.member_detail (member_id);

create table if not exists alum.import_map (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  heading    text not null check (char_length(heading) <= 120),
  target     text not null check (char_length(target) <= 60),
  updated_at timestamptz not null default now(),
  primary key (org_id, heading)
);

create or replace function alum._private_heading(p text) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p, '') ~* '(a?adh?a+r|\muid(ai)?\M|caste|categor|religion|minority|income|bpl|salary|\mctc\M|bank|account|a/c|ifsc|\mpan\M|passport|disab|medical|health|disease)'
$$;
create or replace function alum._safe_value(p_heading text, p_value text) returns text language sql immutable set search_path = '' as $$
  select case when coalesce(p_heading, '') ~* '(passw|\mpwd\M|\motp\M|\mcvv\M)' then ''
              when coalesce(p_heading, '') ~* '(a?adh?a+r|\muid(ai)?\M)' and coalesce(p_heading, '') !~* 'name'
                then regexp_replace(coalesce(p_value, ''), '\d(?=(?:[ -]?\d){4})', 'X', 'g')
              else coalesce(p_value, '') end
$$;

alter table alum.kept_file enable row level security;
alter table alum.kept_row enable row level security;
alter table alum.member_detail enable row level security;
alter table alum.import_map enable row level security;
do $$ declare t text; begin
  foreach t in array array['kept_file', 'kept_row', 'member_detail', 'import_map'] loop
    execute format('drop policy if exists org_scope on alum.%I', t);
    execute format('create policy org_scope on alum.%I as restrictive for all to authenticated using (org_id in (select alum.my_orgs())) with check (org_id in (select alum.my_orgs()))', t);
    execute format('drop policy if exists device_block on alum.%I', t);
    execute format('create policy device_block on alum.%I as restrictive for all to authenticated using ((select app.not_device())) with check ((select app.not_device()))', t);
    execute format('revoke all on alum.%I from public, anon, authenticated', t);
    execute format('grant select on alum.%I to authenticated', t);
    execute format('grant all on alum.%I to service_role', t);
    perform alum.attach_write_guard(('alum.' || t)::regclass);
  end loop;
end $$;

-- received files, rows and the remembered matching: the alumni office admin, who imports
do $$ declare t text; begin
  foreach t in array array['kept_file', 'kept_row', 'import_map'] loop
    execute format('drop policy if exists %1$s_read on alum.%1$I', t);
    execute format('create policy %1$s_read on alum.%1$I for select to authenticated using (alum._office_admin(org_id))', t);
  end loop;
end $$;
-- a kept detail: the office people who see that record (never the alumni themselves); a restricted one the office admin only
drop policy if exists member_detail_read on alum.member_detail;
create policy member_detail_read on alum.member_detail for select to authenticated
  using (not removed and not app.second_step_pending()
         and (alum._office_admin(org_id)
              or (not restricted and exists (select 1 from alum.member m where m.id = member_id and alum._member_ro(m.org_id, m.batch_year::integer)))));

-- a person whose data is erased leaves nothing behind here either
create or replace function alum._kept_erase() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from alum.member_detail where org_id = new.org_id and member_id = new.id;
  update alum.kept_row set raw = '[]'::jsonb, sig = '', note = 'Erased at the person''s request' where org_id = new.org_id and member_id = new.id;
  return null;
end $$;
drop trigger if exists kept_erase on alum.member;
create trigger kept_erase after update of erased_at on alum.member for each row
  when (new.erased_at is not null and old.erased_at is null) execute function alum._kept_erase();

create or replace function alum.import_file_open(p_org uuid, p_file text, p_headers jsonb, p_matching jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  if not alum._office_admin(p_org) then raise exception 'Only an alumni office admin can import records' using errcode = '42501'; end if;
  if not alum.writable(p_org) then raise exception 'The plan has ended; records can be read, not changed'; end if;
  if jsonb_typeof(p_headers) is distinct from 'array' or jsonb_array_length(p_headers) > 400 or jsonb_typeof(p_matching) is distinct from 'array' then
    raise exception 'The file has too many columns'; end if;
  insert into alum.kept_file (org_id, file_name, headers, matching) values (p_org, left(p_file, 200), p_headers, p_matching) returning id into v;
  return v;
end $$;

-- Up to 500 rows of an opened file. p_rows: [{line, raw: [..], v: {full_name, ...}, extras: [{heading, value}]}]
-- alum._import_core adds and fills records as before. Extra columns go only to the record the row itself went to, and for a
-- record already here only when the name agrees. A row without email or roll number that was brought in before is not added
-- again. Sending the same rows again changes nothing.
create or replace function alum.import_keep(p_file bigint, p_rows jsonb, p_product text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare f alum.kept_file; r jsonb; v_core jsonb; v_ids bigint[]; v_details int := 0; v_already int; v_errors jsonb; v_errc int; v_new int;
begin
  select * into f from alum.kept_file where id = p_file;
  if f.id is null or f.created_by is distinct from auth.uid() or not alum._office_admin(f.org_id) then
    raise exception 'You cannot add to this file' using errcode = '42501'; end if;
  if not alum.writable(f.org_id) then raise exception 'The plan has ended; records can be read, not changed'; end if;
  if p_product is not null and p_product !~ '^[a-z][a-z0-9_]{1,39}$' then raise exception 'source_product must be a short lower-case name'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 or jsonb_array_length(p_rows) = 0 then
    raise exception 'Send between 1 and 500 rows at a time'; end if;

  drop table if exists pg_temp.alum_keep;
  create temp table alum_keep on commit drop as
  select (x ->> 'line')::int line, x, z.raw, md5(f.headers::text || z.raw::text) sig,
         null::int ord, null::bigint member_id, null::text err, null::text outcome, null::text note
    from jsonb_array_elements(p_rows) x
   cross join lateral (
     select coalesce(jsonb_agg(alum._safe_value(f.headers ->> (c.i - 1)::int, c.v) order by c.i), '[]'::jsonb) raw
       from jsonb_array_elements_text(x -> 'raw') with ordinality c(v, i)) z;

  -- brought in before and nothing else could recognise it: leave it where it is
  update pg_temp.alum_keep k set member_id = o.member_id, outcome = 'same'
    from (select distinct on (kr.sig) kr.sig, kr.member_id from alum.kept_row kr
           join alum.member m on m.id = kr.member_id and m.merged_into is null
          where kr.org_id = f.org_id and kr.sig <> '' order by kr.sig, kr.file_id desc) o
   where k.sig = o.sig and p_product is null
     and coalesce(btrim(k.x -> 'v' ->> 'email'), '') = ''
     and (coalesce(btrim(k.x -> 'v' ->> 'roll_number'), '') = '' or coalesce(btrim(k.x -> 'v' ->> 'batch_year'), '') = '');
  update pg_temp.alum_keep k set ord = n.ord
    from (select line, row_number() over (order by line)::int ord from pg_temp.alum_keep where outcome is null) n
   where k.line = n.line;

  select jsonb_agg(coalesce(k.x -> 'v', '{}'::jsonb) order by k.ord) into r from pg_temp.alum_keep k where k.ord is not null;
  if r is not null then
    v_core := alum._import_core(f.org_id, p_product, r, p_product is not null, true);
    select coalesce(array_agg(t::bigint), '{}') into v_ids from jsonb_array_elements_text(v_core -> 'ids') t;
    update pg_temp.alum_keep k set err = i.err, member_id = i.mid, outcome = case when i.err is not null then 'error' when i.mid is null then 'new' else 'same' end
      from pg_temp._imp i where i.ord = k.ord;
    -- the rows that made a new record: the record this call made with exactly those values
    with rows as (
      select k.line, i.full_name, i.email, i.batch_year, i.programme, i.roll_number, i.phone, i.company, i.job_title, i.city, coalesce(i.country, 'India') country, i.campus,
             row_number() over (partition by i.full_name, i.email, i.batch_year, i.programme, i.roll_number, i.phone, i.company, i.job_title, i.city, i.country, i.campus order by k.line) n
        from pg_temp.alum_keep k join pg_temp._imp i on i.ord = k.ord where k.outcome = 'new'),
    made as (
      select m.id, m.full_name, m.email, m.batch_year, m.programme, m.roll_number, m.phone, m.company, m.job_title, m.city, m.country, m.campus,
             row_number() over (partition by m.full_name, m.email, m.batch_year, m.programme, m.roll_number, m.phone, m.company, m.job_title, m.city, m.country, m.campus order by m.id) n
        from alum.member m
       where m.org_id = f.org_id and m.id = any (v_ids) and m.id not in (select i.mid from pg_temp._imp i where i.mid is not null))
    update pg_temp.alum_keep k set member_id = made.id
      from rows join made on made.n = rows.n and
        (made.full_name, made.email, made.batch_year, made.programme, made.roll_number, made.phone, made.company, made.job_title, made.city, made.country, made.campus)
        is not distinct from
        (rows.full_name, rows.email, rows.batch_year, rows.programme, rows.roll_number, rows.phone, rows.company, rows.job_title, rows.city, rows.country, rows.campus)
     where k.line = rows.line;
  end if;

  update pg_temp.alum_keep k set note = 'The name differs from the record already here, so the other columns were not added to it', member_id = null
   where k.outcome = 'same' and k.ord is not null
     and not exists (select 1 from alum.member m where m.id = k.member_id and lower(btrim(m.full_name)) = lower(btrim(k.x -> 'v' ->> 'full_name')));

  insert into alum.kept_row (org_id, file_id, line, raw, sig, member_id, outcome, note)
  select f.org_id, f.id, k.line, k.raw, k.sig, k.member_id, k.outcome, coalesce(k.err, k.note) from pg_temp.alum_keep k
  on conflict (file_id, line) do nothing;

  with d as (
    select distinct on (k.member_id, h.heading) k.member_id, h.heading, left(alum._safe_value(h.heading, h.value), 4000) value
      from pg_temp.alum_keep k cross join lateral (
        select left(btrim(e ->> 'heading'), 120) heading, btrim(e ->> 'value') value
          from jsonb_array_elements(case when jsonb_typeof(k.x -> 'extras') = 'array' then k.x -> 'extras' else '[]'::jsonb end) e) h
     where k.err is null and k.member_id is not null and h.heading <> '' and h.value <> '' and alum._safe_value(h.heading, h.value) <> ''
       and exists (select 1 from alum.member m where m.id = k.member_id and m.erased_at is null)
     order by k.member_id, h.heading, k.line desc),
  -- a detail the office corrected or removed stays so until the earlier software's own value changes
  a as (
    insert into alum.member_detail as t (org_id, member_id, heading, value, imported, restricted, file_id)
    select f.org_id, d.member_id, d.heading, d.value, d.value, alum._private_heading(d.heading), f.id from d
    on conflict (org_id, member_id, heading) do update
      set value = excluded.value, imported = excluded.imported, removed = false, file_id = f.id, updated_at = now(),
          restricted = t.restricted or excluded.restricted
      where t.imported is distinct from excluded.imported
    returning 1)
  select count(*) into v_details from a;

  select count(*) filter (where ord is null), count(*) filter (where outcome = 'error'),
         coalesce(jsonb_agg(jsonb_build_object('row', line, 'reason', err) order by line) filter (where outcome = 'error'), '[]'::jsonb)
    into v_already, v_errc, v_errors from pg_temp.alum_keep;
  v_new := coalesce((v_core ->> 'inserted')::int, 0);
  return jsonb_build_object('inserted', v_new, 'updated', coalesce((v_core ->> 'updated')::int, 0),
    'skipped', coalesce((v_core ->> 'skipped')::int, 0) + v_already, 'error_count', v_errc, 'errors', v_errors, 'details', v_details);
end $$;

-- One Save for the extra details of one alumnus. p_values: {"<detail id>": "new value"}; an empty value removes it.
create or replace function alum.member_detail_save(p_org uuid, p_member bigint, p_values jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare r alum.member_detail; v text; n int := 0; v_name text;
begin
  select full_name into v_name from alum.member where id = p_member and org_id = p_org;
  if v_name is null or not alum._office_admin(p_org) then raise exception 'You cannot change these details' using errcode = '42501'; end if;
  for r in select * from alum.member_detail where org_id = p_org and member_id = p_member and not removed loop
    if not coalesce(p_values, '{}'::jsonb) ? r.id::text then continue; end if;
    v := btrim(coalesce(p_values ->> r.id::text, ''));
    if v = r.value then continue; end if;
    if char_length(v) > 4000 then raise exception 'That is too long'; end if;
    if v = '' then update alum.member_detail set removed = true, updated_at = now() where id = r.id;
    else update alum.member_detail set value = alum._safe_value(r.heading, v), updated_at = now() where id = r.id; end if;
    n := n + 1;
  end loop;
  if n > 0 then
    perform alum._log(p_org, 'change', 'changed', 'member_detail', p_member::text, v_name, null, null, null, jsonb_build_object('count', n));
  end if;
  return n;
end $$;

create or replace function alum.import_map_save(p_org uuid, p_map jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not alum._office_admin(p_org) then raise exception 'You cannot import this file' using errcode = '42501'; end if;
  insert into alum.import_map (org_id, heading, target)
  select distinct on (left(m.key, 120)) p_org, left(m.key, 120), left(m.value, 60)
    from jsonb_each_text(coalesce(p_map, '{}'::jsonb)) m where m.key <> '' and m.value <> '' limit 400
  on conflict (org_id, heading) do update set target = excluded.target, updated_at = now()
    where alum.import_map.target is distinct from excluded.target;
end $$;

do $$ declare f text; begin
  foreach f in array array['alum.import_file_open(uuid,text,jsonb,jsonb)', 'alum.import_keep(bigint,jsonb,text)',
    'alum.member_detail_save(uuid,bigint,jsonb)', 'alum.import_map_save(uuid,jsonb)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
revoke all on function alum._private_heading(text), alum._safe_value(text, text), alum._kept_erase() from public, anon, authenticated;

notify pgrst, 'reload schema';

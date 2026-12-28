-- 1154: Eternity Finance, moving from another software (owner, 27 Dec 2026): no column of an earlier file is lost.
--   fin.payer_detail  a heading we have no field for, kept on the student's record under its own heading
--   fin.kept_file     a file that was brought in: its headings, the matching used and (Tally) the file itself
--   fin.kept_row      every row as it was received, with what happened to it
--   fin.import_map    which heading goes to which field, remembered per organisation
-- Only additions. Existing students are never changed by an import; fin.add_payers does the adding, as before.
-- A detail about identity, bank, salary, health, caste or income is for those who see all fee records, not cashiers.
-- Aadhaar: only the last four digits are ever kept. Passwords are never kept.

create table if not exists fin.kept_file (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  kind       text not null check (kind in ('payers', 'vouchers', 'chart', 'parties', 'opening', 'tally')),
  file_name  text check (file_name is null or char_length(file_name) <= 200),
  headers    jsonb not null default '[]'::jsonb,
  matching   jsonb not null default '[]'::jsonb,
  batch_id   bigint,
  body       text check (body is null or char_length(body) <= 6000000),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, batch_id) references fin.import_batch (org_id, id) on delete cascade
);
create index if not exists kept_file_batch on fin.kept_file (batch_id);
create index if not exists kept_file_org on fin.kept_file (org_id, id desc);

create table if not exists fin.kept_row (
  org_id  uuid not null references core.organisation(id) on delete cascade,
  file_id bigint not null,
  line    integer not null,
  raw     jsonb not null default '[]'::jsonb,
  outcome text not null default 'kept' check (outcome in ('kept', 'new', 'same', 'error')),
  note    text check (note is null or char_length(note) <= 1000),
  primary key (file_id, line),
  foreign key (org_id, file_id) references fin.kept_file (org_id, id) on delete cascade
);

create table if not exists fin.payer_detail (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  payer_id   bigint not null,
  heading    text not null check (char_length(heading) between 1 and 120),
  value      text not null check (char_length(value) <= 4000),
  imported   text not null check (char_length(imported) <= 4000),
  restricted boolean not null default false,
  removed    boolean not null default false,
  file_id    bigint references fin.kept_file(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (org_id, payer_id, heading),
  foreign key (org_id, payer_id) references fin.payer (org_id, id) on delete cascade
);
create index if not exists payer_detail_payer on fin.payer_detail (payer_id);

create table if not exists fin.import_map (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  kind       text not null check (char_length(kind) <= 40),
  heading    text not null check (char_length(heading) <= 120),
  target     text not null check (char_length(target) <= 60),
  updated_at timestamptz not null default now(),
  primary key (org_id, kind, heading)
);

create or replace function fin._private_heading(p text) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p, '') ~* '(a?adh?a+r|\muid(ai)?\M|caste|categor|religion|minority|income|bpl|salary|\mctc\M|bank|account|a/c|ifsc|\mpan\M|passport|disab|medical|health|disease)'
$$;
create or replace function fin._safe_value(p_heading text, p_value text) returns text language sql immutable set search_path = '' as $$
  select case when coalesce(p_heading, '') ~* '(passw|\mpwd\M|\motp\M|\mcvv\M)' then ''
              when coalesce(p_heading, '') ~* '(a?adh?a+r|\muid(ai)?\M)' and coalesce(p_heading, '') !~* 'name'
                then regexp_replace(coalesce(p_value, ''), '\d(?=(?:[ -]?\d){4})', 'X', 'g')
              else coalesce(p_value, '') end
$$;

alter table fin.kept_file enable row level security;
alter table fin.kept_row enable row level security;
alter table fin.payer_detail enable row level security;
alter table fin.import_map enable row level security;
do $$ declare t text; begin
  foreach t in array array['kept_file', 'kept_row', 'payer_detail', 'import_map'] loop
    execute format('drop policy if exists device_block on fin.%I', t);
    execute format('create policy device_block on fin.%I as restrictive for all to authenticated using ((select app.not_device())) with check ((select app.not_device()))', t);
    execute format('revoke all on fin.%I from public, anon, authenticated', t);
    execute format('grant select on fin.%I to authenticated', t);
    execute format('grant all on fin.%I to service_role', t);
    perform fin.audit_attach(('fin.' || t)::regclass);
    perform fin.attach_write_guard(('fin.' || t)::regclass);
  end loop;
end $$;
grant usage, select on all sequences in schema fin to authenticated, service_role;

-- received files and remembered matching: the people who may import into the books (as fin.import_batch)
do $$ declare t text; begin
  foreach t in array array['kept_file', 'kept_row', 'import_map'] loop
    execute format('drop policy if exists %1$s_read on fin.%1$I', t);
    execute format('create policy %1$s_read on fin.%1$I for select to authenticated using (org_id = any ((select fin._orgs(''has_role:accountant''))::uuid[]))', t);
  end loop;
end $$;
-- a kept detail is read like the student (campus limits come through fin.payer); a restricted one not by cashiers
drop policy if exists payer_detail_read on fin.payer_detail;
create policy payer_detail_read on fin.payer_detail for select to authenticated
  using (not removed
         and (org_id = any ((select fin._orgs('_fee_all'))::uuid[]) or (not restricted and org_id = any ((select fin._orgs('_fee_read'))::uuid[])))
         and exists (select 1 from fin.payer p where p.id = payer_id));

create or replace function fin.import_may(p_org uuid, p_kind text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(case when p_kind = 'payers' then fin._fee_setup(p_org) else fin.has_role(p_org, 'accountant') end, false)
$$;

create or replace function fin.kept_open(p_org uuid, p_kind text, p_file text, p_headers jsonb, p_matching jsonb, p_batch bigint default null, p_body text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  if not fin.import_may(p_org, p_kind) then raise exception 'You cannot import this file' using errcode = '42501'; end if;
  if jsonb_typeof(p_headers) <> 'array' or jsonb_array_length(p_headers) > 400 or jsonb_typeof(p_matching) <> 'array' then
    raise exception 'The file has too many columns'; end if;
  if p_batch is not null and not exists (select 1 from fin.import_batch b where b.id = p_batch and b.org_id = p_org) then
    raise exception 'Import not found'; end if;
  perform set_config('fin.quiet', 'on', true);
  insert into fin.kept_file (org_id, kind, file_name, headers, matching, batch_id, body)
  values (p_org, p_kind, left(p_file, 200), p_headers, p_matching, p_batch, p_body) returning id into v;
  perform set_config('fin.quiet', '', true);
  return v;
end $$;

-- the rows of a file as received (vouchers and lists). p_rows: [{line, raw: [..]}]. Sending the same part again changes nothing.
create or replace function fin.kept_rows(p_file bigint, p_rows jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare f fin.kept_file; n int;
begin
  select * into f from fin.kept_file where id = p_file;
  if f.id is null or f.created_by is distinct from auth.uid() or not fin.import_may(f.org_id, f.kind) then
    raise exception 'You cannot add to this file' using errcode = '42501'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 1000 then raise exception 'Send at most 1000 rows at a time'; end if;
  perform set_config('fin.quiet', 'on', true);
  insert into fin.kept_row (org_id, file_id, line, raw)
  select f.org_id, f.id, (x ->> 'line')::int,
         coalesce((select jsonb_agg(fin._safe_value(f.headers ->> (c.i - 1)::int, c.v) order by c.i)
                     from jsonb_array_elements_text(x -> 'raw') with ordinality c(v, i)), '[]'::jsonb)
    from jsonb_array_elements(p_rows) x
  on conflict (file_id, line) do update set raw = excluded.raw;
  get diagnostics n = row_count;
  perform set_config('fin.quiet', '', true);
  return n;
end $$;

-- Students from a file, up to 500 rows at a time. A bad row is reported and left out; the others are added.
-- p_rows: [{line, raw: [..], admission_no, name, class_key, section, category, guardian_name, phone, email, extras: [{heading, value}]}]
-- An admission number that is already there with the same name is left as it is (its extra details are kept);
-- with another name it is refused, so nothing of one student lands on another.
create or replace function fin.import_payers(p_file bigint, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare f fin.kept_file; v_new jsonb; v_added int := 0; v_there int; v_failed int; v_errors jsonb; v_details int := 0;
begin
  select * into f from fin.kept_file where id = p_file;
  if f.id is null or f.kind <> 'payers' or f.created_by is distinct from auth.uid() or not fin._fee_setup(f.org_id) then
    raise exception 'You cannot add to this file' using errcode = '42501'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then raise exception 'Send at most 500 rows at a time'; end if;

  drop table if exists pg_temp.fin_imp;
  create temp table fin_imp on commit drop as
  select (x ->> 'line')::int line, x, btrim(coalesce(x ->> 'admission_no', '')) adm, btrim(coalesce(x ->> 'name', '')) nm,
         null::text err, false have, null::bigint payer_id
    from jsonb_array_elements(p_rows) x;

  update pg_temp.fin_imp i set err = case
    when i.adm = '' then 'Admission number is missing'
    when i.nm = '' then 'Name is missing'
    when char_length(i.adm) > 40 then 'Admission number is longer than 40 characters'
    when char_length(i.nm) > 120 then 'Name is longer than 120 characters'
    when char_length(btrim(coalesce(i.x ->> 'class_key', ''))) > 80 then 'Class is longer than 80 characters'
    when char_length(btrim(coalesce(i.x ->> 'section', ''))) > 40 then 'Section is longer than 40 characters'
    when char_length(btrim(coalesce(i.x ->> 'category', ''))) > 60 then 'Category is longer than 60 characters'
    when char_length(btrim(coalesce(i.x ->> 'guardian_name', ''))) > 120 then 'Guardian name is longer than 120 characters'
    when char_length(btrim(coalesce(i.x ->> 'phone', ''))) > 20 then 'Phone is longer than 20 characters'
    when btrim(coalesce(i.x ->> 'email', '')) <> '' and btrim(i.x ->> 'email') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then 'Email does not look right'
  end where true;
  -- the same admission number again in this part, or in an earlier part of this file
  update pg_temp.fin_imp i set err = 'Admission number appears more than once in the file'
   where i.err is null and exists (select 1 from pg_temp.fin_imp o where o.adm = i.adm and o.err is null and o.line < i.line);
  update pg_temp.fin_imp i set payer_id = p.id, have = true,
         err = case when lower(btrim(p.name)) <> lower(i.nm) then 'This admission number belongs to another student (' || p.name || ')' end
    from fin.payer p where i.err is null and p.org_id = f.org_id and p.admission_no = i.adm;
  -- add_payers names the books party "name (number)", which must be free
  update pg_temp.fin_imp i set err = 'A customer with this name and number is already in the books'
   where i.err is null and not i.have
     and exists (select 1 from fin.party q where q.org_id = f.org_id and q.name = left(i.nm, 110) || ' (' || i.adm || ')');

  select jsonb_agg(jsonb_build_object('admission_no', i.adm, 'name', i.nm, 'class_key', i.x ->> 'class_key', 'section', i.x ->> 'section',
           'category', i.x ->> 'category', 'guardian_name', i.x ->> 'guardian_name', 'phone', i.x ->> 'phone', 'email', btrim(i.x ->> 'email')) order by i.line)
    into v_new from pg_temp.fin_imp i where i.err is null and not i.have;
  if v_new is not null then v_added := fin.add_payers(f.org_id, v_new); end if;
  update pg_temp.fin_imp i set payer_id = p.id from fin.payer p
   where i.err is null and i.payer_id is null and p.org_id = f.org_id and p.admission_no = i.adm;

  perform set_config('fin.quiet', 'on', true);
  insert into fin.kept_row (org_id, file_id, line, raw, outcome, note)
  select f.org_id, f.id, i.line,
         coalesce((select jsonb_agg(fin._safe_value(f.headers ->> (c.i - 1)::int, c.v) order by c.i)
                     from jsonb_array_elements_text(i.x -> 'raw') with ordinality c(v, i)), '[]'::jsonb),
         case when i.err is not null then 'error' when i.have then 'same' else 'new' end, i.err
    from pg_temp.fin_imp i
  on conflict (file_id, line) do nothing;

  with d as (
    select distinct on (i.payer_id, h.heading) i.payer_id, h.heading, left(fin._safe_value(h.heading, h.value), 4000) value
      from pg_temp.fin_imp i cross join lateral (
        select left(btrim(e ->> 'heading'), 120) heading, btrim(e ->> 'value') value
          from jsonb_array_elements(case when jsonb_typeof(i.x -> 'extras') = 'array' then i.x -> 'extras' else '[]'::jsonb end) e) h
     where i.err is null and i.payer_id is not null and h.heading <> '' and h.value <> '' and fin._safe_value(h.heading, h.value) <> ''
       and (f.org_id <> all (fin._campus_limited()) or fin._payer_campus_ok(f.org_id, i.payer_id, fin._campus_keys()))
     order by i.payer_id, h.heading, i.line desc),
  a as (
    insert into fin.payer_detail as t (org_id, payer_id, heading, value, imported, restricted, file_id)
    select f.org_id, d.payer_id, d.heading, d.value, d.value, fin._private_heading(d.heading), f.id from d
    on conflict (org_id, payer_id, heading) do update
      set value = excluded.value, imported = excluded.imported, removed = false, file_id = f.id, updated_at = now(),
          restricted = t.restricted or excluded.restricted
      where t.imported is distinct from excluded.imported
    returning 1)
  select count(*) into v_details from a;
  perform set_config('fin.quiet', '', true);

  select count(*) filter (where err is null and have), count(*) filter (where err is not null),
         coalesce(jsonb_agg(jsonb_build_object('row', line, 'message', err) order by line) filter (where err is not null), '[]'::jsonb)
    into v_there, v_failed, v_errors from pg_temp.fin_imp;
  return jsonb_build_object('added', v_added, 'there', v_there, 'failed', v_failed, 'errors', v_errors, 'details', v_details);
end $$;

-- One Save for the details of one student. p_values: {"<detail id>": "new value"}; an empty value removes it.
create or replace function fin.payer_detail_save(p_org uuid, p_payer bigint, p_values jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare r fin.payer_detail; v text; n int := 0;
begin
  if not fin._fee_setup(p_org) or not exists (select 1 from fin.payer p where p.id = p_payer and p.org_id = p_org)
     or not (p_org <> all (fin._campus_limited()) or fin._payer_campus_ok(p_org, p_payer, fin._campus_keys())) then
    raise exception 'You cannot change these details' using errcode = '42501'; end if;
  for r in select * from fin.payer_detail where org_id = p_org and payer_id = p_payer and not removed loop
    if not coalesce(p_values, '{}'::jsonb) ? r.id::text then continue; end if;
    v := btrim(coalesce(p_values ->> r.id::text, ''));
    if v = r.value then continue; end if;
    if char_length(v) > 4000 then raise exception 'That is too long'; end if;
    if v = '' then update fin.payer_detail set removed = true, updated_at = now() where id = r.id;
    else update fin.payer_detail set value = fin._safe_value(r.heading, v), updated_at = now() where id = r.id; end if;
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function fin.import_map_save(p_org uuid, p_kind text, p_map jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not fin.import_may(p_org, case when p_kind = 'payers' then 'payers' else 'vouchers' end) then
    raise exception 'You cannot import this file' using errcode = '42501'; end if;
  perform set_config('fin.quiet', 'on', true);
  insert into fin.import_map (org_id, kind, heading, target)
  select distinct on (left(m.key, 120)) p_org, left(p_kind, 40), left(m.key, 120), left(m.value, 60)
    from jsonb_each_text(coalesce(p_map, '{}'::jsonb)) m where m.key <> '' and m.value <> '' limit 400
  on conflict (org_id, kind, heading) do update set target = excluded.target, updated_at = now()
    where fin.import_map.target is distinct from excluded.target;
  perform set_config('fin.quiet', '', true);
end $$;

do $$ declare f text; begin
  foreach f in array array['fin.import_may(uuid,text)', 'fin.kept_open(uuid,text,text,jsonb,jsonb,bigint,text)', 'fin.kept_rows(bigint,jsonb)',
    'fin.import_payers(bigint,jsonb)', 'fin.payer_detail_save(uuid,bigint,jsonb)', 'fin.import_map_save(uuid,text,jsonb)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
revoke all on function fin._private_heading(text), fin._safe_value(text, text) from public, anon, authenticated;

notify pgrst, 'reload schema';

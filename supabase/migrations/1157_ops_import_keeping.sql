-- 1157: Eternity Operations, moving from another software (owner, 27 Dec 2026): no column of an earlier file is lost.
--   ops.kept_file    a library books, tags or store items file: its headings and the matching used
--   ops.kept_row     every row as it was received, with what happened to it
--   ops.kept_detail  a heading we have no field for, kept on the book, copy or item under its own heading
--   ops.import_map   which heading goes to which field, remembered per institution
-- Only additions. The existing imports still add the records; their arguments and results are unchanged.
-- Aadhaar: only the last four digits are ever kept. Passwords are never kept.

create table if not exists ops.kept_file (
  id         bigint generated always as identity primary key,
  school_id  bigint not null references public.school(id) on delete cascade,
  kind       text not null check (kind in ('books', 'tags', 'items')),
  unit_id    bigint not null references ops.ops_unit(id) on delete cascade,
  file_name  text check (file_name is null or char_length(file_name) <= 200),
  headers    jsonb not null default '[]'::jsonb,
  matching   jsonb not null default '[]'::jsonb,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists kept_file_unit on ops.kept_file (school_id, unit_id, kind, id desc);

create table if not exists ops.kept_row (
  school_id bigint not null references public.school(id) on delete cascade,
  file_id   bigint not null references ops.kept_file(id) on delete cascade,
  line      integer not null,
  raw       jsonb not null default '[]'::jsonb,
  note      text check (note is null or char_length(note) <= 1000),
  primary key (file_id, line)
);

create table if not exists ops.kept_detail (
  id         bigint generated always as identity primary key,
  school_id  bigint not null references public.school(id) on delete cascade,
  book_id    bigint references ops.library_book(id) on delete cascade,
  copy_id    bigint references ops.library_copy(id) on delete cascade,
  item_id    bigint references ops.inventory_item(id) on delete cascade,
  heading    text not null check (char_length(heading) between 1 and 120),
  value      text not null check (char_length(value) <= 4000),
  imported   text not null check (char_length(imported) <= 4000),
  removed    boolean not null default false,
  file_id    bigint references ops.kept_file(id) on delete set null,
  updated_at timestamptz not null default now(),
  check (num_nonnulls(book_id, copy_id, item_id) = 1),
  unique nulls not distinct (school_id, book_id, copy_id, item_id, heading)
);
create index if not exists kept_detail_book on ops.kept_detail (book_id) where book_id is not null;
create index if not exists kept_detail_copy on ops.kept_detail (copy_id) where copy_id is not null;
create index if not exists kept_detail_item on ops.kept_detail (item_id) where item_id is not null;

create table if not exists ops.import_map (
  school_id  bigint not null references public.school(id) on delete cascade,
  kind       text not null check (kind in ('books', 'tags', 'items')),
  heading    text not null check (char_length(heading) <= 120),
  target     text not null check (char_length(target) <= 60),
  updated_at timestamptz not null default now(),
  primary key (school_id, kind, heading)
);

create or replace function app._ops_safe_value(p_heading text, p_value text) returns text language sql immutable set search_path = '' as $$
  select case when coalesce(p_heading, '') ~* '(passw|\mpwd\M|\motp\M|\mcvv\M)' then ''
              when coalesce(p_heading, '') ~* '(a?adh?a+r|\muid(ai)?\M)' and coalesce(p_heading, '') !~* 'name'
                then regexp_replace(coalesce(p_value, ''), '\d(?=(?:[ -]?\d){4})', 'X', 'g')
              else coalesce(p_value, '') end
$$;

-- who may load a file for this branch or store (as the existing imports)
create or replace function app._ops_keep_may(p_unit bigint, p_kind text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(exists (select 1 from ops.ops_unit u where u.id = p_unit and u.school_id = public.current_school_id()
                            and u.kind = case when p_kind = 'items' then 'store' else 'library' end)
    and (app.ops_in_unit(p_unit, 'staff') or (p_kind = 'books' and app.is_library())), false)
$$;
-- who may see the details of a record (p_min viewer) or change them (staff): the staff of its branch or store
create or replace function app._ops_detail_may(p_book bigint, p_copy bigint, p_item bigint, p_min text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(case
    when p_book is not null then exists (select 1 from ops.library_book b where b.id = p_book and b.school_id = public.current_school_id()
        and (app.is_library() or app.ops_in_unit(b.library_branch_id, p_min)))
    when p_copy is not null then exists (select 1 from ops.library_copy c where c.id = p_copy and c.school_id = public.current_school_id()
        and (app.is_library() or app.ops_in_unit(c.branch_unit_id, p_min)))
    when p_item is not null then exists (select 1 from ops.inventory_item i where i.id = p_item and i.school_id = public.current_school_id()
        and (app.is_office() or app.ops_in_unit(i.store_unit_id, p_min))) end, false)
$$;

alter table ops.kept_file enable row level security;
alter table ops.kept_row enable row level security;
alter table ops.kept_detail enable row level security;
alter table ops.import_map enable row level security;
do $$ declare t text; begin
  foreach t in array array['kept_file', 'kept_row', 'kept_detail', 'import_map'] loop
    execute format('drop policy if exists tenant_isolation on ops.%I', t);
    execute format('create policy tenant_isolation on ops.%I as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('drop policy if exists device_block on ops.%I', t);
    execute format('create policy device_block on ops.%I as restrictive for all to authenticated using ((select app.not_device())) with check ((select app.not_device()))', t);
    execute format('revoke all on ops.%I from public, anon, authenticated', t);
    execute format('grant select on ops.%I to authenticated', t);
    execute format('grant all on ops.%I to service_role', t);
  end loop;
end $$;

drop policy if exists kept_file_read on ops.kept_file;
create policy kept_file_read on ops.kept_file for select to authenticated using (app._ops_keep_may(unit_id, kind));
drop policy if exists kept_row_read on ops.kept_row;
create policy kept_row_read on ops.kept_row for select to authenticated
  using (exists (select 1 from ops.kept_file f where f.id = file_id));
drop policy if exists kept_detail_read on ops.kept_detail;
create policy kept_detail_read on ops.kept_detail for select to authenticated
  using (not removed and app._ops_detail_may(book_id, copy_id, item_id, 'viewer'));
drop policy if exists import_map_read on ops.import_map;
create policy import_map_read on ops.import_map for select to authenticated
  using ((select app.is_library() or cardinality(app.my_ops_unit_ids('staff')) > 0));

create or replace function public.ops_import_open(p_unit bigint, p_kind text, p_file text, p_headers jsonb, p_matching jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  if not app._ops_keep_may(p_unit, p_kind) then raise exception 'You do not work at this branch or store' using errcode = '42501'; end if;
  if jsonb_typeof(p_headers) is distinct from 'array' or jsonb_array_length(p_headers) > 400 or jsonb_typeof(p_matching) is distinct from 'array' then
    raise exception 'The file has too many columns'; end if;
  perform set_config('audit.quiet', 'on', true);
  insert into ops.kept_file (school_id, kind, unit_id, file_name, headers, matching)
  values (public.current_school_id(), p_kind, p_unit, left(p_file, 200), p_headers, p_matching) returning id into v;
  return v;
end $$;

-- After the records were added: the rows as received, and the extra columns on the record each row is about.
-- p_rows (up to 500): [{line, raw: [..], saved: true|false, note, accession, title, name, tag, barcode, copy_no, extras: [{heading, value}]}]
-- A book: the accession number, in this branch, with the same title. A copy: the accession number with its tag, barcode or
-- copy number. An item: the name in this store. Sending the same rows again changes nothing.
create or replace function public.ops_import_keep(p_file bigint, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare f ops.kept_file; v_details int := 0;
begin
  select * into f from ops.kept_file where id = p_file;
  if f.id is null or f.school_id is distinct from public.current_school_id() or f.created_by is distinct from auth.uid()
     or not app._ops_keep_may(f.unit_id, f.kind) then
    raise exception 'You cannot add to this file' using errcode = '42501'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then raise exception 'Send at most 500 rows at a time'; end if;
  perform set_config('audit.quiet', 'on', true);

  drop table if exists pg_temp.ops_keep;
  create temp table ops_keep on commit drop as
  select (x ->> 'line')::int line, x, coalesce((x ->> 'saved')::boolean, false) saved, null::bigint book_id, null::bigint copy_id, null::bigint item_id, null::text note
    from jsonb_array_elements(p_rows) x;

  if f.kind = 'books' then
    update pg_temp.ops_keep k set
      book_id = case when b.library_branch_id = f.unit_id and lower(btrim(b.title)) = lower(btrim(k.x ->> 'title')) then b.id end,
      note = case when b.library_branch_id is distinct from f.unit_id then 'This accession number is in another branch, so the other columns were not added'
                  when lower(btrim(b.title)) <> lower(btrim(k.x ->> 'title')) then 'The title differs from the book already here, so the other columns were not added to it' end
      from ops.library_book b where k.saved and b.school_id = f.school_id and b.accession_no = left(btrim(k.x ->> 'accession'), 40);
  elsif f.kind = 'items' then
    update pg_temp.ops_keep k set item_id = i.id from ops.inventory_item i
     where k.saved and i.school_id = f.school_id and i.store_unit_id = f.unit_id and lower(i.name) = lower(left(btrim(k.x ->> 'name'), 80));
  else
    update pg_temp.ops_keep k set copy_id = (
      select c.id from ops.library_copy c join ops.library_book b on b.id = c.book_id
       where c.school_id = f.school_id and c.branch_unit_id = f.unit_id and b.accession_no = left(btrim(k.x ->> 'accession'), 60)
         and case
           when coalesce(k.x ->> 'tag', '') <> '' then c.rfid_tag = left(upper(regexp_replace(k.x ->> 'tag', '\s', '', 'g')), 64)
           when coalesce(k.x ->> 'barcode', '') <> '' then c.barcode = left(btrim(k.x ->> 'barcode'), 64)
           else c.copy_no::text = k.x ->> 'copy_no' end
       limit 1)
     where k.saved;
  end if;

  insert into ops.kept_row (school_id, file_id, line, raw, note)
  select f.school_id, f.id, k.line,
         coalesce((select jsonb_agg(app._ops_safe_value(f.headers ->> (c.i - 1)::int, c.v) order by c.i)
                     from jsonb_array_elements_text(k.x -> 'raw') with ordinality c(v, i)), '[]'::jsonb),
         left(coalesce(nullif(k.x ->> 'note', ''), k.note), 1000)
    from pg_temp.ops_keep k
  on conflict (file_id, line) do nothing;

  with d as (
    select distinct on (k.book_id, k.copy_id, k.item_id, h.heading) k.book_id, k.copy_id, k.item_id, h.heading,
           left(app._ops_safe_value(h.heading, h.value), 4000) value
      from pg_temp.ops_keep k cross join lateral (
        select left(btrim(e ->> 'heading'), 120) heading, btrim(e ->> 'value') value
          from jsonb_array_elements(case when jsonb_typeof(k.x -> 'extras') = 'array' then k.x -> 'extras' else '[]'::jsonb end) e) h
     where num_nonnulls(k.book_id, k.copy_id, k.item_id) = 1 and h.heading <> '' and h.value <> '' and app._ops_safe_value(h.heading, h.value) <> ''
     order by k.book_id, k.copy_id, k.item_id, h.heading, k.line desc),
  -- a detail the staff corrected or removed stays so until the earlier software's own value changes
  a as (
    insert into ops.kept_detail as t (school_id, book_id, copy_id, item_id, heading, value, imported, file_id)
    select f.school_id, d.book_id, d.copy_id, d.item_id, d.heading, d.value, d.value, f.id from d
    on conflict (school_id, book_id, copy_id, item_id, heading) do update
      set value = excluded.value, imported = excluded.imported, removed = false, file_id = f.id, updated_at = now()
      where t.imported is distinct from excluded.imported
    returning 1)
  select count(*) into v_details from a;
  return jsonb_build_object('details', v_details);
end $$;

-- One Save for the extra details of one record. p_values: {"<detail id>": "new value"}; an empty value removes it.
create or replace function public.ops_detail_save(p_kind text, p_record bigint, p_values jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare r ops.kept_detail; v text; n int := 0;
  v_book bigint := case when p_kind = 'book' then p_record end; v_copy bigint := case when p_kind = 'copy' then p_record end;
  v_item bigint := case when p_kind = 'item' then p_record end;
begin
  if not app._ops_detail_may(v_book, v_copy, v_item, 'staff') then raise exception 'You cannot change these details' using errcode = '42501'; end if;
  for r in select * from ops.kept_detail d where d.school_id = public.current_school_id() and not d.removed
              and d.book_id is not distinct from v_book and d.copy_id is not distinct from v_copy and d.item_id is not distinct from v_item loop
    if not coalesce(p_values, '{}'::jsonb) ? r.id::text then continue; end if;
    v := btrim(coalesce(p_values ->> r.id::text, ''));
    if v = r.value then continue; end if;
    if char_length(v) > 4000 then raise exception 'That is too long'; end if;
    if v = '' then update ops.kept_detail set removed = true, updated_at = now() where id = r.id;
    else update ops.kept_detail set value = app._ops_safe_value(r.heading, v), updated_at = now() where id = r.id; end if;
    n := n + 1;
  end loop;
  if n > 0 then
    perform app.ops_audit_write(case when p_kind = 'item' then 'inventory' else 'library' end, null, 'changed', p_kind, p_record::text, null, jsonb_build_object('count', n));
  end if;
  return n;
end $$;

create or replace function public.ops_import_map_save(p_unit bigint, p_kind text, p_map jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app._ops_keep_may(p_unit, p_kind) then raise exception 'You cannot import this file' using errcode = '42501'; end if;
  perform set_config('audit.quiet', 'on', true);
  insert into ops.import_map (school_id, kind, heading, target)
  select distinct on (left(m.key, 120)) public.current_school_id(), p_kind, left(m.key, 120), left(m.value, 60)
    from jsonb_each_text(coalesce(p_map, '{}'::jsonb)) m where m.key <> '' and m.value <> '' limit 400
  on conflict (school_id, kind, heading) do update set target = excluded.target, updated_at = now()
    where ops.import_map.target is distinct from excluded.target;
end $$;

do $$ declare f text; begin
  foreach f in array array['public.ops_import_open(bigint,text,text,jsonb,jsonb)', 'public.ops_import_keep(bigint,jsonb)',
    'public.ops_detail_save(text,bigint,jsonb)', 'public.ops_import_map_save(bigint,text,jsonb)',
    'app._ops_keep_may(bigint,text)', 'app._ops_detail_may(bigint,bigint,bigint,text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
revoke all on function app._ops_safe_value(text, text) from public, anon, authenticated;

notify pgrst, 'reload schema';

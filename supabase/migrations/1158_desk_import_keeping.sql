-- 1158: Eternity Desk, moving from another software (owner, 27 Dec 2026): no column of an earlier file is lost.
--   desk.kept_file / kept_row  a file of old requests or old certificates: headings, matching and every row as received
--   desk.ticket_detail         a heading we have no field for, kept on the request under its own heading
--   desk.cert_detail           the same on a certificate of the register
--   desk.import_map            which heading goes to which field, remembered per organisation
-- Only additions. desk.import_stage, import_commit and cert_import still do the adding; their arguments and results are unchanged.
-- A detail about identity, bank, salary, health, caste or income is for the desk admin only.
-- Aadhaar: only the last four digits are ever kept. Passwords are never kept.

create table if not exists desk.kept_file (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  kind       text not null check (kind in ('tickets', 'certificates')),
  batch_id   bigint unique references desk.import_batch(id) on delete cascade,
  school_id  bigint references public.school(id) on delete cascade,
  file_name  text check (file_name is null or char_length(file_name) <= 200),
  headers    jsonb not null default '[]'::jsonb,
  matching   jsonb not null default '[]'::jsonb,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists kept_file_org on desk.kept_file (org_id, kind, id desc);

create table if not exists desk.kept_row (
  org_id         uuid not null references core.organisation(id) on delete cascade,
  file_id        bigint not null references desk.kept_file(id) on delete cascade,
  line           integer not null,
  row_no         integer not null,
  raw            jsonb not null default '[]'::jsonb,
  extras         jsonb not null default '[]'::jsonb,
  sig            text not null default '',
  ticket_id      bigint references desk.ticket(id) on delete set null,
  certificate_id bigint references public.certificate(id) on delete set null,
  note           text check (note is null or char_length(note) <= 1000),
  primary key (file_id, line)
);
create index if not exists kept_row_sig on desk.kept_row (org_id, sig);
create index if not exists kept_row_ticket on desk.kept_row (ticket_id);
create index if not exists kept_row_cert on desk.kept_row (certificate_id);

create table if not exists desk.ticket_detail (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  ticket_id bigint not null references desk.ticket(id) on delete cascade,
  heading    text not null check (char_length(heading) between 1 and 120),
  value      text not null check (char_length(value) <= 4000),
  imported   text not null check (char_length(imported) <= 4000),
  restricted boolean not null default false,
  removed    boolean not null default false,
  file_id    bigint references desk.kept_file(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (org_id, ticket_id, heading)
);
create index if not exists ticket_detail_ticket on desk.ticket_detail (ticket_id);

create table if not exists desk.cert_detail (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  certificate_id bigint not null references public.certificate(id) on delete cascade,
  heading    text not null check (char_length(heading) between 1 and 120),
  value      text not null check (char_length(value) <= 4000),
  imported   text not null check (char_length(imported) <= 4000),
  restricted boolean not null default false,
  removed    boolean not null default false,
  file_id    bigint references desk.kept_file(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (org_id, certificate_id, heading)
);
create index if not exists cert_detail_cert on desk.cert_detail (certificate_id);

create table if not exists desk.import_map (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  kind       text not null check (kind in ('tickets', 'certificates')),
  heading    text not null check (char_length(heading) <= 120),
  target     text not null check (char_length(target) <= 60),
  updated_at timestamptz not null default now(),
  primary key (org_id, kind, heading)
);

create or replace function desk._private_heading(p text) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p, '') ~* '(a?adh?a+r|\muid(ai)?\M|caste|reservation|religion|minority|income|bpl|salary|\mctc\M|bank|account|a/c|ifsc|\mpan\M|passport|disab|medical|health|disease)'
$$;
create or replace function desk._safe_value(p_heading text, p_value text) returns text language sql immutable set search_path = '' as $$
  select case when coalesce(p_heading, '') ~* '(passw|\mpwd\M|\motp\M|\mcvv\M)' then ''
              when coalesce(p_heading, '') ~* '(a?adh?a+r|\muid(ai)?\M)' and coalesce(p_heading, '') !~* 'name'
                then regexp_replace(coalesce(p_value, ''), '\d(?=(?:[ -]?\d){4})', 'X', 'g')
              else coalesce(p_value, '') end
$$;
create or replace function desk._kept_raw(p_headers jsonb, p_raw jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(desk._safe_value(p_headers ->> (c.i - 1)::int, c.v) order by c.i), '[]'::jsonb)
    from jsonb_array_elements_text(p_raw) with ordinality c(v, i)
$$;

-- a certificate of this help desk's own campuses, for its staff
create or replace function desk._cert_detail_ok(p_org uuid, p_cert bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(desk.has_role(p_org, 'agent') and exists (select 1 from public.certificate c
           where c.id = p_cert and c.desk_org = p_org and c.school_id = any (desk._cert_campuses(p_org))), false)
$$;

create or replace function desk._kept_file_ok(p_org uuid, p_kind text, p_school bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(case when p_kind = 'tickets' then desk.has_role(p_org, 'desk_admin')
                       else desk.has_role(p_org, 'agent') and p_school = any (desk._cert_campuses(p_org)) end, false)
$$;

alter table desk.kept_file enable row level security;
alter table desk.kept_row enable row level security;
alter table desk.ticket_detail enable row level security;
alter table desk.cert_detail enable row level security;
alter table desk.import_map enable row level security;
do $$ declare t text; begin
  foreach t in array array['kept_file', 'kept_row', 'ticket_detail', 'cert_detail', 'import_map'] loop
    execute format('drop policy if exists org_scope on desk.%I', t);
    execute format('create policy org_scope on desk.%I as restrictive for all to authenticated using (org_id in (select desk.my_orgs())) with check (org_id in (select desk.my_orgs()))', t);
    execute format('drop policy if exists device_block on desk.%I', t);
    execute format('create policy device_block on desk.%I as restrictive for all to authenticated using ((select app.not_device())) with check ((select app.not_device()))', t);
    execute format('revoke all on desk.%I from public, anon, authenticated', t);
    execute format('grant select on desk.%I to authenticated', t);
    execute format('grant all on desk.%I to service_role', t);
    perform desk.attach_write_guard(('desk.' || t)::regclass);
  end loop;
end $$;

-- files and rows: old requests for the desk admin (who imports them); the certificate register for its staff
drop policy if exists kept_file_read on desk.kept_file;
create policy kept_file_read on desk.kept_file for select to authenticated using (desk._kept_file_ok(org_id, kind, school_id));
drop policy if exists kept_row_read on desk.kept_row;
create policy kept_row_read on desk.kept_row for select to authenticated
  using (exists (select 1 from desk.kept_file f where f.id = file_id));
drop policy if exists import_map_read on desk.import_map;
create policy import_map_read on desk.import_map for select to authenticated using (desk.has_role(org_id, 'agent'));
-- a kept detail is read by the staff who may see that request (never the person who raised it)
drop policy if exists ticket_detail_read on desk.ticket_detail;
create policy ticket_detail_read on desk.ticket_detail for select to authenticated
  using (not removed and desk.has_role(org_id, 'agent') and (not restricted or desk.has_role(org_id, 'desk_admin'))
         and exists (select 1 from desk.ticket t where t.id = ticket_id));
drop policy if exists cert_detail_read on desk.cert_detail;
create policy cert_detail_read on desk.cert_detail for select to authenticated
  using (not removed and (not restricted or desk.has_role(org_id, 'desk_admin')) and desk._cert_detail_ok(org_id, certificate_id));

-- Old requests, after the rows were staged and before they are imported. p_rows (up to 200):
-- [{line, row_no, raw: [..], extras: [{heading, value}]}]
create or replace function desk.import_keep_rows(p_batch bigint, p_file text, p_headers jsonb, p_matching jsonb, p_rows jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare b desk.import_batch; f desk.kept_file;
begin
  select * into b from desk.import_batch where id = p_batch;
  if b.id is null then raise exception 'Import not found'; end if;
  perform desk._import_head(b.org_id);
  if b.status not in ('staged', 'running') then raise exception 'This import is already finished or cancelled'; end if;
  if jsonb_typeof(p_headers) is distinct from 'array' or jsonb_array_length(p_headers) > 400 or jsonb_typeof(p_matching) is distinct from 'array' then
    raise exception 'The file has too many columns'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 600 then raise exception 'Send at most 600 rows at a time'; end if;
  insert into desk.kept_file (org_id, kind, batch_id, file_name, headers, matching)
  values (b.org_id, 'tickets', b.id, left(p_file, 200), p_headers, p_matching) on conflict (batch_id) do nothing;
  select * into f from desk.kept_file where batch_id = b.id;
  insert into desk.kept_row (org_id, file_id, line, row_no, raw, extras)
  select b.org_id, f.id, (x ->> 'line')::int, (x ->> 'row_no')::int, desk._kept_raw(f.headers, x -> 'raw'),
         case when jsonb_typeof(x -> 'extras') = 'array' then x -> 'extras' else '[]'::jsonb end
    from jsonb_array_elements(p_rows) x
  on conflict (file_id, line) do nothing;
  -- a row the check could not take keeps its reason, whether or not the import is run
  update desk.kept_row k set note = left(r.error, 1000) from desk.import_row r
   where k.file_id = f.id and r.batch_id = b.id and r.row_no = k.row_no and r.status = 'invalid';
  return f.id;
end $$;

-- After importing: the extra columns go to the request each row made, or (for one already imported) to that request only
-- when the subject agrees. Sending it again changes nothing.
create or replace function desk.import_attach(p_batch bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b desk.import_batch; f desk.kept_file; v_details int := 0;
begin
  select * into b from desk.import_batch where id = p_batch;
  if b.id is null then raise exception 'Import not found'; end if;
  perform desk._import_head(b.org_id);
  select * into f from desk.kept_file where batch_id = b.id;
  if f.id is null then return jsonb_build_object('details', 0); end if;

  update desk.kept_row k set ticket_id = r.ticket_id from desk.import_row r
   where k.file_id = f.id and r.batch_id = b.id and r.row_no = k.row_no and r.status = 'done';
  -- already imported before: found by the old request number, taken only when the subject is the same
  update desk.kept_row k set ticket_id = t.id from desk.import_row r, desk.ticket t
   where k.file_id = f.id and r.batch_id = b.id and r.row_no = k.row_no and r.status = 'duplicate' and k.ticket_id is null
     and t.org_id = b.org_id and t.source_product = b.source_product and t.source_ref = r.src_ref and not t.confidential
     and lower(btrim(t.subject)) = lower(btrim(coalesce(nullif(r.data ->> 'subject', ''), (
           select k.raw ->> (m.i - 1)::int from jsonb_array_elements_text(f.matching) with ordinality m(v, i) where m.v = 'subject' limit 1))));
  update desk.kept_row k set note = left(coalesce(r.error, case when r.status = 'duplicate' and k.ticket_id is null
           then 'A request with this old number is already here with another subject' end), 1000)
    from desk.import_row r where k.file_id = f.id and r.batch_id = b.id and r.row_no = k.row_no and r.status in ('invalid', 'failed', 'duplicate');

  with d as (
    select distinct on (k.ticket_id, h.heading) k.ticket_id, h.heading, left(desk._safe_value(h.heading, h.value), 4000) value
      from desk.kept_row k cross join lateral (
        select left(btrim(e ->> 'heading'), 120) heading, btrim(e ->> 'value') value from jsonb_array_elements(k.extras) e) h
     where k.file_id = f.id and k.ticket_id is not null and h.heading <> '' and h.value <> '' and desk._safe_value(h.heading, h.value) <> ''
     order by k.ticket_id, h.heading, k.line desc),
  -- a detail the desk corrected or removed stays so until the earlier software's own value changes
  a as (
    insert into desk.ticket_detail as t (org_id, ticket_id, heading, value, imported, restricted, file_id)
    select b.org_id, d.ticket_id, d.heading, d.value, d.value, desk._private_heading(d.heading), f.id from d
    on conflict (org_id, ticket_id, heading) do update
      set value = excluded.value, imported = excluded.imported, removed = false, file_id = f.id, updated_at = now(),
          restricted = t.restricted or excluded.restricted
      where t.imported is distinct from excluded.imported
    returning 1)
  select count(*) into v_details from a;
  -- the safe copy stays in the received row; the waiting details are no longer needed there
  update desk.kept_row set extras = '[]'::jsonb where file_id = f.id and ticket_id is not null;
  return jsonb_build_object('details', v_details);
end $$;

-- The old certificate register from a file. p_rows (up to 3000):
-- [{line, raw: [..], v: {admission_no, kind, number, issued_on}, extras: [{heading, value}]}]
-- desk.cert_import records them as before. A row brought in before (and its certificate still there) is not recorded again.
create or replace function desk.cert_import_keep(p_org uuid, p_school bigint, p_file text, p_headers jsonb, p_matching jsonb, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_file bigint; r jsonb; v_core jsonb; x record; v_stu bigint; v_on date; v_cert bigint; v_details int := 0; v_already int;
begin
  if not desk.has_role(p_org, 'agent') then raise exception 'Not allowed' using errcode = '42501'; end if;
  if not desk.writable(p_org) then raise exception 'This help desk is read-only now'; end if;
  if not (p_school = any (desk._cert_campuses(p_org))) then raise exception 'Choose one of your campuses' using errcode = '42501'; end if;
  if jsonb_typeof(p_headers) is distinct from 'array' or jsonb_array_length(p_headers) > 400 or jsonb_typeof(p_matching) is distinct from 'array' then
    raise exception 'The file has too many columns'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'There are no rows to import'; end if;
  if jsonb_array_length(p_rows) > 3000 then raise exception 'Import at most 3000 certificates at a time'; end if;

  drop table if exists pg_temp.desk_cert_keep;
  create temp table desk_cert_keep on commit drop as
  select (y ->> 'line')::int line, y, desk._kept_raw(p_headers, y -> 'raw') raw, null::text sig, null::bigint certificate_id, false before, null::text note
    from jsonb_array_elements(p_rows) y;
  update pg_temp.desk_cert_keep k set sig = md5(p_school::text || p_headers::text || k.raw::text) where true;
  update pg_temp.desk_cert_keep k set certificate_id = o.certificate_id, before = true
    from (select distinct on (kr.sig) kr.sig, kr.certificate_id from desk.kept_row kr
           where kr.org_id = p_org and kr.certificate_id is not null and kr.sig <> '' order by kr.sig, kr.file_id desc) o
   where k.sig = o.sig;

  select jsonb_agg(k.y -> 'v' order by k.line) into r from pg_temp.desk_cert_keep k where not k.before;
  if r is not null then v_core := desk.cert_import(p_org, p_school, r); end if;

  -- the certificate each row is about: the same student, kind, date and number
  for x in select * from pg_temp.desk_cert_keep where not before order by line loop
    v_stu := desk._cert_student(p_org, p_school, x.y -> 'v' ->> 'admission_no');
    begin v_on := (x.y -> 'v' ->> 'issued_on')::date; exception when others then v_on := null; end;
    select c.id into v_cert from public.certificate c
     where c.school_id = p_school and c.student_id = v_stu and c.source = 'imported' and c.desk_org = p_org
       and c.kind = x.y -> 'v' ->> 'kind' and c.issued_on = v_on
       and c.number is not distinct from left(nullif(btrim(coalesce(x.y -> 'v' ->> 'number', '')), ''), 40)
       and not exists (select 1 from pg_temp.desk_cert_keep z where z.certificate_id = c.id and c.number is null)
     order by c.id desc limit 1;
    update pg_temp.desk_cert_keep set certificate_id = v_cert,
           note = case when v_cert is null then case when v_stu is null then 'No student with this admission number'
                  else 'Not recorded: check the kind and date, or the number is already used' end end
     where line = x.line;
  end loop;

  insert into desk.kept_file (org_id, kind, school_id, file_name, headers, matching)
  values (p_org, 'certificates', p_school, left(p_file, 200), p_headers, p_matching) returning id into v_file;
  insert into desk.kept_row (org_id, file_id, line, row_no, raw, sig, certificate_id, note)
  select p_org, v_file, k.line, k.line, k.raw, k.sig, k.certificate_id, k.note from pg_temp.desk_cert_keep k
  on conflict (file_id, line) do nothing;

  with d as (
    select distinct on (k.certificate_id, h.heading) k.certificate_id, h.heading, left(desk._safe_value(h.heading, h.value), 4000) value
      from pg_temp.desk_cert_keep k cross join lateral (
        select left(btrim(e ->> 'heading'), 120) heading, btrim(e ->> 'value') value
          from jsonb_array_elements(case when jsonb_typeof(k.y -> 'extras') = 'array' then k.y -> 'extras' else '[]'::jsonb end) e) h
     where k.certificate_id is not null and h.heading <> '' and h.value <> '' and desk._safe_value(h.heading, h.value) <> ''
     order by k.certificate_id, h.heading, k.line desc),
  a as (
    insert into desk.cert_detail as t (org_id, certificate_id, heading, value, imported, restricted, file_id)
    select p_org, d.certificate_id, d.heading, d.value, d.value, desk._private_heading(d.heading), v_file from d
    on conflict (org_id, certificate_id, heading) do update
      set value = excluded.value, imported = excluded.imported, removed = false, file_id = v_file, updated_at = now(),
          restricted = t.restricted or excluded.restricted
      where t.imported is distinct from excluded.imported
    returning 1)
  select count(*) into v_details from a;

  select count(*) filter (where before) into v_already from pg_temp.desk_cert_keep;
  return jsonb_build_object('added', coalesce((v_core ->> 'added')::int, 0), 'already', v_already,
    'skipped', coalesce(v_core -> 'skipped', '[]'::jsonb), 'unknown', coalesce(v_core -> 'unknown', '[]'::jsonb), 'details', v_details, 'file', v_file);
end $$;

-- One Save for the extra details of one record. p_values: {"<detail id>": "new value"}; an empty value removes it.
create or replace function desk.detail_save(p_org uuid, p_kind text, p_record bigint, p_values jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; v text; n int := 0; v_admin boolean := desk.has_role(p_org, 'desk_admin');
begin
  if not desk.writable(p_org) then raise exception 'This help desk is read-only now'; end if;
  if p_kind = 'ticket' then
    if not exists (select 1 from desk.ticket t where t.id = p_record and t.org_id = p_org and desk.has_role(p_org, 'agent')
                     and desk.can_see_ticket(t.org_id, t.confidential, t.team_id, t.assignee_id, t.id)
                     and (t.org_id <> all (desk._campus_limited()) or t.assignee_id = auth.uid() or t.created_by = auth.uid()
                          or t.org_id::text || ':' || t.campus_id = any (desk._campus_keys()))) then
      raise exception 'You cannot change these details' using errcode = '42501'; end if;
  elsif p_kind = 'certificate' then
    if not desk._cert_detail_ok(p_org, p_record) then raise exception 'You cannot change these details' using errcode = '42501'; end if;
  else raise exception 'You cannot change these details' using errcode = '42501'; end if;
  for r in
    select 't' src, d.id, d.heading, d.value, d.restricted from desk.ticket_detail d where p_kind = 'ticket' and d.org_id = p_org and d.ticket_id = p_record and not d.removed
    union all
    select 'c', d.id, d.heading, d.value, d.restricted from desk.cert_detail d where p_kind = 'certificate' and d.org_id = p_org and d.certificate_id = p_record and not d.removed
  loop
    if not coalesce(p_values, '{}'::jsonb) ? r.id::text or (r.restricted and not v_admin) then continue; end if;
    v := btrim(coalesce(p_values ->> r.id::text, ''));
    if v = r.value then continue; end if;
    if char_length(v) > 4000 then raise exception 'That is too long'; end if;
    if r.src = 't' then
      update desk.ticket_detail set removed = (v = ''), value = case when v = '' then value else desk._safe_value(r.heading, v) end, updated_at = now() where id = r.id;
    else
      update desk.cert_detail set removed = (v = ''), value = case when v = '' then value else desk._safe_value(r.heading, v) end, updated_at = now() where id = r.id;
    end if;
    n := n + 1;
  end loop;
  if n > 0 then
    perform desk._log(p_org, 'change', 'changed', p_kind || '_detail', p_record::text, 'Details from earlier software', null, null, null, jsonb_build_object('count', n));
  end if;
  return n;
end $$;

create or replace function desk.import_map_save(p_org uuid, p_kind text, p_map jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not desk.has_role(p_org, case when p_kind = 'tickets' then 'desk_admin' else 'agent' end) then
    raise exception 'You cannot import this file' using errcode = '42501'; end if;
  insert into desk.import_map (org_id, kind, heading, target)
  select distinct on (left(m.key, 120)) p_org, p_kind, left(m.key, 120), left(m.value, 60)
    from jsonb_each_text(coalesce(p_map, '{}'::jsonb)) m where m.key <> '' and m.value <> '' limit 400
  on conflict (org_id, kind, heading) do update set target = excluded.target, updated_at = now()
    where desk.import_map.target is distinct from excluded.target;
end $$;

do $$ declare f text; begin
  foreach f in array array['desk.import_keep_rows(bigint,text,jsonb,jsonb,jsonb)', 'desk.import_attach(bigint)',
    'desk.cert_import_keep(uuid,bigint,text,jsonb,jsonb,jsonb)', 'desk.detail_save(uuid,text,bigint,jsonb)', 'desk.import_map_save(uuid,text,jsonb)',
    'desk._cert_detail_ok(uuid,bigint)', 'desk._kept_file_ok(uuid,text,bigint)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
revoke all on function desk._private_heading(text), desk._safe_value(text, text), desk._kept_raw(jsonb, jsonb) from public, anon, authenticated;

notify pgrst, 'reload schema';

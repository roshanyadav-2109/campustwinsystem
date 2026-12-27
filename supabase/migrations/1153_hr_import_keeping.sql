-- 1153: Eternity HR, moving from another software (owner, 27 Dec 2026): no column of an earlier file is lost.
--   hr.employee_detail   a heading we have no field for, kept on the person's record under its own heading
--   hr.import_file       every row of a file as it was received, with what happened to it
--   hr.import_map        which heading goes to which field, remembered per organisation
--   hr.import_job        new nullable columns: kind, the file's headings and the matching used
-- Only additions. No existing function, rule or column changes.
-- Who reads a kept detail follows who reads that kind of field today:
--   open    the people who keep employee records, and the person
--   private identity, caste, income, health: hr.can_read_private
--   secret  bank, PAN, passport: hr.can_reveal
--   pay     salary and tax figures: hr.can_see_pay
-- Aadhaar: only the last four digits are ever kept. Passwords are never kept. In the kept rows the columns that went to
-- PAN, bank account and IFSC keep their last four characters (the full values are already on the record, encrypted).

alter table hr.import_job add column if not exists kind text;
alter table hr.import_job add column if not exists headers jsonb;
alter table hr.import_job add column if not exists matching jsonb;

create table if not exists hr.import_file (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  job_id     bigint not null references hr.import_job(id) on delete cascade,
  line       integer not null,
  kind       text not null check (kind in ('employees', 'opening')),
  raw        jsonb not null default '[]'::jsonb,
  outcome    text not null check (outcome in ('saved', 'error')),
  note       text check (note is null or char_length(note) <= 1000),
  created_by uuid default auth.uid(),
  primary key (job_id, line)
);
create index if not exists import_file_org on hr.import_file (org_id);

create table if not exists hr.employee_detail (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  employee_id bigint not null,
  heading     text not null check (char_length(heading) between 1 and 120),
  value       text not null check (char_length(value) <= 4000),
  imported    text not null check (char_length(imported) <= 4000),
  level       text not null default 'open' check (level in ('open', 'private', 'secret', 'pay')),
  removed     boolean not null default false,
  job_id      bigint references hr.import_job(id) on delete set null,
  updated_at  timestamptz not null default now(),
  unique (org_id, employee_id, heading),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade
);
create index if not exists employee_detail_emp on hr.employee_detail (employee_id);

create table if not exists hr.import_map (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  kind       text not null check (kind in ('employees', 'opening')),
  heading    text not null check (char_length(heading) <= 120),
  target     text not null check (char_length(target) <= 60),
  updated_at timestamptz not null default now(),
  primary key (org_id, kind, heading)
);

-- the people who may bring in each kind: the same as the import screens
create or replace function hr.import_may(p_org uuid, p_kind text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(case p_kind when 'employees' then hr.can_edit_records(p_org) when 'opening' then hr._ob_allowed(p_org) end, false)
$$;

create or replace function hr.detail_visible(p_org uuid, p_employee bigint, p_level text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(case p_level
    when 'open' then hr.can_see_record(p_org, p_employee)
    when 'private' then hr.can_read_private(p_org, p_employee)
    when 'secret' then hr.can_reveal(p_org, p_employee)
    when 'pay' then hr.can_see_pay(p_org, p_employee) end, false)
$$;

create or replace function hr._detail_level(p_kind text, p_heading text) returns text
language sql immutable set search_path = '' as $$
  select case
    when coalesce(p_heading, '') ~* '(bank|account|a/c|ifsc|\mpan\M|passport)' then 'secret'
    when p_kind = 'opening' then 'pay'
    when coalesce(p_heading, '') ~* '(a?adh?a+r|\muid(ai)?\M|\muan\M|\mesic?\M|voter|licen[cs]e|caste|categor|religion|minority|income|bpl|disab|medical|health|disease)' then 'private'
    when coalesce(p_heading, '') ~* '(salary|\mpay\M|\mctc\M|basic|gross|allowance|\mhra\M|\mda\M|deduction|amount|paid|bonus|incentive|arrear|advance|loan|\mtds\M|\mtax\M|\mpf\M|increment|gratuity)' then 'pay'
    else 'open' end
$$;

create or replace function hr._safe_value(p_heading text, p_value text, p_target text default null) returns text
language sql immutable set search_path = '' as $$
  select case
    when coalesce(p_heading, '') ~* '(passw|\mpwd\M|\motp\M|\mcvv\M)' then ''
    when p_target = 'aadhaar_last4' or (coalesce(p_heading, '') ~* '(a?adh?a+r|\muid(ai)?\M)' and coalesce(p_heading, '') !~* 'name')
      then regexp_replace(coalesce(p_value, ''), '\d(?=(?:[ -]?\d){4})', 'X', 'g')
    when p_target in ('pan', 'bank_account', 'ifsc') then regexp_replace(coalesce(p_value, ''), '[A-Za-z0-9](?=.{4})', 'X', 'g')
    else coalesce(p_value, '') end
$$;

alter table hr.import_file enable row level security;
alter table hr.employee_detail enable row level security;
alter table hr.import_map enable row level security;
do $$ declare t text; begin
  foreach t in array array['import_file', 'employee_detail', 'import_map'] loop
    execute format('drop policy if exists org_scope on hr.%I', t);
    execute format('create policy org_scope on hr.%I as restrictive for all to authenticated using (org_id in (select hr.my_orgs())) with check (org_id in (select hr.my_orgs()))', t);
    execute format('drop policy if exists device_block on hr.%I', t);
    execute format('create policy device_block on hr.%I as restrictive for all to authenticated using ((select app.not_device())) with check ((select app.not_device()))', t);
    execute format('revoke all on hr.%I from public, anon, authenticated', t);
    execute format('grant select on hr.%I to authenticated', t);
    execute format('grant all on hr.%I to service_role', t);
    perform hr.attach_write_guard(('hr.' || t)::regclass);
  end loop;
end $$;

-- the rows as received: whoever brought the file in (while they may still import), and the HR Head
drop policy if exists import_file_read on hr.import_file;
create policy import_file_read on hr.import_file for select to authenticated
  using ((created_by = auth.uid() and hr.import_may(org_id, kind)) or hr.has_role(org_id, 'hr_head'));
-- a kept detail: its level decides; a person limited to some campuses sees only their own campuses' people
drop policy if exists employee_detail_read on hr.employee_detail;
create policy employee_detail_read on hr.employee_detail for select to authenticated
  using (not removed and hr.detail_visible(org_id, employee_id, level));
drop policy if exists campus_limit on hr.employee_detail;
create policy campus_limit on hr.employee_detail as restrictive for all to authenticated
  using (org_id <> all ((select hr._campus_limited())::uuid[]) or hr._emp_id_campus_ok(org_id, employee_id, (select hr._campus_keys())));
drop policy if exists import_map_read on hr.import_map;
create policy import_map_read on hr.import_map for select to authenticated using (hr.import_may(org_id, kind));

-- One part of a file: the rows as received and the extra details of the people in them. Sending it again changes nothing.
-- p_rows: [{line, raw: [..], outcome: 'saved'|'error', note, code, name, extras: [{heading, value}]}]
-- Details go to the person with that employee number; for a staff file the name must also agree, so a clash of numbers
-- never puts one person's details on another. For opening balances only rows that were saved.
create or replace function hr.import_keep(p_job bigint, p_kind text, p_headers jsonb, p_matching jsonb, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare j hr.import_job; v_extra int := 0;
begin
  select * into j from hr.import_job where id = p_job for update;
  if j.id is null or j.created_by is distinct from auth.uid() or not hr.import_may(j.org_id, p_kind) then
    raise exception 'You cannot add to this file' using errcode = '42501'; end if;
  if jsonb_typeof(p_headers) <> 'array' or jsonb_array_length(p_headers) > 400 or jsonb_typeof(p_matching) <> 'array' then
    raise exception 'The file has too many columns'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 200 then raise exception 'Send up to 200 rows at a time'; end if;
  perform set_config('hr.quiet', 'on', true);
  update hr.import_job set kind = p_kind, headers = p_headers, matching = p_matching where id = p_job;

  insert into hr.import_file (org_id, job_id, line, kind, raw, outcome, note)
  select j.org_id, p_job, (x ->> 'line')::int, p_kind,
         coalesce((select jsonb_agg(hr._safe_value(p_headers ->> (c.i - 1)::int, c.v, p_matching ->> (c.i - 1)::int) order by c.i)
                     from jsonb_array_elements_text(x -> 'raw') with ordinality c(v, i)), '[]'::jsonb),
         case when x ->> 'outcome' = 'saved' then 'saved' else 'error' end, left(nullif(x ->> 'note', ''), 1000)
    from jsonb_array_elements(p_rows) x
  on conflict (job_id, line) do update set raw = excluded.raw, outcome = excluded.outcome, note = excluded.note;

  with who as (
    select (x ->> 'line')::int line, x, e.id employee_id
      from jsonb_array_elements(p_rows) x
      join hr.employee e on e.org_id = j.org_id and e.code = btrim(x ->> 'code')
     where jsonb_typeof(x -> 'extras') = 'array'
       and case when p_kind = 'employees' then lower(btrim(e.full_name)) = lower(btrim(x ->> 'name')) else x ->> 'outcome' = 'saved' end
       and (j.org_id <> all (hr._campus_limited()) or hr._emp_id_campus_ok(j.org_id, e.id, hr._campus_keys()))),
  d as (
    select distinct on (w.employee_id, h.heading) w.employee_id, h.heading,
           left(hr._safe_value(h.heading, h.value), 4000) value, hr._detail_level(p_kind, h.heading) level
      from who w cross join lateral (
        select left(btrim(i ->> 'heading'), 120) heading, btrim(i ->> 'value') value from jsonb_array_elements(w.x -> 'extras') i) h
     where h.heading <> '' and h.value <> '' and hr._safe_value(h.heading, h.value) <> ''
     order by w.employee_id, h.heading, w.line desc),
  -- a detail the office corrected or removed stays so until the earlier software's own value changes
  a as (
    insert into hr.employee_detail as t (org_id, employee_id, heading, value, imported, level, job_id)
    select j.org_id, d.employee_id, d.heading, d.value, d.value, d.level, p_job from d
    on conflict (org_id, employee_id, heading) do update
      set value = excluded.value, imported = excluded.imported, removed = false, job_id = p_job, updated_at = now(),
          level = case when t.level = 'open' then excluded.level else t.level end
      where t.imported is distinct from excluded.imported
    returning 1)
  select count(*) into v_extra from a;
  perform set_config('hr.quiet', 'off', true);
  return jsonb_build_object('details', v_extra);
end $$;

-- One Save for the details of one person. p_values: {"<detail id>": "new value"}; an empty value removes it.
create or replace function hr.detail_save(p_employee bigint, p_values jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare r hr.employee_detail; v text; n int := 0; v_org uuid;
begin
  select org_id into v_org from hr.employee where id = p_employee;
  if v_org is null or not (hr.can_edit_records(v_org) or hr.has_role(v_org, 'payroll'))
     or not (v_org <> all (hr._campus_limited()) or hr._emp_id_campus_ok(v_org, p_employee, hr._campus_keys())) then
    raise exception 'You cannot change these details' using errcode = '42501'; end if;
  perform set_config('hr.quiet', 'on', true);
  for r in select * from hr.employee_detail where org_id = v_org and employee_id = p_employee and not removed loop
    if not coalesce(p_values, '{}'::jsonb) ? r.id::text then continue; end if;
    v := btrim(coalesce(p_values ->> r.id::text, ''));
    if v = r.value then continue; end if;
    if not hr.detail_visible(v_org, p_employee, r.level) or not (hr.can_edit_records(v_org) or r.level = 'pay') then continue; end if;
    if char_length(v) > 4000 then raise exception 'That is too long'; end if;
    if v = '' then update hr.employee_detail set removed = true, updated_at = now() where id = r.id;
    else update hr.employee_detail set value = hr._safe_value(r.heading, v), updated_at = now() where id = r.id; end if;
    n := n + 1;
  end loop;
  perform set_config('hr.quiet', 'off', true);
  if n > 0 then
    perform hr.log_event(v_org, 'change', 'changed', 'employee_detail', p_employee::text, 'Details from earlier software', null,
                         jsonb_build_object('count', n));
  end if;
  return n;
end $$;

create or replace function hr.import_map_save(p_org uuid, p_kind text, p_map jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not hr.import_may(p_org, p_kind) then raise exception 'You cannot import this file' using errcode = '42501'; end if;
  insert into hr.import_map (org_id, kind, heading, target)
  select distinct on (left(m.key, 120)) p_org, p_kind, left(m.key, 120), left(m.value, 60)
    from jsonb_each_text(coalesce(p_map, '{}'::jsonb)) m where m.key <> '' and m.value <> '' limit 400
  on conflict (org_id, kind, heading) do update set target = excluded.target, updated_at = now()
    where hr.import_map.target is distinct from excluded.target;
end $$;

do $$ declare f text; begin
  foreach f in array array['hr.import_may(uuid,text)', 'hr.detail_visible(uuid,bigint,text)', 'hr.import_keep(bigint,text,jsonb,jsonb,jsonb)',
    'hr.detail_save(bigint,jsonb)', 'hr.import_map_save(uuid,text,jsonb)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
revoke all on function hr._detail_level(text, text), hr._safe_value(text, text, text) from public, anon;

notify pgrst, 'reload schema';

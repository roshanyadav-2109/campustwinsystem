-- Eternity Placement, package C (1 of 3): company CRM.
--   companies (sector, size, tier suggestion, status prospect|invited|active|blacklisted with reason, owner), contacts,
--   interactions with next follow-up (in-app reminder list), MoU files (private R2 keys under placement/<org>/company/<id>/),
--   company history (drives, applications, shortlists, offers, median CTC: one aggregate, offers read only when package D's table exists).
-- Reads: row policies (office roles; coordinators limited to their company scope when they have one). Writes: security-definer functions.
begin;

-- ============================================================ helpers (package C's own; built on package A's plc.has_role / plc.role)
-- may write placement-office data: TPO head (and owner) or a coordinator
create or replace function plc._c_office_write(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select plc.has_role(p_org, 'tpo_head') or plc.has_role(p_org, 'coordinator')
$$;
-- any office role (read screens)
create or replace function plc._c_office_read(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select plc.role(p_org) is not null
$$;

-- ============================================================ 1. companies
create table if not exists plc.company (
  id               bigint generated always as identity primary key,
  org_id           uuid not null references core.organisation(id) on delete cascade,
  name             text not null check (char_length(btrim(name)) between 1 and 200),
  sector           text check (sector is null or char_length(sector) <= 100),
  website          text check (website is null or (char_length(website) <= 300 and website ~ '^https?://[^\s]+$')),
  size             text check (size is null or size in ('startup', 'small', 'medium', 'large', 'enterprise')),
  hq               text check (hq is null or char_length(hq) <= 150),
  tier             text not null default 'regular' check (tier in ('regular', 'dream', 'super_dream')),
  status           text not null default 'prospect' check (status in ('prospect', 'invited', 'active', 'blacklisted')),
  blacklist_reason text check (blacklist_reason is null or char_length(blacklist_reason) <= 500),
  owner_user       uuid,
  notes            text check (notes is null or char_length(notes) <= 3000),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (status <> 'blacklisted' or blacklist_reason is not null),
  unique (org_id, id)
);
create unique index if not exists plc_company_name on plc.company (org_id, lower(btrim(name)));
create index if not exists plc_company_status on plc.company (org_id, status, name);

create table if not exists plc.contact (
  id          bigint generated always as identity primary key,
  org_id      uuid not null,
  company_id  bigint not null,
  name        text not null check (char_length(btrim(name)) between 1 and 150),
  role        text check (role is null or char_length(role) <= 120),
  email       text check (email is null or (char_length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  phone       text check (phone is null or phone ~ '^[0-9+()\- ]{6,20}$'),
  is_primary  boolean not null default false,
  created_at  timestamptz not null default now(),
  foreign key (org_id, company_id) references plc.company (org_id, id) on delete cascade
);
create index if not exists plc_contact_company on plc.contact (org_id, company_id);

create table if not exists plc.interaction (
  id             bigint generated always as identity primary key,
  org_id         uuid not null,
  company_id     bigint not null,
  kind           text not null check (kind in ('call', 'mail', 'visit', 'meeting', 'note')),
  note           text not null check (char_length(btrim(note)) between 1 and 3000),
  happened_on    date not null default (now() at time zone 'Asia/Kolkata')::date,
  next_follow_up date,
  follow_up_done boolean not null default false,
  by_user        uuid default auth.uid(),
  created_at     timestamptz not null default now(),
  foreign key (org_id, company_id) references plc.company (org_id, id) on delete cascade
);
create index if not exists plc_interaction_company on plc.interaction (org_id, company_id, happened_on desc, id desc);
create index if not exists plc_interaction_due on plc.interaction (org_id, next_follow_up) where next_follow_up is not null and not follow_up_done;

create table if not exists plc.company_file (
  id          bigint generated always as identity primary key,
  org_id      uuid not null,
  company_id  bigint not null,
  kind        text not null default 'mou' check (kind in ('mou', 'jd', 'brochure', 'other')),
  title       text not null check (char_length(btrim(title)) between 1 and 200),
  file_key    text not null check (char_length(file_key) <= 400 and file_key ~ '^[A-Za-z0-9][A-Za-z0-9._/-]*$' and file_key !~ '(^|/)[.][.]?(/|$)'),
  file_type   text not null check (file_type in ('application/pdf', 'image/jpeg', 'image/png')),
  file_size   bigint not null check (file_size between 1 and 5242880),
  valid_until date,
  uploaded_by uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  check (file_key like 'placement/' || org_id::text || '/company/' || company_id::text || '/%'),
  foreign key (org_id, company_id) references plc.company (org_id, id) on delete cascade
);
create index if not exists plc_company_file_company on plc.company_file (org_id, company_id);
create unique index if not exists plc_company_file_key on plc.company_file (file_key);

-- Company scope. A coordinator whose grant lists companies ({"companies":[ids]}) sees and manages only those, even if they also hold a
-- faculty-coordinator or viewer grant (the narrower scope wins). TPO head: every company. Any other office role: read every company.
create or replace function plc._c_scoped_coord(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from plc.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'coordinator'
                  and jsonb_typeof(g.scope -> 'companies') = 'array' and jsonb_array_length(g.scope -> 'companies') > 0)
$$;
create or replace function plc._c_in_scope(p_org uuid, p_company bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from plc.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'coordinator'
                  and g.scope -> 'companies' @> to_jsonb(p_company))
$$;
create or replace function plc._c_company_ok(p_org uuid, p_company bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when plc.role(p_org) is null then false
    when plc.has_role(p_org, 'tpo_head') then true
    when plc._c_scoped_coord(p_org) then plc._c_in_scope(p_org, p_company)
    else true end
$$;
-- may change this company (and its contacts, notes, files, jobs, drives)
create or replace function plc._c_company_write(p_org uuid, p_company bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when plc.has_role(p_org, 'tpo_head') then true
    when not plc.has_role(p_org, 'coordinator') then false
    when plc._c_scoped_coord(p_org) then plc._c_in_scope(p_org, p_company)
    else true end
$$;

alter table plc.company enable row level security;
alter table plc.contact enable row level security;
alter table plc.interaction enable row level security;
alter table plc.company_file enable row level security;
drop policy if exists company_read on plc.company;
create policy company_read on plc.company for select to authenticated using (plc._c_company_ok(org_id, id));
drop policy if exists contact_read on plc.contact;
create policy contact_read on plc.contact for select to authenticated using (plc._c_company_ok(org_id, company_id));
drop policy if exists interaction_read on plc.interaction;
create policy interaction_read on plc.interaction for select to authenticated using (plc._c_company_ok(org_id, company_id));
drop policy if exists company_file_read on plc.company_file;
create policy company_file_read on plc.company_file for select to authenticated using (plc._c_company_ok(org_id, company_id));
revoke all on plc.company, plc.contact, plc.interaction, plc.company_file from public, anon, authenticated;
grant select on plc.company, plc.contact, plc.interaction, plc.company_file to authenticated;
grant all on plc.company, plc.contact, plc.interaction, plc.company_file to service_role;

-- ============================================================ 2. writes
-- p: {name, sector, website, size, hq, tier, status, owner_user, notes}. id null = new company.
create or replace function plc.company_save(p_org uuid, p_id bigint, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare c plc.company; v_id bigint; v_status text := coalesce(nullif(p ->> 'status', ''), 'prospect'); v_owner uuid;
begin
  if char_length(btrim(coalesce(p ->> 'name', ''))) not between 1 and 200 then raise exception 'Give the company name (up to 200 characters)'; end if;
  if v_status not in ('prospect', 'invited', 'active', 'blacklisted') then raise exception 'Unknown status'; end if;
  if p_id is null then
    if not plc._c_office_write(p_org) then raise exception 'Only the placement office can add companies' using errcode = '42501'; end if;
  else
    select * into c from plc.company where id = p_id and org_id = p_org;
    if c.id is null or not plc._c_company_write(c.org_id, c.id) then raise exception 'You cannot change this company' using errcode = '42501'; end if;
  end if;
  if v_status = 'blacklisted' and (c.id is null or c.status <> 'blacklisted') then raise exception 'Use Blacklist (with a reason) to blacklist a company'; end if;
  if c.status = 'blacklisted' and v_status <> 'blacklisted' then raise exception 'Lift the blacklist first'; end if;
  -- the owner must be someone in this placement office (else: the person saving, or the existing owner)
  v_owner := case when p ? 'owner_user' then nullif(p ->> 'owner_user', '')::uuid else coalesce(c.owner_user, auth.uid()) end;
  if v_owner is not null and v_owner is distinct from c.owner_user and v_owner <> auth.uid()
     and not exists (select 1 from plc.role_grant g where g.org_id = p_org and g.user_id = v_owner)
     and not exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = v_owner and m.status = 'active') then
    raise exception 'The owner must be a member of the placement office';
  end if;
  if exists (select 1 from plc.company x where x.org_id = p_org and lower(btrim(x.name)) = lower(btrim(p ->> 'name')) and x.id is distinct from p_id) then
    raise exception 'A company with this name is already listed';
  end if;
  if p_id is null then
    insert into plc.company (org_id, name, sector, website, size, hq, tier, status, owner_user, notes)
    values (p_org, btrim(p ->> 'name'), nullif(btrim(p ->> 'sector'), ''), nullif(btrim(p ->> 'website'), ''), nullif(p ->> 'size', ''),
            nullif(btrim(p ->> 'hq'), ''), coalesce(nullif(p ->> 'tier', ''), 'regular'), v_status,
            v_owner, nullif(btrim(p ->> 'notes'), ''))
    returning id into v_id;
  else
    update plc.company set name = btrim(p ->> 'name'), sector = nullif(btrim(p ->> 'sector'), ''), website = nullif(btrim(p ->> 'website'), ''),
      size = nullif(p ->> 'size', ''), hq = nullif(btrim(p ->> 'hq'), ''), tier = coalesce(nullif(p ->> 'tier', ''), 'regular'),
      status = v_status, owner_user = v_owner, notes = nullif(btrim(p ->> 'notes'), ''), updated_at = now()
    where id = c.id;
    v_id := c.id;
  end if;
  return v_id;
end $$;

create or replace function plc.company_blacklist(p_company bigint, p_on boolean, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare c plc.company;
begin
  select * into c from plc.company where id = p_company;
  if c.id is null or not plc.has_role(c.org_id, 'tpo_head') then raise exception 'Only the TPO head can blacklist a company' using errcode = '42501'; end if;
  if p_on then
    if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'Give the reason (at least 5 characters)'; end if;
    update plc.company set status = 'blacklisted', blacklist_reason = left(btrim(p_reason), 500), updated_at = now() where id = c.id;
  else
    if c.status <> 'blacklisted' then return; end if;
    update plc.company set status = 'prospect', blacklist_reason = null, updated_at = now() where id = c.id;
  end if;
end $$;

-- p: {id?, name, role, email, phone, is_primary}
create or replace function plc.contact_save(p_company bigint, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare c plc.company; v_id bigint := nullif(p ->> 'id', '')::bigint; v_primary boolean := coalesce((p ->> 'is_primary')::boolean, false);
begin
  select * into c from plc.company where id = p_company;
  if c.id is null or not plc._c_company_write(c.org_id, c.id) then raise exception 'You cannot change this company' using errcode = '42501'; end if;
  if v_id is not null and not exists (select 1 from plc.contact where id = v_id and company_id = c.id) then raise exception 'Contact not found'; end if;
  if (select count(*) from plc.contact where company_id = c.id) >= 50 and v_id is null then raise exception 'A company can have up to 50 contacts'; end if;
  if v_primary then update plc.contact set is_primary = false where company_id = c.id and is_primary and id is distinct from v_id; end if;
  if v_id is null then
    insert into plc.contact (org_id, company_id, name, role, email, phone, is_primary)
    values (c.org_id, c.id, btrim(p ->> 'name'), nullif(btrim(p ->> 'role'), ''), nullif(lower(btrim(p ->> 'email')), ''), nullif(btrim(p ->> 'phone'), ''), v_primary)
    returning id into v_id;
  else
    update plc.contact set name = btrim(p ->> 'name'), role = nullif(btrim(p ->> 'role'), ''), email = nullif(lower(btrim(p ->> 'email')), ''),
      phone = nullif(btrim(p ->> 'phone'), ''), is_primary = v_primary where id = v_id;
  end if;
  return v_id;
end $$;

create or replace function plc.contact_delete(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare t plc.contact;
begin
  select * into t from plc.contact where id = p_id;
  if t.id is null or not plc._c_company_write(t.org_id, t.company_id) then raise exception 'You cannot change this company' using errcode = '42501'; end if;
  delete from plc.contact where id = t.id;
end $$;

create or replace function plc.interaction_add(p_company bigint, p_kind text, p_note text, p_on date, p_next date) returns bigint
language plpgsql security definer set search_path = '' as $$
declare c plc.company; v_id bigint;
begin
  select * into c from plc.company where id = p_company;
  if c.id is null or not plc._c_company_write(c.org_id, c.id) then raise exception 'You cannot change this company' using errcode = '42501'; end if;
  if p_next is not null and p_next < coalesce(p_on, (now() at time zone 'Asia/Kolkata')::date) then raise exception 'The follow-up date is before the interaction'; end if;
  -- a new note closes the open follow-ups of this company
  update plc.interaction set follow_up_done = true where company_id = c.id and next_follow_up is not null and not follow_up_done;
  insert into plc.interaction (org_id, company_id, kind, note, happened_on, next_follow_up)
  values (c.org_id, c.id, p_kind, btrim(p_note), coalesce(p_on, (now() at time zone 'Asia/Kolkata')::date), p_next)
  returning id into v_id;
  return v_id;
end $$;

create or replace function plc.followup_done(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare i plc.interaction;
begin
  select * into i from plc.interaction where id = p_id;
  if i.id is null or not plc._c_company_write(i.org_id, i.company_id) then raise exception 'You cannot change this company' using errcode = '42501'; end if;
  update plc.interaction set follow_up_done = true where id = i.id;
end $$;

-- Follow-ups due (today and overdue first) for the office's reminder list.
create or replace function plc.followups_due(p_org uuid, p_days int default 7) returns table (
  id bigint, company_id bigint, company text, kind text, note text, next_follow_up date, overdue boolean, by_user uuid)
language sql stable security definer set search_path = '' as $$
  select i.id, c.id, c.name, i.kind, left(i.note, 200), i.next_follow_up, i.next_follow_up < (now() at time zone 'Asia/Kolkata')::date, i.by_user
  from plc.interaction i join plc.company c on c.org_id = i.org_id and c.id = i.company_id
  where i.org_id = p_org and i.next_follow_up is not null and not i.follow_up_done
    and i.next_follow_up <= (now() at time zone 'Asia/Kolkata')::date + greatest(0, least(coalesce(p_days, 7), 90))
    and plc._c_company_ok(p_org, c.id)
  order by i.next_follow_up, i.id
  limit 200
$$;

-- The file was put in R2 by the app (key made by the server for this company); this records it.
create or replace function plc.company_file_add(p_company bigint, p_kind text, p_title text, p_key text, p_type text, p_size bigint, p_valid_until date) returns bigint
language plpgsql security definer set search_path = '' as $$
declare c plc.company; v_id bigint;
begin
  select * into c from plc.company where id = p_company;
  if c.id is null or not plc._c_company_write(c.org_id, c.id) then raise exception 'You cannot change this company' using errcode = '42501'; end if;
  if (select count(*) from plc.company_file where company_id = c.id) >= 30 then raise exception 'A company can have up to 30 files'; end if;
  insert into plc.company_file (org_id, company_id, kind, title, file_key, file_type, file_size, valid_until)
  values (c.org_id, c.id, coalesce(nullif(p_kind, ''), 'mou'), btrim(p_title), p_key, p_type, p_size, p_valid_until)
  returning id into v_id;
  return v_id;
end $$;

-- Removes the row and returns the key so the app deletes the object (or queues the delete).
create or replace function plc.company_file_remove(p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare f plc.company_file;
begin
  select * into f from plc.company_file where id = p_id;
  if f.id is null or not plc._c_company_write(f.org_id, f.company_id) then raise exception 'You cannot change this company' using errcode = '42501'; end if;
  delete from plc.company_file where id = f.id;
  return f.file_key;
end $$;

-- Checked download: returns the key of a file the person may read, and logs the view.
create or replace function plc.company_file_key(p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare f plc.company_file;
begin
  select * into f from plc.company_file where id = p_id;
  if f.id is null or not plc._c_company_ok(f.org_id, f.company_id) or plc.role(f.org_id) is null then return null; end if;
  perform plc.log_access(f.org_id, 'download', 'company_file:' || f.id, f.title);
  return jsonb_build_object('key', f.file_key, 'type', f.file_type, 'title', f.title);
end $$;

-- ============================================================ 3. company list and history
-- List with counts (drives, open jobs) in one query; history numbers come from company_history.
create or replace function plc.company_list(p_org uuid, p_status text default null, p_q text default null, p_limit int default 100, p_offset int default 0)
returns table (id bigint, name text, sector text, tier text, status text, owner_user uuid, contacts int, drives int, open_jobs int, next_follow_up date, total bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not plc._c_office_read(p_org) then return; end if;
  return query
  with base as (
    select c.* from plc.company c
    where c.org_id = p_org and (p_status is null or c.status = p_status)
      and (p_q is null or c.name ilike '%' || replace(replace(btrim(p_q), '%', ''), '_', '') || '%' or c.sector ilike '%' || replace(replace(btrim(p_q), '%', ''), '_', '') || '%')
      and plc._c_company_ok(p_org, c.id))
  select b.id, b.name, b.sector, b.tier, b.status, b.owner_user,
    (select count(*)::int from plc.contact t where t.org_id = p_org and t.company_id = b.id),
    case when to_regclass('plc.drive') is null then 0 else plc._c_company_drives(p_org, b.id) end,
    case when to_regclass('plc.job') is null then 0 else plc._c_company_open_jobs(p_org, b.id) end,
    (select min(i.next_follow_up) from plc.interaction i where i.org_id = p_org and i.company_id = b.id and i.next_follow_up is not null and not i.follow_up_done),
    count(*) over ()
  from base b
  order by b.name
  limit greatest(1, least(coalesce(p_limit, 100), 500)) offset greatest(0, coalesce(p_offset, 0));
end $$;

-- replaced by 0405 / 0406 once the job and drive tables exist
-- (created only when missing, so re-running this file never undoes 0405 / 0406)
do $s$ begin
  if to_regprocedure('plc._c_company_drives(uuid,bigint)') is null then
    execute $f$create function plc._c_company_drives(p_org uuid, p_company bigint) returns int language sql stable set search_path = '' as 'select 0'$f$;
  end if;
  if to_regprocedure('plc._c_company_open_jobs(uuid,bigint)') is null then
    execute $f$create function plc._c_company_open_jobs(p_org uuid, p_company bigint) returns int language sql stable set search_path = '' as 'select 0'$f$;
  end if;
end $s$;

-- History: per academic year (June to May) drives, applications, shortlisted, offers, hires, median CTC (accepted or joined offers).
-- Offers are package D's table; read only when it exists (dynamic, so this file does not depend on D's order).
create or replace function plc.company_history(p_company bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c plc.company; v_rows jsonb := '[]'; v_offers jsonb := '[]';
begin
  select * into c from plc.company where id = p_company;
  if c.id is null or not plc._c_company_ok(c.org_id, c.id) or plc.role(c.org_id) is null then return null; end if;
  if to_regclass('plc.application') is not null then
    execute $q$
      select coalesce(jsonb_agg(x order by x ->> 'year' desc), '[]') from (
        select jsonb_build_object('year', y, 'drives', count(distinct d.id), 'applications', count(a.id),
               'shortlisted', count(a.id) filter (where a.status in ('shortlisted', 'offered', 'joined')),
               'offered', count(a.id) filter (where a.status in ('offered', 'joined')), 'joined', count(a.id) filter (where a.status = 'joined')) x, y
        from (select d.*, plc.academic_year_of(coalesce(d.starts_on, d.created_at::date)) y from plc.drive d where d.org_id = $1 and d.company_id = $2) d
        left join plc.job j on j.org_id = d.org_id and j.drive_id = d.id
        left join plc.application a on a.org_id = j.org_id and a.job_id = j.id
        group by y) s $q$ into v_rows using c.org_id, c.id;
  end if;
  if to_regclass('plc.offer') is not null then
    begin
      execute $q$
        select coalesce(jsonb_agg(jsonb_build_object('year', y, 'offers', n, 'accepted', acc, 'median_ctc', med, 'max_ctc', mx) order by y desc), '[]') from (
          select plc.academic_year_of(o.offered_on) y, count(*) n, count(*) filter (where o.status in ('accepted', 'joined')) acc,
                 percentile_cont(0.5) within group (order by o.ctc_total) filter (where o.status in ('accepted', 'joined')) med,
                 max(o.ctc_total) filter (where o.status in ('accepted', 'joined')) mx
          from plc.offer o where o.org_id = $1 and o.company_id = $2 group by 1) s $q$ into v_offers using c.org_id, c.id;
    exception when undefined_column or undefined_table then v_offers := '[]';
    end;
  end if;
  return jsonb_build_object('by_year', v_rows, 'offers', v_offers);
end $$;

-- Indian academic year label for a date: June to May ("2026-27").
create or replace function plc.academic_year_of(p_d date) returns text
language sql immutable set search_path = '' as $$
  select case when p_d is null then null
              when extract(month from p_d) >= 6 then extract(year from p_d)::int || '-' || lpad(((extract(year from p_d)::int + 1) % 100)::text, 2, '0')
              else (extract(year from p_d)::int - 1) || '-' || lpad((extract(year from p_d)::int % 100)::text, 2, '0') end
$$;

-- The checked download route (package B's app/api/files, contract plc.<kind>_key(org, id) -> storage key) for kind=company_file.
create or replace function plc.company_file_key(p_org uuid, p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare f plc.company_file;
begin
  select * into f from plc.company_file where id = p_id and org_id = p_org;
  if f.id is null or plc.role(f.org_id) is null or not plc._c_company_ok(f.org_id, f.company_id) then return null; end if;
  perform plc.log_access(f.org_id, 'download', 'company_file:' || f.id, f.title);
  return f.file_key;
end $$;

-- Company files whose delete from storage failed: retried later by the companies page (B's queue takes student files only).
create table if not exists plc.company_file_purge (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  storage_key text not null check (storage_key ~ '^placement/[0-9a-f-]{36}/company/[0-9]+/[A-Za-z0-9._-]{1,120}$'),
  error       text,
  tries       integer not null default 0,
  next_try    timestamptz not null default now(),
  created_at  timestamptz not null default now(),
  unique (org_id, storage_key)
);
alter table plc.company_file_purge enable row level security;
revoke all on plc.company_file_purge from public, anon, authenticated;
grant all on plc.company_file_purge to service_role;

create or replace function plc.company_file_purge_queue(p_org uuid, p_key text, p_error text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not plc.has_role(p_org, 'coordinator') then return; end if;
  if p_key is null or p_key !~ ('^placement/' || p_org::text || '/company/[0-9]+/[A-Za-z0-9._-]{1,120}$') then return; end if;
  if exists (select 1 from plc.company_file f where f.file_key = p_key) then return; end if;
  insert into plc.company_file_purge (org_id, storage_key, error) values (p_org, p_key, left(p_error, 300)) on conflict do nothing;
end $$;
create or replace function plc.company_file_purge_due(p_org uuid) returns text[]
language plpgsql security definer set search_path = '' as $$
begin
  if not plc.has_role(p_org, 'coordinator') then return '{}'; end if;
  return coalesce((select array_agg(storage_key) from (select storage_key from plc.company_file_purge
                   where org_id = p_org and tries < 8 and next_try <= now() order by next_try limit 25) x), '{}');
end $$;
create or replace function plc.company_file_purge_done(p_org uuid, p_done text[], p_failed text[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not plc.has_role(p_org, 'coordinator') then return; end if;
  delete from plc.company_file_purge where org_id = p_org and storage_key = any (coalesce(p_done, '{}'));
  update plc.company_file_purge set tries = tries + 1, next_try = now() + make_interval(mins => power(2, tries + 1)::int)
   where org_id = p_org and storage_key = any (coalesce(p_failed, '{}'));
end $$;
revoke all on function plc.company_file_key(uuid, bigint), plc.company_file_purge_queue(uuid, text, text), plc.company_file_purge_due(uuid),
  plc.company_file_purge_done(uuid, text[], text[]) from public, anon;
grant execute on function plc.company_file_key(uuid, bigint), plc.company_file_purge_queue(uuid, text, text), plc.company_file_purge_due(uuid),
  plc.company_file_purge_done(uuid, text[], text[]) to authenticated;

-- ============================================================ 4. grants, audit, write guard
revoke all on function plc._c_office_write(uuid), plc._c_office_read(uuid), plc._c_company_ok(uuid, bigint), plc._c_company_write(uuid, bigint),
  plc._c_scoped_coord(uuid), plc._c_in_scope(uuid, bigint), plc._c_company_drives(uuid, bigint), plc._c_company_open_jobs(uuid, bigint) from public, anon;
-- used by row policies, so the signed-in role must be able to run them
grant execute on function plc._c_company_ok(uuid, bigint) to authenticated;
revoke all on function plc._c_company_write(uuid, bigint),
  plc._c_scoped_coord(uuid), plc._c_in_scope(uuid, bigint), plc._c_company_drives(uuid, bigint), plc._c_company_open_jobs(uuid, bigint) from authenticated;
-- 0405's row policies (flag_def, eligibility_override) call these two directly
grant execute on function plc._c_office_read(uuid), plc._c_office_write(uuid) to authenticated;
revoke all on function plc.company_save(uuid, bigint, jsonb), plc.company_blacklist(bigint, boolean, text), plc.contact_save(bigint, jsonb),
  plc.contact_delete(bigint), plc.interaction_add(bigint, text, text, date, date), plc.followup_done(bigint), plc.followups_due(uuid, int),
  plc.company_file_add(bigint, text, text, text, text, bigint, date), plc.company_file_remove(bigint), plc.company_file_key(bigint),
  plc.company_list(uuid, text, text, int, int), plc.company_history(bigint), plc.academic_year_of(date) from public, anon;
grant execute on function plc.company_save(uuid, bigint, jsonb), plc.company_blacklist(bigint, boolean, text), plc.contact_save(bigint, jsonb),
  plc.contact_delete(bigint), plc.interaction_add(bigint, text, text, date, date), plc.followup_done(bigint), plc.followups_due(uuid, int),
  plc.company_file_add(bigint, text, text, text, text, bigint, date), plc.company_file_remove(bigint), plc.company_file_key(bigint),
  plc.company_list(uuid, text, text, int, int), plc.company_history(bigint), plc.academic_year_of(date) to authenticated;

select plc.audit_attach(t) from unnest(array['plc.company', 'plc.contact', 'plc.interaction', 'plc.company_file', 'plc.company_file_purge']::regclass[]) t;
select plc.attach_write_guard(t) from unnest(array['plc.company', 'plc.contact', 'plc.interaction', 'plc.company_file']::regclass[]) t;

notify pgrst, 'reload schema';
commit;

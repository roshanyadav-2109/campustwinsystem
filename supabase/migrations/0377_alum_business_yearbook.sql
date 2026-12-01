-- Eternity Alumni, package C (extra, 0377): alumni business connect (businesses, offers, "hire an alumnus" services),
-- digital yearbook per batch (messages, memories, photos) and the reunion photo album. Everything is moderated: new
-- items wait for the office, batch admin or moderator. Photos are private files (keys of exactly one shape, no public address).
begin;

-- Trusted callers with no signed-in person (service role, database jobs such as the demo rebuild) publish at once.
create or replace function alum.job_rules() returns trigger
language plpgsql set search_path = '' as $$
declare v_office boolean; v_auto boolean;
begin
  v_office := auth.uid() is null or alum.has_role(new.org_id, 'office_admin') or alum.has_role(new.org_id, 'moderator');
  v_auto := coalesce((select s.jobs_auto_approve from alum.community_setting s where s.org_id = new.org_id), false) and alum.my_member(new.org_id) is not null;
  if tg_op = 'INSERT' then
    if v_office or v_auto then new.moderation := 'approved'; new.moderated_at := now(); new.moderated_by := auth.uid();
    else new.moderation := 'pending'; new.moderated_at := null; new.moderated_by := null; new.reject_reason := null; end if;
  elsif not v_office then
    new.moderation := old.moderation; new.moderated_at := old.moderated_at; new.moderated_by := old.moderated_by; new.reject_reason := old.reject_reason;
    if (new.title, new.company, new.description, new.apply_url, new.location, new.job_type) is distinct from (old.title, old.company, old.description, old.apply_url, old.location, old.job_type)
       and new.moderation = 'approved' and not v_auto then new.moderation := 'pending'; new.moderated_at := null; end if;
    new.member_id := old.member_id;
  end if;
  return new;
end $$;

-- ------------------------------------------------------------------ business connect
create table if not exists alum.business (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  member_id     bigint not null,
  name          text not null check (char_length(btrim(name)) between 1 and 120),
  industry      text check (industry is null or char_length(industry) <= 80),
  description   text check (description is null or char_length(description) <= 2000),
  city          text check (city is null or char_length(city) <= 80),
  website       text check (website is null or website ~ '^https://[^\s]+$'),
  contact_email text check (contact_email is null or contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  contact_phone text check (contact_phone is null or char_length(contact_phone) <= 20),
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'closed')),
  reject_reason text check (reject_reason is null or char_length(reject_reason) <= 300),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, member_id) references alum.member (org_id, id) on delete cascade
);
create index if not exists business_org on alum.business (org_id, status);
create table if not exists alum.business_offer (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  business_id   bigint not null,
  kind          text not null check (kind in ('offer', 'service')),   -- offer = a benefit for fellow alumni; service = "hire an alumnus"
  title         text not null check (char_length(btrim(title)) between 1 and 160),
  body          text check (body is null or char_length(body) <= 2000),
  benefit       text check (benefit is null or char_length(benefit) <= 120),
  valid_until   date,
  apply_url     text check (apply_url is null or apply_url ~ '^(https://|mailto:)'),
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'closed')),
  reject_reason text check (reject_reason is null or char_length(reject_reason) <= 300),
  created_at    timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, business_id) references alum.business (org_id, id) on delete cascade
);
create index if not exists business_offer_biz on alum.business_offer (org_id, business_id, status);

-- ------------------------------------------------------------------ yearbook and event album
create table if not exists alum.yearbook (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  batch_year  smallint not null check (batch_year between 1900 and 2100),
  title       text check (title is null or char_length(title) <= 120),
  intro       text check (intro is null or char_length(intro) <= 1000),
  status      text not null default 'open' check (status in ('open', 'closed')),
  created_at  timestamptz not null default now(),
  unique (org_id, id), unique (org_id, batch_year)
);
create table if not exists alum.yearbook_entry (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  yearbook_id   bigint not null,
  member_id     bigint,
  kind          text not null check (kind in ('message', 'memory', 'photo')),
  body          text check (body is null or char_length(body) <= 1500),
  photo_key     text check (photo_key is null or photo_key ~ '^alumni/[0-9a-f-]{36}/album/yearbook/[0-9]+/[0-9]+/[A-Za-z0-9._-]+$'),
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'hidden', 'removed')),
  reason        text check (reason is null or char_length(reason) <= 300),
  created_at    timestamptz not null default now(),
  unique (org_id, id),
  check (kind = 'photo' and photo_key is not null or kind <> 'photo' and body is not null and char_length(btrim(body)) > 0),
  check (photo_key is null or photo_key like 'alumni/' || org_id::text || '/album/%'),
  foreign key (org_id, yearbook_id) references alum.yearbook (org_id, id) on delete cascade,
  foreign key (org_id, member_id) references alum.member (org_id, id) on delete set null (member_id)
);
create index if not exists yearbook_entry_feed on alum.yearbook_entry (org_id, yearbook_id, status, id desc);
create index if not exists yearbook_entry_member on alum.yearbook_entry (org_id, member_id, created_at desc);
create table if not exists alum.event_photo (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  event_id   bigint not null,
  member_id  bigint,
  photo_key  text not null check (photo_key ~ '^alumni/[0-9a-f-]{36}/album/event/[0-9]+/[0-9]+/[A-Za-z0-9._-]+$' and photo_key like 'alumni/' || org_id::text || '/album/%'),
  caption    text check (caption is null or char_length(caption) <= 200),
  status     text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'hidden', 'removed')),
  reason     text check (reason is null or char_length(reason) <= 300),
  created_at timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, event_id) references alum.event (org_id, id) on delete cascade,
  foreign key (org_id, member_id) references alum.member (org_id, id) on delete set null (member_id)
);
create index if not exists event_photo_feed on alum.event_photo (org_id, event_id, status, id desc);

-- ------------------------------------------------------------------ helpers
create or replace function alum._batch_admin(p_org uuid, p_year int) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(alum.has_role(p_org, 'office_admin') or alum.has_role(p_org, 'moderator') or alum.scope_ok(p_org, null, p_year), false)
$$;
create or replace function alum._my_batch(p_org uuid) returns int
language sql stable security definer set search_path = '' as $$
  select m.batch_year::int from alum.member m where m.org_id = p_org and m.id = alum.my_member(p_org)
$$;

-- ------------------------------------------------------------------ row security (reads; writes through functions)
alter table alum.business enable row level security; alter table alum.business_offer enable row level security;
alter table alum.yearbook enable row level security; alter table alum.yearbook_entry enable row level security; alter table alum.event_photo enable row level security;
drop policy if exists business_read on alum.business;
create policy business_read on alum.business for select to authenticated using (
  (status = 'approved' and alum.role(org_id) is not null) or member_id = alum.my_member(org_id) or alum.is_office(org_id) or alum.has_role(org_id, 'moderator'));
drop policy if exists business_offer_read on alum.business_offer;
create policy business_offer_read on alum.business_offer for select to authenticated using (
  (status = 'approved' and alum.role(org_id) is not null) or alum.is_office(org_id) or alum.has_role(org_id, 'moderator')
  or exists (select 1 from alum.business b where b.id = business_offer.business_id and b.member_id = alum.my_member(b.org_id)));
drop policy if exists yearbook_read on alum.yearbook;
create policy yearbook_read on alum.yearbook for select to authenticated using (alum._my_batch(org_id) = batch_year or alum._batch_admin(org_id, batch_year::int) or alum.is_office(org_id));
drop policy if exists yearbook_entry_read on alum.yearbook_entry;
create policy yearbook_entry_read on alum.yearbook_entry for select to authenticated using (
  member_id = alum.my_member(org_id)
  or exists (select 1 from alum.yearbook y where y.id = yearbook_entry.yearbook_id and (alum._batch_admin(y.org_id, y.batch_year::int) or alum.is_office(y.org_id)
       or (yearbook_entry.status = 'approved' and alum._my_batch(y.org_id) = y.batch_year))));
drop policy if exists event_photo_read on alum.event_photo;
create policy event_photo_read on alum.event_photo for select to authenticated using (
  member_id = alum.my_member(org_id) or alum._event_admin(org_id, event_id) or alum.is_office(org_id)
  or (status = 'approved' and exists (select 1 from alum.registration g where g.event_id = event_photo.event_id and g.member_id = alum.my_member(g.org_id) and g.status = 'confirmed')));
grant select on alum.business, alum.business_offer, alum.yearbook, alum.yearbook_entry, alum.event_photo to authenticated;
grant all on alum.business, alum.business_offer, alum.yearbook, alum.yearbook_entry, alum.event_photo to service_role;

-- ------------------------------------------------------------------ business functions
create or replace function alum.business_save(p_org uuid, p_id bigint, p_name text, p_industry text, p_description text, p_city text, p_website text, p_email text, p_phone text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_m bigint := alum.my_member(p_org); v_id bigint;
begin
  if v_m is null then raise exception 'Only verified alumni can list a business'; end if;
  if (select kind from alum.member where id = v_m) <> 'alumnus' then raise exception 'Only alumni can list a business'; end if;
  if char_length(btrim(coalesce(p_name, ''))) < 1 then raise exception 'Enter the business name'; end if;
  if p_id is null then
    if (select count(*) from alum.business b where b.org_id = p_org and b.member_id = v_m and b.status <> 'closed') >= 3 then raise exception 'You can list up to three businesses'; end if;
    insert into alum.business (org_id, member_id, name, industry, description, city, website, contact_email, contact_phone)
    values (p_org, v_m, btrim(p_name), nullif(btrim(coalesce(p_industry, '')), ''), nullif(btrim(coalesce(p_description, '')), ''), nullif(btrim(coalesce(p_city, '')), ''),
            nullif(btrim(coalesce(p_website, '')), ''), nullif(btrim(coalesce(p_email, '')), ''), nullif(btrim(coalesce(p_phone, '')), '')) returning id into v_id;
  else
    update alum.business set name = btrim(p_name), industry = nullif(btrim(coalesce(p_industry, '')), ''), description = nullif(btrim(coalesce(p_description, '')), ''),
      city = nullif(btrim(coalesce(p_city, '')), ''), website = nullif(btrim(coalesce(p_website, '')), ''), contact_email = nullif(btrim(coalesce(p_email, '')), ''),
      contact_phone = nullif(btrim(coalesce(p_phone, '')), ''), status = case when status = 'closed' then 'closed' else 'pending' end, reject_reason = null, updated_at = now()
    where id = p_id and org_id = p_org and member_id = v_m returning id into v_id;
    if v_id is null then raise exception 'Business not found'; end if;
  end if;
  return v_id;
end $$;

create or replace function alum.business_offer_save(p_business bigint, p_kind text, p_title text, p_body text, p_benefit text, p_valid_until date, p_apply_url text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare b alum.business; v_id bigint;
begin
  select * into b from alum.business where id = p_business;
  if b.id is null or b.member_id is distinct from alum.my_member(b.org_id) then raise exception 'Business not found'; end if;
  if b.status in ('closed', 'rejected') then raise exception 'This business is not open'; end if;
  if p_kind not in ('offer', 'service') then raise exception 'Choose offer or service'; end if;
  if (select count(*) from alum.business_offer o where o.business_id = b.id and o.status in ('pending', 'approved')) >= 10 then raise exception 'A business can have up to ten live items'; end if;
  insert into alum.business_offer (org_id, business_id, kind, title, body, benefit, valid_until, apply_url)
  values (b.org_id, b.id, p_kind, btrim(p_title), nullif(btrim(coalesce(p_body, '')), ''), nullif(btrim(coalesce(p_benefit, '')), ''), p_valid_until, nullif(btrim(coalesce(p_apply_url, '')), '')) returning id into v_id;
  return v_id;
end $$;

create or replace function alum.business_close(p_kind text, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_kind = 'business' then
    update alum.business set status = 'closed', updated_at = now() where id = p_id and member_id = alum.my_member(org_id);
  elsif p_kind = 'offer' then
    update alum.business_offer o set status = 'closed' from alum.business b where o.id = p_id and b.id = o.business_id and b.member_id = alum.my_member(b.org_id);
  else raise exception 'Unknown item'; end if;
  if not found then raise exception 'Item not found'; end if;
end $$;

create or replace function alum.business_moderate(p_kind text, p_id bigint, p_approve boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid;
begin
  if p_kind = 'business' then select org_id into v_org from alum.business where id = p_id;
  elsif p_kind = 'offer' then select org_id into v_org from alum.business_offer where id = p_id;
  else raise exception 'Unknown item'; end if;
  if v_org is null then raise exception 'Item not found'; end if;
  if not (alum.has_role(v_org, 'office_admin') or alum.has_role(v_org, 'moderator')) then raise exception 'You cannot moderate listings'; end if;
  if not p_approve and char_length(btrim(coalesce(p_reason, ''))) < 1 then raise exception 'Give a reason'; end if;
  if p_kind = 'business' then
    update alum.business set status = case when p_approve then 'approved' else 'rejected' end, reject_reason = case when p_approve then null else left(btrim(p_reason), 300) end, updated_at = now() where id = p_id;
  else
    update alum.business_offer set status = case when p_approve then 'approved' else 'rejected' end, reject_reason = case when p_approve then null else left(btrim(p_reason), 300) end where id = p_id;
  end if;
end $$;

-- Directory of approved businesses with their live items.
create or replace function alum.business_directory(p_org uuid, p_q text default null, p_kind text default null, p_mine boolean default false, p_limit int default 30, p_offset int default 0)
returns table (id bigint, name text, industry text, description text, city text, website text, contact_email text, contact_phone text, status text, reject_reason text,
               owner_id bigint, owner text, owner_batch smallint, mine boolean, items jsonb, total bigint)
language plpgsql stable security definer set search_path = '' as $$
declare v_m bigint := alum.my_member(p_org); v_q text := nullif(replace(replace(replace(btrim(coalesce(p_q, '')), '\', '\\'), '%', '\%'), '_', '\_'), ''); v_adm boolean;
begin
  if alum.role(p_org) is null then return; end if;
  v_adm := alum.is_office(p_org) or alum.has_role(p_org, 'moderator');
  return query
    select b.id, b.name, b.industry, b.description, b.city, b.website, b.contact_email, b.contact_phone, b.status, case when b.member_id = v_m or v_adm then b.reject_reason end,
           b.member_id, m.full_name, m.batch_year, b.member_id = v_m,
           coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'kind', o.kind, 'title', o.title, 'body', o.body, 'benefit', o.benefit, 'valid_until', o.valid_until, 'apply_url', o.apply_url, 'status', o.status, 'reject_reason', case when b.member_id = v_m or v_adm then o.reject_reason end) order by o.id desc)
                      from alum.business_offer o where o.business_id = b.id and (o.status = 'approved' and (o.valid_until is null or o.valid_until >= alum.today()) or b.member_id = v_m or v_adm) and o.status <> 'closed'), '[]'),
           count(*) over ()
    from alum.business b join alum.member m on m.org_id = b.org_id and m.id = b.member_id
    where b.org_id = p_org and ((b.status = 'approved' and not p_mine) or b.member_id = v_m and p_mine or (v_adm and not p_mine and b.status <> 'closed'))
      and (v_q is null or b.name ilike '%' || v_q || '%' or b.industry ilike '%' || v_q || '%' or b.city ilike '%' || v_q || '%' or b.description ilike '%' || v_q || '%')
      and (p_kind is null or exists (select 1 from alum.business_offer o where o.business_id = b.id and o.kind = p_kind and o.status = 'approved'))
    order by b.name limit least(greatest(coalesce(p_limit, 30), 1), 100) offset greatest(coalesce(p_offset, 0), 0);
end $$;

-- ------------------------------------------------------------------ yearbook functions
create or replace function alum.yearbook_list(p_org uuid)
returns table (yearbook_id bigint, batch_year smallint, title text, entries bigint, pending bigint, mine boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_b int := alum._my_batch(p_org); v_adm boolean := alum.is_office(p_org) or alum.has_role(p_org, 'moderator');
begin
  if alum.role(p_org) is null then return; end if;
  return query
    select coalesce(y.id, 0), s.yr::smallint, coalesce(y.title, 'Batch of ' || s.yr), coalesce(c.n, 0), case when v_adm or alum._batch_admin(p_org, s.yr) then coalesce(c.p, 0) else 0 end, s.yr = v_b
    from (select distinct m.batch_year::int yr from alum.member m where m.org_id = p_org and m.status = 'verified' and m.batch_year is not null and (v_adm or m.batch_year = v_b or alum.scope_ok(p_org, null, m.batch_year::int))) s
    left join alum.yearbook y on y.org_id = p_org and y.batch_year = s.yr
    left join lateral (select count(*) filter (where e.status = 'approved') n, count(*) filter (where e.status = 'pending') p from alum.yearbook_entry e where e.yearbook_id = y.id) c on true
    order by s.yr desc limit 200;
end $$;

create or replace function alum.yearbook_entries(p_org uuid, p_year int, p_status text default 'approved', p_limit int default 40, p_before bigint default null)
returns table (id bigint, member_id bigint, author text, author_programme text, kind text, body text, has_photo boolean, status text, reason text, mine boolean, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_me bigint := alum.my_member(p_org); v_adm boolean; y alum.yearbook;
begin
  if alum.role(p_org) is null then return; end if;
  v_adm := alum._batch_admin(p_org, p_year) or alum.is_office(p_org);
  if not v_adm and alum._my_batch(p_org) is distinct from p_year then return; end if;
  select * into y from alum.yearbook where org_id = p_org and batch_year = p_year;
  if y.id is null then return; end if;
  return query
    select e.id, e.member_id, coalesce(m.full_name, 'Former member'), m.programme, e.kind, e.body, e.photo_key is not null, e.status, e.reason, e.member_id = v_me, e.created_at
    from alum.yearbook_entry e left join alum.member m on m.org_id = e.org_id and m.id = e.member_id
    where e.yearbook_id = y.id and e.status <> 'removed'
      and ((p_status = 'approved' and (e.status = 'approved' or e.member_id = v_me)) or (v_adm and e.status = p_status))
      and (p_before is null or e.id < p_before)
    order by e.id desc limit least(greatest(coalesce(p_limit, 40), 1), 100);
end $$;

create or replace function alum.yearbook_entry_add(p_org uuid, p_year int, p_kind text, p_body text, p_photo_key text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_m bigint := alum.my_member(p_org); y alum.yearbook; v_id bigint; v_adm boolean;
begin
  if v_m is null then raise exception 'Only verified alumni can write in the yearbook'; end if;
  if alum._my_batch(p_org) is distinct from p_year then raise exception 'You can write in your own batch''s yearbook'; end if;
  if p_kind not in ('message', 'memory', 'photo') then raise exception 'Choose message, memory or photo'; end if;
  if p_kind = 'photo' and p_photo_key is null then raise exception 'Add a photo'; end if;
  if p_kind <> 'photo' and char_length(btrim(coalesce(p_body, ''))) < 1 then raise exception 'Write something'; end if;
  if p_kind <> 'photo' and p_photo_key is not null then raise exception 'Photos are added as photo entries'; end if;
  insert into alum.yearbook (org_id, batch_year) values (p_org, p_year) on conflict (org_id, batch_year) do nothing;
  select * into y from alum.yearbook where org_id = p_org and batch_year = p_year;
  if y.status <> 'open' then raise exception 'This yearbook is closed'; end if;
  if (select count(*) from alum.yearbook_entry e where e.org_id = p_org and e.member_id = v_m and e.created_at > now() - interval '1 day') >= 20 then raise exception 'You have added a lot today. Please try again tomorrow'; end if;
  v_adm := alum._batch_admin(p_org, p_year);
  insert into alum.yearbook_entry (org_id, yearbook_id, member_id, kind, body, photo_key, status)
  values (p_org, y.id, v_m, p_kind, left(nullif(btrim(coalesce(p_body, '')), ''), 1500), p_photo_key, case when v_adm then 'approved' else 'pending' end) returning id into v_id;
  return v_id;
end $$;

-- approve | reject | hide | restore (needs a reason for reject and hide)
create or replace function alum.yearbook_entry_action(p_id bigint, p_action text, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare e alum.yearbook_entry; y alum.yearbook;
begin
  select * into e from alum.yearbook_entry where id = p_id; select * into y from alum.yearbook where id = e.yearbook_id;
  if e.id is null or not alum._batch_admin(e.org_id, y.batch_year::int) then raise exception 'You cannot moderate this yearbook'; end if;
  if p_action in ('reject', 'hide') and char_length(btrim(coalesce(p_reason, ''))) < 1 then raise exception 'Give a reason'; end if;
  update alum.yearbook_entry set status = case p_action when 'approve' then 'approved' when 'restore' then 'approved' when 'reject' then 'rejected' when 'hide' then 'hidden' else status end,
    reason = case when p_action in ('reject', 'hide') then left(btrim(p_reason), 300) else null end where id = e.id and p_action in ('approve', 'reject', 'hide', 'restore');
  if not found then raise exception 'Unknown action'; end if;
end $$;

-- The author removes their own entry; returns the photo key so the Worker can delete the file.
create or replace function alum.yearbook_entry_remove(p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare e alum.yearbook_entry;
begin
  select * into e from alum.yearbook_entry where id = p_id;
  if e.id is null or e.member_id is distinct from alum.my_member(e.org_id) then raise exception 'Entry not found'; end if;
  update alum.yearbook_entry set status = 'removed', photo_key = case when photo_key is null then null else 'alumni/' || e.org_id::text || '/album/yearbook/0/0/removed' end where id = e.id;
  return e.photo_key;
end $$;

create or replace function alum.yearbook_photo_key(p_id bigint) returns text
language plpgsql stable security definer set search_path = '' as $$
declare e alum.yearbook_entry; y alum.yearbook;
begin
  select * into e from alum.yearbook_entry where id = p_id and photo_key is not null; select * into y from alum.yearbook where id = e.yearbook_id;
  if e.id is null then return null; end if;
  if e.member_id = alum.my_member(e.org_id) or alum._batch_admin(e.org_id, y.batch_year::int) or alum.is_office(e.org_id)
     or (e.status = 'approved' and alum._my_batch(e.org_id) = y.batch_year) then return e.photo_key; end if;
  return null;
end $$;

-- ------------------------------------------------------------------ event album functions
create or replace function alum.event_photo_add(p_event bigint, p_key text, p_caption text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare e alum.event; v_m bigint; v_id bigint;
begin
  select * into e from alum.event where id = p_event;
  if e.id is null then raise exception 'Event not found'; end if;
  v_m := alum.my_member(e.org_id);
  if not alum._event_admin(e.org_id, e.id) and not (v_m is not null and exists (select 1 from alum.registration g where g.event_id = e.id and g.member_id = v_m and g.status = 'confirmed')) then
    raise exception 'Only people registered for this event can add photos';
  end if;
  if (select count(*) from alum.event_photo p where p.org_id = e.org_id and p.member_id = v_m and p.created_at > now() - interval '1 day') >= 30 then raise exception 'You have added a lot today. Please try again tomorrow'; end if;
  insert into alum.event_photo (org_id, event_id, member_id, photo_key, caption, status)
  values (e.org_id, e.id, v_m, p_key, left(nullif(btrim(coalesce(p_caption, '')), ''), 200), case when alum._event_admin(e.org_id, e.id) then 'approved' else 'pending' end) returning id into v_id;
  return v_id;
end $$;

create or replace function alum.event_photos(p_event bigint, p_status text default 'approved', p_limit int default 60)
returns table (id bigint, member_id bigint, author text, caption text, status text, reason text, mine boolean, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare e alum.event; v_me bigint; v_adm boolean;
begin
  select * into e from alum.event ev where ev.id = p_event;
  if e.id is null or alum.role(e.org_id) is null then return; end if;
  v_me := alum.my_member(e.org_id); v_adm := alum._event_admin(e.org_id, e.id) or alum.is_office(e.org_id);
  if not v_adm and not exists (select 1 from alum.registration g where g.event_id = e.id and g.member_id = v_me and g.status = 'confirmed') then return; end if;
  return query
    select p.id, p.member_id, coalesce(m.full_name, 'Former member'), p.caption, p.status, p.reason, p.member_id = v_me, p.created_at
    from alum.event_photo p left join alum.member m on m.org_id = p.org_id and m.id = p.member_id
    where p.event_id = e.id and p.status <> 'removed' and ((p_status = 'approved' and (p.status = 'approved' or p.member_id = v_me)) or (v_adm and p.status = p_status))
    order by p.id desc limit least(greatest(coalesce(p_limit, 60), 1), 200);
end $$;

create or replace function alum.event_photo_action(p_id bigint, p_action text, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare p alum.event_photo;
begin
  select * into p from alum.event_photo where id = p_id;
  if p.id is null or not alum._event_admin(p.org_id, p.event_id) then raise exception 'You cannot moderate this album'; end if;
  if p_action in ('reject', 'hide') and char_length(btrim(coalesce(p_reason, ''))) < 1 then raise exception 'Give a reason'; end if;
  update alum.event_photo set status = case p_action when 'approve' then 'approved' when 'restore' then 'approved' when 'reject' then 'rejected' when 'hide' then 'hidden' else status end,
    reason = case when p_action in ('reject', 'hide') then left(btrim(p_reason), 300) else null end where id = p.id and p_action in ('approve', 'reject', 'hide', 'restore');
  if not found then raise exception 'Unknown action'; end if;
end $$;

create or replace function alum.event_photo_remove(p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare p alum.event_photo; v_key text;
begin
  select * into p from alum.event_photo where id = p_id;
  if p.id is null or (p.member_id is distinct from alum.my_member(p.org_id) and not alum._event_admin(p.org_id, p.event_id)) then raise exception 'Photo not found'; end if;
  v_key := p.photo_key;
  update alum.event_photo set status = 'removed', photo_key = 'alumni/' || p.org_id::text || '/album/event/0/0/removed' where id = p.id;
  return v_key;
end $$;

create or replace function alum.event_photo_key(p_id bigint) returns text
language plpgsql stable security definer set search_path = '' as $$
declare p alum.event_photo;
begin
  select * into p from alum.event_photo where id = p_id and status <> 'removed';
  if p.id is null then return null; end if;
  if p.member_id = alum.my_member(p.org_id) or alum._event_admin(p.org_id, p.event_id) or alum.is_office(p.org_id)
     or (p.status = 'approved' and exists (select 1 from alum.registration g where g.event_id = p.event_id and g.member_id = alum.my_member(g.org_id) and g.status = 'confirmed')) then return p.photo_key; end if;
  return null;
end $$;

-- ------------------------------------------------------------------ grants and trail
do $g$
declare f text;
begin
  foreach f in array array[
    'alum.business_save(uuid,bigint,text,text,text,text,text,text,text)', 'alum.business_offer_save(bigint,text,text,text,text,date,text)', 'alum.business_close(text,bigint)',
    'alum.business_moderate(text,bigint,boolean,text)', 'alum.business_directory(uuid,text,text,boolean,int,int)',
    'alum.yearbook_list(uuid)', 'alum.yearbook_entries(uuid,int,text,int,bigint)', 'alum.yearbook_entry_add(uuid,int,text,text,text)', 'alum.yearbook_entry_action(bigint,text,text)',
    'alum.yearbook_entry_remove(bigint)', 'alum.yearbook_photo_key(bigint)', 'alum.event_photo_add(bigint,text,text)', 'alum.event_photos(bigint,text,int)',
    'alum.event_photo_action(bigint,text,text)', 'alum.event_photo_remove(bigint)', 'alum.event_photo_key(bigint)', 'alum._batch_admin(uuid,int)', 'alum._my_batch(uuid)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $g$;

select alum.audit_attach(t) from unnest(array['alum.business', 'alum.business_offer', 'alum.yearbook', 'alum.yearbook_entry', 'alum.event_photo']::regclass[]) t;
do $w$
begin
  if to_regprocedure('alum.attach_write_guard(regclass)') is not null then
    perform alum.attach_write_guard(t) from unnest(array['alum.business', 'alum.business_offer', 'alum.yearbook', 'alum.yearbook_entry', 'alum.event_photo']::regclass[]) t;
  end if;
end $w$;

commit;

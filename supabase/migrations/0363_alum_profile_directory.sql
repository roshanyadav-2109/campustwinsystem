-- Eternity Alumni, package B: profile, career, per-field privacy, the one directory.
--
-- * alum.member gets profile columns (headline, bio, photo, industry, skills, links, map position, ...) and the
--   columns the verification and graduate-import hook (0364) rely on (verified_via, source_product, source_ref,
--   merged_into, edited_by_member, kind). Adding them all here lets member_rules protect them from the first day.
-- * alum.career, alum.study, alum.privacy (per field: none | batch | chapter | alumni | public).
-- * ONE visibility implementation: alum._dir_rows(org). directory_v2, directory (old signature kept), the facets,
--   the map and profile_view all read it, so search, counts and pins can never show what a field hides.
--   Filters run on the already-hidden values (searching a hidden employer finds nothing); facet and map cells
--   under 5 people are left out for everyone except the alumni office.
-- * 'chapter' visibility fails closed until the chapters tables exist (package C).
-- Idempotent. Contact details (email, phone) are never returned by any directory function.

begin;

-- ------------------------------------------------------------ member columns
alter table alum.member
  add column if not exists kind              text    not null default 'alumnus',
  add column if not exists adult_attested    boolean not null default false,
  add column if not exists headline          text,
  add column if not exists bio               text,
  add column if not exists photo_key         text,
  add column if not exists industry          text,
  add column if not exists work_mode         text,
  add column if not exists lat               numeric(6,2),
  add column if not exists lng               numeric(6,2),
  add column if not exists map_pin           boolean not null default false,
  add column if not exists skills            text[]  not null default '{}',
  add column if not exists links             jsonb   not null default '{}',
  add column if not exists campus            text,
  add column if not exists batch_label       text,
  add column if not exists last_confirmed_at timestamptz,
  add column if not exists edited_by_member  text[]  not null default '{}',
  add column if not exists verified_via      text,
  add column if not exists source_product    text,
  add column if not exists source_ref        text,
  add column if not exists merged_into       bigint;

do $$ begin
  begin alter table alum.member add constraint member_kind_ck check (kind in ('alumnus', 'student')); exception when duplicate_object then null; end;
  begin alter table alum.member add constraint member_student_adult_ck check (kind <> 'student' or adult_attested); exception when duplicate_object then null; end;
  begin alter table alum.member add constraint member_headline_ck check (headline is null or char_length(headline) <= 160); exception when duplicate_object then null; end;
  begin alter table alum.member add constraint member_bio_ck check (bio is null or char_length(bio) <= 1500); exception when duplicate_object then null; end;
  begin alter table alum.member add constraint member_photo_ck check (photo_key is null or photo_key ~ '^alumni/[0-9a-f-]{36}/photo/[0-9]+/[A-Za-z0-9._-]{1,120}$'); exception when duplicate_object then null; end;
  begin alter table alum.member add constraint member_industry_ck check (industry is null or char_length(industry) <= 80); exception when duplicate_object then null; end;
  begin alter table alum.member add constraint member_work_mode_ck check (work_mode is null or work_mode in ('onsite', 'hybrid', 'remote')); exception when duplicate_object then null; end;
  begin alter table alum.member add constraint member_lat_ck check (lat is null or lat between -90 and 90); exception when duplicate_object then null; end;
  begin alter table alum.member add constraint member_lng_ck check (lng is null or lng between -180 and 180); exception when duplicate_object then null; end;
  begin alter table alum.member add constraint member_skills_ck check (cardinality(skills) <= 20); exception when duplicate_object then null; end;
  begin alter table alum.member add constraint member_links_ck check (jsonb_typeof(links) = 'object' and char_length(links::text) <= 1200); exception when duplicate_object then null; end;
  begin alter table alum.member add constraint member_campus_ck check (campus is null or char_length(campus) <= 80); exception when duplicate_object then null; end;
  begin alter table alum.member add constraint member_batch_label_ck check (batch_label is null or char_length(batch_label) <= 60); exception when duplicate_object then null; end;
  begin alter table alum.member add constraint member_verified_via_ck check (verified_via is null or verified_via in ('institution_record', 'claim', 'batch_admin', 'proof', 'office')); exception when duplicate_object then null; end;
  begin alter table alum.member add constraint member_source_ck check ((source_product is null) = (source_ref is null) and (source_product is null or (char_length(source_product) <= 40 and char_length(source_ref) <= 120))); exception when duplicate_object then null; end;
  begin alter table alum.member add constraint member_merged_fk foreign key (org_id, merged_into) references alum.member (org_id, id) deferrable initially deferred; exception when duplicate_object then null; end;
end $$;
create unique index if not exists member_org_source on alum.member (org_id, source_product, source_ref) where source_ref is not null;
create index if not exists member_org_roll on alum.member (org_id, lower(roll_number)) where roll_number is not null;
create index if not exists member_org_name_batch on alum.member (org_id, lower(full_name), batch_year);

-- ------------------------------------------------------------ member rules (taken from the live definition)
-- Added: the new protected columns, and a trusted switch for this package's own definer functions
-- (a definer function still carries the caller's JWT, so the old check would block a claim or a merge).
create or replace function alum.member_rules() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.email is not null then new.email := lower(btrim(new.email)); end if;
  if new.user_id is null and new.email is not null and new.status = 'verified' then
    select u.id into new.user_id from auth.users u where lower(u.email) = new.email limit 1;
  end if;
  if tg_op = 'UPDATE' then
    new.updated_at := now();
    if new.status = 'verified' and old.status <> 'verified' then
      new.verified_at := now(); new.verified_by := auth.uid();
    end if;
    if coalesce(auth.role(), '') = 'authenticated' and coalesce(current_setting('alum.trusted', true), '') <> 'on'
       and not alum.is_staff(new.org_id) then
      if (new.status, new.email, new.batch_year, new.roll_number, new.user_id, new.org_id, new.verified_at, new.source,
          new.kind, new.adult_attested, new.verified_via, new.source_product, new.source_ref, new.merged_into, new.edited_by_member)
         is distinct from
         (old.status, old.email, old.batch_year, old.roll_number, old.user_id, old.org_id, old.verified_at, old.source,
          old.kind, old.adult_attested, old.verified_via, old.source_product, old.source_ref, old.merged_into, old.edited_by_member) then
        raise exception 'Only the alumni office can change status, email, batch or roll number';
      end if;
    end if;
  elsif tg_op = 'INSERT' then
    if new.status = 'verified' then new.verified_at := now(); new.verified_by := auth.uid(); end if;
    if coalesce(auth.role(), '') = 'authenticated' and coalesce(current_setting('alum.trusted', true), '') <> 'on'
       and not alum.is_staff(new.org_id)
       and (new.kind <> 'alumnus' or new.adult_attested or new.verified_via is not null or new.source_product is not null or new.merged_into is not null) then
      raise exception 'Only the alumni office can set these fields';
    end if;
  end if;
  return new;
end $$;

-- Which fields the alumnus changed himself: a later graduate import never overwrites these.
create or replace function alum.member_track_edits() returns trigger
language plpgsql security definer set search_path = '' as $$
declare f text; n jsonb := to_jsonb(new); o jsonb := to_jsonb(old);
begin
  if auth.uid() is null or auth.uid() is distinct from old.user_id or coalesce(current_setting('alum.trusted', true), '') = 'on' then return new; end if;
  foreach f in array array['programme', 'company', 'job_title', 'higher_studies', 'city', 'country', 'phone', 'linkedin_url', 'headline', 'bio',
                           'photo_key', 'industry', 'work_mode', 'skills', 'links', 'campus', 'batch_label'] loop
    if n -> f is distinct from o -> f and not (f = any (new.edited_by_member)) then
      new.edited_by_member := new.edited_by_member || f;
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists member_track_edits on alum.member;
create trigger member_track_edits before update on alum.member for each row execute function alum.member_track_edits();

-- ------------------------------------------------------------ career, study, privacy
create table if not exists alum.career (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  member_id  bigint not null,
  company    text not null check (char_length(btrim(company)) between 1 and 120),
  title      text check (title is null or char_length(title) <= 120),
  industry   text check (industry is null or char_length(industry) <= 80),
  city       text check (city is null or char_length(city) <= 80),
  country    text check (country is null or char_length(country) <= 60),
  from_date  date,
  to_date    date,
  is_current boolean not null default false,
  created_at timestamptz not null default now(),
  foreign key (org_id, member_id) references alum.member (org_id, id) on delete cascade,
  check (to_date is null or from_date is null or to_date >= from_date),
  check (not is_current or to_date is null)
);
create index if not exists career_member on alum.career (org_id, member_id);

create table if not exists alum.study (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  member_id   bigint not null,
  institution text not null check (char_length(btrim(institution)) between 1 and 160),
  course      text check (course is null or char_length(course) <= 120),
  year        smallint check (year is null or year between 1900 and 2100),
  created_at  timestamptz not null default now(),
  foreign key (org_id, member_id) references alum.member (org_id, id) on delete cascade
);
create index if not exists study_member on alum.study (org_id, member_id);

create table if not exists alum.privacy (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  member_id  bigint not null,
  field      text not null check (field in ('email', 'phone', 'employer', 'higher_studies', 'city', 'country', 'linkedin', 'links',
                                            'headline', 'bio', 'photo', 'industry', 'skills', 'work_mode', 'salary')),
  visible_to text not null check (visible_to in ('none', 'batch', 'chapter', 'alumni', 'public')),
  updated_at timestamptz not null default now(),
  primary key (member_id, field),
  foreign key (org_id, member_id) references alum.member (org_id, id) on delete cascade
);
create index if not exists privacy_org on alum.privacy (org_id);

-- Keep the headline job on the record in step with the current career entry.
create or replace function alum.career_sync() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.is_current then
    update alum.member set company = new.company, job_title = new.title, industry = coalesce(new.industry, industry)
    where id = new.member_id and org_id = new.org_id;
  end if;
  return null;
end $$;
drop trigger if exists career_sync on alum.career;
create trigger career_sync after insert or update on alum.career for each row execute function alum.career_sync();

alter table alum.career  enable row level security;
alter table alum.study   enable row level security;
alter table alum.privacy enable row level security;
do $$
declare t text;
begin
  foreach t in array array['career', 'study'] loop
    execute format('drop policy if exists %1$s_read on alum.%1$s', t);
    execute format('create policy %1$s_read on alum.%1$s for select to authenticated using (alum.is_staff(org_id) or member_id = alum.my_member(org_id))', t);
    execute format('drop policy if exists %1$s_staff on alum.%1$s', t);
    execute format('create policy %1$s_staff on alum.%1$s for all to authenticated using (alum.is_staff(org_id)) with check (alum.is_staff(org_id))', t);
    execute format('drop policy if exists %1$s_self on alum.%1$s', t);
    execute format('create policy %1$s_self on alum.%1$s for all to authenticated using (member_id = alum.my_member(org_id)) with check (member_id = alum.my_member(org_id))', t);
  end loop;
end $$;
drop policy if exists privacy_read on alum.privacy;
create policy privacy_read on alum.privacy for select to authenticated using (alum.is_staff(org_id) or member_id = alum.my_member(org_id));
drop policy if exists privacy_self on alum.privacy;
create policy privacy_self on alum.privacy for all to authenticated
  using (member_id = alum.my_member(org_id)) with check (member_id = alum.my_member(org_id));

-- ------------------------------------------------------------ visibility
create or replace function alum._pdef(p_field text) returns text language sql immutable as $$
  select case when p_field in ('city', 'country', 'headline', 'photo', 'bio', 'skills', 'industry', 'work_mode') then 'alumni' else 'none' end
$$;

create or replace function alum._lvl_ok(p_level text, p_vbatch int, p_tbatch int, p_shared boolean) returns boolean
language sql immutable as $$
  select case p_level when 'public' then true when 'alumni' then true
    when 'batch' then p_vbatch is not null and p_vbatch = p_tbatch
    when 'chapter' then coalesce(p_shared, false) else false end
$$;

-- level for a field from a member's privacy settings (jsonb of field -> level); staff and the person themselves see everything
create or replace function alum._can(p_j jsonb, p_field text, p_all boolean, p_vbatch int, p_tbatch int, p_shared boolean) returns boolean
language sql immutable as $$
  select p_all or alum._lvl_ok(coalesce(p_j ->> p_field, alum._pdef(p_field)), p_vbatch, p_tbatch, p_shared)
$$;

-- People who share a chapter with me. Package C creates the chapter tables; until then, or if their shape differs,
-- nobody shares a chapter (fails closed).
create or replace function alum._chapter_mates(p_org uuid, p_me bigint) returns bigint[]
language plpgsql stable security definer set search_path = '' as $$
declare r bigint[];
begin
  if to_regclass('alum.chapter_member') is null then return '{}'; end if;
  begin
    execute 'select coalesce(array_agg(distinct b.member_id), ''{}'') from alum.chapter_member a join alum.chapter_member b on b.chapter_id = a.chapter_id where a.org_id = $1 and a.member_id = $2'
      into r using p_org, p_me;
  exception when others then r := '{}';
  end;
  return coalesce(r, '{}');
end $$;

-- The one place that decides what the signed-in viewer sees of each listed alumnus.
create or replace function alum._dir_rows(p_org uuid)
returns table (id bigint, full_name text, batch_year smallint, programme text, campus text, batch_label text, headline text, photo_key text,
               city text, country text, industry text, work_mode text, company text, job_title text, higher_studies text, skills text[],
               linkedin_url text, lat numeric, lng numeric, map_pin boolean, is_me boolean, kind text)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_staff boolean := alum.is_staff(p_org);
  v_me bigint := alum.my_member(p_org);
  v_vb int; v_mates bigint[] := '{}';
begin
  if not v_staff and alum.role(p_org) is distinct from 'member' then return; end if;
  if v_me is not null then
    select x.batch_year into v_vb from alum.member x where x.id = v_me;
    v_mates := alum._chapter_mates(p_org, v_me);
  end if;
  return query
  select m.id, m.full_name, m.batch_year, m.programme, m.campus, m.batch_label,
    case when alum._can(pj.j, 'headline', c.a, v_vb, m.batch_year, c.sh) then m.headline end,
    case when alum._can(pj.j, 'photo', c.a, v_vb, m.batch_year, c.sh) then m.photo_key end,
    case when alum._can(pj.j, 'city', c.a, v_vb, m.batch_year, c.sh) then m.city end,
    case when alum._can(pj.j, 'country', c.a, v_vb, m.batch_year, c.sh) then m.country end,
    case when alum._can(pj.j, 'industry', c.a, v_vb, m.batch_year, c.sh) then m.industry end,
    case when alum._can(pj.j, 'work_mode', c.a, v_vb, m.batch_year, c.sh) then m.work_mode end,
    case when alum._can(pj.j, 'employer', c.a, v_vb, m.batch_year, c.sh) then m.company end,
    case when alum._can(pj.j, 'employer', c.a, v_vb, m.batch_year, c.sh) then m.job_title end,
    case when alum._can(pj.j, 'higher_studies', c.a, v_vb, m.batch_year, c.sh) then m.higher_studies end,
    case when alum._can(pj.j, 'skills', c.a, v_vb, m.batch_year, c.sh) then m.skills else '{}'::text[] end,
    case when alum._can(pj.j, 'linkedin', c.a, v_vb, m.batch_year, c.sh) then m.linkedin_url end,
    case when alum._can(pj.j, 'city', c.a, v_vb, m.batch_year, c.sh) then m.lat end,
    case when alum._can(pj.j, 'city', c.a, v_vb, m.batch_year, c.sh) then m.lng end,
    m.map_pin, coalesce(m.id = v_me, false), m.kind
  from alum.member m
  left join lateral (select jsonb_object_agg(p.field, p.visible_to) j from alum.privacy p where p.member_id = m.id) pj on true
  cross join lateral (select (v_staff or coalesce(m.id = v_me, false)) a, (m.id = any (v_mates)) sh) c
  where m.org_id = p_org and m.status = 'verified' and m.merged_into is null
    and (v_staff or (m.show_in_directory and m.kind = 'alumnus') or m.id = v_me);
end $$;

create or replace function alum._like(p text) returns text language sql immutable as $$
  select nullif(replace(replace(replace(btrim(coalesce(p, '')), '\', '\\'), '%', '\%'), '_', '\_'), '')
$$;

create or replace function alum.directory_v2(
  p_org uuid, p_q text default null, p_batch int default null, p_programme text default null, p_campus text default null,
  p_city text default null, p_country text default null, p_company text default null, p_industry text default null,
  p_skill text default null, p_limit int default 50, p_offset int default 0)
returns table (id bigint, full_name text, batch_year smallint, programme text, campus text, batch_label text, headline text, photo_key text,
               city text, country text, industry text, work_mode text, company text, job_title text, higher_studies text, skills text[],
               linkedin_url text, is_me boolean, total bigint)
language plpgsql stable security definer set search_path = '' as $$
declare
  q text := alum._like(p_q); pr text := alum._like(p_programme); ca text := alum._like(p_campus); ci text := alum._like(p_city);
  co text := alum._like(p_country); cm text := alum._like(p_company); ind text := alum._like(p_industry); sk text := alum._like(p_skill);
begin
  return query
  select r.id, r.full_name, r.batch_year, r.programme, r.campus, r.batch_label, r.headline, r.photo_key, r.city, r.country, r.industry,
         r.work_mode, r.company, r.job_title, r.higher_studies, r.skills, r.linkedin_url, r.is_me, count(*) over ()
  from alum._dir_rows(p_org) r
  where (q is null or r.full_name ilike '%' || q || '%' or r.company ilike '%' || q || '%' or r.programme ilike '%' || q || '%'
         or r.job_title ilike '%' || q || '%' or r.headline ilike '%' || q || '%')
    and (p_batch is null or r.batch_year = p_batch)
    and (pr is null or r.programme ilike '%' || pr || '%')
    and (ca is null or r.campus ilike '%' || ca || '%')
    and (ci is null or r.city ilike '%' || ci || '%')
    and (co is null or r.country ilike '%' || co || '%')
    and (cm is null or r.company ilike '%' || cm || '%')
    and (ind is null or r.industry ilike '%' || ind || '%')
    and (sk is null or exists (select 1 from unnest(r.skills) s where s ilike '%' || sk || '%'))
  order by r.batch_year desc nulls last, r.full_name
  limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0);
end $$;

-- The 0059 signature stays (the deployed page calls it); it now honours the per-field choices.
create or replace function alum.directory(
  p_org uuid, p_q text default null, p_batch int default null, p_city text default null, p_limit int default 50, p_offset int default 0)
returns table (id bigint, full_name text, batch_year smallint, programme text, company text,
               job_title text, higher_studies text, city text, linkedin_url text, total bigint)
language sql stable security definer set search_path = '' as $$
  select d.id, d.full_name, d.batch_year, d.programme, d.company, d.job_title, d.higher_studies, d.city, d.linkedin_url, d.total
  from alum.directory_v2(p_org, p_q, p_batch, null, null, p_city, null, null, null, null, p_limit, p_offset) d
$$;

-- Facet counts in one query. Cells under 5 people are left out (the office sees exact counts).
create or replace function alum.directory_facets(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_staff boolean := alum.is_staff(p_org); out jsonb;
begin
  with r as materialized (select x.batch_year, x.programme, x.campus, x.country, x.industry from alum._dir_rows(p_org) x),
  f as (
    select 'batch' dim, batch_year::text k, count(*) n from r where batch_year is not null group by 2
    union all select 'programme', programme, count(*) from r where programme is not null group by 2
    union all select 'campus', campus, count(*) from r where campus is not null group by 2
    union all select 'country', country, count(*) from r where country is not null group by 2
    union all select 'industry', industry, count(*) from r where industry is not null group by 2),
  ranked as (select dim, k, n, row_number() over (partition by dim order by n desc, k) rn from f where v_staff or n >= 5)
  select coalesce(jsonb_object_agg(dim, items), '{}') into out
  from (select dim, jsonb_agg(jsonb_build_object('k', k, 'n', n) order by n desc, k) items from ranked where rn <= 30 group by dim) z;
  return out;
end $$;

-- City bubbles (cells under 5 left out for non-office viewers) and pins only for alumni who chose "show me on the map".
create or replace function alum.directory_map(p_org uuid)
returns table (kind text, city text, country text, lat numeric, lng numeric, n bigint, member_id bigint, name text)
language plpgsql stable security definer set search_path = '' as $$
declare v_staff boolean := alum.is_staff(p_org);
begin
  return query
  with r as materialized (select * from alum._dir_rows(p_org) x where x.city is not null)
  select 'city'::text, g.city, g.country, g.lat, g.lng, g.n, null::bigint, null::text
  from (select r.city, r.country, avg(r.lat) lat, avg(r.lng) lng, count(*) n from r group by r.city, r.country) g
  where v_staff or g.n >= 5
  union all
  select 'pin', r.city, r.country, r.lat, r.lng, 1, r.id, r.full_name from r where r.map_pin and r.lat is not null and r.lng is not null;
end $$;

-- One alumnus as the viewer may see them (never email or phone), with career and study when allowed.
create or replace function alum.profile_view(p_org uuid, p_member bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_staff boolean := alum.is_staff(p_org); v_me bigint := alum.my_member(p_org); v_vb int; v_mates bigint[] := '{}';
  m alum.member; pj jsonb; v_all boolean; v_sh boolean; row_ jsonb; v_career jsonb := '[]'; v_study jsonb := '[]';
begin
  select to_jsonb(r) into row_ from alum._dir_rows(p_org) r where r.id = p_member;
  if row_ is null then return null; end if;
  select * into m from alum.member where id = p_member and org_id = p_org;
  select jsonb_object_agg(p.field, p.visible_to) into pj from alum.privacy p where p.member_id = p_member;
  if v_me is not null then select x.batch_year into v_vb from alum.member x where x.id = v_me; v_mates := alum._chapter_mates(p_org, v_me); end if;
  v_all := v_staff or coalesce(p_member = v_me, false); v_sh := p_member = any (v_mates);
  if alum._can(pj, 'employer', v_all, v_vb, m.batch_year, v_sh) then
    select coalesce(jsonb_agg(to_jsonb(c) - 'org_id' - 'member_id' order by c.is_current desc, c.from_date desc nulls last), '[]') into v_career from alum.career c where c.member_id = p_member;
  end if;
  if alum._can(pj, 'higher_studies', v_all, v_vb, m.batch_year, v_sh) then
    select coalesce(jsonb_agg(to_jsonb(s) - 'org_id' - 'member_id' order by s.year desc nulls last), '[]') into v_study from alum.study s where s.member_id = p_member;
  end if;
  return row_ || jsonb_build_object('career', v_career, 'study', v_study,
    'bio', case when alum._can(pj, 'bio', v_all, v_vb, m.batch_year, v_sh) then m.bio end,
    'links', case when alum._can(pj, 'links', v_all, v_vb, m.batch_year, v_sh) then m.links else '{}'::jsonb end,
    'last_confirmed_at', m.last_confirmed_at);
end $$;

-- May the viewer see this field of this alumnus? (the photo download route asks this)
create or replace function alum.can_view_field(p_org uuid, p_member bigint, p_field text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_staff boolean := alum.is_staff(p_org); v_me bigint := alum.my_member(p_org); v_vb int; t alum.member; pj jsonb;
begin
  if not v_staff and alum.role(p_org) is distinct from 'member' then return false; end if;
  select * into t from alum.member where id = p_member and org_id = p_org and status = 'verified' and merged_into is null;
  if not found then return false; end if;
  if v_staff or p_member = v_me then return true; end if;
  if not t.show_in_directory or t.kind <> 'alumnus' then return false; end if;
  select x.batch_year into v_vb from alum.member x where x.id = v_me;
  select jsonb_object_agg(p.field, p.visible_to) into pj from alum.privacy p where p.member_id = p_member;
  return alum._can(pj, p_field, false, v_vb, t.batch_year, p_member = any (alum._chapter_mates(p_org, v_me)));
end $$;

-- "Still at X?": the alumnus confirms their details are current (the yearly in-app prompt).
create or replace function alum.confirm_profile(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := alum.my_member(p_org);
begin
  if v_me is null then raise exception 'Your alumni record is not linked to this login'; end if;
  update alum.member set last_confirmed_at = now() where id = v_me and org_id = p_org;
end $$;

-- ------------------------------------------------------------ grants
grant select, insert, update, delete on alum.career, alum.study, alum.privacy to authenticated, service_role;
grant usage, select on all sequences in schema alum to authenticated, service_role;
revoke all on function alum._pdef(text), alum._lvl_ok(text, int, int, boolean), alum._can(jsonb, text, boolean, int, int, boolean),
  alum._chapter_mates(uuid, bigint), alum._dir_rows(uuid), alum._like(text), alum.career_sync(), alum.member_track_edits() from public, anon, authenticated;
revoke all on function alum.directory_v2(uuid, text, int, text, text, text, text, text, text, text, int, int), alum.directory_facets(uuid),
  alum.directory_map(uuid), alum.profile_view(uuid, bigint), alum.can_view_field(uuid, bigint, text), alum.confirm_profile(uuid) from public, anon;
grant execute on function alum.directory_v2(uuid, text, int, text, text, text, text, text, text, text, int, int), alum.directory_facets(uuid),
  alum.directory_map(uuid), alum.profile_view(uuid, bigint), alum.can_view_field(uuid, bigint, text), alum.confirm_profile(uuid),
  alum.directory(uuid, text, int, text, int, int) to authenticated, service_role;

commit;

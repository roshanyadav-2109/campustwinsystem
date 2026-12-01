-- 0355: Eternity Desk knowledge base (package E).
--   desk.article          + slug, audience public|requesters|agents, created_by/updated_by, version, full-text search column
--   desk.article_version  every saved version (last 50 kept), restorable
--   desk.article_related  up to 5 related articles
--   desk.article_stat     views (sampled), helpful yes/no, "solved it" deflections: one row per article, kept apart so counting never churns the article or its trail
--   desk.article_vote     one vote per visitor per article (visitor = hash made by the server, never an address)
--   public RPCs (service role only, scoped to ONE organisation by its public code): kb_list, kb_get, kb_suggest, kb_feedback
--   agent RPCs: article_save, article_restore, article_set_related, kb_search_agent
-- Public pages only ever see published articles whose audience is "public". "requesters" articles are for the tracker and the API,
-- "agents" articles never leave the signed-in app. Idempotent.
begin;

-- ------------------------------------------------------------------ who may edit
-- Owner and desk admin always (the platform owner for support); an agent or team lead only when a desk admin has granted it ("KB edit if granted").
create table if not exists desk.kb_editor (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  granted_by uuid,
  granted_at timestamptz not null default now(),
  primary key (org_id, user_id)
);

create or replace function desk.kb_can_edit(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select desk.role(p_org) = 'admin'
      or (desk.role(p_org) is not null and desk.has_role(p_org, 'agent')
          and exists (select 1 from desk.kb_editor k where k.org_id = p_org and k.user_id = auth.uid()))
$$;

-- Switch "may edit the knowledge base" on or off for one person who already works in the desk.
create or replace function desk.kb_editor_set(p_org uuid, p_user uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (desk.has_role(p_org, 'owner') or desk.has_role(p_org, 'desk_admin')) then raise exception 'Only an owner or desk admin can give this'; end if;
  if p_on then
    if not exists (select 1 from desk.agents(p_org) a where a.user_id = p_user) then raise exception 'Choose someone who works tickets in this desk'; end if;
    insert into desk.kb_editor (org_id, user_id, granted_by) values (p_org, p_user, auth.uid()) on conflict do nothing;
  else
    delete from desk.kb_editor where org_id = p_org and user_id = p_user;
  end if;
end $$;

-- ------------------------------------------------------------------ article columns
alter table desk.article add column if not exists slug text;
alter table desk.article add column if not exists audience text not null default 'public';
alter table desk.article add column if not exists version integer not null default 1;
alter table desk.article add column if not exists created_by uuid;
alter table desk.article add column if not exists updated_by uuid;
alter table desk.article add column if not exists created_at timestamptz not null default now();
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'article_audience_chk') then
    alter table desk.article add constraint article_audience_chk check (audience in ('public', 'requesters', 'agents'));
  end if;
  if not exists (select 1 from pg_attribute where attrelid = 'desk.article'::regclass and attname = 'search' and not attisdropped) then
    alter table desk.article add column search tsvector generated always as (
      setweight(to_tsvector('english', coalesce(title, '')), 'A') || setweight(to_tsvector('english', coalesce(body, '')), 'B')) stored;
  end if;
end $$;
create index if not exists article_search on desk.article using gin (search);
create index if not exists article_org_audience on desk.article (org_id, audience, published, updated_at desc);

-- Slug: from the title when empty, made unique inside the organisation (-2, -3 ...). Version counts up when the words change.
create or replace function desk._article_rules() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_base text; v_try text; v_n integer := 1;
begin
  if tg_op = 'INSERT' then
    new.version := 1; new.created_by := coalesce(new.created_by, auth.uid()); new.updated_by := coalesce(new.updated_by, auth.uid());
  elsif new.title is distinct from old.title or new.body is distinct from old.body or new.audience is distinct from old.audience or new.published is distinct from old.published then
    new.version := old.version + 1; new.updated_by := coalesce(auth.uid(), old.updated_by); new.updated_at := now();
  end if;
  if new.slug is null or btrim(new.slug) = '' then
    v_base := trim(both '-' from left(regexp_replace(lower(new.title), '[^a-z0-9]+', '-', 'g'), 70));
    if v_base = '' then v_base := 'article'; end if;
    v_try := v_base;
    while exists (select 1 from desk.article a where a.org_id = new.org_id and a.slug = v_try and a.id is distinct from new.id) and v_n < 200 loop
      v_n := v_n + 1; v_try := left(v_base, 70) || '-' || v_n;
    end loop;
    new.slug := v_try;
  else
    new.slug := lower(btrim(new.slug));
  end if;
  if new.slug !~ '^[a-z0-9][a-z0-9-]{0,78}$' then raise exception 'The web address of an article uses small letters, numbers and dashes only'; end if;
  return new;
end $$;
drop trigger if exists article_rules on desk.article;
create trigger article_rules before insert or update on desk.article for each row execute function desk._article_rules();

-- fill slugs of the articles that already exist (the trigger does the work)
update desk.article set title = title where slug is null;
alter table desk.article alter column slug set not null;
create unique index if not exists article_slug on desk.article (org_id, slug);

-- ------------------------------------------------------------------ versions
create table if not exists desk.article_version (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  article_id bigint not null references desk.article(id) on delete cascade,
  version    integer not null,
  title      text not null,
  body       text not null,
  audience   text not null,
  published  boolean not null,
  edited_by  uuid,
  created_at timestamptz not null default now(),
  unique (article_id, version)
);
create index if not exists article_version_org on desk.article_version (org_id);

create or replace function desk._article_version() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into desk.article_version (org_id, article_id, version, title, body, audience, published, edited_by)
  values (new.org_id, new.id, new.version, new.title, new.body, new.audience, new.published, coalesce(new.updated_by, auth.uid()))
  on conflict (article_id, version) do nothing;
  delete from desk.article_version v where v.article_id = new.id and v.version <= new.version - 50;
  return null;
end $$;
drop trigger if exists article_version on desk.article;
create trigger article_version after insert or update on desk.article for each row execute function desk._article_version();
-- versions of the articles already there: one starting point each
insert into desk.article_version (org_id, article_id, version, title, body, audience, published, edited_by)
select a.org_id, a.id, a.version, a.title, a.body, a.audience, a.published, a.updated_by from desk.article a
on conflict (article_id, version) do nothing;

-- ------------------------------------------------------------------ related, stats, votes
create table if not exists desk.article_related (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  article_id bigint not null references desk.article(id) on delete cascade,
  related_id bigint not null references desk.article(id) on delete cascade,
  position   smallint not null default 0,
  primary key (article_id, related_id),
  check (article_id <> related_id)
);
create index if not exists article_related_org on desk.article_related (org_id);

create table if not exists desk.article_stat (
  article_id bigint primary key references desk.article(id) on delete cascade,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  views      bigint not null default 0,
  yes        integer not null default 0,
  no         integer not null default 0,
  deflected  integer not null default 0
);
create index if not exists article_stat_org on desk.article_stat (org_id);

create table if not exists desk.article_vote (
  article_id bigint not null references desk.article(id) on delete cascade,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  voter      text not null check (voter ~ '^[0-9a-f]{16,64}$'),
  kind       text not null check (kind in ('yes', 'no', 'deflected')),
  created_at timestamptz not null default now(),
  primary key (article_id, voter, kind)
);
create index if not exists article_vote_org on desk.article_vote (org_id);

-- ------------------------------------------------------------------ row security
alter table desk.kb_editor       enable row level security;
alter table desk.article_version enable row level security;
alter table desk.article_related enable row level security;
alter table desk.article_stat    enable row level security;
alter table desk.article_vote    enable row level security;

drop policy if exists article_read on desk.article;
create policy article_read on desk.article for select to authenticated using (desk.role(org_id) is not null);
drop policy if exists article_write on desk.article;
create policy article_write on desk.article for all to authenticated using (desk.kb_can_edit(org_id)) with check (desk.kb_can_edit(org_id));

drop policy if exists kb_editor_read on desk.kb_editor;
create policy kb_editor_read on desk.kb_editor for select to authenticated using (user_id = auth.uid() or desk.has_role(org_id, 'desk_admin') or desk.has_role(org_id, 'owner'));
drop policy if exists article_version_read on desk.article_version;
create policy article_version_read on desk.article_version for select to authenticated using (desk.kb_can_edit(org_id));
drop policy if exists article_related_read on desk.article_related;
create policy article_related_read on desk.article_related for select to authenticated using (desk.role(org_id) is not null);
drop policy if exists article_stat_read on desk.article_stat;
create policy article_stat_read on desk.article_stat for select to authenticated using (desk.role(org_id) is not null);

revoke all on desk.kb_editor, desk.article_version, desk.article_related, desk.article_stat, desk.article_vote from public, anon, authenticated;
grant select on desk.kb_editor, desk.article_version, desk.article_related, desk.article_stat to authenticated;
grant select, insert, update, delete on desk.kb_editor, desk.article_version, desk.article_related, desk.article_stat, desk.article_vote to service_role;
grant usage, select on all sequences in schema desk to authenticated, service_role;

-- ------------------------------------------------------------------ agent side
-- Create or change an article (title, body, audience, category, published, slug). Returns the id.
create or replace function desk.article_save(p_org uuid, p_id bigint, p_title text, p_body text, p_category bigint, p_audience text, p_published boolean, p_slug text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint := p_id;
begin
  if not desk.kb_can_edit(p_org) then raise exception 'You cannot edit the knowledge base'; end if;
  if coalesce(p_audience, 'public') not in ('public', 'requesters', 'agents') then raise exception 'Choose who can read the article'; end if;
  if p_category is not null and not exists (select 1 from desk.category c where c.org_id = p_org and c.id = p_category) then raise exception 'Category not found'; end if;
  if v_id is null then
    insert into desk.article (org_id, title, body, category_id, audience, published, slug)
    values (p_org, btrim(p_title), btrim(p_body), p_category, coalesce(p_audience, 'public'), coalesce(p_published, true), nullif(btrim(p_slug), ''))
    returning id into v_id;
  else
    update desk.article a set title = btrim(p_title), body = btrim(p_body), category_id = p_category, audience = coalesce(p_audience, a.audience),
           published = coalesce(p_published, a.published), slug = coalesce(nullif(btrim(p_slug), ''), a.slug)
     where a.org_id = p_org and a.id = v_id;
    if not found then raise exception 'Article not found'; end if;
  end if;
  return v_id;
end $$;

create or replace function desk.article_restore(p_org uuid, p_article bigint, p_version integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not desk.kb_can_edit(p_org) then raise exception 'You cannot edit the knowledge base'; end if;
  update desk.article a set title = v.title, body = v.body, audience = v.audience, published = v.published
    from desk.article_version v
   where a.org_id = p_org and a.id = p_article and v.article_id = a.id and v.org_id = p_org and v.version = p_version;
  if not found then raise exception 'That version was not found'; end if;
end $$;

create or replace function desk.article_set_related(p_org uuid, p_article bigint, p_ids bigint[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_ids bigint[];
begin
  if not desk.kb_can_edit(p_org) then raise exception 'You cannot edit the knowledge base'; end if;
  if not exists (select 1 from desk.article a where a.org_id = p_org and a.id = p_article) then raise exception 'Article not found'; end if;
  select coalesce(array_agg(x order by o), '{}') into v_ids from (
    select distinct on (i) i as x, o from unnest(coalesce(p_ids, '{}')) with ordinality t(i, o) order by i, o) d
   where x <> p_article and exists (select 1 from desk.article r where r.org_id = p_org and r.id = x);
  if cardinality(v_ids) > 5 then raise exception 'At most 5 related articles'; end if;
  delete from desk.article_related where article_id = p_article and org_id = p_org;
  insert into desk.article_related (org_id, article_id, related_id, position)
  select p_org, p_article, x, (o - 1)::smallint from unnest(v_ids) with ordinality t(x, o);
end $$;

-- Search for the reply box: every kind of article an agent may read, best match first, plus the public link when there is one.
create or replace function desk.kb_search_agent(p_org uuid, p_q text, p_limit integer default 10)
returns table (id bigint, title text, slug text, audience text, published boolean, excerpt text, public_code text)
language sql stable security definer set search_path = '' as $$
  select a.id, a.title, a.slug, a.audience, a.published, left(regexp_replace(a.body, '\s+', ' ', 'g'), 200),
         case when a.audience = 'public' and a.published then (select s.public_code from desk.settings s where s.org_id = a.org_id) end
    from desk.article a
   where a.org_id = p_org and desk.role(p_org) is not null
     and (coalesce(btrim(p_q), '') = '' or a.search @@ websearch_to_tsquery('english', left(p_q, 100)) or a.title ilike '%' || replace(replace(left(btrim(p_q), 60), '%', ''), '_', '') || '%')
   order by case when coalesce(btrim(p_q), '') = '' then 0 else ts_rank_cd(a.search, websearch_to_tsquery('english', left(p_q, 100))) end desc, a.updated_at desc
   limit least(greatest(coalesce(p_limit, 10), 1), 25)
$$;

-- ------------------------------------------------------------------ public side (service role only; one organisation by its public code)
create or replace function desk._kb_org(p_code text) returns uuid
language sql stable security definer set search_path = '' as $$
  select s.org_id from desk.settings s where s.public_code = p_code and desk.subscribed(s.org_id)
$$;

create or replace function desk._kb_name(p_org uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(s.brand_name, ''), nullif(s.display_name, ''), (select o.name from core.organisation o where o.id = p_org), 'Help') from desk.settings s where s.org_id = p_org
$$;

create or replace function desk.kb_list(p_code text, p_q text default null, p_category bigint default null, p_limit integer default 50)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := desk._kb_org(p_code); v_q tsquery; v_rows jsonb;
begin
  if v_org is null then return null; end if;
  if coalesce(btrim(p_q), '') <> '' then v_q := websearch_to_tsquery('english', left(p_q, 100)); end if;
  select coalesce(jsonb_agg(to_jsonb(r) order by r.o), '[]') into v_rows from (
    select a.id, a.slug, a.title, left(regexp_replace(a.body, '\s+', ' ', 'g'), 180) as excerpt, c.name as category, a.category_id, a.updated_at,
           row_number() over (order by case when v_q is null then 0 else ts_rank_cd(a.search, v_q) end desc, a.updated_at desc) as o
      from desk.article a left join desk.category c on c.id = a.category_id and c.org_id = a.org_id
     where a.org_id = v_org and a.published and a.audience = 'public'
       and (p_category is null or a.category_id = p_category) and (v_q is null or a.search @@ v_q)
     order by o limit least(greatest(coalesce(p_limit, 50), 1), 100)) r;
  return jsonb_build_object('org_name', desk._kb_name(v_org), 'form_open', coalesce((select st.form_open from desk.settings st where st.org_id = v_org), false), 'articles', v_rows,
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.name), '[]') from desk.category c
                    where c.org_id = v_org and c.active and exists (select 1 from desk.article a where a.org_id = v_org and a.category_id = c.id and a.published and a.audience = 'public')));
end $$;

create or replace function desk.kb_get(p_code text, p_slug text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := desk._kb_org(p_code); a desk.article; v_name text; v_rel jsonb;
begin
  if v_org is null then return null; end if;
  select * into a from desk.article x where x.org_id = v_org and x.slug = lower(left(p_slug, 80)) and x.published and x.audience = 'public';
  if a.id is null then return null; end if;
  select c.name into v_name from desk.category c where c.id = a.category_id and c.org_id = v_org;
  select coalesce(jsonb_agg(jsonb_build_object('slug', r.slug, 'title', r.title) order by rl.position), '[]') into v_rel
    from desk.article_related rl join desk.article r on r.id = rl.related_id and r.org_id = v_org and r.published and r.audience = 'public'
   where rl.article_id = a.id;
  -- views are sampled (about 1 in 10, counted as 10) so a busy article does not write on every visit
  if random() < 0.1 then
    perform set_config('desk.quiet', 'on', true);
    insert into desk.article_stat as s (article_id, org_id, views) values (a.id, v_org, 10)
    on conflict (article_id) do update set views = s.views + 10;
    perform set_config('desk.quiet', 'off', true);
  end if;
  return jsonb_build_object('id', a.id, 'slug', a.slug, 'title', a.title, 'body', a.body, 'category', v_name, 'updated_at', a.updated_at, 'related', v_rel,
    'org_name', desk._kb_name(v_org), 'form_open', coalesce((select st.form_open from desk.settings st where st.org_id = v_org), false));
end $$;

-- Articles that may answer what someone is typing on the form: top 5 public matches (any of the words).
create or replace function desk.kb_suggest(p_code text, p_text text, p_limit integer default 5) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := desk._kb_org(p_code); v_q tsquery; v_words text;
begin
  if v_org is null then return '[]'::jsonb; end if;
  select string_agg(w, ' | ') into v_words from (
    select distinct w from regexp_split_to_table(lower(regexp_replace(left(coalesce(p_text, ''), 200), '[^a-zA-Z0-9 ]+', ' ', 'g')), '\s+') w
     where char_length(w) between 3 and 30 limit 12) x;
  if v_words is null then return '[]'::jsonb; end if;
  v_q := to_tsquery('english', v_words);
  return coalesce((select jsonb_agg(jsonb_build_object('slug', r.slug, 'title', r.title) order by r.rk desc) from (
    select a.slug, a.title, ts_rank_cd(a.search, v_q) rk from desk.article a
     where a.org_id = v_org and a.published and a.audience = 'public' and a.search @@ v_q
     order by rk desc limit least(greatest(coalesce(p_limit, 5), 1), 8)) r), '[]'::jsonb);
end $$;

-- "Was this helpful" (yes / no) and "this solved it, I will not raise a request" (deflected). One of each per visitor and article.
create or replace function desk.kb_feedback(p_code text, p_slug text, p_voter text, p_kind text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := desk._kb_org(p_code); v_id bigint; v_new boolean;
begin
  if v_org is null or p_kind not in ('yes', 'no', 'deflected') or p_voter is null or p_voter !~ '^[0-9a-f]{16,64}$' then return false; end if;
  select a.id into v_id from desk.article a where a.org_id = v_org and a.slug = lower(left(p_slug, 80)) and a.published and a.audience = 'public';
  if v_id is null then return false; end if;
  perform set_config('desk.quiet', 'on', true);
  insert into desk.article_vote (article_id, org_id, voter, kind) values (v_id, v_org, p_voter, p_kind) on conflict do nothing;
  get diagnostics v_new = row_count;
  if v_new then
    insert into desk.article_stat as s (article_id, org_id, yes, no, deflected)
    values (v_id, v_org, (p_kind = 'yes')::int, (p_kind = 'no')::int, (p_kind = 'deflected')::int)
    on conflict (article_id) do update set yes = s.yes + (p_kind = 'yes')::int, no = s.no + (p_kind = 'no')::int, deflected = s.deflected + (p_kind = 'deflected')::int;
  end if;
  perform set_config('desk.quiet', 'off', true);
  return v_new;
end $$;

-- ------------------------------------------------------------------ grants
revoke all on function desk.kb_can_edit(uuid), desk._article_rules(), desk._article_version(), desk._kb_org(text), desk._kb_name(uuid) from public, anon;
revoke execute on function desk._article_rules(), desk._article_version(), desk._kb_org(text), desk._kb_name(uuid) from authenticated;
grant execute on function desk.kb_can_edit(uuid) to authenticated, service_role;
revoke all on function desk.kb_editor_set(uuid, uuid, boolean) from public, anon;
grant execute on function desk.kb_editor_set(uuid, uuid, boolean) to authenticated, service_role;
revoke all on function desk.article_save(uuid, bigint, text, text, bigint, text, boolean, text), desk.article_restore(uuid, bigint, integer),
  desk.article_set_related(uuid, bigint, bigint[]), desk.kb_search_agent(uuid, text, integer) from public, anon;
grant execute on function desk.article_save(uuid, bigint, text, text, bigint, text, boolean, text), desk.article_restore(uuid, bigint, integer),
  desk.article_set_related(uuid, bigint, bigint[]), desk.kb_search_agent(uuid, text, integer) to authenticated, service_role;
revoke all on function desk.kb_list(text, text, bigint, integer), desk.kb_get(text, text), desk.kb_suggest(text, text, integer), desk.kb_feedback(text, text, text, text) from public, anon, authenticated;
grant execute on function desk.kb_list(text, text, bigint, integer), desk.kb_get(text, text), desk.kb_suggest(text, text, integer), desk.kb_feedback(text, text, text, text) to service_role;
grant execute on function desk._kb_org(text), desk._kb_name(uuid) to service_role;

notify pgrst, 'reload schema';
commit;

-- 0561 Product linking, part 2: which links exist, and which are switched on per institution account.
--
--   core.link_def      one row per link a builder ships (key, the two products, name). Registered by migration
--                      through core.link_register(); no row = the link does not exist.
--   core.link_setting  per account and link: enabled + settings jsonb. No row = off.
--   core.link_on(account, key)  true only when the account is active, BOTH products are subscribed (live) AND
--                      the link is switched on. Every source and handler checks this; alone, nothing changes.

begin;

create table if not exists core.link_def (
  key              text primary key check (key ~ '^[a-z][a-z0-9_]{2,60}$'),
  product_a        text not null references core.product(code) on update cascade,
  product_b        text not null references core.product(code) on update cascade,
  name             text not null check (char_length(name) between 2 and 120),
  description      text not null default '' check (char_length(description) <= 1000),
  default_settings jsonb not null default '{}'::jsonb check (jsonb_typeof(default_settings) = 'object'),
  sort             smallint not null default 100,
  created_at       timestamptz not null default now(),
  check (product_a <> product_b)
);
alter table core.link_def enable row level security;
revoke all on core.link_def from public, anon, authenticated;
grant select on core.link_def to service_role;

create table if not exists core.link_setting (
  account_id       uuid not null references core.institution_account(id) on delete cascade,
  link_key         text not null references core.link_def(key) on update cascade on delete cascade,
  enabled          boolean not null default false,
  settings         jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object'),
  updated_at       timestamptz not null default now(),
  updated_by       uuid,
  updated_by_email text,
  primary key (account_id, link_key)
);
create index if not exists link_setting_key on core.link_setting (link_key) where enabled;
alter table core.link_setting enable row level security;
revoke all on core.link_setting from public, anon, authenticated;
grant select on core.link_setting to service_role;

-- Registering a link (migrations of link builders only). Re-running updates the name and description.
create or replace function core.link_register(p_key text, p_product_a text, p_product_b text, p_name text,
                                              p_description text default '', p_default_settings jsonb default '{}'::jsonb,
                                              p_sort smallint default 100) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into core.link_def (key, product_a, product_b, name, description, default_settings, sort)
  values (p_key, p_product_a, p_product_b, p_name, coalesce(p_description, ''), coalesce(p_default_settings, '{}'::jsonb), coalesce(p_sort, 100))
  on conflict (key) do update
    set name = excluded.name, description = excluded.description, default_settings = excluded.default_settings, sort = excluded.sort
  where core.link_def.product_a = excluded.product_a and core.link_def.product_b = excluded.product_b;
  if not exists (select 1 from core.link_def d where d.key = p_key and d.product_a = p_product_a and d.product_b = p_product_b) then
    raise exception 'Link % already exists between other products', p_key;
  end if;
end $$;

-- True only when the account is active, both products are subscribed and the link is switched on.
create or replace function core.link_on(p_account uuid, p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select s.enabled
       and core.account_subscribed(p_account, d.product_a)
       and core.account_subscribed(p_account, d.product_b)
    from core.link_setting s
    join core.link_def d on d.key = s.link_key
    join core.institution_account a on a.id = s.account_id and a.status = 'active'
    where s.account_id = p_account and s.link_key = p_key), false)
$$;

create or replace function core.link_on_org(p_org uuid, p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select core.link_on(core.account_of_org(p_org), p_key)
$$;

create or replace function core.link_on_school(p_school bigint, p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select core.link_on(core.account_of_school(p_school), p_key)
$$;

-- A link's settings for an account: its defaults overlaid with what the institution chose.
create or replace function core.link_settings(p_account uuid, p_key text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select d.default_settings || coalesce((select s.settings from core.link_setting s where s.account_id = p_account and s.link_key = p_key), '{}'::jsonb)
  from core.link_def d where d.key = p_key
$$;

revoke all on function core.link_register(text, text, text, text, text, jsonb, smallint), core.link_on(uuid, text),
  core.link_on_org(uuid, text), core.link_on_school(bigint, text), core.link_settings(uuid, text) from public, anon, authenticated;
grant execute on function core.link_on(uuid, text), core.link_on_org(uuid, text), core.link_on_school(bigint, text),
  core.link_settings(uuid, text) to service_role;

commit;
notify pgrst, 'reload schema';

-- Eternity Alumni, package B: the stored-file delete-retry queue (photos and proof documents).
-- The database cannot call the file store, so a delete that failed is queued here and the app works through it
-- (office admin page loads and the console), with a growing wait and at most 8 tries. Idempotent.
begin;

create table if not exists alum.file_purge (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  storage_key text not null check (storage_key ~ '^alumni/[0-9a-f-]{36}/(photo|proof)/[0-9]+/[A-Za-z0-9._-]{1,120}$'),
  error      text,
  tries      integer not null default 0,
  next_try   timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (org_id, storage_key)
);
create index if not exists file_purge_due on alum.file_purge (org_id, next_try) where tries < 8;
alter table alum.file_purge enable row level security;
-- no policies: only the functions below touch it

-- A member or the office queues a key of their own organisation after a delete failed.
create or replace function alum.queue_file_delete(p_org uuid, p_key text, p_error text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not (alum.my_member(p_org) is not null or alum.is_office(p_org)) then return; end if;
  if p_key is null or p_key not like 'alumni/' || p_org::text || '/%' then return; end if;
  insert into alum.file_purge (org_id, storage_key, error) values (p_org, p_key, left(p_error, 300)) on conflict do nothing;
end $$;

create or replace function alum.pending_purge(p_org uuid, p_limit int default 25) returns text[]
language plpgsql security definer set search_path = '' as $$
begin
  if not alum._office_admin(p_org) then return '{}'; end if;
  return coalesce((select array_agg(storage_key) from (select storage_key from alum.file_purge
                   where org_id = p_org and tries < 8 and next_try <= now() order by next_try limit least(greatest(p_limit, 1), 100)) x), '{}');
end $$;

create or replace function alum.finish_purge(p_org uuid, p_done text[], p_failed text[], p_error text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not alum._office_admin(p_org) then return; end if;
  delete from alum.file_purge where org_id = p_org and storage_key = any (coalesce(p_done, '{}'));
  update alum.file_purge set tries = tries + 1, error = left(p_error, 300), next_try = now() + make_interval(mins => power(2, tries + 1)::int)
    where org_id = p_org and storage_key = any (coalesce(p_failed, '{}'));
end $$;

revoke all on alum.file_purge from public, anon, authenticated;
grant select, insert, update, delete on alum.file_purge to service_role;
revoke all on function alum.queue_file_delete(uuid, text, text), alum.pending_purge(uuid, int), alum.finish_purge(uuid, text[], text[], text) from public, anon;
grant execute on function alum.queue_file_delete(uuid, text, text), alum.pending_purge(uuid, int), alum.finish_purge(uuid, text[], text[], text) to authenticated, service_role;

commit;

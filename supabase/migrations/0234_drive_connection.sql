-- =============================================================================
-- 0234 — An institution's own Google Drive as file storage.
--   drive_connection : one per school; the Google account, the refresh token (in the vault), the root folder.
--   drive_folder     : cache of folders the app made under the root (path "2026-27/Class 8 A/..." -> folder id).
-- Everything is read and written by the app's server only (service role); a signed-in admin sees just
-- drive_status(). Safe to run more than once.
-- =============================================================================

create table if not exists public.drive_connection (
  school_id      bigint primary key references public.school(id) on delete cascade,
  google_email   text not null,
  secret_id      uuid not null,
  root_folder_id text not null,
  status         text not null default 'ok' check (status in ('ok', 'broken')),
  broken_reason  text,
  connected_by   uuid references auth.users(id) on delete set null,
  connected_at   timestamptz not null default now()
);
alter table public.drive_connection enable row level security;
revoke all on public.drive_connection from public, anon, authenticated;
grant all on public.drive_connection to service_role;

create table if not exists public.drive_folder (
  school_id bigint not null references public.school(id) on delete cascade,
  path      text not null check (char_length(path) between 1 and 2000),
  folder_id text not null,
  primary key (school_id, path)
);
alter table public.drive_folder enable row level security;
revoke all on public.drive_folder from public, anon, authenticated;
grant all on public.drive_folder to service_role;

-- Save (or replace) a school's connection. The old refresh token's secret is removed; folders made under an
-- old root are forgotten.
create or replace function public.drive_save_connection(p_school bigint, p_email text, p_refresh text, p_root text, p_by uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_old uuid; v_new uuid;
begin
  if p_school is null or coalesce(btrim(p_refresh), '') = '' or coalesce(btrim(p_root), '') = '' then
    raise exception 'Drive connection is incomplete.';
  end if;
  select secret_id into v_old from public.drive_connection where school_id = p_school for update;
  v_new := vault.create_secret(p_refresh, 'drive:' || p_school || ':' || gen_random_uuid(), 'CampusTwin Google Drive refresh token');
  insert into public.drive_connection (school_id, google_email, secret_id, root_folder_id, status, broken_reason, connected_by, connected_at)
    values (p_school, lower(btrim(p_email)), v_new, p_root, 'ok', null, p_by, now())
  on conflict (school_id) do update set google_email = excluded.google_email, secret_id = excluded.secret_id,
    root_folder_id = excluded.root_folder_id, status = 'ok', broken_reason = null,
    connected_by = excluded.connected_by, connected_at = now();
  if v_old is not null then delete from vault.secrets where id = v_old; end if;
  delete from public.drive_folder where school_id = p_school;
end $$;

-- The refresh token and root folder, for the server to call Google. Nothing when not connected or broken.
create or replace function public.drive_get_token(p_school bigint)
returns table (refresh_token text, root_folder_id text, google_email text)
language sql stable security definer set search_path = public, pg_temp as $$
  select ds.decrypted_secret, c.root_folder_id, c.google_email
    from public.drive_connection c
    join vault.decrypted_secrets ds on ds.id = c.secret_id and ds.name like 'drive:' || c.school_id || ':%'
   where c.school_id = p_school and c.status = 'ok'
$$;

create or replace function public.drive_mark_broken(p_school bigint, p_reason text)
returns void language sql security definer set search_path = public, pg_temp as $$
  update public.drive_connection set status = 'broken', broken_reason = left(coalesce(p_reason, 'Disconnected'), 300)
   where school_id = p_school
$$;

create or replace function public.drive_folder_get(p_school bigint, p_path text)
returns text language sql stable security definer set search_path = public, pg_temp as $$
  select folder_id from public.drive_folder where school_id = p_school and path = p_path
$$;

create or replace function public.drive_folder_put(p_school bigint, p_path text, p_folder text)
returns void language sql security definer set search_path = public, pg_temp as $$
  insert into public.drive_folder (school_id, path, folder_id) values (p_school, p_path, p_folder)
  on conflict (school_id, path) do update set folder_id = excluded.folder_id
$$;

-- Forget a folder id that Google no longer has (deleted in Drive by someone), so it is made again.
create or replace function public.drive_folder_forget(p_school bigint, p_path text)
returns void language sql security definer set search_path = public, pg_temp as $$
  delete from public.drive_folder where school_id = p_school and (path = p_path or path like p_path || '/%')
$$;

create or replace function public.drive_disconnect(p_school bigint)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_old uuid;
begin
  delete from public.drive_connection where school_id = p_school returning secret_id into v_old;
  if v_old is not null then delete from vault.secrets where id = v_old; end if;
  delete from public.drive_folder where school_id = p_school;
end $$;

do $$ declare f text; begin
  foreach f in array array[
    'public.drive_save_connection(bigint, text, text, text, uuid)', 'public.drive_get_token(bigint)',
    'public.drive_mark_broken(bigint, text)', 'public.drive_folder_get(bigint, text)',
    'public.drive_folder_put(bigint, text, text)', 'public.drive_folder_forget(bigint, text)', 'public.drive_disconnect(bigint)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- For the signed-in principal / office of the current institution: is Drive connected, to which account.
create or replace function public.drive_status()
returns table (connected boolean, google_email text, status text, broken_reason text, connected_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not app.is_admin_scope() then raise exception 'Only the principal or the office can see this.'; end if;
  return query
    select true, c.google_email, c.status, c.broken_reason, c.connected_at
      from public.drive_connection c where c.school_id = public.current_school_id();
end $$;
revoke all on function public.drive_status() from public, anon;
grant execute on function public.drive_status() to authenticated;

notify pgrst, 'reload schema';

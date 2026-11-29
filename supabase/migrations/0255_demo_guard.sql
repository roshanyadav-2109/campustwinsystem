-- =============================================================================
-- 0255: demo accounts (emails ending in kv.demo) can try every screen but can't
-- change what keeps an institution running or locks others out:
--   * sign-in, payment, storage, plan, access-log and TALK settings;
--   * positions and position titles, staff roles;
--   * deleting students, staff or guardians;
--   * their own password or email (so the shared demo login keeps working).
-- Real accounts are untouched: the check reads the signed-in person's email.
-- =============================================================================
create or replace function app.is_demo() returns boolean
language sql stable set search_path = '' as $$
  select coalesce((auth.jwt() ->> 'email') ilike '%kv.demo', false);
$$;
grant execute on function app.is_demo() to authenticated, anon;

create or replace function app.demo_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if app.is_demo() then
    raise exception 'This is a demo account, so this change is switched off.' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['payment_gateway', 'drive_invite', 'plan_request', 'drive_connection', 'ms_drive_connection',
                           'personal_drive_connection', 'file_policy', 'access_log_setting', 'talk_space',
                           'position_title', 'staff_position'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists demo_guard on public.%I', t);
      execute format('create trigger demo_guard before insert or update or delete on public.%I for each row execute function app.demo_guard()', t);
    end if;
  end loop;
  -- institution settings (sign-in methods, storage, names) live on school / university rows
  foreach t in array array['school', 'university'] loop
    execute format('drop trigger if exists demo_guard on public.%I', t);
    execute format('create trigger demo_guard before update or delete on public.%I for each row execute function app.demo_guard()', t);
  end loop;
  -- people records can't be deleted from a demo account
  foreach t in array array['student', 'staff', 'guardian'] loop
    execute format('drop trigger if exists demo_guard_delete on public.%I', t);
    execute format('create trigger demo_guard_delete before delete on public.%I for each row execute function app.demo_guard()', t);
  end loop;
end $$;

-- a demo account can't change anyone's staff role
create or replace function app.demo_guard_staff_role() returns trigger
language plpgsql set search_path = '' as $$
begin
  if app.is_demo() and new.role is distinct from old.role then
    raise exception 'This is a demo account, so this change is switched off.' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists demo_guard_role on public.staff;
create trigger demo_guard_role before update of role on public.staff for each row execute function app.demo_guard_staff_role();

-- the shared demo logins keep their password and email (an existing password is never replaced)
create or replace function public.demo_guard_auth_user() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.email ilike '%kv.demo'
     and ((old.encrypted_password is not null and old.encrypted_password <> '' and new.encrypted_password is distinct from old.encrypted_password)
          or new.email is distinct from old.email) then
    raise exception 'Demo accounts keep their password and email.';
  end if;
  return new;
end $$;
drop trigger if exists demo_guard_auth_user on auth.users;
create trigger demo_guard_auth_user before update of encrypted_password, email on auth.users
  for each row execute function public.demo_guard_auth_user();
revoke all on function public.demo_guard_auth_user() from public, anon, authenticated;

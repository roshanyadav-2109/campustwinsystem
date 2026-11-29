-- =============================================================================
-- 0239: how people sign in to an institution, and whether their files follow it
--
-- * school.sign_in_methods: which buttons the institution's sign-in page shows
--   ('google', 'microsoft'; 'email' is reserved for a one-time-link sign-in).
--   At least one must stay on.
-- * school.storage_follows_sign_in: when on, signing in with Google (or
--   Microsoft) also asks for permission to keep the person's homework in their
--   own Drive (or OneDrive), so there is no separate "connect" step. Left
--   unset, it follows the file setting: on when hand-ins go to the student's own
--   Drive (schools by default), off otherwise.
-- * public.sign_in_options(p_slug): what the public sign-in page needs (no
--   personal data), readable before anyone signs in.
-- * public.sign_in_settings_get/set: Settings → Sign-in (principal / office).
-- =============================================================================

alter table public.school add column if not exists sign_in_methods text[] not null default array['google', 'microsoft']::text[];
alter table public.school add column if not exists storage_follows_sign_in boolean;

alter table public.school drop constraint if exists school_sign_in_methods_check;
alter table public.school add constraint school_sign_in_methods_check
  check (cardinality(sign_in_methods) >= 1 and sign_in_methods <@ array['email', 'google', 'microsoft']::text[]);

-- Whether signing in also connects the person's own Drive, for one institution.
create or replace function app.storage_follows_sign_in_of(p_school bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(s.storage_follows_sign_in, app.student_storage_of(s.id) = 'own_drive')
    from public.school s where s.id = p_school;
$$;

-- For the public sign-in page of the institution at this address.
create or replace function public.sign_in_options(p_slug text)
returns table (methods text[], storage_follows boolean)
language sql stable security definer set search_path = '' as $$
  select s.sign_in_methods, app.storage_follows_sign_in_of(s.id)
    from public.school s where s.slug = lower(btrim(p_slug));
$$;
revoke all on function public.sign_in_options(text) from public;
grant execute on function public.sign_in_options(text) to anon, authenticated, service_role;

create or replace function public.sign_in_settings_get()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'methods', to_jsonb(s.sign_in_methods),
    'storage_follows', app.storage_follows_sign_in_of(s.id),
    'storage_follows_set', s.storage_follows_sign_in is not null,
    'own_drive', app.student_storage_of(s.id) = 'own_drive',
    'can_edit', app.is_admin_scope() or app.is_head())
  from public.school s where s.id = public.current_school_id();
$$;
revoke all on function public.sign_in_settings_get() from public, anon;
grant execute on function public.sign_in_settings_get() to authenticated;

create or replace function public.sign_in_settings_set(p_methods text[], p_storage_follows boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_m text[];
begin
  if not (app.is_admin_scope() or app.is_head()) then raise exception 'Only the principal or the office can change how people sign in.'; end if;
  select coalesce(array_agg(distinct m order by m), '{}') into v_m from unnest(coalesce(p_methods, '{}')) m where m in ('email', 'google', 'microsoft');
  if cardinality(v_m) = 0 then raise exception 'Keep at least one way to sign in.'; end if;
  update public.school set sign_in_methods = v_m, storage_follows_sign_in = p_storage_follows
   where id = public.current_school_id();
end $$;
revoke all on function public.sign_in_settings_set(text[], boolean) from public, anon;
grant execute on function public.sign_in_settings_set(text[], boolean) to authenticated;

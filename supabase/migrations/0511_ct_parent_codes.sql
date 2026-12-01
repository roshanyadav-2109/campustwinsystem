-- 0511 (CT-E 2/3): parent sign-up by code or QR.
--   The office (head, office or ERP coordinator) makes a one-time code per student, printed on a slip with a QR. The parent opens
--   the link and joins as that child's guardian in one of three ways:
--     * Google / Microsoft: the provider proves the email; the code is redeemed in the sign-in callback (service role) and the
--       guardian record carries that proven email, so later sign-ins follow the usual "records by email" rule.
--     * a password: the login is created with app_metadata.pw_signup = true (0383 trigger: refused when the email is on any record
--       anywhere, and marked email_proven = false). The guardian record is linked to THAT login by id only and never carries the
--       typed email, so no email-based link anywhere (resolveLogin, auth_user_for_email, login_for_email, other products) can
--       reach it, and nobody inherits the child by proving the email later. Second step as for every password login.
--     * already signed in (proven or a code-made login): the child is added to their guardian record at that institution.
--   Codes: 12 characters (60 random bits), stored only as SHA-256, 1 to 30 days, one use, revocable, at most 4 open per student.
--   Throttle: 10 wrong tries an hour per address (hashed), 600 wrong tries an hour in all; checking and redeeming both count.
--   Every code made, revoked and used is in the change log (log_change on parent_code).
-- Needs 0383 (core.login_unproven), 0049 person_membership. Idempotent.

create table if not exists public.parent_code (
  id          bigint generated always as identity primary key,
  school_id   bigint not null default public.current_school_id() references public.school (id) on delete cascade,
  student_id  bigint not null references public.student (id) on delete cascade,
  code_hash   text not null unique,
  hint        text not null,
  label       text,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  used_at     timestamptz,
  used_by     uuid,
  used_how    text check (used_how is null or used_how in ('provider', 'password', 'signed_in')),
  guardian_id bigint references public.guardian (id) on delete set null,
  revoked_at  timestamptz
);
create index if not exists parent_code_student on public.parent_code (student_id) where used_at is null and revoked_at is null;
create index if not exists parent_code_school on public.parent_code (school_id, id desc);
alter table public.parent_code enable row level security;
drop policy if exists tenant_isolation on public.parent_code;
create policy tenant_isolation on public.parent_code as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists parent_code_read on public.parent_code;
create policy parent_code_read on public.parent_code for select to authenticated
  using ((select app.is_office()) or (select app.is_head()) or (select app.is_erp_coordinator()));
revoke all on public.parent_code from public, anon, authenticated;
grant select (id, school_id, student_id, hint, label, created_by, created_at, expires_at, used_at, used_how, guardian_id, revoked_at) on public.parent_code to authenticated;
grant all on public.parent_code to service_role;
drop trigger if exists trg_log_change on public.parent_code;
create trigger trg_log_change after insert or update or delete on public.parent_code for each row execute function public.log_change('Parent sign-up code');

create table if not exists public.parent_code_try (
  id      bigint generated always as identity primary key,
  ip_hash text not null,
  ok      boolean not null,
  at      timestamptz not null default now()
);
create index if not exists parent_code_try_ip on public.parent_code_try (ip_hash, at desc);
create index if not exists parent_code_try_at on public.parent_code_try (at);
alter table public.parent_code_try enable row level security;
revoke all on public.parent_code_try from public, anon, authenticated;
grant all on public.parent_code_try to service_role;

-- ============================================================ helpers
create or replace function public._pc_norm(p text) returns text language sql immutable set search_path = '' as $$
  select translate(upper(regexp_replace(coalesce(p, ''), '[^0-9A-Za-z]', '', 'g')), 'OIL', '011')
$$;
create or replace function public._pc_hash(p text) returns text language sql immutable set search_path = '' as $$
  select encode(extensions.digest(convert_to('ctpc:' || public._pc_norm(p), 'UTF8'), 'sha256'), 'hex')
$$;
revoke all on function public._pc_norm(text), public._pc_hash(text) from public, anon, authenticated;

-- 12 characters from a 32-letter alphabet without 0/O, 1/I/L: 60 random bits, shown as XXXX-XXXX-XXXX
create or replace function public._pc_new() returns text language plpgsql volatile set search_path = '' as $$
declare a text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ9'; b bytea := extensions.gen_random_bytes(12); s text := ''; i int;
begin
  for i in 0..11 loop s := s || substr(a, (get_byte(b, i) % 32) + 1, 1); end loop;
  return substr(s, 1, 4) || '-' || substr(s, 5, 4) || '-' || substr(s, 9, 4);
end $$;
revoke all on function public._pc_new() from public, anon, authenticated;

create or replace function public._pc_may_issue() returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(app.is_office() or app.is_head() or app.is_erp_coordinator(), false) and public.current_school_id() is not null
$$;
revoke all on function public._pc_may_issue() from public, anon;

-- throttle: true = blocked. Counts only wrong tries.
create or replace function public._pc_blocked(p_ip_hash text) returns boolean language sql stable security definer set search_path = '' as $$
  select (select count(*) from public.parent_code_try t where t.ip_hash = p_ip_hash and not t.ok and t.at > now() - interval '1 hour') >= 10
      or (select count(*) from public.parent_code_try t where not t.ok and t.at > now() - interval '1 hour') >= 600
$$;
revoke all on function public._pc_blocked(text) from public, anon, authenticated;

-- ============================================================ office: make, list, revoke
-- Returns each student's new code ONCE (the slip is printed from this answer; only the hash is kept).
create or replace function public.parent_code_issue(p_students bigint[], p_days integer default 14, p_label text default null)
returns table (student_id bigint, full_name text, admission_no text, class_label text, code text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_year bigint := app.current_year_id(); r record; v_code text; v_exp timestamptz;
begin
  if not public._pc_may_issue() then raise exception 'Only the head, the office or the ERP coordinator can make parent codes' using errcode = '42501'; end if;
  if p_students is null or cardinality(p_students) = 0 then raise exception 'Choose at least one student'; end if;
  if cardinality(p_students) > 500 then raise exception 'At most 500 students at a time'; end if;
  if coalesce(p_days, 14) not between 1 and 30 then raise exception 'A code lasts 1 to 30 days'; end if;
  if app.is_demo() and cardinality(p_students) > 50 then raise exception 'Demo logins can make at most 50 codes at a time'; end if;
  v_exp := now() + make_interval(days => coalesce(p_days, 14));
  for r in
    select s.id, s.full_name, s.admission_no,
           (select c.name || '-' || sec.name from public.student_enrollment en join public.section sec on sec.id = en.section_id join public.class c on c.id = sec.class_id
             where en.student_id = s.id and en.academic_year_id = v_year limit 1) cls,
           (select count(*) from public.parent_code p where p.student_id = s.id and p.used_at is null and p.revoked_at is null and p.expires_at > now()) open_codes
      from public.student s
     where s.id = any (p_students) and s.school_id = v_school and s.status = 'active'
     order by 4 nulls last, s.full_name
  loop
    if r.open_codes >= 4 then raise exception '% already has 4 unused codes; revoke one first', r.full_name; end if;
    loop
      v_code := public._pc_new();
      begin
        insert into public.parent_code (school_id, student_id, code_hash, hint, label, expires_at)
        values (v_school, r.id, public._pc_hash(v_code), right(v_code, 4), left(coalesce(nullif(btrim(p_label), ''), 'Parent code for ' || r.full_name), 120), v_exp);
        exit;
      exception when unique_violation then null;  -- astronomically rare: draw again
      end;
    end loop;
    student_id := r.id; full_name := r.full_name; admission_no := r.admission_no; class_label := r.cls; code := v_code; expires_at := v_exp;
    return next;
  end loop;
end $$;
revoke all on function public.parent_code_issue(bigint[], integer, text) from public, anon;
grant execute on function public.parent_code_issue(bigint[], integer, text) to authenticated;

create or replace function public.parent_code_revoke(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public._pc_may_issue() then raise exception 'Only the head, the office or the ERP coordinator can revoke parent codes' using errcode = '42501'; end if;
  update public.parent_code set revoked_at = now()
   where id = p_id and school_id = public.current_school_id() and used_at is null and revoked_at is null;
  if not found then raise exception 'That code is already used, revoked or not here'; end if;
end $$;
revoke all on function public.parent_code_revoke(bigint) from public, anon;
grant execute on function public.parent_code_revoke(bigint) to authenticated;

-- The office's list: codes of this institution with the student's name (never the code itself).
create or replace function public.parent_code_list(p_section bigint default null, p_limit integer default 300)
returns table (id bigint, student_id bigint, full_name text, admission_no text, hint text, created_at timestamptz, expires_at timestamptz,
               used_at timestamptz, used_how text, revoked_at timestamptz, guardian_name text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.student_id, s.full_name, s.admission_no, p.hint, p.created_at, p.expires_at, p.used_at, p.used_how, p.revoked_at, g.full_name
    from public.parent_code p join public.student s on s.id = p.student_id
    left join public.guardian g on g.id = p.guardian_id
   where public._pc_may_issue() and p.school_id = public.current_school_id()
     and (p_section is null or exists (select 1 from public.student_enrollment en where en.student_id = s.id and en.section_id = p_section and en.academic_year_id = app.current_year_id()))
   order by p.id desc limit least(greatest(coalesce(p_limit, 300), 1), 1000)
$$;
revoke all on function public.parent_code_list(bigint, integer) from public, anon;
grant execute on function public.parent_code_list(bigint, integer) to authenticated;

-- the institution must still be open (a closed or suspended institution's codes do nothing)
create or replace function public.sc_status_off(p_school bigint) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select s.status <> 'active' from public.school s where s.id = p_school), true)
$$;
revoke all on function public.sc_status_off(bigint) from public, anon, authenticated;

-- ============================================================ the parent's side (service role only: the sign-up pages call these)
-- What a code is for, without using it: the institution and the child's first name. Wrong codes count towards the throttle.
create or replace function public.parent_code_check(p_code text, p_ip text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_ip text := encode(extensions.digest(convert_to('ctpcip:' || coalesce(p_ip, ''), 'UTF8'), 'sha256'), 'hex'); r record;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not allowed' using errcode = '42501'; end if;
  if public._pc_blocked(v_ip) then return jsonb_build_object('ok', false, 'reason', 'throttled'); end if;
  select p.id, p.school_id, sc.name school_name, sc.slug, sc.sign_in_methods, split_part(s.full_name, ' ', 1) child, p.used_at, p.revoked_at, p.expires_at, s.status
    into r from public.parent_code p join public.student s on s.id = p.student_id join public.school sc on sc.id = p.school_id
   where length(public._pc_norm(p_code)) = 12 and p.code_hash = public._pc_hash(p_code);
  if r.id is null then
    insert into public.parent_code_try (ip_hash, ok) values (v_ip, false);
    return jsonb_build_object('ok', false, 'reason', 'unknown');
  end if;
  if r.used_at is not null or r.revoked_at is not null or r.expires_at <= now() or r.status <> 'active' or public.sc_status_off(r.school_id) then
    return jsonb_build_object('ok', false, 'reason', case when r.used_at is not null then 'used' when r.revoked_at is not null then 'revoked' else 'expired' end);
  end if;
  return jsonb_build_object('ok', true, 'school_id', r.school_id, 'school', r.school_name, 'slug', r.slug, 'child', r.child, 'methods', to_jsonb(r.sign_in_methods),
                            'expires_at', r.expires_at);
end $$;

-- Use the code for a login: links that login (by id) as the child's guardian. p_user is the login; p_email is used only when the
-- login is proven (provider sign-in) to fill the guardian record's email. Returns {ok, school_id, slug, guardian_id} or {ok:false, reason}.
create or replace function public.parent_code_redeem(p_code text, p_ip text, p_user uuid, p_how text, p_name text default null,
                                                     p_relation text default null, p_phone text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_ip text := encode(extensions.digest(convert_to('ctpcip:' || coalesce(p_ip, ''), 'UTF8'), 'sha256'), 'hex');
  c public.parent_code; u auth.users; v_unproven boolean; v_g bigint; v_slug text; v_name text; v_email text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_how not in ('provider', 'password', 'signed_in') then raise exception 'how'; end if;
  if public._pc_blocked(v_ip) then return jsonb_build_object('ok', false, 'reason', 'throttled'); end if;
  delete from public.parent_code_try where at < now() - interval '2 days';
  select * into c from public.parent_code where length(public._pc_norm(p_code)) = 12 and code_hash = public._pc_hash(p_code) for update;
  if c.id is null then
    insert into public.parent_code_try (ip_hash, ok) values (v_ip, false);
    return jsonb_build_object('ok', false, 'reason', 'unknown');
  end if;
  if c.used_at is not null then return jsonb_build_object('ok', false, 'reason', 'used'); end if;
  if c.revoked_at is not null then return jsonb_build_object('ok', false, 'reason', 'revoked'); end if;
  if c.expires_at <= now() or public.sc_status_off(c.school_id) or not exists (select 1 from public.student s where s.id = c.student_id and s.status = 'active') then
    return jsonb_build_object('ok', false, 'reason', 'expired'); end if;

  select * into u from auth.users where id = p_user;
  if u.id is null then return jsonb_build_object('ok', false, 'reason', 'no_login'); end if;
  if u.email ilike '%kv.demo' or coalesce(u.raw_app_meta_data ->> 'demo', '') = 'true' then return jsonb_build_object('ok', false, 'reason', 'demo'); end if;
  v_unproven := core.login_unproven(u.raw_app_meta_data);
  -- a provider sign-in proves the email; a password made here must carry pw_signup (so it is unproven, never linked by email)
  if p_how = 'provider' and v_unproven then return jsonb_build_object('ok', false, 'reason', 'unproven'); end if;
  if p_how = 'password' and not v_unproven then return jsonb_build_object('ok', false, 'reason', 'not_new'); end if;
  if p_how = 'password' and (exists (select 1 from public.person_membership m where m.user_id = u.id) or exists (select 1 from public.profile p where p.id = u.id)) then
    return jsonb_build_object('ok', false, 'reason', 'not_new'); end if;
  v_email := case when v_unproven then null else lower(u.email) end;
  v_name := left(coalesce(nullif(btrim(p_name), ''), nullif(u.raw_user_meta_data ->> 'full_name', ''), 'Parent'), 100);

  -- the login's guardian record here, else (proven email only) a guardian record here with that email, else a new one
  select m.guardian_id into v_g from public.person_membership m where m.user_id = u.id and m.school_id = c.school_id and m.role = 'guardian';
  if v_g is null and v_email is not null then
    select g.id into v_g from public.guardian g where g.school_id = c.school_id and lower(g.email) = v_email
       and not exists (select 1 from public.person_membership m where m.guardian_id = g.id and m.user_id <> u.id)
     order by g.id limit 1;
  end if;
  if v_g is null then
    insert into public.guardian (school_id, full_name, relation, phone, email)
    values (c.school_id, v_name, left(nullif(btrim(p_relation), ''), 40), left(nullif(btrim(p_phone), ''), 20), v_email) returning id into v_g;
  end if;
  insert into public.guardian_student (guardian_id, student_id, is_primary, school_id)
  values (v_g, c.student_id, not exists (select 1 from public.guardian_student x where x.student_id = c.student_id), c.school_id)
  on conflict (guardian_id, student_id) do nothing;
  insert into public.person_membership (user_id, school_id, role, guardian_id) values (u.id, c.school_id, 'guardian', v_g)
  on conflict (user_id, school_id, role) do nothing;
  if not exists (select 1 from public.profile p where p.id = u.id) then
    insert into public.profile (id, role, full_name, school_id, guardian_id) values (u.id, 'guardian', v_name, c.school_id, v_g)
    on conflict do nothing;
  end if;
  update public.parent_code set used_at = now(), used_by = u.id, used_how = p_how, guardian_id = v_g where id = c.id;
  insert into public.parent_code_try (ip_hash, ok) values (v_ip, true);
  select slug into v_slug from public.school where id = c.school_id;
  return jsonb_build_object('ok', true, 'school_id', c.school_id, 'slug', v_slug, 'guardian_id', v_g);
end $$;


revoke all on function public.parent_code_check(text, text) from public, anon, authenticated;
revoke all on function public.parent_code_redeem(text, text, uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.parent_code_check(text, text), public.parent_code_redeem(text, text, uuid, text, text, text, text) to service_role;

notify pgrst, 'reload schema';

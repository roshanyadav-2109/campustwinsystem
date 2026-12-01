-- Eternity Placement, gap-filler G: shared email rule, email indexes, calendar subscription links. Needs 0383, 0400-0418. Idempotent.
--   Gap 12 + review M9  core.email_has_record (shared C1 rule used by every product before a password sign-up) now also counts
--          Placement students' emails and open recruiter invitations. LIVE text kept identical otherwise (only two lines added).
--          plc._email_on_record (Placement's own trigger zz_plc_pw_signup and the sign-up page) no longer counts company contacts
--          (contacts never become logins) or Placement sign-up intents (typing an email into Placement sign-up must not block that
--          person's password sign-up elsewhere); it is now the same two checks, so every product gives the same answer.
--   Review M7  indexes for email look-ups that run on every password sign-up (student, contact, open invitations).
--   Gap 10 plc.calendar_feed: a signed, revocable per-person calendar link (token shown once, only its hash kept). /api/ics?t=<token>
--          is read with the service role through plc.calendar_feed_read, which re-checks that the person still has access
--          (student still linked, office role still held, subscription live) and answers as that person. The signed-in download
--          (/api/ics?org=) stays.
begin;

-- ============================================================ gap 12 / M9
create or replace function core.email_has_record(p_email text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare e text := lower(btrim(coalesce(p_email, '')));
begin
  if e = '' then return false; end if;
  return exists (select 1 from public.staff where lower(email) = e)
      or exists (select 1 from public.student where lower(email) = e)
      or exists (select 1 from public.guardian where lower(email) = e)
      or exists (select 1 from hr.employee where lower(email) = e)
      or exists (select 1 from alum.member where lower(email) = e)
      or exists (select 1 from desk.committee_member where lower(email) = e)
      or exists (select 1 from public.platform_owner where lower(email) = e)
      or exists (select 1 from public.support_officer where lower(email) = e)
      or exists (select 1 from plc.student where lower(email) = e)
      or exists (select 1 from plc.recruiter_invite i where i.email = e and i.status = 'pending' and i.expires_at > now())
      or exists (select 1 from core.signup_intent i where i.email = e and i.used_at is null and i.expires_at > now())
      or exists (select 1 from fin.signup_intent i where i.email = e and i.used_at is null and i.expires_at > now())
      or exists (select 1 from desk.signup_intent i where i.email = e and i.used_at is null and i.expires_at > now())
      or exists (select 1 from alum.signup_intent i where i.email = e and i.used_at is null and i.expires_at > now());
end $$;
revoke all on function core.email_has_record(text) from public, anon, authenticated;
grant execute on function core.email_has_record(text) to service_role;

create or replace function plc._email_on_record(p_email text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare e text := lower(btrim(coalesce(p_email, '')));
begin
  if e = '' then return false; end if;
  return exists (select 1 from plc.student where lower(email) = e)
      or exists (select 1 from plc.recruiter_invite where email = e and status = 'pending' and expires_at > now());
end $$;
revoke all on function plc._email_on_record(text) from public, anon, authenticated;
grant execute on function plc._email_on_record(text) to service_role;

-- ============================================================ M7
create index if not exists plc_student_email_any on plc.student (lower(email)) where email is not null;
create index if not exists plc_contact_email_any on plc.contact (lower(email)) where email is not null;
create index if not exists plc_recruiter_invite_email_open on plc.recruiter_invite (email) where status = 'pending';

-- ============================================================ gap 10: calendar subscription links
create table if not exists plc.calendar_feed (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  kind         text not null check (kind in ('student', 'office')),
  token_hash   text not null unique,
  created_at   timestamptz not null default now(),
  revoked_at   timestamptz,
  last_used_at timestamptz
);
create unique index if not exists plc_calendar_feed_live on plc.calendar_feed (org_id, user_id, kind) where revoked_at is null;
alter table plc.calendar_feed enable row level security;
revoke all on plc.calendar_feed from public, anon, authenticated;
grant select (id, org_id, user_id, kind, created_at, revoked_at, last_used_at) on plc.calendar_feed to authenticated;
grant all on plc.calendar_feed to service_role;
drop policy if exists calendar_feed_own on plc.calendar_feed;
create policy calendar_feed_own on plc.calendar_feed for select to authenticated using (user_id = auth.uid());
select plc.audit_attach('plc.calendar_feed');

-- a new link (the old one of the same kind stops working); returned once
create or replace function plc.calendar_feed_issue(p_org uuid, p_office boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare v_tok text := 'pcal_' || encode(extensions.gen_random_bytes(24), 'hex'); v_kind text := case when p_office then 'office' else 'student' end;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if (p_office and plc.role(p_org) is null) or (not p_office and plc.my_student(p_org) is null) then raise exception 'Not allowed' using errcode = '42501'; end if;
  update plc.calendar_feed set revoked_at = now() where org_id = p_org and user_id = auth.uid() and kind = v_kind and revoked_at is null;
  insert into plc.calendar_feed (org_id, user_id, kind, token_hash) values (p_org, auth.uid(), v_kind, encode(sha256(convert_to(v_tok, 'utf8')), 'hex'));
  return v_tok;
end $$;

create or replace function plc.calendar_feed_revoke(p_org uuid, p_office boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  update plc.calendar_feed set revoked_at = now() where org_id = p_org and user_id = auth.uid()
     and kind = case when p_office then 'office' else 'student' end and revoked_at is null;
end $$;

-- service role only (/api/ics?t=): answers as the link's owner, after checking they still have access. null = no feed.
create or replace function plc.calendar_feed_read(p_token text, p_from date default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare f plc.calendar_feed; v_claims text := current_setting('request.jwt.claims', true); v jsonb; v_from date := coalesce(p_from, (now() at time zone 'Asia/Kolkata')::date);
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not allowed' using errcode = '42501'; end if;
  if coalesce(p_token, '') !~ '^pcal_[0-9a-f]{48}$' then return null; end if;
  select * into f from plc.calendar_feed where token_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex') and revoked_at is null;
  if f.id is null then return null; end if;
  update plc.calendar_feed set last_used_at = now() where id = f.id and (last_used_at is null or last_used_at < now() - interval '1 hour');
  -- act as the owner for this one call (no second step is owed by a feed; access is re-checked by the functions themselves)
  perform set_config('request.jwt.claims', json_build_object('sub', f.user_id, 'role', 'authenticated')::text, true);
  begin
    if f.kind = 'student' then
      v := case when plc.my_student(f.org_id) is null then null else jsonb_build_object('kind', 'student', 'events', plc.my_calendar(f.org_id)) end;
    else
      v := case when plc.role(f.org_id) is null then null else jsonb_build_object('kind', 'office', 'cal', plc.calendar(f.org_id, v_from, v_from + 92, false)) end;
    end if;
  exception when others then v := null;
  end;
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  return v;
end $$;

revoke all on function plc.calendar_feed_issue(uuid, boolean), plc.calendar_feed_revoke(uuid, boolean), plc.calendar_feed_read(text, date) from public, anon;
grant execute on function plc.calendar_feed_issue(uuid, boolean), plc.calendar_feed_revoke(uuid, boolean) to authenticated;
revoke all on function plc.calendar_feed_read(text, date) from authenticated;
grant execute on function plc.calendar_feed_read(text, date) to service_role;

notify pgrst, 'reload schema';
commit;

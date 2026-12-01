-- Eternity Alumni, package B: verification, claims, proofs, duplicates and merge, import, ID card, graduate import hook.
--
-- Verification: pending -> verified | rejected, by institution record (an import row or a graduate import that matches), claim (code held by
-- the office), batch admin within scope, or document proof reviewed by the office. Every decision and rejection reason is logged.
-- Pending alumni can sign in and see only their own record and its status (my_orgs and the sign-in lookup learn about them here).
-- Member rows are readable/writable only by office admin (and the old team), finance and scoped batch admins (read): chapter admins,
-- moderators and viewers use alum.directory_v2 (per-field privacy); contact reveals go through alum.reveal_contact (logged).
-- Import: alum._import_core is the one set-based importer (500 rows per call): alum.import_members (office sheet) and
-- alum.import_graduates (hook for CampusTwin graduates, idempotent on (org, source_product, source_ref)).
-- Idempotent.

begin;

-- ------------------------------------------------------------ helpers
create or replace function alum._office_admin(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not app.second_step_pending() and alum.subscribed(p_org) and (alum.is_platform_owner() or alum.has_role(p_org, 'office_admin'))
$$;

-- read/write the member table directly: office admin, platform owner, the old team
create or replace function alum._member_rw(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not app.second_step_pending() and alum.subscribed(p_org) and (
    alum.is_platform_owner() or alum.has_role(p_org, 'office_admin')
    or exists (select 1 from alum.team t where t.org_id = p_org and t.user_id = auth.uid()))
$$;
-- read only: also finance and the batch admin of that batch
create or replace function alum._member_ro(p_org uuid, p_batch int) returns boolean
language sql stable security definer set search_path = '' as $$
  select alum._member_rw(p_org) or alum.has_role(p_org, 'finance') or alum.scope_ok(p_org, null, p_batch)
$$;
-- may this person act on that alumnus: office admin, or the batch admin whose scope lists the alumnus's batch
create or replace function alum._member_scope(p_org uuid, p_member bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select alum.scope_ok(p_org, null, (select m.batch_year from alum.member m where m.id = p_member and m.org_id = p_org))
$$;
grant execute on function alum._office_admin(uuid), alum._member_rw(uuid), alum._member_ro(uuid, int), alum._member_scope(uuid, bigint) to authenticated, service_role;

drop policy if exists member_read on alum.member;
create policy member_read on alum.member for select to authenticated
  using (alum._member_ro(org_id, batch_year) or (user_id = auth.uid() and not app.second_step_pending()));
drop policy if exists member_staff on alum.member;
drop policy if exists member_ins on alum.member;
create policy member_ins on alum.member for insert to authenticated with check (alum._member_rw(org_id));
drop policy if exists member_upd on alum.member;
create policy member_upd on alum.member for update to authenticated using (alum._member_rw(org_id)) with check (alum._member_rw(org_id));
drop policy if exists member_del on alum.member;
create policy member_del on alum.member for delete to authenticated using (alum._member_rw(org_id));

-- career/study/privacy: the office admin reads and writes (the old is_staff also covered finance and chapter admins)
do $$ declare t text; begin
  foreach t in array array['career', 'study'] loop
    execute format('drop policy if exists %1$s_read on alum.%1$s', t);
    execute format('create policy %1$s_read on alum.%1$s for select to authenticated using (alum._member_rw(org_id) or member_id = alum.my_member(org_id))', t);
    execute format('drop policy if exists %1$s_staff on alum.%1$s', t);
    execute format('create policy %1$s_staff on alum.%1$s for all to authenticated using (alum._member_rw(org_id)) with check (alum._member_rw(org_id))', t);
  end loop;
end $$;
drop policy if exists privacy_read on alum.privacy;
create policy privacy_read on alum.privacy for select to authenticated using (alum._member_rw(org_id) or member_id = alum.my_member(org_id));

-- The 'chapter' level looks at active chapter memberships (package C's alum.chapter_member); fails closed until it exists.
create or replace function alum._chapter_mates(p_org uuid, p_me bigint) returns bigint[]
language plpgsql stable security definer set search_path = '' as $$
declare r bigint[];
begin
  if to_regclass('alum.chapter_member') is null then return '{}'; end if;
  begin
    execute 'select coalesce(array_agg(distinct b.member_id), ''{}'') from alum.chapter_member a join alum.chapter_member b on b.chapter_id = a.chapter_id
             where a.org_id = $1 and a.member_id = $2 and a.status = ''active'' and b.status = ''active'''
      into r using p_org, p_me;
  exception when others then r := '{}';
  end;
  return coalesce(r, '{}');
end $$;
revoke all on function alum._chapter_mates(uuid, bigint) from public, anon, authenticated;

-- ------------------------------------------------------------ tables
create table if not exists alum.verification_log (
  id        bigint generated always as identity primary key,
  org_id    uuid not null references core.organisation(id) on delete cascade,
  member_id bigint not null,
  decision  text not null check (decision in ('verified', 'rejected', 'pending', 'merged')),
  via       text check (via is null or via in ('institution_record', 'claim', 'batch_admin', 'proof', 'office')),
  reason    text check (reason is null or char_length(reason) <= 500),
  by_user   uuid default auth.uid(),
  at        timestamptz not null default now(),
  foreign key (org_id, member_id) references alum.member (org_id, id) on delete cascade
);
create index if not exists verification_log_member on alum.verification_log (org_id, member_id, at desc);

create table if not exists alum.claim (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  member_id      bigint not null,
  proposed_email text not null check (proposed_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  code           text not null check (code ~ '^[0-9]{6}$'),
  attempts       integer not null default 0,
  status         text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'expired')),
  expires_at     timestamptz not null default now() + interval '7 days',
  decided_by     uuid,
  decided_at     timestamptz,
  reason         text check (reason is null or char_length(reason) <= 300),
  created_at     timestamptz not null default now(),
  foreign key (org_id, member_id) references alum.member (org_id, id) on delete cascade
);
create unique index if not exists claim_open on alum.claim (member_id) where status = 'pending';

create table if not exists alum.claim_attempt (
  id       bigint generated always as identity primary key,
  org_id   uuid not null references core.organisation(id) on delete cascade,
  key_hash text not null,
  kind     text not null check (kind in ('start', 'complete')),
  at       timestamptz not null default now()
);
create index if not exists claim_attempt_key on alum.claim_attempt (org_id, key_hash, at desc);

create table if not exists alum.proof (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  member_id   bigint not null,
  kind        text not null check (kind in ('degree', 'id_card', 'other')),
  r2_key      text not null,
  mime        text not null check (mime in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  bytes       integer not null check (bytes between 1 and 10485760),
  status      text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  reviewed_by uuid,
  reviewed_at timestamptz,
  reason      text check (reason is null or char_length(reason) <= 300),
  created_at  timestamptz not null default now(),
  foreign key (org_id, member_id) references alum.member (org_id, id) on delete cascade,
  check (r2_key ~ '^alumni/[0-9a-f-]{36}/proof/[0-9]+/[A-Za-z0-9._-]{1,120}$'
         and r2_key like 'alumni/' || org_id::text || '/proof/' || member_id::text || '/%')
);
create index if not exists proof_member on alum.proof (org_id, member_id, created_at desc);

create table if not exists alum.id_card (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  member_id     bigint not null,
  serial        text not null,
  token         text not null unique check (token ~ '^[0-9a-f]{64}$'),
  valid_from    date not null default current_date,
  valid_until   date not null,
  status        text not null default 'active' check (status in ('active', 'revoked')),
  revoked_reason text check (revoked_reason is null or char_length(revoked_reason) <= 300),
  issued_by     uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  foreign key (org_id, member_id) references alum.member (org_id, id) on delete cascade,
  unique (org_id, serial)
);
create unique index if not exists id_card_active on alum.id_card (member_id) where status = 'active';

create table if not exists alum.merge_log (
  id        bigint generated always as identity primary key,
  org_id    uuid not null references core.organisation(id) on delete cascade,
  kept_id   bigint not null,
  dropped_id bigint not null,
  moved     jsonb not null default '{}',
  reason    text check (reason is null or char_length(reason) <= 300),
  by_user   uuid default auth.uid(),
  at        timestamptz not null default now()
);

create index if not exists member_org_phone on alum.member (org_id, right(regexp_replace(phone, '\D', '', 'g'), 10)) where phone is not null;

alter table alum.verification_log enable row level security;
alter table alum.claim            enable row level security;
alter table alum.claim_attempt    enable row level security;
alter table alum.proof            enable row level security;
alter table alum.id_card          enable row level security;
alter table alum.merge_log        enable row level security;

drop policy if exists verification_log_read on alum.verification_log;
create policy verification_log_read on alum.verification_log for select to authenticated
  using (alum._member_rw(org_id) or alum._member_scope(org_id, member_id)
         or member_id in (select m.id from alum.member m where m.user_id = auth.uid() and m.org_id = verification_log.org_id));
drop policy if exists claim_read on alum.claim;
create policy claim_read on alum.claim for select to authenticated using (alum._office_admin(org_id) or alum._member_scope(org_id, member_id));
drop policy if exists proof_read on alum.proof;
create policy proof_read on alum.proof for select to authenticated using (
  alum._office_admin(org_id) or alum._member_scope(org_id, member_id)
  or member_id in (select m.id from alum.member m where m.user_id = auth.uid() and m.org_id = proof.org_id));
drop policy if exists proof_self_add on alum.proof;
create policy proof_self_add on alum.proof for insert to authenticated with check (
  status = 'pending' and member_id in (select m.id from alum.member m where m.user_id = auth.uid() and m.org_id = proof.org_id
                                       and m.merged_into is null and m.status in ('pending', 'rejected', 'verified')));
drop policy if exists id_card_read on alum.id_card;
create policy id_card_read on alum.id_card for select to authenticated using (alum._office_admin(org_id) or member_id = alum.my_member(org_id));
drop policy if exists merge_log_read on alum.merge_log;
create policy merge_log_read on alum.merge_log for select to authenticated using (alum._office_admin(org_id));
-- claim_attempt: no policy, no user access at all

-- at most 5 waiting proofs per person
create or replace function alum.proof_limit() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from alum.proof p where p.member_id = new.member_id and p.status = 'pending') >= 5 then
    raise exception 'You already have 5 documents waiting for review';
  end if;
  return new;
end $$;
drop trigger if exists proof_limit on alum.proof;
create trigger proof_limit before insert on alum.proof for each row execute function alum.proof_limit();

-- ------------------------------------------------------------ pending alumni can sign in
-- Someone who asked to join (pending) or was declined (to read the reason) can sign in and reach their own record.
create or replace function alum._pending_in(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not app.second_step_pending() and alum.subscribed(p_org) and exists (
    select 1 from alum.member m where m.org_id = p_org and m.user_id = auth.uid() and m.status in ('pending', 'rejected') and m.merged_into is null)
$$;
revoke all on function alum._pending_in(uuid) from public, anon, authenticated;

do $p$
declare d text; d2 text;
begin
  d := pg_get_functiondef('alum.my_orgs()'::regprocedure);
  if d not like '%_pending_in%' then
    d2 := replace(d, 'and alum.role(o.id) is not null', 'and (alum.role(o.id) is not null or alum._pending_in(o.id))');
    if d2 = d then raise exception 'my_orgs patch did not apply'; end if;
    execute d2;
  end if;
  d := pg_get_functiondef('core.login_for_email(text)'::regprocedure);
  if d not like '%a.status in (''pending'', ''rejected'')%' then
    d2 := replace(d, 'or exists (select 1 from alum.member a where a.user_id = u.id and a.status = ''verified'')',
                     'or exists (select 1 from alum.member a where a.user_id = u.id and a.status = ''verified'') or exists (select 1 from alum.member a where lower(a.email) = lower(u.email) and a.status in (''pending'', ''rejected'') and a.merged_into is null)');
    if d2 = d then
      d2 := regexp_replace(d, '(alum\.member a where a\.user_id = u\.id and a\.status = ''verified''\))', '\1 or exists (select 1 from alum.member a where lower(a.email) = lower(u.email) and a.status in (''pending'', ''rejected'') and a.merged_into is null)');
    end if;
    if d2 = d then raise exception 'login_for_email patch did not apply'; end if;
    execute d2;
  end if;
end $p$;

-- A sign-in links the person's records (verified or pending) by their confirmed email. Never blocks a sign-in.
create or replace function alum._link_on_sign_in() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    if new.email is not null and new.email_confirmed_at is not null then
      perform set_config('alum.trusted', 'on', true);
      update alum.member m set user_id = new.id
      where lower(m.email) = lower(new.email) and m.user_id is null and m.merged_into is null and m.status in ('pending', 'verified', 'rejected')
        and not exists (select 1 from alum.member x where x.org_id = m.org_id and x.user_id = new.id);
      perform set_config('alum.trusted', 'off', true);
    end if;
  exception when others then
    null;
  end;
  return new;
end $$;
revoke all on function alum._link_on_sign_in() from public, anon, authenticated;
drop trigger if exists alum_link_on_sign_in on auth.users;
create trigger alum_link_on_sign_in after insert or update of last_sign_in_at on auth.users for each row execute function alum._link_on_sign_in();

-- ------------------------------------------------------------ verification
create or replace function alum.verify_member(p_org uuid, p_member bigint, p_decision text, p_via text default 'office', p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare m alum.member; v_via text := coalesce(p_via, 'office');
begin
  if p_decision not in ('verified', 'rejected') then raise exception 'Choose verified or rejected'; end if;
  if v_via not in ('institution_record', 'claim', 'batch_admin', 'proof', 'office') then raise exception 'Unknown way of verifying'; end if;
  select * into m from alum.member where id = p_member and org_id = p_org and merged_into is null;
  if not found then raise exception 'Record not found'; end if;
  if not alum.scope_ok(p_org, null, m.batch_year) then raise exception 'You may verify only the batches you manage'; end if;
  if not alum._office_admin(p_org) then v_via := 'batch_admin'; end if;
  if p_decision = 'rejected' and char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason for declining'; end if;
  perform set_config('alum.trusted', 'on', true);
  update alum.member set status = p_decision, verified_via = case when p_decision = 'verified' then v_via else null end where id = p_member;
  perform set_config('alum.trusted', 'off', true);
  insert into alum.verification_log (org_id, member_id, decision, via, reason) values (p_org, p_member, p_decision, v_via, left(btrim(p_reason), 500));
  perform alum.notify(p_org, p_member, 'verification', p_decision);
end $$;

-- The signed-in person's own record and why/where it stands (works for pending and declined, who have no directory access).
create or replace function alum.my_verification(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare m alum.member;
begin
  select * into m from alum.member x where x.org_id = p_org and x.user_id = auth.uid() and x.merged_into is null limit 1;
  if not found or app.second_step_pending() then return null; end if;
  return jsonb_build_object('member_id', m.id, 'status', m.status, 'name', m.full_name, 'batch_year', m.batch_year, 'verified_via', m.verified_via,
    'reason', (select l.reason from alum.verification_log l where l.member_id = m.id and l.decision = 'rejected' order by l.at desc limit 1),
    'proofs', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'status', p.status, 'reason', p.reason, 'at', p.created_at) order by p.created_at desc)
                        from alum.proof p where p.member_id = m.id), '[]'));
end $$;

-- Staff reveal contact details: logged every time.
create or replace function alum.reveal_contact(p_org uuid, p_member bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m alum.member;
begin
  select * into m from alum.member where id = p_member and org_id = p_org;
  if not found or not alum._member_ro(p_org, m.batch_year) then return null; end if;
  perform alum.log_access(p_org, 'reveal_contact', 'member:' || p_member, m.full_name);
  return jsonb_build_object('email', m.email, 'phone', m.phone);
end $$;

-- ------------------------------------------------------------ claims (service role: the public claim form runs on the server)
create or replace function alum._throttle(p_org uuid, p_key text, p_kind text, p_hour int, p_day int) returns void
language plpgsql security definer set search_path = '' as $$
declare h text := md5(coalesce(p_key, '')); n_h int;
begin
  select count(*) into n_h from alum.claim_attempt where org_id = p_org and key_hash = h and at > now() - interval '1 hour';
  if n_h >= p_hour then raise exception 'Too many attempts. Try again in an hour.'; end if;
  perform set_config('alum.quiet', 'on', true);
  insert into alum.claim_attempt (org_id, key_hash, kind) values (p_org, h, p_kind);
  perform set_config('alum.quiet', 'off', true);
  if (select count(*) from alum.claim_attempt where org_id = p_org and at > now() - interval '1 day') > p_day then
    raise exception 'Too many attempts today. Contact the alumni office.';
  end if;
end $$;
revoke all on function alum._throttle(uuid, text, text, int, int) from public, anon, authenticated;

-- Always answers the same way (nothing says whether a record matched). A match needs the exact name and the roll number or the last 4
-- digits of the phone on file; it makes a claim whose code only the office can see.
create or replace function alum.claim_start(p_org uuid, p_name text, p_email text, p_roll text, p_phone4 text, p_key text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(btrim(coalesce(p_email, ''))); v_ids bigint[]; v_code text;
begin
  if not alum.subscribed(p_org) then return; end if;
  perform alum._throttle(p_org, p_key, 'start', 5, 300);
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(btrim(coalesce(p_name, ''))) < 2
     or (coalesce(btrim(p_roll), '') = '' and coalesce(p_phone4, '') !~ '^[0-9]{4}$') then return; end if;
  if exists (select 1 from alum.member x where x.org_id = p_org and lower(x.email) = v_email) then return; end if;
  select array_agg(m.id) into v_ids from alum.member m
  where m.org_id = p_org and m.user_id is null and m.status = 'verified' and m.merged_into is null
    and lower(btrim(m.full_name)) = lower(btrim(p_name))
    and ((coalesce(btrim(p_roll), '') <> '' and lower(m.roll_number) = lower(btrim(p_roll)))
         or (coalesce(p_phone4, '') ~ '^[0-9]{4}$' and right(regexp_replace(coalesce(m.phone, ''), '\D', '', 'g'), 4) = p_phone4));
  if coalesce(array_length(v_ids, 1), 0) <> 1 then return; end if;
  update alum.claim set status = 'expired' where member_id = v_ids[1] and status = 'pending' and expires_at < now();
  v_code := lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 7))::bit(28)::bigint) % 1000000)::text, 6, '0');
  insert into alum.claim (org_id, member_id, proposed_email, code) values (p_org, v_ids[1], v_email, v_code) on conflict do nothing;
end $$;

-- The alumnus types the code the office gave them. Returns true on success (the record then carries the new email: sign in with it).
create or replace function alum.claim_complete(p_org uuid, p_email text, p_code text, p_key text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(btrim(coalesce(p_email, ''))); c alum.claim;
begin
  perform alum._throttle(p_org, p_key, 'complete', 10, 300);
  select * into c from alum.claim where org_id = p_org and proposed_email = v_email and status = 'pending' order by id desc limit 1 for update;
  if not found then return false; end if;
  if c.expires_at < now() or c.attempts >= 5 then update alum.claim set status = 'expired' where id = c.id; return false; end if;
  if c.code <> btrim(coalesce(p_code, '')) then update alum.claim set attempts = attempts + 1 where id = c.id; return false; end if;
  if exists (select 1 from alum.member x where x.org_id = p_org and lower(x.email) = v_email and x.id <> c.member_id) then return false; end if;
  perform set_config('alum.trusted', 'on', true);
  update alum.member set email = v_email, verified_via = 'claim' where id = c.member_id;
  perform set_config('alum.trusted', 'off', true);
  update alum.claim set status = 'approved', decided_at = now() where id = c.id;
  insert into alum.verification_log (org_id, member_id, decision, via, reason, by_user) values (p_org, c.member_id, 'verified', 'claim', 'Claimed with the code from the office', null);
  return true;
end $$;

create or replace function alum.claim_decide(p_org uuid, p_claim bigint, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare c alum.claim; b int;
begin
  select * into c from alum.claim where id = p_claim and org_id = p_org and status = 'pending';
  if not found then raise exception 'Claim not found'; end if;
  select m.batch_year into b from alum.member m where m.id = c.member_id;
  if not alum.scope_ok(p_org, null, b) then raise exception 'Not allowed'; end if;
  update alum.claim set status = 'rejected', decided_by = auth.uid(), decided_at = now(), reason = left(p_reason, 300) where id = p_claim;
end $$;

-- ------------------------------------------------------------ proofs
create or replace function alum.review_proof(p_org uuid, p_proof bigint, p_decision text, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare p alum.proof; b int;
begin
  if p_decision not in ('accepted', 'rejected') then raise exception 'Choose accept or reject'; end if;
  select * into p from alum.proof where id = p_proof and org_id = p_org and status = 'pending';
  if not found then raise exception 'Document not found'; end if;
  select m.batch_year into b from alum.member m where m.id = p.member_id;
  if not alum.scope_ok(p_org, null, b) then raise exception 'Not allowed'; end if;
  if p_decision = 'rejected' and char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason'; end if;
  update alum.proof set status = p_decision, reviewed_by = auth.uid(), reviewed_at = now(), reason = left(btrim(p_reason), 300) where id = p_proof;
  if p_decision = 'accepted' then perform alum.verify_member(p_org, p.member_id, 'verified', 'proof', null); end if;
end $$;

-- A document is downloaded only by its owner or the office; the route asks here (and the access is logged for staff).
create or replace function alum.proof_access(p_org uuid, p_proof bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare p alum.proof; mine boolean; b int;
begin
  select * into p from alum.proof where id = p_proof and org_id = p_org;
  if not found then return null; end if;
  select (m.user_id = auth.uid()), m.batch_year into mine, b from alum.member m where m.id = p.member_id;
  if coalesce(mine, false) then return p.r2_key; end if;
  if alum.scope_ok(p_org, null, b) then
    perform alum.log_access(p_org, 'proof_view', 'proof:' || p_proof, 'member ' || p.member_id);
    return p.r2_key;
  end if;
  return null;
end $$;

-- ------------------------------------------------------------ duplicates and merge
create or replace function alum.duplicate_candidates(p_org uuid)
returns table (a_id bigint, b_id bigint, a_name text, b_name text, batch_year smallint, reason text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not alum._office_admin(p_org) then return; end if;
  return query
  with m as (select x.id, x.full_name, x.batch_year, lower(btrim(x.full_name)) nm, lower(x.roll_number) roll,
                    right(regexp_replace(coalesce(x.phone, ''), '\D', '', 'g'), 10) ph
             from alum.member x where x.org_id = p_org and x.merged_into is null),
  pairs as (
    select a.id ai, b.id bi, 'same roll number and batch'::text why from m a join m b on a.id < b.id and a.roll is not null and a.roll = b.roll and a.batch_year = b.batch_year
    union all select a.id, b.id, 'same phone' from m a join m b on a.id < b.id and length(a.ph) = 10 and a.ph = b.ph
    union all select a.id, b.id, 'same name and batch' from m a join m b on a.id < b.id and a.nm = b.nm and a.batch_year = b.batch_year)
  select p.ai, p.bi, a.full_name, b.full_name, a.batch_year, string_agg(distinct p.why, ', ')
  from pairs p join m a on a.id = p.ai join m b on b.id = p.bi
  group by p.ai, p.bi, a.full_name, b.full_name, a.batch_year
  order by a.batch_year desc nulls last, a.full_name limit 200;
end $$;

-- Soft merge: the dropped record stays (merged_into, hidden everywhere) so nothing that points at it is lost; every reference to it that
-- can move is moved to the kept record, one row at a time; rows that cannot move (a cancelled donation, a clashing key) stay and are counted.
create or replace function alum.merge_members(p_org uuid, p_keep bigint, p_drop bigint, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k alum.member; d alum.member; f record; r record; v_moved jsonb := '{}'; v_mv int; v_left int; v_col text;
begin
  if not alum._office_admin(p_org) then raise exception 'Only an alumni office admin can merge records'; end if;
  if p_keep = p_drop then raise exception 'Choose two different records'; end if;
  select * into k from alum.member where id = p_keep and org_id = p_org and merged_into is null for update;
  select * into d from alum.member where id = p_drop and org_id = p_org and merged_into is null for update;
  if k.id is null or d.id is null then raise exception 'Both records must exist and not be merged already'; end if;
  perform set_config('alum.trusted', 'on', true);
  perform set_config('alum.quiet', 'on', true);
  -- free the keys the kept record may take over
  update alum.member set email = null, user_id = null, show_in_directory = false, photo_key = null where id = d.id;
  update alum.member set
    email = coalesce(k.email, d.email), phone = coalesce(k.phone, d.phone), batch_year = coalesce(k.batch_year, d.batch_year),
    programme = coalesce(k.programme, d.programme), roll_number = coalesce(k.roll_number, d.roll_number), company = coalesce(k.company, d.company),
    job_title = coalesce(k.job_title, d.job_title), higher_studies = coalesce(k.higher_studies, d.higher_studies), city = coalesce(k.city, d.city),
    linkedin_url = coalesce(k.linkedin_url, d.linkedin_url), headline = coalesce(k.headline, d.headline), bio = coalesce(k.bio, d.bio),
    photo_key = coalesce(k.photo_key, d.photo_key), industry = coalesce(k.industry, d.industry), work_mode = coalesce(k.work_mode, d.work_mode),
    lat = coalesce(k.lat, d.lat), lng = coalesce(k.lng, d.lng), campus = coalesce(k.campus, d.campus), batch_label = coalesce(k.batch_label, d.batch_label),
    user_id = coalesce(k.user_id, d.user_id),
    skills = case when cardinality(k.skills) = 0 then d.skills else k.skills end,
    status = case when k.status = 'verified' or d.status = 'verified' then 'verified' else k.status end,
    verified_via = coalesce(k.verified_via, case when d.status = 'verified' then d.verified_via end, case when k.status <> 'verified' and d.status = 'verified' then 'office' end),
    show_in_directory = k.show_in_directory
  where id = k.id;
  update alum.member set merged_into = k.id where id = d.id;
  update alum.member set merged_into = k.id where org_id = p_org and merged_into = d.id;
  update alum.id_card set status = 'revoked', revoked_reason = 'Merged into another record' where member_id = d.id and status = 'active';
  -- move references
  for f in select c.conrelid::regclass::text t, c.conkey, c.confkey, c.conrelid from pg_constraint c
           where c.contype = 'f' and c.confrelid = 'alum.member'::regclass and c.conrelid <> 'alum.member'::regclass loop
    select a.attname into v_col from pg_attribute a, unnest(f.conkey) with ordinality ck(n, o), unnest(f.confkey) with ordinality fk(n, o)
      where a.attrelid = f.conrelid and a.attnum = ck.n and ck.o = fk.o
        and fk.n = (select attnum from pg_attribute where attrelid = 'alum.member'::regclass and attname = 'id');
    if v_col is null or v_col = 'org_id' or not exists (select 1 from pg_attribute a where a.attrelid = f.conrelid and a.attname = 'org_id' and not a.attisdropped) then continue; end if;
    v_mv := 0; v_left := 0;
    for r in execute format('select ctid::text c from %s where %I = $1 and org_id = $2', f.t, v_col) using d.id, p_org loop
      begin
        execute format('update %s set %I = $1 where ctid = $2::tid', f.t, v_col) using k.id, r.c;
        v_mv := v_mv + 1;
      exception when others then
        v_left := v_left + 1;
      end;
    end loop;
    if v_mv + v_left > 0 then v_moved := v_moved || jsonb_build_object(f.t, jsonb_build_object('moved', v_mv, 'left', v_left)); end if;
  end loop;
  perform set_config('alum.quiet', 'off', true);
  perform set_config('alum.trusted', 'off', true);
  insert into alum.merge_log (org_id, kept_id, dropped_id, moved, reason) values (p_org, k.id, d.id, v_moved, left(p_reason, 300));
  insert into alum.verification_log (org_id, member_id, decision, reason) values (p_org, k.id, 'merged', 'Merged record ' || d.id || ' (' || d.full_name || ')');
  perform alum._log(p_org, 'change', 'merged', 'member', k.id::text, k.full_name, null, null, null, jsonb_build_object('dropped', d.id, 'moved', v_moved));
  return jsonb_build_object('kept', k.id, 'dropped', d.id, 'moved', v_moved);
end $$;

-- ------------------------------------------------------------ import
-- One set-based importer for both entry points. p_product null: an office sheet (match by email, then roll number + batch; only blanks are
-- filled). p_product set: graduates from another product (match by source_ref, then by email; fields the alumnus edited are never overwritten).
create or replace function alum._import_core(p_org uuid, p_product text, p_rows jsonb, p_overwrite boolean, p_apply boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_n int; v_ins int := 0; v_upd int := 0; v_match int; v_err jsonb; v_errc int; v_ids jsonb := '[]'; v_new jsonb;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'Rows must be a list'; end if;
  v_n := jsonb_array_length(p_rows);
  if v_n = 0 then raise exception 'There are no rows to import'; end if;
  if v_n > 500 then raise exception 'Import at most 500 rows at a time'; end if;
  perform set_config('alum.trusted', 'on', true);
  drop table if exists pg_temp._imp;
  create temp table _imp on commit drop as
  select o.ord::int ord, left(btrim(x ->> 'full_name'), 150) full_name, nullif(lower(btrim(x ->> 'email')), '') email,
         nullif(btrim(x ->> 'batch_year'), '') raw_batch, nullif(left(btrim(x ->> 'programme'), 120), '') programme,
         nullif(left(btrim(x ->> 'roll_number'), 40), '') roll_number, nullif(left(btrim(x ->> 'phone'), 20), '') phone,
         nullif(left(btrim(x ->> 'company'), 120), '') company, nullif(left(btrim(x ->> 'job_title'), 120), '') job_title,
         nullif(left(btrim(x ->> 'city'), 80), '') city, nullif(left(btrim(x ->> 'country'), 60), '') country,
         nullif(left(btrim(x ->> 'campus'), 80), '') campus, nullif(btrim(x ->> 'source_ref'), '') source_ref,
         null::smallint batch_year, null::bigint mid, null::text err, null::text action
  from jsonb_array_elements(p_rows) with ordinality o(x, ord);
  update _imp set batch_year = raw_batch::smallint where raw_batch ~ '^[0-9]{4}$' and raw_batch::int between 1900 and 2100;
  update _imp set err = case
      when full_name is null or full_name = '' then 'no name'
      when email is not null and email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then 'email does not look right'
      when raw_batch is not null and batch_year is null then 'batch must be a year like 2018'
      when p_product is not null and (source_ref is null or char_length(source_ref) > 120) then 'missing source_ref'
      when phone is not null and char_length(phone) > 20 then 'phone too long' end where true;
  update _imp i set err = 'repeated in this file' where err is null
    and (i.ord > (select min(j.ord) from _imp j where j.err is null and ((i.source_ref is not null and j.source_ref = i.source_ref) or (i.email is not null and j.email = i.email))));
  -- match existing records
  update _imp i set mid = coalesce(
      case when p_product is not null then (select m.id from alum.member m where m.org_id = p_org and m.source_product = p_product and m.source_ref = i.source_ref) end,
      (select m.id from alum.member m where m.org_id = p_org and i.email is not null and lower(m.email) = i.email and (p_product is null or m.source_product is null or m.source_product = p_product) limit 1),
      case when p_product is null and i.roll_number is not null and i.batch_year is not null then
        (select m.id from alum.member m where m.org_id = p_org and lower(m.roll_number) = lower(i.roll_number) and m.batch_year = i.batch_year and m.merged_into is null limit 1) end)
    where i.err is null;
  update _imp i set err = 'record was merged into another', mid = null where i.err is null and i.mid is not null
    and exists (select 1 from alum.member m where m.id = i.mid and m.merged_into is not null);
  update _imp i set err = 'email already belongs to another record' where i.err is null and i.mid is null and i.email is not null
    and exists (select 1 from alum.member m where m.org_id = p_org and lower(m.email) = i.email);
  update _imp set action = case when err is not null then 'error' when mid is null then 'insert' else 'update' end where true;
  -- an insert whose email already belongs to another record (matched by roll instead) cannot take it
  select count(*) filter (where action = 'insert'), count(*) filter (where action = 'update') into v_ins, v_match from _imp;
  select coalesce(jsonb_agg(jsonb_build_object('row', ord + 1, 'reason', err) order by ord) filter (where ord <= 1000), '[]'), count(*) into v_err, v_errc from _imp where action = 'error';
  if not p_apply then
    return jsonb_build_object('preview', true, 'inserted', v_ins, 'would_update', v_match, 'error_count', v_errc, 'errors', (select coalesce(jsonb_agg(e), '[]') from (select e from jsonb_array_elements(v_err) e limit 50) z));
  end if;

  perform set_config('alum.quiet', 'on', true);
  with up as (
    select m.id, m.full_name, m.email, m.batch_year, m.programme, m.roll_number, m.phone, m.company, m.job_title, m.city, m.country, m.campus, m.status, m.source_ref
    from alum.member m join _imp i on i.mid = m.id and i.action = 'update'),
  u as (
    update alum.member m set
      full_name = case when p_overwrite and i.full_name is not null then i.full_name else m.full_name end,
      email = case when i.email is not null and (m.email is null or p_overwrite) and not exists (select 1 from alum.member x where x.org_id = p_org and lower(x.email) = i.email and x.id <> m.id) then i.email else m.email end,
      batch_year = case when i.batch_year is null then m.batch_year when m.batch_year is null or p_overwrite then i.batch_year else m.batch_year end,
      programme = case when i.programme is null then m.programme when m.programme is null or (p_overwrite and not 'programme' = any (m.edited_by_member)) then i.programme else m.programme end,
      roll_number = case when i.roll_number is null then m.roll_number when m.roll_number is null or p_overwrite then i.roll_number else m.roll_number end,
      phone = case when i.phone is null then m.phone when m.phone is null or (p_overwrite and not 'phone' = any (m.edited_by_member)) then i.phone else m.phone end,
      company = case when i.company is null then m.company when m.company is null or (p_overwrite and not 'company' = any (m.edited_by_member)) then i.company else m.company end,
      job_title = case when i.job_title is null then m.job_title when m.job_title is null or (p_overwrite and not 'job_title' = any (m.edited_by_member)) then i.job_title else m.job_title end,
      city = case when i.city is null then m.city when m.city is null or (p_overwrite and not 'city' = any (m.edited_by_member)) then i.city else m.city end,
      country = case when i.country is null then m.country when p_overwrite and not 'country' = any (m.edited_by_member) then i.country else m.country end,
      campus = case when i.campus is null then m.campus when m.campus is null or (p_overwrite and not 'campus' = any (m.edited_by_member)) then i.campus else m.campus end,
      status = case when m.status = 'pending' then 'verified' else m.status end,
      verified_via = case when m.status = 'pending' then 'institution_record' else m.verified_via end,
      source_product = case when m.source_ref is null and p_product is not null then p_product else m.source_product end,
      source_ref = case when m.source_ref is null and p_product is not null then i.source_ref else m.source_ref end
    from _imp i where i.mid = m.id and i.action = 'update'
    returning m.id, m.full_name, m.email, m.batch_year, m.programme, m.roll_number, m.phone, m.company, m.job_title, m.city, m.country, m.campus, m.status, m.source_ref)
  select count(*) filter (where (o.full_name, o.email, o.batch_year, o.programme, o.roll_number, o.phone, o.company, o.job_title, o.city, o.country, o.campus, o.status, o.source_ref)
                          is distinct from (u.full_name, u.email, u.batch_year, u.programme, u.roll_number, u.phone, u.company, u.job_title, u.city, u.country, u.campus, u.status, u.source_ref)),
         coalesce(jsonb_agg(u.id), '[]')
    into v_upd, v_ids from u join up o on o.id = u.id;

  with ins as (
    insert into alum.member (org_id, full_name, email, batch_year, programme, roll_number, phone, company, job_title, city, country, campus,
                             status, source, verified_via, source_product, source_ref)
    select p_org, i.full_name, i.email, i.batch_year, i.programme, i.roll_number, i.phone, i.company, i.job_title, i.city, coalesce(i.country, 'India'), i.campus,
           'verified', 'import', 'institution_record', p_product, case when p_product is not null then i.source_ref end
    from _imp i where i.action = 'insert'
    returning id)
  select v_ids || coalesce(jsonb_agg(id), '[]'), count(*) into v_new, v_ins from ins;
  v_ids := v_new;
  perform set_config('alum.quiet', 'off', true);
  perform set_config('alum.trusted', 'off', true);
  perform alum._log(p_org, 'batch', case when p_product is null then 'imported' else 'graduates imported' end, 'member', null,
                    coalesce(p_product, 'sheet'), null, null, null, jsonb_build_object('inserted', v_ins, 'updated', v_upd, 'errors', v_errc, 'rows', v_n));
  return jsonb_build_object('preview', false, 'inserted', v_ins, 'updated', v_upd, 'skipped', v_match - v_upd, 'error_count', v_errc,
    'errors', (select coalesce(jsonb_agg(e), '[]') from (select e from jsonb_array_elements(v_err) e limit 50) z), 'ids', v_ids);
end $$;
revoke all on function alum._import_core(uuid, text, jsonb, boolean, boolean) from public, anon, authenticated;

create or replace function alum.import_members(p_org uuid, p_rows jsonb, p_apply boolean default true) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not alum._office_admin(p_org) then raise exception 'Only an alumni office admin can import records'; end if;
  if not alum.writable(p_org) then raise exception 'The plan has ended; records can be read, not changed'; end if;
  return alum._import_core(p_org, null, p_rows, false, coalesce(p_apply, true));
end $$;

-- The hook: CampusTwin (or any product) graduates arrive here. Idempotent on (org, source_product, source_ref); never overwrites a field the alumnus
-- edited; new rows are verified by institution record; bounded to 500 rows; returns counts and the member ids. Called with the service role or by an office admin.
create or replace function alum.import_graduates(p_org uuid, p_source_product text, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' and not alum._office_admin(p_org) then raise exception 'Not allowed'; end if;
  if coalesce(p_source_product, '') !~ '^[a-z][a-z0-9_]{1,39}$' then raise exception 'source_product must be a short lower-case name'; end if;
  if not alum.subscribed(p_org) then raise exception 'This organisation has no Alumni subscription'; end if;
  return alum._import_core(p_org, p_source_product, p_rows, true, true);
end $$;

-- What changed on records that came from a product since a time (the source product pulls this to see verifications and edits).
create or replace function alum.graduate_changes(p_org uuid, p_source_product text, p_since timestamptz default null)
returns table (source_ref text, status text, verified_via text, updated_at timestamptz, edited_by_member text[])
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' and not alum._office_admin(p_org) then return; end if;
  return query select m.source_ref, m.status, m.verified_via, m.updated_at, m.edited_by_member from alum.member m
    where m.org_id = p_org and m.source_product = p_source_product and (p_since is null or m.updated_at > p_since)
    order by m.updated_at limit 1000;
end $$;

-- ------------------------------------------------------------ ID card
create or replace function alum.issue_card(p_org uuid, p_member bigint default null, p_years int default 3) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := alum.my_member(p_org); m alum.member; v_id bigint; v_n int; v_fy text := extract(year from alum.today())::text;
begin
  if p_member is null then p_member := v_me; end if;
  select * into m from alum.member where id = p_member and org_id = p_org and status = 'verified' and merged_into is null;
  if not found then raise exception 'Only verified alumni get a card'; end if;
  if not (p_member = v_me or alum._office_admin(p_org)) then raise exception 'Not allowed'; end if;
  if not alum.writable(p_org) then raise exception 'The plan has ended'; end if;
  select id into v_id from alum.id_card where member_id = p_member and status = 'active' and valid_until >= alum.today();
  if v_id is not null then return v_id; end if;
  update alum.id_card set status = 'revoked', revoked_reason = 'Replaced by a new card' where member_id = p_member and status = 'active';
  insert into alum.series as sr (org_id, prefix, fy, current) values (p_org, 'ID', v_fy, 1)
    on conflict (org_id, prefix, fy) do update set current = sr.current + 1 returning current into v_n;
  insert into alum.id_card (org_id, member_id, serial, token, valid_until)
  values (p_org, p_member, 'ID/' || v_fy || '/' || lpad(v_n::text, 5, '0'),
          replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), alum.today() + make_interval(years => least(greatest(coalesce(p_years, 3), 1), 10)))
  returning id into v_id;
  return v_id;
end $$;

create or replace function alum.revoke_card(p_org uuid, p_card bigint, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not alum._office_admin(p_org) then raise exception 'Only an alumni office admin can revoke a card'; end if;
  update alum.id_card set status = 'revoked', revoked_reason = left(btrim(p_reason), 300) where id = p_card and org_id = p_org and status = 'active';
end $$;

-- Public check of a card (service role, the /v/<token> page): name, batch and verified yes/no only.
create or replace function alum.verify_card(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c alum.id_card; m alum.member; v_org text;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{64}$' then return jsonb_build_object('valid', false); end if;
  select * into c from alum.id_card where token = p_token;
  if not found then return jsonb_build_object('valid', false); end if;
  select * into m from alum.member where id = c.member_id;
  select coalesce(s.brand_name, s.display_name, o.name) into v_org from core.organisation o left join alum.settings s on s.org_id = o.id where o.id = c.org_id;
  return jsonb_build_object('valid', c.status = 'active' and c.valid_until >= alum.today() and m.status = 'verified' and m.merged_into is null and alum.subscribed(c.org_id),
    'status', case when c.status = 'revoked' then 'revoked' when c.valid_until < alum.today() then 'expired' else 'active' end,
    'name', m.full_name, 'batch_year', m.batch_year, 'verified', m.status = 'verified', 'institution', v_org, 'serial', c.serial, 'valid_until', c.valid_until);
end $$;

-- ------------------------------------------------------------ grants
grant select, insert, update, delete on alum.verification_log, alum.claim, alum.claim_attempt, alum.proof, alum.id_card, alum.merge_log to service_role;
grant select on alum.verification_log, alum.claim, alum.id_card, alum.merge_log to authenticated;
grant select, insert on alum.proof to authenticated;
grant usage, select on all sequences in schema alum to authenticated, service_role;
revoke all on function alum.proof_limit(), alum._office_admin(uuid) from public, anon;
grant execute on function alum._office_admin(uuid) to authenticated, service_role;
revoke all on function alum.verify_member(uuid, bigint, text, text, text), alum.my_verification(uuid), alum.reveal_contact(uuid, bigint), alum.claim_decide(uuid, bigint, text),
  alum.review_proof(uuid, bigint, text, text), alum.proof_access(uuid, bigint), alum.duplicate_candidates(uuid), alum.merge_members(uuid, bigint, bigint, text),
  alum.import_members(uuid, jsonb, boolean), alum.import_graduates(uuid, text, jsonb), alum.graduate_changes(uuid, text, timestamptz),
  alum.issue_card(uuid, bigint, int), alum.revoke_card(uuid, bigint, text) from public, anon;
grant execute on function alum.verify_member(uuid, bigint, text, text, text), alum.my_verification(uuid), alum.reveal_contact(uuid, bigint), alum.claim_decide(uuid, bigint, text),
  alum.review_proof(uuid, bigint, text, text), alum.proof_access(uuid, bigint), alum.duplicate_candidates(uuid), alum.merge_members(uuid, bigint, bigint, text),
  alum.import_members(uuid, jsonb, boolean), alum.import_graduates(uuid, text, jsonb), alum.graduate_changes(uuid, text, timestamptz),
  alum.issue_card(uuid, bigint, int), alum.revoke_card(uuid, bigint, text) to authenticated, service_role;
revoke all on function alum.claim_start(uuid, text, text, text, text, text), alum.claim_complete(uuid, text, text, text), alum.verify_card(text) from public, anon, authenticated;
grant execute on function alum.claim_start(uuid, text, text, text, text, text), alum.claim_complete(uuid, text, text, text), alum.verify_card(text) to service_role;

commit;

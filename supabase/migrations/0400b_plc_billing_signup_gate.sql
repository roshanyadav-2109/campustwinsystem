-- Eternity Placement foundation (0400b, package A): self sign-up with the suite C1 rule, 14-day trial, plans and invoices (prices are
-- PLACEHOLDERS the owner sets in core.plan), the console for the Eternity team, sign-in help for the office, and the sign-in GATE for
-- students and recruiters. Needs 0400. Idempotent.
--   * one organisation = one college or university; billed per month on a flat plan by student band (active students on the day)
--   * after the trial (or 7 days after a paid period) everything stays readable, nothing can be changed; nothing is ever deleted
--   * PASSWORD SELF-SIGN-UP (suite C1): refused when the email is on ANY record (core.email_has_record, plus placement students,
--     recruiter invitations and company contacts: plc._email_on_record), enforced by a BEFORE INSERT trigger on auth.users; such a
--     login is created with email_proven=false by core's trigger and is never linked by email (B's claim, E's invite, grant_role).
--   * GATE: a student or invited recruiter usually has no login yet, and the shared Google / Microsoft sign-in admits only logins with
--     an organisation membership. plc.claim_gate (roll number + office code, checked without using the code up) and plc.invite_gate
--     (the invitation token) give the person's login (made by the app when missing, with no password) a 'member' membership of the
--     institution with Placement access. 'member' carries no right anywhere: the student record is linked only by B's
--     plc.claim_my_record and the recruiter only by E's plc.recruiter_invite_accept, both after a proven sign-in.
--     A login that is an unproven password sign-up is never given the membership.
begin;

-- ============================================================ 1. plans (PLACEHOLDER prices, paise per organisation per month)
insert into core.plan (product_code, code, name, price_paise, period, features) values
  ('placement', 'plc_standard', 'Placement',      149900, 'month', '{"included_students":1500,"extra_500_paise":29900}'),
  ('placement', 'plc_large',    'Placement Plus', 349900, 'month', '{"included_students":6000,"extra_500_paise":24900}')
on conflict (product_code, code) do nothing;

-- ============================================================ 2. billing tables
create table if not exists plc.billing_event (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  at           timestamptz not null default now(),
  kind         text not null check (kind in ('trial_started', 'trial_extended', 'trial_ended', 'plan_changed', 'invoice_raised',
                                             'invoice_void', 'payment_recorded', 'suspended', 'reactivated')),
  detail       jsonb not null default '{}'::jsonb,
  amount_paise bigint,
  actor_id     uuid,
  actor_label  text
);
create index if not exists plc_billing_event_org on plc.billing_event (org_id, at desc);

create sequence if not exists plc.invoice_no_seq;
create table if not exists plc.invoice (
  id               bigint generated always as identity primary key,
  org_id           uuid not null references core.organisation(id) on delete cascade,
  number           text not null unique,
  period_start     date not null,
  period_end       date not null,
  plan_code        text not null,
  quantity         integer not null check (quantity >= 0),     -- active students on the day
  free_users       integer not null default 0,                 -- students included in the flat plan
  unit_paise       bigint not null check (unit_paise >= 0),    -- the plan's monthly price
  extra_user_paise bigint not null default 0,                  -- each started block of 500 students above that
  amount_paise     bigint not null check (amount_paise >= 0),
  status           text not null default 'open' check (status in ('open', 'paid', 'void')),
  issued_at        timestamptz not null default now(),
  due_on           date not null,
  paid_at          timestamptz,
  payment_method   text check (payment_method is null or payment_method in ('bank_transfer', 'upi', 'cheque', 'cash', 'other')),
  payment_ref      text check (payment_ref is null or char_length(payment_ref) <= 120),
  note             text check (note is null or char_length(note) <= 300),
  check (period_end >= period_start),
  check ((status = 'paid') = (paid_at is not null)),
  unique (org_id, id)
);
create unique index if not exists plc_invoice_one_per_period on plc.invoice (org_id, period_start) where status <> 'void';

create or replace function plc.billing_append_only() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  raise exception 'Billing history cannot be changed';
end $$;
drop trigger if exists billing_event_append_only on plc.billing_event;
create trigger billing_event_append_only before update or delete on plc.billing_event for each row execute function plc.billing_append_only();
-- (the event trigger of 0400 attached the trail; the write guard skips billing tables by name)

-- Active students on the day (package B's table; 0 until it exists).
create or replace function plc._student_count(p_org uuid) returns integer
language plpgsql stable security definer set search_path = '' as $$
declare n int;
begin
  if to_regclass('plc.student') is null then return 0; end if;
  execute 'select count(*)::int from plc.student where org_id = $1 and status in (''active'', ''placed'')' into n using p_org;
  return coalesce(n, 0);
end $$;

-- ============================================================ 3. sign-up
create table if not exists plc.signup_intent (
  email      text primary key,
  org_name   text not null,
  kind       text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at    timestamptz,
  org_id     uuid references core.organisation(id) on delete set null
);
alter table plc.signup_intent enable row level security;
revoke all on plc.signup_intent from public, anon, authenticated;
grant select, insert, update, delete on plc.signup_intent to service_role;

-- True when the email is on a placement record: a student, a recruiter invitation still open, a company contact, a sign-up in
-- progress. Tables of other packages are looked at only once they exist (this runs inside every auth.users insert).
create or replace function plc._email_on_record(p_email text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare e text := lower(btrim(coalesce(p_email, ''))); v boolean;
begin
  if e = '' then return false; end if;
  if exists (select 1 from plc.signup_intent i where i.email = e and i.used_at is null and i.expires_at > now()) then return true; end if;
  if to_regclass('plc.student') is not null then
    execute 'select exists (select 1 from plc.student where lower(email) = $1)' into v using e;
    if v then return true; end if;
  end if;
  if to_regclass('plc.recruiter_invite') is not null then
    execute 'select exists (select 1 from plc.recruiter_invite where email = $1 and status = ''pending'' and expires_at > now())' into v using e;
    if v then return true; end if;
  end if;
  if to_regclass('plc.contact') is not null and exists (select 1 from pg_attribute where attrelid = 'plc.contact'::regclass and attname = 'email' and not attisdropped) then
    execute 'select exists (select 1 from plc.contact where lower(email) = $1)' into v using e;
    if v then return true; end if;
  end if;
  return false;
end $$;
revoke all on function plc._email_on_record(text) from public, anon, authenticated;
grant execute on function plc._email_on_record(text) to service_role;

-- The enforcement point (core's zz_block_pw_signup checks the other products and marks the login unproven).
create or replace function plc._block_pw_signup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(new.raw_app_meta_data ->> 'pw_signup', '') = 'true' and plc._email_on_record(new.email) then
    raise exception 'This email is already on someone''s records. Sign in with Google or Microsoft instead.' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function plc._block_pw_signup() from public, anon, authenticated;
drop trigger if exists zz_plc_pw_signup on auth.users;
create trigger zz_plc_pw_signup before insert on auth.users for each row execute function plc._block_pw_signup();

-- The sign-up page: an existing login, or a record anywhere, means "not available" (all-zero id = a record exists).
create or replace function plc.user_id_for_email(p_email text) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce((select u.id from auth.users u where lower(u.email) = lower(btrim(p_email)) limit 1),
                  case when core.email_has_record(p_email) or plc._email_on_record(p_email) then '00000000-0000-0000-0000-000000000000'::uuid end)
$$;

create or replace function plc.signup_begin(p_email text, p_name text, p_kind text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(btrim(p_email));
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 200 then raise exception 'Enter a valid email address'; end if;
  if char_length(btrim(p_name)) not between 2 and 120 then raise exception 'Enter the institution name (2 to 120 letters)'; end if;
  if p_kind not in ('college', 'university') then raise exception 'Eternity Placement is for colleges and universities'; end if;
  if (select count(*) from plc.signup_intent where created_at > now() - interval '1 hour') >= 300 then
    raise exception 'Sign-up is busy right now. Please try again in a few minutes.';
  end if;
  insert into plc.signup_intent (email, org_name, kind, created_at, expires_at, used_at, org_id)
  values (v_email, btrim(p_name), p_kind, now(), now() + interval '30 minutes', null, null)
  on conflict (email) do update
    set org_name = excluded.org_name, kind = excluded.kind, created_at = now(), expires_at = excluded.expires_at, used_at = null, org_id = null;
end $$;

-- The organisation: owner, 14-day trial, tpo_head grant and the settings row. No placement data. Service role only.
create or replace function plc.signup_organisation(p_name text, p_kind text, p_owner_email text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_org uuid; v_member uuid; v_plan uuid; v_name text := btrim(p_name); v_base text;
begin
  if char_length(v_name) not between 2 and 120 then raise exception 'Enter the institution name (2 to 120 letters)'; end if;
  if p_kind not in ('college', 'university') then raise exception 'Eternity Placement is for colleges and universities'; end if;
  select u.id into v_user from auth.users u where lower(u.email) = lower(btrim(p_owner_email));
  if v_user is null then raise exception 'No login for that email'; end if;
  if (select count(*) from core.membership m join core.subscription s on s.org_id = m.org_id and s.product_code = 'placement'
       where m.user_id = v_user and m.role = 'owner') >= 5 then
    raise exception 'This login already owns five institutions on Eternity Placement';
  end if;
  v_base := trim(both '-' from left(trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g')), 40));
  if char_length(v_base) < 2 then v_base := 'org'; end if;
  if exists (select 1 from core.reserved_name r where r.name = v_base) then
    raise exception 'The name "%" is reserved for Eternity. Please choose another.', v_name;
  end if;
  insert into core.organisation (name, kind, billing_email) values (v_name, p_kind, lower(btrim(p_owner_email))) returning id into v_org;
  insert into core.membership (org_id, user_id, role) values (v_org, v_user, 'owner') returning id into v_member;
  insert into core.product_access (membership_id, product_code) values (v_member, 'placement');
  select id into v_plan from core.plan where product_code = 'placement' and code = 'plc_standard';
  insert into core.subscription (org_id, product_code, plan_id, status, started_at, trial_ends_at)
  values (v_org, 'placement', v_plan, 'trial', now(), now() + interval '14 days');
  insert into plc.role_grant (org_id, user_id, role, granted_by) values (v_org, v_user, 'tpo_head', v_user);
  insert into plc.settings (org_id, display_name, org_kind) values (v_org, v_name, p_kind);
  insert into plc.billing_event (org_id, kind, detail, actor_id, actor_label)
  values (v_org, 'trial_started', jsonb_build_object('days', 14, 'plan', 'plc_standard'), v_user, lower(btrim(p_owner_email)));
  perform plc._log(v_org, 'signup', 'added', 'organisation', v_org::text, v_name, null, null, null,
                   jsonb_build_object('owner', lower(btrim(p_owner_email)), 'kind', p_kind));
  return v_org;
end $$;

create or replace function plc.signup_finish(p_email text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare i plc.signup_intent; v_org uuid;
begin
  select * into i from plc.signup_intent where email = lower(btrim(p_email)) for update;
  if not found then return null; end if;
  if i.used_at is not null then return case when i.used_at > now() - interval '1 day' then i.org_id end; end if;
  if i.expires_at < now() then return null; end if;
  v_org := plc.signup_organisation(i.org_name, i.kind, i.email);
  update plc.signup_intent set used_at = now(), org_id = v_org where email = i.email;
  return v_org;
end $$;

-- ============================================================ 4. the sign-in gate for students and recruiters (service role only)
-- Give a login a no-rights 'member' membership with Placement access, so the shared Google / Microsoft sign-in admits it.
create or replace function plc._ensure_member(p_org uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_member uuid;
begin
  if p_org is null or p_user is null then return; end if;
  if exists (select 1 from auth.users u where u.id = p_user and core.login_unproven(u.raw_app_meta_data)) then return; end if;
  insert into core.membership (org_id, user_id, role, status) values (p_org, p_user, 'member', 'active') on conflict (org_id, user_id) do nothing;
  select m.id into v_member from core.membership m where m.org_id = p_org and m.user_id = p_user;
  update core.membership set status = 'active' where id = v_member and status = 'invited';
  insert into core.product_access (membership_id, product_code) values (v_member, 'placement') on conflict do nothing;
end $$;

-- What the gate tells the app about the login for an email: none (make one, no password) | proven | unproven (only Google/MS works).
create or replace function plc._login_state(p_email text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('user_id', u.id, 'state', case when core.login_unproven(u.raw_app_meta_data) then 'unproven' else 'proven' end,
                                             'has_password', coalesce(u.encrypted_password, '') <> '')
                     from auth.users u where lower(u.email) = lower(btrim(p_email)) limit 1),
                  jsonb_build_object('user_id', null, 'state', 'none', 'has_password', false))
$$;

-- Student: email + roll number + the office's claim code (package B's plc.claim_code), checked WITHOUT using the code up (B's
-- plc.claim_my_record uses it after sign-in). A wrong code counts against it like B's own check (5 wrong tries kill it).
-- The app throttles by address and email before calling. Answers {ok:false} without saying what did not match.
create or replace function plc.claim_gate(p_email text, p_roll text, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e text := lower(btrim(coalesce(p_email, ''))); v_code text := upper(btrim(coalesce(p_code, ''))); r record; v_org uuid; st jsonb;
begin
  if to_regclass('plc.claim_code') is null or e = '' or v_code = '' then return jsonb_build_object('ok', false); end if;
  for r in execute
    'select s.org_id, c.id cid, c.code_hash from plc.student s
       join plc.claim_code c on c.student_id = s.id and c.used_at is null and c.expires_at > now() and c.attempts < 5
      where lower(s.email) = $1 and lower(btrim(s.roll_number)) = lower(btrim($2)) and s.user_id is null
        and exists (select 1 from core.subscription x where x.org_id = s.org_id and x.product_code = ''placement'' and x.status in (''trial'', ''active'', ''past_due''))
      for update of c' using e, coalesce(p_roll, '') loop
    if r.code_hash = encode(sha256(convert_to(r.org_id::text || ':' || v_code, 'UTF8')), 'hex') then v_org := r.org_id; exit; end if;
    execute 'update plc.claim_code set attempts = attempts + 1 where id = $1' using r.cid;
  end loop;
  if v_org is null then return jsonb_build_object('ok', false); end if;
  st := plc._login_state(e);
  if st ->> 'state' = 'proven' then perform plc._ensure_member(v_org, (st ->> 'user_id')::uuid); end if;
  return jsonb_build_object('ok', true, 'org_id', v_org, 'email', e) || st;
end $$;

-- Recruiter: the invitation token (package E's plc.recruiter_invite, hash only). Does not accept it (E's plc.recruiter_invite_accept
-- does, after a proven sign-in with the invited email).
create or replace function plc.invite_gate(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; st jsonb;
begin
  if to_regclass('plc.recruiter_invite') is null or coalesce(p_token, '') !~ '^rinv_[0-9a-f]{48}$' then return jsonb_build_object('ok', false); end if;
  execute 'select i.org_id, i.email from plc.recruiter_invite i where i.token_hash = encode(sha256(convert_to($1, ''utf8'')), ''hex'')
             and i.status = ''pending'' and i.expires_at > now()' into r using p_token;
  if r.org_id is null then return jsonb_build_object('ok', false); end if;
  st := plc._login_state(r.email);
  if st ->> 'state' = 'proven' then perform plc._ensure_member(r.org_id, (st ->> 'user_id')::uuid); end if;
  return jsonb_build_object('ok', true, 'org_id', r.org_id, 'email', r.email) || st;
end $$;

-- After the app made a login (no password) for a gated email: the membership, again only for that email's own login.
create or replace function plc.gate_member(p_org uuid, p_email text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_user uuid;
begin
  select u.id into v_user from auth.users u where lower(u.email) = lower(btrim(p_email)) and not core.login_unproven(u.raw_app_meta_data);
  if v_user is null then return false; end if;
  perform plc._ensure_member(p_org, v_user);
  return true;
end $$;

-- A student record or recruiter login linked to a login by B's or E's own functions also gets the membership (so the next
-- Google / Microsoft sign-in is admitted). Attached when those tables exist (0401 attaches them again).
create or replace function plc._link_member() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.user_id is not null and (tg_op = 'INSERT' or new.user_id is distinct from old.user_id) then
    perform plc._ensure_member(new.org_id, new.user_id);
  end if;
  return null;
end $$;
create or replace function plc.attach_link_member() returns void
language plpgsql set search_path = '' as $$
declare t text;
begin
  foreach t in array array['plc.student', 'plc.recruiter_user'] loop
    if to_regclass(t) is not null then
      execute format('drop trigger if exists plc_a_link_member on %s', t);
      execute format('create trigger plc_a_link_member after insert or update of user_id on %s for each row execute function plc._link_member()', t);
    end if;
  end loop;
end $$;
select plc.attach_link_member();

-- ============================================================ 5. billing page and plan (owner / TPO head)
create or replace function plc.billing_state(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s core.subscription; p core.plan; v_free int; v_extra bigint; v_n int;
begin
  if not plc.has_role(p_org, 'tpo_head') then raise exception 'Not allowed'; end if;
  s := plc._sub(p_org);
  select * into p from core.plan where id = s.plan_id;
  v_free := coalesce((p.features ->> 'included_students')::int, 1500);
  v_extra := coalesce((p.features ->> 'extra_500_paise')::bigint, 0);
  v_n := plc._student_count(p_org);
  return jsonb_build_object(
    'status', s.status, 'plan_code', p.code, 'plan_name', p.name, 'unit_paise', p.price_paise, 'trial_ends_at', s.trial_ends_at,
    'trial_days_left', case when s.status = 'trial' then greatest(0, ceil(extract(epoch from (s.trial_ends_at - now())) / 86400))::int end,
    'paid_until', s.current_period_end, 'writable', plc.writable(p_org), 'is_owner', plc.has_role(p_org, 'owner'),
    'included_students', v_free, 'extra_500_paise', v_extra, 'students', v_n,
    'estimate_paise', coalesce(p.price_paise, 0) + ceil(greatest(0, v_n - v_free) / 500.0)::bigint * v_extra,
    'plans', (select coalesce(jsonb_agg(jsonb_build_object('code', x.code, 'name', x.name, 'price_paise', x.price_paise, 'features', x.features) order by x.price_paise), '[]')
                from core.plan x where x.product_code = 'placement' and x.active));
end $$;

create or replace function plc.choose_plan(p_org uuid, p_plan text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_plan core.plan;
begin
  if not plc.has_role(p_org, 'owner') then raise exception 'Only the account owner can change the plan'; end if;
  select * into v_plan from core.plan where product_code = 'placement' and code = p_plan and active;
  if not found then raise exception 'Unknown plan'; end if;
  update core.subscription set plan_id = v_plan.id where org_id = p_org and product_code = 'placement' and status in ('trial', 'active', 'past_due');
  insert into plc.billing_event (org_id, kind, detail, actor_id, actor_label)
  values (p_org, 'plan_changed', jsonb_build_object('plan', p_plan), auth.uid(), (select email from auth.users where id = auth.uid()));
end $$;

-- ============================================================ 6. the Eternity console (platform owner only)
create or replace function plc._operator() returns void language plpgsql security definer set search_path = '' as $$
begin
  if not plc.is_platform_owner() then raise exception 'Only the Eternity team can do this'; end if;
  perform set_config('plc.wok', '', true);
end $$;
create or replace function plc._actor() returns text language sql stable security definer set search_path = '' as $$
  select 'Eternity: ' || coalesce((select email from auth.users where id = auth.uid()), 'staff')
$$;

create or replace function plc.console_orgs()
returns table (org_id uuid, name text, kind text, state text, owner_email text, status text, plan_name text,
               trial_ends_at timestamptz, paid_until timestamptz, students integer, writable boolean, open_invoices integer, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform plc._operator();
  return query
  select o.id, coalesce(st.brand_name, o.name)::text, o.kind, o.state, o.billing_email::text, s.status, p.name::text,
         s.trial_ends_at, s.current_period_end, plc._student_count(o.id), plc.writable(o.id),
         (select count(*)::int from plc.invoice i where i.org_id = o.id and i.status = 'open'), o.created_at
  from core.subscription s join core.organisation o on o.id = s.org_id
  left join plc.settings st on st.org_id = o.id left join core.plan p on p.id = s.plan_id
  where s.product_code = 'placement' and s.status in ('trial', 'active', 'past_due', 'paused')
  order by o.created_at desc;
end $$;

create or replace function plc.console_invoices(p_org uuid default null)
returns table (id bigint, org_id uuid, org_name text, number text, period_start date, amount_paise bigint, status text, due_on date, paid_at timestamptz, payment_method text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform plc._operator();
  return query select i.id, i.org_id, o.name::text, i.number, i.period_start, i.amount_paise, i.status, i.due_on, i.paid_at, i.payment_method
    from plc.invoice i join core.organisation o on o.id = i.org_id where p_org is null or i.org_id = p_org order by i.issued_at desc limit 500;
end $$;

create or replace function plc.console_extend_trial(p_org uuid, p_days integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform plc._operator();
  if p_days not between 1 and 90 then raise exception 'Extend by 1 to 90 days'; end if;
  update core.subscription set status = 'trial', trial_ends_at = greatest(coalesce(trial_ends_at, now()), now()) + make_interval(days => p_days)
   where org_id = p_org and product_code = 'placement' and status in ('trial', 'past_due');
  if not found then raise exception 'This institution is not on a trial'; end if;
  insert into plc.billing_event (org_id, kind, detail, actor_id, actor_label) values (p_org, 'trial_extended', jsonb_build_object('days', p_days), auth.uid(), plc._actor());
end $$;

create or replace function plc.console_set_plan(p_org uuid, p_plan text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_plan core.plan;
begin
  perform plc._operator();
  select * into v_plan from core.plan where product_code = 'placement' and code = p_plan and active;
  if not found then raise exception 'Unknown plan'; end if;
  update core.subscription set plan_id = v_plan.id where org_id = p_org and product_code = 'placement' and status in ('trial', 'active', 'past_due', 'paused');
  insert into plc.billing_event (org_id, kind, detail, actor_id, actor_label) values (p_org, 'plan_changed', jsonb_build_object('plan', p_plan), auth.uid(), plc._actor());
end $$;

create or replace function plc.console_suspend(p_org uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform plc._operator();
  update core.subscription set status = 'paused', notes = left(p_reason, 300) where org_id = p_org and product_code = 'placement' and status in ('trial', 'active', 'past_due');
  if not found then raise exception 'Not an active Placement customer'; end if;
  insert into plc.billing_event (org_id, kind, detail, actor_id, actor_label) values (p_org, 'suspended', jsonb_build_object('reason', left(p_reason, 300)), auth.uid(), plc._actor());
end $$;

create or replace function plc.console_reactivate(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s core.subscription;
begin
  perform plc._operator();
  s := plc._sub(p_org);
  if s.id is null or s.status <> 'paused' then raise exception 'This institution is not suspended'; end if;
  update core.subscription set status = case when s.current_period_end is not null then 'active' else 'trial' end, notes = null where id = s.id;
  insert into plc.billing_event (org_id, kind, detail, actor_id, actor_label) values (p_org, 'reactivated', '{}'::jsonb, auth.uid(), plc._actor());
end $$;

-- The invoice for a month: plan price plus a block for each started 500 active students above the included number.
create or replace function plc._raise_invoice(p_org uuid, p_month date) returns bigint
language plpgsql security definer set search_path = '' as $$
declare s core.subscription; p core.plan; v_start date := date_trunc('month', p_month)::date; v_q int; v_free int; v_extra bigint; v_amount bigint; v_id bigint;
begin
  s := plc._sub(p_org);
  if s.id is null then raise exception 'Not an active Placement customer'; end if;
  select * into p from core.plan where id = s.plan_id;
  v_q := plc._student_count(p_org);
  v_free := coalesce((p.features ->> 'included_students')::int, 1500);
  v_extra := coalesce((p.features ->> 'extra_500_paise')::bigint, 0);
  v_amount := coalesce(p.price_paise, 0) + ceil(greatest(0, v_q - v_free) / 500.0)::bigint * v_extra;
  if v_amount = 0 then return null; end if;
  insert into plc.invoice (org_id, number, period_start, period_end, plan_code, quantity, free_users, unit_paise, extra_user_paise, amount_paise, due_on)
  values (p_org, 'EPLC-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('plc.invoice_no_seq')::text, 5, '0'), v_start,
          (v_start + interval '1 month')::date - 1, p.code, v_q, v_free, p.price_paise, v_extra, v_amount, greatest(plc.today(), v_start) + 7)
  returning id into v_id;
  insert into plc.billing_event (org_id, kind, detail, amount_paise, actor_id, actor_label)
  values (p_org, 'invoice_raised', jsonb_build_object('invoice', v_id, 'month', v_start, 'students', v_q), v_amount, auth.uid(), plc._actor());
  return v_id;
end $$;

create or replace function plc.console_raise_invoice(p_org uuid, p_month date default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  perform plc._operator();
  if exists (select 1 from plc.invoice i where i.org_id = p_org and i.period_start = date_trunc('month', coalesce(p_month, plc.today()))::date and i.status <> 'void') then
    raise exception 'An invoice for that month already exists';
  end if;
  v_id := plc._raise_invoice(p_org, coalesce(p_month, plc.today()));
  if v_id is null then raise exception 'Nothing to bill for this plan'; end if;
  return v_id;
end $$;

create or replace function plc.console_record_payment(p_invoice bigint, p_method text, p_ref text, p_paid_on date default null) returns void
language plpgsql security definer set search_path = '' as $$
declare i plc.invoice;
begin
  perform plc._operator();
  if p_method not in ('bank_transfer', 'upi', 'cheque', 'cash', 'other') then raise exception 'Choose how it was paid'; end if;
  select * into i from plc.invoice where id = p_invoice for update;
  if not found then raise exception 'Invoice not found'; end if;
  if i.status <> 'open' then raise exception 'This invoice is already %', i.status; end if;
  update plc.invoice set status = 'paid', paid_at = coalesce(p_paid_on::timestamptz, now()), payment_method = p_method, payment_ref = left(p_ref, 120) where id = i.id;
  update core.subscription set status = 'active', current_period_end = greatest(coalesce(current_period_end, now()), (i.period_end + 1)::timestamptz)
   where org_id = i.org_id and product_code = 'placement' and status in ('trial', 'active', 'past_due');
  insert into plc.billing_event (org_id, kind, detail, amount_paise, actor_id, actor_label)
  values (i.org_id, 'payment_recorded', jsonb_build_object('invoice', i.id, 'number', i.number, 'method', p_method, 'ref', left(p_ref, 120)), i.amount_paise, auth.uid(), plc._actor());
end $$;

create or replace function plc.console_void_invoice(p_invoice bigint, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare i plc.invoice;
begin
  perform plc._operator();
  update plc.invoice set status = 'void', note = left(p_note, 300) where id = p_invoice and status = 'open' returning * into i;
  if not found then raise exception 'Only an open invoice can be voided'; end if;
  insert into plc.billing_event (org_id, kind, detail, actor_id, actor_label) values (i.org_id, 'invoice_void', jsonb_build_object('invoice', i.id, 'number', i.number), auth.uid(), plc._actor());
end $$;

-- ============================================================ 7. sign-in help for office people (core.app_person_access does not know Placement)
-- A TPO head makes a one-time set-password link for a team member with no password, or resets a lost second step. Only for a
-- login used nowhere but this institution; never for demo logins, unproven logins or Google/Microsoft logins. Writes the audit.
create or replace function plc.person_access(p_org uuid, p_target uuid, p_action text) returns text
language plpgsql security definer set search_path = '' as $$
declare u auth.users;
begin
  if auth.uid() is null then return 'Sign in first.'; end if;
  if p_action not in ('set_password_link', 'reset_2step') then return 'Unknown action.'; end if;
  if not plc.has_role(p_org, 'tpo_head') then return 'Only a TPO head can do this.'; end if;
  select * into u from auth.users where id = p_target;
  if not found then return 'This person has no login yet.'; end if;
  if not exists (select 1 from plc.role_grant g where g.org_id = p_org and g.user_id = p_target)
     and not exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = p_target and m.status = 'active' and m.role in ('owner', 'admin')) then
    return 'This person is not on this institution''s placement team.';
  end if;
  if lower(u.email) like '%-demo.example.test' or u.raw_app_meta_data ->> 'demo' = 'true' then return 'Demo logins cannot be changed.'; end if;
  if core.login_unproven(u.raw_app_meta_data) then return 'This login has not proven its email yet. The person should sign in with Google or Microsoft.'; end if;
  if exists (select 1 from auth.identities i where i.user_id = p_target and i.provider <> 'email') then
    return 'This person signs in with Google or Microsoft, so there is nothing to set up here.';
  end if;
  if exists (select 1 from core.membership m where m.user_id = p_target and m.org_id <> p_org)
     or exists (select 1 from plc.role_grant g where g.user_id = p_target and g.org_id <> p_org)
     or exists (select 1 from hr.employee e where e.user_id = p_target) or exists (select 1 from hr.team t where t.user_id = p_target)
     or exists (select 1 from fin.role_grant g where g.user_id = p_target) or exists (select 1 from desk.role_grant g where g.user_id = p_target)
     or exists (select 1 from alum.role_grant g where g.user_id = p_target) or exists (select 1 from alum.member m where m.user_id = p_target)
     or exists (select 1 from public.person_membership p where p.user_id = p_target)
     or exists (select 1 from public.platform_owner o where lower(o.email) = lower(u.email))
     or exists (select 1 from public.support_officer s where lower(s.email) = lower(u.email)) then
    return 'This login is also used outside this institution. The person must manage it themselves.';
  end if;
  if p_action = 'set_password_link' and core.user_has_password(p_target) then return 'This person already has a password.'; end if;
  if p_action = 'reset_2step' and p_target = auth.uid() then return 'Use a backup code to reset your own second step.'; end if;
  perform plc._log(p_org, 'approval', case p_action when 'set_password_link' then 'set-password link made' else 'second step reset' end,
                   'login', p_target::text, u.email, null, null, null, null);
  return null;
end $$;

-- ============================================================ 8. row security and grants
alter table plc.billing_event enable row level security;
alter table plc.invoice enable row level security;
drop policy if exists billing_event_read on plc.billing_event;
create policy billing_event_read on plc.billing_event for select to authenticated using (plc.has_role(org_id, 'tpo_head'));
drop policy if exists invoice_read on plc.invoice;
create policy invoice_read on plc.invoice for select to authenticated using (plc.has_role(org_id, 'tpo_head'));
revoke all on plc.billing_event, plc.invoice from public, anon, authenticated;
grant select on plc.billing_event, plc.invoice to authenticated;
grant all on plc.billing_event, plc.invoice to service_role;
grant usage, select on all sequences in schema plc to authenticated, service_role;

revoke execute on function plc.billing_append_only(), plc._student_count(uuid), plc._operator(), plc._actor(), plc._raise_invoice(uuid, date),
  plc._ensure_member(uuid, uuid), plc._login_state(text), plc._link_member(), plc.attach_link_member(),
  plc.signup_begin(text, text, text), plc.signup_organisation(text, text, text), plc.signup_finish(text), plc.user_id_for_email(text),
  plc.claim_gate(text, text, text), plc.invite_gate(text), plc.gate_member(uuid, text) from public, anon, authenticated;
grant execute on function plc.signup_begin(text, text, text), plc.signup_organisation(text, text, text), plc.signup_finish(text), plc.user_id_for_email(text),
  plc.claim_gate(text, text, text), plc.invite_gate(text), plc.gate_member(uuid, text), plc._student_count(uuid) to service_role;
revoke execute on function plc.billing_state(uuid), plc.choose_plan(uuid, text), plc.console_orgs(), plc.console_invoices(uuid), plc.console_extend_trial(uuid, integer),
  plc.console_set_plan(uuid, text), plc.console_suspend(uuid, text), plc.console_reactivate(uuid), plc.console_raise_invoice(uuid, date),
  plc.console_record_payment(bigint, text, text, date), plc.console_void_invoice(bigint, text), plc.person_access(uuid, uuid, text) from public, anon;
grant execute on function plc.billing_state(uuid), plc.choose_plan(uuid, text), plc.console_orgs(), plc.console_invoices(uuid), plc.console_extend_trial(uuid, integer),
  plc.console_set_plan(uuid, text), plc.console_suspend(uuid, text), plc.console_reactivate(uuid), plc.console_raise_invoice(uuid, date),
  plc.console_record_payment(bigint, text, text, date), plc.console_void_invoice(bigint, text), plc.person_access(uuid, uuid, text) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;

-- 0901 The institution's own web address for CampusTwin and Placement (owner, 9 Dec).
--
-- A university or college can serve CampusTwin (e.g. erp.youruni.ac.in) and/or Placement (placements.youruni.ac.in) on its own
-- subdomain. ONLY these two products; office products stay on *.campustwin.org.
--
-- core.custom_host            one row per address: hostname (unique), product, whose it is (a college = public.school, a
--                             university = public.university, a placement organisation = core.organisation), status
--                             (waiting = DNS not pointing yet, checking = pointing, certificate on its way, live, failed),
--                             the Cloudflare custom hostname id and Worker route id, and the main admin's choice:
--                             use_own ("use your own address", only takes effect once live) and send_ours ("send visitors
--                             of our address to yours", CampusTwin only, off by default).
-- core.custom_host_log        every change (who, when, what), written by a trigger.
-- core.custom_host_handoff    one-time sign-in hand-back codes: Google / Microsoft sign-in always finishes on our fixed
--                             address and hands the session back to the custom address with a code (single use, 60 s, bound
--                             to that host, only to a host that is registered AND live). Only a hash of the code is kept and
--                             the session is sealed with the code itself, so this table alone opens nothing.
-- core.custom_host_school_permit  schools may use their own CampusTwin address only when the Eternity team switches it on.
--
-- Who: only the account's main admin (core.institution_account.main_admin_user_id, 0883) adds, removes or chooses; everyone
-- at the institution can see the address. Edition fit: CampusTwin for universities and colleges (schools by permit);
-- Placement for colleges and universities only.
-- Cloudflare is called by the apps' servers (service role writes the result through core.web_address_cf_update).
-- Self-test: scripts/test-0901.sql. Idempotent.
begin;

create table if not exists core.custom_host (
  id             bigint generated always as identity primary key,
  hostname       text not null unique check (length(hostname) <= 253
                   and hostname ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.){2,}[a-z]{2,63}$'
                   and hostname !~ '(^|\.)campustwin\.org$'),
  product        text not null check (product in ('campustwin', 'placement')),
  account_id     uuid references core.institution_account(id) on delete cascade,
  school_id      bigint references public.school(id) on delete cascade,
  university_id  bigint references public.university(id) on delete cascade,
  org_id         uuid references core.organisation(id) on delete cascade,
  status         text not null default 'waiting' check (status in ('waiting', 'checking', 'live', 'failed')),
  cf_id          text,
  cf_route_id    text,
  cf_error       text,
  use_own        boolean not null default false,
  send_ours      boolean not null default false,
  checked_at     timestamptz,
  verified_at    timestamptz,
  created_by     uuid,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check ((product = 'campustwin' and org_id is null and ((school_id is null) <> (university_id is null)))
      or (product = 'placement' and org_id is not null and school_id is null and university_id is null)),
  check (product = 'campustwin' or not send_ours)
);
create unique index if not exists custom_host_one_school on core.custom_host (school_id) where school_id is not null;
create unique index if not exists custom_host_one_university on core.custom_host (university_id) where university_id is not null;
create unique index if not exists custom_host_one_org on core.custom_host (org_id) where org_id is not null;
alter table core.custom_host enable row level security;
revoke all on core.custom_host from public, anon, authenticated;
grant all on core.custom_host to service_role;

create table if not exists core.custom_host_log (
  id        bigint generated always as identity primary key,
  host_id   bigint,
  hostname  text not null,
  product   text not null,
  action    text not null,
  detail    jsonb,
  by_user   uuid,
  at        timestamptz not null default now()
);
create index if not exists custom_host_log_host on core.custom_host_log (hostname, at desc);
alter table core.custom_host_log enable row level security;
revoke all on core.custom_host_log from public, anon, authenticated;
grant all on core.custom_host_log to service_role;

create table if not exists core.custom_host_handoff (
  id          text primary key check (id ~ '^[0-9a-f]{64}$'),
  host        text not null,
  sealed      text not null check (length(sealed) <= 16000),
  expires_at  timestamptz not null default now() + interval '60 seconds'
);
alter table core.custom_host_handoff enable row level security;
revoke all on core.custom_host_handoff from public, anon, authenticated;
grant all on core.custom_host_handoff to service_role;

create table if not exists core.custom_host_school_permit (
  school_id  bigint primary key references public.school(id) on delete cascade,
  by_email   text,
  at         timestamptz not null default now()
);
alter table core.custom_host_school_permit enable row level security;
revoke all on core.custom_host_school_permit from public, anon, authenticated;
grant all on core.custom_host_school_permit to service_role;

-- every change is logged
create or replace function core._custom_host_logged() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into core.custom_host_log (host_id, hostname, product, action, detail, by_user)
    values (new.id, new.hostname, new.product, 'added', jsonb_build_object('status', new.status), auth.uid());
  elsif tg_op = 'DELETE' then
    insert into core.custom_host_log (host_id, hostname, product, action, detail, by_user)
    values (old.id, old.hostname, old.product, 'removed', jsonb_build_object('status', old.status, 'use_own', old.use_own), auth.uid());
  else
    if new.status is distinct from old.status then
      insert into core.custom_host_log (host_id, hostname, product, action, detail, by_user)
      values (new.id, new.hostname, new.product, 'status', jsonb_build_object('from', old.status, 'to', new.status, 'error', new.cf_error), auth.uid());
    end if;
    if new.use_own is distinct from old.use_own or new.send_ours is distinct from old.send_ours then
      insert into core.custom_host_log (host_id, hostname, product, action, detail, by_user)
      values (new.id, new.hostname, new.product, 'choice', jsonb_build_object('use_own', new.use_own, 'send_ours', new.send_ours), auth.uid());
    end if;
  end if;
  return null;
end $$;
drop trigger if exists custom_host_logged on core.custom_host;
create trigger custom_host_logged after insert or update or delete on core.custom_host
  for each row execute function core._custom_host_logged();

-- ------------------------------------------------------------ whose address the caller is asking about
-- CampusTwin: the caller's institution (a campus of a university = the university); Placement: the given organisation,
-- if the caller belongs to it. account = the institution's account; ok = the edition may have its own address.
create or replace function core._web_target(p_product text, p_org uuid,
  OUT school bigint, OUT university bigint, OUT org uuid, OUT account uuid, OUT ok boolean, OUT ours text)
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint; v_uni bigint; v_type text; v_slug text; v_kind text;
begin
  ok := false;
  if auth.uid() is null then return; end if;
  if p_product = 'campustwin' then
    v_school := public.current_school_id();
    if v_school is null then return; end if;
    select s.university_id, s.institution_type, s.slug into v_uni, v_type, v_slug from public.school s where s.id = v_school;
    if v_uni is not null then
      university := v_uni;
      select o.account_id, u.slug into account, ours from public.university u left join core.organisation o on o.id = u.org_id where u.id = v_uni;
      ok := true;
    else
      school := v_school;
      select o.account_id into account from public.school s left join core.organisation o on o.id = s.org_id where s.id = v_school;
      ours := v_slug;
      ok := v_type in ('college', 'university') or exists (select 1 from core.custom_host_school_permit p where p.school_id = v_school);
    end if;
    ours := ours || '.campustwin.org';
  elsif p_product = 'placement' then
    if p_org is null or p_org not in (select m.id from plc.my_orgs() m(id)) then return; end if;
    org := p_org;
    select o.account_id, o.kind into account, v_kind from core.organisation o where o.id = p_org;
    ok := (v_kind in ('college', 'university') or exists (select 1 from plc.settings st where st.org_id = p_org and st.org_kind in ('college', 'university')));
    ours := 'placement.campustwin.org';
  end if;
end $$;

create or replace function core._web_row(p_product text, p_school bigint, p_university bigint, p_org uuid) returns core.custom_host
language sql stable security definer set search_path = '' as $$
  select h.* from core.custom_host h
   where h.product = p_product
     and ((p_school is not null and h.school_id = p_school) or (p_university is not null and h.university_id = p_university)
       or (p_org is not null and h.org_id = p_org))
   limit 1
$$;

-- ------------------------------------------------------------ the settings screens
create or replace function public.web_address_get(p_product text, p_org uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare t record; h core.custom_host; v_main boolean; v_admin uuid;
begin
  select * into t from core._web_target(p_product, p_org);
  if t.school is null and t.university is null and t.org is null then return null; end if;
  h := core._web_row(p_product, t.school, t.university, t.org);
  v_main := t.account is not null and core._account_is_main(t.account);
  select a.main_admin_user_id into v_admin from core.institution_account a where a.id = t.account;
  return jsonb_build_object(
    'product', p_product, 'allowed', t.ok, 'me_main', v_main, 'ours', t.ours,
    'main_admin', core._account_person(v_admin) ->> 'name',
    'host', case when h.id is null then null else jsonb_build_object(
      'id', h.id, 'hostname', h.hostname, 'status', h.status, 'use_own', h.use_own, 'send_ours', h.send_ours,
      'in_use', h.use_own and h.status = 'live', 'error', h.cf_error, 'registered', h.cf_id is not null,
      'checked_at', h.checked_at, 'verified_at', h.verified_at) end);
end $$;

-- add (or replace) the address. Returns the old Cloudflare ids when an address was replaced, so the server removes them.
create or replace function public.web_address_set(p_product text, p_org uuid, p_hostname text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t record; h core.custom_host; v text; v_id bigint;
begin
  select * into t from core._web_target(p_product, p_org);
  if t.account is null or not core._account_is_main(t.account) then return jsonb_build_object('error', 'Only the main admin can change the web address.'); end if;
  if not t.ok then return jsonb_build_object('error', case when p_product = 'placement' then 'Own addresses are for colleges and universities.'
    else 'Own addresses are for colleges and universities. Ask CampusTwin to switch it on for your school.' end); end if;
  v := lower(btrim(coalesce(p_hostname, '')));
  v := regexp_replace(v, '^[a-z]+://', '');
  v := regexp_replace(v, '[/?#].*$', '');
  v := rtrim(v, '.');
  if v = '' then return jsonb_build_object('error', 'Enter the address.'); end if;
  if length(v) > 253 or v !~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.){2,}[a-z]{2,63}$' then
    return jsonb_build_object('error', 'Enter a subdomain such as erp.youruni.ac.in.'); end if;
  if v ~ '(^|\.)campustwin\.org$' then return jsonb_build_object('error', 'Use an address of your own institution.'); end if;
  h := core._web_row(p_product, t.school, t.university, t.org);
  if h.id is not null and h.hostname = v then return jsonb_build_object('ok', true, 'id', h.id, 'hostname', v); end if;
  if exists (select 1 from core.custom_host x where x.hostname = v) then return jsonb_build_object('error', 'This address is already in use.'); end if;
  if h.id is not null then delete from core.custom_host where id = h.id; end if;
  insert into core.custom_host (hostname, product, account_id, school_id, university_id, org_id, created_by)
  values (v, p_product, t.account, t.school, t.university, t.org, auth.uid())
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'hostname', v,
    'old', case when h.id is null then null else jsonb_build_object('cf_id', h.cf_id, 'route_id', h.cf_route_id) end);
end $$;

create or replace function public.web_address_remove(p_product text, p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t record; h core.custom_host;
begin
  select * into t from core._web_target(p_product, p_org);
  if t.account is null or not core._account_is_main(t.account) then return jsonb_build_object('error', 'Only the main admin can change the web address.'); end if;
  h := core._web_row(p_product, t.school, t.university, t.org);
  if h.id is null then return jsonb_build_object('ok', true); end if;
  delete from core.custom_host where id = h.id;
  return jsonb_build_object('ok', true, 'old', jsonb_build_object('cf_id', h.cf_id, 'route_id', h.cf_route_id, 'hostname', h.hostname));
end $$;

-- "Use our address" / "Use your own address" (+ "send visitors of our address to yours", CampusTwin only). Switching back
-- to ours is instant; "own" only takes effect once the address is live.
create or replace function public.web_address_choose(p_product text, p_org uuid, p_use_own boolean, p_send_ours boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t record; h core.custom_host;
begin
  select * into t from core._web_target(p_product, p_org);
  if t.account is null or not core._account_is_main(t.account) then return jsonb_build_object('error', 'Only the main admin can change the web address.'); end if;
  h := core._web_row(p_product, t.school, t.university, t.org);
  if coalesce(p_use_own, false) and h.id is null then return jsonb_build_object('error', 'Add your address first.'); end if;
  if h.id is null then return jsonb_build_object('ok', true); end if;
  update core.custom_host set use_own = coalesce(p_use_own, false),
         send_ours = p_product = 'campustwin' and coalesce(p_use_own, false) and coalesce(p_send_ours, false), updated_at = now()
   where id = h.id;
  return jsonb_build_object('ok', true, 'in_use', coalesce(p_use_own, false) and h.status = 'live');
end $$;

-- ------------------------------------------------------------ the apps' servers (service role)
-- Cloudflare's answer, written back by the server after it registered or checked the address.
create or replace function core.web_address_cf_update(p_id bigint, p_status text, p_cf_id text, p_route_id text, p_error text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_status not in ('waiting', 'checking', 'live', 'failed') then raise exception 'bad status %', p_status; end if;
  update core.custom_host set status = p_status, cf_id = coalesce(p_cf_id, cf_id), cf_route_id = coalesce(p_route_id, cf_route_id),
         cf_error = nullif(left(coalesce(p_error, ''), 300), ''), checked_at = now(), updated_at = now(),
         verified_at = case when p_status = 'live' then coalesce(verified_at, now()) else verified_at end
   where id = p_id;
end $$;

-- the address row for the server's Cloudflare work (it must not trust ids sent by the browser)
create or replace function core.web_address_row(p_id bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(h) - 'created_by' from core.custom_host h where h.id = p_id
$$;

-- addresses not live yet (a sweeper can re-check them)
create or replace function core.web_address_pending() returns setof jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', h.id, 'hostname', h.hostname, 'product', h.product, 'status', h.status, 'cf_id', h.cf_id, 'route_id', h.cf_route_id)
    from core.custom_host h where h.status <> 'live' order by h.id
$$;

-- one-time sign-in hand-back: only to a registered, live address of the right product
create or replace function core.web_handoff_put(p_id text, p_host text, p_product text, p_sealed text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  delete from core.custom_host_handoff where expires_at < now() - interval '5 minutes';
  if not exists (select 1 from core.custom_host h where h.hostname = lower(p_host) and h.product = p_product and h.status = 'live') then return false; end if;
  insert into core.custom_host_handoff (id, host, sealed) values (p_id, lower(p_host), p_sealed);
  return true;
end $$;

create or replace function core.web_handoff_take(p_id text, p_host text) returns text
language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  delete from core.custom_host_handoff where id = p_id returning case when host = lower(p_host) and expires_at > now() then sealed end into v;
  return v;
end $$;

-- schools: the Eternity team switches own addresses on (the console checks the owner first)
create or replace function core.web_school_permit(p_school bigint, p_on boolean, p_by text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_on then insert into core.custom_host_school_permit (school_id, by_email) values (p_school, p_by) on conflict (school_id) do nothing;
  else delete from core.custom_host_school_permit where school_id = p_school; end if;
end $$;

-- ------------------------------------------------------------ public look-ups (every request on a custom host, links)
-- Which institution a custom host belongs to. Public facts only (the address is public anyway).
create or replace function public.web_address_lookup(p_host text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('product', h.product, 'status', h.status, 'org', h.org_id,
           'slug', coalesce((select s.slug from public.school s where s.id = h.school_id), (select u.slug from public.university u where u.id = h.university_id)),
           'university', h.university_id is not null)
    from core.custom_host h where h.hostname = lower(btrim(p_host)) and h.status in ('checking', 'live')
$$;

-- The institution's main address when it chose its own and the address is live (else null: use ours). CampusTwin: p_ref is a
-- school or university slug (a campus follows its university's address). Placement: p_ref is the organisation id.
create or replace function public.web_address_main(p_product text, p_ref text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_host text; v_send boolean;
begin
  if p_product = 'campustwin' then
    select h.hostname, h.send_ours into v_host, v_send from core.custom_host h
     where h.product = 'campustwin' and h.use_own and h.status = 'live'
       and (h.school_id = (select s.id from public.school s where s.slug = p_ref)
         or h.university_id = (select u.id from public.university u where u.slug = p_ref)
         or h.university_id = (select s.university_id from public.school s where s.slug = p_ref))
     limit 1;
  elsif p_product = 'placement' and p_ref ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select h.hostname, false into v_host, v_send from core.custom_host h
     where h.product = 'placement' and h.use_own and h.status = 'live' and h.org_id = p_ref::uuid;
  end if;
  return case when v_host is null then null else jsonb_build_object('host', v_host, 'send', coalesce(v_send, false)) end;
end $$;

-- ------------------------------------------------------------ the product switcher (every product) links to the main address
-- public.link_switcher (0563) gains 'url' on CampusTwin and Placement items: the institution's own address when chosen and live.
do $m$
declare v text := pg_get_functiondef('public.link_switcher(text, uuid)'::regprocedure);
  v_old text := $q$'place', x.place)$q$;
  v_new text := $q$'place', x.place, 'url', case when x.product in ('campustwin', 'placement') then public.web_address_main(x.product, x.org) ->> 'host' end)$q$;
begin
  if position('web_address_main' in v) > 0 then return; end if;
  if (length(v) - length(replace(v, v_old, ''))) / length(v_old) <> 1 then raise exception '0901: link_switcher has changed; patch it by hand'; end if;
  execute replace(v, v_old, v_new);
end $m$;

-- the applicant's status link (0179) uses the college's own address when it chose it and it is live (a campus of a university
-- keeps its campus address: the university's own address opens the university, not the campus's admissions)
create or replace function public.applicant_link(p_enquiry bigint) returns text
language sql stable security definer set search_path = '' as $$
  select 'https://' || coalesce((select h.hostname from core.custom_host h where h.school_id = s.id and h.product = 'campustwin' and h.use_own and h.status = 'live'),
                                s.slug || '.campustwin.org') || '/apply/status/' || e.public_token
  from public.admission_enquiry e join public.school s on s.id = e.school_id where e.id = p_enquiry;
$$;

-- ------------------------------------------------------------ grants
revoke all on function core._web_target(text, uuid), core._web_row(text, bigint, bigint, uuid),
  core.web_address_cf_update(bigint, text, text, text, text), core.web_address_row(bigint), core.web_address_pending(),
  core.web_handoff_put(text, text, text, text), core.web_handoff_take(text, text), core.web_school_permit(bigint, boolean, text),
  core._custom_host_logged() from public, anon, authenticated;
grant execute on function core.web_address_cf_update(bigint, text, text, text, text), core.web_address_row(bigint), core.web_address_pending(),
  core.web_handoff_put(text, text, text, text), core.web_handoff_take(text, text), core.web_school_permit(bigint, boolean, text) to service_role;
revoke all on function public.web_address_get(text, uuid), public.web_address_set(text, uuid, text), public.web_address_remove(text, uuid),
  public.web_address_choose(text, uuid, boolean, boolean) from public, anon;
grant execute on function public.web_address_get(text, uuid), public.web_address_set(text, uuid, text), public.web_address_remove(text, uuid),
  public.web_address_choose(text, uuid, boolean, boolean) to authenticated, service_role;
revoke all on function public.web_address_lookup(text), public.web_address_main(text, text) from public;
grant execute on function public.web_address_lookup(text), public.web_address_main(text, text) to anon, authenticated, service_role;

commit;

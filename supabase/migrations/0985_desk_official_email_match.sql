-- 0985 Desk: official email domains, and emailed tickets shown to the person in CampusTwin "My requests".
--
-- An institution lists its own mail domains (college.edu, students.college.edu). Public mail domains (gmail.com and the like)
-- can never be listed. When a ticket arrives by email (source 'email') and the sender's exact address is on an official domain,
-- the person whose login address is that exact address sees the ticket under My requests (status, the office's public replies,
-- and their own reply). Nothing is copied: the match is made at read time from the stored sender address (desk.ticket.requester_email),
-- so it works even when the person had no login when the mail arrived, and it follows a login created or changed later.
--   * exact address only, never by name; the address must be the signed-in account's own (verified) login address;
--   * an emailed ticket from a public-domain sender is NEVER shown in CampusTwin, even when the address equals a login address and even
--     when an agent links the ticket to a person in Desk (the person link is ignored for tickets that came in by email);
--   * confidential tickets show to the same exact-address person only (the tracker view hides internal notes either way).
-- Needs 0350 (api_list, api_resolve, track_get/track_reply), 0357 (mail), 0590 (My requests). Idempotent.

begin;

-- ------------------------------------------------------------ public mail domains (never official)
create or replace function desk._public_domain(p_domain text) returns boolean
language sql immutable set search_path = '' as $$
  select lower(btrim(coalesce(p_domain, ''))) = any (array[
    'gmail.com','googlemail.com','yahoo.com','yahoo.in','yahoo.co.in','yahoo.co.uk','yahoo.com.au','ymail.com','rocketmail.com',
    'outlook.com','outlook.in','hotmail.com','hotmail.co.uk','hotmail.in','live.com','live.in','msn.com',
    'icloud.com','me.com','mac.com','rediffmail.com','rediff.com','aol.com','proton.me','protonmail.com','pm.me',
    'zoho.com','zohomail.in','gmx.com','gmx.net','gmx.de','mail.com','yandex.com','yandex.ru','mail.ru','inbox.com',
    'fastmail.com','tutanota.com','hushmail.com','qq.com','163.com','126.com','sina.com','naver.com','daum.net','web.de',
    'orange.fr','libero.it','btinternet.com','sky.com','comcast.net','att.net','verizon.net','sbcglobal.net','cox.net',
    'bellsouth.net','hey.com','duck.com','tuta.com','rediffmail.in',
    -- bare suffixes: nobody owns these
    'com','org','net','edu','in','co.in','ac.in','edu.in','gov.in','nic.in','org.in','net.in','res.in','co.uk','ac.uk','org.uk','gov.uk','edu.au','com.au'])
$$;

-- ------------------------------------------------------------ the list
create table if not exists desk.official_domain (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  domain     text not null check (domain = lower(domain) and domain ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' and char_length(domain) <= 120),
  added_by   uuid,
  added_at   timestamptz not null default now(),
  primary key (org_id, domain),
  check (not desk._public_domain(domain))
);
alter table desk.official_domain enable row level security;
revoke all on desk.official_domain from public, anon, authenticated;
grant select on desk.official_domain to service_role;
drop policy if exists official_domain_deny on desk.official_domain;
create policy official_domain_deny on desk.official_domain as restrictive for all to authenticated using (false) with check (false);
drop trigger if exists audit_change on desk.official_domain;
create trigger audit_change after insert or delete or update on desk.official_domain for each row execute function desk.audit_change();

-- Is this address on one of the institution's official domains (and not a public domain)?
create or replace function desk._official_email(p_org uuid, p_email text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from desk.official_domain d
                  where d.org_id = p_org and d.domain = desk._mail_domain(p_email) and not desk._public_domain(d.domain))
     and lower(btrim(coalesce(p_email, ''))) ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
$$;

-- ------------------------------------------------------------ settings (Desk admin or the institution's IT coordinator)
create or replace function desk._domains_admin(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and desk.subscribed(p_org)
     and (desk.has_role(p_org, 'desk_admin') or coalesce(core.is_it_coordinator_org(p_org), false))
$$;

create or replace function public.desk_official_domains(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (desk._domains_admin(p_org) or desk.can_work(p_org)) then return null; end if;
  return jsonb_build_object('can_edit', desk._domains_admin(p_org),
    'domains', (select coalesce(jsonb_agg(d.domain order by d.domain), '[]'::jsonb) from desk.official_domain d where d.org_id = p_org));
end $$;

-- Replaces the whole list. Returns an error text, or null when saved.
create or replace function public.desk_official_domains_set(p_org uuid, p_domains text[]) returns text
language plpgsql security definer set search_path = '' as $$
declare x text; v text[] := '{}'; v_email text; v_before jsonb; v_after jsonb;
begin
  if not desk._domains_admin(p_org) then return 'Only a Desk admin or the IT coordinator can change this.'; end if;
  if cardinality(coalesce(p_domains, '{}')) > 50 then return 'Add at most 50 domains.'; end if;
  foreach x in array coalesce(p_domains, '{}') loop
    x := lower(btrim(coalesce(x, '')));
    x := regexp_replace(x, '^@', '');
    if x = '' then continue; end if;
    if x ~ '[@\s/]' or x !~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' or char_length(x) > 120 then
      return 'Enter domains like college.edu, one for each line.';
    end if;
    if desk._public_domain(x) then return x || ' is a public mail domain. Only your own domains can be added.'; end if;
    if not (x = any (v)) then v := v || x; end if;
  end loop;
  select coalesce(jsonb_agg(domain order by domain), '[]'::jsonb) into v_before from desk.official_domain where org_id = p_org;
  delete from desk.official_domain where org_id = p_org and not (domain = any (v));
  insert into desk.official_domain (org_id, domain, added_by) select p_org, d, auth.uid() from unnest(v) d on conflict do nothing;
  v_after := to_jsonb(v);
  select u.email into v_email from auth.users u where u.id = auth.uid();
  insert into core.audit_event (org_id, product_code, actor_user_id, actor_email, action, entity, entity_id, data)
  values (p_org, 'desk', auth.uid(), v_email, 'desk.official_domains_set', 'desk_settings', 'official_domain', jsonb_build_object('before', v_before, 'after', v_after));
  return null;
end $$;

-- ------------------------------------------------------------ the person's own tickets (person link + official-email match)
-- person link: tickets made from the product by that person (never tickets that came in by email: an agent's manual link to a
-- person must not put a personal-address ticket into CampusTwin). email: emailed tickets whose sender is that exact official address.
create or replace function desk._mine_cond(t desk.ticket, p_person_ref text, p_email text) returns boolean
language sql stable security definer set search_path = '' as $$
  select t.merged_into is null and (
       (nullif(btrim(p_person_ref), '') is not null and t.source <> 'email' and (t.requester_person_ref = btrim(p_person_ref)
          or exists (select 1 from desk.anon_link l where l.ticket_id = t.id and l.secret_person_ref = btrim(p_person_ref))))
    or (nullif(lower(btrim(p_email)), '') is not null and t.source = 'email' and t.requester_email = lower(btrim(p_email))
          and desk._official_email(t.org_id, t.requester_email)))
$$;

create or replace function desk.api_list_mine(p_org uuid, p_person_ref text, p_email text, p_limit integer default 20, p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_lim integer := least(greatest(coalesce(p_limit, 20), 1), 50); rows jsonb; n integer;
begin
  if nullif(btrim(p_person_ref), '') is null and nullif(btrim(p_email), '') is null then raise exception 'person_ref or email is required'; end if;
  select coalesce(jsonb_agg(x.j order by x.created_at desc, x.id desc), '[]'::jsonb), count(*) into rows, n from (
    select t.id, t.created_at, jsonb_build_object(
        'ref', t.ref, 'token', t.public_token, 'type', ty.name, 'status', t.status, 'confidential', t.confidential,
        'subject', case when t.confidential then null else t.subject end,
        'expected_by', case when t.status in ('resolved', 'closed') then null else desk.expected_by(t) end,
        'created_at', t.created_at, 'updated_at', t.updated_at, 'resolved_at', t.resolved_at) j
    from desk.ticket t left join desk.ticket_type ty on ty.id = t.type_id and ty.org_id = t.org_id
    where t.org_id = p_org and desk._mine_cond(t, p_person_ref, p_email)
    order by t.created_at desc, t.id desc limit v_lim + 1 offset greatest(coalesce(p_offset, 0), 0)) x;
  return jsonb_build_object('rows', (select coalesce(jsonb_agg(e), '[]'::jsonb) from (select e from jsonb_array_elements(rows) with ordinality q(e, o) where o <= v_lim order by o) s), 'has_more', n > v_lim);
end $$;

create or replace function desk.api_resolve_mine(p_org uuid, p_ref text, p_person_ref text, p_email text) returns uuid
language sql stable security definer set search_path = '' as $$
  select t.public_token from desk.ticket t
  where t.org_id = p_org and t.ref = desk.ref_normalize(p_ref) and desk._mine_cond(t, p_person_ref, p_email)
$$;

-- Who is asking: the person (student, staff, or parent) and their own login address. A parent has no person link in Desk, only the address.
create or replace function core.desk_my_mail(p_product text, p_org uuid, out person_ref text, out kind text, out email text, out ok boolean)
language plpgsql stable security definer set search_path = '' as $$
declare me record;
begin
  ok := false;
  select * into me from core.desk_my_person(p_product, p_org);
  email := lower(nullif(btrim(me.email), ''));
  if me.person_ref is not null then person_ref := me.person_ref; kind := me.kind; ok := true; return; end if;
  if p_product = 'campustwin' and auth.uid() is not null and not app.second_step_pending() and not core.link_is_platform_owner()
     and p_org is not distinct from (select s.org_id from public.school s where s.id = public.current_school_id())
     and app.my_guardian_id() is not null
     and exists (select 1 from public.guardian gd where gd.id = app.my_guardian_id() and gd.school_id = public.current_school_id()) then
    select lower(u.email) into email from auth.users u where u.id = auth.uid();
    kind := 'parent'; ok := email is not null;
  end if;
end $$;

-- ------------------------------------------------------------ My requests: list, one, reply (replaces 0590's three)
create or replace function public.desk_my_requests(p_product text, p_org uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c record; me record; v_list jsonb;
begin
  if p_product not in ('campustwin', 'hr') then return jsonb_build_object('can', false); end if;
  select * into c from core.desk_req_ctx(p_product, p_org);
  if c.product_org is null then return jsonb_build_object('can', false); end if;
  select * into me from core.desk_my_mail(p_product, c.product_org);
  if not me.ok then return jsonb_build_object('can', false); end if;
  if not c.link_on then return jsonb_build_object('can', true, 'on', false); end if;
  v_list := desk.api_list_mine(c.desk_org, me.person_ref, me.email, 30, 0);
  return jsonb_build_object('can', true, 'on', true, 'kind', me.kind,
    'form_open', me.person_ref is not null and coalesce((select s.form_open from desk.settings s where s.org_id = c.desk_org), false) and desk.writable(c.desk_org),
    'types', case when me.person_ref is null then '[]'::jsonb
                  else (select coalesce(jsonb_agg(x - 'anonymous_allowed' - 'allow_media'), '[]'::jsonb) from jsonb_array_elements(desk._types_json(c.desk_org, me.kind)) x) end,
    'rows', v_list -> 'rows', 'has_more', v_list -> 'has_more');
end $$;

create or replace function public.desk_my_request_get(p_product text, p_org uuid, p_ref text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c record; me record; v_token uuid;
begin
  if p_product not in ('campustwin', 'hr') then return null; end if;
  select * into c from core.desk_req_ctx(p_product, p_org);
  if c.product_org is null or not c.link_on then return null; end if;
  select * into me from core.desk_my_mail(p_product, c.product_org);
  if not me.ok then return null; end if;
  v_token := desk.api_resolve_mine(c.desk_org, p_ref, me.person_ref, me.email);
  if v_token is null then return null; end if;
  return desk.track_get(v_token) - 'org';
end $$;

create or replace function public.desk_my_request_reply(p_product text, p_org uuid, p_ref text, p_body text) returns text
language plpgsql security definer set search_path = '' as $$
declare c record; me record; v_token uuid;
begin
  if p_product not in ('campustwin', 'hr') then return 'Not available here.'; end if;
  select * into c from core.desk_req_ctx(p_product, p_org);
  if c.product_org is null or not c.link_on then return 'Requests are not switched on for your institution.'; end if;
  select * into me from core.desk_my_mail(p_product, c.product_org);
  if not me.ok then return 'Not available here.'; end if;
  v_token := desk.api_resolve_mine(c.desk_org, p_ref, me.person_ref, me.email);
  if v_token is null then return 'Request not found.'; end if;
  if nullif(btrim(p_body), '') is null then return 'Write your message.'; end if;
  if not desk.rate_hit('myreq-reply:' || coalesce(me.person_ref, me.email), 30, 3600) then return 'Too many messages just now. Please wait a little.'; end if;
  perform desk.track_reply(v_token, left(btrim(p_body), 8000), null);
  return null;
exception when others then
  return sqlerrm;
end $$;

-- ------------------------------------------------------------ grants
revoke all on function desk._public_domain(text), desk._official_email(uuid, text), desk._domains_admin(uuid), desk._mine_cond(desk.ticket, text, text),
  desk.api_list_mine(uuid, text, text, integer, integer), desk.api_resolve_mine(uuid, text, text, text), core.desk_my_mail(text, uuid) from public, anon, authenticated;
revoke all on function public.desk_official_domains(uuid), public.desk_official_domains_set(uuid, text[]) from public, anon;
grant execute on function public.desk_official_domains(uuid), public.desk_official_domains_set(uuid, text[]) to authenticated;
revoke all on function public.desk_my_requests(text, uuid), public.desk_my_request_get(text, uuid, text), public.desk_my_request_reply(text, uuid, text, text) from public, anon;
grant execute on function public.desk_my_requests(text, uuid), public.desk_my_request_get(text, uuid, text), public.desk_my_request_reply(text, uuid, text, text) to authenticated;
grant execute on function desk.api_list_mine(uuid, text, text, integer, integer), desk.api_resolve_mine(uuid, text, text, text) to service_role;

commit;
notify pgrst, 'reload schema';

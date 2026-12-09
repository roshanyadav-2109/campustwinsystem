-- 0882 Campus links and group links: only the account's main admin decides; everyone else proposes (owner, 9 Dec).
--
-- Main admin (core.account_main_admin): there is no account-level admin record, so the main admin is the OWNER login
-- (core.membership role 'owner', active) of the institution at the top of the account: its organisations without a
-- parent of the highest kind present (trust, else university, else college, else school). That is the head office for a
-- trust, the university for a university, the institution itself for a single school or college. Eternity's own
-- operator logins never count. One function, so the console can later point it at an explicit setting.
--
-- core.link_request  a proposed link, change or removal (campus list 0881, or group link 0880 for a member that is no
--                    campus): who, when, what. One pending request per campus+product / group+member+product (a newer
--                    proposal replaces it). The main admin approves (applied then) or rejects.
-- Changed: public.campus_link_set, public.group_link_set, public.group_new, public.group_member_add (their automatic links)
--   and fin.link_route_set for a campus (Finance > Linked postings): applied only for the main admin, else proposed.
-- New: public.campus_link_decide. public.campus_links / public.group_settings also return main_admin and pending requests.
-- Only applied links (core.campus_link confirmed, core.link_fin_route, core.group_member_link) are ever read for routing.
-- Self-test: scripts/test-0882.sql. Idempotent.
begin;

create or replace function core.account_main_admin(p_account uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  with top as (
    select o.id, case o.kind when 'trust' then 1 when 'university' then 2 when 'college' then 3 else 4 end r
      from core.organisation o where o.account_id = p_account and o.status = 'active' and o.parent_id is null)
  select p_account is not null and auth.uid() is not null and not app.second_step_pending() and not core.link_is_platform_owner()
     and exists (select 1 from core.membership m
                  where m.org_id in (select t.id from top t where t.r = (select min(r) from top))
                    and m.user_id = auth.uid() and m.role = 'owner' and m.status = 'active')
$$;

create table if not exists core.link_request (
  id           bigint generated always as identity primary key,
  account_id   uuid not null references core.institution_account(id) on delete cascade,
  school_id    bigint references public.school(id) on delete cascade,
  group_id     bigint references fin.entity_group(id) on delete cascade,
  member_org   uuid references core.organisation(id) on delete cascade,
  product      text not null check (product in ('hr', 'desk', 'alumni', 'placement', 'finance', 'ops')),
  target       text not null default '' check (char_length(target) <= 40),   -- '' = remove the link
  status       text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  requested_by uuid default auth.uid(),
  requested_at timestamptz not null default now(),
  decided_by   uuid,
  decided_at   timestamptz,
  check ((school_id is null) <> (group_id is null)),
  check (group_id is null or member_org is not null)
);
create unique index if not exists link_request_campus on core.link_request (school_id, product) where status = 'pending' and school_id is not null;
create unique index if not exists link_request_group on core.link_request (group_id, member_org, product) where status = 'pending' and group_id is not null;
create index if not exists link_request_account on core.link_request (account_id) where status = 'pending';
alter table core.link_request enable row level security;
revoke all on core.link_request from public, anon, authenticated;
grant all on core.link_request to service_role;

-- ------------------------------------------------------------ applying (no caller checks: callers check first)
create or replace function core._campus_link_apply(p_account uuid, p_school bigint, p_for text, p_target uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_other text;
begin
  if p_for = 'finance' then
    if p_target is null then
      delete from core.link_fin_route where account_id = p_account and source_ref = 'school:' || p_school;
    else
      insert into core.link_fin_route (account_id, source_ref, org_id, set_by) values (p_account, 'school:' || p_school, p_target, auth.uid())
      on conflict (account_id, source_ref) do update set org_id = excluded.org_id, set_by = excluded.set_by, set_at = now();
    end if;
    return null;
  end if;
  if p_target is null then
    delete from core.campus_link where school_id = p_school and product = p_for;
    return null;
  end if;
  select s.name into v_other from core.campus_link l join public.school s on s.id = l.school_id
   where l.product = p_for and l.target_org = p_target and l.confirmed and l.school_id <> p_school;
  if v_other is not null then return 'That organisation is already linked to ' || v_other || '.'; end if;
  insert into core.campus_link (account_id, school_id, product, target_org, confirmed, set_by, set_at)
  values (p_account, p_school, p_for, p_target, true, auth.uid(), now())
  on conflict (school_id, product) do update
    set account_id = excluded.account_id, target_org = excluded.target_org, confirmed = true, set_by = excluded.set_by, set_at = now();
  return null;
end $$;

create or replace function core._group_link_apply(p_group bigint, p_member uuid, p_for text, p_target text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_t uuid; v_s bigint;
begin
  if coalesce(p_target, '') = '' then
    delete from core.group_member_link where group_id = p_group and member_org_id = p_member and product = p_for;
    return null;
  end if;
  if p_for = 'ops' then v_s := p_target::bigint; else v_t := p_target::uuid; end if;
  if exists (select 1 from core.group_member_link l where l.group_id = p_group and l.product = p_for and l.member_org_id <> p_member
               and (l.target_org = v_t or l.target_school = v_s)) then
    return 'That one is already linked to another campus of this group.'; end if;
  insert into core.group_member_link (group_id, member_org_id, product, target_org, target_school)
  values (p_group, p_member, p_for, v_t, v_s)
  on conflict (group_id, member_org_id, product) do update
    set target_org = excluded.target_org, target_school = excluded.target_school, set_by = auth.uid(), set_at = now();
  return null;
end $$;

create or replace function core._link_propose(p_account uuid, p_school bigint, p_group bigint, p_member uuid, p_for text, p_target text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_school is not null then
    insert into core.link_request (account_id, school_id, product, target) values (p_account, p_school, p_for, coalesce(p_target, ''))
    on conflict (school_id, product) where status = 'pending' and school_id is not null
    do update set target = excluded.target, requested_by = auth.uid(), requested_at = now();
  else
    insert into core.link_request (account_id, group_id, member_org, product, target) values (p_account, p_group, p_member, p_for, coalesce(p_target, ''))
    on conflict (group_id, member_org, product) where status = 'pending' and group_id is not null
    do update set target = excluded.target, requested_by = auth.uid(), requested_at = now();
  end if;
end $$;

-- the account a screen works in, and whether the caller is a product admin there / the main admin
create or replace function core._link_caller(p_product text, p_org uuid, OUT account uuid, OUT admin boolean, OUT main boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid;
begin
  admin := false; main := false;
  if auth.uid() is null or p_product not in ('hr', 'desk', 'ops', 'finance') then return; end if;
  v_org := core._group_admin_org(p_product, p_org);
  admin := v_org is not null;
  if v_org is null then
    v_org := case when p_product = 'ops' then (select s.org_id from public.school s where s.id = public.current_school_id()) else p_org end;
  end if;
  select o.account_id into account from core.organisation o where o.id = v_org;
  main := account is not null and core.account_main_admin(account);
  if not admin and not main then account := null; end if;
end $$;

-- ------------------------------------------------------------ campus links: set (main admin) or propose (product admin)
create or replace function public.campus_link_set(p_product text, p_org uuid, p_school bigint, p_for text, p_target text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c record; v_t uuid; v_msg text;
begin
  if p_for not in ('hr', 'desk', 'alumni', 'placement', 'finance') then return jsonb_build_object('error', 'Unknown product.'); end if;
  select * into c from core._link_caller(p_product, p_org);
  if c.account is null then return jsonb_build_object('error', 'Only an admin can change campus links.'); end if;
  if p_school is null or p_school not in (select core.account_schools(c.account)) then return jsonb_build_object('error', 'Choose a campus of this institution.'); end if;
  if coalesce(btrim(p_target), '') <> '' then
    v_t := case when btrim(p_target) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then btrim(p_target)::uuid end;
    if v_t is null or v_t not in (select core.account_orgs(c.account, p_for)) then return jsonb_build_object('error', 'Choose an organisation of this institution.'); end if;
  end if;
  if not c.main then
    perform core._link_propose(c.account, p_school, null, null, p_for, coalesce(v_t::text, ''));
    return jsonb_build_object('ok', true, 'pending', true);
  end if;
  v_msg := core._campus_link_apply(c.account, p_school, p_for, v_t);
  if v_msg is not null then return jsonb_build_object('error', v_msg); end if;
  -- a direct decision settles any open proposal for the same campus and product
  update core.link_request set status = case when target = coalesce(v_t::text, '') then 'approved' else 'rejected' end,
         decided_by = auth.uid(), decided_at = now()
   where school_id = p_school and product = p_for and status = 'pending';
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.campus_link_decide(p_product text, p_org uuid, p_request bigint, p_approve boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r core.link_request; v_msg text;
begin
  select * into r from core.link_request where id = p_request and status = 'pending' for update;
  if not found then return jsonb_build_object('error', 'This request is no longer waiting.'); end if;
  if not core.account_main_admin(r.account_id) then return jsonb_build_object('error', 'Only the main admin of the institution can decide.'); end if;
  if coalesce(p_approve, false) then
    if r.school_id is not null then
      if r.target <> '' then
        if r.target::uuid not in (select core.account_orgs(r.account_id, r.product)) then
          return jsonb_build_object('error', 'That organisation is no longer part of this institution.'); end if;
      end if;
      v_msg := core._campus_link_apply(r.account_id, r.school_id, r.product, nullif(r.target, '')::uuid);
    else
      v_msg := core._group_link_apply(r.group_id, r.member_org, r.product, r.target);
    end if;
    if v_msg is not null then return jsonb_build_object('error', v_msg); end if;
  end if;
  update core.link_request set status = case when p_approve then 'approved' else 'rejected' end, decided_by = auth.uid(), decided_at = now()
   where id = r.id;
  return jsonb_build_object('ok', true);
end $$;

-- ------------------------------------------------------------ the Campus links screen
create or replace function public.campus_links(p_product text, p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c record; v_acc uuid;
begin
  select * into c from core._link_caller(p_product, p_org);
  v_acc := c.account;
  if v_acc is null then return null; end if;
  return (
    with sch as (select s.id, s.name, s.university_id from public.school s where s.id in (select core.account_schools(v_acc))),
    pr as (select p from (values ('hr'), ('desk'), ('alumni'), ('placement'), ('finance')) v(p)),
    ch as (select pr.p, x.id, x.name from pr cross join lateral (select o.id, o.name from core.organisation o where o.id in (select core.account_orgs(v_acc, pr.p))) x),
    rq as (select q.*, u.email from core.link_request q left join auth.users u on u.id = q.requested_by where q.account_id = v_acc and q.status = 'pending')
    select jsonb_build_object(
      'main_admin', c.main,
      'universities', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name) order by u.name)
                                  from public.university u where u.id in (select university_id from sch)), '[]'::jsonb),
      'campuses', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'university_id', s.university_id,
          'links', (select jsonb_object_agg(pr.p, jsonb_build_object(
                      'saved', case when pr.p = 'finance' then core.campus_org_pref(v_acc, 'finance', s.id)
                                    else (select l.target_org from core.campus_link l where l.school_id = s.id and l.product = pr.p and l.confirmed) end,
                      'suggest', case when pr.p = 'finance' then null
                                      else (select l.target_org from core.campus_link l where l.school_id = s.id and l.product = pr.p and not l.confirmed) end,
                      'pending', (select jsonb_build_object('id', q.id, 'target', q.target) from rq q where q.school_id = s.id and q.product = pr.p)))
                    from pr))
        order by s.university_id nulls first, s.name) from sch s), '[]'::jsonb),
      'choices', (select jsonb_object_agg(pr.p, coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name) order by x.name) from ch x where x.p = pr.p), '[]'::jsonb)) from pr),
      'requests', coalesce((select jsonb_agg(jsonb_build_object(
          'id', q.id, 'product', q.product, 'by', q.email, 'at', q.requested_at,
          'place', coalesce((select s.name from public.school s where s.id = q.school_id),
                            (select g.name || ': ' || o.name from fin.entity_group g join core.organisation o on o.id = q.member_org where g.id = q.group_id)),
          'to', case when q.target = '' then null
                     when q.product = 'ops' then (select s.name from public.school s where s.id::text = q.target)
                     else (select o.name from core.organisation o where o.id::text = q.target) end)
        order by q.requested_at) from rq q), '[]'::jsonb))
  );
end $$;

-- ------------------------------------------------------------ group links of members that are no campus
create or replace function public.group_link_set(p_product text, p_org uuid, p_group bigint, p_member uuid, p_for text, p_target text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; g fin.entity_group; v_acc uuid; v_t uuid; v_s bigint; v_main boolean; v_msg text;
begin
  if p_product not in ('hr', 'desk', 'ops', 'finance') or p_for not in ('hr', 'desk', 'ops') then return jsonb_build_object('error', 'Unknown product.'); end if;
  select * into g from fin.entity_group where id = p_group;
  if not found then return jsonb_build_object('error', 'Group not found.'); end if;
  select o.account_id into v_acc from core.organisation o where o.id = g.org_id;
  v_main := core.account_main_admin(v_acc);
  v_org := core._group_admin_org(p_product, p_org);
  if not v_main and not core._group_heads(p_group, p_product, v_org) then return jsonb_build_object('error', 'Only an admin of the head office can change this group.'); end if;
  if p_member is null or not (p_member = g.org_id or exists (select 1 from fin.entity_group_member where group_id = g.id and member_org_id = p_member)) then
    return jsonb_build_object('error', 'This organisation is not in the group.'); end if;
  if core._member_campus(p_member) is not null then
    return jsonb_build_object('error', 'This campus is linked on the Campus links screen.'); end if;
  if coalesce(btrim(p_target), '') <> '' then
    if p_for = 'ops' then
      v_s := case when btrim(p_target) ~ '^\d{1,15}$' then btrim(p_target)::bigint end;
      if v_s is null or v_s not in (select core.account_schools(v_acc)) then return jsonb_build_object('error', 'Choose a campus of this institution.'); end if;
    else
      v_t := case when btrim(p_target) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then btrim(p_target)::uuid end;
      if v_t is null or v_t not in (select core.account_orgs(v_acc, p_for)) then return jsonb_build_object('error', 'Choose an organisation of this institution.'); end if;
    end if;
  end if;
  if not v_main then
    perform core._link_propose(v_acc, null, g.id, p_member, p_for, coalesce(v_t::text, v_s::text, ''));
    return jsonb_build_object('ok', true, 'pending', true);
  end if;
  v_msg := core._group_link_apply(g.id, p_member, p_for, coalesce(v_t::text, v_s::text, ''));
  if v_msg is not null then return jsonb_build_object('error', v_msg); end if;
  update core.link_request set status = case when target = coalesce(v_t::text, v_s::text, '') then 'approved' else 'rejected' end,
         decided_by = auth.uid(), decided_at = now()
   where group_id = g.id and member_org = p_member and product = p_for and status = 'pending';
  return jsonb_build_object('ok', true);
end $$;

-- a new group's head-office link and a new member's own link: applied for the main admin, else proposed
create or replace function core._group_auto_link(p_group bigint, p_member uuid, p_for text, p_target text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_acc uuid;
begin
  if p_target is null or core._member_campus(p_member) is not null then return; end if;
  select o.account_id into v_acc from fin.entity_group g join core.organisation o on o.id = g.org_id where g.id = p_group;
  if core.account_main_admin(v_acc) then perform core._group_link_apply(p_group, p_member, p_for, p_target);
  elsif v_acc is not null then perform core._link_propose(v_acc, null, p_group, p_member, p_for, p_target);
  end if;
end $$;

create or replace function public.group_new(p_product text, p_org uuid, p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_id bigint; v_name text := btrim(coalesce(p_name, ''));
begin
  if p_product not in ('hr', 'desk', 'ops') then return jsonb_build_object('error', 'Create Finance groups in Finance.'); end if;
  v_org := core._group_admin_org(p_product, p_org);
  if v_org is null then return jsonb_build_object('error', 'Only an admin of the head office can create a group.'); end if;
  if char_length(v_name) not between 1 and 120 then return jsonb_build_object('error', 'Give the group a name (up to 120 letters).'); end if;
  if exists (select 1 from fin.entity_group g where g.org_id = v_org and lower(g.name) = lower(v_name)) then
    return jsonb_build_object('error', 'A group with this name already exists.'); end if;
  perform set_config('fin.wok', v_org::text, true);
  insert into fin.entity_group (org_id, name) values (v_org, v_name) returning id into v_id;
  insert into fin.group_role (org_id, group_id, user_id, role) values (v_org, v_id, auth.uid(), 'head') on conflict do nothing;
  perform core._group_auto_link(v_id, v_org, p_product,
    case when p_product = 'ops' then public.current_school_id()::text else v_org::text end);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.group_member_add(p_product text, p_org uuid, p_group bigint, p_member uuid, p_label text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; g fin.entity_group; v_acc uuid; v_school bigint;
begin
  if p_product not in ('hr', 'desk', 'ops') then return jsonb_build_object('error', 'Add Finance entities in Finance.'); end if;
  v_org := core._group_admin_org(p_product, p_org);
  select * into g from fin.entity_group where id = p_group;
  if not found or not core._group_heads(p_group, p_product, v_org) then return jsonb_build_object('error', 'Only an admin of the head office can change this group.'); end if;
  select o.account_id into v_acc from core.organisation o where o.id = g.org_id;
  if p_member is null or p_member = g.org_id
     or p_member not in (select core.account_orgs(v_acc, case when p_product = 'ops' then 'campustwin' else p_product end)) then
    return jsonb_build_object('error', 'Choose an organisation of this institution.'); end if;
  if exists (select 1 from fin.entity_group_member where member_org_id = p_member) then
    return jsonb_build_object('error', 'This organisation already belongs to a group.'); end if;
  perform set_config('fin.wok', g.org_id::text, true);
  insert into fin.entity_group_member (org_id, group_id, member_org_id, label) values (g.org_id, g.id, p_member, nullif(left(btrim(coalesce(p_label, '')), 80), ''));
  if p_product = 'ops' then
    select min(s.id) into v_school from public.school s where s.org_id = p_member and coalesce(s.status, 'active') <> 'deleted' having count(*) = 1;
    perform core._group_auto_link(g.id, p_member, 'ops', v_school::text);
  else
    perform core._group_auto_link(g.id, p_member, p_product, p_member::text);
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- group settings also say who is the main admin and what is waiting for approval
create function pg_temp._patch(p_sig regprocedure, p_find text, p_repl text) returns void language plpgsql as $p$
declare d text := replace(pg_get_functiondef(p_sig), E'\r', ''); n int;
begin
  if position(p_repl in d) > 0 then return; end if;
  n := (length(d) - length(replace(d, p_find, ''))) / length(p_find);
  if n <> 1 then raise exception 'patch anchor for % found % times', p_sig, n; end if;
  execute replace(d, p_find, p_repl);
end $p$;
select pg_temp._patch('public.group_settings(text, uuid, bigint)',
  E'''campus'', (select s.name from sch s where s.id = r.campus), ''links'', r.links)',
  E'''campus'', (select s.name from sch s where s.id = r.campus), ''links'', r.links,\n'
  || E'                                              ''pending'', (select jsonb_object_agg(q.product, q.target) from core.link_request q\n'
  || E'                                                             where q.group_id = v_g and q.member_org = r.mid and q.status = ''pending''))');
select pg_temp._patch('public.group_settings(text, uuid, bigint)',
  E'return jsonb_build_object(''product'', p_product, ''groups'', v_list, ''group'', v_detail,',
  E'return jsonb_build_object(''product'', p_product, ''groups'', v_list, ''group'', v_detail, ''main_admin'', core.account_main_admin(v_acc),');

-- Finance > Linked postings for a campus: the same rule
select pg_temp._patch('fin.link_route_set(uuid, text)',
  E'  select org_id into v_prev from core.link_fin_route where account_id = v_acc and source_ref = p_source_ref;',
  E'  if p_source_ref like ''school:%'' and not core.account_main_admin(v_acc) then\n'
  || E'    perform core._link_propose(v_acc, substr(p_source_ref, 8)::bigint, null, null, ''finance'', p_org::text);\n'
  || E'    return ''Sent to the main admin of the institution for approval.'';\n'
  || E'  end if;\n'
  || E'  select org_id into v_prev from core.link_fin_route where account_id = v_acc and source_ref = p_source_ref;');

revoke all on function core.account_main_admin(uuid), core._campus_link_apply(uuid, bigint, text, uuid), core._group_link_apply(bigint, uuid, text, text),
  core._link_propose(uuid, bigint, bigint, uuid, text, text), core._link_caller(text, uuid), core._group_auto_link(bigint, uuid, text, text)
  from public, anon, authenticated;
grant execute on function core.account_main_admin(uuid) to service_role;
revoke all on function public.campus_link_decide(text, uuid, bigint, boolean) from public, anon;
grant execute on function public.campus_link_decide(text, uuid, bigint, boolean) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;

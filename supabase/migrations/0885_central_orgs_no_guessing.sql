-- 0885 Hierarchy fixes (owner, 9 Dec: "start and complete all").
-- 1. Central organisation for many campuses: one HR / Desk / Alumni / Placement organisation may be linked to several
--    campuses (and one target to several group members). core.org_campus returns null for an organisation linked to two or
--    more campuses (central: never hidden by the product switcher). HR and Desk group views show a central organisation
--    once, under the names of all the campuses it serves (its figures are not split by campus, and not counted twice).
-- 8. No guessing: when a campus has no link and the account has more than one organisation of the product, nothing picks
--    "the oldest" any more. Link events (HR staff offers and gate scans, Alumni graduates and surveys, Placement students and
--    referrals) stop with "Link this campus in Settings, Campus links, then press Retry" (they wait as failed link events,
--    as Finance's postings do, 0580); the Desk requests inbox says the campus is not linked. One organisation of the product
--    in the account is used as before (not a guess).
-- 6a. Order: a confirmed campus link wins over the account-wide alumni_org / placement_org setting; the setting stays the
--    default for campuses without a link.
--   core.campus_org_pick(account, product, school, setting)  the one place that decides; raises when it cannot.
-- Self-test: scripts/test-0885.sql. Idempotent.
begin;

-- ------------------------------------------------------------ 1. central organisations
drop index if exists core.campus_link_target;
drop index if exists core.group_member_link_target;

create or replace function core._campus_link_apply(p_account uuid, p_school bigint, p_for text, p_target uuid) returns text
language plpgsql security definer set search_path = '' as $$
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
  insert into core.group_member_link (group_id, member_org_id, product, target_org, target_school)
  values (p_group, p_member, p_for, v_t, v_s)
  on conflict (group_id, member_org_id, product) do update
    set target_org = excluded.target_org, target_school = excluded.target_school, set_by = auth.uid(), set_at = now();
  return null;
end $$;

create or replace function core.org_campus(p_account uuid, p_org uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select case when (select count(distinct l.school_id) from core.campus_link l
                     where l.target_org = p_org and l.confirmed and l.account_id = p_account) >= 2 then null
    else (select x.id from (
      select (select min(l.school_id) from core.campus_link l where l.target_org = p_org and l.confirmed and l.account_id = p_account) id, 1 k
      union all
      select (select case when count(*) = 1 then min(substr(r.source_ref, 8)::bigint) end
                from core.link_fin_route r where r.account_id = p_account and r.org_id = p_org and r.source_ref like 'school:%'), 2
      union all
      select (select case when count(*) = 1 then min(s.id) end
                from public.school s where s.org_id = p_org and coalesce(s.status, 'active') <> 'deleted'), 3
    ) x where x.id is not null and x.id in (select core.account_schools(p_account)) order by x.k limit 1) end
$$;

create function pg_temp._patch(p_sig regprocedure, p_find text, p_repl text) returns void language plpgsql as $p$
declare d text := replace(pg_get_functiondef(p_sig), E'\r', ''); n int;
begin
  if position(p_repl in d) > 0 then return; end if;
  n := (length(d) - length(replace(d, p_find, ''))) / length(p_find);
  if n <> 1 then raise exception 'patch anchor for % found % times', p_sig, n; end if;
  execute replace(d, p_find, p_repl);
end $p$;

-- group views: one row per HR / Desk organisation, named after every campus it serves
select pg_temp._patch('hr._group_data(bigint, uuid[])',
  E'c as (select * from core.group_product_orgs(p_group, ''hr'')),',
  E'c as (select (array_agg(x.member_org order by x.head_office desc, coalesce(x.label, x.name)))[1] member_org,\n'
  || E'               string_agg(coalesce(x.label, x.name), '', '' order by x.head_office desc, coalesce(x.label, x.name)) label,\n'
  || E'               min(x.name) name, bool_or(x.head_office) head_office, x.org_id, null::bigint school_id, null::text school_slug\n'
  || E'          from core.group_product_orgs(p_group, ''hr'') x where x.org_id is not null group by x.org_id\n'
  || E'        union all select * from core.group_product_orgs(p_group, ''hr'') x where x.org_id is null),');
select pg_temp._patch('desk._group_data(bigint, uuid[])',
  E'c as (select * from core.group_product_orgs(p_group, ''desk'')),',
  E'c as (select (array_agg(x.member_org order by x.head_office desc, coalesce(x.label, x.name)))[1] member_org,\n'
  || E'               string_agg(coalesce(x.label, x.name), '', '' order by x.head_office desc, coalesce(x.label, x.name)) label,\n'
  || E'               min(x.name) name, bool_or(x.head_office) head_office, x.org_id, null::bigint school_id, null::text school_slug\n'
  || E'          from core.group_product_orgs(p_group, ''desk'') x where x.org_id is not null group by x.org_id\n'
  || E'        union all select * from core.group_product_orgs(p_group, ''desk'') x where x.org_id is null),');

-- ------------------------------------------------------------ 8 + 6a. one rule for choosing a campus's organisation
create or replace function core.campus_org_pick(p_account uuid, p_product text, p_school bigint, p_setting text default null) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v uuid; n int; v_name text;
begin
  v := core.campus_org_pref(p_account, p_product, p_school);                       -- the campus's own link
  if v is not null then return v; end if;
  if coalesce(p_setting, '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     and p_setting::uuid in (select core.account_orgs(p_account, p_product)) then return p_setting::uuid; end if;   -- account-wide default
  select count(*), min(x::text)::uuid into n, v from core.account_orgs(p_account, p_product) x;
  if n <= 1 then return v; end if;                                                 -- none, or the only one
  select p.name into v_name from core.product p where p.code = p_product;
  raise exception 'This institution has % % organisations and this campus is not linked to one. Link it in Settings, Campus links (the main admin approves), then press Retry.',
    n, coalesce(v_name, p_product) using errcode = 'P0001';
end $$;
revoke all on function core.campus_org_pick(uuid, text, bigint, text) from public, anon, authenticated;
grant execute on function core.campus_org_pick(uuid, text, bigint, text) to service_role;

select pg_temp._patch('alum.link_ct_graduates(core.link_event)',
  E'  select o into v_org from core.account_orgs(p_event.account_id, ''alumni'') o\n'
  || E'   order by (o::text = coalesce(v_set ->> ''alumni_org'', '''')) desc, coalesce(o = core.campus_org_pref(p_event.account_id, ''alumni'', p_event.school_id), false) desc, o limit 1;',
  E'  v_org := core.campus_org_pick(p_event.account_id, ''alumni'', p_event.school_id, v_set ->> ''alumni_org'');');
select pg_temp._patch('plc.link_ct_students(core.link_event)',
  E'  select o into v_org from core.account_orgs(p_event.account_id, ''placement'') o\n'
  || E'   order by (o::text = coalesce(v_set ->> ''placement_org'', '''')) desc, coalesce(o = core.campus_org_pref(p_event.account_id, ''placement'', p_event.school_id), false) desc, o limit 1;',
  E'  v_org := core.campus_org_pick(p_event.account_id, ''placement'', p_event.school_id, v_set ->> ''placement_org'');');
select pg_temp._patch('alum.link_obe_survey_sent(core.link_event)',
  E'  select o.id into v_org from core.organisation o\n'
  || E'   where o.id in (select x from core.account_orgs(p_event.account_id, ''alumni'') x) order by coalesce(o.id = core.campus_org_pref(p_event.account_id, ''alumni'', p_event.school_id), false) desc, o.created_at, o.id limit 1;',
  E'  v_org := core.campus_org_pick(p_event.account_id, ''alumni'', p_event.school_id);');
select pg_temp._patch('plc.link_alumni_referral(core.link_event)',
  E'  select o.id into v_org from core.organisation o\n'
  || E'   where o.id in (select x from core.account_orgs(p_event.account_id, ''placement'') x) order by coalesce(o.id = core.campus_org_pref(p_event.account_id, ''placement'', p_event.school_id), false) desc, o.created_at, o.id limit 1;',
  E'  v_org := core.campus_org_pick(p_event.account_id, ''placement'', p_event.school_id);');
select pg_temp._patch('hr.link_ct_staff(core.link_event)',
  E'  select o into v_org from core.account_orgs(p_event.account_id, ''hr'') o order by coalesce(o = core.campus_org_pref(p_event.account_id, ''hr'', (v_snap ->> ''school_id'')::bigint), false) desc, o limit 1;',
  E'  v_org := core.campus_org_pick(p_event.account_id, ''hr'', (v_snap ->> ''school_id'')::bigint);');
select pg_temp._patch('hr.link_gate_scan(core.link_event)',
  E'    select o.id into v_org from core.organisation o\n'
  || E'     where o.id in (select x from core.account_orgs(p_event.account_id, ''hr'') x) order by coalesce(o.id = core.campus_org_pref(p_event.account_id, ''hr'', p_event.school_id), false) desc, o.created_at, o.id limit 1;',
  E'    v_org := core.campus_org_pick(p_event.account_id, ''hr'', p_event.school_id);');

-- Desk requests inbox: the campus's Desk organisation, or the only one; otherwise not linked (never the oldest)
create or replace function core.desk_req_ctx(p_product text, p_org uuid, OUT product_org uuid, OUT account uuid, OUT desk_org uuid, OUT link_on boolean)
returns record language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint; n int; v_one uuid;
begin
  if p_product not in ('campustwin', 'hr', 'finance', 'ops', 'alumni', 'placement') then link_on := false; return; end if;
  product_org := core.link_org_for(p_product, p_org);
  account := core.account_of_org(product_org);
  link_on := account is not null and core.link_on(account, 'desk_' || p_product || '_requests');
  if link_on then
    v_school := core.link_cur_campus(account, p_product, product_org);
    desk_org := core.campus_org_pref(account, 'desk', v_school);
    if desk_org is null then
      select count(*), min(x::text)::uuid into n, v_one from core.account_orgs(account, 'desk') x;
      if n = 1 then desk_org := v_one; end if;
    end if;
    link_on := desk_org is not null;
  end if;
end $$;

-- the link is on but this campus has no Desk organisation (several in the account, none linked)
create or replace function core.desk_req_unlinked(p_product text, p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select c.account is not null and c.desk_org is null and core.link_on(c.account, 'desk_' || p_product || '_requests')
         and (select count(*) from core.account_orgs(c.account, 'desk')) > 1
    from core.desk_req_ctx(p_product, p_org) c
$$;
revoke all on function core.desk_req_unlinked(text, uuid) from public, anon, authenticated;
grant execute on function core.desk_req_unlinked(text, uuid) to service_role;

select pg_temp._patch('public.desk_req_list(text, uuid, text, integer, integer)',
  E'jsonb_build_object(''can'', true, ''on'', false)',
  E'jsonb_build_object(''can'', true, ''on'', false, ''unlinked'', core.desk_req_unlinked(p_product, p_org))');
select pg_temp._patch('public.desk_my_requests(text, uuid)',
  E'jsonb_build_object(''can'', true, ''on'', false)',
  E'jsonb_build_object(''can'', true, ''on'', false, ''unlinked'', core.desk_req_unlinked(p_product, p_org))');
select pg_temp._patch('public.desk_req_reply(text, uuid, bigint, text, text, text)',
  E'if not c.link_on then return ''The Requests link with Eternity Desk is switched off.''; end if;',
  E'if not c.link_on then return case when core.desk_req_unlinked(p_product, p_org) then ''This campus is not linked to an Eternity Desk organisation yet. The main admin links it in Settings, Campus links.'' else ''The Requests link with Eternity Desk is switched off.'' end; end if;');
select pg_temp._patch('public.desk_my_request_new(text, uuid, jsonb, text)',
  E'if not c.link_on then raise exception ''Requests are not switched on for your institution''; end if;',
  E'if not c.link_on then if core.desk_req_unlinked(p_product, p_org) then raise exception ''Requests cannot be sent yet: this campus is not linked to an Eternity Desk organisation''; end if; raise exception ''Requests are not switched on for your institution''; end if;');

notify pgrst, 'reload schema';
commit;

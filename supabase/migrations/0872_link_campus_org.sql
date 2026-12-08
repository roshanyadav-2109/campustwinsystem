-- 0872 Links from CampusTwin to Desk, Alumni and Placement open the organisation of the CAMPUS the person works in.
-- Before: with one Desk / Alumni / Placement organisation per campus in one account (a group), every link picked the OLDEST
-- organisation of the account (Desk requests inbox: core.desk_req_ctx; graduates to Alumni, students to Placement, survey and
-- referral links) or an arbitrary one (staff offers to HR). Finance already routes by campus (core.link_fin_route); the other products
-- have no stored route, so the campus's organisation is the one of the same account that carries the campus's name (a standalone
-- school's organisation and the product sign-ups of a campus are named after it).
--   core.campus_org_pref(account, product, school)  the product organisation of that campus, or null
--   core.org_campus(account, org)                  the campus of a product organisation (a single same-name campus), or null
--   core.link_cur_campus(account, product, org)    the campus being worked in: CampusTwin / Operations = the current campus,
--                                                  other products = the campus of the open organisation
--   core.link_switch_keep(...)                     the product switcher hides another campus's organisation (it still lists the
--                                                  campuses of CampusTwin, and group-level organisations that belong to no campus)
-- Nothing changes for an account with one organisation per product, nor when no organisation matches the campus: the old pick stays.
-- Patched (each anchor found exactly once or the migration stops): core.desk_req_ctx (rewritten), alum.link_ct_graduates,
-- alum.link_obe_survey_sent, plc.link_ct_students, plc.link_alumni_referral, hr.link_ct_staff, hr.link_gate_scan, public.link_switcher.
-- An explicit "alumni_org" / "placement_org" link setting still wins. Self-test: scripts/test-0872.sql. Idempotent.
begin;

create function pg_temp._patch(p_sig regprocedure, p_find text, p_repl text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_sig), E'\r', ''); n int;
begin
  if position(p_repl in d) > 0 then return; end if;                       -- already patched
  n := (length(d) - length(replace(d, p_find, ''))) / length(p_find);
  if n <> 1 then raise exception 'patch anchor for % found % times', p_sig, n; end if;
  execute replace(d, p_find, p_repl);
end $$;

-- the product organisation of an account that belongs to this campus (same name, case and spaces ignored)
create or replace function core.campus_org_pref(p_account uuid, p_product text, p_school bigint) returns uuid
language sql stable security definer set search_path = '' as $$
  select x.id
    from core.organisation x
    join public.school s on s.id = p_school
   where p_school is not null
     and x.id in (select core.account_orgs(p_account, p_product))
     and lower(btrim(x.name)) = lower(btrim(s.name))
     and s.id in (select core.account_schools(p_account))
   order by x.created_at, x.id
   limit 1
$$;

-- the campus a product organisation belongs to (null when none or several campuses carry its name)
create or replace function core.org_campus(p_account uuid, p_org uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select case when count(*) = 1 then min(s.id) end
    from public.school s
    join core.organisation x on x.id = p_org and x.account_id = p_account
   where s.id in (select core.account_schools(p_account))
     and lower(btrim(s.name)) = lower(btrim(x.name))
$$;

create or replace function core.link_cur_campus(p_account uuid, p_product text, p_org uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select case when p_product in ('campustwin', 'ops')
              then (select s.id from public.school s where s.id = public.current_school_id() and s.id in (select core.account_schools(p_account)))
              else core.org_campus(p_account, p_org) end
$$;

-- switcher filter: another campus's Desk / Alumni / Placement / HR / Finance organisation is not offered (CampusTwin and Operations entries stay)
create or replace function core.link_switch_keep(p_account uuid, p_product text, p_org uuid, p_item_product text, p_place text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_cur bigint;
begin
  if p_item_product in ('campustwin', 'ops') then return true; end if;
  v_cur := core.link_cur_campus(p_account, p_product, p_org);
  if v_cur is null then return true; end if;
  if exists (select 1 from public.school s where s.id = v_cur and lower(btrim(s.name)) = lower(btrim(p_place))) then return true; end if;
  return not exists (select 1 from public.school s where s.id in (select core.account_schools(p_account))
                        and s.id <> v_cur and lower(btrim(s.name)) = lower(btrim(p_place)));
end $$;

revoke all on function core.campus_org_pref(uuid, text, bigint), core.org_campus(uuid, uuid), core.link_cur_campus(uuid, text, uuid),
  core.link_switch_keep(uuid, text, uuid, text, text) from public, anon, authenticated;
grant execute on function core.campus_org_pref(uuid, text, bigint), core.org_campus(uuid, uuid), core.link_cur_campus(uuid, text, uuid),
  core.link_switch_keep(uuid, text, uuid, text, text) to service_role;

-- Desk requests inbox: the Desk organisation of this campus (was: the oldest of the account)
create or replace function core.desk_req_ctx(p_product text, p_org uuid, OUT product_org uuid, OUT account uuid, OUT desk_org uuid, OUT link_on boolean)
returns record language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint;
begin
  if p_product not in ('campustwin', 'hr', 'finance', 'ops', 'alumni', 'placement') then link_on := false; return; end if;
  product_org := core.link_org_for(p_product, p_org);
  account := core.account_of_org(product_org);
  link_on := account is not null and core.link_on(account, 'desk_' || p_product || '_requests');
  if link_on then
    v_school := core.link_cur_campus(account, p_product, product_org);
    select o.id into desk_org from core.organisation o
     where o.id in (select x from core.account_orgs(account, 'desk') x)
     order by coalesce(o.id = core.campus_org_pref(account, 'desk', v_school), false) desc, o.created_at, o.id limit 1;
    link_on := desk_org is not null;
  end if;
end $$;

select pg_temp._patch('alum.link_ct_graduates(core.link_event)',
  E'order by (o::text = coalesce(v_set ->> ''alumni_org'', '''')) desc, o limit 1;',
  E'order by (o::text = coalesce(v_set ->> ''alumni_org'', '''')) desc, coalesce(o = core.campus_org_pref(p_event.account_id, ''alumni'', p_event.school_id), false) desc, o limit 1;');
select pg_temp._patch('plc.link_ct_students(core.link_event)',
  E'order by (o::text = coalesce(v_set ->> ''placement_org'', '''')) desc, o limit 1;',
  E'order by (o::text = coalesce(v_set ->> ''placement_org'', '''')) desc, coalesce(o = core.campus_org_pref(p_event.account_id, ''placement'', p_event.school_id), false) desc, o limit 1;');
select pg_temp._patch('alum.link_obe_survey_sent(core.link_event)',
  E'order by o.created_at, o.id limit 1;',
  E'order by coalesce(o.id = core.campus_org_pref(p_event.account_id, ''alumni'', p_event.school_id), false) desc, o.created_at, o.id limit 1;');
select pg_temp._patch('plc.link_alumni_referral(core.link_event)',
  E'order by o.created_at, o.id limit 1;',
  E'order by coalesce(o.id = core.campus_org_pref(p_event.account_id, ''placement'', p_event.school_id), false) desc, o.created_at, o.id limit 1;');
select pg_temp._patch('hr.link_ct_staff(core.link_event)',
  E'select o into v_org from core.account_orgs(p_event.account_id, ''hr'') o order by o limit 1;',
  E'select o into v_org from core.account_orgs(p_event.account_id, ''hr'') o order by coalesce(o = core.campus_org_pref(p_event.account_id, ''hr'', (v_snap ->> ''school_id'')::bigint), false) desc, o limit 1;');
select pg_temp._patch('hr.link_gate_scan(core.link_event)',
  E'order by o.created_at, o.id limit 1;',
  E'order by coalesce(o.id = core.campus_org_pref(p_event.account_id, ''hr'', p_event.school_id), false) desc, o.created_at, o.id limit 1;');
select pg_temp._patch('public.link_switcher(text, uuid)',
  E') x join core.product p on p.code = x.product), ''[]''::jsonb);',
  E') x join core.product p on p.code = x.product\n    where core.link_switch_keep(v_acc, p_product, p_org, x.product, x.place)), ''[]''::jsonb);');

notify pgrst, 'reload schema';
commit;

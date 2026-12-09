-- 0884 Main admin fixes after a review (owner, 9 Dec).
-- 1. The inferred main admin (backfill and the fallback while an account has none) is the owner of the HEAD OFFICE only:
--    the trust organisation, else the university organisation. An account with neither gets one only when it holds a
--    single organisation (its owner); otherwise it stays unset for the Eternity team to confirm in the console. A campus
--    or college owner is never picked on their own. Main admins set by the 0883 backfill that this rule no longer gives
--    are corrected (logged).
-- 2. Finance routes of a whole organisation ('org:<id>', for example payroll postings of an HR organisation) need the main
--    admin too, like campus routes (0882): anyone else's change becomes a pending request (core.link_request.source_org).
-- Self-test: scripts/test-0884.sql. Idempotent.
begin;

-- ------------------------------------------------------------ 1. head office owner
create or replace function core._account_top_orgs(p_account uuid) returns setof uuid
language sql stable security definer set search_path = '' as $$
  with o as (select x.id, x.kind from core.organisation x where x.account_id = p_account and x.status = 'active' and x.parent_id is null),
  pick as (select case when exists (select 1 from o where kind = 'trust') then 'trust'
                       when exists (select 1 from o where kind = 'university') then 'university' end k)
  select o.id from o, pick where o.kind = pick.k
  union all
  select x.id from core.organisation x, pick
   where pick.k is null and x.account_id = p_account and x.status = 'active'
     and (select count(*) from core.organisation y where y.account_id = p_account and y.status = 'active') = 1
$$;

create or replace function core._account_top_owner(p_account uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select m.user_id from core.membership m
   where m.org_id in (select core._account_top_orgs(p_account)) and m.role = 'owner' and m.status = 'active'
   order by m.created_at, m.user_id limit 1
$$;

create or replace function core.account_main_admin(p_account uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare a core.institution_account;
begin
  if p_account is null or auth.uid() is null or app.second_step_pending() or core.link_is_platform_owner() then return false; end if;
  select * into a from core.institution_account where id = p_account;
  if not found then return false; end if;
  if a.main_admin_user_id is not null or a.backup_admin_user_id is not null then
    return auth.uid() in (a.main_admin_user_id, a.backup_admin_user_id);
  end if;
  return exists (select 1 from core.membership m
                  where m.org_id in (select core._account_top_orgs(p_account))
                    and m.user_id = auth.uid() and m.role = 'owner' and m.status = 'active');
end $$;

-- correct the 0883 backfill where the rule now differs (only rows still as the backfill left them)
select set_config('core.actor_email', 'migration 0884', true);
update core.institution_account a set main_admin_user_id = core._account_top_owner(a.id)
 where a.main_admin_user_id is distinct from core._account_top_owner(a.id)
   and (a.main_admin_user_id is null
        or exists (select 1 from core.account_admin_log l where l.account_id = a.id and l.field = 'main' and l.by_email = 'migration 0883'
                     and l.to_user = a.main_admin_user_id
                     and not exists (select 1 from core.account_admin_log l2 where l2.account_id = a.id and l2.field = 'main' and l2.at > l.at)));
select set_config('core.actor_email', '', true);

-- ------------------------------------------------------------ 2. organisation-wide Finance routes need approval too
alter table core.link_request add column if not exists source_org uuid references core.organisation(id) on delete cascade;
alter table core.link_request drop constraint if exists link_request_check;
alter table core.link_request drop constraint if exists link_request_one_place;
alter table core.link_request add constraint link_request_one_place
  check (num_nonnulls(school_id, group_id, source_org) = 1 and (source_org is null or product = 'finance'));
create unique index if not exists link_request_org on core.link_request (source_org, product) where status = 'pending' and source_org is not null;

create or replace function core._link_propose_org(p_account uuid, p_source uuid, p_target uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into core.link_request (account_id, source_org, product, target) values (p_account, p_source, 'finance', coalesce(p_target::text, ''))
  on conflict (source_org, product) where status = 'pending' and source_org is not null
  do update set target = excluded.target, requested_by = auth.uid(), requested_at = now();
end $$;
revoke all on function core._link_propose_org(uuid, uuid, uuid), core._account_top_orgs(uuid) from public, anon, authenticated;

create function pg_temp._patch(p_sig regprocedure, p_find text, p_repl text) returns void language plpgsql as $p$
declare d text := replace(pg_get_functiondef(p_sig), E'\r', ''); n int;
begin
  if position(p_repl in d) > 0 then return; end if;
  n := (length(d) - length(replace(d, p_find, ''))) / length(p_find);
  if n <> 1 then raise exception 'patch anchor for % found % times', p_sig, n; end if;
  execute replace(d, p_find, p_repl);
end $p$;

select pg_temp._patch('fin.link_route_set(uuid, text)',
  E'  if p_source_ref like ''school:%'' and not core.account_main_admin(v_acc) then\n'
  || E'    perform core._link_propose(v_acc, substr(p_source_ref, 8)::bigint, null, null, ''finance'', p_org::text);\n',
  E'  if not core.account_main_admin(v_acc) then\n'
  || E'    if p_source_ref like ''school:%'' then\n'
  || E'      perform core._link_propose(v_acc, substr(p_source_ref, 8)::bigint, null, null, ''finance'', p_org::text);\n'
  || E'    else\n'
  || E'      perform core._link_propose_org(v_acc, substr(p_source_ref, 5)::uuid, p_org);\n'
  || E'    end if;\n');

-- approving an organisation route
select pg_temp._patch('public.campus_link_decide(text, uuid, bigint, boolean)',
  E'    if r.school_id is not null then',
  E'    if r.source_org is not null then\n'
  || E'      if r.target = '''' then\n'
  || E'        delete from core.link_fin_route where account_id = r.account_id and source_ref = ''org:'' || r.source_org;\n'
  || E'      elsif r.target::uuid not in (select core.account_orgs(r.account_id, ''finance'')) then\n'
  || E'        return jsonb_build_object(''error'', ''Those books are no longer part of this institution.'');\n'
  || E'      else\n'
  || E'        insert into core.link_fin_route (account_id, source_ref, org_id, set_by) values (r.account_id, ''org:'' || r.source_org, r.target::uuid, auth.uid())\n'
  || E'        on conflict (account_id, source_ref) do update set org_id = excluded.org_id, set_by = excluded.set_by, set_at = now();\n'
  || E'      end if;\n'
  || E'    elsif r.school_id is not null then');

-- and naming it on the Campus links screen
select pg_temp._patch('public.campus_links(text, uuid)',
  E'(select g.name || '': '' || o.name from fin.entity_group g join core.organisation o on o.id = q.member_org where g.id = q.group_id))',
  E'(select g.name || '': '' || o.name from fin.entity_group g join core.organisation o on o.id = q.member_org where g.id = q.group_id),\n'
  || E'                            (select ''Postings from '' || o.name from core.organisation o where o.id = q.source_org))');

notify pgrst, 'reload schema';
commit;

-- 0576 People links, part 7 (LINK-B): "Sync now" for the people links, and the nightly tidy/resync.
--   public.link_people_sync(product, key, org)  the Sync now button on Settings > Linked products (same people who may
--                                               switch links: institution admin / ERP coordinator / head). Audited.
--   core.link_people_nightly()                  pg_cron 'link-people-nightly' (after the demo rebuilds): staff links
--                                               re-found by code / dropped when gone, new code or sign-in matches,
--                                               departments, eligible students, holidays. Time-boxed, idempotent.

begin;

create or replace function core.link_people_run(p_account uuid, p_key text, p_actor_email text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not core.link_on(p_account, p_key) then return jsonb_build_object('skipped', 'link off'); end if;
  return case p_key
    when 'campustwin_hr_staff' then core.link_staff_tidy(p_account) || core.link_staff_automatch(p_account, p_actor_email)
                                    || jsonb_build_object('departments', core.link_departments_send(p_account))
    when 'campustwin_placement_students' then jsonb_build_object('batches', core.link_placement_send(p_account))
    when 'campustwin_alumni_graduates' then jsonb_build_object('batches', core.link_graduates_send(p_account))
    when 'campustwin_hr_holidays' then jsonb_build_object('holidays', core.link_holidays_send(p_account))
    when 'desk_hr_holidays' then jsonb_build_object('holidays', core.link_holidays_send(p_account))
    else jsonb_build_object('skipped', 'not a people link') end;
end $$;

create or replace function public.link_people_sync(p_product text, p_key text, p_org uuid default null) returns text
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := core.link_org_for(p_product, p_org); v_acc uuid; v_res jsonb; v_email text;
begin
  if not core.link_can_manage(p_product, v_org) then return 'Only the institution admin, ERP coordinator or head can do this.'; end if;
  if p_key not in ('campustwin_hr_staff', 'campustwin_placement_students', 'campustwin_alumni_graduates', 'campustwin_hr_holidays', 'desk_hr_holidays')
     or not exists (select 1 from core.link_def d where d.key = p_key and p_product in (d.product_a, d.product_b)) then
    return 'That link cannot be synced here.';
  end if;
  v_acc := core.account_of_org(v_org);
  if not core.link_on(v_acc, p_key) then return 'Switch the link on first.'; end if;
  select u.email into v_email from auth.users u where u.id = auth.uid();
  v_res := core.link_people_run(v_acc, p_key, v_email);
  insert into core.audit_event (org_id, product_code, actor_user_id, actor_email, action, entity, entity_id, data)
  values (v_org, p_product, auth.uid(), v_email, 'link.synced', 'link', p_key, v_res);
  return null;
end $$;

create or replace function core.link_people_nightly() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_start timestamptz := clock_timestamp(); r record; n int := 0; v_err int := 0;
begin
  for r in select distinct s.account_id, s.link_key from core.link_setting s
            where s.enabled and s.link_key in ('campustwin_hr_staff', 'campustwin_placement_students', 'campustwin_hr_holidays', 'desk_hr_holidays')
            order by s.link_key, s.account_id loop
    exit when clock_timestamp() - v_start > interval '5 seconds';
    begin
      perform core.link_people_run(r.account_id, r.link_key, 'nightly');
      n := n + 1;
    exception when others then
      v_err := v_err + 1;
      raise warning 'link-people-nightly % %: %', r.account_id, r.link_key, sqlerrm;
    end;
  end loop;
  return jsonb_build_object('ran', n, 'failed', v_err, 'ms', round(extract(epoch from clock_timestamp() - v_start) * 1000));
end $$;

revoke all on function core.link_people_run(uuid, text, text), core.link_people_nightly() from public, anon, authenticated, service_role;
revoke all on function public.link_people_sync(text, text, uuid) from public, anon;
grant execute on function public.link_people_sync(text, text, uuid) to authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'link-people-nightly';
    perform cron.schedule('link-people-nightly', '30 19 * * *', 'select core.link_people_nightly()');
  end if;
end $$;

commit;
notify pgrst, 'reload schema';

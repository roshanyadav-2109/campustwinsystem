-- 0585 Money links into Finance, part 6 (LINK-C): the combo demo survives the nightly Finance demo rebuild.
-- The Finance demo trust is deleted and made again every night (a new organisation id), and with it every core row that
-- carried its org_id (routes, link vouchers, parties, fee lines, asset links). fin.demo_rebuild runs every fin.demo_extend_*
-- function afterwards; this one, when the trust's institution account has money links switched on (the Westbridge combo demo,
-- scripts/demo-link-money.mjs), sends every campus and HR organisation of the account to the new trust books again and
-- re-delivers the money-link events of the last 30 days, so the demo books show the linked postings again within minutes.
-- No effect on any real institution: it only acts on the demo trust passed in by fin.demo_rebuild.
-- Idempotent. Needs 0580-0584.
begin;

create or replace function fin.demo_extend_zlink(p_org uuid, p_users jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_acc uuid := core.account_of_org(p_org); v_keys text[] := fin._link_money_keys(); n int;
begin
  if v_acc is null or not exists (select 1 from fin.demo_site d where d.org_id = p_org) then return; end if;
  if not exists (select 1 from core.link_setting s where s.account_id = v_acc and s.enabled and s.link_key = any(v_keys)) then return; end if;
  insert into core.link_fin_route (account_id, source_ref, org_id)
  select v_acc, x.ref, p_org from (select 'school:' || s as ref from core.account_schools(v_acc) s
                                    union all select 'org:' || h from core.account_orgs(v_acc, 'hr') h) x
  on conflict (account_id, source_ref) do update set org_id = excluded.org_id, set_at = now()
    where core.link_fin_route.org_id not in (select core.account_orgs(v_acc, 'finance'));
  -- re-deliver the last 30 days of money-link events (their postings went with the old books)
  delete from core.link_delivery d using core.link_event e, core.link_handler h
   where d.event_id = e.id and d.handler_id = h.id and e.account_id = v_acc and h.target_product = 'finance' and h.link_key = any(v_keys)
     and e.created_at > now() - interval '30 days';
  update core.link_event e set status = 'pending', attempts = 0, next_try = now(), last_error = null, done_at = null
   where e.account_id = v_acc and e.created_at > now() - interval '30 days' and e.status in ('done', 'dead', 'skipped')
     and exists (select 1 from core.link_handler h where h.event_kind = e.kind and h.target_product = 'finance' and h.link_key = any(v_keys));
  get diagnostics n = row_count;
  perform fin._log(p_org, 'change', 'changed', 'demo', 'zlink', 'Linked postings replayed', null, null, null, jsonb_build_object('events', n));
end $$;
revoke all on function fin.demo_extend_zlink(uuid, jsonb) from public, anon, authenticated, service_role;

commit;
notify pgrst, 'reload schema';

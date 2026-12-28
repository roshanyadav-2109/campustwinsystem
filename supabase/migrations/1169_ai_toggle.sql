-- 1169: the main admissions account switches each AI feature on and off itself (owner, 28 Dec 2026). On needs money in the wallet. With an empty wallet
-- the choice waits beside the recharge request and switches on by itself when the money is added. No subscription: only what is used is taken.
create or replace function adm.ai_toggle(p_org uuid, p_feature text, p_on boolean) returns void language plpgsql security definer set search_path to '' as $$
declare v uuid := core.account_of_org(p_org); v_name text := adm._actor_name();
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head can do this'; end if;
  if p_feature is null or p_on is null or p_feature not in ('ai_calling', 'call_summary', 'call_first', 'ready_reply') then raise exception 'Unknown feature'; end if;
  if p_on and coalesce((select balance_paise from core.ai_account where account_id = v), 0) <= 0 then raise exception 'Recharge the wallet first'; end if;
  if not p_on then update core.ai_ask set status = 'closed', done_at = now() where account_id = v and feature = p_feature and status = 'open'; end if;
  if p_on is distinct from coalesce((select is_on from core.ai_feature where account_id = v and feature = p_feature), false) then
    perform core.ai_set_feature(p_org, p_feature, p_on, v_name);
    perform adm._log(p_org, 'billing', case when p_on then 'switched_on' else 'switched_off' end, 'ai', p_feature, p_feature, null, null, null, null);
  end if;
end $$;
revoke all on function adm.ai_toggle(uuid, text, boolean) from public, anon;
grant execute on function adm.ai_toggle(uuid, text, boolean) to authenticated, service_role;

create or replace function core.ai_ask_done() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if tg_table_name = 'ai_feature' then
    if new.is_on then update core.ai_ask set status = 'done', done_at = now() where account_id = new.account_id and feature = new.feature and status = 'open'; end if;
  elsif new.kind = 'recharge' then
    update core.ai_ask set status = 'done', done_at = now() where account_id = new.account_id and kind = 'recharge' and status = 'open';
    -- features that were waiting for this money
    insert into core.ai_feature (account_id, feature, is_on, changed_by)
      select account_id, feature, true, by_name from core.ai_ask where account_id = new.account_id and kind = 'switch_on' and status = 'open'
      on conflict (account_id, feature) do update set is_on = true, changed_at = now(), changed_by = excluded.changed_by;
  end if;
  return null;
end $$;
notify pgrst, 'reload schema';

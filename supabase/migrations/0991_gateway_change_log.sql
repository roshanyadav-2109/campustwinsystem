-- =============================================================================
-- 0991: payment gateway keys for the IT coordinator in CampusTwin too, and a gateway change log for the Finance head
--       (owner decision, 12 Dec 2026).
-- 1. CampusTwin: the IT coordinator may add a gateway and save or change its keys, through the same functions the finance person
--    uses (set_payment_gateway_secret / _config / _keys, plus the new add_payment_gateway). Switching online payment on or off,
--    the gateway application and the payee / bank profile stay with the finance person (0272). Replaces the read-only rule of 0979.
-- 2. fin.gateway_change: one log for both products. Every gateway action by the IT coordinator (add, save keys, change settings,
--    make a webhook secret, test connection, remove, ask for approval) is written by the same database functions that do the
--    action: Finance (fin.fee_gw_*) and CampusTwin (public.set_payment_gateway_*, add_payment_gateway, note_gateway_test).
--    It holds who, when, which gateway and a one-line summary; never a key value. Only the Finance head and the account owner
--    read it (fin.gateway_changes, and row security). It is append-only.
--    The existing audit (fin.audit_event, fin.fee_pay_event, fees.payment_event) is kept as it was: it carries every person's
--    row changes but not CampusTwin, test connections or the coordinator's role; this log is the coordinator's trail.
-- 3. Notice: a change to a LIVE gateway (added live, keys, settings, webhook secret, removed) is an alert. Finance: fin.gateway_alerts
--    lists the unseen ones for the Finance head (banner on Home and the Gateway changes page; fin.gateway_alerts_seen clears them).
--    CampusTwin: the finance head (or, with none, the office) of that institution gets an inbox notice.
-- 4. public.it_gateways() also returns the public settings (config), so the IT page can show the same key forms.
-- Self-test: scripts/test-0991.sql (and scripts/test-0979.sql, changed to the new rule). Idempotent.
-- =============================================================================
begin;

-- ------------------------------------------------------------ 1. the log
create table if not exists fin.gateway_change (
  id          bigint generated always as identity primary key,
  org_id      uuid references core.organisation (id) on delete cascade,
  school_id   bigint references public.school (id) on delete cascade,
  at          timestamptz not null default now(),
  actor_id    uuid,
  actor_name  text,
  source      text not null check (source in ('finance', 'campustwin')),
  gateway_ref text,
  provider    text,
  mode        text,
  label       text,
  action      text not null check (action in ('added', 'keys_saved', 'settings_saved', 'webhook_secret', 'test_passed', 'test_failed', 'removed', 'approval_requested')),
  summary     text not null,
  alert       boolean not null default false,
  check (org_id is not null or school_id is not null)
);
create index if not exists gateway_change_org_idx on fin.gateway_change (org_id, id desc);
create index if not exists gateway_change_school_idx on fin.gateway_change (school_id, id desc);

create table if not exists fin.gateway_alert_seen (
  org_id  uuid not null references core.organisation (id) on delete cascade,
  user_id uuid not null,
  last_id bigint not null default 0,
  primary key (org_id, user_id)
);

alter table fin.gateway_change enable row level security;
alter table fin.gateway_alert_seen enable row level security;
revoke all on fin.gateway_change, fin.gateway_alert_seen from public, anon, authenticated;
grant select on fin.gateway_change to authenticated;
grant select, insert, update, delete on fin.gateway_change, fin.gateway_alert_seen to service_role;

drop policy if exists device_block on fin.gateway_change;
create policy device_block on fin.gateway_change as restrictive for all using ((select app.not_device())) with check ((select app.not_device()));
drop policy if exists gateway_change_read on fin.gateway_change;
create policy gateway_change_read on fin.gateway_change for select
  using (org_id = any ((select fin._orgs('has_role:finance_head'))::uuid[]));
-- no write policy: rows are written only by the security-definer functions below

create or replace function fin._gateway_change_append_only() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;   -- an organisation or school being deleted
  raise exception 'The gateway change log cannot be edited';
end $$;
drop trigger if exists append_only on fin.gateway_change;
create trigger append_only before update or delete on fin.gateway_change for each row execute function fin._gateway_change_append_only();

-- ------------------------------------------------------------ 2. writing a row (internal; no key value ever comes in)
create or replace function fin._gw_log(p_org uuid, p_school bigint, p_source text, p_gw text, p_provider text, p_mode text, p_label text, p_action text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_name text; v_what text; v_txt text; v_alert boolean; v_id bigint;
begin
  if p_org is null and p_school is null then return null; end if;
  v_what := coalesce(nullif(btrim(p_label), ''), initcap(coalesce(p_provider, 'payment gateway'))) || ' (' || case when p_mode = 'live' then 'live' else 'test' end || ')';
  v_txt := case p_action
    when 'added' then 'Added the gateway ' when 'keys_saved' then 'Saved new keys for ' when 'settings_saved' then 'Changed the public settings of '
    when 'webhook_secret' then 'Made a webhook secret for ' when 'test_passed' then 'Connection test passed for ' when 'test_failed' then 'Connection test failed for '
    when 'removed' then 'Removed the gateway ' when 'approval_requested' then 'Asked for approval to change the keys of ' else p_action || ' ' end || v_what;
  v_alert := p_mode = 'live' and p_action in ('added', 'keys_saved', 'settings_saved', 'webhook_secret', 'removed');
  select coalesce((select s.full_name from public.profile pr join public.staff s on s.id = pr.staff_id
                    where pr.id = auth.uid() and p_school is not null and s.school_id = p_school),
                  nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email, 'IT coordinator') into v_name from (select 1) x left join auth.users u on u.id = auth.uid();
  insert into fin.gateway_change (org_id, school_id, actor_id, actor_name, source, gateway_ref, provider, mode, label, action, summary, alert)
  values (p_org, p_school, auth.uid(), left(v_name, 120), p_source, p_gw, p_provider, p_mode, left(nullif(btrim(p_label), ''), 60), p_action, left(v_txt, 240), coalesce(v_alert, false))
  returning id into v_id;
  return v_id;
end $$;
revoke all on function fin._gw_log(uuid, bigint, text, text, text, text, text, text) from public, anon, authenticated;

-- Finance: logs only when the person acting is the IT coordinator (not also the owner or a Finance Head)
create or replace function fin._gw_log_it(p_org uuid, p_gw bigint, p_action text, p_provider text default null, p_mode text default null, p_label text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare gs fin.gateway_setting;
begin
  if not (coalesce(fin.it_here(p_org), false) and not coalesce(fin._bank_secret_admin(p_org), false)) then return; end if;
  select * into gs from fin.gateway_setting where id = p_gw and org_id = p_org;
  perform fin._gw_log(p_org, null, 'finance', p_gw::text, coalesce(gs.provider, p_provider), coalesce(gs.mode, p_mode), coalesce(gs.label, p_label), p_action);
end $$;
revoke all on function fin._gw_log_it(uuid, bigint, text, text, text, text) from public, anon, authenticated;

-- ------------------------------------------------------------ 3. Finance: gateway functions write the log
create or replace function pg_temp.gw_patch(p_fn regprocedure, p_from text, p_to text, p_done text) returns void
language plpgsql as $f$
declare v text := pg_get_functiondef(p_fn); n int;
begin
  if position(p_done in v) > 0 then return; end if;
  n := (length(v) - length(replace(v, p_from, ''))) / length(p_from);
  if n <> 1 then raise exception 'patch anchor for % found % times', p_fn, n; end if;
  execute replace(v, p_from, p_to);
end $f$;

select pg_temp.gw_patch('fin.fee_gw_add(uuid,text,text,text)',
  'jsonb_build_object(''gateway'', v, ''provider'', p_provider, ''mode'', v_mode, ''by'', auth.uid()));',
  'jsonb_build_object(''gateway'', v, ''provider'', p_provider, ''mode'', v_mode, ''by'', auth.uid()));' || chr(10)
  || '  perform fin._gw_log_it(p_org, v, ''added'', p_provider, v_mode, p_label);', 'fin._gw_log_it(');
select pg_temp.gw_patch('fin.fee_gw_save_keys(uuid,bigint,jsonb,jsonb,bigint,text)',
  'if v_appr is not null then return ''pending:'' || v_appr; end if;',
  'if v_appr is not null then perform fin._gw_log_it(p_org, g.id, ''approval_requested''); return ''pending:'' || v_appr; end if;', 'fin._gw_log_it(p_org, g.id, ''approval_requested'')');
select pg_temp.gw_patch('fin.fee_gw_save_keys(uuid,bigint,jsonb,jsonb,bigint,text)',
  'values (p_org, ''keys_changed'', jsonb_build_object(''gateway'', g.id, ''by'', auth.uid()));',
  'values (p_org, ''keys_changed'', jsonb_build_object(''gateway'', g.id, ''by'', auth.uid()));' || chr(10)
  || '  perform fin._gw_log_it(p_org, g.id, ''keys_saved'');', 'fin._gw_log_it(p_org, g.id, ''keys_saved'')');
select pg_temp.gw_patch('fin.fee_gw_webhook_secret(uuid,bigint,boolean)',
  'values (p_org, ''webhook_secret_made'', jsonb_build_object(''gateway'', g.id, ''by'', auth.uid()));',
  'values (p_org, ''webhook_secret_made'', jsonb_build_object(''gateway'', g.id, ''by'', auth.uid()));' || chr(10)
  || '  perform fin._gw_log_it(p_org, g.id, ''webhook_secret'');', 'fin._gw_log_it(p_org, g.id, ''webhook_secret'')');
select pg_temp.gw_patch('fin.fee_gw_test_result(uuid,bigint,boolean)',
  'if not found then raise exception ''Unknown gateway''; end if;',
  'if not found then raise exception ''Unknown gateway''; end if;' || chr(10)
  || '  perform fin._gw_log_it(p_org, p_id, case when coalesce(p_ok, false) then ''test_passed'' else ''test_failed'' end);', 'fin._gw_log_it(');
select pg_temp.gw_patch('fin.fee_gw_remove(uuid,bigint)',
  'values (p_org, ''gateway_removed'', jsonb_build_object(''gateway'', p_id, ''provider'', g.provider, ''by'', auth.uid()));',
  'values (p_org, ''gateway_removed'', jsonb_build_object(''gateway'', p_id, ''provider'', g.provider, ''by'', auth.uid()));' || chr(10)
  || '  perform fin._gw_log_it(p_org, p_id, ''removed'', g.provider, g.mode, g.label);', 'fin._gw_log_it(');

-- ------------------------------------------------------------ 4. Finance: reading the log, the notice
create or replace function fin.gateway_changes(p_org uuid, p_limit integer default 200) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not coalesce(fin.has_role(p_org, 'finance_head'), false) then
    return jsonb_build_object('error', 'Only the account owner or a Finance Head can see this.');
  end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((
    select jsonb_agg(to_jsonb(x) order by x.id desc) from (
      select c.id, c.at, c.actor_name, c.source, c.provider, c.mode, c.label, c.action, c.summary, c.alert,
             (select s.name from public.school s where s.id = c.school_id) as campus
        from fin.gateway_change c where c.org_id = p_org order by c.id desc limit least(greatest(coalesce(p_limit, 200), 1), 500)) x), '[]'::jsonb));
end $$;
revoke all on function fin.gateway_changes(uuid, integer) from public, anon;
grant execute on function fin.gateway_changes(uuid, integer) to authenticated, service_role;

create or replace function fin.gateway_alerts(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_last bigint;
begin
  if auth.uid() is null or not coalesce(fin.has_role(p_org, 'finance_head'), false) then return jsonb_build_object('count', 0, 'items', '[]'::jsonb); end if;
  select s.last_id into v_last from fin.gateway_alert_seen s where s.org_id = p_org and s.user_id = auth.uid();
  return jsonb_build_object('count', (select count(*) from fin.gateway_change c where c.org_id = p_org and c.alert and c.id > coalesce(v_last, 0) and c.at > now() - interval '30 days'),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'at', x.at, 'who', x.actor_name, 'summary', x.summary) order by x.id desc) from (
      select c.id, c.at, c.actor_name, c.summary from fin.gateway_change c
       where c.org_id = p_org and c.alert and c.id > coalesce(v_last, 0) and c.at > now() - interval '30 days' order by c.id desc limit 3) x), '[]'::jsonb));
end $$;
revoke all on function fin.gateway_alerts(uuid) from public, anon;
grant execute on function fin.gateway_alerts(uuid) to authenticated, service_role;

create or replace function fin.gateway_alerts_seen(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not coalesce(fin.has_role(p_org, 'finance_head'), false) then return; end if;
  insert into fin.gateway_alert_seen (org_id, user_id, last_id)
  values (p_org, auth.uid(), coalesce((select max(c.id) from fin.gateway_change c where c.org_id = p_org), 0))
  on conflict (org_id, user_id) do update set last_id = excluded.last_id;
end $$;
revoke all on function fin.gateway_alerts_seen(uuid) from public, anon;
grant execute on function fin.gateway_alerts_seen(uuid) to authenticated, service_role;

-- ------------------------------------------------------------ 5. CampusTwin: who may save keys, the log, the notice
create or replace function app.gw_keys_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.owns_payments(), false) or coalesce(app.is_it_coordinator(), false)
$$;
revoke all on function app.gw_keys_ok() from public, anon;
grant execute on function app.gw_keys_ok() to authenticated, service_role;

create or replace function fin._gw_log_ct(p_gateway bigint, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); gw fees.payment_gateway; v_org uuid; v_id bigint; v_alert boolean; v_sum text; v_who text; v_to bigint[]; v_one bigint;
begin
  if not (coalesce(app.is_it_coordinator(), false) and not coalesce(app.owns_payments(), false)) then return; end if;   -- only the coordinator's own actions
  select * into gw from fees.payment_gateway where id = p_gateway and school_id = v_school;
  if gw.id is null then return; end if;
  v_org := core.link_fin_org(core.account_of_school(v_school), 'school:' || v_school);
  v_id := fin._gw_log(v_org, v_school, 'campustwin', gw.id::text, gw.provider, gw.mode, gw.label, p_action);
  select c.alert, c.summary, c.actor_name into v_alert, v_sum, v_who from fin.gateway_change c where c.id = v_id;
  if not coalesce(v_alert, false) then return; end if;
  -- the finance head of this institution; with none, the office
  v_to := array(select distinct s.id from public.positions_here() p join public.position_title t on t.id = p.title_id join public.staff s on s.id = p.staff_id
                 where t.access_type = 'finance_head' and s.school_id = v_school and s.left_on is null);
  if cardinality(v_to) = 0 then
    v_to := array(select s.id from public.staff s where s.school_id = v_school and s.role = 'office' and s.left_on is null);
  end if;
  foreach v_one in array v_to loop
    begin
      perform public.notify(v_school, 'gateway_change', 'gwchg:' || v_id || ':' || v_one, null, v_one, null, '{}'::jsonb,
        'Payment gateway changed by the IT coordinator', v_sum || ', by ' || coalesce(v_who, 'the IT coordinator') || '. Check Online payment settings if this was not expected.',
        '/dashboard/settings/payments');
    exception when others then null;   -- a notice that cannot be sent never blocks the change
    end;
  end loop;
end $$;
revoke all on function fin._gw_log_ct(bigint, text) from public, anon, authenticated;

select pg_temp.gw_patch('public.set_payment_gateway_secret(bigint,text)',
  'if not app.owns_payments() then raise exception ''%'', app.payments_refusal(); end if;',
  'if not app.gw_keys_ok() then raise exception ''%'', app.payments_refusal(); end if;', 'app.gw_keys_ok()');
select pg_temp.gw_patch('public.set_payment_gateway_secret(bigint,text)',
  'values (v_school, ''keys_changed'', jsonb_build_object(''gateway'', p_gateway, ''by'', app.my_staff_id()));',
  'values (v_school, ''keys_changed'', jsonb_build_object(''gateway'', p_gateway, ''by'', app.my_staff_id()));' || chr(10)
  || '  perform fin._gw_log_ct(p_gateway, ''keys_saved'');', 'fin._gw_log_ct(');
select pg_temp.gw_patch('public.set_payment_gateway_config(bigint,jsonb)',
  'if not app.owns_payments() then raise exception ''%'', app.payments_refusal(); end if;',
  'if not app.gw_keys_ok() then raise exception ''%'', app.payments_refusal(); end if;', 'app.gw_keys_ok()');
select pg_temp.gw_patch('public.set_payment_gateway_config(bigint,jsonb)',
  'if not found then raise exception ''Unknown gateway''; end if;',
  'if not found then raise exception ''Unknown gateway''; end if;' || chr(10)
  || '  if coalesce(current_setting(''app.gw_in_keys'', true), '''') <> ''on'' then perform fin._gw_log_ct(p_gateway, ''settings_saved''); end if;', 'fin._gw_log_ct(');
-- saving keys and public ids together is one log row (the secret call logs it)
select pg_temp.gw_patch('public.set_payment_gateway_keys(bigint,text,jsonb)',
  'perform public.set_payment_gateway_secret(p_gateway, p_secret);',
  'perform set_config(''app.gw_in_keys'', ''on'', true);' || chr(10) || '  perform public.set_payment_gateway_secret(p_gateway, p_secret);', 'app.gw_in_keys');
select pg_temp.gw_patch('public.set_payment_gateway_keys(bigint,text,jsonb)',
  'perform public.set_payment_gateway_config(p_gateway, p_config);',
  'perform public.set_payment_gateway_config(p_gateway, p_config);' || chr(10) || '  perform set_config(''app.gw_in_keys'', ''off'', true);', '''off''');

-- adding a gateway (the app used a direct insert, which only the finance person could do)
create or replace function public.add_payment_gateway(p_provider text, p_mode text, p_label text default null, p_merchant text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v bigint; v_mode text := case when p_provider = 'test' or p_mode = 'test' then 'test' else 'live' end; v_cfg jsonb;
begin
  if not app.gw_keys_ok() then raise exception '%', app.payments_refusal(); end if;
  v_cfg := case when nullif(btrim(coalesce(p_merchant, '')), '') is not null then jsonb_build_object('merchant_id', left(btrim(p_merchant), 80)) else '{}'::jsonb end;
  insert into fees.payment_gateway (school_id, provider, mode, label, config)
  values (v_school, p_provider, v_mode, nullif(left(btrim(coalesce(p_label, '')), 60), ''), v_cfg) returning id into v;
  perform fin._gw_log_ct(v, 'added');
  return v;
end $$;
revoke all on function public.add_payment_gateway(text, text, text, text) from public, anon;
grant execute on function public.add_payment_gateway(text, text, text, text) to authenticated;

-- a connection test result (the app reads the keys with the service role, then tells the database the result)
create or replace function public.note_gateway_test(p_gateway bigint, p_ok boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.gw_keys_ok() then raise exception '%', app.payments_refusal(); end if;
  perform fin._gw_log_ct(p_gateway, case when coalesce(p_ok, false) then 'test_passed' else 'test_failed' end);
end $$;
revoke all on function public.note_gateway_test(bigint, boolean) from public, anon;
grant execute on function public.note_gateway_test(bigint, boolean) to authenticated;

-- the IT page's list now also carries the public settings (never keys: those are in the vault)
create or replace function public.it_gateways() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (coalesce(app.is_it_coordinator(), false) or coalesce(app.owns_payments(), false)) then
    return jsonb_build_object('error', 'Only the IT coordinator or the finance person can see this.');
  end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((
    select jsonb_agg(jsonb_build_object('id', g.id, 'provider', g.provider, 'label', g.label, 'mode', g.mode, 'active', g.active,
             'keys_saved', g.secret_id is not null, 'key_id', g.config ->> 'key_id', 'config', g.config, 'updated_at', g.updated_at) order by g.active desc, g.id)
      from fees.payment_gateway g where g.school_id = public.current_school_id()), '[]'::jsonb));
end $$;
revoke all on function public.it_gateways() from public, anon;
grant execute on function public.it_gateways() to authenticated, service_role;

notify pgrst, 'reload schema';
commit;

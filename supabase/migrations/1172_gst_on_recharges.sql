-- 1172: GST on wallet recharges (owner, 29 Dec 2026). Our console decides for each kind of charge whether GST is added and at what rate. Off: no GST line is
-- shown or charged anywhere. The wallet gets the full recharge; GST comes on top. A request keeps the GST it was made with, and our console can change it for
-- one recharge. Plans and quotes keep their GST on the rate card (sales, 1000).
create table core.gst_setting (
  kind text primary key check (kind in ('wallet')),
  is_on boolean not null default true,
  pct numeric(5, 2) not null default 18 check (pct > 0 and pct <= 50),
  updated_at timestamptz not null default now(), updated_by text);
insert into core.gst_setting (kind) values ('wallet');
alter table core.gst_setting enable row level security;
revoke all on core.gst_setting from public, anon, authenticated; grant all on core.gst_setting to service_role;

alter table core.ai_ask add column gst_pct numeric(5, 2) not null default 0 check (gst_pct between 0 and 50), add column gst_paise bigint not null default 0 check (gst_paise >= 0);
alter table core.ai_use add column gst_pct numeric(5, 2) not null default 0 check (gst_pct between 0 and 50), add column gst_paise bigint not null default 0 check (gst_paise >= 0);

-- 0 when GST is not added
create or replace function core.gst_pct(p_kind text) returns numeric language sql stable security definer set search_path to '' as $$
  select coalesce((select pct from core.gst_setting where kind = p_kind and is_on), 0) $$;

create or replace function core.gst_set(p_kind text, p_on boolean, p_pct numeric, p_by text) returns void language plpgsql security definer set search_path to '' as $$
begin
  if p_on is null or p_pct is null or p_pct <= 0 or p_pct > 50 then raise exception 'Enter a GST rate above 0 and up to 50'; end if;
  update core.gst_setting set is_on = p_on, pct = p_pct, updated_at = now(), updated_by = p_by where kind = p_kind;
  if not found then raise exception 'Unknown charge'; end if;
end $$;

-- p_paise goes to the wallet. p_gst_pct: null follows the setting, 0 is without GST.
drop function core.ai_recharge(uuid, bigint, text, text, text);
create function core.ai_recharge(p_org uuid, p_paise bigint, p_ref text, p_by text, p_note text default null, p_gst_pct numeric default null) returns bigint language plpgsql security definer set search_path to '' as $$
declare v uuid := core.account_of_org(p_org); b bigint; v_pct numeric := coalesce(p_gst_pct, core.gst_pct('wallet'));
begin
  if v is null then raise exception 'Unknown institution'; end if;
  if p_paise is null or p_paise <= 0 or p_paise > 100000000 then raise exception 'Enter an amount up to ten lakh rupees'; end if;
  if v_pct < 0 or v_pct > 50 then raise exception 'Enter a GST rate from 0 to 50'; end if;
  if nullif(btrim(p_ref), '') is null then raise exception 'Enter the payment reference'; end if;
  insert into core.ai_account (account_id) values (v) on conflict do nothing;
  select balance_paise into b from core.ai_account where account_id = v for update;
  if exists (select 1 from core.ai_use where account_id = v and kind = 'recharge' and ref = btrim(p_ref)) then raise exception 'This payment is already added'; end if;
  update core.ai_account set balance_paise = balance_paise + p_paise, updated_at = now() where account_id = v returning balance_paise into b;
  insert into core.ai_use (account_id, org_id, kind, paise, balance_after, ref, note, by_name, gst_pct, gst_paise) values (v, p_org, 'recharge', p_paise, b, btrim(p_ref), p_note, p_by, v_pct, round(p_paise * v_pct / 100));
  return b;
end $$;
revoke all on function core.gst_pct(text), core.gst_set(text, boolean, numeric, text), core.ai_recharge(uuid, bigint, text, text, text, numeric) from public, anon, authenticated;
grant execute on function core.gst_pct(text), core.gst_set(text, boolean, numeric, text), core.ai_recharge(uuid, bigint, text, text, text, numeric) to service_role;

-- as 1167 and 1170, with the GST beside the money
create or replace function adm.ai_state(p_org uuid) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare v uuid := core.account_of_org(p_org); a core.ai_account; f jsonb; v_rate int; v_daily int;
begin
  if not adm.has_role(p_org, 'viewer') then return null; end if;
  select coalesce(jsonb_agg(feature order by feature), '[]'::jsonb) into f from core.ai_feature where account_id = v and is_on and feature in ('ai_calling', 'call_summary', 'call_first', 'ready_reply');
  if not adm.has_role(p_org, 'head') then return jsonb_build_object('features', f); end if;
  select * into a from core.ai_account where account_id = v;
  v_rate := coalesce(a.paise_per_1000_tokens, 50); v_daily := coalesce(a.daily_free_tokens, 20000);
  return jsonb_build_object('features', f, 'balance_paise', coalesce(a.balance_paise, 0), 'free_daily', v_daily, 'free_left', greatest(0, v_daily - core._ai_free_used(v)),
    'paise_per_1000_tokens', v_rate, 'tokens_left', coalesce(a.balance_paise, 0) * 1000 / v_rate,
    'asked', (select coalesce(jsonb_agg(feature), '[]'::jsonb) from core.ai_ask where account_id = v and status = 'open' and kind = 'switch_on'),
    'gst_pct', core.gst_pct('wallet'), 'asked_paise', (select paise from core.ai_ask where account_id = v and status = 'open' and kind = 'recharge'),
    'asked_gst_paise', (select gst_paise from core.ai_ask where account_id = v and status = 'open' and kind = 'recharge'));
end $$;

create or replace function adm.ai_ask(p_org uuid, p_feature text, p_rupees integer) returns void language plpgsql security definer set search_path to '' as $$
declare v uuid := core.account_of_org(p_org); v_name text := adm._actor_name(); v_pct numeric := core.gst_pct('wallet'); v_gst bigint := round(p_rupees * v_pct);
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head can do this'; end if;
  if p_feature is not null then
    if p_feature not in ('ai_calling', 'call_summary', 'call_first', 'ready_reply') then raise exception 'Unknown feature'; end if;
    if exists (select 1 from core.ai_feature where account_id = v and feature = p_feature and is_on) then raise exception 'This is already switched on'; end if;
    insert into core.ai_ask (account_id, org_id, kind, feature, by_id, by_name) values (v, p_org, 'switch_on', p_feature, auth.uid(), v_name) on conflict do nothing;
  else
    if p_rupees is null or p_rupees not between 100 and 1000000 then raise exception 'Enter an amount from 100 to 10 lakh rupees'; end if;
    -- a second request changes the first one, so there is never more than one waiting
    insert into core.ai_ask (account_id, org_id, kind, paise, gst_pct, gst_paise, by_id, by_name) values (v, p_org, 'recharge', p_rupees * 100::bigint, v_pct, v_gst, auth.uid(), v_name)
    on conflict (account_id) where status = 'open' and kind = 'recharge' do update set paise = excluded.paise, gst_pct = excluded.gst_pct, gst_paise = excluded.gst_paise, by_id = excluded.by_id, by_name = excluded.by_name, at = now();
  end if;
  perform adm._log(p_org, 'billing', 'asked', 'ai', coalesce(p_feature, 'recharge'), coalesce(p_feature, 'Recharge'), null, null, null, case when p_rupees is not null then jsonb_build_object('rupees', p_rupees) end);
end $$;

create or replace function adm.ai_statement(p_org uuid) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare v uuid := core.account_of_org(p_org); v_today timestamp := date_trunc('day', now() at time zone 'Asia/Kolkata');
begin
  if not adm.has_role(p_org, 'head') then return null; end if;
  return jsonb_build_object(
    -- one row per feature and Indian day group; a use that was given back is not counted
    'periods', (select jsonb_agg(jsonb_build_object('key', p.key, 'features', coalesce(f.x, '[]'::jsonb)) order by p.n)
      from (values (1, 'today', v_today, null::timestamp), (2, 'yesterday', v_today - interval '1 day', v_today), (3, 'month', date_trunc('month', v_today), null),
                   (4, 'last_month', date_trunc('month', v_today) - interval '1 month', date_trunc('month', v_today)), (5, 'all', '-infinity'::timestamp, null)) p(n, key, a, b)
      left join lateral (select jsonb_agg(to_jsonb(m) order by m.tokens desc) x from (
        select u.feature, count(*) uses, sum(u.tokens) tokens, sum(u.free_tokens) free_tokens, sum(u.seconds) seconds, -sum(u.paise) paise
          from core.ai_use u where u.account_id = v and u.kind = 'use' and u.at >= p.a at time zone 'Asia/Kolkata' and (p.b is null or u.at < p.b at time zone 'Asia/Kolkata')
           and not exists (select 1 from core.ai_use r where r.account_id = v and r.kind = 'refund' and r.ref = u.ref) group by u.feature) m) f on true),
    'days', (select jsonb_agg(jsonb_build_object('day', to_char(d, 'FMDD Mon'), 'tokens', coalesce(t.n, 0)) order by d) from generate_series(v_today - interval '13 days', v_today, interval '1 day') d
        left join lateral (select sum(case when kind = 'refund' then -tokens else tokens end) n from core.ai_use where account_id = v and at >= d at time zone 'Asia/Kolkata' and at < (d + interval '1 day') at time zone 'Asia/Kolkata') t on true),
    'uses', coalesce((select jsonb_agg(to_jsonb(l) order by l.at desc, l.id desc) from (select id, at, kind, feature, tokens, free_tokens, seconds, paise, balance_after, by_name from core.ai_use where account_id = v and kind <> 'recharge' order by at desc, id desc limit 60) l), '[]'::jsonb),
    'recharges', coalesce((select jsonb_agg(to_jsonb(l) order by l.at desc, l.id desc) from (select id, at, paise, gst_pct, gst_paise, balance_after, ref, by_name from core.ai_use where account_id = v and kind = 'recharge' order by at desc, id desc limit 100) l), '[]'::jsonb),
    'waiting', (select jsonb_build_object('at', at, 'paise', paise, 'gst_paise', gst_paise, 'by_name', by_name) from core.ai_ask where account_id = v and kind = 'recharge' and status = 'open'));
end $$;
notify pgrst, 'reload schema';

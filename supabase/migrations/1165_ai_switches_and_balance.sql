-- AI features and their balance (owner, 28 Dec 2026). Every feature is off until our console switches it on for an institution. Uses run on
-- our keys; the institution recharges first and each use comes off its balance. Text features have a small free amount of tokens a day;
-- calling and call summaries come from the balance only. One balance per institution account, for every product.
create table core.ai_account (
  account_id uuid primary key references core.institution_account(id) on delete cascade,
  balance_paise bigint not null default 0 check (balance_paise >= 0),
  daily_free_tokens integer not null default 20000 check (daily_free_tokens between 0 and 1000000),
  daily_limit_paise integer check (daily_limit_paise > 0),
  paise_per_1000_tokens integer not null default 50 check (paise_per_1000_tokens between 1 and 100000),
  updated_at timestamptz not null default now());
create table core.ai_feature (
  account_id uuid not null references core.institution_account(id) on delete cascade,
  feature text not null check (feature in ('ai_calling', 'call_summary', 'call_first', 'ready_reply', 'lesson_plan', 'remarks', 'complaints', 'bills')),
  is_on boolean not null default false, changed_at timestamptz not null default now(), changed_by text,
  primary key (account_id, feature));
create table core.ai_use (
  id bigint generated always as identity primary key,
  account_id uuid not null references core.institution_account(id) on delete cascade,
  org_id uuid references core.organisation(id) on delete set null,
  kind text not null check (kind in ('use', 'recharge', 'refund')),
  feature text, tokens integer not null default 0 check (tokens >= 0), free_tokens integer not null default 0 check (free_tokens between 0 and tokens), seconds integer not null default 0 check (seconds >= 0),
  paise bigint not null default 0, balance_after bigint not null, ref text, note text, by_name text, at timestamptz not null default now(),
  unique (account_id, kind, ref));
create index ai_use_time on core.ai_use (account_id, at desc);
create index ai_use_org on core.ai_use (org_id);
alter table core.ai_account enable row level security; alter table core.ai_feature enable row level security; alter table core.ai_use enable row level security;
revoke all on core.ai_account, core.ai_feature, core.ai_use from public, anon, authenticated;
grant all on core.ai_account, core.ai_feature, core.ai_use to service_role;

create or replace function core._ai_free_used(p_account uuid) returns integer language sql stable security definer set search_path to '' as $$
  select coalesce(sum(case when kind = 'refund' then -free_tokens else free_tokens end), 0)::int from core.ai_use
   where account_id = p_account and at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata' $$;

-- What an institution may see: null when nothing is on, so no screen shows anything.
create or replace function core.ai_state(p_org uuid) returns jsonb language sql stable security definer set search_path to '' as $$
  select case when cardinality(f.on_) = 0 then null else jsonb_build_object('features', to_jsonb(f.on_), 'balance_paise', coalesce(a.balance_paise, 0), 'free_daily', coalesce(a.daily_free_tokens, 20000),
      'free_left', greatest(0, coalesce(a.daily_free_tokens, 20000) - core._ai_free_used(x.id)), 'paise_per_1000_tokens', coalesce(a.paise_per_1000_tokens, 50),
      'tokens_left', coalesce(a.balance_paise, 0) * 1000 / coalesce(a.paise_per_1000_tokens, 50)) end
    from (select core.account_of_org(p_org) id) x
    cross join lateral (select coalesce(array_agg(feature order by feature), '{}') on_ from core.ai_feature where account_id = x.id and is_on) f
    left join core.ai_account a on a.account_id = x.id $$;

create or replace function core.ai_set_feature(p_org uuid, p_feature text, p_on boolean, p_by text) returns void language plpgsql security definer set search_path to '' as $$
declare v uuid := core.account_of_org(p_org);
begin
  if v is null then raise exception 'Unknown institution'; end if;
  insert into core.ai_account (account_id) values (v) on conflict do nothing;
  insert into core.ai_feature (account_id, feature, is_on, changed_by) values (v, p_feature, p_on, p_by)
  on conflict (account_id, feature) do update set is_on = excluded.is_on, changed_at = now(), changed_by = excluded.changed_by;
end $$;

create or replace function core.ai_recharge(p_org uuid, p_paise bigint, p_ref text, p_by text, p_note text default null) returns bigint language plpgsql security definer set search_path to '' as $$
declare v uuid := core.account_of_org(p_org); b bigint;
begin
  if v is null then raise exception 'Unknown institution'; end if;
  if p_paise is null or p_paise <= 0 or p_paise > 100000000 then raise exception 'Enter an amount up to ten lakh rupees'; end if;
  if nullif(btrim(p_ref), '') is null then raise exception 'Enter the payment reference'; end if;
  insert into core.ai_account (account_id) values (v) on conflict do nothing;
  select balance_paise into b from core.ai_account where account_id = v for update;
  if exists (select 1 from core.ai_use where account_id = v and kind = 'recharge' and ref = btrim(p_ref)) then raise exception 'This payment is already added'; end if;
  update core.ai_account set balance_paise = balance_paise + p_paise, updated_at = now() where account_id = v returning balance_paise into b;
  insert into core.ai_use (account_id, org_id, kind, paise, balance_after, ref, note, by_name) values (v, p_org, 'recharge', p_paise, b, btrim(p_ref), p_note, p_by);
  return b;
end $$;

-- One use. p_ref makes a repeat harmless. Text features take free tokens first; the rest is paid at p_paise in proportion.
create or replace function core.ai_charge(p_org uuid, p_feature text, p_ref text, p_tokens integer, p_seconds integer, p_paise bigint, p_by text, p_note text default null) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v uuid := core.account_of_org(p_org); a core.ai_account; u core.ai_use; v_free int := 0; v_pay bigint; v_day bigint;
begin
  if coalesce(p_tokens, 0) < 0 or coalesce(p_seconds, 0) < 0 or coalesce(p_paise, -1) < 0 or nullif(p_ref, '') is null then raise exception 'Wrong use'; end if;
  select * into a from core.ai_account where account_id = v for update;
  if a.account_id is null or not exists (select 1 from core.ai_feature where account_id = v and feature = p_feature and is_on) then raise exception 'This feature is not switched on'; end if;
  select * into u from core.ai_use where account_id = v and kind = 'use' and ref = p_ref;
  if u.id is not null then return jsonb_build_object('id', u.id, 'paise', -u.paise, 'free_tokens', u.free_tokens, 'balance_paise', a.balance_paise); end if;
  if p_feature not in ('ai_calling', 'call_summary') then v_free := least(coalesce(p_tokens, 0), greatest(0, a.daily_free_tokens - core._ai_free_used(v))); end if;
  v_pay := case when coalesce(p_tokens, 0) = 0 then p_paise else ceil(p_paise::numeric * (p_tokens - v_free) / p_tokens) end;
  if v_pay > a.balance_paise then raise exception 'The AI balance is over. Recharge to go on'; end if;
  if a.daily_limit_paise is not null and v_pay > 0 then
    select coalesce(-sum(paise), 0) into v_day from core.ai_use where account_id = v and kind in ('use', 'refund') and at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
    if v_day + v_pay > a.daily_limit_paise then raise exception 'Today''s AI limit is reached'; end if;
  end if;
  update core.ai_account set balance_paise = balance_paise - v_pay, updated_at = now() where account_id = v returning * into a;
  insert into core.ai_use (account_id, org_id, kind, feature, tokens, free_tokens, seconds, paise, balance_after, ref, note, by_name)
  values (v, p_org, 'use', p_feature, coalesce(p_tokens, 0), v_free, coalesce(p_seconds, 0), -v_pay, a.balance_paise, p_ref, p_note, p_by) returning * into u;
  return jsonb_build_object('id', u.id, 'paise', v_pay, 'free_tokens', v_free, 'balance_paise', a.balance_paise);
end $$;

-- A use that failed is given back, once.
create or replace function core.ai_refund(p_org uuid, p_ref text, p_note text default null) returns bigint language plpgsql security definer set search_path to '' as $$
declare v uuid := core.account_of_org(p_org); u core.ai_use; b bigint;
begin
  select balance_paise into b from core.ai_account where account_id = v for update;
  select * into u from core.ai_use where account_id = v and kind = 'use' and ref = p_ref;
  if u.id is null then raise exception 'Unknown use'; end if;
  if exists (select 1 from core.ai_use where account_id = v and kind = 'refund' and ref = p_ref) then return b; end if;
  update core.ai_account set balance_paise = balance_paise - u.paise, updated_at = now() where account_id = v returning balance_paise into b;
  insert into core.ai_use (account_id, org_id, kind, feature, tokens, free_tokens, seconds, paise, balance_after, ref, note) values (v, u.org_id, 'refund', u.feature, u.tokens, u.free_tokens, u.seconds, -u.paise, b, p_ref, p_note);
  return b;
end $$;

-- Admissions: anyone in the office learns which places to show; only the head sees money and the statement.
create or replace function adm.ai_state(p_org uuid) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare s jsonb; f jsonb;
begin
  if not adm.has_role(p_org, 'viewer') then return null; end if;
  s := core.ai_state(p_org);
  select jsonb_agg(x) into f from jsonb_array_elements_text(s -> 'features') x where x in ('ai_calling', 'call_summary', 'call_first', 'ready_reply');
  if f is null then return null; end if;
  return case when adm.has_role(p_org, 'head') then s || jsonb_build_object('features', f) else jsonb_build_object('features', f) end;
end $$;
create or replace function adm.ai_statement(p_org uuid) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare v uuid := core.account_of_org(p_org); v_month timestamptz := date_trunc('month', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
begin
  if not adm.has_role(p_org, 'head') or adm.ai_state(p_org) is null then return null; end if;
  return jsonb_build_object(
    'month', coalesce((select jsonb_agg(to_jsonb(m) order by m.uses desc) from (select u.feature, count(*) uses, sum(u.tokens) tokens, sum(u.free_tokens) free_tokens, sum(u.seconds) seconds, -sum(u.paise) paise
        from core.ai_use u where u.account_id = v and u.kind = 'use' and u.at >= v_month and not exists (select 1 from core.ai_use r where r.account_id = v and r.kind = 'refund' and r.ref = u.ref) group by u.feature) m), '[]'::jsonb),
    'days', (select jsonb_agg(jsonb_build_object('day', to_char(d, 'FMDD Mon'), 'tokens', coalesce(t.n, 0)) order by d) from generate_series(date_trunc('day', now() at time zone 'Asia/Kolkata') - interval '13 days', date_trunc('day', now() at time zone 'Asia/Kolkata'), interval '1 day') d
        left join lateral (select sum(case when kind = 'refund' then -tokens else tokens end) n from core.ai_use where account_id = v and at >= d at time zone 'Asia/Kolkata' and at < (d + interval '1 day') at time zone 'Asia/Kolkata') t on true),
    'lines', coalesce((select jsonb_agg(to_jsonb(l) order by l.at desc, l.id desc) from (select id, at, kind, feature, tokens, free_tokens, seconds, paise, balance_after, note, by_name from core.ai_use where account_id = v order by at desc, id desc limit 60) l), '[]'::jsonb));
end $$;
revoke all on function core._ai_free_used(uuid), core.ai_state(uuid), core.ai_set_feature(uuid, text, boolean, text), core.ai_recharge(uuid, bigint, text, text, text), core.ai_charge(uuid, text, text, integer, integer, bigint, text, text), core.ai_refund(uuid, text, text) from public, anon, authenticated;
grant execute on function core.ai_state(uuid), core.ai_set_feature(uuid, text, boolean, text), core.ai_recharge(uuid, bigint, text, text, text), core.ai_charge(uuid, text, text, integer, integer, bigint, text, text), core.ai_refund(uuid, text, text) to service_role;
revoke all on function adm.ai_state(uuid), adm.ai_statement(uuid) from public, anon;
grant execute on function adm.ai_state(uuid), adm.ai_statement(uuid) to authenticated, service_role;

-- 1167: AI features are visible to every institution (owner, 28 Dec 2026). One that is not switched on opens "switch on" or "recharge the wallet":
-- the head's request reaches our console, which switches the feature on or adds the money once it is paid. Nothing is charged by a request.
create table core.ai_ask (
  id bigint generated always as identity primary key,
  account_id uuid not null references core.institution_account(id) on delete cascade,
  org_id uuid references core.organisation(id) on delete set null,
  kind text not null check (kind in ('switch_on', 'recharge')),
  feature text check (feature in ('ai_calling', 'call_summary', 'call_first', 'ready_reply', 'lesson_plan', 'remarks', 'complaints', 'bills')),
  paise bigint check (paise between 10000 and 100000000),
  status text not null default 'open' check (status in ('open', 'done', 'closed')),
  by_id uuid, by_name text, at timestamptz not null default now(), done_at timestamptz,
  check ((kind = 'switch_on') = (feature is not null) and (kind = 'recharge') = (paise is not null)));
create unique index ai_ask_feature on core.ai_ask (account_id, feature) where status = 'open' and kind = 'switch_on';
create unique index ai_ask_recharge on core.ai_ask (account_id) where status = 'open' and kind = 'recharge';
create index ai_ask_org on core.ai_ask (org_id);
alter table core.ai_ask enable row level security;
revoke all on core.ai_ask from public, anon, authenticated; grant all on core.ai_ask to service_role;

-- Our console did it: the request is closed by itself.
create or replace function core.ai_ask_done() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if tg_table_name = 'ai_feature' then
    if new.is_on then update core.ai_ask set status = 'done', done_at = now() where account_id = new.account_id and feature = new.feature and status = 'open'; end if;
  elsif new.kind = 'recharge' then update core.ai_ask set status = 'done', done_at = now() where account_id = new.account_id and kind = 'recharge' and status = 'open';
  end if;
  return null;
end $$;
revoke all on function core.ai_ask_done() from public, anon, authenticated;
create trigger ai_ask_done after insert or update of is_on on core.ai_feature for each row execute function core.ai_ask_done();
create trigger ai_ask_done after insert on core.ai_use for each row execute function core.ai_ask_done();

-- Always an answer for the office now (it was null while nothing was on). Money and requests: the head only.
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
    'asked_paise', (select paise from core.ai_ask where account_id = v and status = 'open' and kind = 'recharge'));
end $$;

create or replace function adm.ai_ask(p_org uuid, p_feature text, p_rupees integer) returns void language plpgsql security definer set search_path to '' as $$
declare v uuid := core.account_of_org(p_org); v_name text := adm._actor_name();
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head can do this'; end if;
  if p_feature is not null then
    if p_feature not in ('ai_calling', 'call_summary', 'call_first', 'ready_reply') then raise exception 'Unknown feature'; end if;
    if exists (select 1 from core.ai_feature where account_id = v and feature = p_feature and is_on) then raise exception 'This is already switched on'; end if;
    insert into core.ai_ask (account_id, org_id, kind, feature, by_id, by_name) values (v, p_org, 'switch_on', p_feature, auth.uid(), v_name) on conflict do nothing;
  else
    if p_rupees is null or p_rupees not between 100 and 1000000 then raise exception 'Enter an amount from 100 to 10 lakh rupees'; end if;
    -- a second request changes the first one, so there is never more than one waiting
    insert into core.ai_ask (account_id, org_id, kind, paise, by_id, by_name) values (v, p_org, 'recharge', p_rupees * 100::bigint, auth.uid(), v_name)
    on conflict (account_id) where status = 'open' and kind = 'recharge' do update set paise = excluded.paise, by_id = excluded.by_id, by_name = excluded.by_name, at = now();
  end if;
  perform adm._log(p_org, 'billing', 'asked', 'ai', coalesce(p_feature, 'recharge'), coalesce(p_feature, 'Recharge'), null, null, null, case when p_rupees is not null then jsonb_build_object('rupees', p_rupees) end);
end $$;

-- Calls for the AI pages: who was called, for how long and what came out of it. Follows the chosen session and what this person may see.
create or replace function adm.ai_calls(p_org uuid) returns table (id bigint, lead_id bigint, full_name text, lead_no text, programme text, stage text, at timestamptz, by_name text, seconds int, outcome text, note text, summary text, mood text, next_step text, by_ai boolean)
language sql stable security definer set search_path to '' as $$
  select a.id, l.id, l.full_name, l.lead_no, p.code, l.stage, a.at, a.by_name, a.duration_sec, a.outcome, a.note, a.detail ->> 'summary', a.detail ->> 'mood', a.detail ->> 'next_step', coalesce((a.detail ->> 'by_ai')::boolean, false)
    from adm.activity a join adm.lead l on l.id = a.lead_id left join adm.programme p on p.id = l.programme_id
   where a.org_id = p_org and a.kind = 'call' and adm.has_role(p_org, 'viewer') and l.cycle_id = adm._current_cycle(p_org) and l.merged_into is null
     and (p_org in (select adm.orgs_seeing_all()) or l.owner_id = auth.uid() or l.programme_id in (select adm.my_scope_programmes()))
   order by a.at desc limit 200
$$;
revoke all on function adm.ai_state(uuid), adm.ai_ask(uuid, text, integer), adm.ai_calls(uuid) from public, anon;
grant execute on function adm.ai_state(uuid), adm.ai_ask(uuid, text, integer), adm.ai_calls(uuid) to authenticated, service_role;
notify pgrst, 'reload schema';

-- 1173: AI that really runs (owner, 29 Dec 2026). Our console holds the keys of any AI company, chooses which key does which job and sets the price of a minute.
-- A key is kept in the vault: the console shows its last 4 letters only and nothing but our own server (service_role) can read it.
-- Every run is checked and paid from the institution's balance: minutes are taken before the work and given back when it fails, tokens are counted after it.
create table core.ai_key (
  id bigint generated always as identity primary key,
  name text not null check (char_length(btrim(name)) between 2 and 60),
  kind text not null check (kind in ('gemini', 'openai', 'claude', 'other', 'bolna')),
  base_url text check (base_url is null or base_url ~ '^https://[A-Za-z0-9.-]+(:[0-9]+)?(/[A-Za-z0-9._~/-]*)?$'),
  model text check (model is null or model ~ '^[A-Za-z0-9._:/@-]{2,120}$'),
  config jsonb not null default '{}'::jsonb,
  secret_id uuid not null, last4 text not null,
  test_ok boolean, test_note text, tested_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), updated_by text,
  check (kind <> 'other' or base_url is not null), check (kind = 'other' or base_url is null), check (kind = 'bolna' or model is not null));
create unique index ai_key_name on core.ai_key (lower(btrim(name)));
create table core.ai_job (
  feature text primary key check (feature in ('ai_calling', 'call_summary', 'call_first', 'ready_reply')),
  key_id bigint references core.ai_key (id),
  paise_per_minute int check (paise_per_minute between 1 and 100000),
  max_minutes int not null default 5 check (max_minutes between 1 and 30),
  updated_at timestamptz not null default now(), updated_by text);
insert into core.ai_job (feature) values ('ai_calling'), ('call_summary'), ('call_first'), ('ready_reply');
create table core.ai_run (
  ref text primary key, at timestamptz not null default now(), org_id uuid, feature text not null, key_id bigint, key_name text, model text,
  state text not null default 'started' check (state in ('started', 'done', 'failed')), seconds int not null default 0, tokens_in int, tokens_out int, error text, by_name text);
create index ai_run_at on core.ai_run (at desc); create index ai_run_org on core.ai_run (org_id, at desc);
alter table core.ai_key enable row level security; alter table core.ai_job enable row level security; alter table core.ai_run enable row level security;
revoke all on core.ai_key, core.ai_job, core.ai_run from public, anon, authenticated; grant all on core.ai_key, core.ai_job, core.ai_run to service_role;

-- blank secret = keep the old one, but only for the same company and address, so a saved key can never be sent somewhere new
create function core.ai_key_save(p jsonb, p_by text) returns bigint language plpgsql security definer set search_path to '' as $$
declare k core.ai_key; v_id bigint := nullif(p ->> 'id', '')::bigint; v_sec text := nullif(btrim(p ->> 'secret'), ''); v_kind text := p ->> 'kind';
        v_base text := nullif(rtrim(btrim(coalesce(p ->> 'base_url', '')), '/'), ''); v_model text := nullif(btrim(p ->> 'model'), ''); v_cfg jsonb := coalesce(p -> 'config', '{}'::jsonb);
begin
  if v_kind is null or v_kind not in ('gemini', 'openai', 'claude', 'other', 'bolna') then raise exception 'Choose the company'; end if;
  if char_length(btrim(coalesce(p ->> 'name', ''))) not between 2 and 60 then raise exception 'Enter a name for this key'; end if;
  if v_kind <> 'other' then v_base := null; elsif v_base is null then raise exception 'Enter the company''s API address, starting with https://'; end if;
  if v_kind = 'bolna' then v_model := null; if coalesce(v_cfg ->> 'agent_id', '') !~* '^[0-9a-f-]{36}$' then raise exception 'Enter the agent id from the calling company'; end if;
  elsif v_model is null then raise exception 'Enter the model'; end if;
  if v_sec is not null and char_length(v_sec) not between 8 and 4000 then raise exception 'This does not look like a key'; end if;
  if exists (select 1 from core.ai_key where lower(btrim(name)) = lower(btrim(p ->> 'name')) and id is distinct from v_id) then raise exception 'Another key has this name'; end if;
  if v_id is null then
    if v_sec is null then raise exception 'Enter the key'; end if;
    insert into core.ai_key (name, kind, base_url, model, config, secret_id, last4, updated_by)
    values (btrim(p ->> 'name'), v_kind, v_base, v_model, v_cfg, vault.create_secret(v_sec, 'aikey:' || gen_random_uuid(), 'Eternity AI key'), right(v_sec, 4), p_by) returning id into v_id;
    return v_id;
  end if;
  select * into k from core.ai_key where id = v_id for update;
  if k.id is null then raise exception 'This key was removed'; end if;
  if v_sec is null and (k.kind <> v_kind or k.base_url is distinct from v_base) then raise exception 'Enter the key again when you change the company or the address'; end if;
  if k.kind <> v_kind and exists (select 1 from core.ai_job where key_id = k.id) then raise exception 'This key is in use. Choose another key for its jobs first'; end if;
  if v_sec is not null then perform vault.update_secret(k.secret_id, v_sec); end if;
  update core.ai_key set name = btrim(p ->> 'name'), kind = v_kind, base_url = v_base, model = v_model, config = v_cfg, last4 = case when v_sec is null then last4 else right(v_sec, 4) end,
    test_ok = null, test_note = null, tested_at = null, updated_at = now(), updated_by = p_by where id = v_id;
  return v_id;
end $$;
create function core.ai_key_drop(p_id bigint) returns void language plpgsql security definer set search_path to '' as $$
declare k core.ai_key;
begin
  select * into k from core.ai_key where id = p_id for update;
  if k.id is null then return; end if;
  if exists (select 1 from core.ai_job where key_id = k.id) then raise exception 'This key is in use. Choose another key for its jobs first'; end if;
  delete from core.ai_key where id = k.id; delete from vault.secrets where id = k.secret_id;
end $$;
create function core._ai_key(p_id bigint) returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('id', k.id, 'name', k.name, 'kind', k.kind, 'base_url', k.base_url, 'model', k.model, 'config', k.config, 'secret', s.decrypted_secret)
    from core.ai_key k join vault.decrypted_secrets s on s.id = k.secret_id where k.id = p_id $$;
-- the demo is open to everyone, so it may only run a little each day
create function core._ai_room(p_org uuid) returns void language plpgsql security definer set search_path to '' as $$
begin
  if adm._is_demo() and (select count(*) from core.ai_run where at > now() - interval '1 day') >= 50 then raise exception 'The demo has used its AI for today'; end if;
  if (select count(*) from core.ai_run where org_id is not distinct from p_org and at > now() - interval '1 day') >= 1000 then raise exception 'Too many AI requests today. Try again tomorrow'; end if;
end $$;
create function core.ai_test_begin(p_id bigint, p_by text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare k jsonb := core._ai_key(p_id);
begin
  if k is null then raise exception 'This key was removed'; end if;
  perform core._ai_room(null);
  insert into core.ai_run (ref, feature, key_id, key_name, model, state, by_name) values ('test:' || gen_random_uuid(), 'test', p_id, k ->> 'name', k ->> 'model', 'done', p_by);
  return k;
end $$;
create function core.ai_test_end(p_id bigint, p_ok boolean, p_note text) returns void language sql security definer set search_path to '' as $$
  update core.ai_key set test_ok = p_ok, test_note = left(p_note, 300), tested_at = now() where id = p_id $$;

create function core.ai_job_set(p_feature text, p_key bigint, p_paise_per_minute int, p_max_minutes int, p_by text) returns void language plpgsql security definer set search_path to '' as $$
declare v_kind text;
begin
  if p_key is not null then
    select kind into v_kind from core.ai_key where id = p_key;
    if v_kind is null then raise exception 'This key was removed'; end if;
    if (p_feature = 'ai_calling') <> (v_kind = 'bolna') then raise exception 'This key cannot do this job'; end if;
    if p_feature = 'call_summary' and v_kind = 'claude' then raise exception 'This company cannot listen to calls. Choose another key'; end if;
    if p_feature in ('ai_calling', 'call_summary') and p_paise_per_minute is null then raise exception 'Enter the price of a minute'; end if;
  end if;
  update core.ai_job set key_id = p_key, paise_per_minute = case when feature in ('ai_calling', 'call_summary') then p_paise_per_minute end,
    max_minutes = coalesce(p_max_minutes, max_minutes), updated_at = now(), updated_by = p_by where feature = p_feature;
  if not found then raise exception 'Unknown job'; end if;
end $$;

-- Before the work: is it on, is there a key, is there money. Gives our server the key for this one run.
create function core.ai_begin(p_org uuid, p_feature text, p_ref text, p_seconds int, p_by text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare v uuid := core.account_of_org(p_org); a core.ai_account; j core.ai_job; k jsonb; r record;
begin
  if nullif(p_ref, '') is null then raise exception 'Wrong use'; end if;
  if not exists (select 1 from core.ai_feature where account_id = v and feature = p_feature and is_on) then raise exception 'This feature is not switched on'; end if;
  select * into j from core.ai_job where feature = p_feature; k := core._ai_key(j.key_id);
  if k is null then raise exception 'This is not ready yet. Nothing was used from your balance'; end if;
  perform core._ai_room(p_org);
  -- a summary that never came back is given back
  for r in update core.ai_run set state = 'failed', error = 'No answer' where org_id = p_org and feature = 'call_summary' and state = 'started' and at < now() - interval '15 minutes' returning ref loop
    perform core.ai_refund(p_org, r.ref, 'No answer');
  end loop;
  if p_feature in ('ai_calling', 'call_summary') then
    if j.paise_per_minute is null then raise exception 'This is not ready yet. Nothing was used from your balance'; end if;
    if coalesce(p_seconds, 0) <= 0 then raise exception 'The length of this call is not known'; end if;
    perform core.ai_charge(p_org, p_feature, p_ref, 0, p_seconds, ceil(p_seconds / 60.0)::bigint * j.paise_per_minute, p_by);
  else
    select * into a from core.ai_account where account_id = v;
    if a.account_id is null or (a.daily_free_tokens - core._ai_free_used(v) < 3000 and a.balance_paise < ceil(3000 * a.paise_per_1000_tokens / 1000.0)) then raise exception 'The AI balance is over. Recharge to go on'; end if;
  end if;
  insert into core.ai_run (ref, org_id, feature, key_id, key_name, model, seconds, by_name) values (p_ref, p_org, p_feature, j.key_id, k ->> 'name', k ->> 'model', coalesce(p_seconds, 0), p_by);
  return k || jsonb_build_object('max_minutes', j.max_minutes);
end $$;
-- After the work.
create function core.ai_end(p_ref text, p_ok boolean, p_in int, p_out int, p_error text) returns void language plpgsql security definer set search_path to '' as $$
declare r core.ai_run; v_rate int; v_tok int := coalesce(p_in, 0) + coalesce(p_out, 0);
begin
  select * into r from core.ai_run where ref = p_ref for update;
  if r.ref is null or r.state <> 'started' then return; end if;
  if r.feature in ('ai_calling', 'call_summary') then
    if not p_ok then perform core.ai_refund(r.org_id, r.ref, 'Did not work'); end if;
  elsif p_ok and v_tok > 0 then
    select paise_per_1000_tokens into v_rate from core.ai_account where account_id = core.account_of_org(r.org_id);
    perform core.ai_charge(r.org_id, r.feature, r.ref, v_tok, 0, ceil(v_tok::numeric * v_rate / 1000)::bigint, r.by_name);
  end if;
  update core.ai_run set state = case when p_ok then 'done' else 'failed' end, tokens_in = p_in, tokens_out = p_out, error = left(p_error, 300) where ref = p_ref;
end $$;

-- For a call that ended: the calling key, and a key that can write its note
create function core.ai_call_keys() returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('call', (select core._ai_key(key_id) from core.ai_job where feature = 'ai_calling'),
    'think', (select core._ai_key(key_id) from core.ai_job where feature in ('call_first', 'ready_reply', 'call_summary') and key_id is not null order by feature limit 1)) $$;

-- ---------- Admissions
-- A call on the timeline is never changed, so its summary is kept beside it.
create table adm.call_note (
  activity_id bigint primary key references adm.activity (id) on delete cascade, org_id uuid not null references core.organisation (id) on delete cascade,
  summary text not null check (char_length(summary) between 1 and 2000), mood text check (mood in ('Very interested', 'Interested', 'Unsure', 'Not interested')), next_step text check (char_length(next_step) <= 300),
  at timestamptz not null default now(), by_name text);
create index call_note_org on adm.call_note (org_id);
-- who to call first, as last worked out for one person
create table adm.ai_pick (org_id uuid not null references core.organisation (id) on delete cascade, user_id uuid not null, at timestamptz not null default now(), picks jsonb not null, primary key (org_id, user_id));
create table adm.ai_call (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references core.organisation (id) on delete cascade, lead_id bigint not null references adm.lead (id) on delete cascade,
  at timestamptz not null default now(), by_id uuid, by_name text, provider_ref text unique, state text not null default 'calling' check (state in ('calling', 'done', 'failed')), activity_id bigint);
create unique index ai_call_open on adm.ai_call (lead_id) where state = 'calling'; create index ai_call_org on adm.ai_call (org_id, at desc);
alter table adm.call_note enable row level security; alter table adm.ai_pick enable row level security; alter table adm.ai_call enable row level security;
revoke all on adm.call_note, adm.ai_pick, adm.ai_call from public, anon, authenticated; grant all on adm.call_note, adm.ai_pick, adm.ai_call to service_role;
grant select on adm.call_note, adm.ai_pick, adm.ai_call to authenticated;
-- whoever may see the call or the student may see these
create policy call_note_read on adm.call_note for select to authenticated using (exists (select 1 from adm.activity a where a.id = activity_id));
create policy ai_pick_read on adm.ai_pick for select to authenticated using (user_id = (select auth.uid()) and adm.has_role(org_id, 'counsellor'));
create policy ai_call_read on adm.ai_call for select to authenticated using (exists (select 1 from adm.lead l where l.id = lead_id));

create or replace function adm.ai_calls(p_org uuid) returns table (id bigint, lead_id bigint, full_name text, lead_no text, programme text, stage text, at timestamptz, by_name text, seconds int, outcome text, note text, summary text, mood text, next_step text, by_ai boolean)
language sql stable security definer set search_path to '' as $$
  select a.id, l.id, l.full_name, l.lead_no, p.code, l.stage, a.at, a.by_name, a.duration_sec, a.outcome, a.note, coalesce(n.summary, a.detail ->> 'summary'),
         case when n.activity_id is null then a.detail ->> 'mood' else n.mood end, case when n.activity_id is null then a.detail ->> 'next_step' else n.next_step end, coalesce((a.detail ->> 'by_ai')::boolean, false)
    from adm.activity a join adm.lead l on l.id = a.lead_id left join adm.programme p on p.id = l.programme_id left join adm.call_note n on n.activity_id = a.id
   where a.org_id = p_org and a.kind = 'call' and adm.has_role(p_org, 'viewer') and l.cycle_id = adm._current_cycle(p_org) and l.merged_into is null
     and (p_org in (select adm.orgs_seeing_all()) or l.owner_id = auth.uid() or l.programme_id in (select adm.my_scope_programmes()))
   order by a.at desc limit 200
$$;

create function adm._ai_call_hours() returns boolean language sql stable set search_path to '' as $$ select extract(hour from now() at time zone 'Asia/Kolkata') between 10 and 18 $$;
-- One AI call: never from the demo, never to someone who opted out or never agreed, only in the day, one at a time and two a day.
create function adm.ai_call_begin(p_org uuid, p_lead bigint, p_by uuid, p_name text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare l adm.lead; c adm.ai_call; k jsonb; v_min int;
begin
  if adm._is_demo() then raise exception 'The demo never calls anyone'; end if;
  select * into l from adm.lead where id = p_lead and org_id = p_org for update;
  if l.id is null or l.merged_into is not null then raise exception 'This enquiry was not found'; end if;
  if l.opted_out_at is not null then raise exception 'This person asked not to be contacted'; end if;
  if l.consent_at is null then raise exception 'This person has not agreed to be contacted'; end if;
  if coalesce(l.phone, '') !~ '^[0-9]{10,15}$' then raise exception 'There is no phone number'; end if;
  if not adm._ai_call_hours() then raise exception 'AI calls are made from 10 am to 7 pm'; end if;
  if exists (select 1 from adm.ai_call where lead_id = l.id and state = 'calling') then raise exception 'A call is already going on'; end if;
  if (select count(*) from adm.ai_call where lead_id = l.id and at > now() - interval '1 day') >= 2 then raise exception 'This person was already called twice today'; end if;
  insert into adm.ai_call (org_id, lead_id, by_id, by_name) values (p_org, l.id, p_by, p_name) returning * into c;
  select max_minutes into v_min from core.ai_job where feature = 'ai_calling';
  k := core.ai_begin(p_org, 'ai_calling', 'call:' || c.id, v_min * 60, p_name);
  return k || jsonb_build_object('call', c.id, 'phone', '+' || case when char_length(l.phone) = 10 then '91' || l.phone else l.phone end, 'student', split_part(l.full_name, ' ', 1),
    'programme', (select name from adm.programme where id = l.programme_id), 'institution', (select coalesce(brand_name, display_name) from adm.settings where org_id = p_org));
end $$;
-- What came of it: the call goes on the timeline and only the minutes talked are paid. Once.
create function adm.ai_call_finish(p_call uuid, p jsonb) returns bigint language plpgsql security definer set search_path to '' as $$
declare c adm.ai_call; v uuid; v_ref text := 'call:' || p_call; v_sec int := greatest(0, coalesce((p ->> 'seconds')::int, 0)); v_talk boolean := p ->> 'outcome' = 'connected'; u core.ai_use; v_pay bigint; v_rate int; v_id bigint; b bigint;
begin
  select * into c from adm.ai_call where id = p_call for update;
  if c.id is null or c.state <> 'calling' then return c.activity_id; end if;
  v := core.account_of_org(c.org_id);
  select * into u from core.ai_use where account_id = v and kind = 'use' and ref = v_ref;
  perform core.ai_refund(c.org_id, v_ref, 'Call ended');
  if v_talk and v_sec > 0 then
    -- the price held for this call, never more than was held
    v_rate := round(-u.paise / greatest(1, ceil(u.seconds / 60.0))); v_pay := least(-u.paise, ceil(v_sec / 60.0)::bigint * v_rate);
    update core.ai_account set balance_paise = balance_paise - v_pay, updated_at = now() where account_id = v returning balance_paise into b;
    insert into core.ai_use (account_id, org_id, kind, feature, tokens, free_tokens, seconds, paise, balance_after, ref, by_name) values (v, c.org_id, 'use', 'ai_calling', 0, 0, v_sec, -v_pay, b, v_ref || ':talk', c.by_name);
  end if;
  update core.ai_run set state = case when p ->> 'outcome' is null then 'failed' else 'done' end, seconds = case when v_talk then v_sec else 0 end, error = left(p ->> 'error', 300) where ref = v_ref;
  if p ->> 'outcome' is not null then
    insert into adm.activity (org_id, lead_id, by_id, by_name, kind, outcome, duration_sec, direction, recording_url, detail)
    values (c.org_id, c.lead_id, null, 'AI call', 'call', p ->> 'outcome', case when v_talk then least(v_sec, 86400) end, 'out', case when p ->> 'recording_url' ~ '^https://[^\s]{3,600}$' then p ->> 'recording_url' end,
      jsonb_build_object('by_ai', true, 'ref', p_call)) returning id into v_id;
    if nullif(btrim(p ->> 'summary'), '') is not null then
      insert into adm.call_note (activity_id, org_id, summary, mood, next_step, by_name) values (v_id, c.org_id, left(btrim(p ->> 'summary'), 2000), p ->> 'mood', left(p ->> 'next_step', 300), 'AI');
    end if;
    update adm.lead set last_contact_at = case when v_talk then now() else last_contact_at end, attempts = attempts + 1 where id = c.lead_id;
  end if;
  update adm.ai_call set state = case when p ->> 'outcome' is null then 'failed' else 'done' end, activity_id = v_id where id = p_call;
  return v_id;
end $$;
revoke all on function core.ai_key_save(jsonb, text), core.ai_key_drop(bigint), core._ai_key(bigint), core._ai_room(uuid), core.ai_test_begin(bigint, text), core.ai_test_end(bigint, boolean, text), core.ai_job_set(text, bigint, int, int, text),
  core.ai_begin(uuid, text, text, int, text), core.ai_end(text, boolean, int, int, text), core.ai_call_keys(), adm._ai_call_hours(), adm.ai_call_begin(uuid, bigint, uuid, text), adm.ai_call_finish(uuid, jsonb) from public, anon, authenticated;
grant execute on function core.ai_key_save(jsonb, text), core.ai_key_drop(bigint), core.ai_test_begin(bigint, text), core.ai_test_end(bigint, boolean, text), core.ai_job_set(text, bigint, int, int, text),
  core.ai_begin(uuid, text, text, int, text), core.ai_end(text, boolean, int, int, text), core.ai_call_keys(), adm.ai_call_begin(uuid, bigint, uuid, text), adm.ai_call_finish(uuid, jsonb) to service_role;
notify pgrst, 'reload schema';

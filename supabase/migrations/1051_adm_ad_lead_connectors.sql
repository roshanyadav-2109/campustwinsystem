-- Eternity Admissions (1051): Google, Meta, LinkedIn and Zapier / Make lead connectors on the lead-feed path of 1047 (mapping, review queue,
-- per-feed log). Meta Lead Ads: the page's webhook (verify token = the feed key, the app secret checks the signature) and the lead read back
-- with the page's access token. Google Ads lead forms: the form's webhook with its key (checked like the secret header). LinkedIn Lead Gen:
-- the webhook challenge and signature with the app's client secret, the lead read back with an access token. Zapier / Make: plain JSON.
-- Provider tokens are kept only in the vault (one secret per feed, like 1049's connectors); hints keep the last 4 characters.
-- Ad and campaign details (utm_*, gclid, fbclid, campaign / ad set / ad / form ids and names) are kept on the enquiry for the reports.
-- Test leads (Google's "send test data", Meta's testing tool) are logged and kept for review, never added by themselves.
-- Needs 1047, 1049. Idempotent. Self-test: scripts/test-1051.sql.
begin;

alter table adm.feed drop constraint if exists feed_kind_check;
alter table adm.feed add constraint feed_kind_check check (kind in ('meritto', 'shiksha', 'collegedunia', 'collegedekho', 'careers360', 'google_ads', 'meta_ads',
  'linkedin_ads', 'zapier', 'make', 'landing', 'telephony', 'other'));
alter table adm.feed add column if not exists config jsonb not null default '{}'::jsonb;
alter table adm.feed drop constraint if exists feed_config_check;
alter table adm.feed add constraint feed_config_check check (jsonb_typeof(config) = 'object' and pg_column_size(config) <= 4000);
alter table adm.feed add column if not exists secret_id uuid;
alter table adm.feed add column if not exists hints jsonb not null default '{}'::jsonb;

-- the ad fields a lead can carry (also read from the push when no mapping says otherwise)
create or replace function adm._ad_keys() returns text[] language sql immutable as $$
  select array['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid', 'campaign_id', 'campaign_name', 'adset_id', 'adset_name',
               'ad_id', 'ad_name', 'form_id', 'form_name', 'platform']
$$;

-- Provider keys of an ad feed (head): public settings to config, secrets only to the vault (blank keeps what is saved).
--   meta_ads: config {page_id, form_ids (comma list, optional)}, secret {page_token, app_secret}
--   google_ads: the webhook key is the feed's secret header 'google-key' (save_feed); nothing else
--   linkedin_ads: config {organization_id (optional)}, secret {client_secret, access_token}
create or replace function adm.feed_save_keys(p_org uuid, p_feed bigint, p_config jsonb, p_secret jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare fd adm.feed; v_sec jsonb; h jsonb; k text; v text; allowed_c text[]; allowed_s text[]; v_cfg jsonb := '{}'::jsonb;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head changes lead feeds'; end if;
  select * into fd from adm.feed where id = p_feed and org_id = p_org for update;
  if fd.id is null then raise exception 'Unknown feed'; end if;
  allowed_c := case fd.kind when 'meta_ads' then array['page_id', 'form_ids'] when 'linkedin_ads' then array['organization_id'] else array[]::text[] end;
  allowed_s := case fd.kind when 'meta_ads' then array['page_token', 'app_secret'] when 'linkedin_ads' then array['client_secret', 'access_token'] else array[]::text[] end;
  for k, v in select e.key, btrim(e.value) from jsonb_each_text(coalesce(p_config, '{}'::jsonb)) e loop
    if not (k = any (allowed_c)) then raise exception 'Unknown field %', k; end if;
    if v = '' then continue; end if;
    if char_length(v) > 600 or v ~ '[\r\n]' then raise exception 'The % looks wrong', replace(k, '_', ' '); end if;
    if k = 'page_id' and v !~ '^[0-9]{5,25}$' then raise exception 'The Facebook page id is digits only'; end if;
    v_cfg := v_cfg || jsonb_build_object(k, v);
  end loop;
  v_sec := coalesce((select ds.decrypted_secret::jsonb from vault.decrypted_secrets ds where ds.id = fd.secret_id), '{}'::jsonb); h := fd.hints;
  for k, v in select e.key, btrim(e.value) from jsonb_each_text(coalesce(p_secret, '{}'::jsonb)) e loop
    if not (k = any (allowed_s)) then raise exception 'Unknown field %', k; end if;
    if v = '' then continue; end if;
    if char_length(v) > 1200 or v ~ '\s' then raise exception 'A secret looks wrong: paste it exactly as the provider shows it'; end if;
    v_sec := v_sec || jsonb_build_object(k, v); h := h || jsonb_build_object(k, '...' || right(v, 4));
  end loop;
  if v_sec <> '{}'::jsonb then
    if fd.secret_id is null then
      fd.secret_id := vault.create_secret(v_sec::text, 'admfeed:' || p_org || ':' || fd.id || ':' || gen_random_uuid(), 'Eternity Admissions: lead feed keys');
    else
      perform vault.update_secret(fd.secret_id, v_sec::text);
    end if;
  end if;
  update adm.feed set config = v_cfg, secret_id = fd.secret_id, hints = h where id = fd.id;
  perform adm._log(p_org, 'change', 'keys changed', 'feed', fd.id::text, fd.name, null, null, null,
                   jsonb_build_object('fields', (select coalesce(jsonb_agg(e.key), '[]'::jsonb) from jsonb_each_text(coalesce(p_secret, '{}'::jsonb)) e where btrim(coalesce(e.value, '')) <> '')));
end $$;

-- service only: an ad feed's kind, settings and keys, by its key (the Worker checks signatures and reads leads back with them)
create or replace function adm.feed_secret(p_key text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', f.id, 'kind', f.kind, 'is_active', f.is_active, 'config', f.config,
                            'secret', coalesce((select ds.decrypted_secret from vault.decrypted_secrets ds where ds.id = f.secret_id), '{}'))
    from adm.feed f where f.intake_key = btrim(coalesce(p_key, '')) and f.kind <> 'telephony'
$$;

create or replace function adm.feed_hints(p_org uuid) returns table (id bigint, config jsonb, hints jsonb)
language sql stable security definer set search_path = '' as $$
  select f.id, f.config, f.hints from adm.feed f where f.org_id = p_org and adm.has_role(p_org, 'head')
$$;

-- accept: the enquiry keeps every ad field
create or replace function adm._feed_accept(i adm.feed_intake, fd adm.feed, p_merge bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare r jsonb; v_lead bigint; v_utm jsonb;
begin
  if p_merge is not null then
    v_lead := p_merge;
    insert into adm.activity (org_id, lead_id, by_id, by_name, kind, note, detail)
    values (i.org_id, v_lead, auth.uid(), coalesce(adm._actor_name(), fd.name), 'enquiry', left('Also came from ' || fd.name || coalesce(': ' || (i.mapped ->> 'note'), ''), 1000),
            jsonb_build_object('feed', fd.id, 'external_id', i.external_id));
  else
    select coalesce(jsonb_object_agg(k, left(i.mapped ->> k, 120)), '{}'::jsonb) into v_utm from unnest(adm._ad_keys()) k where nullif(i.mapped ->> k, '') is not null;
    v_utm := jsonb_build_object('utm_source', case fd.kind when 'google_ads' then 'google' when 'meta_ads' then 'facebook' when 'linkedin_ads' then 'linkedin' else fd.kind end) || v_utm;
    r := adm._make_lead(i.org_id, jsonb_strip_nulls(jsonb_build_object('full_name', i.mapped ->> 'full_name', 'phone', i.mapped ->> 'phone', 'email', i.mapped ->> 'email',
           'city', i.mapped ->> 'city', 'state', i.mapped ->> 'state', 'programme_code', i.mapped ->> 'programme_code', 'source_id', fd.source_id,
           'note', left(coalesce(i.mapped ->> 'note', '') || ' (' || fd.name || ' ' || i.external_id || ')', 500), 'utm', v_utm)),
         'webhook', left('consent recorded by ' || fd.name, 200), false);
    v_lead := (r ->> 'id')::bigint;
  end if;
  update adm.feed_intake set status = case when p_merge is null then 'accepted' else 'merged' end, lead_id = v_lead, decided_by = auth.uid(), decided_at = now(), updated_at = now()
   where id = i.id;
  return v_lead;
end $$;

-- ingest: ad fields are read too; test leads wait for review
create or replace function adm.feed_ingest(p_key text, p_headers jsonb, p_body jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare fd adm.feed; v_map jsonb := '{}'::jsonb; k text; v_ext text; v_probs text[] := '{}'; i adm.feed_intake; v_dup bigint; v_phone text; v_email text; v_lead bigint;
        v_test boolean := lower(coalesce(p_body ->> 'is_test', p_body ->> 'test', 'false')) in ('true', '1', 'yes');
begin
  select * into fd from adm.feed where intake_key = btrim(coalesce(p_key, '')) and kind <> 'telephony';
  if fd.id is null then raise exception 'Unknown feed'; end if;
  if not fd.is_active or not adm.subscribed(fd.org_id) or not adm.writable(fd.org_id) then
    insert into adm.feed_log (org_id, feed_id, outcome, detail) values (fd.org_id, fd.id, 'rejected', '{"why":"feed off"}');
    raise exception 'This feed is switched off';
  end if;
  if fd.header_name is not null and coalesce(encode(extensions.digest(coalesce(p_headers ->> lower(fd.header_name), ''), 'sha256'), 'hex'), '') <> coalesce(fd.header_hash, '-') then
    insert into adm.feed_log (org_id, feed_id, outcome, detail) values (fd.org_id, fd.id, 'rejected', '{"why":"secret header"}');
    raise exception 'Wrong secret';
  end if;
  if jsonb_typeof(p_body) <> 'object' then raise exception 'Send one JSON object'; end if;
  foreach k in array array['full_name', 'phone', 'email', 'city', 'state', 'programme_code', 'external_id', 'note', 'status'] || adm._ad_keys() loop
    v_map := v_map || jsonb_build_object(k, left(coalesce(adm._path(p_body, fd.mapping ->> k), adm._path(p_body, k)), 300));
  end loop;
  v_map := jsonb_strip_nulls(v_map);
  if fd.confirm_field is not null and cardinality(fd.confirm_values) > 0
     and not (coalesce(adm._path(p_body, fd.confirm_field), '') = any (fd.confirm_values)) then
    insert into adm.feed_log (org_id, feed_id, outcome, detail) values (fd.org_id, fd.id, 'ignored', jsonb_build_object('status', adm._path(p_body, fd.confirm_field)));
    return jsonb_build_object('status', 'ignored');
  end if;
  v_phone := adm._norm_phone(v_map ->> 'phone'); v_email := adm._norm_email(v_map ->> 'email');
  if char_length(coalesce(v_map ->> 'full_name', '')) < 2 then v_probs := v_probs || 'No name'::text; end if;
  if coalesce(v_phone, '') !~ '^[0-9]{8,15}$' and coalesce(v_email, '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then v_probs := v_probs || 'No valid phone or email'::text; end if;
  if (v_map ->> 'programme_code') is not null and not exists (select 1 from adm.programme where org_id = fd.org_id and code = upper(v_map ->> 'programme_code')) then
    v_probs := v_probs || ('Unknown programme ' || (v_map ->> 'programme_code'))::text;
  end if;
  if v_test then v_probs := v_probs || 'Test lead from the ad platform'::text; end if;
  v_ext := coalesce(v_map ->> 'external_id', encode(extensions.digest(coalesce(v_phone, '') || '|' || coalesce(v_email, '') || '|' || coalesce(v_map ->> 'full_name', ''), 'sha256'), 'hex'));
  select x.id into v_dup from adm.lead x where x.org_id = fd.org_id and x.cycle_id = adm._current_cycle(fd.org_id) and x.merged_into is null
     and ((v_phone is not null and (x.phone = v_phone or x.alt_phone = v_phone)) or (v_email is not null and x.email = v_email)) order by x.id limit 1;
  insert into adm.feed_intake (org_id, feed_id, external_id, mapped, payload, problems, duplicate_of)
  values (fd.org_id, fd.id, left(v_ext, 200), v_map || jsonb_build_object('phone', v_phone, 'email', v_email), adm._mask_payload(p_body), v_probs, v_dup)
  on conflict (feed_id, external_id) do update set mapped = excluded.mapped, payload = excluded.payload, problems = excluded.problems,
     duplicate_of = excluded.duplicate_of, updated_at = now()
  returning * into i;
  if i.status <> 'new' then
    insert into adm.feed_log (org_id, feed_id, outcome, detail) values (fd.org_id, fd.id, 'updated', jsonb_build_object('intake', i.id));
    return jsonb_build_object('status', 'updated', 'lead_id', i.lead_id);
  end if;
  if fd.auto_accept and cardinality(v_probs) = 0 then
    v_lead := adm._feed_accept(i, fd, null);
    insert into adm.feed_log (org_id, feed_id, outcome, detail) values (fd.org_id, fd.id, 'imported', jsonb_build_object('intake', i.id, 'lead', v_lead, 'campaign', v_map ->> 'campaign_name'));
    return jsonb_build_object('status', 'imported', 'lead_id', v_lead);
  end if;
  insert into adm.feed_log (org_id, feed_id, outcome, detail) values (fd.org_id, fd.id, 'queued', jsonb_build_object('intake', i.id, 'problems', to_jsonb(v_probs)));
  return jsonb_build_object('status', 'queued', 'problems', to_jsonb(v_probs));
end $$;

-- a feed's error (the Worker could not read a lead back from the ad platform): kept in the feed's log for the office
create or replace function adm.feed_error(p_key text, p_detail jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare fd adm.feed;
begin
  select * into fd from adm.feed where intake_key = btrim(coalesce(p_key, ''));
  if fd.id is null then return; end if;
  insert into adm.feed_log (org_id, feed_id, outcome, detail)
  values (fd.org_id, fd.id, 'error', jsonb_strip_nulls(jsonb_build_object('why', left(coalesce(p_detail ->> 'why', 'could not read the lead back'), 300), 'ref', left(p_detail ->> 'ref', 120))));
end $$;

-- Ad performance (head): enquiries and admissions by campaign / ad set / ad / form, from the ad fields the connectors keep.
create or replace function adm.ad_report(p_org uuid, p_by text default 'campaign') returns table (platform text, key text, label text, leads bigint, applied bigint, admitted bigint)
language plpgsql stable security definer set search_path = '' as $$
declare k text := case p_by when 'campaign' then 'campaign' when 'adset' then 'adset' when 'ad' then 'ad' when 'form' then 'form' end;
begin
  if k is null then raise exception 'Unknown grouping'; end if;
  if not adm.has_role(p_org, 'viewer') then return; end if;
  return query
  select coalesce(l.utm ->> 'platform', l.utm ->> 'utm_source', 'unknown'),
         coalesce(l.utm ->> (k || '_id'), l.utm ->> (k || '_name'), case when k = 'campaign' then l.utm ->> 'utm_campaign' end, 'not set'),
         max(coalesce(l.utm ->> (k || '_name'), l.utm ->> (k || '_id'), case when k = 'campaign' then l.utm ->> 'utm_campaign' end, 'Not set')),
         count(*), count(*) filter (where l.stage in ('applied', 'offered', 'admitted')), count(*) filter (where l.stage = 'admitted')
    from adm.lead l
   where l.org_id = p_org and l.cycle_id = adm._current_cycle(p_org) and l.merged_into is null
     and (l.utm ? 'campaign_id' or l.utm ? 'ad_id' or l.utm ? 'gclid' or l.utm ? 'fbclid' or l.utm ? 'form_id' or l.utm ? 'utm_campaign')
   group by 1, 2 order by 4 desc limit 500;
end $$;

revoke all on adm.feed from authenticated;
grant select (id, org_id, name, kind, source_id, header_name, mapping, confirm_field, confirm_values, auto_accept, is_active, created_at, config, hints) on adm.feed to authenticated;

revoke execute on all functions in schema adm from public, anon;
revoke execute on function adm._ad_keys(), adm.feed_secret(text), adm.feed_error(text, jsonb), adm._feed_accept(adm.feed_intake, adm.feed, bigint), adm.feed_ingest(text, jsonb, jsonb) from authenticated;
grant execute on function adm.feed_secret(text), adm.feed_error(text, jsonb), adm.feed_ingest(text, jsonb, jsonb) to service_role;
grant execute on function adm.feed_save_keys(uuid, bigint, jsonb, jsonb), adm.feed_hints(uuid), adm.ad_report(uuid, text) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;

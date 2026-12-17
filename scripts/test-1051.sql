-- Self-test for 1051 (Eternity Admissions ad lead connectors: Meta / Google / LinkedIn / Zapier feeds, keys in the vault, ad fields on the
-- enquiry, test leads held for review, the ad report). Rolled back by migrate.sh.
create or replace function pg_temp.refused(p_sql text, p_pat text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if sqlerrm ~* 'syntax error|does not exist|ambiguous|invalid input|unrecognized|column .* is of type' then raise exception 'TEST BUG: % in %', sqlerrm, p_sql; end if;
  if sqlerrm !~* p_pat then raise exception 'WRONG REASON for %: % (wanted %)', p_sql, sqlerrm, p_pat; end if;
  return true;
end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text end, true);
  perform set_config('adm.wok', '', true);
end $$;

do $$
declare
  uown uuid := gen_random_uuid(); ucs uuid := gen_random_uuid();
  o uuid; fm bigint; fg bigint; fz bigint; km text; kg text; kz text; r jsonb; l bigint;
begin
  insert into auth.users (id, email, aud, role, raw_user_meta_data) values
    (uown, 'admissions@qa1051.example.org', 'authenticated', 'authenticated', '{"full_name":"Head"}'),
    (ucs, 'counsellor@qa1051.example.org', 'authenticated', 'authenticated', '{"full_name":"Neha"}');
  o := adm.signup_organisation('QA 1051 College', 'college', 'admissions@qa1051.example.org');
  insert into core.official_domain (account_id, domain) values (core.account_of_org(o), 'qa1051.example.org');
  perform pg_temp.as_user(uown);
  perform adm.grant_role(o, 'counsellor@qa1051.example.org', 'counsellor', '{}');
  perform adm.save_programme(o, '{"code":"MBA","name":"MBA"}');

  -- A. Meta: keys only in the vault, hints shown, the service reads them by the feed key
  fm := adm.save_feed(o, '{"name":"Meta lead ads","kind":"meta_ads","mapping":{"full_name":"full_name","phone":"phone_number","external_id":"leadgen_id"}}');
  perform adm.feed_save_keys(o, fm, '{"page_id":"1234567890"}', '{"page_token":"EAAB_page_token_9999","app_secret":"appsecret_1111"}');
  if (select hints ->> 'page_token' from adm.feed where id = fm) <> '...9999' then raise exception 'FAIL A1'; end if;
  if (select config::text from adm.feed where id = fm) like '%page_token_9999%' then raise exception 'FAIL A2'; end if;
  select intake_key into km from adm.feed_keys(o) where id = fm;
  perform pg_temp.as_user(null);
  r := adm.feed_secret(km);
  if r ->> 'kind' <> 'meta_ads' or (r ->> 'secret') not like '%EAAB_page_token_9999%' then raise exception 'FAIL A3'; end if;
  if not pg_temp.refused(format('select adm.feed_save_keys(%L, %s, %L, %L)', o, fm, '{"page_id":"abc"}', '{}'), 'Only an admissions head') then raise exception 'FAIL A4'; end if;
  perform pg_temp.as_user(uown);
  if not pg_temp.refused(format('select adm.feed_save_keys(%L, %s, %L, %L)', o, fm, '{"page_id":"abc"}', '{}'), 'page id is digits') then raise exception 'FAIL A5'; end if;
  if has_column_privilege('authenticated', 'adm.feed', 'secret_id', 'select') then raise exception 'FAIL A6'; end if;

  -- B. a Meta lead (as the Worker passes it after reading it back): ad fields kept on the enquiry
  perform pg_temp.as_user(null);
  r := adm.feed_ingest(km, '{}', '{"leadgen_id":"L1","full_name":"Riya Sharma","phone_number":"+919811400001","campaign_id":"C9","campaign_name":"MBA 2027","ad_id":"A7","form_id":"F1","platform":"instagram"}');
  if r ->> 'status' <> 'imported' then raise exception 'FAIL B1 %', r; end if;
  l := (r ->> 'lead_id')::bigint;
  if (select utm ->> 'campaign_id' from adm.lead where id = l) <> 'C9' or (select utm ->> 'utm_source' from adm.lead where id = l) <> 'facebook'
     or (select utm ->> 'platform' from adm.lead where id = l) <> 'instagram' then raise exception 'FAIL B2 %', (select utm from adm.lead where id = l); end if;

  -- C. Google: the webhook key works as the secret header; a test lead waits for review
  perform pg_temp.as_user(uown);
  fg := adm.save_feed(o, '{"name":"Google lead forms","kind":"google_ads","header_name":"google-key","header_secret":"gk_123"}');
  select intake_key into kg from adm.feed_keys(o) where id = fg;
  perform pg_temp.as_user(null);
  if not pg_temp.refused(format('select adm.feed_ingest(%L, %L, %L)', kg, '{"google-key":"nope"}', '{"full_name":"X Y"}'), 'Wrong secret') then raise exception 'FAIL C1'; end if;
  r := adm.feed_ingest(kg, '{"google-key":"gk_123"}', '{"external_id":"G1","full_name":"Test Lead","phone":"9811400002","is_test":true,"gclid":"abc"}');
  if r ->> 'status' <> 'queued' or not (r -> 'problems' ? 'Test lead from the ad platform') then raise exception 'FAIL C2 %', r; end if;
  r := adm.feed_ingest(kg, '{"google-key":"gk_123"}', '{"external_id":"G2","full_name":"Aman Rao","phone":"9811400003","gclid":"gcl-1","campaign_id":"GC1","campaign_name":"Search MBA"}');
  if r ->> 'status' <> 'imported' or (select utm ->> 'utm_source' from adm.lead where id = (r ->> 'lead_id')::bigint) <> 'google' then raise exception 'FAIL C3 %', r; end if;

  -- D. Zapier: plain JSON with utm fields
  perform pg_temp.as_user(uown);
  fz := adm.save_feed(o, '{"name":"LinkedIn via Zapier","kind":"zapier"}');
  select intake_key into kz from adm.feed_keys(o) where id = fz;
  perform pg_temp.as_user(null);
  r := adm.feed_ingest(kz, '{}', '{"full_name":"Kabir Das","email":"kabir@example.com","utm_campaign":"li-mba","utm_medium":"paid_social","programme_code":"mba"}');
  if r ->> 'status' <> 'imported' or (select utm ->> 'utm_medium' from adm.lead where id = (r ->> 'lead_id')::bigint) <> 'paid_social' then raise exception 'FAIL D1 %', r; end if;
  perform adm.feed_error(kz, '{"why":"LinkedIn token expired"}');
  if not exists (select 1 from adm.feed_log where feed_id = fz and outcome = 'error' and detail ->> 'why' = 'LinkedIn token expired') then raise exception 'FAIL D2'; end if;

  -- E. the ad report groups by campaign
  perform pg_temp.as_user(uown);
  if not exists (select 1 from adm.ad_report(o, 'campaign') where key = 'C9' and leads = 1) then raise exception 'FAIL E1'; end if;
  if not exists (select 1 from adm.ad_report(o, 'campaign') where key = 'li-mba') then raise exception 'FAIL E2'; end if;
  if not pg_temp.refused(format('select * from adm.ad_report(%L, %L)', o, 'x'), 'Unknown grouping') then raise exception 'FAIL E3'; end if;
  raise notice 'test-1051: all passed';
end $$;

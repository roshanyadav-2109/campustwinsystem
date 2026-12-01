-- Self-test for 0362 (Alumni sign-up, trial, read-only, console, payment). Run through:
--   python scripts/dry-run.py supabase/migrations/0361_alum_roles_audit.sql supabase/migrations/0362_alum_billing_signup.sql scripts/test-0362.sql
-- Rolled back; any failure raises 'FAIL ...'.
do $$
declare
  ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); uop uuid := gen_random_uuid(); ud uuid := gen_random_uuid();
  o1 uuid; o2 uuid; j jsonb; n int; inv bigint; v_status text; missing text;
begin
  insert into auth.users (id, email, aud, role) values
    (ua, 'qa-alum1-a@example.com', 'authenticated', 'authenticated'), (ub, 'qa-alum1-b@example.com', 'authenticated', 'authenticated'),
    (uop, 'qa-alum1-op@example.com', 'authenticated', 'authenticated'), (ud, 'qa-alum1-d@example.com', 'authenticated', 'authenticated');
  insert into public.platform_owner (email, note) values ('qa-alum1-op@example.com', 'test');

  -- sign-up
  o1 := alum.signup_organisation('Sample — Alumni College', 'college', 'qa-alum1-a@example.com');
  o2 := alum.signup_organisation('Sample — Alumni College', 'trust', 'qa-alum1-b@example.com');
  if o1 = o2 then raise exception 'FAIL 1: same org'; end if;
  if (select count(*) from core.membership where org_id = o1 and role = 'owner') <> 1 then raise exception 'FAIL 1: owner'; end if;
  if (select count(*) from core.subscription where org_id = o1 and product_code = 'alumni' and status = 'trial'
        and trial_ends_at between now() + interval '13 days 23 hours' and now() + interval '14 days 1 hour') <> 1 then raise exception 'FAIL 1: trial'; end if;
  if (select count(*) from alum.settings where org_id = o1 and join_code is not null) <> 1 then raise exception 'FAIL 1: sign-up must create the settings row'; end if;
  if (select count(*) from alum.member where org_id = o1) <> 0 then raise exception 'FAIL 1: sign-up must not seed alumni'; end if;
  if (select count(*) from alum.role_grant where org_id = o1 and user_id = ua and role = 'office_admin') <> 1 then raise exception 'FAIL 1: admin grant'; end if;
  if (select count(*) from alum.billing_event where org_id = o1 and kind = 'trial_started') <> 1 then raise exception 'FAIL 1: trial_started'; end if;
  if (select count(*) from alum.audit_event where org_id = o1 and kind = 'signup') <> 1 then raise exception 'FAIL 1: signup not in trail'; end if;
  begin perform alum.signup_organisation('Eternity', 'business', 'qa-alum1-a@example.com'); raise exception 'FAIL 1: reserved name';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.signup_organisation('X', 'business', 'qa-alum1-a@example.com'); raise exception 'FAIL 1: short name';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if core.login_for_email('qa-alum1-d@example.com') is not null then raise exception 'FAIL 1: login admitted with no intent'; end if;
  perform alum.signup_begin('qa-alum1-d@example.com', 'Sample — Alumni Intent', 'college');
  if core.login_for_email('qa-alum1-d@example.com') is distinct from ud then raise exception 'FAIL 1: intent did not admit'; end if;
  o2 := alum.signup_finish('qa-alum1-d@example.com');
  if o2 is null or alum.signup_finish('qa-alum1-d@example.com') is distinct from o2 then raise exception 'FAIL 1: finish twice'; end if;
  if core.login_for_email('qa-alum1-a@example.com') is distinct from ua then raise exception 'FAIL 1: owner login lookup'; end if;

  -- the new owner uses the desk during the trial
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := alum.my_context(o1);
  if j ->> 'role' <> 'admin' or not ((j -> 'roles') ? 'owner') or (j #>> '{billing,writable}') <> 'true' then raise exception 'FAIL 2: my_context %', j; end if;
  if alum.my_context(o2) is not null then raise exception 'FAIL 2: context of another organisation'; end if;
  if (alum.my_context(o1) ->> 'set_up') <> 'true' or (alum.my_context(o1) ->> 'is_staff') <> 'true' or (alum.my_context(o1) ->> 'is_office') <> 'true' then raise exception 'FAIL 2: set_up / is_staff'; end if;
  insert into alum.post (org_id, title, body) values (o1, 'Hello', 'World');
  j := alum.billing_state(o1);
  if (j ->> 'alumni')::int <> 0 or (j ->> 'office_users')::int <> 1 or (j ->> 'estimate_paise')::bigint <> 99900 then raise exception 'FAIL 2: billing_state %', j; end if;
  update alum.settings set brand_name = 'Alumni College Brand', colour = '#112233' where org_id = o1;
  perform alum.choose_plan(o1, 'alum_large');
  begin perform alum.choose_plan(o1, 'nope'); raise exception 'FAIL 2: unknown plan'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  if (select logo_version from alum.settings where org_id = o1) <> 0 then raise exception 'FAIL 2: logo version'; end if;
  update alum.settings set logo_data = 'data:image/png;base64,iVBORw0KGgo=' where org_id = o1;
  if (select logo_version from alum.settings where org_id = o1) <> 1 then raise exception 'FAIL 2: logo version not bumped'; end if;
  if exists (select 1 from alum.audit_event where org_id = o1 and entity = 'settings' and (new_data::text like '%iVBOR%' or old_data::text like '%iVBOR%')) then raise exception 'FAIL 2: logo in trail'; end if;

  -- read-only after the trial
  update core.subscription set trial_ends_at = now() - interval '1 day' where org_id = o1 and product_code = 'alumni';
  perform set_config('alum.wok', '', true);
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (alum.my_context(o1) #>> '{billing,writable}') <> 'false' then raise exception 'FAIL 3: still writable'; end if;
  select count(*) into n from alum.post where org_id = o1; if n <> 1 then raise exception 'FAIL 3: cannot read when read-only'; end if;
  begin insert into alum.post (org_id, title, body) values (o1, 'B', 'B'); raise exception 'FAIL 3: wrote after trial';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; if sqlerrm not like '%read-only%' then raise; end if; end;
  begin update alum.post set title = 'urgent' where org_id = o1; raise exception 'FAIL 3: updated after trial';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- console and payment
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform alum.console_orgs(); raise exception 'FAIL 4: non-operator console'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.billing_state(o1); raise exception 'FAIL 4: other org billing'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uop, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select count(*) from alum.console_orgs()) < 2 then raise exception 'FAIL 4: console_orgs'; end if;
  inv := alum.console_raise_invoice(o1);
  if (select amount_paise from alum.invoice where id = inv) <> 199900 then raise exception 'FAIL 4: invoice amount'; end if;
  begin perform alum.console_raise_invoice(o1); raise exception 'FAIL 4: second invoice'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform alum.console_extend_trial(o1, 5);
  if not alum.writable(o1) then raise exception 'FAIL 4: extend did not reopen'; end if;
  perform alum.console_suspend(o1, 'test');
  if alum.writable(o1) then raise exception 'FAIL 4: suspended but writable'; end if;
  perform alum.console_reactivate(o1);
  perform alum.console_record_payment(inv, 'bank_transfer', 'UTR123');
  begin perform alum.console_record_payment(inv, 'bank_transfer', 'UTR123'); raise exception 'FAIL 4: paid twice'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  begin update alum.billing_event set kind = 'suspended' where true; raise exception 'FAIL 4: history edited'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select status into v_status from core.subscription where org_id = o1 and product_code = 'alumni';
  if v_status <> 'active' or not alum.writable(o1) then raise exception 'FAIL 4: payment did not activate (%)', v_status; end if;
  update core.subscription set current_period_end = now() - interval '30 days' where org_id = o1 and product_code = 'alumni';
  if alum.writable(o1) then raise exception 'FAIL 4: lapsed period still writable'; end if;
  insert into alum.invoice (org_id, number, period_start, period_end, plan_code, quantity, unit_paise, amount_paise, due_on)
    values (o1, 'EALM-TEST-1', date '2030-01-01', date '2030-01-31', 'alum_large', 1, 199900, 199900, date '2030-01-08') returning id into inv;
  perform alum.record_online_payment(inv, 'pay_abc');
  if (select status from alum.invoice where id = inv) <> 'paid' or not alum.writable(o1) then raise exception 'FAIL 4: online payment'; end if;
  if has_function_privilege('authenticated', 'alum.signup_organisation(text,text,text)', 'execute')
     or has_function_privilege('authenticated', 'alum.record_online_payment(bigint,text)', 'execute')
     or has_function_privilege('anon', 'alum.console_orgs()', 'execute') then raise exception 'FAIL 4: grants'; end if;

  -- every desk table with an org_id has its trail trigger, and its write guard unless it is bookkeeping
  select string_agg(c.relname, ', ') into missing from pg_class c
  where c.relnamespace = 'alum'::regnamespace and c.relkind = 'r' and not c.relispartition
    -- never in the trail by design: private chat (0370), anonymous survey answers (0370), secret ballots (0379), system logs (0372)
    and c.relname not in ('audit_event', 'access_event', 'series', 'chat_message', 'chat_report', 'survey_response', 'election_ballot', 'api_key_use', 'webhook_delivery') and c.relname not like 'audit_event\_%'
    and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped)
    and not exists (select 1 from pg_trigger g where g.tgrelid = c.oid and not g.tgisinternal and g.tgname = 'audit_change');
  if missing is not null then raise exception 'FAIL 5: no audit trigger on %', missing; end if;
  select string_agg(c.relname, ', ') into missing from pg_class c
  where c.relnamespace = 'alum'::regnamespace and c.relkind = 'r' and not c.relispartition
    -- 0372: system-written logs stay writable in every plan state
    and c.relname not in ('audit_event', 'access_event', 'billing_event', 'invoice', 'signup_intent', 'demo_site', 'api_key_use', 'webhook_delivery') and c.relname not like 'audit_event\_%'
    and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped)
    and not exists (select 1 from pg_trigger g where g.tgrelid = c.oid and not g.tgisinternal and g.tgname = 'write_guard');
  if missing is not null then raise exception 'FAIL 5: no write guard on %', missing; end if;
  raise notice 'test-0362 OK';
end $$;

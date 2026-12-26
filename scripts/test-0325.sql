-- Self-test for 0325 (Finance sign-up, trial, read-only, billing, console). Run through:
--   python scripts/dry-run.py supabase/migrations/0324_fin_roles_audit_approvals.sql supabase/migrations/0325_fin_billing_signup.sql scripts/test-0325.sql
do $$
declare
  ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); uop uuid := gen_random_uuid(); ud uuid := gen_random_uuid();
  o1 uuid; o2 uuid; n int; j jsonb; inv bigint; s1 text; s2 text; v_status text;
begin
  insert into auth.users (id, email, aud, role) values
    (ua, 'qa-fin1-a@example.com', 'authenticated', 'authenticated'), (ub, 'qa-fin1-b@example.com', 'authenticated', 'authenticated'),
    (uop, 'qa-fin1-op@example.com', 'authenticated', 'authenticated'), (ud, 'qa-fin1-d@example.com', 'authenticated', 'authenticated');
  insert into public.platform_owner (email, note) values ('qa-fin1-op@example.com', 'test');

  -- ------------------------------------------------------------ sign-up
  o1 := fin.signup_organisation('Sample — Fin School', 'school', 'Gujarat', 'qa-fin1-a@example.com');
  o2 := fin.signup_organisation('Sample — Fin School', 'trust', 'Kerala', 'qa-fin1-b@example.com');
  select sub_address into s1 from fin.settings where org_id = o1; select sub_address into s2 from fin.settings where org_id = o2;
  if s1 is null or s2 is null or s1 = s2 then raise exception 'FAIL 1: same name must get a new sub-address'; end if;
  if (select state_code from fin.settings where org_id = o1) <> '24' then raise exception 'FAIL 1: state code'; end if;
  if (select count(*) from core.membership where org_id = o1 and role = 'owner') <> 1 then raise exception 'FAIL 1: owner'; end if;
  if (select count(*) from core.subscription where org_id = o1 and product_code = 'finance' and status = 'trial'
        and trial_ends_at between now() + interval '13 days 23 hours' and now() + interval '14 days 1 hour') <> 1 then raise exception 'FAIL 1: trial'; end if;
  if (select count(*) from fin.account where org_id = o1) <> 0 then raise exception 'FAIL 1: sign-up must not seed accounts'; end if;
  if (select count(*) from fin.billing_event where org_id = o1 and kind = 'trial_started') <> 1 then raise exception 'FAIL 1: trial_started'; end if;
  if (select count(*) from fin.audit_event where org_id = o1 and kind = 'signup') <> 1 then raise exception 'FAIL 1: signup not in trail'; end if;
  begin perform fin.signup_organisation('Eternity', 'business', null, 'qa-fin1-a@example.com'); raise exception 'FAIL 1: reserved name';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform fin.signup_organisation('X', 'business', null, 'qa-fin1-a@example.com'); raise exception 'FAIL 1: short name';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform fin.signup_organisation('Sample — Bad', 'business', 'Atlantis', 'qa-fin1-a@example.com'); raise exception 'FAIL 1: bad state';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- intent
  if core.login_for_email('qa-fin1-d@example.com') is not null then raise exception 'FAIL 1: login admitted with no intent'; end if;
  perform fin.signup_begin('qa-fin1-d@example.com', 'Sample — Fin Intent', 'college', 'Kerala');
  if core.login_for_email('qa-fin1-d@example.com') is distinct from ud then raise exception 'FAIL 1: intent did not admit'; end if;
  o2 := fin.signup_finish('qa-fin1-d@example.com');
  if o2 is null or fin.signup_finish('qa-fin1-d@example.com') is distinct from o2 then raise exception 'FAIL 1: finish twice'; end if;
  if core.login_for_email('qa-fin1-a@example.com') is distinct from ua then raise exception 'FAIL 1: owner login lookup'; end if;

  -- ------------------------------------------------------------ the new owner uses the books during the trial
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := fin.my_context(o1);
  if j ->> 'role' <> 'admin' or not ((j -> 'roles') ? 'owner') or (j #>> '{billing,writable}') <> 'true' or (j #>> '{brand,sub}') is null then raise exception 'FAIL 2: my_context %', j; end if;
  if fin.my_context(o2) is not null then raise exception 'FAIL 2: context of another organisation'; end if;
  if (fin.my_context(o1) ->> 'set_up') <> 'false' then raise exception 'FAIL 2: set_up before setup'; end if;
  perform fin.setup(o1, '24', null);
  if (fin.my_context(o1) ->> 'set_up') <> 'true' then raise exception 'FAIL 2: set_up after setup'; end if;
  if (select count(*) from fin.account where org_id = o1) < 10 then raise exception 'FAIL 2: setup'; end if;
  insert into fin.party (org_id, name) values (o1, 'Vendor A');
  j := fin.billing_state(o1);
  if (j ->> 'users')::int <> 1 or (j ->> 'estimate_paise')::bigint <> 99900 then raise exception 'FAIL 2: billing_state %', j; end if;
  update fin.settings set brand_name = 'Fin School Brand', colour = '#112233' where org_id = o1;
  perform fin.choose_plan(o1, 'fin_fees');
  begin perform fin.choose_plan(o1, 'nope'); raise exception 'FAIL 2: unknown plan'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  if (select logo_version from fin.settings where org_id = o1) <> 0 then raise exception 'FAIL 2: logo version'; end if;
  update fin.settings set logo_data = 'data:image/png;base64,iVBORw0KGgo=' where org_id = o1;
  if (select logo_version from fin.settings where org_id = o1) <> 1 then raise exception 'FAIL 2: logo version not bumped'; end if;
  -- the logo image is not copied into the trail
  if exists (select 1 from fin.audit_event where org_id = o1 and entity = 'settings' and (new_data::text like '%iVBOR%' or old_data::text like '%iVBOR%')) then raise exception 'FAIL 2: logo in trail'; end if;

  -- ------------------------------------------------------------ read-only after the trial
  update core.subscription set trial_ends_at = now() - interval '1 day' where org_id = o1 and product_code = 'finance';
  perform set_config('fin.wok', '', true);
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (fin.my_context(o1) #>> '{billing,writable}') <> 'false' then raise exception 'FAIL 3: still writable'; end if;
  select count(*) into n from fin.account where org_id = o1; if n < 10 then raise exception 'FAIL 3: cannot read when read-only'; end if;
  begin insert into fin.party (org_id, name) values (o1, 'Vendor B'); raise exception 'FAIL 3: wrote after trial';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; if sqlerrm not like '%read-only%' then raise; end if; end;
  begin update fin.account set name = 'x' where org_id = o1; raise exception 'FAIL 3: updated after trial';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- ------------------------------------------------------------ console and payment
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform fin.console_orgs(); raise exception 'FAIL 4: non-operator console'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform fin.billing_state(o1); raise exception 'FAIL 4: other org billing'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uop, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select count(*) from fin.console_orgs()) < 2 then raise exception 'FAIL 4: console_orgs'; end if;
  inv := fin.console_raise_invoice(o1);
  if (select amount_paise from fin.invoice where id = inv) <> 149900 then raise exception 'FAIL 4: invoice amount'; end if;
  begin perform fin.console_raise_invoice(o1); raise exception 'FAIL 4: second invoice'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform fin.console_extend_trial(o1, 5);
  if not fin.writable(o1) then raise exception 'FAIL 4: extend did not reopen'; end if;
  perform fin.console_suspend(o1, 'test');
  if fin.writable(o1) then raise exception 'FAIL 4: suspended but writable'; end if;
  perform fin.console_reactivate(o1);
  perform fin.console_record_payment(inv, 'bank_transfer', 'UTR123');
  begin perform fin.console_record_payment(inv, 'bank_transfer', 'UTR123'); raise exception 'FAIL 4: paid twice'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  begin update fin.billing_event set kind = 'suspended'; raise exception 'FAIL 4: history edited'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select status into v_status from core.subscription where org_id = o1 and product_code = 'finance';
  if v_status <> 'active' or not fin.writable(o1) then raise exception 'FAIL 4: payment did not activate (%)', v_status; end if;
  -- an online payment must work even when the organisation is read-only
  update core.subscription set current_period_end = now() - interval '30 days' where org_id = o1 and product_code = 'finance';
  if fin.writable(o1) then raise exception 'FAIL 4: lapsed period still writable'; end if;
  insert into fin.invoice (org_id, number, period_start, period_end, plan_code, quantity, unit_paise, amount_paise, due_on)
    values (o1, 'EFIN-TEST-1', date '2030-01-01', date '2030-01-31', 'fin_fees', 1, 149900, 149900, date '2030-01-08') returning id into inv;
  perform fin.record_online_payment(inv, 'pay_abc');
  if (select status from fin.invoice where id = inv) <> 'paid' or not fin.writable(o1) then raise exception 'FAIL 4: online payment'; end if;
  -- users cannot call the operator or server-only functions
  if has_function_privilege('authenticated', 'fin.signup_organisation(text,text,text,text)', 'execute')
     or has_function_privilege('authenticated', 'fin.record_online_payment(bigint,text)', 'execute')
     or has_function_privilege('anon', 'fin.console_orgs()', 'execute') then raise exception 'FAIL 4: grants'; end if;
  -- every table (including 0325's) still has its trail trigger and a write guard where it should
  if exists (select 1 from pg_class c where c.relnamespace = 'fin'::regnamespace and c.relkind = 'r' and not c.relispartition
      and c.relname not in ('audit_event', 'billing_event', 'state_ref', 'gst_rate_ref', 'tax_param', 'tds_section_ref', 'tds_flag_ref', 'tds_flag_meaning', 'tds_rate_ref', 'api_idem', 'api_key_log', 'gateway_hook')  -- 1067, 1077: logs written by the server only  -- 0344: api_idem is the 24 h idempotency cache (service role only, no trail in any product)
      and not exists (select 1 from pg_trigger g where g.tgrelid = c.oid and g.tgname in ('audit_change', 'audit_batch'))) then raise exception 'FAIL 5: a table lacks the trail'; end if;
  if exists (select 1 from pg_class c where c.relnamespace = 'fin'::regnamespace and c.relkind = 'r' and not c.relispartition
      and c.relname in ('account', 'party', 'voucher', 'journal_line', 'gl_entry', 'settings', 'role_grant', 'approval')
      and not exists (select 1 from pg_trigger g where g.tgrelid = c.oid and g.tgname = 'write_guard')) then raise exception 'FAIL 5: a table lacks the write guard'; end if;
end $$;

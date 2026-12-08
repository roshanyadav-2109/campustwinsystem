-- 0875 Console screens for settings that existed only in the database (Eternity team, console owners only).
--   core.account_rename(account, name, actor)      rename an institution account (the customer), audited
--   core.school_mark_test(school, test, actor)     mark an institution as test data (public.school.is_sample; it also allows the test
--                                                  payment gateway), audited. Needs the institution to exist; changes nothing else.
-- The third setting, one Finance per university campus (core.set_finance_layout, 0860), already has its function; the console calls it.
-- Both new functions are for the service role only (the console checks the owner first). Self-test: scripts/test-0875.sql. Idempotent.
begin;

create or replace function core.account_rename(p_account uuid, p_name text, p_actor_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_old text; v_name text := btrim(coalesce(p_name, ''));
begin
  if char_length(v_name) < 1 or char_length(v_name) > 200 then raise exception 'Give the account a name of 1 to 200 characters'; end if;
  select name into v_old from core.institution_account where id = p_account for update;
  if not found then raise exception 'Account not found'; end if;
  if v_old = v_name then return; end if;
  update core.institution_account set name = v_name where id = p_account;
  insert into core.audit_event (org_id, actor_email, action, entity, entity_id, data)
  values ((select o.id from core.organisation o where o.account_id = p_account order by o.created_at, o.id limit 1), p_actor_email,
          'account.renamed', 'institution_account', p_account::text, jsonb_build_object('from', v_old, 'to', v_name));
end $$;

create or replace function core.school_mark_test(p_school bigint, p_test boolean, p_actor_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_old boolean;
begin
  if p_test is null then raise exception 'Choose test data or not'; end if;
  select org_id, is_sample into v_org, v_old from public.school where id = p_school for update;
  if not found then raise exception 'Institution not found'; end if;
  if v_old = p_test then return; end if;
  update public.school set is_sample = p_test where id = p_school;
  insert into core.audit_event (org_id, actor_email, action, entity, entity_id, data)
  values (v_org, p_actor_email, 'school.test_data_set', 'school', p_school::text, jsonb_build_object('test', p_test));
end $$;

revoke all on function core.account_rename(uuid, text, text), core.school_mark_test(bigint, boolean, text) from public, anon, authenticated;
grant execute on function core.account_rename(uuid, text, text), core.school_mark_test(bigint, boolean, text) to service_role;

notify pgrst, 'reload schema';
commit;

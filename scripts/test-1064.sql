-- Self-test for 1064 (the main admin named at go-live is recognised). Rolled back by the runner; raises on failure.
do $$
declare v_acc uuid; v_c bigint; v_u uuid := gen_random_uuid();
begin
  select bc.id, bc.account_id into v_c, v_acc from billing.customer bc where bc.account_id is not null limit 1;
  if v_acc is null then raise notice '1064: no billing customer with an account to test on'; return; end if;
  insert into auth.users (id, email, aud, role) values (v_u, 'qa-1064-admin@example.com', 'authenticated', 'authenticated');
  update billing.customer set main_admin_email = 'QA-1064-admin@example.com' where id = v_c;
  update core.institution_account set main_admin_user_id = null where id = v_acc;
  delete from core.account_co_admin where account_id = v_acc;
  perform set_config('request.jwt.claims', json_build_object('sub', v_u, 'role', 'authenticated')::text, true);
  assert core.account_main_admin(v_acc), 'the go-live email is not the main admin';
  perform set_config('request.jwt.claims', '', true);
  assert core.main_admin_claim(v_u) >= 1, 'claim did not link the login';
  assert (select main_admin_user_id from core.institution_account where id = v_acc) = v_u, 'login not stamped';
  assert not has_function_privilege('authenticated', 'core.main_admin_claim(uuid)', 'execute'), 'claim open to users';
end $$;

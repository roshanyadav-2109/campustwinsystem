-- 0382 blocked every password sign-up; 0383 replaces the block with the rule (see test-0383.sql for the full cases).
-- Here: a fresh email may sign up and is created unproven; a plain login is untouched. Run after 0383.
do $$ declare v uuid := gen_random_uuid(); begin
  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, created_at, updated_at)
  values (v, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'probe-0382@example.test', '{"pw_signup":true}'::jsonb, now(), now());
  if (select raw_app_meta_data ->> 'email_proven' from auth.users where id = v) is distinct from 'false' then raise exception 'FAIL: pw_signup login not unproven'; end if;
  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, created_at, updated_at)
  values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'probe2-0382@example.test', '{}'::jsonb, now(), now());
  raise notice 'test-0382 OK';
end $$;

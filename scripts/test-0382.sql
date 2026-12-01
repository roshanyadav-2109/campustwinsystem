do $$ begin
  begin
    insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, created_at, updated_at)
    values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'probe-0382@example.test', '{"pw_signup":true}'::jsonb, now(), now());
    raise exception 'FAIL: pw_signup insert allowed';
  exception when sqlstate 'P0001' then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, created_at, updated_at)
  values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'probe2-0382@example.test', '{}'::jsonb, now(), now());
  raise notice 'test-0382 OK';
end $$;

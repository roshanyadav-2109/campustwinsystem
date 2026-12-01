-- Self-test for 0374 (stored-file delete queue). python scripts/dry-run.py supabase/migrations/0363_alum_profile_directory.sql supabase/migrations/0364_alum_verification_import.sql supabase/migrations/0374_alum_file_purge.sql scripts/test-0374.sql
do $$
declare uo uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); ma bigint; k text; keys text[];
begin
  insert into auth.users (id, email, aud, role) values (uo, 'qa-alumb3-o@example.com', 'authenticated', 'authenticated'), (ua, 'qa-alumb3-a@example.com', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o1, 'Sample — alumni B3'), (o2, 'Sample — alumni B3 other');
  insert into core.subscription (org_id, product_code, status) values (o1, 'alumni', 'active'), (o2, 'alumni', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o1, uo, 'owner', 'active');
  insert into alum.settings (org_id, display_name) values (o1, 'x'), (o2, 'y');
  insert into alum.member (org_id, full_name, email, batch_year, status, user_id) values (o1, 'Asha', 'qa-alumb3-a@example.com', 2015, 'verified', ua) returning id into ma;
  k := 'alumni/' || o1 || '/photo/' || ma || '/old.jpg';
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform alum.queue_file_delete(o1, k, 'down');
  perform alum.queue_file_delete(o1, 'alumni/' || o2 || '/photo/1/other.jpg', 'x');
  if alum.pending_purge(o1) <> '{}' then raise exception 'FAIL 1: member can list the queue'; end if;
  reset role; perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  if (select count(*) from alum.file_purge) <> 1 then raise exception 'FAIL 1: queue holds % rows', (select count(*) from alum.file_purge); end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  keys := alum.pending_purge(o1);
  if keys <> array[k] then raise exception 'FAIL 2: office cannot list the queue'; end if;
  perform alum.finish_purge(o1, '{}', array[k], 'still down');
  if alum.pending_purge(o1) <> '{}' then raise exception 'FAIL 2: no wait after a failed try'; end if;
  perform alum.finish_purge(o1, array[k], '{}');
  reset role; perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  if exists (select 1 from alum.file_purge) then raise exception 'FAIL 2: done key not removed'; end if;
  if has_table_privilege('authenticated', 'alum.file_purge', 'select') then raise exception 'FAIL 3: queue readable by users'; end if;
end $$;

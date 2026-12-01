-- python scripts/dry-run.py supabase/migrations/0363_alum_profile_directory.sql supabase/migrations/0364_alum_verification_import.sql supabase/migrations/0364c_alum_demo_b.sql scripts/test-0364c.sql
do $$
declare o1 uuid := gen_random_uuid();
begin
  insert into core.organisation (id, name) values (o1, 'Sample — alumni B5');
  insert into core.subscription (org_id, product_code, status) values (o1, 'alumni', 'active');
  insert into alum.settings (org_id, display_name) values (o1, 'x');
  perform alum.demo_extend_b(o1, '{}'::jsonb);
  perform alum.demo_extend_b(o1, '{}'::jsonb);
  if (select count(*) from alum.member where org_id = o1 and status = 'pending') <> 2 then raise exception 'FAIL 1: pending demo rows'; end if;
  if (select count(*) from alum.member where org_id = o1) <> 5 then raise exception 'FAIL 1: not idempotent (% rows)', (select count(*) from alum.member where org_id = o1); end if;
  if not exists (select 1 from alum.claim where org_id = o1) then raise exception 'FAIL 2: claim'; end if;
end $$;

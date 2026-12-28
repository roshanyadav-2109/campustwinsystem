-- Self-test for 1168 (colleagues' photos). Rolled back.
begin;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true); perform set_config('adm.wok', '', true); end $$;
do $$
declare u uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); o uuid;
begin
  insert into auth.users (id, email, aud, role, raw_user_meta_data) values (u, 'admissions@qa1168.example.org', 'authenticated', 'authenticated', '{"avatar_url":"javascript:x"}'),
    (uc, 'counsellor@qa1168.example.org', 'authenticated', 'authenticated', '{"avatar_url":"https://lh3.googleusercontent.com/a/x"}'), (ux, 'admissions@qa1168b.example.org', 'authenticated', 'authenticated', '{}');
  o := adm.signup_organisation('QA 1168 College', 'college', 'admissions@qa1168.example.org'); perform adm.signup_organisation('QA 1168 Other', 'college', 'admissions@qa1168b.example.org');
  insert into core.official_domain (account_id, domain) values (core.account_of_org(o), 'qa1168.example.org');
  perform pg_temp.as_user(u); perform adm.grant_role(o, 'counsellor@qa1168.example.org', 'counsellor', '{}');
  if (select array_agg(user_id) from adm.staff_photos(o)) is distinct from array[uc] then raise exception 'FAIL 1: only colleagues with a real photo address'; end if;
  perform pg_temp.as_user(ux);
  if exists (select 1 from adm.staff_photos(o)) then raise exception 'FAIL 2: another college sees them'; end if;
  raise notice '1168 ok';
end $$;
rollback;

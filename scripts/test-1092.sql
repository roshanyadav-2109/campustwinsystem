-- Self-test for 1092 (letterhead for the printed list of meetings): given to people of the help desk, never to outsiders or another institution. Rolled back.
begin;
create function pg_temp.act(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform set_config('request.headers', '{}', true);
  perform set_config('role', 'authenticated', true);
end $$;
create function pg_temp.su() returns void language plpgsql as $$
begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '{}', true); end $$;
create function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;

do $$
declare o1 uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, aud, role) values (ua, 'qa-lh-member@example.com', 'authenticated', 'authenticated'), (ux, 'qa-lh-outsider@example.com', 'authenticated', 'authenticated');
  insert into core.organisation (id, name, address) values (o1, 'Sample - QA 1092', 'Sample street');
  insert into core.subscription (org_id, product_code, status) values (o1, 'desk', 'active');
  insert into desk.role_grant (org_id, user_id, role) values (o1, ua, 'committee_member');
  perform pg_temp.act(ua);
  if desk.meeting_letterhead(o1) ->> 'name' <> 'Sample - QA 1092' or desk.meeting_letterhead(o1) ->> 'address' <> 'Sample street' then raise exception 'FAIL: wrong letterhead'; end if;
  perform pg_temp.su();
  perform pg_temp.act(ux);
  if desk.meeting_letterhead(o1) is not null then raise exception 'FAIL: an outsider reads it'; end if;
  perform pg_temp.su();
end $$;
rollback;

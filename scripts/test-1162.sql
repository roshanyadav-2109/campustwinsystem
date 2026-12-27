-- 1162: an institution on Gmail lists its exact address
do $$
declare a uuid; o uuid; m text; r text; own text := 't1162.school@gmail.com'; u uuid; j jsonb;
begin
  select o1.account_id, o1.id into a, o from core.organisation o1 where o1.account_id is not null limit 1;
  select u1.id into u from auth.users u1 limit 1;
  assert core._official_domains_apply(a, o, array['gmail.com'], null, 't', 'test') like '%open to everybody%', 'whole gmail refused';
  assert core._official_domains_apply(a, o, array['com'], null, 't', 'test') is not null, 'bare suffix refused';
  assert core._official_domains_apply(a, o, array['bad address@gmail.com'], null, 't', 'test') is not null, 'bad address refused';
  r := core._official_domains_apply(a, o, array[' T1162.School@Gmail.com ', '@college-1162.edu'], null, 't', 'test');
  assert r is null, coalesce(r, '');
  assert core._email_official(a, 'T1162.school@gmail.com'), 'the listed address passes';
  assert not core._email_official(a, 'other@gmail.com'), 'another gmail does not';
  assert not core._email_official(a, 'x@t1162.school@gmail.com'), 'no trick with two @';
  assert core._email_official(a, 'office@college-1162.edu') and not core._email_official(a, 'office@sub.college-1162.edu'), 'domains as before';
  assert not core._email_official(a, '') and not core._email_official(a, null), 'nothing given';
  assert desk._official_email(o, own) and not desk._official_email(o, 'other@gmail.com'), 'Desk follows';
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true);
  assert core._official_gate(a, own) is null, 'an office role on the listed address';
  assert core._official_gate(a, 'other@gmail.com') is not null, 'an office role on another gmail is refused';
  perform set_config('request.jwt.claims', '', true);
  begin insert into core.official_domain (account_id, domain) values (a, 'gmail.com'); raise exception 'table took gmail.com';
  exception when check_violation then null; end;
  raise notice 'TEST 1162 PASSED';
end $$;

-- Self-test for 0485 on Westbridge North (14). Rolled back: the librarian marks only the library; the office marks all.
begin;
insert into core.official_domain (account_id, domain) select distinct core.account_of_school(x), 'example.com' from unnest(array[8, 11, 14]) x where core.account_of_school(x) is not null on conflict do nothing;  -- fixture: the official-email rule (0988)
do $$ declare ou uuid := gen_random_uuid(); lu uuid := gen_random_uuid(); v_o bigint; v_l bigint; a bigint[]; n int;
begin
  insert into auth.users (id, email, aud, role) values (ou, 'qa-cmd-o@example.com', 'authenticated', 'authenticated'), (lu, 'qa-cmd-l@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA CMD Office', 'qa-cmd-o@example.com', 'office') returning id into v_o;
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA CMD Librarian', 'qa-cmd-l@example.com', 'support') returning id into v_l;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ou, 'staff', 'QA CMD Office', 14, v_o), (lu, 'staff', 'QA CMD Librarian', 14, v_l);
  insert into public.staff_position (school_id, staff_id, title_id, starts_on)
    select 14, v_l, t.id, current_date - 1 from public.position_title t where t.school_id = 14 and t.access_type = 'librarian' order by t.id limit 1;
  perform app.seed_clearance_depts(14);
  select count(*) into n from acad.clearance_dept d where d.school_id = 14 and d.active and app._clr_home(d.source, d.school_id) = 'campustwin';  -- 0945: hostel, mess, transport are marked in Operations
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  a := public.clearance_my_depts(); if cardinality(a) <> n then raise exception 'FAIL office marks % of %', cardinality(a), n; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', lu, 'role', 'authenticated')::text, true); set local role authenticated;
  a := public.clearance_my_depts();
  if cardinality(a) <> 1 or a[1] <> (select id from acad.clearance_dept where school_id = 14 and code = 'library') then raise exception 'FAIL librarian marks %', a; end if;
  reset role;
  raise notice 'test-0485 OK';
end $$;
rollback;

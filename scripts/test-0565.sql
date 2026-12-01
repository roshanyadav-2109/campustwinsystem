-- Self-test for 0565 (+ the console path as service_role). Rolled-back dry run; raises on failure.
do $$
declare v_acc uuid; v_user auth.users; v_org uuid; u uuid := gen_random_uuid(); oa uuid; ob uuid; w uuid; n int;
begin
  -- Placement can be added to a CampusTwin college account (core kind is 'school', the campus says college)
  select o.account_id into v_acc from public.school s join core.organisation o on o.id = s.org_id
   where s.institution_type = 'college' and s.university_id is null and not core.account_subscribed(o.account_id, 'placement') limit 1;
  if v_acc is not null then
    select au.* into v_user from core.membership m join core.organisation o on o.id = m.org_id join auth.users au on au.id = m.user_id
     where o.account_id = v_acc and m.status = 'active' and not core.login_unproven(au.raw_app_meta_data) limit 1;
    v_org := core.account_add_product(v_acc, 'placement', v_user.email, 'qa@example.com');
    if core.account_of_org(v_org) <> v_acc or (select kind from core.organisation where id = v_org) <> 'college' then raise exception 'FAIL: placement on a college'; end if;
  end if;

  -- a demo org rebuilt with a new id returns to its demo owner's pinned account at housekeeping
  insert into auth.users (id, email, aud, role) values (u, 'owner@qa-demo.example.test', 'authenticated', 'authenticated');
  insert into core.organisation (name, kind) values ('QA Demo Home', 'school') returning id into w;
  insert into core.organisation (name, kind) values ('QA Demo Trust', 'trust') returning id into oa;
  insert into core.membership (org_id, user_id, role) values (oa, u, 'owner');
  perform core.account_move_org(oa, core.account_of_org(w), 'qa');
  insert into core.organisation (name, kind) values ('QA Demo Sister', 'school') returning id into ob;
  insert into core.membership (org_id, user_id, role) values (ob, u, 'owner');
  if core.account_of_org(ob) = core.account_of_org(w) then raise exception 'FAIL: grouped before housekeeping'; end if;
  perform core.link_housekeeping();
  if core.account_of_org(ob) <> core.account_of_org(w) then raise exception 'FAIL: demo sister not regrouped'; end if;
  raise notice 'test-0565 part 1 OK';
end $$;

-- the console path: service_role reads the account tables and runs the audited tools
set local role service_role;
do $$
declare a1 uuid; a2 uuid; n int;
begin
  select count(*) into n from core.account_subscription;
  select count(*) into n from core.link_setting;
  select count(*) into n from core.link_event;
  select count(*) into n from core.institution_account;
  select id into a1 from core.institution_account order by created_at limit 1;
  perform core.link_event_retry(-1, 'qa@example.com');
  raise notice 'test-0565 service_role reads OK';
end $$;
reset role;
do $$
declare o1 uuid; o2 uuid; a1 uuid; a2 uuid;
begin
  insert into core.organisation (name, kind) values ('QA SR One', 'school') returning id into o1;
  insert into core.organisation (name, kind) values ('QA SR Two', 'school') returning id into o2;
  a1 := core.account_of_org(o1); a2 := core.account_of_org(o2);
  perform set_config('qa.a1', a1::text, true); perform set_config('qa.a2', a2::text, true); perform set_config('qa.o2', o2::text, true);
end $$;
set local role service_role;
do $$
begin
  perform core.account_merge(current_setting('qa.a1')::uuid, current_setting('qa.a2')::uuid, 'qa@example.com');
end $$;
reset role;
do $$
begin
  if core.account_of_org(current_setting('qa.o2')::uuid) <> current_setting('qa.a1')::uuid then raise exception 'FAIL: service_role merge'; end if;
  raise notice 'test-0565 OK';
end $$;

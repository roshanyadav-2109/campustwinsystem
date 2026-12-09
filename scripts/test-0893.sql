-- Self-test for 0893 (campus-limited roles, Desk). Rolled-back dry run; raises on failure.
-- One help desk serving two campuses (no teams, team scoping off). Tickets: one picked for campus one, one for campus two, one
-- with no campus, one for campus two assigned to the limited agent, one from a campus-two student (campus from the requester).
-- The agent limited to campus one sees the campus-one ticket and the one assigned to them; an unlimited agent sees all five;
-- the limited agent cannot change another campus's ticket even outside the row rules; a single-campus desk fills the campus.
do $t$
declare o uuid := gen_random_uuid(); l uuid := gen_random_uuid(); x uuid := gen_random_uuid();
        s1 bigint; s2 bigint; s3 bigint; so1 uuid; so2 uuid; so3 uuid; a1 uuid; a2 uuid; d uuid; d3 uuid; stu bigint;
        t1 bigint; t2 bigint; t3 bigint; t4 bigint; t5 bigint; t6 bigint; v bigint[]; n int;
begin
  insert into auth.users (id, email, aud, role) values
    (o, 'qa-dl-893-o-' || o || '@example.com', 'authenticated', 'authenticated'),
    (l, 'qa-dl-893-l-' || l || '@example.com', 'authenticated', 'authenticated'),
    (x, 'qa-dl-893-x-' || x || '@example.com', 'authenticated', 'authenticated');
  insert into public.school (name, slug, is_sample) values ('QA Desk One', 'qa-dl-893-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into s1, so1;
  insert into public.school (name, slug, is_sample) values ('QA Desk Two', 'qa-dl-893-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into s2, so2;
  insert into public.school (name, slug, is_sample) values ('QA Desk Alone', 'qa-dl-893-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into s3, so3;
  a1 := core.account_of_org(so1); a2 := core.account_of_org(so2);
  perform core.account_merge(a1, a2, 'qa@example.com');
  d := desk.signup_organisation('QA Desk Central 893', 'school', 'qa-dl-893-o-' || o || '@example.com');
  perform core.account_move_org(d, a1, 'qa@example.com');
  insert into desk.settings (org_id, display_name) values (d, 'QA Desk Central 893') on conflict (org_id) do nothing;
  insert into core.campus_link (account_id, school_id, product, target_org, confirmed) values (a1, s1, 'desk', d, true), (a1, s2, 'desk', d, true)
  on conflict (school_id, product) do update set target_org = excluded.target_org, confirmed = true, account_id = excluded.account_id;
  insert into desk.role_grant (org_id, user_id, role, campuses) values (d, l, 'agent', array[s1]), (d, x, 'agent', '{}');
  select st.id into stu from public.student st where st.school_id = s2 limit 1;
  if stu is null then
    insert into public.student (school_id, full_name, admission_no) values (s2, 'QA Student 893', 'QA893') returning id into stu;
  end if;

  insert into desk.ticket (org_id, subject, description, requester_name, campus_id) values (d, 'One', 'd', 'R', s1) returning id into t1;
  insert into desk.ticket (org_id, subject, description, requester_name, campus_id) values (d, 'Two', 'd', 'R', s2) returning id into t2;
  insert into desk.ticket (org_id, subject, description, requester_name) values (d, 'None', 'd', 'R') returning id into t3;
  insert into desk.ticket (org_id, subject, description, requester_name, campus_id, assignee_id) values (d, 'Mine', 'd', 'R', s2, l) returning id into t4;
  insert into desk.ticket (org_id, subject, description, requester_name, requester_person_ref) values (d, 'Student', 'd', 'R', 'campustwin:student:' || stu) returning id into t5;
  if (select campus_id from desk.ticket where id = t3) is not null then raise exception '0893: a campus was guessed'; end if;
  if (select campus_id from desk.ticket where id = t5) is distinct from s2 then raise exception '0893: requester campus not used'; end if;
  if (select campus_ref from desk.ticket where id = t1) is null then raise exception '0893: campus name not shown'; end if;
  begin
    insert into desk.ticket (org_id, subject, description, requester_name, campus_id) values (d, 'Bad', 'd', 'R', s3) returning id into t6;
    if (select campus_id from desk.ticket where id = t6) is not null then raise exception '0893: a campus the desk does not serve was kept'; end if;
  end;

  -- limited agent
  perform set_config('request.jwt.claims', json_build_object('sub', l, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
  select array_agg(id order by id) into v from desk.ticket where org_id = d;
  execute 'reset role';
  if v is distinct from (select array_agg(z order by z) from unnest(array[t1, t4]) z) then raise exception '0893: limited agent sees % (want %, %)', v, t1, t4; end if;
  begin
    update desk.ticket set priority = 'high' where id = t2;
    raise exception '0893: limited agent changed another campus''s ticket';
  exception when raise_exception then
    if sqlerrm like '0893:%' then raise; end if;
  end;
  update desk.ticket set priority = 'high' where id = t1;
  if jsonb_array_length(desk.campus_choices(d)) <> 1 then raise exception '0893: limited agent offered other campuses'; end if;

  -- unlimited agent
  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from desk.ticket where org_id = d;
  execute 'reset role';
  if n < 5 then raise exception '0893: unlimited agent sees % of 5+', n; end if;
  if jsonb_array_length(desk.campus_choices(d)) <> 2 then raise exception '0893: choices wrong'; end if;

  -- a help desk of one campus fills it in
  perform set_config('request.jwt.claims', '{}', true);
  d3 := desk.signup_organisation('QA Desk Alone 893', 'school', 'qa-dl-893-o-' || o || '@example.com');
  perform core.account_move_org(d3, core.account_of_org(so3), 'qa@example.com');
  insert into desk.settings (org_id, display_name) values (d3, 'QA Desk Alone 893') on conflict (org_id) do nothing;
  insert into core.campus_link (account_id, school_id, product, target_org, confirmed) values (core.account_of_org(so3), s3, 'desk', d3, true)
  on conflict (school_id, product) do update set target_org = excluded.target_org, confirmed = true, account_id = excluded.account_id;
  insert into desk.ticket (org_id, subject, description, requester_name) values (d3, 'Alone', 'd', 'R') returning id into t6;
  if (select campus_id from desk.ticket where id = t6) is distinct from s3 then raise exception '0893: single campus not filled'; end if;
  raise notice '0893 ok';
end $t$;

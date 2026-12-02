-- Self-test for 0574 (graduates CampusTwin -> Alumni, student consent for contact). Rolled back; raises on failure.
do $$
declare v_acc uuid; v_alum uuid; a bigint; b bigint; c bigint; g bigint; v_gu uuid; v_n int; v_t text; v_x uuid; v_xn int; m jsonb;
begin
  select o.account_id into v_acc from public.school s join core.organisation o on o.id = s.org_id where s.id = 14;
  select org_id into v_alum from alum.demo_site limit 1;
  if core.account_of_org(v_alum) <> v_acc then raise exception 'SETUP: run scripts/demo-link-combo.mjs first'; end if;
  perform set_config('request.jwt.claims', '', true);
  delete from core.link_setting where account_id = v_acc and link_key = 'campustwin_alumni_graduates';
  select id into a from public.student where school_id = 16 and status = 'active' order by id limit 1;
  select id into b from public.student where school_id = 16 and status = 'active' and id > a order by id limit 1;
  select id into c from public.student where school_id = 16 and status = 'active' and id > b order by id limit 1;
  update public.student set email = 'qa-0574-a@example.com', phone = '9100000001' where id = a;
  update public.student set email = 'qa-0574-b@example.com', phone = '9100000002' where id = b;
  insert into acad.student_alumni_share (student_id, school_id, share_email) values (a, 16, true);

  -- off: nothing flows
  update public.student set status = 'alumni', left_on = current_date where id = c;
  perform core.link_dispatch(200);
  if exists (select 1 from alum.member where org_id = v_alum and source_product = 'campustwin' and source_ref = c::text) then raise exception 'FAIL: flowed while off'; end if;
  if core.link_graduates_send(v_acc) <> 0 then raise exception 'FAIL: backfill while off'; end if;

  -- on (office verifies): graduates arrive pending, contact only when allowed; once
  insert into core.link_setting (account_id, link_key, enabled, settings) values (v_acc, 'campustwin_alumni_graduates', true, '{"college_source": "any"}');  -- 0616: students here graduate without a convocation
  update public.student set status = 'alumni', left_on = current_date where id in (a, b);
  perform core.link_dispatch(200); perform core.link_dispatch(200);
  select count(*) into v_n from alum.member where org_id = v_alum and source_product = 'campustwin' and source_ref in (a::text, b::text);
  if v_n <> 2 then raise exception 'FAIL: % alumni records', v_n; end if;
  if exists (select 1 from alum.member where org_id = v_alum and source_product = 'campustwin' and source_ref in (a::text, b::text) and status <> 'pending') then raise exception 'FAIL: not pending'; end if;
  if (select email from alum.member where org_id = v_alum and source_ref = a::text) <> 'qa-0574-a@example.com' then raise exception 'FAIL: allowed email missing'; end if;
  if (select (email, phone) from alum.member where org_id = v_alum and source_ref = b::text) is distinct from (null::text, null::text) then raise exception 'FAIL: contact sent without consent'; end if;
  if (select phone from alum.member where org_id = v_alum and source_ref = a::text) is not null then raise exception 'FAIL: phone sent without consent'; end if;
  if (select batch_year from alum.member where org_id = v_alum and source_ref = a::text) <> extract(year from current_date) then raise exception 'FAIL: batch year'; end if;

  -- backfill picks up the one graduated while off; re-sending does not duplicate or verify
  if core.link_graduates_send(v_acc) < 1 then raise exception 'FAIL: backfill sent nothing'; end if;
  perform core.link_dispatch(200);
  select count(*) into v_n from alum.member where org_id = v_alum and source_product = 'campustwin';
  if v_n < 3 or exists (select 1 from alum.member where org_id = v_alum and source_product = 'campustwin' group by source_ref having count(*) > 1) then raise exception 'FAIL: backfill count %', v_n; end if;
  if exists (select 1 from alum.member where org_id = v_alum and source_ref in (a::text, b::text) and status <> 'pending') then raise exception 'FAIL: re-send verified pending records'; end if;

  -- "auto": accepted as institution records
  update core.link_setting set settings = '{"verify": "auto", "college_source": "any"}' where account_id = v_acc and link_key = 'campustwin_alumni_graduates';
  select id into g from public.student where school_id = 16 and status = 'active' order by id limit 1;
  update public.student set status = 'alumni', left_on = current_date where id = g;
  perform core.link_dispatch(200);
  if (select (status, verified_via) from alum.member where org_id = v_alum and source_ref = g::text) is distinct from ('verified'::text, 'institution_record'::text) then
    raise exception 'FAIL: auto verify';
  end if;

  -- the student's own choice: a graduate allows email later, Alumni gets it
  select u.id, p.student_id into v_gu, g from auth.users u join public.person_membership p on p.user_id = u.id and p.role = 'student'
   where lower(u.email) = 'graduate@westbridge.kv.demo' limit 1;
  if v_gu is not null then
    update public.student set status = 'alumni', left_on = current_date, email = 'qa-0574-g@example.com' where id = g;
    perform core.link_dispatch(200);
    perform set_config('request.jwt.claims', json_build_object('sub', v_gu, 'role', 'authenticated')::text, true);
    m := public.my_alumni_share();
    if not (m ->> 'student')::boolean or not (m ->> 'on')::boolean then raise exception 'FAIL: my_alumni_share %', m; end if;
    v_t := public.set_my_alumni_share(true, false);
    if v_t is not null then raise exception 'FAIL: set share: %', v_t; end if;
    perform set_config('request.jwt.claims', '', true);
    perform core.link_dispatch(200);
    if (select email from alum.member where org_id = v_alum and source_ref = g::text) is distinct from 'qa-0574-g@example.com' then raise exception 'FAIL: consent change did not flow'; end if;
  end if;

  -- roles: staff cannot set a student's choice; internal functions closed
  select id into v_gu from auth.users where lower(email) = 'erp@westbridge.kv.demo';
  perform set_config('request.jwt.claims', json_build_object('sub', v_gu, 'role', 'authenticated')::text, true);
  if (public.my_alumni_share() ->> 'student')::boolean then raise exception 'FAIL: staff seen as student'; end if;
  if public.set_my_alumni_share(true, true) is null then raise exception 'FAIL: staff set a share'; end if;
  perform set_config('request.jwt.claims', '', true);
  if has_function_privilege('authenticated', 'alum.link_take_graduates(uuid, jsonb, boolean)', 'execute') then raise exception 'FAIL: wrapper exposed'; end if;

  -- isolation: another institution's alumni org gets nothing
  insert into auth.users (id, email, aud, role) values (gen_random_uuid(), 'qa-0574-x@example.com', 'authenticated', 'authenticated');
  v_x := alum.signup_organisation('QA 0574 Elsewhere', 'college', 'qa-0574-x@example.com');
  if exists (select 1 from alum.member where org_id = v_x and source_product = 'campustwin') then raise exception 'FAIL: foreign alumni org touched'; end if;

  -- off: graduates stop flowing
  update core.link_setting set enabled = false where account_id = v_acc and link_key = 'campustwin_alumni_graduates';
  select id into g from public.student where school_id = 16 and status = 'active' order by id limit 1;
  update public.student set status = 'alumni' where id = g;
  perform core.link_dispatch(200);
  if exists (select 1 from alum.member where org_id = v_alum and source_ref = g::text) then raise exception 'FAIL: flowed while off'; end if;
  raise notice 'test-0574 OK';
end $$;

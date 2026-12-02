-- Self-test for 0615 (alumni contact: minors wait until 18; withdrawn consent clears what CampusTwin sent). Rolled back; raises on failure.
do $$
declare v_acc uuid; v_alum uuid; a bigint; b bigint; c bigint; r jsonb;
begin
  select o.account_id into v_acc from public.school s join core.organisation o on o.id = s.org_id where s.id = 14;
  select org_id into v_alum from alum.demo_site limit 1;
  if core.account_of_org(v_alum) <> v_acc then raise exception 'SETUP: run scripts/demo-link-combo.mjs first'; end if;
  perform set_config('request.jwt.claims', '', true);
  insert into core.link_setting (account_id, link_key, enabled, settings) values (v_acc, 'campustwin_alumni_graduates', true, '{"college_source": "any"}')
    on conflict (account_id, link_key) do update set enabled = true, settings = '{"college_source": "any"}';
  select id into a from public.student where school_id = 16 and status = 'active' order by id limit 1;
  select id into b from public.student where school_id = 16 and status = 'active' and id > a order by id limit 1;
  select id into c from public.student where school_id = 16 and status = 'active' and id > b order by id limit 1;
  update public.student set email = 'qa-0615-a@example.com', phone = '9100000615', dob = current_date - interval '22 years' where id = a;
  update public.student set email = 'qa-0615-b@example.com', phone = '9100000616', dob = (current_date - interval '17 years')::date where id = b;
  update public.student set email = 'qa-0615-c@example.com', dob = current_date - interval '22 years' where id = c;
  insert into acad.student_alumni_share (student_id, school_id, share_email, share_phone) values (a, 16, true, true), (b, 16, true, true), (c, 16, true, false)
    on conflict (student_id) do update set share_email = excluded.share_email, share_phone = excluded.share_phone;
  update public.student set status = 'alumni', left_on = current_date where id in (a, b, c);
  perform core.link_dispatch(200);
  -- adult who shares: sent; minor who shares: not yet
  if (select (email, phone) from alum.member where org_id = v_alum and source_ref = a::text) is distinct from ('qa-0615-a@example.com'::text, '9100000615'::text) then raise exception 'FAIL: adult contact'; end if;
  if (select (email, phone) from alum.member where org_id = v_alum and source_ref = b::text) is distinct from (null::text, null::text) then raise exception 'FAIL: minor contact sent'; end if;
  -- the minor turns 18 today: the daily job sends the contact
  update public.student set dob = (current_date - interval '18 years')::date where id = b;
  if core.link_graduates_turned_18() < 1 then raise exception 'FAIL: turned-18 job sent nothing'; end if;
  perform core.link_dispatch(200);
  if (select email from alum.member where org_id = v_alum and source_ref = b::text) is distinct from 'qa-0615-b@example.com' then raise exception 'FAIL: contact not sent at 18'; end if;
  -- c claims the record (signs in); then a and c withdraw consent
  update alum.member set user_id = (select id from auth.users order by created_at limit 1) where org_id = v_alum and source_ref = c::text;
  update acad.student_alumni_share set share_email = false, share_phone = false where student_id in (a, c);
  perform core.link_students_emit(16, array[a, c], 'students.graduated', 'consent');
  perform core.link_dispatch(200);
  if (select (email, phone) from alum.member where org_id = v_alum and source_ref = a::text) is distinct from (null::text, null::text) then raise exception 'FAIL: withdrawn contact kept'; end if;
  if (select email from alum.member where org_id = v_alum and source_ref = c::text) is distinct from 'qa-0615-c@example.com' then raise exception 'FAIL: claimed member lost its email'; end if;
  -- the contact itself never travels to ask for the clear-out
  r := public.link_graduate_rows(16, array[a]);
  if r::text like '%qa-0615-a@example.com%' then raise exception 'FAIL: withdrawn email in payload'; end if;
  raise notice 'test-0615 OK';
end $$;

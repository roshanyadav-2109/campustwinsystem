-- Self-test for 0885 (central organisations, no guessing, campus link before the account setting). Rolled-back dry run.
do $t$
declare
  u uuid := gen_random_uuid(); em text := 'qa-885-' || gen_random_uuid() || '@example.com';
  s1 bigint; s2 bigint; s3 bigint; o1 uuid; o2 uuid; o3 uuid; a uuid; d1 uuid; d2 uuid; h1 uuid; r record; ok boolean;
begin
  if to_regclass('core.campus_link_target') is not null or to_regclass('core.group_member_link_target') is not null then
    raise exception '0885: one-campus-per-organisation rule still there'; end if;
  if position('group by x.org_id' in pg_get_functiondef('hr._group_data(bigint, uuid[])'::regprocedure)) = 0
     or position('group by x.org_id' in pg_get_functiondef('desk._group_data(bigint, uuid[])'::regprocedure)) = 0 then
    raise exception '0885: group views count a central organisation more than once'; end if;
  if position('campus_org_pick' in pg_get_functiondef('hr.link_ct_staff(core.link_event)'::regprocedure)) = 0
     or position('campus_org_pick' in pg_get_functiondef('alum.link_ct_graduates(core.link_event)'::regprocedure)) = 0 then
    raise exception '0885: link handlers still guess'; end if;

  insert into auth.users (id, email, aud, role) values (u, em, 'authenticated', 'authenticated');
  insert into public.school (name, slug, is_sample) values ('QA 885 One', 'qa-885-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into s1, o1;
  insert into public.school (name, slug, is_sample) values ('QA 885 Two', 'qa-885-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into s2, o2;
  insert into public.school (name, slug, is_sample) values ('QA 885 Three', 'qa-885-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into s3, o3;
  a := core.account_of_org(o1);
  perform core.account_merge(a, core.account_of_org(o2), 'qa@example.com');
  perform core.account_merge(a, core.account_of_org(o3), 'qa@example.com');
  d1 := desk.signup_organisation('QA 885 Central Desk', 'school', em);
  d2 := desk.signup_organisation('QA 885 Desk Three', 'school', em);
  h1 := core.signup_organisation('QA 885 HR Three', 'school', null, em);
  perform core.account_move_org(d1, a, 'qa@example.com');
  perform core.account_move_org(d2, a, 'qa@example.com');
  perform core.account_move_org(h1, a, 'qa@example.com');

  -- one central Desk for campuses one and two
  perform core._campus_link_apply(a, s1, 'desk', d1);
  if core._campus_link_apply(a, s2, 'desk', d1) is not null then raise exception '0885: central organisation refused'; end if;
  if core.campus_org_pref(a, 'desk', s2) is distinct from d1 or core.org_campus(a, d1) is not null then raise exception '0885: central organisation wrong'; end if;

  -- campus three is not linked and there are two Desk organisations: no guess
  ok := false;
  begin perform core.campus_org_pick(a, 'desk', s3); exception when others then ok := sqlerrm like '%Campus links%'; end;
  if not ok then raise exception '0885: unlinked campus was given a Desk organisation'; end if;
  -- the account-wide setting is the default for unlinked campuses, a campus link wins over it
  if core.campus_org_pick(a, 'desk', s3, d2::text) is distinct from d2 then raise exception '0885: account setting not used for an unlinked campus'; end if;
  if core.campus_org_pick(a, 'desk', s1, d2::text) is distinct from d1 then raise exception '0885: account setting beat the campus link'; end if;

  -- Desk requests from HR of campus three: not linked, never the oldest Desk
  insert into core.link_setting (account_id, link_key, enabled) values (a, 'desk_hr_requests', true) on conflict (account_id, link_key) do update set enabled = true;
  perform core._campus_link_apply(a, s3, 'hr', h1);
  select * into r from core.desk_req_ctx('hr', h1);
  if r.link_on or r.desk_org is not null or not core.desk_req_unlinked('hr', h1) then raise exception '0885: Desk inbox guessed %', r.desk_org; end if;
  perform core._campus_link_apply(a, s3, 'desk', d2);
  select * into r from core.desk_req_ctx('hr', h1);
  if not r.link_on or r.desk_org is distinct from d2 then raise exception '0885: linked campus not routed'; end if;
  raise notice '0885: ok';
end $t$;

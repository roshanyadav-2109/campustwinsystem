-- Self-test for 0872 (links choose the organisation of the campus). Rolled-back dry run; raises on failure.
do $$
declare
  u uuid := gen_random_uuid();
  s1 bigint; s2 bigint; a1 uuid; a2 uuid; o1 uuid; o2 uuid;
  d1 uuid; d2 uuid; d_hq uuid; h1 uuid; r record; p jsonb; v_n int;
begin
  insert into auth.users (id, email, aud, role) values (u, 'qa-campus-org@example.com', 'authenticated', 'authenticated');
  insert into public.school (name, slug, is_sample) values ('QA Campus Org One', 'qa-campus-org-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into s1, o1;
  insert into public.school (name, slug, is_sample) values ('QA Campus Org Two', 'qa-campus-org-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into s2, o2;
  a1 := core.account_of_org(o1); a2 := core.account_of_org(o2);
  perform core.account_merge(a1, a2, 'qa@example.com');
  -- the SECOND campus's Desk is the oldest; the group head office has one too
  d2 := desk.signup_organisation('QA Campus Org Two', 'school', 'qa-campus-org@example.com');
  d1 := desk.signup_organisation('QA Campus Org One', 'school', 'qa-campus-org@example.com');
  d_hq := desk.signup_organisation('QA Campus Org Group', 'trust', 'qa-campus-org@example.com');
  h1 := core.signup_organisation('QA Campus Org One', 'school', null, 'qa-campus-org@example.com');
  perform core.account_move_org(d2, a1, 'qa@example.com');
  perform core.account_move_org(d1, a1, 'qa@example.com');
  perform core.account_move_org(d_hq, a1, 'qa@example.com');
  perform core.account_move_org(h1, a1, 'qa@example.com');
  update core.organisation set created_at = now() - interval '2 days' where id = d2;
  update core.organisation set created_at = now() - interval '1 day' where id = d1;

  -- since 0881 only saved (confirmed) campus links count
  if core.campus_org_pref(a1, 'desk', s1) is not null then raise exception 'FAIL pref by name without a saved link'; end if;
  insert into core.campus_link (account_id, school_id, product, target_org, confirmed) values (a1, s1, 'desk', d1, true), (a1, s2, 'desk', d2, true), (a1, s1, 'hr', h1, true)
  on conflict (school_id, product) do update set target_org = excluded.target_org, confirmed = true;
  if core.campus_org_pref(a1, 'desk', s1) is distinct from d1 then raise exception 'FAIL pref campus 1'; end if;
  if core.campus_org_pref(a1, 'desk', s2) is distinct from d2 then raise exception 'FAIL pref campus 2'; end if;
  if core.campus_org_pref(a1, 'alumni', s1) is not null then raise exception 'FAIL pref for a product without an org'; end if;
  if core.org_campus(a1, d1) is distinct from s1 or core.org_campus(a1, d_hq) is not null then raise exception 'FAIL org_campus'; end if;

  -- the Desk requests inbox from HR of campus one opens campus one's Desk, not the oldest (campus two)
  insert into core.link_setting (account_id, link_key, enabled) values (a1, 'desk_hr_requests', true) on conflict (account_id, link_key) do update set enabled = true;
  select * into r from core.desk_req_ctx('hr', h1);
  if not r.link_on or r.desk_org is distinct from d1 then raise exception 'FAIL desk_req_ctx picked % (want %)', r.desk_org, d1; end if;
  -- an organisation that matches no campus keeps the old rule (oldest)
  select * into r from core.desk_req_ctx('hr', (select o.id from core.organisation o where o.account_id = a1 and o.id = d_hq));
  -- since 0885 no guess: several Desk organisations and no link means none (never the oldest)
  if r.desk_org is not null then raise exception 'FAIL guessed a Desk organisation: %', r.desk_org; end if;

  -- the switcher at Desk of campus one hides campus two's Desk and keeps the head office's
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'email', 'qa-campus-org@example.com')::text, true);
  p := public.link_switcher('desk', d1);
  if not exists (select 1 from jsonb_array_elements(p) x where x ->> 'product' = 'desk' and x ->> 'org' = d1::text) then raise exception 'FAIL switcher lost own campus %', p; end if;
  if exists (select 1 from jsonb_array_elements(p) x where x ->> 'product' = 'desk' and x ->> 'org' = d2::text) then raise exception 'FAIL switcher shows another campus %', p; end if;
  if not exists (select 1 from jsonb_array_elements(p) x where x ->> 'product' = 'desk' and x ->> 'org' = d_hq::text) then raise exception 'FAIL switcher lost head office %', p; end if;
  -- from the head office nothing is hidden
  p := public.link_switcher('desk', d_hq);
  select count(*) into v_n from jsonb_array_elements(p) x where x ->> 'product' = 'desk';
  if v_n <> 3 then raise exception 'FAIL head office should see all 3 Desk orgs, saw %', v_n; end if;
end $$;

-- Self-test for 0560 (institution accounts). Run inside a rolled-back dry run. Raises on any failure.
do $$
declare v_a uuid; v_b uuid; v_child uuid; v_parent uuid; v_n int; v_g uuid;
begin
  -- every organisation has an account; no account is empty
  if exists (select 1 from core.organisation where account_id is null) then raise exception 'FAIL: organisation without account'; end if;
  if exists (select 1 from core.institution_account a where not exists (select 1 from core.organisation o where o.account_id = a.id)) then
    raise exception 'FAIL: empty account after backfill';
  end if;
  -- organisations sharing one owner login are one customer (backfill grouping)
  if exists (
    select 1 from core.membership m1 join core.membership m2 on m1.user_id = m2.user_id and m1.org_id <> m2.org_id
    join core.organisation o1 on o1.id = m1.org_id join core.organisation o2 on o2.id = m2.org_id
    join auth.users u on u.id = m1.user_id
    where m1.role = 'owner' and m2.role = 'owner' and m1.status = 'active' and m2.status = 'active'
      and o1.account_id <> o2.account_id and o1.created_at < now() - interval '1 minute' and o2.created_at < now() - interval '1 minute'
      and not exists (select 1 from public.platform_owner p where lower(p.email) = lower(u.email))) then
    raise exception 'FAIL: two orgs with the same owner login are in different accounts';
  end if;

  -- a new organisation gets its own account; a child (trust school) joins its parent's account
  insert into core.organisation (name, kind) values ('QA Link Parent', 'trust') returning id into v_parent;
  insert into core.organisation (name, kind, parent_id) values ('QA Link Child', 'school', v_parent) returning id into v_child;
  select account_id into v_a from core.organisation where id = v_parent;
  select account_id into v_b from core.organisation where id = v_child;
  if v_a is null or v_a <> v_b then raise exception 'FAIL: child org not in parent account'; end if;
  -- deleting the last org removes the empty account
  delete from core.organisation where id = v_child;
  if not exists (select 1 from core.institution_account where id = v_a) then raise exception 'FAIL: account removed while an org remains'; end if;
  delete from core.organisation where id = v_parent;
  if exists (select 1 from core.institution_account where id = v_a) then raise exception 'FAIL: empty account left behind'; end if;

  -- a new CampusTwin-style org with a campustwin subscription counts as campustwin + ops, nothing else
  insert into core.organisation (name, kind) values ('QA Link School', 'school') returning id into v_child;
  insert into core.subscription (org_id, product_code, status) values (v_child, 'campustwin', 'active');
  v_a := core.account_of_org(v_child);
  if not core.account_subscribed(v_a, 'campustwin') or not core.account_subscribed(v_a, 'ops') then raise exception 'FAIL: campustwin/ops not subscribed'; end if;
  if core.account_subscribed(v_a, 'hr') or core.account_subscribed(v_a, 'finance') then raise exception 'FAIL: unsubscribed product counted'; end if;
  update core.subscription set status = 'cancelled' where org_id = v_child;
  if core.account_subscribed(v_a, 'campustwin') then raise exception 'FAIL: cancelled subscription still counts'; end if;
  if (select count(*) from core.account_orgs(v_a, 'campustwin')) <> 0 then raise exception 'FAIL: account_orgs returned a cancelled org'; end if;

  -- alone products unchanged: each product's own subscribed() still answers for its own orgs exactly as before
  select count(*) into v_n from core.subscription s
   where s.product_code = 'hr' and s.status in ('trial', 'active', 'past_due') and not hr.subscribed(s.org_id);
  if v_n <> 0 then raise exception 'FAIL: hr.subscribed changed'; end if;

  -- the sample combo institution (Greenfield) holds several products in one account
  select o.account_id into v_g from public.school s join core.organisation o on o.id = s.org_id where s.slug = 'greenfield';
  if v_g is not null and not (core.account_subscribed(v_g, 'campustwin') and core.account_subscribed(v_g, 'hr') and core.account_subscribed(v_g, 'finance')) then
    raise exception 'FAIL: Greenfield account products';
  end if;
  if core.account_of_school((select id from public.school where slug = 'greenfield')) is distinct from v_g then raise exception 'FAIL: account_of_school'; end if;
  raise notice 'test-0560 OK';
end $$;

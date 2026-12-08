-- Self-test for 0876 (campus organisations of a group per product). Rolled-back dry run; raises on failure.
-- Builds its own account: a head office and two campuses in Finance (a group), the same names in HR and Desk, plus a
-- campus whose HR organisation is missing; checks the mapping, the head-office row and that no client can call it.
do $t$
declare a uuid; ho uuid; c1 uuid; c2 uuid; h_ho uuid; h1 uuid; d1 uuid; other uuid; g bigint; n int; r record;
begin
  if has_function_privilege('authenticated', 'core.group_product_orgs(bigint, text)', 'EXECUTE')
     or has_function_privilege('anon', 'core.group_product_orgs(bigint, text)', 'EXECUTE') then
    raise exception '0876: clients can call core.group_product_orgs'; end if;

  insert into core.institution_account (name) values ('QZ 0876 group') returning id into a;
  insert into core.organisation (name, kind, account_id) values ('QZ Head Office', 'trust', a) returning id into ho;
  insert into core.organisation (name, kind, account_id) values ('QZ Campus One', 'school', a) returning id into c1;
  insert into core.organisation (name, kind, account_id) values ('QZ Campus Two', 'college', a) returning id into c2;
  insert into core.organisation (name, kind, account_id) values ('QZ Head Office', 'trust', a) returning id into h_ho;
  insert into core.organisation (name, kind, account_id) values ('  qz campus one ', 'school', a) returning id into h1;
  insert into core.organisation (name, kind, account_id) values ('QZ Campus One', 'school', a) returning id into d1;
  -- same name in another account: never picked
  insert into core.organisation (name, kind) values ('QZ Campus Two', 'college') returning id into other;
  insert into core.subscription (org_id, product_code, status)
  select x, 'finance', 'active' from unnest(array[ho, c1, c2]) x;
  insert into core.subscription (org_id, product_code, status) values (h_ho, 'hr', 'active'), (h1, 'hr', 'active'), (d1, 'desk', 'active'), (other, 'hr', 'active');

  insert into fin.entity_group (org_id, name) values (ho, 'QZ group') returning id into g;
  insert into fin.entity_group_member (org_id, group_id, member_org_id, label) values (ho, g, c1, 'One'), (ho, g, c2, 'Two');

  select count(*) into n from core.group_product_orgs(g, 'hr');
  if n <> 3 then raise exception '0876: expected 3 rows (head office + 2 campuses), got %', n; end if;
  select * into r from core.group_product_orgs(g, 'hr') x where x.head_office;
  if r.member_org <> ho or r.org_id is distinct from h_ho then raise exception '0876: head office HR organisation not found'; end if;
  select * into r from core.group_product_orgs(g, 'hr') x where x.member_org = c1;
  if r.org_id is distinct from h1 or r.label <> 'One' then raise exception '0876: campus one HR organisation wrong'; end if;
  select * into r from core.group_product_orgs(g, 'hr') x where x.member_org = c2;
  if r.org_id is not null then raise exception '0876: campus two has no HR here, another account''s organisation picked'; end if;
  select * into r from core.group_product_orgs(g, 'desk') x where x.member_org = c1;
  if r.org_id is distinct from d1 then raise exception '0876: campus one Desk organisation wrong'; end if;
  if exists (select 1 from core.group_product_orgs(g, 'ops') x where x.org_id is not null) then raise exception '0876: ops rows carry organisations'; end if;

  -- the live QA group, when this copy has it: every campus maps to a CampusTwin campus
  select eg.id into g from fin.entity_group eg join core.organisation o on o.id = eg.org_id
   where o.name = 'Vidyanidhi Education Group (QA)' limit 1;
  if g is not null then
    select count(*) into n from core.group_product_orgs(g, 'ops') x where not x.head_office and x.school_id is null;
    if n <> 0 then raise exception '0876: % QA campuses without a CampusTwin campus', n; end if;
    select count(*) into n from core.group_product_orgs(g, 'hr') x where x.org_id is null;
    if n <> 0 then raise exception '0876: % QA rows without an HR organisation', n; end if;
  end if;
  raise notice '0876: ok';
end $t$;

-- Self-test for 1181 (feature switches). Rolled back.
begin;
do $$
declare a uuid; s record; u record; h uuid; w text; j jsonb; m jsonb; n int;
begin
  select m2.email into w from console.member m2 join console.member_role r on r.member_id = m2.id where r.role = 'owner' and console._has(m2.email, 'features.manage') limit 1;
  select x.id, x.org_id, o.account_id into s from public.school x join core.organisation o on o.id = x.org_id where x.university_id is null and x.status = 'active'
    and exists (select 1 from core.organisation o2 join core.subscription b on b.org_id = o2.id and b.product_code = 'hr' where o2.account_id = o.account_id) order by x.id limit 1;
  if w is null or s.id is null then raise notice 'nobody to test with'; return; end if;
  a := s.account_id;
  -- the catalogue holds together
  if exists (select 1 from core.feature f where parent is not null and not exists (select 1 from core.feature p where p.product_code = f.product_code and p.key = f.parent)) then raise exception 'FAIL 1: a feature without its parent'; end if;
  if (select count(distinct product_code) from core.feature) <> 8 then raise exception 'FAIL 2: not all eight products'; end if;
  if exists (select 1 from core.feature f where key like '%.%' and pages = '{}') then raise exception 'FAIL 3: a feature without pages'; end if;
  -- nothing off to begin with
  delete from core.feature_off where org_id in (select id from core.organisation where account_id = a);
  if cardinality(core.closed_pages(s.org_id, 'campustwin')) <> 0 then raise exception 'FAIL 4'; end if;
  -- one feature, then its parent, then the parent on again: the feature keeps its own switch
  perform core.feature_set(w, a, array[s.org_id], 'campustwin', 'exams.tests', false);
  select modules into m from public.school where id = s.id;
  if not coalesce((m ->> 'closed:/dashboard/tests')::boolean, false) or m ? 'closed:/dashboard/marks' then raise exception 'FAIL 5: %', m; end if;
  perform core.feature_set(w, a, array[s.org_id], 'campustwin', 'exams', false);
  select modules into m from public.school where id = s.id;
  if not (m ? 'closed:/dashboard/marks' and m ? 'closed:/dashboard/tests') then raise exception 'FAIL 6: the parent did not close its features'; end if;
  perform core.feature_set(w, a, array[s.org_id], 'campustwin', 'exams', true);
  select modules into m from public.school where id = s.id;
  if m ? 'closed:/dashboard/marks' or not m ? 'closed:/dashboard/tests' then raise exception 'FAIL 7'; end if;
  -- a module that already existed uses the same truth, both ways
  perform core.feature_set(w, a, array[s.org_id], 'campustwin', 'campus.library', false);
  if (select (modules ->> 'library')::boolean from public.school where id = s.id) then raise exception 'FAIL 8'; end if;
  perform core.feature_set(w, a, array[s.org_id], 'campustwin', 'campus.library', true);
  if not (select (modules ->> 'library')::boolean from public.school where id = s.id) then raise exception 'FAIL 9'; end if;
  -- another product: a module, then the whole product
  select o.id into h from core.organisation o join core.subscription b on b.org_id = o.id and b.product_code = 'hr' where o.account_id = a order by o.name limit 1;
  perform core.feature_set(w, a, array[h], 'hr', 'salary', false);
  if not (core.closed_pages(h, 'hr') @> array['/payslips', '=/payroll']) or core.closed_pages(h, 'hr') @> array['/chat'] then raise exception 'FAIL 10'; end if;
  perform core.feature_set(w, a, array[h], 'hr', '*', false);
  if core.closed_pages(h, 'hr') <> array['*'] then raise exception 'FAIL 11'; end if;
  if cardinality(core.closed_pages(s.org_id, 'finance')) <> 0 then raise exception 'FAIL 12: another product was closed too'; end if;
  j := core.feature_tree(w, a);
  if not exists (select 1 from jsonb_array_elements(j -> 'orgs') x where x ->> 'org' = h::text and x ->> 'product' = 'hr' and x -> 'off' ? '*') then raise exception 'FAIL 13'; end if;
  -- a university's campuses follow it
  select x.id, x.org_id, o.account_id into u from public.university x join core.organisation o on o.id = x.org_id join core.subscription b on b.org_id = o.id and b.product_code = 'campustwin' limit 1;
  if u.id is not null then
    perform core.feature_set(w, u.account_id, array[u.org_id], 'campustwin', 'talk.forms', false);
    select count(*) into n from public.school where university_id = u.id and not (modules ? 'closed:/dashboard/forms');
    if n > 0 then raise exception 'FAIL 14: % campuses did not follow', n; end if;
  end if;
  -- who may
  begin perform core.feature_set('nobody@example.org', a, array[h], 'hr', '*', true); raise exception 'FAIL 15'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform core.feature_set(w, a, array[gen_random_uuid()], 'hr', '*', true); raise exception 'FAIL 16'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if core.feature_tree('nobody@example.org', a) is not null then raise exception 'FAIL 17'; end if;
  if exists (select 1 from console.role_perm where perm = 'features.manage' and role not in ('owner', 'admin', 'onboarding')) then raise exception 'FAIL 18'; end if;
  if has_function_privilege('authenticated', 'core.closed_pages(uuid, text)', 'execute') or has_function_privilege('authenticated', 'core.feature_set(text, uuid, uuid[], text, text, boolean)', 'execute')
    or has_table_privilege('authenticated', 'core.feature_off', 'select') then raise exception 'FAIL 19: people can call it'; end if;
  raise notice 'all 19 checks passed';
end $$;
rollback;

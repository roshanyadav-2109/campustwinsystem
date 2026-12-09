-- Self-test for 0892 (campus-limited roles, Finance). Rolled-back dry run; raises on failure.
-- One Finance organisation keeps the fees of two campuses. A cashier limited to campus one sees that campus's payer only (not
-- the other campus's, not a payer typed in Finance), the campus catalogue shows one campus, a whole-organisation total is refused,
-- a payer statement of the other campus is refused; an unlimited accountant sees every payer and the totals work for them.
do $t$
declare o uuid := gen_random_uuid(); l uuid := gen_random_uuid(); x uuid := gen_random_uuid();
        s1 bigint; s2 bigint; so1 uuid; so2 uuid; a1 uuid; a2 uuid; f uuid; pt bigint; pt2 bigint; pt3 bigint; p1 bigint; p2 bigint; p3 bigint; v bigint[]; n int; j jsonb;
begin
  if has_function_privilege('authenticated', 'fin._fee_ageing_all(uuid, date)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'fin.fee_ageing(uuid, date)', 'EXECUTE') then raise exception '0892: grants wrong'; end if;

  insert into auth.users (id, email, aud, role) values
    (o, 'qa-fl-892-o-' || o || '@example.com', 'authenticated', 'authenticated'),
    (l, 'qa-fl-892-l-' || l || '@example.com', 'authenticated', 'authenticated'),
    (x, 'qa-fl-892-x-' || x || '@example.com', 'authenticated', 'authenticated');
  insert into public.school (name, slug, is_sample) values ('QA Fin One', 'qa-fl-892-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into s1, so1;
  insert into public.school (name, slug, is_sample) values ('QA Fin Two', 'qa-fl-892-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into s2, so2;
  a1 := core.account_of_org(so1); a2 := core.account_of_org(so2);
  perform core.account_merge(a1, a2, 'qa@example.com');
  f := fin.signup_organisation('QA Fin Central 892', 'school', 'Karnataka', 'qa-fl-892-o-' || o || '@example.com');
  perform core.account_move_org(f, a1, 'qa@example.com');
  insert into core.link_fin_route (account_id, source_ref, org_id) values (a1, 'school:' || s1, f), (a1, 'school:' || s2, f)
  on conflict (account_id, source_ref) do update set org_id = excluded.org_id;
  v := core.org_served_campuses(f, 'finance');
  if not (v @> array[s1, s2]) then raise exception '0892: setup: the books do not keep both campuses (%)', v; end if;

  insert into fin.party (org_id, name, kind) values (f, 'QA One', 'customer') returning id into pt;
  insert into fin.party (org_id, name, kind) values (f, 'QA Two', 'customer') returning id into pt2;
  insert into fin.party (org_id, name, kind) values (f, 'QA Typed', 'customer') returning id into pt3;
  insert into fin.payer (org_id, party_id, admission_no, name, campus_school_id, campus_student_id) values (f, pt, 'A1', 'QA One', s1, -1) returning id into p1;
  insert into fin.payer (org_id, party_id, admission_no, name, campus_school_id, campus_student_id) values (f, pt2, 'A2', 'QA Two', s2, -2) returning id into p2;
  insert into fin.payer (org_id, party_id, admission_no, name) values (f, pt3, 'A3', 'QA Typed') returning id into p3;
  insert into fin.role_grant (org_id, user_id, role, campuses) values (f, x, 'accountant', '{}');
  insert into fin.role_grant (org_id, user_id, role, campuses) values (f, l, 'cashier', array[s1]);

  -- limited cashier
  perform set_config('request.jwt.claims', json_build_object('sub', l, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if fin.campus_limit(f) is distinct from array[s1] then raise exception '0892: limit wrong'; end if;
  execute 'set local role authenticated';
  select array_agg(id order by id) into v from fin.payer where org_id = f;
  execute 'reset role';
  if v is distinct from array[p1] then raise exception '0892: limited cashier sees payers %', v; end if;
  j := fin.fee_campus_catalog(f);
  if j is null or jsonb_array_length(j) <> 1 or (j -> 0 ->> 'id')::bigint <> s1 then raise exception '0892: catalogue not limited: %', j; end if;
  begin
    perform * from fin.fee_ageing(f, null);
    raise exception '0892: limited cashier got the whole ageing';
  exception when raise_exception then
    if sqlerrm like '0892:%' then raise; end if;
  end;
  begin
    perform * from fin.fee_payer_statement(f, p2);
    raise exception '0892: other campus payer statement opened';
  exception when raise_exception then
    if sqlerrm like '0892:%' then raise; end if;
  end;
  perform * from fin.fee_day_summary(f, current_date, l);   -- own collection is fine

  -- unlimited accountant
  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if fin.campus_limit(f) is not null then raise exception '0892: unlimited person limited'; end if;
  execute 'set local role authenticated';
  select count(*) into n from fin.payer where org_id = f;
  execute 'reset role';
  if n <> 3 then raise exception '0892: unlimited accountant sees % of 3 payers', n; end if;
  perform * from fin.fee_ageing(f, null);
  if jsonb_array_length(fin.fee_campus_catalog(f)) <> 2 then raise exception '0892: unlimited catalogue wrong'; end if;
  raise notice '0892 ok';
end $t$;

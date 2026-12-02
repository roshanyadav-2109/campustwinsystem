-- Self-test for 0655 (purchase approval limits). Rolled-back dry run on the Westbridge North demo campus; raises on failure.
do $$
declare v_school bigint := 14; v_store bigint := 318; v_req uuid; v_store_head uuid; v_ops_head uuid; v_prin uuid; a bigint; b bigint; c bigint; v_ok boolean;
begin
  select p.id into v_store_head from ops.ops_unit_staff us join public.profile p on p.staff_id = us.staff_id where us.unit_id = v_store and us.unit_role = 'head' and us.ends_on is null limit 1;
  select p.id into v_ops_head from ops.ops_role_grant g join public.profile p on p.staff_id = g.staff_id where g.school_id = v_school and g.role = 'ops_head' limit 1;
  select p.id into v_req from ops.ops_role_grant g join public.profile p on p.staff_id = g.staff_id where g.school_id = v_school and g.role = 'library_head' limit 1;
  select p.id into v_prin from public.profile p join public.staff sf on sf.id = p.staff_id where sf.school_id = v_school and sf.role = 'principal' and sf.left_on is null limit 1;
  if v_store_head is null or v_ops_head is null or v_req is null or v_prin is null then raise exception 'FAIL setup: logins missing'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_req, 'role', 'authenticated')::text, true);
  insert into ops.inventory_purchase_request (school_id, store_unit_id, item_name, qty, est_cost) values (v_school, v_store, 'QA chalk', 10, 30000) returning id into a;
  insert into ops.inventory_purchase_request (school_id, store_unit_id, item_name, qty, est_cost) values (v_school, v_store, 'QA projector', 2, 100000) returning id into b;
  insert into ops.inventory_purchase_request (school_id, store_unit_id, item_name, qty, est_cost) values (v_school, v_store, 'QA bus', 1, 500000) returning id into c;

  perform set_config('request.jwt.claims', json_build_object('sub', v_store_head, 'role', 'authenticated')::text, true);
  perform public.ops_inv_pr_decide(a, 'approved');
  v_ok := false;
  begin perform public.ops_inv_pr_decide(b, 'approved'); exception when others then v_ok := sqlerrm like '%stores head%'; end;
  if not v_ok then raise exception 'FAIL store head approved Rs 1 lakh'; end if;
  perform public.ops_inv_pr_decide(c, 'rejected', 'QA store head may still reject');
  perform set_config('opsd.pr_ok', 'on', true);
  update ops.inventory_purchase_request set status = 'requested', decided_by = null where id = c;
  perform set_config('opsd.pr_ok', 'off', true);

  perform set_config('request.jwt.claims', json_build_object('sub', v_ops_head, 'role', 'authenticated')::text, true);
  perform public.ops_inv_pr_decide(b, 'approved');
  v_ok := false;
  begin perform public.ops_inv_pr_decide(c, 'approved'); exception when others then v_ok := sqlerrm like '%principal or management%'; end;
  if not v_ok then raise exception 'FAIL stores head approved Rs 5 lakh'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_prin, 'role', 'authenticated')::text, true);
  perform public.ops_inv_pr_decide(c, 'approved');
  -- a campus can set its own limits
  perform public.ops_purchase_rule_set(1000, 5000);
  perform set_config('request.jwt.claims', '', true);
  if (select count(*) from ops.inventory_purchase_request where id in (a, b, c) and status = 'approved') <> 3 then raise exception 'FAIL not all approved at the right level'; end if;
  if (select stores_head_max from ops.purchase_rule where school_id = v_school) <> 5000 then raise exception 'FAIL limits not saved'; end if;
  raise notice 'test-0655 OK';
end $$;

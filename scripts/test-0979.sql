-- Self-test for 0979 (IT coordinator: CampusTwin payment gateways, technical view). Rolled back; raises on failure.
--  A. a school IT coordinator (tick) lists the gateways (provider, mode, keys saved) may save keys (0991: owner decision 12 Dec) but cannot add a gateway by writing the table or switch payment on;
--  B. a teacher cannot list them.
do $t$
declare uc uuid := gen_random_uuid(); ut uuid := gen_random_uuid(); sc bigint; st_c bigint; st_t bigint; g bigint; j jsonb; e text;
begin
  insert into auth.users (id, email, aud, role) values (uc, 'qa-979-c-' || uc || '@example.com', 'authenticated', 'authenticated'),
    (ut, 'qa-979-t-' || ut || '@example.com', 'authenticated', 'authenticated');
  insert into public.school (name, slug, is_sample) values ('QA 979 School', 'qa-979-' || substr(md5(random()::text), 1, 8), true) returning id into sc;
  insert into public.staff (school_id, full_name, role, erp_coordinator) values (sc, 'QA 979 Coord', 'support', true) returning id into st_c;
  insert into public.staff (school_id, full_name, role) values (sc, 'QA 979 Teacher', 'subject_teacher') returning id into st_t;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (uc, 'staff', 'QA 979 Coord', sc, st_c), (ut, 'staff', 'QA 979 Teacher', sc, st_t);
  insert into fees.payment_gateway (school_id, provider, mode, label, config) values (sc, 'razorpay', 'live', 'Main', '{"key_id":"rzp_live_x"}') returning id into g;

  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  j := public.it_gateways();
  if jsonb_array_length(j -> 'rows') <> 1 or j -> 'rows' -> 0 ->> 'key_id' <> 'rzp_live_x' or (j -> 'rows' -> 0 ->> 'keys_saved')::boolean then raise exception '0979 A1 %', j; end if;
  e := null; begin perform public.set_payment_gateway_secret(g, '{"key_secret":"x"}'); exception when others then e := sqlerrm; end;
  if e is not null then raise exception '0979 A2 the coordinator could not save keys (0991): %', e; end if;
  e := null; begin perform public.set_active_gateway(g, array['razorpay']); exception when others then e := sqlerrm; end;
  if e is null then raise exception '0979 A2b the coordinator switched online payment on'; end if;
  e := null; begin insert into fees.payment_gateway (school_id, provider, mode) values (sc, 'razorpay', 'test'); exception when others then e := sqlerrm; end;
  if e is null then raise exception '0979 A3 the coordinator wrote the gateway table directly'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ut, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if public.it_gateways() ->> 'error' is null then raise exception '0979 B1 a teacher listed gateways'; end if;
  reset role;
  raise notice 'test-0979: ALL PASS';
end $t$;

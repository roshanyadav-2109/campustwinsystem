-- 0760 self-test (rolled back): the function exists, is invoker, refuses empty and oversized lists, and as a caller with
-- no hostel rights approves nothing (each pass is skipped by ops_hostel_pass_step's own check).
do $t$
declare r jsonb; v_secdef boolean; v_anon boolean; v_pass bigint;
begin
  select prosecdef into v_secdef from pg_proc where proname = 'ops_hostel_pass_approve_many';
  if v_secdef then raise exception 'FAIL: must be security invoker'; end if;
  select has_function_privilege('anon', 'public.ops_hostel_pass_approve_many(bigint[])', 'execute') into v_anon;
  if v_anon then raise exception 'FAIL: anon can execute'; end if;
  begin perform public.ops_hostel_pass_approve_many('{}'); raise exception 'FAIL: empty list accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.ops_hostel_pass_approve_many(array(select generate_series(1, 201)::bigint)); raise exception 'FAIL: 201 accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select id into v_pass from ops.hostel_pass where status = 'pending' limit 1;
  if v_pass is not null then
    r := public.ops_hostel_pass_approve_many(array[v_pass]);   -- no signed-in user here: refused, skipped
    if (r->>'approved')::int <> 0 or (r->>'skipped')::int <> 1 then raise exception 'FAIL: outsider approved %', r; end if;
    if (select status from ops.hostel_pass where id = v_pass) <> 'pending' then raise exception 'FAIL: pass changed'; end if;
  end if;
  raise notice 'PASS 0760';
end $t$;

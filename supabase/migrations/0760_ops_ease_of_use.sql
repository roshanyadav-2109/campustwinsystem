-- Operations ease of use: approve many waiting hostel passes in one go.
-- Runs as the signed-in warden (security invoker) and calls public.ops_hostel_pass_step (0315) for each pass, so every
-- pass goes through exactly the same checks, family message and audit as approving it on its own. A pass that is
-- refused (not this warden's hostel, already decided) is skipped; the others still go through.
create or replace function public.ops_hostel_pass_approve_many(p_ids bigint[])
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare v_id bigint; v_done int := 0; v_skip int := 0;
begin
  if coalesce(cardinality(p_ids), 0) = 0 then raise exception 'Tick at least one pass'; end if;
  if cardinality(p_ids) > 200 then raise exception 'Choose up to 200 passes at a time'; end if;
  foreach v_id in array (select array_agg(distinct x order by x) from unnest(p_ids) x where x is not null) loop
    begin
      perform public.ops_hostel_pass_step(v_id, 'approve', null);
      v_done := v_done + 1;
    exception when others then
      v_skip := v_skip + 1;
    end;
  end loop;
  return jsonb_build_object('approved', v_done, 'skipped', v_skip);
end $$;

revoke all on function public.ops_hostel_pass_approve_many(bigint[]) from public, anon;
grant execute on function public.ops_hostel_pass_approve_many(bigint[]) to authenticated;

notify pgrst, 'reload schema';

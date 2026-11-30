-- 0341b: fin.post_voucher calls fin._budget_stop (0341) right after the period check and before any entry is written.
-- Done on the LIVE definition by text replacement; each anchor must occur exactly once or the migration stops.
begin;
do $$
declare d text; n int;
  a1 constant text := 'v_auto boolean := false; v_poster uuid := auth.uid();';
  b1 constant text := 'v_auto boolean := false; v_poster uuid := auth.uid(); v_bs text;';
  a2 constant text := E'  perform fin._period_check(v.org_id, v.date);\n';
  b2 constant text := E'  perform fin._period_check(v.org_id, v.date);\n  -- budget hard-stop (0341b): held or refused before anything is written\n  v_bs := fin._budget_stop(v.id, v.org_id, v.date, v_auto);\n  if v_bs is not null then return v_bs; end if;\n';
begin
  if position('_budget_stop' in pg_get_functiondef('fin.post_voucher(bigint)'::regprocedure)) > 0 then return; end if;   -- already patched
  d := replace(pg_get_functiondef('fin.post_voucher(bigint)'::regprocedure), E'\r', '');
  n := (length(d) - length(replace(d, a1, ''))) / length(a1);
  if n <> 1 then raise exception 'post_voucher changed: declaration anchor found % times', n; end if;
  n := (length(d) - length(replace(d, a2, ''))) / length(a2);
  if n <> 1 then raise exception 'post_voucher changed: period check anchor found % times', n; end if;
  d := replace(replace(d, a1, b1), a2, b2);
  execute d;
end $$;
revoke all on function fin.post_voucher(bigint) from public, anon;
grant execute on function fin.post_voucher(bigint) to authenticated, service_role;
notify pgrst, 'reload schema';
commit;

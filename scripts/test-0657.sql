-- Self-test for 0657 (AMC, warranty and maintenance response reminders). Rolled-back dry run; raises on failure.
do $$
declare v_school bigint := 14; v_asset bigint; v_mr bigint; j jsonb; v_heads int;
begin
  select a.id into v_asset from ops.asset a where a.school_id = v_school and a.status not in ('written_off', 'disposed', 'lost') limit 1;
  if v_asset is null then raise exception 'FAIL setup: no demo asset'; end if;
  update ops.asset set amc_to = current_date + 10, amc_told_for = null, warranty_to = current_date + 20, warranty_told_for = null where id = v_asset;
  select count(*) into v_heads from app.ops_area_heads(v_school, (select unit_id from ops.asset where id = v_asset));
  if v_heads = 0 then raise exception 'FAIL setup: nobody to tell'; end if;
  select m.id into v_mr from ops.maintenance_request m where m.school_id = v_school limit 1;
  update ops.maintenance_request set first_response_at = null, respond_due_at = now() - interval '1 hour', overdue_told_at = null, status = 'new' where id = v_mr;
  j := public.ops_due_alerts();
  if (j ->> 'amc')::int < 1 or (j ->> 'warranty')::int < 1 or (j ->> 'maintenance')::int < 1 then raise exception 'FAIL not all reminders sent %', j; end if;
  if (select amc_told_for from ops.asset where id = v_asset) <> current_date + 10 then raise exception 'FAIL AMC not stamped'; end if;
  j := public.ops_due_alerts();
  if (j ->> 'amc')::int <> 0 or (j ->> 'warranty')::int <> 0 or (j ->> 'maintenance')::int <> 0 then raise exception 'FAIL reminders repeated %', j; end if;
  if (select count(*) from cron.job where jobname = 'ops-due-alerts') <> 1 then raise exception 'FAIL cron missing'; end if;
  raise notice 'test-0657 OK';
end $$;

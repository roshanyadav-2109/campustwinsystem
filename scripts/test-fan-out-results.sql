-- Self-test for 0538a on Meridian (11): the results_published branch of comms fan-out runs (it used to fail with
-- "column reference x is ambiguous") and tells the student. Rolled back.
begin;
do $$ declare k bigint; o comms.notification_outbox; n int;
begin
  select e.student_id into k from public.student_enrollment e join public.academic_year y on y.id = e.academic_year_id and y.is_current
   where e.school_id = 11 and e.status = 'active' order by e.student_id limit 1;
  insert into comms.notification_outbox (school_id, event_key, ref_id, payload)
  values (11, 'results_published', -1, jsonb_build_object('students', jsonb_build_array(k::text))) returning * into o;
  n := public.fan_out_one(o);
  if n < 1 then raise exception 'FAIL results_published told nobody (%)', n; end if;
  if not exists (select 1 from comms.notification where dedupe_key like 'result:-1:' || k || '%' and student_id = k) then raise exception 'FAIL student not told'; end if;
  raise notice 'results_published fan-out ok: % notice(s)', n;
end $$;
rollback;

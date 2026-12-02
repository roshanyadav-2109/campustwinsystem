-- Self-test for 0697: adding time notifies the student in the inbox only. Rolled back; raises on failure.
do $$
declare a record; v_n int; v_d int; v_staff bigint;
begin
  if not exists (select 1 from comms.notification_event_type where key = 'test_extra_time' and channels = '{}') then raise exception 'FAIL: event type'; end if;
  select ta.id, ta.school_id, ta.student_id, ta.test_id into a from exam.test_attempt ta where ta.submitted_at is null limit 1;
  if a.id is null then raise notice 'test-0697: no open attempt to exercise; event type checked only'; return; end if;
  perform public.notify_safe(a.school_id, 'test_extra_time', 'test-extra:selftest', null, null, a.student_id, '{}'::jsonb, 'Extra time added: t', 'x', '/dashboard/tests');
  select count(*) into v_n from comms.notification where school_id = a.school_id and student_id = a.student_id and event_key = 'test_extra_time' and dedupe_key = 'test-extra:selftest';
  select count(*) into v_d from comms.notification_delivery d join comms.notification n on n.id = d.notification_id where n.dedupe_key = 'test-extra:selftest';
  if v_n <> 1 then raise exception 'FAIL: inbox notice missing'; end if;
  if v_d <> 0 then raise exception 'FAIL: an outside delivery was queued (%)', v_d; end if;
  raise notice 'test-0697 OK';
end $$;

-- 0697 Online tests: a student gets an in-app notice when the invigilator adds extra time (inbox only, no email, SMS or WhatsApp).
-- Rebased on the LIVE public.proctor_action. New event type test_extra_time has no outside channels.

begin;

insert into comms.notification_event_type (key, label, urgent, channels, sort)
select 'test_extra_time', 'Extra time added to an online test', false, '{}'::text[], coalesce(max(sort), 0) + 1 from comms.notification_event_type
on conflict (key) do nothing;

CREATE OR REPLACE FUNCTION public.proctor_action(p_attempt bigint, p_action text, p_minutes integer DEFAULT NULL::integer, p_text text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a exam.test_attempt; v_staff bigint := app.my_staff_id(); v_text text := left(nullif(btrim(coalesce(p_text, '')), ''), 300);
begin
  select * into a from exam.test_attempt where id = p_attempt and school_id = public.current_school_id() for update;
  if a.id is null or not app.can_proctor_test(a.test_id) then raise exception 'Not allowed'; end if;
  if v_staff is null then raise exception 'Only staff can do this'; end if;
  if p_action in ('warn', 'add_time', 'end') and (a.submitted_at is not null or now() > a.deadline) then raise exception 'The attempt is already over'; end if;
  if p_action = 'warn' then
    if v_text is null then raise exception 'Write the warning'; end if;
    update exam.test_attempt set warn_text = v_text, warn_at = now() where id = a.id;
    insert into exam.test_event (school_id, attempt_id, kind, data, staff_id) values (a.school_id, a.id, 'warn', jsonb_build_object('text', v_text), v_staff);
  elsif p_action = 'add_time' then
    if p_minutes is null or p_minutes not between 1 and 120 then raise exception 'Add 1 to 120 minutes'; end if;
    if a.extra_minutes + p_minutes > 240 then raise exception 'At most 240 extra minutes in all'; end if;
    if v_text is null then raise exception 'Give the reason'; end if;
    update exam.test_attempt set deadline = deadline + make_interval(mins => p_minutes), extra_minutes = extra_minutes + p_minutes where id = a.id;
    insert into exam.test_event (school_id, attempt_id, kind, data, staff_id) values (a.school_id, a.id, 'add_time', jsonb_build_object('minutes', p_minutes, 'reason', v_text), v_staff);
    -- 0697: tell the student in the app (inbox only: the event type has no email, SMS or WhatsApp channel)
    perform public.notify_safe(a.school_id, 'test_extra_time', 'test-extra:' || a.id || ':' || (a.extra_minutes + p_minutes), null, null, a.student_id, '{}'::jsonb,
      'Extra time added: ' || left(coalesce((select tp.title from exam.test_paper tp where tp.id = a.test_id), 'your test'), 60),
      'The invigilator added ' || p_minutes || ' minutes to your test. Your clock updates within a minute.', '/dashboard/tests');
  elsif p_action = 'end' then
    if v_text is null then raise exception 'Give the reason for ending the attempt'; end if;
    update exam.test_attempt set submitted_at = now(), auto_reason = 'ended', ended_by = v_staff, end_reason = v_text where id = a.id;
    insert into exam.test_event (school_id, attempt_id, kind, data, staff_id) values (a.school_id, a.id, 'end', jsonb_build_object('reason', v_text), v_staff);
    perform app.mark_attempt(a.id);
  elsif p_action = 'review' then
    if v_text is null then raise exception 'Write what was found'; end if;
    update exam.test_attempt set reviewed_by = v_staff, reviewed_at = now(), review_note = v_text where id = a.id;
    insert into exam.test_event (school_id, attempt_id, kind, data, staff_id) values (a.school_id, a.id, 'reviewed', jsonb_build_object('note', v_text), v_staff);
  else
    raise exception 'Unknown action';
  end if;
  return jsonb_build_object('ok', true);
end $function$;

commit;

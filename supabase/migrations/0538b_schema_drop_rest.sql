-- 0538b: drop the last 90 public compatibility views (audit 1, talk 8, comms 9, fees 6, acad 24, ops 13, exam 29) that
-- 0538 had to keep. Their readers moved first:
--   * transport-alert edge function (LIVE, cron transport-alert-drain) reads ops.transport_alert / route_stop / trip /
--     bus_assignment / bus and fetches pupils + guardians from public in a second query (deployed as version 2).
--   * absence-email and monthly-report edge functions (repo only, not deployed) read acad.attendance_record,
--     exam.v_mark_detail and exam.monthly_report.
--   * apps/desk/.test-*.mjs scripts name .schema("<area>") for every moved table; cross-schema embeds were split.
-- Proven unused before the drop: no pg_depend entry on any of them other than its own rewrite rule (views, functions,
-- policies, triggers); no function body naming public.<view> or an unqualified <view> under a search_path with public;
-- no cron.job command; no ops.ops_demo_script row; no view definition in any schema; no tracked file reading them
-- through public (apps/desk, hr, alumni, placement and finance keep their own notification/form/access_event/test_question
-- tables in their own schemas, which their clients default to).
-- After this, public holds no compatibility view of the schema split.
-- To put a view back: supabase/rollback/0538b_rollback.sql (generated from the live catalog before the drop).
begin;
-- drops public.<v> only when it is a view over exactly <area>.<v>; anything else stops the migration
create function pg_temp.drop_compat(p_area text, p_name text) returns void language plpgsql as $f$
declare rel oid := to_regclass('public.' || quote_ident(p_name)); refs text[];
begin
  if rel is null then return; end if;
  if (select relkind from pg_class where oid = rel) <> 'v' then raise exception 'public.% is not a view', p_name; end if;
  select array_agg(distinct d.refobjid::regclass::text) into refs from pg_rewrite rw
    join pg_depend d on d.objid = rw.oid and d.classid = 'pg_rewrite'::regclass and d.refclassid = 'pg_class'::regclass and d.refobjid <> rel
   where rw.ev_class = rel;
  if refs is distinct from array[p_area || '.' || p_name] then raise exception 'public.% reads %, expected %.%', p_name, refs, p_area, p_name; end if;
  execute format('drop view public.%I', p_name);
end $f$;
set local lock_timeout = '20s';
do $drop$
declare v text; got int := 0;
begin
  -- audit: 1
  foreach v in array array['access_event']::text[] loop
    perform pg_temp.drop_compat('audit', v); got := got + 1;
  end loop;
  -- talk: 8
  foreach v in array array['talk_category', 'talk_mention', 'talk_read', 'talk_reply', 'talk_space', 'talk_thread', 'talk_vote', 'talk_watch']::text[] loop
    perform pg_temp.drop_compat('talk', v); got := got + 1;
  end loop;
  -- comms: 9
  foreach v in array array['announcement', 'form', 'notification', 'notification_delivery', 'notification_event_channel', 'notification_outbox', 'notification_pref', 'notification_setting', 'notification_template']::text[] loop
    perform pg_temp.drop_compat('comms', v); got := got + 1;
  end loop;
  -- fees: 6
  foreach v in array array['fee_invoice', 'fee_payment', 'payment_event', 'payment_gateway', 'payment_order', 'payment_profile']::text[] loop
    perform pg_temp.drop_compat('fees', v); got := got + 1;
  end loop;
  -- acad: 24
  foreach v in array array['attendance_condonation', 'attendance_record', 'course', 'course_registration', 'course_thread', 'elective_preference', 'homework', 'homework_file', 'homework_file_removed', 'homework_submission', 'lesson_log', 'lesson_material', 'mentee_note', 'programme_course', 'relaxation_request', 'semester_registration', 'student_mentor', 'substitution', 'syllabus_unit', 'timetable_group', 'timetable_group_item', 'timetable_load', 'timetable_period', 'timetable_slot']::text[] loop
    perform pg_temp.drop_compat('acad', v); got := got + 1;
  end loop;
  -- ops: 13
  foreach v in array array['bus', 'bus_assignment', 'gate_pass', 'hostel', 'hostel_allocation', 'hostel_room', 'inventory_item', 'inventory_move', 'library_issue', 'route_stop', 'transport_alert', 'trip', 'visitor']::text[] loop
    perform pg_temp.drop_compat('ops', v); got := got + 1;
  end loop;
  -- exam: 29
  foreach v in array array['assessment', 'assessment_type', 'course_result', 'course_result_revision', 'exam_admit_card', 'exam_duty', 'exam_paper', 'exam_registration', 'exam_room', 'exam_seat', 'exam_session', 'geo_zone', 'mark', 'monthly_report', 'report_attendance', 'report_card', 'report_coscholastic_grade', 'report_lock', 'report_remark', 'report_scheme', 'report_scheme_assignment', 'report_scheme_component', 'reval_request', 'semester_result', 'supp_registration', 'test_paper', 'test_question', 'transcript_issue', 'v_mark_detail']::text[] loop
    perform pg_temp.drop_compat('exam', v); got := got + 1;
  end loop;
  raise notice '0538b dropped % compatibility views', got;
end $drop$;
commit;
notify pgrst, 'reload schema';

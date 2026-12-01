-- 0538: drop the public compatibility views of the acad, ops, comms, fees, talk, audit and exam areas (left by 0530-0537).
-- Every CampusTwin query, function, cron job, policy and demo script now names <area>.<table> directly; before this
-- migration each view below was proven unused: no pg_depend entry (views, functions, policies, triggers), no function
-- body or cron command naming public.<table>, no ops.ops_demo_script row, and no tracked or untracked file in the repo
-- reading it through public (git HEAD and the working tree, including untracked test scripts).
-- Kept for now (still read through public somewhere; drop after those readers move):
--   access_event: read through public by desk/.test-access-log.mjs, desk/.test-support-officer.mjs, .fp-e2e.mjs
--   announcement: read through public by desk/.test-board-announce.mjs
--   assessment: read through public by desk/.test-exam-timetable.mjs, desk/.test-marks-sheet.mjs, desk/.test-school-homes.mjs
--   assessment_type: read through public by desk/.test-batch-b.mjs, desk/.test-batch-d.mjs, desk/.test-exam-registration.mjs (+1 more)
--   attendance_condonation: read through public by desk/.test-lectures.mjs
--   attendance_record: read through public by desk/.test-lectures.mjs, desk/.test-staff-attendance.mjs, supabase/functions/absence-email/index.ts (+1 more)
--   bus: embedded by the deployed transport-alert edge function (via public.transport_alert)
--   bus_assignment: embedded by the deployed transport-alert edge function (via public.transport_alert)
--   course: read through public by desk/.test-courses.mjs, desk/.test-programmes.mjs, desk/.test-transcripts.mjs (+3 more)
--   course_registration: read through public by desk/.test-courses.mjs, desk/.test-exams-a.mjs, desk/.test-results.mjs (+7 more)
--   course_result: read through public by desk/.test-exams-a.mjs, desk/.test-results.mjs, desk/.test-supplementary.mjs (+4 more)
--   course_result_revision: read through public by desk/.test-exams-a.mjs, desk/.test-transcripts.mjs, desk/.test-transcripts.mjs@HEAD
--   course_thread: read through public by desk/.test-board-announce.mjs
--   elective_preference: read through public by desk/.test-reg-options.mjs
--   exam_admit_card: read through public by desk/.test-exam-timetable.mjs, desk/.test-supplementary.mjs
--   exam_duty: read through public by desk/.test-batch-d.mjs
--   exam_paper: read through public by desk/.test-batch-d.mjs, desk/.test-exam-timetable.mjs, desk/.test-exam-registration.mjs
--   exam_registration: read through public by desk/.test-exam-registration.mjs
--   exam_room: read through public by desk/.test-batch-d.mjs
--   exam_seat: read through public by desk/.test-batch-d.mjs
--   exam_session: read through public by desk/.test-batch-b.mjs, desk/.test-batch-d.mjs, desk/.test-exam-timetable.mjs (+2 more)
--   fee_invoice: read through public by desk/.test-exams-a.mjs, desk/.test-online-payment.mjs, desk/.test-supplementary.mjs (+2 more)
--   fee_payment: read through public by desk/.test-online-payment.mjs
--   form: read through public by desk/.test-forms-reg.mjs
--   gate_pass: read through public by desk/.test-front-desk.mjs, desk/.probe-fd.mjs
--   geo_zone: read through public by desk/.test-monitor.mjs
--   homework: read through public by desk/.test-homework-files.mjs
--   homework_file: read through public by desk/.test-homework-files.mjs
--   homework_file_removed: read through public by desk/.test-homework-files.mjs
--   homework_submission: read through public by desk/.test-homework-files.mjs
--   hostel: read through public by desk/.test-hostel-inventory.mjs
--   hostel_allocation: read through public by desk/.test-hostel-inventory.mjs, desk/.test-university.mjs
--   hostel_room: read through public by desk/.test-hostel-inventory.mjs
--   inventory_item: read through public by desk/.test-hostel-inventory.mjs
--   inventory_move: read through public by desk/.test-hostel-inventory.mjs
--   lesson_log: read through public by desk/.test-board-announce.mjs, desk/.test-lessons.mjs
--   lesson_material: read through public by desk/.test-board-announce.mjs, desk/.test-lessons.mjs
--   library_issue: read through public by desk/.test-university.mjs
--   mark: read through public by desk/.test-marks-sheet.mjs
--   mentee_note: read through public by desk/.test-higher-ed-dash.mjs
--   monthly_report: read through public by supabase/functions/monthly-report/index.ts
--   notification: read through public by desk/.test-admission-offers.mjs, desk/.test-front-desk.mjs, desk/.test-notifications.mjs (+10 more)
--   notification_delivery: read through public by desk/.test-notifications.mjs
--   notification_event_channel: read through public by desk/.test-notifications.mjs
--   notification_outbox: read through public by desk/.test-online-payment.mjs, desk/.test-report-cards.mjs, desk/.test-staff-attendance.mjs
--   notification_pref: read through public by desk/.test-board-announce.mjs
--   notification_setting: read through public by desk/.test-notifications.mjs
--   notification_template: read through public by desk/.test-notifications.mjs
--   payment_event: read through public by desk/.test-admission-offers.mjs, desk/.test-online-payment.mjs
--   payment_gateway: read through public by desk/.test-admission-offers.mjs, desk/.test-online-payment.mjs, desk/.test-gateway-settings.mjs
--   payment_order: read through public by desk/.test-admission-offers.mjs, desk/.test-online-payment.mjs
--   payment_profile: read through public by desk/.test-gateway-settings.mjs
--   programme_course: read through public by desk/.test-courses.mjs, desk/.test-reg-options.mjs
--   relaxation_request: read through public by desk/.test-lectures.mjs
--   report_attendance: read through public by desk/.test-report-cards.mjs
--   report_card: read through public by desk/.test-report-cards.mjs
--   report_coscholastic_grade: read through public by desk/.test-report-cards.mjs
--   report_lock: read through public by desk/.test-report-cards.mjs
--   report_remark: read through public by desk/.test-report-cards.mjs
--   report_scheme: read through public by desk/.test-report-cards.mjs
--   report_scheme_assignment: read through public by desk/.test-report-cards.mjs
--   report_scheme_component: read through public by desk/.test-report-cards.mjs
--   reval_request: read through public by desk/.test-exams-a.mjs
--   route_stop: embedded by the deployed transport-alert edge function (via public.transport_alert)
--   semester_registration: read through public by desk/.test-forms-reg.mjs, desk/.test-reg-options.mjs
--   semester_result: read through public by desk/.test-exams-a.mjs, desk/.test-results.mjs, desk/.test-supplementary.mjs (+2 more)
--   student_mentor: read through public by desk/.test-higher-ed-dash.mjs
--   substitution: read through public by desk/.test-substitutions.mjs
--   supp_registration: read through public by desk/.test-supplementary.mjs, desk/.test-exam-registration.mjs
--   syllabus_unit: read through public by desk/.test-lessons.mjs
--   talk_category: read through public by desk/.test-talk.mjs
--   talk_mention: read through public by desk/.test-talk-host.mjs
--   talk_read: read through public by desk/.test-talk-host.mjs
--   talk_reply: read through public by desk/.test-talk.mjs
--   talk_space: read through public by desk/.test-talk-host.mjs, desk/.test-talk.mjs
--   talk_thread: read through public by desk/.test-talk-host.mjs, desk/.test-talk.mjs
--   talk_vote: read through public by desk/.test-talk.mjs
--   talk_watch: read through public by desk/.test-talk.mjs
--   test_paper: read through public by desk/.test-monitor.mjs, desk/.test-online-tests.mjs, desk/.test-university-tests.mjs
--   test_question: read through public by desk/.test-university-tests.mjs
--   timetable_group: read through public by desk/.test-timetable-gen.mjs
--   timetable_group_item: read through public by desk/.test-timetable-gen.mjs
--   timetable_load: read through public by desk/.test-timetable-gen.mjs
--   timetable_period: read through public by desk/.test-substitutions.mjs, desk/.test-timetable-gen.mjs
--   timetable_slot: read through public by desk/.test-substitutions.mjs, desk/.test-timetable-gen.mjs
--   transcript_issue: read through public by desk/.test-transcripts.mjs, desk/.test-transcripts.mjs@HEAD
--   transport_alert: read through public by the deployed transport-alert edge function (supabase/functions/transport-alert)
--   trip: embedded by the deployed transport-alert edge function (via public.transport_alert)
--   v_mark_detail: read through public by supabase/functions/monthly-report/index.ts
--   visitor: read through public by desk/.test-front-desk.mjs, desk/.probe-fd.mjs
-- To put a view back: supabase/rollback/0538_rollback.sql (generated from the live catalog before the drop).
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
declare v text; a text; n text; got int := 0;
begin
  -- audit: 4
  foreach v in array array['access_daily', 'access_log_setting', 'audit_log', 'sign_in_log']::text[] loop
    perform pg_temp.drop_compat('audit', v); got := got + 1;
  end loop;
  -- talk: 6
  foreach v in array array['talk_flag', 'talk_moderator', 'talk_post_edit', 'talk_seen', 'talk_tag', 'talk_thread_tag']::text[] loop
    perform pg_temp.drop_compat('talk', v); got := got + 1;
  end loop;
  -- comms: 4
  foreach v in array array['feedback', 'form_question', 'form_response', 'notification_event_type']::text[] loop
    perform pg_temp.drop_compat('comms', v); got := got + 1;
  end loop;
  -- fees: 8
  foreach v in array array['fee_concession_type', 'fee_head', 'fee_instalment', 'fee_invoice_line', 'fee_late_rule', 'fee_letter_request', 'fee_structure', 'student_concession']::text[] loop
    perform pg_temp.drop_compat('fees', v); got := got + 1;
  end loop;
  -- acad: 48
  foreach v in array array['absence_notice', 'attendance_change_log', 'attendance_correction', 'clearance_dept', 'clearance_item', 'clearance_run', 'co_po_map', 'convocation', 'convocation_entry', 'course_equivalence', 'course_flag', 'course_outcome', 'course_prerequisite', 'course_reply', 'course_ta', 'course_vote', 'course_waitlist', 'external_credit', 'graduation_batch', 'graduation_extra_status', 'graduation_rule', 'graduation_rule_category', 'graduation_rule_course', 'graduation_rule_extra', 'leave_application', 'obe_action', 'obe_part', 'obe_part_mark', 'obe_rubric', 'obe_survey', 'obe_survey_done', 'obe_survey_hit', 'obe_survey_invite', 'obe_survey_item', 'obe_survey_response', 'portfolio_item', 'portfolio_share', 'prerequisite_waiver', 'programme_outcome', 'promotion', 'promotion_recommendation', 'registration_override', 'relaxation_step', 'semester_window_change', 'staff_unavailable', 'syllabus_topic', 'timetable_draft', 'timetable_slot_extra']::text[] loop
    perform pg_temp.drop_compat('acad', v); got := got + 1;
  end loop;
  -- ops: 60
  foreach v in array array['asset', 'asset_event', 'bus_device', 'bus_document', 'bus_fuel_log', 'bus_live', 'bus_pass', 'bus_pass_scan', 'bus_service', 'facility', 'facility_booking', 'front_desk_log', 'gate_log', 'gate_scan_log', 'hostel_checkin_log', 'hostel_complaint', 'hostel_mess_preference', 'hostel_pass', 'hostel_roll', 'inventory_count', 'inventory_purchase_request', 'library_book', 'library_book_link', 'library_book_stock', 'library_copy', 'library_hold', 'library_link', 'library_rfid_import', 'library_rule', 'library_setting', 'library_stock_check', 'library_stock_seen', 'library_visit', 'maintenance_log', 'maintenance_request', 'mess_bill', 'mess_guest', 'mess_meal_log', 'mess_menu', 'mess_plan', 'mess_setting', 'mess_sick_meal', 'mess_stock_issue', 'ops_area_switch', 'ops_audit', 'ops_demo_script', 'ops_file_purge', 'ops_gps_ip', 'ops_role_grant', 'ops_unit', 'ops_unit_staff', 'ops_unit_store', 'pm_schedule', 'route', 'student_transport', 'transport_duty', 'trip_ping', 'trip_stop_event', 'work_order', 'work_order_part']::text[] loop
    perform pg_temp.drop_compat('ops', v); got := got + 1;
  end loop;
  -- exam: 33
  foreach v in array array['assessment_co', 'backlog_batch', 'backlog_batch_member', 'cia_signoff', 'eval_component', 'eval_grade', 'eval_scheme', 'exam_accommodation', 'exam_incident', 'exam_rate', 'exam_remuneration_paid', 'exam_script', 'exam_short_block', 'exam_shortage_allow', 'hpc_input', 'observation', 'question_paper', 'question_paper_access', 'report_coscholastic_area', 'report_grade_band', 'report_scheme_subject', 'report_scheme_term', 'slippage_flag', 'test_admission', 'test_attempt', 'test_bank_question', 'test_code_try', 'test_event', 'test_invigilator', 'transcript_request', 'v_section_distribution', 'v_section_subject_summary', 'v_student_subject_trend']::text[] loop
    perform pg_temp.drop_compat('exam', v); got := got + 1;
  end loop;
  raise notice '0538 dropped % compatibility views', got;
end $drop$;
commit;
notify pgrst, 'reload schema';

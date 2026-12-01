-- Rollback for 0538: recreates the public compatibility views that 0538 dropped, exactly as they were on LIVE
-- (generated from the live catalog before the drop: definition, security_invoker, owner, table and column grants).
-- Recreate only the ones you need: each block stands alone.
begin;

-- audit.access_daily
create view public.access_daily with (security_invoker=true) as
SELECT school_id,
    day,
    actor_id,
    actor_name,
    actor_role,
    kind,
    n,
    odd_n,
    failed_n,
    sensitive_n,
    after_publish_n
   FROM audit.access_daily;
alter view public.access_daily owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.access_daily to service_role;

-- audit.access_log_setting
create view public.access_log_setting with (security_invoker=true) as
SELECT school_id,
    office_can_view,
    reveal_allowed,
    keep_changes_months,
    keep_views_months,
    updated_at
   FROM audit.access_log_setting;
alter view public.access_log_setting owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.access_log_setting to service_role;

-- audit.audit_log
create view public.audit_log with (security_invoker=true) as
SELECT id,
    school_id,
    at,
    actor_id,
    actor_name,
    action,
    entity,
    entity_id,
    label,
    fields
   FROM audit.audit_log;
alter view public.audit_log owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.audit_log to service_role;
grant SELECT on public.audit_log to authenticated;

-- audit.sign_in_log
create view public.sign_in_log with (security_invoker=true) as
SELECT id,
    school_id,
    user_id,
    at
   FROM audit.sign_in_log;
alter view public.sign_in_log owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.sign_in_log to service_role;
grant SELECT on public.sign_in_log to authenticated;

-- talk.talk_flag
create view public.talk_flag with (security_invoker=true) as
SELECT id,
    thread_id,
    reply_id,
    uid,
    reason,
    resolved_at,
    created_at
   FROM talk.talk_flag;
alter view public.talk_flag owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.talk_flag to service_role;

-- talk.talk_moderator
create view public.talk_moderator with (security_invoker=true) as
SELECT id,
    space_id,
    staff_id,
    student_id,
    campus_id,
    named_by,
    created_at
   FROM talk.talk_moderator;
alter view public.talk_moderator owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.talk_moderator to service_role;

-- talk.talk_post_edit
create view public.talk_post_edit with (security_invoker=true) as
SELECT id,
    space_id,
    thread_id,
    reply_id,
    kind,
    title,
    body,
    by_uid,
    at
   FROM talk.talk_post_edit;
alter view public.talk_post_edit owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.talk_post_edit to service_role;

-- talk.talk_seen
create view public.talk_seen with (security_invoker=true) as
SELECT uid,
    space_id,
    seen_at
   FROM talk.talk_seen;
alter view public.talk_seen owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.talk_seen to service_role;

-- talk.talk_tag
create view public.talk_tag with (security_invoker=true) as
SELECT id,
    space_id,
    name,
    campus_id,
    created_at
   FROM talk.talk_tag;
alter view public.talk_tag owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.talk_tag to service_role;

-- talk.talk_thread_tag
create view public.talk_thread_tag with (security_invoker=true) as
SELECT thread_id,
    tag_id
   FROM talk.talk_thread_tag;
alter view public.talk_thread_tag owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.talk_thread_tag to service_role;

-- comms.feedback
create view public.feedback with (security_invoker=true) as
SELECT id,
    student_id,
    section_id,
    from_profile,
    subject,
    body,
    related_announcement_id,
    status,
    response,
    responded_by,
    created_at,
    school_id
   FROM comms.feedback;
alter view public.feedback owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.feedback to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.feedback to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.feedback to service_role;

-- comms.form_question
create view public.form_question with (security_invoker=true) as
SELECT id,
    school_id,
    form_id,
    seq,
    kind,
    prompt,
    hint,
    options,
    config,
    required,
    section_title,
    section_note,
    image_url
   FROM comms.form_question;
alter view public.form_question owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.form_question to service_role;

-- comms.form_response
create view public.form_response with (security_invoker=true) as
SELECT id,
    school_id,
    form_id,
    user_id,
    role,
    section_id,
    answers,
    submitted_at,
    updated_at,
    student_id
   FROM comms.form_response;
alter view public.form_response owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.form_response to service_role;

-- comms.notification_event_type
create view public.notification_event_type with (security_invoker=true) as
SELECT key,
    label,
    urgent,
    channels,
    sort
   FROM comms.notification_event_type;
alter view public.notification_event_type owner to postgres;
grant MAINTAIN, SELECT on public.notification_event_type to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.notification_event_type to service_role;

-- fees.fee_concession_type
create view public.fee_concession_type with (security_invoker=true) as
SELECT id,
    school_id,
    name,
    kind,
    value,
    head_ids,
    auto_rule,
    active,
    created_at
   FROM fees.fee_concession_type;
alter view public.fee_concession_type owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.fee_concession_type to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.fee_concession_type to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.fee_concession_type to service_role;

-- fees.fee_head
create view public.fee_head with (security_invoker=true) as
SELECT id,
    name,
    is_active,
    created_at,
    school_id,
    charge,
    is_tuition
   FROM fees.fee_head;
alter view public.fee_head owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.fee_head to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.fee_head to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.fee_head to service_role;

-- fees.fee_instalment
create view public.fee_instalment with (security_invoker=true) as
SELECT id,
    school_id,
    academic_year_id,
    seq,
    name,
    due_date,
    share_pct,
    auto_raise,
    raise_days_before,
    raised_at,
    created_at
   FROM fees.fee_instalment;
alter view public.fee_instalment owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.fee_instalment to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.fee_instalment to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.fee_instalment to service_role;

-- fees.fee_invoice_line
create view public.fee_invoice_line with (security_invoker=true) as
SELECT id,
    invoice_id,
    fee_head_id,
    amount,
    school_id,
    kind,
    label,
    waived,
    waive_reason
   FROM fees.fee_invoice_line;
alter view public.fee_invoice_line owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.fee_invoice_line to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.fee_invoice_line to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.fee_invoice_line to service_role;

-- fees.fee_late_rule
create view public.fee_late_rule with (security_invoker=true) as
SELECT school_id,
    enabled,
    grace_days,
    kind,
    amount,
    max_amount,
    applies_from,
    updated_at
   FROM fees.fee_late_rule;
alter view public.fee_late_rule owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.fee_late_rule to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.fee_late_rule to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.fee_late_rule to service_role;

-- fees.fee_letter_request
create view public.fee_letter_request with (security_invoker=true) as
SELECT id,
    school_id,
    student_id,
    academic_year_id,
    purpose,
    addressed_to,
    note,
    requested_by,
    requested_name,
    status,
    office_note,
    letter_no,
    content,
    decided_by,
    decided_at,
    created_at
   FROM fees.fee_letter_request;
alter view public.fee_letter_request owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.fee_letter_request to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.fee_letter_request to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.fee_letter_request to service_role;

-- fees.fee_structure
create view public.fee_structure with (security_invoker=true) as
SELECT id,
    academic_year_id,
    class_id,
    fee_head_id,
    amount,
    created_at,
    school_id
   FROM fees.fee_structure;
alter view public.fee_structure owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.fee_structure to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.fee_structure to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.fee_structure to service_role;

-- fees.student_concession
create view public.student_concession with (security_invoker=true) as
SELECT id,
    school_id,
    student_id,
    concession_type_id,
    academic_year_id,
    status,
    is_auto,
    note,
    granted_by,
    created_at
   FROM fees.student_concession;
alter view public.student_concession owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.student_concession to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.student_concession to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.student_concession to service_role;

-- acad.absence_notice
create view public.absence_notice with (security_invoker=true) as
SELECT id,
    student_id,
    section_id,
    academic_year_id,
    on_date,
    reason,
    status,
    explained_by,
    explained_at,
    created_at,
    school_id
   FROM acad.absence_notice;
alter view public.absence_notice owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.absence_notice to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.absence_notice to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.absence_notice to service_role;

-- acad.attendance_change_log
create view public.attendance_change_log with (security_invoker=true) as
SELECT id,
    school_id,
    section_id,
    subject_id,
    on_date,
    period,
    changed_by,
    old_absent,
    new_absent,
    at,
    component,
    reason
   FROM acad.attendance_change_log;
alter view public.attendance_change_log owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.attendance_change_log to service_role;
grant SELECT on public.attendance_change_log to authenticated;

-- acad.attendance_correction
create view public.attendance_correction with (security_invoker=true) as
SELECT id,
    school_id,
    student_id,
    section_id,
    subject_id,
    on_date,
    period,
    reason,
    status,
    requested_by,
    decided_by,
    decided_at,
    decision_note,
    created_at,
    by_parent
   FROM acad.attendance_correction;
alter view public.attendance_correction owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.attendance_correction to service_role;
grant SELECT on public.attendance_correction to authenticated;

-- acad.clearance_dept
create view public.clearance_dept with (security_invoker=true) as
SELECT id,
    school_id,
    code,
    name,
    source,
    access_types,
    staff_ids,
    active,
    sort
   FROM acad.clearance_dept;
alter view public.clearance_dept owner to postgres;
grant DELETE, INSERT, MAINTAIN, SELECT, UPDATE on public.clearance_dept to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.clearance_dept to service_role;

-- acad.clearance_item
create view public.clearance_item with (security_invoker=true) as
SELECT id,
    school_id,
    run_id,
    student_id,
    dept_id,
    status,
    amount,
    note,
    auto_amount,
    auto_note,
    decided_by,
    decided_at
   FROM acad.clearance_item;
alter view public.clearance_item owner to postgres;
grant MAINTAIN, SELECT on public.clearance_item to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.clearance_item to service_role;

-- acad.clearance_run
create view public.clearance_run with (security_invoker=true) as
SELECT id,
    school_id,
    batch_id,
    status,
    closes_on,
    note,
    opened_by,
    opened_at,
    refreshed_at
   FROM acad.clearance_run;
alter view public.clearance_run owner to postgres;
grant MAINTAIN, SELECT on public.clearance_run to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.clearance_run to service_role;

-- acad.co_po_map
create view public.co_po_map with (security_invoker=true) as
SELECT school_id,
    co_id,
    po_id,
    level
   FROM acad.co_po_map;
alter view public.co_po_map owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.co_po_map to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.co_po_map to service_role;

-- acad.convocation
create view public.convocation with (security_invoker=true) as
SELECT id,
    school_id,
    title,
    held_on,
    venue,
    choice_until,
    status,
    medals,
    medal_first_attempt,
    distinction_cgpa,
    first_cgpa,
    second_cgpa,
    graduated_at,
    created_at
   FROM acad.convocation;
alter view public.convocation owner to postgres;
grant DELETE, INSERT, MAINTAIN, SELECT, UPDATE on public.convocation to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.convocation to service_role;

-- acad.convocation_entry
create view public.convocation_entry with (security_invoker=true) as
SELECT id,
    school_id,
    convocation_id,
    student_id,
    batch_id,
    programme_id,
    degree_title,
    division,
    cgpa,
    credits,
    first_attempt,
    rank,
    medal,
    seat_no,
    attendance,
    chosen_at,
    graduated_at
   FROM acad.convocation_entry;
alter view public.convocation_entry owner to postgres;
grant MAINTAIN, SELECT on public.convocation_entry to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.convocation_entry to service_role;

-- acad.course_equivalence
create view public.course_equivalence with (security_invoker=true) as
SELECT university_id,
    from_course_id,
    to_school,
    to_course_id
   FROM acad.course_equivalence;
alter view public.course_equivalence owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.course_equivalence to service_role;
grant SELECT on public.course_equivalence to authenticated;

-- acad.course_flag
create view public.course_flag with (security_invoker=true) as
SELECT id,
    school_id,
    thread_id,
    reply_id,
    uid,
    reason,
    resolved_at,
    created_at
   FROM acad.course_flag;
alter view public.course_flag owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.course_flag to service_role;

-- acad.course_outcome
create view public.course_outcome with (security_invoker=true) as
SELECT id,
    school_id,
    course_id,
    code,
    statement,
    bloom,
    sort,
    target_level
   FROM acad.course_outcome;
alter view public.course_outcome owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.course_outcome to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.course_outcome to service_role;

-- acad.course_prerequisite
create view public.course_prerequisite with (security_invoker=true) as
SELECT id,
    school_id,
    course_id,
    needs_course_id,
    kind,
    created_at,
    min_point
   FROM acad.course_prerequisite;
alter view public.course_prerequisite owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.course_prerequisite to service_role;
grant SELECT on public.course_prerequisite to authenticated;

-- acad.course_reply
create view public.course_reply with (security_invoker=true) as
SELECT id,
    school_id,
    thread_id,
    author_uid,
    author_student,
    author_staff,
    body,
    anonymous,
    hidden,
    hidden_reason,
    upvotes,
    created_at
   FROM acad.course_reply;
alter view public.course_reply owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.course_reply to service_role;

-- acad.course_ta
create view public.course_ta with (security_invoker=true) as
SELECT school_id,
    semester_id,
    course_id,
    student_id,
    named_by,
    created_at
   FROM acad.course_ta;
alter view public.course_ta owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.course_ta to service_role;

-- acad.course_vote
create view public.course_vote with (security_invoker=true) as
SELECT uid,
    school_id,
    thread_id,
    reply_id,
    created_at
   FROM acad.course_vote;
alter view public.course_vote owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.course_vote to service_role;

-- acad.course_waitlist
create view public.course_waitlist with (security_invoker=true) as
SELECT id,
    school_id,
    semester_id,
    student_id,
    programme_course_id,
    sort_key,
    status,
    note,
    created_at,
    decided_at
   FROM acad.course_waitlist;
alter view public.course_waitlist owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.course_waitlist to service_role;
grant SELECT on public.course_waitlist to authenticated;

-- acad.external_credit
create view public.external_credit with (security_invoker=true) as
SELECT id,
    school_id,
    student_id,
    platform,
    course_name,
    provider,
    course_code,
    credits,
    grade,
    completed_on,
    file_key,
    status,
    note,
    created_by,
    created_at,
    decided_by,
    decided_at
   FROM acad.external_credit;
alter view public.external_credit owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.external_credit to service_role;
grant SELECT on public.external_credit to authenticated;

-- acad.graduation_batch
create view public.graduation_batch with (security_invoker=true) as
SELECT id,
    school_id,
    programme_id,
    class_id,
    academic_year_id,
    name,
    created_at
   FROM acad.graduation_batch;
alter view public.graduation_batch owner to postgres;
grant DELETE, INSERT, MAINTAIN, SELECT, UPDATE on public.graduation_batch to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.graduation_batch to service_role;

-- acad.graduation_extra_status
create view public.graduation_extra_status with (security_invoker=true) as
SELECT id,
    school_id,
    extra_id,
    student_id,
    met,
    note,
    decided_by,
    decided_at
   FROM acad.graduation_extra_status;
alter view public.graduation_extra_status owner to postgres;
grant MAINTAIN, SELECT on public.graduation_extra_status to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.graduation_extra_status to service_role;

-- acad.graduation_rule
create view public.graduation_rule with (security_invoker=true) as
SELECT id,
    school_id,
    programme_id,
    degree_title,
    total_credits,
    min_cgpa,
    no_backlogs,
    core_mandatory,
    updated_at
   FROM acad.graduation_rule;
alter view public.graduation_rule owner to postgres;
grant DELETE, INSERT, MAINTAIN, SELECT, UPDATE on public.graduation_rule to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.graduation_rule to service_role;

-- acad.graduation_rule_category
create view public.graduation_rule_category with (security_invoker=true) as
SELECT id,
    school_id,
    programme_id,
    name,
    match,
    kinds,
    min_credits
   FROM acad.graduation_rule_category;
alter view public.graduation_rule_category owner to postgres;
grant DELETE, INSERT, MAINTAIN, SELECT, UPDATE on public.graduation_rule_category to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.graduation_rule_category to service_role;

-- acad.graduation_rule_course
create view public.graduation_rule_course with (security_invoker=true) as
SELECT id,
    school_id,
    programme_id,
    course_id
   FROM acad.graduation_rule_course;
alter view public.graduation_rule_course owner to postgres;
grant DELETE, INSERT, MAINTAIN, SELECT, UPDATE on public.graduation_rule_course to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.graduation_rule_course to service_role;

-- acad.graduation_rule_extra
create view public.graduation_rule_extra with (security_invoker=true) as
SELECT id,
    school_id,
    programme_id,
    label
   FROM acad.graduation_rule_extra;
alter view public.graduation_rule_extra owner to postgres;
grant DELETE, INSERT, MAINTAIN, SELECT, UPDATE on public.graduation_rule_extra to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.graduation_rule_extra to service_role;

-- acad.leave_application
create view public.leave_application with (security_invoker=true) as
SELECT id,
    student_id,
    section_id,
    academic_year_id,
    applied_by,
    from_date,
    to_date,
    reason,
    status,
    decided_by,
    decided_at,
    decision_note,
    created_at,
    school_id,
    kind,
    file_key
   FROM acad.leave_application;
alter view public.leave_application owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.leave_application to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.leave_application to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.leave_application to service_role;

-- acad.obe_action
create view public.obe_action with (security_invoker=true) as
SELECT id,
    school_id,
    academic_year_id,
    co_id,
    po_id,
    attained,
    target,
    action,
    owner_staff_id,
    due_on,
    status,
    outcome,
    created_by,
    created_at,
    closed_at
   FROM acad.obe_action;
alter view public.obe_action owner to postgres;
grant MAINTAIN, REFERENCES, SELECT, TRIGGER on public.obe_action to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.obe_action to service_role;

-- acad.obe_part
create view public.obe_part with (security_invoker=true) as
SELECT id,
    school_id,
    assessment_id,
    rubric_id,
    seq,
    label,
    description,
    max_marks,
    co_id
   FROM acad.obe_part;
alter view public.obe_part owner to postgres;
grant MAINTAIN, REFERENCES, SELECT, TRIGGER on public.obe_part to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.obe_part to service_role;

-- acad.obe_part_mark
create view public.obe_part_mark with (security_invoker=true) as
SELECT school_id,
    part_id,
    student_id,
    marks,
    level,
    entered_by,
    updated_at
   FROM acad.obe_part_mark;
alter view public.obe_part_mark owner to postgres;
grant MAINTAIN, REFERENCES, SELECT, TRIGGER on public.obe_part_mark to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.obe_part_mark to service_role;

-- acad.obe_rubric
create view public.obe_rubric with (security_invoker=true) as
SELECT id,
    school_id,
    academic_year_id,
    section_id,
    subject_id,
    title,
    kind,
    homework_id,
    levels,
    created_by,
    created_at
   FROM acad.obe_rubric;
alter view public.obe_rubric owner to postgres;
grant MAINTAIN, REFERENCES, SELECT, TRIGGER on public.obe_rubric to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.obe_rubric to service_role;

-- acad.obe_survey
create view public.obe_survey with (security_invoker=true) as
SELECT id,
    school_id,
    academic_year_id,
    kind,
    course_id,
    programme_id,
    title,
    scale_max,
    status,
    closes_at,
    link_token,
    max_responses,
    created_by,
    created_at,
    opened_at
   FROM acad.obe_survey;
alter view public.obe_survey owner to postgres;
grant MAINTAIN, REFERENCES, SELECT, TRIGGER on public.obe_survey to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.obe_survey to service_role;

-- acad.obe_survey_done
create view public.obe_survey_done with (security_invoker=true) as
SELECT school_id,
    survey_id,
    student_id
   FROM acad.obe_survey_done;
alter view public.obe_survey_done owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.obe_survey_done to service_role;

-- acad.obe_survey_hit
create view public.obe_survey_hit with (security_invoker=true) as
SELECT id,
    school_id,
    survey_id,
    ip_hash,
    at
   FROM acad.obe_survey_hit;
alter view public.obe_survey_hit owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.obe_survey_hit to service_role;

-- acad.obe_survey_invite
create view public.obe_survey_invite with (security_invoker=true) as
SELECT id,
    school_id,
    survey_id,
    token,
    label,
    used_at,
    created_at
   FROM acad.obe_survey_invite;
alter view public.obe_survey_invite owner to postgres;
grant MAINTAIN, REFERENCES, SELECT, TRIGGER on public.obe_survey_invite to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.obe_survey_invite to service_role;

-- acad.obe_survey_item
create view public.obe_survey_item with (security_invoker=true) as
SELECT id,
    school_id,
    survey_id,
    seq,
    co_id,
    po_id,
    prompt
   FROM acad.obe_survey_item;
alter view public.obe_survey_item owner to postgres;
grant MAINTAIN, REFERENCES, SELECT, TRIGGER on public.obe_survey_item to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.obe_survey_item to service_role;

-- acad.obe_survey_response
create view public.obe_survey_response with (security_invoker=true) as
SELECT id,
    school_id,
    survey_id,
    source,
    respondent_name,
    organisation,
    ratings,
    answered_on
   FROM acad.obe_survey_response;
alter view public.obe_survey_response owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.obe_survey_response to service_role;

-- acad.portfolio_item
create view public.portfolio_item with (security_invoker=true) as
SELECT id,
    school_id,
    student_id,
    section,
    title,
    organisation,
    started_on,
    ended_on,
    description,
    link_url,
    file_key,
    file_name,
    visibility,
    verified_by,
    verified_at,
    verify_note,
    created_at,
    updated_at
   FROM acad.portfolio_item;
alter view public.portfolio_item owner to postgres;
grant MAINTAIN, SELECT on public.portfolio_item to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.portfolio_item to service_role;

-- acad.portfolio_share
create view public.portfolio_share with (security_invoker=true) as
SELECT id,
    school_id,
    student_id,
    token,
    label,
    expires_at,
    revoked_at,
    views,
    last_viewed_at,
    created_at
   FROM acad.portfolio_share;
alter view public.portfolio_share owner to postgres;
grant MAINTAIN, SELECT on public.portfolio_share to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.portfolio_share to service_role;

-- acad.prerequisite_waiver
create view public.prerequisite_waiver with (security_invoker=true) as
SELECT id,
    school_id,
    student_id,
    course_id,
    reason,
    waived_by,
    created_at
   FROM acad.prerequisite_waiver;
alter view public.prerequisite_waiver owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.prerequisite_waiver to service_role;
grant SELECT on public.prerequisite_waiver to authenticated;

-- acad.programme_outcome
create view public.programme_outcome with (security_invoker=true) as
SELECT id,
    school_id,
    programme_id,
    kind,
    code,
    statement,
    sort,
    target_level
   FROM acad.programme_outcome;
alter view public.programme_outcome owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.programme_outcome to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.programme_outcome to service_role;

-- acad.promotion
create view public.promotion with (security_invoker=true) as
SELECT id,
    student_id,
    from_year_id,
    to_year_id,
    from_section_id,
    to_section_id,
    outcome,
    decided_by,
    created_at,
    school_id
   FROM acad.promotion;
alter view public.promotion owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.promotion to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.promotion to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.promotion to service_role;

-- acad.promotion_recommendation
create view public.promotion_recommendation with (security_invoker=true) as
SELECT id,
    school_id,
    student_id,
    from_year_id,
    to_year_id,
    section_id,
    outcome,
    remark,
    status,
    recommended_by,
    recommended_at,
    decided_by,
    decided_at,
    decision_note
   FROM acad.promotion_recommendation;
alter view public.promotion_recommendation owner to postgres;
grant MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE on public.promotion_recommendation to anon;
grant MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE on public.promotion_recommendation to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.promotion_recommendation to service_role;

-- acad.registration_override
create view public.registration_override with (security_invoker=true) as
SELECT id,
    school_id,
    semester_id,
    student_id,
    programme_course_id,
    kind,
    label,
    reason,
    by_staff,
    by_user,
    created_at
   FROM acad.registration_override;
alter view public.registration_override owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.registration_override to service_role;
grant SELECT on public.registration_override to authenticated;

-- acad.relaxation_step
create view public.relaxation_step with (security_invoker=true) as
SELECT id,
    school_id,
    request_id,
    step_no,
    as_type,
    staff_id,
    decision,
    note,
    at
   FROM acad.relaxation_step;
alter view public.relaxation_step owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.relaxation_step to service_role;
grant SELECT on public.relaxation_step to authenticated;

-- acad.semester_window_change
create view public.semester_window_change with (security_invoker=true) as
SELECT id,
    school_id,
    semester_id,
    field,
    old_value,
    new_value,
    reason,
    changed_by,
    changed_at
   FROM acad.semester_window_change;
alter view public.semester_window_change owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.semester_window_change to service_role;
grant SELECT on public.semester_window_change to authenticated;

-- acad.staff_unavailable
create view public.staff_unavailable with (security_invoker=true) as
SELECT school_id,
    staff_id,
    day_of_week,
    period_no
   FROM acad.staff_unavailable;
alter view public.staff_unavailable owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.staff_unavailable to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.staff_unavailable to service_role;

-- acad.syllabus_topic
create view public.syllabus_topic with (security_invoker=true) as
SELECT id,
    school_id,
    unit_id,
    seq,
    title
   FROM acad.syllabus_topic;
alter view public.syllabus_topic owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.syllabus_topic to service_role;
grant SELECT on public.syllabus_topic to authenticated;

-- acad.timetable_draft
create view public.timetable_draft with (security_invoker=true) as
SELECT id,
    school_id,
    academic_year_id,
    name,
    section_ids,
    rows,
    created_at
   FROM acad.timetable_draft;
alter view public.timetable_draft owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE on public.timetable_draft to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.timetable_draft to service_role;

-- acad.timetable_slot_extra
create view public.timetable_slot_extra with (security_invoker=true) as
SELECT slot_id,
    school_id,
    subject_id,
    staff_id
   FROM acad.timetable_slot_extra;
alter view public.timetable_slot_extra owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.timetable_slot_extra to service_role;
grant SELECT on public.timetable_slot_extra to authenticated;

-- ops.asset
create view public.asset with (security_invoker=true) as
SELECT id,
    school_id,
    unit_id,
    facility_id,
    code,
    name,
    category,
    make,
    model,
    serial_no,
    purchase_date,
    purchase_value,
    supplier,
    invoice_no,
    warranty_to,
    amc_vendor,
    amc_contact,
    amc_from,
    amc_to,
    amc_cost,
    amc_visits_per_year,
    status,
    assigned_staff_id,
    notes,
    created_by,
    created_at
   FROM ops.asset;
alter view public.asset owner to postgres;
grant INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.asset to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.asset to service_role;

-- ops.asset_event
create view public.asset_event with (security_invoker=true) as
SELECT id,
    school_id,
    asset_id,
    kind,
    on_date,
    from_unit_id,
    to_unit_id,
    cost,
    work_order_id,
    note,
    by_staff_id,
    created_at
   FROM ops.asset_event;
alter view public.asset_event owner to postgres;
grant INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER on public.asset_event to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.asset_event to service_role;

-- ops.bus_device
create view public.bus_device with (security_invoker=true) as
SELECT id,
    school_id,
    bus_id,
    name,
    kind,
    token_hash,
    token_hint,
    active,
    auto_trip,
    last_seen_at,
    last_ping_at,
    last_ip,
    last_lat,
    last_lng,
    total_pings,
    win_start,
    win_count,
    created_by,
    created_at
   FROM ops.bus_device;
alter view public.bus_device owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.bus_device to service_role;
grant SELECT (id) on public.bus_device to authenticated;
grant SELECT (school_id) on public.bus_device to authenticated;
grant SELECT (bus_id) on public.bus_device to authenticated;
grant SELECT (name) on public.bus_device to authenticated;
grant SELECT (kind) on public.bus_device to authenticated;
grant SELECT (token_hint) on public.bus_device to authenticated;
grant SELECT (active) on public.bus_device to authenticated;
grant SELECT (auto_trip) on public.bus_device to authenticated;
grant SELECT (last_seen_at) on public.bus_device to authenticated;
grant SELECT (last_ping_at) on public.bus_device to authenticated;
grant SELECT (last_ip) on public.bus_device to authenticated;
grant SELECT (last_lat) on public.bus_device to authenticated;
grant SELECT (last_lng) on public.bus_device to authenticated;
grant SELECT (total_pings) on public.bus_device to authenticated;
grant SELECT (created_at) on public.bus_device to authenticated;

-- ops.bus_document
create view public.bus_document with (security_invoker=true) as
SELECT id,
    school_id,
    bus_id,
    staff_id,
    kind,
    doc_no,
    issued_on,
    expires_on,
    notes,
    created_by,
    created_at,
    updated_at
   FROM ops.bus_document;
alter view public.bus_document owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.bus_document to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.bus_document to service_role;

-- ops.bus_fuel_log
create view public.bus_fuel_log with (security_invoker=true) as
SELECT id,
    school_id,
    bus_id,
    filled_on,
    litres,
    amount,
    odometer_km,
    full_tank,
    station,
    notes,
    created_by,
    created_at
   FROM ops.bus_fuel_log;
alter view public.bus_fuel_log owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.bus_fuel_log to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.bus_fuel_log to service_role;

-- ops.bus_live
create view public.bus_live with (security_invoker=true) as
SELECT bus_id,
    trip_id,
    route_id,
    lat,
    lng,
    speed_kmh,
    heading,
    next_stop_id,
    eta_seconds,
    stops_remaining,
    is_running,
    updated_at,
    school_id
   FROM ops.bus_live;
alter view public.bus_live owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.bus_live to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.bus_live to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.bus_live to service_role;

-- ops.bus_pass
create view public.bus_pass with (security_invoker=true) as
SELECT id,
    school_id,
    student_transport_id,
    student_id,
    academic_year_id,
    code,
    valid_to,
    status,
    issued_by,
    issued_at,
    revoked_at
   FROM ops.bus_pass;
alter view public.bus_pass owner to postgres;
grant MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE on public.bus_pass to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.bus_pass to service_role;

-- ops.bus_pass_scan
create view public.bus_pass_scan with (security_invoker=true) as
SELECT id,
    school_id,
    pass_id,
    bus_id,
    result,
    scanned_by,
    at
   FROM ops.bus_pass_scan;
alter view public.bus_pass_scan owner to postgres;
grant MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE on public.bus_pass_scan to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.bus_pass_scan to service_role;

-- ops.bus_service
create view public.bus_service with (security_invoker=true) as
SELECT id,
    school_id,
    bus_id,
    kind,
    done_on,
    odometer_km,
    cost,
    vendor,
    notes,
    next_due_on,
    next_due_km,
    created_by,
    created_at
   FROM ops.bus_service;
alter view public.bus_service owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.bus_service to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.bus_service to service_role;

-- ops.facility
create view public.facility with (security_invoker=true) as
SELECT id,
    school_id,
    zone_unit_id,
    name,
    code,
    kind,
    building,
    floor,
    capacity,
    bookable,
    needs_approval,
    exam_room_id,
    features,
    active,
    created_by,
    created_at
   FROM ops.facility;
alter view public.facility owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.facility to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.facility to service_role;

-- ops.facility_booking
create view public.facility_booking with (security_invoker=true) as
SELECT id,
    school_id,
    unit_id,
    facility_id,
    series_id,
    by_staff_id,
    booked_by,
    purpose,
    attendees,
    starts_at,
    ends_at,
    status,
    decided_by,
    decided_at,
    decision_note,
    created_at
   FROM ops.facility_booking;
alter view public.facility_booking owner to postgres;
grant MAINTAIN, REFERENCES, SELECT, TRIGGER on public.facility_booking to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.facility_booking to service_role;

-- ops.front_desk_log
create view public.front_desk_log with (security_invoker=true) as
SELECT id,
    school_id,
    ops_unit_id,
    kind,
    name,
    phone,
    subject,
    for_person,
    ref_no,
    detail,
    status,
    closed_at,
    closed_by,
    close_note,
    by_staff,
    created_at
   FROM ops.front_desk_log;
alter view public.front_desk_log owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.front_desk_log to service_role;
grant SELECT on public.front_desk_log to authenticated;
grant INSERT (ops_unit_id) on public.front_desk_log to authenticated;
grant INSERT (kind) on public.front_desk_log to authenticated;
grant INSERT (name) on public.front_desk_log to authenticated;
grant INSERT (phone) on public.front_desk_log to authenticated;
grant INSERT (subject) on public.front_desk_log to authenticated;
grant INSERT (for_person) on public.front_desk_log to authenticated;
grant UPDATE (for_person) on public.front_desk_log to authenticated;
grant INSERT (ref_no) on public.front_desk_log to authenticated;
grant INSERT (detail) on public.front_desk_log to authenticated;
grant UPDATE (detail) on public.front_desk_log to authenticated;
grant UPDATE (status) on public.front_desk_log to authenticated;
grant UPDATE (closed_at) on public.front_desk_log to authenticated;
grant UPDATE (closed_by) on public.front_desk_log to authenticated;
grant UPDATE (close_note) on public.front_desk_log to authenticated;

-- ops.gate_log
create view public.gate_log with (security_invoker=true) as
SELECT id,
    school_id,
    ops_unit_id,
    at,
    direction,
    subject,
    student_id,
    staff_id,
    visitor_id,
    gate_pass_id,
    label,
    vehicle_no,
    result,
    note,
    source,
    by_staff
   FROM ops.gate_log;
alter view public.gate_log owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.gate_log to service_role;
grant SELECT on public.gate_log to authenticated;
grant INSERT (ops_unit_id) on public.gate_log to authenticated;
grant INSERT (direction) on public.gate_log to authenticated;
grant INSERT (subject) on public.gate_log to authenticated;
grant INSERT (label) on public.gate_log to authenticated;
grant INSERT (vehicle_no) on public.gate_log to authenticated;
grant INSERT (note) on public.gate_log to authenticated;

-- ops.gate_scan_log
create view public.gate_scan_log with (security_invoker=true) as
SELECT id,
    school_id,
    student_id,
    scanned_by,
    result,
    at,
    ops_unit_id
   FROM ops.gate_scan_log;
alter view public.gate_scan_log owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.gate_scan_log to service_role;
grant SELECT on public.gate_scan_log to authenticated;

-- ops.hostel_checkin_log
create view public.hostel_checkin_log with (security_invoker=true) as
SELECT id,
    school_id,
    unit_id,
    hostel_id,
    student_id,
    kind,
    at,
    pass_id,
    visitor_name,
    visitor_relation,
    visitor_phone,
    note,
    by_staff
   FROM ops.hostel_checkin_log;
alter view public.hostel_checkin_log owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.hostel_checkin_log to service_role;
grant SELECT on public.hostel_checkin_log to authenticated;

-- ops.hostel_complaint
create view public.hostel_complaint with (security_invoker=true) as
SELECT id,
    school_id,
    unit_id,
    hostel_id,
    room_id,
    student_id,
    kind,
    category,
    title,
    detail,
    status,
    assigned_staff_id,
    resolution,
    raised_by,
    raised_by_staff,
    created_at,
    updated_at,
    resolved_at
   FROM ops.hostel_complaint;
alter view public.hostel_complaint owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.hostel_complaint to service_role;
grant SELECT on public.hostel_complaint to authenticated;

-- ops.hostel_mess_preference
create view public.hostel_mess_preference with (security_invoker=true) as
SELECT student_id,
    school_id,
    diet,
    avoid,
    updated_by,
    updated_at
   FROM ops.hostel_mess_preference;
alter view public.hostel_mess_preference owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.hostel_mess_preference to service_role;
grant SELECT on public.hostel_mess_preference to authenticated;

-- ops.hostel_pass
create view public.hostel_pass with (security_invoker=true) as
SELECT id,
    school_id,
    student_id,
    hostel_id,
    kind,
    reason,
    out_at,
    back_by,
    status,
    requested_by,
    decided_by,
    decision_note,
    left_at,
    returned_at,
    created_at
   FROM ops.hostel_pass;
alter view public.hostel_pass owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.hostel_pass to service_role;
grant SELECT on public.hostel_pass to authenticated;

-- ops.hostel_roll
create view public.hostel_roll with (security_invoker=true) as
SELECT school_id,
    hostel_id,
    on_date,
    student_id,
    status,
    marked_by,
    marked_at
   FROM ops.hostel_roll;
alter view public.hostel_roll owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.hostel_roll to service_role;
grant SELECT on public.hostel_roll to authenticated;

-- ops.inventory_count
create view public.inventory_count with (security_invoker=true) as
SELECT id,
    school_id,
    store_unit_id,
    item_id,
    system_qty,
    counted_qty,
    variance,
    note,
    move_id,
    by_staff,
    at
   FROM ops.inventory_count;
alter view public.inventory_count owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.inventory_count to service_role;
grant SELECT on public.inventory_count to authenticated;

-- ops.inventory_purchase_request
create view public.inventory_purchase_request with (security_invoker=true) as
SELECT id,
    school_id,
    store_unit_id,
    item_id,
    item_name,
    qty,
    unit,
    est_cost,
    needed_by,
    reason,
    vendor,
    status,
    requested_by,
    decided_by,
    decided_at,
    decision_note,
    received_qty,
    received_at,
    created_at
   FROM ops.inventory_purchase_request;
alter view public.inventory_purchase_request owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.inventory_purchase_request to service_role;
grant SELECT on public.inventory_purchase_request to authenticated;
grant INSERT (store_unit_id) on public.inventory_purchase_request to authenticated;
grant INSERT (item_id) on public.inventory_purchase_request to authenticated;
grant INSERT (item_name) on public.inventory_purchase_request to authenticated;
grant INSERT (qty) on public.inventory_purchase_request to authenticated;
grant UPDATE (qty) on public.inventory_purchase_request to authenticated;
grant INSERT (unit) on public.inventory_purchase_request to authenticated;
grant INSERT (est_cost) on public.inventory_purchase_request to authenticated;
grant UPDATE (est_cost) on public.inventory_purchase_request to authenticated;
grant INSERT (needed_by) on public.inventory_purchase_request to authenticated;
grant UPDATE (needed_by) on public.inventory_purchase_request to authenticated;
grant INSERT (reason) on public.inventory_purchase_request to authenticated;
grant UPDATE (reason) on public.inventory_purchase_request to authenticated;
grant INSERT (vendor) on public.inventory_purchase_request to authenticated;
grant UPDATE (vendor) on public.inventory_purchase_request to authenticated;
grant UPDATE (status) on public.inventory_purchase_request to authenticated;

-- ops.library_book
create view public.library_book with (security_invoker=true) as
SELECT id,
    accession_no,
    title,
    author,
    publisher,
    isbn,
    category,
    language,
    shelf,
    copies_total,
    is_active,
    added_by,
    created_at,
    school_id,
    library_branch_id
   FROM ops.library_book;
alter view public.library_book owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.library_book to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.library_book to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.library_book to service_role;

-- ops.library_book_link
create view public.library_book_link with (security_invoker=true) as
SELECT id,
    school_id,
    book_id,
    kind,
    label,
    url,
    created_by,
    created_at
   FROM ops.library_book_link;
alter view public.library_book_link owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.library_book_link to service_role;
grant SELECT on public.library_book_link to authenticated;

-- ops.library_book_stock
create view public.library_book_stock with (security_invoker=true) as
SELECT id,
    accession_no,
    title,
    author,
    publisher,
    isbn,
    category,
    language,
    shelf,
    copies_total,
    is_active,
    created_at,
    copies_out,
    copies_available
   FROM ops.library_book_stock;
alter view public.library_book_stock owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.library_book_stock to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.library_book_stock to service_role;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.library_book_stock to anon;

-- ops.library_copy
create view public.library_copy with (security_invoker=true) as
SELECT id,
    school_id,
    book_id,
    branch_unit_id,
    copy_no,
    barcode,
    rfid_tag,
    status,
    note,
    created_at,
    updated_at
   FROM ops.library_copy;
alter view public.library_copy owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.library_copy to service_role;
grant SELECT on public.library_copy to authenticated;
grant INSERT (book_id) on public.library_copy to authenticated;
grant INSERT (copy_no) on public.library_copy to authenticated;
grant INSERT (barcode) on public.library_copy to authenticated;
grant UPDATE (barcode) on public.library_copy to authenticated;
grant INSERT (rfid_tag) on public.library_copy to authenticated;
grant UPDATE (rfid_tag) on public.library_copy to authenticated;
grant INSERT (note) on public.library_copy to authenticated;
grant UPDATE (note) on public.library_copy to authenticated;

-- ops.library_hold
create view public.library_hold with (security_invoker=true) as
SELECT id,
    school_id,
    book_id,
    student_id,
    status,
    ready_at,
    created_at
   FROM ops.library_hold;
alter view public.library_hold owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.library_hold to service_role;
grant SELECT on public.library_hold to authenticated;

-- ops.library_link
create view public.library_link with (security_invoker=true) as
SELECT id,
    school_id,
    kind,
    title,
    url,
    note,
    created_at
   FROM ops.library_link;
alter view public.library_link owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.library_link to service_role;
grant SELECT on public.library_link to authenticated;

-- ops.library_rfid_import
create view public.library_rfid_import with (security_invoker=true) as
SELECT id,
    school_id,
    branch_unit_id,
    file_name,
    rows_total,
    rows_ok,
    rows_failed,
    errors,
    by_staff,
    created_at
   FROM ops.library_rfid_import;
alter view public.library_rfid_import owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.library_rfid_import to service_role;
grant SELECT on public.library_rfid_import to authenticated;

-- ops.library_rule
create view public.library_rule with (security_invoker=true) as
SELECT id,
    school_id,
    branch_unit_id,
    loan_days_student,
    loan_days_staff,
    max_books_student,
    max_books_staff,
    fine_per_day,
    fine_cap,
    renewals_max,
    updated_at
   FROM ops.library_rule;
alter view public.library_rule owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.library_rule to service_role;
grant SELECT on public.library_rule to authenticated;

-- ops.library_setting
create view public.library_setting with (security_invoker=true) as
SELECT id,
    loan_days_student,
    loan_days_staff,
    max_books_student,
    max_books_staff,
    fine_per_day,
    updated_at,
    school_id
   FROM ops.library_setting;
alter view public.library_setting owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.library_setting to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.library_setting to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.library_setting to service_role;

-- ops.library_stock_check
create view public.library_stock_check with (security_invoker=true) as
SELECT id,
    school_id,
    branch_unit_id,
    started_at,
    closed_at,
    by_staff,
    note,
    copies_expected,
    copies_seen,
    copies_missing
   FROM ops.library_stock_check;
alter view public.library_stock_check owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.library_stock_check to service_role;
grant SELECT on public.library_stock_check to authenticated;

-- ops.library_stock_seen
create view public.library_stock_seen with (security_invoker=true) as
SELECT check_id,
    copy_id,
    school_id,
    seen_at
   FROM ops.library_stock_seen;
alter view public.library_stock_seen owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.library_stock_seen to service_role;
grant SELECT on public.library_stock_seen to authenticated;

-- ops.library_visit
create view public.library_visit with (security_invoker=true) as
SELECT id,
    school_id,
    branch_unit_id,
    student_id,
    staff_id,
    guest_name,
    in_at,
    out_at,
    source,
    by_staff
   FROM ops.library_visit;
alter view public.library_visit owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.library_visit to service_role;
grant SELECT on public.library_visit to authenticated;

-- ops.maintenance_log
create view public.maintenance_log with (security_invoker=true) as
SELECT id,
    school_id,
    request_id,
    work_order_id,
    at,
    by_user,
    by_name,
    action,
    note
   FROM ops.maintenance_log;
alter view public.maintenance_log owner to postgres;
grant MAINTAIN, REFERENCES, SELECT, TRIGGER on public.maintenance_log to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.maintenance_log to service_role;

-- ops.maintenance_request
create view public.maintenance_request with (security_invoker=true) as
SELECT id,
    school_id,
    unit_id,
    hostel_unit_id,
    facility_id,
    hostel_room_id,
    asset_id,
    location,
    category,
    priority,
    title,
    description,
    photo_path,
    status,
    raised_by,
    raised_staff_id,
    raised_student_id,
    sla_due_at,
    done_at,
    closed_at,
    created_at,
    respond_due_at,
    first_response_at
   FROM ops.maintenance_request;
alter view public.maintenance_request owner to postgres;
grant MAINTAIN, REFERENCES, SELECT, TRIGGER on public.maintenance_request to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.maintenance_request to service_role;

-- ops.mess_bill
create view public.mess_bill with (security_invoker=true) as
SELECT id,
    school_id,
    mess_id,
    student_id,
    month,
    meals,
    rebate_days,
    guest_amount,
    amount,
    detail,
    status,
    fee_invoice_id,
    posted_at,
    posted_by,
    cancel_reason,
    created_at
   FROM ops.mess_bill;
alter view public.mess_bill owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.mess_bill to service_role;
grant SELECT on public.mess_bill to authenticated;

-- ops.mess_guest
create view public.mess_guest with (security_invoker=true) as
SELECT id,
    school_id,
    mess_id,
    on_date,
    meal,
    guest_name,
    guests,
    rate,
    bill_student_id,
    paid_cash,
    note,
    by_staff,
    at
   FROM ops.mess_guest;
alter view public.mess_guest owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.mess_guest to service_role;
grant SELECT on public.mess_guest to authenticated;

-- ops.mess_meal_log
create view public.mess_meal_log with (security_invoker=true) as
SELECT id,
    school_id,
    mess_id,
    student_id,
    on_date,
    meal,
    status,
    source,
    at,
    by_staff
   FROM ops.mess_meal_log;
alter view public.mess_meal_log owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.mess_meal_log to service_role;
grant SELECT on public.mess_meal_log to authenticated;

-- ops.mess_menu
create view public.mess_menu with (security_invoker=true) as
SELECT id,
    school_id,
    mess_id,
    on_date,
    meal,
    items,
    veg,
    note,
    updated_by
   FROM ops.mess_menu;
alter view public.mess_menu owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.mess_menu to service_role;
grant SELECT on public.mess_menu to authenticated;

-- ops.mess_plan
create view public.mess_plan with (security_invoker=true) as
SELECT id,
    school_id,
    mess_id,
    student_id,
    from_date,
    to_date,
    meals,
    created_by,
    created_at
   FROM ops.mess_plan;
alter view public.mess_plan owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.mess_plan to service_role;
grant SELECT on public.mess_plan to authenticated;

-- ops.mess_setting
create view public.mess_setting with (security_invoker=true) as
SELECT unit_id,
    school_id,
    hostel_id,
    capacity,
    billing,
    rate_breakfast,
    rate_lunch,
    rate_snacks,
    rate_dinner,
    monthly_rate,
    rebate_min_days,
    guest_rate,
    skip_cutoff_hours,
    fee_due_days,
    meals,
    updated_at
   FROM ops.mess_setting;
alter view public.mess_setting owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.mess_setting to service_role;
grant SELECT on public.mess_setting to authenticated;

-- ops.mess_sick_meal
create view public.mess_sick_meal with (security_invoker=true) as
SELECT id,
    school_id,
    mess_id,
    student_id,
    from_date,
    to_date,
    meals,
    service,
    status,
    requested_by,
    by_staff,
    decided_by,
    created_at
   FROM ops.mess_sick_meal;
alter view public.mess_sick_meal owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.mess_sick_meal to service_role;
grant SELECT on public.mess_sick_meal to authenticated;

-- ops.mess_stock_issue
create view public.mess_stock_issue with (security_invoker=true) as
SELECT id,
    school_id,
    mess_id,
    item_id,
    qty,
    on_date,
    note,
    move_id,
    by_staff,
    at
   FROM ops.mess_stock_issue;
alter view public.mess_stock_issue owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.mess_stock_issue to service_role;
grant SELECT on public.mess_stock_issue to authenticated;

-- ops.ops_area_switch
create view public.ops_area_switch with (security_invoker=true) as
SELECT school_id,
    area,
    is_on,
    changed_by,
    changed_at
   FROM ops.ops_area_switch;
alter view public.ops_area_switch owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.ops_area_switch to service_role;
grant SELECT on public.ops_area_switch to authenticated;

-- ops.ops_audit
create view public.ops_audit with (security_invoker=true) as
SELECT id,
    school_id,
    at,
    actor_id,
    actor_name,
    area,
    unit_id,
    action,
    entity,
    entity_id,
    label,
    detail,
    ip,
    ua
   FROM ops.ops_audit;
alter view public.ops_audit owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.ops_audit to service_role;
grant SELECT on public.ops_audit to authenticated;

-- ops.ops_demo_script
create view public.ops_demo_script with (security_invoker=true) as
SELECT name,
    remove_sql,
    build_sql,
    updated_at
   FROM ops.ops_demo_script;
alter view public.ops_demo_script owner to postgres;

-- ops.ops_file_purge
create view public.ops_file_purge with (security_invoker=true) as
SELECT id,
    school_id,
    key,
    kind,
    tries,
    last_error,
    next_at,
    created_at
   FROM ops.ops_file_purge;
alter view public.ops_file_purge owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.ops_file_purge to service_role;

-- ops.ops_gps_ip
create view public.ops_gps_ip with (security_invoker=true) as
SELECT ip,
    win_start,
    n,
    misses
   FROM ops.ops_gps_ip;
alter view public.ops_gps_ip owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.ops_gps_ip to service_role;

-- ops.ops_role_grant
create view public.ops_role_grant with (security_invoker=true) as
SELECT id,
    school_id,
    staff_id,
    role,
    starts_on,
    ends_on,
    created_by,
    created_at
   FROM ops.ops_role_grant;
alter view public.ops_role_grant owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.ops_role_grant to service_role;
grant SELECT on public.ops_role_grant to authenticated;

-- ops.ops_unit
create view public.ops_unit with (security_invoker=true) as
SELECT id,
    school_id,
    kind,
    name,
    code,
    parent_id,
    legacy_ref,
    active,
    created_at
   FROM ops.ops_unit;
alter view public.ops_unit owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.ops_unit to service_role;
grant SELECT on public.ops_unit to authenticated;

-- ops.ops_unit_staff
create view public.ops_unit_staff with (security_invoker=true) as
SELECT id,
    school_id,
    unit_id,
    staff_id,
    unit_role,
    starts_on,
    ends_on,
    legacy,
    created_by,
    created_at
   FROM ops.ops_unit_staff;
alter view public.ops_unit_staff owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.ops_unit_staff to service_role;
grant SELECT on public.ops_unit_staff to authenticated;

-- ops.ops_unit_store
create view public.ops_unit_store with (security_invoker=true) as
SELECT id,
    school_id,
    unit_id,
    store_unit_id,
    created_by,
    created_at
   FROM ops.ops_unit_store;
alter view public.ops_unit_store owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.ops_unit_store to service_role;
grant SELECT on public.ops_unit_store to authenticated;

-- ops.pm_schedule
create view public.pm_schedule with (security_invoker=true) as
SELECT id,
    school_id,
    unit_id,
    asset_id,
    facility_id,
    title,
    category,
    every_n,
    every_unit,
    next_due,
    lead_days,
    assignee_staff_id,
    vendor,
    active,
    last_generated_on,
    created_at
   FROM ops.pm_schedule;
alter view public.pm_schedule owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.pm_schedule to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.pm_schedule to service_role;

-- ops.route
create view public.route with (security_invoker=true) as
SELECT id,
    school_id,
    code,
    name,
    notes,
    is_active,
    created_at,
    updated_at,
    annual_fee,
    ops_unit_id
   FROM ops.route;
alter view public.route owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.route to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.route to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.route to service_role;

-- ops.student_transport
create view public.student_transport with (security_invoker=true) as
SELECT id,
    student_id,
    academic_year_id,
    route_id,
    pickup_stop_id,
    drop_stop_id,
    is_active,
    created_at,
    updated_at,
    school_id
   FROM ops.student_transport;
alter view public.student_transport owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.student_transport to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.student_transport to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.student_transport to service_role;

-- ops.transport_duty
create view public.transport_duty with (security_invoker=true) as
SELECT id,
    school_id,
    bus_assignment_id,
    on_date,
    shift,
    driver_staff_id,
    conductor_staff_id,
    status,
    note,
    created_by,
    created_at,
    updated_at
   FROM ops.transport_duty;
alter view public.transport_duty owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.transport_duty to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.transport_duty to service_role;

-- ops.trip_ping
create view public.trip_ping with (security_invoker=true) as
SELECT id,
    trip_id,
    captured_at,
    device_at,
    lat,
    lng,
    speed_kmh,
    heading,
    accuracy_m,
    battery_pct,
    school_id
   FROM ops.trip_ping;
alter view public.trip_ping owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.trip_ping to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.trip_ping to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.trip_ping to service_role;

-- ops.trip_stop_event
create view public.trip_stop_event with (security_invoker=true) as
SELECT id,
    trip_id,
    route_stop_id,
    event,
    at,
    is_manual,
    school_id
   FROM ops.trip_stop_event;
alter view public.trip_stop_event owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.trip_stop_event to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.trip_stop_event to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.trip_stop_event to service_role;

-- ops.work_order
create view public.work_order with (security_invoker=true) as
SELECT id,
    school_id,
    unit_id,
    request_id,
    pm_schedule_id,
    pm_due_on,
    asset_id,
    facility_id,
    title,
    category,
    priority,
    status,
    assignee_staff_id,
    vendor,
    due_at,
    started_at,
    finished_at,
    labour_cost,
    vendor_cost,
    notes,
    created_by,
    created_at
   FROM ops.work_order;
alter view public.work_order owner to postgres;
grant MAINTAIN, REFERENCES, SELECT, TRIGGER on public.work_order to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.work_order to service_role;

-- ops.work_order_part
create view public.work_order_part with (security_invoker=true) as
SELECT id,
    school_id,
    work_order_id,
    item_id,
    qty,
    move_id,
    issued_by,
    at
   FROM ops.work_order_part;
alter view public.work_order_part owner to postgres;
grant MAINTAIN, REFERENCES, SELECT, TRIGGER on public.work_order_part to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.work_order_part to service_role;

-- exam.assessment_co
create view public.assessment_co with (security_invoker=true) as
SELECT school_id,
    assessment_id,
    co_id
   FROM exam.assessment_co;
alter view public.assessment_co owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.assessment_co to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.assessment_co to service_role;

-- exam.backlog_batch
create view public.backlog_batch with (security_invoker=true) as
SELECT id,
    school_id,
    semester_id,
    course_id,
    subject_id,
    name,
    teacher_ids,
    note,
    created_at
   FROM exam.backlog_batch;
alter view public.backlog_batch owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.backlog_batch to service_role;
grant SELECT on public.backlog_batch to authenticated;

-- exam.backlog_batch_member
create view public.backlog_batch_member with (security_invoker=true) as
SELECT school_id,
    batch_id,
    student_id
   FROM exam.backlog_batch_member;
alter view public.backlog_batch_member owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.backlog_batch_member to service_role;
grant SELECT on public.backlog_batch_member to authenticated;

-- exam.cia_signoff
create view public.cia_signoff with (security_invoker=true) as
SELECT id,
    school_id,
    semester_id,
    section_id,
    subject_id,
    signed_by,
    signed_at
   FROM exam.cia_signoff;
alter view public.cia_signoff owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.cia_signoff to service_role;
grant SELECT on public.cia_signoff to authenticated;

-- exam.eval_component
create view public.eval_component with (security_invoker=true) as
SELECT id,
    school_id,
    scheme_id,
    part,
    name,
    assessment_type_id,
    rule,
    best_n,
    weight
   FROM exam.eval_component;
alter view public.eval_component owner to postgres;
grant DELETE, INSERT, MAINTAIN, SELECT, UPDATE on public.eval_component to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.eval_component to service_role;

-- exam.eval_grade
create view public.eval_grade with (security_invoker=true) as
SELECT id,
    school_id,
    scheme_id,
    min_percent,
    grade,
    point
   FROM exam.eval_grade;
alter view public.eval_grade owner to postgres;
grant DELETE, INSERT, MAINTAIN, SELECT, UPDATE on public.eval_grade to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.eval_grade to service_role;

-- exam.eval_scheme
create view public.eval_scheme with (security_invoker=true) as
SELECT id,
    school_id,
    name,
    ese_min_percent,
    pass_percent,
    fail_counts_in_gpa,
    supp_max_point,
    grace_per_course,
    grace_total
   FROM exam.eval_scheme;
alter view public.eval_scheme owner to postgres;
grant DELETE, INSERT, MAINTAIN, SELECT, UPDATE on public.eval_scheme to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.eval_scheme to service_role;

-- exam.exam_accommodation
create view public.exam_accommodation with (security_invoker=true) as
SELECT id,
    school_id,
    student_id,
    session_id,
    scribe,
    scribe_name,
    extra_minutes,
    note
   FROM exam.exam_accommodation;
alter view public.exam_accommodation owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.exam_accommodation to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.exam_accommodation to service_role;

-- exam.exam_incident
create view public.exam_incident with (security_invoker=true) as
SELECT id,
    school_id,
    session_id,
    exam_date,
    starts_at,
    student_id,
    description,
    status,
    reported_by,
    decided_by,
    decision,
    created_at,
    penalty
   FROM exam.exam_incident;
alter view public.exam_incident owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.exam_incident to service_role;
grant SELECT on public.exam_incident to authenticated;

-- exam.exam_rate
create view public.exam_rate with (security_invoker=true) as
SELECT school_id,
    kind,
    amount,
    session_id
   FROM exam.exam_rate;
alter view public.exam_rate owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.exam_rate to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.exam_rate to service_role;

-- exam.exam_remuneration_paid
create view public.exam_remuneration_paid with (security_invoker=true) as
SELECT school_id,
    session_id,
    staff_id,
    amount,
    paid_on,
    reference
   FROM exam.exam_remuneration_paid;
alter view public.exam_remuneration_paid owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.exam_remuneration_paid to service_role;
grant SELECT on public.exam_remuneration_paid to authenticated;

-- exam.exam_script
create view public.exam_script with (security_invoker=true) as
SELECT id,
    school_id,
    paper_id,
    student_id,
    code,
    evaluator_id,
    marks,
    is_absent,
    status,
    marked_at,
    decoded_at
   FROM exam.exam_script;
alter view public.exam_script owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.exam_script to service_role;
grant SELECT on public.exam_script to authenticated;

-- exam.exam_short_block
create view public.exam_short_block with (security_invoker=true) as
SELECT school_id,
    session_id,
    student_id
   FROM exam.exam_short_block;
alter view public.exam_short_block owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.exam_short_block to service_role;

-- exam.exam_shortage_allow
create view public.exam_shortage_allow with (security_invoker=true) as
SELECT id,
    school_id,
    session_id,
    student_id,
    reason,
    allowed_by,
    created_at
   FROM exam.exam_shortage_allow;
alter view public.exam_shortage_allow owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.exam_shortage_allow to service_role;
grant SELECT on public.exam_shortage_allow to authenticated;

-- exam.hpc_input
create view public.hpc_input with (security_invoker=true) as
SELECT id,
    student_id,
    academic_year_id,
    source,
    competency,
    rating,
    note,
    submitted_by,
    created_at,
    school_id
   FROM exam.hpc_input;
alter view public.hpc_input owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.hpc_input to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.hpc_input to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.hpc_input to service_role;

-- exam.observation
create view public.observation with (security_invoker=true) as
SELECT id,
    student_id,
    staff_id,
    academic_year_id,
    subject_id,
    category,
    competency,
    rating,
    body,
    observed_on,
    visible_to_guardian,
    created_at,
    school_id
   FROM exam.observation;
alter view public.observation owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.observation to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.observation to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.observation to service_role;

-- exam.question_paper
create view public.question_paper with (security_invoker=true) as
SELECT id,
    school_id,
    paper_id,
    setter_id,
    moderator_id,
    status,
    file_key,
    note,
    release_minutes,
    submitted_at,
    approved_at,
    created_at
   FROM exam.question_paper;
alter view public.question_paper owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.question_paper to service_role;

-- exam.question_paper_access
create view public.question_paper_access with (security_invoker=true) as
SELECT id,
    qp_id,
    school_id,
    by_user,
    at
   FROM exam.question_paper_access;
alter view public.question_paper_access owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.question_paper_access to service_role;

-- exam.report_coscholastic_area
create view public.report_coscholastic_area with (security_invoker=true) as
SELECT id,
    school_id,
    scheme_id,
    name,
    grades,
    sort
   FROM exam.report_coscholastic_area;
alter view public.report_coscholastic_area owner to postgres;
grant DELETE, INSERT, MAINTAIN, SELECT, UPDATE on public.report_coscholastic_area to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.report_coscholastic_area to service_role;

-- exam.report_grade_band
create view public.report_grade_band with (security_invoker=true) as
SELECT id,
    school_id,
    scheme_id,
    min_percent,
    grade,
    grade_point,
    remark
   FROM exam.report_grade_band;
alter view public.report_grade_band owner to postgres;
grant DELETE, INSERT, MAINTAIN, SELECT, UPDATE on public.report_grade_band to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.report_grade_band to service_role;

-- exam.report_scheme_subject
create view public.report_scheme_subject with (security_invoker=true) as
SELECT school_id,
    scheme_id,
    subject_id,
    mode,
    sort
   FROM exam.report_scheme_subject;
alter view public.report_scheme_subject owner to postgres;
grant DELETE, INSERT, MAINTAIN, SELECT, UPDATE on public.report_scheme_subject to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.report_scheme_subject to service_role;

-- exam.report_scheme_term
create view public.report_scheme_term with (security_invoker=true) as
SELECT id,
    school_id,
    scheme_id,
    term,
    name,
    starts_on,
    ends_on
   FROM exam.report_scheme_term;
alter view public.report_scheme_term owner to postgres;
grant DELETE, INSERT, MAINTAIN, SELECT, UPDATE on public.report_scheme_term to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.report_scheme_term to service_role;

-- exam.slippage_flag
create view public.slippage_flag with (security_invoker=true) as
SELECT id,
    student_id,
    section_id,
    academic_year_id,
    subject_id,
    window_size,
    trend_delta,
    reason,
    is_active,
    computed_at,
    school_id
   FROM exam.slippage_flag;
alter view public.slippage_flag owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.slippage_flag to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.slippage_flag to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.slippage_flag to service_role;

-- exam.test_admission
create view public.test_admission with (security_invoker=true) as
SELECT test_id,
    student_id,
    school_id,
    session_id,
    ip,
    device_id,
    device_name,
    at
   FROM exam.test_admission;
alter view public.test_admission owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.test_admission to service_role;

-- exam.test_attempt
create view public.test_attempt with (security_invoker=true) as
SELECT id,
    school_id,
    test_id,
    student_id,
    attempt_no,
    started_at,
    deadline,
    submitted_at,
    answers,
    order_ids,
    scores,
    score,
    to_mark,
    leaves,
    pos,
    option_orders,
    total,
    ip,
    device,
    start_lat,
    start_lng,
    start_acc,
    start_inside,
    start_dist,
    last_seen,
    visible,
    cur_pos,
    last_lat,
    last_lng,
    last_acc,
    last_inside,
    last_dist,
    outside_count,
    auto_reason,
    last_loc_at,
    loc_off,
    session_id,
    device_id,
    device_name,
    ip_last,
    suspicion,
    flag_counts,
    student_events,
    takeovers,
    extra_minutes,
    warn_text,
    warn_at,
    warn_seen_at,
    ended_by,
    end_reason,
    reviewed_by,
    reviewed_at,
    review_note,
    ack_at,
    fullscreen
   FROM exam.test_attempt;
alter view public.test_attempt owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.test_attempt to service_role;

-- exam.test_bank_question
create view public.test_bank_question with (security_invoker=true) as
SELECT id,
    school_id,
    subject_id,
    topic,
    difficulty,
    kind,
    prompt,
    options,
    answer,
    marks,
    negative,
    config,
    hint,
    feedback,
    image_url,
    archived,
    created_by,
    created_at,
    updated_at
   FROM exam.test_bank_question;
alter view public.test_bank_question owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.test_bank_question to service_role;

-- exam.test_code_try
create view public.test_code_try with (security_invoker=true) as
SELECT test_id,
    student_id,
    school_id,
    tries,
    last_at
   FROM exam.test_code_try;
alter view public.test_code_try owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.test_code_try to service_role;

-- exam.test_event
create view public.test_event with (security_invoker=true) as
SELECT id,
    school_id,
    attempt_id,
    at,
    kind,
    data,
    weight,
    staff_id
   FROM exam.test_event;
alter view public.test_event owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.test_event to service_role;

-- exam.test_invigilator
create view public.test_invigilator with (security_invoker=true) as
SELECT test_id,
    staff_id,
    school_id
   FROM exam.test_invigilator;
alter view public.test_invigilator owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.test_invigilator to service_role;

-- exam.transcript_request
create view public.transcript_request with (security_invoker=true) as
SELECT id,
    school_id,
    student_id,
    copies,
    purpose,
    sealed,
    status,
    invoice_id,
    transcript_id,
    note,
    created_at,
    decided_at,
    delivery,
    address,
    requested_by
   FROM exam.transcript_request;
alter view public.transcript_request owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.transcript_request to service_role;
grant SELECT on public.transcript_request to authenticated;

-- exam.v_section_distribution
create view public.v_section_distribution with (security_invoker=true) as
SELECT section_id,
    subject_id,
    academic_year_id,
    term,
    band,
    n
   FROM exam.v_section_distribution;
alter view public.v_section_distribution owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.v_section_distribution to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.v_section_distribution to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.v_section_distribution to service_role;

-- exam.v_section_subject_summary
create view public.v_section_subject_summary with (security_invoker=true) as
SELECT section_id,
    section_name,
    class_id,
    class_name,
    class_level,
    subject_id,
    subject_name,
    subject_code,
    academic_year_id,
    year_name,
    term,
    avg_percent,
    min_percent,
    max_percent,
    n_marks,
    n_students
   FROM exam.v_section_subject_summary;
alter view public.v_section_subject_summary owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.v_section_subject_summary to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.v_section_subject_summary to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.v_section_subject_summary to service_role;

-- exam.v_student_subject_trend
create view public.v_student_subject_trend with (security_invoker=true) as
SELECT mark_id,
    student_id,
    student_name,
    assessment_id,
    assessment_name,
    assessed_on,
    term,
    max_marks,
    marks_obtained,
    is_absent,
    percent,
    band,
    subject_id,
    subject_name,
    subject_code,
    section_id,
    section_name,
    class_id,
    class_name,
    class_level,
    academic_year_id,
    year_name,
    is_current,
    type_code,
    is_numeric,
    delta,
    prev_percent,
    seq
   FROM exam.v_student_subject_trend;
alter view public.v_student_subject_trend owner to postgres;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.v_student_subject_trend to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.v_student_subject_trend to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.v_student_subject_trend to service_role;

commit;
notify pgrst, 'reload schema';

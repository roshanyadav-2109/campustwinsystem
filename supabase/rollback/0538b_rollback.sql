-- Rollback for 0538b: recreates the public compatibility views that 0538b dropped, exactly as they were on LIVE
-- (generated from the live catalog before the drop: definition, reloptions, owner, comment, table and column grants).
-- Recreate only the ones you need: each block stands alone.
begin;

-- acad.attendance_condonation
create view public.attendance_condonation with (security_invoker=true) as
SELECT id,
    school_id,
    semester_id,
    student_id,
    subject_id,
    reason,
    approved_by,
    created_at
   FROM acad.attendance_condonation;
alter view public.attendance_condonation owner to postgres;
comment on view public.attendance_condonation is 'Compatibility view (schema split): the table is acad.attendance_condonation. Use .schema("acad") / acad.attendance_condonation.';
grant MAINTAIN, SELECT on public.attendance_condonation to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.attendance_condonation to service_role;

-- acad.attendance_record
create view public.attendance_record with (security_invoker=true) as
SELECT id,
    student_id,
    section_id,
    academic_year_id,
    on_date,
    period,
    subject_id,
    status,
    marked_by,
    created_at,
    school_id,
    source,
    component
   FROM acad.attendance_record;
alter view public.attendance_record owner to postgres;
comment on view public.attendance_record is 'Compatibility view (schema split): the table is acad.attendance_record. Use .schema("acad") / acad.attendance_record.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.attendance_record to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.attendance_record to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.attendance_record to service_role;

-- acad.course
create view public.course with (security_invoker=true) as
SELECT id,
    school_id,
    department_id,
    code,
    name,
    kind,
    lecture,
    tutorial,
    practical,
    credits,
    shared_seat_limit,
    backlog_mode
   FROM acad.course;
alter view public.course owner to postgres;
comment on view public.course is 'Compatibility view (schema split): the table is acad.course. Use .schema("acad") / acad.course.';
grant DELETE, INSERT, MAINTAIN, SELECT, UPDATE on public.course to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.course to service_role;

-- acad.course_registration
create view public.course_registration with (security_invoker=true) as
SELECT id,
    school_id,
    semester_id,
    student_id,
    programme_course_id,
    status,
    created_at,
    drop_reason,
    allotted,
    is_repeat,
    attend_section_id,
    withdrawn_at,
    invoice_id,
    pay_state,
    confirmed_at
   FROM acad.course_registration;
alter view public.course_registration owner to postgres;
comment on view public.course_registration is 'Compatibility view (schema split): the table is acad.course_registration. Use .schema("acad") / acad.course_registration.';
grant SELECT on public.course_registration to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.course_registration to service_role;

-- acad.course_thread
create view public.course_thread with (security_invoker=true) as
SELECT id,
    school_id,
    semester_id,
    course_id,
    section_id,
    author_uid,
    author_student,
    author_staff,
    kind,
    title,
    body,
    week,
    tags,
    anonymous,
    pinned,
    closed,
    hidden,
    hidden_reason,
    locked_until,
    accepted_reply_id,
    staff_replied,
    reply_count,
    upvotes,
    last_activity_at,
    created_at,
    search
   FROM acad.course_thread;
alter view public.course_thread owner to postgres;
comment on view public.course_thread is 'Compatibility view (schema split): the table is acad.course_thread. Use .schema("acad") / acad.course_thread.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.course_thread to service_role;

-- acad.elective_preference
create view public.elective_preference with (security_invoker=true) as
SELECT id,
    school_id,
    semester_id,
    student_id,
    programme_course_id,
    elective_group,
    rank,
    created_at,
    first_ranked_at
   FROM acad.elective_preference;
alter view public.elective_preference owner to postgres;
comment on view public.elective_preference is 'Compatibility view (schema split): the table is acad.elective_preference. Use .schema("acad") / acad.elective_preference.';
grant SELECT on public.elective_preference to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.elective_preference to service_role;

-- acad.homework
create view public.homework with (security_invoker=true) as
SELECT id,
    academic_year_id,
    section_id,
    subject_id,
    title,
    instructions,
    due_date,
    link_url,
    max_marks,
    created_by,
    created_at,
    school_id
   FROM acad.homework;
alter view public.homework owner to postgres;
comment on view public.homework is 'Compatibility view (schema split): the table is acad.homework. Use .schema("acad") / acad.homework.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.homework to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.homework to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.homework to service_role;

-- acad.homework_file
create view public.homework_file with (security_invoker=true) as
SELECT id,
    school_id,
    homework_id,
    student_id,
    provider,
    ref,
    folder_ref,
    name,
    mime,
    kind,
    declared_size,
    size,
    status,
    uploaded_by,
    created_at,
    ready_at,
    owner_user,
    checksum,
    missing_at,
    copy_ref,
    copy_key
   FROM acad.homework_file;
alter view public.homework_file owner to postgres;
comment on view public.homework_file is 'Compatibility view (schema split): the table is acad.homework_file. Use .schema("acad") / acad.homework_file.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.homework_file to service_role;

-- acad.homework_file_removed
create view public.homework_file_removed with (security_invoker=true) as
SELECT id,
    school_id,
    homework_id,
    student_id,
    name,
    kind,
    size,
    removed_at,
    reason
   FROM acad.homework_file_removed;
alter view public.homework_file_removed owner to postgres;
comment on view public.homework_file_removed is 'Compatibility view (schema split): the table is acad.homework_file_removed. Use .schema("acad") / acad.homework_file_removed.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.homework_file_removed to service_role;

-- acad.homework_submission
create view public.homework_submission with (security_invoker=true) as
SELECT id,
    homework_id,
    student_id,
    note,
    link_url,
    submitted_at,
    is_late,
    marks,
    remark,
    checked_by,
    checked_at,
    school_id
   FROM acad.homework_submission;
alter view public.homework_submission owner to postgres;
comment on view public.homework_submission is 'Compatibility view (schema split): the table is acad.homework_submission. Use .schema("acad") / acad.homework_submission.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.homework_submission to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.homework_submission to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.homework_submission to service_role;

-- acad.lesson_log
create view public.lesson_log with (security_invoker=true) as
SELECT id,
    school_id,
    academic_year_id,
    section_id,
    subject_id,
    on_date,
    period,
    staff_id,
    topic_ids,
    summary,
    created_at,
    updated_at,
    component
   FROM acad.lesson_log;
alter view public.lesson_log owner to postgres;
comment on view public.lesson_log is 'Compatibility view (schema split): the table is acad.lesson_log. Use .schema("acad") / acad.lesson_log.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.lesson_log to service_role;

-- acad.lesson_material
create view public.lesson_material with (security_invoker=true) as
SELECT id,
    school_id,
    lesson_id,
    title,
    url,
    file_key,
    created_at,
    pinned
   FROM acad.lesson_material;
alter view public.lesson_material owner to postgres;
comment on view public.lesson_material is 'Compatibility view (schema split): the table is acad.lesson_material. Use .schema("acad") / acad.lesson_material.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.lesson_material to service_role;

-- acad.mentee_note
create view public.mentee_note with (security_invoker=true) as
SELECT id,
    school_id,
    student_id,
    staff_id,
    note,
    created_at
   FROM acad.mentee_note;
alter view public.mentee_note owner to postgres;
comment on view public.mentee_note is 'Compatibility view (schema split): the table is acad.mentee_note. Use .schema("acad") / acad.mentee_note.';
grant MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE on public.mentee_note to anon;
grant MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE on public.mentee_note to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.mentee_note to service_role;

-- acad.programme_course
create view public.programme_course with (security_invoker=true) as
SELECT id,
    school_id,
    programme_id,
    course_id,
    semester_no,
    elective_group,
    seat_limit,
    course_fee,
    open_elective
   FROM acad.programme_course;
alter view public.programme_course owner to postgres;
comment on view public.programme_course is 'Compatibility view (schema split): the table is acad.programme_course. Use .schema("acad") / acad.programme_course.';
grant DELETE, INSERT, MAINTAIN, SELECT, UPDATE on public.programme_course to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.programme_course to service_role;

-- acad.relaxation_request
create view public.relaxation_request with (security_invoker=true) as
SELECT id,
    school_id,
    kind,
    semester_id,
    student_id,
    subject_id,
    section_id,
    on_date,
    until,
    reason,
    chain,
    step,
    status,
    requested_by,
    created_at,
    decided_at
   FROM acad.relaxation_request;
alter view public.relaxation_request owner to postgres;
comment on view public.relaxation_request is 'Compatibility view (schema split): the table is acad.relaxation_request. Use .schema("acad") / acad.relaxation_request.';
grant SELECT on public.relaxation_request to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.relaxation_request to service_role;

-- acad.semester_registration
create view public.semester_registration with (security_invoker=true) as
SELECT id,
    school_id,
    semester_id,
    student_id,
    programme_id,
    semester_no,
    section_id,
    status,
    holds,
    office_hold,
    late,
    late_fine,
    registered_at,
    registered_by,
    approved_by,
    approved_at,
    created_at,
    fine_invoice_id
   FROM acad.semester_registration;
alter view public.semester_registration owner to postgres;
comment on view public.semester_registration is 'Compatibility view (schema split): the table is acad.semester_registration. Use .schema("acad") / acad.semester_registration.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.semester_registration to service_role;

-- acad.student_mentor
create view public.student_mentor with (security_invoker=true) as
SELECT school_id,
    student_id,
    staff_id,
    assigned_by,
    created_at
   FROM acad.student_mentor;
alter view public.student_mentor owner to postgres;
comment on view public.student_mentor is 'Compatibility view (schema split): the table is acad.student_mentor. Use .schema("acad") / acad.student_mentor.';
grant MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE on public.student_mentor to anon;
grant MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE on public.student_mentor to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.student_mentor to service_role;

-- acad.substitution
create view public.substitution with (security_invoker=true) as
SELECT id,
    school_id,
    on_date,
    slot_id,
    absent_staff_id,
    substitute_staff_id,
    note,
    created_by,
    created_at
   FROM acad.substitution;
alter view public.substitution owner to postgres;
comment on view public.substitution is 'Compatibility view (schema split): the table is acad.substitution. Use .schema("acad") / acad.substitution.';
grant DELETE, INSERT, MAINTAIN, SELECT, UPDATE on public.substitution to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.substitution to service_role;

-- acad.syllabus_unit
create view public.syllabus_unit with (security_invoker=true) as
SELECT id,
    school_id,
    subject_id,
    class_id,
    seq,
    title
   FROM acad.syllabus_unit;
alter view public.syllabus_unit owner to postgres;
comment on view public.syllabus_unit is 'Compatibility view (schema split): the table is acad.syllabus_unit. Use .schema("acad") / acad.syllabus_unit.';
grant SELECT on public.syllabus_unit to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.syllabus_unit to service_role;

-- acad.timetable_group
create view public.timetable_group with (security_invoker=true) as
SELECT id,
    school_id,
    academic_year_id,
    label,
    section_ids,
    periods,
    double_period,
    max_per_day,
    room
   FROM acad.timetable_group;
alter view public.timetable_group owner to postgres;
comment on view public.timetable_group is 'Compatibility view (schema split): the table is acad.timetable_group. Use .schema("acad") / acad.timetable_group.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.timetable_group to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.timetable_group to service_role;

-- acad.timetable_group_item
create view public.timetable_group_item with (security_invoker=true) as
SELECT group_id,
    school_id,
    subject_id,
    staff_id
   FROM acad.timetable_group_item;
alter view public.timetable_group_item owner to postgres;
comment on view public.timetable_group_item is 'Compatibility view (schema split): the table is acad.timetable_group_item. Use .schema("acad") / acad.timetable_group_item.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.timetable_group_item to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.timetable_group_item to service_role;

-- acad.timetable_load
create view public.timetable_load with (security_invoker=true) as
SELECT school_id,
    academic_year_id,
    class_id,
    subject_id,
    periods,
    double_period,
    max_per_day,
    room
   FROM acad.timetable_load;
alter view public.timetable_load owner to postgres;
comment on view public.timetable_load is 'Compatibility view (schema split): the table is acad.timetable_load. Use .schema("acad") / acad.timetable_load.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.timetable_load to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.timetable_load to service_role;

-- acad.timetable_period
create view public.timetable_period with (security_invoker=true) as
SELECT id,
    period_no,
    label,
    start_time,
    end_time,
    is_break,
    created_at,
    school_id
   FROM acad.timetable_period;
alter view public.timetable_period owner to postgres;
comment on view public.timetable_period is 'Compatibility view (schema split): the table is acad.timetable_period. Use .schema("acad") / acad.timetable_period.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.timetable_period to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.timetable_period to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.timetable_period to service_role;

-- acad.timetable_slot
create view public.timetable_slot with (security_invoker=true) as
SELECT id,
    academic_year_id,
    section_id,
    day_of_week,
    period_no,
    subject_id,
    staff_id,
    room,
    created_at,
    updated_at,
    school_id,
    group_id
   FROM acad.timetable_slot;
alter view public.timetable_slot owner to postgres;
comment on view public.timetable_slot is 'Compatibility view (schema split): the table is acad.timetable_slot. Use .schema("acad") / acad.timetable_slot.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.timetable_slot to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.timetable_slot to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.timetable_slot to service_role;

-- audit.access_event
create view public.access_event with (security_invoker=true) as
SELECT id,
    school_id,
    university_id,
    at,
    actor_id,
    actor_name,
    actor_role,
    kind,
    action,
    entity,
    entity_id,
    label,
    diff,
    secret,
    detail,
    email,
    ip,
    ua,
    country,
    ok,
    device
   FROM audit.access_event;
alter view public.access_event owner to postgres;
comment on view public.access_event is 'Compatibility view (schema split): the table is audit.access_event. Use .schema("audit") / audit.access_event.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.access_event to service_role;

-- comms.announcement
create view public.announcement with (security_invoker=true) as
SELECT id,
    title,
    body,
    scope,
    class_id,
    section_id,
    academic_year_id,
    created_by,
    published_at,
    created_at,
    image_url,
    section_ids,
    school_id,
    course_id,
    semester_id
   FROM comms.announcement;
alter view public.announcement owner to postgres;
comment on view public.announcement is 'Compatibility view (schema split): the table is comms.announcement. Use .schema("comms") / comms.announcement.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.announcement to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.announcement to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.announcement to service_role;

-- comms.form
create view public.form with (security_invoker=true) as
SELECT id,
    school_id,
    title,
    description,
    to_students,
    to_guardians,
    to_staff,
    section_ids,
    staff_roles,
    anonymous,
    editable,
    opens_at,
    closes_at,
    published,
    done_message,
    created_by,
    created_at,
    academic_year_id,
    staff_titles
   FROM comms.form;
alter view public.form owner to postgres;
comment on view public.form is 'Compatibility view (schema split): the table is comms.form. Use .schema("comms") / comms.form.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.form to service_role;

-- comms.notification
create view public.notification with (security_invoker=true) as
SELECT id,
    school_id,
    guardian_id,
    staff_id,
    student_id,
    event_key,
    title,
    body,
    link,
    dedupe_key,
    created_at,
    read_at,
    enquiry_id,
    digest_pending
   FROM comms.notification;
alter view public.notification owner to postgres;
comment on view public.notification is 'Compatibility view (schema split): the table is comms.notification. Use .schema("comms") / comms.notification.';
grant MAINTAIN, SELECT on public.notification to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.notification to service_role;

-- comms.notification_delivery
create view public.notification_delivery with (security_invoker=true) as
SELECT id,
    school_id,
    notification_id,
    channel,
    provider,
    to_address,
    subject,
    body,
    external_id,
    status,
    attempts,
    last_error,
    provider_ref,
    next_attempt_at,
    created_at,
    sent_at,
    priority,
    dedupe_key,
    taken_at
   FROM comms.notification_delivery;
alter view public.notification_delivery owner to postgres;
comment on view public.notification_delivery is 'Compatibility view (schema split): the table is comms.notification_delivery. Use .schema("comms") / comms.notification_delivery.';
grant MAINTAIN, SELECT on public.notification_delivery to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.notification_delivery to service_role;

-- comms.notification_event_channel
create view public.notification_event_channel with (security_invoker=true) as
SELECT school_id,
    event_key,
    channel,
    enabled
   FROM comms.notification_event_channel;
alter view public.notification_event_channel owner to postgres;
comment on view public.notification_event_channel is 'Compatibility view (schema split): the table is comms.notification_event_channel. Use .schema("comms") / comms.notification_event_channel.';
grant DELETE, INSERT, MAINTAIN, SELECT, UPDATE on public.notification_event_channel to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.notification_event_channel to service_role;

-- comms.notification_outbox
create view public.notification_outbox with (security_invoker=true) as
SELECT id,
    school_id,
    event_key,
    ref_id,
    payload,
    not_before,
    created_at,
    processed_at,
    sent,
    error,
    attempts,
    cursor_id
   FROM comms.notification_outbox;
alter view public.notification_outbox owner to postgres;
comment on view public.notification_outbox is 'Compatibility view (schema split): the table is comms.notification_outbox. Use .schema("comms") / comms.notification_outbox.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.notification_outbox to service_role;

-- comms.notification_pref
create view public.notification_pref with (security_invoker=true) as
SELECT id,
    school_id,
    guardian_id,
    staff_id,
    student_id,
    event_key,
    mode,
    updated_at
   FROM comms.notification_pref;
alter view public.notification_pref owner to postgres;
comment on view public.notification_pref is 'Compatibility view (schema split): the table is comms.notification_pref. Use .schema("comms") / comms.notification_pref.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.notification_pref to service_role;

-- comms.notification_setting
create view public.notification_setting with (security_invoker=true) as
SELECT school_id,
    channel,
    provider,
    config,
    secret_id,
    updated_at,
    daily_limit
   FROM comms.notification_setting;
alter view public.notification_setting owner to postgres;
comment on view public.notification_setting is 'Compatibility view (schema split): the table is comms.notification_setting. Use .schema("comms") / comms.notification_setting.';
grant DELETE, MAINTAIN, SELECT on public.notification_setting to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.notification_setting to service_role;
grant INSERT (channel, provider, config, updated_at, daily_limit) on public.notification_setting to authenticated;
grant UPDATE (channel, provider, config, updated_at, daily_limit) on public.notification_setting to authenticated;

-- comms.notification_template
create view public.notification_template with (security_invoker=true) as
SELECT id,
    school_id,
    event_key,
    channel,
    subject,
    body,
    external_id,
    active
   FROM comms.notification_template;
alter view public.notification_template owner to postgres;
comment on view public.notification_template is 'Compatibility view (schema split): the table is comms.notification_template. Use .schema("comms") / comms.notification_template.';
grant DELETE, INSERT, MAINTAIN, SELECT, UPDATE on public.notification_template to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.notification_template to service_role;

-- exam.assessment
create view public.assessment with (security_invoker=true) as
SELECT id,
    assessment_type_id,
    subject_id,
    section_id,
    academic_year_id,
    term,
    name,
    assessed_on,
    max_marks,
    created_by,
    created_at,
    is_published,
    published_at,
    school_id,
    exam_paper_id,
    backlog_batch_id,
    approval,
    approval_note,
    submitted_by,
    submitted_at,
    released_by
   FROM exam.assessment;
alter view public.assessment owner to postgres;
comment on view public.assessment is 'Compatibility view (schema split): the table is exam.assessment. Use .schema("exam") / exam.assessment.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.assessment to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.assessment to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.assessment to service_role;

-- exam.assessment_type
create view public.assessment_type with (security_invoker=true) as
SELECT id,
    code,
    name,
    is_numeric,
    weightage,
    school_id
   FROM exam.assessment_type;
alter view public.assessment_type owner to postgres;
comment on view public.assessment_type is 'Compatibility view (schema split): the table is exam.assessment_type. Use .schema("exam") / exam.assessment_type.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.assessment_type to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.assessment_type to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.assessment_type to service_role;

-- exam.course_result
create view public.course_result with (security_invoker=true) as
SELECT id,
    school_id,
    semester_id,
    student_id,
    course_id,
    attempt,
    credits,
    cia,
    cia_max,
    ese,
    ese_max,
    percent,
    grade,
    point,
    passed,
    published_at,
    kind,
    counts,
    grace
   FROM exam.course_result;
alter view public.course_result owner to postgres;
comment on view public.course_result is 'Compatibility view (schema split): the table is exam.course_result. Use .schema("exam") / exam.course_result.';
grant MAINTAIN, SELECT on public.course_result to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.course_result to service_role;

-- exam.course_result_revision
create view public.course_result_revision with (security_invoker=true) as
SELECT id,
    school_id,
    revised_at,
    revised_by,
    reason,
    old
   FROM exam.course_result_revision;
alter view public.course_result_revision owner to postgres;
comment on view public.course_result_revision is 'Compatibility view (schema split): the table is exam.course_result_revision. Use .schema("exam") / exam.course_result_revision.';
grant SELECT on public.course_result_revision to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.course_result_revision to service_role;

-- exam.exam_admit_card
create view public.exam_admit_card with (security_invoker=true) as
SELECT id,
    school_id,
    session_id,
    student_id,
    verify_token,
    created_at
   FROM exam.exam_admit_card;
alter view public.exam_admit_card owner to postgres;
comment on view public.exam_admit_card is 'Compatibility view (schema split): the table is exam.exam_admit_card. Use .schema("exam") / exam.exam_admit_card.';
grant DELETE, INSERT, MAINTAIN, SELECT, UPDATE on public.exam_admit_card to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.exam_admit_card to service_role;

-- exam.exam_duty
create view public.exam_duty with (security_invoker=true) as
SELECT id,
    school_id,
    session_id,
    exam_date,
    starts_at,
    room_id,
    staff_id,
    role
   FROM exam.exam_duty;
alter view public.exam_duty owner to postgres;
comment on view public.exam_duty is 'Compatibility view (schema split): the table is exam.exam_duty. Use .schema("exam") / exam.exam_duty.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.exam_duty to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.exam_duty to service_role;

-- exam.exam_paper
create view public.exam_paper with (security_invoker=true) as
SELECT id,
    school_id,
    session_id,
    class_id,
    subject_id,
    exam_date,
    starts_at,
    ends_at,
    max_marks,
    note,
    component,
    optional_group,
    source_paper_id
   FROM exam.exam_paper;
alter view public.exam_paper owner to postgres;
comment on view public.exam_paper is 'Compatibility view (schema split): the table is exam.exam_paper. Use .schema("exam") / exam.exam_paper.';
grant DELETE, INSERT, MAINTAIN, SELECT, UPDATE on public.exam_paper to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.exam_paper to service_role;

-- exam.exam_registration
create view public.exam_registration with (security_invoker=true) as
SELECT id,
    school_id,
    session_id,
    student_id,
    invoice_id,
    registered_by,
    created_at,
    cancelled_at
   FROM exam.exam_registration;
alter view public.exam_registration owner to postgres;
comment on view public.exam_registration is 'Compatibility view (schema split): the table is exam.exam_registration. Use .schema("exam") / exam.exam_registration.';
grant SELECT on public.exam_registration to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.exam_registration to service_role;

-- exam.exam_room
create view public.exam_room with (security_invoker=true) as
SELECT id,
    school_id,
    name,
    capacity,
    active,
    sort,
    rows_n,
    benches_n,
    per_bench,
    special
   FROM exam.exam_room;
alter view public.exam_room owner to postgres;
comment on view public.exam_room is 'Compatibility view (schema split): the table is exam.exam_room. Use .schema("exam") / exam.exam_room.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.exam_room to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.exam_room to service_role;

-- exam.exam_seat
create view public.exam_seat with (security_invoker=true) as
SELECT id,
    school_id,
    session_id,
    exam_date,
    starts_at,
    student_id,
    room_id,
    seat_no,
    present,
    seat_label,
    booklet_no,
    extra_sheets,
    late
   FROM exam.exam_seat;
alter view public.exam_seat owner to postgres;
comment on view public.exam_seat is 'Compatibility view (schema split): the table is exam.exam_seat. Use .schema("exam") / exam.exam_seat.';
grant MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE on public.exam_seat to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.exam_seat to service_role;

-- exam.exam_session
create view public.exam_session with (security_invoker=true) as
SELECT id,
    school_id,
    academic_year_id,
    name,
    term,
    assessment_type_id,
    instructions,
    withhold_fee_dues,
    published_at,
    created_at,
    kind,
    for_semester_id,
    fee_per_course,
    registration_closes,
    paper_max,
    self_registration,
    source_session_id,
    needs_registration,
    exam_fee,
    shortage_rule
   FROM exam.exam_session;
alter view public.exam_session owner to postgres;
comment on view public.exam_session is 'Compatibility view (schema split): the table is exam.exam_session. Use .schema("exam") / exam.exam_session.';
grant DELETE, INSERT, MAINTAIN, SELECT, UPDATE on public.exam_session to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.exam_session to service_role;

-- exam.geo_zone
create view public.geo_zone with (security_invoker=true) as
SELECT id,
    school_id,
    name,
    lat,
    lng,
    radius_m,
    active,
    created_at
   FROM exam.geo_zone;
alter view public.geo_zone owner to postgres;
comment on view public.geo_zone is 'Compatibility view (schema split): the table is exam.geo_zone. Use .schema("exam") / exam.geo_zone.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.geo_zone to service_role;

-- exam.mark
create view public.mark with (security_invoker=true) as
SELECT id,
    assessment_id,
    student_id,
    marks_obtained,
    grade,
    is_absent,
    remark,
    entered_by,
    created_at,
    updated_at,
    school_id,
    is_exempt
   FROM exam.mark;
alter view public.mark owner to postgres;
comment on view public.mark is 'Compatibility view (schema split): the table is exam.mark. Use .schema("exam") / exam.mark.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.mark to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.mark to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.mark to service_role;

-- exam.monthly_report
create view public.monthly_report with (security_invoker=true) as
SELECT id,
    student_id,
    section_id,
    academic_year_id,
    month,
    summary,
    pdf_path,
    emailed_at,
    generated_at,
    school_id
   FROM exam.monthly_report;
alter view public.monthly_report owner to postgres;
comment on view public.monthly_report is 'Compatibility view (schema split): the table is exam.monthly_report. Use .schema("exam") / exam.monthly_report.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.monthly_report to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.monthly_report to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.monthly_report to service_role;

-- exam.report_attendance
create view public.report_attendance with (security_invoker=true) as
SELECT school_id,
    academic_year_id,
    student_id,
    term,
    present,
    working
   FROM exam.report_attendance;
alter view public.report_attendance owner to postgres;
comment on view public.report_attendance is 'Compatibility view (schema split): the table is exam.report_attendance. Use .schema("exam") / exam.report_attendance.';
grant DELETE, INSERT, MAINTAIN, SELECT, UPDATE on public.report_attendance to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.report_attendance to service_role;

-- exam.report_card
create view public.report_card with (security_invoker=true) as
SELECT id,
    school_id,
    academic_year_id,
    student_id,
    section_id,
    term,
    scheme_id,
    snapshot,
    status,
    verify_token,
    published_by,
    published_at,
    withdrawn_reason
   FROM exam.report_card;
alter view public.report_card owner to postgres;
comment on view public.report_card is 'Compatibility view (schema split): the table is exam.report_card. Use .schema("exam") / exam.report_card.';
grant MAINTAIN, SELECT on public.report_card to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.report_card to service_role;
grant UPDATE (status, withdrawn_reason) on public.report_card to authenticated;

-- exam.report_coscholastic_grade
create view public.report_coscholastic_grade with (security_invoker=true) as
SELECT id,
    school_id,
    academic_year_id,
    student_id,
    area_id,
    term,
    grade,
    entered_by,
    updated_at
   FROM exam.report_coscholastic_grade;
alter view public.report_coscholastic_grade owner to postgres;
comment on view public.report_coscholastic_grade is 'Compatibility view (schema split): the table is exam.report_coscholastic_grade. Use .schema("exam") / exam.report_coscholastic_grade.';
grant DELETE, INSERT, MAINTAIN, SELECT, UPDATE on public.report_coscholastic_grade to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.report_coscholastic_grade to service_role;

-- exam.report_lock
create view public.report_lock with (security_invoker=true) as
SELECT school_id,
    academic_year_id,
    section_id,
    term,
    locked_by,
    locked_at
   FROM exam.report_lock;
alter view public.report_lock owner to postgres;
comment on view public.report_lock is 'Compatibility view (schema split): the table is exam.report_lock. Use .schema("exam") / exam.report_lock.';
grant DELETE, INSERT, MAINTAIN, SELECT on public.report_lock to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.report_lock to service_role;

-- exam.report_remark
create view public.report_remark with (security_invoker=true) as
SELECT id,
    school_id,
    academic_year_id,
    student_id,
    term,
    remark,
    entered_by,
    updated_at,
    result_text
   FROM exam.report_remark;
alter view public.report_remark owner to postgres;
comment on view public.report_remark is 'Compatibility view (schema split): the table is exam.report_remark. Use .schema("exam") / exam.report_remark.';
grant DELETE, INSERT, MAINTAIN, SELECT, UPDATE on public.report_remark to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.report_remark to service_role;

-- exam.report_scheme
create view public.report_scheme with (security_invoker=true) as
SELECT id,
    school_id,
    name,
    board,
    pass_percent,
    show_marks,
    show_grades,
    show_percent,
    final_label,
    notes,
    active,
    created_at,
    overall_pass_percent
   FROM exam.report_scheme;
alter view public.report_scheme owner to postgres;
comment on view public.report_scheme is 'Compatibility view (schema split): the table is exam.report_scheme. Use .schema("exam") / exam.report_scheme.';
grant DELETE, INSERT, MAINTAIN, SELECT, UPDATE on public.report_scheme to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.report_scheme to service_role;

-- exam.report_scheme_assignment
create view public.report_scheme_assignment with (security_invoker=true) as
SELECT id,
    school_id,
    academic_year_id,
    class_id,
    section_id,
    scheme_id
   FROM exam.report_scheme_assignment;
alter view public.report_scheme_assignment owner to postgres;
comment on view public.report_scheme_assignment is 'Compatibility view (schema split): the table is exam.report_scheme_assignment. Use .schema("exam") / exam.report_scheme_assignment.';
grant DELETE, INSERT, MAINTAIN, SELECT, UPDATE on public.report_scheme_assignment to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.report_scheme_assignment to service_role;

-- exam.report_scheme_component
create view public.report_scheme_component with (security_invoker=true) as
SELECT id,
    school_id,
    scheme_id,
    term,
    name,
    assessment_type_id,
    rule,
    best_n,
    out_of,
    sort,
    subject_ids
   FROM exam.report_scheme_component;
alter view public.report_scheme_component owner to postgres;
comment on view public.report_scheme_component is 'Compatibility view (schema split): the table is exam.report_scheme_component. Use .schema("exam") / exam.report_scheme_component.';
grant DELETE, INSERT, MAINTAIN, SELECT, UPDATE on public.report_scheme_component to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.report_scheme_component to service_role;

-- exam.reval_request
create view public.reval_request with (security_invoker=true) as
SELECT id,
    school_id,
    result_id,
    student_id,
    kind,
    status,
    invoice_id,
    old_ese,
    new_ese,
    old_grade,
    new_grade,
    note,
    requested_by,
    decided_by,
    created_at,
    decided_at,
    course_id,
    semester_id,
    file_key
   FROM exam.reval_request;
alter view public.reval_request owner to postgres;
comment on view public.reval_request is 'Compatibility view (schema split): the table is exam.reval_request. Use .schema("exam") / exam.reval_request.';
grant SELECT on public.reval_request to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.reval_request to service_role;

-- exam.semester_result
create view public.semester_result with (security_invoker=true) as
SELECT id,
    school_id,
    semester_id,
    student_id,
    semester_no,
    credits_registered,
    credits_earned,
    sgpa,
    cgpa,
    backlogs,
    verify_token,
    published_at,
    withheld_reason,
    published_by,
    published_as
   FROM exam.semester_result;
alter view public.semester_result owner to postgres;
comment on view public.semester_result is 'Compatibility view (schema split): the table is exam.semester_result. Use .schema("exam") / exam.semester_result.';
grant MAINTAIN, SELECT on public.semester_result to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.semester_result to service_role;

-- exam.supp_registration
create view public.supp_registration with (security_invoker=true) as
SELECT id,
    school_id,
    session_id,
    student_id,
    course_id,
    semester_id,
    attempt,
    cia,
    cia_max,
    ese_marks,
    ese_max,
    is_absent,
    invoice_id,
    status,
    result_id,
    created_at
   FROM exam.supp_registration;
alter view public.supp_registration owner to postgres;
comment on view public.supp_registration is 'Compatibility view (schema split): the table is exam.supp_registration. Use .schema("exam") / exam.supp_registration.';
grant SELECT on public.supp_registration to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.supp_registration to service_role;

-- exam.test_paper
create view public.test_paper with (security_invoker=true) as
SELECT id,
    school_id,
    academic_year_id,
    subject_id,
    section_ids,
    title,
    instructions,
    opens_at,
    closes_at,
    minutes,
    attempts,
    shuffle,
    show_answers,
    published,
    created_by,
    created_at,
    shuffle_options,
    one_per_page,
    no_back,
    access_code,
    max_leaves,
    pass_marks,
    pick_count,
    done_message,
    kind,
    anonymous,
    location_mode,
    zone_ids,
    source_test_id,
    pool_picks,
    proctor,
    require_fullscreen,
    allowed_ips,
    late_minutes,
    results_mode,
    results_released_at,
    results_released_by,
    exam_paper_id,
    susp_review,
    susp_high,
    susp_end,
    proctor_weights,
    marks_assessment_ids,
    marks_sent_at
   FROM exam.test_paper;
alter view public.test_paper owner to postgres;
comment on view public.test_paper is 'Compatibility view (schema split): the table is exam.test_paper. Use .schema("exam") / exam.test_paper.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.test_paper to service_role;

-- exam.test_question
create view public.test_question with (security_invoker=true) as
SELECT id,
    school_id,
    test_id,
    seq,
    kind,
    prompt,
    options,
    answer,
    marks,
    negative,
    hint,
    feedback,
    required,
    section_title,
    section_note,
    image_url,
    config,
    pool,
    bank_id
   FROM exam.test_question;
alter view public.test_question owner to postgres;
comment on view public.test_question is 'Compatibility view (schema split): the table is exam.test_question. Use .schema("exam") / exam.test_question.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.test_question to service_role;

-- exam.transcript_issue
create view public.transcript_issue with (security_invoker=true) as
SELECT id,
    school_id,
    student_id,
    verify_token,
    cgpa,
    credits,
    issued_by,
    issued_at,
    revoked_at,
    serial,
    snapshot
   FROM exam.transcript_issue;
alter view public.transcript_issue owner to postgres;
comment on view public.transcript_issue is 'Compatibility view (schema split): the table is exam.transcript_issue. Use .schema("exam") / exam.transcript_issue.';
grant SELECT on public.transcript_issue to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.transcript_issue to service_role;

-- exam.v_mark_detail
create view public.v_mark_detail with (security_invoker=true) as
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
    is_numeric
   FROM exam.v_mark_detail;
alter view public.v_mark_detail owner to postgres;
comment on view public.v_mark_detail is 'Compatibility view (schema split): the table is exam.v_mark_detail. Use .schema("exam") / exam.v_mark_detail.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.v_mark_detail to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.v_mark_detail to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.v_mark_detail to service_role;

-- fees.fee_invoice
create view public.fee_invoice with (security_invoker=true) as
SELECT id,
    student_id,
    section_id,
    academic_year_id,
    title,
    amount,
    paid_amount,
    due_date,
    status,
    created_by,
    created_at,
    school_id,
    instalment_id
   FROM fees.fee_invoice;
alter view public.fee_invoice owner to postgres;
comment on view public.fee_invoice is 'Compatibility view (schema split): the table is fees.fee_invoice. Use .schema("fees") / fees.fee_invoice.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.fee_invoice to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.fee_invoice to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.fee_invoice to service_role;

-- fees.fee_payment
create view public.fee_payment with (security_invoker=true) as
SELECT id,
    invoice_id,
    student_id,
    amount,
    paid_on,
    mode,
    reference,
    receipt_no,
    received_by,
    is_refund,
    note,
    created_at,
    school_id,
    fin_voucher_id,
    is_test
   FROM fees.fee_payment;
alter view public.fee_payment owner to postgres;
comment on view public.fee_payment is 'Compatibility view (schema split): the table is fees.fee_payment. Use .schema("fees") / fees.fee_payment.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.fee_payment to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.fee_payment to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.fee_payment to service_role;

-- fees.payment_event
create view public.payment_event with (security_invoker=true) as
SELECT id,
    school_id,
    order_id,
    kind,
    detail,
    at
   FROM fees.payment_event;
alter view public.payment_event owner to postgres;
comment on view public.payment_event is 'Compatibility view (schema split): the table is fees.payment_event. Use .schema("fees") / fees.payment_event.';
grant SELECT on public.payment_event to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.payment_event to service_role;

-- fees.payment_gateway
create view public.payment_gateway with (security_invoker=true) as
SELECT id,
    school_id,
    provider,
    label,
    mode,
    active,
    config,
    secret_id,
    updated_at
   FROM fees.payment_gateway;
alter view public.payment_gateway owner to postgres;
comment on view public.payment_gateway is 'Compatibility view (schema split): the table is fees.payment_gateway. Use .schema("fees") / fees.payment_gateway.';
grant DELETE, SELECT on public.payment_gateway to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.payment_gateway to service_role;
grant INSERT (provider, label, mode, config, updated_at) on public.payment_gateway to authenticated;
grant UPDATE (label, config, updated_at) on public.payment_gateway to authenticated;

-- fees.payment_order
create view public.payment_order with (security_invoker=true) as
SELECT id,
    school_id,
    public_id,
    invoice_id,
    student_id,
    gateway_id,
    provider,
    mode,
    created_by,
    payer_name,
    payer_email,
    payer_phone,
    amount,
    currency,
    provider_order_id,
    provider_payment_id,
    status,
    failure_reason,
    received_amount,
    credited_amount,
    refund_due,
    refunded_amount,
    method,
    gateway_fee,
    settlement_ref,
    settled_on,
    fee_payment_id,
    created_at,
    expires_at,
    paid_at,
    enquiry_id
   FROM fees.payment_order;
alter view public.payment_order owner to postgres;
comment on view public.payment_order is 'Compatibility view (schema split): the table is fees.payment_order. Use .schema("fees") / fees.payment_order.';
grant SELECT on public.payment_order to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.payment_order to service_role;

-- fees.payment_profile
create view public.payment_profile with (security_invoker=true) as
SELECT school_id,
    legal_name,
    entity_type,
    registration_no,
    gstin,
    pan_last4,
    contact_name,
    contact_phone,
    contact_email,
    address,
    expected_monthly,
    bank_holder,
    bank_ifsc,
    bank_last4,
    secret_id,
    admission_refundable,
    refund_days,
    hostel_rule,
    transport_rule,
    extra_terms,
    grievance_name,
    updated_at
   FROM fees.payment_profile;
alter view public.payment_profile owner to postgres;
comment on view public.payment_profile is 'Compatibility view (schema split): the table is fees.payment_profile. Use .schema("fees") / fees.payment_profile.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.payment_profile to service_role;
grant SELECT (school_id, legal_name, entity_type, registration_no, gstin, pan_last4, contact_name, contact_phone, contact_email, address, expected_monthly, bank_holder, bank_ifsc, bank_last4, admission_refundable, refund_days, hostel_rule, transport_rule, extra_terms, grievance_name, updated_at) on public.payment_profile to authenticated;

-- ops.bus
create view public.bus with (security_invoker=true) as
SELECT id,
    school_id,
    code,
    registration_no,
    capacity,
    is_active,
    created_at,
    updated_at,
    ops_unit_id
   FROM ops.bus;
alter view public.bus owner to postgres;
comment on view public.bus is 'Compatibility view (schema split): the table is ops.bus. Use .schema("ops") / ops.bus.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.bus to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.bus to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.bus to service_role;

-- ops.bus_assignment
create view public.bus_assignment with (security_invoker=true) as
SELECT id,
    bus_id,
    route_id,
    academic_year_id,
    driver_staff_id,
    conductor_staff_id,
    is_active,
    created_at,
    updated_at,
    school_id
   FROM ops.bus_assignment;
alter view public.bus_assignment owner to postgres;
comment on view public.bus_assignment is 'Compatibility view (schema split): the table is ops.bus_assignment. Use .schema("ops") / ops.bus_assignment.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.bus_assignment to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.bus_assignment to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.bus_assignment to service_role;

-- ops.gate_pass
create view public.gate_pass with (security_invoker=true) as
SELECT id,
    school_id,
    student_id,
    reason,
    pickup_name,
    pickup_relation,
    pickup_phone,
    leave_at,
    status,
    requested_by,
    decided_by,
    decision_note,
    left_at,
    created_at,
    ops_unit_id
   FROM ops.gate_pass;
alter view public.gate_pass owner to postgres;
comment on view public.gate_pass is 'Compatibility view (schema split): the table is ops.gate_pass. Use .schema("ops") / ops.gate_pass.';
grant DELETE, INSERT, MAINTAIN, SELECT, UPDATE on public.gate_pass to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.gate_pass to service_role;

-- ops.hostel
create view public.hostel with (security_invoker=true) as
SELECT id,
    school_id,
    name,
    kind,
    warden,
    warden_staff_id
   FROM ops.hostel;
alter view public.hostel owner to postgres;
comment on view public.hostel is 'Compatibility view (schema split): the table is ops.hostel. Use .schema("ops") / ops.hostel.';
grant DELETE, INSERT, MAINTAIN, SELECT, UPDATE on public.hostel to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.hostel to service_role;

-- ops.hostel_allocation
create view public.hostel_allocation with (security_invoker=true) as
SELECT id,
    school_id,
    room_id,
    bed_no,
    student_id,
    from_date,
    to_date
   FROM ops.hostel_allocation;
alter view public.hostel_allocation owner to postgres;
comment on view public.hostel_allocation is 'Compatibility view (schema split): the table is ops.hostel_allocation. Use .schema("ops") / ops.hostel_allocation.';
grant DELETE, INSERT, MAINTAIN, SELECT, UPDATE on public.hostel_allocation to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.hostel_allocation to service_role;

-- ops.hostel_room
create view public.hostel_room with (security_invoker=true) as
SELECT id,
    school_id,
    hostel_id,
    name,
    beds,
    block_unit_id,
    floor
   FROM ops.hostel_room;
alter view public.hostel_room owner to postgres;
comment on view public.hostel_room is 'Compatibility view (schema split): the table is ops.hostel_room. Use .schema("ops") / ops.hostel_room.';
grant DELETE, INSERT, MAINTAIN, SELECT, UPDATE on public.hostel_room to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.hostel_room to service_role;

-- ops.inventory_item
create view public.inventory_item with (security_invoker=true) as
SELECT id,
    school_id,
    name,
    category,
    unit,
    min_stock,
    stock,
    store_unit_id,
    code,
    reorder_qty,
    active
   FROM ops.inventory_item;
alter view public.inventory_item owner to postgres;
comment on view public.inventory_item is 'Compatibility view (schema split): the table is ops.inventory_item. Use .schema("ops") / ops.inventory_item.';
grant DELETE, MAINTAIN, SELECT on public.inventory_item to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.inventory_item to service_role;
grant INSERT (name, category, unit, min_stock, store_unit_id, code, reorder_qty, active) on public.inventory_item to authenticated;
grant UPDATE (name, category, unit, min_stock, code, reorder_qty, active) on public.inventory_item to authenticated;
grant SELECT (store_unit_id, code, reorder_qty, active) on public.inventory_item to authenticated;

-- ops.inventory_move
create view public.inventory_move with (security_invoker=true) as
SELECT id,
    school_id,
    item_id,
    kind,
    qty,
    person,
    note,
    by_staff,
    at,
    store_unit_id,
    dept,
    to_unit_id,
    request_id
   FROM ops.inventory_move;
alter view public.inventory_move owner to postgres;
comment on view public.inventory_move is 'Compatibility view (schema split): the table is ops.inventory_move. Use .schema("ops") / ops.inventory_move.';
grant MAINTAIN, SELECT on public.inventory_move to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.inventory_move to service_role;
grant INSERT (school_id, item_id, kind, qty, person, note, dept, to_unit_id) on public.inventory_move to authenticated;

-- ops.library_issue
create view public.library_issue with (security_invoker=true) as
SELECT id,
    book_id,
    student_id,
    staff_id,
    issued_on,
    due_on,
    returned_on,
    fine_amount,
    fine_paid,
    issued_by,
    returned_to,
    note,
    created_at,
    school_id,
    library_branch_id,
    renewals,
    fine_waived,
    fine_settled_at,
    fine_settled_by,
    copy_id
   FROM ops.library_issue;
alter view public.library_issue owner to postgres;
comment on view public.library_issue is 'Compatibility view (schema split): the table is ops.library_issue. Use .schema("ops") / ops.library_issue.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.library_issue to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.library_issue to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.library_issue to service_role;

-- ops.route_stop
create view public.route_stop with (security_invoker=true) as
SELECT id,
    route_id,
    seq,
    name,
    landmark,
    lat,
    lng,
    geofence_m,
    sched_am,
    sched_pm,
    cum_distance_m,
    created_at,
    updated_at,
    school_id
   FROM ops.route_stop;
alter view public.route_stop owner to postgres;
comment on view public.route_stop is 'Compatibility view (schema split): the table is ops.route_stop. Use .schema("ops") / ops.route_stop.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.route_stop to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.route_stop to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.route_stop to service_role;

-- ops.transport_alert
create view public.transport_alert with (security_invoker=true) as
SELECT id,
    student_id,
    trip_id,
    route_stop_id,
    kind,
    payload,
    created_at,
    sent_at,
    channel,
    school_id
   FROM ops.transport_alert;
alter view public.transport_alert owner to postgres;
comment on view public.transport_alert is 'Compatibility view (schema split): the table is ops.transport_alert. Use .schema("ops") / ops.transport_alert.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.transport_alert to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.transport_alert to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.transport_alert to service_role;

-- ops.trip
create view public.trip with (security_invoker=true) as
SELECT id,
    bus_assignment_id,
    service_date,
    shift,
    status,
    started_at,
    ended_at,
    started_by,
    created_at,
    updated_at,
    school_id
   FROM ops.trip;
alter view public.trip owner to postgres;
comment on view public.trip is 'Compatibility view (schema split): the table is ops.trip. Use .schema("ops") / ops.trip.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.trip to anon;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.trip to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.trip to service_role;

-- ops.visitor
create view public.visitor with (security_invoker=true) as
SELECT id,
    school_id,
    name,
    phone,
    purpose,
    meeting,
    id_proof,
    vehicle,
    badge_no,
    in_at,
    out_at,
    created_by,
    ops_unit_id,
    host_staff_id
   FROM ops.visitor;
alter view public.visitor owner to postgres;
comment on view public.visitor is 'Compatibility view (schema split): the table is ops.visitor. Use .schema("ops") / ops.visitor.';
grant INSERT, MAINTAIN, SELECT on public.visitor to authenticated;
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.visitor to service_role;
grant UPDATE (purpose, meeting, badge_no, out_at, host_staff_id) on public.visitor to authenticated;

-- talk.talk_category
create view public.talk_category with (security_invoker=true) as
SELECT id,
    space_id,
    name,
    sort,
    staff_only,
    answers,
    archived,
    created_at
   FROM talk.talk_category;
alter view public.talk_category owner to postgres;
comment on view public.talk_category is 'Compatibility view (schema split): the table is talk.talk_category. Use .schema("talk") / talk.talk_category.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.talk_category to service_role;

-- talk.talk_mention
create view public.talk_mention with (security_invoker=true) as
SELECT thread_id,
    reply_id,
    staff_id,
    student_id,
    created_at
   FROM talk.talk_mention;
alter view public.talk_mention owner to postgres;
comment on view public.talk_mention is 'Compatibility view (schema split): the table is talk.talk_mention. Use .schema("talk") / talk.talk_mention.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.talk_mention to service_role;

-- talk.talk_read
create view public.talk_read with (security_invoker=true) as
SELECT uid,
    thread_id,
    read_at
   FROM talk.talk_read;
alter view public.talk_read owner to postgres;
comment on view public.talk_read is 'Compatibility view (schema split): the table is talk.talk_read. Use .schema("talk") / talk.talk_read.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.talk_read to service_role;

-- talk.talk_reply
create view public.talk_reply with (security_invoker=true) as
SELECT id,
    space_id,
    thread_id,
    author_uid,
    author_school,
    author_student,
    author_staff,
    body,
    hidden,
    hidden_reason,
    upvotes,
    created_at,
    edited_at,
    deleted_at
   FROM talk.talk_reply;
alter view public.talk_reply owner to postgres;
comment on view public.talk_reply is 'Compatibility view (schema split): the table is talk.talk_reply. Use .schema("talk") / talk.talk_reply.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.talk_reply to service_role;

-- talk.talk_space
create view public.talk_space with (security_invoker=true) as
SELECT id,
    school_id,
    university_id,
    name,
    description,
    color,
    students_on,
    staff_on,
    created_at,
    host_label,
    edit_hours
   FROM talk.talk_space;
alter view public.talk_space owner to postgres;
comment on view public.talk_space is 'Compatibility view (schema split): the table is talk.talk_space. Use .schema("talk") / talk.talk_space.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.talk_space to service_role;

-- talk.talk_thread
create view public.talk_thread with (security_invoker=true) as
SELECT id,
    space_id,
    category_id,
    author_uid,
    author_school,
    author_student,
    author_staff,
    title,
    body,
    pinned,
    locked,
    hidden,
    hidden_reason,
    accepted_reply_id,
    reply_count,
    upvotes,
    last_activity_at,
    created_at,
    search,
    edited_at,
    deleted_at
   FROM talk.talk_thread;
alter view public.talk_thread owner to postgres;
comment on view public.talk_thread is 'Compatibility view (schema split): the table is talk.talk_thread. Use .schema("talk") / talk.talk_thread.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.talk_thread to service_role;

-- talk.talk_vote
create view public.talk_vote with (security_invoker=true) as
SELECT uid,
    thread_id,
    reply_id,
    created_at
   FROM talk.talk_vote;
alter view public.talk_vote owner to postgres;
comment on view public.talk_vote is 'Compatibility view (schema split): the table is talk.talk_vote. Use .schema("talk") / talk.talk_vote.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.talk_vote to service_role;

-- talk.talk_watch
create view public.talk_watch with (security_invoker=true) as
SELECT thread_id,
    uid,
    school_id,
    staff_id,
    student_id,
    created_at
   FROM talk.talk_watch;
alter view public.talk_watch owner to postgres;
comment on view public.talk_watch is 'Compatibility view (schema split): the table is talk.talk_watch. Use .schema("talk") / talk.talk_watch.';
grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.talk_watch to service_role;

commit;
notify pgrst, 'reload schema';

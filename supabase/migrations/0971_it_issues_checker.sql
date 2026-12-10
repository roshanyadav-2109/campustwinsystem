-- =============================================================================
-- 0971: the IT Issues page, "why can't they see it" checker, and "Send to owner" (owner, 10 Dec 2026).
-- Who: the IT coordinator, the head and the main admin (core.it_access, 0970). Never public.
--
-- ISSUES. public.it_issues(org) -> {ok, at, rows:[{key, product, title, count, detail, action, owner}]}: one list of current
-- problems across every product of the institution ACCOUNT, computed on demand from the tables that already hold the
-- signals (no cron, bounded time windows): silent attendance machines, unmatched punches, failed notifications / emails /
-- webhooks, payment gateway errors (count only), campuses not linked to a product, open link approvals, failed link events,
-- failed imports, locked or failing sign-ins, marks submitted but not released (7+ days), marks not entered 14+ days after
-- the test (per section), certificate requests waiting 7+ days, grievances overdue (count only). Only rows with count > 0.
-- core.it_issues_for(account) is the same list without the caller check, for our console (CSM view).
--
-- CHECKER. public.it_check(kind, person_kind, person_id, ref) for the signed-in campus: states and reasons, never values
-- (no marks, no amounts, no attendance status). Each check: {key, ok (true / false / null = information), label, why,
-- action {kind 'fix'|'send'|'raise', owner, area}}. Kinds live in core.it_check_kind (key -> function), so more checks are
-- added by inserting a row and writing one function core._it_chk_<kind>(school, person jsonb, ref jsonb) -> jsonb.
--   marks, attendance, fees, certificate, timetable (student or parent), product (a staff member's access to a product).
--
-- SEND TO OWNER. public.it_send_to_owner(org, owner, title, reason): an in-app notice (CampusTwin) to the person who owns
-- the data: a teacher (staff id), a role (head, office, exams), or a product's people (desk, finance, hr: their CampusTwin
-- staff record at this campus, matched by login or email). 30 per hour per sender. Logged in the access log.
-- Self-test: scripts/test-0971.sql. Idempotent.
-- =============================================================================
begin;

insert into comms.notification_event_type (key, label, urgent, channels, sort) values
  ('it_owner_notice', 'The IT coordinator asks you to check something', false, '{}', 926)
on conflict (key) do nothing;

create table if not exists core.it_send_log (
  id         bigint generated always as identity primary key,
  account_id uuid not null references core.institution_account(id) on delete cascade,
  sender     uuid not null,
  owner      jsonb not null,
  title      text not null,
  sent_to    int not null default 0,
  at         timestamptz not null default now()
);
create index if not exists it_send_log_sender on core.it_send_log (sender, at desc);
alter table core.it_send_log enable row level security;
revoke all on core.it_send_log from public, anon, authenticated;
grant all on core.it_send_log to service_role;

-- ============================================================ ISSUES
create or replace function core._it_row(p_key text, p_product text, p_title text, p_count bigint, p_detail text, p_action text, p_owner jsonb default null)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('key', p_key, 'product', p_product, 'title', p_title, 'count', p_count, 'detail', p_detail, 'action', p_action, 'owner', p_owner)
$$;

create or replace function core.it_issues_for(p_account uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_schools bigint[] := array(select x from core.account_schools(p_account) x);
  v_orgs uuid[] := array(select o.id from core.organisation o where o.account_id = p_account);
  v_rows jsonb := '[]'::jsonb; n bigint; m bigint; d text; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if p_account is null then return v_rows; end if;

  -- attendance machines that went quiet (staff and student machines)
  select count(*), string_agg(dv.name, ', ' order by dv.name) into n, d
    from (select pd.name from hr.punch_device pd left join ops.machine_setting ms on ms.school_id = pd.school_id
           where (pd.org_id = any(v_orgs) or pd.school_id = any(v_schools)) and pd.active and pd.retired_at is null
             and coalesce(pd.last_seen_at, pd.created_at) < now() - make_interval(hours => coalesce(nullif(ms.silent_hours, 0), 24))
           limit 50) dv;
  if n > 0 then v_rows := v_rows || core._it_row('machines_silent', 'hr', 'Attendance machines not heard from', n, left(d, 300), 'fix'); end if;

  -- punches whose machine user code matches nobody (last 7 days)
  select count(distinct (pr.device_id, pr.user_code)) into n from hr.punch_raw pr
   where pr.org_id = any(v_orgs) and pr.employee_id is null and pr.punched_at > now() - interval '7 days';
  if n > 0 then v_rows := v_rows || core._it_row('punches_unmatched_staff', 'hr', 'Staff punches that match no one', n, 'Machine user codes with no staff member, last 7 days', 'fix'); end if;
  select count(distinct (mp.device_id, mp.user_code)) into n from ops.machine_punch mp
   where mp.school_id = any(v_schools) and mp.student_id is null and mp.punched_at > now() - interval '7 days';
  if n > 0 then v_rows := v_rows || core._it_row('punches_unmatched_students', 'ops', 'Student punches that match no one', n, 'Machine user codes with no student, last 7 days', 'fix'); end if;

  -- notifications, emails and webhooks that failed (last 7 days)
  select count(*) into n from comms.notification_delivery nd where nd.school_id = any(v_schools) and nd.status = 'failed' and nd.created_at > now() - interval '7 days';
  if n > 0 then v_rows := v_rows || core._it_row('notifications_failed', 'campustwin', 'Messages that failed to send', n, 'SMS, WhatsApp and email notices, last 7 days', 'raise'); end if;
  select (select count(*) from hr.outbox x where x.org_id = any(v_orgs) and x.status = 'failed' and x.created_at > now() - interval '7 days')
       + (select count(*) from desk.mail_outbox x where x.org_id = any(v_orgs) and x.status = 'failed' and x.created_at > now() - interval '7 days')
       + (select count(*) from plc.outbox x where x.org_id = any(v_orgs) and x.status = 'failed' and x.created_at > now() - interval '7 days') into n;
  if n > 0 then v_rows := v_rows || core._it_row('emails_failed', 'other', 'Emails that failed to send', n, 'From HR, Desk and Placement, last 7 days', 'raise'); end if;
  select (select count(*) from public.ct_webhook_delivery x where x.school_id = any(v_schools) and x.status = 'dead' and x.created_at > now() - interval '7 days')
       + (select count(*) from hr.webhook_delivery x where x.org_id = any(v_orgs) and x.status = 'dead' and x.created_at > now() - interval '7 days')
       + (select count(*) from fin.webhook_delivery x where x.org_id = any(v_orgs) and x.status = 'dead' and x.created_at > now() - interval '7 days')
       + (select count(*) from desk.webhook_delivery x where x.org_id = any(v_orgs) and x.status = 'dead' and x.created_at > now() - interval '7 days')
       + (select count(*) from alum.webhook_delivery x where x.org_id = any(v_orgs) and x.status = 'dead' and x.created_at > now() - interval '7 days')
       + (select count(*) from plc.webhook_delivery x where x.org_id = any(v_orgs) and x.status = 'dead' and x.created_at > now() - interval '7 days') into n;
  if n > 0 then v_rows := v_rows || core._it_row('webhooks_failed', 'other', 'Webhooks that gave up', n, 'Deliveries to your other systems that failed every retry, last 7 days', 'fix'); end if;

  -- online payments that errored (count only, never amounts)
  select count(*) into n from fees.payment_order po where po.school_id = any(v_schools) and po.status in ('failed', 'review') and po.created_at > now() - interval '7 days';
  if n > 0 then v_rows := v_rows || core._it_row('gateway_errors', 'finance', 'Online payments with a gateway error', n, 'Failed or held for review, last 7 days', 'raise'); end if;

  -- campuses not linked to a product the institution has
  select count(*) into n from unnest(array['hr', 'desk', 'alumni', 'placement']) p(product)
    cross join unnest(v_schools) s(id)
   where exists (select 1 from core.account_orgs(p_account, p.product) x)
     and not exists (select 1 from core.campus_link cl where cl.school_id = s.id and cl.product = p.product and cl.confirmed);
  if n > 0 then v_rows := v_rows || core._it_row('campuses_unlinked', 'other', 'Campus and product pairs not linked', n, 'Link each campus to its HR, Desk, Alumni and Placement organisation', 'fix'); end if;
  select count(*) into n from core.link_request lr where lr.account_id = p_account and lr.status = 'pending';
  if n > 0 then v_rows := v_rows || core._it_row('links_waiting', 'other', 'Link changes waiting for the main admin', n, null, 'send', jsonb_build_object('kind', 'main_admin')); end if;
  select count(*) into n from core.link_event le where le.account_id = p_account and le.status = 'dead' and le.created_at > now() - interval '30 days';
  if n > 0 then v_rows := v_rows || core._it_row('link_events_failed', 'other', 'Updates between products that failed', n, 'Last 30 days', 'raise'); end if;

  -- imports with failed rows (last 30 days)
  select (select count(*) from public.ct_import_run x where x.school_id = any(v_schools) and x.failed > 0 and x.created_at > now() - interval '30 days')
       + (select count(*) from hr.import_job x where x.org_id = any(v_orgs) and (x.failed > 0 or (x.status = 'running' and x.created_at < now() - interval '1 hour')) and x.created_at > now() - interval '30 days')
       + (select count(*) from ops.library_rfid_import x where x.school_id = any(v_schools) and x.rows_failed > 0 and x.created_at > now() - interval '30 days') into n;
  if n > 0 then v_rows := v_rows || core._it_row('imports_failed', 'other', 'Imports with rows that failed', n, 'Last 30 days', 'fix'); end if;

  -- sign-ins locked, or failing again and again (last day)
  select count(distinct th.uid) into n from (
    select case when t.key like 'pw:%' then (select u.id from auth.users u where lower(u.email) = lower(substr(t.key, 4)) limit 1)
                when t.key ~ '^(pk|totp|bk|fp):[0-9a-fA-F-]{36}$' then split_part(t.key, ':', 2)::uuid end uid
      from core.auth_throttle t where t.updated_at > now() - interval '1 day' and (t.locked_until > now() or t.fails >= 5)) th
   where th.uid is not null and core._it_user_in_account(p_account, th.uid);
  if n > 0 then v_rows := v_rows || core._it_row('signins_locked', 'other', 'People locked out or failing to sign in', n, 'Last 24 hours. Use Sign-in help', 'fix'); end if;

  -- marks submitted by the teacher but not released for 7+ days
  select count(*) into n from exam.assessment a
   where a.school_id = any(v_schools) and a.approval = 'submitted' and not a.is_published and a.submitted_at < now() - interval '7 days';
  if n > 0 then v_rows := v_rows || core._it_row('results_unreleased', 'campustwin', 'Marks submitted but not released', n, 'Waiting 7 days or more', 'send', jsonb_build_object('kind', 'role', 'role', 'exams')); end if;

  -- marks not entered 14+ days after the test, counted per section
  select count(distinct a.section_id), string_agg(distinct c.name || ' ' || sec.name, ', ') into n, d
    from exam.assessment a join public.section sec on sec.id = a.section_id join public.class c on c.id = sec.class_id
   where a.school_id = any(v_schools) and not a.is_published and a.approval in ('draft', 'returned')
     and a.assessed_on between v_today - 180 and v_today - 14
     and (select count(*) from public.student_enrollment e where e.section_id = a.section_id and e.academic_year_id = a.academic_year_id and e.status = 'active')
       > (select count(*) from exam.mark mk where mk.assessment_id = a.id and (mk.marks_obtained is not null or mk.is_absent or mk.is_exempt));
  if n > 0 then v_rows := v_rows || core._it_row('marks_missing', 'campustwin', 'Sections with marks not entered', n, left(d, 300), 'send', jsonb_build_object('kind', 'role', 'role', 'exams')); end if;

  -- certificate requests waiting 7+ days
  select count(*) into n from desk.cert_request r where r.school_id = any(v_schools) and r.status in ('requested', 'in_progress') and r.created_at < now() - interval '7 days';
  if n > 0 then v_rows := v_rows || core._it_row('certificates_waiting', 'desk', 'Certificate requests waiting', n, 'Asked 7 days ago or more', 'send', jsonb_build_object('kind', 'product', 'product', 'desk')); end if;

  -- grievances overdue (count only: the content stays with the committee)
  select count(*) into m from desk.grievance_case gc join desk.ticket t on t.id = gc.ticket_id
   where gc.org_id = any(v_orgs) and t.status not in ('resolved', 'closed')
     and (gc.overdue_at is not null or (gc.stage_due < now() and gc.paused_at is null and t.status <> 'waiting'));
  if m > 0 then v_rows := v_rows || core._it_row('grievances_overdue', 'desk', 'Grievances past their due time', m, 'Count only. The committee sees the details', 'send', jsonb_build_object('kind', 'role', 'role', 'head')); end if;

  return v_rows;
end $$;

create or replace function public.it_issues(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(core.it_access(p_org), false) then return jsonb_build_object('error', 'Only the IT coordinator, the head or the main admin can see this.'); end if;
  return jsonb_build_object('ok', true, 'at', now(), 'rows', core.it_issues_for(core.account_of_org(p_org)));
end $$;

-- console (CSM view): the same list for an assigned institution
create or replace function core.csm_issues(p_email text, p_school bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not core.csm_can_see(p_email, p_school) then return jsonb_build_object('error', 'Not assigned to you.'); end if;
  return jsonb_build_object('ok', true, 'at', now(), 'rows', core.it_issues_for(core.account_of_school(p_school)));
end $$;

-- ============================================================ CHECKER
create table if not exists core.it_check_kind (
  key     text primary key check (key ~ '^[a-z_]{2,30}$'),
  label   text not null,
  persons text[] not null,
  fn      text not null check (fn ~ '^_it_chk_[a-z_]+$'),
  ref     text,
  sort    int not null default 100
);
alter table core.it_check_kind enable row level security;
revoke all on core.it_check_kind from public, anon, authenticated;
grant all on core.it_check_kind to service_role;

insert into core.it_check_kind (key, label, persons, fn, ref, sort) values
  ('marks',       'Marks',           '{student,guardian}', '_it_chk_marks',       'subject_id or assessment_id', 10),
  ('attendance',  'Attendance',      '{student,guardian}', '_it_chk_attendance',  'date, subject_id (optional)', 20),
  ('fees',        'Fee bills',       '{student,guardian}', '_it_chk_fees',        'bill_id (optional)', 30),
  ('certificate', 'Certificate',     '{student,guardian}', '_it_chk_certificate', 'request_id (optional)', 40),
  ('timetable',   'Timetable',       '{student,guardian}', '_it_chk_timetable',   null, 50),
  ('product',     'A product (staff)', '{staff}',          '_it_chk_product',     'product', 60)
on conflict (key) do update set label = excluded.label, persons = excluded.persons, fn = excluded.fn, ref = excluded.ref, sort = excluded.sort;

create or replace function core._ck(p_key text, p_ok boolean, p_label text, p_why text, p_action jsonb default null) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('key', p_key, 'ok', p_ok, 'label', p_label, 'why', p_why, 'action', p_action)
$$;
create or replace function core._act(p_kind text, p_owner jsonb default null, p_area text default null) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('kind', p_kind, 'owner', p_owner, 'area', p_area)
$$;
create or replace function core._d(p timestamptz) returns text
language sql stable set search_path = '' as $$ select to_char(p at time zone 'Asia/Kolkata', 'DD Mon YYYY, HH12:MI am') $$;
create or replace function core._staff_name(p bigint) returns text
language sql stable security definer set search_path = '' as $$ select s.full_name from public.staff s where s.id = p $$;

-- the student's current section (this year), and class label
create or replace function core._it_section(p_school bigint, p_student bigint, OUT section_id bigint, OUT academic_year_id bigint, OUT label text)
language plpgsql stable security definer set search_path = '' as $$
begin
  select e.section_id, e.academic_year_id, c.name || ' ' || sec.name into section_id, academic_year_id, label
    from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
    join public.academic_year y on y.id = e.academic_year_id
   where e.student_id = p_student and e.school_id = p_school and e.status = 'active'
   order by y.is_current desc, y.start_date desc limit 1;
end $$;

-- ---------------------------------------------------------------- marks
create or replace function core._it_chk_marks(p_school bigint, p_person jsonb, p_ref jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_stu bigint := (p_person ->> 'student_id')::bigint; v_sec record; a record; mk record; v_teacher bigint; v_checks jsonb := '[]'::jsonb;
  v_hold text; v_sem bigint; n int := 0; v_label text;
begin
  select * into v_sec from core._it_section(p_school, v_stu);
  for a in select x.* from exam.assessment x
            where x.school_id = p_school
              and ((p_ref ? 'assessment_id' and x.id = (p_ref ->> 'assessment_id')::bigint)
                   or (not p_ref ? 'assessment_id' and x.subject_id = (p_ref ->> 'subject_id')::bigint and x.section_id = v_sec.section_id))
            order by x.assessed_on desc nulls last, x.id desc limit 5 loop
    n := n + 1;
    v_label := coalesce(a.name, 'Test') || coalesce(' (' || to_char(a.assessed_on, 'DD Mon') || ')', '');
    select ta.staff_id into v_teacher from public.teacher_allotment ta
     where ta.section_id = a.section_id and ta.subject_id = a.subject_id and ta.academic_year_id = a.academic_year_id order by ta.is_class_teacher, ta.id limit 1;
    if a.section_id is distinct from v_sec.section_id then
      v_checks := v_checks || core._ck('section:' || a.id, false, v_label || ': for another section',
        'This test is for a section the student is not in this year.', core._act('send', jsonb_build_object('kind', 'role', 'role', 'office')));
    end if;
    select m.* into mk from exam.mark m where m.assessment_id = a.id and m.student_id = v_stu;
    if mk.id is null or (mk.marks_obtained is null and not coalesce(mk.is_absent, false) and not coalesce(mk.is_exempt, false)) then
      v_checks := v_checks || core._ck('entered:' || a.id, false, v_label || ': not entered',
        'No marks entered for this student yet' || coalesce('. Teacher: ' || core._staff_name(v_teacher), '') || '.',
        core._act('send', case when v_teacher is not null then jsonb_build_object('kind', 'staff', 'id', v_teacher) else jsonb_build_object('kind', 'role', 'role', 'exams') end));
    else
      v_checks := v_checks || core._ck('entered:' || a.id, true, v_label || ': entered',
        'Entered' || coalesce(' by ' || core._staff_name(mk.entered_by), '') || ' on ' || core._d(coalesce(mk.updated_at, mk.created_at)) || '.');
    end if;
    if a.is_published then
      v_checks := v_checks || core._ck('released:' || a.id, true, v_label || ': released', 'Released on ' || core._d(a.published_at) || '.');
    elsif a.approval = 'submitted' then
      v_checks := v_checks || core._ck('released:' || a.id, false, v_label || ': waiting for release',
        'Submitted' || coalesce(' by ' || core._staff_name(a.submitted_by), '') || coalesce(' on ' || core._d(a.submitted_at), '') || '. Students see marks only after release.',
        core._act('send', jsonb_build_object('kind', 'role', 'role', 'exams')));
    elsif a.approval = 'returned' then
      v_checks := v_checks || core._ck('released:' || a.id, false, v_label || ': sent back to the teacher', 'The marks were returned for changes and are not released.',
        core._act('send', case when v_teacher is not null then jsonb_build_object('kind', 'staff', 'id', v_teacher) else jsonb_build_object('kind', 'role', 'role', 'exams') end));
    else
      v_checks := v_checks || core._ck('released:' || a.id, false, v_label || ': not submitted', 'The teacher has not submitted these marks for release yet.',
        core._act('send', case when v_teacher is not null then jsonb_build_object('kind', 'staff', 'id', v_teacher) else jsonb_build_object('kind', 'role', 'role', 'exams') end));
    end if;
  end loop;
  if n = 0 then
    v_checks := v_checks || core._ck('assessment', false, 'No test found',
      'There is no test for this subject in ' || coalesce(v_sec.label, 'the student''s section') || ' this year.', core._act('send', jsonb_build_object('kind', 'role', 'role', 'exams')));
  end if;
  -- colleges: semester results can be held (fees, attendance, malpractice, by the office)
  if public.is_higher_ed(p_school) then
    select s.id into v_sem from public.semester s where s.school_id = p_school and s.is_current limit 1;
    if v_sem is not null then
      begin v_hold := public.result_hold(v_stu, v_sem); exception when others then v_hold := null; end;
      if v_hold is not null then
        v_checks := v_checks || core._ck('hold', false, 'Semester result held', v_hold, core._act('send', jsonb_build_object('kind', 'role', 'role', 'exams')));
      else
        v_checks := v_checks || core._ck('hold', true, 'No hold on the semester result', null);
      end if;
    end if;
  end if;
  return jsonb_build_object('label', 'Marks', 'checks', v_checks);
end $$;

-- ---------------------------------------------------------------- attendance
create or replace function core._it_chk_attendance(p_school bigint, p_person jsonb, p_ref jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_stu bigint := (p_person ->> 'student_id')::bigint; v_sec record; v_date date; v_sub bigint := nullif(p_ref ->> 'subject_id', '')::bigint;
  r record; n int; v_checks jsonb := '[]'::jsonb; v_teacher bigint; v_lock text;
begin
  begin v_date := (p_ref ->> 'date')::date; exception when others then v_date := null; end;
  if v_date is null then return jsonb_build_object('label', 'Attendance', 'checks', jsonb_build_array(core._ck('date', false, 'Choose a date', null))); end if;
  select * into v_sec from core._it_section(p_school, v_stu);
  if v_date > (now() at time zone 'Asia/Kolkata')::date then
    return jsonb_build_object('label', 'Attendance', 'checks', jsonb_build_array(core._ck('date', null, 'This date is in the future', null)));
  end if;
  select ar.marked_by, ar.created_at, ar.source into r from acad.attendance_record ar
   where ar.student_id = v_stu and ar.on_date = v_date and (v_sub is null or ar.subject_id = v_sub) order by ar.created_at desc limit 1;
  select ta.staff_id into v_teacher from public.teacher_allotment ta
   where ta.section_id = v_sec.section_id and ta.academic_year_id = v_sec.academic_year_id
     and (case when v_sub is null then ta.is_class_teacher else ta.subject_id = v_sub end) order by ta.id limit 1;
  if r.created_at is not null then
    v_checks := v_checks || core._ck('marked', true, 'Marked',
      'Marked' || coalesce(' by ' || core._staff_name(r.marked_by), case when r.source in ('gate', 'machine') then ' by the ' || r.source end, '') || ' on ' || core._d(r.created_at) || '.');
  else
    select count(*) into n from acad.attendance_record ar where ar.section_id = v_sec.section_id and ar.on_date = v_date and (v_sub is null or ar.subject_id = v_sub);
    if n > 0 then
      v_checks := v_checks || core._ck('marked', false, 'Marked for the class, not for this student',
        'The class was marked that day but this student was left out. They may have joined the section later.',
        core._act('send', case when v_teacher is not null then jsonb_build_object('kind', 'staff', 'id', v_teacher) else jsonb_build_object('kind', 'role', 'role', 'office') end));
    else
      v_checks := v_checks || core._ck('marked', false, 'Not marked',
        'No attendance for ' || coalesce(v_sec.label, 'the section') || ' on ' || to_char(v_date, 'DD Mon YYYY') || coalesce('. Teacher: ' || core._staff_name(v_teacher), '') || '.',
        core._act('send', case when v_teacher is not null then jsonb_build_object('kind', 'staff', 'id', v_teacher) else jsonb_build_object('kind', 'role', 'role', 'office') end));
    end if;
  end if;
  if v_sub is not null and v_sec.section_id is not null then
    begin v_lock := public.lecture_lock_reason(v_sec.section_id, v_sub, v_date); exception when others then v_lock := null; end;
    if v_lock is not null then v_checks := v_checks || core._ck('lock', null, 'This day is locked', v_lock); end if;
  end if;
  return jsonb_build_object('label', 'Attendance on ' || to_char(v_date, 'DD Mon YYYY'), 'checks', v_checks);
end $$;

-- ---------------------------------------------------------------- fees (states only, never amounts)
create or replace function core._it_chk_fees(p_school bigint, p_person jsonb, p_ref jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_stu bigint := (p_person ->> 'student_id')::bigint; v_src text := fees.school_source(p_school); v_org uuid; v_checks jsonb := '[]'::jsonb;
  b record; n int; v_paid int; v_open int; v_cancel int; v_hidden boolean; sc public.school;
begin
  select * into sc from public.school where id = p_school;
  if v_src = 'fin' then
    select c.org_id into v_org from fees.cutover c where c.school_id = p_school;
    if v_org is null or not exists (select 1 from core.organisation o where o.id = v_org and o.status = 'active') then
      v_checks := v_checks || core._ck('finance', false, 'Fees are kept in Finance, but no Finance organisation is linked',
        'Bills cannot be shown until the campus is linked to its Finance organisation.', core._act('raise'));
    else
      v_checks := v_checks || core._ck('finance', true, 'Fees come from Eternity Finance', null);
    end if;
  end if;
  if p_ref ? 'bill_id' then
    select x.status, x.due_date, x.source into b from fees.bill x where x.id = (p_ref ->> 'bill_id')::bigint and x.school_id = p_school and x.student_id = v_stu;
    if b.status is null then
      v_checks := v_checks || core._ck('bill', false, 'This bill is not on this student', 'Check the bill number or the student.', core._act('send', jsonb_build_object('kind', 'product', 'product', 'finance')));
    else
      v_checks := v_checks || core._ck('bill', b.status <> 'cancelled', 'Bill is ' || case b.status when 'due' then 'due' when 'part' then 'part paid' when 'paid' then 'paid' else 'cancelled' end,
        case when b.status = 'cancelled' then 'Cancelled bills are not shown.' when b.due_date is not null then 'Due ' || to_char(b.due_date, 'DD Mon YYYY') || '.' end,
        case when b.status = 'cancelled' then core._act('send', jsonb_build_object('kind', 'product', 'product', 'finance')) end);
    end if;
  else
    select count(*), count(*) filter (where x.status = 'paid'), count(*) filter (where x.status in ('due', 'part')), count(*) filter (where x.status = 'cancelled')
      into n, v_paid, v_open, v_cancel from fees.bill x where x.school_id = p_school and x.student_id = v_stu;
    if n = 0 then
      v_checks := v_checks || core._ck('bills', false, 'No fee bills for this student', 'Accounts have not made bills for this student.',
        core._act('send', jsonb_build_object('kind', 'product', 'product', 'finance')));
    else
      v_checks := v_checks || core._ck('bills', true, n || ' bills', v_open || ' open, ' || v_paid || ' paid, ' || v_cancel || ' cancelled (cancelled bills are not shown).');
    end if;
  end if;
  -- schools: the student menu can hide fees from students (parents still see them)
  if not public.is_higher_ed(p_school) and p_person ->> 'kind' = 'student' then
    v_hidden := coalesce((sc.module_overrides ->> 'student_fees')::boolean, (sc.modules ->> 'student_fees')::boolean, true) is false;
    if v_hidden then
      v_checks := v_checks || core._ck('menu', false, 'Fees are hidden from students', 'Settings, Student menu: fees are switched off for students. Parents still see them.',
        core._act('fix', null, 'student_menu'));
    end if;
  end if;
  return jsonb_build_object('label', 'Fee bills', 'checks', v_checks);
end $$;

-- ---------------------------------------------------------------- certificate
create or replace function core._it_chk_certificate(p_school bigint, p_person jsonb, p_ref jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_stu bigint := (p_person ->> 'student_id')::bigint; v_checks jsonb := '[]'::jsonb; r record; c record;
begin
  if not exists (select 1 from core.campus_link cl where cl.school_id = p_school and cl.product = 'desk' and cl.confirmed) then
    v_checks := v_checks || core._ck('desk', false, 'No help desk linked', 'Certificates are issued in Eternity Desk. Link this campus to its Desk (the main admin approves).',
      core._act('fix', null, 'campus_links'));
  else
    v_checks := v_checks || core._ck('desk', true, 'Help desk linked', null);
  end if;
  if p_person ->> 'kind' = 'guardian' and public.is_higher_ed(p_school) then
    v_checks := v_checks || core._ck('parent', false, 'Parents don''t ask for certificates in colleges', 'In colleges and universities the student asks and sees certificates.');
  end if;
  select x.* into r from desk.cert_request x
   where x.school_id = p_school and x.student_id = v_stu and (not p_ref ? 'request_id' or x.id = (p_ref ->> 'request_id')::bigint)
   order by x.created_at desc limit 1;
  if r.id is null then
    v_checks := v_checks || core._ck('request', null, 'No certificate request', 'The student or parent has not asked for one.');
  else
    v_checks := v_checks || core._ck('request', r.status in ('issued'), 'Request ' || replace(r.status, '_', ' '),
      'Asked on ' || core._d(r.created_at) || coalesce('. Decided on ' || core._d(r.decided_at), '') || '.',
      case when r.status in ('requested', 'in_progress') and r.created_at < now() - interval '3 days'
           then core._act('send', jsonb_build_object('kind', 'product', 'product', 'desk')) end);
    if r.certificate_id is not null then
      select x.status, x.file_key, x.issued_by_name, x.issued_at into c from public.certificate x where x.id = r.certificate_id;
      if c.status = 'cancelled' then
        v_checks := v_checks || core._ck('certificate', false, 'Certificate cancelled', null, core._act('send', jsonb_build_object('kind', 'product', 'product', 'desk')));
      elsif c.file_key is null then
        v_checks := v_checks || core._ck('file', false, 'Issued without a file', 'Issued' || coalesce(' by ' || c.issued_by_name, '') || ' but no file was attached, so there is nothing to download.',
          core._act('send', jsonb_build_object('kind', 'product', 'product', 'desk')));
      else
        v_checks := v_checks || core._ck('file', true, 'Issued with a file', 'Issued' || coalesce(' by ' || c.issued_by_name, '') || coalesce(' on ' || core._d(c.issued_at), '') || '.');
      end if;
    end if;
  end if;
  return jsonb_build_object('label', 'Certificate', 'checks', v_checks);
end $$;

-- ---------------------------------------------------------------- timetable
create or replace function core._it_chk_timetable(p_school bigint, p_person jsonb, p_ref jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_stu bigint := (p_person ->> 'student_id')::bigint; v_sec record; n int; v_noteacher int; v_checks jsonb := '[]'::jsonb;
begin
  select * into v_sec from core._it_section(p_school, v_stu);
  if v_sec.section_id is null then return jsonb_build_object('label', 'Timetable', 'checks', '[]'::jsonb); end if;
  select count(*), count(*) filter (where ts.staff_id is null) into n, v_noteacher from acad.timetable_slot ts
   where ts.section_id = v_sec.section_id and ts.academic_year_id = v_sec.academic_year_id;
  if n = 0 then
    v_checks := v_checks || core._ck('slots', false, 'No timetable for ' || v_sec.label, 'The office has not published periods for this section this year.',
      core._act('send', jsonb_build_object('kind', 'role', 'role', 'office')));
  else
    v_checks := v_checks || core._ck('slots', true, n || ' periods a week for ' || v_sec.label, null);
    if v_noteacher > 0 then v_checks := v_checks || core._ck('teachers', null, v_noteacher || ' periods without a teacher', null); end if;
  end if;
  return jsonb_build_object('label', 'Timetable', 'checks', v_checks);
end $$;

-- ---------------------------------------------------------------- a staff member's access to a product
create or replace function core._it_chk_product(p_school bigint, p_person jsonb, p_ref jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_p text := p_ref ->> 'product'; v_user uuid := nullif(p_person ->> 'user_id', '')::uuid; v_staff bigint := (p_person ->> 'staff_id')::bigint;
  v_acc uuid := core.account_of_school(p_school); v_org uuid; v_checks jsonb := '[]'::jsonb; v_role boolean := false; v_tbl text;
begin
  if v_p not in ('hr', 'finance', 'desk', 'alumni', 'placement', 'ops') then
    return jsonb_build_object('label', 'Product', 'checks', jsonb_build_array(core._ck('product', false, 'Choose a product', null)));
  end if;
  if v_p = 'ops' then
    v_org := (select s.org_id from public.school s where s.id = p_school);
  elsif v_p = 'finance' then
    v_org := coalesce((select c.org_id from fees.cutover c where c.school_id = p_school),
                      (select r.org_id from core.link_fin_route r where r.account_id = v_acc and r.source_ref = 'school:' || p_school),
                      (select x from core.account_orgs(v_acc, 'finance') x limit 1));
  else
    v_org := (select cl.target_org from core.campus_link cl where cl.school_id = p_school and cl.product = v_p and cl.confirmed);
  end if;
  if v_org is null then
    v_checks := v_checks || core._ck('link', false, 'Campus not linked to ' || initcap(v_p),
      case when exists (select 1 from core.account_orgs(v_acc, v_p) x) then 'Link this campus to its organisation in Settings, Campus links (the main admin approves).'
           else 'Your institution does not have this product.' end,
      case when exists (select 1 from core.account_orgs(v_acc, v_p) x) then core._act('fix', null, 'campus_links') else core._act('raise') end);
    return jsonb_build_object('label', initcap(v_p), 'checks', v_checks);
  end if;
  v_checks := v_checks || core._ck('link', true, 'Campus linked to ' || initcap(v_p), null);
  if v_p = 'ops' then
    v_role := exists (select 1 from ops.ops_role_grant g where g.school_id = p_school and g.staff_id = v_staff
                       and g.starts_on <= (now() at time zone 'Asia/Kolkata')::date and (g.ends_on is null or g.ends_on >= (now() at time zone 'Asia/Kolkata')::date));
  elsif v_user is not null then
    v_tbl := case v_p when 'hr' then 'hr.role_grant' when 'finance' then 'fin.role_grant' when 'desk' then 'desk.role_grant' when 'alumni' then 'alum.role_grant' else 'plc.role_grant' end;
    if to_regclass(v_tbl) is not null then
      execute format('select exists (select 1 from %s g where g.org_id = $1 and g.user_id = $2)', v_tbl) into v_role using v_org, v_user;
    end if;
    v_role := v_role or exists (select 1 from core.membership m where m.org_id = v_org and m.user_id = v_user and m.status = 'active' and m.role in ('owner', 'admin'));
  end if;
  if v_user is null and v_p <> 'ops' then
    v_checks := v_checks || core._ck('login', false, 'No login yet', 'This person has never signed in, so no product role can be attached.', core._act('fix', null, 'sign_in_help'));
  elsif v_role then
    v_checks := v_checks || core._ck('role', true, 'Has a role in ' || initcap(v_p), null);
  else
    v_checks := v_checks || core._ck('role', false, 'No role in ' || initcap(v_p), 'Give them a role in ' || initcap(v_p) || ' (Roles).', core._act('fix', null, 'roles:' || v_p));
  end if;
  return jsonb_build_object('label', initcap(v_p), 'checks', v_checks);
end $$;

-- ---------------------------------------------------------------- the checker
create or replace function public.it_check_kinds() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('key', k.key, 'label', k.label, 'persons', k.persons, 'ref', k.ref) order by k.sort), '[]'::jsonb) from core.it_check_kind k
$$;

create or replace function public.it_check(p_kind text, p_person_kind text, p_person_id bigint, p_ref jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_school bigint := public.current_school_id(); v_org uuid; k core.it_check_kind; v_person jsonb; v_name text; v_student bigint; v_user uuid;
  v_status text; v_checks jsonb := '[]'::jsonb; v_res jsonb; v_seen timestamptz; v_sec record; v_ref jsonb := coalesce(p_ref, '{}'::jsonb);
begin
  select s.org_id into v_org from public.school s where s.id = v_school;
  if not coalesce(core.it_access(v_org), false) then return jsonb_build_object('error', 'Only the IT coordinator, the head or the main admin can use the checker.'); end if;
  select * into k from core.it_check_kind where key = p_kind;
  if k.key is null then return jsonb_build_object('error', 'Unknown check.'); end if;
  if not p_person_kind = any(k.persons) then return jsonb_build_object('error', 'This check is for ' || array_to_string(k.persons, ' or ') || '.'); end if;

  -- the person, at this campus
  if p_person_kind = 'student' then
    select st.full_name, st.status into v_name, v_status from public.student st where st.id = p_person_id and st.school_id = v_school;
    v_student := p_person_id;
    select m.user_id into v_user from public.person_membership m where m.school_id = v_school and m.role = 'student' and m.student_id = p_person_id limit 1;
  elsif p_person_kind = 'guardian' then
    select g.full_name into v_name from public.guardian g where g.id = p_person_id and g.school_id = v_school;
    v_student := nullif(v_ref ->> 'student_id', '')::bigint;
    select m.user_id into v_user from public.person_membership m where m.school_id = v_school and m.role = 'guardian' and m.guardian_id = p_person_id limit 1;
  else
    select s.full_name into v_name from public.staff s where s.id = p_person_id and s.school_id = v_school and s.left_on is null;
    select m.user_id into v_user from public.person_membership m where m.school_id = v_school and m.role = 'staff' and m.staff_id = p_person_id limit 1;
    if v_user is null then select p.id into v_user from public.profile p where p.staff_id = p_person_id limit 1; end if;
  end if;
  if v_name is null then return jsonb_build_object('error', 'Person not found at this campus.'); end if;

  -- sign-in
  if v_user is null then
    v_checks := v_checks || core._ck('login', false, 'No login yet', 'They have no login here. Make a set-password link in Sign-in help.', core._act('fix', null, 'sign_in_help'));
  else
    select u.last_sign_in_at into v_seen from auth.users u where u.id = v_user;
    v_checks := v_checks || core._ck('login', v_seen is not null, case when v_seen is null then 'Never signed in' else 'Signed in' end,
      case when v_seen is null then 'They have a login but have never signed in.' else 'Last sign-in ' || core._d(v_seen) || '.' end,
      case when v_seen is null then core._act('fix', null, 'sign_in_help') end);
  end if;

  if p_person_kind in ('student', 'guardian') then
    if p_person_kind = 'guardian' then
      if v_student is null then return jsonb_build_object('error', 'Choose the child.'); end if;
      if not exists (select 1 from public.guardian_student gs where gs.guardian_id = p_person_id and gs.student_id = v_student) then
        v_checks := v_checks || core._ck('child', false, 'Not linked to this child', 'This parent is not linked to the student. The office links parents to students.',
          core._act('fix', null, 'records'));
        return jsonb_build_object('ok', true, 'person', v_name, 'thing', k.label, 'checks', v_checks);
      end if;
      v_checks := v_checks || core._ck('child', true, 'Linked to the child', null);
    end if;
    select st.status into v_status from public.student st where st.id = v_student and st.school_id = v_school;
    if v_status is null then return jsonb_build_object('error', 'Student not found at this campus.'); end if;
    if v_status <> 'active' then
      v_checks := v_checks || core._ck('status', false, 'Student is ' || v_status, 'Only current students see their records.', core._act('send', jsonb_build_object('kind', 'role', 'role', 'office')));
    end if;
    select * into v_sec from core._it_section(v_school, v_student);
    if v_sec.section_id is null then
      v_checks := v_checks || core._ck('section', false, 'Not in a section this year', 'The student is not placed in a class and section for this year.',
        core._act('fix', null, 'records'));
    else
      v_checks := v_checks || core._ck('section', true, 'In ' || v_sec.label, null);
    end if;
  end if;

  v_person := jsonb_build_object('kind', p_person_kind, 'id', p_person_id, 'student_id', v_student, 'staff_id', case when p_person_kind = 'staff' then p_person_id end,
                                 'user_id', v_user, 'name', v_name);
  execute format('select core.%I($1, $2, $3)', k.fn) into v_res using v_school, v_person, v_ref;
  v_checks := v_checks || coalesce(v_res -> 'checks', '[]'::jsonb);
  return jsonb_build_object('ok', true, 'person', v_name, 'thing', coalesce(v_res ->> 'label', k.label), 'checks', v_checks,
    'verdict', case when exists (select 1 from jsonb_array_elements(v_checks) c where c ->> 'ok' = 'false') then 'blocked' else 'clear' end);
end $$;

-- ============================================================ SEND TO OWNER
-- staff at this campus who own a kind of data
create or replace function core._it_owner_staff(p_school bigint, p_owner jsonb) returns setof bigint
language plpgsql stable security definer set search_path = '' as $$
declare v_kind text := p_owner ->> 'kind'; v_role text := p_owner ->> 'role'; v_product text := p_owner ->> 'product';
        v_today date := (now() at time zone 'Asia/Kolkata')::date; v_org uuid; v_tbl text; v_roles text[];
begin
  if v_kind = 'staff' then
    return query select s.id from public.staff s where s.id = (p_owner ->> 'id')::bigint and s.school_id = p_school and s.left_on is null;
  elsif v_kind = 'role' then
    if v_role = 'exams' then
      return query select distinct sp.staff_id from public.staff_position sp join public.position_title t on t.id = sp.title_id join public.staff s on s.id = sp.staff_id
                    where sp.school_id = p_school and s.left_on is null and t.access_type in ('exams_head', 'exams_deputy')
                      and sp.starts_on <= v_today and (sp.ends_on is null or sp.ends_on >= v_today);
      if found then return; end if;
      v_role := 'head';
    end if;
    if v_role = 'office' then
      return query select s.id from public.staff s where s.school_id = p_school and s.left_on is null and s.role = 'office';
      if found then return; end if;
      v_role := 'head';
    end if;
    if v_role = 'head' then
      return query select s.id from public.staff s where s.school_id = p_school and s.left_on is null and s.role in ('principal', 'management')
                   union
                   select sp.staff_id from public.staff_position sp join public.position_title t on t.id = sp.title_id
                    where sp.school_id = p_school and t.access_type = 'head' and sp.starts_on <= v_today and (sp.ends_on is null or sp.ends_on >= v_today);
    end if;
  elsif v_kind = 'product' and v_product in ('desk', 'finance', 'hr') then
    if v_product = 'finance' then
      v_org := coalesce((select c.org_id from fees.cutover c where c.school_id = p_school),
                        (select r.org_id from core.link_fin_route r where r.account_id = core.account_of_school(p_school) and r.source_ref = 'school:' || p_school));
      v_tbl := 'fin.role_grant'; v_roles := array['finance_head', 'accountant'];
    else
      v_org := (select cl.target_org from core.campus_link cl where cl.school_id = p_school and cl.product = v_product and cl.confirmed);
      v_tbl := v_product || '.role_grant'; v_roles := case v_product when 'desk' then array['desk_admin', 'team_lead', 'agent'] else array['hr_head', 'hr_exec'] end;
    end if;
    if v_org is null then
      -- no linked organisation: the office handles it here
      return query select s.id from public.staff s where s.school_id = p_school and s.left_on is null and s.role = 'office';
      return;
    end if;
    return query execute format(
      'select distinct s.id from %s g join auth.users u on u.id = g.user_id
         join public.staff s on s.school_id = $2 and s.left_on is null
          and (lower(s.email) = lower(u.email) or s.id in (select core._it_staff_of(g.user_id)))
        where g.org_id = $1 and g.role = any($3)', v_tbl) using v_org, p_school, v_roles;
  elsif v_kind = 'main_admin' then
    return query select distinct s.id from core.institution_account a join public.staff s on s.school_id = p_school and s.left_on is null
                  and s.id in (select core._it_staff_of(a.main_admin_user_id) union select core._it_staff_of(a.backup_admin_user_id))
                 where a.id = core.account_of_school(p_school);
  end if;
end $$;

create or replace function public.it_send_to_owner(p_org uuid, p_owner jsonb, p_title text, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_school bigint := coalesce((select s.id from public.school s where s.org_id = p_org and s.id = public.current_school_id()), core._it_school_of(p_org));
  v_acc uuid := core.account_of_org(p_org); v_me text := core._it_me_name(); s bigint; n int := 0; v_title text := left(btrim(coalesce(p_title, '')), 140);
begin
  if not coalesce(core.it_access(p_org), false) then return jsonb_build_object('error', 'Not allowed.'); end if;
  if v_school is null then return jsonb_build_object('error', 'There is no CampusTwin campus to send this to. Raise it to Eternity instead.'); end if;
  if char_length(v_title) < 3 then return jsonb_build_object('error', 'Say what to check.'); end if;
  if (select count(*) from core.it_send_log l where l.sender = auth.uid() and l.at > now() - interval '1 hour') >= 30 then
    return jsonb_build_object('error', 'You have sent many notices in the last hour. Try again later.');
  end if;
  for s in select distinct x from core._it_owner_staff(v_school, coalesce(p_owner, '{}'::jsonb)) x where x is not null limit 20 loop
    perform public.notify_safe(v_school, 'it_owner_notice', 'it_owner:' || auth.uid() || ':' || s || ':' || md5(v_title), null, s, null,
      jsonb_build_object('from', v_me), 'Please check: ' || v_title,
      coalesce(v_me, 'The IT coordinator') || ' asks you to check this. ' || left(coalesce(p_reason, ''), 400), null);
    n := n + 1;
  end loop;
  insert into core.it_send_log (account_id, sender, owner, title, sent_to) values (v_acc, auth.uid(), coalesce(p_owner, '{}'::jsonb), v_title, n);
  if n = 0 then return jsonb_build_object('error', 'No one at this campus owns this in CampusTwin. Tell them directly, or raise it to Eternity.'); end if;
  insert into audit.access_event (school_id, university_id, actor_id, actor_name, actor_role, kind, action, entity, label, detail)
  values (v_school, (select sc.university_id from public.school sc where sc.id = v_school), auth.uid(), coalesce(v_me, 'Staff'), 'it', 'change', 'sent', 'it_notice',
          left('Asked ' || n || ' people to check: ' || v_title, 300), jsonb_build_object('owner', p_owner));
  return jsonb_build_object('ok', true, 'sent', n);
end $$;

-- ------------------------------------------------------------ grants
revoke all on function core._it_row(text, text, text, bigint, text, text, jsonb), core.it_issues_for(uuid), core.csm_issues(text, bigint),
  core._ck(text, boolean, text, text, jsonb), core._act(text, jsonb, text), core._d(timestamptz), core._staff_name(bigint), core._it_section(bigint, bigint),
  core._it_chk_marks(bigint, jsonb, jsonb), core._it_chk_attendance(bigint, jsonb, jsonb), core._it_chk_fees(bigint, jsonb, jsonb),
  core._it_chk_certificate(bigint, jsonb, jsonb), core._it_chk_timetable(bigint, jsonb, jsonb), core._it_chk_product(bigint, jsonb, jsonb),
  core._it_owner_staff(bigint, jsonb) from public, anon, authenticated;
grant execute on function core.it_issues_for(uuid), core.csm_issues(text, bigint) to service_role;
revoke all on function public.it_issues(uuid), public.it_check_kinds(), public.it_check(text, text, bigint, jsonb), public.it_send_to_owner(uuid, jsonb, text, text) from public, anon;
grant execute on function public.it_issues(uuid), public.it_check_kinds(), public.it_check(text, text, bigint, jsonb), public.it_send_to_owner(uuid, jsonb, text, text) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;

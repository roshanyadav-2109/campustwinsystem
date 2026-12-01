-- 0538a: comms fan-out, results_published branch. public.fan_out_one used `x` both as its record variable and as the
-- alias of jsonb_array_elements_text(...), so every results_published outbox row failed with "column reference x is
-- ambiguous" (42702). Taken from the LIVE definition; only the alias is renamed (x -> j). Self-test:
-- scripts/test-fan-out-results.sql (plus test-student-first, test-notification-events, test-report-cards).
begin;
set local lock_timeout = '20s';
CREATE OR REPLACE FUNCTION public.fan_out_one(o comms.notification_outbox)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_school text; v_n int := 0; r record; x record; v_vars jsonb; v_lines text; v_total numeric; v_last bigint; v_cnt int := 0;
  v_year bigint;
begin
  select coalesce(nullif(s.short_name, ''), s.name) into v_school from public.school s where s.id = o.school_id;

  if o.event_key in ('absence', 'attendance_corrected') then
    if o.event_key = 'absence' and not exists (select 1 from acad.attendance_record a where a.student_id = (o.payload ->> 'student_id')::bigint
           and a.on_date = (o.payload ->> 'date')::date and a.period is null and a.status = 'absent') then return 0; end if;
    if o.event_key = 'attendance_corrected' and exists (select 1 from acad.attendance_record a where a.student_id = (o.payload ->> 'student_id')::bigint
           and a.on_date = (o.payload ->> 'date')::date and a.period is null and a.status = 'absent') then return 0; end if;
    select st.id, st.full_name, c.name || '-' || sec.name cls,
           (select a.status::text from acad.attendance_record a where a.student_id = st.id and a.on_date = (o.payload ->> 'date')::date and a.period is null limit 1) now_status
      into x
      from public.student st
      left join public.student_enrollment e on e.student_id = st.id and e.status = 'active'
        and e.academic_year_id = (select y.id from public.academic_year y where y.school_id = o.school_id and y.is_current limit 1)
      left join public.section sec on sec.id = e.section_id left join public.class c on c.id = sec.class_id
      where st.id = (o.payload ->> 'student_id')::bigint;
    v_vars := jsonb_build_object('student', x.full_name, 'class', coalesce(x.cls, ''), 'school', v_school,
                                 'date', to_char((o.payload ->> 'date')::date, 'DD/MM/YYYY'), 'status', coalesce(x.now_status, 'present'));
    for r in select gs.guardian_id from public.guardian_student gs where gs.student_id = x.id and gs.school_id = o.school_id loop
      if o.event_key = 'absence' then
        if public.notify_safe(o.school_id, 'absence', 'absence:' || x.id || ':' || (o.payload ->> 'date'), r.guardian_id, null, x.id, v_vars,
             '{student} is absent today', '{school}: {student} (Class {class}) is absent today, {date}. If this is unexpected, please contact the school.',
             '/dashboard/attendance') is not null then v_n := v_n + 1; end if;
      else
        if public.notify_safe(o.school_id, 'attendance_corrected', 'corrected:' || x.id || ':' || (o.payload ->> 'date'), r.guardian_id, null, x.id, v_vars,
             'Correction: {student} is not absent', '{school}: correction for {date}. {student} (Class {class}) is marked {status}, not absent. Sorry for the earlier message.',
             '/dashboard/attendance') is not null then v_n := v_n + 1; end if;
      end if;
    end loop;

  elsif o.event_key = 'fee_receipt' then
    select p.id, p.amount, p.receipt_no, p.paid_on, st.id sid, st.full_name into x
      from fees.fee_payment p join public.student st on st.id = p.student_id where p.id = o.ref_id;
    if x.id is null then return 0; end if;
    v_vars := jsonb_build_object('student', x.full_name, 'school', v_school, 'amount', to_char(x.amount, 'FM99,99,99,990.00'),
                                 'receipt', coalesce(x.receipt_no, ''), 'date', to_char(x.paid_on, 'DD/MM/YYYY'));
    for r in select gs.guardian_id from public.guardian_student gs where gs.student_id = x.sid and gs.school_id = o.school_id loop
      if public.notify_safe(o.school_id, 'fee_receipt', 'fee_receipt:' || x.id, r.guardian_id, null, x.sid, v_vars,
           'Payment received: Rs {amount}', '{school}: we received Rs {amount} for {student} on {date}. Receipt {receipt}. Thank you.',
           '/dashboard/fees') is not null then v_n := v_n + 1; end if;
    end loop;

  elsif o.event_key = 'fee_due' then
    -- every unpaid bill of this parent's children that is due within 3 days or overdue
    select string_agg(st.full_name || ': Rs ' || to_char(i.amount - coalesce(i.paid_amount, 0), 'FM99,99,99,990.00')
                      || case when i.due_date < (o.payload ->> 'date')::date then ' (overdue since ' || to_char(i.due_date, 'DD/MM') || ')'
                              else ' (due ' || to_char(i.due_date, 'DD/MM') || ')' end, '; ' order by st.full_name, i.due_date),
           sum(i.amount - coalesce(i.paid_amount, 0))
      into v_lines, v_total
      from public.guardian_student gs join public.student st on st.id = gs.student_id
      join fees.fee_invoice i on i.student_id = gs.student_id and i.school_id = o.school_id
     where gs.guardian_id = o.ref_id and gs.school_id = o.school_id and i.status in ('due', 'part')
       and i.amount > coalesce(i.paid_amount, 0) and i.due_date <= (o.payload ->> 'date')::date + 3;
    if v_total is null or v_total <= 0 then return 0; end if;
    v_vars := jsonb_build_object('school', v_school, 'amount', to_char(v_total, 'FM99,99,99,990.00'), 'details', v_lines,
                                 'date', to_char((o.payload ->> 'date')::date, 'DD/MM/YYYY'));
    if public.notify_safe(o.school_id, 'fee_due', 'fee_due:' || o.ref_id || ':' || (o.payload ->> 'date'), o.ref_id, null, null, v_vars,
         'Fees due: Rs {amount}', '{school}: fees due Rs {amount}. {details}. Please pay at the school office or online.',
         '/dashboard/fees') is not null then v_n := 1; end if;

  elsif o.event_key = 'leave_decision' and o.payload ->> 'kind' = 'student' then
    select l.id, l.status::text st, l.from_date, l.to_date, l.decision_note, s.id sid, s.full_name into x
      from acad.leave_application l join public.student s on s.id = l.student_id where l.id = o.ref_id;
    if x.id is null or x.st not in ('approved', 'rejected') then return 0; end if;
    v_vars := jsonb_build_object('student', x.full_name, 'school', v_school,
      'decision', case when x.st = 'approved' then 'approved' else 'declined' end,
      'date', to_char(x.from_date, 'DD/MM/YYYY') || case when x.to_date <> x.from_date then ' to ' || to_char(x.to_date, 'DD/MM/YYYY') else '' end,
      'note', coalesce(x.decision_note, ''));
    for r in select gs.guardian_id from public.guardian_student gs where gs.student_id = x.sid and gs.school_id = o.school_id loop
      if public.notify_safe(o.school_id, 'leave_decision', 'leave:' || x.id || ':' || x.st, r.guardian_id, null, x.sid, v_vars,
           'Leave {decision} for {student}', '{school}: the leave for {student} ({date}) was {decision}. {note}', '/dashboard/leave') is not null then v_n := v_n + 1; end if;
    end loop;

  elsif o.event_key = 'leave_decision' and o.payload ->> 'kind' = 'staff' then
    select l.id, l.status st, l.from_date, l.to_date, l.decision_note, l.staff_id into x from public.staff_leave l where l.id = o.ref_id;
    if x.id is null or x.st not in ('approved', 'rejected') then return 0; end if;
    v_vars := jsonb_build_object('school', v_school, 'decision', case when x.st = 'approved' then 'approved' else 'declined' end,
      'date', to_char(x.from_date, 'DD/MM/YYYY') || case when x.to_date <> x.from_date then ' to ' || to_char(x.to_date, 'DD/MM/YYYY') else '' end,
      'note', coalesce(x.decision_note, ''));
    if public.notify_safe(o.school_id, 'leave_decision', 'staff_leave:' || x.id || ':' || x.st, null, x.staff_id, null, v_vars,
         'Your leave was {decision}', 'Your leave ({date}) was {decision}. {note}', '/dashboard/hr') is not null then v_n := 1; end if;

  elsif o.event_key = 'leave_request' and o.payload ->> 'kind' = 'student' then
    select l.id, l.status::text st, l.from_date, l.to_date, l.section_id, l.academic_year_id, s.full_name into x
      from acad.leave_application l join public.student s on s.id = l.student_id where l.id = o.ref_id;
    if x.id is null or x.st <> 'pending' then return 0; end if;
    v_vars := jsonb_build_object('student', x.full_name, 'school', v_school,
      'date', to_char(x.from_date, 'DD/MM/YYYY') || case when x.to_date <> x.from_date then ' to ' || to_char(x.to_date, 'DD/MM/YYYY') else '' end);
    for r in select distinct ta.staff_id from public.teacher_allotment ta where ta.section_id = x.section_id and ta.academic_year_id = x.academic_year_id and ta.is_class_teacher loop
      if public.notify_safe(o.school_id, 'leave_request', 'leave_request:' || x.id, null, r.staff_id, null, v_vars,
           'Leave request: {student}', '{student} has asked for leave ({date}). Open Leave to approve or decline.', '/dashboard/leave') is not null then v_n := v_n + 1; end if;
    end loop;

  elsif o.event_key = 'leave_request' and o.payload ->> 'kind' = 'staff' then
    select l.id, l.status st, l.from_date, l.to_date, s.full_name into x
      from public.staff_leave l join public.staff s on s.id = l.staff_id where l.id = o.ref_id;
    if x.id is null or x.st <> 'pending' then return 0; end if;
    v_vars := jsonb_build_object('name', x.full_name, 'school', v_school,
      'date', to_char(x.from_date, 'DD/MM/YYYY') || case when x.to_date <> x.from_date then ' to ' || to_char(x.to_date, 'DD/MM/YYYY') else '' end);
    for r in select s.id from public.staff s where s.school_id = o.school_id and s.role in ('principal', 'office') loop
      if public.notify_safe(o.school_id, 'leave_request', 'staff_leave_request:' || x.id, null, r.id, null, v_vars,
           'Staff leave request: {name}', '{name} has asked for leave ({date}). Open Staff to approve or decline.', '/dashboard/hr') is not null then v_n := v_n + 1; end if;
    end loop;

  elsif o.event_key = 'attendance_missing' then
    select y.id into v_year from public.academic_year y where y.school_id = o.school_id and y.is_current limit 1;
    select string_agg(c.name || '-' || sec.name, ', ' order by c.level, sec.name), count(*) into v_lines, v_cnt
      from public.section sec join public.class c on c.id = sec.class_id
     where sec.school_id = o.school_id
       and exists (select 1 from public.student_enrollment e where e.section_id = sec.id and e.academic_year_id = v_year and e.status = 'active')
       and not exists (select 1 from acad.attendance_record ar where ar.section_id = sec.id and ar.on_date = (o.payload ->> 'date')::date and ar.period is null);
    if coalesce(v_cnt, 0) = 0 then return 0; end if;
    v_vars := jsonb_build_object('school', v_school, 'count', v_cnt::text, 'sections', left(v_lines, 500), 'date', to_char((o.payload ->> 'date')::date, 'DD/MM/YYYY'));
    for r in select s.id from public.staff s where s.school_id = o.school_id and s.role in ('principal', 'office') loop
      if public.notify_safe(o.school_id, 'attendance_missing', 'attendance_missing:' || (o.payload ->> 'date'), null, r.id, null, v_vars,
           'Attendance not marked: {count} sections', 'By 10:30 on {date}, these sections had not marked attendance: {sections}. Parents of absent students are not told until it is marked.',
           '/dashboard/attendance') is not null then v_n := v_n + 1; end if;
    end loop;

  elsif o.event_key = 'announcement' then
    select a.id, a.title, a.body, a.scope::text sc, a.class_id, a.section_id, a.section_ids, a.published_at into x
      from comms.announcement a where a.id = o.ref_id;
    if x.id is null or x.published_at is null or x.published_at > now() + interval '1 minute' then return 0; end if;
    v_vars := jsonb_build_object('school', v_school, 'title', x.title, 'text', left(x.body, 600));
    -- staff (whole-school notices), once, on the first pass
    if x.sc = 'school' and o.cursor_id is null then
      for r in select s.id from public.staff s where s.school_id = o.school_id loop
        perform public.notify_safe(o.school_id, 'announcement', 'announcement:' || x.id, null, r.id, null, v_vars, '{title}', '{text}', '/dashboard/announcements');
      end loop;
    end if;
    -- parents, 500 per pass (at colleges and universities only when the institution keeps parents informed)
    if public.is_higher_ed(o.school_id) and not coalesce((select notify_guardians from public.school where id = o.school_id), true) then return v_n; end if;
    for r in
      select distinct gs.guardian_id
      from public.student_enrollment e
      join public.academic_year y on y.id = e.academic_year_id and y.is_current
      join public.section sec on sec.id = e.section_id
      join public.guardian_student gs on gs.student_id = e.student_id and gs.school_id = o.school_id
      where e.school_id = o.school_id and e.status = 'active' and gs.guardian_id > coalesce(o.cursor_id, 0)
        and (x.sc = 'school'
          or (x.sc = 'class' and sec.class_id = x.class_id)
          or (x.sc = 'section' and (e.section_id = x.section_id or e.section_id = any(coalesce(x.section_ids, '{}')))))
      order by gs.guardian_id limit 500
    loop
      if public.notify_safe(o.school_id, 'announcement', 'announcement:' || x.id, r.guardian_id, null, null, v_vars,
           '{title}', '{text}', '/dashboard/announcements') is not null then v_n := v_n + 1; end if;
      v_last := r.guardian_id; v_cnt := v_cnt + 1;
    end loop;
    if v_cnt = 500 then
      update comms.notification_outbox set cursor_id = v_last, sent = coalesce(sent, 0) + v_n where id = o.id;
      return -(v_n + 1);
    end if;

  elsif o.event_key = 'results_published' then
    for r in select j::bigint sid from jsonb_array_elements_text(o.payload -> 'students') j
             where j::bigint > coalesce(o.cursor_id, 0) order by 1 limit 200 loop
      v_n := v_n + coalesce(public.notify_family(o.school_id, 'result_published', 'result:' || o.ref_id || ':' || r.sid || case when (o.payload ->> 'revised')::boolean then ':r' || o.id else '' end, r.sid,
        jsonb_build_object('school', v_school), 'Semester results published', 'Semester results are published. See the grade card on the Results page.', '/dashboard/results'), 0);
      v_last := r.sid; v_cnt := v_cnt + 1;
    end loop;
    if v_cnt = 200 then
      update comms.notification_outbox set cursor_id = v_last, sent = coalesce(sent, 0) + v_n where id = o.id;
      return -(v_n + 1);
    end if;

  elsif o.event_key = 'announcement_students' then
    -- the students themselves (colleges and universities), 500 per pass
    select a.id, a.title, a.body, a.scope::text sc, a.class_id, a.section_id, a.section_ids, a.published_at into x
      from comms.announcement a where a.id = o.ref_id;
    if x.id is null or x.published_at is null or x.published_at > now() + interval '1 minute' then return 0; end if;
    v_vars := jsonb_build_object('school', v_school, 'title', x.title, 'text', left(x.body, 600));
    for r in
      select distinct e.student_id
      from public.student_enrollment e
      join public.academic_year y on y.id = e.academic_year_id and y.is_current
      join public.section sec on sec.id = e.section_id
      where e.school_id = o.school_id and e.status = 'active' and e.student_id > coalesce(o.cursor_id, 0)
        and (x.sc = 'school'
          or (x.sc = 'class' and sec.class_id = x.class_id)
          or (x.sc = 'section' and (e.section_id = x.section_id or e.section_id = any(coalesce(x.section_ids, '{}')))))
      order by e.student_id limit 500
    loop
      if public.notify_safe(o.school_id, 'announcement', 'announcement:' || x.id || ':s' || r.student_id, null, null, r.student_id, v_vars,
           '{title}', '{text}', '/dashboard/announcements') is not null then v_n := v_n + 1; end if;
      v_last := r.student_id; v_cnt := v_cnt + 1;
    end loop;
    if v_cnt = 500 then
      update comms.notification_outbox set cursor_id = v_last, sent = coalesce(sent, 0) + v_n where id = o.id;
      return -(v_n + 1);
    end if;
  end if;
  return v_n;
end $function$;
commit;

-- =============================================================================
-- 0960: Late exam form with fines (a regular exam that takes registrations; colleges and universities, and schools that
-- use exam registration).
--   * After the normal closing date an exam can have a "late" window (till a date, fine Rs X) and a "very late" window
--     (till a date, fine Rs Y, needs the approval of the principal or the Controller of Examinations); then it is closed.
--   * A student (or parent) sees which window applies and the fine; registering in the late window bills the exam fee and
--     the fine together through public.ct_raise_bill (CampusTwin fees or Eternity Finance, per school). The hall ticket
--     follows the same rule as before: released once that bill is paid.
--   * In the very late window the student sends a request with a reason; the principal or the Controller of Examinations
--     approves (registered, fee + fine billed) or declines with a reason; the family is told.
--   * The office/exam cell override stays: they can still register anyone after the last date, now with a reason; it is
--     marked "office" on the registration and written in the audit log. Registering everyone at once adds no fine.
--   * "Who runs our exams" (0942): these windows belong to exams set up here, so in 'university' mode they apply only to
--     the exams the college itself runs.
-- Nothing changes for existing exams: no late windows until the exam cell sets them.
-- =============================================================================
begin;

alter table exam.exam_session add column if not exists late_until date;
alter table exam.exam_session add column if not exists late_fine numeric(10,2);
alter table exam.exam_session add column if not exists super_late_until date;
alter table exam.exam_session add column if not exists super_late_fine numeric(10,2);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'exam_session_late_fine_check' and conrelid = 'exam.exam_session'::regclass) then
    alter table exam.exam_session add constraint exam_session_late_fine_check
      check ((late_fine is null or late_fine >= 0) and (super_late_fine is null or super_late_fine >= 0));
  end if;
end $$;

alter table exam.exam_registration add column if not exists tier text not null default 'normal';
alter table exam.exam_registration add column if not exists fine numeric(10,2) not null default 0;
alter table exam.exam_registration add column if not exists late_reason text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'exam_registration_tier_check' and conrelid = 'exam.exam_registration'::regclass) then
    alter table exam.exam_registration add constraint exam_registration_tier_check
      check (tier in ('normal', 'late', 'super_late', 'office') and fine >= 0 and (late_reason is null or char_length(late_reason) <= 500));
  end if;
end $$;

-- very late requests waiting for the principal or the Controller of Examinations
create table if not exists exam.late_exam_request (
  id            bigint generated always as identity primary key,
  school_id     bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  session_id    bigint not null references exam.exam_session(id) on delete cascade,
  student_id    bigint not null references public.student(id) on delete cascade,
  reason        text not null check (char_length(reason) between 2 and 500),
  fine          numeric(10,2) not null default 0 check (fine >= 0),
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  asked_by      uuid default auth.uid(),
  asked_at      timestamptz not null default now(),
  decided_by    bigint references public.staff(id) on delete set null,
  decided_at    timestamptz,
  decision_note text check (decision_note is null or char_length(decision_note) <= 300)
);
create unique index if not exists late_exam_request_pending on exam.late_exam_request (session_id, student_id) where status = 'pending';
create index if not exists idx_late_exam_request_session on exam.late_exam_request (session_id, student_id);
create index if not exists idx_late_exam_request_student on exam.late_exam_request (student_id);
create index if not exists idx_late_exam_request_school on exam.late_exam_request (school_id, status);
create index if not exists idx_late_exam_request_decided_by on exam.late_exam_request (decided_by);
alter table exam.late_exam_request enable row level security;
drop policy if exists tenant_isolation on exam.late_exam_request;
create policy tenant_isolation on exam.late_exam_request as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists late_exam_request_read on exam.late_exam_request;
create policy late_exam_request_read on exam.late_exam_request for select to authenticated
  using ((select app.is_exams()) or (select app.is_admin_scope()) or app.owns_student(student_id));
revoke all on exam.late_exam_request from anon, authenticated;
grant select on exam.late_exam_request to authenticated;
grant all on exam.late_exam_request to service_role;

insert into comms.notification_event_type (key, label, urgent, channels, sort)
values ('exam_late_decided', 'Very late exam registration decided', false, '{email}', 56)
on conflict (key) do nothing;

-- which window applies on a day: normal, late, super_late or closed; its fine and its last day
create or replace function app.exam_reg_window(p_session bigint, p_day date default null)
returns table (tier text, fine numeric, until_day date)
language sql stable security definer set search_path = '' as $$
  select case when s.registration_closes is null or d.d <= s.registration_closes then 'normal'
              when s.late_until is not null and d.d <= s.late_until then 'late'
              when s.super_late_until is not null and d.d <= s.super_late_until then 'super_late'
              else 'closed' end,
         case when s.registration_closes is null or d.d <= s.registration_closes then 0::numeric
              when s.late_until is not null and d.d <= s.late_until then coalesce(s.late_fine, 0)
              when s.super_late_until is not null and d.d <= s.super_late_until then coalesce(s.super_late_fine, 0)
              else coalesce(s.super_late_fine, s.late_fine, 0) end,
         case when s.registration_closes is null or d.d <= s.registration_closes then s.registration_closes
              when s.late_until is not null and d.d <= s.late_until then s.late_until
              when s.super_late_until is not null and d.d <= s.super_late_until then s.super_late_until
              else greatest(s.registration_closes, s.late_until, s.super_late_until) end
  from exam.exam_session s cross join (select coalesce(p_day, (now() at time zone 'Asia/Kolkata')::date) d) d
  where s.id = p_session;
$$;
revoke all on function app.exam_reg_window(bigint, date) from public, anon, authenticated;

-- register one student with a window and a fine; bill the exam fee and the fine together (internal)
create or replace function app.exam_register_one(p_session bigint, p_student bigint, p_tier text, p_fine numeric, p_reason text)
returns int
language plpgsql security definer set search_path = '' as $$
declare s exam.exam_session; v_id bigint; v_amt numeric; v_fine numeric := coalesce(p_fine, 0); v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select * into s from exam.exam_session where id = p_session;
  if s.id is null then raise exception 'Unknown exam'; end if;
  insert into exam.exam_registration (school_id, session_id, student_id, tier, fine, late_reason)
  values (s.school_id, p_session, p_student, p_tier, v_fine, left(p_reason, 500))
  on conflict (session_id, student_id) do update set cancelled_at = null, registered_by = auth.uid(), created_at = now(),
     tier = excluded.tier, fine = excluded.fine, late_reason = excluded.late_reason
    where exam.exam_registration.cancelled_at is not null
  returning id into v_id;
  if v_id is null then return 0; end if;
  v_amt := coalesce(s.exam_fee, 0) + v_fine;
  -- a paid bill from an earlier registration is used again
  if v_amt > 0 and coalesce(public.ct_bill_state((select er.invoice_id from exam.exam_registration er where er.id = v_id)), 'cancelled') = 'cancelled' then
    update exam.exam_registration set invoice_id = public.ct_raise_bill(p_student, 'exam', 'exam', v_amt,
             left(case when v_fine > 0 and coalesce(s.exam_fee, 0) > 0 then 'Exam fee + late fine: ' when v_fine > 0 then 'Late fine: ' else 'Exam fee: ' end
                  || s.name || ' #' || s.id || '-' || v_id, 80),
             case when p_tier = 'normal' then coalesce(s.registration_closes, v_today + 14) else v_today + 7 end,
             'ct.exam_reg:' || v_id, (select e.section_id from app.exam_eligible(p_session) e where e.student_id = p_student limit 1), s.academic_year_id, s.school_id)
     where id = v_id;
  end if;
  return 1;
end $$;
revoke all on function app.exam_register_one(bigint, bigint, text, numeric, text) from public, anon, authenticated;

drop function if exists public.register_for_exam(bigint, bigint);
create or replace function public.register_for_exam(p_session bigint, p_student bigint default null, p_reason text default null) returns int
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s exam.exam_session; n int; v_new bigint[]; v_exams boolean := app.is_exams();
  v_staff boolean; w record; v_tier text; v_fine numeric; v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into s from exam.exam_session where id = p_session and school_id = v_school;
  if s.id is null or s.kind <> 'regular' or not s.needs_registration then raise exception 'This exam does not take registrations'; end if;
  if p_student is null and not v_exams then raise exception 'Only the exam cell can register everyone'; end if;
  v_staff := v_exams or coalesce(app.is_office(), false);
  if p_student is not null and not (v_staff or app.owns_student(p_student)) then raise exception 'Not allowed'; end if;
  if p_student is not null and not exists (select 1 from app.exam_eligible(p_session) x where x.student_id = p_student) then
    raise exception 'This exam has no papers for this student''s class';
  end if;
  select * into w from app.exam_reg_window(p_session, null);

  if p_student is not null then
    if not v_staff then
      if w.tier = 'super_late' then
        raise exception 'Registration is now very late: send a request for approval (fine Rs %)', to_char(w.fine, 'FM99,99,990');
      elsif w.tier = 'closed' then
        raise exception 'Registration for this exam closed on %', to_char(w.until_day, 'DD/MM/YYYY');
      end if;
      v_tier := w.tier; v_fine := w.fine;
    elsif w.tier in ('normal', 'late') then
      v_tier := w.tier; v_fine := w.fine;
    else
      -- the office's override after the late window: with a reason, logged; the fine of the very late window applies
      if v_reason is null then raise exception 'Give the reason for registering after the last date'; end if;
      v_tier := 'office'; v_fine := w.fine;
    end if;
    n := app.exam_register_one(p_session, p_student, v_tier, v_fine, case when v_tier = 'office' then v_reason end);
    if n > 0 then
      update exam.late_exam_request set status = 'approved', decided_by = app.my_staff_id(), decided_at = now(), decision_note = 'Registered by the office'
       where session_id = p_session and student_id = p_student and status = 'pending';
      if v_tier = 'office' then
        perform app.grad_audit(v_school, 'added', 'Exam registration after the last date', p_student,
          s.name || ': registered after the last date (fine Rs ' || to_char(v_fine, 'FM99,99,990') || '). ' || v_reason, array['tier', 'fine']);
      end if;
    end if;
    return n;
  end if;

  -- everyone (exam cell): no fine; after the last date it is an office registration, logged
  with ins as (
    insert into exam.exam_registration (school_id, session_id, student_id, tier)
    select v_school, p_session, x.student_id, case when w.tier = 'normal' then 'normal' else 'office' end from app.exam_eligible(p_session) x
    on conflict (session_id, student_id) do update set cancelled_at = null, registered_by = auth.uid(), created_at = now(), tier = excluded.tier, fine = 0, late_reason = null
      where exam.exam_registration.cancelled_at is not null
    returning id)
  select coalesce(array_agg(id), '{}'), count(*) into v_new, n from ins;
  if n > 0 and w.tier <> 'normal' then
    update exam.exam_registration set late_reason = coalesce(v_reason, 'Every student registered by the exam cell after the last date') where id = any(v_new);
    perform app.grad_audit(v_school, 'added', 'Exam registration after the last date', s.id, s.name || ': ' || n || ' students registered after the last date', array['tier']);
  end if;
  if coalesce(s.exam_fee, 0) > 0 and n > 0 and fees.school_source(v_school) = 'fin' then   -- 0866: a cut-over school bills in Finance
    declare xr record;
    begin
      for xr in select er.id, er.student_id from exam.exam_registration er where er.id = any(v_new)
                 and coalesce(public.ct_bill_state(er.invoice_id), 'cancelled') = 'cancelled' order by er.id loop
        update exam.exam_registration set invoice_id = public.ct_raise_bill(xr.student_id, 'exam', 'exam', s.exam_fee,
                 left('Exam fee: ' || s.name || ' #' || s.id || '-' || xr.id, 80), coalesce(s.registration_closes, (now() at time zone 'Asia/Kolkata')::date + 14),
                 'ct.exam_reg:' || xr.id, (select e.section_id from app.exam_eligible(p_session) e where e.student_id = xr.student_id limit 1), s.academic_year_id, v_school)
         where id = xr.id;
      end loop;
    end;
  elsif coalesce(s.exam_fee, 0) > 0 and n > 0 then
    with inv as (
      insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date, status)
      select v_school, er.student_id, (select x.section_id from app.exam_eligible(p_session) x where x.student_id = er.student_id limit 1), s.academic_year_id,
             left('Exam fee: ' || s.name || ' #' || s.id || '-' || er.id, 80), s.exam_fee,
             coalesce(s.registration_closes, (now() at time zone 'Asia/Kolkata')::date + 14), 'due'
      from exam.exam_registration er where er.id = any(v_new)
        and (er.invoice_id is null or not exists (select 1 from fees.fee_invoice fi where fi.id = er.invoice_id and fi.status <> 'cancelled'))
      returning id, student_id)
    update exam.exam_registration er set invoice_id = inv.id from inv where er.session_id = p_session and er.student_id = inv.student_id and er.id = any(v_new);
  end if;
  return n;
end $$;
revoke all on function public.register_for_exam(bigint, bigint, text) from public, anon;
grant execute on function public.register_for_exam(bigint, bigint, text) to authenticated;

-- the exam cell sets the late windows (after the normal closing date)
create or replace function public.set_exam_late_windows(p_session bigint, p_late_until date, p_late_fine numeric, p_super_until date, p_super_fine numeric)
returns void
language plpgsql security definer set search_path = '' as $$
declare s exam.exam_session;
begin
  if not app.is_exams() then raise exception 'Only the exam department can change this'; end if;
  select * into s from exam.exam_session where id = p_session and school_id = public.current_school_id();
  if s.id is null or s.kind <> 'regular' then raise exception 'Choose a regular exam'; end if;
  if (p_late_until is not null or p_super_until is not null) and s.registration_closes is null then raise exception 'Set the closing date first'; end if;
  if p_late_until is not null and p_late_until <= s.registration_closes then raise exception 'The late window must end after the closing date'; end if;
  if p_super_until is not null and p_super_until <= coalesce(p_late_until, s.registration_closes) then raise exception 'The very late window must end after the late window'; end if;
  if coalesce(p_late_fine, 0) < 0 or coalesce(p_super_fine, 0) < 0 or coalesce(p_late_fine, 0) > 100000 or coalesce(p_super_fine, 0) > 100000 then
    raise exception 'A fine is an amount in rupees (up to 1,00,000)';
  end if;
  update exam.exam_session set late_until = p_late_until, late_fine = case when p_late_until is null then null else coalesce(p_late_fine, 0) end,
         super_late_until = p_super_until, super_late_fine = case when p_super_until is null then null else coalesce(p_super_fine, 0) end
   where id = s.id;
end $$;
revoke all on function public.set_exam_late_windows(bigint, date, numeric, date, numeric) from public, anon;
grant execute on function public.set_exam_late_windows(bigint, date, numeric, date, numeric) to authenticated;

-- a student's (or parent's) view: which window applies to each exam that takes registrations, and any request
create or replace function public.my_exam_windows(p_student bigint)
returns table (session_id bigint, tier text, fine numeric, until_day date, exam_fee numeric, registered boolean, reg_tier text, reg_fine numeric,
               request_status text, request_note text)
language sql stable security definer set search_path = '' as $$
  select s.id, w.tier, w.fine, w.until_day, s.exam_fee, er.id is not null, er.tier, er.fine, q.status, q.decision_note
  from exam.exam_session s
  cross join lateral app.exam_reg_window(s.id, null) w
  left join exam.exam_registration er on er.session_id = s.id and er.student_id = p_student and er.cancelled_at is null
  left join lateral (select x.status, x.decision_note from exam.late_exam_request x where x.session_id = s.id and x.student_id = p_student order by x.id desc limit 1) q on true
  where s.school_id = public.current_school_id() and s.kind = 'regular' and s.needs_registration
    and s.academic_year_id = (select y.id from public.academic_year y where y.school_id = s.school_id and y.is_current limit 1)
    and (app.owns_student(p_student) or public.staff_sees_student(p_student));
$$;
revoke all on function public.my_exam_windows(bigint) from public, anon;
grant execute on function public.my_exam_windows(bigint) to authenticated;

-- the student (or parent) asks to register in the very late window
create or replace function public.request_late_exam(p_session bigint, p_student bigint, p_reason text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare s exam.exam_session; w record; v_id bigint; v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not app.owns_student(p_student) then raise exception 'Not allowed'; end if;
  select * into s from exam.exam_session where id = p_session and school_id = public.current_school_id();
  if s.id is null or s.kind <> 'regular' or not s.needs_registration then raise exception 'This exam does not take registrations'; end if;
  if not exists (select 1 from app.exam_eligible(p_session) x where x.student_id = p_student) then raise exception 'This exam has no papers for this student''s class'; end if;
  if exists (select 1 from exam.exam_registration er where er.session_id = p_session and er.student_id = p_student and er.cancelled_at is null) then
    raise exception 'Already registered';
  end if;
  select * into w from app.exam_reg_window(p_session, null);
  if w.tier in ('normal', 'late') then raise exception 'Registration is open: register directly'; end if;
  if w.tier = 'closed' then raise exception 'Registration for this exam closed on %', to_char(w.until_day, 'DD/MM/YYYY'); end if;
  if char_length(v_reason) < 2 then raise exception 'Give the reason for registering late'; end if;
  if exists (select 1 from exam.late_exam_request x where x.session_id = p_session and x.student_id = p_student and x.status = 'pending') then
    raise exception 'A request is already waiting for approval';
  end if;
  insert into exam.late_exam_request (school_id, session_id, student_id, reason, fine)
  values (s.school_id, p_session, p_student, left(v_reason, 500), w.fine) returning id into v_id;
  return v_id;
end $$;
revoke all on function public.request_late_exam(bigint, bigint, text) from public, anon;
grant execute on function public.request_late_exam(bigint, bigint, text) to authenticated;

-- who decides very late requests: the Controller of Examinations (or the office/head where there is none) and the principal
create or replace function app.decides_late_exam() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.can_publish_results(), false) or coalesce(app.is_head(), false);
$$;
revoke all on function app.decides_late_exam() from public, anon, authenticated;

create or replace function public.decide_late_exam(p_id bigint, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r exam.late_exam_request; s exam.exam_session; v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not app.decides_late_exam() then raise exception 'Very late registrations are approved by the principal or the Controller of Examinations'; end if;
  select * into r from exam.late_exam_request where id = p_id and school_id = public.current_school_id() for update;
  if r.id is null then raise exception 'Unknown request'; end if;
  if r.status <> 'pending' then raise exception 'This request is already decided'; end if;
  select * into s from exam.exam_session where id = r.session_id;
  if coalesce(p_approve, false) then
    if not exists (select 1 from app.exam_eligible(r.session_id) x where x.student_id = r.student_id) then raise exception 'This exam has no papers for this student''s class'; end if;
    perform app.exam_register_one(r.session_id, r.student_id, 'super_late', r.fine, r.reason);
    update exam.late_exam_request set status = 'approved', decided_by = app.my_staff_id(), decided_at = now(), decision_note = left(v_note, 300) where id = r.id;
  else
    if v_note is null or char_length(v_note) < 2 then raise exception 'Give the reason (the family sees it)'; end if;
    update exam.late_exam_request set status = 'rejected', decided_by = app.my_staff_id(), decided_at = now(), decision_note = left(v_note, 300) where id = r.id;
  end if;
  perform public.notify_family(r.school_id, 'exam_late_decided', 'late-exam:' || r.id, r.student_id, jsonb_build_object('request', r.id),
    'Late exam registration', s.name || ': ' || case when coalesce(p_approve, false) then 'approved. Pay the exam fee and the fine (Rs ' || to_char(r.fine, 'FM99,99,990') || ') under Fees for the hall ticket.'
                                                     else 'not approved. ' || v_note end,
    '/dashboard/exam-timetable');
end $$;
revoke all on function public.decide_late_exam(bigint, boolean, text) from public, anon;
grant execute on function public.decide_late_exam(bigint, boolean, text) to authenticated;

-- the queue: waiting first, then the last 30 days' decisions (exam cell, principal)
create or replace function public.late_exam_requests()
returns table (id bigint, session_id bigint, session_name text, student_id bigint, student_name text, admission_no text, class_label text,
               reason text, fine numeric, status text, asked_at timestamptz, decided_at timestamptz, decision_note text, can_decide boolean)
language sql stable security definer set search_path = '' as $$
  select q.id, q.session_id, s.name, q.student_id, st.full_name, st.admission_no,
    (select c.name || '-' || sec.name from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
      where e.student_id = q.student_id and e.academic_year_id = s.academic_year_id order by (e.status = 'active') desc limit 1),
    q.reason, q.fine, q.status, q.asked_at, q.decided_at, q.decision_note, app.decides_late_exam()
  from exam.late_exam_request q join exam.exam_session s on s.id = q.session_id join public.student st on st.id = q.student_id
  where q.school_id = public.current_school_id() and (app.is_exams() or app.decides_late_exam())
    and (q.status = 'pending' or q.decided_at > now() - interval '30 days')
  order by (q.status = 'pending') desc, q.asked_at desc
  limit 300;
$$;
revoke all on function public.late_exam_requests() from public, anon;
grant execute on function public.late_exam_requests() to authenticated;

-- the student's exam period: an exam stays open through its late and very late windows (the rest as before)
create or replace function public.my_exam_offers(p_student bigint)
 returns table(session_id bigint, session_name text, kind text, closes date, fee numeric, needs_registration boolean, registered boolean, course_id bigint, course_code text, course_name text, exam_date date, starts_at time without time zone, ends_at time without time zone, mine text)
 language sql stable security definer set search_path = '' as $$
  with me as (select p_student sid where app.owns_student(p_student) or public.staff_sees_student(p_student)),
  open_s as (
    select s.* from exam.exam_session s, me
    where s.school_id = public.current_school_id() and s.academic_year_id = (select y.id from public.academic_year y where y.school_id = s.school_id and y.is_current limit 1)
      and ((s.kind in ('supplementary', 'improvement') and s.self_registration) or (s.kind = 'regular' and s.needs_registration))
      and (s.registration_closes is null
           or greatest(s.registration_closes, case when s.kind = 'regular' then s.late_until end, case when s.kind = 'regular' then s.super_late_until end) >= (now() at time zone 'Asia/Kolkata')::date
           or exists (select 1 from exam.supp_registration x where x.session_id = s.id and x.student_id = p_student and x.status = 'registered')
           or exists (select 1 from exam.exam_registration x where x.session_id = s.id and x.student_id = p_student and x.cancelled_at is null)
           or exists (select 1 from exam.late_exam_request x where x.session_id = s.id and x.student_id = p_student and x.status = 'pending'))),
  latest as (
    select distinct on (cr.course_id) cr.course_id, cr.semester_id, cr.passed
    from exam.course_result cr, me where cr.student_id = p_student and (cr.counts or cr.grade = 'W') order by cr.course_id, cr.attempt desc, cr.published_at desc),
  cur as (select m.id from public.semester m where m.school_id = public.current_school_id() and m.is_current limit 1),
  cls as (select sec.class_id from public.student_enrollment e join public.section sec on sec.id = e.section_id
          where e.student_id = p_student and e.status = 'active' and e.academic_year_id = (select y.id from public.academic_year y where y.school_id = public.current_school_id() and y.is_current limit 1))
  -- course papers of supplementary and improvement exams
  select s.id, s.name, s.kind, s.registration_closes, s.fee_per_course, false, false, c.id, c.code, c.name, p.exam_date, p.starts_at, p.ends_at,
    case when exists (select 1 from exam.supp_registration x where x.session_id = s.id and x.student_id = p_student and x.course_id = c.id) then 'applied'
         when s.kind = 'supplementary' and app.repeat_open(p_student, c.id) then 'repeat'
         when s.kind = 'supplementary' and exists (select 1 from latest l where l.course_id = c.id and not l.passed and (s.for_semester_id is null or l.semester_id = s.for_semester_id)) then 'backlog'
         when s.kind = 'improvement' and exists (select 1 from latest l where l.course_id = c.id and l.passed and l.semester_id = s.for_semester_id) then 'improve' end
  from open_s s join exam.exam_paper p on p.session_id = s.id and p.class_id is null join public.subject sb on sb.id = p.subject_id join acad.course c on c.id = sb.course_id
  where s.kind in ('supplementary', 'improvement')
  union all
  -- the student's own papers of a regular exam that takes registrations
  select s.id, s.name, s.kind, s.registration_closes, s.exam_fee, true,
    exists (select 1 from exam.exam_registration x where x.session_id = s.id and x.student_id = p_student and x.cancelled_at is null),
    sb.course_id, coalesce(c.code, sb.code), coalesce(c.name, sb.name), p.exam_date, p.starts_at, p.ends_at, 'regular'
  from open_s s join exam.exam_paper p on p.session_id = s.id and p.class_id in (select class_id from cls)
  join public.subject sb on sb.id = p.subject_id left join acad.course c on c.id = sb.course_id
  where s.kind = 'regular'
    and (not public.is_higher_ed(s.school_id) or sb.course_id is null or not exists (select 1 from cur)
         or exists (select 1 from acad.course_registration r join acad.programme_course pc on pc.id = r.programme_course_id
                    where r.student_id = p_student and r.semester_id = (select id from cur) and pc.course_id = sb.course_id and not r.is_repeat and r.status in ('registered', 'approved')))
  union all
  -- papers of courses being taken again: the course's class paper
  select s.id, s.name, s.kind, s.registration_closes, s.exam_fee, true,
    exists (select 1 from exam.exam_registration x where x.session_id = s.id and x.student_id = p_student and x.cancelled_at is null),
    c.id, c.code, c.name, p.exam_date, p.starts_at, p.ends_at, 'repeat'
  from open_s s join exam.exam_paper p on p.session_id = s.id and p.class_id is not null
  join public.subject sb on sb.id = p.subject_id join acad.course c on c.id = sb.course_id
  join public.class pcl on pcl.id = p.class_id
  join acad.course_registration r on r.student_id = p_student and r.semester_id = (select id from cur) and r.is_repeat and r.status in ('registered', 'approved')
  join acad.programme_course pc on pc.id = r.programme_course_id and pc.course_id = c.id and pcl.programme_id = pc.programme_id and pcl.year_no = (pc.semester_no + 1) / 2
  where s.kind = 'regular'
  order by 1, 12, 13;
$$;
revoke all on function public.my_exam_offers(bigint) from public, anon;
grant execute on function public.my_exam_offers(bigint) to authenticated;

commit;
notify pgrst, 'reload schema';

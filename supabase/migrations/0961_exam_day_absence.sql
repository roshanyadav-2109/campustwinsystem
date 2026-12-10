-- =============================================================================
-- 0961: Absent on an exam day for a medical reason (or on institution-approved duty: sports, NCC, an event).
--   * A student marked absent in a paper (or a parent, in schools) sends the proof within N days: a medical certificate,
--     or the letter for the duty. The file goes to the same private store as the attendance leave proofs
--     (<tenant>/students/<id>/exam-absence/<uuid>.pdf|jpg|png), no new storage.
--   * The exam cell decides: approve with an outcome the institution allows, a special exam (date, time, place) or the
--     next supplementary free (no fee, counted as the first attempt: no supplementary mark, no grade cap, the absent
--     result is not counted as an attempt and does not cost the medal list's "first attempt"), or decline with a reason.
--     The family is told; the request keeps the reason and the decision.
--   * Settings per institution (Controller of Examinations or the head): on/off (off by default), days to send the
--     proof, which outcomes are allowed, at most N requests a semester (term), duty absences allowed or not.
--   * Schools: the special exam only (there are no supplementary course results). "Who runs our exams" (0942): absences
--     come from the exams held here; the free supplementary is refused where the university runs the programme's exams.
-- =============================================================================
begin;

create table if not exists exam.absence_rule (
  school_id       bigint primary key references public.school(id) on delete cascade,
  enabled         boolean not null default false,
  proof_days      smallint not null default 7 check (proof_days between 1 and 60),
  allow_reexam    boolean not null default true,
  allow_free_supp boolean not null default true,
  allow_duty      boolean not null default true,
  max_per_term    smallint check (max_per_term is null or max_per_term between 1 and 20),
  updated_at      timestamptz not null default now(),
  updated_by      uuid
);
alter table exam.absence_rule enable row level security;
drop policy if exists tenant_isolation on exam.absence_rule;
create policy tenant_isolation on exam.absence_rule as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists absence_rule_read on exam.absence_rule;
create policy absence_rule_read on exam.absence_rule for select to authenticated using (true);
revoke all on exam.absence_rule from anon, authenticated;
grant select on exam.absence_rule to authenticated;
grant all on exam.absence_rule to service_role;

create table if not exists exam.absence_request (
  id             bigint generated always as identity primary key,
  school_id      bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  session_id     bigint not null references exam.exam_session(id) on delete cascade,
  exam_date      date not null,
  starts_at      time not null,
  student_id     bigint not null references public.student(id) on delete cascade,
  kind           text not null check (kind in ('medical', 'duty')),
  reason         text not null check (char_length(reason) between 2 and 500),
  file_key       text not null check (char_length(file_key) <= 300),
  papers         text,
  courses        bigint[] not null default '{}',
  status         text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  outcome        text check (outcome in ('re_exam', 'free_supp')),
  re_exam_on     date,
  re_exam_at     time,
  re_exam_place  text check (re_exam_place is null or char_length(re_exam_place) <= 120),
  decision_note  text check (decision_note is null or char_length(decision_note) <= 300),
  asked_by       uuid default auth.uid(),
  asked_at       timestamptz not null default now(),
  decided_by     bigint references public.staff(id) on delete set null,
  decided_at     timestamptz,
  check ((status = 'approved') = (outcome is not null)),
  check (outcome is distinct from 're_exam' or re_exam_on is not null)
);
create unique index if not exists absence_request_open on exam.absence_request (session_id, exam_date, starts_at, student_id) where status <> 'rejected';
create index if not exists idx_absence_request_session on exam.absence_request (session_id, exam_date, starts_at, student_id);
create index if not exists idx_absence_request_student on exam.absence_request (student_id);
create index if not exists idx_absence_request_school on exam.absence_request (school_id, status);
create index if not exists idx_absence_request_decided_by on exam.absence_request (decided_by);
alter table exam.absence_request enable row level security;
drop policy if exists tenant_isolation on exam.absence_request;
create policy tenant_isolation on exam.absence_request as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists absence_request_read on exam.absence_request;
create policy absence_request_read on exam.absence_request for select to authenticated
  using ((select app.is_exams()) or (select app.is_admin_scope()) or app.owns_student(student_id));
revoke all on exam.absence_request from anon, authenticated;
grant select on exam.absence_request to authenticated;
grant all on exam.absence_request to service_role;

-- the free supplementary taken for an approved absence; results excused (the absent one) or earned on that free attempt
alter table exam.supp_registration add column if not exists medical_id bigint references exam.absence_request(id) on delete set null;
create index if not exists idx_supp_registration_medical on exam.supp_registration (medical_id);
alter table exam.course_result add column if not exists medical boolean not null default false;

insert into comms.notification_event_type (key, label, urgent, channels, sort)
values ('exam_absence_decided', 'Exam-day absence request decided', false, '{email}', 57)
on conflict (key) do nothing;

-- ---- helpers (internal) -----------------------------------------------------------------------
-- the papers a student had in one exam slot: their courses and names, and the exam's semester (colleges)
create or replace function app.absence_slot(p_session bigint, p_date date, p_start time, p_student bigint)
returns table (courses bigint[], papers text)
language sql stable security definer set search_path = '' as $$
  with s as (select * from exam.exam_session where id = p_session),
  sem as (select m.id from public.semester m, s where m.school_id = s.school_id and m.academic_year_id = s.academic_year_id
            and m.kind = case s.term when 1 then 'odd' when 2 then 'even' else m.kind end order by m.is_current desc, m.starts_on desc limit 1),
  cls as (select sec.class_id from public.student_enrollment e join public.section sec on sec.id = e.section_id, s
           where e.student_id = p_student and e.academic_year_id = s.academic_year_id order by (e.status = 'active') desc limit 1),
  pp as (
    select sb.name, sb.course_id from exam.exam_paper p join public.subject sb on sb.id = p.subject_id
    where p.session_id = p_session and p.exam_date = p_date and p.starts_at = p_start
      and ((p.class_id is not null and p.class_id in (select class_id from cls)
            and (sb.course_id is null
                 or not exists (select 1 from acad.course_registration r where r.student_id = p_student and r.semester_id = (select id from sem))
                 or exists (select 1 from acad.course_registration r join acad.programme_course pc on pc.id = r.programme_course_id
                            where r.student_id = p_student and r.semester_id = (select id from sem) and pc.course_id = sb.course_id and r.status <> 'dropped')))
        or (p.class_id is null and exists (select 1 from exam.supp_registration x where x.session_id = p_session and x.student_id = p_student and x.course_id = sb.course_id))))
  select coalesce(array_agg(distinct pp.course_id) filter (where pp.course_id is not null), '{}'), string_agg(distinct pp.name, ', ') from pp;
$$;
revoke all on function app.absence_slot(bigint, date, time, bigint) from public, anon, authenticated;

-- the institution's rule (defaults when it has none: off)
create or replace function app.absence_rule_of(p_school bigint) returns exam.absence_rule
language sql stable security definer set search_path = '' as $$
  select coalesce((select r from exam.absence_rule r where r.school_id = p_school), row(p_school, false, 7, true, true, true, null, now(), null)::exam.absence_rule);
$$;
revoke all on function app.absence_rule_of(bigint) from public, anon, authenticated;

-- the free supplementary is ours to give only where we run the programme's exams
create or replace function app.free_supp_allowed(p_request bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select public.is_higher_ed(q.school_id) and cardinality(q.courses) > 0 and (app.absence_rule_of(q.school_id)).allow_free_supp
       and not app.university_runs_exams(q.school_id, (
             select c.programme_id from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
             where e.student_id = q.student_id and e.academic_year_id = s.academic_year_id order by (e.status = 'active') desc limit 1))
    from exam.absence_request q join exam.exam_session s on s.id = q.session_id where q.id = p_request), false);
$$;
revoke all on function app.free_supp_allowed(bigint) from public, anon, authenticated;

-- ---- settings -----------------------------------------------------------------------------------
create or replace function public.exam_absence_settings() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('enabled', r.enabled, 'proof_days', r.proof_days, 'allow_reexam', r.allow_reexam,
    'allow_free_supp', r.allow_free_supp and public.is_higher_ed(s.id), 'allow_duty', r.allow_duty, 'max_per_term', r.max_per_term,
    'higher_ed', public.is_higher_ed(s.id), 'exam_mode', s.exam_mode,
    'can_edit', coalesce(app.can_publish_results(), false) or coalesce(app.is_head(), false))
  from public.school s cross join lateral app.absence_rule_of(s.id) r where s.id = public.current_school_id();
$$;
revoke all on function public.exam_absence_settings() from public, anon;
grant execute on function public.exam_absence_settings() to authenticated;

create or replace function public.set_exam_absence_settings(p_enabled boolean, p_proof_days int, p_reexam boolean, p_free_supp boolean, p_duty boolean, p_max int)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_he boolean;
begin
  if not (coalesce(app.can_publish_results(), false) or coalesce(app.is_head(), false)) then
    raise exception 'Only the Controller of Examinations or the head change this';
  end if;
  v_he := public.is_higher_ed(v_school);
  if p_proof_days is null or p_proof_days < 1 or p_proof_days > 60 then raise exception 'Days to send the proof: 1 to 60'; end if;
  if p_max is not null and (p_max < 1 or p_max > 20) then raise exception 'Requests a semester: 1 to 20, or leave it empty for no limit'; end if;
  if coalesce(p_enabled, false) and not (coalesce(p_reexam, false) or (v_he and coalesce(p_free_supp, false))) then raise exception 'Allow at least one outcome'; end if;
  insert into exam.absence_rule (school_id, enabled, proof_days, allow_reexam, allow_free_supp, allow_duty, max_per_term, updated_at, updated_by)
  values (v_school, coalesce(p_enabled, false), p_proof_days, coalesce(p_reexam, false), v_he and coalesce(p_free_supp, false), coalesce(p_duty, false), p_max, now(), auth.uid())
  on conflict (school_id) do update set enabled = excluded.enabled, proof_days = excluded.proof_days, allow_reexam = excluded.allow_reexam,
    allow_free_supp = excluded.allow_free_supp, allow_duty = excluded.allow_duty, max_per_term = excluded.max_per_term, updated_at = now(), updated_by = auth.uid();
  perform app.grad_audit(v_school, 'changed', 'Exam-day absence rules', v_school,
    'Exam-day absences: ' || case when coalesce(p_enabled, false) then 'on, proof within ' || p_proof_days || ' days' else 'off' end, array['absence_rule']);
end $$;
revoke all on function public.set_exam_absence_settings(boolean, int, boolean, boolean, boolean, int) from public, anon;
grant execute on function public.set_exam_absence_settings(boolean, int, boolean, boolean, boolean, int) to authenticated;

-- ---- the student's (or parent's) side -----------------------------------------------------------
-- who may send it: the student (colleges and universities), the student or a parent (schools)
create or replace function app.may_ask_absence(p_student bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.owns_student(p_student) and (not public.is_higher_ed(public.current_school_id()) or app.me_student() = p_student);
$$;
revoke all on function app.may_ask_absence(bigint) from public, anon, authenticated;

create or replace function public.my_exam_absences(p_student bigint)
returns table (session_id bigint, session_name text, exam_date date, starts_at time, papers text, last_day date, can_ask boolean,
               request_id bigint, kind text, status text, outcome text, re_exam_on date, re_exam_at time, re_exam_place text, decision_note text)
language sql stable security definer set search_path = '' as $$
  select x.session_id, s.name, x.exam_date, x.starts_at, coalesce(q.papers, sl.papers), x.exam_date + r.proof_days,
    q.id is null and r.enabled and (now() at time zone 'Asia/Kolkata')::date <= x.exam_date + r.proof_days and app.may_ask_absence(p_student),
    q.id, q.kind, q.status, q.outcome, q.re_exam_on, q.re_exam_at, q.re_exam_place, q.decision_note
  from exam.exam_seat x join exam.exam_session s on s.id = x.session_id
  cross join lateral app.absence_rule_of(x.school_id) r
  left join lateral (select y.* from exam.absence_request y where y.session_id = x.session_id and y.exam_date = x.exam_date and y.starts_at = x.starts_at
                     and y.student_id = x.student_id order by (y.status <> 'rejected') desc, y.id desc limit 1) q on true
  cross join lateral app.absence_slot(x.session_id, x.exam_date, x.starts_at, x.student_id) sl
  where x.student_id = p_student and x.present = false and x.school_id = public.current_school_id()
    and (app.owns_student(p_student) or public.staff_sees_student(p_student))
    and x.exam_date <= (now() at time zone 'Asia/Kolkata')::date and x.exam_date >= (now() at time zone 'Asia/Kolkata')::date - 180
    and (q.id is not null or (r.enabled and (now() at time zone 'Asia/Kolkata')::date <= x.exam_date + r.proof_days))
  order by x.exam_date desc, x.starts_at;
$$;
revoke all on function public.my_exam_absences(bigint) from public, anon;
grant execute on function public.my_exam_absences(bigint) to authenticated;

-- for the upload: the institution, when this person may send a proof for this student
create or replace function public.exam_absence_upload_ok(p_student bigint) returns bigint
language sql stable security definer set search_path = '' as $$
  select public.current_school_id() where app.may_ask_absence(p_student) and (app.absence_rule_of(public.current_school_id())).enabled;
$$;
revoke all on function public.exam_absence_upload_ok(bigint) from public, anon;
grant execute on function public.exam_absence_upload_ok(bigint) to authenticated;

create or replace function public.ask_exam_absence(p_student bigint, p_session bigint, p_date date, p_start time, p_kind text, p_reason text, p_file_key text)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); r exam.absence_rule; s exam.exam_session; v_dir text; v_id bigint; v_used int;
  v_reason text := btrim(coalesce(p_reason, '')); sl record;
begin
  if not app.may_ask_absence(p_student) then
    raise exception '%', case when app.owns_student(p_student) then 'The student sends this request' else 'Not allowed' end;
  end if;
  r := app.absence_rule_of(v_school);
  if not r.enabled then raise exception 'Exam-day absence requests are not taken here; ask the exam cell'; end if;
  if p_kind not in ('medical', 'duty') then raise exception 'Choose medical or duty'; end if;
  if p_kind = 'duty' and not r.allow_duty then raise exception 'Absence for duty (sports, NCC, events) is not taken here; ask the exam cell'; end if;
  select * into s from exam.exam_session where id = p_session and school_id = v_school;
  if s.id is null or not exists (select 1 from exam.exam_seat x where x.session_id = p_session and x.exam_date = p_date and x.starts_at = p_start
                                    and x.student_id = p_student and x.present = false) then
    raise exception 'You were not marked absent in this paper';
  end if;
  if (now() at time zone 'Asia/Kolkata')::date > p_date + r.proof_days then
    raise exception 'The proof had to be sent within % days of the exam', r.proof_days;
  end if;
  if char_length(v_reason) < 2 then raise exception 'Give the reason'; end if;
  v_dir := public.tenant_prefix(v_school) || '/students/' || p_student || '/exam-absence/';
  if p_file_key is null or left(p_file_key, length(v_dir)) <> v_dir or substr(p_file_key, length(v_dir) + 1) !~ '^[0-9a-f-]{36}\.(pdf|jpg|png)$' then
    raise exception 'Upload the proof first';
  end if;
  if exists (select 1 from exam.absence_request q where q.session_id = p_session and q.exam_date = p_date and q.starts_at = p_start
               and q.student_id = p_student and q.status <> 'rejected') then
    raise exception 'A request for this paper is already sent';
  end if;
  if r.max_per_term is not null then
    select count(*) into v_used from exam.absence_request q join exam.exam_session qs on qs.id = q.session_id
     where q.student_id = p_student and q.status <> 'rejected' and qs.academic_year_id = s.academic_year_id and qs.term = s.term;
    if v_used >= r.max_per_term then raise exception 'At most % requests a semester', r.max_per_term; end if;
  end if;
  select * into sl from app.absence_slot(p_session, p_date, p_start, p_student);
  insert into exam.absence_request (school_id, session_id, exam_date, starts_at, student_id, kind, reason, file_key, papers, courses)
  values (v_school, p_session, p_date, p_start, p_student, p_kind, left(v_reason, 500), p_file_key, left(sl.papers, 300), sl.courses)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.ask_exam_absence(bigint, bigint, date, time, text, text, text) from public, anon;
grant execute on function public.ask_exam_absence(bigint, bigint, date, time, text, text, text) to authenticated;

create or replace function public.exam_absence_file_key(p_id bigint) returns text
language sql stable security definer set search_path = '' as $$
  select q.file_key from exam.absence_request q
  where q.id = p_id and q.school_id = public.current_school_id()
    and q.file_key like public.tenant_prefix(q.school_id) || '/students/' || q.student_id || '/exam-absence/%'
    and (app.owns_student(q.student_id) or app.is_exams());
$$;
revoke all on function public.exam_absence_file_key(bigint) from public, anon;
grant execute on function public.exam_absence_file_key(bigint) to authenticated;

-- ---- the exam cell's side -----------------------------------------------------------------------
create or replace function public.exam_absence_queue()
returns table (id bigint, session_name text, exam_date date, starts_at time, papers text, student_id bigint, student_name text, admission_no text,
               class_label text, kind text, reason text, asked_at timestamptz, status text, outcome text, re_exam_on date, re_exam_at time,
               re_exam_place text, decision_note text, free_supp_ok boolean, reexam_ok boolean)
language sql stable security definer set search_path = '' as $$
  select q.id, s.name, q.exam_date, q.starts_at, q.papers, q.student_id, st.full_name, st.admission_no,
    (select c.name || '-' || sec.name from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
      where e.student_id = q.student_id and e.academic_year_id = s.academic_year_id order by (e.status = 'active') desc limit 1),
    q.kind, q.reason, q.asked_at, q.status, q.outcome, q.re_exam_on, q.re_exam_at, q.re_exam_place, q.decision_note,
    q.status = 'pending' and app.free_supp_allowed(q.id), q.status = 'pending' and (app.absence_rule_of(q.school_id)).allow_reexam
  from exam.absence_request q join exam.exam_session s on s.id = q.session_id join public.student st on st.id = q.student_id
  where q.school_id = public.current_school_id() and app.is_exams()
    and (q.status = 'pending' or q.decided_at > now() - interval '60 days')
  order by (q.status = 'pending') desc, q.asked_at
  limit 300;
$$;
revoke all on function public.exam_absence_queue() from public, anon;
grant execute on function public.exam_absence_queue() to authenticated;

create or replace function public.decide_exam_absence(p_id bigint, p_decision text, p_note text default null,
  p_on date default null, p_at time default null, p_place text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare q exam.absence_request; s exam.exam_session; v_note text := nullif(btrim(coalesce(p_note, '')), ''); v_rule exam.absence_rule; v_body text;
begin
  if not app.is_exams() then raise exception 'Only the exam cell decides these'; end if;
  select * into q from exam.absence_request where id = p_id and school_id = public.current_school_id() for update;
  if q.id is null then raise exception 'Unknown request'; end if;
  if q.status <> 'pending' then raise exception 'This request is already decided'; end if;
  select * into s from exam.exam_session where id = q.session_id;
  v_rule := app.absence_rule_of(q.school_id);
  if p_decision = 'reject' then
    if v_note is null or char_length(v_note) < 2 then raise exception 'Give the reason (the family sees it)'; end if;
    update exam.absence_request set status = 'rejected', decision_note = left(v_note, 300), decided_by = app.my_staff_id(), decided_at = now() where id = q.id;
    v_body := 'not accepted. ' || v_note;
  elsif p_decision = 're_exam' then
    if not v_rule.allow_reexam then raise exception 'A special exam is not one of the outcomes allowed here'; end if;
    if p_on is null then raise exception 'Give the date of the special exam'; end if;
    if p_on < (now() at time zone 'Asia/Kolkata')::date then raise exception 'The special exam cannot be in the past'; end if;
    update exam.absence_request set status = 'approved', outcome = 're_exam', re_exam_on = p_on, re_exam_at = p_at,
           re_exam_place = left(nullif(btrim(coalesce(p_place, '')), ''), 120), decision_note = left(v_note, 300), decided_by = app.my_staff_id(), decided_at = now()
     where id = q.id;
    v_body := 'accepted. Special exam on ' || to_char(p_on, 'DD/MM/YYYY') || coalesce(' at ' || to_char(p_at, 'HH24:MI'), '')
              || coalesce(', ' || nullif(btrim(coalesce(p_place, '')), ''), '') || '.';
  elsif p_decision = 'free_supp' then
    if not app.free_supp_allowed(q.id) then
      raise exception '%', case when not public.is_higher_ed(q.school_id) or cardinality(q.courses) = 0 then 'A free supplementary needs a course paper'
                                when not v_rule.allow_free_supp then 'A free supplementary is not one of the outcomes allowed here'
                                else 'The university runs this programme''s exams: its supplementary is not ours to give' end;
    end if;
    update exam.absence_request set status = 'approved', outcome = 'free_supp', decision_note = left(v_note, 300), decided_by = app.my_staff_id(), decided_at = now()
     where id = q.id;
    -- an absent result already published is excused (not an attempt)
    update exam.course_result cr set medical = true
     where cr.student_id = q.student_id and cr.course_id = any(q.courses) and not cr.passed and not cr.medical
       and cr.published_at >= q.exam_date::timestamp at time zone 'Asia/Kolkata';
    v_body := 'accepted. Your next supplementary exam in this paper is free and counts as your first attempt.';
  else
    raise exception 'Choose a special exam, a free supplementary, or decline';
  end if;
  perform app.grad_audit(q.school_id, 'changed', 'Exam-day absence', q.id,
    coalesce(s.name, 'Exam') || ' ' || to_char(q.exam_date, 'DD/MM/YYYY') || ': ' || case p_decision when 'reject' then 'declined' when 're_exam' then 'special exam' else 'free supplementary' end,
    array['status', 'outcome']);
  perform public.notify_family(q.school_id, 'exam_absence_decided', 'exam-absence:' || q.id, q.student_id, jsonb_build_object('request', q.id),
    'Absence in an exam', coalesce(q.papers, 'Paper') || ' (' || to_char(q.exam_date, 'DD/MM/YYYY') || '): ' || v_body, '/dashboard/exam-timetable');
end $$;
revoke all on function public.decide_exam_absence(bigint, text, text, date, time, text) from public, anon;
grant execute on function public.decide_exam_absence(bigint, text, text, date, time, text) to authenticated;

-- ---- the free supplementary ---------------------------------------------------------------------
-- a supplementary registration in a course of an approved absence takes it (once per course)
create or replace function exam.supp_medical_link() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.medical_id is null and (select es.kind from exam.exam_session es where es.id = new.session_id) = 'supplementary' then
    select q.id into new.medical_id from exam.absence_request q
     where q.student_id = new.student_id and q.status = 'approved' and q.outcome = 'free_supp' and new.course_id = any(q.courses)
       and not exists (select 1 from exam.supp_registration x where x.medical_id = q.id and x.course_id = new.course_id)
     order by q.id limit 1;
  end if;
  return new;
end $$;
revoke all on function exam.supp_medical_link() from public, anon, authenticated;
drop trigger if exists trg_supp_medical_link on exam.supp_registration;
create trigger trg_supp_medical_link before insert on exam.supp_registration for each row execute function exam.supp_medical_link();

-- results: the free supplementary counts as a regular attempt (no supplementary mark, no grade cap); an absent result in a
-- course of an approved absence is excused
create or replace function exam.mark_medical_result() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_scheme bigint; v_g text; v_p numeric;
begin
  if new.kind = 'supplementary' and exists (select 1 from exam.supp_registration sr where sr.student_id = new.student_id and sr.course_id = new.course_id
                                             and sr.attempt = new.attempt and sr.medical_id is not null) then
    new.kind := 'regular';
    new.medical := new.passed;
    if new.passed and new.percent is not null then
      select x.id into v_scheme from public.semester sem
        join public.student_enrollment e on e.academic_year_id = sem.academic_year_id and e.student_id = new.student_id
        join public.section sec on sec.id = e.section_id join public.class cl on cl.id = sec.class_id
        join public.programme pg on pg.id = cl.programme_id join exam.eval_scheme x on x.id = pg.eval_scheme_id
       where sem.id = new.semester_id order by (e.status = 'active') desc limit 1;
      select eg.grade, eg.point into v_g, v_p from exam.eval_grade eg where eg.scheme_id = v_scheme and eg.min_percent <= new.percent order by eg.min_percent desc limit 1;
      if v_g is not null then new.grade := v_g; new.point := v_p; end if;
    end if;
  elsif not new.passed and new.kind in ('regular', 'supplementary') and exists (
      select 1 from exam.absence_request q where q.student_id = new.student_id and q.status = 'approved' and q.outcome = 'free_supp'
        and new.course_id = any(q.courses) and q.exam_date <= (coalesce(new.published_at, now()) at time zone 'Asia/Kolkata')::date
        and not exists (select 1 from exam.supp_registration x where x.medical_id = q.id and x.course_id = new.course_id)) then
    new.medical := true;
  end if;
  return new;
end $$;
revoke all on function exam.mark_medical_result() from public, anon, authenticated;
drop trigger if exists trg_mark_medical_result on exam.course_result;
create trigger trg_mark_medical_result before insert on exam.course_result for each row execute function exam.mark_medical_result();

-- an excused absent result is not an attempt
create or replace function app.real_attempts(p_student bigint, p_course bigint) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::int from exam.course_result where student_id = p_student and course_id = p_course and grade <> 'W' and kind <> 'improvement'
    and not (medical and not passed);
$$;
revoke all on function app.real_attempts(bigint, bigint) from public, anon, authenticated;

-- backlogs: no fee for the free supplementary (the rest as before, 0866)
create or replace function public.register_backlogs(p_session bigint, p_student bigint default null, p_course bigint default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s exam.exam_session; n int; v_self boolean; v_new bigint[]; v_max smallint;
begin
  select * into s from exam.exam_session where id = p_session and school_id = v_school;
  if s.id is null or s.kind not in ('supplementary', 'improvement') or (s.for_semester_id is null and s.kind <> 'supplementary') then raise exception 'Choose a supplementary or improvement exam for a semester'; end if;
  if s.kind = 'improvement' and (p_student is null or p_course is null) then raise exception 'Improvement is applied for one course at a time'; end if;
  v_self := not app.is_exams();
  if v_self then
    if p_student is null or p_course is null or not app.owns_student(p_student) then raise exception 'Only the exam cell can register others'; end if;
    if not s.self_registration or (s.registration_closes is not null and s.registration_closes < (now() at time zone 'Asia/Kolkata')::date) then raise exception 'Applications for this exam are closed'; end if;
  end if;
  select max_attempts into v_max from public.school where id = v_school;
  if p_student is not null and p_course is not null then
    -- one at a time per student and course (with re-registering the course)
    perform pg_advisory_xact_lock(hashtextextended('course_attempt:' || p_student || ':' || p_course, 0));
    if v_max is not null and app.real_attempts(p_student, p_course) >= v_max then raise exception 'The course has had % attempts, the most allowed', app.real_attempts(p_student, p_course); end if;
  end if;
  if p_student is not null and p_course is not null and app.repeat_open(p_student, p_course) then
    raise exception 'This course is being attended again this semester; its result comes with the semester''s results';
  end if;
  if s.for_semester_id is null and not exists (select 1 from app.session_courses(p_session)) then raise exception 'List the course papers of this exam first (Exam timetable, By course)'; end if;
  with ins as (
    insert into exam.supp_registration (school_id, session_id, student_id, course_id, semester_id, attempt, cia, cia_max, ese_max)
    select v_school, p_session, l.student_id, l.course_id,
      coalesce((select f.semester_id from exam.course_result f where f.student_id = l.student_id and f.course_id = l.course_id order by f.attempt, f.published_at limit 1), l.semester_id),
      (select max(a.attempt) from exam.course_result a where a.student_id = l.student_id and a.course_id = l.course_id) + 1, l.cia, l.cia_max, s.paper_max
    from (select distinct on (cr.student_id, cr.course_id) cr.student_id, cr.course_id, cr.semester_id, cr.attempt, cr.cia, cr.cia_max, cr.passed, cr.grade
          from exam.course_result cr where cr.school_id = v_school
            and (p_student is null or cr.student_id = p_student) and (p_course is null or cr.course_id = p_course)
            and (cr.counts or cr.grade = 'W')
            and (s.for_semester_id is null or exists (select 1 from exam.course_result f where f.student_id = cr.student_id and f.course_id = cr.course_id and f.semester_id = s.for_semester_id))
          order by cr.student_id, cr.course_id, cr.attempt desc, cr.published_at desc) l
    where ((s.kind = 'supplementary' and not l.passed
            -- a withdrawn course is cleared in an exam only where the course has no backlog classes
            and (l.grade <> 'W' or (select co.backlog_mode from acad.course co where co.id = l.course_id) = 'exam_only'))
        or (s.kind = 'improvement' and l.passed and l.attempt = 1 and not exists (select 1 from exam.course_result ix where ix.student_id = l.student_id and ix.course_id = l.course_id and ix.kind = 'improvement')))
      and not exists (select 1 from exam.supp_registration x where x.student_id = l.student_id and x.course_id = l.course_id and x.status = 'registered')
      and (s.kind = 'improvement' or not exists (select 1 from exam.course_result z where z.student_id = l.student_id and z.course_id = l.course_id and z.counts and z.passed))
      and not app.repeat_open(l.student_id, l.course_id)
      and (v_max is null or app.real_attempts(l.student_id, l.course_id) < v_max)
      -- for every semester: only the courses listed in this exam, for students still on the rolls
      and (s.for_semester_id is not null or (l.course_id in (select sc.course_id from app.session_courses(p_session) sc)
           and app.on_rolls_or_passed_out(l.student_id, s.academic_year_id)))
    on conflict do nothing
    returning id)
  select coalesce(array_agg(id), '{}'), count(*) into v_new, n from ins;
  -- the fee: one invoice per student for the new registrations, the free supplementary of an approved absence left out (0961)
  if coalesce(s.fee_per_course, 0) > 0 and n > 0 and fees.school_source(v_school) = 'fin' then   -- 0866: a cut-over school bills in Finance
    declare xs record; v_bill bigint;
    begin
      for xs in select student_id, count(*) c, min(id) first_id from exam.supp_registration where id = any(v_new) and medical_id is null group by student_id order by student_id loop
        v_bill := public.ct_raise_bill(xs.student_id, 'supplementary', 'supplementary', s.fee_per_course * xs.c,
                    left(case when s.kind = 'improvement' then 'Improvement exam fee: ' else 'Supplementary exam fee: ' end || s.name || ' (' || xs.c || ' course' || case when xs.c > 1 then 's' else '' end || ') #' || s.id || '-' || xs.first_id, 80),
                    coalesce(s.registration_closes, (now() at time zone 'Asia/Kolkata')::date + 14), 'ct.supp:' || s.id || '-' || xs.first_id,
                    public.section_in_semester(xs.student_id, (select id from public.semester where school_id = v_school and is_current)), s.academic_year_id, v_school);
        update exam.supp_registration set invoice_id = v_bill where student_id = xs.student_id and id = any(v_new) and medical_id is null;
      end loop;
    end;
  elsif coalesce(s.fee_per_course, 0) > 0 and n > 0 then
    with per as (select student_id, count(*) c, min(id) first_id from exam.supp_registration where id = any(v_new) and medical_id is null group by student_id),
    inv as (
      insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date, status)
      select v_school, per.student_id, public.section_in_semester(per.student_id, (select id from public.semester where school_id = v_school and is_current)),
             s.academic_year_id,
             left(case when s.kind = 'improvement' then 'Improvement exam fee: ' else 'Supplementary exam fee: ' end || s.name || ' (' || per.c || ' course' || case when per.c > 1 then 's' else '' end || ') #' || s.id || '-' || per.first_id, 80),
             s.fee_per_course * per.c, coalesce(s.registration_closes, (now() at time zone 'Asia/Kolkata')::date + 14), 'due'
      from per
      returning id, student_id)
    update exam.supp_registration sr set invoice_id = inv.id from inv where sr.student_id = inv.student_id and sr.id = any(v_new) and sr.medical_id is null;
  end if;
  return n;
end $$;
revoke all on function public.register_backlogs(bigint, bigint, bigint) from public, anon;
grant execute on function public.register_backlogs(bigint, bigint, bigint) to authenticated;

-- the medal list's "first attempt": an excused absence and the free supplementary that followed do not cost it
create or replace function public.build_convocation_roll(p_conv bigint, p_batch bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); c acad.convocation; v_run bigint; v_ids bigint[]; v_add int; v_drop int; v_other int;
begin
  if not app.grad_admin() then raise exception 'Only the Registrar, the Controller of Examinations or the head build the convocation roll'; end if;
  select * into c from acad.convocation where id = p_conv and school_id = v_school;
  if c.id is null then raise exception 'Unknown convocation'; end if;
  if c.status <> 'draft' then raise exception 'The roll is final; set the convocation back to draft to change it'; end if;
  if not exists (select 1 from acad.graduation_batch where id = p_batch and school_id = v_school) then raise exception 'Unknown batch'; end if;
  select id into v_run from acad.clearance_run where batch_id = p_batch;
  if v_run is null then raise exception 'Start the clearance for this batch first'; end if;
  -- dues may have appeared since the last check: check again first while the clearance is open
  if exists (select 1 from acad.clearance_run where id = v_run and status = 'open') then perform app.clearance_fill(v_run); end if;
  v_ids := app.grad_batch_students(p_batch);
  perform set_config('audit.quiet', 'on', true);
  create temp table if not exists _conv_ok (student_id bigint primary key, programme_id bigint, degree_title text, cgpa numeric, credits numeric, first_attempt boolean) on commit drop;
  truncate pg_temp._conv_ok;
  -- eligible, every clearance item clear, and (for medals) never failed or repeated a course: set-based
  insert into pg_temp._conv_ok
  with a as materialized (select x.student_id, x.programme_id, x.degree_title, x.cgpa, x.credits_earned from app.degree_audit_rows(v_ids) x where x.eligible),
  clr as (select i.student_id from acad.clearance_item i where i.run_id = v_run group by i.student_id having bool_and(i.status = 'clear')),
  rep as (select distinct cr.student_id from exam.course_result cr
           where cr.student_id = any(v_ids) and (not cr.passed or cr.attempt > 1 or cr.kind = 'supplementary') and not cr.medical)
  select a.student_id, a.programme_id, coalesce(a.degree_title, p.name), a.cgpa, a.credits_earned, rep.student_id is null
  from a join clr on clr.student_id = a.student_id
  left join public.programme p on p.id = a.programme_id
  left join rep on rep.student_id = a.student_id;
  -- already on another convocation's roll: left where they are
  select count(*) into v_other from pg_temp._conv_ok o join acad.convocation_entry e on e.student_id = o.student_id and e.school_id = v_school and e.convocation_id <> p_conv;
  delete from acad.convocation_entry e where e.convocation_id = p_conv and e.batch_id = p_batch and e.graduated_at is null
    and not exists (select 1 from pg_temp._conv_ok o where o.student_id = e.student_id);
  get diagnostics v_drop = row_count;
  insert into acad.convocation_entry (school_id, convocation_id, student_id, batch_id, programme_id, degree_title, cgpa, credits, first_attempt)
  select v_school, p_conv, o.student_id, p_batch, o.programme_id, o.degree_title, o.cgpa, o.credits, o.first_attempt from pg_temp._conv_ok o
  where not exists (select 1 from acad.convocation_entry e where e.student_id = o.student_id and e.school_id = v_school)
  on conflict (school_id, student_id) do nothing;
  get diagnostics v_add = row_count;
  -- grades may have changed (revaluation): refresh the figures of those still on this roll, keeping a typed degree title
  update acad.convocation_entry e set cgpa = o.cgpa, credits = o.credits, first_attempt = o.first_attempt
    from pg_temp._conv_ok o where e.convocation_id = p_conv and e.student_id = o.student_id and e.graduated_at is null
     and (e.cgpa, e.credits, e.first_attempt) is distinct from (o.cgpa, o.credits, o.first_attempt);
  perform app.convocation_order(p_conv);
  perform set_config('audit.quiet', 'off', true);
  perform app.grad_audit(v_school, 'changed', 'Convocation roll', p_conv, c.title || ': ' || v_add || ' added, ' || v_drop || ' removed', array['roll']);
  return jsonb_build_object('added', v_add, 'removed', v_drop, 'elsewhere', v_other,
                            'on_roll', (select count(*) from acad.convocation_entry where convocation_id = p_conv));
end $$;

commit;
notify pgrst, 'reload schema';

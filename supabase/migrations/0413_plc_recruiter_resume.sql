-- Eternity Placement, package E (extra): recruiter resume access in the shapes the app's shared pieces expect; typeable check-in codes.
--   plc.r_resume_key(org, application)   the storage key of an uploaded PDF resume for the checked download route (app/api/files,
--                                        kind "r_resume"); same gate as r_resume (consent to share the resume, field allowed), logged.
--   plc.r_resume_view(org, application)  a built resume in the ResumeView shape (components/resume-doc.tsx): education from the verified
--                                        record, only the fields the institution lets recruiters see, contact only when allowed, no photo.
--   plc.training_session_qr / training_checkin replaced (8-character codes); plc.training_session_code (office reads the live code).
-- Needs 0410, 0411. Idempotent.
begin;

create or replace function plc.r_resume_key(p_org uuid, p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare v jsonb := plc.r_resume(p_org, p_id);
begin
  if v is null or v ->> 'kind' <> 'file' then return null; end if;
  return v ->> 'key';
end $$;

create or replace function plc.r_resume_view(p_org uuid, p_app bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a plc.application; s plc.student; r plc.resume; p plc.student_profile; v_contact boolean; f text[];
begin
  perform plc._rec_need(p_org);
  f := plc.recruiter_visible_fields(p_org);
  if not ('resume' = any (f)) or not plc._rec_can_see(p_org, p_app, 'resume_share') then raise exception 'Resume not available'; end if;
  select * into a from plc.application where org_id = p_org and id = p_app;
  select * into r from plc.resume where id = a.resume_id and student_id = a.student_id and a.resume_kind = 'built';
  if r.id is null then raise exception 'Resume not available'; end if;
  select * into s from plc.student where id = a.student_id;
  select * into p from plc.student_profile where student_id = s.id;
  v_contact := plc._rec_can_see(p_org, p_app, 'contact_share');
  perform plc.log_access(p_org, 'view', 'resume:' || a.id, s.full_name || ': resume');
  return jsonb_build_object('id', r.id, 'title', r.title, 'template', r.template_key, 'data', r.data, 'approval', r.approval, 'review_note', null,
    'is_default', r.is_default, 'updated_at', r.updated_at, 'show_photo', false,
    'student', jsonb_build_object('id', null, 'name', s.full_name, 'email', case when v_contact then s.email end, 'phone', case when v_contact then s.phone end,
       'programme', case when 'programme' = any (f) then s.programme end, 'branch', case when 'branch' = any (f) then s.branch end,
       'batch_year', case when 'batch_year' = any (f) then s.batch_year end, 'campus', case when 'campus' = any (f) then s.campus end,
       'roll_number', case when 'roll_number' = any (f) then s.roll_number end, 'headline', case when 'headline' = any (f) then p.headline end,
       'linkedin', case when 'links' = any (f) then p.linkedin end, 'github', case when 'links' = any (f) then p.github end, 'portfolio', case when 'links' = any (f) then p.portfolio end),
    'education', jsonb_build_object('cgpa', case when 'cgpa' = any (f) then s.cgpa end, 'tenth_pct', case when 'tenth_pct' = any (f) then s.tenth_pct end,
       'twelfth_pct', case when 'twelfth_pct' = any (f) then s.twelfth_pct end, 'diploma_pct', case when 'diploma_pct' = any (f) then s.diploma_pct end,
       'ug_pct', case when 'ug_pct' = any (f) then s.ug_pct end, 'active_backlogs', case when 'active_backlogs' = any (f) then s.active_backlogs else 0 end,
       'verified_via', s.verified_via,
       'terms', case when 'cgpa' = any (f) then coalesce((select jsonb_agg(jsonb_build_object('term', t.term, 'label', t.label, 'sgpa', t.sgpa) order by t.term) from plc.academic_term t where t.student_id = s.id), '[]') else '[]' end));
end $$;

-- Training check-in codes students can type: 8 characters without look-alikes (was 24 hex in 0411), valid for the minutes chosen.
create or replace function plc.training_session_qr(p_org uuid, p_id bigint, p_minutes integer default 15) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_code text; v_until timestamptz := now() + make_interval(mins => least(greatest(coalesce(p_minutes, 15), 2), 240)); n int := 0;
begin
  if not plc._e_manage(p_org) then raise exception 'Only the placement office can open attendance' using errcode = '42501'; end if;
  loop
    v_code := plc._c_code(8); n := n + 1;
    exit when not exists (select 1 from plc.training_session s where s.qr_code = v_code) or n > 5;
  end loop;
  update plc.training_session set qr_code = v_code, qr_until = v_until where org_id = p_org and id = p_id;
  if not found then raise exception 'Session not found'; end if;
  return jsonb_build_object('code', v_code, 'until', v_until);
end $$;

-- The live code of one session, for the office screen only.
create or replace function plc.training_session_code(p_org uuid, p_id bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when plc._e_manage(p_org) then (select jsonb_build_object('code', s.qr_code, 'until', s.qr_until) from plc.training_session s
    where s.org_id = p_org and s.id = p_id and s.qr_code is not null and s.qr_until > now()) end
$$;

create or replace function plc.training_checkin(p_org uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := plc.my_student(p_org); s plc.training_session; v_name text; v_code text := lower(btrim(coalesce(p_code, '')));
begin
  if v_me is null then raise exception 'Only a student can check in' using errcode = '42501'; end if;
  if v_code !~ '^[a-z0-9]{8,24}$' then raise exception 'This code is not valid'; end if;
  select * into s from plc.training_session where org_id = p_org and qr_code = v_code;
  if s.id is null or s.qr_until < now() then raise exception 'This code has expired or is wrong; ask for a new one'; end if;
  if not exists (select 1 from plc.enrolment e where e.training_id = s.training_id and e.student_id = v_me and e.status in ('enrolled', 'completed')) then
    raise exception 'You are not enrolled in this training'; end if;
  insert into plc.training_attendance (org_id, session_id, student_id, present, how, marked_by) values (p_org, s.id, v_me, true, 'qr', auth.uid())
  on conflict (session_id, student_id) do update set present = true, how = 'qr', at = now(), marked_by = auth.uid();
  select name into v_name from plc.training where id = s.training_id;
  return jsonb_build_object('training', v_name, 'session', coalesce(s.topic, to_char(s.starts_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI')));
end $$;

-- Mock tests: when time is up, the paper and answer calls hand the attempt in and SAY so ({"finished": true}) instead of raising,
-- because a raised error would undo the hand-in (0411 raised after grading; the 5-minute cron was the only thing finishing it).
create or replace function plc.test_paper(p_org uuid, p_attempt bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a plc.test_attempt;
begin
  select * into a from plc.test_attempt where org_id = p_org and id = p_attempt and student_id = plc.my_student(p_org);
  if a.id is null then raise exception 'Attempt not found'; end if;
  if a.status <> 'in_progress' then return jsonb_build_object('finished', true, 'attempt', a.id); end if;
  if a.deadline_at + interval '30 seconds' <= now() then perform plc._test_grade(a.id, 'timed_out'); return jsonb_build_object('finished', true, 'attempt', a.id); end if;
  return plc._test_paper(a.id);
end $$;

create or replace function plc.test_answer(p_org uuid, p_attempt bigint, p_answers jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a plc.test_attempt; v_clean jsonb;
begin
  select * into a from plc.test_attempt where org_id = p_org and id = p_attempt and student_id = plc.my_student(p_org) for update;
  if a.id is null then raise exception 'Attempt not found'; end if;
  if a.status <> 'in_progress' then return jsonb_build_object('finished', true, 'saved', 0, 'seconds_left', 0); end if;
  if now() > a.deadline_at + interval '30 seconds' then
    perform plc._test_grade(a.id, 'timed_out');
    return jsonb_build_object('finished', true, 'saved', 0, 'seconds_left', 0);
  end if;
  if jsonb_typeof(p_answers) <> 'object' then raise exception 'Bad answer'; end if;
  select coalesce(jsonb_object_agg(k, v), '{}') into v_clean from jsonb_each(p_answers) e(k, v)
   where k ~ '^[0-9]{1,15}$' and exists (select 1 from plc.test_question tq where tq.test_id = a.test_id and tq.question_id = k::bigint)
     and pg_column_size(v) <= 200 and jsonb_typeof(v) in ('array', 'number', 'string', 'null');
  update plc.test_attempt set answers = (answers || v_clean) - (select coalesce(array_agg(k), '{}') from jsonb_each(v_clean) e(k, v) where v = 'null'::jsonb) where id = a.id;
  return jsonb_build_object('saved', (select count(*) from jsonb_object_keys(v_clean)), 'seconds_left', greatest(0, floor(extract(epoch from a.deadline_at - now())))::int);
end $$;

revoke all on function plc.r_resume_key(uuid, bigint), plc.r_resume_view(uuid, bigint), plc.training_session_code(uuid, bigint) from public, anon;
grant execute on function plc.r_resume_key(uuid, bigint), plc.r_resume_view(uuid, bigint), plc.training_session_code(uuid, bigint) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;

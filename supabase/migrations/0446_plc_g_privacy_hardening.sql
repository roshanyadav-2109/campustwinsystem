-- Eternity Placement, gap-filler G: review 1 Mediums and Lows (privacy and hardening). Needs 0400-0418, 0440-0445. Idempotent.
--   M2  Erasure also clears gender, backlogs, reasons and remarks, exam registration numbers, outcome details, test attempts,
--       enrolments, attendance, certificates (public /t link dead), flags, offer notes and the public /v token (rotated), queued
--       emails; the student's name and roll number are overwritten in the institution's audit trail and access log (a narrow
--       erase-only path through the append-only triggers, opened by plc._erase_student alone).
--   M3  Company contacts, CRM notes and MoU files: only people who may change that company (TPO head, coordinators in company
--       scope) read them (plc._c_company_write). The company-scoped application reads are in 0445.
--   M4  plc.student contact columns (email, phone, dob, gender) are no longer readable from the table: office people use
--       plc.reveal_student_contact (logged) or plc.student_private (edit form, logged); students use plc.my_student_profile.
--   M6  Webhooks leave through the Worker relay (/api/webhooks/relay, shared secret in the vault: plc_webhook_relay_url,
--       plc_webhook_relay_secret). A Worker cannot reach private addresses, so a public name resolving to 127.0.0.1 or a
--       metadata address gets nowhere; the database never posts to customer addresses itself. Without the relay set up,
--       deliveries wait ("Relay not set up").
--   L1  Oracle helpers are not callable by signed-in people (they run inside other functions): _e_in_audience, resume_usable,
--       subscribed, writable. recruiter_visible_fields stays callable (0410 tests call it) but answers only the institution's own
--       office and recruiters. plc._stu_profile_guard (trigger) now runs as definer to keep its check.
--   L2  plc.log_access is internal; the app writes through plc.log_access_app (office: view, download, export, print; a recruiter
--       only "exported the applicants of a drive it can see", with a fixed label; students nothing).
--   L7  plc.job.referral_note is not readable from the table (students read jobs); the office reads it with plc.job_office_extra.
--   L9  plc.my_jobs orders before it limits; plc._rec_row checks contact consent once per row.
--   L14 plc.offer.note (the office's free text) is not readable from the table; the office reads it with plc.offer_office_detail;
--       students use plc.my_offers. on_behalf_reason, policy_check and accept_check stay readable (they describe the student's own
--       offer, and 0408's tests read them through the table): partly done.
begin;

-- ============================================================ M2
create or replace function plc.audit_event_append_only() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and (current_setting('plc.purge', true) = 'on' or pg_trigger_depth() > 1) then return old; end if;
  if tg_op = 'UPDATE' and coalesce(current_setting('plc.erase', true), '') <> '' and pg_trigger_depth() = 1
     and (new.id, new.org_id, new.at, new.actor_id, new.kind, new.entity, new.entity_id) is not distinct from (old.id, old.org_id, old.at, old.actor_id, old.kind, old.entity, old.entity_id) then
    return new;
  end if;
  raise exception 'The audit trail cannot be edited';
end $$;
create or replace function plc.access_event_append_only() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  if tg_op = 'UPDATE' and coalesce(current_setting('plc.erase', true), '') <> '' and pg_trigger_depth() = 1
     and (new.id, new.org_id, new.at, new.actor_id, new.action, new.entity, new.entity_id) is not distinct from (old.id, old.org_id, old.at, old.actor_id, old.action, old.entity, old.entity_id) then
    return new;
  end if;
  raise exception 'The access log cannot be edited';
end $$;

-- LIVE text of plc._erase_student (0418) + the rest of the personal data
create or replace function plc._erase_student(p_org uuid, p_student bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare s plc.student; v_user uuid; v_id text := p_student::text;
        v_keys text[] := array['full_name', 'roll_number', 'email', 'phone', 'dob', 'gender', 'cgpa', 'tenth_pct', 'twelfth_pct', 'diploma_pct', 'ug_pct',
                               'active_backlogs', 'history_backlogs', 'gap_months', 'reason', 'status_reason', 'note', 'remark', 'reg_number', 'employer',
                               'institution', 'programme_admitted', 'detail', 'on_behalf_reason', 'decided_device', 'name', 'roll', 'source_ref'];
begin
  select * into s from plc.student where org_id = p_org and id = p_student for update;
  if s.id is null or s.erased_at is not null then return; end if;
  v_user := s.user_id;
  insert into plc.file_purge (org_id, storage_key) select p_org, k from (
      select c.r2_key k from plc.credential c where c.student_id = p_student
      union all select f.r2_key from plc.resume_file f where f.student_id = p_student
      union all select p.photo_key from plc.student_profile p where p.student_id = p_student and p.photo_key is not null
      union all select o.letter_key from plc.offer o where o.student_id = p_student and o.letter_key is not null
      union all select i.completion_letter_key from plc.internship i where i.student_id = p_student and i.completion_letter_key is not null) z
   where k ~ ('^placement/' || p_org::text || '/(cred|photo|resume|offer|internship)/[0-9]+/[A-Za-z0-9._-]{1,120}$')
  on conflict do nothing;
  -- letters carry the name: the files go, the offer and internship rows stay (as counts for NIRF/NAAC); the public /v token is rotated
  update plc.offer set letter_key = null, letter_name = null, note = null, on_behalf_reason = null, decided_device = null, status_reason = null,
         verify_token = plc._d_token() where student_id = p_student;
  update plc.internship set completion_letter_key = null, feedback = null, mentor = null, status_reason = null where student_id = p_student;
  delete from plc.change_request where student_id = p_student;
  delete from plc.credential where student_id = p_student;
  delete from plc.resume_file where student_id = p_student;
  delete from plc.resume where student_id = p_student;
  delete from plc.student_profile where student_id = p_student;
  delete from plc.academic_term where student_id = p_student;
  delete from plc.claim_code where student_id = p_student;
  delete from plc.test_attempt where org_id = p_org and student_id = p_student;
  delete from plc.training_attendance where org_id = p_org and student_id = p_student;
  delete from plc.training_certificate where org_id = p_org and student_id = p_student;
  delete from plc.enrolment where org_id = p_org and student_id = p_student;
  delete from plc.student_flag where org_id = p_org and student_id = p_student;
  delete from plc.calendar_feed where org_id = p_org and user_id = v_user;
  update plc.opt_out_request set reason = 'Erased', decision_note = null where org_id = p_org and student_id = p_student;
  update plc.policy_exception set reason = 'Erased' where org_id = p_org and student_id = p_student;
  update plc.eligibility_override set reason = 'Erased' where org_id = p_org and student_id = p_student;
  update plc.student_status_log set reason = null where org_id = p_org and student_id = p_student;
  update plc.round_result r set remark = null from plc.application a where a.org_id = p_org and a.student_id = p_student and r.application_id = a.id and r.remark is not null;
  update plc.application set status_reason = null where org_id = p_org and student_id = p_student and status_reason is not null;
  update plc.exam_qualification set reg_number = null where org_id = p_org and student_id = p_student;
  update plc.outcome set employer = null, institution = null, programme_admitted = null, detail = null where org_id = p_org and student_id = p_student;
  if v_user is not null then
    delete from plc.notification where org_id = p_org and user_id = v_user;
    delete from plc.outbox where org_id = p_org and user_id = v_user;
  end if;
  update plc.student set full_name = 'Erased student', roll_number = 'erased-' || id, email = null, phone = null, dob = null, gender = null,
         tenth_pct = null, twelfth_pct = null, diploma_pct = null, ug_pct = null, cgpa = null, active_backlogs = 0, history_backlogs = 0, gap_months = 0,
         status_reason = null, source_ref = null, user_id = null, erased_at = now()
   where id = p_student;
  -- the trail keeps what happened, not who: name, roll number and personal fields go from this student's lines (including those just written)
  perform set_config('plc.erase', v_id, true);
  update plc.audit_event a
     set label = case when a.label is null then null else replace(replace(a.label, s.full_name, 'Erased student'), s.roll_number, 'erased-' || v_id) end,
         actor_name = case when v_user is not null and a.actor_id = v_user then 'Erased student' else a.actor_name end,
         old_data = case when a.old_data is null then null else a.old_data - v_keys end,
         new_data = case when a.new_data is null then null else a.new_data - v_keys end,
         diff = case when a.diff is null then null else a.diff - v_keys end
   where a.org_id = p_org
     and ((a.entity = 'student' and a.entity_id = v_id) or a.old_data ->> 'student_id' = v_id or a.new_data ->> 'student_id' = v_id
          or (v_user is not null and a.actor_id = v_user)
          or (char_length(s.full_name) >= 5 and a.label like '%' || s.full_name || '%') or a.label like '%' || s.roll_number || '%');
  update plc.access_event a
     set label = case when a.label is null then null else replace(replace(a.label, s.full_name, 'Erased student'), s.roll_number, 'erased-' || v_id) end,
         actor_name = case when v_user is not null and a.actor_id = v_user then 'Erased student' else a.actor_name end
   where a.org_id = p_org
     and ((a.entity = 'student' and a.entity_id = v_id) or (v_user is not null and a.actor_id = v_user)
          or (char_length(s.full_name) >= 5 and a.label like '%' || s.full_name || '%') or a.label like '%' || s.roll_number || '%');
  perform set_config('plc.erase', '', true);
end $$;
revoke all on function plc._erase_student(uuid, bigint) from public, anon, authenticated;
grant execute on function plc._erase_student(uuid, bigint) to service_role;

-- ============================================================ M3
-- the row policies need a helper signed-in people may run; _c_company_write itself stays internal (0404 rule)
create or replace function plc._g_co_write(p_org uuid, p_company bigint) returns boolean
language sql stable security definer set search_path = '' as $$ select plc._c_company_write(p_org, p_company) $$;
revoke all on function plc._g_co_write(uuid, bigint) from public, anon;
grant execute on function plc._g_co_write(uuid, bigint) to authenticated;
drop policy if exists contact_read on plc.contact;
create policy contact_read on plc.contact for select to authenticated using (plc._g_co_write(org_id, company_id));
drop policy if exists interaction_read on plc.interaction;
create policy interaction_read on plc.interaction for select to authenticated using (plc._g_co_write(org_id, company_id));
drop policy if exists company_file_read on plc.company_file;
create policy company_file_read on plc.company_file for select to authenticated using (plc._g_co_write(org_id, company_id));
-- LIVE text of both plc.company_file_key overloads (0404) with the write check
create or replace function plc.company_file_key(p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare f plc.company_file;
begin
  select * into f from plc.company_file where id = p_id;
  if f.id is null or not plc._c_company_write(f.org_id, f.company_id) then return null; end if;
  perform plc.log_access(f.org_id, 'download', 'company_file:' || f.id, f.title);
  return jsonb_build_object('key', f.file_key, 'type', f.file_type, 'title', f.title);
end $$;
create or replace function plc.company_file_key(p_org uuid, p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare f plc.company_file;
begin
  select * into f from plc.company_file where id = p_id and org_id = p_org;
  if f.id is null or not plc._c_company_write(f.org_id, f.company_id) then return null; end if;
  perform plc.log_access(f.org_id, 'download', 'company_file:' || f.id, f.title);
  return f.file_key;
end $$;

-- ============================================================ M4, L7, L14: column grants
do $$
declare cols text;
begin
  select string_agg(quote_ident(attname), ', ' order by attnum) into cols from pg_attribute
   where attrelid = 'plc.student'::regclass and attnum > 0 and not attisdropped and attname not in ('email', 'phone', 'dob', 'gender');
  execute 'revoke select on plc.student from authenticated';
  execute format('grant select (%s) on plc.student to authenticated', cols);
  select string_agg(quote_ident(attname), ', ' order by attnum) into cols from pg_attribute
   where attrelid = 'plc.job'::regclass and attnum > 0 and not attisdropped and attname <> 'referral_note';
  execute 'revoke select on plc.job from authenticated';
  execute format('grant select (%s) on plc.job to authenticated', cols);
  select string_agg(quote_ident(attname), ', ' order by attnum) into cols from pg_attribute
   where attrelid = 'plc.offer'::regclass and attnum > 0 and not attisdropped
     and attname not in ('verify_token', 'note');
  execute 'revoke select on plc.offer from authenticated';
  execute format('grant select (%s) on plc.offer to authenticated', cols);
end $$;

-- the office edit form (staff who may change the student); logged as a contact reveal
create or replace function plc.student_private(p_org uuid, p_student bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s plc.student;
begin
  select * into s from plc.student where id = p_student and org_id = p_org;
  if not found or not plc._stu_office_ok(p_org, s.campus, s.department, s.programme) then return null; end if;
  perform plc.log_access(p_org, 'reveal_contact', 'student:' || p_student, s.full_name || ' (edit form)');
  return jsonb_build_object('email', s.email, 'phone', s.phone, 'dob', s.dob, 'gender', s.gender);
end $$;

create or replace function plc.job_office_extra(p_job bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare j plc.job;
begin
  select * into j from plc.job where id = p_job;
  if j.id is null or plc.role(j.org_id) is null or not plc._c_company_ok(j.org_id, j.company_id) then return null; end if;
  return jsonb_build_object('referral_note', j.referral_note);
end $$;

create or replace function plc.offer_office_detail(p_offer bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare o plc.offer;
begin
  select * into o from plc.offer where id = p_offer;
  if o.id is null or plc.role(o.org_id) is null or not plc._stu_visible(o.org_id, o.student_id) or not plc._g_offer_co_ok(o.org_id, o.company_id, o.student_id) then return null; end if;
  return jsonb_build_object('note', o.note, 'policy_check', o.policy_check, 'accept_check', o.accept_check, 'on_behalf_reason', o.on_behalf_reason);
end $$;

-- ============================================================ L1
create or replace function plc._stu_profile_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('plc.stu_trusted', true) = 'on' then return new; end if;
  if tg_op = 'UPDATE' and new.photo_key is distinct from old.photo_key then raise exception 'Use the photo upload to change the photo'; end if;
  if tg_op = 'UPDATE' and (new.org_id <> old.org_id or new.student_id <> old.student_id) then raise exception 'Not allowed'; end if;
  if not plc.writable(new.org_id) then raise exception 'The plan has ended; records can be read, not changed'; end if;
  return new;
end $$;
revoke all on function plc._stu_profile_guard() from public, anon, authenticated;
revoke execute on function plc._e_in_audience(jsonb, bigint), plc.resume_usable(uuid, bigint, text, bigint), plc.subscribed(uuid), plc.writable(uuid)
  from public, anon, authenticated;
grant execute on function plc._e_in_audience(jsonb, bigint), plc.resume_usable(uuid, bigint, text, bigint), plc.subscribed(uuid), plc.writable(uuid) to service_role;
-- LIVE text of plc.recruiter_visible_fields (0410) answered only to the institution's own people (definer callers are unaffected)
create or replace function plc.recruiter_visible_fields(p_org uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select case when coalesce(auth.role(), '') = 'service_role' or auth.uid() is null or plc.role(p_org) is not null or plc.my_recruiter(p_org) is not null then
    coalesce((select array_agg(f order by f) from unnest(coalesce((select s.fields from plc.recruiter_setting s where s.org_id = p_org),
                     array['full_name', 'programme', 'branch', 'batch_year', 'cgpa', 'resume'])) f
                   where f = any (plc._rec_allowed_fields())), '{}') else '{}'::text[] end
$$;

-- ============================================================ L2
create or replace function plc.log_access_app(p_org uuid, p_kind text, p_ref text, p_label text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_drive bigint;
begin
  if auth.uid() is null or p_org is null then return; end if;
  if plc.role(p_org) is not null then
    if p_kind not in ('view', 'download', 'export', 'print') then return; end if;
    perform plc.log_access(p_org, p_kind, p_ref, left(p_label, 160));
  elsif plc.my_recruiter(p_org) is not null and p_kind = 'export' and coalesce(p_ref, '') ~ '^drive_applicants:[0-9]{1,15}$' then
    v_drive := split_part(p_ref, ':', 2)::bigint;
    if plc._rec_drive_ok(p_org, v_drive) then perform plc.log_access(p_org, 'export', p_ref, 'Recruiter exported the applicants of drive #' || v_drive); end if;
  end if;
end $$;
revoke all on function plc.log_access_app(uuid, text, text, text) from public, anon;
grant execute on function plc.log_access_app(uuid, text, text, text) to authenticated;
revoke execute on function plc.log_access(uuid, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function plc.log_access(uuid, text, text, text, text, jsonb) to service_role;

-- ============================================================ L9
-- LIVE text of plc.my_jobs (0406): ordered before the 300 limit
create or replace function plc.my_jobs(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me bigint := plc.my_student(p_org);
begin
  if v_me is null then return null; end if;
  return coalesce((select jsonb_agg(x order by (x ->> 'deadline') nulls last, x ->> 'title') from (
    select jsonb_build_object('job_id', j.id, 'title', j.title, 'kind', j.kind, 'company', c.name, 'location', j.location, 'work_mode', j.work_mode,
             'ctc_min', j.ctc_min, 'ctc_max', j.ctc_max, 'stipend', j.stipend, 'drive_id', d.id, 'drive_status', d.status, 'deadline', d.registration_deadline,
             'starts_on', d.starts_on, 'ok', e.ok, 'failed', e.failed_rules, 'application_id', a.id, 'application_status', a.status,
             'can_apply', e.ok and a.id is null or a.status = 'withdrawn' and e.ok,
             'open', j.status = 'open' and (d.id is null or (d.status = 'registration_open' and (d.registration_deadline is null or d.registration_deadline > now())))) x
    from (select j.* from plc.job j left join plc.drive d0 on d0.id = j.drive_id
           where j.org_id = p_org and (j.status = 'open' or exists (select 1 from plc.application a0 where a0.job_id = j.id and a0.student_id = v_me))
           order by d0.registration_deadline nulls last, j.title limit 300) j
    join plc.company c on c.id = j.company_id and c.status <> 'blacklisted'
    left join plc.drive d on d.id = j.drive_id
    left join plc.application a on a.job_id = j.id and a.student_id = v_me
    cross join lateral plc._c_eval(p_org, (select el.rules from plc.eligibility el where el.org_id = p_org and el.job_id = j.id), j.id, v_me) e) y), '[]'::jsonb);
end $$;

-- LIVE text of plc._rec_row (0410): contact consent checked once
create or replace function plc._rec_row(p_org uuid, p_app bigint, p_fields text[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not plc._rec_can_see(p_org, p_app, 'profile_share') then null else (
    select jsonb_strip_nulls(jsonb_build_object(
      'application_id', a.id, 'job_id', a.job_id, 'job', j.title, 'status', a.status, 'applied_at', a.applied_at, 'current_round', a.current_round,
      'full_name', case when 'full_name' = any (p_fields) then s.full_name end,
      'roll_number', case when 'roll_number' = any (p_fields) then s.roll_number end,
      'programme', case when 'programme' = any (p_fields) then s.programme end,
      'branch', case when 'branch' = any (p_fields) then s.branch end,
      'department', case when 'department' = any (p_fields) then s.department end,
      'campus', case when 'campus' = any (p_fields) then s.campus end,
      'batch_year', case when 'batch_year' = any (p_fields) then s.batch_year end,
      'cgpa', case when 'cgpa' = any (p_fields) then s.cgpa end,
      'tenth_pct', case when 'tenth_pct' = any (p_fields) then s.tenth_pct end,
      'twelfth_pct', case when 'twelfth_pct' = any (p_fields) then s.twelfth_pct end,
      'diploma_pct', case when 'diploma_pct' = any (p_fields) then s.diploma_pct end,
      'ug_pct', case when 'ug_pct' = any (p_fields) then s.ug_pct end,
      'active_backlogs', case when 'active_backlogs' = any (p_fields) then s.active_backlogs end,
      'history_backlogs', case when 'history_backlogs' = any (p_fields) then s.history_backlogs end,
      'skills', case when 'skills' = any (p_fields) then to_jsonb(p.skills) end,
      'headline', case when 'headline' = any (p_fields) then p.headline end,
      'links', case when 'links' = any (p_fields) then jsonb_strip_nulls(jsonb_build_object('linkedin', p.linkedin, 'github', p.github, 'portfolio', p.portfolio)) end,
      'resume', case when 'resume' = any (p_fields) and a.resume_id is not null and plc._rec_can_see(p_org, a.id, 'resume_share') then a.resume_kind end,
      'email', case when ct.ok then s.email end,
      'phone', case when ct.ok then s.phone end))
      from plc.application a join plc.job j on j.id = a.job_id join plc.student s on s.id = a.student_id
      left join plc.student_profile p on p.student_id = s.id
      cross join lateral (select plc._rec_can_see(p_org, a.id, 'contact_share') ok) ct
     where a.org_id = p_org and a.id = p_app) end
$$;

-- ============================================================ M6: webhooks through the Worker relay
-- LIVE text of plc.webhook_dispatch (0412); the post goes to the relay with the target address in the body
create or replace function plc.webhook_dispatch(p_org uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare dl record; v_ts bigint := extract(epoch from now())::bigint; v_sec text; v_sig text; v_req bigint; v_n integer := 0; v_relay text; v_rsec text;
begin
  with s as (
    select d.id, d.endpoint_id, d.attempts, r.status_code, r.timed_out, r.error_msg, coalesce(r.status_code between 200 and 299, false) as ok
      from plc.webhook_delivery d left join net._http_response r on r.id = d.request_id
     where d.status = 'sending' and (p_org is null or d.org_id = p_org) and (r.id is not null or d.sent_at < now() - interval '10 minutes')
     for update of d skip locked),
  u as (
    update plc.webhook_delivery d set
      status = case when s.ok then 'delivered' when s.attempts >= 8 then 'dead' else 'pending' end,
      delivered_at = case when s.ok then now() end, http_status = s.status_code,
      last_error = case when s.ok then null when s.status_code is not null then 'HTTP ' || s.status_code
                        else left(coalesce(s.error_msg, case when s.timed_out then 'Timed out' else 'No answer' end), 200) end,
      next_attempt_at = now() + (case s.attempts when 1 then 60 when 2 then 300 when 3 then 900 when 4 then 3600 when 5 then 10800 when 6 then 21600 else 43200 end) * interval '1 second'
    from s where d.id = s.id returning d.endpoint_id, s.ok)
  update plc.webhook_endpoint w set fail_streak = case when x.good > 0 and x.bad = 0 then 0 else w.fail_streak + x.bad end
  from (select endpoint_id, count(*) filter (where ok) good, count(*) filter (where not ok) bad from u group by endpoint_id) x where w.id = x.endpoint_id;
  with off as (
    update plc.webhook_endpoint w set active = false, disabled_at = now(), disabled_reason = 'Switched off after ' || w.fail_streak || ' failed deliveries in a row'
     where w.active and w.fail_streak >= 10 and (p_org is null or w.org_id = p_org) returning w.id)
  update plc.webhook_delivery d set status = 'dead', last_error = coalesce(d.last_error, '') || ' (address switched off)'
   where d.status in ('pending', 'sending') and d.endpoint_id in (select id from off);
  select ds.decrypted_secret into v_relay from vault.decrypted_secrets ds where ds.name = 'plc_webhook_relay_url';
  select ds.decrypted_secret into v_rsec from vault.decrypted_secrets ds where ds.name = 'plc_webhook_relay_secret';
  if coalesce(v_relay, '') !~ '^https://[^/]+/api/webhooks/relay$' or char_length(coalesce(v_rsec, '')) < 32 then
    update plc.webhook_delivery set last_error = 'Relay not set up' where status = 'pending' and next_attempt_at <= now() and (p_org is null or org_id = p_org)
       and last_error is distinct from 'Relay not set up';
    return 0;
  end if;
  for dl in
    select q.id, q.event, q.event_id, q.payload, w.url, w.secret_id
      from plc.webhook_delivery q join plc.webhook_endpoint w on w.id = q.endpoint_id and w.active
     where q.status = 'pending' and q.next_attempt_at <= now() and (p_org is null or q.org_id = p_org)
     order by q.next_attempt_at limit 200 for update of q skip locked
  loop
    select ds.decrypted_secret into v_sec from vault.decrypted_secrets ds where ds.id = dl.secret_id;
    if v_sec is null then update plc.webhook_delivery set status = 'dead', last_error = 'Signing secret missing' where id = dl.id; continue; end if;
    if not plc._webhook_url_ok(dl.url) then update plc.webhook_delivery set status = 'dead', last_error = 'Address not allowed' where id = dl.id; continue; end if;
    v_sig := 'v1=' || encode(extensions.hmac(v_ts::text || '.' || dl.payload::text, v_sec, 'sha256'), 'hex');   -- the relay sends exactly payload::text
    v_req := net.http_post(url := v_relay,
      body := jsonb_build_object('url', dl.url, 'body', dl.payload::text, 'headers', jsonb_build_object('Content-Type', 'application/json',
        'User-Agent', 'EternityPlacement-Webhooks/1', 'X-Eternity-Event', dl.event, 'X-Eternity-Delivery', dl.event_id::text,
        'X-Eternity-Timestamp', v_ts::text, 'X-Eternity-Signature', v_sig)),
      headers := jsonb_build_object('Content-Type', 'application/json', 'X-Relay-Secret', v_rsec),
      timeout_milliseconds := 10000);
    update plc.webhook_delivery set status = 'sending', attempts = attempts + 1, request_id = v_req, sent_at = now() where id = dl.id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function plc.webhook_dispatch(uuid) from public, anon, authenticated;
grant execute on function plc.webhook_dispatch(uuid) to service_role;

revoke all on function plc.student_private(uuid, bigint), plc.job_office_extra(bigint), plc.offer_office_detail(bigint) from public, anon;
grant execute on function plc.student_private(uuid, bigint), plc.job_office_extra(bigint), plc.offer_office_detail(bigint) to authenticated;

notify pgrst, 'reload schema';
commit;

-- 1100 Eternity Placement: interview experiences (27 December 2026).
-- A student who applied to a company writes what the selection was like. The placement cell checks it. Once approved, students of
-- the same institution and the placement office read it. Recruiters never see it. Everything goes through the functions below:
-- the table itself gives no rights to signed-in people.

create table if not exists plc.experience (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation (id) on delete cascade,
  company_id    bigint not null references plc.company (id) on delete cascade,
  student_id    bigint not null references plc.student (id) on delete cascade,
  role_title    text not null check (char_length(role_title) between 1 and 120),
  rounds        text not null check (char_length(rounds) between 1 and 3000),
  questions     text check (char_length(questions) <= 4000),
  tips          text check (char_length(tips) <= 2000),
  difficulty    smallint not null check (difficulty between 1 and 3),
  selected      boolean,
  show_name     boolean not null default false,
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reject_reason text,
  decided_by    uuid,
  decided_at    timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (org_id, company_id, student_id)
);
create index if not exists plc_experience_list on plc.experience (org_id, status, company_id);
create index if not exists plc_experience_student on plc.experience (student_id);
alter table plc.experience enable row level security;
drop policy if exists device_block on plc.experience;
create policy device_block on plc.experience as restrictive for all using ((select app.not_device())) with check ((select app.not_device()));
revoke all on plc.experience from public, anon, authenticated;
grant all on plc.experience to service_role;
drop trigger if exists audit_change on plc.experience;
create trigger audit_change after insert or update or delete on plc.experience for each row execute function plc.audit_change();

-- The companies a student can write about: the ones they applied to (a withdrawn application does not count).
create or replace function plc.experience_companies(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me bigint := plc.my_student(p_org);
begin
  if v_me is null then raise exception 'Only a student of this institution can do this' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.name) from plc.company c
    where c.org_id = p_org and exists (select 1 from plc.application a join plc.job j on j.org_id = a.org_id and j.id = a.job_id
      where a.org_id = p_org and a.student_id = v_me and a.status <> 'withdrawn' and j.company_id = c.id)), '[]'::jsonb);
end $$;

-- Write or rewrite your own. A rewrite goes back to the placement cell for checking.
create or replace function plc.experience_save(p_org uuid, p_company bigint, p_role text, p_rounds text, p_questions text, p_tips text,
  p_difficulty integer, p_selected boolean, p_show_name boolean) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := plc.my_student(p_org); v_id bigint;
begin
  if v_me is null then raise exception 'Only a student of this institution can do this' using errcode = '42501'; end if;
  perform plc._d_writable(p_org);
  if not exists (select 1 from plc.application a join plc.job j on j.org_id = a.org_id and j.id = a.job_id
                  where a.org_id = p_org and a.student_id = v_me and a.status <> 'withdrawn' and j.company_id = p_company) then
    raise exception 'You can write only about a company you applied to' using errcode = '42501';
  end if;
  if coalesce(btrim(p_role), '') = '' or coalesce(btrim(p_rounds), '') = '' then raise exception 'Give the role and what happened in the rounds' using errcode = '22023'; end if;
  if p_difficulty is null or p_difficulty not between 1 and 3 then raise exception 'Say how hard it was' using errcode = '22023'; end if;
  insert into plc.experience as e (org_id, company_id, student_id, role_title, rounds, questions, tips, difficulty, selected, show_name)
  values (p_org, p_company, v_me, btrim(p_role), btrim(p_rounds), nullif(btrim(p_questions), ''), nullif(btrim(p_tips), ''), p_difficulty, p_selected, coalesce(p_show_name, false))
  on conflict (org_id, company_id, student_id) do update set role_title = excluded.role_title, rounds = excluded.rounds, questions = excluded.questions,
    tips = excluded.tips, difficulty = excluded.difficulty, selected = excluded.selected, show_name = excluded.show_name,
    status = 'pending', reject_reason = null, decided_by = null, decided_at = null, updated_at = now()
  returning e.id into v_id;
  return v_id;
end $$;

create or replace function plc.experience_remove(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := plc.my_student(p_org);
begin
  if v_me is null then raise exception 'Only a student of this institution can do this' using errcode = '42501'; end if;
  perform plc._d_writable(p_org);
  delete from plc.experience where id = p_id and org_id = p_org and student_id = v_me;
  if not found then raise exception 'Not found' using errcode = 'P0002'; end if;
end $$;

-- The TPO head, or a coordinator whose scope covers the company. Also used to take an approved one down.
create or replace function plc.experience_decide(p_org uuid, p_id bigint, p_approve boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare e plc.experience;
begin
  select * into e from plc.experience where id = p_id and org_id = p_org for update;
  if e.id is null or not coalesce(plc._c_company_write(p_org, e.company_id), false) then raise exception 'Not allowed' using errcode = '42501'; end if;
  perform plc._d_writable(p_org);
  if p_approve is null then raise exception 'Approve or decline' using errcode = '22023'; end if;
  if not p_approve and coalesce(btrim(p_reason), '') = '' then raise exception 'Say why, so the student can fix it' using errcode = '22023'; end if;
  update plc.experience set status = case when p_approve then 'approved' else 'rejected' end,
    reject_reason = case when p_approve then null else left(btrim(p_reason), 500) end, decided_by = auth.uid(), decided_at = now() where id = p_id;
  perform plc._d_notify_student(p_org, e.student_id, case when p_approve then 'experience_approved' else 'experience_rejected' end, 'experience:' || p_id);
end $$;

-- One list for both sides. Students: every approved one, and their own in any state. Office: approved; the ones waiting or declined
-- only for those who may decide them. A student reads a name only where the writer chose to show it.
create or replace function plc.experiences(p_org uuid, p_status text default null, p_company bigint default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me bigint := plc.my_student(p_org); v_office boolean := plc.role(p_org) is not null;
begin
  if v_me is null and not v_office then raise exception 'Not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(x.j order by x.waiting desc, x.at desc) from (
    select (e.status = 'pending') waiting, e.created_at at, jsonb_build_object(
      'id', e.id, 'company_id', e.company_id, 'company', c.name, 'role', e.role_title, 'rounds', e.rounds, 'questions', e.questions, 'tips', e.tips,
      'difficulty', e.difficulty, 'selected', e.selected, 'batch', s.batch_year, 'status', e.status, 'mine', coalesce(e.student_id = v_me, false),
      'show_name', e.show_name,
      'name', case when v_office or e.show_name or e.student_id = v_me then s.full_name end,
      'reason', case when v_office or e.student_id = v_me then e.reject_reason end,
      'can_decide', v_office and coalesce(plc._c_company_write(p_org, e.company_id), false),
      'on', (e.created_at at time zone 'Asia/Kolkata')::date) j
    from plc.experience e
    join plc.company c on c.org_id = e.org_id and c.id = e.company_id
    join plc.student s on s.org_id = e.org_id and s.id = e.student_id
    where e.org_id = p_org and s.roll_number not like 'erased-%'
      and (p_status is null or e.status = p_status) and (p_company is null or e.company_id = p_company)
      and (e.status = 'approved' or coalesce(e.student_id = v_me, false) or (v_office and coalesce(plc._c_company_write(p_org, e.company_id), false)))
    order by (e.status = 'pending') desc, e.created_at desc limit 300) x), '[]'::jsonb);
end $$;

revoke all on function plc.experience_companies(uuid), plc.experience_save(uuid, bigint, text, text, text, text, integer, boolean, boolean),
  plc.experience_remove(uuid, bigint), plc.experience_decide(uuid, bigint, boolean, text), plc.experiences(uuid, text, bigint) from public, anon;
grant execute on function plc.experience_companies(uuid), plc.experience_save(uuid, bigint, text, text, text, text, integer, boolean, boolean),
  plc.experience_remove(uuid, bigint), plc.experience_decide(uuid, bigint, boolean, text), plc.experiences(uuid, text, bigint) to authenticated;

-- Notification wording: the newest definition as read from the database, plus the experience and apply-reminder kinds.
create or replace function plc._notify_text(p_kind text, p_ref text) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('title', case p_kind
      when 'student_status' then 'Your placement status changed'
      when 'credential_verified' then 'A document you uploaded was verified'
      when 'credential_rejected' then 'A document you uploaded was not accepted'
      when 'change_approved' then 'Your correction request was approved'
      when 'change_rejected' then 'Your correction request was not approved'
      when 'application_status' then 'An application of yours changed'
      when 'round_result' then 'A round result was recorded'
      when 'slot_scheduled' then 'An interview time was set for you'
      when 'slot_moved' then 'Your interview time changed'
      when 'slot_cancelled' then 'An interview time was cancelled'
      when 'drive_open' then 'A new drive is open for registration'
      when 'drive_cancelled' then 'A drive was cancelled'
      when 'offer_issued' then 'You have a new offer'
      when 'offer_expired' then 'An offer expired'
      when 'offers_expired' then 'Offers expired without an answer'
      when 'offer_revoked' then 'An offer was revoked'
      when 'offer_released' then 'An accepted offer was released for a better one'
      when 'offer_changed' then 'The terms of an offer changed'
      when 'training_seat' then 'A seat opened for you in a training'
      when 'reminder_round' then 'Reminder: a round within 24 hours'
      when 'reminder_session' then 'Reminder: a training session within 24 hours'
      when 'reminder_test' then 'Reminder: a mock test closes within 24 hours'
      when 'reminder_offer' then 'Reminder: answer your offer by tomorrow'
      when 'recruiter_joined' then 'A recruiter accepted an invitation'
      when 'job_pending' then 'A recruiter posted a job for approval'
      when 'slot_proposed' then 'A recruiter proposed an interview time'
      when 'data_request' then 'A student made a data request'
      when 'data_request_done' then 'Your data request was decided'
      when 'experience_approved' then 'Your interview experience is published'
      when 'experience_rejected' then 'Your interview experience needs a change'
      when 'apply_reminder' then 'Reminder: a job you can apply to is still open'
      else initcap(replace(coalesce(p_kind, 'update'), '_', ' ')) end,
    'href', case split_part(coalesce(p_ref, ''), ':', 1)
      when 'application' then '/s/applications' when 'offer' then '/s/offers' when 'training' then '/s/training' when 'test' then '/s/tests'
      when 'slot' then null when 'round' then null when 'company' then '/office/recruiters' when 'job' then '/office/jobs'
      when 'data_request' then '/office/privacy' when 'credential' then '/s/profile' when 'change_request' then '/s/profile' when 'student' then '/s/profile'
      when 'offers_expired' then '/office/offers?status=expired'
      when 'experience' then '/s/experiences' when 'apply' then '/s/drives'
      else null end)
$$;

notify pgrst, 'reload schema';

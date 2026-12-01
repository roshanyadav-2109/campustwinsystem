-- Eternity Placement, package D (2 of 3): offers, letters, acceptance, public verification, internships and PPO conversion.
--   plc.offer       one row per offer (kind offer | ppo | internship), CTC with breakup, joining date, accept-by date, status
--                   issued -> accepted | declined | expired | revoked; accepted -> joined | reneged | revoked. History is never deleted.
--                   policy_id + policy_check (at issue) and accept_check (at acceptance) keep the rule that applied then, so a
--                   later policy change never rewrites a past offer. verify_token: public /v/<token> answers name, company, role,
--                   date and valid yes/no only. verified_at: the office has seen the letter (salary statistics use only these).
--   plc.internship  ongoing | completed | terminated, stipend, mentor, company feedback, completion letter; plc.convert_ppo turns one
--                   into a PPO offer through the same path (policy checked at acceptance).
-- Writes only through security-definer functions: plc.record_offer (office, or a recruiter of the offer's company),
-- plc.decide_offer (the student, idempotent; the office on behalf with a reason), plc.offer_set_status (office: revoke, joined,
-- reneged), plc.offer_verify, plc.set_offer_letter / plc.offer_letter_key (private R2 key placement/<org>/offer/<id>/...),
-- plc.verify_offer_public (anon), plc.expire_offers (pg_cron nightly), internship functions.
-- Reads: the student sees own offers; office in the student's scope (package B's plc._stu_visible). Recruiters never read the
-- tables (policy snapshots name other companies and CTCs): plc.recruiter_offers / plc.recruiter_internships return a narrow list
-- for their own company (package E's plc.recruiter_user, checked at run time).
begin;

-- ============================================================ helpers
-- active recruiter user of this company (package E's table; false until it exists)
create or replace function plc._d_is_recruiter(p_org uuid, p_company bigint) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare ok boolean := false;
begin
  if auth.uid() is null or p_company is null or to_regclass('plc.recruiter_user') is null then return false; end if;
  execute 'select exists (select 1 from plc.recruiter_user r where r.org_id = $1 and r.company_id = $2 and r.user_id = $3 and r.active)'
    into ok using p_org, p_company, auth.uid();
  return coalesce(ok, false) and not app.second_step_pending();
exception when undefined_column then return false;
end $$;

create or replace function plc._d_token() returns text language sql volatile set search_path = '' as $$
  select translate(encode(extensions.gen_random_bytes(18), 'base64'), '+/=', '-_')
$$;

-- ============================================================ tables
create table if not exists plc.offer (
  id                 bigint generated always as identity primary key,
  org_id             uuid not null references core.organisation(id) on delete cascade,
  student_id         bigint not null,
  company_id         bigint not null,
  application_id     bigint,                      -- null for an offer the office records without a drive (off-campus, PPO)
  job_id             bigint,
  internship_id      bigint,                      -- the internship a PPO came from
  kind               text not null default 'offer' check (kind in ('offer', 'ppo', 'internship')),
  title              text not null check (char_length(btrim(title)) between 1 and 150),
  ctc_total          numeric(14,2) check (ctc_total is null or ctc_total between 0 and 1e10),   -- annual INR; stipend per month for internships
  ctc_breakup        jsonb not null default '{}'::jsonb check (jsonb_typeof(ctc_breakup) = 'object' and pg_column_size(ctc_breakup) <= 4000),
  location           text check (location is null or char_length(location) <= 150),
  joining_date       date,
  offered_on         date not null default ((now() at time zone 'Asia/Kolkata')::date),
  accept_by          date,
  status             text not null default 'issued' check (status in ('issued', 'accepted', 'declined', 'expired', 'revoked', 'joined', 'reneged')),
  source             text not null default 'office' check (source in ('office', 'recruiter', 'ppo', 'off_campus')),
  letter_key         text check (letter_key is null or char_length(letter_key) <= 400),
  letter_name        text check (letter_name is null or char_length(letter_name) <= 200),
  policy_id          bigint,
  policy_check       jsonb,
  accept_check       jsonb,
  decided_at         timestamptz,
  decided_by         uuid,
  decided_device     text check (decided_device is null or char_length(decided_device) <= 300),
  on_behalf_reason   text check (on_behalf_reason is null or char_length(on_behalf_reason) <= 500),
  status_reason      text check (status_reason is null or char_length(status_reason) <= 500),
  joined_on          date,
  verified_at        timestamptz,
  verified_by        uuid,
  verify_token       text not null default plc._d_token() unique,
  note               text check (note is null or char_length(note) <= 1000),
  created_by         uuid,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check (accept_by is null or accept_by >= offered_on),
  unique (org_id, id),
  foreign key (org_id, student_id) references plc.student (org_id, id),
  foreign key (org_id, company_id) references plc.company (org_id, id)
);
create index if not exists plc_offer_student on plc.offer (org_id, student_id, status);
create index if not exists plc_offer_company on plc.offer (org_id, company_id, offered_on desc);
create index if not exists plc_offer_list on plc.offer (org_id, offered_on desc, id desc);
create index if not exists plc_offer_expiry on plc.offer (accept_by) where status = 'issued';
-- one live offer per application
create unique index if not exists plc_offer_one_per_app on plc.offer (org_id, application_id)
  where application_id is not null and status in ('issued', 'accepted', 'joined');

create table if not exists plc.internship (
  id                    bigint generated always as identity primary key,
  org_id                uuid not null references core.organisation(id) on delete cascade,
  student_id            bigint not null,
  company_id            bigint not null,
  offer_id              bigint unique,
  application_id        bigint,
  title                 text not null check (char_length(btrim(title)) between 1 and 150),
  stipend               numeric(12,2) check (stipend is null or stipend between 0 and 1e8),   -- per month, INR
  start_on              date,
  end_on                date,
  status                text not null default 'ongoing' check (status in ('ongoing', 'completed', 'terminated')),
  status_reason         text check (status_reason is null or char_length(status_reason) <= 500),
  mentor                text check (mentor is null or char_length(mentor) <= 150),
  feedback              jsonb check (feedback is null or (jsonb_typeof(feedback) = 'object' and pg_column_size(feedback) <= 6000)),
  feedback_at           timestamptz,
  feedback_by           uuid,
  completion_letter_key text check (completion_letter_key is null or char_length(completion_letter_key) <= 400),
  ppo_offer_id          bigint,
  created_by            uuid,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  check (end_on is null or start_on is null or end_on >= start_on),
  unique (org_id, id),
  foreign key (org_id, student_id) references plc.student (org_id, id),
  foreign key (org_id, company_id) references plc.company (org_id, id),
  foreign key (org_id, offer_id) references plc.offer (org_id, id),
  foreign key (org_id, ppo_offer_id) references plc.offer (org_id, id)
);
create index if not exists plc_internship_org on plc.internship (org_id, status, start_on desc);
create index if not exists plc_internship_student on plc.internship (org_id, student_id);
create index if not exists plc_internship_company on plc.internship (org_id, company_id);
do $$ begin
  alter table plc.offer add constraint plc_offer_internship_fk foreign key (org_id, internship_id) references plc.internship (org_id, id);
exception when duplicate_object then null; end $$;
do $$ begin
  if to_regclass('plc.application') is not null then
    alter table plc.offer add constraint plc_offer_application_fk foreign key (org_id, application_id) references plc.application (org_id, id);
  end if;
exception when duplicate_object then null; end $$;
do $$ begin
  if to_regclass('plc.job') is not null then
    alter table plc.offer add constraint plc_offer_job_fk foreign key (org_id, job_id) references plc.job (org_id, id);
  end if;
exception when duplicate_object then null; end $$;

-- ============================================================ row security
alter table plc.offer enable row level security;
alter table plc.internship enable row level security;
revoke all on plc.offer, plc.internship from public, anon;
grant select on plc.offer, plc.internship to authenticated;
drop policy if exists plc_offer_read on plc.offer;
create policy plc_offer_read on plc.offer for select to authenticated
  using (plc._stu_visible(org_id, student_id));
drop policy if exists plc_offer_fence on plc.offer;
create policy plc_offer_fence on plc.offer as restrictive for all to authenticated
  using (plc._stu_visible(org_id, student_id));
drop policy if exists plc_internship_read on plc.internship;
create policy plc_internship_read on plc.internship for select to authenticated
  using (plc._stu_visible(org_id, student_id));
drop policy if exists plc_internship_fence on plc.internship;
create policy plc_internship_fence on plc.internship as restrictive for all to authenticated
  using (plc._stu_visible(org_id, student_id));

-- the verify token is a capability: only the office (and the student, to share it) need it; recruiters never see it
revoke select on plc.offer from authenticated;
grant select (id, org_id, student_id, company_id, application_id, job_id, internship_id, kind, title, ctc_total, ctc_breakup, location, joining_date,
  offered_on, accept_by, status, source, letter_key, letter_name, policy_id, policy_check, accept_check, decided_at, decided_by, decided_device,
  on_behalf_reason, status_reason, joined_on, verified_at, verified_by, note, created_by, created_at, updated_at) on plc.offer to authenticated;

-- ============================================================ offers: create
-- policy snapshot for an offer about to be issued or accepted (informational at issue; enforced at acceptance)
create or replace function plc._d_snapshot(p_org uuid, p_student bigint, p_ctc numeric, p_kind text, p_exclude bigint)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare pol plc.policy; c record;
begin
  pol := plc.active_policy(p_org);
  select * into c from plc._d_check_set(p_org, coalesce(pol.rules, '{}'::jsonb), p_ctc, p_kind, p_student, p_exclude) limit 1;
  return jsonb_build_object('policy_id', pol.id, 'policy_name', pol.name, 'allowed', c.allowed, 'reason', c.reason, 'tier', c.tier,
    'path', c.path, 'held', c.held, 'current_offer_id', c.current_offer_id, 'at', now());
end $$;

create or replace function plc._d_insert_offer(p_org uuid, p_student bigint, p_company bigint, p_application bigint, p_job bigint,
  p_internship bigint, p_kind text, p_title text, p_ctc numeric, p_breakup jsonb, p_location text, p_joining date, p_offered_on date,
  p_accept_by date, p_source text, p_note text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint; snap jsonb; k text;
begin
  if p_kind not in ('offer', 'ppo', 'internship') then raise exception 'Unknown offer kind' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_title, ''))) = 0 then raise exception 'Give the role or title' using errcode = '22023'; end if;
  if p_ctc is not null and p_ctc < 0 then raise exception 'The CTC cannot be negative' using errcode = '22023'; end if;
  if p_breakup is not null and jsonb_typeof(p_breakup) <> 'object' then raise exception 'The CTC breakup is not valid' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(coalesce(p_breakup, '{}'::jsonb)) loop
    if k not in ('fixed', 'variable', 'joining_bonus', 'retention_bonus', 'stock', 'relocation', 'benefits', 'other') then
      raise exception 'Unknown CTC part %', k using errcode = '22023'; end if;
    if k <> 'benefits' and jsonb_typeof(p_breakup->k) not in ('number', 'null') then raise exception 'CTC part % must be an amount', k using errcode = '22023'; end if;
  end loop;
  snap := plc._d_snapshot(p_org, p_student, p_ctc, p_kind, null);
  insert into plc.offer (org_id, student_id, company_id, application_id, job_id, internship_id, kind, title, ctc_total, ctc_breakup, location,
    joining_date, offered_on, accept_by, source, policy_id, policy_check, note, created_by)
  values (p_org, p_student, p_company, p_application, p_job, p_internship, p_kind, btrim(p_title), p_ctc, coalesce(jsonb_strip_nulls(p_breakup), '{}'::jsonb),
    nullif(btrim(coalesce(p_location, '')), ''), p_joining, coalesce(p_offered_on, (now() at time zone 'Asia/Kolkata')::date), p_accept_by, p_source,
    nullif(snap->>'policy_id', '')::bigint, snap, nullif(btrim(coalesce(p_note, '')), ''), auth.uid())
  returning id into v_id;
  -- the application moves to 'offered' (package C's table; best effort if its status set differs)
  if p_application is not null then
    begin
      execute 'update plc.application set status = ''offered'', status_by = auth.uid(), status_at = now() where org_id = $1 and id = $2 and status not in (''offered'', ''joined'')' using p_org, p_application;
    exception when others then raise warning 'application status not changed: %', sqlerrm;
    end;
  end if;
  perform plc._d_notify_student(p_org, p_student, 'offer_issued', 'offer:' || v_id);
  return v_id;
exception when unique_violation then raise exception 'This application already has a live offer' using errcode = '23505';
end $$;

-- Record an offer. With an application: student, job and company come from it. Without: the office records it (off-campus or a
-- direct PPO) and must give student and company. Caller: tpo_head / coordinator in the student's scope, or an active recruiter of the company.
create or replace function plc.record_offer(p_org uuid, p_application bigint, p_student bigint, p_company bigint, p_kind text, p_title text,
  p_ctc numeric, p_breakup jsonb default '{}'::jsonb, p_location text default null, p_joining date default null,
  p_offered_on date default null, p_accept_by date default null, p_note text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare a jsonb; v_student bigint := p_student; v_company bigint := p_company; v_job bigint; v_title text := p_title; v_kind text := p_kind;
        office boolean; recruiter boolean;
begin
  if p_application is not null then
    if to_regclass('plc.application') is null then raise exception 'Applications are not set up yet'; end if;
    execute 'select jsonb_build_object(''student_id'', a.student_id, ''job_id'', a.job_id, ''company_id'', j.company_id, ''title'', j.title, ''kind'', j.kind)
               from plc.application a join plc.job j on j.org_id = a.org_id and j.id = a.job_id where a.org_id = $1 and a.id = $2'
      into a using p_org, p_application;
    if a is null then raise exception 'Application not found' using errcode = 'P0002'; end if;
    v_student := (a->>'student_id')::bigint; v_company := (a->>'company_id')::bigint; v_job := (a->>'job_id')::bigint;
    v_title := coalesce(nullif(btrim(coalesce(p_title, '')), ''), a->>'title');
    v_kind := coalesce(p_kind, case a->>'kind' when 'internship' then 'internship' when 'ppo_conversion' then 'ppo' else 'offer' end);
  end if;
  if v_student is null or v_company is null then raise exception 'Choose the student and the company' using errcode = '22023'; end if;
  if not exists (select 1 from plc.student where org_id = p_org and id = v_student) then raise exception 'Student not found' using errcode = 'P0002'; end if;
  if not exists (select 1 from plc.company where org_id = p_org and id = v_company) then raise exception 'Company not found' using errcode = 'P0002'; end if;
  office := plc._d_offer_office(p_org, v_student);
  recruiter := not office and p_application is not null and plc._d_is_recruiter(p_org, v_company);
  if not (office or recruiter) then raise exception 'Not allowed' using errcode = '42501'; end if;
  perform plc._d_writable(p_org);
  if p_application is null and char_length(btrim(coalesce(p_note, ''))) < 3 then
    raise exception 'Say where this offer came from (a note is required without a drive application)' using errcode = '22023';
  end if;
  return plc._d_insert_offer(p_org, v_student, v_company, p_application, v_job, null, coalesce(v_kind, 'offer'), v_title, p_ctc, p_breakup,
    p_location, p_joining, p_offered_on, p_accept_by,
    case when recruiter then 'recruiter' when p_application is null and coalesce(v_kind, 'offer') = 'ppo' then 'ppo'
         when p_application is null then 'off_campus' else 'office' end, p_note);
end $$;

-- edit terms of an issued offer (office or the company's recruiter); accepted offers are frozen
create or replace function plc.update_offer(p_offer bigint, p_title text, p_ctc numeric, p_breakup jsonb, p_location text, p_joining date, p_accept_by date, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare o plc.offer;
begin
  select * into o from plc.offer where id = p_offer for update;
  if o.id is null or not (plc._d_offer_office(o.org_id, o.student_id) or plc._d_is_recruiter(o.org_id, o.company_id)) then raise exception 'Not allowed' using errcode = '42501'; end if;
  perform plc._d_writable(o.org_id);
  if o.status <> 'issued' then raise exception 'Only an offer still waiting for the student can be changed' using errcode = '22023'; end if;
  if p_breakup is not null and jsonb_typeof(p_breakup) <> 'object' then raise exception 'The CTC breakup is not valid' using errcode = '22023'; end if;
  update plc.offer set title = coalesce(nullif(btrim(coalesce(p_title, '')), ''), title), ctc_total = p_ctc, ctc_breakup = coalesce(jsonb_strip_nulls(p_breakup), ctc_breakup),
         location = nullif(btrim(coalesce(p_location, '')), ''), joining_date = p_joining, accept_by = p_accept_by,
         note = coalesce(nullif(btrim(coalesce(p_note, '')), ''), note), policy_check = plc._d_snapshot(o.org_id, o.student_id, p_ctc, o.kind, o.id), updated_at = now()
   where id = o.id;
end $$;

-- ============================================================ offers: the student's decision
-- Idempotent: deciding the same way twice returns the current state. Acceptance runs the active policy (this offer itself not
-- counted); a block is returned as an error with the plain reason. The office may decide on the student's behalf with a reason.
create or replace function plc.decide_offer(p_offer bigint, p_accept boolean, p_device text default null, p_on_behalf_reason text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o plc.offer; own boolean; office boolean; chk record; today date := (now() at time zone 'Asia/Kolkata')::date; v_intern bigint; s_status text;
begin
  select * into o from plc.offer where id = p_offer for update;
  if o.id is null then raise exception 'Offer not found' using errcode = 'P0002'; end if;
  -- one decision per student at a time: two offers accepted together must not both pass the policy
  perform 1 from plc.student where org_id = o.org_id and id = o.student_id for update;
  own := coalesce(o.student_id = plc.my_student(o.org_id), false);
  office := not own and plc._d_offer_office(o.org_id, o.student_id);
  if not (own or office) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if office and char_length(btrim(coalesce(p_on_behalf_reason, ''))) < 3 then
    raise exception 'Give the reason for deciding on the student''s behalf' using errcode = '22023';
  end if;
  perform plc._d_writable(o.org_id);
  if (p_accept and o.status in ('accepted', 'joined')) or (not p_accept and o.status = 'declined') then
    return jsonb_build_object('status', o.status, 'unchanged', true);
  end if;
  if o.status <> 'issued' then raise exception 'This offer is %, it can no longer be decided', o.status using errcode = '22023'; end if;
  if o.accept_by is not null and today > o.accept_by then
    raise exception 'The last date to accept was %', to_char(o.accept_by, 'DD Mon YYYY') using errcode = '22023';
  end if;
  if not p_accept then
    update plc.offer set status = 'declined', decided_at = now(), decided_by = auth.uid(), decided_device = left(p_device, 300),
           on_behalf_reason = case when office then btrim(p_on_behalf_reason) end, updated_at = now() where id = o.id;
    perform plc._d_notify_office(o.org_id, 'offer_declined', 'offer:' || o.id);
    return jsonb_build_object('status', 'declined');
  end if;
  select * into chk from plc._d_check_set(o.org_id, coalesce((plc.active_policy(o.org_id)).rules, '{}'::jsonb), o.ctc_total, o.kind, o.student_id, o.id) limit 1;
  if not coalesce(chk.allowed, false) then
    raise exception '%', chk.reason using errcode = 'P0001', hint = 'policy';
  end if;
  update plc.offer set status = 'accepted', decided_at = now(), decided_by = auth.uid(), decided_device = left(p_device, 300),
         on_behalf_reason = case when office then btrim(p_on_behalf_reason) end,
         accept_check = plc._d_snapshot(o.org_id, o.student_id, o.ctc_total, o.kind, o.id), updated_at = now()
   where id = o.id;
  if o.kind = 'internship' then
    insert into plc.internship (org_id, student_id, company_id, offer_id, application_id, title, stipend, start_on, created_by)
    values (o.org_id, o.student_id, o.company_id, o.id, o.application_id, o.title, o.ctc_total, o.joining_date, auth.uid())
    on conflict (offer_id) do nothing returning id into v_intern;
  else
    select status into s_status from plc.student where org_id = o.org_id and id = o.student_id;
    if s_status = 'active' then
      perform plc._d_set_student_status(o.org_id, o.student_id, 'placed', 'Accepted offer #' || o.id);
    end if;
  end if;
  perform plc._d_notify_office(o.org_id, 'offer_accepted', 'offer:' || o.id);
  if to_regprocedure('plc.webhook_event(uuid,text,jsonb)') is not null then
    begin execute 'select plc.webhook_event($1, $2, $3)' using o.org_id, 'offer.accepted', jsonb_build_object('offer_id', o.id, 'student_id', o.student_id, 'company_id', o.company_id);
    exception when others then raise warning 'webhook skipped: %', sqlerrm; end;
  end if;
  return jsonb_build_object('status', 'accepted', 'path', chk.path, 'reason', chk.reason);
end $$;

-- ============================================================ offers: office status changes
-- revoke (issued/accepted), joined (accepted), reneged (accepted). A placed student with no other accepted job offer goes back to active.
create or replace function plc.offer_set_status(p_offer bigint, p_status text, p_reason text default null, p_joined_on date default null)
returns void language plpgsql security definer set search_path = '' as $$
declare o plc.offer; s_status text;
begin
  select * into o from plc.offer where id = p_offer for update;
  if o.id is null or not plc._d_offer_office(o.org_id, o.student_id) then
    -- a recruiter may revoke an offer of its own company with a reason
    if not (o.id is not null and p_status = 'revoked' and plc._d_is_recruiter(o.org_id, o.company_id)) then raise exception 'Not allowed' using errcode = '42501'; end if;
  end if;
  perform plc._d_writable(o.org_id);
  if p_status = 'revoked' and o.status not in ('issued', 'accepted') then raise exception 'Only an open or accepted offer can be revoked' using errcode = '22023';
  elsif p_status = 'joined' and o.status <> 'accepted' then raise exception 'Only an accepted offer can be marked joined' using errcode = '22023';
  elsif p_status = 'reneged' and o.status <> 'accepted' then raise exception 'Only an accepted offer can be marked as not joined' using errcode = '22023';
  elsif p_status not in ('revoked', 'joined', 'reneged') then raise exception 'Unknown status' using errcode = '22023';
  end if;
  if p_status in ('revoked', 'reneged') and char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason' using errcode = '22023'; end if;
  update plc.offer set status = p_status, status_reason = nullif(btrim(coalesce(p_reason, '')), ''),
         joined_on = case when p_status = 'joined' then coalesce(p_joined_on, joining_date, (now() at time zone 'Asia/Kolkata')::date) else joined_on end,
         updated_at = now() where id = o.id;
  if p_status = 'joined' and o.application_id is not null then
    begin execute 'update plc.application set status = ''joined'', status_by = auth.uid(), status_at = now() where org_id = $1 and id = $2' using o.org_id, o.application_id;
    exception when others then raise warning 'application status not changed: %', sqlerrm; end;
  end if;
  if p_status in ('revoked', 'reneged') and o.kind <> 'internship' then
    select status into s_status from plc.student where org_id = o.org_id and id = o.student_id;
    if s_status = 'placed' and not exists (select 1 from plc.offer x where x.org_id = o.org_id and x.student_id = o.student_id and x.id <> o.id
                                              and x.kind <> 'internship' and x.status in ('accepted', 'joined')) then
      perform plc._d_set_student_status(o.org_id, o.student_id, 'active', 'Offer #' || o.id || ' ' || p_status || ': ' || btrim(p_reason));
    end if;
  end if;
  perform plc._d_notify_student(o.org_id, o.student_id, 'offer_' || p_status, 'offer:' || o.id);
end $$;

-- the office has seen the letter / salary proof (salary statistics count only verified offers)
create or replace function plc.offer_verify(p_offer bigint, p_verified boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare o plc.offer;
begin
  select * into o from plc.offer where id = p_offer;
  if o.id is null or not plc._d_offer_office(o.org_id, o.student_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  perform plc._d_writable(o.org_id);
  update plc.offer set verified_at = case when p_verified then now() end, verified_by = case when p_verified then auth.uid() end, updated_at = now() where id = o.id;
end $$;

-- ============================================================ letters (private R2)
create or replace function plc.set_offer_letter(p_offer bigint, p_key text, p_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare o plc.offer; old text;
begin
  select * into o from plc.offer where id = p_offer for update;
  if o.id is null or not (plc._d_offer_office(o.org_id, o.student_id) or plc._d_is_recruiter(o.org_id, o.company_id)) then raise exception 'Not allowed' using errcode = '42501'; end if;
  perform plc._d_writable(o.org_id);
  if p_key is not null and (p_key !~ ('^placement/' || o.org_id::text || '/offer/' || o.id::text || '/[A-Za-z0-9._-]{1,120}$') or p_key like '%..%') then
    raise exception 'File key not valid' using errcode = '22023';
  end if;
  old := o.letter_key;
  update plc.offer set letter_key = p_key, letter_name = left(nullif(btrim(coalesce(p_name, '')), ''), 200), updated_at = now() where id = o.id;
  return case when old is distinct from p_key then old end;   -- caller queues the old file for deletion
end $$;

-- the key for a checked download: office in scope, the student, or the company's recruiter; logs the access
-- signature follows package B's download route: plc.<kind>_key(p_org, p_id)
create or replace function plc.offer_letter_key(p_org uuid, p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare o plc.offer;
begin
  select * into o from plc.offer where id = p_id and org_id = p_org;
  if o.id is null or o.letter_key is null then return null; end if;
  if not (plc._stu_visible(o.org_id, o.student_id) or plc._d_is_recruiter(o.org_id, o.company_id)) then return null; end if;
  if o.student_id is distinct from plc.my_student(o.org_id) then
    perform plc.log_access(o.org_id, 'download', 'offer_letter:' || o.id, coalesce(o.letter_name, 'Offer letter'));
  end if;
  return o.letter_key;
end $$;

create or replace function plc.set_internship_letter(p_internship bigint, p_key text) returns text
language plpgsql security definer set search_path = '' as $$
declare i plc.internship; old text;
begin
  select * into i from plc.internship where id = p_internship for update;
  if i.id is null or not (plc._d_offer_office(i.org_id, i.student_id) or plc._d_is_recruiter(i.org_id, i.company_id)) then raise exception 'Not allowed' using errcode = '42501'; end if;
  perform plc._d_writable(i.org_id);
  if p_key is not null and (p_key !~ ('^placement/' || i.org_id::text || '/internship/' || i.id::text || '/[A-Za-z0-9._-]{1,120}$') or p_key like '%..%') then
    raise exception 'File key not valid' using errcode = '22023';
  end if;
  old := i.completion_letter_key;
  update plc.internship set completion_letter_key = p_key, updated_at = now() where id = i.id;
  return case when old is distinct from p_key then old end;
end $$;

create or replace function plc.internship_letter_key(p_org uuid, p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare i plc.internship;
begin
  select * into i from plc.internship where id = p_id and org_id = p_org;
  if i.id is null or i.completion_letter_key is null then return null; end if;
  if not (plc._stu_visible(i.org_id, i.student_id) or plc._d_is_recruiter(i.org_id, i.company_id)) then return null; end if;
  if i.student_id is distinct from plc.my_student(i.org_id) then
    perform plc.log_access(i.org_id, 'download', 'internship_letter:' || i.id, 'Internship completion letter');
  end if;
  return i.completion_letter_key;
end $$;

-- the token to print on the letter / share (office in scope or the student)
create or replace function plc.offer_verify_token(p_offer bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare o plc.offer;
begin
  select * into o from plc.offer where id = p_offer;
  if o.id is null or not plc._stu_visible(o.org_id, o.student_id) then return null; end if;
  return o.verify_token;
end $$;

-- ============================================================ public verification (anon)
-- Only: student name, institution, company, role, offer date, valid yes/no. No CTC, no contact, no ids. Unknown token = not found.
create or replace function plc.verify_offer_public(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{16,40}$' then return jsonb_build_object('found', false); end if;
  select jsonb_build_object('found', true, 'name', s.full_name, 'institution', org.name, 'company', c.name, 'role', o.title,
           'kind', o.kind, 'offered_on', o.offered_on, 'valid', o.status in ('issued', 'accepted', 'joined'),
           'state', case when o.status in ('issued', 'accepted', 'joined') then 'valid' when o.status = 'expired' then 'expired' else 'withdrawn' end)
    into r
    from plc.offer o join plc.student s on s.id = o.student_id join plc.company c on c.id = o.company_id join core.organisation org on org.id = o.org_id
   where o.verify_token = p_token;
  return coalesce(r, jsonb_build_object('found', false));
end $$;

-- ============================================================ nightly: expire issued offers past their accept-by date
create or replace function plc.expire_offers() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  update plc.offer set status = 'expired', status_reason = 'Not accepted by the last date', updated_at = now()
   where status = 'issued' and accept_by is not null and accept_by < (now() at time zone 'Asia/Kolkata')::date and plc.writable(org_id);
  get diagnostics n = row_count;
  return n;
end $$;

-- ============================================================ internships
-- create or edit an internship by hand (office), e.g. one found off-campus; internships from accepted offers are created automatically
create or replace function plc.save_internship(p_org uuid, p_id bigint, p_student bigint, p_company bigint, p_title text, p_stipend numeric,
  p_start date, p_end date, p_mentor text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare i plc.internship; v_id bigint;
begin
  if p_id is null then
    if not plc._d_offer_office(p_org, p_student) then raise exception 'Not allowed' using errcode = '42501'; end if;
    perform plc._d_writable(p_org);
    if not exists (select 1 from plc.company where org_id = p_org and id = p_company) then raise exception 'Company not found' using errcode = 'P0002'; end if;
    insert into plc.internship (org_id, student_id, company_id, title, stipend, start_on, end_on, mentor, created_by)
    values (p_org, p_student, p_company, btrim(p_title), p_stipend, p_start, p_end, nullif(btrim(coalesce(p_mentor, '')), ''), auth.uid()) returning id into v_id;
    return v_id;
  end if;
  select * into i from plc.internship where id = p_id and org_id = p_org for update;
  if i.id is null or not plc._d_offer_office(p_org, i.student_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  perform plc._d_writable(p_org);
  update plc.internship set title = coalesce(nullif(btrim(coalesce(p_title, '')), ''), title), stipend = p_stipend, start_on = p_start, end_on = p_end,
         mentor = nullif(btrim(coalesce(p_mentor, '')), ''), updated_at = now() where id = i.id;
  return i.id;
end $$;

create or replace function plc.internship_set_status(p_internship bigint, p_status text, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare i plc.internship;
begin
  select * into i from plc.internship where id = p_internship for update;
  if i.id is null or not plc._d_offer_office(i.org_id, i.student_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  perform plc._d_writable(i.org_id);
  if p_status not in ('ongoing', 'completed', 'terminated') then raise exception 'Unknown status' using errcode = '22023'; end if;
  if p_status = 'terminated' and char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason' using errcode = '22023'; end if;
  update plc.internship set status = p_status, status_reason = nullif(btrim(coalesce(p_reason, '')), ''),
         end_on = case when p_status <> 'ongoing' then coalesce(end_on, (now() at time zone 'Asia/Kolkata')::date) else end_on end, updated_at = now()
   where id = i.id;
end $$;

-- company feedback on the intern (recruiter portal form or the office entering it): ratings 1-5 and text
create or replace function plc.internship_feedback(p_internship bigint, p_feedback jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare i plc.internship; k text;
begin
  select * into i from plc.internship where id = p_internship for update;
  if i.id is null or not (plc._d_offer_office(i.org_id, i.student_id) or plc._d_is_recruiter(i.org_id, i.company_id)) then raise exception 'Not allowed' using errcode = '42501'; end if;
  perform plc._d_writable(i.org_id);
  if p_feedback is null or jsonb_typeof(p_feedback) <> 'object' then raise exception 'Feedback not valid' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(p_feedback) loop
    if k in ('technical', 'communication', 'teamwork', 'punctuality', 'overall') then
      if jsonb_typeof(p_feedback->k) <> 'number' or (p_feedback->>k)::numeric not between 1 and 5 then raise exception 'Ratings are 1 to 5' using errcode = '22023'; end if;
    elsif k in ('strengths', 'improve', 'would_hire') then
      if jsonb_typeof(p_feedback->k) not in ('string', 'boolean') or char_length(p_feedback->>k) > 2000 then raise exception 'Feedback text too long' using errcode = '22023'; end if;
    else raise exception 'Unknown feedback field %', k using errcode = '22023';
    end if;
  end loop;
  update plc.internship set feedback = p_feedback, feedback_at = now(), feedback_by = auth.uid(), updated_at = now() where id = i.id;
end $$;

-- PPO from an internship: an offer of kind ppo (the policy applies when the student accepts)
create or replace function plc.convert_ppo(p_internship bigint, p_title text, p_ctc numeric, p_breakup jsonb default '{}'::jsonb,
  p_location text default null, p_joining date default null, p_accept_by date default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare i plc.internship; v_id bigint; recruiter boolean;
begin
  select * into i from plc.internship where id = p_internship for update;
  if i.id is null then raise exception 'Internship not found' using errcode = 'P0002'; end if;
  recruiter := not plc._d_offer_office(i.org_id, i.student_id) and plc._d_is_recruiter(i.org_id, i.company_id);
  if not (recruiter or plc._d_offer_office(i.org_id, i.student_id)) then raise exception 'Not allowed' using errcode = '42501'; end if;
  perform plc._d_writable(i.org_id);
  if i.ppo_offer_id is not null and exists (select 1 from plc.offer where id = i.ppo_offer_id and status in ('issued', 'accepted', 'joined')) then
    raise exception 'This internship already has a pre-placement offer' using errcode = '23505';
  end if;
  v_id := plc._d_insert_offer(i.org_id, i.student_id, i.company_id, null, null, i.id, 'ppo', coalesce(nullif(btrim(coalesce(p_title, '')), ''), i.title),
    p_ctc, p_breakup, p_location, p_joining, null, p_accept_by, case when recruiter then 'recruiter' else 'ppo' end, 'Pre-placement offer from internship #' || i.id);
  update plc.internship set ppo_offer_id = v_id, updated_at = now() where id = i.id;
  return v_id;
end $$;

-- the plan's name for the student's acceptance (same function, accept only)
create or replace function plc.accept_offer(p_offer bigint, p_device text default null, p_on_behalf_reason text default null) returns jsonb
language sql security definer set search_path = '' as $$
  select plc.decide_offer(p_offer, true, p_device, p_on_behalf_reason)
$$;

-- ============================================================ recruiter views (own company only, narrow columns)
create or replace function plc.recruiter_offers(p_org uuid, p_company bigint)
returns table (id bigint, student_name text, programme text, kind text, title text, ctc_total numeric, ctc_breakup jsonb, location text,
  joining_date date, offered_on date, accept_by date, status text, has_letter boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not plc._d_is_recruiter(p_org, p_company) then raise exception 'Not allowed' using errcode = '42501'; end if;
  return query select o.id, s.full_name, s.programme, o.kind, o.title, o.ctc_total, o.ctc_breakup, o.location, o.joining_date, o.offered_on,
         o.accept_by, o.status, o.letter_key is not null
    from plc.offer o join plc.student s on s.id = o.student_id
   where o.org_id = p_org and o.company_id = p_company order by o.offered_on desc, o.id desc limit 500;
end $$;

create or replace function plc.recruiter_internships(p_org uuid, p_company bigint)
returns table (id bigint, student_name text, programme text, title text, stipend numeric, start_on date, end_on date, status text,
  mentor text, feedback jsonb, ppo_offer_id bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not plc._d_is_recruiter(p_org, p_company) then raise exception 'Not allowed' using errcode = '42501'; end if;
  return query select i.id, s.full_name, s.programme, i.title, i.stipend, i.start_on, i.end_on, i.status, i.mentor, i.feedback, i.ppo_offer_id
    from plc.internship i join plc.student s on s.id = i.student_id
   where i.org_id = p_org and i.company_id = p_company order by i.start_on desc nulls last, i.id desc limit 500;
end $$;

-- ============================================================ list for the office screen (one query, paged)
create or replace function plc.offer_list(p_org uuid, p_status text default null, p_kind text default null, p_company bigint default null,
  p_q text default null, p_batch integer default null, p_limit integer default 50, p_offset integer default 0)
returns table (id bigint, student_id bigint, full_name text, roll_number text, programme text, batch_year smallint, company_id bigint, company text,
  kind text, title text, ctc_total numeric, offered_on date, accept_by date, status text, verified boolean, has_letter boolean, policy_ok boolean, total bigint)
language sql stable security definer set search_path = '' as $$
  select o.id, s.id, s.full_name, s.roll_number, s.programme, s.batch_year, c.id, c.name, o.kind, o.title, o.ctc_total, o.offered_on, o.accept_by, o.status,
         o.verified_at is not null, o.letter_key is not null, coalesce((o.policy_check->>'allowed')::boolean, true), count(*) over ()
    from plc.offer o join plc.student s on s.id = o.student_id join plc.company c on c.id = o.company_id
   where o.org_id = p_org and plc._stu_scope_ok(p_org, s.campus, s.department, s.programme)
     and (p_status is null or o.status = p_status) and (p_kind is null or o.kind = p_kind) and (p_company is null or o.company_id = p_company)
     and (p_batch is null or s.batch_year = p_batch)
     and (p_q is null or s.full_name ilike '%' || p_q || '%' or s.roll_number ilike '%' || p_q || '%' or c.name ilike '%' || p_q || '%')
   order by o.offered_on desc, o.id desc
   limit greatest(1, least(coalesce(p_limit, 50), 200)) offset greatest(0, coalesce(p_offset, 0))
$$;

-- ============================================================ grants and cron
revoke all on function plc._d_is_recruiter(uuid, bigint), plc._d_token(),
  plc._d_snapshot(uuid, bigint, numeric, text, bigint),
  plc._d_insert_offer(uuid, bigint, bigint, bigint, bigint, bigint, text, text, numeric, jsonb, text, date, date, date, text, text),
  plc.expire_offers() from public, anon, authenticated;
grant execute on function plc._d_token() to service_role;
revoke all on function plc.record_offer(uuid, bigint, bigint, bigint, text, text, numeric, jsonb, text, date, date, date, text),
  plc.update_offer(bigint, text, numeric, jsonb, text, date, date, text), plc.decide_offer(bigint, boolean, text, text),
  plc.offer_set_status(bigint, text, text, date), plc.offer_verify(bigint, boolean), plc.set_offer_letter(bigint, text, text),
  plc.offer_letter_key(uuid, bigint), plc.set_internship_letter(bigint, text), plc.internship_letter_key(uuid, bigint), plc.offer_verify_token(bigint),
  plc.save_internship(uuid, bigint, bigint, bigint, text, numeric, date, date, text), plc.internship_set_status(bigint, text, text),
  plc.internship_feedback(bigint, jsonb), plc.convert_ppo(bigint, text, numeric, jsonb, text, date, date),
  plc.offer_list(uuid, text, text, bigint, text, integer, integer, integer), plc.verify_offer_public(text),
  plc.accept_offer(bigint, text, text), plc.recruiter_offers(uuid, bigint), plc.recruiter_internships(uuid, bigint) from public, anon;
grant execute on function plc.record_offer(uuid, bigint, bigint, bigint, text, text, numeric, jsonb, text, date, date, date, text),
  plc.update_offer(bigint, text, numeric, jsonb, text, date, date, text), plc.decide_offer(bigint, boolean, text, text),
  plc.offer_set_status(bigint, text, text, date), plc.offer_verify(bigint, boolean), plc.set_offer_letter(bigint, text, text),
  plc.offer_letter_key(uuid, bigint), plc.set_internship_letter(bigint, text), plc.internship_letter_key(uuid, bigint), plc.offer_verify_token(bigint),
  plc.save_internship(uuid, bigint, bigint, bigint, text, numeric, date, date, text), plc.internship_set_status(bigint, text, text),
  plc.internship_feedback(bigint, jsonb), plc.convert_ppo(bigint, text, numeric, jsonb, text, date, date),
  plc.offer_list(uuid, text, text, bigint, text, integer, integer, integer),
  plc.accept_offer(bigint, text, text), plc.recruiter_offers(uuid, bigint), plc.recruiter_internships(uuid, bigint) to authenticated;
-- the public /v page calls this with the service role (anon has no usage on schema plc)
grant execute on function plc.verify_offer_public(text) to service_role;

do $$ begin
  perform cron.unschedule('plc-offer-expiry') where exists (select 1 from cron.job where jobname = 'plc-offer-expiry');
  perform cron.schedule('plc-offer-expiry', '35 18 * * *', 'select plc.expire_offers()');
exception when others then raise warning 'pg_cron schedule skipped: %', sqlerrm;
end $$;

notify pgrst, 'reload schema';
commit;

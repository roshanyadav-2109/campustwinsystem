-- Eternity HR, leftovers (migration 0287): employee photo, plan gating of recruitment and appraisal,
-- the candidate's own offer page (single-use link), erase confirmation, internal job board,
-- candidate status page (uniform answers), and the data-protection page (what is stored, retention,
-- an employee's own data as a download, logged).
-- Idempotent: safe to run twice. Existing functions replaced here were taken from the LIVE definitions first.

begin;

-- ============================================================ 1. employee photo
-- The file sits in private storage (hr/<org>/<employee>/photo-...); only its key is kept on the
-- employee row. A person sets their own photo, HR sets anyone's. Returns the key it replaced so
-- the app can delete the old file.
create or replace function hr.set_photo(p_employee bigint, p_key text) returns text
language plpgsql security definer set search_path = '' as $$
declare e hr.employee; v_old text;
begin
  select * into e from hr.employee where id = p_employee for update;
  if not found then raise exception 'Employee not found'; end if;
  if not (coalesce(e.id = hr.my_employee(e.org_id), false) or hr.can_edit_records(e.org_id)) then
    raise exception 'You cannot change this photo';
  end if;
  if p_key is not null and (p_key !~ '^[A-Za-z0-9/._-]+$' or p_key ~ '\.\.'
                            or p_key not like 'hr/' || e.org_id::text || '/' || e.id::text || '/photo-%' or char_length(p_key) > 300) then
    raise exception 'That photo does not belong here';
  end if;
  v_old := e.photo_key;
  update hr.employee set photo_key = p_key where id = e.id;
  return v_old;
end $$;

-- ============================================================ 2. plan gating
-- Recruitment and appraisal are on the top plan. A trial has everything (so it can be tried), and an
-- organisation with no plan recorded is not restricted. Only creating new posts, requisitions and
-- cycles is stopped; what already exists stays readable.
create or replace function hr.module_on(p_org uuid, p_module text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare s core.subscription; f jsonb;
begin
  s := hr._sub(p_org);
  if s.id is null then return true; end if;
  if s.status = 'trial' then return true; end if;
  select p.features into f from core.plan p where p.id = s.plan_id;
  if f is null or not (f ? 'modules') then return true; end if;
  return coalesce((f -> 'modules') ? p_module, false);
end $$;

create or replace function hr.module_gate() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_mod text := tg_argv[0];
begin
  if hr.is_platform_owner() or hr.module_on(new.org_id, v_mod) then return new; end if;
  raise exception '% is part of the HR + Payroll + Hiring and appraisal plan. Ask the account owner to change the plan.',
    case v_mod when 'recruitment' then 'Recruitment' else 'Appraisal' end using errcode = 'P0001';
end $$;
drop trigger if exists module_gate on hr.requisition;
create trigger module_gate before insert on hr.requisition for each row execute function hr.module_gate('recruitment');
drop trigger if exists module_gate on hr.opening;
create trigger module_gate before insert on hr.opening for each row execute function hr.module_gate('recruitment');
drop trigger if exists module_gate on hr.review_cycle;
create trigger module_gate before insert on hr.review_cycle for each row execute function hr.module_gate('appraisal');

-- The public careers address works only while recruitment is on the plan (LIVE definition plus that test).
create or replace function hr._careers_org(p_sub text) returns uuid
language sql stable security definer set search_path = '' as $$
  select s.org_id from hr.settings s join core.organisation o on o.id = s.org_id
   where lower(s.sub_address) = lower(p_sub) and o.status = 'active' and hr.subscribed(s.org_id) and hr.writable(s.org_id)
     and coalesce((select rs.careers_enabled from hr.recruit_settings rs where rs.org_id = s.org_id), true)
     and hr.module_on(s.org_id, 'recruitment')
$$;

-- The organisation behind a public address, for the candidate's own pages (offer, status). These work
-- even when the careers page itself is switched off.
create or replace function hr._sub_org(p_sub text) returns uuid
language sql stable security definer set search_path = '' as $$
  select s.org_id from hr.settings s join core.organisation o on o.id = s.org_id
   where lower(s.sub_address) = lower(p_sub) and o.status = 'active' and hr.subscribed(s.org_id)
$$;

-- ============================================================ 3. the candidate's offer page
create table if not exists hr.offer_link (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  offer_id       bigint not null,
  token_hash     text not null unique,
  expires_at     timestamptz not null,
  first_viewed_at timestamptz,
  used_at        timestamptz,
  decision       text check (decision is null or decision in ('accepted', 'declined')),
  typed_name     text check (typed_name is null or char_length(typed_name) <= 150),
  decided_ip_hash text,
  failed_tries   integer not null default 0,
  created_by     uuid default auth.uid(),
  created_at     timestamptz not null default now(),
  foreign key (org_id, offer_id) references hr.offer (org_id, id) on delete cascade
);
create index if not exists offer_link_offer on hr.offer_link (offer_id);
alter table hr.offer_link enable row level security;
drop policy if exists offer_link_read on hr.offer_link;
create policy offer_link_read on hr.offer_link for select to authenticated using (hr.can_edit_records(org_id));
select hr.attach_write_guard('hr.offer_link');
-- No audit trigger on purpose: it would copy the link's hash into the access log.

-- HR makes the link; the token is shown once, only its hash is kept. A new link ends the earlier ones.
create or replace function hr.create_offer_link(p_offer bigint, p_days integer default 7) returns text
language plpgsql security definer set search_path = '' as $$
declare o hr.offer; v_exp timestamptz; v_token text;
begin
  select * into o from hr.offer where id = p_offer for update;
  if not found or not hr.can_edit_records(o.org_id) then raise exception 'You cannot share this offer'; end if;
  if o.status <> 'issued' then raise exception 'Only an offer that is waiting for the candidate can be shared'; end if;
  if p_days is null or p_days < 1 or p_days > 30 then raise exception 'Choose 1 to 30 days'; end if;
  v_exp := now() + make_interval(days => p_days);
  if o.valid_till is not null then
    v_exp := least(v_exp, ((o.valid_till + 1)::timestamp at time zone 'Asia/Kolkata'));
    if v_exp <= now() then raise exception 'The last date to accept has passed'; end if;
  end if;
  update hr.offer_link set expires_at = now() where offer_id = o.id and used_at is null and expires_at > now();
  v_token := encode(extensions.gen_random_bytes(24), 'hex');
  insert into hr.offer_link (org_id, offer_id, token_hash, expires_at)
  values (o.org_id, o.id, encode(extensions.digest(v_token, 'sha256'), 'hex'), v_exp);
  perform hr.log_event(o.org_id, 'change', 'shared', 'offer', o.id::text, o.number, null, jsonb_build_object('expires_at', v_exp));
  return v_token;
end $$;

create or replace function hr.revoke_offer_links(p_offer bigint) returns integer
language plpgsql security definer set search_path = '' as $$
declare o hr.offer; n int;
begin
  select * into o from hr.offer where id = p_offer;
  if not found or not hr.can_edit_records(o.org_id) then raise exception 'You cannot change this offer'; end if;
  update hr.offer_link set expires_at = now() where offer_id = o.id and used_at is null and expires_at > now();
  get diagnostics n = row_count;
  return n;
end $$;

-- What the candidate sees. Every wrong, expired or foreign link gives the same answer.
create or replace function hr.public_offer_view(p_sub text, p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := hr._sub_org(p_sub); l hr.offer_link; o hr.offer; ap hr.applicant; s hr.settings; v_name text;
begin
  if v_org is null or p_token is null or p_token !~ '^[0-9a-f]{48}$' then return jsonb_build_object('ok', false); end if;
  select * into l from hr.offer_link where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and org_id = v_org;
  if not found then return jsonb_build_object('ok', false); end if;
  select * into o from hr.offer where id = l.offer_id;
  select * into s from hr.settings where org_id = v_org;
  v_name := coalesce(s.brand_name, (select c.name from core.organisation c where c.id = v_org));
  if l.used_at is not null then
    return jsonb_build_object('ok', true, 'decided', l.decision, 'org_name', v_name, 'number', o.number,
      'colour', coalesce(s.colour, '#1f2937'), 'has_logo', s.logo_data is not null, 'logo_version', coalesce(s.logo_version, 0), 'sub', s.sub_address);
  end if;
  if l.expires_at <= now() or o.status <> 'issued' then return jsonb_build_object('ok', false); end if;
  select * into ap from hr.applicant where id = (select a.applicant_id from hr.application a where a.id = o.application_id);
  update hr.offer_link set first_viewed_at = coalesce(first_viewed_at, now()) where id = l.id;
  return jsonb_build_object('ok', true, 'decided', null, 'org_name', v_name, 'number', o.number, 'subject', o.subject, 'body', o.body,
    'joining_on', o.joining_on, 'valid_till', o.valid_till, 'expires_at', l.expires_at, 'candidate', ap.full_name,
    'colour', coalesce(s.colour, '#1f2937'), 'has_logo', s.logo_data is not null, 'logo_version', coalesce(s.logo_version, 0), 'sub', s.sub_address);
end $$;

-- The candidate's answer. The typed name must match the name on the letter. One answer ends the link.
create or replace function hr.public_offer_decide(p_sub text, p_token text, p_decision text, p_name text, p_ip text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := hr._sub_org(p_sub); l hr.offer_link; o hr.offer; ap hr.applicant;
  v_norm text := regexp_replace(lower(btrim(coalesce(p_name, ''))), '\s+', ' ', 'g');
begin
  if v_org is null or p_token is null or p_token !~ '^[0-9a-f]{48}$' or p_decision not in ('accepted', 'declined') then
    return jsonb_build_object('ok', false, 'error', 'This link is no longer valid.');
  end if;
  select * into l from hr.offer_link where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and org_id = v_org for update;
  if not found or l.used_at is not null or l.expires_at <= now() then return jsonb_build_object('ok', false, 'error', 'This link is no longer valid.'); end if;
  if l.failed_tries >= 8 then return jsonb_build_object('ok', false, 'error', 'Too many tries. Please contact the organisation.'); end if;
  select * into o from hr.offer where id = l.offer_id for update;
  if o.status <> 'issued' then return jsonb_build_object('ok', false, 'error', 'This link is no longer valid.'); end if;
  select * into ap from hr.applicant where id = (select a.applicant_id from hr.application a where a.id = o.application_id);
  if v_norm = '' or v_norm <> regexp_replace(lower(btrim(ap.full_name)), '\s+', ' ', 'g') then
    update hr.offer_link set failed_tries = failed_tries + 1 where id = l.id;
    return jsonb_build_object('ok', false, 'error', 'The name does not match the name on the letter. Type it exactly as it is written.');
  end if;
  if not hr.writable(v_org) then return jsonb_build_object('ok', false, 'error', 'This cannot be answered right now. Please contact the organisation.'); end if;
  if exists (select 1 from hr.application a where a.id = o.application_id and a.stage = 'hired') then
    return jsonb_build_object('ok', false, 'error', 'This link is no longer valid.');
  end if;
  update hr.offer set status = p_decision, decided_on = hr.today() where id = o.id;
  if p_decision = 'declined' then
    update hr.application set stage = 'withdrawn', stage_changed_at = now(), reject_reason = 'Declined the offer' where id = o.application_id;
  end if;
  update hr.offer_link set used_at = now(), decision = p_decision, typed_name = left(btrim(p_name), 150),
         decided_ip_hash = case when nullif(p_ip, '') is not null then encode(extensions.digest(p_ip || ':' || v_org::text, 'sha256'), 'hex') end
   where id = l.id;
  perform hr.log_event(v_org, 'change', p_decision, 'offer', o.id::text, o.number,
                       null, jsonb_build_object('by', 'candidate, typed name', 'ip_hash_kept', nullif(p_ip, '') is not null));
  return jsonb_build_object('ok', true, 'decision', p_decision);
end $$;

-- ============================================================ 4. erase with confirmation
create or replace function hr.erase_applicant_confirmed(p_applicant bigint, p_confirm text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if upper(btrim(coalesce(p_confirm, ''))) <> 'ERASE' then raise exception 'Type ERASE to confirm'; end if;
  perform hr.erase_applicant(p_applicant);
end $$;

-- ============================================================ 5. internal job board
do $s$
declare c text;
begin
  select conname into c from pg_constraint where conrelid = 'hr.applicant'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%walk_in%';
  if c is not null then execute format('alter table hr.applicant drop constraint %I', c); end if;
  if not exists (select 1 from pg_constraint where conrelid = 'hr.applicant'::regclass and conname = 'applicant_source_check2') then
    alter table hr.applicant add constraint applicant_source_check2
      check (source in ('careers', 'referral', 'walk_in', 'agency', 'other', 'internal'));
  end if;
end $s$;

-- The person's own address for matching their internal applications.
create or replace function hr._my_email(p_org uuid) returns text
language sql stable security definer set search_path = '' as $$
  select lower(coalesce(nullif(btrim(e.email), ''), nullif(btrim(e.personal_email), '')))
    from hr.employee e where e.id = hr.my_employee(p_org)
$$;

-- Open posts, public or not, with this employee's own application against each.
create or replace function hr.internal_openings(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_email text;
begin
  if hr.my_employee(p_org) is null or not hr.module_on(p_org, 'recruitment') then return '[]'::jsonb; end if;
  v_email := hr._my_email(p_org);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', op.id, 'title', op.title, 'department', d.name, 'location', l.name, 'type', op.employment_type,
        'closes_on', op.closes_on, 'description', op.description, 'requirements', op.requirements, 'public', op.is_public,
        'my_stage', (select a.stage from hr.application a join hr.applicant ap on ap.id = a.applicant_id
                      where a.opening_id = op.id and v_email is not null and lower(ap.email) = v_email)) order by op.created_at desc)
      from hr.opening op
      left join hr.department d on d.org_id = op.org_id and d.id = op.department_id
      left join hr.location l on l.org_id = op.org_id and l.id = op.location_id
     where op.org_id = p_org and op.status = 'open' and (op.closes_on is null or op.closes_on >= hr.today())), '[]'::jsonb);
end $$;

create or replace function hr.apply_internal(p_opening bigint, p_cover text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare op hr.opening; e hr.employee; v_emp bigint; v_email text; v_ap bigint; v_app bigint;
begin
  select * into op from hr.opening where id = p_opening;
  if not found or op.status <> 'open' or (op.closes_on is not null and op.closes_on < hr.today()) then raise exception 'This post is not open'; end if;
  v_emp := hr.my_employee(op.org_id);
  if v_emp is null then raise exception 'Only current employees can apply here'; end if;
  if not hr.module_on(op.org_id, 'recruitment') then raise exception 'Recruitment is not part of this organisation''s plan'; end if;
  if char_length(coalesce(p_cover, '')) > 2000 then raise exception 'The note is too long'; end if;
  select * into e from hr.employee where id = v_emp;
  v_email := hr._my_email(op.org_id);
  if v_email is null then raise exception 'Add your email address in My profile before applying'; end if;
  select id into v_ap from hr.applicant where org_id = op.org_id and lower(email) = v_email;
  if v_ap is null then
    insert into hr.applicant (org_id, full_name, email, phone, source, consent_at, consent_text)
    values (op.org_id, left(btrim(e.full_name), 150), v_email, left(nullif(btrim(e.phone), ''), 20), 'internal', now(),
            'Internal application by a current employee. The details are taken from the employee record.')
    returning id into v_ap;
  end if;
  begin
    insert into hr.application (org_id, opening_id, applicant_id, cover_note)
    values (op.org_id, op.id, v_ap, nullif(btrim(p_cover), '')) returning id into v_app;
  exception when unique_violation then
    raise exception 'You have already applied for this post';
  end;
  return v_app;
end $$;

-- ============================================================ 6. candidate status page
alter table hr.application add column if not exists status_ref text;

create or replace function hr._new_ref() returns text
language sql volatile set search_path = '' as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + (get_byte(b, i) % 32), 1), '')
    from (select extensions.gen_random_bytes(10) as b) x, generate_series(0, 9) i
$$;
update hr.application set status_ref = hr._new_ref() where status_ref is null;
alter table hr.application alter column status_ref set default hr._new_ref();
create unique index if not exists application_status_ref on hr.application (org_id, status_ref);

create table if not exists hr.status_attempt (
  id      bigint generated always as identity primary key,
  org_id  uuid not null references core.organisation(id) on delete cascade,
  ip_hash text not null,
  at      timestamptz not null default now()
);
create index if not exists status_attempt_ip on hr.status_attempt (org_id, ip_hash, at desc);
create index if not exists status_attempt_at on hr.status_attempt (at);
alter table hr.status_attempt enable row level security;

-- The reference shown to a person after they apply. A new application gets its own; when the person
-- had applied already (no application id), a random look-alike is returned, so the screens are the same.
create or replace function hr.apply_ref(p_application bigint default null) returns text
language sql security definer set search_path = '' as $$
  select coalesce((select a.status_ref from hr.application a where a.id = p_application), hr._new_ref())
$$;

-- Status needs the email and the reference together. A wrong pair, an unknown address and an address
-- that never applied all give the same answer.
create or replace function hr.public_status(p_sub text, p_email text, p_ref text, p_ip text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := hr._sub_org(p_sub); v_hash text; r record; v_label text;
begin
  if v_org is null then return jsonb_build_object('found', false); end if;
  delete from hr.status_attempt where at < now() - interval '2 days' and org_id = v_org;
  v_hash := encode(extensions.digest(coalesce(nullif(p_ip, ''), 'unknown') || ':' || v_org::text || ':' || current_date::text, 'sha256'), 'hex');
  if (select count(*) from hr.status_attempt a where a.org_id = v_org and a.ip_hash = v_hash and a.at > now() - interval '1 hour') >= 10
     or (select count(*) from hr.status_attempt a where a.org_id = v_org and a.at > now() - interval '1 hour') >= 600 then
    return jsonb_build_object('found', false, 'limited', true);
  end if;
  insert into hr.status_attempt (org_id, ip_hash) values (v_org, v_hash);
  if p_ref is null or char_length(p_ref) > 20 or p_email is null or char_length(p_email) > 220 then return jsonb_build_object('found', false); end if;
  select a.stage, a.created_at, a.stage_changed_at, op.title into r
    from hr.application a join hr.applicant ap on ap.id = a.applicant_id and ap.org_id = a.org_id
    join hr.opening op on op.id = a.opening_id and op.org_id = a.org_id
   where a.org_id = v_org and a.status_ref = upper(btrim(p_ref)) and lower(ap.email) = lower(btrim(p_email));
  if not found then return jsonb_build_object('found', false); end if;
  v_label := case r.stage
    when 'applied' then 'Received' when 'screening' then 'Under review' when 'shortlisted' then 'Under review' when 'interview' then 'Interview stage'
    when 'selected' then 'Selected. The organisation will contact you.' when 'offered' then 'Selected. The organisation will contact you.'
    when 'hired' then 'Joined' when 'rejected' then 'Not taken forward this time' when 'withdrawn' then 'Withdrawn' else 'Received' end;
  return jsonb_build_object('found', true, 'post', r.title, 'applied_on', (r.created_at at time zone 'Asia/Kolkata')::date,
                            'status', v_label, 'updated_on', (r.stage_changed_at at time zone 'Asia/Kolkata')::date);
end $$;

do $cron$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin perform cron.unschedule('hr-status-purge'); exception when others then null; end;
    perform cron.schedule('hr-status-purge', '50 20 * * *', 'delete from hr.status_attempt where at < now() - interval ''2 days'';');
  end if;
end $cron$;

-- ============================================================ 7. data protection
-- Counts of what is kept, for HR.
create or replace function hr.data_inventory(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (hr.can_edit_records(p_org) or hr.has_role(p_org, 'owner')) then raise exception 'Only HR and the owner can see this'; end if;
  return jsonb_build_object(
    'employees_current', (select count(*) from hr.employee where org_id = p_org and status <> 'left'),
    'employees_former', (select count(*) from hr.employee where org_id = p_org and status = 'left'),
    'documents', (select count(*) from hr.document where org_id = p_org),
    'letters', (select count(*) from hr.letter where org_id = p_org),
    'family', (select count(*) from hr.family_member where org_id = p_org),
    'qualifications', (select count(*) from hr.qualification where org_id = p_org),
    'service_events', (select count(*) from hr.service_event where org_id = p_org),
    'payslips', (select count(*) from hr.payslip where org_id = p_org),
    'leave_requests', (select count(*) from hr.leave_request where org_id = p_org),
    'applicants', (select count(*) from hr.applicant where org_id = p_org),
    'applications', (select count(*) from hr.application where org_id = p_org),
    'with_photo', (select count(*) from hr.employee where org_id = p_org and photo_key is not null),
    'retention_months', coalesce((select retention_months from hr.recruit_settings where org_id = p_org), 12));
end $$;

create or replace function hr.set_candidate_retention(p_org uuid, p_months integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not hr.can_edit_records(p_org) then raise exception 'Only HR can change retention'; end if;
  if p_months is null or p_months < 1 or p_months > 120 then raise exception 'Keep candidates for 1 to 120 months'; end if;
  insert into hr.recruit_settings (org_id, retention_months) values (p_org, p_months)
  on conflict (org_id) do update set retention_months = excluded.retention_months, updated_at = now();
end $$;

-- One person's own data (the right to access), as one document. The person themselves or HR may ask;
-- every export is written to the access log. Pay is included only where the caller may see pay.
create or replace function hr.employee_data_export(p_employee bigint, p_format text default 'json') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e hr.employee; v_self boolean; v_pay boolean; v_out jsonb; v_withheld jsonb := '[]'::jsonb;
begin
  select * into e from hr.employee where id = p_employee;
  if not found then raise exception 'Employee not found'; end if;
  v_self := coalesce(e.id = hr.my_employee(e.org_id), false);
  if not (v_self or hr.can_edit_records(e.org_id)) then raise exception 'You cannot export this person''s data'; end if;
  v_pay := hr.can_see_pay(e.org_id, e.id);
  if not v_pay then v_withheld := jsonb_build_array('payslips', 'loans', 'tax_declarations'); end if;
  v_out := jsonb_build_object(
    'about', jsonb_build_object('organisation', (select c.name from core.organisation c where c.id = e.org_id),
                                'generated_at', now(), 'note', 'Statutory numbers (PAN, bank account, IFSC) appear in masked form. Files such as documents are listed, not included.'),
    'employee', to_jsonb(e) - 'org_id' - 'user_id' - 'photo_key',
    'personal', (select to_jsonb(p) - 'org_id' from hr.employee_private p where p.employee_id = e.id),
    'family', (select coalesce(jsonb_agg(to_jsonb(x) - 'org_id' order by x.id), '[]') from hr.family_member x where x.employee_id = e.id),
    'qualifications', (select coalesce(jsonb_agg(to_jsonb(x) - 'org_id' order by x.id), '[]') from hr.qualification x where x.employee_id = e.id),
    'past_employment', (select coalesce(jsonb_agg(to_jsonb(x) - 'org_id' order by x.id), '[]') from hr.past_employment x where x.employee_id = e.id),
    'service_book', (select coalesce(jsonb_agg(to_jsonb(x) - 'org_id' - 'created_by' order by x.effective_on, x.id), '[]') from hr.service_event x where x.employee_id = e.id),
    'documents', (select coalesce(jsonb_agg(to_jsonb(x) - 'org_id' - 'storage_key' - 'uploaded_by' - 'verified_by' order by x.id), '[]') from hr.document x where x.employee_id = e.id),
    'letters', (select coalesce(jsonb_agg(to_jsonb(x) - 'org_id' - 'issued_by' order by x.id), '[]') from hr.letter x where x.employee_id = e.id),
    'leave_requests', (select coalesce(jsonb_agg(to_jsonb(x) - 'org_id' - 'decided_by' order by x.id), '[]') from hr.leave_request x where x.employee_id = e.id),
    'leave_ledger', (select coalesce(jsonb_agg(to_jsonb(x) - 'org_id' - 'created_by' order by x.id), '[]') from hr.leave_ledger x where x.employee_id = e.id),
    'attendance', (select coalesce(jsonb_agg(to_jsonb(x) - 'org_id' - 'updated_by' order by x.day), '[]') from hr.attendance x where x.employee_id = e.id and x.day >= hr.today() - 800),
    'training', (select coalesce(jsonb_agg(to_jsonb(x) - 'org_id' - 'certificate_key' - 'created_by' - 'verified_by' order by x.id), '[]') from hr.training x where x.employee_id = e.id),
    'appraisals', (select coalesce(jsonb_agg(jsonb_build_object('cycle_id', x.cycle_id, 'status', x.status, 'self_rating', x.self_rating, 'self_comment', x.self_comment,
                     'final_rating', x.final_rating, 'final_comment', x.final_comment) order by x.id), '[]') from hr.review x where x.employee_id = e.id),
    'claims', (select coalesce(jsonb_agg(to_jsonb(x) - 'org_id' - 'l1_by' - 'l2_by' - 'rejected_by' - 'queued_by' - 'otp_ids' order by x.id), '[]') from hr.claim x where x.employee_id = e.id),
    'payslips', case when v_pay then (select coalesce(jsonb_agg(jsonb_build_object('month', x.month, 'gross', x.gross_pay, 'deductions', x.total_deduction, 'net', x.net_pay, 'paid_days', x.paid_days) order by x.month), '[]')
                                        from hr.payslip x where x.employee_id = e.id) end,
    'loans', case when v_pay then (select coalesce(jsonb_agg(to_jsonb(x) - 'org_id' - 'requested_by' - 'sanctioned_by' order by x.id), '[]') from hr.loan x where x.employee_id = e.id) end,
    'tax_declarations', case when v_pay then (select coalesce(jsonb_agg(to_jsonb(x) - 'org_id' order by x.id), '[]') from hr.tax_declaration x where x.employee_id = e.id) end,
    'who_opened_private_details', (select coalesce(jsonb_agg(jsonb_build_object('what', x.what, 'at', x.at) order by x.id desc), '[]')
                                    from (select * from hr.private_access_log where employee_id = e.id order by id desc limit 200) x),
    'withheld', v_withheld);
  perform hr.log_event(e.org_id, 'export', 'exported', 'employee_data', e.id::text, e.full_name, null,
                       jsonb_build_object('format', left(coalesce(p_format, 'json'), 8), 'by', case when v_self then 'the person' else 'HR' end));
  return v_out;
end $$;

-- ============================================================ grants
revoke all on hr.offer_link, hr.status_attempt from public, anon, authenticated;
grant select on hr.offer_link to authenticated;
grant all on hr.offer_link, hr.status_attempt to service_role;
grant usage, select on all sequences in schema hr to authenticated, service_role;

revoke all on function
  hr.set_photo(bigint, text), hr.module_on(uuid, text), hr.module_gate(), hr._careers_org(text), hr._sub_org(text),
  hr.create_offer_link(bigint, integer), hr.revoke_offer_links(bigint), hr.public_offer_view(text, text),
  hr.public_offer_decide(text, text, text, text, text), hr.erase_applicant_confirmed(bigint, text), hr._my_email(uuid),
  hr.internal_openings(uuid), hr.apply_internal(bigint, text), hr._new_ref(), hr.apply_ref(bigint), hr.public_status(text, text, text, text),
  hr.data_inventory(uuid), hr.set_candidate_retention(uuid, integer), hr.employee_data_export(bigint, text)
  from public, anon, authenticated;
grant execute on function
  hr.set_photo(bigint, text), hr.module_on(uuid, text), hr.create_offer_link(bigint, integer), hr.revoke_offer_links(bigint),
  hr.erase_applicant_confirmed(bigint, text), hr.internal_openings(uuid), hr.apply_internal(bigint, text),
  hr.data_inventory(uuid), hr.set_candidate_retention(uuid, integer), hr.employee_data_export(bigint, text)
  to authenticated, service_role;
grant execute on function
  hr._careers_org(text), hr._sub_org(text), hr.public_offer_view(text, text), hr.public_offer_decide(text, text, text, text, text),
  hr.apply_ref(bigint), hr.public_status(text, text, text, text), hr.module_gate(), hr._my_email(uuid), hr._new_ref() to service_role;
-- the triggers call these as the signed-in person
grant execute on function hr.module_gate(), hr._new_ref() to authenticated;

commit;

notify pgrst, 'reload schema';

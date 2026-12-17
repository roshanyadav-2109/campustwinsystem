-- Eternity Admissions, package C part 2 (1044): documents, the verification checklist, form versions, and the application fee
-- through Finance. Needs 1040-1043 and Finance (0864). Idempotent. Self-test: scripts/test-1044.sql.
--   * DOCUMENT CHECKLIST: what an application must carry = the form's own document list + the head's rules by programme and category
--     (adm.doc_rule: programme or all, category or all, "PwD" for applicants with a disability; needed or optional; original to be seen).
--   * UPLOADS: the files sit in the existing file store (bucket eternity-files, folder of the store "admissions", keys
--     admissions/<org>/app/<application>/<random>.<ext>), uploaded by the browser to a short signed link and opened through short signed
--     links (src/core/file-token.ts) made after these checks. The database accepts only keys under the application's own folder.
--     An applicant uploads while the application is a draft, sent, returned or being checked; the office (verifier, head) can add a file
--     it was handed. A new file for the same document replaces the earlier one (kept, marked replaced).
--   * VERIFICATION: a verifier approves or returns each document (a note for the applicant is needed to return it), ticks "original
--     seen", and may set a "valid until" date (income, caste certificates). docs_ok on the application says every needed document is
--     approved.
--   * FORM VERSIONS: every save of a form keeps a numbered copy (adm.form_version); an application remembers the version it was sent on.
--   * APPLICATION FEE THROUGH FINANCE: the money is taken by the institution's own gateway set up in Eternity Finance (Fees, Gateways;
--     the built-in test gateway in the demo). A payment is a fin.fee_pay_order of the new kind 'admissions'; when the gateway proves it,
--     fin.fee_pay_complete makes a fin.fee_applicant_receipt (the same receipt CampusTwin's application fees get; books on and live: the
--     journal into "Application and admission fees") and marks the admissions payment paid. Which Finance books: settings.fin_org_id
--     (chosen by the head among the account's Finance organisations; chosen automatically when there is only one). The office can also
--     record a fee paid at the counter (reference kept, as CampusTwin's enquiry did) or waive it (head, with a reason).
begin;

-- ============================================================ 0. Finance: a new kind of payment order and receipt
alter table fin.fee_pay_order add column if not exists adm_org_id uuid;
alter table fin.fee_pay_order add column if not exists adm_payment_id bigint;
alter table fin.fee_pay_order drop constraint if exists fee_pay_order_kind_check;
alter table fin.fee_pay_order add constraint fee_pay_order_kind_check check (kind in ('fees', 'application', 'admissions'));
alter table fin.fee_pay_order drop constraint if exists fee_pay_order_check;
alter table fin.fee_pay_order add constraint fee_pay_order_check check (
     (kind = 'fees' and payer_id is not null and coalesce(cardinality(demand_ids), 0) > 0)
  or (kind = 'application' and enquiry_id is not null and campus_school_id is not null and payer_id is null)
  or (kind = 'admissions' and adm_payment_id is not null and adm_org_id is not null and payer_id is null));
create index if not exists fee_pay_order_adm on fin.fee_pay_order (adm_payment_id) where adm_payment_id is not null;

alter table fin.fee_applicant_receipt alter column campus_school_id drop not null;
alter table fin.fee_applicant_receipt alter column enquiry_id drop not null;
alter table fin.fee_applicant_receipt add column if not exists adm_payment_id bigint;
alter table fin.fee_applicant_receipt add column if not exists purpose text check (purpose is null or purpose in ('application', 'acceptance'));
alter table fin.fee_applicant_receipt drop constraint if exists fee_applicant_receipt_who;
alter table fin.fee_applicant_receipt add constraint fee_applicant_receipt_who check ((campus_school_id is not null and enquiry_id is not null) or adm_payment_id is not null);

-- ============================================================ 1. tables
alter table adm.settings add column if not exists fin_org_id uuid references core.organisation(id) on delete set null;
alter table adm.settings add column if not exists offline_pay_note text check (offline_pay_note is null or char_length(offline_pay_note) <= 500);

create table if not exists adm.doc_rule (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  programme_id  bigint references adm.programme(id) on delete cascade,      -- null: every programme
  category      text check (category in ('general', 'obc', 'sc', 'st', 'ews', 'pwd')),   -- null: everyone; pwd: applicants with a disability
  kind          text not null check (kind ~ '^[a-z][a-z0-9_]{0,39}$'),
  label         text not null check (char_length(btrim(label)) between 2 and 120),
  required      boolean not null default true,
  needs_original boolean not null default false,
  created_at    timestamptz not null default now()
);
create index if not exists adm_doc_rule_org on adm.doc_rule (org_id);
create index if not exists adm_doc_rule_programme on adm.doc_rule (programme_id);

create table if not exists adm.application_doc (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  application_id bigint not null references adm.application(id) on delete cascade,
  kind           text not null check (kind ~ '^[a-z][a-z0-9_]{0,39}$'),
  label          text not null check (char_length(label) between 1 and 120),
  file_key       text not null check (file_key ~ '^admissions/[0-9a-f-]{36}/app/[0-9]{1,18}/[A-Za-z0-9-]{8,64}\.(pdf|jpg|png|webp)$'),
  file_name      text check (file_name is null or char_length(file_name) <= 180),
  content_type   text not null check (content_type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  size_bytes     integer not null check (size_bytes between 1 and 10485760),
  added_by_kind  text not null check (added_by_kind in ('applicant', 'office')),
  added_by       uuid,
  status         text not null default 'pending' check (status in ('pending', 'approved', 'returned', 'replaced')),
  note           text check (note is null or char_length(note) <= 500),
  checked_by     uuid,
  checked_at     timestamptz,
  original_seen  boolean not null default false,
  original_seen_by uuid,
  valid_until    date,
  created_at     timestamptz not null default now(),
  unique (file_key)
);
create index if not exists adm_application_doc_app on adm.application_doc (application_id, kind, created_at desc);
create index if not exists adm_application_doc_queue on adm.application_doc (org_id, status) where status = 'pending';

create table if not exists adm.form_version (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  form_id    bigint not null references adm.form(id) on delete cascade,
  version    integer not null,
  snapshot   jsonb not null,
  saved_by   uuid,
  saved_at   timestamptz not null default now(),
  unique (form_id, version)
);

alter table adm.application add column if not exists form_version integer;
alter table adm.application add column if not exists docs_ok boolean not null default false;
alter table adm.application add column if not exists fee_status text not null default 'unpaid' check (fee_status in ('unpaid', 'paid', 'waived', 'none'));

-- one row per money step of an application: the application fee now, the seat-acceptance fee in package E
create table if not exists adm.payment (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references core.organisation(id) on delete cascade,
  application_id  bigint not null references adm.application(id) on delete cascade,
  purpose         text not null check (purpose in ('application', 'acceptance')),
  amount          integer not null check (amount between 0 and 10000000),        -- whole rupees
  how             text not null check (how in ('online', 'office', 'waived')),
  status          text not null default 'started' check (status in ('started', 'paid', 'failed', 'waived', 'refunded')),
  fin_org_id      uuid,
  fin_public_id   text check (fin_public_id is null or fin_public_id ~ '^[a-f0-9]{24}$'),
  mode            text check (mode in ('live', 'test')),
  receipt_no      text check (receipt_no is null or char_length(receipt_no) <= 60),
  reference       text check (reference is null or char_length(reference) <= 120),
  paid_on         date,
  paid_at         timestamptz,
  note            text check (note is null or char_length(note) <= 300),
  by_id           uuid,
  created_at      timestamptz not null default now()
);
create index if not exists adm_payment_app on adm.payment (application_id, purpose, created_at desc);
create index if not exists adm_payment_org on adm.payment (org_id, created_at desc);
create unique index if not exists adm_payment_public on adm.payment (fin_public_id) where fin_public_id is not null;

select adm.audit_attach('adm.doc_rule'), adm.attach_write_guard('adm.doc_rule');
select adm.audit_attach('adm.application_doc'), adm.attach_write_guard('adm.application_doc');
select adm.audit_attach('adm.payment'), adm.attach_write_guard('adm.payment');
select adm.attach_write_guard('adm.form_version');
drop trigger if exists audit_change on adm.form_version;   -- the copy is itself the record

-- ============================================================ 2. form versions
create or replace function adm.form_keep_version() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into adm.form_version (org_id, form_id, version, snapshot, saved_by)
  values (new.org_id, new.id, coalesce((select max(version) from adm.form_version where form_id = new.id), 0) + 1,
          to_jsonb(new) - 'created_at' - 'updated_at', auth.uid());
  return null;
end $$;
drop trigger if exists form_keep_version on adm.form;
create trigger form_keep_version after insert or update on adm.form for each row execute function adm.form_keep_version();
-- forms made before this keep their present state as version 1
insert into adm.form_version (org_id, form_id, version, snapshot)
select f.org_id, f.id, 1, to_jsonb(f) - 'created_at' - 'updated_at' from adm.form f
 where not exists (select 1 from adm.form_version v where v.form_id = f.id);

create or replace function adm._form_version(p_form bigint) returns integer
language sql stable security definer set search_path = '' as $$ select max(version) from adm.form_version where form_id = p_form $$;

-- the version an application was sent on (set when it is submitted; the rest of portal_save is unchanged)
create or replace function adm.application_stamp_version() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'submitted' and (tg_op = 'INSERT' or old.status is distinct from 'submitted') then new.form_version := adm._form_version(new.form_id); end if;
  return new;
end $$;
drop trigger if exists application_stamp_version on adm.application;
create trigger application_stamp_version before insert or update of status on adm.application for each row execute function adm.application_stamp_version();

-- ============================================================ 3. the checklist and documents
-- The checklist of one application: [{kind, label, required, needs_original}], the form's list first, then the rules.
create or replace function adm._checklist(p_app bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  with a as (select * from adm.application where id = p_app),
  items as (
    select d ->> 'kind' kind, d ->> 'label' label, coalesce((d ->> 'required')::boolean, false) required, false needs_original, 0 src, o.n
      from a join adm.form f on f.id = a.form_id cross join lateral jsonb_array_elements(f.documents) with ordinality o(d, n)
     where coalesce(d ->> 'kind', '') ~ '^[a-z][a-z0-9_]{0,39}$'
    union all
    select r.kind, r.label, r.required, r.needs_original, 1, r.id
      from a join adm.doc_rule r on r.org_id = a.org_id
     where (r.programme_id is null or r.programme_id = a.programme1_id)
       and (r.category is null or r.category = a.category or (r.category = 'pwd' and a.pwd)))
  select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'label', label, 'required', required, 'needs_original', needs_original) order by src, n), '[]'::jsonb)
    from (select kind, (array_agg(label order by src, n))[1] label, bool_or(required) required, bool_or(needs_original) needs_original, min(src) src, min(n) n
            from items group by kind) x
$$;

-- docs_ok: every needed document of the checklist has an approved file
create or replace function adm._docs_refresh(p_app bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v boolean;
begin
  select coalesce(bool_and(exists (select 1 from adm.application_doc d where d.application_id = p_app and d.kind = c ->> 'kind' and d.status = 'approved')), true)
    into v from jsonb_array_elements(adm._checklist(p_app)) c where coalesce((c ->> 'required')::boolean, false);
  update adm.application set docs_ok = coalesce(v, true) where id = p_app and docs_ok is distinct from coalesce(v, true);
  return coalesce(v, true);
end $$;

-- The checklist with the current file of each item and the files outside the list (office view and portal view share it).
create or replace function adm._docs_view(p_app bigint, p_office boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'checklist', adm._checklist(p_app),
    'docs', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'kind', d.kind, 'label', d.label, 'file_name', d.file_name, 'content_type', d.content_type,
              'size', d.size_bytes, 'status', d.status, 'note', d.note, 'added_by_kind', d.added_by_kind, 'created_at', d.created_at, 'checked_at', d.checked_at,
              'original_seen', d.original_seen, 'valid_until', d.valid_until)
              || case when p_office then jsonb_build_object('checked_by', (select coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email) from auth.users u where u.id = d.checked_by)) else '{}'::jsonb end
              order by d.kind, d.created_at desc)
            from adm.application_doc d where d.application_id = p_app and (p_office or d.status <> 'replaced')), '[]'::jsonb),
    'docs_ok', (select docs_ok from adm.application where id = p_app))
$$;

create or replace function adm._doc_insert(a adm.application, p_kind text, p_key text, p_name text, p_type text, p_size bigint, p_by_kind text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_label text; v_id bigint; c jsonb := adm._checklist(a.id);
begin
  if coalesce(p_kind, '') !~ '^[a-z][a-z0-9_]{0,39}$' then raise exception 'Choose which document this is'; end if;
  select x ->> 'label' into v_label from jsonb_array_elements(c) x where x ->> 'kind' = p_kind;
  if v_label is null and p_kind <> 'other' then raise exception 'This document is not on the list for this application'; end if;
  if coalesce(p_key, '') !~ ('^admissions/' || a.org_id::text || '/app/' || a.id::text || '/[A-Za-z0-9-]{8,64}\.(pdf|jpg|png|webp)$') then
    raise exception 'This upload is not valid. Try again';
  end if;
  if p_type not in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp') then raise exception 'Upload a PDF, JPG, PNG or WebP file'; end if;
  if p_size is null or p_size < 1 or p_size > 10485760 then raise exception 'A file can be at most 10 MB'; end if;
  if exists (select 1 from adm.application_doc d where d.application_id = a.id and d.kind = p_kind and d.status = 'approved') and p_kind <> 'other' then
    raise exception 'This document is already approved';
  end if;
  if (select count(*) from adm.application_doc d where d.application_id = a.id) >= 80 then raise exception 'Too many files on this application'; end if;
  update adm.application_doc set status = 'replaced' where application_id = a.id and kind = p_kind and status in ('pending', 'returned') and p_kind <> 'other';
  insert into adm.application_doc (org_id, application_id, kind, label, file_key, file_name, content_type, size_bytes, added_by_kind, added_by)
  values (a.org_id, a.id, p_kind, coalesce(v_label, 'Other document'), p_key, left(nullif(btrim(coalesce(p_name, '')), ''), 180), p_type, p_size::int, p_by_kind,
          case when p_by_kind = 'office' then auth.uid() end)
  returning id into v_id;
  perform adm._docs_refresh(a.id);
  return v_id;
end $$;

-- ---------- the portal (service role; the session token decides whose application)
create or replace function adm._my_app(p_code text, p_token text, p_app bigint) returns adm.application
language plpgsql stable security definer set search_path = '' as $$
declare s adm.applicant_session := adm._session(p_code, p_token); a adm.application;
begin
  if s.token_hash is null then raise exception 'Your session has ended. Sign in again'; end if;
  select * into a from adm.application where id = p_app and applicant_id = s.applicant_id and org_id = s.org_id;
  if a.id is null then raise exception 'Unknown application'; end if;
  return a;
end $$;

create or replace function adm.portal_docs(p_code text, p_token text, p_app bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a adm.application := adm._my_app(p_code, p_token, p_app);
begin
  return adm._docs_view(a.id, false) || jsonb_build_object('org_id', a.org_id, 'status', a.status,
    'can_upload', a.status in ('draft', 'submitted', 'returned', 'under_review', 'verified'));
end $$;

create or replace function adm.portal_doc_add(p_code text, p_token text, p_app bigint, p_kind text, p_key text, p_name text, p_type text, p_size bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare a adm.application := adm._my_app(p_code, p_token, p_app); v bigint;
begin
  if a.status not in ('draft', 'submitted', 'returned', 'under_review', 'verified') then raise exception 'Documents cannot be added to this application now'; end if;
  v := adm._doc_insert(a, p_kind, p_key, p_name, p_type, p_size, 'applicant');
  if a.lead_id is not null and a.status <> 'draft' then
    insert into adm.activity (org_id, lead_id, by_name, kind, note, detail)
    values (a.org_id, a.lead_id, 'Applicant portal', 'system', 'Document uploaded for ' || coalesce(a.app_no, 'the application') || ': ' || (select label from adm.application_doc where id = v),
            jsonb_build_object('application_id', a.id, 'doc_id', v));
  end if;
  return v;
end $$;

-- The file behind one of the applicant's own documents (the app then makes a short link to it).
create or replace function adm.portal_doc_file(p_code text, p_token text, p_doc bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s adm.applicant_session := adm._session(p_code, p_token); d adm.application_doc;
begin
  if s.token_hash is null then raise exception 'Your session has ended. Sign in again'; end if;
  select x.* into d from adm.application_doc x join adm.application a on a.id = x.application_id
   where x.id = p_doc and a.applicant_id = s.applicant_id and x.status <> 'replaced';
  if d.id is null then return null; end if;
  perform adm._access_system(d.org_id, 'view', 'application_doc', d.id::text, 'Applicant opened ' || d.label, null);
  return jsonb_build_object('key', d.file_key, 'name', coalesce(d.file_name, d.label), 'type', d.content_type, 'org_id', d.org_id);
end $$;

-- An applicant removes a file that has not been checked yet.
create or replace function adm.portal_doc_remove(p_code text, p_token text, p_doc bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare s adm.applicant_session := adm._session(p_code, p_token); d adm.application_doc;
begin
  if s.token_hash is null then raise exception 'Your session has ended. Sign in again'; end if;
  select x.* into d from adm.application_doc x join adm.application a on a.id = x.application_id
   where x.id = p_doc and a.applicant_id = s.applicant_id and x.status in ('pending', 'returned') and x.added_by_kind = 'applicant';
  if d.id is null then raise exception 'This file cannot be removed'; end if;
  delete from adm.application_doc where id = d.id;
  perform adm._docs_refresh(d.application_id);
  return d.file_key;
end $$;

-- ---------- the office
create or replace function adm._app_ok(p_org uuid, p_app bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from adm.application a where a.id = p_app and a.org_id = p_org and a.status <> 'draft'
    and (p_org in (select adm.orgs_seeing_all()) or a.programme1_id in (select adm.my_scope_programmes())))
    and adm.has_role(p_org, 'viewer')
$$;

create or replace function adm.app_docs(p_org uuid, p_app bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not adm._app_ok(p_org, p_app) then return null; end if;
  return adm._docs_view(p_app, true);
end $$;

create or replace function adm.office_doc_add(p_org uuid, p_app bigint, p_kind text, p_key text, p_name text, p_type text, p_size bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare a adm.application;
begin
  if not adm.has_role(p_org, 'verifier') or not adm._app_ok(p_org, p_app) then raise exception 'Only verifiers and admissions heads add documents'; end if;
  select * into a from adm.application where id = p_app for update;
  return adm._doc_insert(a, p_kind, p_key, p_name, p_type, p_size, 'office');
end $$;

-- p: status (approved | returned), note (needed to return), original_seen, valid_until
create or replace function adm.check_doc(p_org uuid, p_doc bigint, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare d adm.application_doc; a adm.application; v_status text := p ->> 'status'; v_note text := nullif(btrim(coalesce(p ->> 'note', '')), '');
begin
  select * into d from adm.application_doc where id = p_doc and org_id = p_org for update;
  if d.id is null or not adm.has_role(p_org, 'verifier') or not adm._app_ok(p_org, d.application_id) then raise exception 'Only verifiers and admissions heads check documents'; end if;
  if d.status = 'replaced' then raise exception 'A newer file was uploaded for this document'; end if;
  if v_status not in ('approved', 'returned', 'pending') then raise exception 'Unknown status'; end if;
  if v_status = 'returned' and char_length(coalesce(v_note, '')) < 3 then raise exception 'Say what is wrong, for the applicant'; end if;
  update adm.application_doc set status = v_status, note = case when v_status = 'approved' then coalesce(v_note, note) else v_note end,
         checked_by = auth.uid(), checked_at = now(),
         original_seen = coalesce((p ->> 'original_seen')::boolean, original_seen),
         original_seen_by = case when coalesce((p ->> 'original_seen')::boolean, false) and not original_seen then auth.uid() else original_seen_by end,
         valid_until = case when p ? 'valid_until' then nullif(p ->> 'valid_until', '')::date else valid_until end
   where id = d.id;
  perform adm._docs_refresh(d.application_id);
  select * into a from adm.application where id = d.application_id;
  if a.lead_id is not null and v_status <> 'pending' then
    insert into adm.activity (org_id, lead_id, by_id, by_name, kind, note, detail)
    values (p_org, a.lead_id, auth.uid(), adm._actor_name(), 'system',
            left(d.label || ': ' || case v_status when 'approved' then 'approved' else 'returned to the applicant' end || coalesce(' (' || v_note || ')', ''), 1000),
            jsonb_build_object('application_id', a.id, 'doc_id', d.id));
  end if;
end $$;

-- The key of a document the signed-in office person may open (null otherwise). Also the check a file link runs again when opened.
create or replace function adm.doc_can_open(p_org uuid, p_doc bigint) returns text
language plpgsql stable security definer set search_path = '' as $$
declare d adm.application_doc;
begin
  select * into d from adm.application_doc where id = p_doc and org_id = p_org;
  if d.id is null or not adm._app_ok(p_org, d.application_id) then return null; end if;
  return d.file_key;
end $$;

-- The verifier's queue: applications in scope with files waiting, oldest first.
create or replace function adm.verify_queue(p_org uuid)
returns table (application_id bigint, app_no text, full_name text, programme text, status text, waiting integer, returned integer, docs_ok boolean, oldest timestamptz)
language sql stable security definer set search_path = '' as $$
  select a.id, a.app_no, a.full_name, p.code, a.status,
         count(*) filter (where d.status = 'pending')::int, count(*) filter (where d.status = 'returned')::int, a.docs_ok,
         min(d.created_at) filter (where d.status = 'pending')
    from adm.application a join adm.application_doc d on d.application_id = a.id left join adm.programme p on p.id = a.programme1_id
   where a.org_id = p_org and adm.has_role(p_org, 'verifier') and a.status not in ('draft', 'withdrawn', 'rejected')
     and (p_org in (select adm.orgs_seeing_all()) or a.programme1_id in (select adm.my_scope_programmes()))
   group by a.id, a.app_no, a.full_name, p.code, a.status, a.docs_ok
  having count(*) filter (where d.status = 'pending') > 0
   order by min(d.created_at) filter (where d.status = 'pending') limit 500
$$;

-- ---------- checklist rules (head)
-- p: {id?, programme_id, category, kind, label, required, needs_original}
create or replace function adm.save_doc_rule(p_org uuid, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := nullif(p ->> 'id', '')::bigint; v_prog bigint := nullif(p ->> 'programme_id', '')::bigint; v_kind text;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head changes the document checklist'; end if;
  if v_prog is not null and not exists (select 1 from adm.programme where id = v_prog and org_id = p_org) then raise exception 'Unknown programme'; end if;
  v_kind := coalesce(nullif(btrim(p ->> 'kind'), ''), left(regexp_replace(regexp_replace(lower(coalesce(p ->> 'label', '')), '[^a-z0-9]+', '_', 'g'), '^_+|_+$', '', 'g'), 40));
  if v_kind !~ '^[a-z][a-z0-9_]{0,39}$' then raise exception 'Name the document with letters first'; end if;
  if v_id is null then
    insert into adm.doc_rule (org_id, programme_id, category, kind, label, required, needs_original)
    values (p_org, v_prog, nullif(p ->> 'category', ''), v_kind, btrim(p ->> 'label'), coalesce((p ->> 'required')::boolean, true), coalesce((p ->> 'needs_original')::boolean, false))
    returning id into v_id;
  else
    update adm.doc_rule set programme_id = v_prog, category = nullif(p ->> 'category', ''), kind = v_kind, label = btrim(p ->> 'label'),
           required = coalesce((p ->> 'required')::boolean, true), needs_original = coalesce((p ->> 'needs_original')::boolean, false)
     where id = v_id and org_id = p_org;
    if not found then raise exception 'Unknown rule'; end if;
  end if;
  return v_id;
end $$;

create or replace function adm.delete_doc_rule(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head changes the document checklist'; end if;
  delete from adm.doc_rule where id = p_id and org_id = p_org;
end $$;

-- ============================================================ 4. fees through Finance
-- The Finance books that take this institution's admission fees: the one chosen in Settings, else the only Finance organisation of the account.
create or replace function adm._fin_org(p_org uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v uuid := (select fin_org_id from adm.settings where org_id = p_org); n int;
begin
  if v is not null and exists (select 1 from core.subscription s where s.org_id = v and s.product_code = 'finance' and s.status in ('trial', 'active', 'past_due'))
     and core.account_of_org(v) = core.account_of_org(p_org) then return v; end if;
  select count(*), min(s.org_id::text)::uuid into n, v from core.subscription s join core.organisation o on o.id = s.org_id
   where o.account_id = core.account_of_org(p_org) and s.product_code = 'finance' and s.status in ('trial', 'active', 'past_due');
  return case when n = 1 then v end;
end $$;

-- The Finance organisations of the account (for the head's choice in Settings).
create or replace function adm.fin_choices(p_org uuid) returns table (org_id uuid, name text, gateway text, chosen boolean)
language sql stable security definer set search_path = '' as $$
  select o.id, o.name, (select g.provider || ' (' || g.mode || ')' from fin.gateway_setting g where g.org_id = o.id and g.active limit 1), o.id = adm._fin_org(p_org)
    from core.subscription s join core.organisation o on o.id = s.org_id
   where adm.has_role(p_org, 'head') and o.account_id = core.account_of_org(p_org) and s.product_code = 'finance' and s.status in ('trial', 'active', 'past_due')
   order by o.name
$$;

create or replace function adm.set_fee_settings(p_org uuid, p_fin_org uuid, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head changes fee settings'; end if;
  if p_fin_org is not null and not exists (select 1 from adm.fin_choices(p_org) c where c.org_id = p_fin_org) then raise exception 'Choose a Finance organisation of this account'; end if;
  update adm.settings set fin_org_id = p_fin_org, offline_pay_note = nullif(btrim(coalesce(p_note, '')), '') where org_id = p_org;
end $$;

-- What an application owes for a purpose (whole rupees): the form's fee, else the first-choice programme's (application); the offer's (acceptance, E).
create or replace function adm._fee_due(p_app bigint, p_purpose text) returns integer
language plpgsql stable security definer set search_path = '' as $$
declare a adm.application;
begin
  select * into a from adm.application where id = p_app;
  if p_purpose = 'application' then
    return coalesce((select f.fee from adm.form f where f.id = a.form_id), (select p.app_fee from adm.programme p where p.id = a.programme1_id), 0);
  end if;
  return 0;   -- package E replaces this for the acceptance fee
end $$;

-- After money for an admissions payment arrives (called by Finance's credit step, and by the office's own records).
create or replace function adm._on_paid(p_payment bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare pm adm.payment; a adm.application;
begin
  select * into pm from adm.payment where id = p_payment;
  select * into a from adm.application where id = pm.application_id;
  if pm.purpose = 'application' then
    update adm.application set fee_status = case when pm.status = 'waived' then 'waived' else 'paid' end where id = a.id;
  end if;
  if a.lead_id is not null then
    insert into adm.activity (org_id, lead_id, by_name, kind, note, detail)
    values (a.org_id, a.lead_id, coalesce(adm._actor_name(), 'Finance'), 'system',
            left(case pm.purpose when 'application' then 'Application fee' else 'Seat-acceptance fee' end || ' '
                 || case pm.status when 'waived' then 'waived' else 'paid: ₹' || pm.amount || coalesce(' (receipt ' || pm.receipt_no || ')', '') end
                 || case when pm.mode = 'test' then ' [TEST, no money moved]' else '' end, 1000),
            jsonb_build_object('application_id', a.id, 'payment_id', pm.id));
  end if;
end $$;

-- Finance's side: credit an 'admissions' order. Same receipt as CampusTwin's application fee (fin.fee_applicant_receipt), same journal.
create or replace function fin._fee_pay_credit_adm(p_order bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o fin.fee_pay_order; g fin.gateway_setting; v_books boolean; v_day date; v_acc bigint; v_vid bigint; v_ar bigint; v_ref text; pm adm.payment;
begin
  select * into o from fin.fee_pay_order where id = p_order for update;
  select * into g from fin.gateway_setting where id = o.gateway_id;
  select * into pm from adm.payment where id = o.adm_payment_id for update;
  perform set_config('fin.system', '1', true);
  if pm.id is null or pm.status = 'paid' or exists (select 1 from fin.fee_pay_order x where x.adm_payment_id = o.adm_payment_id and x.status = 'paid' and x.id <> o.id) then
    update fin.fee_pay_order set status = 'review', failure_reason = 'This admissions fee was already paid', refund_due = coalesce(received_amount, 0) where id = o.id;
    perform set_config('fin.system', '', true);
    return jsonb_build_object('ok', false, 'message', 'Already paid: kept for refund');
  end if;
  v_books := fin.books_on(o.org_id);
  v_day := least((coalesce(o.paid_at, now()) at time zone 'Asia/Kolkata')::date, fin.today());
  v_ref := left(case when o.mode = 'test' then 'TEST ' else '' end || o.provider || ' ' || coalesce(o.provider_payment_id, ''), 80);
  if v_books and o.mode = 'live' then
    v_acc := coalesce(g.receipt_account, (select f.default_bank_account from fin.fee_settings f where f.org_id = o.org_id));
    if v_acc is null then raise exception 'Choose the bank account online payments settle into (Fees, Gateways)'; end if;
    v_vid := fin._fee_journal(o.org_id, v_day, left(case pm.purpose when 'application' then 'Application fee ' else 'Seat-acceptance fee ' end || upper(o.public_id)
                                 || coalesce(' ' || o.applicant_name, '') || ' (' || o.provider || ' ' || coalesce(o.provider_payment_id, '') || ')', 500),
      jsonb_build_array(jsonb_build_object('account_id', v_acc, 'debit', o.amount, 'memo', 'Online admission fee'),
                        jsonb_build_object('account_id', fin._fee_app_account(o.org_id), 'credit', o.amount, 'memo', case pm.purpose when 'application' then 'Application fee' else 'Seat-acceptance fee' end)));
  end if;
  insert into fin.fee_applicant_receipt (org_id, order_id, applicant_name, number, receipt_date, amount, reference, account_id, voucher_id, is_test, adm_payment_id, purpose)
  values (o.org_id, o.id, o.applicant_name, upper(o.public_id), v_day, o.amount, v_ref, v_acc, v_vid, o.mode = 'test', pm.id, pm.purpose)
  returning id into v_ar;
  update fin.fee_pay_order set status = 'paid', credited_amount = o.amount, refund_due = greatest(coalesce(received_amount, 0) - o.amount, 0),
         applicant_receipt_id = v_ar, failure_reason = null where id = o.id;
  perform set_config('fin.system', '', true);
  update adm.payment set status = 'paid', paid_at = coalesce(o.paid_at, now()), paid_on = v_day, receipt_no = upper(o.public_id), reference = v_ref where id = pm.id;
  perform adm._on_paid(pm.id);
  return jsonb_build_object('ok', true, 'receipt_no', upper(o.public_id), 'message', 'Admissions fee recorded');
end $$;

-- Finance's credit step learns the new kind (text patch, anchor found exactly once).
do $p$
declare d text := replace(pg_get_functiondef('fin._fee_pay_credit(bigint)'::regprocedure), E'\r', '');
        f text := E'  if o.kind = ''application'' then\n';
        r text := E'  if o.kind = ''admissions'' then perform set_config(''fin.system'', '''', true); return fin._fee_pay_credit_adm(o.id); end if;\n  if o.kind = ''application'' then\n';
        n int;
begin
  if position('fin._fee_pay_credit_adm' in d) > 0 then return; end if;
  n := (length(d) - length(replace(d, f, ''))) / length(f);
  if n <> 1 then raise exception 'patch anchor for fin._fee_pay_credit found % times', n; end if;
  execute replace(d, f, r);
end $p$;

-- Start (or reuse) an online payment. Service role only (the portal); the checks are here.
create or replace function adm._pay_start(a adm.application, p_purpose text, p_name text, p_email text, p_phone text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_fin uuid := adm._fin_org(a.org_id); g fin.gateway_setting; v_amt int := adm._fee_due(a.id, p_purpose); pm adm.payment; o fin.fee_pay_order;
begin
  if v_amt <= 0 then raise exception 'There is no fee to pay'; end if;
  if p_purpose = 'application' and a.fee_status in ('paid', 'waived') then raise exception 'The application fee is already paid'; end if;
  if exists (select 1 from adm.payment x where x.application_id = a.id and x.purpose = p_purpose and x.status in ('paid', 'waived')) then raise exception 'This fee is already paid'; end if;
  if v_fin is null then raise exception 'Online payment is not set up at this institution yet. Please pay at the admissions office'; end if;
  select * into g from fin.gateway_setting x where x.org_id = v_fin and x.active;
  if g.id is null then raise exception 'Online payment is not switched on at this institution yet. Please pay at the admissions office'; end if;
  perform pg_advisory_xact_lock(hashtextextended('adm.pay:' || a.id || ':' || p_purpose, 0));
  -- a payment the bank is still confirming
  if exists (select 1 from adm.payment x join fin.fee_pay_order f on f.public_id = x.fin_public_id where x.application_id = a.id and x.purpose = p_purpose and f.status in ('pending', 'review')) then
    raise exception 'A payment is still being confirmed by the bank. Please check again in a few minutes';
  end if;
  -- reuse an open attempt with the same amount and gateway
  select f.* into o from adm.payment x join fin.fee_pay_order f on f.public_id = x.fin_public_id
   where x.application_id = a.id and x.purpose = p_purpose and f.status = 'created' and f.amount = v_amt and f.gateway_id = g.id and f.expires_at > now() + interval '5 minutes'
   order by f.id desc limit 1;
  if o.id is not null then return jsonb_build_object('public_id', o.public_id, 'provider', o.provider, 'mode', o.mode, 'amount', o.amount); end if;
  if (select count(*) from adm.payment x where x.application_id = a.id and x.created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Too many payment attempts. Please try again later';
  end if;
  insert into adm.payment (org_id, application_id, purpose, amount, how, status, fin_org_id, mode)
  values (a.org_id, a.id, p_purpose, v_amt, 'online', 'started', v_fin, g.mode) returning * into pm;
  insert into fin.fee_pay_order (org_id, kind, gateway_id, provider, mode, adm_org_id, adm_payment_id, applicant_name, payer_name, payer_email, payer_phone, amount)
  values (v_fin, 'admissions', g.id, g.provider, g.mode, a.org_id, pm.id, left(coalesce(a.full_name, ''), 120) || coalesce(' ' || a.app_no, ''),
          left(nullif(btrim(coalesce(p_name, a.full_name, '')), ''), 120), left(nullif(btrim(coalesce(p_email, '')), ''), 200), left(coalesce(p_phone, a.phone), 20), v_amt)
  returning * into o;
  insert into fin.fee_pay_event (org_id, order_id, kind, detail) values (v_fin, o.id, 'created', jsonb_build_object('amount', v_amt, 'admissions_payment', pm.id, 'purpose', p_purpose));
  update adm.payment set fin_public_id = o.public_id where id = pm.id;
  return jsonb_build_object('public_id', o.public_id, 'provider', o.provider, 'mode', o.mode, 'amount', o.amount);
end $$;

create or replace function adm.portal_pay_start(p_code text, p_token text, p_app bigint, p_purpose text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a adm.application := adm._my_app(p_code, p_token, p_app);
begin
  if p_purpose not in ('application', 'acceptance') then raise exception 'Unknown fee'; end if;
  if a.status in ('withdrawn', 'rejected') then raise exception 'This application is closed'; end if;
  if p_purpose = 'application' and a.status = 'draft' then raise exception 'Send the application first, then pay the fee'; end if;
  return adm._pay_start(a, p_purpose, a.full_name, (select email from adm.applicant where id = a.applicant_id), a.phone);
end $$;

-- What the payment page and a gateway connector need (service only): the order as Finance has it, only for admissions orders.
create or replace function adm.pay_order(p_public_id text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(g) || jsonb_build_object('purpose', pm.purpose, 'application_id', pm.application_id, 'adm_org_id', pm.org_id,
         'code', (select s.public_code from adm.settings s where s.org_id = pm.org_id), 'institution', (select coalesce(s.brand_name, s.display_name) from adm.settings s where s.org_id = pm.org_id))
    from adm.payment pm cross join lateral fin.fee_pay_order_for_gateway(p_public_id) g
   where pm.fin_public_id = p_public_id
$$;

create or replace function adm.pay_set_ref(p_public_id text, p_provider_order_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from adm.payment where fin_public_id = p_public_id) then raise exception 'Unknown payment'; end if;
  perform fin.fee_pay_set_ref(p_public_id, p_provider_order_id);
end $$;

-- The gateway proved the money (connector checked the signature with the institution's keys and read the payment back). Idempotent.
create or replace function adm.pay_complete(p_public_id text, p_provider_payment_id text, p_amount numeric, p_provider_order_id text default null,
    p_paid_at timestamptz default null, p_method text default null, p_gateway_fee numeric default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  if not exists (select 1 from adm.payment where fin_public_id = p_public_id) then raise exception 'Unknown payment'; end if;
  select * into r from fin.fee_pay_complete(p_public_id, p_provider_payment_id, p_amount, p_provider_order_id, p_paid_at, p_method, p_gateway_fee);
  return jsonb_build_object('ok', r.ok, 'receipt_no', r.receipt_no, 'message', r.message);
end $$;

create or replace function adm.pay_fail(p_public_id text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from adm.payment where fin_public_id = p_public_id) then raise exception 'Unknown payment'; end if;
  perform fin.fee_pay_fail(p_public_id, p_reason);
  update adm.payment set status = 'failed', note = left(p_reason, 300) where fin_public_id = p_public_id and status = 'started';
end $$;

create or replace function adm.pay_pending(p_public_id text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from adm.payment where fin_public_id = p_public_id) then raise exception 'Unknown payment'; end if;
  perform fin.fee_pay_pending(p_public_id, p_note);
end $$;

-- The built-in test gateway (no money moves): the applicant presses Pay or Cancel on our page. Only for a test-mode order of their own.
create or replace function adm.portal_pay_test(p_code text, p_token text, p_public_id text, p_ok boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s adm.applicant_session := adm._session(p_code, p_token); pm adm.payment; o fin.fee_pay_order;
begin
  if s.token_hash is null then raise exception 'Your session has ended. Sign in again'; end if;
  select x.* into pm from adm.payment x join adm.application a on a.id = x.application_id where x.fin_public_id = p_public_id and a.applicant_id = s.applicant_id;
  if pm.id is null then raise exception 'Unknown payment'; end if;
  select * into o from fin.fee_pay_order where public_id = p_public_id;
  if o.mode <> 'test' or o.provider <> 'test' then raise exception 'This payment is not on the test gateway'; end if;
  if not p_ok then perform adm.pay_fail(p_public_id, 'Cancelled on the test gateway'); return jsonb_build_object('ok', false); end if;
  return adm.pay_complete(p_public_id, 'test_' || encode(extensions.gen_random_bytes(8), 'hex'), o.amount, null, now(), 'test', 0);
end $$;

-- The applicant's fees on an application: what is due, and each attempt with Finance's status.
create or replace function adm._fees_view(p_app bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'application_fee', adm._fee_due(p_app, 'application'),
    'fee_status', (select fee_status from adm.application where id = p_app),
    'online', (select g.provider is not null from (select 1) x left join fin.gateway_setting g on g.org_id = adm._fin_org((select org_id from adm.application where id = p_app)) and g.active),
    'offline_note', (select s.offline_pay_note from adm.settings s join adm.application a on a.org_id = s.org_id where a.id = p_app),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', pm.id, 'purpose', pm.purpose, 'amount', pm.amount, 'how', pm.how,
                   'status', case when pm.status = 'started' then coalesce(f.status, 'started') else pm.status end, 'mode', pm.mode, 'receipt_no', pm.receipt_no,
                   'reference', pm.reference, 'paid_on', pm.paid_on, 'note', pm.note, 'public_id', pm.fin_public_id, 'created_at', pm.created_at) order by pm.created_at desc)
              from adm.payment pm left join fin.fee_pay_order f on f.public_id = pm.fin_public_id where pm.application_id = p_app), '[]'::jsonb))
$$;

create or replace function adm.portal_fees(p_code text, p_token text, p_app bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a adm.application := adm._my_app(p_code, p_token, p_app);
begin
  return adm._fees_view(a.id);
end $$;

create or replace function adm.app_fees(p_org uuid, p_app bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not adm._app_ok(p_org, p_app) then return null; end if;
  return adm._fees_view(p_app);
end $$;

-- The office records a fee paid at the counter (verifier or head; a reference is needed), or waives it (head; a reason is needed).
-- p: {purpose, how: office | waived, amount, reference, paid_on, note}
create or replace function adm.record_fee(p_org uuid, p_app bigint, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare a adm.application; v_how text := p ->> 'how'; v_purpose text := coalesce(p ->> 'purpose', 'application'); v_id bigint;
begin
  if not adm.has_role(p_org, 'verifier') or not adm._app_ok(p_org, p_app) then raise exception 'Only verifiers and admissions heads record fees'; end if;
  select * into a from adm.application where id = p_app for update;
  if v_purpose not in ('application', 'acceptance') or v_how not in ('office', 'waived') then raise exception 'Choose how the fee was settled'; end if;
  if v_how = 'waived' and not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head waives a fee'; end if;
  if v_how = 'waived' and char_length(btrim(coalesce(p ->> 'note', ''))) < 3 then raise exception 'Say why the fee is waived'; end if;
  if v_how = 'office' and char_length(btrim(coalesce(p ->> 'reference', ''))) < 2 then raise exception 'Enter the receipt or UPI reference'; end if;
  if exists (select 1 from adm.payment x where x.application_id = a.id and x.purpose = v_purpose and x.status in ('paid', 'waived')) then raise exception 'This fee is already settled'; end if;
  insert into adm.payment (org_id, application_id, purpose, amount, how, status, reference, paid_on, paid_at, note, by_id)
  values (p_org, a.id, v_purpose, case when v_how = 'waived' then 0 else coalesce(nullif(p ->> 'amount', '')::int, adm._fee_due(a.id, v_purpose)) end, v_how,
          case when v_how = 'waived' then 'waived' else 'paid' end, nullif(btrim(p ->> 'reference'), ''), coalesce(nullif(p ->> 'paid_on', '')::date, adm.today()),
          now(), nullif(btrim(p ->> 'note'), ''), auth.uid())
  returning id into v_id;
  perform adm._on_paid(v_id);
  return v_id;
end $$;

-- ============================================================ 5. the portal's applications list gains fee and documents state
create or replace function adm.portal_me(p_code text, p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s adm.applicant_session := adm._session(p_code, p_token);
begin
  if s.token_hash is null then return null; end if;
  return jsonb_build_object('email', (select email from adm.applicant where id = s.applicant_id),
    'applications', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'form_id', a.form_id, 'form', f.name, 'app_no', a.app_no, 'status', a.status,
                     'programme', p.name, 'submitted_at', a.submitted_at, 'review_note', case when a.status in ('returned', 'rejected') then a.review_note end,
                     'fee_status', a.fee_status, 'fee_due', adm._fee_due(a.id, 'application'), 'docs_ok', a.docs_ok,
                     'docs_returned', (select count(*) from adm.application_doc d where d.application_id = a.id and d.status = 'returned')) order by a.created_at)
             from adm.application a join adm.form f on f.id = a.form_id left join adm.programme p on p.id = a.programme1_id
            where a.applicant_id = s.applicant_id), '[]'::jsonb));
end $$;

-- ============================================================ 6. row security and grants
alter table adm.doc_rule enable row level security;
alter table adm.application_doc enable row level security;
alter table adm.form_version enable row level security;
alter table adm.payment enable row level security;

drop policy if exists doc_rule_read on adm.doc_rule;
create policy doc_rule_read on adm.doc_rule for select to authenticated using (adm.has_role(org_id, 'viewer'));
drop policy if exists form_version_read on adm.form_version;
create policy form_version_read on adm.form_version for select to authenticated using (adm.has_role(org_id, 'viewer'));
drop policy if exists application_doc_read on adm.application_doc;
create policy application_doc_read on adm.application_doc for select to authenticated
  using (application_id in (select a.id from adm.application a where a.id = application_doc.application_id));
drop policy if exists payment_read on adm.payment;
create policy payment_read on adm.payment for select to authenticated
  using (application_id in (select a.id from adm.application a where a.id = payment.application_id));

revoke all on adm.doc_rule, adm.application_doc, adm.form_version, adm.payment from public, anon, authenticated;
grant select on adm.doc_rule, adm.form_version, adm.payment to authenticated;
-- the file key stays hidden from people (opened only through adm.doc_can_open and a short link)
grant select (id, org_id, application_id, kind, label, file_name, content_type, size_bytes, added_by_kind, added_by, status, note, checked_by, checked_at,
              original_seen, original_seen_by, valid_until, created_at) on adm.application_doc to authenticated;
grant all on adm.doc_rule, adm.application_doc, adm.form_version, adm.payment to service_role;
grant usage, select on all sequences in schema adm to authenticated, service_role;

revoke execute on all functions in schema adm from public, anon;
revoke execute on function adm.form_keep_version(), adm._form_version(bigint), adm.application_stamp_version(), adm._checklist(bigint), adm._docs_refresh(bigint),
  adm._docs_view(bigint, boolean), adm._doc_insert(adm.application, text, text, text, text, bigint, text), adm._my_app(text, text, bigint),
  adm.portal_docs(text, text, bigint), adm.portal_doc_add(text, text, bigint, text, text, text, text, bigint), adm.portal_doc_file(text, text, bigint),
  adm.portal_doc_remove(text, text, bigint), adm._fin_org(uuid), adm._fee_due(bigint, text), adm._on_paid(bigint),
  adm._pay_start(adm.application, text, text, text, text), adm.portal_pay_start(text, text, bigint, text), adm.pay_order(text), adm.pay_set_ref(text, text),
  adm.pay_complete(text, text, numeric, text, timestamptz, text, numeric), adm.pay_fail(text, text), adm.pay_pending(text, text),
  adm.portal_pay_test(text, text, text, boolean), adm._fees_view(bigint), adm.portal_fees(text, text, bigint) from authenticated;
revoke execute on function fin._fee_pay_credit_adm(bigint) from public, anon, authenticated;
grant execute on function adm.portal_docs(text, text, bigint), adm.portal_doc_add(text, text, bigint, text, text, text, text, bigint), adm.portal_doc_file(text, text, bigint),
  adm.portal_doc_remove(text, text, bigint), adm.portal_pay_start(text, text, bigint, text), adm.pay_order(text), adm.pay_set_ref(text, text),
  adm.pay_complete(text, text, numeric, text, timestamptz, text, numeric), adm.pay_fail(text, text), adm.pay_pending(text, text),
  adm.portal_pay_test(text, text, text, boolean), adm.portal_fees(text, text, bigint), adm.portal_me(text, text) to service_role;
grant execute on function adm._app_ok(uuid, bigint), adm.app_docs(uuid, bigint), adm.office_doc_add(uuid, bigint, text, text, text, text, bigint), adm.check_doc(uuid, bigint, jsonb),
  adm.doc_can_open(uuid, bigint), adm.verify_queue(uuid), adm.save_doc_rule(uuid, jsonb), adm.delete_doc_rule(uuid, bigint), adm.fin_choices(uuid),
  adm.set_fee_settings(uuid, uuid, text), adm.app_fees(uuid, bigint), adm.record_fee(uuid, bigint, jsonb) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;

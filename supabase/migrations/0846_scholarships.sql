-- 0846: Scholarships and sponsorships, in Eternity Finance (build-later #4). Plan and competitor comparison: eternity-plans/scholarships.md.
--
-- WHERE IT LIVES. Owner rule (7 Dec): CampusTwin is for academic people (students, parents, faculty); office staff work in the
-- Eternity products. So the scholarship ADMINISTRATION is in Finance (fin schema, org_id, Finance's roles and audit trail) and
-- CampusTwin keeps only the student / parent side (open schemes, apply, my applications, awards, payments, government status),
-- through the public.scholarship_* functions at the end of this file. Finance also works alone: a Finance-only customer's
-- students are fin.payer rows; a linked institution's CampusTwin students apply from CampusTwin and land here.
--
-- WHAT IT HOLDS (all in fin, all keyed by org_id; read by fee-reading roles, written only through functions):
--   scholarship_sponsor      who funds (government, trust, company, alumni, individual); may point at a Finance party.
--   scholarship_scheme       merit / need / sports / government / sponsor; sponsor, fee year (fy), amount or % of fee, seats, fund,
--                            eligibility, documents checklist, application window, draft / open / closed.
--   scholarship_application  one applicant per scheme. The applicant is a fin.payer (payer_id) or a CampusTwin student of a
--                            campus whose books are this organisation (campus_school_id, campus_student_id); name, admission number
--                            and class are copied so the row reads without CampusTwin. Shortlist, approve with an amount within
--                            seats and fund, reject with a reason.
--   scholarship_disbursement paying an award: (a) fee_credit: taken off an open fee demand of the payer (a waiver on the demand, exactly
--                            as fin.fee_waive) or, for a CampusTwin student, a concession line on the student's CampusTwin fee bill
--                            (which the Fees link then posts to Finance as a credit note); (b) paid_out: a bank / cash payment with a
--                            reference. Never more than the award.
--   scholarship_govt         NSP / state portal application id and status, with a trail.
-- ACCOUNTING IS OPTIONAL. Finance Basic (fees, receipts, concessions, scholarships, no books) must work: fin.scholarship_books_on(org)
-- says whether accounting is set up for the organisation (fin.settings has the receivable account and fee_settings has the
-- concession account). On: a fee credit posts Dr fee concessions / Cr receivable (payer ledger) and a bank payout Dr fee concessions /
-- Cr the bank or cash account, both through fin._fee_journal (the one posting path). Off: the same records, no ledger entries.
-- A fee credit on a CampusTwin bill is never posted here (the Fees link does it when the books exist).
-- ROLES (fin.has_role, as the fee screens): read = accountant, approver, auditor, viewer, finance head (fin._fee_all);
--   schemes and their status = finance head; sponsors, entering an application, government records, paying out = accountant or head
--   (fin._fee_setup); deciding an application = approver or finance head (fin._fee_approve). A cashier sees none of it.
-- A payout by bank goes through Finance's payment approval rule (over the limit a second person approves, then it is repeated).
-- scripts/test-0846.sql: two organisations (one linked to a CampusTwin school), the full flow, the refusals, and isolation.
-- Idempotent. Needs 0324-0341 (Finance), 0560/0580 (link accounts and routing), 0829 (fin._orgs).
-- Undo: drop the five tables fin.scholarship_* and the functions fin.scholarship_* / public.scholarship_* (nothing else uses them).
begin;

create table if not exists fin.scholarship_sponsor (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 2 and 120),
  kind       text not null default 'private' check (kind in ('government', 'trust', 'company', 'alumni', 'individual', 'private')),
  party_id   bigint,
  contact    text check (contact is null or char_length(contact) <= 200),
  note       text check (note is null or char_length(note) <= 300),
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, party_id) references fin.party (org_id, id) deferrable initially deferred
);
create unique index if not exists scholarship_sponsor_name on fin.scholarship_sponsor (org_id, lower(btrim(name)));

create table if not exists fin.scholarship_scheme (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 2 and 120),
  kind        text not null check (kind in ('merit', 'need', 'sports', 'government', 'sponsor')),
  sponsor_id  bigint,
  fy          text check (fy is null or fy ~ '^[0-9]{4}-[0-9]{2}$'),
  amount_kind text not null default 'amount' check (amount_kind in ('amount', 'percent')),
  amount      numeric(15,2) not null check (amount > 0 and (amount_kind <> 'percent' or amount <= 100)),
  seats       integer check (seats is null or seats > 0),
  fund_total  numeric(15,2) check (fund_total is null or fund_total >= 0),
  eligibility text check (eligibility is null or char_length(eligibility) <= 1000),
  docs_required text[] not null default '{}',
  opens_on    date, closes_on date,
  status      text not null default 'draft' check (status in ('draft', 'open', 'closed')),
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  unique (org_id, id),
  check (closes_on is null or opens_on is null or closes_on >= opens_on),
  foreign key (org_id, sponsor_id) references fin.scholarship_sponsor (org_id, id) deferrable initially deferred
);
create unique index if not exists scholarship_scheme_name on fin.scholarship_scheme (org_id, lower(btrim(name)), coalesce(fy, ''));
create index if not exists scholarship_scheme_sponsor on fin.scholarship_scheme (org_id, sponsor_id);

create table if not exists fin.scholarship_application (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  scheme_id   bigint not null,
  payer_id    bigint,
  campus_school_id bigint,
  campus_student_id bigint,
  applicant_name text not null check (char_length(btrim(applicant_name)) between 1 and 160),
  admission_no text,
  class_key   text,
  entered_by  uuid default auth.uid(),
  by_family   boolean not null default false,
  statement   text check (statement is null or char_length(statement) <= 1000),
  docs_note   text check (docs_note is null or char_length(docs_note) <= 500),
  docs_verified boolean not null default false,
  status      text not null default 'submitted' check (status in ('submitted', 'shortlisted', 'approved', 'rejected', 'withdrawn')),
  awarded     numeric(15,2) check (awarded is null or awarded > 0),
  reason      text check (reason is null or char_length(reason) <= 500),
  decided_by  uuid,
  decided_at  timestamptz,
  created_at  timestamptz not null default now(),
  unique (org_id, id),
  check (num_nonnulls(payer_id, campus_student_id) = 1),
  check ((campus_student_id is null) = (campus_school_id is null)),
  foreign key (org_id, scheme_id) references fin.scholarship_scheme (org_id, id) on delete cascade deferrable initially deferred,
  foreign key (org_id, payer_id) references fin.payer (org_id, id) deferrable initially deferred
);
create unique index if not exists scholarship_application_payer on fin.scholarship_application (scheme_id, payer_id) where payer_id is not null;
create unique index if not exists scholarship_application_campus on fin.scholarship_application (scheme_id, campus_student_id) where campus_student_id is not null;
create index if not exists scholarship_application_org on fin.scholarship_application (org_id, status);
create index if not exists scholarship_application_payer_i on fin.scholarship_application (payer_id) where payer_id is not null;
create index if not exists scholarship_application_campus_i on fin.scholarship_application (campus_student_id) where campus_student_id is not null;

create table if not exists fin.scholarship_disbursement (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  application_id bigint not null,
  scheme_id      bigint not null,
  amount         numeric(15,2) not null check (amount > 0),
  mode           text not null check (mode in ('fee_credit', 'paid_out')),
  demand_id      bigint,
  campus_invoice_id bigint,
  voucher_id     bigint,
  account_id     bigint,
  reference      text check (reference is null or char_length(reference) <= 80),
  paid_on        date,
  note           text check (note is null or char_length(note) <= 300),
  by_user        uuid default auth.uid(),
  created_at     timestamptz not null default now(),
  check (mode <> 'paid_out' or (reference is not null and paid_on is not null)),
  check (mode <> 'fee_credit' or num_nonnulls(demand_id, campus_invoice_id) = 1),
  foreign key (org_id, application_id) references fin.scholarship_application (org_id, id) on delete cascade deferrable initially deferred,
  foreign key (org_id, scheme_id) references fin.scholarship_scheme (org_id, id) on delete cascade deferrable initially deferred
);
create index if not exists scholarship_disbursement_app on fin.scholarship_disbursement (application_id);
create index if not exists scholarship_disbursement_scheme on fin.scholarship_disbursement (org_id, scheme_id);

create table if not exists fin.scholarship_govt (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  payer_id    bigint,
  campus_school_id bigint,
  campus_student_id bigint,
  applicant_name text not null check (char_length(btrim(applicant_name)) between 1 and 160),
  admission_no text,
  fy          text check (fy is null or fy ~ '^[0-9]{4}-[0-9]{2}$'),
  portal      text not null check (portal in ('NSP', 'State portal', 'Other')),
  scheme_name text check (scheme_name is null or char_length(scheme_name) <= 160),
  portal_app_id text check (portal_app_id is null or char_length(portal_app_id) <= 60),
  status      text not null default 'applied' check (status in ('applied', 'verified', 'sanctioned', 'credited', 'rejected')),
  sanctioned  numeric(15,2) check (sanctioned is null or sanctioned >= 0),
  credited_on date,
  note        text check (note is null or char_length(note) <= 300),
  trail       jsonb not null default '[]',
  by_user     uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (num_nonnulls(payer_id, campus_student_id) = 1),
  check ((campus_student_id is null) = (campus_school_id is null)),
  foreign key (org_id, payer_id) references fin.payer (org_id, id) deferrable initially deferred
);
create unique index if not exists scholarship_govt_portal_id on fin.scholarship_govt (org_id, portal, portal_app_id) where portal_app_id is not null;
create index if not exists scholarship_govt_org on fin.scholarship_govt (org_id, status);
create index if not exists scholarship_govt_payer on fin.scholarship_govt (payer_id) where payer_id is not null;
create index if not exists scholarship_govt_campus on fin.scholarship_govt (campus_student_id) where campus_student_id is not null;

-- Row security, as every Finance table: the organisations the person may read (fin._orgs, worked out once per query).
-- No write grant: every change goes through the functions below.
do $$
declare t text;
begin
  foreach t in array array['scholarship_sponsor', 'scholarship_scheme', 'scholarship_application', 'scholarship_disbursement', 'scholarship_govt'] loop
    execute format('alter table fin.%I enable row level security', t);
    execute format('drop policy if exists %1$s_read on fin.%1$s', t);
    execute format('create policy %1$s_read on fin.%1$s for select to authenticated using (org_id = any ((select fin._orgs(%2$L))::uuid[]))', t, '_fee_all');
    execute format('revoke all on fin.%I from public, anon, authenticated', t);
    execute format('grant select on fin.%I to authenticated', t);
    execute format('grant all on fin.%I to service_role', t);
    perform fin.audit_attach(('fin.' || t)::regclass);
    perform fin.attach_write_guard(('fin.' || t)::regclass);
  end loop;
end $$;
grant usage, select on all sequences in schema fin to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------------------------------
-- Is accounting (the books) set up here? Finance Basic has none; the scholarship records work the same, only no ledger entry is made.
create or replace function fin.scholarship_books_on(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from fin.settings s join fin.fee_settings f on f.org_id = s.org_id
                  where s.org_id = p_org and s.receivable_account is not null and f.concession_account is not null)
$$;

-- The Finance books that receive a CampusTwin campus (the same routing the money links use); null when the campus has none.
create or replace function fin._scholarship_org_for_school(p_school bigint) returns uuid
language sql stable security definer set search_path = '' as $$
  select core.link_fin_org(core.account_of_school(p_school), 'school:' || p_school)
$$;

create or replace function fin._scholarship_money(p numeric) returns text
language sql immutable set search_path = '' as $$ select to_char(coalesce(p, 0), 'FM99,99,99,990.00') $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Finance: setup
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function fin.scholarship_sponsor_save(p_org uuid, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := nullif(p ->> 'id', '')::bigint; v_name text := btrim(coalesce(p ->> 'name', '')); v_party bigint := nullif(p ->> 'party_id', '')::bigint;
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot change scholarship sponsors'; end if;
  if char_length(v_name) < 2 then raise exception 'Enter the sponsor''s name'; end if;
  if v_party is not null and not exists (select 1 from fin.party x where x.id = v_party and x.org_id = p_org) then raise exception 'Choose the party from the list'; end if;
  if v_id is null then
    insert into fin.scholarship_sponsor (org_id, name, kind, party_id, contact, note)
    values (p_org, v_name, coalesce(nullif(p ->> 'kind', ''), 'private'), v_party, nullif(btrim(coalesce(p ->> 'contact', '')), ''), nullif(btrim(coalesce(p ->> 'note', '')), ''))
    returning id into v_id;
  else
    update fin.scholarship_sponsor set name = v_name, kind = coalesce(nullif(p ->> 'kind', ''), kind), party_id = v_party,
           contact = nullif(btrim(coalesce(p ->> 'contact', '')), ''), note = nullif(btrim(coalesce(p ->> 'note', '')), ''),
           active = coalesce((p ->> 'active')::boolean, active)
     where id = v_id and org_id = p_org;
    if not found then raise exception 'That sponsor could not be found'; end if;
  end if;
  return v_id;
exception
  when unique_violation then raise exception 'A sponsor with this name already exists';
  when check_violation then raise exception 'Check the sponsor''s details';
end $$;

create or replace function fin.scholarship_scheme_save(p_org uuid, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint := nullif(p ->> 'id', '')::bigint; v_name text := btrim(coalesce(p ->> 'name', '')); v_sp bigint := nullif(p ->> 'sponsor_id', '')::bigint;
  v_fy text := nullif(btrim(coalesce(p ->> 'fy', '')), ''); v_ak text := coalesce(nullif(p ->> 'amount_kind', ''), 'amount'); v_amt numeric := coalesce(nullif(p ->> 'amount', '')::numeric, 0);
  v_docs text[] := coalesce((select array_agg(left(btrim(x), 80)) from jsonb_array_elements_text(coalesce(p -> 'docs_required', '[]'::jsonb)) x where btrim(x) <> ''), '{}');
begin
  if not fin.has_role(p_org, 'finance_head') then raise exception 'Only the Finance Head can set up scholarships'; end if;
  if char_length(v_name) < 2 then raise exception 'Give the scheme a name'; end if;
  if coalesce(p ->> 'kind', '') not in ('merit', 'need', 'sports', 'government', 'sponsor') then raise exception 'Choose the type of scheme'; end if;
  if v_ak not in ('amount', 'percent') then raise exception 'Choose amount or percent'; end if;
  if v_amt <= 0 then raise exception 'Enter the amount or the percent of fee'; end if;
  if v_ak = 'percent' and v_amt > 100 then raise exception 'A percent is at most 100'; end if;
  if v_fy is not null and v_fy !~ '^[0-9]{4}-[0-9]{2}$' then raise exception 'Write the year like 2026-27'; end if;
  if v_sp is not null and not exists (select 1 from fin.scholarship_sponsor s where s.id = v_sp and s.org_id = p_org) then raise exception 'Choose a sponsor from the list'; end if;
  if v_id is null then
    insert into fin.scholarship_scheme (org_id, name, kind, sponsor_id, fy, amount_kind, amount, seats, fund_total, eligibility, docs_required, opens_on, closes_on)
    values (p_org, v_name, p ->> 'kind', v_sp, v_fy, v_ak, round(v_amt, 2), nullif(p ->> 'seats', '')::int, nullif(p ->> 'fund_total', '')::numeric,
            nullif(btrim(coalesce(p ->> 'eligibility', '')), ''), v_docs, nullif(p ->> 'opens_on', '')::date, nullif(p ->> 'closes_on', '')::date)
    returning id into v_id;
  else
    update fin.scholarship_scheme set name = v_name, kind = p ->> 'kind', sponsor_id = v_sp, fy = v_fy, amount_kind = v_ak, amount = round(v_amt, 2),
           seats = nullif(p ->> 'seats', '')::int, fund_total = nullif(p ->> 'fund_total', '')::numeric, eligibility = nullif(btrim(coalesce(p ->> 'eligibility', '')), ''),
           docs_required = v_docs, opens_on = nullif(p ->> 'opens_on', '')::date, closes_on = nullif(p ->> 'closes_on', '')::date
     where id = v_id and org_id = p_org;
    if not found then raise exception 'That scheme could not be found'; end if;
  end if;
  return v_id;
exception
  when unique_violation then raise exception 'A scheme with this name already exists for this year';
  when check_violation then raise exception 'Check the dates, seats and amounts';
end $$;

create or replace function fin.scholarship_scheme_status(p_org uuid, p_id bigint, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not fin.has_role(p_org, 'finance_head') then raise exception 'Only the Finance Head can open or close a scheme'; end if;
  if p_status not in ('draft', 'open', 'closed') then raise exception 'Unknown status'; end if;
  update fin.scholarship_scheme set status = p_status where id = p_id and org_id = p_org;
  if not found then raise exception 'That scheme could not be found'; end if;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Finance: people (payers, and CampusTwin students of the campuses whose books are this organisation)
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function fin.scholarship_find_people(p_org uuid, p_q text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare t text := replace(replace(btrim(coalesce(p_q, '')), '%', ' '), ',', ' '); v jsonb;
begin
  if not fin._fee_all(p_org) then raise exception 'You cannot read scholarships'; end if;
  if char_length(t) < 2 then return '[]'::jsonb; end if;
  select coalesce(jsonb_agg(x), '[]'::jsonb) into v from (
    select jsonb_build_object('payer_id', p.id, 'name', p.name, 'admission_no', p.admission_no, 'class_key', p.class_key, 'source', 'payer') x
      from fin.payer p where p.org_id = p_org and p.status = 'active' and (p.name ilike '%' || t || '%' or p.admission_no ilike '%' || t || '%') order by p.name limit 8
    ) a;
  v := v || coalesce((
    select jsonb_agg(jsonb_build_object('campus_student_id', st.id, 'school_id', st.school_id, 'name', st.full_name, 'admission_no', st.admission_no, 'source', 'campus'))
      from (select s.id, s.school_id, s.full_name, s.admission_no from public.student s
             where s.school_id in (select sc from core.account_schools(core.account_of_org(p_org)) sc where fin._scholarship_org_for_school(sc) = p_org)
               and (s.full_name ilike '%' || t || '%' or s.admission_no ilike '%' || t || '%') order by s.full_name limit 8) st), '[]'::jsonb);
  return v;
end $$;

-- Resolve an applicant {payer_id} or {campus_student_id} of this organisation to the columns a row stores.
create or replace function fin._scholarship_applicant(p_org uuid, p jsonb)
returns table (payer_id bigint, campus_school_id bigint, campus_student_id bigint, name text, admission_no text, class_key text)
language plpgsql stable security definer set search_path = '' as $$
declare v_p bigint := nullif(p ->> 'payer_id', '')::bigint; v_st bigint := nullif(p ->> 'campus_student_id', '')::bigint;
begin
  if v_p is not null then
    return query select x.id, null::bigint, null::bigint, x.name, x.admission_no, x.class_key from fin.payer x where x.id = v_p and x.org_id = p_org;
  elsif v_st is not null then
    return query select null::bigint, s.school_id, s.id, s.full_name, s.admission_no, null::text from public.student s
      where s.id = v_st and fin._scholarship_org_for_school(s.school_id) = p_org;
  end if;
  if not found then raise exception 'Choose the student from the list'; end if;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Applications: staff enter one for a payer or a campus student; the family does it through public.scholarship_apply
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function fin._scholarship_add(p_org uuid, p_scheme bigint, p_applicant jsonb, p_statement text, p_docs_note text, p_family boolean)
returns bigint language plpgsql security definer set search_path = '' as $$
declare s fin.scholarship_scheme; a record; v_today date := (now() at time zone 'Asia/Kolkata')::date; v_id bigint;
begin
  select * into s from fin.scholarship_scheme where id = p_scheme and org_id = p_org;
  if s.id is null or s.status <> 'open' then raise exception 'This scholarship is not open for applications'; end if;
  if p_family and ((s.opens_on is not null and v_today < s.opens_on) or (s.closes_on is not null and v_today > s.closes_on)) then
    raise exception 'Applications for this scholarship are open from % to %', coalesce(to_char(s.opens_on, 'DD Mon YYYY'), 'now'), coalesce(to_char(s.closes_on, 'DD Mon YYYY'), 'further notice');
  end if;
  select * into a from fin._scholarship_applicant(p_org, p_applicant);
  insert into fin.scholarship_application (org_id, scheme_id, payer_id, campus_school_id, campus_student_id, applicant_name, admission_no, class_key, by_family, statement, docs_note)
  values (p_org, s.id, a.payer_id, a.campus_school_id, a.campus_student_id, a.name, a.admission_no, a.class_key, p_family,
          nullif(btrim(coalesce(p_statement, '')), ''), nullif(btrim(coalesce(p_docs_note, '')), ''))
  returning id into v_id;
  return v_id;
exception when unique_violation then raise exception 'An application for this scholarship already exists for this student';
end $$;

create or replace function fin.scholarship_enter(p_org uuid, p_scheme bigint, p_applicant jsonb, p_statement text default null, p_docs_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot enter scholarship applications'; end if;
  return fin._scholarship_add(p_org, p_scheme, p_applicant, p_statement, p_docs_note, false);
end $$;

create or replace function fin.scholarship_withdraw(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare a fin.scholarship_application;
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot change scholarship applications'; end if;
  select * into a from fin.scholarship_application where id = p_id and org_id = p_org for update;
  if a.id is null then raise exception 'That application could not be found'; end if;
  if a.status not in ('submitted', 'shortlisted') then raise exception 'This application has already been decided'; end if;
  update fin.scholarship_application set status = 'withdrawn' where id = a.id;
end $$;

-- Shortlist, approve with the amount awarded, or reject with a reason; also ticks that the documents are verified.
create or replace function fin.scholarship_decide(p_org uuid, p_id bigint, p_status text, p_reason text default null, p_amount numeric default null, p_docs_ok boolean default null)
returns void language plpgsql security definer set search_path = '' as $$
declare a fin.scholarship_application; s fin.scholarship_scheme; v_n int; v_sum numeric;
begin
  if not fin._fee_approve(p_org) then raise exception 'Only an Approver or the Finance Head can decide scholarships'; end if;
  if p_status not in ('shortlisted', 'approved', 'rejected') then raise exception 'Unknown decision'; end if;
  select * into a from fin.scholarship_application where id = p_id and org_id = p_org for update;
  if a.id is null then raise exception 'That application could not be found'; end if;
  if a.status not in ('submitted', 'shortlisted') then raise exception 'This application has already been decided'; end if;
  select * into s from fin.scholarship_scheme where id = a.scheme_id for update;
  if p_status = 'rejected' and char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Say why it is rejected, so the student knows what to do'; end if;
  if p_status = 'approved' then
    if p_amount is null or round(p_amount, 2) <= 0 then raise exception 'Enter the amount awarded'; end if;
    select count(*), coalesce(sum(x.awarded), 0) into v_n, v_sum from fin.scholarship_application x where x.scheme_id = s.id and x.status = 'approved' and x.id <> a.id;
    if s.seats is not null and v_n >= s.seats then raise exception 'All % seats of this scholarship are taken', s.seats; end if;
    if s.fund_total is not null and v_sum + round(p_amount, 2) > s.fund_total then
      raise exception 'The fund of Rs % has Rs % left', fin._scholarship_money(s.fund_total), fin._scholarship_money(greatest(s.fund_total - v_sum, 0));
    end if;
  end if;
  update fin.scholarship_application set status = p_status, reason = nullif(btrim(coalesce(p_reason, '')), ''),
         awarded = case when p_status = 'approved' then round(p_amount, 2) else null end, docs_verified = coalesce(p_docs_ok, docs_verified),
         decided_by = case when p_status = 'shortlisted' then decided_by else auth.uid() end,
         decided_at = case when p_status = 'shortlisted' then decided_at else now() end
   where id = a.id;
end $$;

-- Open fee bills a credit can go to: demands of the payer, or the CampusTwin fee bills of the student.
create or replace function fin.scholarship_open_bills(p_org uuid, p_application bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a fin.scholarship_application; v jsonb;
begin
  if not fin._fee_all(p_org) then raise exception 'You cannot read scholarships'; end if;
  select * into a from fin.scholarship_application where id = p_application and org_id = p_org;
  if a.id is null then return '[]'::jsonb; end if;
  if a.payer_id is not null then
    select coalesce(jsonb_agg(jsonb_build_object('kind', 'demand', 'id', d.id, 'title', d.label, 'balance', d.net - d.paid) order by d.due_date), '[]'::jsonb) into v
      from fin.fee_demand d where d.org_id = p_org and d.payer_id = a.payer_id and d.status = 'open' and d.net - d.paid > 0;
  else
    select coalesce(jsonb_agg(jsonb_build_object('kind', 'campus', 'id', i.id, 'title', i.title, 'balance', greatest(i.amount - fees._net(i.id), 0)) order by i.due_date), '[]'::jsonb) into v
      from fees.fee_invoice i where i.school_id = a.campus_school_id and i.student_id = a.campus_student_id and i.status in ('due', 'part');
  end if;
  return v;
end $$;

-- Pay out an award. p_mode fee_credit: p_bill is the fee demand (payer) or the CampusTwin bill (campus student).
-- p_mode paid_out: p_account is the bank or cash account the money leaves (needed when the books are on). Returns
-- {"done": true, "id": ...} or {"done": false, "approval_id": ...} when Finance's payment rule needs a second person.
create or replace function fin.scholarship_disburse(p_org uuid, p_application bigint, p_mode text, p_amount numeric, p_bill bigint default null, p_account bigint default null,
                                                    p_reference text default null, p_paid_on date default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  a fin.scholarship_application; s fin.scholarship_scheme; d fin.fee_demand; inv fees.fee_invoice; st fin.settings; fs fin.fee_settings; pa fin.payer;
  v_done numeric; v_bal numeric; v_id bigint; v_v bigint; v_ap bigint; v_amt numeric := round(coalesce(p_amount, 0), 2); v_books boolean := fin.scholarship_books_on(p_org);
  v_demand bigint; v_inv bigint;
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot pay out scholarships'; end if;
  if p_mode not in ('fee_credit', 'paid_out') then raise exception 'Choose how it is paid'; end if;
  if v_amt <= 0 then raise exception 'Enter the amount'; end if;
  select * into a from fin.scholarship_application where id = p_application and org_id = p_org for update;
  if a.id is null or a.status <> 'approved' then raise exception 'Only an approved scholarship can be paid out'; end if;
  select * into s from fin.scholarship_scheme where id = a.scheme_id;
  select coalesce(sum(x.amount), 0) into v_done from fin.scholarship_disbursement x where x.application_id = a.id;
  if v_done + v_amt > a.awarded then
    raise exception 'Rs % of the Rs % awarded is left to pay out', fin._scholarship_money(a.awarded - v_done), fin._scholarship_money(a.awarded);
  end if;
  if v_books then select * into st from fin.settings where org_id = p_org; select * into fs from fin.fee_settings where org_id = p_org; end if;

  if p_mode = 'fee_credit' then
    if a.payer_id is not null then
      select * into d from fin.fee_demand where id = p_bill and org_id = p_org and payer_id = a.payer_id and status = 'open' for update;
      if d.id is null then raise exception 'Choose an open fee demand of this student'; end if;
      v_bal := d.net - d.paid;
      if v_amt > v_bal then raise exception 'The credit is more than the Rs % still due on that demand. Choose another demand or record it as paid out', fin._scholarship_money(greatest(v_bal, 0)); end if;
      if v_books and d.voucher_id is null then raise exception 'That demand is not in the books yet. Wait until the demand run is posted'; end if;
      pa := fin._fee_lock_payer(p_org, a.payer_id);
      with open as (select l.id, l.balance bal, sum(l.balance) over (order by l.id rows unbounded preceding) cum
                      from fin.fee_demand_line l where l.demand_id = d.id and l.balance > 0),
      take as (select id, least(bal, greatest(0, v_amt - (cum - bal))) w from open)
      update fin.fee_demand_line l set waived = l.waived + t.w from take t where l.id = t.id and t.w > 0;
      perform fin._demand_refresh(array[d.id]);
      if v_books then
        v_v := fin._fee_journal(p_org, fin.today(), left('Scholarship ' || s.name || ' ' || pa.name || ' ' || pa.admission_no, 500), jsonb_build_array(
          jsonb_build_object('account_id', fs.concession_account, 'debit', v_amt, 'memo', 'Scholarship: ' || left(s.name, 60)),
          jsonb_build_object('account_id', st.receivable_account, 'party_id', pa.party_id, 'credit', v_amt)));
      end if;
      insert into fin.fee_adjustment (org_id, kind, payer_id, demand_id, amount, reason, voucher_id)
      values (p_org, 'waiver', a.payer_id, d.id, v_amt, left('Scholarship: ' || s.name, 300), v_v);
      v_demand := d.id;
    else
      select * into inv from fees.fee_invoice where id = p_bill and school_id = a.campus_school_id and student_id = a.campus_student_id for update;
      if inv.id is null or inv.status not in ('due', 'part') then raise exception 'Choose an open fee bill of this student'; end if;
      v_bal := round(inv.amount - fees._net(inv.id), 2);
      if v_amt > v_bal then raise exception 'The credit is more than the Rs % still due on that bill. Choose another bill or record it as paid out', fin._scholarship_money(greatest(v_bal, 0)); end if;
      perform set_config('fees.internal', '1', true);
      insert into fees.fee_invoice_line (invoice_id, amount, kind, label, school_id) values (inv.id, v_amt, 'concession', left('Scholarship: ' || s.name, 80), inv.school_id);
      perform set_config('fees.internal', '', true);
      v_inv := inv.id;
    end if;
  else
    if char_length(btrim(coalesce(p_reference, ''))) < 3 then raise exception 'Enter the bank transfer reference'; end if;
    if p_paid_on is null or p_paid_on > fin.today() then raise exception 'Enter the date it was paid (not in the future)'; end if;
    if v_books and (p_account is null or not exists (select 1 from fin.account x where x.id = p_account and x.org_id = p_org and x.account_type in ('bank', 'cash') and x.active and not x.is_group)) then
      raise exception 'Choose the bank or cash account the money leaves from';
    end if;
    v_ap := fin.approval_request(p_org, 'payment', 'scholarship:' || a.id || ':' || v_done::text, v_amt,
              'Scholarship ' || s.name || ': pay ' || v_amt || ' to ' || a.applicant_name || ' (' || coalesce(a.admission_no, '') || ')',
              jsonb_build_object('application_id', a.id, 'amount', v_amt));
    if v_ap is not null then return jsonb_build_object('done', false, 'approval_id', v_ap); end if;
    if v_books then
      v_v := fin._fee_journal(p_org, p_paid_on, left('Scholarship paid ' || s.name || ' ' || a.applicant_name, 500), jsonb_build_array(
        jsonb_build_object('account_id', fs.concession_account, 'debit', v_amt, 'memo', 'Scholarship: ' || left(s.name, 60)),
        jsonb_build_object('account_id', p_account, 'credit', v_amt, 'memo', left('Ref ' || btrim(p_reference), 100))));
    end if;
  end if;
  insert into fin.scholarship_disbursement (org_id, application_id, scheme_id, amount, mode, demand_id, campus_invoice_id, voucher_id, account_id, reference, paid_on, note)
  values (p_org, a.id, a.scheme_id, v_amt, p_mode, v_demand, v_inv, v_v, case when p_mode = 'paid_out' then p_account end,
          case when p_mode = 'paid_out' then left(btrim(p_reference), 80) end, case when p_mode = 'paid_out' then p_paid_on end, nullif(btrim(coalesce(p_note, '')), ''))
  returning id into v_id;
  return jsonb_build_object('done', true, 'id', v_id);
end $$;

-- Government scholarship portals (NSP, state): the application id and where it stands.
create or replace function fin.scholarship_govt_save(p_org uuid, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint := nullif(p ->> 'id', '')::bigint; v_status text := coalesce(nullif(p ->> 'status', ''), 'applied'); o fin.scholarship_govt; a record;
  v_fy text := nullif(btrim(coalesce(p ->> 'fy', '')), ''); v_sanc numeric := nullif(p ->> 'sanctioned', '')::numeric; v_cr date := nullif(p ->> 'credited_on', '')::date;
  v_note text := nullif(btrim(coalesce(p ->> 'note', '')), ''); v_trail jsonb;
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot record government scholarships'; end if;
  if coalesce(p ->> 'portal', '') not in ('NSP', 'State portal', 'Other') then raise exception 'Choose the portal'; end if;
  if v_status not in ('applied', 'verified', 'sanctioned', 'credited', 'rejected') then raise exception 'Unknown status'; end if;
  if v_status = 'rejected' and v_note is null then raise exception 'Say why the portal rejected it'; end if;
  if v_status in ('sanctioned', 'credited') and (v_sanc is null or v_sanc <= 0) then raise exception 'Enter the amount sanctioned'; end if;
  if v_status = 'credited' and v_cr is null then raise exception 'Enter the date the amount was credited'; end if;
  if v_fy is not null and v_fy !~ '^[0-9]{4}-[0-9]{2}$' then raise exception 'Write the year like 2026-27'; end if;
  v_trail := jsonb_build_object('status', v_status, 'on', now(), 'by', (select u.email from auth.users u where u.id = auth.uid()), 'note', v_note);
  if v_id is null then
    select * into a from fin._scholarship_applicant(p_org, p);
    insert into fin.scholarship_govt (org_id, payer_id, campus_school_id, campus_student_id, applicant_name, admission_no, fy, portal, scheme_name, portal_app_id, status, sanctioned, credited_on, note, trail)
    values (p_org, a.payer_id, a.campus_school_id, a.campus_student_id, a.name, a.admission_no, v_fy, p ->> 'portal', nullif(btrim(coalesce(p ->> 'scheme_name', '')), ''),
            nullif(btrim(coalesce(p ->> 'portal_app_id', '')), ''), v_status, v_sanc, v_cr, v_note, jsonb_build_array(v_trail))
    returning id into v_id;
  else
    select * into o from fin.scholarship_govt where id = v_id and org_id = p_org for update;
    if o.id is null then raise exception 'That record could not be found'; end if;
    update fin.scholarship_govt set fy = v_fy, portal = p ->> 'portal', scheme_name = nullif(btrim(coalesce(p ->> 'scheme_name', '')), ''),
           portal_app_id = nullif(btrim(coalesce(p ->> 'portal_app_id', '')), ''), status = v_status, sanctioned = v_sanc, credited_on = v_cr, note = v_note,
           trail = case when o.status is distinct from v_status then o.trail || jsonb_build_array(v_trail) else o.trail end, by_user = auth.uid(), updated_at = now()
     where id = v_id;
  end if;
  return v_id;
exception
  when unique_violation then raise exception 'This portal application id is already recorded';
  when check_violation then raise exception 'Check the amounts and dates';
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- CampusTwin side (students and parents only): schemes open for the student's campus, apply, my applications and awards.
-- The student is resolved to the Finance books of their campus through the money-link routing; no books = nothing offered.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.scholarship_open(p_student bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint; v_org uuid; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not coalesce(app.owns_student(p_student), false) then raise exception 'That student could not be found'; end if;
  select school_id into v_school from public.student where id = p_student;
  v_org := fin._scholarship_org_for_school(v_school);
  if v_org is null then return jsonb_build_object('offered', false, 'schemes', '[]'::jsonb); end if;
  return jsonb_build_object('offered', true, 'schemes', coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'kind', s.kind, 'fy', s.fy, 'amount_kind', s.amount_kind, 'amount', s.amount, 'seats', s.seats,
             'eligibility', s.eligibility, 'docs_required', s.docs_required, 'opens_on', s.opens_on, 'closes_on', s.closes_on,
             'applied', exists (select 1 from fin.scholarship_application x where x.scheme_id = s.id and x.campus_student_id = p_student and x.status <> 'withdrawn')) order by s.closes_on nulls last, s.name)
      from fin.scholarship_scheme s
     where s.org_id = v_org and s.status = 'open' and (s.opens_on is null or v_today >= s.opens_on) and (s.closes_on is null or v_today <= s.closes_on)), '[]'::jsonb));
end $$;

create or replace function public.scholarship_apply(p_scheme bigint, p_student bigint, p_statement text default null, p_docs_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint; v_org uuid;
begin
  if not coalesce(app.owns_student(p_student), false) then raise exception 'You can apply only for yourself or your child'; end if;
  select school_id into v_school from public.student where id = p_student;
  v_org := fin._scholarship_org_for_school(v_school);
  if v_org is null then raise exception 'Scholarships are not offered here'; end if;
  return fin._scholarship_add(v_org, p_scheme, jsonb_build_object('campus_student_id', p_student), p_statement, p_docs_note, true);
end $$;

create or replace function public.scholarship_withdraw(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare a fin.scholarship_application;
begin
  select * into a from fin.scholarship_application where id = p_id for update;
  if a.id is null or a.campus_student_id is null or not coalesce(app.owns_student(a.campus_student_id), false) then raise exception 'That application could not be found'; end if;
  if a.status not in ('submitted', 'shortlisted') then raise exception 'This application has already been decided'; end if;
  update fin.scholarship_application set status = 'withdrawn' where id = a.id;
end $$;

-- Everything one student sees: applications with awards and payments, and the government portal records.
create or replace function public.scholarship_my(p_student bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint; v_org uuid;
begin
  if not coalesce(app.owns_student(p_student), false) then raise exception 'That student could not be found'; end if;
  select school_id into v_school from public.student where id = p_student;
  v_org := fin._scholarship_org_for_school(v_school);
  if v_org is null then return jsonb_build_object('offered', false, 'applications', '[]'::jsonb, 'govt', '[]'::jsonb); end if;
  return jsonb_build_object('offered', true,
    'applications', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'scheme', s.name, 'kind', s.kind, 'status', a.status, 'awarded', a.awarded, 'reason', a.reason, 'created_at', a.created_at,
               'paid', (select coalesce(sum(d.amount), 0) from fin.scholarship_disbursement d where d.application_id = a.id),
               'payments', coalesce((select jsonb_agg(jsonb_build_object('amount', d.amount, 'mode', d.mode, 'reference', d.reference, 'paid_on', d.paid_on, 'created_at', d.created_at,
                          'bill', (select i.title from fees.fee_invoice i where i.id = d.campus_invoice_id)) order by d.id)
                          from fin.scholarship_disbursement d where d.application_id = a.id), '[]'::jsonb)) order by a.id desc)
        from fin.scholarship_application a join fin.scholarship_scheme s on s.id = a.scheme_id
       where a.org_id = v_org and a.campus_student_id = p_student), '[]'::jsonb),
    'govt', coalesce((
      select jsonb_agg(jsonb_build_object('id', g.id, 'portal', g.portal, 'scheme', g.scheme_name, 'portal_app_id', g.portal_app_id, 'fy', g.fy, 'status', g.status,
               'sanctioned', g.sanctioned, 'credited_on', g.credited_on, 'note', g.note) order by g.updated_at desc)
        from fin.scholarship_govt g where g.org_id = v_org and g.campus_student_id = p_student), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
revoke all on function fin.scholarship_books_on(uuid), fin._scholarship_org_for_school(bigint), fin._scholarship_money(numeric),
  fin._scholarship_applicant(uuid, jsonb), fin._scholarship_add(uuid, bigint, jsonb, text, text, boolean) from public, anon, authenticated;
grant execute on function fin.scholarship_books_on(uuid) to authenticated, service_role;
revoke all on function fin.scholarship_sponsor_save(uuid, jsonb), fin.scholarship_scheme_save(uuid, jsonb), fin.scholarship_scheme_status(uuid, bigint, text),
  fin.scholarship_find_people(uuid, text), fin.scholarship_enter(uuid, bigint, jsonb, text, text), fin.scholarship_withdraw(uuid, bigint),
  fin.scholarship_decide(uuid, bigint, text, text, numeric, boolean), fin.scholarship_open_bills(uuid, bigint),
  fin.scholarship_disburse(uuid, bigint, text, numeric, bigint, bigint, text, date, text), fin.scholarship_govt_save(uuid, jsonb),
  public.scholarship_open(bigint), public.scholarship_apply(bigint, bigint, text, text), public.scholarship_withdraw(bigint), public.scholarship_my(bigint) from public, anon;
grant execute on function fin.scholarship_sponsor_save(uuid, jsonb), fin.scholarship_scheme_save(uuid, jsonb), fin.scholarship_scheme_status(uuid, bigint, text),
  fin.scholarship_find_people(uuid, text), fin.scholarship_enter(uuid, bigint, jsonb, text, text), fin.scholarship_withdraw(uuid, bigint),
  fin.scholarship_decide(uuid, bigint, text, text, numeric, boolean), fin.scholarship_open_bills(uuid, bigint),
  fin.scholarship_disburse(uuid, bigint, text, numeric, bigint, bigint, text, date, text), fin.scholarship_govt_save(uuid, jsonb),
  public.scholarship_open(bigint), public.scholarship_apply(bigint, bigint, text, text), public.scholarship_withdraw(bigint), public.scholarship_my(bigint) to authenticated, service_role;

commit;
notify pgrst, 'reload schema';

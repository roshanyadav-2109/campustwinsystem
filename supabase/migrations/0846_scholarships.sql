-- 0846: Scholarships and sponsorships (build-later #4). Plan and competitor comparison: eternity-plans/scholarships.md.
--   - Schemes (merit, need, sports, government, sponsor) with sponsor, year, amount or % of fee, seats, fund, eligibility,
--     documents required and an application window. Students (colleges) and parents (schools) apply in the app; the office
--     (office, registrar, finance head) shortlists, approves with the amount awarded, or rejects with a reason.
--   - Disbursement: an award is credited to a fee bill (a concession line "Scholarship: <scheme>", as a waiver is) or recorded
--     as paid out (bank transfer reference). Never more than the award. History per student.
--   - Government scholarship tracking (NSP, state portals): the portal application id and status, entered by staff.
--   - Sponsors list. Reports are read from these tables by the app.
-- Every table has school_id and a restrictive school rule; people read their own rows, the office, principal and Management
-- read all; every write goes through a function below (no direct write grant), as the rest of the fees tables.
-- scripts/test-0846.sql: the flow end to end, the refusals, and that one school never sees another's rows.
-- Undo: drop the five tables fees.scholarship_* and the functions public.scholarship_* (nothing else uses them).

create table if not exists fees.scholarship_sponsor (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  kind text not null default 'private' check (kind in ('government', 'trust', 'company', 'alumni', 'individual', 'private')),
  contact text check (contact is null or char_length(contact) <= 200),
  note text check (note is null or char_length(note) <= 300),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists scholarship_sponsor_name on fees.scholarship_sponsor (school_id, lower(btrim(name)));

create table if not exists fees.scholarship_scheme (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  kind text not null check (kind in ('merit', 'need', 'sports', 'government', 'sponsor')),
  sponsor_id bigint references fees.scholarship_sponsor(id) on delete set null,
  academic_year_id bigint references public.academic_year(id) on delete set null,
  amount_kind text not null default 'amount' check (amount_kind in ('amount', 'percent')),
  amount numeric(12,2) not null default 0 check (amount >= 0 and (amount_kind <> 'percent' or amount <= 100)),
  seats integer check (seats is null or seats > 0),
  fund_total numeric(14,2) check (fund_total is null or fund_total >= 0),
  eligibility text check (eligibility is null or char_length(eligibility) <= 1000),
  docs_required text[] not null default '{}',
  opens_on date, closes_on date,
  status text not null default 'draft' check (status in ('draft', 'open', 'closed')),
  created_by bigint references public.staff(id) on delete set null,
  created_at timestamptz not null default now(),
  check (closes_on is null or opens_on is null or closes_on >= opens_on)
);
create unique index if not exists scholarship_scheme_name on fees.scholarship_scheme (school_id, lower(btrim(name)), coalesce(academic_year_id, 0));
create index if not exists scholarship_scheme_sponsor on fees.scholarship_scheme (sponsor_id);
create index if not exists scholarship_scheme_year on fees.scholarship_scheme (academic_year_id);

create table if not exists fees.scholarship_application (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  scheme_id bigint not null references fees.scholarship_scheme(id) on delete cascade,
  student_id bigint not null references public.student(id) on delete cascade,
  applied_by uuid default auth.uid(),
  applied_name text,
  statement text check (statement is null or char_length(statement) <= 1000),
  docs_note text check (docs_note is null or char_length(docs_note) <= 500),
  docs_verified boolean not null default false,
  status text not null default 'submitted' check (status in ('submitted', 'shortlisted', 'approved', 'rejected', 'withdrawn')),
  awarded numeric(12,2) check (awarded is null or awarded > 0),
  reason text check (reason is null or char_length(reason) <= 500),
  decided_by bigint references public.staff(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  unique (scheme_id, student_id)
);
create index if not exists scholarship_application_student on fees.scholarship_application (student_id);
create index if not exists scholarship_application_school on fees.scholarship_application (school_id, status);

create table if not exists fees.scholarship_disbursement (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  application_id bigint not null references fees.scholarship_application(id) on delete cascade,
  scheme_id bigint not null references fees.scholarship_scheme(id) on delete cascade,
  student_id bigint not null references public.student(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  mode text not null check (mode in ('fee_credit', 'paid_out')),
  invoice_id bigint references fees.fee_invoice(id) on delete set null,
  reference text check (reference is null or char_length(reference) <= 80),
  paid_on date,
  note text check (note is null or char_length(note) <= 300),
  by_staff bigint references public.staff(id) on delete set null,
  created_at timestamptz not null default now(),
  check (mode <> 'paid_out' or (reference is not null and paid_on is not null))
);
create index if not exists scholarship_disbursement_app on fees.scholarship_disbursement (application_id);
create index if not exists scholarship_disbursement_student on fees.scholarship_disbursement (student_id);
create index if not exists scholarship_disbursement_scheme on fees.scholarship_disbursement (scheme_id);
create index if not exists scholarship_disbursement_invoice on fees.scholarship_disbursement (invoice_id);

create table if not exists fees.scholarship_govt (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  student_id bigint not null references public.student(id) on delete cascade,
  academic_year_id bigint references public.academic_year(id) on delete set null,
  portal text not null check (portal in ('NSP', 'State portal', 'Other')),
  scheme_name text check (scheme_name is null or char_length(scheme_name) <= 160),
  portal_app_id text check (portal_app_id is null or char_length(portal_app_id) <= 60),
  status text not null default 'applied' check (status in ('applied', 'verified', 'sanctioned', 'credited', 'rejected')),
  sanctioned numeric(12,2) check (sanctioned is null or sanctioned >= 0),
  credited_on date,
  note text check (note is null or char_length(note) <= 300),
  trail jsonb not null default '[]',
  by_staff bigint references public.staff(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists scholarship_govt_portal_id on fees.scholarship_govt (school_id, student_id, portal, portal_app_id) where portal_app_id is not null;
create index if not exists scholarship_govt_student on fees.scholarship_govt (student_id);
create index if not exists scholarship_govt_school on fees.scholarship_govt (school_id, status);
create index if not exists scholarship_govt_year on fees.scholarship_govt (academic_year_id);

-- Access: the school's own rows only (restrictive); the office, principal and Management read all; a family reads its own
-- children's applications, awards and portal records; everyone in the school reads the open and closed schemes.
do $$
declare t text;
begin
  foreach t in array array['scholarship_sponsor', 'scholarship_scheme', 'scholarship_application', 'scholarship_disbursement', 'scholarship_govt'] loop
    execute format('alter table fees.%I enable row level security', t);
    execute format('drop policy if exists %1$s_tenant on fees.%1$s', t);
    execute format('create policy %1$s_tenant on fees.%1$s as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('revoke all on fees.%I from anon, authenticated', t);
    execute format('grant select on fees.%I to authenticated', t);
    execute format('grant all on fees.%I to service_role', t);
  end loop;
end $$;
drop policy if exists scholarship_sponsor_read on fees.scholarship_sponsor;
create policy scholarship_sponsor_read on fees.scholarship_sponsor for select to authenticated
  using ((select app.is_finance() or app.is_admin_scope() or app.is_management()));
drop policy if exists scholarship_scheme_read on fees.scholarship_scheme;
create policy scholarship_scheme_read on fees.scholarship_scheme for select to authenticated
  using (status in ('open', 'closed') or (select app.is_finance() or app.is_admin_scope() or app.is_management()));
drop policy if exists scholarship_application_read on fees.scholarship_application;
create policy scholarship_application_read on fees.scholarship_application for select to authenticated
  using ((select app.is_finance() or app.is_admin_scope() or app.is_management()) or student_id in (select app.my_owned_students()));
drop policy if exists scholarship_disbursement_read on fees.scholarship_disbursement;
create policy scholarship_disbursement_read on fees.scholarship_disbursement for select to authenticated
  using ((select app.is_finance() or app.is_admin_scope() or app.is_management()) or student_id in (select app.my_owned_students()));
drop policy if exists scholarship_govt_read on fees.scholarship_govt;
create policy scholarship_govt_read on fees.scholarship_govt for select to authenticated
  using ((select app.is_finance() or app.is_admin_scope() or app.is_management()) or student_id in (select app.my_owned_students()));

do $$
declare r record;
begin
  for r in select * from (values ('scholarship_sponsor', 'Scholarship sponsor'), ('scholarship_scheme', 'Scholarship scheme'), ('scholarship_application', 'Scholarship application'),
                                 ('scholarship_disbursement', 'Scholarship payment'), ('scholarship_govt', 'Government scholarship')) x(tbl, words) loop
    execute format('drop trigger if exists trg_log_change on fees.%I', r.tbl);
    execute format('create trigger trg_log_change after insert or update or delete on fees.%I for each row execute function public.log_change(%L)', r.tbl, r.words);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Writes
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.scholarship_sponsor_save(p jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_id bigint := nullif(p ->> 'id', '')::bigint; v_name text := btrim(coalesce(p ->> 'name', ''));
begin
  if v_school is null or not coalesce(app.is_finance(), false) then raise exception 'Only the office can change sponsors'; end if;
  if char_length(v_name) < 2 then raise exception 'Enter the sponsor''s name'; end if;
  if v_id is null then
    insert into fees.scholarship_sponsor (school_id, name, kind, contact, note)
    values (v_school, v_name, coalesce(nullif(p ->> 'kind', ''), 'private'), nullif(btrim(coalesce(p ->> 'contact', '')), ''), nullif(btrim(coalesce(p ->> 'note', '')), ''))
    returning id into v_id;
  else
    update fees.scholarship_sponsor set name = v_name, kind = coalesce(nullif(p ->> 'kind', ''), kind), contact = nullif(btrim(coalesce(p ->> 'contact', '')), ''),
           note = nullif(btrim(coalesce(p ->> 'note', '')), ''), active = coalesce((p ->> 'active')::boolean, active)
     where id = v_id and school_id = v_school;
    if not found then raise exception 'That sponsor could not be found'; end if;
  end if;
  return v_id;
exception
  when unique_violation then raise exception 'A sponsor with this name already exists';
  when check_violation then raise exception 'Check the sponsor''s details';
end $$;

create or replace function public.scholarship_scheme_save(p jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_school bigint := public.current_school_id(); v_id bigint := nullif(p ->> 'id', '')::bigint; v_name text := btrim(coalesce(p ->> 'name', ''));
  v_sp bigint := nullif(p ->> 'sponsor_id', '')::bigint; v_year bigint := nullif(p ->> 'academic_year_id', '')::bigint;
  v_ak text := coalesce(nullif(p ->> 'amount_kind', ''), 'amount'); v_amt numeric := coalesce(nullif(p ->> 'amount', '')::numeric, 0);
  v_docs text[] := coalesce((select array_agg(left(btrim(x), 80)) from jsonb_array_elements_text(coalesce(p -> 'docs_required', '[]'::jsonb)) x where btrim(x) <> ''), '{}');
begin
  if v_school is null or not coalesce(app.is_finance(), false) then raise exception 'Only the office can set up scholarships'; end if;
  if char_length(v_name) < 2 then raise exception 'Give the scheme a name'; end if;
  if coalesce(p ->> 'kind', '') not in ('merit', 'need', 'sports', 'government', 'sponsor') then raise exception 'Choose the type of scheme'; end if;
  if v_ak not in ('amount', 'percent') then raise exception 'Choose amount or percent'; end if;
  if v_amt <= 0 then raise exception 'Enter the amount or the percent of fee'; end if;
  if v_ak = 'percent' and v_amt > 100 then raise exception 'A percent is at most 100'; end if;
  if v_sp is not null and not exists (select 1 from fees.scholarship_sponsor s where s.id = v_sp and s.school_id = v_school) then raise exception 'Choose a sponsor from the list'; end if;
  if v_year is not null and not exists (select 1 from public.academic_year y where y.id = v_year and y.school_id = v_school) then raise exception 'Choose an academic year from the list'; end if;
  if v_id is null then
    insert into fees.scholarship_scheme (school_id, name, kind, sponsor_id, academic_year_id, amount_kind, amount, seats, fund_total, eligibility, docs_required, opens_on, closes_on, created_by)
    values (v_school, v_name, p ->> 'kind', v_sp, v_year, v_ak, round(v_amt, 2), nullif(p ->> 'seats', '')::int, nullif(p ->> 'fund_total', '')::numeric,
            nullif(btrim(coalesce(p ->> 'eligibility', '')), ''), v_docs, nullif(p ->> 'opens_on', '')::date, nullif(p ->> 'closes_on', '')::date, app.my_staff_id())
    returning id into v_id;
  else
    update fees.scholarship_scheme set name = v_name, kind = p ->> 'kind', sponsor_id = v_sp, academic_year_id = v_year, amount_kind = v_ak, amount = round(v_amt, 2),
           seats = nullif(p ->> 'seats', '')::int, fund_total = nullif(p ->> 'fund_total', '')::numeric, eligibility = nullif(btrim(coalesce(p ->> 'eligibility', '')), ''),
           docs_required = v_docs, opens_on = nullif(p ->> 'opens_on', '')::date, closes_on = nullif(p ->> 'closes_on', '')::date
     where id = v_id and school_id = v_school;
    if not found then raise exception 'That scheme could not be found'; end if;
  end if;
  return v_id;
exception
  when unique_violation then raise exception 'A scheme with this name already exists for this year';
  when check_violation then raise exception 'Check the dates, seats and amounts';
end $$;

create or replace function public.scholarship_scheme_status(p_id bigint, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office can open or close a scheme'; end if;
  if p_status not in ('draft', 'open', 'closed') then raise exception 'Unknown status'; end if;
  update fees.scholarship_scheme set status = p_status where id = p_id and school_id = public.current_school_id();
  if not found then raise exception 'That scheme could not be found'; end if;
end $$;

-- A student, a parent (for their child) or the office (for a student) applies.
create or replace function public.scholarship_apply(p_scheme bigint, p_student bigint, p_statement text default null, p_docs_note text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s fees.scholarship_scheme; v_today date := (now() at time zone 'Asia/Kolkata')::date; v_id bigint; v_name text;
begin
  if v_school is null then raise exception 'Sign in again'; end if;
  select * into s from fees.scholarship_scheme where id = p_scheme and school_id = v_school;
  if s.id is null or s.status <> 'open' then raise exception 'This scholarship is not open for applications'; end if;
  if (s.opens_on is not null and v_today < s.opens_on) or (s.closes_on is not null and v_today > s.closes_on) then
    raise exception 'Applications for this scholarship are open from % to %', coalesce(to_char(s.opens_on, 'DD Mon YYYY'), 'now'), coalesce(to_char(s.closes_on, 'DD Mon YYYY'), 'further notice');
  end if;
  if not exists (select 1 from public.student st where st.id = p_student and st.school_id = v_school) then raise exception 'That student could not be found'; end if;
  if not (coalesce(app.owns_student(p_student), false) or coalesce(app.is_finance(), false)) then raise exception 'You can apply only for yourself or your child'; end if;
  select p.full_name into v_name from public.profile p where p.id = auth.uid();
  insert into fees.scholarship_application (school_id, scheme_id, student_id, applied_name, statement, docs_note)
  values (v_school, s.id, p_student, v_name, nullif(btrim(coalesce(p_statement, '')), ''), nullif(btrim(coalesce(p_docs_note, '')), ''))
  returning id into v_id;
  return v_id;
exception when unique_violation then raise exception 'An application for this scholarship already exists for this student';
end $$;

create or replace function public.scholarship_withdraw(p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare a fees.scholarship_application;
begin
  select * into a from fees.scholarship_application where id = p_id and school_id = public.current_school_id() for update;
  if a.id is null or not (coalesce(app.owns_student(a.student_id), false) or coalesce(app.is_finance(), false)) then raise exception 'That application could not be found'; end if;
  if a.status not in ('submitted', 'shortlisted') then raise exception 'This application has already been decided'; end if;
  update fees.scholarship_application set status = 'withdrawn' where id = a.id;
end $$;

-- The office: shortlist, approve with the amount awarded, or reject with a reason; also ticks that the documents are verified.
create or replace function public.scholarship_decide(p_id bigint, p_status text, p_reason text default null, p_amount numeric default null, p_docs_ok boolean default null)
returns void language plpgsql security definer set search_path = '' as $$
declare a fees.scholarship_application; s fees.scholarship_scheme; v_n int; v_sum numeric;
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office can decide scholarships'; end if;
  if p_status not in ('shortlisted', 'approved', 'rejected') then raise exception 'Unknown decision'; end if;
  select * into a from fees.scholarship_application where id = p_id and school_id = public.current_school_id() for update;
  if a.id is null then raise exception 'That application could not be found'; end if;
  if a.status not in ('submitted', 'shortlisted') then raise exception 'This application has already been decided'; end if;
  select * into s from fees.scholarship_scheme where id = a.scheme_id for update;
  if p_status = 'rejected' and char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Say why it is rejected, so the student knows what to do'; end if;
  if p_status = 'approved' then
    if p_amount is null or round(p_amount, 2) <= 0 then raise exception 'Enter the amount awarded'; end if;
    select count(*), coalesce(sum(x.awarded), 0) into v_n, v_sum from fees.scholarship_application x where x.scheme_id = s.id and x.status = 'approved' and x.id <> a.id;
    if s.seats is not null and v_n >= s.seats then raise exception 'All % seats of this scholarship are taken', s.seats; end if;
    if s.fund_total is not null and v_sum + round(p_amount, 2) > s.fund_total then
      raise exception 'The fund of Rs % has Rs % left', to_char(s.fund_total, 'FM99,99,99,990.00'), to_char(greatest(s.fund_total - v_sum, 0), 'FM99,99,99,990.00');
    end if;
  end if;
  update fees.scholarship_application set status = p_status, reason = nullif(btrim(coalesce(p_reason, '')), ''),
         awarded = case when p_status = 'approved' then round(p_amount, 2) else null end, docs_verified = coalesce(p_docs_ok, docs_verified),
         decided_by = case when p_status = 'shortlisted' then decided_by else app.my_staff_id() end,
         decided_at = case when p_status = 'shortlisted' then decided_at else now() end
   where id = a.id;
end $$;

-- Pay out an award: as a credit on a fee bill (a concession line, as a waiver is) or as money paid out (bank transfer).
create or replace function public.scholarship_disburse(p_application bigint, p_mode text, p_amount numeric, p_invoice bigint default null,
                                                       p_reference text default null, p_paid_on date default null, p_note text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_school bigint := public.current_school_id(); a fees.scholarship_application; s fees.scholarship_scheme; v_inv fees.fee_invoice;
  v_done numeric; v_bal numeric; v_id bigint; v_amt numeric := round(coalesce(p_amount, 0), 2);
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office can pay out a scholarship'; end if;
  if p_mode not in ('fee_credit', 'paid_out') then raise exception 'Choose how it is paid'; end if;
  if v_amt <= 0 then raise exception 'Enter the amount'; end if;
  select * into a from fees.scholarship_application where id = p_application and school_id = v_school for update;
  if a.id is null or a.status <> 'approved' then raise exception 'Only an approved scholarship can be paid out'; end if;
  select * into s from fees.scholarship_scheme where id = a.scheme_id;
  select coalesce(sum(d.amount), 0) into v_done from fees.scholarship_disbursement d where d.application_id = a.id;
  if v_done + v_amt > a.awarded then raise exception 'Rs % of the Rs % awarded is left to pay out', to_char(a.awarded - v_done, 'FM99,99,99,990.00'), to_char(a.awarded, 'FM99,99,99,990.00'); end if;
  if p_mode = 'fee_credit' then
    select * into v_inv from fees.fee_invoice where id = p_invoice and school_id = v_school and student_id = a.student_id for update;
    if v_inv.id is null or v_inv.status not in ('due', 'part') then raise exception 'Choose an open bill of this student'; end if;
    v_bal := round(v_inv.amount - fees._net(v_inv.id), 2);
    if v_amt > v_bal then raise exception 'The credit is more than the Rs % still due on that bill. Choose another bill or record it as paid out', to_char(greatest(v_bal, 0), 'FM99,99,99,990.00'); end if;
    perform set_config('fees.internal', '1', true);
    insert into fees.fee_invoice_line (invoice_id, amount, kind, label, school_id) values (v_inv.id, v_amt, 'concession', left('Scholarship: ' || s.name, 80), v_school);
    perform set_config('fees.internal', '', true);
  else
    if char_length(btrim(coalesce(p_reference, ''))) < 3 then raise exception 'Enter the bank transfer reference'; end if;
    if p_paid_on is null or p_paid_on > (now() at time zone 'Asia/Kolkata')::date then raise exception 'Enter the date it was paid (not in the future)'; end if;
  end if;
  insert into fees.scholarship_disbursement (school_id, application_id, scheme_id, student_id, amount, mode, invoice_id, reference, paid_on, note, by_staff)
  values (v_school, a.id, a.scheme_id, a.student_id, v_amt, p_mode, case when p_mode = 'fee_credit' then v_inv.id end,
          case when p_mode = 'paid_out' then left(btrim(p_reference), 80) end, case when p_mode = 'paid_out' then p_paid_on end,
          nullif(btrim(coalesce(p_note, '')), ''), app.my_staff_id())
  returning id into v_id;
  return v_id;
end $$;

-- Government scholarship portals (NSP, state): the student's portal application id and where it stands; entered by staff.
create or replace function public.scholarship_govt_save(p jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_school bigint := public.current_school_id(); v_id bigint := nullif(p ->> 'id', '')::bigint; v_st bigint := nullif(p ->> 'student_id', '')::bigint;
  v_status text := coalesce(nullif(p ->> 'status', ''), 'applied'); o fees.scholarship_govt; v_year bigint := nullif(p ->> 'academic_year_id', '')::bigint;
  v_sanc numeric := nullif(p ->> 'sanctioned', '')::numeric; v_cr date := nullif(p ->> 'credited_on', '')::date; v_note text := nullif(btrim(coalesce(p ->> 'note', '')), '');
  v_trail jsonb;
begin
  if v_school is null or not coalesce(app.is_finance(), false) then raise exception 'Only the office can record government scholarships'; end if;
  if coalesce(p ->> 'portal', '') not in ('NSP', 'State portal', 'Other') then raise exception 'Choose the portal'; end if;
  if v_status not in ('applied', 'verified', 'sanctioned', 'credited', 'rejected') then raise exception 'Unknown status'; end if;
  if v_status = 'rejected' and v_note is null then raise exception 'Say why the portal rejected it'; end if;
  if v_status in ('sanctioned', 'credited') and (v_sanc is null or v_sanc <= 0) then raise exception 'Enter the amount sanctioned'; end if;
  if v_status = 'credited' and v_cr is null then raise exception 'Enter the date the amount was credited'; end if;
  if v_year is not null and not exists (select 1 from public.academic_year y where y.id = v_year and y.school_id = v_school) then raise exception 'Choose an academic year from the list'; end if;
  v_trail := jsonb_build_object('status', v_status, 'on', now(), 'by', (select pr.full_name from public.profile pr where pr.id = auth.uid()), 'note', v_note);
  if v_id is null then
    if v_st is null or not exists (select 1 from public.student s where s.id = v_st and s.school_id = v_school) then raise exception 'Choose the student'; end if;
    insert into fees.scholarship_govt (school_id, student_id, academic_year_id, portal, scheme_name, portal_app_id, status, sanctioned, credited_on, note, trail, by_staff)
    values (v_school, v_st, v_year, p ->> 'portal', nullif(btrim(coalesce(p ->> 'scheme_name', '')), ''), nullif(btrim(coalesce(p ->> 'portal_app_id', '')), ''),
            v_status, v_sanc, v_cr, v_note, jsonb_build_array(v_trail), app.my_staff_id())
    returning id into v_id;
  else
    select * into o from fees.scholarship_govt where id = v_id and school_id = v_school for update;
    if o.id is null then raise exception 'That record could not be found'; end if;
    update fees.scholarship_govt set academic_year_id = v_year, portal = p ->> 'portal', scheme_name = nullif(btrim(coalesce(p ->> 'scheme_name', '')), ''),
           portal_app_id = nullif(btrim(coalesce(p ->> 'portal_app_id', '')), ''), status = v_status, sanctioned = v_sanc, credited_on = v_cr, note = v_note,
           trail = case when o.status is distinct from v_status then o.trail || jsonb_build_array(v_trail) else o.trail end,
           by_staff = app.my_staff_id(), updated_at = now()
     where id = v_id;
  end if;
  return v_id;
exception
  when unique_violation then raise exception 'This portal application id is already recorded for the student';
  when check_violation then raise exception 'Check the amounts and dates';
end $$;

revoke all on function public.scholarship_sponsor_save(jsonb), public.scholarship_scheme_save(jsonb), public.scholarship_scheme_status(bigint, text),
  public.scholarship_apply(bigint, bigint, text, text), public.scholarship_withdraw(bigint), public.scholarship_decide(bigint, text, text, numeric, boolean),
  public.scholarship_disburse(bigint, text, numeric, bigint, text, date, text), public.scholarship_govt_save(jsonb) from public, anon;
grant execute on function public.scholarship_sponsor_save(jsonb), public.scholarship_scheme_save(jsonb), public.scholarship_scheme_status(bigint, text),
  public.scholarship_apply(bigint, bigint, text, text), public.scholarship_withdraw(bigint), public.scholarship_decide(bigint, text, text, numeric, boolean),
  public.scholarship_disburse(bigint, text, numeric, bigint, text, date, text), public.scholarship_govt_save(jsonb) to authenticated;

notify pgrst, 'reload schema';

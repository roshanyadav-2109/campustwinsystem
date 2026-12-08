-- 0863 Fee merge, phase P2b (eternity-plans/fee-merge-plan.md gaps G5, G6, G10, G11, G12, G14 and the P2a open items).
-- Builds on 0860 (Finance Basic), 0861 (books-off fee engine) and 0862 (campus payers). Everything works with the books on and off:
-- money reaches the ledger only through the 0861-branched paths (_fee_post_batch, _fee_journal, _fee_cancel_demands, collect_fee),
-- so a Basic org posts nothing and an org with books posts exactly as before. Existing books-on behaviour does not change: the nightly
-- fine run is on by default only for Finance Basic books (fin.fee_settings.fines_nightly, a switch on Concessions and fines).
--
-- Editions (owner rule 7 Dec, fitted per feature):
--   | feature                         | school | college | university | Finance-only books |
--   | transport / hostel / mess (G5)  | yes    | yes     | yes        | no (Operations is a campus product) |
--   | fee letters on request (G6)     | no     | yes     | yes        | office-made letters only |
--   | opening dues import (G10)       | yes    | yes     | yes        | yes |
--   | refund policy and quote (G11)   | no     | yes     | yes        | yes |
--   | sponsor shares (G12)            | yes    | yes     | yes        | yes |
--   | nightly fines (G14)             | yes    | yes     | yes        | yes (switch) |
--   | education loan mode (0862)      | no     | yes     | yes        | yes   <- now enforced in the database (collect_fee) |
--   | automatic sibling rule (0862)   | yes    | no      | no         | yes   <- now enforced (rule trigger; never given to a payer of a college) |
--   "Higher-ed payer" = the payer's campus is a college or a university campus (public.is_higher_ed); a payer typed in Finance counts as
--   higher-ed when the books serve no campus or at least one higher-ed campus (fin._fee_higher_ed_payer). Sibling rules need books that
--   serve no campus or at least one school (fin._fee_school_books).
--
-- G5 Operations fee hooks (owner decision D8: hostel and transport AMOUNTS are set in Operations, which passes the charges to Finance)
--   fin.payer_extra      per payer: kind transport / hostel, source 'ops.transport:<route>' / 'ops.hostel:<hostel>', label, an annual
--                        or monthly amount, from / to. Written only by the link handler below.
--   fin.fee_ops_head     which fee head transport, hostel and mess charges are billed under (Fees > Transport and hostel).
--   Demand runs (fin.generate_demands, text patch) add each payer's extras to the instalment: an annual amount is split over the
--   instalments by their shares (cumulative rounding, so the year adds up exactly) for the instalments the extra overlaps; a monthly
--   amount counts the months of the instalment's period the extra overlaps (a month belongs to the instalment its first day falls in;
--   the first instalment also owns the months before its due date). fin.fee_bill_extras bills, as one-off charges, the shares of
--   instalments raised before the extra existed ("Bill missed charges" on the payer); demand source 'extra:<extra>:<structure>:<no>'
--   keeps it to once.
--   Link 'ops_finance_fees' (ops -> finance; Finance Basic switches it on, like the payers link). Operations' own database functions
--   (P4) call fin.ops_fee_extra / fin.ops_fee_charge / fin.ops_fee_charge_cancel, which queue an event; the handler
--   fin.link_ops_fee applies it as the system (so a books-on org posts without the Operations user holding a Finance role):
--     ops.fee_extra          set or change a payer's transport / hostel amount (another open extra of the same kind ends the day before)
--     ops.fee_charge         a one-off charge (a mess bill: source 'ops.mess_bill:<id>'), billed once per source through fin._fee_charge
--     ops.fee_charge_cancel  cancel such a charge while nothing is paid or waived on it
--   public.mess_post_bills (0316b) is NOT retargeted here: it keeps raising CampusTwin bills until the school's cut-over (P3/P4,
--   fees.school_source); then it calls fin.ops_fee_charge instead.
-- G6 fee letters on request: fin.fee_letter_request (payer-keyed; purpose loan / visa / scholarship / employer / other; frozen content
--   jsonb; letter number FL-YYYY-0001 per books and campus). fin._fee_letter_content is the SQL port of src/lib/data/fee-letter.ts over
--   the payer's structure for the year, its instalments, payer_extra, concessions and what was paid; the shape is CampusTwin's
--   FeeLetterContent (plus institution, campus, extras). Finance: fin.fee_letter_add / _issue / _decline / _preview. CampusTwin (P3):
--   public.request_fee_letter and public.my_fee_letters, guarded by app.owns_student, colleges and universities only.
-- G10 fin.fee_import_opening: opening dues per payer (admission number, campus, amount, due date, label), one charge each under the head
--   "Opening dues" (kind charge; books on: credited to "Fees receivable brought forward" 3300, as fin.fee_books_start, or the account
--   chosen). Once per payer (source 'opening:<payer>'); the screen posts the run in parts (fin.fee_post_pending).
-- G11 fin.fee_refund_policy (per books, campus and year: last date of admission, slabs, processing fee) and fin.fee_refund_quote, the
--   port of CampusTwin 0649 over Finance demands (deposits back in full; the quote is advice, refunds go through fin.fee_refund).
-- G12 owner decision D7: a sponsor's share of a bill is a SCHOLARSHIP (one system, no sponsor-share table). A share is a disbursement of
--   an approved award with mode 'sponsor' on a fee demand, status expected -> claimed -> received (a fee receipt from the sponsor is
--   recorded, fin.fee_receipt) or rejected (the student owes it again; it no longer counts against the award). fin.fee_sponsor_pending /
--   fin.fee_student_part give a bill's pending sponsor money and the student's own part (P3 uses them for overdue_fees). Text patches:
--   fin.scholarship_disburse and public.scholarship_my leave rejected / not-yet-received sponsor shares out of "paid".
--   P5 import of fees.invoice_sponsor: each sponsor name -> fin.scholarship_sponsor (kind private, matched by name); each (sponsor,
--   scheme text or "<sponsor> sponsorship", year of the bill) -> a fin.scholarship_scheme of kind 'sponsor'; per student one approved
--   fin.scholarship_application with awarded = the sum of that student's shares in the scheme; each share -> a fin.scholarship_disbursement
--   mode 'sponsor' on the demand whose ct_bill_id is the CampusTwin invoice, same amount, status, claim_ref and note; a 'received' share
--   points at the imported receipt of the payment that settled it when one matches (same bill, amount, on or after updated_at), else
--   none; fin.fee_ct_map kind 'sponsor_share' (CampusTwin share id -> disbursement id).
-- G14 fin.assess_fines_all + cron 'fin-fines-nightly' 02:00 IST: every active fine rule of books with fines_nightly on (default: Finance
--   Basic) where some demand is due a fine; one org at a time, a failure logged in fin.fee_job_error. fin.assess_fines (0329, text patch)
--   lets the system run it.
-- P2a open items: fin.payer_resync_family_all + cron 'fin-payers-nightly' 02:35 IST refreshes sibling order and staff ward of the active
--   campus payers (one set-based statement per campus) and the automatic concessions that follow; the edition limits above.
-- Text patches (each anchor found exactly once or the migration stops): fin.generate_demands, fin.collect_fee, fin.assess_fines,
--   fin.scholarship_disburse, public.scholarship_my, core._fin_basic_provision. Self-test: scripts/test-0863.sql. Needs 0329-0341d,
--   0560-0581, 0846, 0860-0862. Idempotent. No data is created except the links switched on for accounts that already run Finance Basic.
begin;

create temp table _patched (sig regprocedure primary key) on commit drop;
create function pg_temp._patch(p_sig regprocedure, p_find text, p_repl text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_sig), E'\r', ''); n int;
begin
  if position(p_repl in d) > 0 then return; end if;                       -- already patched
  n := (length(d) - length(replace(d, p_find, ''))) / length(p_find);
  if n <> 1 then raise exception 'patch anchor for % found % times', p_sig, n; end if;
  -- a function edited in several steps is only whole after the last: each step is stored unchecked and all are checked at the end
  perform set_config('check_function_bodies', 'off', true);
  execute replace(d, p_find, p_repl);
  perform set_config('check_function_bodies', 'on', true);
  insert into pg_temp._patched values (p_sig) on conflict do nothing;
end $$;

-- ================================================================ 1. tables and columns
-- demands: a source key (charges from Operations, opening dues, missed extras), once per source while not cancelled
alter table fin.fee_demand add column if not exists source_ref text check (source_ref is null or char_length(source_ref) <= 120);
create unique index if not exists fee_demand_source on fin.fee_demand (org_id, source_ref) where source_ref is not null and status <> 'cancelled';
alter table fin.fee_demand_line add column if not exists extra_id bigint;
create index if not exists fee_line_extra on fin.fee_demand_line (extra_id) where extra_id is not null;
alter table fin.fee_settings add column if not exists fines_nightly boolean;   -- null: on for Finance Basic, off otherwise

create table if not exists fin.fee_ops_head (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  kind       text not null check (kind in ('transport', 'hostel', 'mess')),
  head_id    bigint not null,
  updated_at timestamptz not null default now(),
  primary key (org_id, kind),
  foreign key (org_id, head_id) references fin.fee_head (org_id, id)
);

create table if not exists fin.payer_extra (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  payer_id   bigint not null,
  kind       text not null check (kind in ('transport', 'hostel')),
  source     text not null check (source ~ '^ops\.(transport|hostel):.{1,100}$'),
  label      text not null check (char_length(btrim(label)) between 1 and 100),
  period     text not null check (period in ('annual', 'monthly')),
  amount     numeric(15,2) not null check (amount > 0),
  from_date  date not null,
  to_date    date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, id),
  unique (payer_id, source, from_date),
  check (to_date is null or to_date >= from_date),
  check (split_part(source, ':', 1) = 'ops.' || kind),
  foreign key (org_id, payer_id) references fin.payer (org_id, id) on delete cascade
);
create index if not exists payer_extra_payer on fin.payer_extra (org_id, payer_id);

create table if not exists fin.fee_letter_request (
  id               bigint generated always as identity primary key,
  org_id           uuid not null references core.organisation(id) on delete cascade,
  payer_id         bigint not null,
  campus_school_id bigint,
  campus_student_id bigint,
  academic_year_id bigint,
  fy               text check (fy is null or fy ~ '^[0-9]{4}-[0-9]{2}$'),
  purpose          text not null check (purpose in ('education_loan', 'visa', 'scholarship', 'employer', 'other')),
  addressed_to     text check (addressed_to is null or char_length(addressed_to) <= 120),
  note             text check (note is null or char_length(note) <= 500),
  by_family        boolean not null default false,
  requested_by     uuid default auth.uid(),
  requested_name   text check (requested_name is null or char_length(requested_name) <= 160),
  status           text not null default 'pending' check (status in ('pending', 'issued', 'declined')),
  office_note      text check (office_note is null or char_length(office_note) <= 500),
  letter_no        text,
  content          jsonb,
  decided_by       uuid,
  decided_at       timestamptz,
  created_at       timestamptz not null default now(),
  unique (org_id, id),
  check (status <> 'issued' or (letter_no is not null and content is not null)),
  foreign key (org_id, payer_id) references fin.payer (org_id, id) on delete cascade
);
create unique index if not exists fee_letter_pending on fin.fee_letter_request (payer_id) where status = 'pending';
create unique index if not exists fee_letter_no on fin.fee_letter_request (org_id, coalesce(campus_school_id, 0), letter_no) where letter_no is not null;
create index if not exists fee_letter_list on fin.fee_letter_request (org_id, status, created_at desc);
create index if not exists fee_letter_student on fin.fee_letter_request (campus_student_id) where campus_student_id is not null;

create table if not exists fin.fee_refund_policy (
  id                  bigint generated always as identity primary key,
  org_id              uuid not null references core.organisation(id) on delete cascade,
  campus_school_id    bigint,
  fy                  text not null check (fy ~ '^[0-9]{4}-[0-9]{2}$'),
  last_admission_date date not null,
  slabs               jsonb not null default '[{"upto": -15, "pct": 100}, {"upto": 0, "pct": 90}, {"upto": 15, "pct": 80}, {"upto": 30, "pct": 50}]'::jsonb,
  processing_pct      numeric(5,2) not null default 5 check (processing_pct between 0 and 100),
  processing_cap      numeric(12,2) not null default 5000 check (processing_cap >= 0),
  updated_by          uuid default auth.uid(),
  updated_at          timestamptz not null default now(),
  unique (org_id, id)
);
create unique index if not exists fee_refund_policy_one on fin.fee_refund_policy (org_id, coalesce(campus_school_id, 0), fy);

create table if not exists fin.fee_job_error (
  id      bigint generated always as identity primary key,
  org_id  uuid not null references core.organisation(id) on delete cascade,
  job     text not null check (job in ('fines', 'payers')),
  at      timestamptz not null default now(),
  message text not null check (char_length(message) <= 400)
);
create index if not exists fee_job_error_org on fin.fee_job_error (org_id, at desc);

-- G12: sponsor shares are scholarship disbursements of mode 'sponsor'
alter table fin.scholarship_disbursement add column if not exists sponsor_status text
  check (sponsor_status is null or sponsor_status in ('expected', 'claimed', 'received', 'rejected'));
alter table fin.scholarship_disbursement add column if not exists claim_ref text check (claim_ref is null or char_length(claim_ref) <= 80);
alter table fin.scholarship_disbursement add column if not exists receipt_id bigint;
alter table fin.scholarship_disbursement add column if not exists sponsor_updated_at timestamptz;
do $$ declare c record; begin
  for c in select conname from pg_constraint where conrelid = 'fin.scholarship_disbursement'::regclass and contype = 'c'
            and pg_get_constraintdef(oid) like '%= ANY (ARRAY[%fee_credit%paid_out%' loop
    execute format('alter table fin.scholarship_disbursement drop constraint %I', c.conname);
  end loop;
end $$;
alter table fin.scholarship_disbursement drop constraint if exists scholarship_disbursement_mode_one;
alter table fin.scholarship_disbursement add constraint scholarship_disbursement_mode_one check (mode in ('fee_credit', 'paid_out', 'sponsor'));
alter table fin.scholarship_disbursement drop constraint if exists scholarship_disbursement_sponsor;
alter table fin.scholarship_disbursement add constraint scholarship_disbursement_sponsor
  check ((mode = 'sponsor') = (sponsor_status is not null) and (mode <> 'sponsor' or demand_id is not null));
create index if not exists scholarship_disbursement_demand on fin.scholarship_disbursement (demand_id) where mode = 'sponsor';

-- the import map knows sponsor shares (P5)
do $$ declare c record; begin
  for c in select conname from pg_constraint where conrelid = 'fin.fee_ct_map'::regclass and contype = 'c'
            and pg_get_constraintdef(oid) like '%pay_order%' and pg_get_constraintdef(oid) not like '%sponsor_share%' loop
    execute format('alter table fin.fee_ct_map drop constraint %I', c.conname);
  end loop;
end $$;
alter table fin.fee_ct_map drop constraint if exists fee_ct_map_kind_one;
alter table fin.fee_ct_map add constraint fee_ct_map_kind_one check (kind in ('payer', 'head', 'structure', 'instalment', 'concession_type',
  'student_concession', 'late_rule', 'invoice', 'invoice_line', 'payment', 'cheque', 'cash_day', 'letter', 'pay_order', 'sponsor_share'));

-- row security, audit, write guard: read by fee readers (letters, policies, errors: the fee office); writes only through functions
do $$ declare t text; begin
  foreach t in array array['fee_ops_head', 'payer_extra', 'fee_letter_request', 'fee_refund_policy', 'fee_job_error'] loop
    execute format('alter table fin.%I enable row level security', t);
    execute format('drop policy if exists %I on fin.%I', t || '_read', t);
    execute format('create policy %I on fin.%I for select to authenticated using (%s)', t || '_read', t,
                   case when t in ('fee_ops_head', 'payer_extra') then 'fin._fee_read(org_id)' else 'fin._fee_all(org_id)' end);
    execute format('revoke all on fin.%I from public, anon, authenticated', t);
    execute format('grant select on fin.%I to authenticated', t);
    execute format('grant all on fin.%I to service_role', t);
    perform fin.audit_attach(('fin.' || t)::regclass);
    if to_regprocedure('fin.attach_write_guard(regclass)') is not null then perform fin.attach_write_guard(('fin.' || t)::regclass); end if;
  end loop;
end $$;

-- ================================================================ 2. editions
create or replace function fin._fee_higher_ed_books(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(cardinality(fin._link_my_schools(p_org)), 0) = 0
      or exists (select 1 from unnest(fin._link_my_schools(p_org)) s where public.is_higher_ed(s))
$$;
create or replace function fin._fee_school_books(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(cardinality(fin._link_my_schools(p_org)), 0) = 0
      or exists (select 1 from unnest(fin._link_my_schools(p_org)) s where not public.is_higher_ed(s))
$$;
-- A payer of a college or university campus; a payer typed in Finance follows the books. Unknown payer: true (the caller reports it).
create or replace function fin._fee_higher_ed_payer(p_org uuid, p_payer bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select case when p.campus_school_id is not null then public.is_higher_ed(p.campus_school_id) else fin._fee_higher_ed_books(p_org) end
                     from fin.payer p where p.id = p_payer and p.org_id = p_org), true)
$$;
-- For the screens: which edition features these books show.
create or replace function fin.fee_edition(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not fin._fee_read(p_org) then null else jsonb_build_object(
    'campuses', coalesce(cardinality(fin._link_my_schools(p_org)), 0),
    'higher_ed', fin._fee_higher_ed_books(p_org), 'school', fin._fee_school_books(p_org)) end
$$;

-- education loans: colleges, universities, Finance-only books (0862 enforced this on screen only)
select pg_temp._patch('fin.collect_fee(uuid, bigint, numeric, text, date, text, bigint, text, text, date, text, bigint[], text)',
  E'  if p_mode = ''loan'' and btrim(coalesce(p_reference, '''')) = '''' then raise exception ''Enter the loan number''; end if;   -- 0862\n',
  E'  if p_mode = ''loan'' and btrim(coalesce(p_reference, '''')) = '''' then raise exception ''Enter the loan number''; end if;   -- 0862\n'
  || E'  if p_mode = ''loan'' and not fin._fee_higher_ed_payer(p_org, p_payer) then raise exception ''Education loan payments are for colleges and universities''; end if;   -- 0863\n');

-- automatic sibling concessions: schools (and Finance-only books)
create or replace function fin._concession_rule_edition() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.auto_rule is distinct from 'sibling' then return new; end if;
  if tg_op = 'UPDATE' then
    if old.auto_rule is not distinct from new.auto_rule then return new; end if;
  end if;
  if not fin._fee_school_books(new.org_id) then raise exception 'Automatic sibling concessions are for schools'; end if;
  return new;
end $$;
drop trigger if exists concession_rule_edition on fin.concession_rule;
create trigger concession_rule_edition before insert or update on fin.concession_rule for each row execute function fin._concession_rule_edition();

-- 0862's automatic concessions, now never giving a sibling rule to a payer of a college or university campus
create or replace function fin._fee_auto_concessions(p_org uuid, p_payers bigint[] default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not exists (select 1 from fin.concession_rule r where r.org_id = p_org and r.auto_rule is not null) then return 0; end if;
  create temp table if not exists _fac (payer_id bigint, rule_id bigint, auto_rule text) on commit drop;
  delete from _fac where true;
  insert into _fac
  select p.id, r.id, r.auto_rule
    from fin.payer p join fin.concession_rule r on r.org_id = p.org_id and r.active and r.auto_rule is not null
   where p.org_id = p_org and p.status = 'active' and (p_payers is null or p.id = any (p_payers))
     and ((r.auto_rule = 'sibling' and coalesce(p.sibling_rank, 0) >= 2 and not coalesce(public.is_higher_ed(p.campus_school_id), false))
          or (r.auto_rule = 'staff_ward' and p.staff_ward));
  with ins as (
    insert into fin.payer_concession (org_id, payer_id, rule_id, status, maker_id, note, is_auto)
    select p_org, q.payer_id, q.rule_id, 'approved', null,
           case q.auto_rule when 'sibling' then 'Given automatically: second child or later' else 'Given automatically: ward of a staff member' end, true
      from _fac q
    on conflict (payer_id, rule_id) do update set status = 'approved', ended_by_rule = false
     where fin.payer_concession.is_auto and fin.payer_concession.ended_by_rule and fin.payer_concession.status = 'ended'
    returning 1)
  select count(*) into n from ins;
  update fin.payer_concession pc set status = 'ended', ended_by_rule = true
    from fin.concession_rule r, fin.payer p
   where pc.org_id = p_org and pc.is_auto and pc.status = 'approved' and r.id = pc.rule_id and p.id = pc.payer_id
     and (p_payers is null or p.id = any (p_payers))
     and not exists (select 1 from _fac q where q.payer_id = pc.payer_id and q.rule_id = pc.rule_id);
  return n;
end $$;

-- ================================================================ 3. G5: charges from Operations
-- The head transport, hostel or mess charges are billed under: a fee or other-charge head of these books, not taxable.
create or replace function fin.fee_ops_head_set(p_org uuid, p_kind text, p_head bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot change fee settings'; end if;
  if p_kind not in ('transport', 'hostel', 'mess') then raise exception 'Choose transport, hostel or mess'; end if;
  if p_head is null then delete from fin.fee_ops_head where org_id = p_org and kind = p_kind; return; end if;
  if not exists (select 1 from fin.fee_head h where h.id = p_head and h.org_id = p_org and h.active and not h.taxable and h.kind in ('fee', 'charge')) then
    raise exception 'Choose an untaxed fee or other-charge head';
  end if;
  insert into fin.fee_ops_head (org_id, kind, head_id) values (p_org, p_kind, p_head)
  on conflict (org_id, kind) do update set head_id = excluded.head_id, updated_at = now();
end $$;

-- One one-off charge for a payer, once per source (the existing one is returned). No role check: callers check.
create or replace function fin._fee_charge(p_org uuid, p_payer bigint, p_head bigint, p_amount numeric, p_label text, p_due date,
                                           p_source text default null, p_extra bigint default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare h fin.fee_head; b_id bigint; d_id bigint; v_date date := fin.today(); v_amt numeric := round(coalesce(p_amount, 0), 2);
        v_label text := left(coalesce(nullif(btrim(p_label), ''), 'Charge'), 200);
begin
  if p_source is not null then
    select id into d_id from fin.fee_demand where org_id = p_org and source_ref = p_source and status <> 'cancelled';
    if d_id is not null then return d_id; end if;
  end if;
  select * into h from fin.fee_head where id = p_head and org_id = p_org and active;
  if h.id is null or h.taxable or h.kind not in ('fee', 'charge') then raise exception 'Choose an untaxed fee or other-charge head'; end if;
  if v_amt <= 0 then raise exception 'Enter the amount'; end if;
  perform fin._fee_lock_payer(p_org, p_payer);
  insert into fin.fee_batch (org_id, kind, label, run_on) values (p_org, 'charge', v_label, v_date) returning id into b_id;
  insert into fin.fee_demand (org_id, batch_id, payer_id, kind, label, demand_date, due_date, gross, source_ref)
  values (p_org, b_id, p_payer, 'charge', v_label, v_date, coalesce(p_due, v_date), v_amt, p_source) returning id into d_id;
  insert into fin.fee_demand_line (org_id, demand_id, payer_id, head_id, due_date, gross, extra_id)
  values (p_org, d_id, p_payer, p_head, coalesce(p_due, v_date), v_amt, p_extra);
  perform fin._fee_post_batch(b_id);
  return d_id;
end $$;

-- What each payer's extras add to one instalment of a structure (amount 0 rows are left to the caller).
create or replace function fin._fee_extra_amounts(p_structure bigint, p_instalment smallint, p_payers bigint[])
returns table (payer_id bigint, extra_id bigint, kind text, label text, head_id bigint, amount numeric)
language sql stable security definer set search_path = '' as $$
  with ins as (
    select i.no, i.due_date, i.percent, sum(i.percent) over (order by i.no) cum, lead(i.due_date) over (order by i.no) nxt, min(i.no) over () first_no
      from fin.fee_instalment i where i.structure_id = p_structure),
  yr as (
    select st.org_id, coalesce(ay.start_date, fin.fy_start(st.fy)) ys, coalesce(ay.end_date, (fin.fy_start(st.fy) + interval '1 year')::date - 1) ye
      from fin.fee_structure st left join public.academic_year ay on ay.id = st.academic_year_id where st.id = p_structure),
  per as (
    select yr.org_id, i.percent, i.cum, (i.no = i.first_no) as first_one,
           case when i.no = i.first_no then least(i.due_date, yr.ys) else i.due_date end ps,
           coalesce(i.nxt - 1, greatest(yr.ye, i.due_date)) pe
      from ins i cross join yr where i.no = p_instalment)
  select e.payer_id, e.id, e.kind, e.label, oh.head_id,
         case when e.period = 'annual' then round(e.amount * per.cum / 100, 2) - round(e.amount * (per.cum - per.percent) / 100, 2)
              else e.amount * (select count(*) from generate_series(
                         case when per.first_one then date_trunc('month', per.ps::timestamp)
                              else date_trunc('month', (per.ps - 1)::timestamp) + interval '1 month' end,
                         per.pe::timestamp, interval '1 month') m
                       where m::date <= coalesce(e.to_date, per.pe) and (m + interval '1 month' - interval '1 day')::date >= e.from_date) end
    from per join fin.payer_extra e on e.org_id = per.org_id and e.payer_id = any (p_payers)
    left join fin.fee_ops_head oh on oh.org_id = e.org_id and oh.kind = e.kind
   where e.from_date <= per.pe and coalesce(e.to_date, per.pe) >= per.ps
$$;

-- Inside a demand run: the extras of the run's payers become lines of their demands (no concession on them).
create or replace function fin._fee_extra_lines(p_batch bigint, p_structure bigint, p_instalment smallint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_kind text; n int;
begin
  if not exists (select 1 from fin.payer_extra e join fin.fee_demand d on d.payer_id = e.payer_id where d.batch_id = p_batch) then return; end if;
  create temp table if not exists _fx (demand_id bigint, org_id uuid, payer_id bigint, due date, extra_id bigint, kind text, head_id bigint, amount numeric) on commit drop;
  delete from _fx where true;
  insert into _fx
  select d.id, d.org_id, d.payer_id, d.due_date, x.extra_id, x.kind, x.head_id, x.amount
    from fin._fee_extra_amounts(p_structure, p_instalment, (select array_agg(dd.payer_id) from fin.fee_demand dd where dd.batch_id = p_batch)) x
    join fin.fee_demand d on d.batch_id = p_batch and d.payer_id = x.payer_id
   where x.amount > 0
     and not exists (select 1 from fin.fee_demand c where c.org_id = d.org_id and c.status <> 'cancelled'
                        and c.source_ref = 'extra:' || x.extra_id || ':' || p_structure || ':' || p_instalment);
  get diagnostics n = row_count;
  if n = 0 then return; end if;
  select kind into v_kind from _fx where head_id is null limit 1;
  if v_kind is not null then raise exception 'Choose the fee head for % charges under Fees > Transport and hostel first', v_kind; end if;
  insert into fin.fee_demand_line (org_id, demand_id, payer_id, head_id, due_date, gross, extra_id)
  select f.org_id, f.demand_id, f.payer_id, f.head_id, f.due, f.amount, f.extra_id from _fx f order by f.demand_id, f.extra_id;
  update fin.fee_demand d set gross = x.g, concession = x.c,
         status = case when d.status = 'cancelled' then 'cancelled' when x.g - x.c - d.waived - d.paid <= 0 then 'paid' else 'open' end
    from (select l.demand_id, sum(l.gross) g, sum(l.concession) c from fin.fee_demand_line l
           where l.demand_id in (select demand_id from _fx) group by l.demand_id) x
   where d.id = x.demand_id;
end $$;

select pg_temp._patch('fin.generate_demands(uuid, bigint, smallint, date, bigint[], boolean)',
  E'  perform fin._fee_per_year_concessions(b_id, p_structure, p_instalment);   -- amounts per year (0862)\n',
  E'  perform fin._fee_per_year_concessions(b_id, p_structure, p_instalment);   -- amounts per year (0862)\n'
  || E'  perform fin._fee_extra_lines(b_id, p_structure, p_instalment);   -- transport and hostel from Operations (0863)\n');

-- The shares of extras for instalments raised before the extra existed (or before it was changed), as one-off charges.
create or replace function fin.fee_bill_extras(p_org uuid, p_payer bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; x record; v_src text; n int := 0; v_total numeric := 0;
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot raise charges'; end if;
  perform fin._fee_lock_payer(p_org, p_payer);
  for r in select distinct on (d.structure_id, d.instalment_no) d.structure_id, d.instalment_no, d.due_date, d.label
             from fin.fee_demand d
            where d.org_id = p_org and d.payer_id = p_payer and d.kind = 'fee' and d.status <> 'cancelled' and d.structure_id is not null
            order by d.structure_id, d.instalment_no, d.id loop
    for x in select * from fin._fee_extra_amounts(r.structure_id, r.instalment_no, array[p_payer]) a where a.amount > 0 order by a.extra_id loop
      continue when exists (select 1 from fin.fee_demand_line l join fin.fee_demand dd on dd.id = l.demand_id
                             where l.extra_id = x.extra_id and dd.payer_id = p_payer and dd.structure_id = r.structure_id
                               and dd.instalment_no = r.instalment_no and dd.status <> 'cancelled');
      v_src := 'extra:' || x.extra_id || ':' || r.structure_id || ':' || r.instalment_no;
      continue when exists (select 1 from fin.fee_demand where org_id = p_org and source_ref = v_src and status <> 'cancelled');
      if x.head_id is null then raise exception 'Choose the fee head for % charges under Fees > Transport and hostel first', x.kind; end if;
      perform fin._fee_charge(p_org, p_payer, x.head_id, x.amount, left(x.label || ', ' || r.label, 200), greatest(r.due_date, fin.today()), v_src, x.extra_id);
      n := n + 1; v_total := v_total + x.amount;
    end loop;
  end loop;
  if n > 0 then
    perform fin._log(p_org, 'batch', 'added', 'fee_extras', p_payer::text, 'Missed transport and hostel charges billed', null, null, null,
                     jsonb_build_object('charges', n, 'total', v_total));
  end if;
  return jsonb_build_object('billed', n, 'total', v_total);
end $$;

-- The Finance books and payer of a CampusTwin student (a payer is brought in when the payers link is on). Null org: no books.
create or replace function fin._ops_payer(p_school bigint, p_student bigint, out org_id uuid, out payer_id bigint)
language plpgsql security definer set search_path = '' as $$
begin
  org_id := core.link_fin_org(core.account_of_school(p_school), 'school:' || p_school);
  if org_id is null or p_student is null then return; end if;
  select p.id into payer_id from fin.payer p where p.org_id = _ops_payer.org_id and p.campus_student_id = p_student;
  if payer_id is null and core.link_on_org(org_id, 'campustwin_finance_payers')
     and exists (select 1 from public.student s where s.id = p_student and s.school_id = p_school) then
    perform fin._payer_sync(org_id, p_school, array[p_student]);
    select p.id into payer_id from fin.payer p where p.org_id = _ops_payer.org_id and p.campus_student_id = p_student;
  end if;
end $$;

-- Set (or change) a payer's transport or hostel amount. Another open extra of the same kind ends the day before this one starts.
create or replace function fin._payer_extra_apply(p_org uuid, p_payer bigint, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_src text := btrim(coalesce(p ->> 'source', '')); v_kind text; v_from date := nullif(p ->> 'from', '')::date; v_to date := nullif(p ->> 'to', '')::date;
        v_amt numeric := round(nullif(p ->> 'amount', '')::numeric, 2); v_period text := coalesce(nullif(p ->> 'period', ''), 'annual');
        v_label text := left(btrim(coalesce(nullif(p ->> 'label', ''), split_part(v_src, ':', 2))), 100); v_id bigint;
begin
  if v_src !~ '^ops\.(transport|hostel):.{1,100}$' then raise exception 'Unknown source %', left(v_src, 60); end if;
  v_kind := substr(split_part(v_src, ':', 1), 5);
  if v_from is null then raise exception 'The start date is missing'; end if;
  if coalesce((p ->> 'ended')::boolean, false) then
    update fin.payer_extra set to_date = greatest(from_date, coalesce(v_to, v_from)), updated_at = now()
     where org_id = p_org and payer_id = p_payer and source = v_src and (to_date is null or to_date > coalesce(v_to, v_from)) and from_date <= coalesce(v_to, v_from);
    delete from fin.payer_extra where org_id = p_org and payer_id = p_payer and source = v_src and from_date > coalesce(v_to, v_from)
       and not exists (select 1 from fin.fee_demand_line l where l.extra_id = fin.payer_extra.id);
    return null;
  end if;
  if v_amt is null or v_amt <= 0 then raise exception 'The amount is missing'; end if;
  if v_period not in ('annual', 'monthly') then raise exception 'The period is annual or monthly'; end if;
  if v_to is not null and v_to < v_from then raise exception 'The end date is before the start'; end if;
  -- another place of the same kind (a route change, a hostel move) ends the day before
  update fin.payer_extra set to_date = v_from - 1, updated_at = now()
   where org_id = p_org and payer_id = p_payer and kind = v_kind and source <> v_src and from_date < v_from and (to_date is null or to_date >= v_from);
  if exists (select 1 from fin.payer_extra where org_id = p_org and payer_id = p_payer and kind = v_kind and source <> v_src
                and from_date >= v_from and (v_to is null or from_date <= v_to)) then
    raise exception 'This student has another % place from that day', v_kind;
  end if;
  select id into v_id from fin.payer_extra
   where org_id = p_org and payer_id = p_payer and source = v_src and from_date <= coalesce(v_to, 'infinity'::date) and coalesce(to_date, 'infinity'::date) >= v_from
   order by from_date desc limit 1;
  if v_id is null then
    insert into fin.payer_extra (org_id, payer_id, kind, source, label, period, amount, from_date, to_date)
    values (p_org, p_payer, v_kind, v_src, v_label, v_period, v_amt, v_from, v_to) returning id into v_id;
  else
    update fin.payer_extra set label = v_label, period = v_period, amount = v_amt, from_date = v_from, to_date = v_to, updated_at = now() where id = v_id;
  end if;
  return v_id;
end $$;

-- The link handler (the dispatcher runs it with no signed-in person; it posts as the system when the books are on).
create or replace function fin.link_ops_fee(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare x record; p jsonb := p_event.payload; v_head bigint; v_id bigint; v_kind text; d fin.fee_demand; v jsonb;
begin
  if p_event.school_id is null or p_event.school_id not in (select core.account_schools(p_event.account_id)) then
    return jsonb_build_object('skipped', 'campus not in this account');
  end if;
  perform set_config('fin.system', '1', true);
  if p_event.kind = 'ops.fee_charge_cancel' then
    select * into x from fin._ops_payer(p_event.school_id, null);
    if x.org_id is null then perform set_config('fin.system', '', true); return jsonb_build_object('skipped', 'no Finance books'); end if;
    select * into d from fin.fee_demand where org_id = x.org_id and source_ref = p ->> 'source' and status <> 'cancelled' for update;
    if d.id is null then v := jsonb_build_object('skipped', 'no such charge');
    elsif d.paid > 0 or d.waived > 0 then raise exception 'The charge % is already paid in part; refund or waive it in Finance', d.label;
    else
      perform fin._fee_cancel_demands(x.org_id, array[d.id], left(coalesce(nullif(btrim(p ->> 'reason'), ''), 'Cancelled in Operations'), 200));
      v := jsonb_build_object('books', x.org_id, 'cancelled', d.id);
    end if;
    perform set_config('fin.system', '', true);
    return v;
  end if;
  select * into x from fin._ops_payer(p_event.school_id, nullif(p ->> 'student_id', '')::bigint);
  if x.org_id is null then perform set_config('fin.system', '', true); return jsonb_build_object('skipped', 'no Finance books'); end if;
  if x.payer_id is null then raise exception 'Student % is not a payer in Finance yet (switch on "Payers from CampusTwin" or press Sync now, then Retry)', p ->> 'student_id'; end if;
  if p_event.kind = 'ops.fee_extra' then
    v_id := fin._payer_extra_apply(x.org_id, x.payer_id, p);
    v := jsonb_build_object('books', x.org_id, 'payer', x.payer_id, 'extra', v_id);
  elsif p_event.kind = 'ops.fee_charge' then
    v_kind := coalesce(nullif(p ->> 'kind', ''), 'mess');
    select head_id into v_head from fin.fee_ops_head where org_id = x.org_id and kind = v_kind;
    if v_head is null then raise exception 'Choose the fee head for % charges under Fees > Transport and hostel in Finance, then Retry', v_kind; end if;
    v_id := fin._fee_charge(x.org_id, x.payer_id, v_head, (p ->> 'amount')::numeric, p ->> 'label', nullif(p ->> 'due', '')::date, p ->> 'source');
    v := jsonb_build_object('books', x.org_id, 'payer', x.payer_id, 'demand', v_id);
  else
    v := jsonb_build_object('skipped', 'unknown kind ' || p_event.kind);
  end if;
  perform set_config('fin.system', '', true);
  return v;
exception when others then
  perform set_config('fin.system', '', true);
  raise;
end $$;

select core.link_register('ops_finance_fees', 'ops', 'finance', 'Transport, hostel and mess charges into Finance',
  'Operations sets each student''s transport route and hostel place with its amount; Finance adds them to the fee demands (split over the instalments) and bills mess and other one-off charges. Finance Basic has it on.',
  '{}'::jsonb, 32::smallint);
select core.link_register_handler('ops.fee_extra', 'ops_finance_fees', 'finance', 'fin.link_ops_fee');
select core.link_register_handler('ops.fee_charge', 'ops_finance_fees', 'finance', 'fin.link_ops_fee');
select core.link_register_handler('ops.fee_charge_cancel', 'ops_finance_fees', 'finance', 'fin.link_ops_fee');

create or replace function core._fin_basic_ops_fees_link(p_fin uuid) returns void
language sql security definer set search_path = '' as $$
  insert into core.link_setting (account_id, link_key, enabled, updated_at, updated_by_email)
  select core.account_of_org(p_fin), 'ops_finance_fees', true, now(), 'Finance Basic'
   where core.account_of_org(p_fin) is not null
  on conflict (account_id, link_key) do nothing
$$;
select pg_temp._patch('core._fin_basic_provision(uuid)',
  E'  perform core._fin_basic_payers_link(p_fin);   -- payers from CampusTwin (0862)\n',
  E'  perform core._fin_basic_payers_link(p_fin);   -- payers from CampusTwin (0862)\n  perform core._fin_basic_ops_fees_link(p_fin);   -- charges from Operations (0863)\n');
select core._fin_basic_ops_fees_link(b.org_id) from fin.basic_org b where core.fin_is_basic(b.org_id);

-- What Operations calls (from its own database functions, P4). Each queues one event; null when the link is off for the campus.
create or replace function fin.ops_fee_extra(p_school bigint, p_student bigint, p_source text, p_label text, p_period text, p_amount numeric,
                                             p_from date, p_to date default null, p_ended boolean default false) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  if coalesce(p_source, '') !~ '^ops\.(transport|hostel):.{1,100}$' then raise exception 'The source is ops.transport:<route> or ops.hostel:<hostel>'; end if;
  if p_from is null then raise exception 'Give the start date'; end if;
  if not p_ended and (p_amount is null or p_amount <= 0 or p_period not in ('annual', 'monthly')) then raise exception 'Give the amount and whether it is annual or monthly'; end if;
  if not core.link_on_school(p_school, 'ops_finance_fees') then return null; end if;
  v := jsonb_build_object('student_id', p_student, 'source', p_source, 'label', left(btrim(coalesce(p_label, '')), 100), 'period', p_period,
                          'amount', round(p_amount, 2), 'from', p_from, 'to', p_to, 'ended', coalesce(p_ended, false));
  return core.emit_link_event_school(p_school, 'ops', 'ops.fee_extra', v,
    'ops.fee_extra:' || p_school || ':' || md5(p_student || ':' || v::text) || ':' || txid_current());
end $$;

create or replace function fin.ops_fee_charge(p_school bigint, p_student bigint, p_kind text, p_amount numeric, p_label text, p_due date, p_source text) returns bigint
language plpgsql security definer set search_path = '' as $$
begin
  if p_kind not in ('transport', 'hostel', 'mess') then raise exception 'Choose transport, hostel or mess'; end if;
  if p_amount is null or round(p_amount, 2) <= 0 then raise exception 'Give the amount'; end if;
  if coalesce(p_source, '') !~ '^ops\.[a-z_]{2,30}:.{1,80}$' then raise exception 'The source is like ops.mess_bill:<id>'; end if;
  if not core.link_on_school(p_school, 'ops_finance_fees') then return null; end if;
  return core.emit_link_event_school(p_school, 'ops', 'ops.fee_charge',
    jsonb_build_object('student_id', p_student, 'kind', p_kind, 'amount', round(p_amount, 2), 'label', left(btrim(coalesce(p_label, '')), 200),
                       'due', p_due, 'source', p_source),
    'ops.fee_charge:' || p_school || ':' || p_source);
end $$;

create or replace function fin.ops_fee_charge_cancel(p_school bigint, p_source text, p_reason text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(p_source, '') !~ '^ops\.[a-z_]{2,30}:.{1,80}$' then raise exception 'The source is like ops.mess_bill:<id>'; end if;
  if not core.link_on_school(p_school, 'ops_finance_fees') then return null; end if;
  return core.emit_link_event_school(p_school, 'ops', 'ops.fee_charge_cancel', jsonb_build_object('source', p_source, 'reason', left(p_reason, 200)),
    'ops.fee_charge_cancel:' || p_school || ':' || txid_current() || ':' || p_source);
end $$;

-- ================================================================ 4. G6: fee letters on request
-- The letter's content for a payer and year: the port of CampusTwin's buildFeeLetter (src/lib/data/fee-letter.ts) over Finance.
-- Instalment amounts follow the demand runs (split heads by share, the last instalment takes the rounding; one-time heads in the first);
-- extras by cumulative share; each concession taken off its heads in each instalment (percent, flat per instalment, or the instalment's
-- part of a yearly amount), never more than those heads.
create or replace function fin._fee_letter_content(p_org uuid, p_payer bigint, p_year bigint default null, p_fy text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p fin.payer; st fin.fee_structure; v_year bigint; v_class bigint; v_fy text; v_ys date; v_ye date; v_yname text; v_cls text;
  v_ins record; v_n int; v_last smallint; v_first smallint; v_cum numeric := 0; v_prev numeric; v_charges numeric; v_ex numeric; v_off numeric; v_amt numeric;
  v_inst jsonb := '[]'; v_total numeric := 0; v_paid numeric; h record; c record; e record; v_base numeric; v_v numeric;
  v_conc jsonb := '{}'; v_extras jsonb; v_tr jsonb; v_parents jsonb; v_dob date; v_heads jsonb;
begin
  select * into p from fin.payer where id = p_payer and org_id = p_org;
  if p.id is null then raise exception 'Payer not found'; end if;
  if p.campus_student_id is not null then
    v_year := coalesce(p_year, p.academic_year_id);
    select y.name, y.start_date, y.end_date, fin.fee_year_label(y.name, y.start_date) into v_yname, v_ys, v_ye, v_fy
      from public.academic_year y where y.id = v_year and y.school_id = p.campus_school_id;
    if v_ys is null then raise exception 'That academic year is not at this student''s campus'; end if;
    select e2.campus_class_id, e2.class_name || coalesce('-' || e2.section_name, '') into v_class, v_cls
      from fin.payer_enrolment e2 where e2.payer_id = p.id and e2.academic_year_id = v_year;
    if v_class is null and v_year = p.academic_year_id then v_class := p.campus_class_id; v_cls := p.class_key || coalesce('-' || p.section, ''); end if;
    select * into st from fin.fee_structure s where s.org_id = p_org and s.active and s.campus_school_id = p.campus_school_id
       and s.academic_year_id = v_year and s.campus_class_id = v_class;
    select s.dob into v_dob from public.student s where s.id = p.campus_student_id;
    select coalesce(jsonb_agg(case when g.relation is not null then g.full_name || ' (' || g.relation || ')' else g.full_name end order by gs.is_primary desc, g.full_name), '[]'::jsonb)
      into v_parents from public.guardian_student gs join public.guardian g on g.id = gs.guardian_id where gs.student_id = p.campus_student_id;
  else
    v_fy := coalesce(p_fy, fin.fy(fin.today()));
    if v_fy !~ '^[0-9]{4}-[0-9]{2}$' then raise exception 'Choose the year like 2026-27'; end if;
    v_ys := fin.fy_start(v_fy); v_ye := (v_ys + interval '1 year')::date - 1; v_yname := v_fy;
    v_cls := p.class_key || coalesce('-' || p.section, '');
    select * into st from fin.fee_structure s where s.org_id = p_org and s.active and s.campus_class_id is null and s.class_key = p.class_key and s.fy = v_fy
     order by s.id limit 1;
    v_parents := case when p.guardian_name is not null then jsonb_build_array(p.guardian_name) else '[]'::jsonb end;
  end if;
  if st.id is null then raise exception 'There is no fee structure for this student''s class and year'; end if;

  create temp table if not exists _fl_h (head_id bigint, name text, amount numeric, split boolean, tuition boolean, kind text) on commit drop;
  delete from _fl_h where true;
  insert into _fl_h select h2.id, h2.name, sl.amount, sl.split, h2.is_tuition, h2.kind
    from fin.fee_structure_line sl join fin.fee_head h2 on h2.id = sl.head_id and h2.active where sl.structure_id = st.id and sl.amount > 0;
  create temp table if not exists _fl_x (label text, kind text, yearly numeric, got numeric) on commit drop;
  delete from _fl_x where true;
  insert into _fl_x
  select e2.label, e2.kind,
         case when e2.period = 'annual' then e2.amount
              else e2.amount * (select count(*) from generate_series(date_trunc('month', greatest(e2.from_date, v_ys)::timestamp),
                                                                     least(coalesce(e2.to_date, v_ye), v_ye)::timestamp, interval '1 month')) end, 0
    from fin.payer_extra e2 where e2.org_id = p_org and e2.payer_id = p.id and e2.from_date <= v_ye and coalesce(e2.to_date, v_ye) >= v_ys;
  create temp table if not exists _fl_c (rule_id bigint, name text, pct numeric, flat numeric, per_year numeric, head_id bigint, head_ids bigint[], got numeric) on commit drop;
  delete from _fl_c where true;
  insert into _fl_c select r.id, r.name, r.pct, r.flat, r.per_year, r.head_id, r.head_ids, 0
    from fin.payer_concession pc join fin.concession_rule r on r.id = pc.rule_id and r.active where pc.payer_id = p.id and pc.status = 'approved';

  select count(*), max(no), min(no) into v_n, v_last, v_first from fin.fee_instalment where structure_id = st.id;
  for v_ins in select i.no, i.label, i.due_date, i.percent from fin.fee_instalment i where i.structure_id = st.id
               union all select 1::smallint, 'Annual fees', v_ys, 100::numeric where v_n = 0
               order by 1 loop
    v_prev := v_cum; v_cum := v_cum + v_ins.percent;
    create temp table if not exists _fl_l (head_id bigint, kind text, amt numeric) on commit drop;
    delete from _fl_l where true;
    insert into _fl_l
    select h2.head_id, h2.kind,
           case when h2.split then
                  case when v_n = 0 then h2.amount
                       when v_ins.no = v_last then h2.amount - coalesce((select sum(round(h2.amount * j.percent / 100, 2)) from fin.fee_instalment j where j.structure_id = st.id and j.no < v_ins.no), 0)
                       else round(h2.amount * v_ins.percent / 100, 2) end
                else case when v_n = 0 or v_ins.no = v_first then h2.amount else 0 end end
      from _fl_h h2;
    select coalesce(sum(amt), 0) into v_charges from _fl_l;
    update _fl_x set got = got + (round(yearly * v_cum / 100, 2) - round(yearly * v_prev / 100, 2));
    select coalesce(sum(round(yearly * v_cum / 100, 2) - round(yearly * v_prev / 100, 2)), 0) into v_ex from _fl_x;
    v_off := 0;
    for c in select * from _fl_c order by rule_id loop
      select coalesce(sum(l.amt), 0) into v_base from _fl_l l
       where l.head_id = c.head_id or l.head_id = any (c.head_ids) or (c.head_id is null and c.head_ids is null and l.kind = 'fee');
      v_v := case when c.pct is not null then round(v_base * c.pct / 100, 2)
                  when c.per_year is not null then round(c.per_year * v_cum / 100, 2) - round(c.per_year * v_prev / 100, 2)
                  else coalesce(c.flat, 0) * (select count(*) from _fl_l l where l.amt > 0 and (l.head_id = c.head_id or l.head_id = any (c.head_ids))) end;
      v_v := greatest(0, least(v_v, v_base));
      update _fl_c set got = got + v_v where rule_id = c.rule_id;
      v_off := v_off + v_v;
    end loop;
    v_amt := round(greatest(0, v_charges + v_ex - v_off), 2);
    v_total := v_total + v_amt;
    v_inst := v_inst || jsonb_build_array(jsonb_build_object('name', v_ins.label, 'dueDate', v_ins.due_date, 'amount', v_amt));
  end loop;

  -- what was paid on this year's bills: the structure's demands, their fines and missed extras, and charges due in the year
  select coalesce(sum(d.paid), 0) into v_paid from fin.fee_demand d
   where d.org_id = p_org and d.payer_id = p.id and d.status <> 'cancelled'
     and (d.structure_id = st.id
          or d.parent_id in (select d2.id from fin.fee_demand d2 where d2.structure_id = st.id and d2.payer_id = p.id)
          or d.source_ref like 'extra:%:' || st.id || ':%'
          or (d.structure_id is null and d.parent_id is null and coalesce(d.source_ref, '') not like 'extra:%' and d.due_date between v_ys and v_ye));
  select coalesce(jsonb_agg(jsonb_build_object('name', name, 'amount', amount, 'tuition', tuition) order by name), '[]'::jsonb) into v_heads from _fl_h;
  select coalesce(jsonb_agg(jsonb_build_object('label', case kind when 'transport' then 'Transport (' || label || ')' else 'Hostel (' || label || ')' end,
                                               'kind', kind, 'amount', got) order by kind, label), '[]'::jsonb) into v_extras from _fl_x where got > 0;
  select case when count(*) > 0 then jsonb_build_object('label', 'Transport (' || string_agg(label, ', ' order by label) || ')', 'amount', sum(got)) end
    into v_tr from _fl_x where kind = 'transport' and got > 0;
  select coalesce(jsonb_agg(jsonb_build_object('name', name, 'amount', got) order by rule_id), '[]'::jsonb) into v_conc from _fl_c where got > 0;
  return jsonb_build_object(
    'student', jsonb_build_object('name', p.name, 'admissionNo', p.admission_no, 'dob', v_dob, 'classLabel', coalesce(v_cls, '')),
    'parents', coalesce(v_parents, '[]'::jsonb),
    'year', jsonb_build_object('name', v_yname, 'start', v_ys, 'end', v_ye),
    'heads', v_heads, 'transport', v_tr, 'extras', v_extras, 'concessions', v_conc,
    'total', round(v_total, 2), 'paid', round(v_paid, 2), 'balance', round(greatest(0, v_total - v_paid), 2), 'instalments', v_inst,
    'institution', coalesce((select s.legal_name from fin.settings s where s.org_id = p_org), (select sc.name from public.school sc where sc.id = p.campus_school_id),
                            (select o.name from core.organisation o where o.id = p_org)),
    'campus', (select sc.name from public.school sc where sc.id = p.campus_school_id),
    'structure', st.name);
end $$;

-- A request (the family through public.request_fee_letter, or the office here). One waiting request per payer.
create or replace function fin._fee_letter_add(p_org uuid, p_payer bigint, p_purpose text, p_addressed_to text, p_note text, p_year bigint, p_fy text, p_family boolean)
returns bigint language plpgsql security definer set search_path = '' as $$
declare p fin.payer; v_id bigint;
begin
  select * into p from fin.payer where id = p_payer and org_id = p_org;
  if p.id is null then raise exception 'Payer not found'; end if;
  if not fin._fee_higher_ed_payer(p_org, p.id) then raise exception 'Fee letters are for colleges and universities'; end if;
  if p_purpose is null or p_purpose not in ('education_loan', 'visa', 'scholarship', 'employer', 'other') then raise exception 'Choose what the letter is for'; end if;
  if p_purpose = 'other' and char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'Say what the letter is for'; end if;
  insert into fin.fee_letter_request (org_id, payer_id, campus_school_id, campus_student_id, academic_year_id, fy, purpose, addressed_to, note, by_family,
                                      requested_by, requested_name)
  values (p_org, p.id, p.campus_school_id, p.campus_student_id, coalesce(p_year, p.academic_year_id),
          case when p.campus_student_id is null then coalesce(p_fy, fin.fy(fin.today())) end, p_purpose,
          nullif(left(btrim(coalesce(p_addressed_to, '')), 120), ''), nullif(left(btrim(coalesce(p_note, '')), 500), ''), coalesce(p_family, false),
          auth.uid(), left((select pr.full_name from public.profile pr where pr.id = auth.uid()), 160))
  returning id into v_id;
  return v_id;
exception when unique_violation then raise exception 'A letter request is already waiting for this student';
end $$;

create or replace function fin.fee_letter_add(p_org uuid, p_payer bigint, p_purpose text, p_addressed_to text default null, p_note text default null,
                                              p_year bigint default null, p_fy text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot make fee letters'; end if;
  return fin._fee_letter_add(p_org, p_payer, p_purpose, p_addressed_to, p_note, p_year, p_fy, false);
end $$;

create or replace function fin.fee_letter_preview(p_org uuid, p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r fin.fee_letter_request;
begin
  if not fin._fee_all(p_org) then raise exception 'You cannot see fee letters'; end if;
  select * into r from fin.fee_letter_request where id = p_id and org_id = p_org;
  if r.id is null then raise exception 'Letter request not found'; end if;
  if r.status = 'issued' then return r.content; end if;
  return fin._fee_letter_content(p_org, r.payer_id, r.academic_year_id, r.fy);
end $$;

-- Issue: the content is worked out now and frozen with the next letter number (FL-YYYY-0001, per books and campus).
create or replace function fin.fee_letter_issue(p_org uuid, p_id bigint, p_office_note text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare r fin.fee_letter_request; v_prefix text := 'FL-' || to_char(fin.today(), 'YYYY') || '-'; v_last int; v_no text; v_c jsonb;
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot issue fee letters'; end if;
  select * into r from fin.fee_letter_request where id = p_id and org_id = p_org for update;
  if r.id is null then raise exception 'Letter request not found'; end if;
  if r.status <> 'pending' then raise exception 'This request has already been dealt with'; end if;
  if not fin._fee_higher_ed_payer(p_org, r.payer_id) then raise exception 'Fee letters are for colleges and universities'; end if;
  v_c := fin._fee_letter_content(p_org, r.payer_id, r.academic_year_id, r.fy);
  perform pg_advisory_xact_lock(hashtextextended('fin_fee_letter:' || p_org || ':' || coalesce(r.campus_school_id, 0) || ':' || v_prefix, 0));
  select coalesce(max(substr(x.letter_no, length(v_prefix) + 1)::int), 0) into v_last from fin.fee_letter_request x
   where x.org_id = p_org and coalesce(x.campus_school_id, 0) = coalesce(r.campus_school_id, 0) and x.letter_no like v_prefix || '%'
     and substr(x.letter_no, length(v_prefix) + 1) ~ '^[0-9]{1,9}$';
  v_no := v_prefix || lpad((v_last + 1)::text, 4, '0');
  update fin.fee_letter_request set status = 'issued', letter_no = v_no, content = v_c || jsonb_build_object('letterNo', v_no, 'issuedOn', fin.today()),
         office_note = nullif(left(btrim(coalesce(p_office_note, '')), 500), ''), decided_by = auth.uid(), decided_at = now()
   where id = r.id;
  perform fin._log(p_org, 'change', 'added', 'fee_letter', r.id::text, 'Fee letter ' || v_no || ' issued', null, null, null, jsonb_build_object('purpose', r.purpose));
  return v_no;
end $$;

create or replace function fin.fee_letter_decline(p_org uuid, p_id bigint, p_office_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare r fin.fee_letter_request;
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot decline fee letters'; end if;
  if char_length(btrim(coalesce(p_office_note, ''))) < 3 then raise exception 'Say why, so the family knows what to do'; end if;
  select * into r from fin.fee_letter_request where id = p_id and org_id = p_org for update;
  if r.id is null then raise exception 'Letter request not found'; end if;
  if r.status <> 'pending' then raise exception 'This request has already been dealt with'; end if;
  update fin.fee_letter_request set status = 'declined', office_note = left(btrim(p_office_note), 500), decided_by = auth.uid(), decided_at = now() where id = r.id;
end $$;

-- CampusTwin (P3): the family asks for a letter, and sees its letters. Colleges and universities only.
create or replace function public.request_fee_letter(p_student bigint, p_purpose text, p_addressed_to text default null, p_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint; v_org uuid; v_payer bigint;
begin
  if not coalesce(app.owns_student(p_student), false) then raise exception 'You can ask only for yourself or your child'; end if;
  select school_id into v_school from public.student where id = p_student;
  if not coalesce(public.is_higher_ed(v_school), false) then raise exception 'Fee letters are for colleges and universities'; end if;
  v_org := core.link_fin_org(core.account_of_school(v_school), 'school:' || v_school);
  if v_org is null then raise exception 'Fee letters are not offered here yet'; end if;
  select id into v_payer from fin.payer where org_id = v_org and campus_student_id = p_student;
  if v_payer is null then raise exception 'Your fee account is not ready yet. Ask the accounts office'; end if;
  return fin._fee_letter_add(v_org, v_payer, p_purpose, p_addressed_to, p_note, null, null, true);
end $$;

create or replace function public.my_fee_letters(p_student bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint; v_org uuid;
begin
  if not coalesce(app.owns_student(p_student), false) then raise exception 'That student could not be found'; end if;
  select school_id into v_school from public.student where id = p_student;
  v_org := core.link_fin_org(core.account_of_school(v_school), 'school:' || v_school);
  if v_org is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'purpose', r.purpose, 'addressed_to', r.addressed_to, 'note', r.note, 'status', r.status,
                     'office_note', r.office_note, 'letter_no', r.letter_no, 'content', case when r.status = 'issued' then r.content end,
                     'requested_name', r.requested_name, 'created_at', r.created_at, 'decided_at', r.decided_at) order by r.id desc)
                     from fin.fee_letter_request r where r.org_id = v_org and r.campus_student_id = p_student), '[]'::jsonb);
end $$;

-- ================================================================ 5. G10: opening dues per payer
-- p_rows: [{admission_no, campus (campus id, needed when the admission number is at two campuses), amount, due_date, label}], up to 5,000.
-- One charge per payer under "Opening dues"; a payer that already has its opening dues is skipped. Returns the run, what was added,
-- skipped and not found, and how many demands still wait to be posted (books on: the screen posts them with fin.fee_post_pending).
create or replace function fin.fee_import_opening(p_org uuid, p_rows jsonb, p_account bigint default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_head bigint; v_acc bigint; v_par bigint; b_id bigint; n_add int := 0; v_total numeric := 0; v_missing jsonb; v_skip int; v_bad text; v_wait int := 0;
        v_books boolean := fin.books_on(p_org); v_today date := fin.today();
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot import opening dues'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 5000 then raise exception 'Give between 1 and 5,000 rows'; end if;
  create temp table if not exists _op (n int, adm text, campus bigint, amount numeric, due date, label text, payer_id bigint, hits int) on commit drop;
  delete from _op where true;
  insert into _op
  select x.ord::int, btrim(x.r ->> 'admission_no'), nullif(x.r ->> 'campus', '')::bigint, round(nullif(x.r ->> 'amount', '')::numeric, 2),
         coalesce(nullif(x.r ->> 'due_date', '')::date, v_today), left(nullif(btrim(coalesce(x.r ->> 'label', '')), ''), 120), null, 0
    from jsonb_array_elements(p_rows) with ordinality x(r, ord);
  select string_agg('row ' || n, ', ' order by n) into v_bad from (select n from _op where coalesce(adm, '') = '' or amount is null or amount <= 0 order by n limit 10) z;
  if v_bad is not null then raise exception 'Each row needs an admission number and an amount above zero (%)', v_bad; end if;
  if (select count(*) from _op) <> (select count(distinct (adm, coalesce(campus, 0))) from _op) then raise exception 'An admission number appears twice'; end if;
  update _op o set payer_id = m.id, hits = m.k
    from (select o2.n, min(p.id) id, count(*) k from _op o2 join fin.payer p on p.org_id = p_org and p.admission_no = o2.adm
                                                         and (o2.campus is null or p.campus_school_id = o2.campus) group by o2.n) m
   where m.n = o.n;
  select coalesce(jsonb_agg(jsonb_build_object('row', n, 'admission_no', adm, 'why', case when hits > 1 then 'at more than one campus: give the campus' else 'not found' end) order by n), '[]'::jsonb)
    into v_missing from _op where payer_id is null or hits > 1;
  delete from _op where payer_id is null or hits > 1;
  delete from _op o where exists (select 1 from fin.fee_demand d where d.org_id = p_org and d.source_ref = 'opening:' || o.payer_id and d.status <> 'cancelled');
  get diagnostics v_skip = row_count;
  if not exists (select 1 from _op) then
    return jsonb_build_object('added', 0, 'skipped', v_skip, 'not_found', v_missing, 'total', 0, 'waiting', 0);
  end if;

  select id into v_head from fin.fee_head where org_id = p_org and lower(name) = 'opening dues' and kind = 'charge' and active order by id limit 1;
  if v_head is null then
    if v_books then
      if p_account is not null then
        if not exists (select 1 from fin.account a where a.id = p_account and a.org_id = p_org and not a.is_group and a.active) then raise exception 'Choose an account of these books'; end if;
        v_acc := p_account;
      else
        select id into v_par from fin.account where org_id = p_org and code = '3000';
        insert into fin.account (org_id, code, name, root_type, parent_id) values (p_org, '3300', 'Fees receivable brought forward', 'equity', v_par)
        on conflict (org_id, code) do nothing;
        select id into v_acc from fin.account where org_id = p_org and code = '3300';
      end if;
    end if;
    insert into fin.fee_head (org_id, name, kind, account_id) values (p_org, 'Opening dues', 'charge', v_acc) returning id into v_head;
  end if;

  perform set_config('fin.quiet', 'on', true);
  insert into fin.fee_batch (org_id, kind, label, run_on) values (p_org, 'charge', 'Opening dues imported', v_today) returning id into b_id;
  insert into fin.fee_demand (org_id, batch_id, payer_id, kind, label, demand_date, due_date, gross, source_ref)
  select p_org, b_id, o.payer_id, 'charge', coalesce(o.label, 'Opening dues brought forward'), v_today, o.due, o.amount, 'opening:' || o.payer_id
    from _op o order by o.n;
  insert into fin.fee_demand_line (org_id, demand_id, payer_id, head_id, due_date, gross)
  select p_org, d.id, d.payer_id, v_head, d.due_date, d.gross from fin.fee_demand d where d.batch_id = b_id;
  select count(*), coalesce(sum(gross), 0) into n_add, v_total from fin.fee_demand where batch_id = b_id;
  v_wait := fin._fee_post_batch(b_id, 3);
  perform set_config('fin.quiet', '', true);
  perform fin._log(p_org, 'batch', 'added', 'fee_batch', b_id::text, 'Opening dues imported', null, null, null,
                   jsonb_build_object('payers', n_add, 'total', v_total, 'skipped', v_skip, 'not_found', jsonb_array_length(v_missing)));
  return jsonb_build_object('batch', b_id, 'added', n_add, 'total', v_total, 'skipped', v_skip, 'not_found', v_missing, 'waiting', v_wait);
end $$;

-- ================================================================ 6. G11: refund policy and quote (colleges, universities, Finance-only books)
create or replace function fin.fee_refund_policy_set(p_org uuid, p_school bigint, p_fy text, p_last_date date, p_slabs jsonb default null,
                                                     p_processing_pct numeric default null, p_processing_cap numeric default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_def jsonb := '[{"upto": -15, "pct": 100}, {"upto": 0, "pct": 90}, {"upto": 15, "pct": 80}, {"upto": 30, "pct": 50}]'::jsonb;
begin
  if not fin._fee_approve(p_org) then raise exception 'Only the finance head or an approver can set the refund policy'; end if;
  if p_school is not null then
    if not (p_school = any (fin._link_my_schools(p_org))) then raise exception 'That campus does not keep its fees in these books'; end if;
    if not public.is_higher_ed(p_school) then raise exception 'Refund policies are for colleges and universities'; end if;
  elsif not fin._fee_higher_ed_books(p_org) then raise exception 'Refund policies are for colleges and universities';
  end if;
  if coalesce(p_fy, '') !~ '^[0-9]{4}-[0-9]{2}$' then raise exception 'Choose the year like 2026-27'; end if;
  if p_last_date is null then raise exception 'Enter the last date of admission'; end if;
  if p_slabs is not null and (jsonb_typeof(p_slabs) <> 'array' or jsonb_array_length(p_slabs) not between 1 and 12 or exists (
       select 1 from jsonb_array_elements(p_slabs) e where jsonb_typeof(e -> 'upto') <> 'number' or jsonb_typeof(e -> 'pct') <> 'number'
                                                       or (e ->> 'pct')::numeric not between 0 and 100)) then
    raise exception 'Each slab needs "upto" (days from the last date of admission) and "pct" (0 to 100)';
  end if;
  if coalesce(p_processing_pct, 0) not between 0 and 100 or coalesce(p_processing_cap, 0) < 0 then raise exception 'Check the processing fee'; end if;
  select id into v_id from fin.fee_refund_policy where org_id = p_org and coalesce(campus_school_id, 0) = coalesce(p_school, 0) and fy = p_fy for update;
  if v_id is null then
    insert into fin.fee_refund_policy (org_id, campus_school_id, fy, last_admission_date, slabs, processing_pct, processing_cap)
    values (p_org, p_school, p_fy, p_last_date, coalesce(p_slabs, v_def), coalesce(p_processing_pct, 5), coalesce(p_processing_cap, 5000)) returning id into v_id;
  else
    update fin.fee_refund_policy set last_admission_date = p_last_date, slabs = coalesce(p_slabs, slabs), processing_pct = coalesce(p_processing_pct, processing_pct),
           processing_cap = coalesce(p_processing_cap, processing_cap), updated_by = auth.uid(), updated_at = now() where id = v_id;
  end if;
  return v_id;
end $$;

-- What the policy gives back to a payer withdrawing on a day, bill by bill (paid less refunded on the year's demands; deposits in full;
-- a processing fee off the fees when the slab is 100%). Advice only: each refund then goes through Refund (with approval).
create or replace function fin.fee_refund_quote(p_org uuid, p_payer bigint, p_withdraw_on date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p fin.payer; pol fin.fee_refund_policy; v_on date := coalesce(p_withdraw_on, fin.today()); v_fy text; v_ys date; v_ye date;
        v_days int; v_pct numeric; v_paid numeric; v_dep numeric; v_fee numeric; v_proc numeric := 0; v_bills jsonb;
begin
  if not fin._fee_all(p_org) then raise exception 'You cannot see refund quotes'; end if;
  select * into p from fin.payer where id = p_payer and org_id = p_org;
  if p.id is null then raise exception 'Payer not found'; end if;
  if not fin._fee_higher_ed_payer(p_org, p.id) then raise exception 'Refund quotes are for colleges and universities'; end if;
  if p.academic_year_id is not null then
    select fin.fee_year_label(y.name, y.start_date), y.start_date, y.end_date into v_fy, v_ys, v_ye from public.academic_year y where y.id = p.academic_year_id;
  end if;
  if v_fy is null then v_fy := fin.fy(v_on); v_ys := fin.fy_start(v_fy); v_ye := (v_ys + interval '1 year')::date - 1; end if;
  select * into pol from fin.fee_refund_policy where org_id = p_org and coalesce(campus_school_id, 0) = coalesce(p.campus_school_id, 0) and fy = v_fy;
  if pol.id is null then raise exception 'Set the refund policy (last date of admission) for % first', v_fy; end if;
  v_days := v_on - pol.last_admission_date;
  select coalesce((select (e ->> 'pct')::numeric from jsonb_array_elements(pol.slabs) e where v_days <= (e ->> 'upto')::numeric
                   order by (e ->> 'upto')::numeric limit 1), 0) into v_pct;
  with b as (
    select d.id, d.label, sum(l.paid - l.refunded) paid, coalesce(sum(l.paid - l.refunded) filter (where h.kind = 'deposit'), 0) deposit
      from fin.fee_demand d join fin.fee_demand_line l on l.demand_id = d.id join fin.fee_head h on h.id = l.head_id
      left join fin.fee_structure s on s.id = d.structure_id
     where d.org_id = p_org and d.payer_id = p.id and d.status <> 'cancelled'
       and (s.fy = v_fy or (s.id is null and d.due_date between v_ys and v_ye))
     group by d.id, d.label)
  select coalesce(sum(paid), 0), coalesce(sum(deposit), 0),
         coalesce(jsonb_agg(jsonb_build_object('demand_id', id, 'title', label, 'paid', paid, 'deposit', deposit,
                                               'refund', round(deposit + (paid - deposit) * v_pct / 100, 2)) order by id) filter (where paid > 0), '[]'::jsonb)
    into v_paid, v_dep, v_bills from b;
  v_fee := v_paid - v_dep;
  if v_pct >= 100 then v_proc := least(round(v_fee * pol.processing_pct / 100, 2), pol.processing_cap); end if;
  return jsonb_build_object('withdraw_on', v_on, 'fy', v_fy, 'last_admission_date', pol.last_admission_date, 'days_from_last_date', v_days,
    'percent', v_pct, 'paid', v_paid, 'deposits', v_dep, 'processing_fee', v_proc,
    'refund', greatest(round(v_dep + v_fee * v_pct / 100 - v_proc, 2), 0), 'bills', v_bills,
    'advance', (select coalesce(sum(r.advance), 0) from fin.fee_receipt r where r.org_id = p_org and r.payer_id = p.id and r.status = 'posted'),
    'note', 'Refund each bill with Refund (approval needed). Take the processing fee off the largest bill.');
end $$;

-- ================================================================ 7. G12: sponsor shares are scholarships (D7)
-- What sponsors are still expected to pay on a demand, and the student's own part of it.
create or replace function fin.fee_sponsor_pending(p_demand bigint) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(x.amount), 0) from fin.scholarship_disbursement x where x.demand_id = p_demand and x.mode = 'sponsor' and x.sponsor_status in ('expected', 'claimed')
$$;
create or replace function fin.fee_student_part(p_demand bigint) returns numeric
language sql stable security definer set search_path = '' as $$
  select greatest(round(d.net - d.paid - fin.fee_sponsor_pending(d.id), 2), 0) from fin.fee_demand d where d.id = p_demand
$$;

-- A sponsor's share of one open demand under an approved award (an award of a scheme with a sponsor).
create or replace function fin._scholarship_share(p_org uuid, p_application bigint, p_demand bigint, p_amount numeric, p_claim_ref text, p_note text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare a fin.scholarship_application; s fin.scholarship_scheme; d fin.fee_demand; v_amt numeric := round(coalesce(p_amount, 0), 2); v_done numeric; v_free numeric; v_id bigint;
begin
  select * into a from fin.scholarship_application where id = p_application and org_id = p_org for update;
  if a.id is null or a.status <> 'approved' then raise exception 'Only an approved scholarship can carry a sponsor share'; end if;
  if a.payer_id is null then raise exception 'This student is not a payer in Finance yet'; end if;
  select * into s from fin.scholarship_scheme where id = a.scheme_id;
  if s.sponsor_id is null then raise exception 'This scholarship has no sponsor'; end if;
  if v_amt <= 0 then raise exception 'Enter the amount the sponsor pays'; end if;
  select * into d from fin.fee_demand where id = p_demand and org_id = p_org and payer_id = a.payer_id and status = 'open' for update;
  if d.id is null then raise exception 'Choose an open fee demand of this student'; end if;
  v_free := fin.fee_student_part(d.id);
  if v_amt > v_free then raise exception 'The sponsor share is more than the Rs % still due on this demand', fin._scholarship_money(v_free); end if;
  select coalesce(sum(x.amount), 0) into v_done from fin.scholarship_disbursement x where x.application_id = a.id and coalesce(x.sponsor_status, '') <> 'rejected';
  if v_done + v_amt > a.awarded then
    raise exception 'Rs % of the Rs % awarded is left', fin._scholarship_money(a.awarded - v_done), fin._scholarship_money(a.awarded);
  end if;
  insert into fin.scholarship_disbursement (org_id, application_id, scheme_id, amount, mode, demand_id, sponsor_status, claim_ref, note, sponsor_updated_at)
  values (p_org, a.id, a.scheme_id, v_amt, 'sponsor', d.id, 'expected', nullif(left(btrim(coalesce(p_claim_ref, '')), 80), ''),
          nullif(left(btrim(coalesce(p_note, '')), 300), ''), now())
  returning id into v_id;
  return v_id;
end $$;

create or replace function fin.scholarship_sponsor_share(p_org uuid, p_application bigint, p_demand bigint, p_amount numeric, p_claim_ref text default null, p_note text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot record sponsor shares'; end if;
  return fin._scholarship_share(p_org, p_application, p_demand, p_amount, p_claim_ref, p_note);
end $$;

-- One step at the counter (as CampusTwin's "sponsor share"): the sponsor's scheme for the demand's year ("<sponsor> sponsorship", made
-- when missing), the student's approved award in it (made, or raised by this amount), then the share.
create or replace function fin.scholarship_sponsor_share_quick(p_org uuid, p_payer bigint, p_demand bigint, p_sponsor bigint, p_amount numeric,
                                                               p_claim_ref text default null, p_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare sp fin.scholarship_sponsor; d fin.fee_demand; p fin.payer; v_fy text; v_scheme bigint; v_app bigint; a fin.scholarship_application; v_amt numeric := round(coalesce(p_amount, 0), 2);
        v_name text;
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot record sponsor shares'; end if;
  select * into sp from fin.scholarship_sponsor where id = p_sponsor and org_id = p_org and active;
  if sp.id is null then raise exception 'Choose the sponsor (add it under Scholarships first)'; end if;
  select * into p from fin.payer where id = p_payer and org_id = p_org;
  if p.id is null then raise exception 'Payer not found'; end if;
  select * into d from fin.fee_demand where id = p_demand and org_id = p_org and payer_id = p.id;
  if d.id is null then raise exception 'Choose an open fee demand of this student'; end if;
  if v_amt <= 0 then raise exception 'Enter the amount the sponsor pays'; end if;
  v_fy := coalesce((select s.fy from fin.fee_structure s where s.id = d.structure_id), fin.fy(d.due_date));
  v_name := left(btrim(sp.name), 100) || ' sponsorship';
  select id into v_scheme from fin.scholarship_scheme where org_id = p_org and sponsor_id = sp.id and kind = 'sponsor' and fy is not distinct from v_fy
   order by (lower(btrim(name)) = lower(v_name)) desc, id limit 1;
  if v_scheme is null then
    insert into fin.scholarship_scheme (org_id, name, kind, sponsor_id, fy, amount_kind, amount, status)
    values (p_org, v_name, 'sponsor', sp.id, v_fy, 'amount', v_amt, 'open') on conflict do nothing returning id into v_scheme;
    if v_scheme is null then raise exception 'A scholarship named % already exists for %; record the share under it from Scholarships', v_name, coalesce(v_fy, 'that year'); end if;
  end if;
  select * into a from fin.scholarship_application where scheme_id = v_scheme and payer_id = p.id for update;
  if a.id is null then
    insert into fin.scholarship_application (org_id, scheme_id, payer_id, campus_school_id, campus_student_id, applicant_name, admission_no, class_key,
                                             status, awarded, docs_verified, decided_by, decided_at, reason)
    values (p_org, v_scheme, p.id, null, null, p.name, p.admission_no, p.class_key, 'approved', v_amt, true, auth.uid(), now(), 'Sponsor share on a fee bill')
    returning id into v_app;
  elsif a.status = 'approved' then
    v_app := a.id;
    if (select coalesce(sum(x.amount), 0) from fin.scholarship_disbursement x where x.application_id = a.id and coalesce(x.sponsor_status, '') <> 'rejected') + v_amt > a.awarded then
      update fin.scholarship_application set awarded = (select coalesce(sum(x.amount), 0) from fin.scholarship_disbursement x where x.application_id = a.id and coalesce(x.sponsor_status, '') <> 'rejected') + v_amt
       where id = a.id;
    end if;
  else
    raise exception 'This student''s application for % is %; decide it under Scholarships first', v_name, a.status;
  end if;
  return fin._scholarship_share(p_org, v_app, d.id, v_amt, p_claim_ref, p_note);
end $$;

-- claimed (sent to the sponsor), received (the sponsor paid: a fee receipt is recorded on the demand), rejected (the student owes it again).
create or replace function fin.scholarship_sponsor_status(p_org uuid, p_id bigint, p_status text, p_claim_ref text default null, p_note text default null,
                                                          p_mode text default 'neft', p_reference text default null, p_date date default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare x fin.scholarship_disbursement; a fin.scholarship_application; sp text; v_lines bigint[]; v_rc bigint;
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot change sponsor shares'; end if;
  select * into x from fin.scholarship_disbursement where id = p_id and org_id = p_org and mode = 'sponsor' for update;
  if x.id is null then raise exception 'Sponsor share not found'; end if;
  if x.sponsor_status in ('received', 'rejected') then raise exception 'This share is already %', x.sponsor_status; end if;
  if p_status not in ('claimed', 'received', 'rejected') then raise exception 'Unknown step'; end if;
  if p_status = 'rejected' and char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'Say why the claim was rejected'; end if;
  if p_status = 'received' then
    select * into a from fin.scholarship_application where id = x.application_id;
    select coalesce(spn.name, 'sponsor') into sp from fin.scholarship_scheme s left join fin.scholarship_sponsor spn on spn.id = s.sponsor_id where s.id = x.scheme_id;
    select array_agg(l.id order by l.id) into v_lines from fin.fee_demand_line l where l.demand_id = x.demand_id and l.balance > 0;
    v_rc := fin.collect_fee(p_org, a.payer_id, x.amount, coalesce(p_mode, 'neft'), p_date, coalesce(nullif(btrim(p_reference), ''), x.claim_ref, 'Sponsor'),
                            null, null, null, null, null, v_lines, left('Paid by ' || sp || coalesce(' (claim ' || x.claim_ref || ')', ''), 300));
  end if;
  update fin.scholarship_disbursement set sponsor_status = p_status, claim_ref = coalesce(nullif(left(btrim(coalesce(p_claim_ref, '')), 80), ''), claim_ref),
         note = coalesce(nullif(left(btrim(coalesce(p_note, '')), 300), ''), note), receipt_id = coalesce(v_rc, receipt_id), sponsor_updated_at = now(),
         paid_on = case when p_status = 'received' then coalesce(p_date, fin.today()) else paid_on end
   where id = x.id;
  return v_rc;
end $$;

-- 0846: rejected sponsor shares do not count against the award; a family sees a sponsor share as paid once the sponsor paid
select pg_temp._patch('fin.scholarship_disburse(uuid, bigint, text, numeric, bigint, bigint, text, date, text)',
  E'  select coalesce(sum(x.amount), 0) into v_done from fin.scholarship_disbursement x where x.application_id = a.id;\n',
  E'  select coalesce(sum(x.amount), 0) into v_done from fin.scholarship_disbursement x where x.application_id = a.id and coalesce(x.sponsor_status, '''') <> ''rejected'';   -- 0863\n');
select pg_temp._patch('public.scholarship_my(bigint)',
  E'''paid'', (select coalesce(sum(d.amount), 0) from fin.scholarship_disbursement d where d.application_id = a.id),',
  E'''paid'', (select coalesce(sum(d.amount), 0) from fin.scholarship_disbursement d where d.application_id = a.id and (d.mode <> ''sponsor'' or d.sponsor_status = ''received'')),');

-- ================================================================ 8. G14: fines every night
-- 0329 fin.assess_fines: the nightly run (no signed-in person, the system switch) may assess too
select pg_temp._patch('fin.assess_fines(uuid, bigint, date, boolean)',
  E'  if not fin._fee_setup(p_org) then raise exception ''You cannot assess fines''; end if;\n',
  E'  if not (fin._fee_setup(p_org) or (auth.uid() is null and current_setting(''fin.system'', true) = ''1'')) then raise exception ''You cannot assess fines''; end if;   -- 0863: or the nightly run\n');

create or replace function fin.assess_fines_all(p_as_of date default null, p_org uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; v_date date := coalesce(p_as_of, fin.today()); n_runs int := 0; n_err int := 0; v_b bigint;
begin
  if auth.uid() is not null then raise exception 'Fines run by themselves at night'; end if;
  perform set_config('fin.system', '1', true);
  for r in select fr.org_id, fr.id from fin.fine_rule fr join fin.fee_head h on h.id = fr.head_id and h.kind = 'fine'
             left join fin.fee_settings fs on fs.org_id = fr.org_id
            where fr.active and (p_org is null or fr.org_id = p_org) and coalesce(fs.fines_nightly, core.fin_is_basic(fr.org_id))
              and fin.subscribed(fr.org_id) and fin.writable(fr.org_id)
              and not exists (select 1 from fin.demo_site ds where ds.org_id = fr.org_id)
              and exists (select 1 from fin.fee_demand d
                           where d.org_id = fr.org_id and d.kind = 'fee' and d.status = 'open' and d.due_date + fr.grace_days < v_date
                             and (case when fr.mode = 'flat' then fr.amount
                                       else least(coalesce(fr.cap, 1e12), fr.amount * greatest(0, v_date - d.due_date - fr.grace_days)) end) > d.fine_assessed
                             and exists (select 1 from fin.fee_demand_line l join fin.fee_head hh on hh.id = l.head_id
                                          where l.demand_id = d.id and l.balance > 0 and hh.kind = 'fee'))
            order by fr.org_id, fr.id loop
    begin
      v_b := fin.assess_fines(r.org_id, r.id, v_date, true);
      n_runs := n_runs + 1;
    exception when others then
      n_err := n_err + 1;
      insert into fin.fee_job_error (org_id, job, message) values (r.org_id, 'fines', left('Fine rule ' || r.id || ': ' || sqlerrm, 400));
    end;
  end loop;
  perform set_config('fin.system', '', true);
  return jsonb_build_object('runs', n_runs, 'errors', n_err);
exception when others then
  perform set_config('fin.system', '', true);
  raise;
end $$;

-- ================================================================ 9. P2a open item: sibling order and staff ward every night
-- An elder sibling leaving or a guardian joining the staff changes no row of the student, so no event comes; this refreshes both for
-- every active campus payer of books with the payers link on, one statement per campus, and the automatic concessions that follow.
create or replace function fin.payer_resync_family_all(p_org uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; v_ids bigint[]; v_changed bigint[]; n_c int := 0; n_p int := 0; n_err int := 0;
begin
  if auth.uid() is not null then raise exception 'This runs by itself at night'; end if;
  perform set_config('fin.system', '1', true);
  perform set_config('fin.quiet', 'on', true);
  for r in select q.org_id, q.campus_school_id
             from (select distinct p.org_id, p.campus_school_id from fin.payer p where p.campus_student_id is not null and p.status = 'active' and (p_org is null or p.org_id = p_org)) q
            where core.link_on_org(q.org_id, 'campustwin_finance_payers')
            order by 1, 2 loop
    begin
      select array_agg(p.campus_student_id) into v_ids from fin.payer p where p.org_id = r.org_id and p.campus_school_id = r.campus_school_id
         and p.campus_student_id is not null and p.status = 'active';
      with x as (select f.student_id, case when f.sibling_rank is not null then least(f.sibling_rank, 20) end rk, coalesce(f.staff_ward, false) sw from public.link_fin_payer_rows(r.campus_school_id, v_ids) f),
      u as (update fin.payer p set sibling_rank = x.rk, staff_ward = x.sw, campus_synced_at = now()
              from x where p.org_id = r.org_id and p.campus_student_id = x.student_id
               and (p.sibling_rank, p.staff_ward) is distinct from (x.rk, x.sw)
            returning p.id)
      select array_agg(id) into v_changed from u;
      n_c := n_c + 1;
      if v_changed is not null then
        n_p := n_p + cardinality(v_changed);
        perform fin._fee_auto_concessions(r.org_id, v_changed);
      end if;
    exception when others then
      n_err := n_err + 1;
      insert into fin.fee_job_error (org_id, job, message) values (r.org_id, 'payers', left('Campus ' || r.campus_school_id || ': ' || sqlerrm, 400));
    end;
  end loop;
  perform set_config('fin.quiet', '', true);
  perform set_config('fin.system', '', true);
  return jsonb_build_object('campuses', n_c, 'payers_changed', n_p, 'errors', n_err);
exception when others then
  perform set_config('fin.quiet', '', true);
  perform set_config('fin.system', '', true);
  raise;
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname in ('fin-fines-nightly', 'fin-payers-nightly');
    perform cron.schedule('fin-fines-nightly', '30 20 * * *', 'select fin.assess_fines_all();');        -- 02:00 IST
    perform cron.schedule('fin-payers-nightly', '5 21 * * *', 'select fin.payer_resync_family_all();');  -- 02:35 IST
  end if;
exception when others then raise warning 'cron not set: %', sqlerrm;
end $$;

-- ================================================================ grants
revoke all on function fin._fee_higher_ed_books(uuid), fin._fee_school_books(uuid), fin._fee_higher_ed_payer(uuid, bigint), fin._concession_rule_edition(),
  fin._fee_charge(uuid, bigint, bigint, numeric, text, date, text, bigint), fin._fee_extra_amounts(bigint, smallint, bigint[]),
  fin._fee_extra_lines(bigint, bigint, smallint), fin._ops_payer(bigint, bigint), fin._payer_extra_apply(uuid, bigint, jsonb), fin.link_ops_fee(core.link_event),
  core._fin_basic_ops_fees_link(uuid), fin._fee_letter_content(uuid, bigint, bigint, text),
  fin._fee_letter_add(uuid, bigint, text, text, text, bigint, text, boolean), fin._scholarship_share(uuid, bigint, bigint, numeric, text, text)
  from public, anon, authenticated, service_role;
revoke all on function fin.ops_fee_extra(bigint, bigint, text, text, text, numeric, date, date, boolean),
  fin.ops_fee_charge(bigint, bigint, text, numeric, text, date, text), fin.ops_fee_charge_cancel(bigint, text, text),
  fin.assess_fines_all(date, uuid), fin.payer_resync_family_all(uuid) from public, anon, authenticated;
grant execute on function fin.ops_fee_extra(bigint, bigint, text, text, text, numeric, date, date, boolean),
  fin.ops_fee_charge(bigint, bigint, text, numeric, text, date, text), fin.ops_fee_charge_cancel(bigint, text, text),
  fin.assess_fines_all(date, uuid), fin.payer_resync_family_all(uuid) to service_role;
revoke all on function fin.fee_edition(uuid), fin.fee_ops_head_set(uuid, text, bigint), fin.fee_bill_extras(uuid, bigint),
  fin.fee_letter_add(uuid, bigint, text, text, text, bigint, text), fin.fee_letter_preview(uuid, bigint), fin.fee_letter_issue(uuid, bigint, text),
  fin.fee_letter_decline(uuid, bigint, text), fin.fee_import_opening(uuid, jsonb, bigint),
  fin.fee_refund_policy_set(uuid, bigint, text, date, jsonb, numeric, numeric), fin.fee_refund_quote(uuid, bigint, date),
  fin.fee_sponsor_pending(bigint), fin.fee_student_part(bigint), fin.scholarship_sponsor_share(uuid, bigint, bigint, numeric, text, text),
  fin.scholarship_sponsor_share_quick(uuid, bigint, bigint, bigint, numeric, text, text),
  fin.scholarship_sponsor_status(uuid, bigint, text, text, text, text, text, date),
  public.request_fee_letter(bigint, text, text, text), public.my_fee_letters(bigint) from public, anon;
grant execute on function fin.fee_edition(uuid), fin.fee_ops_head_set(uuid, text, bigint), fin.fee_bill_extras(uuid, bigint),
  fin.fee_letter_add(uuid, bigint, text, text, text, bigint, text), fin.fee_letter_preview(uuid, bigint), fin.fee_letter_issue(uuid, bigint, text),
  fin.fee_letter_decline(uuid, bigint, text), fin.fee_import_opening(uuid, jsonb, bigint),
  fin.fee_refund_policy_set(uuid, bigint, text, date, jsonb, numeric, numeric), fin.fee_refund_quote(uuid, bigint, date),
  fin.scholarship_sponsor_share(uuid, bigint, bigint, numeric, text, text),
  fin.scholarship_sponsor_share_quick(uuid, bigint, bigint, bigint, numeric, text, text),
  fin.scholarship_sponsor_status(uuid, bigint, text, text, text, text, text, date),
  public.request_fee_letter(bigint, text, text, text), public.my_fee_letters(bigint) to authenticated, service_role;
grant execute on function fin.fee_sponsor_pending(bigint), fin.fee_student_part(bigint) to service_role;
grant usage, select on all sequences in schema fin to authenticated, service_role;

notify pgrst, 'reload schema';
-- every edited function, checked whole (a body that does not parse stops the migration here)
do $chk$
declare r record;
begin
  perform set_config('check_function_bodies', 'on', true);
  for r in select sig from pg_temp._patched loop execute pg_get_functiondef(r.sig); end loop;
end $chk$;

commit;

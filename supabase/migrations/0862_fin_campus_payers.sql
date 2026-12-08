-- 0862 Fee merge, phase P2a (eternity-plans/fee-merge-plan.md gaps G2, G3, G4, G7, G8, G13 and the import columns of section 2).
-- Builds on 0860 (Finance Basic) and 0861 (books-off fee engine). Every fee function below works with the books on and off: nothing here
-- posts by itself; demands and cancellations go through the 0861-branched paths (_fee_post_batch, _fee_cancel_demands, _fee_journal).
--
-- G2 campus payers
--   fin.payer        campus_school_id / campus_student_id (one payer per org and campus student), campus_class_id / campus_section_id /
--                    academic_year_id (the enrolment of the current year), sibling_rank, staff_ward, joined_on, campus_synced_at.
--                    The admission number is unique per campus, no longer per organisation (a university in one Finance org has
--                    campuses whose admission numbers overlap). Payers typed in Finance (no campus) keep one number per organisation.
--   fin.payer_enrolment  every CampusTwin enrolment of a campus payer (academic year -> class, section): demand runs of a campus
--                    structure bill the students enrolled in that class in that academic year, so next year's fees can be raised
--                    before the year starts and this year's after promotion.
--   Party: the money link's party is reused (core.link_fin_party 'student:<id>'); a new one is made and recorded there otherwise.
--   Sync: link 'campustwin_finance_payers' (CampusTwin -> Finance, off by default; Finance Basic switches it on for its account when it
--                    is provisioned, an institution that turned it off stays off). CampusTwin emits 'students.fin_sync' (student ids, 400
--                    per event) when a student is admitted or edited, an enrolment is made, moved or removed (class, section,
--                    promotion), a guardian link or guardian contact changes, a student leaves or returns (public.student_exit, the
--                    0620/0644 hook), or a new academic year becomes current. Handler fin.link_payer_sync -> fin._payer_sync: set-based
--                    upsert (parties, payers, enrolments), leavers marked left with their unpaid demands due after the leaving day
--                    cancelled (books on: the reversing journal as fin.payer_mark_left), returners active again, automatic
--                    concessions refreshed. Idempotent: the same students synced twice change nothing.
--                    fin.payer_sync_campus = "Sync now" / first bring-in from Finance, 500 students per call (cursor).
-- G3 academic-year structures
--   fin.fee_structure  campus_school_id, campus_class_id, academic_year_id (fy = 'YYYY-YY' label of that year), plan_id; one structure
--                    per campus, academic year and class.
--   fin.fee_year_plan(+_instalment)  one instalment plan per campus and academic year, copied to every structure of that campus-year;
--                    edited once (fin.fee_year_plan_set), instalments already billed keep their share. Structures that follow a plan
--                    refuse direct instalment edits.
--   fin.fee_structures_add, fin.fee_year_copy (copy last year forward: plan shifted by the year's start, amounts uplifted and rounded),
--   fin.fee_year_copy_fy (the same for structures typed by class text and financial year), fin.fee_bill_joiner (mid-year joiner:
--   instalments over before the joining day left out, one-time heads always billed once, the joining instalment in full or pro-rata,
--   due dates not before joining day + grace). Bulk runs skip a joiner's instalments that were over before the joining day.
-- G4 concession parity: fin.concession_rule.per_year (amount per year, spread over the instalments with cumulative rounding like
--   CampusTwin, shared over the matching lines), head_ids (several heads), auto_rule 'sibling' (second child or later) / 'staff_ward'
--   (a guardian is staff of the institution). Automatic concessions are given (and ended when they no longer apply) by
--   fin._fee_auto_concessions, from the sync and before every bulk demand run; one the office ended is never given again.
-- G7 payment mode 'loan' on fin.fee_receipt (lender, loan_no) through fin.collect_fee_loan.
-- G8 fin.fee_head.is_tuition; fin.fee_tuition_paid(org, payer, fy) and fin.fee_tuition_certificate (80C): the tuition part of what
--   was paid in a financial year, from the receipt allocations themselves.
-- G13 fin.fee_campus_classes (dues per campus class / section for an academic year), fin.fee_campus_collection, and the principal's
--   read-only fin.fee_defaulter_counts(school) that CampusTwin can call later (head / management of that campus, or the service).
-- Import columns (plan 2b/2e, used in P5): fin.fee_ct_map and fin.fee_demand.ct_bill_id (unique).
-- Changes to live definitions are text patches (each anchor found exactly once or the migration stops): fin.generate_demands,
--   fin.payer_update, fin.add_payers, fin.collect_fee, core._fin_basic_provision.
-- No data is created except: is_tuition set on existing heads named like "tuition" (as CampusTwin 0066 did), and the payers link
-- switched on for accounts that already run Finance Basic. Self-test: scripts/test-0862.sql. Needs 0329-0341d, 0560-0581, 0620, 0860,
-- 0861. Idempotent.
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
-- ---- payers
alter table fin.payer add column if not exists campus_school_id bigint;
alter table fin.payer add column if not exists campus_student_id bigint;
alter table fin.payer add column if not exists campus_class_id bigint;
alter table fin.payer add column if not exists campus_section_id bigint;
alter table fin.payer add column if not exists academic_year_id bigint;
alter table fin.payer add column if not exists sibling_rank smallint check (sibling_rank is null or sibling_rank between 1 and 20);
alter table fin.payer add column if not exists staff_ward boolean not null default false;
alter table fin.payer add column if not exists joined_on date;
alter table fin.payer add column if not exists campus_synced_at timestamptz;
alter table fin.payer drop constraint if exists payer_campus_pair;
alter table fin.payer add constraint payer_campus_pair check ((campus_student_id is null) = (campus_school_id is null));
-- the admission number is unique per campus (payers typed in Finance: per organisation, as before)
do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid = 'fin.payer'::regclass and contype = 'u'
            and pg_get_constraintdef(oid) = 'UNIQUE (org_id, admission_no)' loop
    execute format('alter table fin.payer drop constraint %I', c);
  end loop;
end $$;
create unique index if not exists payer_adm_campus on fin.payer (org_id, coalesce(campus_school_id, 0), admission_no);
create unique index if not exists payer_campus_student on fin.payer (org_id, campus_student_id) where campus_student_id is not null;
create index if not exists payer_campus_class on fin.payer (org_id, campus_school_id, campus_class_id, campus_section_id) where campus_student_id is not null;

create table if not exists fin.payer_enrolment (
  org_id            uuid not null,
  payer_id          bigint not null,
  academic_year_id  bigint not null,
  campus_class_id   bigint not null,
  campus_section_id bigint,
  class_name        text check (class_name is null or char_length(class_name) <= 80),
  section_name      text check (section_name is null or char_length(section_name) <= 40),
  year_label        text,
  updated_at        timestamptz not null default now(),
  primary key (payer_id, academic_year_id),
  foreign key (org_id, payer_id) references fin.payer (org_id, id) on delete cascade
);
create index if not exists payer_enrolment_class on fin.payer_enrolment (org_id, academic_year_id, campus_class_id, campus_section_id);

-- ---- heads, rules, receipts, demands
do $$ begin
  if not exists (select 1 from pg_attribute where attrelid = 'fin.fee_head'::regclass and attname = 'is_tuition' and not attisdropped) then
    alter table fin.fee_head add column is_tuition boolean not null default false;
    perform set_config('fin.quiet', 'on', true);
    update fin.fee_head set is_tuition = true where lower(name) like '%tuition%';   -- once, as CampusTwin 0066 did
    perform set_config('fin.quiet', '', true);
  end if;
end $$;

alter table fin.concession_rule add column if not exists per_year numeric(15,2) check (per_year is null or per_year > 0);
alter table fin.concession_rule add column if not exists head_ids bigint[];
alter table fin.concession_rule add column if not exists auto_rule text check (auto_rule is null or auto_rule in ('sibling', 'staff_ward'));
do $$ declare c record; begin
  for c in select conname from pg_constraint where conrelid = 'fin.concession_rule'::regclass and contype = 'c'
            and (pg_get_constraintdef(oid) like '%(pct IS NULL) <> (flat IS NULL)%' or pg_get_constraintdef(oid) like '%(flat IS NULL) OR (head_id IS NOT NULL)%') loop
    execute format('alter table fin.concession_rule drop constraint %I', c.conname);
  end loop;
end $$;
alter table fin.concession_rule drop constraint if exists concession_rule_value_one;
alter table fin.concession_rule add constraint concession_rule_value_one check (num_nonnulls(pct, flat, per_year) = 1);
alter table fin.concession_rule drop constraint if exists concession_rule_flat_head;
alter table fin.concession_rule add constraint concession_rule_flat_head check (flat is null or head_id is not null or head_ids is not null);
alter table fin.concession_rule drop constraint if exists concession_rule_heads_one;
alter table fin.concession_rule add constraint concession_rule_heads_one check (head_id is null or head_ids is null);
alter table fin.concession_rule drop constraint if exists concession_rule_heads_size;
alter table fin.concession_rule add constraint concession_rule_heads_size check (head_ids is null or cardinality(head_ids) between 1 and 50);

alter table fin.payer_concession add column if not exists is_auto boolean not null default false;
alter table fin.payer_concession add column if not exists ended_by_rule boolean not null default false;

alter table fin.fee_receipt drop constraint if exists fee_receipt_mode_check;
alter table fin.fee_receipt add constraint fee_receipt_mode_check check (mode in ('cash', 'cheque', 'dd', 'upi', 'neft', 'card', 'gateway', 'loan'));
alter table fin.fee_receipt add column if not exists lender text check (lender is null or char_length(lender) <= 120);
alter table fin.fee_receipt add column if not exists loan_no text check (loan_no is null or char_length(loan_no) <= 60);

alter table fin.fee_demand add column if not exists ct_bill_id bigint;
create unique index if not exists fee_demand_ct_bill on fin.fee_demand (ct_bill_id) where ct_bill_id is not null;

-- ---- the instalment plan of a campus and academic year
create table if not exists fin.fee_year_plan (
  id               bigint generated always as identity primary key,
  org_id           uuid not null references core.organisation(id) on delete cascade,
  campus_school_id bigint not null,
  academic_year_id bigint not null,
  fy               text not null check (fy ~ '^[0-9]{4}-[0-9]{2}$'),
  year_name        text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (org_id, id), unique (org_id, campus_school_id, academic_year_id)
);
create table if not exists fin.fee_year_plan_instalment (
  id       bigint generated always as identity primary key,
  org_id   uuid not null,
  plan_id  bigint not null,
  no       smallint not null check (no between 1 and 24),
  label    text not null check (char_length(btrim(label)) between 1 and 60),
  due_date date not null,
  percent  numeric(6,3) not null check (percent > 0 and percent <= 100),
  unique (plan_id, no),
  foreign key (org_id, plan_id) references fin.fee_year_plan (org_id, id) on delete cascade
);

alter table fin.fee_structure add column if not exists campus_school_id bigint;
alter table fin.fee_structure add column if not exists campus_class_id bigint;
alter table fin.fee_structure add column if not exists academic_year_id bigint;
alter table fin.fee_structure add column if not exists plan_id bigint;
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'fin.fee_structure'::regclass and conname = 'fee_structure_plan_fk') then
    alter table fin.fee_structure add constraint fee_structure_plan_fk foreign key (org_id, plan_id) references fin.fee_year_plan (org_id, id);
  end if;
end $$;
create unique index if not exists fee_structure_campus_class on fin.fee_structure (org_id, campus_school_id, academic_year_id, campus_class_id)
  where campus_class_id is not null;
create index if not exists fee_structure_plan on fin.fee_structure (plan_id) where plan_id is not null;

-- ---- the CampusTwin import map (plan section 2; filled by the P5 import)
create table if not exists fin.fee_ct_map (
  org_id      uuid not null references core.organisation(id) on delete cascade,
  school_id   bigint not null,
  kind        text not null check (kind in ('payer', 'head', 'structure', 'instalment', 'concession_type', 'student_concession', 'late_rule',
                                            'invoice', 'invoice_line', 'payment', 'cheque', 'cash_day', 'letter', 'pay_order')),
  ct_id       bigint not null,
  fin_id      bigint not null,
  batch       text check (batch is null or char_length(batch) <= 60),
  imported_at timestamptz not null default now(),
  primary key (org_id, kind, ct_id)
);
create index if not exists fee_ct_map_fin on fin.fee_ct_map (org_id, kind, fin_id);
create index if not exists fee_ct_map_school on fin.fee_ct_map (school_id, kind);

-- ---- row security, audit, write guard
do $$ declare t text; begin
  foreach t in array array['payer_enrolment', 'fee_year_plan', 'fee_year_plan_instalment', 'fee_ct_map'] loop
    execute format('alter table fin.%I enable row level security', t);
    execute format('drop policy if exists %I on fin.%I', t || '_read', t);
    execute format('create policy %I on fin.%I for select to authenticated using (%s)', t || '_read', t,
                   case when t = 'fee_ct_map' then 'fin._fee_all(org_id)' else 'fin._fee_read(org_id)' end);
    execute format('revoke all on fin.%I from public, anon, authenticated', t);
    execute format('grant select on fin.%I to authenticated', t);
    execute format('grant all on fin.%I to service_role', t);
    perform fin.audit_attach(('fin.' || t)::regclass);
    if to_regprocedure('fin.attach_write_guard(regclass)') is not null then perform fin.attach_write_guard(('fin.' || t)::regclass); end if;
  end loop;
end $$;

-- ================================================================ 2. guards
-- A campus structure points at a campus these books serve, a class and an academic year of that campus, and the plan of that year.
create or replace function fin._fee_structure_campus_check() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.campus_school_id is null and new.campus_class_id is null and new.academic_year_id is null and new.plan_id is null then return new; end if;
  if new.campus_school_id is null or new.campus_class_id is null or new.academic_year_id is null then
    raise exception 'A campus fee structure needs its campus, class and academic year';
  end if;
  if tg_op = 'UPDATE' and (old.campus_school_id, old.campus_class_id, old.academic_year_id, old.plan_id)
                         is not distinct from (new.campus_school_id, new.campus_class_id, new.academic_year_id, new.plan_id) then
    return new;
  end if;
  if tg_op = 'UPDATE' and (old.campus_school_id, old.campus_class_id, old.academic_year_id) is distinct from (new.campus_school_id, new.campus_class_id, new.academic_year_id)
     and exists (select 1 from fin.fee_demand d where d.structure_id = new.id and d.status <> 'cancelled') then
    raise exception 'This structure is already billed; its campus, class and year cannot change';
  end if;
  if not (new.campus_school_id = any (fin._link_my_schools(new.org_id))) then raise exception 'That campus does not keep its fees in these books'; end if;
  if not exists (select 1 from public.class c where c.id = new.campus_class_id and c.school_id = new.campus_school_id) then
    raise exception 'That class is not at this campus';
  end if;
  if not exists (select 1 from public.academic_year y where y.id = new.academic_year_id and y.school_id = new.campus_school_id) then
    raise exception 'That academic year is not at this campus';
  end if;
  if new.plan_id is not null and not exists (select 1 from fin.fee_year_plan p where p.id = new.plan_id and p.org_id = new.org_id
                                                and p.campus_school_id = new.campus_school_id and p.academic_year_id = new.academic_year_id) then
    raise exception 'That instalment plan belongs to another campus or year';
  end if;
  return new;
end $$;
drop trigger if exists fee_structure_campus_check on fin.fee_structure;
create trigger fee_structure_campus_check before insert or update on fin.fee_structure
  for each row execute function fin._fee_structure_campus_check();

-- A structure that follows its year's plan takes its instalments from the plan only.
create or replace function fin._fee_instalment_plan_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('fin.plan_copy', true), '') = '1' then return coalesce(new, old); end if;
  if exists (select 1 from fin.fee_structure s where s.id = coalesce(new.structure_id, old.structure_id) and s.plan_id is not null) then
    raise exception 'This structure follows the instalment plan of its year; change the plan under Fees > Years';
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists fee_instalment_plan_guard on fin.fee_instalment;
create trigger fee_instalment_plan_guard before insert or update or delete on fin.fee_instalment
  for each row execute function fin._fee_instalment_plan_guard();

-- Several heads on a rule: heads of these books, kept sorted (runs before the freeze trigger, by name).
create or replace function fin._concession_rule_heads() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.head_ids is not null then
    if cardinality(new.head_ids) = 0 then new.head_ids := null; return new; end if;
    new.head_ids := (select array_agg(distinct x order by x) from unnest(new.head_ids) x where x is not null);
    if exists (select 1 from unnest(new.head_ids) x where not exists (select 1 from fin.fee_head h where h.id = x and h.org_id = new.org_id)) then
      raise exception 'Choose fee heads of these books';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists concession_rule_aheads on fin.concession_rule;
create trigger concession_rule_aheads before insert or update on fin.concession_rule for each row execute function fin._concession_rule_heads();

-- A concession rule used by anyone cannot be loosened afterwards (0329), now with the 0862 columns.
create or replace function fin._concession_rule_freeze() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from fin.payer_concession where rule_id = old.id)
     and (new.pct is distinct from old.pct or new.flat is distinct from old.flat or new.head_id is distinct from old.head_id
          or new.approval_needed is distinct from old.approval_needed or new.per_year is distinct from old.per_year
          or new.head_ids is distinct from old.head_ids or new.auto_rule is distinct from old.auto_rule) then
    raise exception 'This concession is already given to payers; add a new rule instead of changing it';
  end if;
  return new;
end $$;

-- ================================================================ 3. campuses, years and classes (read from CampusTwin)
-- 'YYYY-YY' for an academic year: its own name when it has that form ('2026-27', '2026-2027'), else from its start year.
create or replace function fin.fee_year_label(p_name text, p_start date) returns text
language sql immutable set search_path = '' as $$
  select case when btrim(coalesce(p_name, '')) ~ '^[0-9]{4}-[0-9]{2}$' then btrim(p_name)
              when btrim(coalesce(p_name, '')) ~ '^[0-9]{4}-[0-9]{4}$' then substr(btrim(p_name), 1, 5) || substr(btrim(p_name), 8, 2)
              else extract(year from p_start)::int || '-' || lpad(((extract(year from p_start)::int + 1) % 100)::text, 2, '0') end
$$;

-- The campuses whose fees these books keep, with their academic years (and semesters), classes and sections, for the screens.
create or replace function fin.fee_campus_catalog(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not fin._fee_read(p_org) then null else coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', sc.id, 'name', sc.name, 'higher_ed', public.is_higher_ed(sc.id),
      'years', coalesce((select jsonb_agg(jsonb_build_object('id', y.id, 'name', y.name, 'fy', fin.fee_year_label(y.name, y.start_date),
                   'start', y.start_date, 'end', y.end_date, 'current', y.is_current,
                   'semesters', coalesce((select jsonb_agg(jsonb_build_object('kind', se.kind, 'starts_on', se.starts_on, 'ends_on', se.ends_on) order by se.starts_on)
                                            from public.semester se where se.academic_year_id = y.id), '[]'::jsonb)) order by y.start_date desc)
                   from public.academic_year y where y.school_id = sc.id), '[]'::jsonb),
      'classes', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'level', c.level, 'programme', pr.name, 'year_no', c.year_no)
                                            order by c.level, c.name)
                   from public.class c left join public.programme pr on pr.id = c.programme_id
                  where c.school_id = sc.id and not coalesce(c.exit_class, false)), '[]'::jsonb),
      'sections', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'class_id', s.class_id, 'name', s.name) order by s.name)
                   from public.section s where s.school_id = sc.id), '[]'::jsonb)) order by sc.name)
      from public.school sc where sc.id = any (fin._link_my_schools(p_org))), '[]'::jsonb) end
$$;

-- ================================================================ 4. G2: payers from CampusTwin
-- CampusTwin side (it owns these; Finance only calls them). One row per student: identity, on the rolls or not, the enrolment of the
-- current year (else the latest), the primary guardian, sibling rank in that year (public.sibling_rank, as CampusTwin's automatic
-- sibling concession) and whether a guardian is staff of the institution (same login, or the same email as a working staff member).
create or replace function public.link_fin_payer_rows(p_school bigint, p_ids bigint[])
returns table (student_id bigint, admission_no text, full_name text, on_roll boolean, left_on date, class_id bigint, class_name text,
               section_id bigint, section_name text, academic_year_id bigint, guardian_name text, phone text, email text,
               sibling_rank integer, staff_ward boolean)
language sql stable security definer set search_path = '' as $$
  select s.id, btrim(s.admission_no), btrim(s.full_name), app.student_on_roll(s.status), s.left_on,
         en.class_id, en.class_name, en.section_id, en.section_name, en.year_id,
         nullif(btrim(g.full_name), ''), coalesce(nullif(btrim(g.phone), ''), nullif(btrim(s.phone), '')),
         coalesce(nullif(btrim(g.email), ''), nullif(btrim(s.email), '')),
         case when en.year_id is not null then public.sibling_rank(s.id, en.year_id) end,
         exists (select 1 from public.guardian_student gs
                   join public.person_membership gm on gm.guardian_id = gs.guardian_id
                   join public.person_membership sm on sm.user_id = gm.user_id and sm.role = 'staff'
                   join public.staff st on st.id = sm.staff_id and st.left_on is null
                  where gs.student_id = s.id
                    and (sm.school_id = s.school_id or core.account_of_school(sm.school_id) = core.account_of_school(s.school_id)))
         or exists (select 1 from public.guardian_student gs join public.guardian gu on gu.id = gs.guardian_id
                      join public.staff st on st.school_id = s.school_id and st.left_on is null
                     where gs.student_id = s.id and nullif(btrim(gu.email), '') is not null and lower(btrim(st.email)) = lower(btrim(gu.email)))
    from public.student s
    left join lateral (
      select c.id class_id, c.name class_name, sec.id section_id, sec.name section_name, y.id year_id
        from public.student_enrollment e
        join public.academic_year y on y.id = e.academic_year_id
        join public.section sec on sec.id = e.section_id
        join public.class c on c.id = sec.class_id
       where e.student_id = s.id   -- a leaver's place is closed ('transferred', 0620) but still says where they were
       order by y.is_current desc, y.start_date desc, e.id desc limit 1) en on true
    left join lateral (
      select gu.full_name, gu.phone, gu.email from public.guardian_student gs join public.guardian gu on gu.id = gs.guardian_id
       where gs.student_id = s.id order by gs.is_primary desc, gs.guardian_id limit 1) g on true
   where s.school_id = p_school and s.id = any (p_ids)
$$;

-- Every enrolment of these students (academic year -> class and section).
create or replace function public.link_fin_enrolment_rows(p_school bigint, p_ids bigint[])
returns table (student_id bigint, academic_year_id bigint, class_id bigint, class_name text, section_id bigint, section_name text, year_label text)
language sql stable security definer set search_path = '' as $$
  select e.student_id, e.academic_year_id, c.id, c.name, sec.id, sec.name, fin.fee_year_label(y.name, y.start_date)
    from public.student_enrollment e
    join public.student s on s.id = e.student_id and s.school_id = p_school
    join public.academic_year y on y.id = e.academic_year_id
    join public.section sec on sec.id = e.section_id
    join public.class c on c.id = sec.class_id
   where e.student_id = any (p_ids)
$$;

-- Automatic concessions (G4): give the active auto rules to the active payers they apply to; end the ones given automatically that no
-- longer apply (the payer left, the elder sibling left, the guardian left the staff). A rule the office ended is never given again;
-- one the rule ended comes back when it applies again.
create or replace function fin._fee_auto_concessions(p_org uuid, p_payers bigint[] default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not exists (select 1 from fin.concession_rule r where r.org_id = p_org and r.auto_rule is not null) then return 0; end if;
  with q as (
    select p.id payer_id, r.id rule_id, r.auto_rule
      from fin.payer p join fin.concession_rule r on r.org_id = p.org_id and r.active and r.auto_rule is not null
     where p.org_id = p_org and p.status = 'active' and (p_payers is null or p.id = any (p_payers))
       and ((r.auto_rule = 'sibling' and coalesce(p.sibling_rank, 0) >= 2) or (r.auto_rule = 'staff_ward' and p.staff_ward))),
  ins as (
    insert into fin.payer_concession (org_id, payer_id, rule_id, status, maker_id, note, is_auto)
    select p_org, q.payer_id, q.rule_id, 'approved', null,
           case q.auto_rule when 'sibling' then 'Given automatically: second child or later' else 'Given automatically: ward of a staff member' end, true
      from q
    on conflict (payer_id, rule_id) do update set status = 'approved', ended_by_rule = false
     where fin.payer_concession.is_auto and fin.payer_concession.ended_by_rule and fin.payer_concession.status = 'ended'
    returning 1)
  select count(*) into n from ins;
  update fin.payer_concession pc set status = 'ended', ended_by_rule = true
    from fin.concession_rule r, fin.payer p
   where pc.org_id = p_org and pc.is_auto and pc.status = 'approved' and r.id = pc.rule_id and p.id = pc.payer_id
     and (p_payers is null or p.id = any (p_payers))
     and not (p.status = 'active' and r.active and ((r.auto_rule = 'sibling' and coalesce(p.sibling_rank, 0) >= 2) or (r.auto_rule = 'staff_ward' and p.staff_ward)));
  return n;
end $$;

-- The sync itself: one campus, a list of students. Set-based; leavers one by one (few, and each may reverse journals).
create or replace function fin._payer_sync(p_org uuid, p_school bigint, p_ids bigint[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_acc uuid := core.account_of_org(p_org); v_campus text; v_one boolean; r record; v_dem bigint[]; v_err text;
  n_new int := 0; n_upd int := 0; n_adopt int := 0; n_left int := 0; n_back int := 0; n_auto int := 0; n_moved int := 0;
begin
  if p_ids is null or cardinality(p_ids) = 0 then return jsonb_build_object('students', 0); end if;
  select name into v_campus from public.school where id = p_school;
  v_one := cardinality(fin._link_my_schools(p_org)) = 1;
  perform set_config('fin.quiet', 'on', true);

  create temp table if not exists _ps (student_id bigint primary key, admission_no text, full_name text, on_roll boolean, left_on date, class_id bigint,
    class_name text, section_id bigint, section_name text, academic_year_id bigint, guardian_name text, phone text, email text,
    sibling_rank integer, staff_ward boolean, payer_id bigint, party_id bigint, existed boolean) on commit drop;
  delete from _ps where true;
  insert into _ps
  select x.student_id,
         left(coalesce(nullif(x.admission_no, ''), 'ST-' || x.student_id), 40), left(coalesce(nullif(x.full_name, ''), 'Student ' || x.student_id), 120),
         x.on_roll, x.left_on, x.class_id, left(x.class_name, 80), x.section_id, left(x.section_name, 40), x.academic_year_id, left(x.guardian_name, 120),
         case when char_length(x.phone) <= 20 then x.phone end,
         case when x.email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then x.email end,
         case when x.sibling_rank is not null then least(x.sibling_rank, 20) end, coalesce(x.staff_ward, false), null, null, false
    from public.link_fin_payer_rows(p_school, p_ids) x;

  -- payers already linked to these students
  update _ps t set payer_id = p.id, party_id = p.party_id, existed = true from fin.payer p where p.org_id = p_org and p.campus_student_id = t.student_id;
  -- a payer typed in Finance with the same admission number is adopted (only where the books serve this one campus)
  if v_one then
    with m as (
      update fin.payer p set campus_school_id = p_school, campus_student_id = t.student_id,
             source_product = coalesce(p.source_product, 'campustwin'), source_ref = coalesce(p.source_ref, 'student:' || t.student_id)
        from _ps t
       where t.payer_id is null and p.org_id = p_org and p.campus_student_id is null and p.admission_no = t.admission_no
         and not exists (select 1 from fin.payer x where x.org_id = p_org and x.source_product = 'campustwin' and x.source_ref = 'student:' || t.student_id)
      returning p.id, p.party_id, p.campus_student_id)
    update _ps t set payer_id = m.id, party_id = m.party_id, existed = true from m where m.campus_student_id = t.student_id;
    get diagnostics n_adopt = row_count;
  end if;

  -- parties for new payers: the money link's party of the student when it has one, else a new one ("Name (ADM)", with the campus
  -- when that name is taken)
  update _ps t set party_id = l.party_id
    from core.link_fin_party l join fin.party pt on pt.id = l.party_id and pt.org_id = p_org
   where t.payer_id is null and t.on_roll and l.org_id = p_org and l.source_ref = 'student:' || t.student_id
     and not exists (select 1 from fin.payer x where x.party_id = l.party_id);
  with need as (
    select t.student_id, t.phone, t.email,
           left(t.full_name, 110) || ' (' || t.admission_no || ')' n1,
           left(t.full_name, 80) || ' (' || t.admission_no || ', ' || left(coalesce(v_campus, 'campus'), 30) || ')' n2,
           left(t.full_name, 80) || ' (' || t.admission_no || ', #' || t.student_id || ')' n3
      from _ps t where t.payer_id is null and t.party_id is null and t.on_roll),
  nm as (
    select need.*, case when not exists (select 1 from fin.party x where x.org_id = p_org and lower(x.name) = lower(need.n1)) then need.n1
                        when not exists (select 1 from fin.party x where x.org_id = p_org and lower(x.name) = lower(need.n2)) then need.n2
                        else need.n3 end pname
      from need),
  ins as (insert into fin.party (org_id, kind, name, phone, email) select p_org, 'customer', nm.pname, nm.phone, nm.email from nm returning id, name)
  update _ps t set party_id = ins.id from nm join ins on ins.name = nm.pname where nm.student_id = t.student_id;

  -- new payers (only students on the rolls)
  with ins as (
    insert into fin.payer (org_id, party_id, admission_no, name, class_key, section, guardian_name, phone, email, source_product, source_ref,
                           campus_school_id, campus_student_id, campus_class_id, campus_section_id, academic_year_id, sibling_rank, staff_ward, campus_synced_at)
    select p_org, t.party_id, t.admission_no, t.full_name, t.class_name, t.section_name, t.guardian_name, t.phone, t.email, 'campustwin', 'student:' || t.student_id,
           p_school, t.student_id, t.class_id, t.section_id, t.academic_year_id, t.sibling_rank, t.staff_ward, now()
      from _ps t
     where t.payer_id is null and t.party_id is not null and t.on_roll
       and not exists (select 1 from fin.payer x where x.org_id = p_org and coalesce(x.campus_school_id, 0) = p_school and x.admission_no = t.admission_no)
    on conflict do nothing
    returning id, campus_student_id)
  update _ps t set payer_id = ins.id from ins where ins.campus_student_id = t.student_id;
  get diagnostics n_new = row_count;
  if v_acc is not null then
    insert into core.link_fin_party (account_id, org_id, source_ref, party_id)
    select v_acc, p_org, 'student:' || t.student_id, p.party_id from _ps t join fin.payer p on p.id = t.payer_id
    on conflict (org_id, source_ref) do nothing;
  end if;

  -- a class change inside the same academic year on a payer already billed for that year: the office re-bills with Transfer
  for r in select p.id, p.name, p.admission_no, p.class_key old_c, t.class_name new_c
             from _ps t join fin.payer p on p.id = t.payer_id
            where t.existed and t.class_id is not null and p.academic_year_id = t.academic_year_id and p.campus_class_id is distinct from t.class_id
              and exists (select 1 from fin.fee_demand d join fin.fee_structure s on s.id = d.structure_id
                           where d.payer_id = p.id and d.kind = 'fee' and d.status <> 'cancelled' and s.academic_year_id = t.academic_year_id) loop
    perform fin._log(p_org, 'change', 'changed', 'payer', r.id::text,
                     left(r.name || ' (' || r.admission_no || ') moved from ' || coalesce(r.old_c, '?') || ' to ' || coalesce(r.new_c, '?')
                          || ' in CampusTwin; use Transfer to re-bill', 160), null, null, null, jsonb_build_object('from', r.old_c, 'to', r.new_c));
    n_moved := n_moved + 1;
  end loop;

  -- existing payers follow CampusTwin (a missing enrolment or contact keeps what Finance has)
  update fin.payer p set
         admission_no = case when exists (select 1 from fin.payer x where x.org_id = p_org and coalesce(x.campus_school_id, 0) = p_school
                                            and x.admission_no = t.admission_no and x.id <> p.id) then p.admission_no else t.admission_no end,
         name = t.full_name, class_key = coalesce(t.class_name, p.class_key), section = case when t.class_id is not null then t.section_name else p.section end,
         campus_class_id = coalesce(t.class_id, p.campus_class_id), campus_section_id = case when t.class_id is not null then t.section_id else p.campus_section_id end,
         academic_year_id = coalesce(t.academic_year_id, p.academic_year_id),
         guardian_name = coalesce(t.guardian_name, p.guardian_name), phone = coalesce(t.phone, p.phone), email = coalesce(t.email, p.email),
         sibling_rank = t.sibling_rank, staff_ward = t.staff_ward, campus_school_id = p_school, campus_synced_at = now()
    from _ps t
   where p.id = t.payer_id and t.existed
     and (p.admission_no, p.name, p.class_key, p.section, p.campus_class_id, p.campus_section_id, p.academic_year_id, p.guardian_name, p.phone, p.email,
          p.sibling_rank, p.staff_ward)
         is distinct from
         (t.admission_no, t.full_name, coalesce(t.class_name, p.class_key), case when t.class_id is not null then t.section_name else p.section end,
          coalesce(t.class_id, p.campus_class_id), case when t.class_id is not null then t.section_id else p.campus_section_id end,
          coalesce(t.academic_year_id, p.academic_year_id), coalesce(t.guardian_name, p.guardian_name), coalesce(t.phone, p.phone), coalesce(t.email, p.email),
          t.sibling_rank, t.staff_ward);
  get diagnostics n_upd = row_count;
  -- the party carries the name and admission number (unless another party has that name)
  update fin.party pt set name = left(p.name, 110) || ' (' || p.admission_no || ')', phone = coalesce(p.phone, pt.phone), email = coalesce(p.email, pt.email)
    from _ps t join fin.payer p on p.id = t.payer_id
   where t.existed and pt.id = p.party_id and pt.org_id = p_org
     and position(left(p.name, 80) || ' (' || p.admission_no in pt.name) <> 1
     and not exists (select 1 from fin.party x where x.org_id = p_org and lower(x.name) = lower(left(p.name, 110) || ' (' || p.admission_no || ')') and x.id <> pt.id);

  -- enrolments: exactly what CampusTwin has for these students
  create temp table if not exists _pe (student_id bigint, academic_year_id bigint, class_id bigint, class_name text, section_id bigint, section_name text, year_label text) on commit drop;
  delete from _pe where true;
  insert into _pe select * from public.link_fin_enrolment_rows(p_school, p_ids);
  delete from fin.payer_enrolment e using _ps t
   where e.payer_id = t.payer_id and e.org_id = p_org
     and not exists (select 1 from _pe x where x.student_id = t.student_id and x.academic_year_id = e.academic_year_id);
  insert into fin.payer_enrolment (org_id, payer_id, academic_year_id, campus_class_id, campus_section_id, class_name, section_name, year_label)
  select p_org, t.payer_id, x.academic_year_id, x.class_id, x.section_id, left(x.class_name, 80), left(x.section_name, 40), x.year_label
    from _pe x join _ps t on t.student_id = x.student_id where t.payer_id is not null
  on conflict (payer_id, academic_year_id) do update
    set campus_class_id = excluded.campus_class_id, campus_section_id = excluded.campus_section_id, class_name = excluded.class_name,
        section_name = excluded.section_name, year_label = excluded.year_label, updated_at = now()
  where (fin.payer_enrolment.campus_class_id, fin.payer_enrolment.campus_section_id, fin.payer_enrolment.class_name, fin.payer_enrolment.section_name, fin.payer_enrolment.year_label)
        is distinct from (excluded.campus_class_id, excluded.campus_section_id, excluded.class_name, excluded.section_name, excluded.year_label);

  -- back on the rolls
  update fin.payer p set status = 'active', left_on = null, left_reason = null, campus_synced_at = now()
    from _ps t where p.id = t.payer_id and t.on_roll and p.status = 'left';
  get diagnostics n_back = row_count;
  -- left: unpaid demands due after the leaving day are cancelled (as fin.payer_mark_left), then the payer is marked left
  for r in select p.id, p.admission_no, coalesce(t.left_on, fin.today()) on_date from _ps t join fin.payer p on p.id = t.payer_id
            where not t.on_roll and p.status = 'active' order by p.id loop
    select coalesce(array_agg(d.id), '{}') into v_dem from fin.fee_demand d
     where d.payer_id = r.id and d.org_id = p_org and d.kind = 'fee' and d.status = 'open' and d.due_date > r.on_date and d.paid = 0 and d.waived = 0;
    v_err := null;
    if cardinality(v_dem) > 0 then
      begin
        perform set_config('fin.system', '1', true);
        perform fin._fee_cancel_demands(p_org, v_dem, 'Left on ' || r.on_date || ' in CampusTwin (' || r.admission_no || ')');
        perform set_config('fin.system', '', true);
      exception when others then
        v_err := left(sqlerrm, 200);
        perform set_config('fin.system', '', true);
      end;
    end if;
    update fin.payer set status = 'left', left_on = r.on_date, left_reason = left('Left in CampusTwin' || coalesce('. Unpaid later demands were not cancelled: ' || v_err, ''), 300),
           campus_synced_at = now()
     where id = r.id;
    n_left := n_left + 1;
  end loop;

  n_auto := fin._fee_auto_concessions(p_org, (select array_agg(payer_id) from _ps where payer_id is not null));
  perform set_config('fin.quiet', '', true);
  return jsonb_build_object('students', cardinality(p_ids), 'added', n_new, 'adopted', n_adopt, 'updated', n_upd, 'left', n_left,
                            'returned', n_back, 'moved_in_year', n_moved, 'auto_concessions', n_auto);
end $$;

-- The link handler: the Finance books of the event's campus (Finance Basic included), never another institution's.
create or replace function fin.link_payer_sync(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_ids bigint[]; n int;
begin
  if p_event.school_id is null or p_event.school_id not in (select core.account_schools(p_event.account_id)) then
    return jsonb_build_object('skipped', 'campus not in this account');
  end if;
  v_org := core.link_fin_org(p_event.account_id, 'school:' || p_event.school_id);
  if v_org is null then
    select count(*) into n from core.account_orgs(p_event.account_id, 'finance');
    if n = 0 then return jsonb_build_object('skipped', 'no Finance books'); end if;
    raise exception 'This institution keeps % sets of Finance books. Choose which books receive % in Finance > Settings > Linked postings, then press Retry.',
      n, coalesce(core.link_fin_source_name('school:' || p_event.school_id), 'this campus');
  end if;
  select array_agg(distinct x::bigint) into v_ids from jsonb_array_elements_text(p_event.payload -> 'student_ids') x;
  return jsonb_build_object('books', v_org) || fin._payer_sync(v_org, p_event.school_id, v_ids);
end $$;

-- CampusTwin sources: one function for every table that changes a payer (statement triggers; never breaks CampusTwin).
create or replace function public.link_fin_payers_emit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record; k constant text := 'campustwin_finance_payers'; v_kind constant text := 'students.fin_sync';
begin
  if tg_table_name = 'student' then
    if tg_op = 'INSERT' then
      for r in select n.school_id, array_agg(n.id) ids from new_rows n where n.school_id is not null group by n.school_id loop
        if core.link_on_school(r.school_id, k) then perform core.link_students_emit(r.school_id, r.ids, v_kind, 'admitted'); end if;
      end loop;
    else
      for r in select n.school_id, array_agg(n.id) ids from new_rows n join old_rows o on o.id = n.id
                where n.school_id is not null
                  and (n.admission_no, n.full_name, n.phone, n.email, n.school_id) is distinct from (o.admission_no, o.full_name, o.phone, o.email, o.school_id)
                group by n.school_id loop
        if core.link_on_school(r.school_id, k) then perform core.link_students_emit(r.school_id, r.ids, v_kind, 'student'); end if;
      end loop;
    end if;
  elsif tg_table_name = 'student_enrollment' then
    if tg_op = 'INSERT' then
      for r in select s.school_id, array_agg(distinct s.id) ids from new_rows n join public.student s on s.id = n.student_id
                where s.school_id is not null group by s.school_id loop
        if core.link_on_school(r.school_id, k) then perform core.link_students_emit(r.school_id, r.ids, v_kind, 'enrolment'); end if;
      end loop;
    elsif tg_op = 'DELETE' then
      for r in select s.school_id, array_agg(distinct s.id) ids from old_rows o join public.student s on s.id = o.student_id
                where s.school_id is not null group by s.school_id loop
        if core.link_on_school(r.school_id, k) then perform core.link_students_emit(r.school_id, r.ids, v_kind, 'enrolment'); end if;
      end loop;
    else
      for r in select s.school_id, array_agg(distinct s.id) ids from new_rows n join old_rows o on o.id = n.id join public.student s on s.id = n.student_id
                where s.school_id is not null
                  and (n.student_id, n.section_id, n.academic_year_id, n.status) is distinct from (o.student_id, o.section_id, o.academic_year_id, o.status)
                group by s.school_id loop
        if core.link_on_school(r.school_id, k) then perform core.link_students_emit(r.school_id, r.ids, v_kind, 'enrolment'); end if;
      end loop;
    end if;
  elsif tg_table_name = 'guardian_student' then
    if tg_op = 'INSERT' then
      for r in select s.school_id, array_agg(distinct s.id) ids from new_rows n join public.student s on s.id = n.student_id
                where s.school_id is not null group by s.school_id loop
        if core.link_on_school(r.school_id, k) then perform core.link_students_emit(r.school_id, r.ids, v_kind, 'guardian'); end if;
      end loop;
    elsif tg_op = 'DELETE' then
      for r in select s.school_id, array_agg(distinct s.id) ids from old_rows o join public.student s on s.id = o.student_id
                where s.school_id is not null group by s.school_id loop
        if core.link_on_school(r.school_id, k) then perform core.link_students_emit(r.school_id, r.ids, v_kind, 'guardian'); end if;
      end loop;
    else
      for r in select s.school_id, array_agg(distinct s.id) ids
                 from (select n.student_id from new_rows n union select o.student_id from old_rows o) x join public.student s on s.id = x.student_id
                where s.school_id is not null group by s.school_id loop
        if core.link_on_school(r.school_id, k) then perform core.link_students_emit(r.school_id, r.ids, v_kind, 'guardian'); end if;
      end loop;
    end if;
  elsif tg_table_name = 'guardian' then
    for r in select s.school_id, array_agg(distinct s.id) ids
               from new_rows n join old_rows o on o.id = n.id
               join public.guardian_student gs on gs.guardian_id = n.id join public.student s on s.id = gs.student_id
              where s.school_id is not null and (n.full_name, n.phone, n.email) is distinct from (o.full_name, o.phone, o.email)
              group by s.school_id loop
      if core.link_on_school(r.school_id, k) then perform core.link_students_emit(r.school_id, r.ids, v_kind, 'guardian'); end if;
    end loop;
  elsif tg_table_name = 'student_exit' then
    -- leaving, graduating, returning (the student status contract, 0620; fees react the same way in 0644)
    for r in select n.school_id, array_agg(distinct n.student_id) ids from new_rows n where n.school_id is not null group by n.school_id loop
      if core.link_on_school(r.school_id, k) then perform core.link_students_emit(r.school_id, r.ids, v_kind, 'exit'); end if;
    end loop;
  elsif tg_table_name = 'academic_year' then
    -- a new year became current: every student on the rolls now shows that year's class
    for r in select n.school_id from new_rows n join old_rows o on o.id = n.id
              where n.school_id is not null and n.is_current and not coalesce(o.is_current, false) group by n.school_id loop
      if core.link_on_school(r.school_id, k) then
        perform core.link_students_emit(r.school_id, (select array_agg(s.id order by s.id) from public.student s
                                                       where s.school_id = r.school_id and app.student_on_roll(s.status)), v_kind, 'year');
      end if;
    end loop;
  end if;
  return null;
exception when others then
  raise warning 'link_fin_payers_emit (%): %', tg_table_name, sqlerrm;
  return null;
end $$;

drop trigger if exists zz_fin_payers_ins on public.student;
drop trigger if exists zz_fin_payers_upd on public.student;
create trigger zz_fin_payers_ins after insert on public.student referencing new table as new_rows for each statement execute function public.link_fin_payers_emit();
create trigger zz_fin_payers_upd after update on public.student referencing old table as old_rows new table as new_rows for each statement execute function public.link_fin_payers_emit();
drop trigger if exists zz_fin_payers_ins on public.student_enrollment;
drop trigger if exists zz_fin_payers_upd on public.student_enrollment;
drop trigger if exists zz_fin_payers_del on public.student_enrollment;
create trigger zz_fin_payers_ins after insert on public.student_enrollment referencing new table as new_rows for each statement execute function public.link_fin_payers_emit();
create trigger zz_fin_payers_upd after update on public.student_enrollment referencing old table as old_rows new table as new_rows for each statement execute function public.link_fin_payers_emit();
create trigger zz_fin_payers_del after delete on public.student_enrollment referencing old table as old_rows for each statement execute function public.link_fin_payers_emit();
drop trigger if exists zz_fin_payers_ins on public.guardian_student;
drop trigger if exists zz_fin_payers_upd on public.guardian_student;
drop trigger if exists zz_fin_payers_del on public.guardian_student;
create trigger zz_fin_payers_ins after insert on public.guardian_student referencing new table as new_rows for each statement execute function public.link_fin_payers_emit();
create trigger zz_fin_payers_upd after update on public.guardian_student referencing old table as old_rows new table as new_rows for each statement execute function public.link_fin_payers_emit();
create trigger zz_fin_payers_del after delete on public.guardian_student referencing old table as old_rows for each statement execute function public.link_fin_payers_emit();
drop trigger if exists zz_fin_payers_upd on public.guardian;
create trigger zz_fin_payers_upd after update on public.guardian referencing old table as old_rows new table as new_rows for each statement execute function public.link_fin_payers_emit();
drop trigger if exists zz_fin_payers_ins on public.student_exit;
create trigger zz_fin_payers_ins after insert on public.student_exit referencing new table as new_rows for each statement execute function public.link_fin_payers_emit();
drop trigger if exists zz_fin_payers_upd on public.academic_year;
create trigger zz_fin_payers_upd after update on public.academic_year referencing old table as old_rows new table as new_rows for each statement execute function public.link_fin_payers_emit();

select core.link_register('campustwin_finance_payers', 'campustwin', 'finance', 'Payers from CampusTwin',
  'Every student of the campus is a payer in Finance: admitted students are added, class and section follow enrolment and promotion, students who leave are marked left (their unpaid fee demands due after the leaving day are cancelled), and the primary guardian''s name, phone and email are kept up to date. Finance Basic has it on.',
  '{}'::jsonb, 31::smallint);
select core.link_register_handler('students.fin_sync', 'campustwin_finance_payers', 'finance', 'fin.link_payer_sync');

-- Finance Basic switches the payers link on for its account (an institution that turned it off stays off).
create or replace function core._fin_basic_payers_link(p_fin uuid) returns void
language sql security definer set search_path = '' as $$
  insert into core.link_setting (account_id, link_key, enabled, updated_at, updated_by_email)
  select core.account_of_org(p_fin), 'campustwin_finance_payers', true, now(), 'Finance Basic'
   where core.account_of_org(p_fin) is not null
  on conflict (account_id, link_key) do nothing
$$;
select pg_temp._patch('core._fin_basic_provision(uuid)',
  E'  insert into fin.basic_org (org_id) values (p_fin) on conflict (org_id) do nothing;\n',
  E'  insert into fin.basic_org (org_id) values (p_fin) on conflict (org_id) do nothing;\n  perform core._fin_basic_payers_link(p_fin);   -- payers from CampusTwin (0862)\n');
select core._fin_basic_payers_link(b.org_id) from fin.basic_org b where core.fin_is_basic(b.org_id);

-- "Sync now" / the first bring-in, from Finance: a campus's students after a cursor, 500 at a time (call again with next until done).
create or replace function fin.payer_sync_campus(p_org uuid, p_school bigint, p_after bigint default 0, p_limit integer default 500) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_ids bigint[]; v_lim int := least(greatest(coalesce(p_limit, 500), 1), 1000); v jsonb;
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot bring in payers'; end if;
  if p_school is null or not (p_school = any (fin._link_my_schools(p_org))) then raise exception 'That campus does not keep its fees in these books'; end if;
  if not core.link_on_org(p_org, 'campustwin_finance_payers') then
    raise exception 'Switch on "Payers from CampusTwin" under Settings > Linked products first';
  end if;
  select array_agg(z.id order by z.id) into v_ids
    from (select s.id from public.student s where s.school_id = p_school and s.id > coalesce(p_after, 0) order by s.id limit v_lim) z;
  if v_ids is null then return jsonb_build_object('done', true, 'next', null); end if;
  v := fin._payer_sync(p_org, p_school, v_ids);
  perform fin._log(p_org, 'batch', 'changed', 'payer_sync', p_school::text, 'Payers synced from CampusTwin', null, null, null, v);
  return v || jsonb_build_object('done', cardinality(v_ids) < v_lim, 'next', v_ids[cardinality(v_ids)]);
end $$;

-- Per campus: students on the rolls, active payers, last change; and whether the link is on.
create or replace function fin.payer_sync_overview(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not fin._fee_read(p_org) then null else jsonb_build_object(
    'link_on', core.link_on_org(p_org, 'campustwin_finance_payers'),
    'campuses', coalesce((select jsonb_agg(jsonb_build_object('id', sc.id, 'name', sc.name, 'higher_ed', public.is_higher_ed(sc.id),
        'students', (select count(*) from public.student s where s.school_id = sc.id and app.student_on_roll(s.status)),
        'payers', (select count(*) from fin.payer p where p.org_id = p_org and p.campus_school_id = sc.id and p.status = 'active'),
        'last', (select max(p.campus_synced_at) from fin.payer p where p.org_id = p_org and p.campus_school_id = sc.id)) order by sc.name)
      from public.school sc where sc.id = any (fin._link_my_schools(p_org))), '[]'::jsonb)) end
$$;

-- Sibling rank and staff ward for payers typed in Finance (campus payers take them from CampusTwin).
create or replace function fin.payer_set_family(p_org uuid, p_payer bigint, p_sibling_rank integer, p_staff_ward boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare p fin.payer;
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot change payers'; end if;
  p := fin._fee_lock_payer(p_org, p_payer);
  if p.campus_student_id is not null then raise exception 'This payer comes from CampusTwin, which keeps siblings and staff wards'; end if;
  if p_sibling_rank is not null and p_sibling_rank not between 1 and 20 then raise exception 'Sibling order is 1 for the eldest, 2 for the next'; end if;
  update fin.payer set sibling_rank = p_sibling_rank, staff_ward = coalesce(p_staff_ward, false) where id = p.id;
  perform fin._fee_auto_concessions(p_org, array[p.id]);
end $$;

-- Automatic concessions now (a button on Concessions and fines; demand runs do it themselves).
create or replace function fin.fee_apply_auto_concessions(p_org uuid) returns integer
language plpgsql security definer set search_path = '' as $$
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot give concessions'; end if;
  return fin._fee_auto_concessions(p_org, null);
end $$;

-- ================================================================ 5. G4: amounts per year, several heads (inside demand runs)
-- After the lines of a run are made: each approved per-year rule of a payer takes this instalment's share of the yearly amount
-- (cumulative rounding, so the year adds up exactly), capped at what the matching lines still carry, and shared over them in
-- proportion (the largest line takes the rounding).
create or replace function fin._fee_per_year_concessions(p_batch bigint, p_structure bigint, p_instalment smallint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_cum numeric; v_prev numeric; r record;
begin
  select coalesce(sum(percent) filter (where no <= p_instalment), 0), coalesce(sum(percent) filter (where no < p_instalment), 0)
    into v_cum, v_prev from fin.fee_instalment where structure_id = p_structure;
  for r in select distinct cr.id, cr.per_year, cr.head_id, cr.head_ids
             from fin.fee_demand d
             join fin.payer_concession pc on pc.payer_id = d.payer_id and pc.status = 'approved'
             join fin.concession_rule cr on cr.id = pc.rule_id and cr.active and cr.per_year is not null
            where d.batch_id = p_batch order by cr.id loop
    with tgt as (
      select l.id, l.demand_id, l.gross - l.concession room
        from fin.fee_demand d join fin.fee_demand_line l on l.demand_id = d.id join fin.fee_head h on h.id = l.head_id
       where d.batch_id = p_batch and l.gross - l.concession > 0
         and exists (select 1 from fin.payer_concession pc where pc.payer_id = d.payer_id and pc.rule_id = r.id and pc.status = 'approved')
         and (l.head_id = r.head_id or l.head_id = any (r.head_ids) or (r.head_id is null and r.head_ids is null and h.kind = 'fee'))),
    per as (select demand_id, least(round(r.per_year * v_cum / 100, 2) - round(r.per_year * v_prev / 100, 2), sum(room)) take, sum(room) tot
              from tgt group by demand_id),
    sh as (select t.id, t.demand_id, t.room, p.take, row_number() over (partition by t.demand_id order by t.room desc, t.id) rn,
                  round(p.take * t.room / p.tot, 2) part
             from tgt t join per p on p.demand_id = t.demand_id where p.take > 0),
    oth as (select demand_id, coalesce(sum(part) filter (where rn > 1), 0) others from sh group by demand_id),
    fix as (select s.id, greatest(0, least(s.room, case when s.rn = 1 then s.take - o.others else s.part end)) amt
              from sh s join oth o on o.demand_id = s.demand_id)
    update fin.fee_demand_line l set concession = l.concession + f.amt from fix f where l.id = f.id and f.amt > 0;
  end loop;
  update fin.fee_demand d set concession = x.c,
         status = case when d.status = 'cancelled' then 'cancelled' when d.gross - x.c - d.waived - d.paid <= 0 then 'paid' else 'open' end
    from (select l.demand_id, sum(l.concession) c from fin.fee_demand_line l join fin.fee_demand d2 on d2.id = l.demand_id
           where d2.batch_id = p_batch group by l.demand_id) x
   where d.id = x.demand_id and d.batch_id = p_batch and d.concession is distinct from x.c;
end $$;

-- fin.generate_demands (0329): automatic concessions first; a campus structure bills the students enrolled in its class in its
-- academic year (others: the class text, as before); a joiner is not billed for instalments over before the joining day; several
-- heads per rule; amounts per year.
select pg_temp._patch('fin.generate_demands(uuid, bigint, smallint, date, bigint[], boolean)',
  E'  if not exists (select 1 from fin.fee_structure_line where structure_id = p_structure) then raise exception ''The structure has no fee heads''; end if;\n',
  E'  if not exists (select 1 from fin.fee_structure_line where structure_id = p_structure) then raise exception ''The structure has no fee heads''; end if;\n'
  || E'  if p_payers is null then perform fin._fee_auto_concessions(p_org, null); end if;   -- automatic concessions (0862)\n');
select pg_temp._patch('fin.generate_demands(uuid, bigint, smallint, date, bigint[], boolean)',
  E'     and ((p_payers is null and p.class_key = st.class_key) or p.id = any (p_payers))\n',
  E'     and ((p_payers is null\n'
  || E'           and case when st.campus_class_id is null then p.class_key = st.class_key   -- 0862: campus structures follow enrolment\n'
  || E'                    else exists (select 1 from fin.payer_enrolment e where e.payer_id = p.id and e.academic_year_id = st.academic_year_id\n'
  || E'                                   and e.campus_class_id = st.campus_class_id) end\n'
  || E'           and (p.joined_on is null or p.joined_on < coalesce((select min(j.due_date) from fin.fee_instalment j\n'
  || E'                                                               where j.structure_id = p_structure and j.due_date > ins.due_date), ''infinity''::date)))\n'
  || E'          or p.id = any (p_payers))\n');
select pg_temp._patch('fin.generate_demands(uuid, bigint, smallint, date, bigint[], boolean)',
  E'(r.head_id = c.head_id or (r.head_id is null and c.kind = ''fee''))) cc on true',
  E'r.per_year is null and (r.head_id = c.head_id or c.head_id = any (r.head_ids) or (r.head_id is null and r.head_ids is null and c.kind = ''fee''))) cc on true');
select pg_temp._patch('fin.generate_demands(uuid, bigint, smallint, date, bigint[], boolean)',
  E'  update fin.fee_batch set payers = (select count(*) from fin.fee_demand where batch_id = b_id),\n',
  E'  perform fin._fee_per_year_concessions(b_id, p_structure, p_instalment);   -- amounts per year (0862)\n'
  || E'  update fin.fee_batch set payers = (select count(*) from fin.fee_demand where batch_id = b_id),\n');

-- fin.payer_update (0341d): CampusTwin keeps the identity and class of a campus payer; admission numbers are unique per campus.
select pg_temp._patch('fin.payer_update(uuid, bigint, jsonb)',
  E'  p := fin._fee_lock_payer(p_org, p_payer);\n  v_adm := ',
  E'  p := fin._fee_lock_payer(p_org, p_payer);\n'
  || E'  if p.campus_student_id is not null and (   -- 0862: a payer from CampusTwin\n'
  || E'       (p_doc ? ''admission_no'' and btrim(p_doc ->> ''admission_no'') is distinct from p.admission_no)\n'
  || E'       or (p_doc ? ''name'' and btrim(p_doc ->> ''name'') is distinct from p.name)\n'
  || E'       or (p_doc ? ''class_key'' and nullif(btrim(p_doc ->> ''class_key''), '''') is distinct from p.class_key)\n'
  || E'       or (p_doc ? ''section'' and nullif(btrim(p_doc ->> ''section''), '''') is distinct from p.section)) then\n'
  || E'    raise exception ''This payer comes from CampusTwin: change the name, admission number, class or section there'';\n'
  || E'  end if;\n  v_adm := ');
select pg_temp._patch('fin.payer_update(uuid, bigint, jsonb)',
  E'x.admission_no = v_adm and x.id <> p.id) then raise exception',
  E'x.admission_no = v_adm and x.id <> p.id and x.campus_school_id is not distinct from p.campus_school_id) then raise exception');
-- fin.add_payers (0329): payers typed in Finance clash only with other payers typed in Finance
select pg_temp._patch('fin.add_payers(uuid, jsonb)',
  E'join fin.payer p on p.org_id = p_org and p.admission_no = btrim(x.admission_no)) then',
  E'join fin.payer p on p.org_id = p_org and p.admission_no = btrim(x.admission_no) and p.campus_school_id is null) then');

-- ================================================================ 6. G3: year plans, campus structures, copy last year, joiners
-- The plan of a campus and academic year (made when first needed).
create or replace function fin._fee_year_plan(p_org uuid, p_school bigint, p_year bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v bigint; y record;
begin
  select id into v from fin.fee_year_plan where org_id = p_org and campus_school_id = p_school and academic_year_id = p_year;
  if v is not null then return v; end if;
  if not (p_school = any (fin._link_my_schools(p_org))) then raise exception 'That campus does not keep its fees in these books'; end if;
  select * into y from public.academic_year where id = p_year and school_id = p_school;
  if y.id is null then raise exception 'That academic year is not at this campus'; end if;
  insert into fin.fee_year_plan (org_id, campus_school_id, academic_year_id, fy, year_name)
  values (p_org, p_school, p_year, fin.fee_year_label(y.name, y.start_date), left(y.name, 60))
  on conflict (org_id, campus_school_id, academic_year_id) do nothing returning id into v;
  if v is null then select id into v from fin.fee_year_plan where org_id = p_org and campus_school_id = p_school and academic_year_id = p_year; end if;
  return v;
end $$;

-- Copy a plan's instalments to every structure that follows it.
create or replace function fin._fee_plan_copy(p_plan bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('fin.plan_copy', '1', true);
  delete from fin.fee_instalment i using fin.fee_structure s where s.plan_id = p_plan and i.structure_id = s.id;
  insert into fin.fee_instalment (org_id, structure_id, no, label, due_date, percent)
  select s.org_id, s.id, pi.no, pi.label, pi.due_date, pi.percent
    from fin.fee_structure s join fin.fee_year_plan_instalment pi on pi.plan_id = s.plan_id where s.plan_id = p_plan;
  perform set_config('fin.plan_copy', '', true);
end $$;

-- Set the plan: p_rows [{no, label, due_date, percent}], shares adding up to 100. An instalment already billed in any structure of the
-- plan keeps its number and share (its name and due date may change; they apply to bills raised later). Returns the structures updated.
create or replace function fin.fee_year_plan_set(p_org uuid, p_school bigint, p_year bigint, p_rows jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_plan bigint; v_bad smallint; n int;
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot change fee plans'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 24 then raise exception 'Give between 1 and 24 instalments'; end if;
  v_plan := fin._fee_year_plan(p_org, p_school, p_year);
  create temp table if not exists _yp (no smallint, label text, due_date date, percent numeric) on commit drop;
  delete from _yp where true;
  insert into _yp select x.no, btrim(x.label), x.due_date, round(x.percent, 3)
    from jsonb_to_recordset(p_rows) as x(no integer, label text, due_date date, percent numeric);
  if exists (select 1 from _yp where no is null or no not between 1 and 24 or coalesce(label, '') = '' or char_length(label) > 60 or due_date is null
              or percent is null or percent <= 0 or percent > 100) then
    raise exception 'Every instalment needs a number (1 to 24), a name, a due date and a share above 0';
  end if;
  if (select count(distinct no) from _yp) <> (select count(*) from _yp) then raise exception 'Two instalments have the same number'; end if;
  if (select sum(percent) from _yp) <> 100 then raise exception 'The shares add up to %, not 100', (select sum(percent) from _yp); end if;
  select pi.no into v_bad from fin.fee_year_plan_instalment pi
   where pi.plan_id = v_plan
     and exists (select 1 from fin.fee_demand d join fin.fee_structure s on s.id = d.structure_id
                  where s.plan_id = v_plan and d.instalment_no = pi.no and d.kind = 'fee' and d.status <> 'cancelled')
     and not exists (select 1 from _yp y where y.no = pi.no and y.percent = pi.percent)
   order by pi.no limit 1;
  if v_bad is not null then raise exception 'Instalment % is already billed, so its share cannot change (its name and due date can)', v_bad; end if;
  delete from fin.fee_year_plan_instalment where plan_id = v_plan;
  insert into fin.fee_year_plan_instalment (org_id, plan_id, no, label, due_date, percent) select p_org, v_plan, no, label, due_date, percent from _yp;
  update fin.fee_year_plan set updated_at = now() where id = v_plan;
  perform fin._fee_plan_copy(v_plan);
  select count(*) into n from fin.fee_structure where plan_id = v_plan;
  return n;
end $$;

-- Structures for classes of a campus and academic year (one per class; classes that have one are skipped). Returns how many were made.
create or replace function fin.fee_structures_add(p_org uuid, p_school bigint, p_year bigint, p_classes bigint[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_plan bigint; v_fy text; v_multi boolean; n int;
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot add fee structures'; end if;
  if p_classes is null or cardinality(p_classes) = 0 then raise exception 'Choose the classes'; end if;
  v_plan := fin._fee_year_plan(p_org, p_school, p_year);
  select fy into v_fy from fin.fee_year_plan where id = v_plan;
  v_multi := cardinality(fin._link_my_schools(p_org)) > 1;
  insert into fin.fee_structure (org_id, name, fy, class_key, campus_school_id, campus_class_id, academic_year_id, plan_id)
  select p_org, left(btrim(c.name) || case when v_multi then ' (' || left(sc.name, 40) || ')' else '' end, 100), v_fy, left(btrim(c.name), 80),
         p_school, c.id, p_year, v_plan
    from public.class c join public.school sc on sc.id = c.school_id
   where c.school_id = p_school and c.id = any (p_classes)
     and not exists (select 1 from fin.fee_structure s where s.org_id = p_org and s.campus_school_id = p_school and s.academic_year_id = p_year and s.campus_class_id = c.id)
  on conflict do nothing;
  get diagnostics n = row_count;
  perform fin._fee_plan_copy(v_plan);
  return n;
end $$;

-- Copy last year forward for a campus: the plan (due dates moved by the gap between the two years' starts) when the new year has none
-- yet, and a structure for every class that has one in the old year and none in the new, amounts raised by p_uplift percent and rounded
-- to p_round rupees. Nothing already in the new year changes.
create or replace function fin.fee_year_copy(p_org uuid, p_school bigint, p_from_year bigint, p_to_year bigint, p_uplift numeric default 0, p_round integer default 1)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare yf record; yt record; v_from_plan bigint; v_to_plan bigint; v_fy text; v_shift int; n_plan int := 0; n_st int := 0; n_ln int := 0;
        v_round numeric := greatest(coalesce(p_round, 1), 1); v_up numeric := coalesce(p_uplift, 0);
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot add fee structures'; end if;
  if v_up < -50 or v_up > 100 then raise exception 'The rise is a percent between -50 and 100'; end if;
  if p_from_year = p_to_year then raise exception 'Choose two different years'; end if;
  select * into yf from public.academic_year where id = p_from_year and school_id = p_school;
  select * into yt from public.academic_year where id = p_to_year and school_id = p_school;
  if yf.id is null or yt.id is null then raise exception 'Both years must be academic years of this campus'; end if;
  v_to_plan := fin._fee_year_plan(p_org, p_school, p_to_year);
  select fy into v_fy from fin.fee_year_plan where id = v_to_plan;
  select id into v_from_plan from fin.fee_year_plan where org_id = p_org and campus_school_id = p_school and academic_year_id = p_from_year;
  v_shift := yt.start_date - yf.start_date;
  if not exists (select 1 from fin.fee_year_plan_instalment where plan_id = v_to_plan) then
    if v_from_plan is not null and exists (select 1 from fin.fee_year_plan_instalment where plan_id = v_from_plan) then
      insert into fin.fee_year_plan_instalment (org_id, plan_id, no, label, due_date, percent)
      select p_org, v_to_plan, no, label, due_date + v_shift, percent from fin.fee_year_plan_instalment where plan_id = v_from_plan;
    else
      insert into fin.fee_year_plan_instalment (org_id, plan_id, no, label, due_date, percent)
      select p_org, v_to_plan, i.no, i.label, i.due_date + v_shift, i.percent
        from fin.fee_instalment i
       where i.structure_id = (select min(s.id) from fin.fee_structure s where s.org_id = p_org and s.campus_school_id = p_school and s.academic_year_id = p_from_year
                                  and exists (select 1 from fin.fee_instalment j where j.structure_id = s.id));
    end if;
    get diagnostics n_plan = row_count;
  end if;
  create temp table if not exists _yc (src bigint, dst bigint) on commit drop;
  delete from _yc where true;
  with src as (
    select s.* from fin.fee_structure s
     where s.org_id = p_org and s.campus_school_id = p_school and s.academic_year_id = p_from_year and s.active
       and not exists (select 1 from fin.fee_structure t where t.org_id = p_org and t.campus_school_id = p_school and t.academic_year_id = p_to_year
                         and t.campus_class_id = s.campus_class_id)),
  ins as (
    insert into fin.fee_structure (org_id, name, fy, class_key, campus_school_id, campus_class_id, academic_year_id, plan_id)
    select p_org, src.name, v_fy, src.class_key, p_school, src.campus_class_id, p_to_year, v_to_plan from src
    on conflict do nothing returning id, campus_class_id)
  insert into _yc select src.id, ins.id from ins join src on src.campus_class_id = ins.campus_class_id;
  get diagnostics n_st = row_count;
  insert into fin.fee_structure_line (org_id, structure_id, head_id, amount, split)
  select p_org, c.dst, l.head_id, greatest(round(l.amount * (100 + v_up) / 100 / v_round) * v_round, 1), l.split
    from _yc c join fin.fee_structure_line l on l.structure_id = c.src
    join fin.fee_head h on h.id = l.head_id and h.active;
  get diagnostics n_ln = row_count;
  perform fin._fee_plan_copy(v_to_plan);
  return jsonb_build_object('plan_instalments', n_plan, 'structures', n_st, 'lines', n_ln);
end $$;

-- The same for structures typed by class text and financial year (organisations without campuses): instalments move by whole years.
create or replace function fin.fee_year_copy_fy(p_org uuid, p_from text, p_to text, p_uplift numeric default 0, p_round integer default 1)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_years int; n_st int := 0; n_ln int := 0; n_in int := 0; v_round numeric := greatest(coalesce(p_round, 1), 1); v_up numeric := coalesce(p_uplift, 0);
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot add fee structures'; end if;
  if coalesce(p_from, '') !~ '^[0-9]{4}-[0-9]{2}$' or coalesce(p_to, '') !~ '^[0-9]{4}-[0-9]{2}$' or p_from = p_to then raise exception 'Choose two different years like 2026-27'; end if;
  if v_up < -50 or v_up > 100 then raise exception 'The rise is a percent between -50 and 100'; end if;
  v_years := substr(p_to, 1, 4)::int - substr(p_from, 1, 4)::int;
  create temp table if not exists _yc (src bigint, dst bigint) on commit drop;
  delete from _yc where true;
  with src as (
    select s.* from fin.fee_structure s
     where s.org_id = p_org and s.fy = p_from and s.active and s.campus_class_id is null
       and not exists (select 1 from fin.fee_structure t where t.org_id = p_org and t.fy = p_to and t.name = s.name)),
  ins as (
    insert into fin.fee_structure (org_id, name, fy, class_key) select p_org, src.name, p_to, src.class_key from src
    on conflict do nothing returning id, name)
  insert into _yc select src.id, ins.id from ins join src on src.name = ins.name;
  get diagnostics n_st = row_count;
  insert into fin.fee_structure_line (org_id, structure_id, head_id, amount, split)
  select p_org, c.dst, l.head_id, greatest(round(l.amount * (100 + v_up) / 100 / v_round) * v_round, 1), l.split
    from _yc c join fin.fee_structure_line l on l.structure_id = c.src join fin.fee_head h on h.id = l.head_id and h.active;
  get diagnostics n_ln = row_count;
  insert into fin.fee_instalment (org_id, structure_id, no, label, due_date, percent)
  select p_org, c.dst, i.no, i.label, (i.due_date + make_interval(years => v_years))::date, i.percent from _yc c join fin.fee_instalment i on i.structure_id = c.src;
  get diagnostics n_in = row_count;
  return jsonb_build_object('structures', n_st, 'lines', n_ln, 'instalments', n_in);
end $$;

-- A student who joins mid-year (as CampusTwin 0646): every instalment of the payer's structure that is already raised (or already due)
-- and not over before the joining day is billed; the joining instalment in full or pro-rata by the days left in it; one-time heads are
-- billed once (with the first instalment) even when that instalment was over; due dates are not before the joining day + grace. Later
-- instalments come with the normal runs, which skip what was over before the joining day.
create or replace function fin.fee_bill_joiner(p_org uuid, p_payer bigint, p_join date, p_mode text default 'full', p_grace integer default 15)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  p fin.payer; st fin.fee_structure; i record; v_first smallint; v_end date; v_batch bigint; v_batches bigint[] := '{}'; v_d bigint; v_f numeric;
  v_due date; v_made int := 0; v_out int := 0; v_total numeric := 0;
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot raise demands'; end if;
  if p_mode not in ('full', 'prorata') then raise exception 'Choose full or pro-rata'; end if;
  if p_join is null or p_join > fin.today() + 60 then raise exception 'Choose the joining day'; end if;
  p := fin._fee_lock_payer(p_org, p_payer);
  if p.status <> 'active' then raise exception 'Only an active payer can be billed'; end if;
  if p.campus_student_id is not null then
    select s.* into st from fin.fee_structure s
     where s.org_id = p_org and s.active and s.campus_school_id = p.campus_school_id and s.academic_year_id = p.academic_year_id and s.campus_class_id = p.campus_class_id;
  else
    select s.* into st from fin.fee_structure s where s.org_id = p_org and s.active and s.class_key = p.class_key and s.fy = fin.fy(p_join) order by s.id limit 1;
  end if;
  if st.id is null then raise exception 'There is no fee structure for this payer''s class and year'; end if;
  if (select coalesce(sum(percent), 0) from fin.fee_instalment where structure_id = st.id) <> 100 then
    raise exception 'The instalment percentages of that structure must add up to 100';
  end if;
  select min(no) into v_first from fin.fee_instalment where structure_id = st.id;
  update fin.payer set joined_on = p_join where id = p.id;
  perform set_config('fin.quiet', 'on', true);
  for i in select j.no, j.due_date, lead(j.due_date) over (order by j.no) nxt from fin.fee_instalment j where j.structure_id = st.id order by j.no loop
    v_end := coalesce(i.nxt, (fin.fy_start(st.fy) + interval '1 year')::date);
    continue when exists (select 1 from fin.fee_demand d where d.payer_id = p.id and d.structure_id = st.id and d.instalment_no = i.no
                            and d.kind = 'fee' and d.status <> 'cancelled');
    if v_end <= p_join then
      -- over before joining: only the one-time heads, with the first instalment
      if i.no <> v_first or not exists (select 1 from fin.fee_structure_line where structure_id = st.id and not split) then
        v_out := v_out + 1;
        continue;
      end if;
    elsif not (i.due_date <= fin.today()
               or exists (select 1 from fin.fee_demand d where d.structure_id = st.id and d.instalment_no = i.no and d.kind = 'fee' and d.status <> 'cancelled')) then
      continue;   -- not raised yet: the normal run bills it
    end if;
    begin
      v_batch := fin.generate_demands(p_org, st.id, i.no::smallint, fin.today(), array[p.id], false);
    exception when others then
      if sqlerrm like 'Nothing to bill%' then continue; else raise; end if;
    end;
    select id into v_d from fin.fee_demand where batch_id = v_batch and payer_id = p.id;
    if v_d is null then delete from fin.fee_batch where id = v_batch; continue; end if;
    if v_end <= p_join then
      delete from fin.fee_demand_line l using fin.fee_structure_line sl
       where l.demand_id = v_d and sl.structure_id = st.id and sl.head_id = l.head_id and sl.split;
    elsif p_mode = 'prorata' and i.due_date < p_join then
      v_f := least(1, greatest(0, (v_end - p_join)::numeric / nullif(v_end - i.due_date, 0)));
      delete from fin.fee_demand_line l using fin.fee_structure_line sl
       where l.demand_id = v_d and sl.structure_id = st.id and sl.head_id = l.head_id and sl.split and round(l.gross * v_f, 2) <= 0;
      update fin.fee_demand_line l set gross = round(l.gross * v_f, 2), concession = least(round(l.gross * v_f, 2), round(l.concession * v_f, 2))
        from fin.fee_structure_line sl where l.demand_id = v_d and sl.structure_id = st.id and sl.head_id = l.head_id and sl.split;
    end if;
    if not exists (select 1 from fin.fee_demand_line where demand_id = v_d) then
      delete from fin.fee_demand where id = v_d;
      delete from fin.fee_batch where id = v_batch;
      continue;
    end if;
    v_due := greatest(i.due_date, p_join + greatest(coalesce(p_grace, 15), 0));
    update fin.fee_demand_line set due_date = v_due where demand_id = v_d;
    update fin.fee_demand d set gross = x.g, concession = x.c, due_date = v_due,
           label = left(d.label || case when v_end <= p_join then ' (one-time fees, joined ' else ' (joined ' end || to_char(p_join, 'DD Mon YYYY') || ')', 200)
      from (select sum(gross) g, sum(concession) c from fin.fee_demand_line where demand_id = v_d) x where d.id = v_d;
    perform fin._demand_refresh(array[v_d]);
    v_batches := v_batches || v_batch;
    v_made := v_made + 1;
  end loop;
  foreach v_batch in array v_batches loop
    perform fin._fee_post_batch(v_batch);
  end loop;
  select coalesce(sum(net), 0) into v_total from fin.fee_demand where batch_id = any (v_batches);
  perform set_config('fin.quiet', '', true);
  perform fin._log(p_org, 'batch', 'added', 'fee_joiner', p.id::text, left('Joiner billed: ' || p.name || ' (' || p.admission_no || ')', 160), null, null, null,
                   jsonb_build_object('structure', st.id, 'joined', p_join, 'mode', p_mode, 'billed', v_made, 'left_out', v_out, 'total', v_total));
  return jsonb_build_object('billed', v_made, 'left_out', v_out, 'total', v_total, 'structure', st.id);
end $$;

-- ================================================================ 7. G7: education loan payments
-- The bank or fee-finance company pays the institution: mode 'loan', the loan number is the reference (fin.collect_fee, books on: the
-- default bank account, as other non-cash modes).
select pg_temp._patch('fin.collect_fee(uuid, bigint, numeric, text, date, text, bigint, text, text, date, text, bigint[], text)',
  E'if p_mode not in (''cash'', ''cheque'', ''dd'', ''upi'', ''neft'', ''card'', ''gateway'') then',
  E'if p_mode not in (''cash'', ''cheque'', ''dd'', ''upi'', ''neft'', ''card'', ''gateway'', ''loan'') then');
select pg_temp._patch('fin.collect_fee(uuid, bigint, numeric, text, date, text, bigint, text, text, date, text, bigint[], text)',
  E'  if p_mode in (''upi'', ''neft'', ''card'', ''gateway'') and btrim(coalesce(p_reference, '''')) = '''' then raise exception ''Enter the transaction reference''; end if;\n',
  E'  if p_mode in (''upi'', ''neft'', ''card'', ''gateway'') and btrim(coalesce(p_reference, '''')) = '''' then raise exception ''Enter the transaction reference''; end if;\n'
  || E'  if p_mode = ''loan'' and btrim(coalesce(p_reference, '''')) = '''' then raise exception ''Enter the loan number''; end if;   -- 0862\n');

create or replace function fin.collect_fee_loan(p_org uuid, p_payer bigint, p_amount numeric, p_lender text, p_loan_no text, p_date date default null,
    p_account bigint default null, p_counter text default null, p_lines bigint[] default null, p_narration text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  if char_length(btrim(coalesce(p_lender, ''))) < 2 then raise exception 'Enter the lender (the bank or fee-finance company)'; end if;
  if btrim(coalesce(p_loan_no, '')) = '' then raise exception 'Enter the loan number'; end if;
  v := fin.collect_fee(p_org, p_payer, p_amount, 'loan', p_date, left(btrim(p_loan_no), 60), p_account, null, null, null, p_counter, p_lines,
                       coalesce(nullif(btrim(p_narration), ''), 'Education loan from ' || left(btrim(p_lender), 120)));
  update fin.fee_receipt set lender = left(btrim(p_lender), 120), loan_no = left(btrim(p_loan_no), 60) where id = v;
  return v;
end $$;

-- ================================================================ 8. G8: tuition certificate (80C)
-- What a payer paid in a financial year, and the tuition part of it: receipts dated in the year (not cancelled or bounced), and the
-- amounts of those receipts allocated to lines of tuition heads (an advance counts once it is used against tuition).
create or replace function fin.fee_tuition_paid(p_org uuid, p_payer bigint, p_fy text)
returns table (paid numeric, tuition numeric, receipts bigint)
language sql stable security definer set search_path = '' as $$
  with rc as (select r.id, r.amount from fin.fee_receipt r
               where r.org_id = p_org and r.payer_id = p_payer and r.status = 'posted'
                 and r.receipt_date >= fin.fy_start(p_fy) and r.receipt_date < (fin.fy_start(p_fy) + interval '1 year')::date)
  select coalesce((select sum(amount) from rc), 0),
         coalesce((select sum(a.amount) from fin.fee_receipt_alloc a join rc on rc.id = a.receipt_id
                     join fin.fee_demand_line l on l.id = a.line_id join fin.fee_head h on h.id = l.head_id
                    where not a.reversed and h.is_tuition), 0),
         (select count(*) from rc)
   where (fin._fee_read(p_org) or auth.uid() is null) and coalesce(p_fy, '') ~ '^[0-9]{4}-[0-9]{2}$'
$$;

create or replace function fin.fee_tuition_certificate(p_org uuid, p_payer bigint, p_fy text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not (fin._fee_read(p_org) or auth.uid() is null) or coalesce(p_fy, '') !~ '^[0-9]{4}-[0-9]{2}$' then null else (
    select jsonb_build_object(
      'fy', p_fy, 'from', fin.fy_start(p_fy), 'to', (fin.fy_start(p_fy) + interval '1 year - 1 day')::date, 'issued_on', fin.today(),
      'institution', coalesce((select s.legal_name from fin.settings s where s.org_id = p_org), (select sc.name from public.school sc where sc.id = p.campus_school_id),
                              (select o.name from core.organisation o where o.id = p_org)),
      'campus', (select sc.name from public.school sc where sc.id = p.campus_school_id),
      'payer', jsonb_build_object('id', p.id, 'name', p.name, 'admission_no', p.admission_no, 'class', p.class_key, 'section', p.section, 'guardian', p.guardian_name),
      'paid', t.paid, 'tuition', t.tuition, 'receipts', t.receipts,
      'heads', coalesce((select jsonb_agg(jsonb_build_object('head', x.name, 'amount', x.amt) order by x.name) from (
                  select h.name, sum(a.amount) amt from fin.fee_receipt r join fin.fee_receipt_alloc a on a.receipt_id = r.id and not a.reversed
                    join fin.fee_demand_line l on l.id = a.line_id join fin.fee_head h on h.id = l.head_id and h.is_tuition
                   where r.org_id = p_org and r.payer_id = p.id and r.status = 'posted'
                     and r.receipt_date >= fin.fy_start(p_fy) and r.receipt_date < (fin.fy_start(p_fy) + interval '1 year')::date
                   group by h.name) x), '[]'::jsonb))
      from fin.payer p cross join lateral fin.fee_tuition_paid(p_org, p.id, p_fy) t
     where p.id = p_payer and p.org_id = p_org) end
$$;

-- ================================================================ 9. G13: reports by campus class / section and academic year
-- Dues of one academic year, per class (or section) of the campus, by enrolment in that year. A demand belongs to the year of its
-- structure (a fine to its parent's); one-off charges to the year their due date falls in.
create or replace function fin.fee_campus_classes(p_org uuid, p_school bigint, p_year bigint, p_by text default 'class', p_as_of date default null)
returns table (class_id bigint, class_name text, section_id bigint, section_name text, payers bigint, demanded numeric, concession numeric,
               waived numeric, collected numeric, outstanding numeric, overdue numeric, defaulters bigint)
language sql stable security definer set search_path = '' as $$
  with y as (select a.start_date sd, a.end_date ed from public.academic_year a where a.id = p_year and a.school_id = p_school),
  x as (select coalesce(p_as_of, fin.today()) d),
  pe as (select e.payer_id, e.campus_class_id, e.class_name, e.campus_section_id, e.section_name
           from fin.payer_enrolment e join fin.payer p on p.id = e.payer_id and p.org_id = p_org
          where e.org_id = p_org and e.academic_year_id = p_year and p.campus_school_id = p_school),
  dl as (select l.payer_id, l.gross, l.concession, l.waived, l.paid, l.balance, l.due_date
           from y, fin.fee_demand_line l
           join fin.fee_demand d on d.id = l.demand_id and d.status <> 'cancelled'
           left join fin.fee_structure s on s.id = d.structure_id
           left join fin.fee_demand pd on pd.id = d.parent_id
           left join fin.fee_structure ps on ps.id = pd.structure_id
          where l.org_id = p_org and l.payer_id in (select payer_id from pe)
            and coalesce(s.academic_year_id, ps.academic_year_id, case when d.due_date between y.sd and y.ed then p_year end) = p_year),
  pp as (select pe.payer_id, pe.campus_class_id, pe.class_name, pe.campus_section_id, pe.section_name,
                coalesce(sum(dl.gross), 0) g, coalesce(sum(dl.concession), 0) c, coalesce(sum(dl.waived), 0) w, coalesce(sum(dl.paid), 0) pd,
                coalesce(sum(dl.balance), 0) b, coalesce(sum(dl.balance) filter (where dl.due_date < x.d), 0) od
           from x cross join pe left join dl on dl.payer_id = pe.payer_id
          group by pe.payer_id, pe.campus_class_id, pe.class_name, pe.campus_section_id, pe.section_name)
  select pp.campus_class_id, min(pp.class_name), case when p_by = 'section' then pp.campus_section_id end,
         case when p_by = 'section' then min(pp.section_name) end,
         count(*), sum(pp.g), sum(pp.c), sum(pp.w), sum(pp.pd), sum(pp.b), sum(pp.od), count(*) filter (where pp.od > 0)
    from pp left join public.class cl on cl.id = pp.campus_class_id
   where fin._fee_all(p_org)
   group by pp.campus_class_id, case when p_by = 'section' then pp.campus_section_id end
   order by min(cl.level), 2, 4
$$;

-- Money received in a period by campus, class and section (the payer's class now).
create or replace function fin.fee_campus_collection(p_org uuid, p_from date, p_to date, p_school bigint default null, p_by text default 'class')
returns table (campus text, class_name text, section_name text, receipts bigint, amount numeric)
language sql stable security definer set search_path = '' as $$
  select coalesce(sc.name, '(not from a campus)'),
         case when p_by in ('class', 'section') then coalesce(p.class_key, '(none)') end,
         case when p_by = 'section' then p.section end,
         count(*), sum(r.amount)
    from fin.fee_receipt r join fin.payer p on p.id = r.payer_id left join public.school sc on sc.id = p.campus_school_id
   where fin._fee_all(p_org) and r.org_id = p_org and r.status = 'posted' and r.receipt_date between p_from and p_to
     and (p_school is null or p.campus_school_id = p_school)
   group by 1, 2, 3 order by 1, 2, 3
$$;

-- For CampusTwin's principal / management card (D6; CampusTwin calls it in P3): how many students of a campus have money overdue,
-- per class and section. Read-only counts and the overdue total; the head or management of that campus, or the service.
create or replace function fin.fee_defaulter_counts(p_school bigint, p_as_of date default null)
returns table (class_name text, section_name text, students bigint, defaulters bigint, overdue numeric)
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid; v_day date := coalesce(p_as_of, fin.today());
begin
  if auth.uid() is not null and not (public.current_school_id() is not distinct from p_school
                                     and (coalesce(app.is_head(), false) or coalesce(app.is_management(), false))) then
    raise exception 'Only the head or management of this campus can see these counts';
  end if;
  v_org := core.link_fin_org(core.account_of_school(p_school), 'school:' || p_school);
  if v_org is null then return; end if;
  return query
  with od as (select l.payer_id, sum(l.balance) v from fin.fee_demand_line l join fin.fee_demand d on d.id = l.demand_id and d.status = 'open'
               where l.org_id = v_org and l.balance > 0 and l.due_date < v_day group by l.payer_id)
  select coalesce(p.class_key, '(none)')::text, p.section::text, count(*)::bigint, count(od.payer_id)::bigint, coalesce(sum(od.v), 0)::numeric
    from fin.payer p left join od on od.payer_id = p.id
   where p.org_id = v_org and p.campus_school_id = p_school and p.status = 'active'
   group by 1, 2 order by 1, 2;
end $$;

-- ================================================================ grants
revoke all on function fin._fee_structure_campus_check(), fin._fee_instalment_plan_guard(), fin._concession_rule_heads(),
  public.link_fin_payer_rows(bigint, bigint[]), public.link_fin_enrolment_rows(bigint, bigint[]), fin._fee_auto_concessions(uuid, bigint[]),
  fin._payer_sync(uuid, bigint, bigint[]), fin.link_payer_sync(core.link_event), public.link_fin_payers_emit(), core._fin_basic_payers_link(uuid),
  fin._fee_per_year_concessions(bigint, bigint, smallint), fin._fee_year_plan(uuid, bigint, bigint), fin._fee_plan_copy(bigint)
  from public, anon, authenticated, service_role;
revoke all on function fin.fee_year_label(text, date), fin.fee_campus_catalog(uuid), fin.payer_sync_campus(uuid, bigint, bigint, integer),
  fin.payer_sync_overview(uuid), fin.payer_set_family(uuid, bigint, integer, boolean), fin.fee_apply_auto_concessions(uuid),
  fin.fee_year_plan_set(uuid, bigint, bigint, jsonb), fin.fee_structures_add(uuid, bigint, bigint, bigint[]),
  fin.fee_year_copy(uuid, bigint, bigint, bigint, numeric, integer), fin.fee_year_copy_fy(uuid, text, text, numeric, integer),
  fin.fee_bill_joiner(uuid, bigint, date, text, integer), fin.collect_fee_loan(uuid, bigint, numeric, text, text, date, bigint, text, bigint[], text),
  fin.fee_tuition_paid(uuid, bigint, text), fin.fee_tuition_certificate(uuid, bigint, text), fin.fee_campus_classes(uuid, bigint, bigint, text, date),
  fin.fee_campus_collection(uuid, date, date, bigint, text), fin.fee_defaulter_counts(bigint, date)
  from public, anon;
grant execute on function fin.fee_year_label(text, date), fin.fee_campus_catalog(uuid), fin.payer_sync_campus(uuid, bigint, bigint, integer),
  fin.payer_sync_overview(uuid), fin.payer_set_family(uuid, bigint, integer, boolean), fin.fee_apply_auto_concessions(uuid),
  fin.fee_year_plan_set(uuid, bigint, bigint, jsonb), fin.fee_structures_add(uuid, bigint, bigint, bigint[]),
  fin.fee_year_copy(uuid, bigint, bigint, bigint, numeric, integer), fin.fee_year_copy_fy(uuid, text, text, numeric, integer),
  fin.fee_bill_joiner(uuid, bigint, date, text, integer), fin.collect_fee_loan(uuid, bigint, numeric, text, text, date, bigint, text, bigint[], text),
  fin.fee_tuition_paid(uuid, bigint, text), fin.fee_tuition_certificate(uuid, bigint, text), fin.fee_campus_classes(uuid, bigint, bigint, text, date),
  fin.fee_campus_collection(uuid, date, date, bigint, text), fin.fee_defaulter_counts(bigint, date)
  to authenticated, service_role;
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

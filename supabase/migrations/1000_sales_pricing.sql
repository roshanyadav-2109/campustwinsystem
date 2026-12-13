-- =============================================================================
-- 1000 Sales: CampusTwin rate card, leads, fee lookups, quotes (company console only).  Spec: eternity-plans/pricing-calculator.md
--
-- Everything lives in the new schema "sales", which is NOT exposed through the API and has row security on with no policy: nobody
-- but the console server (service role) reaches it, and the console server only reaches it through the core.sales_* functions
-- below, which check on every call that the console person is a platform owner, or an active support officer (CSM).
--   rate card   sales.rate_card         versions (version, effective_from, config json, who, note); owners create versions, never edit one
--   leads       sales.lead, lead_event  a CSM sees and changes only leads assigned to them; owners see all and assign
--   fee lookup  sales.fee_lookup        the AI suggestion (value, sources, model, when), later confirmed / edited by a CSM; also the usage log
--   quotes      sales.quote, approval   Q-YYYY-NNNN, revisions, the rate card version it was priced with, discount approval by an owner
--   audit       sales.audit             every rate card, lead, fee, price, discount and status change
-- The price itself is computed in ONE place: sales.calc(rate card config, inputs). Saving a quote recomputes it there, so the
-- browser can never hand over its own total.
-- Starting rate card: only the spec's numbers (college 0.4% of the average yearly fee, min 300, max 1,500; school 30 per student per
-- month) are the owner's. Every other number is a PLACEHOLDER, marked in the rate card's note: edit it by making a new version.
-- Self-test: scripts/test-1000.sql. Idempotent.
-- =============================================================================
begin;

create schema if not exists sales;
revoke all on schema sales from public, anon, authenticated;
grant usage on schema sales to service_role;

create table if not exists sales.rate_card (
  id             bigint generated always as identity primary key,
  version        integer not null unique,
  effective_from date not null,
  config         jsonb not null,
  note           text check (note is null or char_length(note) <= 1000),
  created_by     text not null,
  created_at     timestamptz not null default now()
);

create table if not exists sales.lead (
  id                 bigint generated always as identity primary key,
  institution        text not null check (char_length(btrim(institution)) between 2 and 160),
  inst_type          text not null default 'college' check (inst_type in ('school', 'college', 'university')),
  city               text check (city is null or char_length(city) <= 80),
  state              text check (state is null or char_length(state) <= 80),
  campuses           integer not null default 1 check (campuses between 1 and 200),
  students           integer check (students is null or students between 0 and 1000000),
  contact_name       text check (contact_name is null or char_length(contact_name) <= 120),
  contact_email      text check (contact_email is null or (char_length(contact_email) <= 200 and contact_email like '%@%')),
  contact_phone      text check (contact_phone is null or char_length(contact_phone) <= 40),
  products           text[] not null default '{}',
  current_erp        text check (current_erp is null or char_length(current_erp) <= 120),
  current_erp_spend  numeric(14, 2) check (current_erp_spend is null or current_erp_spend >= 0),   -- per year, all campuses
  owner_officer_id   bigint references public.support_officer(id) on delete set null,               -- the CSM; null = not assigned (owners only)
  status             text not null default 'new' check (status in ('new', 'contacted', 'demo_done', 'quote_sent', 'won', 'lost')),
  lost_reason        text check (lost_reason is null or char_length(lost_reason) <= 500),
  next_follow_up     date,
  source             text not null default 'manual' check (source in ('manual', 'demo_form')),
  consent_at         timestamptz,                                                                   -- DPDP consent tick on the public form
  consent_text       text,
  email_domain       text,
  name_key           text,
  avg_fee            numeric(14, 2) check (avg_fee is null or avg_fee >= 0),                       -- CONFIRMED average yearly fee per student
  avg_fee_by         text,
  avg_fee_at         timestamptz,
  created_by         text not null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists lead_owner on sales.lead (owner_officer_id, status);
create index if not exists lead_domain on sales.lead (email_domain) where email_domain is not null;
create index if not exists lead_name on sales.lead (name_key);

create table if not exists sales.lead_event (
  id       bigint generated always as identity primary key,
  lead_id  bigint not null references sales.lead(id) on delete cascade,
  kind     text not null check (kind in ('note', 'status', 'assign', 'fee', 'quote', 'system')),
  body     text not null check (char_length(body) <= 4000),
  by_email text,
  at       timestamptz not null default now()
);
create index if not exists lead_event_lead on sales.lead_event (lead_id, at desc);

create table if not exists sales.fee_lookup (
  id           bigint generated always as identity primary key,
  lead_id      bigint not null references sales.lead(id) on delete cascade,
  value        numeric(14, 2) check (value is null or value >= 0),       -- the suggested average yearly fee per student
  detail       jsonb,                                                      -- bands / programme fee and years, the working
  sources      jsonb not null default '[]'::jsonb,                         -- [{title, url}]
  confidence   text check (confidence in ('low', 'medium', 'high')),
  model        text,
  status       text not null default 'suggested' check (status in ('suggested', 'confirmed', 'edited', 'manual', 'rejected', 'failed')),
  error        text,
  tokens_in    integer,
  tokens_out   integer,
  requested_by text,                                                        -- null = automatic lookup on a new demo request
  found_at     timestamptz not null default now(),
  confirmed_value numeric(14, 2),
  confirmed_by text,
  confirmed_at timestamptz
);
create index if not exists fee_lookup_lead on sales.fee_lookup (lead_id, found_at desc);
create index if not exists fee_lookup_time on sales.fee_lookup (found_at desc);

create table if not exists sales.quote_counter (year integer primary key, n integer not null);

create table if not exists sales.quote (
  id               bigint generated always as identity primary key,
  number           text not null check (number ~ '^Q-[0-9]{4}-[0-9]{4,}$'),
  revision         integer not null default 1 check (revision >= 1),
  lead_id          bigint not null references sales.lead(id) on delete cascade,
  rate_card_id     bigint not null references sales.rate_card(id),
  inputs           jsonb not null,
  result           jsonb not null,
  discount_pct     numeric(5, 2) not null default 0 check (discount_pct between 0 and 100),
  discount_reason  text,
  approval         text not null default 'none' check (approval in ('none', 'pending', 'approved', 'rejected')),
  total_ex_gst     numeric(16, 2) not null,
  total            numeric(16, 2) not null,
  valid_until      date not null,
  status           text not null default 'draft' check (status in ('draft', 'awaiting_approval', 'sent', 'accepted', 'expired', 'lost')),
  lost_reason      text,
  created_by       text not null,
  created_at       timestamptz not null default now(),
  sent_at          timestamptz,
  unique (number, revision)
);
create index if not exists quote_lead on sales.quote (lead_id, created_at desc);

create table if not exists sales.approval (
  id               bigint generated always as identity primary key,
  quote_id         bigint not null references sales.quote(id) on delete cascade,
  requested_by     text not null,
  discount_pct     numeric(5, 2) not null,
  limit_pct        numeric(5, 2) not null,
  reason           text not null,
  status           text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decided_by       text,
  decided_at       timestamptz,
  decision_note    text,
  created_at       timestamptz not null default now()
);
create index if not exists approval_status on sales.approval (status, created_at);

create table if not exists sales.audit (
  id      bigint generated always as identity primary key,
  at      timestamptz not null default now(),
  by_email text not null,
  area    text not null check (area in ('rate_card', 'lead', 'fee', 'quote', 'discount', 'approval')),
  action  text not null,
  ref     text,
  detail  jsonb
);
create index if not exists audit_at on sales.audit (at desc);

create table if not exists sales.intake_attempt (id bigint generated always as identity primary key, ip_hash text not null, at timestamptz not null default now());
create index if not exists intake_attempt_ip on sales.intake_attempt (ip_hash, at desc);

do $$ declare t text; begin
  foreach t in array array['rate_card', 'lead', 'lead_event', 'fee_lookup', 'quote_counter', 'quote', 'approval', 'audit', 'intake_attempt'] loop
    execute format('alter table sales.%I enable row level security', t);
    execute format('revoke all on sales.%I from public, anon, authenticated', t);
    execute format('grant all on sales.%I to service_role', t);
    -- service_role and the definer functions (owner) skip row security; no policy exists for anyone else, so nobody else can read or write
  end loop;
end $$;
grant usage, select on all sequences in schema sales to service_role;

-- the rows a rate card version may not change once made: a new version is a new row
create or replace function sales._card_frozen() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'A rate card version cannot be changed or deleted: make a new version.'; end $$;
drop trigger if exists rate_card_frozen on sales.rate_card;
create trigger rate_card_frozen before update or delete on sales.rate_card for each row execute function sales._card_frozen();

-- ------------------------------------------------------------ who
create or replace function sales._officer(p_email text) returns bigint language sql stable security definer set search_path = '' as $$
  select o.id from public.support_officer o where o.email = lower(btrim(coalesce(p_email, ''))) and o.active
$$;
create or replace function sales._is_owner(p_email text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_owner p where lower(p.email) = lower(btrim(coalesce(p_email, ''))))
$$;
create or replace function sales._staff(p_email text) returns boolean language sql stable security definer set search_path = '' as $$
  select sales._is_owner(p_email) or sales._officer(p_email) is not null
$$;
create or replace function sales._lead_ok(p_email text, p_lead bigint) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from sales.lead l where l.id = p_lead
                  and (sales._is_owner(p_email) or (l.owner_officer_id is not null and l.owner_officer_id = sales._officer(p_email))))
$$;
create or replace function sales._audit(p_by text, p_area text, p_action text, p_ref text, p_detail jsonb default null) returns void
language sql security definer set search_path = '' as $$
  insert into sales.audit (by_email, area, action, ref, detail) values (coalesce(lower(p_by), 'system'), p_area, p_action, p_ref, p_detail)
$$;
create or replace function sales._event(p_lead bigint, p_kind text, p_body text, p_by text) returns void
language sql security definer set search_path = '' as $$
  insert into sales.lead_event (lead_id, kind, body, by_email) values (p_lead, p_kind, left(p_body, 4000), lower(p_by))
$$;

-- ------------------------------------------------------------ the price (pure)
-- inputs: {type, avg_fee, years 1-3, campuses:[{name, students, growth_pct}], payment_plan: yearly|quarterly|monthly|batch,
--          discount_pct, lock_price, course_years, current_erp_spend, include_setup}
create or replace function sales.calc(p_card jsonb, p_in jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  v_type text := coalesce(p_in->>'type', 'college');
  v_fee numeric := coalesce((p_in->>'avg_fee')::numeric, 0);
  v_years int := least(3, greatest(1, coalesce((p_in->>'years')::int, 1)));
  v_plan text := coalesce(nullif(p_in->>'payment_plan', ''), 'yearly');
  v_disc numeric := least(100, greatest(0, coalesce((p_in->>'discount_pct')::numeric, 0)));
  v_lock boolean := coalesce((p_in->>'lock_price')::boolean, false);
  v_course int := least(8, greatest(1, coalesce((p_in->>'course_years')::int, 4)));
  v_erp numeric := nullif(p_in->>'current_erp_spend', '')::numeric;
  v_setup boolean := coalesce((p_in->>'include_setup')::boolean, true);
  v_base numeric; v_tier text; v_tier_mult numeric := 1; t jsonb;
  v_inc numeric := coalesce((p_card->>'yearly_increase_pct')::numeric, 0);
  v_sur numeric; v_commit numeric; v_gst numeric := coalesce((p_card->>'gst_pct')::numeric, 18);
  v_cost numeric := coalesce((p_card->>'cost_per_student_year')::numeric, 0);
  y int; c jsonb; stu numeric; tot_stu numeric; v_vol numeric; pps numeric; amt numeric; yr_amt numeric;
  years jsonb := '[]'::jsonb; lines jsonb; v_sub numeric := 0; v_setup_fee numeric := 0; v_students_y1 numeric := 0;
  v_cost_total numeric := 0; v_warn jsonb := '[]'::jsonb; b jsonb; first_pps numeric := null;
  v_ncamp int := coalesce(jsonb_array_length(p_in->'campuses'), 0);
begin
  if v_type not in ('school', 'college', 'university') then raise exception 'Unknown institution type.'; end if;
  if v_ncamp = 0 then raise exception 'Add at least one campus with students.'; end if;
  if v_plan not in ('yearly', 'quarterly', 'monthly', 'batch') then raise exception 'Unknown payment plan.'; end if;
  if v_fee <= 0 then raise exception 'The average yearly fee is needed.'; end if;

  if v_type = 'school' then
    v_base := (p_card#>>'{school,base_month}')::numeric * 12;
    -- tiers sorted by their upper fee limit; the last has no limit
    for t in select e from jsonb_array_elements(p_card#>'{school,tiers}') e order by coalesce((e->>'max_fee')::numeric, 1e18) loop
      if t->>'max_fee' is null or v_fee <= (t->>'max_fee')::numeric then v_tier := t->>'name'; v_tier_mult := (t->>'mult')::numeric; exit; end if;
    end loop;
    v_base := round(v_base * v_tier_mult, 2);
  else
    v_base := round(least((p_card#>>'{college,max}')::numeric, greatest((p_card#>>'{college,min}')::numeric, v_fee * (p_card#>>'{college,pct}')::numeric / 100)), 2);
  end if;
  v_sur := coalesce((p_card#>>array['payment', v_plan])::numeric, 0);
  v_commit := coalesce((p_card#>>array['commitment', v_years::text])::numeric, 0);

  for y in 1..v_years loop
    lines := '[]'::jsonb; tot_stu := 0;
    for c in select e from jsonb_array_elements(p_in->'campuses') e loop
      stu := round(coalesce((c->>'students')::numeric, 0) * power(1 + coalesce((c->>'growth_pct')::numeric, 0) / 100, y - 1));
      tot_stu := tot_stu + stu;
    end loop;
    if tot_stu <= 0 then raise exception 'Enter the number of students.'; end if;
    v_vol := 0;
    select (e->>'pct')::numeric into v_vol from jsonb_array_elements(p_card->'volume_bands') e
     where (e->>'from')::numeric <= tot_stu order by (e->>'from')::numeric desc limit 1;
    v_vol := coalesce(v_vol, 0);
    pps := v_base * (1 - v_vol / 100) * (1 - v_commit / 100);
    if not v_lock and v_inc <> 0 then pps := pps * power(1 + v_inc / 100, y - 1); end if;
    pps := round(pps * (1 + v_sur / 100) * (1 - v_disc / 100), 2);
    first_pps := coalesce(first_pps, pps);
    yr_amt := 0;
    for c in select e from jsonb_array_elements(p_in->'campuses') e loop
      stu := round(coalesce((c->>'students')::numeric, 0) * power(1 + coalesce((c->>'growth_pct')::numeric, 0) / 100, y - 1));
      amt := round(stu * pps, 2);
      yr_amt := yr_amt + amt;
      lines := lines || jsonb_build_object('campus', coalesce(nullif(btrim(c->>'name'), ''), 'Campus'), 'students', stu, 'amount', amt);
    end loop;
    if y = 1 then v_students_y1 := tot_stu; end if;
    v_sub := v_sub + yr_amt; v_cost_total := v_cost_total + tot_stu * v_cost;
    years := years || jsonb_build_object('year', y, 'students', tot_stu, 'price_per_student', pps, 'volume_pct', v_vol, 'commit_pct', v_commit,
      'surcharge_pct', v_sur, 'discount_pct', v_disc, 'amount', yr_amt, 'lines', lines);
  end loop;

  if v_setup then
    select coalesce((e->>'fee')::numeric, 0) into v_setup_fee
      from jsonb_array_elements(p_card->'setup'->v_type) e
     where e->>'up_to' is null or v_students_y1 <= (e->>'up_to')::numeric
     order by coalesce((e->>'up_to')::numeric, 1e18) limit 1;
    v_setup_fee := coalesce(v_setup_fee, 0);
  end if;

  if v_disc > (p_card#>>'{discount_limit,owner}')::numeric then v_warn := v_warn || to_jsonb('Discount is above even the owner limit.'::text); end if;
  return jsonb_build_object(
    'type', v_type, 'tier', v_tier, 'avg_fee', v_fee, 'base_price', v_base, 'years', v_years, 'payment_plan', v_plan, 'discount_pct', v_disc,
    'yearly', years, 'subtotal', round(v_sub, 2), 'setup_fee', round(v_setup_fee, 2),
    'taxable', round(v_sub + v_setup_fee, 2), 'gst_pct', v_gst, 'gst', round((v_sub + v_setup_fee) * v_gst / 100, 2),
    'total', round((v_sub + v_setup_fee) * (1 + v_gst / 100), 2),
    'per_student_year_one', first_pps,
    'per_student_whole_course', case when v_plan = 'batch' then round(first_pps * v_course, 2) end,
    'course_years', case when v_plan = 'batch' then v_course end,
    'erp', case when v_erp is null then null else jsonb_build_object('yearly', v_erp, 'contract_total', round(v_erp * v_years, 2),
        'saving', round(v_erp * v_years - v_sub, 2), 'saving_pct', case when v_erp > 0 then round((v_erp * v_years - v_sub) / (v_erp * v_years) * 100, 1) end) end,
    'margin', jsonb_build_object('cost_per_student_year', v_cost, 'cost', round(v_cost_total, 2), 'revenue', round(v_sub, 2),
        'margin', round(v_sub - v_cost_total, 2), 'margin_pct', case when v_sub > 0 then round((v_sub - v_cost_total) / v_sub * 100, 1) end),
    'limit_csm', (p_card#>>'{discount_limit,csm}')::numeric, 'limit_owner', (p_card#>>'{discount_limit,owner}')::numeric,
    'warnings', v_warn);
end $$;

-- the card checked before it is stored: every number the calculation reads must be there and sensible
create or replace function sales._card_check(c jsonb) returns text language plpgsql immutable set search_path = '' as $$
declare k text; e jsonb; n int := 0;
begin
  if c is null or jsonb_typeof(c) <> 'object' then return 'The rate card is empty.'; end if;
  if coalesce((c#>>'{college,pct}')::numeric, -1) < 0 or coalesce((c#>>'{college,pct}')::numeric, 101) > 100 then return 'College percentage must be between 0 and 100.'; end if;
  if coalesce((c#>>'{college,min}')::numeric, -1) < 0 or coalesce((c#>>'{college,max}')::numeric, -1) < coalesce((c#>>'{college,min}')::numeric, 0) then return 'College minimum and maximum: maximum cannot be below the minimum.'; end if;
  if coalesce((c#>>'{school,base_month}')::numeric, -1) < 0 then return 'School monthly rate is needed.'; end if;
  if coalesce(jsonb_typeof(c#>'{school,tiers}'), '') <> 'array' or jsonb_array_length(c#>'{school,tiers}') = 0 then return 'School tiers are needed.'; end if;
  for e in select x from jsonb_array_elements(c#>'{school,tiers}') x loop
    if coalesce((e->>'mult')::numeric, -1) <= 0 or coalesce(btrim(e->>'name'), '') = '' then return 'Every school tier needs a name and a multiplier above 0.'; end if;
    if e->>'max_fee' is null then n := n + 1; end if;
  end loop;
  if n <> 1 then return 'Exactly one school tier (the highest) has no upper fee limit.'; end if;
  if coalesce(jsonb_typeof(c->'volume_bands'), '') <> 'array' or jsonb_array_length(c->'volume_bands') = 0 then return 'Volume bands are needed (start with 0 students at 0%).'; end if;
  for e in select x from jsonb_array_elements(c->'volume_bands') x loop
    if coalesce((e->>'pct')::numeric, -1) < 0 or coalesce((e->>'pct')::numeric, 101) > 100 or coalesce((e->>'from')::numeric, -1) < 0 then return 'Volume bands: students from 0 and a percentage 0 to 100.'; end if;
  end loop;
  foreach k in array array['1', '2', '3'] loop
    if coalesce((c#>>array['commitment', k])::numeric, -1) < 0 or coalesce((c#>>array['commitment', k])::numeric, 101) > 100 then return 'Commitment discount for ' || k || ' year(s) must be 0 to 100.'; end if;
  end loop;
  foreach k in array array['yearly', 'quarterly', 'monthly', 'batch'] loop
    if coalesce((c#>>array['payment', k])::numeric, -101) < -100 or coalesce((c#>>array['payment', k])::numeric, 1001) > 1000 then return 'Payment plan percentage for ' || k || ' is missing or out of range.'; end if;
  end loop;
  foreach k in array array['school', 'college', 'university'] loop
    if coalesce(jsonb_typeof(c#>array['setup', k]), '') <> 'array' or jsonb_array_length(c#>array['setup', k]) = 0 then return 'Set-up fee for ' || k || ' is needed.'; end if;
  end loop;
  if coalesce((c->>'gst_pct')::numeric, -1) < 0 or coalesce((c->>'gst_pct')::numeric, 101) > 100 then return 'GST must be 0 to 100.'; end if;
  if coalesce((c->>'cost_per_student_year')::numeric, -1) < 0 then return 'Our cost per student per year is needed (it only feeds the internal margin).'; end if;
  if coalesce((c->>'yearly_increase_pct')::numeric, -1) < 0 then return 'Yearly increase is needed (0 for none).'; end if;
  if coalesce((c#>>'{discount_limit,csm}')::numeric, -1) < 0 or coalesce((c#>>'{discount_limit,owner}')::numeric, -1) < coalesce((c#>>'{discount_limit,csm}')::numeric, 0)
     or (c#>>'{discount_limit,owner}')::numeric > 100 then return 'Discount limits: the owner limit cannot be below the CSM limit, and neither above 100.'; end if;
  return null;
exception when others then return 'The rate card has a value that is not a number.';
end $$;

-- the starting rate card (the spec's numbers; the rest are placeholders, said so in the note)
insert into sales.rate_card (version, effective_from, config, note, created_by)
select 1, date '2026-12-13', jsonb_build_object(
  'college', jsonb_build_object('pct', 0.4, 'min', 300, 'max', 1500),
  'school', jsonb_build_object('base_month', 30, 'tiers', jsonb_build_array(
      jsonb_build_object('name', 'Budget', 'max_fee', 60000, 'mult', 0.8),
      jsonb_build_object('name', 'Standard', 'max_fee', 150000, 'mult', 1),
      jsonb_build_object('name', 'Premium', 'max_fee', null, 'mult', 1.3))),
  'volume_bands', jsonb_build_array(
      jsonb_build_object('from', 0, 'pct', 0), jsonb_build_object('from', 1000, 'pct', 3), jsonb_build_object('from', 3000, 'pct', 6),
      jsonb_build_object('from', 5000, 'pct', 8), jsonb_build_object('from', 10000, 'pct', 10)),
  'commitment', jsonb_build_object('1', 0, '2', 4, '3', 7),
  'yearly_increase_pct', 0,
  'payment', jsonb_build_object('yearly', 0, 'quarterly', 3, 'monthly', 6, 'batch', 0),
  'setup', jsonb_build_object(
      'school', jsonb_build_array(jsonb_build_object('up_to', 500, 'fee', 15000), jsonb_build_object('up_to', 2000, 'fee', 30000), jsonb_build_object('up_to', null, 'fee', 50000)),
      'college', jsonb_build_array(jsonb_build_object('up_to', 2000, 'fee', 50000), jsonb_build_object('up_to', 5000, 'fee', 100000), jsonb_build_object('up_to', null, 'fee', 150000)),
      'university', jsonb_build_array(jsonb_build_object('up_to', 5000, 'fee', 150000), jsonb_build_object('up_to', 15000, 'fee', 300000), jsonb_build_object('up_to', null, 'fee', 500000))),
  'gst_pct', 18,
  'cost_per_student_year', 120,
  'discount_limit', jsonb_build_object('csm', 10, 'owner', 100)),
  'Starting card. From the owner: college 0.4% of the average yearly fee (minimum 300, maximum 1,500), school 30 per student per month, GST 18%. '
  'PLACEHOLDERS to edit: school tiers and multipliers, volume bands, commitment discounts, payment plan surcharges, set-up fees, our cost per student, discount limits.',
  'system'
where not exists (select 1 from sales.rate_card);

create or replace function sales._current_card() returns sales.rate_card language sql stable security definer set search_path = '' as $$
  select r from sales.rate_card r where r.effective_from <= current_date order by r.effective_from desc, r.version desc limit 1
$$;

-- ------------------------------------------------------------ JSON shapes
-- possible duplicates: the same company email domain (not a free mail provider), or the same institution name once punctuation is dropped
create or replace function sales._dup_count(p_id bigint) returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::int from sales.lead a join sales.lead b on b.id <> a.id
   where a.id = p_id and ((a.email_domain is not null and a.email_domain = b.email_domain) or (a.name_key <> '' and a.name_key = b.name_key))
$$;
create or replace function sales._free_mail(d text) returns boolean language sql immutable set search_path = '' as $$
  select d = any (array['gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.in', 'yahoo.co.in', 'outlook.com', 'hotmail.com', 'live.com', 'rediffmail.com', 'icloud.com', 'proton.me', 'protonmail.com', 'aol.com', 'msn.com'])
$$;
create or replace function sales._name_key(p text) returns text language sql immutable set search_path = '' as $$
  select regexp_replace(lower(coalesce(p, '')), '[^a-z0-9]', '', 'g')
$$;

create or replace function sales._lead_json(l sales.lead) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', l.id, 'institution', l.institution, 'type', l.inst_type, 'city', l.city, 'state', l.state, 'campuses', l.campuses,
    'students', l.students, 'contact_name', l.contact_name, 'contact_email', l.contact_email, 'contact_phone', l.contact_phone, 'products', to_jsonb(l.products),
    'current_erp', l.current_erp, 'current_erp_spend', l.current_erp_spend, 'owner_officer_id', l.owner_officer_id,
    'owner_name', (select o.full_name from public.support_officer o where o.id = l.owner_officer_id),
    'status', l.status, 'lost_reason', l.lost_reason, 'next_follow_up', l.next_follow_up, 'source', l.source, 'consent_at', l.consent_at,
    'avg_fee', l.avg_fee, 'avg_fee_by', l.avg_fee_by, 'avg_fee_at', l.avg_fee_at, 'created_at', l.created_at, 'updated_at', l.updated_at,
    'dup_count', sales._dup_count(l.id))
$$;

-- ------------------------------------------------------------ rate card
create or replace function core.sales_me(p_email text) returns jsonb language sql stable security definer set search_path = '' as $$
  select case when sales._is_owner(p_email) then jsonb_build_object('role', 'owner')
              when sales._officer(p_email) is not null then jsonb_build_object('role', 'officer', 'officer_id', sales._officer(p_email))
              else jsonb_build_object('error', 'Not allowed.') end
$$;

create or replace function core.sales_card_list(p_email text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not sales._staff(p_email) then return jsonb_build_object('error', 'Not allowed.'); end if;
  return jsonb_build_object('ok', true, 'current_id', (sales._current_card()).id,
    'cards', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'version', r.version, 'effective_from', r.effective_from, 'config', r.config,
        'note', r.note, 'created_by', r.created_by, 'created_at', r.created_at) order by r.version desc) from sales.rate_card r), '[]'::jsonb));
end $$;

create or replace function core.sales_card_create(p_email text, p_config jsonb, p_effective date, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_err text; v_ver int; v_id bigint;
begin
  if not sales._is_owner(p_email) then return jsonb_build_object('error', 'Only an owner can change the rate card.'); end if;
  v_err := sales._card_check(p_config);
  if v_err is not null then return jsonb_build_object('error', v_err); end if;
  if p_effective is null or p_effective < current_date then
    return jsonb_build_object('error', 'The effective date cannot be in the past.');
  end if;
  lock table sales.rate_card in share row exclusive mode;
  select coalesce(max(version), 0) + 1 into v_ver from sales.rate_card;
  insert into sales.rate_card (version, effective_from, config, note, created_by) values (v_ver, p_effective, p_config, left(nullif(btrim(p_note), ''), 1000), lower(p_email))
  returning id into v_id;
  perform sales._audit(p_email, 'rate_card', 'new version', 'v' || v_ver, jsonb_build_object('effective_from', p_effective, 'config', p_config));
  return jsonb_build_object('ok', true, 'id', v_id, 'version', v_ver);
end $$;

-- a preview of the price (no saving)
create or replace function core.sales_preview(p_email text, p_card bigint, p_inputs jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c sales.rate_card;
begin
  if not sales._staff(p_email) then return jsonb_build_object('error', 'Not allowed.'); end if;
  select * into c from sales.rate_card where id = coalesce(p_card, (sales._current_card()).id);
  if c.id is null then return jsonb_build_object('error', 'No rate card.'); end if;
  return jsonb_build_object('ok', true, 'card_version', c.version, 'result', sales.calc(c.config, p_inputs));
exception when others then return jsonb_build_object('error', sqlerrm);
end $$;

-- ------------------------------------------------------------ leads
create or replace function core.sales_officers(p_email text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not sales._staff(p_email) then return jsonb_build_object('error', 'Not allowed.'); end if;
  return jsonb_build_object('ok', true, 'officers', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.full_name) order by o.full_name)
                                                              from public.support_officer o where o.active), '[]'::jsonb));
end $$;

create or replace function sales._lead_write(p_id bigint, p_by text, p_in jsonb, p_new boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_inst text := btrim(coalesce(p_in->>'institution', ''));
  v_email text := lower(nullif(btrim(coalesce(p_in->>'contact_email', '')), ''));
  v_products text[];
  v_id bigint := p_id; v_type text := coalesce(nullif(p_in->>'type', ''), 'college');
begin
  if char_length(v_inst) < 2 then return jsonb_build_object('error', 'Enter the institution name.'); end if;
  if v_type not in ('school', 'college', 'university') then return jsonb_build_object('error', 'Choose school, college or university.'); end if;
  if v_email is not null and (v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 200) then return jsonb_build_object('error', 'That email does not look right.'); end if;
  v_products := coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(p_in->'products', '[]'::jsonb)) x), '{}');
  if p_new then
    insert into sales.lead (institution, inst_type, city, state, campuses, students, contact_name, contact_email, contact_phone, products, current_erp, current_erp_spend,
        owner_officer_id, next_follow_up, source, consent_at, consent_text, email_domain, name_key, avg_fee, avg_fee_by, avg_fee_at, created_by)
    values (left(v_inst, 160), v_type, left(nullif(btrim(p_in->>'city'), ''), 80), left(nullif(btrim(p_in->>'state'), ''), 80),
        greatest(1, coalesce(nullif(p_in->>'campuses', '')::int, 1)), nullif(p_in->>'students', '')::int,
        left(nullif(btrim(p_in->>'contact_name'), ''), 120), v_email, left(nullif(btrim(p_in->>'contact_phone'), ''), 40), v_products,
        left(nullif(btrim(p_in->>'current_erp'), ''), 120), nullif(p_in->>'current_erp_spend', '')::numeric,
        nullif(p_in->>'owner_officer_id', '')::bigint, nullif(p_in->>'next_follow_up', '')::date,
        coalesce(nullif(p_in->>'source', ''), 'manual'), nullif(p_in->>'consent_at', '')::timestamptz, nullif(p_in->>'consent_text', ''),
        case when v_email is not null and not sales._free_mail(split_part(v_email, '@', 2)) then split_part(v_email, '@', 2) end,
        sales._name_key(v_inst), nullif(p_in->>'avg_fee', '')::numeric,
        case when nullif(p_in->>'avg_fee', '') is not null then lower(p_by) end, case when nullif(p_in->>'avg_fee', '') is not null then now() end, lower(p_by))
    returning id into v_id;
  else
    update sales.lead set institution = left(v_inst, 160), inst_type = v_type, city = left(nullif(btrim(p_in->>'city'), ''), 80), state = left(nullif(btrim(p_in->>'state'), ''), 80),
        campuses = greatest(1, coalesce(nullif(p_in->>'campuses', '')::int, 1)), students = nullif(p_in->>'students', '')::int,
        contact_name = left(nullif(btrim(p_in->>'contact_name'), ''), 120), contact_email = v_email, contact_phone = left(nullif(btrim(p_in->>'contact_phone'), ''), 40),
        products = v_products, current_erp = left(nullif(btrim(p_in->>'current_erp'), ''), 120), current_erp_spend = nullif(p_in->>'current_erp_spend', '')::numeric,
        next_follow_up = nullif(p_in->>'next_follow_up', '')::date,
        email_domain = case when v_email is not null and not sales._free_mail(split_part(v_email, '@', 2)) then split_part(v_email, '@', 2) end,
        name_key = sales._name_key(v_inst), updated_at = now()
     where id = p_id;
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
exception when others then return jsonb_build_object('error', 'Check the numbers and dates: ' || left(sqlerrm, 120));
end $$;

create or replace function core.sales_lead_create(p_email text, p_in jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_in jsonb := p_in; r jsonb; v_off bigint := sales._officer(p_email);
begin
  if not sales._staff(p_email) then return jsonb_build_object('error', 'Not allowed.'); end if;
  -- a CSM's own lead is theirs; an owner may name the CSM (or leave it unassigned)
  if not sales._is_owner(p_email) then v_in := jsonb_set(v_in, '{owner_officer_id}', to_jsonb(v_off)); end if;
  v_in := jsonb_set(v_in, '{source}', '"manual"'::jsonb);
  v_in := v_in - 'avg_fee' || case when nullif(p_in->>'avg_fee', '') is not null then jsonb_build_object('avg_fee', p_in->>'avg_fee') else '{}'::jsonb end;
  r := sales._lead_write(null, p_email, v_in, true);
  if r ? 'error' then return r; end if;
  perform sales._event((r->>'id')::bigint, 'system', 'Lead added by hand.', p_email);
  perform sales._audit(p_email, 'lead', 'created', r->>'id', jsonb_build_object('institution', p_in->>'institution'));
  return r || jsonb_build_object('dup_count', sales._dup_count((r->>'id')::bigint));
end $$;

create or replace function core.sales_lead_update(p_email text, p_id bigint, p_in jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb;
begin
  if not sales._lead_ok(p_email, p_id) then return jsonb_build_object('error', 'Not allowed.'); end if;
  r := sales._lead_write(p_id, p_email, p_in, false);
  if r ? 'error' then return r; end if;
  perform sales._audit(p_email, 'lead', 'edited', p_id::text, null);
  return r;
end $$;

create or replace function core.sales_lead_status(p_email text, p_id bigint, p_status text, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_old text;
begin
  if not sales._lead_ok(p_email, p_id) then return jsonb_build_object('error', 'Not allowed.'); end if;
  if p_status not in ('new', 'contacted', 'demo_done', 'quote_sent', 'won', 'lost') then return jsonb_build_object('error', 'Unknown status.'); end if;
  if p_status = 'lost' and char_length(btrim(coalesce(p_reason, ''))) < 3 then return jsonb_build_object('error', 'Give the reason it was lost.'); end if;
  select status into v_old from sales.lead where id = p_id;
  update sales.lead set status = p_status, lost_reason = case when p_status = 'lost' then left(btrim(p_reason), 500) else null end, updated_at = now() where id = p_id;
  perform sales._event(p_id, 'status', 'Status: ' || v_old || ' to ' || p_status || case when p_status = 'lost' then '. Reason: ' || btrim(p_reason) else '' end, p_email);
  perform sales._audit(p_email, 'lead', 'status', p_id::text, jsonb_build_object('from', v_old, 'to', p_status, 'reason', p_reason));
  return jsonb_build_object('ok', true);
end $$;

create or replace function core.sales_lead_assign(p_email text, p_id bigint, p_officer bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  if not sales._is_owner(p_email) then return jsonb_build_object('error', 'Only an owner can assign a lead.'); end if;
  if not exists (select 1 from sales.lead where id = p_id) then return jsonb_build_object('error', 'Lead not found.'); end if;
  if p_officer is not null then
    select full_name into v_name from public.support_officer where id = p_officer and active;
    if v_name is null then return jsonb_build_object('error', 'That support officer is not active.'); end if;
  end if;
  update sales.lead set owner_officer_id = p_officer, updated_at = now() where id = p_id;
  perform sales._event(p_id, 'assign', 'Assigned to ' || coalesce(v_name, 'nobody (owners only)') || '.', p_email);
  perform sales._audit(p_email, 'lead', 'assigned', p_id::text, jsonb_build_object('officer_id', p_officer));
  return jsonb_build_object('ok', true);
end $$;

create or replace function core.sales_lead_note(p_email text, p_id bigint, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not sales._lead_ok(p_email, p_id) then return jsonb_build_object('error', 'Not allowed.'); end if;
  if char_length(btrim(coalesce(p_body, ''))) < 1 then return jsonb_build_object('error', 'Write the note.'); end if;
  perform sales._event(p_id, 'note', btrim(p_body), p_email);
  update sales.lead set updated_at = now() where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function core.sales_lead_list(p_email text, p_status text default null, p_owner bigint default null, p_type text default null,
                                                p_due boolean default false, p_q text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_off bigint := sales._officer(p_email); v_owner boolean := sales._is_owner(p_email);
begin
  if not (v_owner or v_off is not null) then return jsonb_build_object('error', 'Not allowed.'); end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((
    select jsonb_agg(sales._lead_json(l) order by (l.next_follow_up is null), l.next_follow_up, l.created_at desc) from (
      select * from sales.lead l
       where (v_owner or l.owner_officer_id = v_off)
         and (p_status is null or p_status = '' or l.status = p_status)
         and (p_type is null or p_type = '' or l.inst_type = p_type)
         and (p_owner is null or (p_owner = 0 and l.owner_officer_id is null) or l.owner_officer_id = p_owner)
         and (not coalesce(p_due, false) or (l.next_follow_up is not null and l.next_follow_up <= current_date and l.status not in ('won', 'lost')))
         and (p_q is null or btrim(p_q) = '' or l.institution ilike '%' || btrim(p_q) || '%' or l.contact_email ilike '%' || btrim(p_q) || '%' or l.contact_name ilike '%' || btrim(p_q) || '%')
       limit 500) l), '[]'::jsonb));
end $$;

create or replace function core.sales_lead_get(p_email text, p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l sales.lead;
begin
  if not sales._lead_ok(p_email, p_id) then return jsonb_build_object('error', 'Lead not found.'); end if;
  select * into l from sales.lead where id = p_id;
  update sales.quote set status = 'expired' where lead_id = p_id and status in ('draft', 'sent') and valid_until < current_date;
  return jsonb_build_object('ok', true, 'lead', sales._lead_json(l),
    'events', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'body', e.body, 'by', e.by_email, 'at', e.at) order by e.at desc, e.id desc)
                          from (select * from sales.lead_event where lead_id = p_id order by at desc, id desc limit 200) e), '[]'::jsonb),
    'lookups', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'value', f.value, 'detail', f.detail, 'sources', f.sources, 'confidence', f.confidence, 'model', f.model,
        'status', f.status, 'error', f.error, 'found_at', f.found_at, 'confirmed_value', f.confirmed_value, 'confirmed_by', f.confirmed_by, 'confirmed_at', f.confirmed_at)
        order by f.found_at desc) from (select * from sales.fee_lookup where lead_id = p_id order by found_at desc limit 20) f), '[]'::jsonb),
    'duplicates', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'institution', b.institution, 'email', b.contact_email, 'status', b.status,
        'visible', sales._lead_ok(p_email, b.id))) from sales.lead b
        where b.id <> l.id and ((l.email_domain is not null and l.email_domain = b.email_domain) or (l.name_key <> '' and l.name_key = b.name_key))), '[]'::jsonb),
    'quotes', core.sales_quote_list(p_email, p_id)->'rows');
end $$;

-- the public "Request a demo" form (the console server calls this after it checked Turnstile and the honeypot)
create or replace function core.sales_intake(p_in jsonb, p_ip_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_in jsonb; r jsonb; v_email text := lower(btrim(coalesce(p_in->>'email', ''))); n int;
begin
  if coalesce((p_in->>'consent')::boolean, false) is not true then return jsonb_build_object('error', 'Please tick the consent box.'); end if;
  if char_length(btrim(coalesce(p_in->>'organisation', ''))) < 2 then return jsonb_build_object('error', 'Enter the organisation.'); end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return jsonb_build_object('error', 'Enter a valid email.'); end if;
  delete from sales.intake_attempt where at < now() - interval '2 days';
  select count(*) into n from sales.intake_attempt where ip_hash = p_ip_hash and at > now() - interval '1 hour';
  if n >= 5 then return jsonb_build_object('error', 'Too many requests. Please try again later.', 'limited', true); end if;
  select count(*) into n from sales.lead where contact_email = v_email and source = 'demo_form' and created_at > now() - interval '1 day';
  if n >= 3 then return jsonb_build_object('error', 'We already have your request. We will be in touch.', 'limited', true); end if;
  select count(*) into n from sales.intake_attempt where at > now() - interval '1 hour';
  if n >= 300 then return jsonb_build_object('error', 'Too many requests. Please try again later.', 'limited', true); end if;
  insert into sales.intake_attempt (ip_hash) values (p_ip_hash);
  v_in := jsonb_build_object('institution', p_in->>'organisation', 'contact_name', p_in->>'name', 'contact_email', v_email, 'contact_phone', p_in->>'phone',
    'type', case when (p_in->>'type') in ('school', 'college', 'university') then p_in->>'type' else 'college' end,
    'students', case when coalesce(p_in->>'students', '') ~ '^[0-9]{1,7}$' then p_in->>'students' end,
    'products', coalesce((select jsonb_agg(left(btrim(x), 40)) from regexp_split_to_table(left(coalesce(p_in->>'products', ''), 200), ',') x where btrim(x) <> ''), '[]'::jsonb),
    'source', 'demo_form', 'consent_at', now()::text,
    'consent_text', 'Agreed to be contacted about CampusTwin and Eternity and to the processing of the details given (DPDP Act 2023), ' || left(coalesce(p_in->>'page', ''), 200));
  r := sales._lead_write(null, 'public form', v_in, true);
  if r ? 'error' then return jsonb_build_object('error', 'Please check the details and try again.'); end if;
  perform sales._event((r->>'id')::bigint, 'system', 'Request a demo form on the website.' || case when sales._dup_count((r->>'id')::bigint) > 0 then ' Possible duplicate of an earlier lead.' else '' end, 'public form');
  perform sales._audit('public form', 'lead', 'created', r->>'id', jsonb_build_object('source', 'demo_form'));
  return jsonb_build_object('ok', true, 'id', (r->>'id')::bigint);
end $$;

-- ------------------------------------------------------------ fee lookup (Gemini, server side; this table is also its usage log)
-- p_email null = the one automatic lookup on a brand new demo request
create or replace function core.sales_fee_gate(p_email text, p_lead bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare l sales.lead;
begin
  if p_email is not null and not sales._lead_ok(p_email, p_lead) then return jsonb_build_object('error', 'Not allowed.'); end if;
  select * into l from sales.lead where id = p_lead;
  if l.id is null then return jsonb_build_object('error', 'Lead not found.'); end if;
  if p_email is null and (l.source <> 'demo_form' or exists (select 1 from sales.fee_lookup where lead_id = p_lead)) then return jsonb_build_object('error', 'No automatic lookup.'); end if;
  if (select count(*) from sales.fee_lookup where lead_id = p_lead and found_at > now() - interval '1 day') >= 5 then
    return jsonb_build_object('error', 'This lead has had 5 lookups today. Type the fee in by hand, or try tomorrow.'); end if;
  if (select count(*) from sales.fee_lookup where found_at > now() - interval '1 hour') >= 30 then
    return jsonb_build_object('error', 'Lookups are paused for an hour (30 an hour limit). Type the fee in by hand.'); end if;
  if (select count(*) from sales.fee_lookup where found_at > now() - interval '1 day') >= 150 then
    return jsonb_build_object('error', 'The daily lookup limit (150) is reached. Type the fee in by hand.'); end if;
  return jsonb_build_object('ok', true, 'institution', l.institution, 'type', l.inst_type, 'city', l.city, 'state', l.state);
end $$;

create or replace function core.sales_fee_record(p_email text, p_lead bigint, p_r jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_failed boolean := coalesce(p_r->>'error', '') <> '' or nullif(p_r->>'value', '') is null;
begin
  if p_email is not null and not sales._lead_ok(p_email, p_lead) then return jsonb_build_object('error', 'Not allowed.'); end if;
  insert into sales.fee_lookup (lead_id, value, detail, sources, confidence, model, status, error, tokens_in, tokens_out, requested_by)
  values (p_lead, nullif(p_r->>'value', '')::numeric, p_r->'detail', coalesce(p_r->'sources', '[]'::jsonb),
          case when p_r->>'confidence' in ('low', 'medium', 'high') then p_r->>'confidence' end, left(p_r->>'model', 80),
          case when v_failed then 'failed' else 'suggested' end, left(p_r->>'error', 300),
          nullif(p_r->>'tokens_in', '')::int, nullif(p_r->>'tokens_out', '')::int, lower(p_email))
  returning id into v_id;
  perform sales._event(p_lead, 'fee', case when v_failed then 'Fee lookup found nothing usable.' else 'Fee lookup suggested ' || (p_r->>'value') || ' a year per student. Waiting for a CSM to confirm.' end, coalesce(p_email, 'automatic lookup'));
  perform sales._audit(coalesce(p_email, 'automatic lookup'), 'fee', case when v_failed then 'lookup failed' else 'lookup' end, p_lead::text, jsonb_build_object('value', p_r->>'value', 'model', p_r->>'model'));
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- a CSM confirms the suggestion as it is, edits it, or types a fee in by hand (p_lookup null)
create or replace function core.sales_fee_confirm(p_email text, p_lead bigint, p_lookup bigint, p_value numeric) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare f sales.fee_lookup; v_status text;
begin
  if not sales._lead_ok(p_email, p_lead) then return jsonb_build_object('error', 'Not allowed.'); end if;
  if p_value is null or p_value <= 0 or p_value > 100000000 then return jsonb_build_object('error', 'Enter the average yearly fee per student.'); end if;
  if p_lookup is null then
    insert into sales.fee_lookup (lead_id, value, status, requested_by, confirmed_value, confirmed_by, confirmed_at, sources)
    values (p_lead, p_value, 'manual', lower(p_email), p_value, lower(p_email), now(), '[]'::jsonb);
    v_status := 'manual';
  else
    select * into f from sales.fee_lookup where id = p_lookup and lead_id = p_lead;
    if f.id is null or f.status in ('failed', 'manual') then return jsonb_build_object('error', 'That suggestion cannot be confirmed.'); end if;
    v_status := case when f.value = p_value then 'confirmed' else 'edited' end;
    update sales.fee_lookup set status = v_status, confirmed_value = p_value, confirmed_by = lower(p_email), confirmed_at = now() where id = f.id;
  end if;
  update sales.lead set avg_fee = p_value, avg_fee_by = lower(p_email), avg_fee_at = now(), updated_at = now() where id = p_lead;
  perform sales._event(p_lead, 'fee', 'Average yearly fee per student set to ' || p_value || ' (' || v_status || ').', p_email);
  perform sales._audit(p_email, 'fee', v_status, p_lead::text, jsonb_build_object('value', p_value, 'lookup', p_lookup));
  return jsonb_build_object('ok', true);
end $$;

-- ------------------------------------------------------------ quotes
create or replace function sales._quote_json(q sales.quote, p_full boolean) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', q.id, 'number', q.number, 'revision', q.revision, 'lead_id', q.lead_id, 'status', q.status, 'approval', q.approval,
    'discount_pct', q.discount_pct, 'discount_reason', q.discount_reason, 'total_ex_gst', q.total_ex_gst, 'total', q.total, 'valid_until', q.valid_until,
    'lost_reason', q.lost_reason, 'created_by', q.created_by, 'created_at', q.created_at, 'sent_at', q.sent_at,
    'card_version', (select r.version from sales.rate_card r where r.id = q.rate_card_id),
    'latest', q.revision = (select max(x.revision) from sales.quote x where x.number = q.number))
  || case when p_full then jsonb_build_object('inputs', q.inputs, 'result', q.result) else '{}'::jsonb end
$$;

create or replace function core.sales_quote_list(p_email text, p_lead bigint default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_off bigint := sales._officer(p_email); v_owner boolean := sales._is_owner(p_email);
begin
  if not (v_owner or v_off is not null) then return jsonb_build_object('error', 'Not allowed.'); end if;
  update sales.quote set status = 'expired' where status in ('draft', 'sent') and valid_until < current_date;
  return jsonb_build_object('ok', true, 'rows', coalesce((
    select jsonb_agg(sales._quote_json(q, false) || jsonb_build_object('institution', l.institution) order by q.created_at desc)
      from sales.quote q join sales.lead l on l.id = q.lead_id
     where (p_lead is null or q.lead_id = p_lead) and (v_owner or l.owner_officer_id = v_off)), '[]'::jsonb));
end $$;

create or replace function core.sales_quote_get(p_email text, p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q sales.quote; l sales.lead;
begin
  select * into q from sales.quote where id = p_id;
  if q.id is null or not sales._lead_ok(p_email, q.lead_id) then return jsonb_build_object('error', 'Quote not found.'); end if;
  if q.status in ('draft', 'sent') and q.valid_until < current_date then update sales.quote set status = 'expired' where id = q.id; q.status := 'expired'; end if;
  select * into l from sales.lead where id = q.lead_id;
  return jsonb_build_object('ok', true, 'quote', sales._quote_json(q, true),
    'lead', jsonb_build_object('id', l.id, 'institution', l.institution, 'type', l.inst_type, 'city', l.city, 'state', l.state, 'contact_name', l.contact_name, 'contact_email', l.contact_email),
    'revisions', (select jsonb_agg(jsonb_build_object('id', x.id, 'revision', x.revision, 'status', x.status, 'total', x.total, 'created_at', x.created_at) order by x.revision desc)
                    from sales.quote x where x.number = q.number),
    'approvals', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'discount_pct', a.discount_pct, 'limit_pct', a.limit_pct, 'reason', a.reason, 'status', a.status,
        'requested_by', a.requested_by, 'decided_by', a.decided_by, 'decision_note', a.decision_note, 'created_at', a.created_at) order by a.id desc) from sales.approval a where a.quote_id = q.id), '[]'::jsonb));
end $$;

-- save a quote (new, or a new revision of p_number), always recomputed here
create or replace function core.sales_quote_save(p_email text, p_lead bigint, p_inputs jsonb, p_valid_until date, p_number text default null, p_card bigint default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  l sales.lead; c sales.rate_card; v_res jsonb; v_disc numeric; v_limit numeric; v_owner boolean := sales._is_owner(p_email);
  v_num text; v_rev int := 1; v_year int := extract(year from current_date)::int; v_n int; v_status text := 'draft'; v_appr text := 'none';
  v_id bigint; v_reason text := nullif(btrim(coalesce(p_inputs->>'discount_reason', '')), ''); v_valid date := coalesce(p_valid_until, current_date + 30);
begin
  if not sales._lead_ok(p_email, p_lead) then return jsonb_build_object('error', 'Not allowed.'); end if;
  select * into l from sales.lead where id = p_lead;
  if l.avg_fee is null or l.avg_fee_at is null then return jsonb_build_object('error', 'Confirm the average yearly fee first. A quote only uses a fee a CSM has confirmed.'); end if;
  select * into c from sales.rate_card where id = coalesce(p_card, (sales._current_card()).id);
  if c.id is null then return jsonb_build_object('error', 'No rate card.'); end if;
  if v_valid < current_date then return jsonb_build_object('error', 'The valid-until date is in the past.'); end if;
  begin
    v_res := sales.calc(c.config, (p_inputs - 'avg_fee' - 'type') || jsonb_build_object('avg_fee', l.avg_fee, 'type', l.inst_type));
  exception when others then return jsonb_build_object('error', sqlerrm);
  end;
  v_disc := (v_res->>'discount_pct')::numeric;
  if v_disc > 0 and (v_reason is null or char_length(v_reason) < 3) then return jsonb_build_object('error', 'Give the reason for the discount.'); end if;
  v_limit := case when v_owner then (c.config#>>'{discount_limit,owner}')::numeric else (c.config#>>'{discount_limit,csm}')::numeric end;
  if v_disc > v_limit then v_status := 'awaiting_approval'; v_appr := 'pending'; end if;
  if p_number is not null then
    select number, max(revision) + 1 into v_num, v_rev from sales.quote q where q.number = p_number and q.lead_id = p_lead group by number;
    if v_num is null then return jsonb_build_object('error', 'Quote not found on this lead.'); end if;
  else
    insert into sales.quote_counter (year, n) values (v_year, 1) on conflict (year) do update set n = sales.quote_counter.n + 1 returning n into v_n;
    v_num := 'Q-' || v_year || '-' || lpad(v_n::text, 4, '0');
  end if;
  insert into sales.quote (number, revision, lead_id, rate_card_id, inputs, result, discount_pct, discount_reason, approval, total_ex_gst, total, valid_until, status, created_by)
  values (v_num, v_rev, p_lead, c.id, p_inputs || jsonb_build_object('avg_fee', l.avg_fee, 'type', l.inst_type), v_res, v_disc, v_reason, v_appr,
          (v_res->>'taxable')::numeric, (v_res->>'total')::numeric, v_valid, v_status, lower(p_email))
  returning id into v_id;
  if v_status = 'awaiting_approval' then
    insert into sales.approval (quote_id, requested_by, discount_pct, limit_pct, reason) values (v_id, lower(p_email), v_disc, v_limit, v_reason);
    perform sales._audit(p_email, 'approval', 'requested', v_num || ' v' || v_rev, jsonb_build_object('discount_pct', v_disc, 'limit_pct', v_limit, 'reason', v_reason));
  end if;
  if v_disc > 0 then perform sales._audit(p_email, 'discount', 'discount ' || v_disc || '%', v_num || ' v' || v_rev, jsonb_build_object('reason', v_reason)); end if;
  perform sales._audit(p_email, 'quote', case when v_rev = 1 then 'created' else 'revised' end, v_num || ' v' || v_rev,
    jsonb_build_object('card_version', c.version, 'total', v_res->>'total', 'subtotal', v_res->>'subtotal'));
  perform sales._event(p_lead, 'quote', 'Quote ' || v_num || ' v' || v_rev || ' saved (' || replace(v_status, '_', ' ') || ').', p_email);
  return jsonb_build_object('ok', true, 'id', v_id, 'number', v_num, 'revision', v_rev, 'status', v_status);
end $$;

create or replace function core.sales_quote_status(p_email text, p_id bigint, p_status text, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q sales.quote; v_old text;
begin
  select * into q from sales.quote where id = p_id;
  if q.id is null or not sales._lead_ok(p_email, q.lead_id) then return jsonb_build_object('error', 'Quote not found.'); end if;
  if q.revision <> (select max(revision) from sales.quote x where x.number = q.number) then return jsonb_build_object('error', 'This is an older revision. Use the latest one.'); end if;
  v_old := q.status;
  if p_status = 'sent' then
    if v_old <> 'draft' then return jsonb_build_object('error', 'Only a draft can be marked sent.'); end if;
    if q.approval in ('pending', 'rejected') then return jsonb_build_object('error', 'The discount needs an owner''s approval first.'); end if;
    if q.valid_until < current_date then return jsonb_build_object('error', 'The quote has expired. Make a new revision.'); end if;
    update sales.quote set status = 'sent', sent_at = now() where id = q.id;
    update sales.lead set status = 'quote_sent', updated_at = now() where id = q.lead_id and status in ('new', 'contacted', 'demo_done');
  elsif p_status = 'accepted' then
    if v_old <> 'sent' then return jsonb_build_object('error', 'Only a sent quote can be accepted.'); end if;
    update sales.quote set status = 'accepted' where id = q.id;
    update sales.lead set status = 'won', lost_reason = null, updated_at = now() where id = q.lead_id;
  elsif p_status = 'lost' then
    if v_old in ('accepted', 'lost') then return jsonb_build_object('error', 'This quote is already closed.'); end if;
    if char_length(btrim(coalesce(p_reason, ''))) < 3 then return jsonb_build_object('error', 'Give the reason it was lost.'); end if;
    update sales.quote set status = 'lost', lost_reason = left(btrim(p_reason), 500) where id = q.id;
  else
    return jsonb_build_object('error', 'Choose sent, accepted or lost. Expiry happens by itself on the valid-until date.');
  end if;
  perform sales._audit(p_email, 'quote', 'status ' || p_status, q.number || ' v' || q.revision, jsonb_build_object('from', v_old, 'reason', p_reason));
  perform sales._event(q.lead_id, 'quote', 'Quote ' || q.number || ' v' || q.revision || ': ' || p_status || '.', p_email);
  return jsonb_build_object('ok', true);
end $$;

-- owner approvals
create or replace function core.sales_approval_list(p_email text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not sales._is_owner(p_email) then return jsonb_build_object('error', 'Only an owner sees approvals.'); end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((
    select jsonb_agg(jsonb_build_object('id', a.id, 'quote_id', q.id, 'number', q.number, 'revision', q.revision, 'institution', l.institution, 'lead_id', l.id,
        'discount_pct', a.discount_pct, 'limit_pct', a.limit_pct, 'reason', a.reason, 'requested_by', a.requested_by, 'status', a.status, 'total', q.total,
        'margin_pct', q.result#>'{margin,margin_pct}', 'decided_by', a.decided_by, 'decision_note', a.decision_note, 'created_at', a.created_at)
      order by (a.status = 'pending') desc, a.created_at desc)
      from (select * from sales.approval order by (status = 'pending') desc, created_at desc limit 200) a
      join sales.quote q on q.id = a.quote_id join sales.lead l on l.id = q.lead_id), '[]'::jsonb));
end $$;

create or replace function core.sales_approval_decide(p_email text, p_id bigint, p_approve boolean, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a sales.approval; q sales.quote;
begin
  if not sales._is_owner(p_email) then return jsonb_build_object('error', 'Only an owner can decide.'); end if;
  select * into a from sales.approval where id = p_id;
  if a.id is null or a.status <> 'pending' then return jsonb_build_object('error', 'Nothing to decide.'); end if;
  if not p_approve and char_length(btrim(coalesce(p_note, ''))) < 3 then return jsonb_build_object('error', 'Say why it is refused.'); end if;
  select * into q from sales.quote where id = a.quote_id;
  update sales.approval set status = case when p_approve then 'approved' else 'rejected' end, decided_by = lower(p_email), decided_at = now(), decision_note = left(nullif(btrim(p_note), ''), 500) where id = a.id;
  update sales.quote set approval = case when p_approve then 'approved' else 'rejected' end, status = 'draft' where id = q.id;
  perform sales._audit(p_email, 'approval', case when p_approve then 'approved' else 'rejected' end, q.number || ' v' || q.revision, jsonb_build_object('discount_pct', a.discount_pct, 'note', p_note));
  perform sales._event(q.lead_id, 'quote', 'Discount ' || a.discount_pct || '% on ' || q.number || ' v' || q.revision || (case when p_approve then ' approved' else ' refused' end) || ' by an owner.', p_email);
  return jsonb_build_object('ok', true);
end $$;

create or replace function core.sales_audit_list(p_email text, p_limit int default 200) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not sales._is_owner(p_email) then return jsonb_build_object('error', 'Only an owner sees the audit log.'); end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'at', a.at, 'by', a.by_email, 'area', a.area, 'action', a.action, 'ref', a.ref, 'detail', a.detail) order by a.id desc)
    from (select * from sales.audit order by id desc limit least(greatest(p_limit, 1), 500)) a), '[]'::jsonb));
end $$;

-- ------------------------------------------------------------ grants: the console server only
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig, n.nspname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where (n.nspname = 'core' and p.proname like 'sales\_%') or n.nspname = 'sales' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

notify pgrst, 'reload schema';
commit;

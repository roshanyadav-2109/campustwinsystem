-- Eternity Admissions (1057): scholarships, and admissions for schools too.
--   SCHEMES (head): merit, need, category, sports, sibling, staff ward, early bird, other; an amount or a percent of the fee per year, for
--     how many years, the renewal condition (words on the letter), places and budget, the programmes (classes in a school), who may apply
--     (rules on the application: marks %, category, programme, any form answer; the 1054 rule engine), documents to upload, open dates,
--     and the review committee (office people who vote).
--   APPLYING: the applicant applies in the portal (or the office for them) with a statement; the scheme's documents join the application's
--     checklist (uploaded and checked like every document). Rules are checked when they apply and shown to the office.
--   REVIEW: committee members vote (approve / reject with a note); an admissions head awards (amount or %, years, renewal condition), within
--     places and budget, or rejects with a reason. An award is written on the live offer (scholarship and concession on the letter) and on
--     any offer made later.
--   HAND-OFF AT ADMIT: when the applicant becomes a CampusTwin student, each award goes to Eternity Finance as a scholarship award for that
--     student (fin.scholarship_application on a Finance scheme of the same name; a fixed amount arrives approved, a percent arrives
--     shortlisted for Finance to set the amount on the fee), so Finance takes it off the fee and CampusTwin shows it to the student and parent
--     (0846). No Finance, or the link switched off: the award stays here and says so.
--   SCHOOLS: the admission form works for schools as well (organisation kind 'school'; a programme is a class there).
-- Needs 1046, 1054, Finance 0846. Idempotent. Self-test: scripts/test-1057.sql.
begin;

-- schools may sign up and be given Admissions in the console (text patches, each anchor found exactly once or already done)
do $p$
declare d text; f text; r text; n int;
begin
  d := replace(pg_get_functiondef('adm.signup_organisation(text,text,text)'::regprocedure), E'\r', '');
  f := $f$if p_kind not in ('college', 'university') then raise exception 'Eternity Admissions is for colleges and universities'; end if;$f$;
  r := $f$if p_kind not in ('school', 'college', 'university') then raise exception 'Eternity Admissions is for schools, colleges and universities'; end if;$f$;
  if position(f in d) > 0 then
    n := (length(d) - length(replace(d, f, ''))) / length(f);
    if n <> 1 then raise exception 'patch anchor for adm.signup_organisation found % times', n; end if;
    execute replace(d, f, r);
  end if;
  d := replace(pg_get_functiondef('core.account_add_product(uuid,text,text,text)'::regprocedure), E'\r', '');
  f := $f$if p_product = 'admissions' and v_kind not in ('college', 'university') then
    raise exception 'Eternity Admissions is for colleges and universities';$f$;
  r := $f$if p_product = 'admissions' and v_kind not in ('school', 'college', 'university') then
    raise exception 'Eternity Admissions is for schools, colleges and universities';$f$;
  if position(f in d) > 0 then
    n := (length(d) - length(replace(d, f, ''))) / length(f);
    if n <> 1 then raise exception 'patch anchor for core.account_add_product found % times', n; end if;
    execute replace(d, f, r);
  end if;
end $p$;

alter table adm.settings drop constraint if exists settings_org_kind_check;
alter table adm.settings add constraint settings_org_kind_check check (org_kind in ('school', 'college', 'university'));

create table if not exists adm.scholarship (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  cycle_id      bigint not null references adm.cycle(id) on delete restrict,
  name          text not null check (char_length(btrim(name)) between 2 and 120),
  kind          text not null check (kind in ('merit', 'need', 'category', 'sports', 'sibling', 'staff_ward', 'early_bird', 'other')),
  about         text check (about is null or char_length(about) <= 2000),
  award_kind    text not null default 'percent' check (award_kind in ('amount', 'percent')),
  award_value   numeric(12,2) not null check (award_value > 0 and (award_kind <> 'percent' or award_value <= 100)),
  years         integer not null default 1 check (years between 1 and 6),
  renewal       text check (renewal is null or char_length(renewal) <= 300),
  seats         integer check (seats is null or seats > 0),
  budget        bigint check (budget is null or budget > 0),
  programme_ids bigint[] not null default '{}',
  rules         jsonb not null default '[]'::jsonb check (jsonb_typeof(rules) = 'array' and jsonb_array_length(rules) <= 10),
  docs          jsonb not null default '[]'::jsonb check (jsonb_typeof(docs) = 'array' and jsonb_array_length(docs) <= 8),
  committee     uuid[] not null default '{}' check (cardinality(committee) <= 20),
  opens_on      date,
  closes_on     date,
  status        text not null default 'draft' check (status in ('draft', 'open', 'closed')),
  created_at    timestamptz not null default now(),
  unique (org_id, cycle_id, name)
);
create index if not exists adm_scholarship_org on adm.scholarship (org_id, cycle_id, status);

create table if not exists adm.scholarship_app (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  scholarship_id bigint not null references adm.scholarship(id) on delete cascade,
  application_id bigint not null references adm.application(id) on delete cascade,
  statement      text check (statement is null or char_length(statement) <= 2000),
  rules_ok       boolean not null default true,
  rules_failed   text[] not null default '{}',
  status         text not null default 'applied' check (status in ('applied', 'shortlisted', 'awarded', 'rejected', 'withdrawn')),
  votes          jsonb not null default '[]'::jsonb,
  award_kind     text check (award_kind in ('amount', 'percent')),
  award_value    numeric(12,2) check (award_value is null or award_value > 0),
  years          integer check (years is null or years between 1 and 6),
  renewal        text check (renewal is null or char_length(renewal) <= 300),
  reason         text check (reason is null or char_length(reason) <= 500),
  decided_by     uuid,
  decided_at     timestamptz,
  by_kind        text not null default 'applicant' check (by_kind in ('applicant', 'office')),
  fin_app_id     bigint,
  handoff_note   text check (handoff_note is null or char_length(handoff_note) <= 300),
  created_at     timestamptz not null default now(),
  unique (scholarship_id, application_id)
);
create index if not exists adm_scholarship_app_app on adm.scholarship_app (application_id);
create index if not exists adm_scholarship_app_org on adm.scholarship_app (org_id, status);

select adm.audit_attach('adm.scholarship'), adm.attach_write_guard('adm.scholarship');
select adm.audit_attach('adm.scholarship_app'), adm.attach_write_guard('adm.scholarship_app');

-- ============================================================ 1. schemes (head)
-- p: {id?, name, kind, about, award_kind, award_value, years, renewal, seats, budget, programme_ids[], rules[{key,op,value}], docs[{label, required}],
--     committee[uuid], opens_on, closes_on, status}
create or replace function adm.save_scholarship(p_org uuid, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := nullif(p ->> 'id', '')::bigint; v_cycle bigint := adm._current_cycle(p_org); v_progs bigint[]; v_comm uuid[]; r jsonb; v_docs jsonb := '[]'::jsonb; i int := 0;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head sets up scholarships'; end if;
  if v_cycle is null then raise exception 'Set the current admission cycle in Settings first'; end if;
  select coalesce(array_agg(distinct x::bigint), '{}') into v_progs from jsonb_array_elements_text(coalesce(p -> 'programme_ids', '[]')) x;
  if exists (select 1 from unnest(v_progs) x where not exists (select 1 from adm.programme where id = x and org_id = p_org)) then raise exception 'Unknown programme'; end if;
  select coalesce(array_agg(distinct x::uuid), '{}') into v_comm from jsonb_array_elements_text(coalesce(p -> 'committee', '[]')) x;
  if exists (select 1 from unnest(v_comm) u where not exists (select 1 from adm.staff_people(p_org) s where s.user_id = u)) then raise exception 'Committee members must be office people of this institution'; end if;
  for r in select * from jsonb_array_elements(coalesce(p -> 'rules', '[]')) loop
    if coalesce(r ->> 'key', '') = '' or coalesce(r ->> 'op', '') not in ('eq', 'neq', 'in', 'not_in', 'gt', 'lt', 'filled', 'empty') then raise exception 'A rule is not complete'; end if;
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p -> 'docs', '[]')) loop
    i := i + 1;
    if char_length(btrim(coalesce(r ->> 'label', ''))) < 2 then continue; end if;
    v_docs := v_docs || jsonb_build_object('label', left(btrim(r ->> 'label'), 120), 'required', coalesce((r ->> 'required')::boolean, true), 'n', i);
  end loop;
  if v_id is null then
    insert into adm.scholarship (org_id, cycle_id, name, kind, about, award_kind, award_value, years, renewal, seats, budget, programme_ids, rules, docs, committee, opens_on, closes_on, status)
    values (p_org, v_cycle, btrim(p ->> 'name'), coalesce(nullif(p ->> 'kind', ''), 'merit'), nullif(btrim(p ->> 'about'), ''), coalesce(nullif(p ->> 'award_kind', ''), 'percent'),
            (p ->> 'award_value')::numeric, coalesce(nullif(p ->> 'years', '')::int, 1), nullif(btrim(p ->> 'renewal'), ''), nullif(p ->> 'seats', '')::int, nullif(p ->> 'budget', '')::bigint,
            v_progs, coalesce(p -> 'rules', '[]'), v_docs, v_comm, nullif(p ->> 'opens_on', '')::date, nullif(p ->> 'closes_on', '')::date, coalesce(nullif(p ->> 'status', ''), 'draft'))
    returning id into v_id;
  else
    update adm.scholarship set name = btrim(p ->> 'name'), kind = coalesce(nullif(p ->> 'kind', ''), kind), about = nullif(btrim(p ->> 'about'), ''),
           award_kind = coalesce(nullif(p ->> 'award_kind', ''), award_kind), award_value = (p ->> 'award_value')::numeric, years = coalesce(nullif(p ->> 'years', '')::int, 1),
           renewal = nullif(btrim(p ->> 'renewal'), ''), seats = nullif(p ->> 'seats', '')::int, budget = nullif(p ->> 'budget', '')::bigint, programme_ids = v_progs,
           rules = coalesce(p -> 'rules', '[]'), docs = v_docs, committee = v_comm, opens_on = nullif(p ->> 'opens_on', '')::date, closes_on = nullif(p ->> 'closes_on', '')::date,
           status = coalesce(nullif(p ->> 'status', ''), status)
     where id = v_id and org_id = p_org;
    if not found then raise exception 'Unknown scholarship'; end if;
  end if;
  return v_id;
exception when unique_violation then raise exception 'A scholarship with this name already exists this cycle';
end $$;

-- which rules an application fails (empty: eligible)
create or replace function adm._sch_failed(s adm.scholarship, p_app bigint) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(coalesce(r ->> 'label', (r ->> 'key') || ' ' || (r ->> 'op') || ' ' || coalesce(r ->> 'value', ''))), '{}')
    from jsonb_array_elements(s.rules) r where not adm._cond_ok(r, adm._app_ctx(p_app))
$$;

create or replace function adm._sch_open(s adm.scholarship) returns boolean language sql stable as $$
  select s.status = 'open' and (s.opens_on is null or s.opens_on <= adm.today()) and (s.closes_on is null or s.closes_on >= adm.today())
$$;

create or replace function adm._sch_apply(s adm.scholarship, a adm.application, p_statement text, p_by text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_failed text[] := adm._sch_failed(s, a.id); v_id bigint;
begin
  if a.status in ('draft', 'withdrawn', 'rejected') then raise exception 'Send your application first'; end if;
  if cardinality(s.programme_ids) > 0 and not (coalesce(a.programme1_id, 0) = any (s.programme_ids) or coalesce(a.programme2_id, 0) = any (s.programme_ids)
                                                  or coalesce(a.programme3_id, 0) = any (s.programme_ids)) then raise exception 'This scholarship is not for your programme'; end if;
  if p_by = 'applicant' and cardinality(v_failed) > 0 then raise exception 'You do not meet: %', array_to_string(v_failed, '; '); end if;
  insert into adm.scholarship_app (org_id, scholarship_id, application_id, statement, rules_ok, rules_failed, by_kind)
  values (a.org_id, s.id, a.id, nullif(btrim(coalesce(p_statement, '')), ''), cardinality(v_failed) = 0, v_failed, p_by)
  on conflict (scholarship_id, application_id) do update set status = case when adm.scholarship_app.status = 'withdrawn' then 'applied' else adm.scholarship_app.status end,
     statement = coalesce(excluded.statement, adm.scholarship_app.statement)
  returning id into v_id;
  perform adm._docs_refresh(a.id);
  if a.lead_id is not null then
    insert into adm.activity (org_id, lead_id, by_id, by_name, kind, note) values (a.org_id, a.lead_id, auth.uid(), coalesce(adm._actor_name(), 'Applicant portal'), 'system', left('Applied for the scholarship ' || s.name, 1000));
  end if;
  return v_id;
end $$;

-- ============================================================ 2. the portal (service role)
create or replace function adm.portal_scholarships(p_code text, p_token text, p_app bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a adm.application := adm._my_app(p_code, p_token, p_app);
begin
  return jsonb_build_object(
    'open', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'kind', s.kind, 'about', s.about, 'award_kind', s.award_kind, 'award_value', s.award_value,
              'years', s.years, 'renewal', s.renewal, 'closes_on', s.closes_on, 'docs', s.docs, 'failed', to_jsonb(adm._sch_failed(s, a.id))) order by s.name)
            from adm.scholarship s where s.org_id = a.org_id and s.cycle_id = a.cycle_id and adm._sch_open(s)
              and (cardinality(s.programme_ids) = 0 or coalesce(a.programme1_id, 0) = any (s.programme_ids) or coalesce(a.programme2_id, 0) = any (s.programme_ids) or coalesce(a.programme3_id, 0) = any (s.programme_ids))
              and not exists (select 1 from adm.scholarship_app x where x.scholarship_id = s.id and x.application_id = a.id and x.status <> 'withdrawn')), '[]'::jsonb),
    'mine', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', s.name, 'status', x.status, 'award_kind', x.award_kind, 'award_value', x.award_value, 'years', x.years,
              'renewal', x.renewal, 'reason', case when x.status = 'rejected' then x.reason end) order by x.id)
            from adm.scholarship_app x join adm.scholarship s on s.id = x.scholarship_id where x.application_id = a.id), '[]'::jsonb));
end $$;

create or replace function adm.portal_scholarship_apply(p_code text, p_token text, p_app bigint, p_scholarship bigint, p_statement text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare a adm.application := adm._my_app(p_code, p_token, p_app); s adm.scholarship;
begin
  select * into s from adm.scholarship where id = p_scholarship and org_id = a.org_id;
  if s.id is null or not adm._sch_open(s) then raise exception 'This scholarship is not open'; end if;
  return adm._sch_apply(s, a, p_statement, 'applicant');
end $$;

create or replace function adm.portal_scholarship_withdraw(p_code text, p_token text, p_app bigint, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare a adm.application := adm._my_app(p_code, p_token, p_app);
begin
  update adm.scholarship_app set status = 'withdrawn' where id = p_id and application_id = a.id and status in ('applied', 'shortlisted');
  if not found then raise exception 'This cannot be withdrawn now'; end if;
  perform adm._docs_refresh(a.id);
end $$;

-- ============================================================ 3. the office: add for someone, vote, award
create or replace function adm.scholarship_add(p_org uuid, p_scholarship bigint, p_app bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare s adm.scholarship; a adm.application;
begin
  if not (adm.has_role(p_org, 'counsellor') or adm.has_role(p_org, 'verifier')) or not adm._app_ok(p_org, p_app) then raise exception 'You cannot work on this application'; end if;
  select * into s from adm.scholarship where id = p_scholarship and org_id = p_org;
  if s.id is null or s.status = 'closed' then raise exception 'This scholarship is closed'; end if;
  select * into a from adm.application where id = p_app;
  return adm._sch_apply(s, a, 'Added by the office', 'office');
end $$;

create or replace function adm._sch_reviewer(p_org uuid, s adm.scholarship) returns boolean
language sql stable security definer set search_path = '' as $$
  select adm.has_role(p_org, 'head') or (adm.has_role(p_org, 'viewer') and auth.uid() = any (s.committee))
$$;

-- a committee member's vote: approve | reject, with a note (one vote each; voting again replaces it)
create or replace function adm.scholarship_vote(p_org uuid, p_id bigint, p_vote text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare x adm.scholarship_app; s adm.scholarship;
begin
  select * into x from adm.scholarship_app where id = p_id and org_id = p_org for update;
  select * into s from adm.scholarship where id = x.scholarship_id;
  if x.id is null or not adm._sch_reviewer(p_org, s) then raise exception 'Only the scholarship committee or an admissions head reviews'; end if;
  if p_vote not in ('approve', 'reject') then raise exception 'Choose approve or reject'; end if;
  if x.status not in ('applied', 'shortlisted') then raise exception 'This application is already decided'; end if;
  update adm.scholarship_app set status = 'shortlisted',
         votes = (select coalesce(jsonb_agg(v), '[]'::jsonb) from jsonb_array_elements(votes) v where v ->> 'by' <> auth.uid()::text)
                 || jsonb_build_object('by', auth.uid(), 'name', adm._actor_name(), 'vote', p_vote, 'note', left(btrim(coalesce(p_note, '')), 300), 'at', now())
   where id = x.id;
end $$;

-- the offer shows the awards (scholarship words, and the yearly amount as the concession when it is a fixed amount)
create or replace function adm._sch_offer_text(p_app bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'text', left(string_agg(s.name || ': ' || case when x.award_kind = 'percent' then trim(to_char(x.award_value, 'FM990.##')) || '% of the fee'
                                                   else 'Rs ' || to_char(x.award_value, 'FM99,99,99,990') end
                            || case when x.years > 1 then ' a year for ' || x.years || ' years' else '' end
                            || coalesce(' (renewal: ' || x.renewal || ')', ''), '; ' order by x.id), 200),
    'amount', sum(case when x.award_kind = 'amount' then x.award_value end)::int)
    from adm.scholarship_app x join adm.scholarship s on s.id = x.scholarship_id where x.application_id = p_app and x.status = 'awarded'
$$;

create or replace function adm._sch_offer_sync(p_app bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare t jsonb := adm._sch_offer_text(p_app);
begin
  perform set_config('adm.merge', 'on', true);
  update adm.offer set scholarship = t ->> 'text', concession = nullif(t ->> 'amount', '')::int
   where application_id = p_app and status in ('waiting_approval', 'offered', 'accepted');
  perform set_config('adm.merge', 'off', true);
end $$;

-- p: {decision: award | reject, award_kind, award_value, years, renewal, reason}
create or replace function adm.scholarship_decide(p_org uuid, p_id bigint, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare x adm.scholarship_app; s adm.scholarship; a adm.application; v_kind text; v_val numeric; v_years int; v_used numeric;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head awards scholarships'; end if;
  select * into x from adm.scholarship_app where id = p_id and org_id = p_org for update;
  if x.id is null then raise exception 'Unknown scholarship application'; end if;
  select * into s from adm.scholarship where id = x.scholarship_id for update;
  if x.status in ('withdrawn') then raise exception 'The applicant withdrew'; end if;
  if x.fin_app_id is not null then raise exception 'This award has already gone to Finance; change it there'; end if;
  if p ->> 'decision' = 'reject' then
    if char_length(btrim(coalesce(p ->> 'reason', ''))) < 3 then raise exception 'Say why'; end if;
    update adm.scholarship_app set status = 'rejected', reason = btrim(p ->> 'reason'), award_kind = null, award_value = null, years = null, decided_by = auth.uid(), decided_at = now() where id = x.id;
  elsif p ->> 'decision' = 'award' then
    v_kind := coalesce(nullif(p ->> 'award_kind', ''), s.award_kind); v_val := coalesce(nullif(p ->> 'award_value', '')::numeric, s.award_value);
    v_years := coalesce(nullif(p ->> 'years', '')::int, s.years);
    if v_kind = 'percent' and (v_val <= 0 or v_val > 100) then raise exception 'A percent is between 1 and 100'; end if;
    if x.status <> 'awarded' and s.seats is not null and (select count(*) from adm.scholarship_app y where y.scholarship_id = s.id and y.status = 'awarded') >= s.seats then
      raise exception 'All % places of this scholarship are awarded', s.seats;
    end if;
    if s.budget is not null and v_kind = 'amount' then
      select coalesce(sum(y.award_value * y.years), 0) into v_used from adm.scholarship_app y where y.scholarship_id = s.id and y.status = 'awarded' and y.award_kind = 'amount' and y.id <> x.id;
      if v_used + v_val * v_years > s.budget then raise exception 'This would go over the budget (Rs % left)', s.budget - v_used; end if;
    end if;
    update adm.scholarship_app set status = 'awarded', award_kind = v_kind, award_value = v_val, years = v_years, renewal = coalesce(nullif(btrim(p ->> 'renewal'), ''), s.renewal),
           reason = null, decided_by = auth.uid(), decided_at = now() where id = x.id;
  else raise exception 'Choose award or reject';
  end if;
  perform adm._sch_offer_sync(x.application_id);
  select * into a from adm.application where id = x.application_id;
  if a.lead_id is not null then
    insert into adm.activity (org_id, lead_id, by_id, by_name, kind, note)
    values (p_org, a.lead_id, auth.uid(), adm._actor_name(), 'system', left('Scholarship ' || s.name || ': ' || case when p ->> 'decision' = 'award' then 'awarded' else 'not awarded' end, 1000));
  end if;
  perform adm._log(p_org, 'approval', p ->> 'decision', 'scholarship_app', x.id::text, s.name);
end $$;

-- an offer made after the award carries it
create or replace function adm.offer_sch_fill() returns trigger language plpgsql security definer set search_path = '' as $$
declare t jsonb;
begin
  if new.scholarship is null and exists (select 1 from adm.scholarship_app x where x.application_id = new.application_id and x.status = 'awarded') then
    t := adm._sch_offer_text(new.application_id);
    new.scholarship := t ->> 'text';
    new.concession := coalesce(new.concession, nullif(t ->> 'amount', '')::int);
  end if;
  return new;
end $$;
drop trigger if exists offer_sch_fill on adm.offer;
create trigger offer_sch_fill before insert on adm.offer for each row execute function adm.offer_sch_fill();

-- the scheme's documents join the application's checklist (kind sch<id>_<n>), while the scholarship application is open or awarded
do $p$
declare d text := replace(pg_get_functiondef('adm._checklist(bigint)'::regprocedure), E'\r', '');
        f text := E'    union all\n    select r.kind, r.label, r.required, r.needs_original, 1, r.id\n';
        r text := E'    union all\n    select ''sch'' || s.id || ''_'' || (sd ->> ''n''), left(s.name || '': '' || (sd ->> ''label''), 120), coalesce((sd ->> ''required'')::boolean, true), false, 2, s.id * 10 + (sd ->> ''n'')::int\n      from a join adm.scholarship_app x on x.application_id = a.id and x.status in (''applied'', ''shortlisted'', ''awarded'')\n      join adm.scholarship s on s.id = x.scholarship_id cross join lateral jsonb_array_elements(s.docs) sd\n    union all\n    select r.kind, r.label, r.required, r.needs_original, 1, r.id\n';
        n int;
begin
  if position('adm.scholarship_app' in d) > 0 then return; end if;
  n := (length(d) - length(replace(d, f, ''))) / length(f);
  if n <> 1 then raise exception 'patch anchor for adm._checklist found % times', n; end if;
  execute replace(d, f, r);
end $p$;

-- ============================================================ 4. hand-off at admit: the awards go to Finance for the new student
create or replace function adm._sch_handoff(p_app bigint) returns integer
language plpgsql security definer set search_path = '' as $$
declare a adm.application; x record; v_fin uuid; v_school bigint; v_scheme bigint; v_fin_app bigint; v_fy text; n int := 0;
begin
  select * into a from adm.application where id = p_app;
  if a.student_id is null then return 0; end if;
  v_fin := adm._fin_org(a.org_id);
  select school_id into v_school from public.student where id = a.student_id;
  select substring(c.name from '^([0-9]{4}-[0-9]{2})') into v_fy from adm.cycle c where c.id = a.cycle_id;
  for x in select y.*, s.name s_name, s.kind s_kind from adm.scholarship_app y join adm.scholarship s on s.id = y.scholarship_id
            where y.application_id = a.id and y.status = 'awarded' and y.fin_app_id is null loop
    if v_fin is null or to_regclass('fin.scholarship_scheme') is null then
      update adm.scholarship_app set handoff_note = 'Kept here: Eternity Finance is not connected (or its link is off), so put it on the fee by hand' where id = x.id;
      continue;
    end if;
    select id into v_scheme from fin.scholarship_scheme where org_id = v_fin and lower(btrim(name)) = lower(btrim(x.s_name)) and coalesce(fy, '') = coalesce(v_fy, '') limit 1;
    if v_scheme is null then
      insert into fin.scholarship_scheme (org_id, name, kind, fy, amount_kind, amount, eligibility, status, created_by)
      values (v_fin, x.s_name, case x.s_kind when 'merit' then 'merit' when 'sports' then 'sports' when 'need' then 'need' when 'category' then 'need' else 'merit' end,
              v_fy, x.award_kind, x.award_value, 'Awarded at admission (Eternity Admissions)', 'open', null)
      returning id into v_scheme;
    end if;
    begin
      insert into fin.scholarship_application (org_id, scheme_id, campus_school_id, campus_student_id, applicant_name, admission_no, entered_by, statement, docs_verified, status, awarded, reason, decided_at)
      values (v_fin, v_scheme, v_school, a.student_id, coalesce(a.full_name, 'Student'), (select admission_no from public.student where id = a.student_id), null,
              left('Awarded at admission: ' || case when x.award_kind = 'percent' then x.award_value || '% of the fee' else 'Rs ' || x.award_value end
                   || case when x.years > 1 then ' a year for ' || x.years || ' years' else '' end || coalesce('. Renewal: ' || x.renewal, ''), 1000),
              true, case when x.award_kind = 'amount' then 'approved' else 'shortlisted' end, case when x.award_kind = 'amount' then x.award_value end,
              case when x.award_kind = 'percent' then 'Set the amount on the fee: ' || x.award_value || '% a year' end, case when x.award_kind = 'amount' then now() end)
      returning id into v_fin_app;
      update adm.scholarship_app set fin_app_id = v_fin_app, handoff_note = 'Sent to Finance at admission' where id = x.id;
      n := n + 1;
    exception when others then
      update adm.scholarship_app set handoff_note = left('Not sent to Finance: ' || sqlerrm, 300) where id = x.id;
    end;
  end loop;
  return n;
end $$;

create or replace function adm.application_sch_handoff() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.student_id is not null and old.student_id is null then perform adm._sch_handoff(new.id); end if;
  return null;
end $$;
drop trigger if exists application_sch_handoff on adm.application;
create trigger application_sch_handoff after update of student_id on adm.application for each row execute function adm.application_sch_handoff();

-- the office list for one scheme
create or replace function adm.scholarship_apps(p_org uuid, p_scholarship bigint)
returns table (id bigint, application_id bigint, app_no text, full_name text, programme text, last_exam_pct numeric, category text, statement text, rules_ok boolean,
               rules_failed text[], status text, votes jsonb, award_kind text, award_value numeric, years integer, renewal text, reason text, handoff_note text, docs_ok boolean)
language sql stable security definer set search_path = '' as $$
  select x.id, a.id, a.app_no, a.full_name, p.name, a.last_exam_pct, a.category, x.statement, x.rules_ok, x.rules_failed, x.status, x.votes, x.award_kind, x.award_value, x.years,
         x.renewal, x.reason, x.handoff_note, a.docs_ok
    from adm.scholarship_app x join adm.application a on a.id = x.application_id left join adm.programme p on p.id = a.programme1_id join adm.scholarship s on s.id = x.scholarship_id
   where x.scholarship_id = p_scholarship and x.org_id = p_org and (adm._sch_reviewer(p_org, s) or adm._app_ok(p_org, a.id))
   order by (x.status = 'applied') desc, a.last_exam_pct desc nulls last, a.full_name
$$;

create or replace function adm.scholarship_counts(p_org uuid) returns table (scholarship_id bigint, applied bigint, awarded bigint, committed numeric)
language sql stable security definer set search_path = '' as $$
  select x.scholarship_id, count(*) filter (where x.status in ('applied', 'shortlisted')), count(*) filter (where x.status = 'awarded'),
         sum(case when x.status = 'awarded' and x.award_kind = 'amount' then x.award_value * x.years end)
    from adm.scholarship_app x where x.org_id = p_org and adm.has_role(p_org, 'viewer') group by x.scholarship_id
$$;

alter table adm.scholarship enable row level security;
alter table adm.scholarship_app enable row level security;
drop policy if exists scholarship_read on adm.scholarship;
create policy scholarship_read on adm.scholarship for select to authenticated using (adm.has_role(org_id, 'viewer'));
revoke all on adm.scholarship, adm.scholarship_app from public, anon, authenticated;
grant select on adm.scholarship to authenticated;
grant all on adm.scholarship, adm.scholarship_app to service_role;
grant usage, select on all sequences in schema adm to authenticated, service_role;

revoke execute on all functions in schema adm from public, anon;
revoke execute on function adm._sch_failed(adm.scholarship, bigint), adm._sch_open(adm.scholarship), adm._sch_apply(adm.scholarship, adm.application, text, text),
  adm.portal_scholarships(text, text, bigint), adm.portal_scholarship_apply(text, text, bigint, bigint, text), adm.portal_scholarship_withdraw(text, text, bigint, bigint),
  adm._sch_reviewer(uuid, adm.scholarship), adm._sch_offer_text(bigint), adm._sch_offer_sync(bigint), adm.offer_sch_fill(), adm._sch_handoff(bigint), adm.application_sch_handoff() from authenticated;
grant execute on function adm.portal_scholarships(text, text, bigint), adm.portal_scholarship_apply(text, text, bigint, bigint, text), adm.portal_scholarship_withdraw(text, text, bigint, bigint) to service_role;
grant execute on function adm.save_scholarship(uuid, jsonb), adm.scholarship_add(uuid, bigint, bigint), adm.scholarship_vote(uuid, bigint, text, text), adm.scholarship_decide(uuid, bigint, jsonb),
  adm.scholarship_apps(uuid, bigint), adm.scholarship_counts(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;

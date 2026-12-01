-- Eternity Placement, package D (3 of 3): reports, outcomes, NIRF Graduation Outcomes and NAAC 5.2 supporting data.
--   plc.outcome              one row per student: placed | higher_studies | entrepreneur | none (with employer / institution detail).
--   plc.exam_qualification   NET, SLET, GATE, GMAT, CAT, GRE, JAM, IELTS, TOEFL, civil services, state government ... (NAAC 5.2.3).
--   plc.report_config        per org: placement % denominator switches and editable labels for the NIRF / NAAC tables.
--   plc.report_placement(org, batch)  KPIs, by programme / branch / campus / tier, funnel, companies, offer-to-join, one-offer check.
--   plc.report_unplaced, plc.report_recruiters, plc.report_drives.
--   plc.nirf_outcomes(org, year) and plc.naac_52(org, year): the outbound contract CampusTwin's NIRF/NAAC reports will call
--   ("placement data comes from the Placement product"). Supporting data only: verify against the current NIRF sheet and NAAC manual.
-- Rules: placed = an accepted or joined job offer / PPO, or an outcome 'placed'. Salary statistics use only accepted or joined offers
-- the office has verified (letter seen), one per student (the highest). Reports are set-based, one query per table.
-- Who: tpo_head, owner, viewer see the whole institution; a coordinator / faculty coordinator sees students in their scope only.
begin;

-- ============================================================ tables
create table if not exists plc.outcome (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  student_id   bigint not null,
  kind         text not null check (kind in ('placed', 'higher_studies', 'entrepreneur', 'none')),
  employer     text check (employer is null or char_length(employer) <= 200),      -- placed outside the cell / entrepreneur venture
  package_inr  numeric(14,2) check (package_inr is null or package_inr between 0 and 1e10),
  institution  text check (institution is null or char_length(institution) <= 200), -- higher studies
  programme_admitted text check (programme_admitted is null or char_length(programme_admitted) <= 150),
  detail       text check (detail is null or char_length(detail) <= 1000),
  verified     boolean not null default false,
  recorded_by  uuid,
  updated_at   timestamptz not null default now(),
  unique (org_id, student_id),
  unique (org_id, id),
  foreign key (org_id, student_id) references plc.student (org_id, id) on delete cascade
);
create index if not exists plc_outcome_kind on plc.outcome (org_id, kind);

create table if not exists plc.exam_qualification (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  student_id  bigint not null,
  exam        text not null check (exam in ('NET', 'SLET', 'GATE', 'GMAT', 'CAT', 'GRE', 'JAM', 'IELTS', 'TOEFL', 'Civil Services', 'State Government', 'Other')),
  exam_other  text check (exam_other is null or char_length(exam_other) <= 100),
  year        smallint not null check (year between 1990 and 2100),
  reg_number  text check (reg_number is null or char_length(reg_number) <= 60),
  verified    boolean not null default false,
  recorded_by uuid,
  created_at  timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, student_id) references plc.student (org_id, id) on delete cascade
);
create index if not exists plc_exam_q on plc.exam_qualification (org_id, year, exam);
create index if not exists plc_exam_q_student on plc.exam_qualification (org_id, student_id);

create table if not exists plc.report_config (
  org_id                  uuid primary key references core.organisation(id) on delete cascade,
  subtract_higher_studies boolean not null default true,    -- NIRF example: placed / (graduating - higher studies)
  exclude_opted_out       boolean not null default true,
  labels                  jsonb not null default '{}'::jsonb check (jsonb_typeof(labels) = 'object' and pg_column_size(labels) <= 4000),
  updated_by              uuid,
  updated_at              timestamptz not null default now()
);

alter table plc.outcome enable row level security;
alter table plc.exam_qualification enable row level security;
alter table plc.report_config enable row level security;
revoke all on plc.outcome, plc.exam_qualification, plc.report_config from public, anon;
grant select on plc.outcome, plc.exam_qualification, plc.report_config to authenticated;
drop policy if exists plc_outcome_read on plc.outcome;
create policy plc_outcome_read on plc.outcome for select to authenticated using (plc._stu_visible(org_id, student_id));
drop policy if exists plc_outcome_fence on plc.outcome;
create policy plc_outcome_fence on plc.outcome as restrictive for all to authenticated using (plc._stu_visible(org_id, student_id));
drop policy if exists plc_exam_q_read on plc.exam_qualification;
create policy plc_exam_q_read on plc.exam_qualification for select to authenticated using (plc._stu_visible(org_id, student_id));
drop policy if exists plc_exam_q_fence on plc.exam_qualification;
create policy plc_exam_q_fence on plc.exam_qualification as restrictive for all to authenticated using (plc._stu_visible(org_id, student_id));
drop policy if exists plc_report_config_read on plc.report_config;
create policy plc_report_config_read on plc.report_config for select to authenticated using (plc._d_office_read(org_id));
drop policy if exists plc_report_config_fence on plc.report_config;
create policy plc_report_config_fence on plc.report_config as restrictive for all to authenticated using (plc._d_office_read(org_id));

-- ============================================================ helpers
-- whole-institution report reader: owner, tpo_head, or an explicit viewer grant (coordinators are scoped)
create or replace function plc._d_report_all(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select plc.has_role(p_org, 'tpo_head') or plc.has_role(p_org, 'owner')
      or (plc.role(p_org) is not null and exists (select 1 from plc.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'viewer'))
$$;

-- the report population: students of the batch the caller may count (one scan; scope evaluated per row only for scoped callers)
create or replace function plc._d_pop(p_org uuid, p_batch integer)
returns table (id bigint, full_name text, roll_number text, campus text, department text, programme text, branch text, batch_year smallint, status text, gender text)
language plpgsql stable security definer set search_path = '' as $$
declare svc boolean := coalesce(auth.role(), '') = 'service_role'; all_ boolean := svc or plc._d_report_all(p_org);
begin
  -- office roles, or the service role (the outbound contract other products call)
  if not svc and plc.role(p_org) is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  return query select s.id, s.full_name, s.roll_number, s.campus, s.department, s.programme, s.branch, s.batch_year, s.status, s.gender
    from plc.student s
   where s.org_id = p_org and (p_batch is null or s.batch_year = p_batch)
     and (all_ or plc._stu_scope_ok(p_org, s.campus, s.department, s.programme));
end $$;

-- one row per student of the population: placed?, best accepted CTC, best verified CTC, company, outcome
create or replace function plc._d_student_outcomes(p_org uuid, p_batch integer)
returns table (id bigint, full_name text, roll_number text, campus text, department text, programme text, branch text, status text, gender text,
  placed boolean, higher_studies boolean, entrepreneur boolean, offers integer, accepted integer, best_ctc numeric, best_verified_ctc numeric,
  best_company text, best_offer_id bigint, tier text)
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb := plc._d_full((plc.active_policy(p_org)).rules);
begin
  return query
  with p as (select * from plc._d_pop(p_org, p_batch)),
  o as (
    select o.student_id,
           count(*)::int offers,
           count(*) filter (where o.status in ('accepted', 'joined') and o.kind in ('offer', 'ppo'))::int accepted,
           max(o.ctc_total) filter (where o.status in ('accepted', 'joined') and o.kind in ('offer', 'ppo')) best,
           max(o.ctc_total) filter (where o.status in ('accepted', 'joined') and o.kind in ('offer', 'ppo') and o.verified_at is not null) best_v,
           (array_agg(o.id order by o.ctc_total desc nulls last, o.id) filter (where o.status in ('accepted', 'joined') and o.kind in ('offer', 'ppo')))[1] best_id
      from plc.offer o join p on p.id = o.student_id
     where o.org_id = p_org and o.kind <> 'internship'
     group by o.student_id)
  select p.id, p.full_name, p.roll_number, p.campus, p.department, p.programme, p.branch, p.status, p.gender,
         coalesce(o.accepted, 0) > 0 or coalesce(oc.kind = 'placed', false), coalesce(oc.kind = 'higher_studies', false) and coalesce(o.accepted, 0) = 0,
         coalesce(oc.kind = 'entrepreneur', false), coalesce(o.offers, 0), coalesce(o.accepted, 0), coalesce(o.best, oc.package_inr),
         coalesce(o.best_v, case when oc.kind = 'placed' and oc.verified then oc.package_inr end),
         coalesce(c.name, case when oc.kind = 'placed' then oc.employer end), o.best_id,
         case when coalesce(o.accepted, 0) > 0 or oc.kind = 'placed' then plc.policy_tier(r, coalesce(o.best, oc.package_inr)) end
    from p
    left join o on o.student_id = p.id
    left join plc.offer bo on bo.id = o.best_id
    left join plc.company c on c.id = bo.company_id
    left join plc.outcome oc on oc.org_id = p_org and oc.student_id = p.id;
end $$;

create or replace function plc._d_cfg(p_org uuid) returns plc.report_config
language sql stable security definer set search_path = '' as $$
  select coalesce((select c from plc.report_config c where c.org_id = p_org), row(p_org, true, true, '{}'::jsonb, null, now())::plc.report_config)
$$;

-- ============================================================ writes
create or replace function plc.save_outcome(p_org uuid, p_student bigint, p_kind text, p_employer text default null, p_package numeric default null,
  p_institution text default null, p_programme_admitted text default null, p_detail text default null, p_verified boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from plc.student s where s.org_id = p_org and s.id = p_student and plc._stu_scope_ok(p_org, s.campus, s.department, s.programme))
     or not (plc._d_office_write(p_org) or plc.has_role(p_org, 'faculty_coordinator')) then raise exception 'Not allowed' using errcode = '42501'; end if;
  perform plc._d_writable(p_org);
  if p_kind is null then delete from plc.outcome where org_id = p_org and student_id = p_student; return; end if;
  if p_kind not in ('placed', 'higher_studies', 'entrepreneur', 'none') then raise exception 'Unknown outcome' using errcode = '22023'; end if;
  insert into plc.outcome (org_id, student_id, kind, employer, package_inr, institution, programme_admitted, detail, verified, recorded_by)
  values (p_org, p_student, p_kind, nullif(btrim(coalesce(p_employer, '')), ''), p_package, nullif(btrim(coalesce(p_institution, '')), ''),
          nullif(btrim(coalesce(p_programme_admitted, '')), ''), nullif(btrim(coalesce(p_detail, '')), ''), coalesce(p_verified, false), auth.uid())
  on conflict (org_id, student_id) do update set kind = excluded.kind, employer = excluded.employer, package_inr = excluded.package_inr,
     institution = excluded.institution, programme_admitted = excluded.programme_admitted, detail = excluded.detail, verified = excluded.verified,
     recorded_by = excluded.recorded_by, updated_at = now();
end $$;

create or replace function plc.save_exam_qualification(p_org uuid, p_student bigint, p_exam text, p_exam_other text, p_year integer, p_reg text, p_verified boolean default false)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not exists (select 1 from plc.student s where s.org_id = p_org and s.id = p_student and plc._stu_scope_ok(p_org, s.campus, s.department, s.programme))
     or not (plc._d_office_write(p_org) or plc.has_role(p_org, 'faculty_coordinator')) then raise exception 'Not allowed' using errcode = '42501'; end if;
  perform plc._d_writable(p_org);
  insert into plc.exam_qualification (org_id, student_id, exam, exam_other, year, reg_number, verified, recorded_by)
  values (p_org, p_student, p_exam, case when p_exam = 'Other' then nullif(btrim(coalesce(p_exam_other, '')), '') end, p_year,
          nullif(btrim(coalesce(p_reg, '')), ''), coalesce(p_verified, false), auth.uid()) returning id into v_id;
  return v_id;
end $$;

create or replace function plc.delete_exam_qualification(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare q plc.exam_qualification;
begin
  select * into q from plc.exam_qualification where id = p_id;
  if q.id is null or not exists (select 1 from plc.student s where s.org_id = q.org_id and s.id = q.student_id and plc._stu_scope_ok(q.org_id, s.campus, s.department, s.programme))
     or not (plc._d_office_write(q.org_id) or plc.has_role(q.org_id, 'faculty_coordinator')) then raise exception 'Not allowed' using errcode = '42501'; end if;
  perform plc._d_writable(q.org_id);
  delete from plc.exam_qualification where id = q.id;
end $$;

create or replace function plc.save_report_config(p_org uuid, p_subtract_higher boolean, p_exclude_opted_out boolean, p_labels jsonb default null)
returns void language plpgsql security definer set search_path = '' as $$
declare k text;
begin
  if not plc._d_head(p_org) then raise exception 'Only the TPO head can change report settings' using errcode = '42501'; end if;
  perform plc._d_writable(p_org);
  if p_labels is not null then
    if jsonb_typeof(p_labels) <> 'object' then raise exception 'Labels not valid' using errcode = '22023'; end if;
    for k in select jsonb_object_keys(p_labels) loop
      if k !~ '^[a-z0-9_]{1,40}$' or jsonb_typeof(p_labels->k) <> 'string' or char_length(p_labels->>k) > 200 then raise exception 'Label % not valid', k using errcode = '22023'; end if;
    end loop;
  end if;
  insert into plc.report_config (org_id, subtract_higher_studies, exclude_opted_out, labels, updated_by)
  values (p_org, coalesce(p_subtract_higher, true), coalesce(p_exclude_opted_out, true), coalesce(jsonb_strip_nulls(p_labels), '{}'::jsonb), auth.uid())
  on conflict (org_id) do update set subtract_higher_studies = excluded.subtract_higher_studies, exclude_opted_out = excluded.exclude_opted_out,
     labels = case when p_labels is null then plc.report_config.labels else excluded.labels end, updated_by = excluded.updated_by, updated_at = now();
end $$;

-- ============================================================ reports
-- placement % for a group: placed / (graduating - higher studies (switch) - opted out (switch))
create or replace function plc._d_pct(p_placed bigint, p_total bigint, p_higher bigint, p_opted bigint, p_cfg plc.report_config) returns numeric
language sql immutable set search_path = '' as $$
  select case when d > 0 then round(100.0 * p_placed / d, 1) end
    from (select p_total - case when p_cfg.subtract_higher_studies then p_higher else 0 end - case when p_cfg.exclude_opted_out then p_opted else 0 end as d) x
$$;

create or replace function plc.report_placement(p_org uuid, p_batch integer default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare cfg plc.report_config := plc._d_cfg(p_org); res jsonb; funnel jsonb := null; maxo int := coalesce((plc._d_full((plc.active_policy(p_org)).rules)->>'max_offers')::int, 1);
begin
  if plc.role(p_org) is null and coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not allowed' using errcode = '42501'; end if;
  create temp table if not exists _d_so on commit drop as select * from plc._d_student_outcomes(p_org, p_batch) limit 0;
  delete from _d_so where true;
  insert into _d_so select * from plc._d_student_outcomes(p_org, p_batch);

  with g as (select 'k'::text grp, null::text k, * from _d_so),
  agg as (
    select grp, k, count(*) n, count(*) filter (where placed) placed, count(*) filter (where higher_studies) higher,
           count(*) filter (where status = 'opted_out' and not placed and not higher_studies) opted, count(*) filter (where entrepreneur) entre,
           percentile_cont(0.5) within group (order by best_verified_ctc) filter (where placed and best_verified_ctc is not null) med,
           avg(best_verified_ctc) filter (where placed) mean, max(best_verified_ctc) filter (where placed) mx, min(best_verified_ctc) filter (where placed) mn,
           count(best_verified_ctc) filter (where placed) salaries
      from (select 'programme' grp, coalesce(programme, 'Not set') k, s.* from _d_so s
            union all select 'branch', coalesce(branch, 'Not set'), s.* from _d_so s
            union all select 'campus', coalesce(campus, 'Not set'), s.* from _d_so s
            union all select 'all', 'All', s.* from _d_so s) x
     group by grp, k)
  select jsonb_build_object(
    'batch', p_batch,
    'config', jsonb_build_object('subtract_higher_studies', cfg.subtract_higher_studies, 'exclude_opted_out', cfg.exclude_opted_out, 'max_offers', maxo),
    'total', (select to_jsonb(a) - 'grp' - 'k' || jsonb_build_object('pct', plc._d_pct(a.placed, a.n, a.higher, a.opted, cfg)) from agg a where grp = 'all'),
    'by_programme', coalesce((select jsonb_agg(to_jsonb(a) - 'grp' || jsonb_build_object('pct', plc._d_pct(a.placed, a.n, a.higher, a.opted, cfg)) order by a.k) from agg a where grp = 'programme'), '[]'),
    'by_branch', coalesce((select jsonb_agg(to_jsonb(a) - 'grp' || jsonb_build_object('pct', plc._d_pct(a.placed, a.n, a.higher, a.opted, cfg)) order by a.k) from agg a where grp = 'branch'), '[]'),
    'by_campus', coalesce((select jsonb_agg(to_jsonb(a) - 'grp' || jsonb_build_object('pct', plc._d_pct(a.placed, a.n, a.higher, a.opted, cfg)) order by a.k) from agg a where grp = 'campus'), '[]'),
    'by_tier', coalesce((select jsonb_agg(jsonb_build_object('k', t.tier, 'n', t.n) order by t.tier) from (select tier, count(*) n from _d_so where placed group by tier) t), '[]'),
    'status', coalesce((select jsonb_object_agg(st.status, st.n) from (select status, count(*) n from _d_so group by status) st), '{}'),
    'one_offer_exceptions', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', full_name, 'roll', roll_number, 'accepted', accepted)) from (select * from _d_so where accepted > maxo order by full_name limit 50) e), '[]'),
    'one_offer_exception_count', (select count(*) from _d_so where accepted > maxo))
    into res from (select 1) one;

  -- offers: issued, accepted, joined, reneged; companies hiring
  res := res || (select jsonb_build_object(
      'offers', jsonb_build_object('issued', count(*), 'accepted', count(*) filter (where o.status in ('accepted', 'joined', 'reneged')),
         'joined', count(*) filter (where o.status = 'joined'), 'reneged', count(*) filter (where o.status = 'reneged'),
         'declined', count(*) filter (where o.status = 'declined'), 'pending', count(*) filter (where o.status = 'issued'),
         'ppo', count(*) filter (where o.kind = 'ppo'), 'internships', count(*) filter (where o.kind = 'internship'),
         'unverified_accepted', count(*) filter (where o.status in ('accepted', 'joined') and o.verified_at is null and o.kind <> 'internship')),
      'companies', coalesce((select jsonb_agg(x order by (x->>'hires')::int desc, x->>'company') from (
          select jsonb_build_object('company', c.name, 'offers', count(*), 'hires', count(*) filter (where o2.status in ('accepted', 'joined')),
                 'joined', count(*) filter (where o2.status = 'joined'),
                 'median_ctc', percentile_cont(0.5) within group (order by o2.ctc_total) filter (where o2.status in ('accepted', 'joined') and o2.verified_at is not null)) x
            from plc.offer o2 join _d_so s2 on s2.id = o2.student_id join plc.company c on c.id = o2.company_id
           where o2.org_id = p_org and o2.kind <> 'internship' group by c.name order by count(*) filter (where o2.status in ('accepted', 'joined')) desc limit 100) y), '[]'))
    from plc.offer o join _d_so s on s.id = o.student_id where o.org_id = p_org);

  -- funnel from package C's applications when present: registered, shortlisted, offered, placed (students, not applications)
  if to_regclass('plc.application') is not null then
    begin
      execute $f$ select jsonb_build_object(
          'students', (select count(*) from _d_so),
          'registered', count(distinct a.student_id),
          'shortlisted', count(distinct a.student_id) filter (where a.status in ('shortlisted', 'offered', 'joined')),
          'offered', (select count(distinct o.student_id) from plc.offer o join _d_so s on s.id = o.student_id where o.org_id = $1 and o.kind <> 'internship'),
          'placed', (select count(*) from _d_so where placed))
        from plc.application a join _d_so s on s.id = a.student_id where a.org_id = $1 $f$ into funnel using p_org;
    exception when others then funnel := null;
    end;
  end if;
  return res || jsonb_build_object('funnel', funnel);
end $$;

create or replace function plc.report_unplaced(p_org uuid, p_batch integer default null, p_limit integer default 200)
returns table (id bigint, full_name text, roll_number text, programme text, branch text, status text, offers integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  return query select s.id, s.full_name, s.roll_number, s.programme, s.branch, s.status, s.offers
    from plc._d_student_outcomes(p_org, p_batch) s
   where not s.placed and not s.higher_studies and not s.entrepreneur and s.status in ('active', 'graduated')
   order by s.programme nulls last, s.full_name limit greatest(1, least(coalesce(p_limit, 200), 1000));
end $$;

-- repeat recruiters: companies by academic year (June to May) of their offers
create or replace function plc.report_recruiters(p_org uuid, p_years integer default 5) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare res jsonb; y0 int := extract(year from (now() at time zone 'Asia/Kolkata')::date - interval '5 months')::int;
begin
  if not plc._d_report_all(p_org) and not plc._d_office_write(p_org) then raise exception 'Not allowed' using errcode = '42501'; end if;
  with o as (
    select c.name company, extract(year from o.offered_on - interval '5 months')::int ay, o.status
      from plc.offer o join plc.company c on c.id = o.company_id
     where o.org_id = p_org and o.kind <> 'internship' and o.offered_on >= make_date(y0 - greatest(1, least(coalesce(p_years, 5), 10)) + 1, 6, 1)),
  g as (select company, count(distinct ay) years, jsonb_object_agg(ay::text, n) by_year, sum(n) offers
          from (select company, ay, count(*) n from o group by company, ay) z group by company)
  select jsonb_build_object('years', (select jsonb_agg(y order by y) from generate_series(y0 - greatest(1, least(coalesce(p_years, 5), 10)) + 1, y0) y),
     'rows', coalesce(jsonb_agg(jsonb_build_object('company', company, 'years', years, 'by_year', by_year, 'offers', offers) order by years desc, offers desc, company), '[]'))
    into res from (select * from g order by years desc, offers desc limit 200) g2;
  return res;
end $$;

-- drive-wise: registrations, shortlisted, offers, hires (package C's drive/job/application; empty until they exist)
create or replace function plc.report_drives(p_org uuid, p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare res jsonb;
begin
  if not plc._d_report_all(p_org) and not plc._d_office_write(p_org) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if to_regclass('plc.drive') is null or to_regclass('plc.application') is null or to_regclass('plc.job') is null then return '[]'::jsonb; end if;
  execute $q$
    select coalesce(jsonb_agg(r order by r->>'starts' desc nulls last), '[]'::jsonb) from (
      select jsonb_build_object('drive_id', d.id, 'title', coalesce(d.title, c.name), 'company', c.name, 'status', d.status,
               'starts', d.starts_on, 'registered', count(distinct a.id), 'shortlisted', count(distinct a.id) filter (where a.status in ('shortlisted', 'offered', 'joined')),
               'offers', count(distinct o.id), 'hires', count(distinct o.id) filter (where o.status in ('accepted', 'joined'))) r
        from plc.drive d join plc.company c on c.org_id = d.org_id and c.id = d.company_id
        left join plc.job j on j.org_id = d.org_id and j.drive_id = d.id
        left join plc.application a on a.org_id = d.org_id and a.job_id = j.id
        left join plc.offer o on o.org_id = d.org_id and o.application_id = a.id
       where d.org_id = $1 and ($2::date is null or d.starts_on >= $2) and ($3::date is null or d.starts_on <= $3)
       group by d.id, c.name order by d.starts_on desc nulls last limit 300) x $q$
    into res using p_org, p_from, p_to;
  return res;
end $$;

-- ============================================================ NIRF Graduation Outcomes (outbound contract)
-- p_year = the graduating batch (batch_year). By programme: graduating, placed, higher studies, median salary of placed graduates (Rs,
-- verified offers only), placement %. Supporting data: confirm columns against the current NIRF data capture sheet.
create or replace function plc.nirf_outcomes(p_org uuid, p_year integer)
returns table (programme text, graduating bigint, placed bigint, higher_studies bigint, entrepreneurs bigint, median_salary numeric,
  salaries_counted bigint, placement_pct numeric)
language plpgsql stable security definer set search_path = '' as $$
declare cfg plc.report_config := plc._d_cfg(p_org);
begin
  if p_year is null then raise exception 'Give the graduating year' using errcode = '22023'; end if;
  return query
    select coalesce(s.programme, 'Not set'), count(*), count(*) filter (where s.placed), count(*) filter (where s.higher_studies),
           count(*) filter (where s.entrepreneur),
           round((percentile_cont(0.5) within group (order by s.best_verified_ctc) filter (where s.placed and s.best_verified_ctc is not null))::numeric, 0),
           count(s.best_verified_ctc) filter (where s.placed),
           plc._d_pct(count(*) filter (where s.placed), count(*), count(*) filter (where s.higher_studies), count(*) filter (where s.status = 'opted_out' and not s.placed and not s.higher_studies), cfg)
      from plc._d_student_outcomes(p_org, p_year) s
     group by 1 order by 1;
end $$;

-- ============================================================ NAAC 5.2 student progression (outbound contract)
-- 5.2.1 placed students (name, programme, employer, package), 5.2.2 progression to higher education (institution, programme admitted),
-- 5.2.3 students qualifying in state / national / international examinations in that year. p_year = graduating batch for 5.2.1/5.2.2,
-- exam year for 5.2.3. Lists name students: the call is logged as an access event.
create or replace function plc.naac_52(p_org uuid, p_year integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare res jsonb; cfg plc.report_config := plc._d_cfg(p_org); all_ boolean;
begin
  if p_year is null then raise exception 'Give the year' using errcode = '22023'; end if;
  all_ := coalesce(auth.role(), '') = 'service_role' or plc._d_report_all(p_org);
  with s as (select * from plc._d_student_outcomes(p_org, p_year))
  select jsonb_build_object(
    'year', p_year, 'labels', cfg.labels,
    'outgoing', (select count(*) from s),
    'placed', coalesce((select jsonb_agg(jsonb_build_object('name', s.full_name, 'roll', s.roll_number, 'programme', s.programme, 'employer', s.best_company,
                  'package', s.best_ctc, 'verified', s.best_verified_ctc is not null) order by s.programme, s.full_name) from s where s.placed), '[]'),
    'higher_studies', coalesce((select jsonb_agg(jsonb_build_object('name', s.full_name, 'roll', s.roll_number, 'programme', s.programme,
                  'institution', oc.institution, 'programme_admitted', oc.programme_admitted, 'verified', oc.verified) order by s.programme, s.full_name)
                  from s join plc.outcome oc on oc.org_id = p_org and oc.student_id = s.id where s.higher_studies), '[]'),
    'by_programme', coalesce((select jsonb_agg(jsonb_build_object('programme', coalesce(programme, 'Not set'), 'outgoing', n, 'placed', pl, 'higher_studies', hs) order by programme)
                  from (select programme, count(*) n, count(*) filter (where placed) pl, count(*) filter (where higher_studies) hs from s group by programme) z), '[]'),
    'exams', coalesce((select jsonb_agg(jsonb_build_object('name', st.full_name, 'roll', st.roll_number, 'programme', st.programme,
                  'exam', case when q.exam = 'Other' then coalesce(q.exam_other, 'Other') else q.exam end, 'reg_number', q.reg_number, 'verified', q.verified)
                  order by q.exam, st.full_name)
                  from plc.exam_qualification q join plc.student st on st.id = q.student_id
                 where q.org_id = p_org and q.year = p_year and (all_ or plc._stu_scope_ok(p_org, st.campus, st.department, st.programme))), '[]'),
    'exam_counts', coalesce((select jsonb_object_agg(e, n) from (select q.exam e, count(distinct q.student_id) n from plc.exam_qualification q
                  join plc.student st on st.id = q.student_id
                 where q.org_id = p_org and q.year = p_year and (all_ or plc._stu_scope_ok(p_org, st.campus, st.department, st.programme)) group by q.exam) z), '{}'))
    into res;
  if coalesce(auth.role(), '') = 'service_role' then
    perform plc._access_system(p_org, 'export', 'naac_52', p_year::text, 'NAAC 5.2 student lists ' || p_year || ' (service)');
  else
    perform plc.log_access(p_org, 'export', 'naac_52:' || p_year, 'NAAC 5.2 student lists ' || p_year);
  end if;
  return res;
end $$;

-- ============================================================ grants
revoke all on function plc._d_report_all(uuid), plc._d_pop(uuid, integer), plc._d_student_outcomes(uuid, integer), plc._d_cfg(uuid),
  plc._d_pct(bigint, bigint, bigint, bigint, plc.report_config) from public, anon, authenticated;
revoke all on function plc.save_outcome(uuid, bigint, text, text, numeric, text, text, text, boolean),
  plc.save_exam_qualification(uuid, bigint, text, text, integer, text, boolean), plc.delete_exam_qualification(bigint),
  plc.save_report_config(uuid, boolean, boolean, jsonb), plc.report_placement(uuid, integer), plc.report_unplaced(uuid, integer, integer),
  plc.report_recruiters(uuid, integer), plc.report_drives(uuid, date, date), plc.nirf_outcomes(uuid, integer), plc.naac_52(uuid, integer) from public, anon;
grant execute on function plc.save_outcome(uuid, bigint, text, text, numeric, text, text, text, boolean),
  plc.save_exam_qualification(uuid, bigint, text, text, integer, text, boolean), plc.delete_exam_qualification(bigint),
  plc.save_report_config(uuid, boolean, boolean, jsonb), plc.report_placement(uuid, integer), plc.report_unplaced(uuid, integer, integer),
  plc.report_recruiters(uuid, integer), plc.report_drives(uuid, date, date), plc.nirf_outcomes(uuid, integer), plc.naac_52(uuid, integer) to authenticated;
grant execute on function plc.nirf_outcomes(uuid, integer), plc.naac_52(uuid, integer), plc.report_placement(uuid, integer) to service_role;

notify pgrst, 'reload schema';
commit;

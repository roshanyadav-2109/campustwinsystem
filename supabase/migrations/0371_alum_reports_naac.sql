-- 0371: Eternity Alumni, package E (2/5): reports and the accreditation / ranking helpers (read-only on top of every table).
--   alum.association_detail   the registered alumni association (name, registration number, year, society act)
--   alum.contribution         contributions in cash, in kind or other, with a proof link, per financial year
--   alum.naac_band            effective-dated bands for "alumni contribution" (editable, marked unverified until the office confirms them)
--   alum.report_overview / report_employment / report_engagement / report_giving / report_chapters
--   alum.naac_54 (association, meetings, contribution by year with proofs, feedback summary, lectures)   alum.nirf_helper (graduates, higher studies, employed)
-- Supporting data only: the pages say "for your submission" and never claim compliance. Wording and bands differ by cycle and come from
-- institution pages, not the official manual; the office confirms them. Financial year = April to March (fy = the year it starts).
-- Idempotent. Needs 0370.
begin;

create temp table _e_before on commit drop as select oid from pg_proc where pronamespace = 'alum'::regnamespace;

create table if not exists alum.association_detail (
  org_id        uuid primary key references core.organisation(id) on delete cascade,
  name          text check (name is null or char_length(name) <= 160),
  reg_no        text check (reg_no is null or char_length(reg_no) <= 80),
  reg_year      integer check (reg_year is null or reg_year between 1800 and 2100),
  act           text check (act is null or char_length(act) <= 160),
  registered_on date,
  address       text check (address is null or char_length(address) <= 400),
  note          text check (note is null or char_length(note) <= 1000),
  updated_at    timestamptz not null default now()
);
create table if not exists alum.contribution (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  kind        text not null default 'cash' check (kind in ('cash', 'in_kind', 'other')),
  description text not null check (char_length(btrim(description)) between 1 and 300),
  amount      numeric(14, 2) not null check (amount >= 0 and amount < 100000000000),
  fy          integer not null check (fy between 1990 and 2100),
  member_id   bigint references alum.member(id) on delete set null,
  proof_url   text check (proof_url is null or (proof_url ~ '^https://' and char_length(proof_url) <= 500)),
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists alum_contribution_fy on alum.contribution (org_id, fy);
create table if not exists alum.naac_band (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  metric         text not null default '5.4.2' check (char_length(metric) <= 20),
  label          text not null check (char_length(btrim(label)) between 1 and 60),
  lo_lakhs       numeric(12, 2) not null check (lo_lakhs >= 0),
  hi_lakhs       numeric(12, 2),
  effective_from date not null default current_date,
  source_note    text check (source_note is null or char_length(source_note) <= 300),
  verified       boolean not null default false,
  check (hi_lakhs is null or hi_lakhs > lo_lakhs)
);
create index if not exists alum_naac_band_org on alum.naac_band (org_id, metric, effective_from);

alter table alum.association_detail enable row level security; alter table alum.contribution enable row level security; alter table alum.naac_band enable row level security;
drop policy if exists assoc_read on alum.association_detail; create policy assoc_read on alum.association_detail for select to authenticated using (alum.is_office(org_id));
drop policy if exists contribution_read on alum.contribution; create policy contribution_read on alum.contribution for select to authenticated using (alum.is_office(org_id));
drop policy if exists contribution_write on alum.contribution; create policy contribution_write on alum.contribution for all to authenticated using (alum._office(org_id)) with check (alum._office(org_id));
drop policy if exists band_read on alum.naac_band; create policy band_read on alum.naac_band for select to authenticated using (alum.is_office(org_id));
revoke all on alum.association_detail, alum.contribution, alum.naac_band from public, anon, authenticated;
grant select on alum.association_detail, alum.naac_band to authenticated;
grant select, insert, update, delete on alum.contribution to authenticated;
grant all on alum.association_detail, alum.contribution, alum.naac_band to service_role;
grant execute on function alum._office(uuid) to authenticated;

create or replace function alum._fy_of(d date) returns integer language sql immutable set search_path = '' as $$
  select (extract(year from d)::int - case when extract(month from d) < 4 then 1 else 0 end)
$$;

create or replace function alum.association_save(p_org uuid, p_name text, p_reg_no text, p_reg_year integer, p_act text, p_on date, p_address text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not alum.has_role(p_org, 'office_admin') then raise exception 'Only the office can edit association details'; end if;
  insert into alum.association_detail (org_id, name, reg_no, reg_year, act, registered_on, address, note)
  values (p_org, nullif(btrim(p_name), ''), nullif(btrim(p_reg_no), ''), p_reg_year, nullif(btrim(p_act), ''), p_on, nullif(btrim(p_address), ''), nullif(btrim(p_note), ''))
  on conflict (org_id) do update set name = excluded.name, reg_no = excluded.reg_no, reg_year = excluded.reg_year, act = excluded.act, registered_on = excluded.registered_on,
    address = excluded.address, note = excluded.note, updated_at = now();
end $$;

-- The bands the office usually sees in submissions, added only on request and marked unverified.
create or replace function alum.naac_bands_defaults(p_org uuid) returns integer
language plpgsql security definer set search_path = '' as $$
begin
  if not alum.has_role(p_org, 'office_admin') then raise exception 'Only the office can edit bands'; end if;
  if exists (select 1 from alum.naac_band where org_id = p_org) then raise exception 'Bands already exist; edit them instead'; end if;
  insert into alum.naac_band (org_id, label, lo_lakhs, hi_lakhs, source_note) values
    (p_org, '5 to 20 lakh', 5, 20, 'Common five-year bands on institution pages; confirm with the current manual'),
    (p_org, '20 to 50 lakh', 20, 50, 'Common five-year bands on institution pages; confirm with the current manual'),
    (p_org, '50 to 100 lakh', 50, 100, 'Common five-year bands on institution pages; confirm with the current manual'),
    (p_org, 'More than 100 lakh', 100, null, 'Common five-year bands on institution pages; confirm with the current manual');
  return 4;
end $$;
create or replace function alum.naac_band_save(p_org uuid, p_id bigint, p_label text, p_lo numeric, p_hi numeric, p_from date, p_verified boolean) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not alum.has_role(p_org, 'office_admin') then raise exception 'Only the office can edit bands'; end if;
  if p_id is null then
    insert into alum.naac_band (org_id, label, lo_lakhs, hi_lakhs, effective_from, verified) values (p_org, btrim(p_label), p_lo, p_hi, coalesce(p_from, current_date), coalesce(p_verified, false)) returning id into v_id;
  else
    update alum.naac_band set label = btrim(p_label), lo_lakhs = p_lo, hi_lakhs = p_hi, effective_from = coalesce(p_from, effective_from), verified = coalesce(p_verified, verified)
     where org_id = p_org and id = p_id returning id into v_id;
    if v_id is null then raise exception 'Band not found'; end if;
  end if;
  return v_id;
end $$;
create or replace function alum.naac_band_delete(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not alum.has_role(p_org, 'office_admin') then raise exception 'Only the office can edit bands'; end if;
  delete from alum.naac_band where org_id = p_org and id = p_id;
end $$;

-- ------------------------------------------------------------------ reports (any office role may read; counts only)
create or replace function alum.report_overview(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_out jsonb;
begin
  if not alum.has_role(p_org, 'viewer') then raise exception 'Only office staff can read reports'; end if;
  with m as (select * from alum.member x where x.org_id = p_org and x.merged_into is null and x.kind = 'alumnus')
  select jsonb_build_object(
    'total', (select count(*) from m), 'verified', (select count(*) from m where status = 'verified'),
    'pending', (select count(*) from m where status = 'pending'), 'rejected', (select count(*) from m where status = 'rejected'),
    'verified_pct', (select case when count(*) > 0 then round(100.0 * count(*) filter (where status = 'verified') / count(*), 1) end from m),
    'by_batch', coalesce((select jsonb_agg(jsonb_build_object('k', k, 'n', n, 'verified', v) order by k desc) from (select batch_year::text k, count(*) n, count(*) filter (where status = 'verified') v from m where batch_year is not null group by 1) z), '[]'),
    'by_programme', coalesce((select jsonb_agg(jsonb_build_object('k', k, 'n', n, 'verified', v) order by n desc) from (select programme k, count(*) n, count(*) filter (where status = 'verified') v from m where programme is not null group by 1) z), '[]'),
    'by_campus', coalesce((select jsonb_agg(jsonb_build_object('k', k, 'n', n, 'verified', v) order by n desc) from (select campus k, count(*) n, count(*) filter (where status = 'verified') v from m where campus is not null group by 1) z), '[]'),
    'by_country', coalesce((select jsonb_agg(jsonb_build_object('k', k, 'n', n, 'verified', v) order by n desc) from (select country k, count(*) n, count(*) filter (where status = 'verified') v from m where country is not null group by 1) z), '[]'))
  into v_out;
  return v_out;
end $$;

create or replace function alum.report_employment(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_out jsonb; v_tracer bigint;
begin
  if not alum.has_role(p_org, 'viewer') then raise exception 'Only office staff can read reports'; end if;
  select s.id into v_tracer from alum.survey s where s.org_id = p_org and s.kind = 'tracer' order by s.created_at desc limit 1;
  with m as (
    select x.id, x.batch_year,
           (x.company is not null or exists (select 1 from alum.career c where c.member_id = x.id and c.is_current)) as employed,
           (x.higher_studies is not null or exists (select 1 from alum.study s where s.member_id = x.id)) as studying
      from alum.member x where x.org_id = p_org and x.status = 'verified' and x.merged_into is null and x.kind = 'alumnus')
  select jsonb_build_object(
    'verified', (select count(*) from m), 'employed', (select count(*) from m where employed), 'higher_studies', (select count(*) from m where studying),
    'unknown', (select count(*) from m where not employed and not studying),
    'by_batch', coalesce((select jsonb_agg(jsonb_build_object('k', k, 'n', n, 'employed', e, 'higher_studies', h, 'unknown', u) order by k desc)
                            from (select batch_year::text k, count(*) n, count(*) filter (where employed) e, count(*) filter (where studying) h, count(*) filter (where not employed and not studying) u
                                    from m where batch_year is not null group by 1) z), '[]'),
    'tracer', case when v_tracer is not null then alum.survey_results(p_org, v_tracer) end) into v_out;
  return v_out;
end $$;

create or replace function alum.report_engagement(p_org uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_f timestamptz := (coalesce(p_from, current_date - 365))::timestamp at time zone 'Asia/Kolkata';
        v_t timestamptz := ((coalesce(p_to, current_date)) + 1)::timestamp at time zone 'Asia/Kolkata';
begin
  if not alum.has_role(p_org, 'viewer') then raise exception 'Only office staff can read reports'; end if;
  return jsonb_build_object(
    'events', (select count(*) from alum.event e where e.org_id = p_org and e.status = 'published' and e.starts_at >= v_f and e.starts_at < v_t),
    'registrations', (select count(*) from alum.registration r join alum.event e on e.id = r.event_id where r.org_id = p_org and r.status = 'confirmed' and e.starts_at >= v_f and e.starts_at < v_t),
    'attended', (select count(*) from alum.registration r join alum.event e on e.id = r.event_id where r.org_id = p_org and r.checked_in_at is not null and e.starts_at >= v_f and e.starts_at < v_t),
    'attendees', (select count(distinct r.member_id) from alum.registration r join alum.event e on e.id = r.event_id where r.org_id = p_org and r.checked_in_at is not null and r.member_id is not null and e.starts_at >= v_f and e.starts_at < v_t),
    'new_verified', (select count(*) from alum.member m where m.org_id = p_org and m.verified_at >= v_f and m.verified_at < v_t),
    'mentor_pairs_started', (select count(*) from alum.mentor_pair x where x.org_id = p_org and x.started_at >= v_f and x.started_at < v_t),
    'mentor_pairs_active', (select count(*) from alum.mentor_pair x where x.org_id = p_org and x.status = 'active'),
    'mentor_sessions', (select count(*) from alum.mentor_session s where s.org_id = p_org and s.status = 'done' and s.scheduled_at >= v_f and s.scheduled_at < v_t),
    'referral_requests', (select count(*) from alum.referral_request x where x.org_id = p_org and x.created_at >= v_f and x.created_at < v_t),
    'jobs_posted', (select count(*) from alum.job j where j.org_id = p_org and j.moderation = 'approved' and j.created_at >= v_f and j.created_at < v_t),
    'posts', (select count(*) from alum.post p where p.org_id = p_org and p.status = 'published' and p.created_at >= v_f and p.created_at < v_t),
    'survey_answers', (select count(*) from alum.survey_done d where d.org_id = p_org and d.at >= v_f and d.at < v_t),
    'donors', (select count(distinct d.member_id) from alum.donation d where d.org_id = p_org and d.status = 'recorded' and not d.is_test and d.member_id is not null and d.donated_on >= v_f::date and d.donated_on <= (v_t - interval '1 day')::date));
end $$;

create or replace function alum.report_giving(p_org uuid, p_fy integer default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_fy integer := coalesce(p_fy, alum._fy_of(alum.today())); v_from date; v_to date; v_pfrom date; v_ver integer; v_out jsonb;
begin
  if not alum.has_role(p_org, 'viewer') then raise exception 'Only office staff can read reports'; end if;
  v_from := alum._fy_start(v_fy); v_to := alum._fy_start(v_fy + 1) - 1; v_pfrom := alum._fy_start(v_fy - 1);
  select count(*) into v_ver from alum.member m where m.org_id = p_org and m.status = 'verified' and m.merged_into is null and m.kind = 'alumnus';
  with d as (select x.*, c.title as camp, c.fund_type, m.batch_year as batch from alum.donation x left join alum.campaign c on c.id = x.campaign_id left join alum.member m on m.id = x.member_id
              where x.org_id = p_org and x.status = 'recorded' and not x.is_test),
       cur as (select * from d where donated_on between v_from and v_to),
       prev as (select * from d where donated_on >= v_pfrom and donated_on < v_from)
  select jsonb_build_object('fy', v_fy, 'from', v_from, 'to', v_to,
    'total', coalesce((select sum(amount) from cur), 0), 'gifts', (select count(*) from cur),
    'donors', (select count(distinct coalesce(member_id::text, lower(donor_name))) from cur),
    'alumni_donors', (select count(distinct member_id) from cur where member_id is not null),
    'participation_pct', case when v_ver > 0 then round(100.0 * (select count(distinct member_id) from cur where member_id is not null) / v_ver, 2) end,
    'retained_donors', (select count(distinct member_id) from cur where member_id is not null and member_id in (select member_id from prev where member_id is not null)),
    'previous_donors', (select count(distinct member_id) from prev where member_id is not null),
    'by_campaign', coalesce((select jsonb_agg(jsonb_build_object('k', k, 'n', n, 'amount', a) order by a desc) from (select coalesce(camp, 'General') k, count(*) n, sum(amount) a from cur group by 1) z), '[]'),
    'by_fund_type', coalesce((select jsonb_agg(jsonb_build_object('k', k, 'n', n, 'amount', a) order by a desc) from (select coalesce(fund_type, 'general') k, count(*) n, sum(amount) a from cur group by 1) z), '[]'),
    'by_batch', coalesce((select jsonb_agg(jsonb_build_object('k', k, 'n', n, 'amount', a) order by k desc) from (select batch::text k, count(*) n, sum(amount) a from cur where batch is not null group by 1) z), '[]'),
    'by_year', coalesce((select jsonb_agg(jsonb_build_object('k', k, 'n', n, 'amount', a) order by k desc) from (select alum._fy_of(donated_on)::text k, count(*) n, sum(amount) a from d group by 1) z), '[]'))
  into v_out;
  return v_out;
end $$;

create or replace function alum.report_chapters(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not alum.has_role(p_org, 'viewer') then raise exception 'Only office staff can read reports'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'kind', c.kind,
      'members', (select count(*) from alum.chapter_member cm where cm.chapter_id = c.id),
      'events', (select count(*) from alum.event e where e.chapter_id = c.id and e.status = 'published' and e.starts_at >= now() - interval '365 days'),
      'posts_90d', (select count(*) from alum.group_post g where g.chapter_id = c.id and g.status = 'visible' and g.created_at >= now() - interval '90 days')) order by c.name)
    from alum.chapter c where c.org_id = p_org and c.status = 'active'), '[]'::jsonb);
end $$;

-- ------------------------------------------------------------------ NAAC criterion 5.4 pack and NIRF helper
create or replace function alum.naac_54(p_org uuid, p_from_fy integer, p_to_fy integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_a integer := least(p_from_fy, p_to_fy); v_b integer := greatest(p_from_fy, p_to_fy); v_years jsonb; v_total numeric; v_band jsonb; v_fb bigint; v_fbr jsonb;
begin
  if not alum.has_role(p_org, 'viewer') then raise exception 'Only office staff can read reports'; end if;
  if v_b - v_a > 9 then raise exception 'Choose at most ten years'; end if;
  select jsonb_agg(jsonb_build_object('fy', y, 'label', y || '-' || lpad(((y + 1) % 100)::text, 2, '0'),
      'meetings', (select count(*) from alum.event e where e.org_id = p_org and e.kind = 'association_meeting' and e.status = 'published'
                     and e.starts_at >= alum._fy_start(y)::timestamp at time zone 'Asia/Kolkata' and e.starts_at < alum._fy_start(y + 1)::timestamp at time zone 'Asia/Kolkata'),
      'meeting_attendance', (select count(*) from alum.registration r join alum.event e on e.id = r.event_id where e.org_id = p_org and e.kind = 'association_meeting' and e.status = 'published'
                     and (r.checked_in_at is not null) and e.starts_at >= alum._fy_start(y)::timestamp at time zone 'Asia/Kolkata' and e.starts_at < alum._fy_start(y + 1)::timestamp at time zone 'Asia/Kolkata'),
      'lectures', (select count(*) from alum.event e where e.org_id = p_org and e.kind = 'guest_lecture' and e.status = 'published'
                     and e.starts_at >= alum._fy_start(y)::timestamp at time zone 'Asia/Kolkata' and e.starts_at < alum._fy_start(y + 1)::timestamp at time zone 'Asia/Kolkata'),
      'donations', coalesce((select sum(d.amount) from alum.donation d where d.org_id = p_org and d.status = 'recorded' and not d.is_test and alum._fy_of(d.donated_on) = y), 0),
      'donation_receipts', (select count(*) from alum.donation d where d.org_id = p_org and d.status = 'recorded' and not d.is_test and d.receipt_number is not null and alum._fy_of(d.donated_on) = y),
      'other_contributions', coalesce((select sum(c.amount) from alum.contribution c where c.org_id = p_org and c.fy = y), 0),
      'contribution_proofs', (select count(*) from alum.contribution c where c.org_id = p_org and c.fy = y and c.proof_url is not null),
      'contribution_rows', (select count(*) from alum.contribution c where c.org_id = p_org and c.fy = y)) order by y),
    coalesce(sum(coalesce((select sum(d.amount) from alum.donation d where d.org_id = p_org and d.status = 'recorded' and not d.is_test and alum._fy_of(d.donated_on) = y), 0)
               + coalesce((select sum(c.amount) from alum.contribution c where c.org_id = p_org and c.fy = y), 0)), 0)
    into v_years, v_total from generate_series(v_a, v_b) y;
  select jsonb_build_object('label', b.label, 'lo_lakhs', b.lo_lakhs, 'hi_lakhs', b.hi_lakhs, 'verified', b.verified, 'source_note', b.source_note) into v_band
    from alum.naac_band b where b.org_id = p_org and b.effective_from <= current_date and v_total / 100000.0 >= b.lo_lakhs and (b.hi_lakhs is null or v_total / 100000.0 < b.hi_lakhs)
   order by b.effective_from desc, b.lo_lakhs desc limit 1;
  select s.id into v_fb from alum.survey s where s.org_id = p_org and s.kind = 'naac' and exists (select 1 from alum.survey_done d where d.survey_id = s.id) order by s.created_at desc limit 1;
  if v_fb is not null then v_fbr := alum.survey_results(p_org, v_fb); end if;
  return jsonb_build_object('from_fy', v_a, 'to_fy', v_b, 'association', (select to_jsonb(a) - 'org_id' from alum.association_detail a where a.org_id = p_org),
    'years', coalesce(v_years, '[]'), 'total_inr', v_total, 'total_lakhs', round(v_total / 100000.0, 2), 'band', v_band,
    'bands_configured', exists (select 1 from alum.naac_band where org_id = p_org),
    'feedback', v_fbr,
    'verified_alumni', (select count(*) from alum.member m where m.org_id = p_org and m.status = 'verified' and m.merged_into is null and m.kind = 'alumnus'));
end $$;

create or replace function alum.nirf_helper(p_org uuid, p_from_year integer, p_to_year integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not alum.has_role(p_org, 'viewer') then raise exception 'Only office staff can read reports'; end if;
  if abs(coalesce(p_to_year, 0) - coalesce(p_from_year, 0)) > 15 then raise exception 'Choose at most sixteen batches'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('batch', k, 'graduated', n, 'higher_studies', h, 'employed', e, 'unknown', u) order by k desc)
    from (select x.batch_year k, count(*) n,
                 count(*) filter (where studying) h, count(*) filter (where employed and not studying) e, count(*) filter (where not employed and not studying) u
            from (select m.batch_year,
                         (m.higher_studies is not null or exists (select 1 from alum.study s where s.member_id = m.id)) as studying,
                         (m.company is not null or exists (select 1 from alum.career c where c.member_id = m.id and c.is_current)) as employed
                    from alum.member m where m.org_id = p_org and m.status = 'verified' and m.merged_into is null and m.kind = 'alumnus'
                     and m.batch_year between least(p_from_year, p_to_year) and greatest(p_from_year, p_to_year)) x group by x.batch_year) z), '[]'::jsonb);
end $$;

do $g$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p where p.pronamespace = 'alum'::regnamespace and p.oid not in (select oid from _e_before) loop
    execute format('revoke all on function %s from public, anon', f.sig);
    if f.proname like '\_%' then
      execute format('revoke all on function %s from authenticated', f.sig);
      execute format('grant execute on function %s to service_role', f.sig);
    else
      execute format('grant execute on function %s to authenticated, service_role', f.sig);
    end if;
  end loop;
end $g$;

notify pgrst, 'reload schema';
commit;

-- Eternity Placement, gap-filler G: reports. Needs 0400-0418, 0440-0442. Idempotent.
--   Gap 3  Viewers see counts, never named lists. Names follow the student scope (plc._stu_scope_ok: TPO head everyone, coordinators
--          and faculty coordinators their students; a viewer nobody); counts keep following plc._d_report_all. Applies to
--          plc.report_unplaced (no rows for a viewer), plc.naac_52 (5.2.1 / 5.2.2 / 5.2.3 lists hold only nameable students; new
--          keys placed_count, higher_count, exam_count, names_hidden; the access log line is written only when names went out)
--          and plc.report_placement.one_offer_exceptions (the count stays). The service role (outbound contract) keeps all names.
--   Gap 4  plc.report_batches(org, from, to): placement % and salaries by graduating batch across years (one pass).
--   Gap 5  "Leave opted-out students out of the placement %": the ACTIVE PLACEMENT POLICY decides when it sets
--          opt_out_excluded_from_denominator (true or false); the report setting (plc.report_config.exclude_opted_out) is the
--          fallback when no policy is active or the policy leaves it unset. plc._d_cfg returns the effective value, so the placement
--          %, NIRF and NAAC tables all follow it; plc.report_settings(org) says which one decided (opted_source policy | report).
--   L11    Placed students by tier use the tier stored when the offer was accepted (offer.accept_check.tier), not today's policy.
begin;

-- ============================================================ gap 5: the effective opt-out switch
create or replace function plc._g_policy_opt(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when jsonb_typeof(p.rules -> 'opt_out_excluded_from_denominator') = 'boolean' then (p.rules ->> 'opt_out_excluded_from_denominator')::boolean end
    from (select (plc.active_policy(p_org)).rules) p(rules)
$$;
revoke all on function plc._g_policy_opt(uuid) from public, anon, authenticated;

-- LIVE text of plc._d_cfg (0409) with the policy deciding exclude_opted_out when it sets it
create or replace function plc._d_cfg(p_org uuid) returns plc.report_config
language plpgsql stable security definer set search_path = '' as $$
declare c plc.report_config; v boolean := plc._g_policy_opt(p_org);
begin
  c := coalesce((select x from plc.report_config x where x.org_id = p_org), row(p_org, true, true, '{}'::jsonb, null, now())::plc.report_config);
  if v is not null then c.exclude_opted_out := v; end if;
  return c;
end $$;

create or replace function plc.report_settings(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c plc.report_config; v boolean; pol plc.policy;
begin
  if plc.role(p_org) is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  c := coalesce((select x from plc.report_config x where x.org_id = p_org), row(p_org, true, true, '{}'::jsonb, null, now())::plc.report_config);
  v := plc._g_policy_opt(p_org); pol := plc.active_policy(p_org);
  return jsonb_build_object('subtract_higher_studies', c.subtract_higher_studies, 'exclude_opted_out', coalesce(v, c.exclude_opted_out),
    'exclude_opted_out_report', c.exclude_opted_out, 'opted_source', case when v is null then 'report' else 'policy' end,
    'policy_name', case when v is not null then pol.name end, 'labels', c.labels);
end $$;

-- ============================================================ L11: tier at acceptance
-- LIVE text of plc._d_student_outcomes (0409); the tier comes from the accepted offer's own check when it has one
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
         case when coalesce(o.accepted, 0) > 0 or oc.kind = 'placed'
              then coalesce(nullif(bo.accept_check ->> 'tier', ''), plc.policy_tier(r, coalesce(o.best, oc.package_inr))) end
    from p
    left join o on o.student_id = p.id
    left join plc.offer bo on bo.id = o.best_id
    left join plc.company c on c.id = bo.company_id
    left join plc.outcome oc on oc.org_id = p_org and oc.student_id = p.id;
end $$;

-- ============================================================ gap 3: names only for those who may see the students
-- 'all' = every student of the institution may be named (service role, owner / TPO head); 'scoped' = coordinators and faculty
-- coordinators (their students); 'none' = viewers and anyone else.
create or replace function plc._g_names(p_org uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when coalesce(auth.role(), '') = 'service_role' or plc._stu_head(p_org) then 'all'
              when plc.role(p_org) in ('coordinator', 'faculty_coordinator') then 'scoped' else 'none' end
$$;
revoke all on function plc._g_names(uuid) from public, anon, authenticated;

-- LIVE text of plc.report_unplaced (0409) + names rule
create or replace function plc.report_unplaced(p_org uuid, p_batch integer default null, p_limit integer default 200)
returns table (id bigint, full_name text, roll_number text, programme text, branch text, status text, offers integer)
language plpgsql stable security definer set search_path = '' as $$
declare v_names text := plc._g_names(p_org);
begin
  if v_names = 'none' then return; end if;
  return query select s.id, s.full_name, s.roll_number, s.programme, s.branch, s.status, s.offers
    from plc._d_student_outcomes(p_org, p_batch) s
   where not s.placed and not s.higher_studies and not s.entrepreneur and s.status in ('active', 'graduated')
     and (v_names = 'all' or plc._stu_scope_ok(p_org, s.campus, s.department, s.programme))
   order by s.programme nulls last, s.full_name limit greatest(1, least(coalesce(p_limit, 200), 1000));
end $$;

-- counts of the unplaced by programme (what a viewer sees instead of the list)
create or replace function plc.report_unplaced_counts(p_org uuid, p_batch integer default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return coalesce((select jsonb_agg(jsonb_build_object('programme', k, 'unplaced', n) order by k) from (
      select coalesce(s.programme, 'Not set') k, count(*) n from plc._d_student_outcomes(p_org, p_batch) s
       where not s.placed and not s.higher_studies and not s.entrepreneur and s.status in ('active', 'graduated') group by 1) z), '[]');
end $$;

-- LIVE text of plc.naac_52 (0409) + names rule, counts, log only when names went out
create or replace function plc.naac_52(p_org uuid, p_year integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare res jsonb; cfg plc.report_config := plc._d_cfg(p_org); all_ boolean; v_names text := plc._g_names(p_org); n_named int;
begin
  if p_year is null then raise exception 'Give the year' using errcode = '22023'; end if;
  all_ := coalesce(auth.role(), '') = 'service_role' or plc._d_report_all(p_org);
  create temp table if not exists _g_naac on commit drop as select * from plc._d_student_outcomes(p_org, p_year) limit 0;
  delete from _g_naac where true;
  insert into _g_naac select * from plc._d_student_outcomes(p_org, p_year);
  with s as (select x.*, (v_names = 'all' or (v_names = 'scoped' and plc._stu_scope_ok(p_org, x.campus, x.department, x.programme))) nameable from _g_naac x)
  select jsonb_build_object(
    'year', p_year, 'labels', cfg.labels,
    'outgoing', (select count(*) from s),
    'placed_count', (select count(*) from s where s.placed),
    'higher_count', (select count(*) from s where s.higher_studies),
    'names_hidden', v_names <> 'all' and exists (select 1 from s where not s.nameable),
    'placed', coalesce((select jsonb_agg(jsonb_build_object('name', s.full_name, 'roll', s.roll_number, 'programme', s.programme, 'employer', s.best_company,
                  'package', s.best_ctc, 'verified', s.best_verified_ctc is not null) order by s.programme, s.full_name) from s where s.placed and s.nameable), '[]'),
    'higher_studies', coalesce((select jsonb_agg(jsonb_build_object('name', s.full_name, 'roll', s.roll_number, 'programme', s.programme,
                  'institution', oc.institution, 'programme_admitted', oc.programme_admitted, 'verified', oc.verified) order by s.programme, s.full_name)
                  from s join plc.outcome oc on oc.org_id = p_org and oc.student_id = s.id where s.higher_studies and s.nameable), '[]'),
    'by_programme', coalesce((select jsonb_agg(jsonb_build_object('programme', coalesce(programme, 'Not set'), 'outgoing', n, 'placed', pl, 'higher_studies', hs) order by programme)
                  from (select programme, count(*) n, count(*) filter (where placed) pl, count(*) filter (where higher_studies) hs from s group by programme) z), '[]'),
    'exams', coalesce((select jsonb_agg(jsonb_build_object('name', st.full_name, 'roll', st.roll_number, 'programme', st.programme,
                  'exam', case when q.exam = 'Other' then coalesce(q.exam_other, 'Other') else q.exam end, 'reg_number', q.reg_number, 'verified', q.verified)
                  order by q.exam, st.full_name)
                  from plc.exam_qualification q join plc.student st on st.id = q.student_id
                 where q.org_id = p_org and q.year = p_year
                   and (v_names = 'all' or (v_names = 'scoped' and plc._stu_scope_ok(p_org, st.campus, st.department, st.programme)))), '[]'),
    'exam_count', (select count(distinct q.student_id) from plc.exam_qualification q join plc.student st on st.id = q.student_id
                 where q.org_id = p_org and q.year = p_year and (all_ or plc._stu_scope_ok(p_org, st.campus, st.department, st.programme))),
    'exam_counts', coalesce((select jsonb_object_agg(e, n) from (select q.exam e, count(distinct q.student_id) n from plc.exam_qualification q
                  join plc.student st on st.id = q.student_id
                 where q.org_id = p_org and q.year = p_year and (all_ or plc._stu_scope_ok(p_org, st.campus, st.department, st.programme)) group by q.exam) z), '{}'))
    into res;
  n_named := jsonb_array_length(res -> 'placed') + jsonb_array_length(res -> 'higher_studies') + jsonb_array_length(res -> 'exams');
  if coalesce(auth.role(), '') = 'service_role' then
    perform plc._access_system(p_org, 'export', 'naac_52', p_year::text, 'NAAC 5.2 student lists ' || p_year || ' (service)');
  elsif n_named > 0 then
    perform plc.log_access(p_org, 'export', 'naac_52:' || p_year, 'NAAC 5.2 student lists ' || p_year);
  end if;
  return res;
end $$;

-- LIVE text of plc.report_placement (0409) + names rule on one_offer_exceptions + opted_source in config
create or replace function plc.report_placement(p_org uuid, p_batch integer default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare cfg plc.report_config := plc._d_cfg(p_org); res jsonb; funnel jsonb := null; maxo int := coalesce((plc._d_full((plc.active_policy(p_org)).rules)->>'max_offers')::int, 1);
        v_names text := plc._g_names(p_org);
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
    'config', jsonb_build_object('subtract_higher_studies', cfg.subtract_higher_studies, 'exclude_opted_out', cfg.exclude_opted_out, 'max_offers', maxo,
                                 'opted_source', case when plc._g_policy_opt(p_org) is null then 'report' else 'policy' end),
    'total', (select to_jsonb(a) - 'grp' - 'k' || jsonb_build_object('pct', plc._d_pct(a.placed, a.n, a.higher, a.opted, cfg)) from agg a where grp = 'all'),
    'by_programme', coalesce((select jsonb_agg(to_jsonb(a) - 'grp' || jsonb_build_object('pct', plc._d_pct(a.placed, a.n, a.higher, a.opted, cfg)) order by a.k) from agg a where grp = 'programme'), '[]'),
    'by_branch', coalesce((select jsonb_agg(to_jsonb(a) - 'grp' || jsonb_build_object('pct', plc._d_pct(a.placed, a.n, a.higher, a.opted, cfg)) order by a.k) from agg a where grp = 'branch'), '[]'),
    'by_campus', coalesce((select jsonb_agg(to_jsonb(a) - 'grp' || jsonb_build_object('pct', plc._d_pct(a.placed, a.n, a.higher, a.opted, cfg)) order by a.k) from agg a where grp = 'campus'), '[]'),
    'by_tier', coalesce((select jsonb_agg(jsonb_build_object('k', t.tier, 'n', t.n) order by t.tier) from (select tier, count(*) n from _d_so where placed group by tier) t), '[]'),
    'status', coalesce((select jsonb_object_agg(st.status, st.n) from (select status, count(*) n from _d_so group by status) st), '{}'),
    'one_offer_exceptions', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', full_name, 'roll', roll_number, 'accepted', accepted))
        from (select * from _d_so where accepted > maxo
                and (v_names = 'all' or (v_names = 'scoped' and plc._stu_scope_ok(p_org, campus, department, programme))) order by full_name limit 50) e), '[]'),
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

-- ============================================================ gap 4: batch-wise across years
-- one row per graduating batch between p_from and p_to (at most 15 batches): students, placed, higher studies, opted out,
-- entrepreneurs, placement % (the effective formula), verified salary statistics. Counts only (no names).
create or replace function plc.report_batches(p_org uuid, p_from integer, p_to integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare cfg plc.report_config := plc._d_cfg(p_org);
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 14 then raise exception 'Choose up to 15 batches' using errcode = '22023'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('batch', b, 'n', n, 'placed', placed, 'higher', higher, 'opted', opted, 'entre', entre,
            'pct', plc._d_pct(placed, n, higher, opted, cfg), 'med', med, 'mean', mean, 'mx', mx, 'salaries', salaries) order by b)
    from (select st.batch_year b, count(*) n, count(*) filter (where o.placed) placed, count(*) filter (where o.higher_studies) higher,
                 count(*) filter (where o.status = 'opted_out' and not o.placed and not o.higher_studies) opted, count(*) filter (where o.entrepreneur) entre,
                 percentile_cont(0.5) within group (order by o.best_verified_ctc) filter (where o.placed and o.best_verified_ctc is not null) med,
                 avg(o.best_verified_ctc) filter (where o.placed) mean, max(o.best_verified_ctc) filter (where o.placed) mx,
                 count(o.best_verified_ctc) filter (where o.placed) salaries
            from plc._d_student_outcomes(p_org, null) o join plc.student st on st.id = o.id
           where st.batch_year between p_from and p_to group by st.batch_year) z), '[]');
end $$;

revoke all on function plc.report_settings(uuid), plc.report_unplaced_counts(uuid, integer), plc.report_batches(uuid, integer, integer) from public, anon;
grant execute on function plc.report_settings(uuid), plc.report_unplaced_counts(uuid, integer), plc.report_batches(uuid, integer, integer) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;

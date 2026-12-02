-- 0611 Conditions check (links, 09-links.md §9): NIRF / NAAC placement figures shown in CampusTwin count only verified
-- outcomes, and the graduating batch leaves out students who left the institution.
-- Before: CampusTwin's accreditation page read plc.nirf_outcomes, whose "placed" counts any accepted offer or self-reported
-- placement (verified or not) and whose "graduating" counts every Placement student of the batch, including those the
-- CampusTwin link marked "Left the institution".
-- Now: plc.link_nirf_counts(org, year) (the link's own read, service role only; Placement's functions are untouched):
--   graduating   batch students, less those the link set to opted_out with "Left the institution (CampusTwin)"
--   placed       an accepted/joined offer or PPO that the office verified, or a verified "placed" outcome
--   higher       a verified higher-studies outcome (and not placed)
--   *_unverified the same, not yet verified (shown separately, never added in)
--   median       median of verified packages of the verified placed
-- Students who did not finish the programme (backlogs, discontinued) are left out once the student-status contract lands
-- (later migration in 0610-0619).

begin;

create or replace function plc.link_nirf_counts(p_org uuid, p_year integer)
returns table(programme text, graduating bigint, placed bigint, placed_unverified bigint, higher_studies bigint, higher_unverified bigint,
              entrepreneurs bigint, left_excluded bigint, median_salary numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' and session_user not in ('postgres', 'supabase_admin') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_year is null then raise exception 'Give the graduating year' using errcode = '22023'; end if;
  return query
  with s as (select x.* from plc._d_student_outcomes(p_org, p_year) x),
  st as (select s.*, coalesce(ps.status = 'opted_out' and ps.status_reason = 'Left the institution (CampusTwin)', false) as left_inst
           from s join plc.student ps on ps.id = s.id and ps.org_id = p_org),
  v as (
    select st.*,
           exists (select 1 from plc.offer o where o.org_id = p_org and o.student_id = st.id and o.kind in ('offer', 'ppo')
                     and o.status in ('accepted', 'joined') and o.verified_at is not null)
           or exists (select 1 from plc.outcome oc where oc.org_id = p_org and oc.student_id = st.id and oc.kind = 'placed' and oc.verified) as placed_v,
           exists (select 1 from plc.outcome oc where oc.org_id = p_org and oc.student_id = st.id and oc.kind = 'higher_studies' and oc.verified) as higher_v
      from st)
  select coalesce(v.programme, 'Not set'),
         count(*) filter (where not v.left_inst),
         count(*) filter (where not v.left_inst and v.placed_v),
         count(*) filter (where not v.left_inst and v.placed and not v.placed_v),
         count(*) filter (where not v.left_inst and v.higher_v and not v.placed),
         count(*) filter (where not v.left_inst and v.higher_studies and not v.higher_v),
         count(*) filter (where not v.left_inst and v.entrepreneur),
         count(*) filter (where v.left_inst),
         round((percentile_cont(0.5) within group (order by v.best_verified_ctc)
                filter (where not v.left_inst and v.placed_v and v.best_verified_ctc is not null))::numeric, 0)
    from v group by 1 order by 1;
end $$;
revoke all on function plc.link_nirf_counts(uuid, integer) from public, anon, authenticated;
grant execute on function plc.link_nirf_counts(uuid, integer) to service_role;

commit;

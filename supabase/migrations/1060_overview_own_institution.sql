-- 1060 Institution overview (owner, 25 Dec 2026):
--  1. A principal sees no money at all: no Finance part, no fee totals, payroll cost, statutory dues, mess billing or
--     donations. Management and a head who also holds the finance head position keep them.
--  2. The other product figures are those of their own institution only. Before, an account with several institutions (a trust) added every institution together.
--
-- On the CampusTwin screen the products' books are now those saved for the campuses being looked at
-- (core.campus_org_pref: the Finance route or the confirmed campus link). Books that also serve a campus outside
-- that list are left out, since their totals would show another institution's money.
-- Unchanged: an account with one campus only; the governing body (chairman, trustee, chancellor), who see the whole
-- account; the console's account view.
begin;

create or replace function core.overview_own_orgs(p_account uuid, p_schools bigint[], p_product text) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select case when not exists (select 1 from core.account_schools(p_account) s where s <> all(p_schools))
    then array(select core.account_orgs(p_account, p_product))
    else array(
      select distinct o from (select core.campus_org_pref(p_account, p_product, s) o from unnest(p_schools) s) x
       where o is not null
         and not exists (select 1 from core.account_schools(p_account) z
                          where z <> all(p_schools) and core.campus_org_pref(p_account, p_product, z) = o))
    end
$$;
revoke all on function core.overview_own_orgs(uuid, bigint[], text) from public, anon, authenticated, service_role;

create or replace function core.overview_section(p_account uuid, p_schools bigint[], p_section text, p_gate boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_product text; v_shown boolean; v_data jsonb; v_orgs uuid[];
begin
  if p_account is null then return jsonb_build_object('section', p_section, 'shown', false); end if;
  v_product := case p_section when 'students' then 'campustwin' when 'ops' then 'ops' when 'links' then null else p_section end;
  if p_section not in ('students', 'ops', 'hr', 'finance', 'desk', 'placement', 'alumni', 'links') then
    raise exception 'Unknown section' using errcode = '22023';
  end if;
  if p_section = 'links' then
    v_shown := exists (select 1 from core.link_def d where core.link_on(p_account, d.key));
  else
    v_shown := core.account_subscribed(p_account, v_product);
    if v_shown and p_gate and p_section not in ('students', 'ops') then
      v_shown := exists (select 1 from unnest(core.overview_links(p_section)) k where core.link_on(p_account, k));
    end if;
  end if;
  if not v_shown then return jsonb_build_object('section', p_section, 'shown', false); end if;
  if p_section not in ('students', 'ops', 'links') then
    -- p_gate = the CampusTwin screen; only the governing body reads the whole account there
    if p_gate and not coalesce('governing' = any(app.my_access_types()), false) then
      v_orgs := core.overview_own_orgs(p_account, p_schools, v_product);
      if cardinality(v_orgs) = 0 then return jsonb_build_object('section', p_section, 'shown', false); end if;
    else
      v_orgs := array(select core.account_orgs(p_account, v_product));
    end if;
  end if;
  v_data := case p_section
    when 'students' then acad.mgmt_summary(p_schools)
    when 'ops' then ops.mgmt_summary(p_schools)
    when 'hr' then hr.mgmt_summary(v_orgs)
    when 'finance' then fin.mgmt_summary(v_orgs, core.link_on(p_account, 'campustwin_finance_fees'))
    when 'desk' then desk.mgmt_summary(v_orgs)
    when 'placement' then plc.mgmt_summary(v_orgs)
    when 'alumni' then alum.mgmt_summary(v_orgs)
    when 'links' then core.link_health(p_account) end;
  return jsonb_build_object('section', p_section, 'shown', v_data is not null, 'data', v_data);
end $$;
revoke all on function core.overview_section(uuid, bigint[], text, boolean) from public, anon, authenticated, service_role;

create or replace function public.institution_overview(p_section text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_acc uuid; v_uni bigint; v_wide boolean; v_schools bigint[];
        v_money boolean; v_out jsonb; v_secs text[];
begin
  if auth.uid() is null or v_school is null or not (app.is_management() or app.is_head()) then
    raise exception 'Only the head of the institution can see this.' using errcode = '42501';
  end if;
  v_money := coalesce(app.is_management(), false) or coalesce('finance_head' = any(app.my_access_types()), false);
  v_acc := core.account_of_school(v_school);
  select s.university_id into v_uni from public.school s where s.id = v_school;
  v_wide := v_uni is not null and ('governing' = any(app.my_access_types()) or 'head' = any(app.my_access_types()) or public.current_university_id() is not null);
  if v_wide then
    v_schools := array(select s.id from public.school s where s.university_id = v_uni and coalesce(s.status, 'active') <> 'deleted'
                          and s.id in (select core.account_schools(v_acc)) order by s.id limit 50);
  end if;
  if coalesce(cardinality(v_schools), 0) = 0 then v_schools := array[v_school]; end if;
  if p_section is null or p_section = 'sections' then
    v_secs := core.overview_sections(v_acc, true);
    if not v_money then v_secs := array_remove(v_secs, 'finance'); end if;
    return jsonb_build_object('sections', to_jsonb(v_secs), 'campuses', cardinality(v_schools), 'wide', v_wide);
  end if;
  if p_section = 'finance' and not v_money then return jsonb_build_object('section', p_section, 'shown', false); end if;
  v_out := core.overview_section(v_acc, v_schools, p_section, true) || jsonb_build_object('campuses', cardinality(v_schools));
  if not v_money and jsonb_typeof(v_out -> 'data') = 'object' then
    v_out := jsonb_set(v_out, '{data}', (v_out -> 'data') - array['fees', 'collected_month', 'payroll', 'statutory', 'mess', 'donations']);
  end if;
  return v_out;
end $$;
revoke all on function public.institution_overview(text) from public, anon;
grant execute on function public.institution_overview(text) to authenticated;

commit;

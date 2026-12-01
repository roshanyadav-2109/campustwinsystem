-- 0601 Institution overview (LINK-E): the CampusTwin screen for the head of the institution and the console's
-- account view. One call per section; each section reads only through that product's summary function (0600).
--
-- CampusTwin (public.institution_overview): management (owner, chairman, chancellor, trustee) and the head (VC,
-- principal, director) only, the same people as public.management_overview. The account comes from the signed-in
-- campus only (never from the caller). A product's section appears only when the account has that product AND at
-- least one link between CampusTwin and that product is on; Operations rides on CampusTwin and needs no link.
-- Students and Operations cover the current campus, or every campus of the university for university-level heads
-- and governing positions (as management_overview's campus comparison). Other products cover the whole account.
-- Console (core.console_account_overview): the Eternity team, account level, every product the account has; the
-- console app checks the owner before calling (service role only).
begin;

-- Which CampusTwin links open each product's section.
create or replace function core.overview_links(p_section text) returns text[]
language sql immutable set search_path = '' as $$
  select case p_section
    when 'hr' then array['campustwin_hr_staff', 'campustwin_hr_holidays']
    when 'finance' then array['campustwin_finance_fees']
    when 'desk' then array['desk_campustwin_requests']
    when 'placement' then array['campustwin_placement_students', 'campustwin_placement_nirf']
    when 'alumni' then array['campustwin_alumni_graduates', 'alumni_campustwin_surveys']
    else '{}'::text[] end
$$;

-- One section of the account's overview. p_schools: the CampusTwin campuses to count; p_gate: true = a product
-- section needs one of its CampusTwin links on (the CampusTwin screen); false = ownership is enough (the console).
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
    v_orgs := array(select core.account_orgs(p_account, v_product));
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

-- Which sections the account shows (cheap; the screen asks this first, then one call per shown section).
create or replace function core.overview_sections(p_account uuid, p_gate boolean) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(s order by o), '{}') from unnest(array['students', 'hr', 'finance', 'ops', 'desk', 'placement', 'alumni', 'links']) with ordinality x(s, o)
   where p_account is not null and case
     when s = 'links' then exists (select 1 from core.link_def d where core.link_on(p_account, d.key))
     when s = 'students' then core.account_subscribed(p_account, 'campustwin')
     when s = 'ops' then core.account_subscribed(p_account, 'ops')
     else core.account_subscribed(p_account, s)
          and (not p_gate or exists (select 1 from unnest(core.overview_links(s)) k where core.link_on(p_account, k))) end
$$;

-- CampusTwin: the signed-in head's institution. p_section null or 'sections' = the list of sections to show.
create or replace function public.institution_overview(p_section text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_acc uuid; v_uni bigint; v_wide boolean; v_schools bigint[];
begin
  if auth.uid() is null or v_school is null or not (app.is_management() or app.is_head()) then
    raise exception 'Only the head of the institution can see this.' using errcode = '42501';
  end if;
  v_acc := core.account_of_school(v_school);
  select s.university_id into v_uni from public.school s where s.id = v_school;
  v_wide := v_uni is not null and ('governing' = any(app.my_access_types()) or 'head' = any(app.my_access_types()) or public.current_university_id() is not null);
  if v_wide then
    v_schools := array(select s.id from public.school s where s.university_id = v_uni and coalesce(s.status, 'active') <> 'deleted'
                          and s.id in (select core.account_schools(v_acc)) order by s.id limit 50);
  end if;
  if coalesce(cardinality(v_schools), 0) = 0 then v_schools := array[v_school]; end if;
  if p_section is null or p_section = 'sections' then
    return jsonb_build_object('sections', to_jsonb(core.overview_sections(v_acc, true)), 'campuses', cardinality(v_schools), 'wide', v_wide);
  end if;
  return core.overview_section(v_acc, v_schools, p_section, true) || jsonb_build_object('campuses', cardinality(v_schools));
end $$;

-- Console: an account's overview for the Eternity team (the console app checks the owner first).
create or replace function core.console_account_overview(p_account uuid, p_section text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_schools bigint[];
begin
  if not exists (select 1 from core.institution_account a where a.id = p_account) then return null; end if;
  if p_section is null or p_section = 'sections' then
    return jsonb_build_object('sections', to_jsonb(core.overview_sections(p_account, false)));
  end if;
  v_schools := array(select x from core.account_schools(p_account) x order by x limit 50);
  return core.overview_section(p_account, v_schools, p_section, false);
end $$;

revoke all on function core.overview_links(text), core.overview_section(uuid, bigint[], text, boolean), core.overview_sections(uuid, boolean),
  core.console_account_overview(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.institution_overview(text) from public, anon;
grant execute on function public.institution_overview(text) to authenticated;
grant execute on function core.console_account_overview(uuid, text) to service_role;

commit;
notify pgrst, 'reload schema';

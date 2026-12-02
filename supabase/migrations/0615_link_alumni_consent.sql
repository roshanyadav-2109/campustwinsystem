-- 0615 Conditions check (links, 09-links.md §1 and §10): graduates' contact details reach Alumni only with a valid consent.
--   * Minors: a student under 18 (or a school student with no date of birth) may tick "share", but the email and phone are
--     sent only from their 18th birthday (DPDP: a minor's consent needs a parent; recommended default "wait until 18").
--     A daily job (link-alumni-adults) re-sends graduates who turn 18 today and had chosen to share.
--   * Withdrawal: when the student stops sharing, Alumni clears the email / phone that came from CampusTwin, unless the member
--     has signed in (claimed the record) or edited that field themselves. CampusTwin never sends the contact itself to ask
--     for the clear-out, only a fingerprint (md5 of the lower-cased value) that Alumni compares with what it holds.
-- Rebased on the LIVE definitions of 0574 (public.link_graduate_rows, alum.link_ct_graduates).

begin;

create or replace function public.link_graduate_rows(p_school bigint, p_ids bigint[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'source_ref', s.id::text, 'full_name', left(s.full_name, 150),
           'roll_number', left(coalesce(nullif(btrim(s.university_reg_no), ''), s.admission_no), 40),
           'programme', left(coalesce(pr.name, pr.cls), 120), 'campus', left(sc.name, 80),
           'batch_year', extract(year from coalesce(s.left_on, current_date))::int::text,
           'email', case when ok.email then s.email end, 'phone', case when ok.phone then left(s.phone, 20) end,
           'clear_email', case when not ok.email and nullif(btrim(s.email), '') is not null then md5(lower(btrim(s.email))) end,
           'clear_phone', case when not ok.phone and nullif(btrim(s.phone), '') is not null then md5(btrim(left(s.phone, 20))) end))), '[]'::jsonb)
  from public.student s
  join public.school sc on sc.id = s.school_id
  left join acad.student_alumni_share sh on sh.student_id = s.id
  cross join lateral (select case when s.dob is not null then s.dob <= (current_date - interval '18 years')::date
                                  else public.is_higher_ed(s.school_id) end as adult) ad
  cross join lateral (select coalesce(sh.share_email, false) and ad.adult as email, coalesce(sh.share_phone, false) and ad.adult as phone) ok
  left join lateral (select p.name, c.name cls from public.student_enrollment en
                       join public.academic_year y on y.id = en.academic_year_id
                       join public.section sec on sec.id = en.section_id join public.class c on c.id = sec.class_id
                       left join public.programme p on p.id = c.programme_id
                      where en.student_id = s.id order by y.start_date desc limit 1) pr on true
  where s.school_id = p_school and s.id = any (p_ids) and s.status = 'alumni'
$$;

create or replace function alum.link_ct_graduates(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_set jsonb := core.link_settings(p_event.account_id, 'campustwin_alumni_graduates'); v_org uuid; v_ids bigint[]; v_rows jsonb; v_res jsonb; n_clear int := 0;
begin
  if p_event.school_id is null or p_event.school_id not in (select core.account_schools(p_event.account_id)) then
    return jsonb_build_object('skipped', 'campus not in this account');
  end if;
  select o into v_org from core.account_orgs(p_event.account_id, 'alumni') o
   order by (o::text = coalesce(v_set ->> 'alumni_org', '')) desc, o limit 1;
  if v_org is null then return jsonb_build_object('skipped', 'no Alumni org'); end if;
  select array_agg(x::bigint) into v_ids from jsonb_array_elements_text(p_event.payload -> 'student_ids') x;
  v_rows := public.link_graduate_rows(p_event.school_id, v_ids);
  if jsonb_array_length(v_rows) = 0 then return jsonb_build_object('skipped', 'no graduates'); end if;
  v_res := alum.link_take_graduates(v_org, v_rows, coalesce(v_set ->> 'verify', 'office') <> 'auto');
  -- consent withdrawn (or not given yet): clear what CampusTwin supplied, unless the member claimed the record or edited it
  perform set_config('alum.trusted', 'on', true);
  update alum.member m set
         email = case when x ->> 'clear_email' is not null and m.email is not null and md5(lower(btrim(m.email))) = x ->> 'clear_email'
                       and not ('email' = any (coalesce(m.edited_by_member, '{}'))) then null else m.email end,
         phone = case when x ->> 'clear_phone' is not null and m.phone is not null and md5(btrim(m.phone)) = x ->> 'clear_phone'
                       and not ('phone' = any (coalesce(m.edited_by_member, '{}'))) then null else m.phone end
    from jsonb_array_elements(v_rows) x
   where m.org_id = v_org and m.source_product = 'campustwin' and m.source_ref = x ->> 'source_ref' and m.user_id is null
     and (x ? 'clear_email' or x ? 'clear_phone')
     and ((x ->> 'clear_email' is not null and m.email is not null and md5(lower(btrim(m.email))) = x ->> 'clear_email' and not ('email' = any (coalesce(m.edited_by_member, '{}'))))
       or (x ->> 'clear_phone' is not null and m.phone is not null and md5(btrim(m.phone)) = x ->> 'clear_phone' and not ('phone' = any (coalesce(m.edited_by_member, '{}')))));
  get diagnostics n_clear = row_count;
  perform set_config('alum.trusted', 'off', true);
  return v_res || jsonb_build_object('contacts_cleared', n_clear);
end $$;

-- graduates who turn 18 today and chose to share: send again so their contact details go now
create or replace function core.link_graduates_turned_18() returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in select s.school_id, array_agg(s.id) ids from acad.student_alumni_share sh join public.student s on s.id = sh.student_id
            where (sh.share_email or sh.share_phone) and s.status = 'alumni' and s.dob is not null
              and s.dob + interval '18 years' between current_date - 1 and current_date
            group by s.school_id loop
    if core.link_on_school(r.school_id, 'campustwin_alumni_graduates') then
      n := n + coalesce(core.link_students_emit(r.school_id, r.ids, 'students.graduated', 'adult'), 0);
    end if;
  end loop;
  return n;
end $$;

revoke all on function public.link_graduate_rows(bigint, bigint[]), alum.link_ct_graduates(core.link_event), core.link_graduates_turned_18()
  from public, anon, authenticated, service_role;

select cron.unschedule(jobid) from cron.job where jobname = 'link-alumni-adults';
select cron.schedule('link-alumni-adults', '40 19 * * *', 'select core.link_graduates_turned_18()');

commit;

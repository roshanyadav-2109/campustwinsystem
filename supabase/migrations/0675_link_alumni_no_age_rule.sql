-- 0675 Owner decision (3 Dec 2026): a graduate's email and phone go to Alumni based only on the student's own share choice.
-- The under-18 wait added in 0615 is removed: no age check, and the daily job link-alumni-adults (core.link_graduates_turned_18)
-- is dropped. The consent-withdrawal clearing from 0615 stays: when the student stops sharing, Alumni clears the contact
-- CampusTwin supplied (only a fingerprint crosses). Rebased on LIVE public.link_graduate_rows (0615).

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
  cross join lateral (select coalesce(sh.share_email, false) as email, coalesce(sh.share_phone, false) as phone) ok
  left join lateral (select p.name, c.name cls from public.student_enrollment en
                       join public.academic_year y on y.id = en.academic_year_id
                       join public.section sec on sec.id = en.section_id join public.class c on c.id = sec.class_id
                       left join public.programme p on p.id = c.programme_id
                      where en.student_id = s.id order by y.start_date desc limit 1) pr on true
  where s.school_id = p_school and s.id = any (p_ids) and s.status = 'alumni'
$$;
revoke all on function public.link_graduate_rows(bigint, bigint[]) from public, anon, authenticated, service_role;

select cron.unschedule(jobid) from cron.job where jobname = 'link-alumni-adults';
drop function if exists core.link_graduates_turned_18();

commit;

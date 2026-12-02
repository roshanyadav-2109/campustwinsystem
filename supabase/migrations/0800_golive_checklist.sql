-- 0800 "Get ready to go live": the setup checklist on the Settings home for a new institution (owner decision 3, 08-campustwin-office.md).
-- ONE read: public.golive_checklist() returns every step's done/not-done state, computed from real data, for the institution the
-- caller is working in. Who may read it: the ERP coordinator, the office and the head (principal) and management, the same people
-- as erp_setup_health(). It never raises when no year is open (a brand-new institution): the year is a step of its own.
-- The card can be dismissed for the institution (public.golive_dismiss): kept in its own small table, because school rows carry the
-- 0255 demo guard and the card should still be dismissable from a demo login.

begin;

create table if not exists public.golive_dismissal (
  school_id bigint primary key references public.school(id) on delete cascade,
  dismissed_at timestamptz not null default now(),
  dismissed_by uuid
);
alter table public.golive_dismissal enable row level security;
-- no policies: read and written only through the functions below
revoke all on public.golive_dismissal from public, anon, authenticated;

create or replace function public.golive_checklist()
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_school bigint := public.current_school_id(); v_year bigint; v_he boolean; s public.school; r jsonb;
begin
  if v_school is null then return null; end if;
  if not (coalesce(app.is_erp_coordinator(), false) or coalesce(app.is_admin_scope(), false) or coalesce(app.is_management(), false)) then
    return null;
  end if;
  select * into s from public.school where id = v_school;
  v_he := public.is_higher_ed(v_school);
  select y.id into v_year from public.academic_year y where y.school_id = v_school and y.is_current limit 1;

  select jsonb_build_object(
    'higher_ed', v_he,
    'dismissed', exists (select 1 from public.golive_dismissal d where d.school_id = v_school),
    'year', jsonb_build_object('done', v_year is not null,
      'name', (select y.name from public.academic_year y where y.id = v_year)),
    'details', jsonb_build_object(
      'done', nullif(btrim(s.name), '') is not null and nullif(btrim(s.address), '') is not null
              and (nullif(btrim(s.phone), '') is not null or nullif(btrim(s.email), '') is not null)
              and (nullif(btrim(s.logo_url), '') is not null or nullif(btrim(s.emblem_path), '') is not null),
      'address', nullif(btrim(s.address), '') is not null,
      'contact', nullif(btrim(s.phone), '') is not null or nullif(btrim(s.email), '') is not null,
      'logo', nullif(btrim(s.logo_url), '') is not null or nullif(btrim(s.emblem_path), '') is not null),
    'classes', (select jsonb_build_object('done', count(distinct c.id) filter (where sec.id is not null) > 0,
                  'classes', count(distinct c.id), 'sections', count(sec.id),
                  'programmes', (select count(*) from public.programme p where p.school_id = v_school))
                  from public.class c left join public.section sec on sec.class_id = c.id
                 where c.school_id = v_school),
    'subjects', case when v_he then
                  (select jsonb_build_object('done', count(*) > 0, 'count', count(*)) from acad.programme_course pc where pc.school_id = v_school)
                else
                  (select jsonb_build_object('done', count(*) > 0, 'count', count(*)) from public.class_subject cs where cs.school_id = v_school)
                end,
    'staff', (select jsonb_build_object('done', count(*) filter (where st.role in ('subject_teacher', 'class_teacher')) > 0,
                'count', count(*), 'teachers', count(*) filter (where st.role in ('subject_teacher', 'class_teacher')))
                from public.staff st where st.school_id = v_school and st.left_on is null),
    'students', (select jsonb_build_object('done', count(*) > 0, 'count', count(*))
                   from public.student_enrollment e join public.student st on st.id = e.student_id
                  where e.school_id = v_school and e.academic_year_id = v_year and app.student_on_roll(st.status)),
    'fees', (select jsonb_build_object('done', count(*) > 0, 'count', count(*), 'classes', count(distinct fs.class_id))
               from fees.fee_structure fs where fs.school_id = v_school and fs.academic_year_id = v_year and fs.amount > 0),
    'timetable', (select jsonb_build_object('done', count(*) > 0, 'periods', count(*), 'sections', count(distinct t.section_id))
                    from acad.timetable_slot t where t.school_id = v_school and t.academic_year_id = v_year),
    'sign_in', case when v_he then
                 jsonb_build_object(
                   'students', (select count(*) from public.profile p join public.student st on st.id = p.student_id
                                 where st.school_id = v_school and app.student_on_roll(st.status)),
                   'domains', coalesce(cardinality(s.allowed_email_domains), 0),
                   'done', coalesce(cardinality(s.allowed_email_domains), 0) > 0
                           or exists (select 1 from public.profile p join public.student st on st.id = p.student_id
                                       where st.school_id = v_school and app.student_on_roll(st.status)))
               else
                 jsonb_build_object(
                   'parents', (select count(*) from public.guardian g where g.school_id = v_school),
                   'signed_up', (select count(distinct p.guardian_id) from public.profile p join public.guardian g on g.id = p.guardian_id
                                  where g.school_id = v_school),
                   'codes', (select count(*) from public.parent_code pc where pc.school_id = v_school and pc.revoked_at is null),
                   'done', exists (select 1 from public.profile p join public.guardian g on g.id = p.guardian_id where g.school_id = v_school)
                           or exists (select 1 from public.parent_code pc where pc.school_id = v_school and pc.revoked_at is null))
               end
  ) into r;
  return r;
end $$;

revoke all on function public.golive_checklist() from public, anon;
grant execute on function public.golive_checklist() to authenticated;

-- Hide the card for this institution (or show it again with p_show = true). Same people as the checklist.
create or replace function public.golive_dismiss(p_show boolean default false)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if v_school is null or not (coalesce(app.is_erp_coordinator(), false) or coalesce(app.is_admin_scope(), false) or coalesce(app.is_management(), false)) then
    raise exception 'Only the office, the head or the ERP coordinator can do this.' using errcode = 'P0001';
  end if;
  if p_show then
    delete from public.golive_dismissal where school_id = v_school;
  else
    insert into public.golive_dismissal (school_id, dismissed_by) values (v_school, auth.uid())
    on conflict (school_id) do update set dismissed_at = now(), dismissed_by = excluded.dismissed_by;
  end if;
end $$;

revoke all on function public.golive_dismiss(boolean) from public, anon;
grant execute on function public.golive_dismiss(boolean) to authenticated;

commit;

notify pgrst, 'reload schema';

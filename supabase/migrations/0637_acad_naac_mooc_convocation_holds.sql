-- 0637 Academics conditions (02-academics.md, F/O/P):
--  * public.naac_exam_metrics(): NAAC 2.5.1 (average days from the last paper of each regular exam to its results, last
--    five exams with results) and 2.5.2 (revaluation and re-totalling requests as a share of students who appeared,
--    last 12 months). Same readers as the accreditation summary.
--  * acad.external_credit_share (BEFORE UPDATE on acad.external_credit): approving MOOC credits that take the
--    student's approved external credits past 40% of the credits registered this semester (UGC SWAYAM limit) is
--    allowed (owner default: warn, not block) but the note says so, for the office and the IQAC.
--  * acad.convocation_hold (BEFORE INSERT on acad.convocation_entry): a student with an open malpractice case or a
--    result held back is left off the convocation roll until it is cleared (the roll can be rebuilt).
begin;

create or replace function public.naac_exam_metrics() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when app.reads_accreditation() then (
    with ex as (
      select es.id, max(p.exam_date) last_paper,
             (select min(cr.published_at) from exam.course_result cr join public.semester sm on sm.id = cr.semester_id
               where cr.school_id = es.school_id and cr.attempt = 1
                 and (sm.id = es.for_semester_id or (es.for_semester_id is null and sm.academic_year_id = es.academic_year_id
                      and sm.kind = case es.term when 1 then 'odd' when 2 then 'even' end))
                 and cr.published_at >= max(p.exam_date)) published
      from exam.exam_session es join exam.exam_paper p on p.session_id = es.id
      where es.school_id = public.current_school_id() and es.kind = 'regular'
      group by es.id),
    done as (select * from ex where published is not null order by last_paper desc limit 5),
    appeared as (select count(distinct cr.student_id) n from exam.course_result cr
                  where cr.school_id = public.current_school_id() and cr.attempt = 1 and cr.published_at > now() - interval '12 months'),
    griev as (select count(distinct r.student_id) n, count(*) reqs from exam.reval_request r
               where r.school_id = public.current_school_id() and r.kind in ('revaluation', 'retotalling') and r.created_at > now() - interval '12 months')
    select jsonb_build_object(
      'exams_counted', (select count(*) from done),
      'avg_days_to_result', (select round(avg((published at time zone 'Asia/Kolkata')::date - last_paper), 1) from done),
      'appeared', (select n from appeared),
      'grievance_students', (select n from griev),
      'grievance_requests', (select reqs from griev)))
  end;
$$;
revoke all on function public.naac_exam_metrics() from public, anon;
grant execute on function public.naac_exam_metrics() to authenticated;

create or replace function acad.external_credit_share() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_reg numeric; v_ext numeric;
begin
  if new.status = 'approved' and old.status is distinct from 'approved' then
    select coalesce(sum(c.credits), 0) into v_reg from acad.course_registration r join acad.programme_course pc on pc.id = r.programme_course_id
      join acad.course c on c.id = pc.course_id join public.semester s on s.id = r.semester_id and s.is_current
     where r.student_id = new.student_id and r.status in ('registered', 'approved');
    select coalesce(sum(x.credits), 0) + new.credits into v_ext from acad.external_credit x
     where x.student_id = new.student_id and x.status = 'approved' and x.id <> new.id
       and x.completed_on >= (select s.starts_on from public.semester s where s.school_id = new.school_id and s.is_current limit 1);
    if v_reg > 0 and v_ext > 0.4 * v_reg then
      new.note := left(coalesce(new.note || ' · ', '') || 'Over the 40% limit: ' || v_ext::float8 || ' external credits against ' || v_reg::float8 || ' registered this semester', 300);
    end if;
  end if;
  return new;
end $$;
revoke all on function acad.external_credit_share() from public, anon, authenticated;
drop trigger if exists trg_external_credit_share on acad.external_credit;
create trigger trg_external_credit_share before update of status on acad.external_credit for each row execute function acad.external_credit_share();

create or replace function acad.convocation_hold() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from exam.exam_incident i where i.student_id = new.student_id and i.status = 'open')
     or exists (select 1 from exam.semester_result r where r.student_id = new.student_id and r.withheld_reason is not null) then
    return null;
  end if;
  return new;
end $$;
revoke all on function acad.convocation_hold() from public, anon, authenticated;
drop trigger if exists trg_convocation_hold on acad.convocation_entry;
create trigger trg_convocation_hold before insert on acad.convocation_entry for each row execute function acad.convocation_hold();

commit;
notify pgrst, 'reload schema';

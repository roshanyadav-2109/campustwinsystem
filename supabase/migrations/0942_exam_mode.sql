-- =============================================================================
-- 0942: "Who runs our exams" per institution (colleges and universities).
--   * public.school.exam_mode: 'own' (autonomous college or university: everything here, the default and what every
--     institution had before), 'university' (affiliated college: the university sets papers, values scripts, publishes
--     results and prints grade cards; here: internal marks, attendance eligibility, internal marks export, university
--     result import, revaluation requests sent on), 'mixed' (per programme: public.programme.university_exams).
--   * The database refuses our own result publishing (semester results and supplementary results) and our own
--     revaluation decisions for a programme whose exams the university runs: import its results instead. Menus and
--     screens follow the same setting (question papers, script coding and valuation, publishing, our grade card).
--   * Revaluation requests can be marked "sent to the university" (status forwarded) and closed once the
--     university's revised result is imported.
-- Nothing changes for existing institutions: all start as 'own'.
-- =============================================================================
begin;

alter table public.school add column if not exists exam_mode text not null default 'own';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'school_exam_mode_check' and conrelid = 'public.school'::regclass) then
    alter table public.school add constraint school_exam_mode_check check (exam_mode in ('own', 'university', 'mixed'));
  end if;
end $$;
alter table public.programme add column if not exists university_exams boolean not null default false;

-- does the university run the exams of this programme here? (null programme: the institution as a whole)
create or replace function app.university_runs_exams(p_school bigint, p_programme bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select case s.exam_mode when 'university' then true
                               when 'mixed' then coalesce((select p.university_exams from public.programme p where p.id = p_programme and p.school_id = s.id), false)
                               else false end
                   from public.school s where s.id = p_school), false);
$$;
revoke all on function app.university_runs_exams(bigint, bigint) from public, anon, authenticated;

-- a student's programme in a semester's year
create or replace function app.programme_in_semester(p_student bigint, p_semester bigint) returns bigint
language sql stable security definer set search_path = '' as $$
  select c.programme_id from public.semester sm
  join public.student_enrollment e on e.academic_year_id = sm.academic_year_id and e.student_id = p_student
  join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
  where sm.id = p_semester order by (e.status = 'active') desc limit 1;
$$;
revoke all on function app.programme_in_semester(bigint, bigint) from public, anon, authenticated;

-- what the screens need: the mode and the programmes the university examines
create or replace function public.exam_mode_info() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('mode', s.exam_mode,
    'university_programmes', coalesce((select jsonb_agg(p.id order by p.id) from public.programme p
        where p.school_id = s.id and (s.exam_mode = 'university' or (s.exam_mode = 'mixed' and p.university_exams))), '[]'::jsonb),
    'can_edit', app.grad_admin())
  from public.school s where s.id = public.current_school_id() and public.is_higher_ed(s.id);
$$;
revoke all on function public.exam_mode_info() from public, anon;
grant execute on function public.exam_mode_info() to authenticated;

-- does the university run the exams of this section's programme? (the Results screen)
create or replace function public.section_exams_by_university(p_section bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select app.university_runs_exams(sec.school_id, c.programme_id) from public.section sec join public.class c on c.id = sec.class_id
                   where sec.id = p_section and sec.school_id = public.current_school_id()), false);
$$;
revoke all on function public.section_exams_by_university(bigint) from public, anon;
grant execute on function public.section_exams_by_university(bigint) to authenticated;

create or replace function public.set_exam_mode(p_mode text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_old text;
begin
  if not app.grad_admin() then raise exception 'Only the head, the office or the Controller of Examinations choose who runs the exams'; end if;
  if p_mode not in ('own', 'university', 'mixed') then raise exception 'Choose own, university or mixed'; end if;
  select exam_mode into v_old from public.school where id = v_school;
  if v_old is distinct from p_mode then
    update public.school set exam_mode = p_mode where id = v_school;
    perform app.grad_audit(v_school, 'changed', 'Who runs our exams', v_school,
      'Who runs our exams: ' || case p_mode when 'own' then 'we do' when 'university' then 'the university' else 'depends on the programme' end, array['exam_mode']);
  end if;
end $$;
revoke all on function public.set_exam_mode(text) from public, anon;
grant execute on function public.set_exam_mode(text) to authenticated;

create or replace function public.set_programme_exams_by_university(p_programme bigint, p_university boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_code text;
begin
  if not app.grad_admin() then raise exception 'Only the head, the office or the Controller of Examinations choose who runs the exams'; end if;
  select code into v_code from public.programme where id = p_programme and school_id = v_school;
  if v_code is null then raise exception 'Unknown programme'; end if;
  update public.programme set university_exams = coalesce(p_university, false) where id = p_programme and university_exams is distinct from coalesce(p_university, false);
  if found then
    perform app.grad_audit(v_school, 'changed', 'Who runs our exams', p_programme,
      v_code || ': exams run by ' || case when p_university then 'the university' else 'us' end, array['university_exams']);
  end if;
end $$;
revoke all on function public.set_programme_exams_by_university(bigint, boolean) from public, anon;
grant execute on function public.set_programme_exams_by_university(bigint, boolean) to authenticated;

-- ---- guards -----------------------------------------------------------------------------------
-- our own semester result for a programme the university examines (an import says 'Imported from the university')
create or replace function app.exam_mode_result_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.published_as is not distinct from 'Imported from the university' then return new; end if;
  if (select s.exam_mode from public.school s where s.id = new.school_id) = 'own' then return new; end if;
  if app.university_runs_exams(new.school_id, app.programme_in_semester(new.student_id, new.semester_id)) then
    raise exception 'The university runs the exams of this programme: import its results (University) instead of publishing ours';
  end if;
  return new;
end $$;
revoke all on function app.exam_mode_result_guard() from public, anon, authenticated;
drop trigger if exists trg_exam_mode_result on exam.semester_result;
create trigger trg_exam_mode_result before insert on exam.semester_result for each row execute function app.exam_mode_result_guard();

-- our own supplementary result (publish fills result_id; the university import does not)
create or replace function app.exam_mode_supp_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.result_id is null or old.result_id is not null then return new; end if;
  if (select s.exam_mode from public.school s where s.id = new.school_id) = 'own' then return new; end if;
  if app.university_runs_exams(new.school_id, app.programme_in_semester(new.student_id, new.semester_id)) then
    raise exception 'The university runs the exams of this programme: import its supplementary results (University) instead of publishing ours';
  end if;
  return new;
end $$;
revoke all on function app.exam_mode_supp_guard() from public, anon, authenticated;
drop trigger if exists trg_exam_mode_supp on exam.supp_registration;
create trigger trg_exam_mode_supp before update on exam.supp_registration for each row execute function app.exam_mode_supp_guard();

-- revaluation: decided here only when we run the exams; otherwise it is sent to the university
alter table exam.reval_request drop constraint if exists reval_request_status_check;
alter table exam.reval_request add constraint reval_request_status_check
  check (status in ('requested', 'forwarded', 'revised', 'no_change', 'rejected', 'withdrawn', 'supplied'));

create or replace function app.exam_mode_reval_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.status <> 'requested' or new.status not in ('revised', 'no_change') or new.kind = 'photocopy' then return new; end if;
  if (select s.exam_mode from public.school s where s.id = new.school_id) = 'own' then return new; end if;
  if app.university_runs_exams(new.school_id, app.programme_in_semester(new.student_id,
       coalesce(new.semester_id, (select cr.semester_id from exam.course_result cr where cr.id = new.result_id)))) then
    raise exception 'The university runs the exams of this programme: send the request to the university, then record its answer';
  end if;
  return new;
end $$;
revoke all on function app.exam_mode_reval_guard() from public, anon, authenticated;
drop trigger if exists trg_exam_mode_reval on exam.reval_request;
create trigger trg_exam_mode_reval before update on exam.reval_request for each row execute function app.exam_mode_reval_guard();

-- mark requests as sent to the university
create or replace function public.forward_revaluations(p_ids bigint[]) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not app.can_publish_results() then raise exception 'Revaluation requests are sent on by the Controller of Examinations (or the registrar or office where there is none)'; end if;
  if exists (select 1 from exam.reval_request r where r.id = any(p_ids) and r.school_id = public.current_school_id() and r.invoice_id is not null
             and exists (select 1 from fees.bill i where i.id = r.invoice_id and i.status in ('due', 'part'))) then
    raise exception 'A fee is not paid yet';
  end if;
  update exam.reval_request set status = 'forwarded', decided_by = app.my_staff_id(), decided_at = now()
   where id = any(p_ids) and school_id = public.current_school_id() and status = 'requested' and kind <> 'photocopy';
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.forward_revaluations(bigint[]) from public, anon;
grant execute on function public.forward_revaluations(bigint[]) to authenticated;

-- the university answered (its revised result is imported first): changed or not
create or replace function public.close_forwarded_revaluation(p_id bigint, p_changed boolean, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r exam.reval_request; v_grade text; v_ese numeric;
begin
  if not app.can_publish_results() then raise exception 'Revaluation is closed by the Controller of Examinations (or the registrar or office where there is none)'; end if;
  select * into r from exam.reval_request where id = p_id and school_id = public.current_school_id() for update;
  if r.id is null or r.status <> 'forwarded' then raise exception 'This request was not sent to the university'; end if;
  select cr.grade, cr.ese into v_grade, v_ese from exam.course_result cr where cr.id = r.result_id;
  update exam.reval_request set status = case when p_changed then 'revised' else 'no_change' end, new_grade = v_grade, new_ese = v_ese,
         note = left(coalesce(nullif(btrim(coalesce(p_note, '')), ''), 'Answer from the university'), 300), decided_by = app.my_staff_id(), decided_at = now()
   where id = r.id;
  perform public.notify_family(r.school_id, 'revaluation_decided', 'reval:' || r.id, r.student_id, jsonb_build_object('request', r.id),
    initcap(r.kind) || ' result', coalesce((select code from acad.course where id = r.course_id), 'Course') || ': ' || case when p_changed then 'revised by the university' else 'no change' end,
    '/dashboard/results');
end $$;
revoke all on function public.close_forwarded_revaluation(bigint, boolean, text) from public, anon;
grant execute on function public.close_forwarded_revaluation(bigint, boolean, text) to authenticated;

-- the side menu's facts gain the exam mode (the rest as before)
create or replace function public.my_menu_facts()
 returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'exam_cell', exists (select 1 from public.staff_position p join public.position_title t on t.id = p.title_id join public.staff s on s.id = p.staff_id
                          where p.school_id = public.current_school_id() and t.access_type in ('exams_head', 'exams_deputy', 'exams_staff')
                            and p.starts_on <= current_date and (p.ends_on is null or p.ends_on >= current_date) and s.left_on is null),
    'setter', exists (select 1 from exam.question_paper q where q.setter_id = app.my_staff_id() or q.moderator_id = app.my_staff_id()),
    'duty', exists (select 1 from exam.exam_duty d where d.staff_id = app.my_staff_id() and d.exam_date >= current_date - 30),
    'scripts', exists (select 1 from exam.exam_script x where x.evaluator_id = app.my_staff_id()),
    'rider', exists (select 1 from ops.student_transport st where st.is_active
                       and (st.student_id = app.me_student() or st.student_id in (select app.my_owned_students()))),
    'exam_mode', (select s.exam_mode from public.school s where s.id = public.current_school_id()));
$$;
revoke all on function public.my_menu_facts() from public, anon;
grant execute on function public.my_menu_facts() to authenticated;

-- QA group's two test colleges: one affiliated (university runs its exams), one runs its own, so testers see both
update public.school set exam_mode = 'university' where slug = 'qa-vcc-jaipur' and institution_type = 'college' and exam_mode = 'own';
commit;
notify pgrst, 'reload schema';

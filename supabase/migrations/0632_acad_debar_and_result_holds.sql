-- 0632 Academics conditions (02-academics.md, I/K/M): a malpractice debar now blocks later exams; holding a result is
-- logged and the student told.
--
--  * exam.exam_incident.debar_until: set when the Controller records a "debar" penalty (public.decide_incident gains
--    p_debar_until; default 180 days from the decision, about one semester; at most five years).
--  * app.debarred_until(student): the latest debar end still running (null when none).
--  * Triggers on exam.exam_registration, exam.supp_registration and exam.exam_admit_card: a debarred student cannot be
--    registered or given a hall ticket. A student or parent asking is told why; the exam cell's "register everyone" and
--    hall-ticket runs skip the student instead of failing the whole run.
--  * public.withhold_result: holding or releasing is logged (audit trigger on withheld_reason) and the family told in-app.
--  Malpractice and shortage holds stay worked out at read time (public.result_hold_reason); Placement reading through it
--  is the links agent's fix (09-links.md), so no hold is copied onto the line here.
begin;

alter table exam.exam_incident add column if not exists debar_until date;

create or replace function app.debarred_until(p_student bigint) returns date
language sql stable security definer set search_path = '' as $$
  select max(i.debar_until) from exam.exam_incident i
   where i.student_id = p_student and i.status = 'penalised' and i.penalty = 'debar'
     and i.debar_until >= (now() at time zone 'Asia/Kolkata')::date;
$$;
revoke all on function app.debarred_until(bigint) from public, anon;
grant execute on function app.debarred_until(bigint) to authenticated;

create or replace function exam.refuse_debarred() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_until date := app.debarred_until(new.student_id);
begin
  if v_until is null then return new; end if;
  -- the exam cell's bulk runs skip the student; anyone else is told why
  if coalesce(app.is_exams(), false) or coalesce(app.is_admin_scope(), false) then return null; end if;
  raise exception 'Debarred from examinations until % (malpractice decision). Ask the Controller of Examinations.', to_char(v_until, 'DD Mon YYYY');
end $$;
revoke all on function exam.refuse_debarred() from public, anon, authenticated;

drop trigger if exists trg_refuse_debarred on exam.exam_registration;
create trigger trg_refuse_debarred before insert on exam.exam_registration for each row execute function exam.refuse_debarred();
drop trigger if exists trg_refuse_debarred on exam.supp_registration;
create trigger trg_refuse_debarred before insert on exam.supp_registration for each row execute function exam.refuse_debarred();
drop trigger if exists trg_refuse_debarred on exam.exam_admit_card;
create trigger trg_refuse_debarred before insert on exam.exam_admit_card for each row execute function exam.refuse_debarred();

drop function if exists public.decide_incident(bigint, text, text, text);
create function public.decide_incident(p_id bigint, p_status text, p_decision text, p_penalty text default null, p_debar_until date default null)
returns void language plpgsql security definer set search_path = '' as $function$
declare i exam.exam_incident; v_pen text := case when p_status = 'penalised' then coalesce(p_penalty, 'warning') end;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not app.can_publish_results() then raise exception 'Malpractice is decided by the Controller of Examinations'; end if;
  if p_status not in ('cleared', 'penalised') then raise exception 'Clear it or record the penalty'; end if;
  if v_pen is not null and v_pen not in ('warning', 'cancel_paper', 'cancel_all', 'debar') then raise exception 'Unknown penalty'; end if;
  if v_pen = 'debar' and p_debar_until is not null and (p_debar_until <= v_today or p_debar_until > v_today + 1830) then
    raise exception 'The debar ends after today and within five years';
  end if;
  update exam.exam_incident set status = p_status, penalty = v_pen, decision = left(trim(coalesce(p_decision, '')), 300), decided_by = app.my_staff_id(),
         debar_until = case when v_pen = 'debar' then coalesce(p_debar_until, v_today + 180) end
   where id = p_id and school_id = public.current_school_id() and status = 'open' returning * into i;
  if i.id is null then raise exception 'This report is already decided'; end if;
  -- the paper written in that sitting scores zero
  if v_pen in ('cancel_paper', 'cancel_all') then
    update exam.exam_script x set marks = 0, is_absent = false, status = 'marked'
    from exam.exam_paper p where p.id = x.paper_id and p.session_id = i.session_id and x.student_id = i.student_id and x.status <> 'decoded'
      and (v_pen = 'cancel_all' or (p.exam_date = i.exam_date and p.starts_at = i.starts_at));
    update exam.mark m set marks_obtained = 0, is_absent = false
    from exam.assessment a join exam.exam_paper p on p.id = a.exam_paper_id
    where a.id = m.assessment_id and m.student_id = i.student_id and p.session_id = i.session_id
      and (v_pen = 'cancel_all' or (p.exam_date = i.exam_date and p.starts_at = i.starts_at));
  end if;
  perform public.notify_family(i.school_id, 'malpractice_decided', 'malpractice:' || i.id, i.student_id,
    jsonb_build_object('decision', coalesce(nullif(i.decision, ''), case p_status when 'cleared' then 'Cleared' else initcap(replace(v_pen, '_', ' ')) end)
      || case when v_pen = 'debar' then ' (debarred from examinations until ' || to_char(i.debar_until, 'DD Mon YYYY') || ')' else '' end),
    'Exam malpractice report decided', case p_status when 'cleared' then 'The report was cleared. {decision}' else 'Decision: {decision}' end, '/dashboard/results');
end $function$;
revoke all on function public.decide_incident(bigint, text, text, text, date) from public, anon;
grant execute on function public.decide_incident(bigint, text, text, text, date) to authenticated;

-- holding and releasing a result: logged, and the family told
drop trigger if exists trg_log_result_hold on exam.semester_result;
create trigger trg_log_result_hold after update of withheld_reason on exam.semester_result
  for each row when (old.withheld_reason is distinct from new.withheld_reason) execute function public.log_change('Result hold');

create or replace function public.withhold_result(p_semester bigint, p_student bigint, p_reason text)
returns void language plpgsql security definer set search_path = '' as $function$
declare v_old text; v_new text := nullif(left(trim(coalesce(p_reason, '')), 200), ''); v_school bigint := public.current_school_id(); v_sem text;
begin
  if not (coalesce(app.is_office(), false) or app.is_exams()) then raise exception 'Only the office or the exam cell can hold back results'; end if;
  select withheld_reason into v_old from exam.semester_result where semester_id = p_semester and student_id = p_student and school_id = v_school for update;
  if not found then raise exception 'No published result for this student in that semester'; end if;
  if v_old is not distinct from v_new then return; end if;
  update exam.semester_result set withheld_reason = v_new
   where semester_id = p_semester and student_id = p_student and school_id = v_school;
  select name into v_sem from public.semester where id = p_semester;
  perform public.notify_family(v_school, 'announcement', 'result-hold:' || p_semester || ':' || p_student || ':' || extract(epoch from now())::bigint, p_student,
    '{}'::jsonb, case when v_new is null then 'Result released' else 'Result held back' end,
    case when v_new is null then 'The result for ' || coalesce(v_sem, 'the semester') || ' is released.'
         else 'The result for ' || coalesce(v_sem, 'the semester') || ' is held back: ' || v_new end,
    '/dashboard/results');
end $function$;

commit;
notify pgrst, 'reload schema';

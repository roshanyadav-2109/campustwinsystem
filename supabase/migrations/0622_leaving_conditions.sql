-- 0622 Leaving conditions (phase 2, admission/leaving owner).
-- * Graduation undone (a wrong student on the roll, within 30 days) or degree revoked (fraud/malpractice, by order):
--   public.withdraw_graduation, head only. A student_exit row from 'alumni' to anything else = "graduation withdrawn".
-- * Leavers report by reason (UDISE+/AISHE dropouts, management): public.leavers_report.
-- * Long absence flag (absent N marked school days in a row): public.long_absentees.
begin;

alter table acad.convocation_entry add column if not exists revoked_at timestamptz,
  add column if not exists revoke_reason text check (revoke_reason is null or char_length(revoke_reason) <= 300),
  add column if not exists revoke_order text check (revoke_order is null or char_length(revoke_order) <= 80);

create or replace function public.withdraw_graduation(p_student bigint, p_mode text, p_reason text, p_order text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); s public.student; e acad.convocation_entry; v_reason text := left(nullif(btrim(coalesce(p_reason, '')), ''), 300);
  v_order text := left(nullif(btrim(coalesce(p_order, '')), ''), 80); n int := 0;
begin
  if not coalesce(app.is_head(), false) then raise exception 'Only the head (Vice-Chancellor or Principal) can withdraw a graduation'; end if;
  if p_mode not in ('undo', 'revoke') then raise exception 'Choose undo (a mistake) or revoke (degree withdrawn by order)'; end if;
  if v_reason is null then raise exception 'Give the reason'; end if;
  if p_mode = 'revoke' and v_order is null then raise exception 'Give the order number of the decision'; end if;
  select * into s from public.student where id = p_student and school_id = v_school for update;
  if s.id is null then raise exception 'Unknown student'; end if;
  if s.status <> 'alumni' then raise exception 'This student is not a graduate here'; end if;
  select * into e from acad.convocation_entry where student_id = s.id and school_id = v_school and graduated_at is not null and revoked_at is null;
  if p_mode = 'undo' then
    if e.id is not null and e.graduated_at < now() - interval '30 days' then
      raise exception 'More than 30 days have passed since the convocation; use revoke with an order instead';
    end if;
    if e.id is null and s.left_on < (now() at time zone 'Asia/Kolkata')::date - 30 then
      raise exception 'More than 30 days have passed; use revoke with an order instead';
    end if;
    -- off the roll of that convocation (so a later convocation can take the student), and the leaver's promotion row
    if e.id is not null then
      perform app.grad_audit(v_school, 'deleted', 'Convocation roll', e.convocation_id, s.full_name || ': graduation undone: ' || v_reason, array['roll']);
      delete from acad.convocation_entry where id = e.id;
    end if;
    delete from acad.promotion p where p.student_id = s.id and p.outcome = 'graduated'
      and p.to_year_id = (select p2.to_year_id from acad.promotion p2 where p2.student_id = s.id and p2.outcome = 'graduated' order by p2.created_at desc limit 1);
    update public.student set status = case when public.is_higher_ed(v_school) then 'completed_pending' else 'active' end where id = s.id;
  else
    if e.id is not null then
      update acad.convocation_entry set revoked_at = now(), revoke_reason = v_reason, revoke_order = v_order where id = e.id;
    end if;
    update exam.transcript_issue set revoked_at = now() where student_id = s.id and revoked_at is null;
    get diagnostics n = row_count;
    update public.student set status = 'discontinued', left_reason = 'other', exit_remark = left('Degree revoked (' || v_order || '): ' || v_reason, 200) where id = s.id;
  end if;
  update public.student_exit set note = left(case p_mode when 'undo' then 'Graduation undone: ' else 'Degree revoked (' || v_order || '): ' end || v_reason, 300)
   where id = (select max(x.id) from public.student_exit x where x.student_id = s.id);
  return jsonb_build_object('status', (select status from public.student where id = s.id), 'transcripts_revoked', n);
end $$;

-- leavers by reason and class, for a date range (management, head, office)
create or replace function public.leavers_report(p_from date, p_to date)
returns table(reason text, to_status text, class_name text, students bigint)
language sql stable security definer set search_path = '' as $$
  select coalesce(x.reason, 'not given'), x.to_status, coalesce(c.name, '-'), count(distinct x.student_id)
  from public.student_exit x
  left join lateral (select en.section_id from public.student_enrollment en join public.academic_year y on y.id = en.academic_year_id
                      where en.student_id = x.student_id and y.start_date <= x.on_date order by y.start_date desc limit 1) en on true
  left join public.section sec on sec.id = en.section_id left join public.class c on c.id = sec.class_id
  where x.school_id = public.current_school_id() and x.kind in ('left', 'graduated') and x.on_date between p_from and p_to
    and (coalesce(app.is_admin_scope(), false) or coalesce(app.is_head(), false) or coalesce(app.is_management(), false))
    -- the latest change of each student in the range only (a leave later undone is not counted)
    and x.id = (select max(x2.id) from public.student_exit x2 where x2.student_id = x.student_id and x2.on_date between p_from and p_to)
  group by 1, 2, 3 order by 4 desc $$;

-- students absent on at least p_days marked school days in a row (the last 120 days), still on the rolls
create or replace function public.long_absentees(p_days integer default 30)
returns table(student_id bigint, full_name text, admission_no text, class_section text, absent_days bigint, absent_since date)
language sql stable security definer set search_path = '' as $$
  with me as (select public.current_school_id() sid where coalesce(app.is_admin_scope(), false) or coalesce(app.is_head(), false)
                or coalesce(app.is_management(), false) or coalesce(app.is_erp_coordinator(), false)),
  recent as materialized (
    select a.student_id, a.on_date, a.status::text st from acad.attendance_record a, me
    where a.school_id = me.sid and a.period is null and a.on_date >= (now() at time zone 'Asia/Kolkata')::date - 120 and a.status::text <> 'holiday'),
  last_ok as (select r.student_id, max(r.on_date) d from recent r where r.st <> 'absent' group by 1),
  run as (select r.student_id, count(*) n, min(r.on_date) since from recent r left join last_ok l on l.student_id = r.student_id
          where r.st = 'absent' and r.on_date > coalesce(l.d, date '1900-01-01') group by 1)
  select st.id, st.full_name, st.admission_no, c.name || '-' || sec.name, run.n, run.since
  from run join public.student st on st.id = run.student_id and st.status in ('active', 'suspended')
  left join lateral (select en.section_id from public.student_enrollment en where en.student_id = st.id and en.status = 'active' order by en.academic_year_id desc limit 1) en on true
  left join public.section sec on sec.id = en.section_id left join public.class c on c.id = sec.class_id
  where run.n >= greatest(coalesce(p_days, 30), 3)
  order by run.n desc limit 500 $$;

revoke all on function public.withdraw_graduation(bigint, text, text, text), public.leavers_report(date, date), public.long_absentees(integer) from public, anon;
grant execute on function public.withdraw_graduation(bigint, text, text, text), public.leavers_report(date, date), public.long_absentees(integer) to authenticated;

commit;
notify pgrst, 'reload schema';

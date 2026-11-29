-- =============================================================================
-- 0252: school home panels and two approvals (role review, 29 Nov 2026).
--   * One read per home panel: teacher_my_day, class_summary, guardian_home,
--     student_today. Each checks who is asking and reads only this school.
--   * Student menu: a school can choose to show Fees and Leave to students
--     (off by default; parents handle them). Stored as module overrides so a
--     plan change keeps the choice.
--   * Marks (schools): teachers enter and send for approval; only the
--     principal releases (or takes back) marks. Colleges are unchanged.
--   * Promotion (schools): the class teacher recommends, the principal
--     approves; the office's promotion must match an approved recommendation.
-- =============================================================================

-- ---------- helpers ----------
create or replace function app.is_school_edition() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.institution_type = 'school' and s.university_id is null
                     from public.school s where s.id = public.current_school_id()), false);
$$;
grant execute on function app.is_school_edition() to authenticated;

create or replace function app.section_label(p_section bigint) returns text
language sql stable security definer set search_path = '' as $$
  select c.name || '-' || s.name from public.section s join public.class c on c.id = s.class_id where s.id = p_section;
$$;

-- ---------- student menu choices ----------
create or replace function public.set_student_views(p_fees boolean, p_leave boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v jsonb := jsonb_build_object('student_fees', coalesce(p_fees, false), 'student_leave', coalesce(p_leave, false));
begin
  if not app.is_admin_scope() then raise exception 'Only the principal or the office can change this.'; end if;
  if not app.is_school_edition() then raise exception 'This setting is for schools.'; end if;
  update public.school set module_overrides = coalesce(module_overrides, '{}'::jsonb) || v,
                           modules = coalesce(modules, '{}'::jsonb) || v
   where id = public.current_school_id();
end $$;
revoke all on function public.set_student_views(boolean, boolean) from public, anon;
grant execute on function public.set_student_views(boolean, boolean) to authenticated;

-- ---------- teacher: my day ----------
create or replace function public.teacher_my_day() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_staff bigint := app.my_staff_id(); v_school bigint := public.current_school_id();
  v_year bigint := app.current_year_id(); v_today date := app.school_today();
  v_dow int := extract(isodow from app.school_today())::int;
  v_periods jsonb; v_subs jsonb; v_check int; v_marks jsonb; v_leave jsonb;
begin
  if v_staff is null then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object('period', s.period_no, 'label', coalesce(p.label, 'Period ' || s.period_no),
           'start', to_char(p.start_time, 'HH24:MI'), 'end', to_char(p.end_time, 'HH24:MI'),
           'section', app.section_label(s.section_id), 'subject', sj.name, 'room', s.room) order by s.period_no), '[]')
    into v_periods
    from public.timetable_slot s
    left join public.timetable_period p on p.school_id = v_school and p.period_no = s.period_no
    left join public.subject sj on sj.id = s.subject_id
   where s.school_id = v_school and s.academic_year_id = v_year and s.staff_id = v_staff and s.day_of_week = v_dow;

  select coalesce(jsonb_agg(jsonb_build_object('period', s.period_no, 'label', coalesce(p.label, 'Period ' || s.period_no),
           'start', to_char(p.start_time, 'HH24:MI'), 'section', app.section_label(s.section_id), 'subject', sj.name) order by s.period_no), '[]')
    into v_subs
    from public.substitution sb join public.timetable_slot s on s.id = sb.slot_id
    left join public.timetable_period p on p.school_id = v_school and p.period_no = s.period_no
    left join public.subject sj on sj.id = s.subject_id
   where sb.school_id = v_school and sb.on_date = v_today and sb.substitute_staff_id = v_staff;

  select count(*) into v_check
    from public.homework_submission hs join public.homework h on h.id = hs.homework_id
   where h.school_id = v_school and h.created_by = v_staff and hs.checked_at is null;

  select coalesce(jsonb_agg(x order by x->>'date'), '[]') into v_marks from (
    select jsonb_build_object('id', a.id, 'name', a.name, 'date', a.assessed_on, 'section', app.section_label(a.section_id),
             'subject', sj.name, 'missing', e.n - coalesce(m.n, 0),
             'approval', a.approval) as x
      from public.assessment a
      join public.subject sj on sj.id = a.subject_id
      join lateral (select count(*) n from public.student_enrollment en where en.section_id = a.section_id and en.academic_year_id = a.academic_year_id) e on true
      left join lateral (select count(*) n from public.mark mk where mk.assessment_id = a.id
                           and (mk.marks_obtained is not null or mk.is_absent or coalesce(mk.is_exempt, false) or mk.grade is not null)) m on true
     where a.school_id = v_school and a.academic_year_id = v_year and not a.is_published and a.assessed_on <= v_today + 7
       and (a.section_id in (select app.my_ct_sections())
            or (a.section_id, a.subject_id) in (select section_id, subject_id from app.my_allot_pairs()))
       and (e.n - coalesce(m.n, 0) > 0 or a.approval = 'returned')
     order by a.assessed_on limit 6) q;

  select coalesce(jsonb_agg(jsonb_build_object('name', t.name, 'paid', t.is_paid, 'allowed', t.days_per_year,
           'left', greatest(0, t.days_per_year - coalesce(u.days, 0)), 'taken', coalesce(u.days, 0)) order by t.name), '[]')
    into v_leave
    from public.staff_leave_type t
    left join lateral (select sum(l.days) days from public.staff_leave l
                        where l.staff_id = v_staff and l.leave_type_id = t.id and l.academic_year_id = v_year and l.status = 'approved') u on true
   where t.school_id = v_school and t.active;

  return jsonb_build_object('periods', v_periods, 'substitutions', v_subs, 'to_check', v_check, 'marks', v_marks, 'leave', v_leave,
                            'weekday', v_dow);
end $$;
revoke all on function public.teacher_my_day() from public, anon;
grant execute on function public.teacher_my_day() to authenticated;

-- ---------- class teacher: class summary ----------
create or replace function public.class_summary(p_section bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_school bigint := public.current_school_id(); v_year bigint := app.current_year_id(); v_today date := app.school_today();
  r jsonb;
begin
  if not exists (select 1 from public.section s where s.id = p_section and s.school_id = v_school) then return null; end if;
  if not (p_section in (select app.my_ct_sections()) or app.is_admin_scope()) then return null; end if;
  select jsonb_build_object(
    'label', app.section_label(p_section),
    'size', (select count(*) from public.student_enrollment e where e.section_id = p_section and e.academic_year_id = v_year),
    'marked', exists (select 1 from public.attendance_record a where a.section_id = p_section and a.on_date = v_today),
    'absent', coalesce((select jsonb_agg(n order by n) from (
                 select distinct st.full_name n from public.attendance_record a join public.student st on st.id = a.student_id
                  where a.section_id = p_section and a.on_date = v_today and a.status::text = 'absent' limit 30) z), '[]'),
    'leave_pending', (select count(*) from public.leave_application l where l.section_id = p_section and l.status::text = 'pending'),
    'at_risk', (select count(distinct f.student_id) from public.slippage_flag f where f.section_id = p_section and f.academic_year_id = v_year and f.is_active),
    'fee_defaulters', (select count(distinct i.student_id) from public.fee_invoice i
                        where i.section_id = p_section and i.academic_year_id = v_year and i.status in ('due', 'part') and i.due_date < v_today),
    'birthdays', coalesce((select jsonb_agg(jsonb_build_object('name', b.full_name, 'on', b.on_day) order by b.on_day) from (
                 select st.full_name, (v_today + d.k) on_day
                   from public.student_enrollment e join public.student st on st.id = e.student_id
                   cross join generate_series(0, 6) d(k)
                  where e.section_id = p_section and e.academic_year_id = v_year and st.dob is not null
                    and to_char(st.dob, 'MM-DD') = to_char(v_today + d.k, 'MM-DD')) b), '[]')
  ) into r;
  return r;
end $$;
revoke all on function public.class_summary(bigint) from public, anon;
grant execute on function public.class_summary(bigint) to authenticated;

-- ---------- parent home ----------
create or replace function public.guardian_home() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_year bigint := app.current_year_id(); v_today date := app.school_today();
begin
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', st.id, 'name', st.full_name, 'section', app.section_label(e.section_id), 'roll', e.roll_no,
      'fee_due', coalesce((select sum(i.amount - i.paid_amount) from public.fee_invoice i
                            where i.student_id = st.id and i.status in ('due', 'part')), 0),
      'fee_next', (select min(i.due_date) from public.fee_invoice i where i.student_id = st.id and i.status in ('due', 'part')),
      'attendance', (select case when bool_or(a.status::text = 'absent') then 'absent'
                                 when bool_or(a.status::text = 'late') then 'late'
                                 when count(*) > 0 then 'present' end
                       from public.attendance_record a where a.student_id = st.id and a.on_date = v_today),
      'homework', coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'title', h.title, 'subject', sj.name, 'due', h.due_date,
                                   'done', exists (select 1 from public.homework_submission hs where hs.homework_id = h.id and hs.student_id = st.id))
                                   order by h.due_date)
                              from public.homework h join public.subject sj on sj.id = h.subject_id
                             where h.section_id = e.section_id and h.academic_year_id = v_year and h.due_date between v_today and v_today + 1), '[]')
    ) order by st.full_name)
    from public.student st
    join public.student_enrollment e on e.student_id = st.id and e.academic_year_id = v_year
   where st.school_id = v_school and st.id in (select app.my_owned_students())), '[]');
end $$;
revoke all on function public.guardian_home() from public, anon;
grant execute on function public.guardian_home() to authenticated;

-- ---------- student: today ----------
create or replace function public.student_today() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_school bigint := public.current_school_id(); v_year bigint := app.current_year_id(); v_today date := app.school_today();
  v_dow int := extract(isodow from app.school_today())::int; v_stu bigint := app.me_student(); v_sec bigint;
begin
  if v_stu is null then return null; end if;
  select e.section_id into v_sec from public.student_enrollment e where e.student_id = v_stu and e.academic_year_id = v_year;
  if v_sec is null then return null; end if;
  return jsonb_build_object(
    'periods', coalesce((select jsonb_agg(jsonb_build_object('period', s.period_no, 'label', coalesce(p.label, 'Period ' || s.period_no),
                 'start', to_char(p.start_time, 'HH24:MI'), 'end', to_char(p.end_time, 'HH24:MI'), 'subject', sj.name, 'room', s.room) order by s.period_no)
               from public.timetable_slot s
               left join public.timetable_period p on p.school_id = v_school and p.period_no = s.period_no
               left join public.subject sj on sj.id = s.subject_id
              where s.school_id = v_school and s.academic_year_id = v_year and s.section_id = v_sec and s.day_of_week = v_dow), '[]'),
    'homework', coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'title', h.title, 'subject', sj.name, 'due', h.due_date) order by h.due_date)
               from public.homework h join public.subject sj on sj.id = h.subject_id
              where h.section_id = v_sec and h.academic_year_id = v_year and h.due_date between v_today and v_today + 7
                and not exists (select 1 from public.homework_submission hs where hs.homework_id = h.id and hs.student_id = v_stu)), '[]'),
    'tests', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'opens', t.opens_at, 'closes', t.closes_at) order by t.opens_at)
               from public.test_paper t
              where t.school_id = v_school and t.published and v_sec = any(t.section_ids)
                and coalesce(t.closes_at, t.opens_at + interval '1 day') > now() and t.opens_at < now() + interval '7 days'), '[]'));
end $$;
revoke all on function public.student_today() from public, anon;
grant execute on function public.student_today() to authenticated;

-- ---------- marks approval (schools) ----------
alter table public.assessment add column if not exists approval text not null default 'draft'
  check (approval in ('draft', 'submitted', 'returned'));
alter table public.assessment add column if not exists approval_note text check (approval_note is null or char_length(approval_note) <= 500);
alter table public.assessment add column if not exists submitted_by bigint references public.staff(id) on delete set null;
alter table public.assessment add column if not exists submitted_at timestamptz;
alter table public.assessment add column if not exists released_by bigint references public.staff(id) on delete set null;
create index if not exists idx_assessment_submitted on public.assessment (school_id) where approval = 'submitted' and not is_published;

-- Only the principal may release or take back marks in a school. Teachers move
-- an assessment between draft and submitted. The server's own key (no user) is not limited.
create or replace function public.guard_marks_release() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_school_ed boolean;
begin
  if auth.uid() is null then return new; end if;
  select s.institution_type = 'school' and s.university_id is null into v_school_ed from public.school s where s.id = new.school_id;
  if not coalesce(v_school_ed, false) then return new; end if;
  if tg_op = 'INSERT' then
    if new.is_published and not app.is_principal() then new.is_published := false; new.published_at := null; end if;
    return new;
  end if;
  if new.is_published is distinct from old.is_published and not app.is_principal() then
    raise exception 'Only the principal can release or take back marks. Send them for approval instead.';
  end if;
  if new.approval is distinct from old.approval and new.approval = 'returned' and not app.is_principal() then
    raise exception 'Only the principal can return marks.';
  end if;
  if new.is_published and not old.is_published then
    new.approval := 'draft'; new.released_by := app.my_staff_id(); new.published_at := coalesce(new.published_at, now());
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_marks_release on public.assessment;
create trigger trg_guard_marks_release before insert or update on public.assessment
  for each row execute function public.guard_marks_release();

create or replace function public.submit_marks_for_approval(p_assessment bigint, p_submit boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.assessment%rowtype;
begin
  select * into a from public.assessment where id = p_assessment and school_id = public.current_school_id();
  if not found then raise exception 'This exam no longer exists.'; end if;
  if not (a.section_id in (select app.my_ct_sections())
          or (a.section_id, a.subject_id) in (select section_id, subject_id from app.my_allot_pairs())) then
    raise exception 'Only a teacher of this class and subject can send these marks.';
  end if;
  if a.is_published then raise exception 'These marks are already released.'; end if;
  update public.assessment set approval = case when p_submit then 'submitted' else 'draft' end,
         submitted_by = case when p_submit then app.my_staff_id() else submitted_by end,
         submitted_at = case when p_submit then now() else submitted_at end,
         approval_note = case when p_submit then null else approval_note end
   where id = p_assessment;
end $$;
revoke all on function public.submit_marks_for_approval(bigint, boolean) from public, anon;
grant execute on function public.submit_marks_for_approval(bigint, boolean) to authenticated;

create or replace function public.decide_marks(p_assessment bigint, p_release boolean, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_principal() then raise exception 'Only the principal can approve marks.'; end if;
  if not exists (select 1 from public.assessment where id = p_assessment and school_id = public.current_school_id()) then
    raise exception 'This exam no longer exists.';
  end if;
  if p_release then
    update public.assessment set is_published = true, published_at = now() where id = p_assessment;
  else
    update public.assessment set approval = 'returned', approval_note = nullif(btrim(coalesce(p_note, '')), '') where id = p_assessment and not is_published;
  end if;
end $$;
revoke all on function public.decide_marks(bigint, boolean, text) from public, anon;
grant execute on function public.decide_marks(bigint, boolean, text) to authenticated;

create or replace function public.marks_for_approval() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not app.is_principal() then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'date', a.assessed_on, 'max', a.max_marks,
             'section', app.section_label(a.section_id), 'section_id', a.section_id, 'subject', sj.name,
             'by', sf.full_name, 'at', a.submitted_at,
             'entered', (select count(*) from public.mark m where m.assessment_id = a.id and (m.marks_obtained is not null or m.is_absent or m.grade is not null)),
             'size', (select count(*) from public.student_enrollment e where e.section_id = a.section_id and e.academic_year_id = a.academic_year_id))
             order by a.submitted_at)
      from public.assessment a join public.subject sj on sj.id = a.subject_id
      left join public.staff sf on sf.id = a.submitted_by
     where a.school_id = public.current_school_id() and a.approval = 'submitted' and not a.is_published), '[]'::jsonb) end;
$$;
revoke all on function public.marks_for_approval() from public, anon;
grant execute on function public.marks_for_approval() to authenticated;

-- ---------- promotion: recommend then approve (schools) ----------
create table if not exists public.promotion_recommendation (
  id             bigint generated always as identity primary key,
  school_id      bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  student_id     bigint not null references public.student(id) on delete cascade,
  from_year_id   bigint not null references public.academic_year(id) on delete cascade,
  to_year_id     bigint not null references public.academic_year(id) on delete cascade,
  section_id     bigint not null references public.section(id) on delete cascade,
  outcome        text not null check (outcome in ('promoted', 'retained', 'transferred', 'graduated')),
  remark         text check (remark is null or char_length(remark) <= 300),
  status         text not null default 'recommended' check (status in ('recommended', 'approved', 'returned')),
  recommended_by bigint references public.staff(id) on delete set null,
  recommended_at timestamptz not null default now(),
  decided_by     bigint references public.staff(id) on delete set null,
  decided_at     timestamptz,
  decision_note  text check (decision_note is null or char_length(decision_note) <= 300),
  unique (student_id, to_year_id)
);
create index if not exists idx_promo_rec_section on public.promotion_recommendation (section_id, to_year_id);
create index if not exists idx_promo_rec_school on public.promotion_recommendation (school_id, status);
alter table public.promotion_recommendation enable row level security;
drop policy if exists tenant_isolation on public.promotion_recommendation;
create policy tenant_isolation on public.promotion_recommendation as restrictive for all to authenticated
  using (school_id = public.current_school_id()) with check (school_id = public.current_school_id());
drop policy if exists promo_rec_read on public.promotion_recommendation;
create policy promo_rec_read on public.promotion_recommendation for select to authenticated
  using ((select app.is_admin_scope()) or section_id in (select app.my_ct_sections()));
revoke insert, update, delete on public.promotion_recommendation from anon, authenticated;
grant select on public.promotion_recommendation to authenticated;

create or replace function public.recommend_promotion(p_from_year bigint, p_to_year bigint, p_rows jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare r jsonb; v_sec bigint; v_n int := 0; v_school bigint := public.current_school_id();
begin
  if not exists (select 1 from public.academic_year y where y.id = p_to_year and y.school_id = v_school)
     or not exists (select 1 from public.academic_year y where y.id = p_from_year and y.school_id = v_school) then
    raise exception 'Choose this school''s years.';
  end if;
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    select e.section_id into v_sec from public.student_enrollment e
     where e.student_id = (r->>'student_id')::bigint and e.academic_year_id = p_from_year;
    if v_sec is null or v_sec not in (select app.my_ct_sections()) then
      raise exception 'You can only recommend for students of your own class.';
    end if;
    if (r->>'outcome') not in ('promoted', 'retained', 'transferred', 'graduated') then raise exception 'Choose an outcome for every student.'; end if;
    insert into public.promotion_recommendation (school_id, student_id, from_year_id, to_year_id, section_id, outcome, remark, recommended_by)
      values (v_school, (r->>'student_id')::bigint, p_from_year, p_to_year, v_sec, r->>'outcome', nullif(btrim(coalesce(r->>'remark', '')), ''), app.my_staff_id())
    on conflict (student_id, to_year_id) do update
      set outcome = excluded.outcome, remark = excluded.remark, recommended_by = excluded.recommended_by,
          recommended_at = now(), status = 'recommended', decided_by = null, decided_at = null, decision_note = null
      where promotion_recommendation.status <> 'approved';
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function public.recommend_promotion(bigint, bigint, jsonb) from public, anon;
grant execute on function public.recommend_promotion(bigint, bigint, jsonb) to authenticated;

create or replace function public.decide_promotion(p_ids bigint[], p_approve boolean, p_note text default null) returns int
language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  if not app.is_principal() then raise exception 'Only the principal can approve promotions.'; end if;
  update public.promotion_recommendation
     set status = case when p_approve then 'approved' else 'returned' end,
         decided_by = app.my_staff_id(), decided_at = now(), decision_note = nullif(btrim(coalesce(p_note, '')), '')
   where id = any(p_ids) and school_id = public.current_school_id();
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function public.decide_promotion(bigint[], boolean, text) from public, anon;
grant execute on function public.decide_promotion(bigint[], boolean, text) to authenticated;

-- The office's promotion must match a recommendation the principal approved
-- (where one exists). Classes with no recommendation are decided as before.
create or replace function public.guard_promotion_recommendation() returns trigger
language plpgsql security definer set search_path = '' as $$
declare rec public.promotion_recommendation%rowtype; v_school_ed boolean;
begin
  if auth.uid() is null then return new; end if;
  select s.institution_type = 'school' and s.university_id is null into v_school_ed from public.school s where s.id = new.school_id;
  if not coalesce(v_school_ed, false) then return new; end if;
  select * into rec from public.promotion_recommendation where student_id = new.student_id and to_year_id = new.to_year_id;
  if not found then return new; end if;
  if rec.status <> 'approved' then
    raise exception 'The class teacher''s recommendation for this student is waiting for the principal''s approval.';
  end if;
  if rec.outcome <> new.outcome then
    raise exception 'This differs from the approved recommendation (%). Ask the class teacher to recommend again.', rec.outcome;
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_promotion_recommendation on public.promotion;
create trigger trg_guard_promotion_recommendation before insert or update on public.promotion
  for each row execute function public.guard_promotion_recommendation();

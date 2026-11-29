-- =============================================================================
-- 0249 (part 2): the institution's top head (Management), the principal/office
-- split, and a discipline log.
--
-- * Management (staff role 'management', or a college/university 'governing'
--   position): reads everything in its institution, changes nothing except the
--   institution-owner settings (payment gateway, sign-in methods, plan requests,
--   positions). It never picks up office edit powers through its staff record.
--   The institution names the title (Founder, Chairman, Director, Trustee...).
-- * Owner settings: once an institution has a Management person, only they
--   change payment gateways, sign-in methods and plan requests. Until then the
--   office/principal keep doing it, so no institution is locked out.
-- * University-wide head and governing positions count on every campus of the
--   university (before, only for the university's central staff).
-- * Principal: no longer reads fee payment rows or student identity documents
--   at schools (office and Management do). Colleges keep the head on fees.
-- * Discipline log: principal and class teachers record incidents; principal,
--   Management and the student's class teacher see them.
-- =============================================================================
begin;

alter table public.school add column if not exists management_title text
  check (management_title is null or char_length(btrim(management_title)) between 2 and 40);

-- ---------- the role ----------
create or replace function app.my_staff_role() returns public.staff_role
language sql stable security definer set search_path = '' as $$
  select case
    when x.role = 'management' then x.role
    when 'governing' = any(x.types) and x.role <> 'principal' then 'management'::public.staff_role
    when x.role = 'principal' then x.role
    when x.types && array['head', 'deputy_head'] then 'principal'::public.staff_role
    when x.role = 'office' then x.role
    when 'registrar' = any(x.types) then 'office'::public.staff_role
    else x.role end
  from (select s.role, app.my_access_types() types from public.staff s where s.id = app.my_staff_id()) x;
$$;

create or replace function app.is_management() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.my_staff_role() = 'management', false);
$$;
grant execute on function app.is_management() to authenticated, service_role;

-- Management never inherits office powers from its staff record (rebased on 0188)
create or replace function app.is_office() returns boolean
language sql stable security definer set search_path = '' as $$
  select (coalesce(app.my_staff_role() = 'office', false) or coalesce(app.my_base_role() = 'office', false) or app.has_access('registrar'))
     and not app.is_management();
$$;

-- Does this institution have a Management person (role, or a governing position held here)?
create or replace function app.has_management() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staff s where s.school_id = public.current_school_id() and s.role = 'management' and s.left_on is null)
      or exists (select 1 from public.positions_here() p join public.position_title t on t.id = p.title_id where t.access_type = 'governing');
$$;
-- institution-owner settings: Management, or (until there is one) the principal/office as before
create or replace function app.owns_settings() returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_management() or (not app.has_management() and coalesce(app.is_admin_scope() or app.is_head(), false));
$$;
create or replace function app.owns_payments() returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_management() or (not app.has_management() and coalesce(app.is_finance(), false));
$$;
grant execute on function app.has_management(), app.owns_settings(), app.owns_payments() to authenticated, service_role;

-- for the screens: may this person change owner settings here?
create or replace function public.my_owner_settings() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('settings', app.owns_settings(), 'payments', app.owns_payments(), 'management_here', app.has_management(),
                            'title', (select coalesce(nullif(btrim(management_title), ''), 'Management') from public.school where id = public.current_school_id()));
$$;
revoke all on function public.my_owner_settings() from public, anon;
grant execute on function public.my_owner_settings() to authenticated;

create or replace function public.set_management_title(p_title text) returns void
language plpgsql security definer set search_path = '' as $$
declare v text := nullif(btrim(coalesce(p_title, '')), '');
begin
  if not app.owns_settings() then raise exception 'Only the head of the institution can name this role.'; end if;
  if v is not null and char_length(v) not between 2 and 40 then raise exception 'Keep the title between 2 and 40 characters.'; end if;
  update public.school set management_title = v where id = public.current_school_id();
end $$;
revoke all on function public.set_management_title(text) from public, anon;
grant execute on function public.set_management_title(text) to authenticated;

-- ---------- Management reads everything in its institution ----------
-- One read rule per table the app can read; the restrictive per-institution
-- rule on each table still keeps it to its own institution. No write rules.
do $$ declare r record;
begin
  for r in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
             and has_table_privilege('authenticated', c.oid, 'select') loop
    execute format('drop policy if exists management_read on public.%I', r.relname);
    execute format('create policy management_read on public.%I for select to authenticated using ((select app.is_management()))', r.relname);
  end loop;
end $$;

-- ---------- owner settings move to Management (rebased on the live definitions) ----------
do $$ declare d text;
begin
  -- payment gateway keys and settings
  foreach d in array array['public.set_payment_gateway_secret(bigint,text)', 'public.set_payment_gateway_config(bigint,jsonb)'] loop
    execute replace(replace(pg_get_functiondef(d::regprocedure),
      'if not coalesce(app.is_finance(), false) then', 'if not app.owns_payments() then'),
      'Only the office or the finance head can change payment settings', 'Only the head of the institution (or, until one is added, the office) can change payment settings');
  end loop;
  -- sign-in methods
  execute replace(replace(pg_get_functiondef('public.sign_in_settings_set(text[],boolean)'::regprocedure),
    'if not (app.is_admin_scope() or app.is_head()) then', 'if not app.owns_settings() then'),
    'Only the principal or the office can change how people sign in.', 'Only the head of the institution (or, until one is added, the principal or office) can change how people sign in.');
  -- positions: Management may assign and end them too, including the top ones
  foreach d in array array['public.assign_position(bigint,bigint,bigint,bigint,bigint,date,date,boolean)', 'public.end_position(bigint,date)'] loop
    execute replace(replace(pg_get_functiondef(d::regprocedure),
      'if not coalesce(app.is_admin_scope(), false) or app.is_deputy_only() then', 'if not (app.is_management() or (coalesce(app.is_admin_scope(), false) and not app.is_deputy_only())) then'),
      'if not app.is_head() then', 'if not (app.is_head() or app.is_management()) then');
  end loop;
  execute replace(pg_get_functiondef('public.assign_position(bigint,bigint,bigint,bigint,bigint,date,date,boolean)'::regprocedure),
    'and not app.is_head() then', 'and not (app.is_head() or app.is_management()) then');
end $$;

alter policy pg_write on public.payment_gateway
  using ((school_id = (select public.current_school_id())) and (select app.owns_payments()))
  with check ((school_id = (select public.current_school_id())) and (select app.owns_payments()));
alter policy plan_request_insert on public.plan_request
  with check ((school_id = public.current_school_id()) and app.owns_settings() and (status = 'pending'));
alter policy plan_request_read on public.plan_request
  using ((school_id = public.current_school_id()) and (app.is_admin_scope() or app.is_management()));

-- ---------- university-wide head and governing positions count on every campus (rebased on 0148) ----------
create or replace function app.my_access_types() returns text[]
language sql stable security definer set search_path = '' as $$
  select case when not public.is_higher_ed(public.current_school_id()) then '{}'::text[] else (
    select coalesce(array_agg(distinct t.access_type), '{}')
    from public.staff_position p join public.position_title t on t.id = p.title_id join public.school ps on ps.id = p.school_id
    where p.staff_id = app.my_staff_id()
      and p.starts_on <= (now() at time zone 'Asia/Kolkata')::date and (p.ends_on is null or p.ends_on >= (now() at time zone 'Asia/Kolkata')::date)
      and ((p.school_id = public.current_school_id() and t.scope_level in ('campus', 'university'))
        or (t.scope_level = 'university' and ps.university_id is not null
            and (t.access_type in ('head', 'governing') or exists (select 1 from public.profile pr where pr.staff_id = p.staff_id and pr.university_id is not null))
            and ps.university_id = (select s.university_id from public.school s where s.id = public.current_school_id())))) end;
$$;
create or replace function public.positions_here() returns setof public.staff_position
language sql stable security definer set search_path = '' as $$
  select p.* from public.staff_position p join public.position_title t on t.id = p.title_id join public.school ps on ps.id = p.school_id
  where p.starts_on <= (now() at time zone 'Asia/Kolkata')::date and (p.ends_on is null or p.ends_on >= (now() at time zone 'Asia/Kolkata')::date)
    and ((p.school_id = public.current_school_id() and t.scope_level in ('campus', 'university'))
      or (t.scope_level = 'university' and ps.university_id is not null
          and (t.access_type in ('head', 'governing') or exists (select 1 from public.profile pr where pr.staff_id = p.staff_id and pr.university_id is not null))
          and ps.university_id = (select s.university_id from public.school s where s.id = public.current_school_id())));
$$;
revoke all on function public.positions_here() from public, anon, authenticated;

-- standalone colleges get governing titles too (universities already have Chancellor etc.)
insert into public.position_title (school_id, name, access_type, scope_level, active)
select s.id, x.name, 'governing', 'campus', true
from public.school s cross join (values ('Chairman'), ('Secretary'), ('Trustee')) x(name)
where public.is_higher_ed(s.id) and s.university_id is null
  and not exists (select 1 from public.position_title t where t.school_id = s.id and t.name = x.name);

-- ---------- principal at schools: no fee payment rows, no identity documents ----------
alter policy fee_payment_read on public.fee_payment
  using (((select (app.is_office() or app.is_finance() or (app.is_admin_scope() and public.is_higher_ed(public.current_school_id())))))
         or (student_id in (select app.my_owned_students())));
alter policy student_identity_admin on public.student_identity
  using ((select app.is_office() or (app.is_admin_scope() and public.is_higher_ed(public.current_school_id()))))
  with check ((select app.is_office() or (app.is_admin_scope() and public.is_higher_ed(public.current_school_id()))));

-- the principal's dashboard still gets fee defaulter counts, without payment rows
create or replace function public.fee_defaulter_counts() returns table (class_name text, students bigint, due numeric)
language sql stable security definer set search_path = '' as $$
  select c.name, count(distinct i.student_id), sum(i.amount - coalesce(i.paid_amount, 0))
  from public.fee_invoice i join public.section sc on sc.id = i.section_id join public.class c on c.id = sc.class_id
  where i.school_id = public.current_school_id() and i.status <> 'cancelled' and i.amount > coalesce(i.paid_amount, 0)
    and i.due_date < (now() at time zone 'Asia/Kolkata')::date
    and (app.is_admin_scope() or app.is_management() or app.is_finance())
  group by c.name, c.id order by c.id;
$$;
revoke all on function public.fee_defaulter_counts() from public, anon;
grant execute on function public.fee_defaulter_counts() to authenticated;

-- ---------- discipline log ----------
create table if not exists public.discipline_incident (
  id           bigint generated always as identity primary key,
  school_id    bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  student_id   bigint not null references public.student(id) on delete cascade,
  occurred_on  date not null default ((now() at time zone 'Asia/Kolkata')::date),
  category     text not null default 'conduct' check (category in ('conduct', 'attendance', 'bullying', 'property', 'safety', 'academic', 'other')),
  description  text not null check (char_length(btrim(description)) between 3 and 2000),
  action_taken text check (action_taken is null or char_length(action_taken) <= 1000),
  status       text not null default 'open' check (status in ('open', 'closed')),
  recorded_by  bigint references public.staff(id) on delete set null default app.my_staff_id(),
  created_at   timestamptz not null default now()
);
create index if not exists discipline_incident_school_idx on public.discipline_incident (school_id, occurred_on desc);
create index if not exists discipline_incident_student_idx on public.discipline_incident (student_id);
alter table public.discipline_incident enable row level security;
grant select, insert, update, delete on public.discipline_incident to authenticated;

-- the class teacher of a student this year
create or replace function app.teaches_class_of(p_student bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.teacher_allotment ta join public.student_enrollment e
                   on e.section_id = ta.section_id and e.academic_year_id = ta.academic_year_id
                 join public.academic_year y on y.id = e.academic_year_id and y.is_current
                 where ta.staff_id = app.my_staff_id() and ta.is_class_teacher and e.student_id = p_student);
$$;
create or replace function app.is_principal_here() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.my_staff_role() = 'principal', false);
$$;
grant execute on function app.teaches_class_of(bigint), app.is_principal_here() to authenticated, service_role;

drop policy if exists tenant_isolation on public.discipline_incident;
create policy tenant_isolation on public.discipline_incident as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists di_read on public.discipline_incident;
create policy di_read on public.discipline_incident for select to authenticated
  using ((select app.is_principal_here()) or (select app.is_management()) or app.teaches_class_of(student_id));
drop policy if exists di_insert on public.discipline_incident;
create policy di_insert on public.discipline_incident for insert to authenticated
  with check (((select app.is_principal_here()) or app.teaches_class_of(student_id)) and recorded_by = (select app.my_staff_id()));
drop policy if exists di_update on public.discipline_incident;
create policy di_update on public.discipline_incident for update to authenticated
  using ((select app.is_principal_here()) or (recorded_by = (select app.my_staff_id()) and app.teaches_class_of(student_id)))
  with check ((select app.is_principal_here()) or (recorded_by = (select app.my_staff_id()) and app.teaches_class_of(student_id)));
drop policy if exists di_delete on public.discipline_incident;
create policy di_delete on public.discipline_incident for delete to authenticated using ((select app.is_principal_here()));
drop policy if exists management_read on public.discipline_incident;

-- ---------- Management overview (one call; the page caches it for a minute) ----------
create or replace function public.management_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_uni bigint; v_today date := (now() at time zone 'Asia/Kolkata')::date; r jsonb;
begin
  if not (app.is_management() or app.is_head()) then raise exception 'Only the head of the institution can see this.'; end if;
  select university_id into v_uni from public.school where id = v_school;
  select jsonb_build_object(
    'students', (select count(*) from public.student s where s.school_id = v_school and coalesce(s.status, 'active') = 'active'),
    'staff', (select jsonb_object_agg(role, n) from (select s.role::text role, count(*) n from public.staff s where s.school_id = v_school and s.left_on is null group by 1) z),
    'enrolment', (select coalesce(jsonb_agg(jsonb_build_object('year', y.name, 'students', (select count(*) from public.student_enrollment e where e.academic_year_id = y.id)) order by y.start_date), '[]')
                  from (select * from public.academic_year where school_id = v_school order by start_date desc limit 5) y),
    'fees', (select jsonb_build_object(
               'collected_month', coalesce((select sum(case when p.is_refund then -p.amount else p.amount end) from public.fee_payment p
                                            where p.school_id = v_school and not coalesce(p.is_test, false) and p.paid_on >= date_trunc('month', v_today)::date), 0),
               'collected_year', coalesce((select sum(case when p.is_refund then -p.amount else p.amount end) from public.fee_payment p
                                           join public.academic_year y on y.school_id = v_school and y.is_current
                                           where p.school_id = v_school and not coalesce(p.is_test, false) and p.paid_on between y.start_date and y.end_date), 0),
               'billed_year', coalesce((select sum(i.amount) from public.fee_invoice i join public.academic_year y on y.id = i.academic_year_id and y.is_current
                                        where i.school_id = v_school and i.status <> 'cancelled'), 0),
               'ageing', (select jsonb_build_object(
                    'not_due', coalesce(sum(d) filter (where i.due_date >= v_today), 0),
                    'd0_30', coalesce(sum(d) filter (where v_today - i.due_date between 1 and 30), 0),
                    'd31_60', coalesce(sum(d) filter (where v_today - i.due_date between 31 and 60), 0),
                    'd61_90', coalesce(sum(d) filter (where v_today - i.due_date between 61 and 90), 0),
                    'd90_plus', coalesce(sum(d) filter (where v_today - i.due_date > 90), 0))
                  from (select i.due_date, i.amount - coalesce(i.paid_amount, 0) d from public.fee_invoice i
                        where i.school_id = v_school and i.status <> 'cancelled' and i.amount > coalesce(i.paid_amount, 0)) i))),
    'attendance_30d', (select round(100.0 * count(*) filter (where a.status in ('present', 'late')) / nullif(count(*) filter (where a.status <> 'holiday'), 0), 1)
                       from public.attendance_record a where a.school_id = v_school and a.on_date > v_today - 30),
    'results', (select jsonb_build_object('average_pct', round(avg(100.0 * m.marks_obtained / nullif(x.max_marks, 0)), 1),
                                          'below_35_pct', round(100.0 * count(*) filter (where 100.0 * m.marks_obtained / nullif(x.max_marks, 0) < 35) / nullif(count(*), 0), 1))
                from public.mark m join public.assessment x on x.id = m.assessment_id join public.academic_year y on y.id = x.academic_year_id and y.is_current
                where m.school_id = v_school and x.is_published and not coalesce(m.is_absent, false) and m.marks_obtained is not null),
    'admissions', (select coalesce(jsonb_object_agg(status, n), '{}') from (select e.status, count(*) n from public.admission_enquiry e
                   join public.academic_year y on y.school_id = v_school and y.is_current
                   where e.school_id = v_school and (e.academic_year_id = y.id or e.created_at >= y.start_date) group by 1) z),
    'activity', (select coalesce(jsonb_agg(jsonb_build_object('at', a.at, 'who', a.actor_name, 'action', a.action, 'what', a.entity, 'label', a.label) order by a.at desc), '[]')
                 from (select * from public.audit_log where school_id = v_school order by at desc limit 12) a),
    'campuses', case when v_uni is null then null else (
       select coalesce(jsonb_agg(jsonb_build_object('name', s.name,
                'students', (select count(*) from public.student st where st.school_id = s.id and coalesce(st.status, 'active') = 'active'),
                'staff', (select count(*) from public.staff sf where sf.school_id = s.id and sf.left_on is null),
                'attendance_30d', (select round(100.0 * count(*) filter (where a.status in ('present', 'late')) / nullif(count(*) filter (where a.status <> 'holiday'), 0), 1)
                                   from public.attendance_record a where a.school_id = s.id and a.on_date > v_today - 30),
                'collected_month', coalesce((select sum(case when p.is_refund then -p.amount else p.amount end) from public.fee_payment p
                                             where p.school_id = s.id and not coalesce(p.is_test, false) and p.paid_on >= date_trunc('month', v_today)::date), 0)) order by s.name), '[]')
       from public.school s where s.university_id = v_uni
         and ('governing' = any(app.my_access_types()) or 'head' = any(app.my_access_types()) or public.current_university_id() is not null)) end
  ) into r;
  return r;
end $$;
revoke all on function public.management_overview() from public, anon;
grant execute on function public.management_overview() to authenticated;

-- the office's day: collection, overdue by class, enquiries, certificates, visitors, ID cards
create or replace function public.office_today() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not (app.is_office() or app.is_finance() or app.is_management()) then null else jsonb_build_object(
    'collected_today', coalesce((select sum(case when p.is_refund then -p.amount else p.amount end) from public.fee_payment p
                                 where p.school_id = public.current_school_id() and not coalesce(p.is_test, false) and p.paid_on = (now() at time zone 'Asia/Kolkata')::date), 0),
    'receipts_today', (select count(*) from public.fee_payment p where p.school_id = public.current_school_id() and not coalesce(p.is_test, false)
                       and p.paid_on = (now() at time zone 'Asia/Kolkata')::date and not p.is_refund),
    'enquiries', (select coalesce(jsonb_object_agg(status, n), '{}') from (select status, count(*) n from public.admission_enquiry
                  where school_id = public.current_school_id() and status in ('new', 'contacted', 'visit_scheduled', 'applied') group by 1) z),
    'follow_ups_due', (select count(*) from public.admission_enquiry where school_id = public.current_school_id()
                       and next_follow_up <= (now() at time zone 'Asia/Kolkata')::date and status in ('new', 'contacted', 'visit_scheduled', 'applied')),
    'certificates_month', (select count(*) from public.certificate where school_id = public.current_school_id() and issued_at >= date_trunc('month', now())),
    'visitors_today', (select count(*) from public.visitor where school_id = public.current_school_id() and (in_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date),
    'visitors_inside', (select count(*) from public.visitor where school_id = public.current_school_id() and out_at is null and (in_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date),
    'id_cards_to_print', (select count(*) from public.student_enrollment e join public.academic_year y on y.id = e.academic_year_id and y.is_current
                          where e.school_id = public.current_school_id() and coalesce(e.status, 'active') = 'active'
                            and not exists (select 1 from public.id_card c where c.student_id = e.student_id and c.academic_year_id = y.id and c.status = 'active'))) end;
$$;
revoke all on function public.office_today() from public, anon;
grant execute on function public.office_today() to authenticated;

commit;

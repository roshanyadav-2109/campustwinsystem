-- =============================================================================
-- 0257: Transport in-charge.
-- A person who runs the whole transport module (buses, routes, stops, riders,
-- crew assignment, live tracking, transport settings, transport fee dues) and
-- nothing else. The office keeps transport as a fallback; the PRINCIPAL (and a
-- college head) no longer runs transport (owner, 29 Nov 2026): every transport
-- rule that said "principal or office" now says "office or transport in-charge".
-- Management keeps its read rules; crew, parents and students keep their own bus.
--   Colleges and universities: a position with access type 'transport_head'
--     (title "Transport Manager", seeded).
--   Schools (positions are off there): a tick on the staff record,
--     staff.transport_head, set by the office or principal.
-- app.is_transport_head() answers both.
-- =============================================================================

-- the access type
alter table public.position_title drop constraint if exists position_title_access_type_check;
alter table public.position_title add constraint position_title_access_type_check check (access_type in (
  'governing', 'head', 'deputy_head', 'registrar', 'finance_head', 'student_affairs', 'exams_head', 'exams_deputy',
  'exams_staff', 'confidential', 'evaluator', 'moderator', 'exam_centre', 'revaluation', 'dean', 'dept_head',
  'programme_coord', 'faculty', 'advisor', 'office_staff', 'service', 'transport_head'));

-- schools: a tick on the staff record
alter table public.staff add column if not exists transport_head boolean not null default false;

create or replace function app.is_transport_head() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    exists (select 1 from public.staff s
             where s.id = app.my_staff_id() and s.school_id = public.current_school_id()
               and s.transport_head and s.left_on is null)
    or app.has_access('transport_head'), false);
$$;
revoke all on function app.is_transport_head() from public, anon;
grant execute on function app.is_transport_head() to authenticated;

-- who runs transport: the office (fallback) or the in-charge. Not the principal.
create or replace function app.is_transport_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.is_office(), false) or coalesce(app.is_transport_head(), false);
$$;
revoke all on function app.is_transport_admin() from public, anon;
grant execute on function app.is_transport_admin() to authenticated;

-- the title for colleges and universities (new institutions get it from the seed; existing ones now)
create or replace function public.seed_position_titles(p_school bigint) returns int
language plpgsql security definer set search_path = '' as $$
declare v_uni boolean; n int;
begin
  if exists (select 1 from public.position_title where school_id = p_school) then return 0; end if;
  select university_id is not null into v_uni from public.school where id = p_school;
  insert into public.position_title (school_id, name, access_type, scope_level, sort)
  select p_school, x.name, x.t, x.l, x.s from (values
    ('Chancellor', 'governing', 'university', 1, true), ('Pro-Chancellor', 'governing', 'university', 2, true),
    ('Vice Chancellor', 'head', 'university', 3, true), ('Pro Vice Chancellor', 'deputy_head', 'university', 4, true),
    ('Registrar', 'registrar', 'university', 5, true), ('Controller of Examinations', 'exams_head', 'university', 6, true),
    ('Finance Officer', 'finance_head', 'university', 7, true), ('Dean (Academics)', 'dean', 'campus', 8, true),
    ('Dean of Students', 'student_affairs', 'campus', 9, true), ('Director', 'head', 'campus', 10, true),
    ('Principal', 'head', 'campus', 10, false), ('Vice Principal', 'deputy_head', 'campus', 11, false),
    ('Controller of Examinations', 'exams_head', 'campus', 12, false), ('Office Superintendent', 'registrar', 'campus', 13, false),
    ('Accounts Officer', 'finance_head', 'campus', 14, false),
    ('Dean', 'dean', 'faculty', 20, null), ('Director (Institute)', 'dean', 'faculty', 21, true),
    ('Head of Department', 'dept_head', 'department', 30, null), ('Director (Department)', 'dept_head', 'department', 31, null),
    ('Programme Coordinator', 'programme_coord', 'programme', 40, null),
    ('Deputy Controller of Examinations', 'exams_deputy', 'campus', 50, null), ('Exam Section Superintendent', 'exams_staff', 'campus', 51, null),
    ('Confidential Officer', 'confidential', 'campus', 52, null), ('Examiner', 'evaluator', 'campus', 53, null),
    ('Moderator', 'moderator', 'campus', 54, null), ('Chief Superintendent (Exams)', 'exam_centre', 'campus', 55, null),
    ('Invigilator', 'exam_centre', 'campus', 56, null), ('Revaluation Officer', 'revaluation', 'campus', 57, null),
    ('Professor', 'faculty', 'department', 60, null), ('Associate Professor', 'faculty', 'department', 61, null),
    ('Assistant Professor', 'faculty', 'department', 62, null), ('Class Advisor', 'advisor', 'campus', 63, null),
    ('Mentor', 'advisor', 'campus', 64, null), ('Office Assistant', 'office_staff', 'campus', 70, null),
    ('Admissions Officer', 'office_staff', 'campus', 71, null), ('Warden', 'service', 'campus', 80, null),
    ('Librarian', 'service', 'campus', 81, null), ('Transport Manager', 'transport_head', 'campus', 82, null)
  ) x(name, t, l, s, uni)
  where x.uni is null or x.uni = v_uni;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.seed_position_titles(bigint) from public, anon, authenticated;

insert into public.position_title (school_id, name, access_type, scope_level, sort)
select s.id, 'Transport Manager', 'transport_head', 'campus', 82
  from public.school s
 where public.is_higher_ed(s.id)
   and exists (select 1 from public.position_title t where t.school_id = s.id)
   and not exists (select 1 from public.position_title t where t.school_id = s.id and t.access_type = 'transport_head');

-- the transport tables: full access for the in-charge (office and principal keep their own rules)
do $$
declare t text;
begin
  foreach t in array array['bus', 'bus_assignment', 'bus_live', 'route', 'route_stop', 'student_transport',
                           'transport_alert', 'trip', 'trip_ping', 'trip_stop_event'] loop
    execute format('drop policy if exists transport_head_all on public.%I', t);
    execute format('create policy transport_head_all on public.%I for all to authenticated using ((select app.is_transport_head())) with check ((select app.is_transport_head()))', t);
  end loop;
  -- to allot riders the in-charge must find pupils by name and class (read only)
  foreach t in array array['student', 'student_enrollment'] loop
    execute format('drop policy if exists transport_head_read on public.%I', t);
    execute format('create policy transport_head_read on public.%I for select to authenticated using ((select app.is_transport_head()))', t);
  end loop;
end $$;

-- every existing transport rule that let in "principal or office" now lets in "office or in-charge"
do $$
declare p record; q text; c text; stmt text;
begin
  for p in select tablename, policyname, cmd, qual, with_check from pg_policies
            where schemaname = 'public'
              and tablename in ('bus', 'bus_assignment', 'bus_live', 'route', 'route_stop', 'student_transport',
                                'transport_alert', 'trip', 'trip_ping', 'trip_stop_event')
              and (coalesce(qual, '') || coalesce(with_check, '')) like '%is_admin_scope()%' loop
    q := replace(p.qual, 'app.is_admin_scope()', 'app.is_transport_admin()');
    c := replace(p.with_check, 'app.is_admin_scope()', 'app.is_transport_admin()');
    stmt := format('alter policy %I on public.%I', p.policyname, p.tablename);
    if q is not null then stmt := stmt || format(' using (%s)', q); end if;
    if c is not null then stmt := stmt || format(' with check (%s)', c); end if;
    execute stmt;
  end loop;
end $$;

-- the fleet and route helpers see every bus and route for the in-charge (rebased on their live definitions)
create or replace function app.my_transport_buses() returns setof bigint
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select b.id from public.bus b where (select app.is_transport_admin())
  union
  select a.bus_id from public.bus_assignment a
  where a.is_active
    and a.academic_year_id = (select app.current_year_id())
    and (a.id in (select * from app.my_crew_assignments())
         or a.route_id in (select * from app.my_ridden_routes()));
$$;

create or replace function app.my_transport_routes() returns setof bigint
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select r.id from public.route r where app.is_transport_admin()
  union
  select a.route_id from public.bus_assignment a where a.id in (select * from app.my_crew_assignments())
  union
  select r from app.my_ridden_routes() r;
$$;

create or replace function public.crew_stop_rider_counts(p_route bigint)
returns table(route_stop_id bigint, morning_count integer, afternoon_count integer)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select rs.id,
         count(*) filter (where st.pickup_stop_id = rs.id)::int,
         count(*) filter (where st.drop_stop_id = rs.id)::int
  from public.route_stop rs
    left join public.student_transport st
      on st.route_id = p_route
     and st.is_active
     and st.academic_year_id = app.current_year_id()
     and (st.pickup_stop_id = rs.id or st.drop_stop_id = rs.id)
  where rs.route_id = p_route
    and rs.school_id = public.current_school_id()
    and (
      (app.is_transport_admin() or app.is_management())
      or exists (
        select 1 from public.bus_assignment a
        where a.id in (select * from app.my_crew_assignments()) and a.route_id = p_route)
    )
  group by rs.id;
$$;

-- schools: the office (or principal, who chooses staff roles) ticks who runs transport
create or replace function public.set_transport_head(p_staff bigint, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(app.is_admin_scope(), false) then
    raise exception 'Only the office or the principal can choose the transport in-charge.' using errcode = 'P0001';
  end if;
  update public.staff set transport_head = coalesce(p_on, false)
   where id = p_staff and school_id = public.current_school_id();
  if not found then raise exception 'That staff member is not at this institution.' using errcode = 'P0001'; end if;
end $$;
revoke all on function public.set_transport_head(bigint, boolean) from public, anon;
grant execute on function public.set_transport_head(bigint, boolean) to authenticated;

-- the in-charge's home panel, in one call
create or replace function public.transport_head_summary() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_school bigint := public.current_school_id();
  v_year bigint := app.current_year_id();
  v_now timestamptz := now();
  v_time time := (now() at time zone 'Asia/Kolkata')::time;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  r jsonb;
begin
  if not (coalesce(app.is_transport_admin(), false) or coalesce(app.is_management(), false)) then
    raise exception 'Not allowed.' using errcode = 'P0001';
  end if;
  select jsonb_build_object(
    'buses', (select count(distinct a.bus_id) from public.bus_assignment a
               where a.school_id = v_school and a.academic_year_id = v_year and a.is_active),
    'running', (select count(*) from public.bus_live l where l.school_id = v_school and l.is_running),
    'silent', (select count(*) from public.bus_live l where l.school_id = v_school and l.is_running
                 and l.updated_at < v_now - interval '5 minutes'),
    -- running and expected at the next stop more than 10 minutes after its timetabled time
    'late', (select count(*) from public.bus_live l
               join public.trip t on t.id = l.trip_id
               join public.route_stop s on s.id = l.next_stop_id
              where l.school_id = v_school and l.is_running
                and coalesce(case when t.shift::text ilike 'pm%' or t.shift::text ilike '%after%' or t.shift::text ilike '%drop%'
                                  then s.sched_pm else s.sched_am end, null) is not null
                and (v_time + make_interval(secs => coalesce(l.eta_seconds, 0)))
                    > (case when t.shift::text ilike 'pm%' or t.shift::text ilike '%after%' or t.shift::text ilike '%drop%'
                            then s.sched_pm else s.sched_am end) + interval '10 minutes'),
    'trips_today', (select count(*) from public.trip t where t.school_id = v_school and t.service_date = v_today),
    'stops_reached_today', (select count(*) from public.trip_stop_event e join public.trip t on t.id = e.trip_id
                             where e.school_id = v_school and t.service_date = v_today),
    'riders', (select count(*) from public.student_transport st
                where st.school_id = v_school and st.academic_year_id = v_year and st.is_active),
    'routes_without_conductor', (select count(*) from public.bus_assignment a
                                  where a.school_id = v_school and a.academic_year_id = v_year and a.is_active
                                    and a.conductor_staff_id is null),
    'riders_without_stop', (select count(*) from public.student_transport st
                             where st.school_id = v_school and st.academic_year_id = v_year and st.is_active
                               and (st.pickup_stop_id is null or st.drop_stop_id is null)),
    'transport_fee_overdue', (select count(distinct i.id) from public.fee_invoice i
                               join public.fee_invoice_line li on li.invoice_id = i.id and li.kind = 'transport'
                              where i.school_id = v_school and i.academic_year_id = v_year
                                and i.status <> 'paid' and coalesce(i.paid_amount, 0) < i.amount
                                and i.due_date < v_today)
  ) into r;
  return r;
end $$;
revoke all on function public.transport_head_summary() from public, anon;
grant execute on function public.transport_head_summary() to authenticated;

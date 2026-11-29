-- =============================================================================
-- 0253: Management follow-ups.
-- * Once an institution has a Management person, only Management can give, take
--   away or change the Management role or a governing position; the last
--   Management person cannot remove themselves.
-- * Read-only database functions that admitted only the principal/office now
--   admit Management too (writes cannot happen in read-only functions).
-- * Management's read rule on every table, including those added after 0249.
-- * The Management overview carries no staff (HR) numbers: HR belongs to Eternity HR.
-- =============================================================================
begin;

-- does a given institution have a Management person (role, or a governing position held there now)?
create or replace function app.school_has_management(p_school bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staff s where s.school_id = p_school and s.role = 'management' and s.left_on is null)
      or exists (select 1 from public.staff_position p join public.position_title t on t.id = p.title_id
                 where p.school_id = p_school and t.access_type = 'governing'
                   and p.starts_on <= (now() at time zone 'Asia/Kolkata')::date and (p.ends_on is null or p.ends_on >= (now() at time zone 'Asia/Kolkata')::date));
$$;
-- other Management people besides one staff member
create or replace function app.other_management(p_school bigint, p_staff bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staff s where s.school_id = p_school and s.role = 'management' and s.left_on is null and s.id <> p_staff)
      or exists (select 1 from public.staff_position p join public.position_title t on t.id = p.title_id
                 where p.school_id = p_school and t.access_type = 'governing' and p.staff_id <> p_staff
                   and p.starts_on <= (now() at time zone 'Asia/Kolkata')::date and (p.ends_on is null or p.ends_on >= (now() at time zone 'Asia/Kolkata')::date));
$$;

create or replace function app.guard_management_staff() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := coalesce(new.school_id, old.school_id); v_touch boolean; v_removes boolean;
begin
  if auth.uid() is null then return coalesce(new, old); end if;   -- the server itself (no signed-in person)
  v_touch := (tg_op = 'INSERT' and new.role = 'management')
          or (tg_op = 'DELETE' and old.role = 'management')
          or (tg_op = 'UPDATE' and ((old.role = 'management') <> (new.role = 'management')
                                    or (old.role = 'management' and new.left_on is not null and old.left_on is null)));
  if not v_touch then return coalesce(new, old); end if;
  if app.school_has_management(v_school) and not app.is_management() then
    raise exception 'Only the head of the institution can change who holds the Management role.';
  end if;
  v_removes := tg_op = 'DELETE' or (tg_op = 'UPDATE' and old.role = 'management' and (new.role <> 'management' or new.left_on is not null));
  if v_removes and old.id = app.my_staff_id() and not app.other_management(v_school, old.id) then
    raise exception 'You are the only Management person. Add another before removing yourself.';
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists guard_management_staff on public.staff;
create trigger guard_management_staff before insert or update of role, left_on or delete on public.staff
  for each row execute function app.guard_management_staff();

create or replace function app.guard_governing_position() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := coalesce(new.school_id, old.school_id); v_gov boolean; v_removes boolean;
begin
  if auth.uid() is null then return coalesce(new, old); end if;
  select bool_or(t.access_type = 'governing') into v_gov from public.position_title t
   where t.id in (coalesce(new.title_id, old.title_id), coalesce(old.title_id, new.title_id));
  if not coalesce(v_gov, false) then return coalesce(new, old); end if;
  if app.school_has_management(v_school) and not app.is_management() then
    raise exception 'Only the head of the institution can give or end a governing position.';
  end if;
  v_removes := tg_op = 'DELETE' or (tg_op = 'UPDATE' and new.ends_on is not null and new.ends_on <= (now() at time zone 'Asia/Kolkata')::date
                                   and (old.ends_on is null or old.ends_on > (now() at time zone 'Asia/Kolkata')::date));
  if v_removes and old.staff_id = app.my_staff_id() and not app.other_management(v_school, old.staff_id) then
    raise exception 'You are the only Management person. Add another before ending your own position.';
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists guard_governing_position on public.staff_position;
create trigger guard_governing_position before insert or update or delete on public.staff_position
  for each row execute function app.guard_governing_position();

-- read-only functions (stable / immutable, not yes-or-no checks) that admitted only the
-- principal / office now admit Management too. A read-only function cannot change data.
do $$ declare f record; d text; n int := 0;
begin
  for f in select p.oid from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
           where ns.nspname = 'public' and p.prokind = 'f' and p.provolatile in ('s', 'i')
             and p.prorettype <> 'boolean'::regtype
             and (p.prosrc like '%app.is_admin_scope()%' or p.prosrc like '%app.is_office()%'
                  or p.prosrc like '%my_staff_role() in (''principal'', ''office'')%')
             and p.prosrc not like '%is_management%' loop
    d := pg_get_functiondef(f.oid);
    d := replace(d, 'app.is_admin_scope()', '(app.is_admin_scope() or app.is_management())');
    d := replace(d, 'app.is_office()', '(app.is_office() or app.is_management())');
    d := replace(d, 'my_staff_role() in (''principal'', ''office'')', 'my_staff_role() in (''principal'', ''office'', ''management'')');
    execute d; n := n + 1;
  end loop;
  raise notice 'read functions opened to Management: %', n;
end $$;

-- Management's read rule on every table the app can read (adds the ones created after 0249)
do $$ declare r record;
begin
  for r in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
             and has_table_privilege('authenticated', c.oid, 'select')
             and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname and p.policyname = 'management_read') loop
    execute format('create policy management_read on public.%I for select to authenticated using ((select app.is_management()))', r.relname);
  end loop;
end $$;

-- the overview without staff (HR) numbers
create or replace function public.management_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_uni bigint; v_today date := (now() at time zone 'Asia/Kolkata')::date; r jsonb;
begin
  if not (app.is_management() or app.is_head()) then raise exception 'Only the head of the institution can see this.'; end if;
  select university_id into v_uni from public.school where id = v_school;
  select jsonb_build_object(
    'students', (select count(*) from public.student s where s.school_id = v_school and coalesce(s.status, 'active') = 'active'),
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

commit;

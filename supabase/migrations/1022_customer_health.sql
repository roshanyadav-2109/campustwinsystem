-- =============================================================================
-- 1022 Customer health (company console). Owner, 16 Dec 2026. Comparison: eternity-plans/pricing-calculator.md (16 Dec).
--
-- One score per institution (a standalone school or college, or a university with its campuses), from what it does in
-- CampusTwin in the last 30 days plus what we know about it:
--   staff active          25  staff who signed in / staff on the rolls
--   attendance marked     25  section-days marked / (sections in use x school days); sections in use = marked in the last 90 days
--   families signing in   20  parent and student logins that signed in / parent and student logins
--   marks entered         10  any marks entered or changed
--   payments              10  nothing overdue 10, up to 15 days 5, more (or restricted) 0
--   tickets               10  an urgent one open 0, 5 or more open 3, 2 or more 7, else 10
-- At risk when: score below 50 (not while still in onboarding), money overdue over 30 days, access restricted, an urgent
-- ticket open, or onboarding past its target go-live. Each at-risk row says why.
-- Set-based: a few indexed counts per campus (sign_in_log by school and time, attendance by school and date, marks by school),
-- kept as a daily snapshot (console.health_snapshot): the job at 07:00 IST, and again when the list is opened with a
-- snapshot older than 6 hours. History shows the trend.
-- Who: new permission cust.health (Owner, Admin: all; Customer success, Onboarding: their assigned institutions). No personal data.
-- Self-test: scripts/test-1022.sql. Idempotent.
-- =============================================================================
begin;

insert into console.role_perm (role, perm) values ('owner', 'cust.health'), ('admin', 'cust.health'), ('csm', 'cust.health'), ('onboarding', 'cust.health')
on conflict do nothing;

create table if not exists console.health_snapshot (
  id          bigint generated always as identity primary key,
  day         date not null,
  unit_kind   text not null check (unit_kind in ('school', 'university')),
  unit_id     bigint not null,
  name        text not null,
  account_id  uuid,
  customer_id bigint,
  signals     jsonb not null,
  parts       jsonb not null,
  score       integer not null check (score between 0 and 100),
  at_risk     boolean not null,
  reasons     text[] not null default '{}',
  computed_at timestamptz not null default now(),
  unique (day, unit_kind, unit_id)
);
create index if not exists health_unit on console.health_snapshot (unit_kind, unit_id, day desc);
alter table console.health_snapshot enable row level security;
revoke all on console.health_snapshot from public, anon, authenticated;
grant all on console.health_snapshot to service_role;
grant usage, select on all sequences in schema console to service_role;

-- ------------------------------------------------------------ the computation (one statement, set-based)
create or replace function console.health_refresh() returns integer
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  delete from console.health_snapshot where day = current_date;
  with camp as (
    -- every active campus with its unit: a university's campuses roll up into it
    select s.id school_id, s.university_id, case when s.university_id is null then 'school' else 'university' end unit_kind,
           coalesce(s.university_id, s.id) unit_id, coalesce(u.name, s.name) unit_name
      from public.school s left join public.university u on u.id = s.university_id
     where s.status = 'active' and (u.id is null or u.status = 'active')
  ),
  per as (
    select c.unit_kind, c.unit_id, c.unit_name, c.school_id,
           st.staff, si.staff_in, fam.fam, si.fam_in, att.marked, att.days, att.sections, mk.marks, stu.students
      from camp c
      cross join lateral (select count(*) staff from public.staff x where x.school_id = c.school_id and x.left_on is null) st
      cross join lateral (select count(*) fam from public.profile p where p.school_id = c.school_id and p.role in ('guardian', 'student')) fam
      cross join lateral (select count(distinct l.user_id) filter (where p.role = 'staff') staff_in, count(distinct l.user_id) filter (where p.role in ('guardian', 'student')) fam_in
                            from audit.sign_in_log l join public.profile p on p.id = l.user_id
                           where l.school_id = c.school_id and l.at >= now() - interval '30 days') si
      cross join lateral (select count(distinct (r.section_id, r.on_date)) filter (where r.on_date >= current_date - 30) marked,
                                 count(distinct r.on_date) filter (where r.on_date >= current_date - 30) days,
                                 count(distinct r.section_id) sections
                            from acad.attendance_record r where r.school_id = c.school_id and r.on_date >= current_date - 90 and r.on_date <= current_date) att
      cross join lateral (select count(*) marks from exam.mark m where m.school_id = c.school_id and m.updated_at >= now() - interval '30 days') mk
      cross join lateral (select count(*) students from public.student x where x.school_id = c.school_id and app.student_on_roll(x.status)) stu
  ),
  unit as (
    select unit_kind, unit_id, max(unit_name) name, sum(staff) staff, sum(staff_in) staff_in, sum(fam) fam, sum(fam_in) fam_in,
           sum(marked) marked, sum(days * sections) slots, sum(marks) marks, sum(students) students, count(*) campuses,
           (array_agg(school_id order by school_id))[1] first_school
      from per group by unit_kind, unit_id
  ),
  info as (
    select n.*,
           core.account_of_school(n.first_school) account_id,
           cu.id customer_id, cu.restricted, cu.live_at,
           coalesce(od.overdue, 0) overdue, coalesce(od.overdue_days, 0) overdue_days,
           coalesce(tk.open, 0) tickets_open, coalesce(tk.urgent, 0) tickets_urgent,
           ob.status onb_status, ob.pct onb_pct, ob.late onb_late, ob.blockers onb_blockers
      from unit n
      left join lateral (select x.* from billing.customer x
                          where (n.unit_kind = 'school' and x.school_id = n.unit_id) or (n.unit_kind = 'university' and x.university_id = n.unit_id)
                          order by x.id desc limit 1) cu on true
      left join lateral (select sum(greatest(0, i.total + i.charges - coalesce((select sum(p.amount + p.tds) from billing.payment p where p.invoice_id = i.id and p.status = 'cleared'), 0))) overdue,
                                max(current_date - i.due_date) overdue_days
                           from billing.invoice i where i.customer_id = cu.id and i.status = 'open' and i.due_date < current_date) od on true
      left join lateral (select count(*) open, count(*) filter (where t.priority = 'urgent') urgent
                           from core.it_ticket t where t.account_id = core.account_of_school(n.first_school) and t.status <> 'resolved') tk on true
      left join lateral (select o.status, (console._onb_row(o)->>'pct')::int pct,
                                case when o.target_golive < current_date and o.went_live_on is null then current_date - o.target_golive end late,
                                (select count(*) from console.onboarding_blocker b where b.onboarding_id = o.id and b.resolved_at is null) blockers
                           from console.onboarding o
                          where (n.unit_kind = 'school' and o.school_id = n.unit_id) or (n.unit_kind = 'university' and o.university_id = n.unit_id) limit 1) ob on true
  ),
  scored as (
    select i.*,
      case when staff > 0 then least(1, staff_in::numeric / staff) else 0 end r_staff,
      case when slots > 0 then least(1, marked::numeric / slots) else 0 end r_att,
      case when fam > 0 then least(1, fam_in::numeric / fam) else 0 end r_fam,
      round(25 * case when staff > 0 then least(1, staff_in::numeric / staff) else 0 end) p_staff,
      round(25 * case when slots > 0 then least(1, marked::numeric / slots) else 0 end) p_att,
      round(20 * case when fam > 0 then least(1, fam_in::numeric / fam) else 0 end) p_fam,
      case when marks > 0 then 10 else 0 end p_marks,
      case when coalesce(restricted, false) then 0 when overdue <= 0 then 10 when overdue_days <= 15 then 5 else 0 end p_pay,
      case when tickets_urgent > 0 then 0 when tickets_open >= 5 then 3 when tickets_open >= 2 then 7 else 10 end p_tix
      from info i
  )
  insert into console.health_snapshot (day, unit_kind, unit_id, name, account_id, customer_id, signals, parts, score, at_risk, reasons)
  select current_date, s.unit_kind, s.unit_id, s.name, s.account_id, s.customer_id,
    jsonb_build_object('staff', s.staff, 'staff_in', s.staff_in, 'families', s.fam, 'families_in', s.fam_in, 'section_days_marked', s.marked,
      'section_days', s.slots, 'marks', s.marks, 'students', s.students, 'campuses', s.campuses, 'overdue', s.overdue, 'overdue_days', s.overdue_days,
      'restricted', coalesce(s.restricted, false), 'tickets_open', s.tickets_open, 'tickets_urgent', s.tickets_urgent,
      'onboarding', s.onb_status, 'onboarding_pct', s.onb_pct, 'onboarding_late', s.onb_late, 'onboarding_blockers', s.onb_blockers,
      'live_days', case when s.live_at is not null then current_date - s.live_at::date end,
      'staff_rate', round(s.r_staff * 100), 'attendance_rate', round(s.r_att * 100), 'family_rate', round(s.r_fam * 100)),
    jsonb_build_object('staff', s.p_staff, 'attendance', s.p_att, 'families', s.p_fam, 'marks', s.p_marks, 'payments', s.p_pay, 'tickets', s.p_tix),
    (s.p_staff + s.p_att + s.p_fam + s.p_marks + s.p_pay + s.p_tix)::int,
    ((s.p_staff + s.p_att + s.p_fam + s.p_marks + s.p_pay + s.p_tix) < 50 and coalesce(s.onb_status, 'done') <> 'active')
      or s.overdue_days > 30 or coalesce(s.restricted, false) or s.tickets_urgent > 0 or coalesce(s.onb_late, 0) > 0,
    array_remove(array[
      case when (s.p_staff + s.p_att + s.p_fam + s.p_marks + s.p_pay + s.p_tix) < 50 and coalesce(s.onb_status, 'done') <> 'active' then 'Low use: score ' || (s.p_staff + s.p_att + s.p_fam + s.p_marks + s.p_pay + s.p_tix) end,
      case when s.staff > 0 and s.r_staff < 0.5 then 'Only ' || round(s.r_staff * 100) || '% of staff signed in in 30 days' end,
      case when s.slots = 0 then 'No attendance marked in 30 days' when s.r_att < 0.6 then 'Attendance marked on ' || round(s.r_att * 100) || '% of section-days' end,
      case when s.fam = 0 then 'No parent or student logins yet' when s.r_fam < 0.3 then 'Only ' || round(s.r_fam * 100) || '% of families signed in' end,
      case when s.marks = 0 then 'No marks entered in 30 days' end,
      case when coalesce(s.restricted, false) then 'Access restricted for payment' end,
      case when s.overdue > 0 then '₹' || to_char(s.overdue, 'FM99,99,99,99,999') || ' overdue for ' || s.overdue_days || ' days' end,
      case when s.tickets_urgent > 0 then s.tickets_urgent || ' urgent ticket' || case when s.tickets_urgent = 1 then '' else 's' end || ' open'
           when s.tickets_open >= 5 then s.tickets_open || ' tickets open' end,
      case when coalesce(s.onb_late, 0) > 0 then 'Onboarding ' || s.onb_late || ' days past its target go-live' end,
      case when coalesce(s.onb_blockers, 0) > 0 then s.onb_blockers || ' onboarding blocker' || case when s.onb_blockers = 1 then '' else 's' end || ' open' end
    ], null)
  from scored s;
  get diagnostics n = row_count;
  -- a year of history is plenty
  delete from console.health_snapshot where day < current_date - 400;
  return n;
end $$;

-- may this person see this unit (Owner / Admin every one; Customer success / Onboarding their assigned ones)?
create or replace function console._health_sees(p_email text, p_kind text, p_unit bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select console._has(p_email, 'cust.health') and (console._has(p_email, 'inst.all')
    or exists (select 1 from public.support_assignment a join console.member m on m.officer_id = a.officer_id
                where m.email = console._email(p_email) and m.status = 'active'
                  and ((p_kind = 'school' and a.school_id = p_unit) or (p_kind = 'university' and a.university_id = p_unit))))
$$;

create or replace function core.health_list(p_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_day date;
begin
  if not console._has(p_email, 'cust.health') then return jsonb_build_object('error', 'Not allowed.'); end if;
  if not exists (select 1 from console.health_snapshot where computed_at > now() - interval '6 hours') then perform console.health_refresh(); end if;
  select max(day) into v_day from console.health_snapshot;
  return jsonb_build_object('ok', true, 'day', v_day, 'computed_at', (select max(computed_at) from console.health_snapshot where day = v_day),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('kind', h.unit_kind, 'id', h.unit_id, 'name', h.name, 'customer_id', h.customer_id, 'score', h.score,
               'at_risk', h.at_risk, 'reasons', to_jsonb(h.reasons), 'signals', h.signals, 'parts', h.parts,
               'was', (select p.score from console.health_snapshot p where p.unit_kind = h.unit_kind and p.unit_id = h.unit_id and p.day <= v_day - 7 order by p.day desc limit 1))
             order by h.at_risk desc, h.score)
        from console.health_snapshot h where h.day = v_day and console._health_sees(p_email, h.unit_kind, h.unit_id)), '[]'::jsonb));
end $$;

create or replace function core.health_get(p_email text, p_kind text, p_unit bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not console._health_sees(p_email, p_kind, p_unit) then return jsonb_build_object('error', 'Not found.'); end if;
  return jsonb_build_object('ok', true,
    'latest', (select to_jsonb(h) - 'id' from console.health_snapshot h where h.unit_kind = p_kind and h.unit_id = p_unit order by h.day desc limit 1),
    'history', coalesce((select jsonb_agg(jsonb_build_object('day', h.day, 'score', h.score, 'at_risk', h.at_risk) order by h.day)
                           from (select * from console.health_snapshot x where x.unit_kind = p_kind and x.unit_id = p_unit order by x.day desc limit 90) h), '[]'::jsonb));
end $$;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'console-health-refresh';
    perform cron.schedule('console-health-refresh', '30 1 * * *', 'select console.health_refresh();');
  end if;
end $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where (n.nspname = 'console' and p.proname in ('health_refresh', '_health_sees')) or (n.nspname = 'core' and p.proname like 'health\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

notify pgrst, 'reload schema';
commit;

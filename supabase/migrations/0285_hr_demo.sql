-- Eternity HR demo (0285): one fictional school organisation with seven demo
-- logins (one per role), rebuilt every night so it stays clean.
--
--   * hr.demo_site          marks THE demo organisation (the only one the rebuild ever touches)
--   * hr.is_demo()          is the signed-in person a demo login (email ends @hr-demo.example.test)
--   * demo guard            demo logins cannot change sign-in, billing, roles or delete the organisation
--   * hr.demo_login_ok      the Worker asks this before it signs a demo button in (service role only)
--   * hr.demo_rebuild()     wipes and rebuilds the demo organisation (database owner only; pg_cron nightly)
--
-- The seven logins themselves are made by scripts/demo-hr.mjs (it creates them with a
-- random password that lives only in a gitignored file and a Worker secret).
-- Everything inside the organisation is made through the real functions wherever
-- they exist (payroll runs, leave decisions, statutory details, promotion files),
-- acting as the right demo login, so the checks and the maker-checker rule run.
-- Idempotent: safe to run twice.

begin;

-- ============================================================ 1. marker and guard
create table if not exists hr.demo_site (
  one    boolean primary key default true check (one),
  org_id uuid not null
);
alter table hr.demo_site enable row level security;
revoke all on hr.demo_site from public, anon, authenticated;

create or replace function hr.is_demo() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(lower(auth.jwt() ->> 'email') like '%@hr-demo.example.test', false)
$$;
grant execute on function hr.is_demo() to authenticated, anon, service_role;

create or replace function hr.demo_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if hr.is_demo() then
    raise exception 'This is a demo login, so this change is switched off.' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

do $g$
declare t text;
begin
  foreach t in array array['core.membership', 'core.subscription', 'core.organisation', 'hr.role_grant', 'hr.team', 'hr.invoice', 'hr.billing_event'] loop
    if to_regclass(t) is not null then
      execute format('drop trigger if exists demo_guard on %s', t);
      execute format('create trigger demo_guard before insert or update or delete on %s for each row execute function hr.demo_guard()', t);
    end if;
  end loop;
end $g$;

-- A demo login keeps its email and password, whoever asks (a direct call to the auth API too).
create or replace function hr.demo_guard_auth_user() returns trigger
language plpgsql set search_path = '' as $$
begin
  if lower(old.email) like '%@hr-demo.example.test'
     and ((old.encrypted_password is not null and old.encrypted_password <> '' and new.encrypted_password is distinct from old.encrypted_password)
          or new.email is distinct from old.email) then
    raise exception 'Demo logins keep their password and email.';
  end if;
  return new;
end $$;
drop trigger if exists hr_demo_guard_auth_user on auth.users;
create trigger hr_demo_guard_auth_user before update of encrypted_password, email on auth.users
  for each row execute function hr.demo_guard_auth_user();
revoke all on function hr.demo_guard_auth_user(), hr.demo_guard() from public, anon, authenticated;

-- The Worker's check before it signs a demo button in: this email must be one of
-- the demo organisation's seven logins. Service role only.
create or replace function hr.demo_login_ok(p_email text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u
    join core.membership m on m.user_id = u.id and m.status = 'active'
    join hr.demo_site s on s.org_id = m.org_id
    where lower(u.email) = lower(btrim(p_email)) and lower(u.email) like '%@hr-demo.example.test')
$$;
revoke all on function hr.demo_login_ok(text) from public, anon, authenticated;
grant execute on function hr.demo_login_ok(text) to service_role;

-- ============================================================ 2. helpers (database owner only)
-- Act as one of the demo logins for the rest of this transaction (null = nobody).
create or replace function hr._demo_as(p_user uuid) returns void
language plpgsql set search_path = '' as $$
begin
  if p_user is null then
    perform set_config('request.jwt.claims', '', true);
  else
    perform set_config('request.jwt.claims',
      json_build_object('sub', p_user, 'role', 'authenticated', 'email', (select u.email from auth.users u where u.id = p_user))::text, true);
  end if;
end $$;

-- A working day on or after (p_dir 1) or on or before (p_dir -1) a date.
create or replace function hr._demo_workday(p_org uuid, p_emp bigint, p_near date, p_dir integer) returns date
language sql stable set search_path = '' as $$
  select case when p_dir >= 0
    then (select min(d.day) from hr.day_plan(p_org, p_near, p_near + 30, p_emp) d where d.plan = 'work')
    else (select max(d.day) from hr.day_plan(p_org, p_near - 30, p_near, p_emp) d where d.plan = 'work') end
$$;
revoke all on function hr._demo_as(uuid), hr._demo_workday(uuid, bigint, date, integer) from public, anon, authenticated, service_role;

-- ============================================================ 3. the rebuild
-- Remove every row of one organisation (hr and core), table by table. Row by row cascades would
-- trip over the payroll and log guards (and over foreign keys that are checked before their
-- children go), so the triggers are switched off for the delete. Every table that carries an
-- org_id is covered.
create or replace function hr._demo_wipe(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  execute 'set local session_replication_role = replica';
  delete from core.product_access where membership_id in (select m.id from core.membership m where m.org_id = p_org);
  for r in select n.nspname, c.relname
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
           join pg_attribute a on a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped
           where n.nspname in ('hr', 'core') and c.relkind in ('r', 'p') and not c.relispartition
             and not (n.nspname = 'hr' and c.relname = 'demo_site')
             and not (n.nspname = 'core' and c.relname = 'organisation') loop
    execute format('delete from %I.%I where org_id = $1', r.nspname, r.relname) using p_org;
  end loop;
  delete from core.organisation where id = p_org;
  execute 'set local session_replication_role = origin';
end $$;

-- Take the demo away completely (the logins are removed by scripts/demo-hr-remove.mjs).
create or replace function hr.demo_remove() returns void
language plpgsql security definer set search_path = '' as $$
declare v_site hr.demo_site;
begin
  if coalesce(nullif(current_setting('request.jwt.claims', true), ''), '') <> '' then
    raise exception 'Only the database owner can remove the demo';
  end if;
  select * into v_site from hr.demo_site where one;
  if found then
    perform hr._demo_wipe(v_site.org_id);
    delete from hr.demo_site where one;
  end if;
end $$;
revoke all on function hr._demo_wipe(uuid), hr.demo_remove() from public, anon, authenticated, service_role;

create or replace function hr.demo_rebuild() returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  v_suffix constant text := '@hr-demo.example.test';
  o uuid; v_site hr.demo_site;
  u_owner uuid; u_head uuid; u_exec uuid; u_pay uuid; u_acc uuid; u_mgr uuid; u_tea uuid;
  today date := hr.today();
  m1 date := (date_trunc('month', hr.today()) - interval '1 month')::date;
  m2 date := (date_trunc('month', hr.today()) - interval '2 months')::date;
  y int := extract(year from hr.today())::int;
  v_from date; v_cal bigint; v_shift bigint; v_plan uuid;
  r record; v_id bigint; v_d1 date; v_d2 date; v_user uuid;
  c_cl bigint; c_sl bigint; c_el bigint; c_ml bigint; c_lwp bigint;
  s_std bigint; s_aid bigint; s_guest bigint; v_scale bigint;
  run2 bigint; run1 bigint; v_json jsonb;
  cmp_basic bigint; cyc bigint; tpl bigint; cs1 bigint; cs2 bigint; v_op1 bigint; v_op2 bigint; v_op3 bigint; v_rq bigint;
  ap bigint; app bigint; iv bigint;
begin
  if coalesce(nullif(current_setting('request.jwt.claims', true), ''), '') <> '' then
    raise exception 'Only the database owner can rebuild the demo';
  end if;
  perform set_config('hr.quiet', 'on', true);
  drop table if exists pg_temp._demo_spec; drop table if exists pg_temp._demo_e;
  drop table if exists pg_temp._demo_leave; drop table if exists pg_temp._demo_cand;

  select id into u_owner from auth.users where lower(email) = 'owner' || v_suffix;
  select id into u_head  from auth.users where lower(email) = 'hrhead' || v_suffix;
  select id into u_exec  from auth.users where lower(email) = 'hrexec' || v_suffix;
  select id into u_pay   from auth.users where lower(email) = 'payroll' || v_suffix;
  select id into u_acc   from auth.users where lower(email) = 'accounts' || v_suffix;
  select id into u_mgr   from auth.users where lower(email) = 'manager' || v_suffix;
  select id into u_tea   from auth.users where lower(email) = 'teacher' || v_suffix;
  if u_owner is null or u_head is null or u_exec is null or u_pay is null or u_acc is null or u_mgr is null or u_tea is null then
    -- the demo was removed (no marker, no logins): the nightly job has nothing to do
    if not exists (select 1 from hr.demo_site) and u_owner is null and u_head is null then return null; end if;
    raise exception 'The demo logins are missing: run scripts/demo-hr.mjs first';
  end if;

  -- ---------------------------------------------------------- wipe the old demo organisation
  select * into v_site from hr.demo_site where one;
  if found then
    o := v_site.org_id;
    perform hr._demo_wipe(o);
  else
    o := gen_random_uuid();
    insert into hr.demo_site (org_id) values (o);
  end if;

  -- ---------------------------------------------------------- organisation, people with access, plan
  insert into core.organisation (id, name, kind, state, billing_email)
  values (o, 'Demo — Eternity School HR', 'school', 'Karnataka', 'owner' || v_suffix);
  insert into core.membership (org_id, user_id, role) values
    (o, u_owner, 'owner'), (o, u_head, 'member'), (o, u_exec, 'member'), (o, u_pay, 'member'),
    (o, u_acc, 'member'), (o, u_mgr, 'member'), (o, u_tea, 'member');
  insert into core.product_access (membership_id, product_code) select m.id, 'hr' from core.membership m where m.org_id = o;
  select id into v_plan from core.plan where code = 'hr_plus';
  -- a trial that is renewed with every rebuild, so the demo is never read-only and never billed
  insert into core.subscription (org_id, product_code, plan_id, status, started_at, trial_ends_at)
  values (o, 'hr', v_plan, 'trial', now(), now() + interval '60 days');
  insert into hr.settings (org_id, brand_name, sub_address, default_state, onboarding_done, leave_year)
  values (o, 'Demo — Eternity School HR', 'demo-school', 'Karnataka', true, 'calendar');
  -- the account owner is deliberately not an HR Head: the owner view shows totals only
  insert into hr.role_grant (org_id, user_id, role) values
    (o, u_head, 'hr_head'), (o, u_exec, 'hr_exec'), (o, u_pay, 'payroll'), (o, u_acc, 'accounts');

  insert into hr.location (org_id, name, state, is_head_office) values
    (o, 'Whitefield campus, Bengaluru', 'Karnataka', true), (o, 'Hubballi branch', 'Karnataka', false);
  insert into hr.department (org_id, name) values
    (o, 'Administration'), (o, 'Academics'), (o, 'Human Resources'), (o, 'Accounts'), (o, 'Transport'),
    (o, 'Facilities'), (o, 'Laboratories'), (o, 'Library'), (o, 'Sports');
  insert into hr.designation (org_id, name) values
    (o, 'Principal'), (o, 'Vice Principal'), (o, 'HR Manager'), (o, 'HR Executive'), (o, 'Payroll Officer'),
    (o, 'Accounts Officer'), (o, 'Accounts Assistant'), (o, 'Head of Department'), (o, 'Senior Teacher'), (o, 'Teacher'),
    (o, 'Assistant Teacher'), (o, 'Guest Faculty'), (o, 'Visiting Faculty'), (o, 'Counsellor'), (o, 'Physical Education Teacher'),
    (o, 'Music Teacher'), (o, 'Librarian'), (o, 'Lab Assistant'), (o, 'Office Superintendent'), (o, 'Office Assistant'),
    (o, 'Transport In-charge'), (o, 'Driver'), (o, 'Bus Conductor'), (o, 'Security Guard'), (o, 'Housekeeping');

  -- ---------------------------------------------------------- the people (all fictional)
  create temp table _demo_spec (code text, name text, login text, dept text, desig text, etype text, cat text, post text,
                                joined date, gender text, mgr text, loc text, kind text, gross numeric, lvl int, cell int) on commit drop;
  insert into _demo_spec values
    ('E001', 'Dr. Lakshmi Samplekar',   null,       'Administration',   'Principal',                  'permanent', 'admin',        'management',     date '2012-06-04', 'female', null,   'Whitefield campus, Bengaluru', 'std', 120000, null, null),
    ('E002', 'Ramesh Demogowda',        null,       'Administration',   'Vice Principal',             'permanent', 'admin',        'management',     date '2015-06-01', 'male',   'E001', 'Whitefield campus, Bengaluru', 'std',  95000, null, null),
    ('E003', 'Priya Testwal',           'hrhead',   'Human Resources',  'HR Manager',                 'permanent', 'admin',        'management',     date '2016-08-16', 'female', 'E001', 'Whitefield campus, Bengaluru', 'std',  78000, null, null),
    ('E004', 'Imran Mockrao',           'hrexec',   'Human Resources',  'HR Executive',               'permanent', 'admin',        'self_financing', date '2019-01-07', 'male',   'E003', 'Whitefield campus, Bengaluru', 'std',  38000, null, null),
    ('E005', 'Sunita Examplan',         'payroll',  'Human Resources',  'Payroll Officer',            'permanent', 'admin',        'self_financing', date '2018-04-02', 'female', 'E003', 'Whitefield campus, Bengaluru', 'std',  42000, null, null),
    ('E006', 'Vikram Fictiva',          'accounts', 'Accounts',         'Accounts Officer',           'permanent', 'admin',        'self_financing', date '2014-07-21', 'male',   'E001', 'Whitefield campus, Bengaluru', 'std',  58000, null, null),
    ('E007', 'Neha Samplekar',          null,       'Accounts',         'Accounts Assistant',         'permanent', 'non_teaching', 'self_financing', date '2021-06-14', 'female', 'E006', 'Whitefield campus, Bengaluru', 'std',  26000, null, null),
    ('E008', 'Dr. Arvind Testgowda',    'manager',  'Academics',        'Head of Department',         'permanent', 'teaching',     'self_financing', date '2013-06-03', 'male',   'E002', 'Whitefield campus, Bengaluru', 'std',  88000, null, null),
    ('E009', 'Kavitha Mockrao',         null,       'Academics',        'Head of Department',         'permanent', 'teaching',     'self_financing', date '2014-06-02', 'female', 'E002', 'Whitefield campus, Bengaluru', 'std',  84000, null, null),
    ('E010', 'Ananya Demogowda',        'teacher',  'Academics',        'Teacher',                    'permanent', 'teaching',     'self_financing', date '2018-06-04', 'female', 'E008', 'Whitefield campus, Bengaluru', 'std',  56000, null, null),
    ('E011', 'Rohit Examplan',          null,       'Academics',        'Teacher',                    'permanent', 'teaching',     'self_financing', date '2019-06-03', 'male',   'E008', 'Whitefield campus, Bengaluru', 'std',  52000, null, null),
    ('E012', 'Deepa Fictiva',           null,       'Academics',        'Teacher',                    'permanent', 'teaching',     'self_financing', date '2020-06-01', 'female', 'E008', 'Whitefield campus, Bengaluru', 'std',  50000, null, null),
    ('E013', 'Sanjay Testwal',          null,       'Academics',        'Teacher',                    'permanent', 'teaching',     'self_financing', date '2017-06-05', 'male',   'E008', 'Whitefield campus, Bengaluru', 'std',  54000, null, null),
    ('E014', 'Meena Samplekar',         null,       'Academics',        'Senior Teacher',             'permanent', 'teaching',     'self_financing', date '2015-06-01', 'female', 'E009', 'Whitefield campus, Bengaluru', 'std',  62000, null, null),
    ('E015', 'Harish Mockrao',          null,       'Academics',        'Teacher',                    'permanent', 'teaching',     'self_financing', date '2016-06-06', 'male',   'E009', 'Whitefield campus, Bengaluru', 'std',  53000, null, null),
    ('E016', 'Fatima Demogowda',        null,       'Academics',        'Teacher',                    'permanent', 'teaching',     'self_financing', date '2021-06-07', 'female', 'E009', 'Hubballi branch',              'std',  47000, null, null),
    ('E017', 'Rahul Examplan',          null,       'Academics',        'Assistant Teacher',          'probation', 'teaching',     'self_financing', today - 100,     'male',   'E008', 'Whitefield campus, Bengaluru', 'std',  36000, null, null),
    ('E018', 'Pooja Fictiva',           null,       'Academics',        'Teacher',                    'permanent', 'teaching',     'self_financing', date '2019-06-03', 'female', 'E009', 'Whitefield campus, Bengaluru', 'std',  51000, null, null),
    ('E019', 'Suresh Testwal',          null,       'Academics',        'Teacher',                    'permanent', 'teaching',     'self_financing', date '2020-06-01', 'male',   'E008', 'Hubballi branch',              'std',  49000, null, null),
    ('E020', 'Divya Samplekar',         null,       'Academics',        'Assistant Teacher',          'contract',  'teaching',     'contract',       date '2022-06-01', 'female', 'E009', 'Hubballi branch',              'std',  38000, null, null),
    ('E021', 'Gopal Mockrao',           null,       'Academics',        'Senior Teacher',             'permanent', 'teaching',     'aided',          date '2010-07-01', 'male',   'E002', 'Whitefield campus, Bengaluru', 'aided', null, 10, 4),
    ('E022', 'Shruti Demogowda',        null,       'Academics',        'Counsellor',                 'permanent', 'support',      'self_financing', date '2020-08-03', 'female', 'E002', 'Whitefield campus, Bengaluru', 'std',  44000, null, null),
    ('E023', 'Karthik Examplan',        null,       'Sports',           'Physical Education Teacher', 'permanent', 'teaching',     'self_financing', date '2017-06-05', 'male',   'E002', 'Whitefield campus, Bengaluru', 'std',  46000, null, null),
    ('E024', 'Dr. Nandini Fictiva',     null,       'Academics',        'Guest Faculty',              'guest',     'teaching',     'guest',          date '2023-07-03', 'female', 'E008', 'Whitefield campus, Bengaluru', 'guest', null, null, null),
    ('E025', 'Mahesh Testwal',          null,       'Academics',        'Visiting Faculty',           'visiting',  'teaching',     'guest',          date '2024-06-03', 'male',   'E009', 'Whitefield campus, Bengaluru', 'guest', null, null, null),
    ('E026', 'Rekha Samplekar',         null,       'Library',          'Librarian',                  'permanent', 'non_teaching', 'self_financing', date '2016-06-01', 'female', 'E002', 'Whitefield campus, Bengaluru', 'std',  34000, null, null),
    ('E027', 'Anil Mockrao',            null,       'Laboratories',     'Lab Assistant',              'permanent', 'non_teaching', 'self_financing', date '2018-07-02', 'male',   'E008', 'Whitefield campus, Bengaluru', 'std',  24000, null, null),
    ('E028', 'Latha Demogowda',         null,       'Laboratories',     'Lab Assistant',              'contract',  'non_teaching', 'contract',       date '2023-06-12', 'female', 'E008', 'Hubballi branch',              'std',  20000, null, null),
    ('E029', 'Girish Examplan',         null,       'Administration',   'Office Superintendent',      'permanent', 'non_teaching', 'self_financing', date '2013-04-01', 'male',   'E001', 'Whitefield campus, Bengaluru', 'std',  40000, null, null),
    ('E030', 'Savita Fictiva',          null,       'Administration',   'Office Assistant',           'permanent', 'non_teaching', 'self_financing', date '2019-09-02', 'female', 'E029', 'Whitefield campus, Bengaluru', 'std',  21000, null, null),
    ('E031', 'Basavaraj Testwal',       null,       'Transport',        'Transport In-charge',        'permanent', 'support',      'self_financing', date '2015-06-15', 'male',   'E029', 'Whitefield campus, Bengaluru', 'std',  32000, null, null),
    ('E032', 'Manjunath Samplekar',     null,       'Transport',        'Driver',                     'contract',  'support',      'contract',       date '2020-06-01', 'male',   'E031', 'Whitefield campus, Bengaluru', 'std',  20000, null, null),
    ('E033', 'Ravi Mockrao',            null,       'Transport',        'Driver',                     'contract',  'support',      'contract',       date '2021-06-01', 'male',   'E031', 'Whitefield campus, Bengaluru', 'std',  20000, null, null),
    ('E034', 'Shankar Demogowda',       null,       'Transport',        'Bus Conductor',              'contract',  'support',      'contract',       date '2022-06-01', 'male',   'E031', 'Whitefield campus, Bengaluru', 'std',  16000, null, null),
    ('E035', 'Prakash Examplan',        null,       'Facilities',       'Security Guard',             'contract',  'support',      'contract',       date '2019-06-01', 'male',   'E029', 'Hubballi branch',              'std',  17000, null, null),
    ('E036', 'Mohan Fictiva',           null,       'Facilities',       'Security Guard',             'contract',  'support',      'contract',       date '2020-06-01', 'male',   'E029', 'Hubballi branch',              'std',  17000, null, null),
    ('E037', 'Gowramma Testwal',        null,       'Facilities',       'Housekeeping',               'daily_wage','support',      'contract',       date '2022-08-01', 'female', 'E029', 'Whitefield campus, Bengaluru', 'std',  14000, null, null),
    ('E038', 'Yellamma Samplekar',      null,       'Facilities',       'Housekeeping',               'daily_wage','support',      'contract',       date '2023-03-13', 'female', 'E029', 'Whitefield campus, Bengaluru', 'std',  14000, null, null),
    ('E039', 'Chitra Mockrao',          null,       'Academics',        'Music Teacher',              'part_time', 'teaching',     'self_financing', date '2021-08-02', 'female', 'E009', 'Whitefield campus, Bengaluru', 'std',  18000, null, null),
    ('E040', 'Tarun Demogowda',         null,       'Academics',        'Teacher',                    'probation', 'teaching',     'self_financing', m2 + 9,          'male',   'E008', 'Whitefield campus, Bengaluru', 'std',  42000, null, null);

  insert into hr.employee (org_id, code, full_name, email, user_id, phone, department_id, designation_id, location_id,
                           employment_type, staff_category, post_type, date_of_joining, gender, date_of_birth, notice_days,
                           pf_applicable, esi_applicable, pt_applicable, probation_end, confirmation_date)
  select o, s.code, s.name,
         case when s.login is not null then s.login || v_suffix
              else btrim(lower(regexp_replace(s.name, '[^A-Za-z]+', '.', 'g')), '.') || '@demo-school.example.test' end,
         case s.login when 'hrhead' then u_head when 'hrexec' then u_exec when 'payroll' then u_pay when 'accounts' then u_acc
                      when 'manager' then u_mgr when 'teacher' then u_tea end,
         '+91 99999 000' || right(s.code, 2),
         d.id, g.id, l.id, s.etype, s.cat, s.post, s.joined, s.gender,
         make_date(1968 + (right(s.code, 3)::int * 7) % 30, 1 + (right(s.code, 3)::int * 5) % 12, 1 + (right(s.code, 3)::int * 11) % 27),
         case when s.etype in ('guest', 'visiting') then 15 else 30 end,
         s.etype not in ('guest', 'visiting', 'part_time'),
         s.gross is not null and s.gross <= 21000,
         true,
         case when s.etype = 'probation' then s.joined + 180 end,
         case when s.etype = 'permanent' then s.joined + 180 end
  from _demo_spec s
  join hr.department d on d.org_id = o and d.name = s.dept
  join hr.designation g on g.org_id = o and g.name = s.desig
  join hr.location l on l.org_id = o and l.name = s.loc;
  update hr.employee e set manager_id = m.id
    from _demo_spec s join hr.employee m on m.org_id = o and m.code = s.mgr
   where e.org_id = o and e.code = s.code and s.mgr is not null;
  create temp table _demo_e on commit drop as select code, id from hr.employee where org_id = o;
  create unique index on _demo_e (code);

  -- ---------------------------------------------------------- shifts, holidays
  insert into hr.shift (org_id, name, start_time, end_time, grace_minutes, half_day_minutes, full_day_minutes, week_offs, is_default) values
    (o, 'School day', '08:30', '15:45', 10, 240, 400, '{0}', true),
    (o, 'Office hours', '09:30', '17:30', 10, 240, 450, '{0}', false),
    (o, 'Security morning', '06:00', '14:00', 5, 240, 450, '{0}', false);
  insert into hr.shift_assignment (org_id, employee_id, shift_id, from_date)
  select o, e.id, (select sh.id from hr.shift sh where sh.org_id = o and sh.name = case when s.dept in ('Accounts', 'Human Resources', 'Administration') then 'Office hours' else 'Security morning' end),
         s.joined
  from _demo_spec s join _demo_e e on e.code = s.code
  where s.dept in ('Accounts', 'Human Resources', 'Administration') or s.desig = 'Security Guard';

  insert into hr.holiday_calendar (org_id, name, is_default) values (o, 'Karnataka school holidays', true) returning id into v_cal;
  insert into hr.holiday (org_id, calendar_id, day, name)
  select o, v_cal, make_date(yy, h.mo, h.dd), h.nm
  from generate_series(y - 1, y + 1) yy
  cross join (values (1, 26, 'Republic Day'), (5, 1, 'Labour Day'), (8, 15, 'Independence Day'), (10, 2, 'Gandhi Jayanti'),
                     (11, 1, 'Kannada Rajyotsava'), (12, 25, 'Christmas')) h (mo, dd, nm)
  on conflict do nothing;

  -- ---------------------------------------------------------- leave types and balances
  insert into hr.leave_type (org_id, code, name, annual_quota, is_paid, allow_negative, carry_forward, carry_forward_cap, encashable)
  values (o, 'CL', 'Casual leave', 12, true, false, false, null, false) returning id into c_cl;
  insert into hr.leave_type (org_id, code, name, annual_quota, is_paid, allow_negative)
  values (o, 'SL', 'Sick leave', 10, true, false) returning id into c_sl;
  insert into hr.leave_type (org_id, code, name, annual_quota, is_paid, allow_negative, carry_forward, carry_forward_cap, encashable)
  values (o, 'EL', 'Earned leave', 15, true, false, true, 30, true) returning id into c_el;
  insert into hr.leave_type (org_id, code, name, annual_quota, is_paid, allow_negative, only_gender)
  values (o, 'ML', 'Maternity leave', 182, true, false, 'female') returning id into c_ml;
  insert into hr.leave_type (org_id, code, name, annual_quota, is_paid, allow_negative)
  values (o, 'LWP', 'Leave without pay', 0, false, true) returning id into c_lwp;

  perform hr._demo_as(u_head);
  perform hr.allocate_year(o, y - 1);
  perform hr.allocate_year(o, y);
  if extract(month from today) = 12 then perform hr.allocate_year(o, y + 1); end if;
  perform hr._demo_as(null);

  -- ---------------------------------------------------------- statutory details and bank (through the real function, as HR)
  perform hr._demo_as(u_exec);
  for r in select s.code, s.etype, s.gross, e.id from _demo_spec s join _demo_e e on e.code = s.code loop
    perform hr.save_statutory(r.id, jsonb_build_object(
      'uan', case when r.etype in ('guest', 'visiting', 'part_time') then '' else '1000000' || lpad(right(r.code, 3), 5, '0') end,
      'esi_ip', case when r.gross is not null and r.gross <= 21000 then '31000000' || right(r.code, 2) else '' end,
      'pan', 'DEMOP' || lpad(right(r.code, 3), 4, '0') || 'X',
      'bank_account', '5550001' || lpad(right(r.code, 3), 6, '0'),
      'ifsc', 'DEMO0000001',
      'bank_name', 'Demo Bank of Karnataka',
      'account_holder', (select e2.full_name from hr.employee e2 where e2.id = r.id)));
  end loop;
  perform hr._demo_as(null);

  -- ---------------------------------------------------------- leave requests: made, then decided by the right person
  create temp table _demo_leave (code text, typ text, ofs int, len int, half boolean, reason text, decision text) on commit drop;
  insert into _demo_leave values
    ('E010', 'CL', -26, 1, false, 'Family function', 'approve'),
    ('E010', 'SL', -12, 2, false, 'Viral fever', 'approve'),
    ('E010', 'CL',   6, 1, false, 'Passport appointment', 'pending'),
    ('E011', 'EL', -40, 3, false, 'Visiting parents', 'approve'),
    ('E012', 'CL', -18, 1, true,  'Bank work', 'approve'),
    ('E013', 'SL', -33, 2, false, 'Dental surgery', 'approve'),
    ('E013', 'CL',   9, 2, false, 'Cousin''s wedding', 'pending'),
    ('E014', 'EL',   4, 3, false, 'Short break with family', 'pending'),
    ('E015', 'CL', -9, 1, false, 'Personal work', 'approve'),
    ('E016', 'SL', -21, 1, false, 'Migraine', 'approve'),
    ('E018', 'CL',  12, 1, false, 'School annual day of my child', 'reject'),
    ('E019', 'EL',   3, 2, false, 'Home repair', 'approve'),
    ('E022', 'CL', -5, 1, false, 'Family function', 'approve'),
    ('E026', 'SL', -15, 1, false, 'Cold and cough', 'approve'),
    ('E027', 'CL',   8, 1, false, 'Government office work', 'pending'),
    ('E007', 'CL', -28, 1, false, 'Festival travel', 'approve'),
    ('E004', 'CL',   5, 2, false, 'Out of station', 'pending'),
    ('E008', 'EL',  11, 3, false, 'Conference travel', 'pending');
  for r in select l.*, e.id as emp, t.id as typ_id, m.code as mgr_code
           from _demo_leave l join _demo_e e on e.code = l.code
           join hr.leave_type t on t.org_id = o and t.code = l.typ
           left join hr.employee em on em.id = e.id left join hr.employee m on m.id = em.manager_id loop
    v_d1 := hr._demo_workday(o, r.emp, today + r.ofs, case when r.ofs < 0 then -1 else 1 end);
    if v_d1 is null then continue; end if;
    v_d2 := v_d1 + (r.len - 1);
    insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, half_day, days, reason, created_at)
    values (o, r.emp, r.typ_id, v_d1, v_d2, r.half, 0, r.reason, least(now(), v_d1::timestamptz - interval '4 days'))
    returning id into v_id;
    if r.decision <> 'pending' then
      perform hr._demo_as(case when r.mgr_code = 'E008' then u_mgr else u_head end);
      perform hr.decide_leave(v_id, r.decision = 'approve', case when r.decision = 'approve' then 'Approved' else 'Needed that day for the annual function; please pick another date' end);
      perform hr._demo_as(null);
    end if;
  end loop;

  -- ---------------------------------------------------------- attendance: every working day since the start of two months ago
  with pl as (select * from hr.day_plan(o, m2, today, null) where plan = 'work'),
  x as (
    select pl.*, abs(hashtext(pl.employee_id::text || pl.day::text)) as h
    from pl
    where not exists (select 1 from hr.leave_day ld join hr.leave_request lr on lr.id = ld.request_id and lr.status = 'approved'
                       where ld.employee_id = pl.employee_id and ld.day = pl.day)),
  y as (
    select x.*, case when x.h % 100 < 2 and x.day < today then 'absent'
                     when x.h % 100 < 6 and x.day < today then 'half_day' else 'present' end as st,
           (x.start_time + make_interval(mins => case when (x.h / 7) % 100 < 9 then 12 + (x.h / 13) % 25 else -15 + (x.h / 13) % 22 end)) as tin
    from x),
  z as (
    select y.*, (y.day + y.tin) at time zone 'Asia/Kolkata' as t_in,
           case when y.st = 'half_day' then (y.day + y.tin + interval '4 hours 10 minutes') at time zone 'Asia/Kolkata'
                when y.day < today then (y.day + y.end_time + make_interval(mins => -10 + (y.h / 3) % 40)) at time zone 'Asia/Kolkata' end as t_out
    from y)
  insert into hr.attendance (org_id, employee_id, day, check_in, check_out, status, source, shift_id, worked_minutes, late_minutes, early_exit_minutes)
  select o, z.employee_id, z.day,
         case when z.st = 'absent' then null when z.day = today then least(z.t_in, now() - make_interval(mins => 5 + z.h % 50)) else z.t_in end,
         case when z.st = 'absent' then null else z.t_out end,
         z.st, case when z.st = 'absent' then 'manual' else 'device' end, z.shift_id,
         case when z.st <> 'absent' and z.t_out is not null then round(extract(epoch from z.t_out - z.t_in) / 60)::int end,
         case when z.st <> 'absent' and z.tin > z.start_time + make_interval(mins => z.grace_minutes)
              then round(extract(epoch from z.tin - z.start_time) / 60)::int else 0 end,
         0
  from z;
  -- a few attendance fixes waiting for HR
  insert into hr.regularisation (org_id, employee_id, day, in_time, out_time, new_status, reason)
  select o, a.employee_id, a.day, '08:35', '15:50', 'present', 'Forgot to punch in; was at the morning assembly'
  from hr.attendance a join _demo_e e on e.id = a.employee_id and e.code in ('E012', 'E015')
  where a.org_id = o and a.status = 'absent' and a.day >= today - 20
  order by a.day desc limit 2;

  -- ---------------------------------------------------------- pay: components, structures, assignments (as the payroll officer)
  perform hr._demo_as(u_pay);
  perform hr.seed_pay_defaults(o);
  select id into s_std from hr.pay_structure where org_id = o and name = 'Standard (private)';
  select id into s_aid from hr.pay_structure where org_id = o and name = 'Aided (pay matrix)';
  select id into s_guest from hr.pay_structure where org_id = o and name = 'Guest or visiting faculty';
  v_scale := hr.add_scale(o, 'Aided teachers scale (demo)');
  perform hr.save_matrix(v_scale, make_date(y - 2, 1, 1), (
    select jsonb_agg(jsonb_build_object('level', 10, 'cell', c, 'amount', 56000 + (c - 1) * 1800)) from generate_series(1, 8) c));
  perform hr.add_da_rate(v_scale, make_date(y - 2, 1, 1), 46, 'Demo rate');
  perform hr.add_da_rate(v_scale, make_date(y - 1, 7, 1), 50, 'Demo rate');
  v_from := make_date(y - 1, 1, 1);
  for r in select s.code, s.kind, s.gross, s.lvl, s.cell, s.joined, e.id from _demo_spec s join _demo_e e on e.code = s.code loop
    perform hr._demo_as(case when r.code = 'E005' then u_head else u_pay end);
    perform hr.assign_pay(r.id, greatest(r.joined, v_from), case r.kind when 'aided' then s_aid when 'guest' then s_guest else s_std end,
                          r.gross, null, case when r.kind = 'aided' then v_scale end, r.lvl, r.cell, '[]'::jsonb, 'Demo salary');
  end loop;

  -- guest lectures and extra lectures (one-time pay)
  perform hr._demo_as(u_pay);
  perform hr.add_one_time((select id from _demo_e where code = 'E024'), m2, (select id from hr.pay_component where org_id = o and code = 'GUESTLEC'), 14, 900, 'Guest lectures, Chemistry');
  perform hr.add_one_time((select id from _demo_e where code = 'E025'), m2, (select id from hr.pay_component where org_id = o and code = 'GUESTLEC'), 9, 1000, 'Guest lectures, Hindi');
  perform hr.add_one_time((select id from _demo_e where code = 'E011'), m2, (select id from hr.pay_component where org_id = o and code = 'EXTRALEC'), 6, 400, 'Extra lectures for Class 10');
  perform hr._demo_as(null);

  -- ---------------------------------------------------------- the paid run for the month before last
  perform hr._demo_as(u_pay);
  run2 := hr.create_run(o, m2, null, 'Regular monthly run');
  perform hr.calculate_run(run2);
  perform hr.submit_run(run2);
  perform hr._demo_as(u_head);
  perform hr.approve_run(run2);
  perform hr._demo_as(u_acc);
  perform hr.mark_paid(run2, 'DEMO-NEFT-' || to_char(m2, 'YYYYMM'));
  perform hr._demo_as(null);

  -- ---------------------------------------------------------- yearly revision from last month, then last month's run left calculated
  perform hr._demo_as(u_pay);
  for r in select s.code, s.kind, s.gross, e.id from _demo_spec s join _demo_e e on e.code = s.code
           where s.code in ('E010', 'E011', 'E013', 'E014') loop
    perform hr.assign_pay(r.id, m1, s_std, round(r.gross * 1.08, -2), null, null, null, null, '[]'::jsonb, 'Yearly revision');
  end loop;
  perform hr.add_one_time((select id from _demo_e where code = 'E024'), m1, (select id from hr.pay_component where org_id = o and code = 'GUESTLEC'), 12, 900, 'Guest lectures, Chemistry');
  perform hr.add_one_time((select id from _demo_e where code = 'E025'), m1, (select id from hr.pay_component where org_id = o and code = 'GUESTLEC'), 10, 1000, 'Guest lectures, Hindi');
  perform hr.add_one_time((select id from _demo_e where code = 'E010'), m1, (select id from hr.pay_component where org_id = o and code = 'EXTRALEC'), 8, 400, 'Substitution lectures');
  run1 := hr.create_run(o, m1, null, 'Regular monthly run');
  perform hr.calculate_run(run1);
  perform hr._demo_as(null);

  -- ---------------------------------------------------------- recruitment
  perform hr._demo_as(u_head);
  perform hr.seed_recruit_defaults(o);
  perform hr._demo_as(null);
  insert into hr.requisition (org_id, title, department_id, designation_id, location_id, positions, employment_type, staff_category, justification,
                              needed_by, status, requested_by, requested_employee_id, decided_by, decided_at, decision_note)
  select o, 'Mathematics teacher, secondary', d.id, g.id, l.id, 2, 'permanent', 'teaching', 'Two teachers are leaving after this term and the timetable needs cover.',
         today + 45, 'approved', u_mgr, (select id from _demo_e where code = 'E008'), u_head, now() - interval '10 days', 'Approved'
  from hr.department d, hr.designation g, hr.location l
  where d.org_id = o and d.name = 'Academics' and g.org_id = o and g.name = 'Teacher' and l.org_id = o and l.is_head_office
  returning id into v_rq;
  insert into hr.requisition (org_id, title, department_id, positions, employment_type, staff_category, justification, status, requested_by, requested_employee_id)
  select o, 'Lab assistant, Physics', d.id, 1, 'permanent', 'non_teaching', 'The new Physics lab needs a full-time assistant.', 'pending', u_mgr, (select id from _demo_e where code = 'E008')
  from hr.department d where d.org_id = o and d.name = 'Laboratories';
  insert into hr.opening (org_id, requisition_id, title, department_id, designation_id, location_id, employment_type, staff_category, post_type,
                          description, requirements, positions, status, is_public, closes_on, created_by)
  select o, v_rq, 'Mathematics teacher, secondary', d.id, g.id, l.id, 'permanent', 'teaching', 'self_financing',
         'Teach Mathematics to classes 8 to 10, take a class as class teacher and support the Maths club.',
         'Master''s degree in Mathematics, B.Ed., and two years of teaching experience.', 2, 'open', true, today + 30, u_head
  from hr.department d, hr.designation g, hr.location l
  where d.org_id = o and d.name = 'Academics' and g.org_id = o and g.name = 'Teacher' and l.org_id = o and l.is_head_office
  returning id into v_op1;
  insert into hr.opening (org_id, title, department_id, designation_id, location_id, employment_type, staff_category, post_type,
                          description, requirements, positions, status, is_public, closes_on, created_by)
  select o, 'Primary teacher, Hubballi branch', d.id, g.id, l.id, 'permanent', 'teaching', 'self_financing',
         'Teach English and Environmental Studies to classes 1 to 4.', 'Graduate with a Diploma in Elementary Education.', 1, 'open', true, today + 20, u_head
  from hr.department d, hr.designation g, hr.location l
  where d.org_id = o and d.name = 'Academics' and g.org_id = o and g.name = 'Assistant Teacher' and l.org_id = o and l.name = 'Hubballi branch'
  returning id into v_op2;
  insert into hr.opening (org_id, title, department_id, employment_type, staff_category, description, positions, status, is_public, created_by)
  select o, 'Accounts assistant', d.id, 'permanent', 'non_teaching', 'Support the accounts officer with fee records and vouchers.', 1, 'draft', false, u_head
  from hr.department d where d.org_id = o and d.name = 'Accounts'
  returning id into v_op3;

  create temp table _demo_cand (n text, mail text, op bigint, stage text, exp numeric, employer text, qual text, src text) on commit drop;
  insert into _demo_cand values
    ('Aditi Candidateson',  'aditi.candidateson@example.test',  v_op1, 'applied',     3.0, 'A fictional school',      'M.Sc. Mathematics, B.Ed.', 'careers'),
    ('Bharat Samplewal',    'bharat.samplewal@example.test',    v_op1, 'applied',     1.5, 'A fictional school',      'M.Sc. Mathematics',        'careers'),
    ('Charulatha Mockwala', 'charulatha.mockwala@example.test', v_op1, 'screening',   5.0, 'A fictional college',     'M.A. Mathematics, B.Ed.',  'referral'),
    ('Dinesh Testkar',      'dinesh.testkar@example.test',      v_op1, 'shortlisted', 4.0, 'A fictional school',      'M.Sc. Mathematics, B.Ed.', 'careers'),
    ('Esha Fictivan',       'esha.fictivan@example.test',       v_op1, 'interview',   6.5, 'A fictional school',      'M.Sc. Mathematics, B.Ed.', 'careers'),
    ('Farhan Demowal',      'farhan.demowal@example.test',      v_op1, 'selected',    7.0, 'A fictional school',      'M.Sc. Mathematics, B.Ed.', 'walk_in'),
    ('Geeta Examplekar',    'geeta.examplekar@example.test',    v_op1, 'rejected',    0.5, null,                      'B.Sc. Mathematics',        'careers'),
    ('Hemant Samplegowda',  'hemant.samplegowda@example.test',  v_op2, 'applied',     2.0, 'A fictional school',      'B.El.Ed.',                 'careers'),
    ('Indira Testrao',      'indira.testrao@example.test',      v_op2, 'shortlisted', 3.5, 'A fictional school',      'B.A., D.El.Ed.',           'agency');
  insert into hr.applicant (org_id, full_name, email, phone, current_employer, experience_years, qualification, source, consent_at, consent_text)
  select o, c.n, c.mail, null, c.employer, c.exp, c.qual, c.src, now() - interval '12 days', hr._default_consent() from _demo_cand c;
  insert into hr.application (org_id, opening_id, applicant_id, stage, stage_changed_at, cover_note, reject_reason)
  select o, c.op, a.id, c.stage, now() - interval '3 days', 'I would like to be considered for this post.',
         case when c.stage = 'rejected' then 'Does not meet the minimum experience' end
  from _demo_cand c join hr.applicant a on a.org_id = o and a.email = c.mail;
  -- a finished interview with panel scores, and one coming up
  select ap.id into app from hr.application ap join hr.applicant a on a.id = ap.applicant_id and a.org_id = o and a.email = 'farhan.demowal@example.test' where ap.org_id = o;
  insert into hr.interview (org_id, application_id, kind, round_name, scheduled_at, duration_min, mode, venue, status, created_by)
  values (o, app, 'demo_lecture', 'Demo lecture', now() - interval '6 days', 45, 'in_person', 'Seminar hall', 'done', u_head) returning id into iv;
  insert into hr.interview_panel (org_id, interview_id, employee_id, score, recommendation, comments, submitted_at)
  select o, iv, e.id, case e.code when 'E008' then 8.5 else 8.0 end, 'strong_yes', 'Clear explanations and good rapport with students.', now() - interval '6 days'
  from _demo_e e where e.code in ('E008', 'E002');
  select ap.id into app from hr.application ap join hr.applicant a on a.id = ap.applicant_id and a.org_id = o and a.email = 'esha.fictivan@example.test' where ap.org_id = o;
  insert into hr.interview (org_id, application_id, kind, round_name, scheduled_at, duration_min, mode, venue, status, created_by)
  values (o, app, 'interview', 'Panel round', ((today + 3)::timestamp + time '11:00') at time zone 'Asia/Kolkata', 40, 'in_person', 'Principal''s office', 'scheduled', u_head) returning id into iv;
  insert into hr.interview_panel (org_id, interview_id, employee_id)
  select o, iv, e.id from _demo_e e where e.code in ('E008', 'E002', 'E003');

  -- ---------------------------------------------------------- appraisal cycle, goals and self reviews
  insert into hr.review_cycle (org_id, name, period_start, period_end, stage, scale_max, rating_labels, use_reviewer, calibrate, letter_template_id)
  values (o, 'Annual appraisal ' || y, make_date(y, 1, 1), make_date(y, 12, 31), 'manager', 5,
          array['Needs improvement', 'Below expectations', 'Meets expectations', 'Exceeds expectations', 'Outstanding'], false, true,
          (select t.id from hr.letter_template t where t.org_id = o and t.kind = 'appraisal' limit 1))
  returning id into cyc;
  perform hr._demo_as(u_head);
  perform hr.start_cycle_reviews(cyc);
  perform hr._demo_as(null);
  insert into hr.goal (org_id, cycle_id, employee_id, title, detail, target, weight, self_score, self_comment)
  select o, cyc, e.id, g.title, g.detail, g.target, g.w, g.score, g.comment
  from _demo_e e
  cross join lateral (values
    ('Raise average marks in my classes', 'Weekly practice sets and remedial sessions for weak learners.', 'Average up by 5 percent', 40, 4.0, 'Class average rose from 62 to 67.'),
    ('Complete two professional development programmes', 'One subject workshop and one on classroom assessment.', '2 programmes, 24 hours', 30, 3.5, 'One done, the second is booked for next month.'),
    ('Run the school science and maths club', 'Fortnightly club sessions and one exhibition.', '10 sessions and 1 exhibition', 30, 4.5, 'Held 9 sessions and the annual exhibition.')) g (title, detail, target, w, score, comment)
  where e.code in ('E010', 'E011', 'E012');
  update hr.review rv set self_rating = 3 + (abs(hashtext(e.code)) % 3), self_comment = 'I met my main targets this year and want to take on more responsibility.', self_at = now() - interval '5 days'
    from _demo_e e where rv.cycle_id = cyc and rv.employee_id = e.id and e.code in
      ('E010', 'E011', 'E012', 'E013', 'E014', 'E015', 'E016', 'E018', 'E019', 'E022', 'E023', 'E026', 'E027', 'E007', 'E004', 'E005', 'E006');
  update hr.review rv set mgr_rating = 4, mgr_comment = 'Reliable, well prepared and liked by students.', mgr_at = now() - interval '2 days'
    from _demo_e e where rv.cycle_id = cyc and rv.employee_id = e.id and e.code in ('E014', 'E015', 'E026');

  -- ---------------------------------------------------------- promotion files
  insert into hr.promotion_template (org_id, name, format, from_level, to_level, min_years, note, sections, rules, stages)
  values (o, 'Teacher to Senior Teacher', 'qualitative', 'Teacher', 'Senior Teacher', 3,
          'Example template for a school. Edit the sections and committee stages to match your own policy.',
          '[{"key":"teaching","title":"Teaching and results","kind":"narrative"},
            {"key":"service","title":"Contribution to the school","kind":"narrative"},
            {"key":"development","title":"Professional development","kind":"narrative"}]'::jsonb,
          '["Completed the required refresher training","No disciplinary action pending"]'::jsonb,
          '[{"name":"Head of department"},{"name":"Principal"}]'::jsonb)
  returning id into tpl;
  perform hr._demo_as(u_head);
  cs1 := hr.open_promotion_case((select id from _demo_e where code = 'E010'), tpl, null);
  perform hr.save_promotion_claims(cs1,
    '{"teaching":{"text":"Class 9 Science results improved from a 62 to a 67 average. I introduced weekly practice sets."},"service":{"text":"Ran the science club and the annual exhibition for three years."}}'::jsonb,
    '{"0":true}'::jsonb);
  cs2 := hr.open_promotion_case((select id from _demo_e where code = 'E011'), tpl, null);
  perform hr.save_promotion_claims(cs2,
    '{"teaching":{"text":"Consistently high pass percentage in Class 10 Physics."},"service":{"text":"Examination coordinator for two years."},"development":{"text":"Completed two assessment workshops and a subject refresher."}}'::jsonb,
    '{"0":true,"1":true}'::jsonb);
  perform hr.submit_promotion_case(cs2);
  perform hr.assign_committee(cs2, 1, (select id from _demo_e where code = 'E008'));
  perform hr.assign_committee(cs2, 2, (select id from _demo_e where code = 'E001'));
  perform hr.send_to_committee(cs2);
  perform hr._demo_as(null);

  -- ---------------------------------------------------------- training
  insert into hr.training (org_id, employee_id, title, kind, provider, from_date, to_date, hours, mode, verified_by, verified_at)
  select o, e.id, t.title, t.kind, t.provider, today - t.ago, today - t.ago + t.len, t.hrs, t.mode,
         case when t.ver then u_head end, case when t.ver then now() - interval '5 days' end
  from (values
    ('E010', 'Classroom assessment workshop',             'workshop',    'Fictional Education Trust',        60, 1,  8, 'offline', true),
    ('E010', 'Teaching Science with activities',          'fdp',         'Demo State Teachers Academy',      150, 4, 30, 'online', true),
    ('E011', 'Physics lab safety refresher',              'refresher',   'Fictional Education Trust',        90, 0,  6, 'offline', true),
    ('E011', 'Assessment design course',                  'course',      'Demo Open Learning',               200, 12, 40, 'online', true),
    ('E012', 'Child safety and protection orientation',   'orientation', 'Demo Child Welfare Board',          45, 0,  4, 'offline', false),
    ('E013', 'Teaching Mathematics with technology',      'workshop',    'Demo Maths Association',           75, 1, 10, 'offline', true),
    ('E014', 'Leadership for senior teachers',            'seminar',     'Fictional Education Trust',        120, 1, 12, 'offline', true),
    ('E015', 'Kannada language teaching methods',         'workshop',    'Demo Language Institute',          30, 1,  8, 'offline', false),
    ('E016', 'Early learning and foundational literacy',  'fdp',         'Demo State Teachers Academy',      100, 4, 30, 'online', true),
    ('E017', 'New teacher induction',                     'orientation', 'Whitefield campus',                95, 2, 16, 'offline', true),
    ('E018', 'Inclusive classroom practices',             'workshop',    'Demo Inclusion Network',           50, 1, 10, 'offline', false),
    ('E019', 'Computer science teaching conference',      'conference',  'Demo Computing Society',           180, 2, 14, 'offline', true),
    ('E022', 'Adolescent counselling certificate',        'course',      'Demo Counselling Institute',       140, 20, 60, 'online', true),
    ('E023', 'First aid and sports injury workshop',      'workshop',    'Demo Red Cross Chapter',           70, 0,  6, 'offline', true),
    ('E026', 'Library automation basics',                 'workshop',    'Demo Library Association',         85, 1,  8, 'offline', false),
    ('E004', 'Labour codes for HR practitioners',         'seminar',     'Demo HR Forum',                    40, 1,  7, 'online', true),
    ('E005', 'Payroll and statutory compliance update',   'workshop',    'Demo Payroll Forum',               35, 1,  8, 'online', true),
    ('E006', 'GST and TDS update for institutions',       'seminar',     'Demo Accountants Forum',           55, 0,  6, 'offline', false),
    ('E040', 'New teacher induction',                     'orientation', 'Whitefield campus',                50, 2, 16, 'offline', false)
  ) t (code, title, kind, provider, ago, len, hrs, mode, ver)
  join _demo_e e on e.code = t.code;

  perform set_config('hr.quiet', 'off', true);
  perform hr._demo_as(null);
  select jsonb_build_object('org', o, 'employees', (select count(*) from hr.employee where org_id = o),
                            'run_paid', run2, 'run_calculated', run1,
                            'payslips', (select count(*) from hr.payslip where org_id = o)) into v_json;
  return v_json;
end $fn$;
revoke all on function hr.demo_rebuild() from public, anon, authenticated, service_role;

-- ============================================================ 4. nightly, just after midnight in India
do $c$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'hr-demo-rebuild';
    perform cron.schedule('hr-demo-rebuild', '35 18 * * *', 'select hr.demo_rebuild();');
  end if;
end $c$;

commit;

notify pgrst, 'reload schema';

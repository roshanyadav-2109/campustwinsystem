-- The one-click demo sign-in list (src/app/sandbox on <any>-sbx.campustwin.org/sandbox), one login per role, from the QA group
-- "Vidyanidhi Education Group (QA)" copied from live. Run by demo.sh after after-seed.sql (seed, or `demo.sh logins`).
-- Only .test QA addresses are written here; the platform owner, the main admin and the IT coordinator are looked up, so no
-- personal address is kept in the repository. A row whose login does not exist in the copy is left out.
-- host: "console", "finance", "hrms", "ops", "desk", "alumni", "placement" or an institution's slug; the app adds "-sbx".
-- email '' = no sign-in, the button only opens the page (the gate tablet is set up with a one-time code, not a login).
\set ON_ERROR_STOP on
begin;
delete from sandbox.demo_login;

with wanted (sort, role, label, email, host, path) as (values
  (10, 'Platform owner', 'Eternity console: institutions, plans, accounts, support',
      (select email from public.platform_owner order by 1 limit 1), 'console', '/console'),
  (20, 'Institution main admin', 'Vidyanidhi Education Group (QA): the account''s main admin',
      (select u.email from core.institution_account a join auth.users u on u.id = a.main_admin_user_id
        where a.name = 'Vidyanidhi Education Group (QA)'), 'finance', '/'),
  (30, 'Office (school)', 'Vidyanidhi Public School, Jaipur: office login', 'office@qa-vps-jaipur.qa.campustwin.test', 'qa-vps-jaipur', '/dashboard'),
  (31, 'Office (college)', 'Vidyanidhi College of Commerce, Jaipur: office login', 'office@qa-vcc-jaipur.qa.campustwin.test', 'qa-vcc-jaipur', '/dashboard'),
  (40, 'Finance head', 'Group finance: all nine sets of books', 'office@vidyanidhi-group.qa.campustwin.test', 'finance', '/'),
  (50, 'HoD', 'Head of Department, Vidyanidhi University Jaipur', 'aditi.jain@qa-vnu-jaipur.qa.campustwin.test', 'qa-vnu-jaipur', '/dashboard'),
  (60, 'Teacher', 'PGT, Vidyanidhi Public School Jaipur', 'garima.chauhan@qa-vps-jaipur.qa.campustwin.test', 'qa-vps-jaipur', '/dashboard'),
  (61, 'Teacher in HR', 'The same teacher in HRMS self-service', 'garima.chauhan@qa-vps-jaipur.qa.campustwin.test', 'hrms', '/'),
  (70, 'Student (school)', 'Vidyanidhi Public School Jaipur', 'mansi.singhal@qa-vps-jaipur.qa.campustwin.test', 'qa-vps-jaipur', '/dashboard'),
  (71, 'Student (university)', 'Vidyanidhi University Jodhpur',
      (select u.email from public.profile p join public.school s on s.id = p.school_id join auth.users u on u.id = p.id
        where s.slug = 'qa-vnu-jodhpur' and p.role = 'student' and u.email like '%.test' order by u.email limit 1), 'qa-vnu-jodhpur', '/dashboard'),
  (80, 'Parent', 'Parent of two, Vidyanidhi Public School Jaipur', 'abhishek.soni@qa-vps-jaipur.qa.campustwin.test', 'qa-vps-jaipur', '/dashboard'),
  (90, 'Operations head', 'Hostels, transport, gate, mess', (select u.email from ops.ops_role_grant g join public.profile p on p.staff_id = g.staff_id
        join auth.users u on u.id = p.id where g.role = 'ops_head' order by (u.email not like '%.test'), u.email limit 1), 'ops', '/'),
  (91, 'Guard tablet', 'Opens the gate tablet: get its one-time code from Operations > Tablets (Operations head)', '', 'ops', '/device'),
  (95, 'Desk agent', 'Requests, grievances and certificates', 'office@qa-vps-jaipur.qa.campustwin.test', 'desk', '/'),
  (99, 'IT coordinator', 'Settings, sign-in help and issues across products (no data)',
      (select u.email from core.it_coordinator c join auth.users u on u.id = c.user_id order by c.granted_at limit 1), 'qa-vnu-jaipur', '/dashboard')
)
insert into sandbox.demo_login (sort, role, label, email, host, path)
select w.sort, w.role, w.label, coalesce(w.email, ''), w.host, w.path
from wanted w
where w.email = '' or exists (select 1 from auth.users u where lower(u.email) = lower(w.email));

commit;

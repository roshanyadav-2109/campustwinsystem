-- 1181: every product split into modules and features, each with a switch per institution (owner, 31 Dec 2026).
-- A tree: product > module > feature. A parent that is off closes everything under it. A missing row means ON, so nothing changes for anyone today.
-- Set only from our company console (permission features.manage). CampusTwin and the seven products read only the closed pages.
--
-- core.feature      the catalogue: what can be switched, and the pages each line covers
-- core.feature_off  what is switched off, for one organisation in one product
-- Pages: "/x" = the page and everything under it, "=/x" = that page only, "/x/#" = one record opened from it (an id).
-- `module`: the switch is the CampusTwin module that already exists (plan + exceptions), so there is one truth.
-- `edition`: H = colleges and universities only, S = schools only.

create table if not exists core.feature (
  product_code text not null references core.product(code) on update cascade,
  key text not null check (key ~ '^([a-z_]+(\.[a-z_]+)?|\*)$'),
  parent text, name text not null, sort int not null, pages text[] not null default '{}', module text, edition text check (edition in ('H', 'S')),
  primary key (product_code, key)
);
create table if not exists core.feature_off (
  org_id uuid not null references core.organisation(id) on delete cascade,
  product_code text not null, key text not null,
  off_at timestamptz not null default now(), off_by text,
  primary key (org_id, product_code, key),
  foreign key (product_code, key) references core.feature(product_code, key) on update cascade on delete cascade
);
alter table core.feature enable row level security;
alter table core.feature_off enable row level security;
revoke all on core.feature, core.feature_off from public, anon, authenticated;
grant select on core.feature, core.feature_off to service_role;

do $do$
declare
  l text; p text; f text[]; n int := 0;
  cat text := $cat$
#campustwin
learning|Classes and lessons
learning.timetable|Timetable|/dashboard/schedule
learning.lessons|Lessons|/dashboard/lessons
learning.homework|Homework|/dashboard/homework|homework
learning.courses|Courses|/dashboard/courses||H
learning.lectures|Lectures|/dashboard/lectures||H
learning.discuss|Class discussion|/dashboard/discuss||H
learning.projects|Projects|/dashboard/projects||H
learning.certificate_courses|Certificate courses|/dashboard/certification-courses||H
attendance|Attendance
attendance.daily|Attendance|/dashboard/attendance
attendance.leave|Student leave|/dashboard/leave
attendance.relaxations|Attendance relaxation|/dashboard/relaxations||H
attendance.gate|Gate scan|/dashboard/gate-scan
exams|Exams and results
exams.tests|Tests|/dashboard/tests
exams.timetable|Exam timetable|/dashboard/exam-timetable
exams.marks|Marks|/dashboard/marks
exams.progress|Progress and marks of a student|/dashboard/progress
exams.results|Results|/dashboard/results||H
exams.report_cards|Report cards|/dashboard/report-cards,/dashboard/settings/report-cards
exams.reports|Reports|/dashboard/reports
exams.cell|Exam cell|/dashboard/exam-cell||H
exams.papers|Question papers|/dashboard/question-papers||H
exams.seating|Seating plan|/dashboard/seating||H
exams.invigilation|Invigilation|/dashboard/invigilation||H
exams.scripts|Answer sheets|/dashboard/scripts||H
exams.supplementary|Supplementary exams|/dashboard/supplementary||H
exams.revaluation|Revaluation|/dashboard/revaluation||H
exams.returns|Returns to the board|/dashboard/returns||H
exams.transcripts|Transcripts|/dashboard/transcripts||H
exams.graduation|Graduation|/dashboard/graduation||H
quality|Accreditation and outcomes
quality.accreditation|Accreditation|/dashboard/accreditation||H
quality.outcomes|Course outcomes|=/dashboard/outcomes||H
quality.surveys|Course surveys|/dashboard/outcomes/surveys||H
quality.feedback|Course feedback|/dashboard/course-feedback||H
quality.research|Research|/dashboard/research||H
students|Students
students.records|Student records|/dashboard/students
students.details|Own details|/dashboard/details
students.id_card|ID card|/dashboard/id-card
students.portfolio|Portfolio|/dashboard/portfolio
students.certificates|Certificates|/dashboard/certificates
students.promotion|Promotion to next class|/dashboard/promotion
students.health|Health|/dashboard/health,/dashboard/health-room||S
students.discipline|Discipline|/dashboard/discipline||S
fees|Fees||fees
fees.bills|Fee bills and payment|/dashboard/fees,/dashboard/settings/fees
fees.online|Online payment set-up|/dashboard/settings/payments
fees.scholarships|Scholarships|/dashboard/scholarships
campus|Campus services
campus.library|Library|/dashboard/library|library
campus.transport|Transport|/dashboard/transport,/dashboard/settings/transport|transport
campus.hostel|Hostel|/dashboard/hostel|hostel
campus.facilities|Rooms and repairs|/dashboard/facilities|facilities
campus.front_desk|Front desk|/dashboard/front-desk
campus.stock|Stock|/dashboard/inventory
campus.purchase|Purchase|/dashboard/purchase
campus.clubs|Clubs|/dashboard/clubs
talk|Messages and requests
talk.announcements|Announcements|/dashboard/announcements
talk.calendar|Calendar|/dashboard/calendar
talk.forms|Forms|/dashboard/forms
talk.contacts|Contacts|/dashboard/contacts
talk.forum|TALK forum|/dashboard/talk,/dashboard/settings/talk||H
talk.requests|Requests|/dashboard/requests,/dashboard/my-requests,/dashboard/new-request
talk.grievances|Grievances|/dashboard/grievances
talk.feedback|Feedback|/dashboard/feedback
staff|Staff
staff.leave|Staff leave|/dashboard/hr|hr
staff.substitutions|Substitute teachers|/dashboard/substitutions||S
staff.allotments|Who teaches what|/dashboard/allotments
staff.workload|Teaching load|/dashboard/workload||H
connect|Set-up and links
connect.import|Bring in data|/dashboard/settings/import
connect.messages|Message settings|/dashboard/settings/messages
connect.web_address|Own web address|/dashboard/settings/web-address
connect.linked|Linked products|/dashboard/settings/linked
connect.developer|Connect other software|/dashboard/settings/developer
#hr
people|Staff
people.list|Staff list|/employees
people.joining|New joiners|/onboarding
people.trial|Trial period|/probation
people.leaving|Leaving|/exits,/settlement
people.letters|Letters|/letters
people.papers|Papers ending soon|/documents
people.review|Yearly review|/appraisal
people.promotion|Promotion|/promotion
people.training|Training|/training
people.policies|Policies|/policies
attendance|Attendance
attendance.mark|Mark own attendance|=/attendance,/scan
attendance.register|Attendance by day and month|/register
attendance.shifts|Shifts|/attendance/shifts
attendance.machines|Attendance machines|/attendance/machines,/attendance/import
attendance.qr|QR codes|/attendance/qr
leave|Leave
leave.requests|Leave requests|=/leave,/leave/team
leave.types|Leave types|/leave/policy
leave.holidays|Holidays|/leave/holidays
leave.calendar|Phone calendar|/leave/calendar
salary|Salary
salary.monthly|Monthly salary|=/payroll,/payroll/#,/payroll/setup
salary.pay|Staff salaries|/payroll/pay
salary.people|PF and bank details|/payroll/people
salary.payslips|Payslips|/payslips
salary.old_payslips|Old payslips|/archive
salary.claims|Money back|/claims
salary.loans|Loans and advance pay|/loans
salary.statutory|PF, ESI and tax|/statutory
salary.tax_papers|Tax saving papers|/declaration
salary.exam_pay|Exam duty pay|/payroll/exam-pay,/exam-pay
salary.accounts|Link to accounts|/payroll/accounting
salary.bank|Pay by bank|/settings/payments
hiring|Hiring|/recruitment/settings
hiring.candidates|Candidates|=/recruitment,/recruitment/pipeline,/recruitment/applications
hiring.openings|Jobs open|/recruitment/openings
hiring.asked|New jobs asked for|/recruitment/requisitions
hiring.interviews|Interviews|/interviews,/settings/meetings
hiring.internal|Open jobs for staff|/jobs
talk|Chat and requests
talk.chat|Chat|/chat
talk.requests|My requests|/my-requests
talk.desk|Requests from Desk|/requests
reports|Reports
reports.reports|Reports|/reports
reports.group|All institutions|/group
connect|Links
connect.linked|Eternity products|/settings/linked
connect.directory|Staff from Google or Microsoft|/settings/directory
connect.developer|Connect other software|/settings/developer
#finance
fees|Fees
fees.collect|Collect fees|/fees/collect
fees.receipts|Fee receipts|/fees/receipts
fees.students|Students|/fees/payers
fees.unpaid|Who has not paid|/fees/defaulters
fees.day_close|Close the day|/fees/day-close
fees.charge|Charge fees|/fees/demands,/fees/structures,/fees/years,/fees/rules,/fees/extras,/fees/opening
fees.refunds|Refund or remove a fee|/fees/adjustments,/fees/refund-policy
fees.discounts|Approve discounts|/fees/concession-approvals
fees.proofs|Check payment proofs|/fees/proofs
fees.own_dates|Changed due dates|/fees/own-dates
fees.cheques|Cheques received|/fees/cheques
fees.reminders|Fee reminders|/fees/reminders
fees.online|Online payments|/fees/online,/fees/gateways,/gateway-changes
fees.letters|Fee letters|/fees/letters
fees.clearance|No-dues check|/fees/clearance
fees.reports|Fee reports|/fees/reports
scholarships|Scholarships|=/scholarships
scholarships.applications|Applications|/scholarships/applications
scholarships.payouts|Money given|/scholarships/payouts
scholarships.renewals|Renew for next year|/scholarships/renewals
scholarships.government|Government|/scholarships/government
scholarships.sponsors|Sponsors|/scholarships/sponsors
scholarships.portals|Last dates|/scholarships/portals
scholarships.reports|Scholarship reports|/scholarships/reports
receipts|Receipts
receipts.receipts|Receipts|/receipts
receipts.invoices|Invoices|/invoices,/sales
receipts.links|Payment links|/bank/links
payments|Payments
payments.payments|Payments|/payments
payments.bills|Bills|/bills,/purchases
payments.orders|Purchase orders|/purchase-bills
payments.bank_file|Pay many by bank file|/bank/payments
payments.suppliers|Suppliers' bank details|/bank/vendors
bank|Bank
bank.accounts|Bank accounts|=/bank
bank.statements|Bank statements|/bank/import
bank.match|Match with bank|/bank/match,/bank/reconcile,/bank/rules
bank.cheques|Print cheques|/bank/cheques
bank.later_cheques|Cheques for a later date|/pdc
accounts|Accounts
accounts.journal|Adjustments|/journal
accounts.contra|Move cash and bank|/contra
accounts.notes|Bill corrections|/notes
accounts.chart|List of accounts|/accounts
accounts.parties|Customers and suppliers|/parties,/statements
accounts.departments|Departments|/cost-centres,/cost-categories
accounts.assets|Things you own|/assets
accounts.funds|Money kept for a purpose|/funds
accounts.repeat|Repeat every month|/recurring
accounts.linked|From other Eternity products|/linked
accounts.memo|Notes not counted yet|/memo
accounts.interest|Interest on late money|/interest
accounts.forex|Other currencies|/forex
accounts.year_close|Close a month or year|/year-close
tax|Tax
tax.gst|GST|=/gst,/gst/settings
tax.gst_check|Check GST on bills|/gst/reconcile
tax.gst_items|Items and GST codes|/gst/items
tax.tds|TDS|/tds
reports|Reports
reports.reports|Reports|/reports
reports.budgets|Budgets|/budgets
reports.groups|All institutions together|/groups
connect|Bring in and links
connect.import|Bring in from Tally or Excel|/import
connect.export|Download everything|/export
connect.linked|Linked products|/settings/linked
connect.requests|Requests|/requests
connect.developer|Connect other software|/settings/developer
#ops
hostel|Hostels|=/hostel
hostel.passes|Passes|/hostel/passes
hostel.roll|Roll call|/hostel/roll
hostel.rooms|Rooms and beds|/hostel/rooms
hostel.desk|Hostel desk|/hostel/desk
hostel.complaints|Complaints|/hostel/complaints
hostel.booking|Booking|/hostel/booking
mess|Mess|=/mess
mess.meals|Meals|/mess/meals
mess.counts|Counts|/mess/counts
mess.menu|Menu|/mess/menu
mess.members|Members|/mess/members
mess.bills|Bills|/mess/bills
mess.coupons|Coupons|/mess/coupons
mess.sick|Sick meals|/mess/sick
mess.stock|Stock|/mess/stock
mess.closures|Closures|/mess/closures
mess.feedback|Feedback|/mess/feedback
mess.caterer|Caterer|/mess/caterer
transport|Transport|=/transport
transport.live|Live buses|/transport/live
transport.routes|Routes and stops|/transport/routes
transport.buses|Buses and crew|/transport/buses
transport.riders|Riders|/transport/riders
transport.roster|Duty roster|/transport/roster
transport.records|Papers, service, fuel|/transport/records
transport.passes|Bus passes|/transport/passes,/transport/check-pass
transport.trackers|GPS trackers|/transport/devices
transport.crew|Crew console|/transport/conductor
library|Library|=/library
library.desk|Issue and return|/library/desk
library.loans|Loans and fines|/library/loans
library.catalogue|Catalogue|/library/catalogue
library.holds|Reservations|/library/holds
library.door|Entry and exit|/library/door
library.cards|Member cards|/library/cards
library.tags|Tags and barcodes|/library/rfid
library.stock_check|Stock check|/library/stock-check
library.reports|Reports|/library/reports
library.online|E-resources|/library/eresources,/library/usage
library.public|Public catalogue|/library/public
stores|Stores|=/inventory
stores.items|Items and stock|/inventory/items,/inventory/moves
stores.requests|Requests|/inventory/requests
stores.issues|Issues|/inventory/issues
stores.reorder|Reorder|/inventory/reorder
stores.orders|Orders|/inventory/orders
stores.vendors|Vendors|/inventory/vendors
stores.count|Stock count|/inventory/count
stores.reports|Consumption and reports|/inventory/consumption,/inventory/reports
stores.rules|Approval rules|/inventory/purchase-rules
gate|Gate and visitors
gate.visitors|Visitors|=/front-desk,/front-desk/badge
gate.scan|Gate scan|/gate
gate.pickup|Early pick-up passes|/front-desk/passes||S
gate.log|Calls, couriers, keys|/front-desk/log
gate.day|Day report|/front-desk/day
rooms|Rooms and repairs
rooms.repairs|Repairs|=/maintenance,/maintenance/#
rooms.work|Work orders|/maintenance/work
rooms.regular|Regular jobs|/maintenance/preventive
rooms.time|Time to fix|/maintenance/sla
rooms.rooms|Rooms and equipment|=/facilities
rooms.bookings|Bookings|/facilities/bookings,/facilities/approvals
rooms.assets|Assets|/assets
more|Other
more.clearance|Clearance|/clearance
more.tablets|Tablets|/tablets
more.machines|Attendance machines|/machines
more.group|Group|/group,/settings/group
more.linked|Linked products|/settings/linked
more.developer|Connect other software|/settings/developer
#desk
requests|Requests
requests.tickets|Requests|/tickets,/queues
requests.replies|Ready replies|/canned
requests.mail|Mail|/mail
requests.forms|Forms|/settings/forms
requests.rules|Who gets what|/settings/rules
requests.limits|Reply time limits|/settings/sla,/settings/hours,/settings/holidays
requests.help_page|Help page|/settings/help-page
requests.email|Email|/settings/email
requests.articles|Help articles|/articles
cases|Cases and committees
cases.cases|Cases|/cases,/settings/statutory
cases.meetings|Meetings|/meetings
cases.committees|Committees|/committees,/settings/committees
cases.grievances|Grievances|/settings/grievances
office|Office work
office.certificates|Certificates|/certificates
office.files|Files|/files
office.tasks|Tasks|/tasks
reports|Reports
reports.reports|Reports|/reports
reports.group|Group of campuses|/group,/settings/group
connect|Bring in and links
connect.import|Import old requests|/import
connect.linked|Linked products|/settings/linked
connect.developer|Connect other software|/settings/developer
#placement
students|Students
students.students|Students|=/office/students,/office/students/#,/office/students/new,/office/students/settings,/s/profile
students.review|Checks and requests|/office/students/review
students.resume|Resumes|/s/resume
students.import|Import students|/office/import
students.clearance|Clearance|/office/clearance
companies|Companies
companies.companies|Companies|/office/companies
companies.recruiters|Recruiter sign-in|/office/recruiters,/r
companies.referrals|Alumni referrals|/office/alumni-referrals
drives|Drives
drives.jobs|Jobs and internships|/office/jobs
drives.drives|Drives|/office/drives,/s/drives
drives.applications|Applications|/office/applications,/s/applications
drives.calendar|Calendar|/office/calendar
drives.experiences|Interview experiences|/office/experiences,/s/experiences
offers|Offers
offers.offers|Offers|/office/offers,/s/offers
offers.internships|Internships|/office/internships
offers.policy|Placement policy|/office/policy
training|Training
training.training|Training|/office/training,/s/training
training.tests|Mock tests|/office/tests,/s/tests
reports|Reports
reports.reports|Placement reports|/office/reports
reports.group|Group|/group
connect|Links
connect.requests|Requests|/requests
connect.linked|Linked products|/settings/linked
connect.web_address|Own web address|/settings/web-address
connect.developer|Connect other software|/office/developer
#alumni
network|Network
network.directory|Directory|/directory
network.records|Alumni records|/office/alumni
network.verification|Verification|/office/verification
network.old_records|Out of date records|/office/current
network.card|ID card|/card
network.messages|Messages|/messages
network.import|Import alumni|/office/import
community|Community
community.events|Events|/events,/office/events,/office/checkin
community.jobs|Jobs|/jobs,/office/jobs
community.news|News|/news
community.newsletter|Newsletter|/office/newsletter
community.groups|Groups|/chapters,/groups,/office/chapters
community.mentoring|Mentoring|/mentoring,/office/mentoring
community.business|Business connect|/business,/office/business
community.yearbook|Yearbook|/yearbook
community.surveys|Surveys|/surveys,/office/surveys
community.elections|Elections|/elections,/office/elections
community.committee|Committee|/committee,/office/committee
community.help|Offers of help|/office/help
community.moderation|Moderation|/office/moderation
giving|Giving
giving.donations|Donations|=/giving,/giving/receipt,/office/donations
giving.campaigns|Campaigns|/office/campaigns
giving.pledges|Pledges|/office/pledges
giving.membership|Membership|/giving/membership,/office/membership
giving.online|Payments|/office/gateway,/office/reconcile
reports|Reports
reports.reports|Reports|/office/reports
reports.engagement|Engagement|/office/engagement
reports.group|Group|/group
connect|Links
connect.requests|Requests|/requests
connect.linked|Linked products|/settings/linked
connect.developer|Connect other software|/office/developer
#admissions
enquiries|Enquiries|/leads/#
enquiries.follow_ups|My follow-ups|/queue
enquiries.all|All enquiries|=/leads
enquiries.new|New enquiry|/leads/new
enquiries.tasks|My tasks|/tasks
enquiries.sites|Leads from other sites|/leads/feeds,/setup/feeds
enquiries.duplicates|Duplicates|/leads/duplicates
enquiries.import|Import|/leads/import
enquiries.events|Events and visits|/events
enquiries.partners|Partners|/partners
enquiries.messages|Messages|/messages
applications|Applications
applications.applications|Applications|/applications
applications.documents|Documents to check|/verify,/setup/documents
applications.forms|Application forms|/setup/forms
selection|Selection
selection.interviews|Tests and interviews|/selection/slots
selection.tests|Online tests|/selection/tests
selection.rules|Merit rules|/selection/rules
selection.seats|Seats|/selection/seats
selection.rounds|Merit rounds|/selection/rounds
selection.state|State counselling|/selection/cap
offers|Offers
offers.offers|Offers|=/offers,/offers/#,/settings/offers
offers.requests|Requests|/offers/requests
offers.scholarships|Scholarships|/scholarships
offers.loans|Loans and EMI|/offers/loans
automation|Automatic work
automation.follow_ups|Automatic follow-ups|/setup/journeys
automation.reminders|Simple reminders|/setup/automation
automation.scoring|Hot, warm, cold|/setup/scoring
automation.assignment|Assignment rules|/setup/assignment
reports|Reports
reports.funnel|From enquiry to admission|=/reports
reports.sources|Sources and ads|/reports/sources,/reports/ads
reports.counsellors|Counsellors|/reports/counsellors
reports.years|Year by year|/reports/cohorts
reports.own|Own reports|/reports/custom
connect|Links
connect.connectors|Connected services|/settings/connectors,/settings/channels
connect.developer|Connect other software|/settings/developer
$cat$;
begin
  delete from core.feature f where not exists (select 1 from core.feature_off o where o.product_code = f.product_code and o.key = f.key);
  foreach l in array string_to_array(cat, chr(10)) loop
    l := btrim(l, E' \r\t'); n := n + 1;
    if l = '' then continue; end if;
    if left(l, 1) = '#' then
      p := substr(l, 2);
      -- CampusTwin itself is stopped by suspending the institution; every other product has one switch for all of it
      if p <> 'campustwin' then
        insert into core.feature (product_code, key, name, sort) select p, '*', name, 0 from core.product where code = p on conflict (product_code, key) do nothing;
      end if;
      continue;
    end if;
    f := string_to_array(l, '|');
    insert into core.feature (product_code, key, parent, name, sort, pages, module, edition)
      values (p, f[1], case when f[1] like '%.%' then split_part(f[1], '.', 1) when p <> 'campustwin' then '*' end, f[2], n,
        coalesce(string_to_array(nullif(f[3], ''), ','), '{}'), nullif(f[4], ''), nullif(f[5], ''))
      on conflict (product_code, key) do update set parent = excluded.parent, name = excluded.name, sort = excluded.sort, pages = excluded.pages, module = excluded.module, edition = excluded.edition;
  end loop;
end $do$;

-- Who may use the switches: Owner and Admin everywhere, Onboarding where assigned; Customer success may look at theirs.
insert into console.role_perm (role, perm) values ('owner', 'features.view'), ('owner', 'features.manage'), ('admin', 'features.view'), ('admin', 'features.manage'),
  ('onboarding', 'features.view'), ('onboarding', 'features.manage'), ('csm', 'features.view') on conflict do nothing;

create or replace function core._features_ok(p_email text, p_account uuid, p_perm text) returns boolean language sql stable security definer set search_path to '' as $$
  select console._has(p_email, p_perm) and (console._has(p_email, 'inst.all') or exists (
    select 1 from public.school s join core.organisation o on o.id = s.org_id where o.account_id = p_account and core.csm_can_see(p_email, s.id)))
$$;

-- The pages closed for one organisation in one product. '*' = the whole product. Only our servers may ask.
create or replace function core.closed_pages(p_org uuid, p_product text) returns text[] language sql stable security definer set search_path to '' as $$
  select case when exists (select 1 from core.feature_off where org_id = p_org and product_code = p_product and key = '*') then array['*']
    else coalesce((select array_agg(distinct x order by x) from core.feature f cross join unnest(f.pages) x
      where f.product_code = p_product and exists (select 1 from core.feature_off o where o.org_id = p_org and o.product_code = p_product and o.key in (f.key, f.parent))), '{}') end
$$;

-- CampusTwin reads its modules with every page already, so its closed pages travel there as "closed:<page>" beside them; a university's campuses follow it.
create or replace function core._features_sync(p_org uuid) returns void language plpgsql security definer set search_path to '' as $$
declare v jsonb;
begin
  select coalesce(jsonb_object_agg('closed:' || x, true), '{}'::jsonb) into v from unnest(core.closed_pages(p_org, 'campustwin')) x;
  update public.university u set module_overrides = core._without_closed(u.module_overrides) || v where u.org_id = p_org;
  update public.school s set module_overrides = core._without_closed(s.module_overrides) || v where s.org_id = p_org and s.university_id is null;
end $$;
create or replace function core._without_closed(p jsonb) returns jsonb language sql immutable set search_path to '' as $$
  select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) from jsonb_each(coalesce(p, '{}'::jsonb)) e where e.key not like 'closed:%'
$$;

-- One switch, for one or more organisations of the same account. Written to the console's activity log.
create or replace function core.feature_set(p_by text, p_account uuid, p_orgs uuid[], p_product text, p_key text, p_on boolean) returns void language plpgsql security definer set search_path to '' as $$
declare f core.feature; o uuid; v_plan boolean;
begin
  if p_on is null or p_account is null or not coalesce(core._features_ok(p_by, p_account, 'features.manage'), false) then raise exception 'Not allowed'; end if;
  select * into f from core.feature where product_code = p_product and key = p_key;
  if f.key is null then raise exception 'Unknown feature'; end if;
  if coalesce(cardinality(p_orgs), 0) = 0 or exists (select 1 from unnest(p_orgs) x where not exists (
      select 1 from core.organisation g join core.subscription s on s.org_id = g.id and s.product_code = p_product where g.id = x and g.account_id = p_account)) then
    raise exception 'Unknown institution';
  end if;
  foreach o in array p_orgs loop
    if p_product = 'campustwin' and f.module is not null then
      -- the module that already exists: an exception on top of the plan, dropped again when it equals the plan
      select coalesce((public.plan_modules(u.plan) ->> f.module)::boolean, false) into v_plan from public.university u where u.org_id = o;
      if found then
        update public.university set module_overrides = case when p_on = v_plan then module_overrides - f.module else module_overrides || jsonb_build_object(f.module, p_on) end where org_id = o;
      else
        update public.school s set module_overrides = case when p_on = coalesce((public.plan_modules(s.plan) ->> f.module)::boolean, false)
          then s.module_overrides - f.module else s.module_overrides || jsonb_build_object(f.module, p_on) end where s.org_id = o and s.university_id is null;
      end if;
    elsif p_on then delete from core.feature_off where org_id = o and product_code = p_product and key = p_key;
    else insert into core.feature_off (org_id, product_code, key, off_by) values (o, p_product, p_key, p_by) on conflict do nothing;
    end if;
    if p_product = 'campustwin' then perform core._features_sync(o); end if;
  end loop;
  perform console._log(p_by, 'institutions', case when p_on then 'feature on' else 'feature off' end, p_product || ': ' || f.name, jsonb_build_object('account', p_account, 'orgs', p_orgs, 'key', p_key), true);
end $$;

-- Everything the console page draws: the catalogue of the products this account has, its places, and what is off in each.
create or replace function core.feature_tree(p_by text, p_account uuid) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare r jsonb;
begin
  if not coalesce(core._features_ok(p_by, p_account, 'features.view'), false) then return null; end if;
  with orgs as (
    select o.id, s.product_code as product, coalesce((select c.name from core.campus_link l join public.school c on c.id = l.school_id where l.target_org = o.id and l.product = s.product_code limit 1), o.name) as place,
      (o.kind in ('college', 'university') or exists (select 1 from public.school c where c.org_id = o.id and (c.university_id is not null or c.institution_type in ('college', 'university')))) as higher,
      (select coalesce((select u.modules from public.university u where u.org_id = o.id limit 1), (select c.modules from public.school c where c.org_id = o.id limit 1))) as modules
    from core.organisation o join core.subscription s on s.org_id = o.id
    where o.account_id = p_account and s.status <> 'cancelled'
  )
  select jsonb_build_object(
    'name', (select name from core.institution_account where id = p_account),
    'orgs', coalesce((select jsonb_agg(jsonb_build_object('org', g.id, 'product', g.product, 'place', g.place, 'higher', g.higher,
        'off', to_jsonb(array(select k.key from core.feature_off k where k.org_id = g.id and k.product_code = g.product
          union select f.key from core.feature f where g.product = 'campustwin' and f.product_code = 'campustwin' and f.module is not null and not coalesce((g.modules ->> f.module)::boolean, false)))) order by g.place, g.product)
      from orgs g where exists (select 1 from core.feature f where f.product_code = g.product)), '[]'::jsonb),
    'features', coalesce((select jsonb_agg(jsonb_build_object('product', f.product_code, 'key', f.key, 'parent', f.parent, 'name', f.name, 'pages', f.pages, 'edition', f.edition) order by p.sort, f.product_code, f.sort)
      from core.feature f join core.product p on p.code = f.product_code where f.product_code in (select product from orgs)), '[]'::jsonb)) into r;
  return r;
end $$;

-- The institutions this person may open, for the list page.
create or replace function core.feature_accounts(p_by text) returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name,
      'products', (select coalesce(jsonb_agg(distinct p.name), '[]'::jsonb) from core.organisation o join core.subscription s on s.org_id = o.id and s.status <> 'cancelled' join core.product p on p.code = s.product_code where o.account_id = a.id)) order by a.name), '[]'::jsonb)
  from core.institution_account a where a.status = 'active' and core._features_ok(p_by, a.id, 'features.view')
$$;

revoke all on function core._features_ok(text, uuid, text), core.closed_pages(uuid, text), core._features_sync(uuid), core._without_closed(jsonb), core.feature_set(text, uuid, uuid[], text, text, boolean), core.feature_tree(text, uuid), core.feature_accounts(text) from public, anon, authenticated;
grant execute on function core.closed_pages(uuid, text), core.feature_set(text, uuid, uuid[], text, text, boolean), core.feature_tree(text, uuid), core.feature_accounts(text) to service_role;
notify pgrst, 'reload schema';
